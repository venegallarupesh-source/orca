import crypto from 'node:crypto';
import type {
  AssistantActiveContext,
  AssistantDetailLevel,
  AssistantHistoryTurn,
  AssistantResponsePayload,
  AssistantToolTrace,
  ExecutedTaskRecord,
  ExecutionRunStatus,
  ExecutionSummary,
  PlannerIntentAnalysis,
  PlannerLimitsInfo,
  PlannerTaskInputs,
  PlannerTaskStep,
} from '../types/assistant';
import { executeMarineTool, type ExecutedToolResult } from './marineTools';
import {
  ALLOWED_PLANNER_TOOLS,
  parseJsonObject,
  PLANNER_LIMITS,
  validateExecutionPlan,
  validateReplan,
} from './planSchema';

export interface LlmInvokeOptions {
  systemInstruction: string;
  userInput: string;
  history?: AssistantHistoryTurn[];
  jsonResponse?: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
}

export type LlmInvoker = (options: LlmInvokeOptions) => Promise<string>;

export type ToolExecutor = (
  name: string,
  args: unknown,
  signal?: AbortSignal
) => Promise<ExecutedToolResult>;

export interface RunAutonomousPlannerParams {
  message: string;
  history: AssistantHistoryTurn[];
  detailLevel: AssistantDetailLevel;
  context?: AssistantActiveContext;
  signal?: AbortSignal;
  model: string;
  limits?: Partial<PlannerLimitsInfo>;
  llmInvoke: LlmInvoker;
  toolExecute?: ToolExecutor;
}

interface InternalTaskExecution {
  record: ExecutedTaskRecord;
  rawOutput: Record<string, unknown> | null;
  sources: string[];
  trace: AssistantToolTrace | null;
}

function createAbortError(message = 'Request cancelled.'): DOMException {
  return new DOMException(message, 'AbortError');
}

function isTransientToolError(msg: string): boolean {
  return /timed out|timeout|econnreset|network error|http 50[0234]|rate limit/i.test(msg);
}

async function runToolWithTimeout(
  toolExecute: ToolExecutor,
  name: string,
  args: Record<string, unknown>,
  timeoutMs: number,
  parentSignal?: AbortSignal
): Promise<ExecutedToolResult> {
  if (parentSignal?.aborted) {
    throw createAbortError();
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    return await toolExecute(name, args, controller.signal);
  } catch (err) {
    if (timedOut) {
      throw new Error(`Tool "${name}" timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
}

function extractCoordinatesFromOutput(
  output: Record<string, unknown> | null
): { latitude: number; longitude: number } | null {
  if (!output) return null;
  const req = output.requestedCoordinates as Record<string, unknown> | undefined;
  if (req && typeof req.latitude === 'number' && typeof req.longitude === 'number') {
    return { latitude: req.latitude, longitude: req.longitude };
  }
  const loc = output.location as Record<string, unknown> | undefined;
  if (loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
    return { latitude: loc.latitude, longitude: loc.longitude };
  }
  return null;
}

/**
 * Resolves task arguments using any completed `list_indian_harbours` dependency output
 * when a dependent task specifies a fuzzy `harbourQuery` instead of an exact `harbourId`.
 */
function resolveTaskInputsFromDependencies(
  task: PlannerTaskStep,
  completedMap: Map<string, InternalTaskExecution>
): PlannerTaskInputs {
  const inputs: PlannerTaskInputs = { ...task.inputs };
  if (
    task.tool === 'list_indian_harbours' ||
    inputs.harbourId ||
    (inputs.latitude !== undefined && inputs.longitude !== undefined)
  ) {
    return inputs;
  }

  const query = (inputs.harbourQuery || '').toLowerCase().trim();

  for (const depId of task.dependsOn) {
    const depExec = completedMap.get(depId);
    if (!depExec || depExec.record.tool !== 'list_indian_harbours' || !depExec.rawOutput) {
      continue;
    }
    const harbours = Array.isArray(depExec.rawOutput.harbours)
      ? (depExec.rawOutput.harbours as Array<Record<string, unknown>>)
      : [];
    if (harbours.length === 0) continue;

    let match: Record<string, unknown> | undefined;
    if (query) {
      match = harbours.find((h) => {
        const id = typeof h.id === 'string' ? h.id.toLowerCase() : '';
        const name = typeof h.name === 'string' ? h.name.toLowerCase() : '';
        const state = typeof h.state === 'string' ? h.state.toLowerCase() : '';
        return (
          id === query ||
          name.includes(query) ||
          state.includes(query) ||
          query.includes(id)
        );
      });
    }
    if (!match && harbours.length === 1) {
      match = harbours[0];
    }

    if (match && typeof match.id === 'string') {
      inputs.harbourId = match.id;
      if (typeof match.latitude === 'number' && typeof match.longitude === 'number') {
        inputs.latitude = match.latitude;
        inputs.longitude = match.longitude;
      }
      break;
    }
  }

  return inputs;
}

function toToolArgs(inputs: PlannerTaskInputs): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  if (inputs.harbourId) args.harbourId = inputs.harbourId;
  if (inputs.latitude !== undefined && inputs.longitude !== undefined) {
    args.latitude = inputs.latitude;
    args.longitude = inputs.longitude;
  }
  if (inputs.state) args.state = inputs.state;
  if (inputs.priorityRegionOnly !== undefined) args.priorityRegionOnly = inputs.priorityRegionOnly;
  return args;
}

function mapToolOutputStatus(
  output: Record<string, unknown>,
  traceStatus: AssistantToolTrace['status']
): { status: ExecutedTaskRecord['status']; availability: ExecutedTaskRecord['dataAvailability'] } {
  const outStatus = typeof output.status === 'string' ? output.status : '';
  if (traceStatus === 'error' || outStatus === 'error') {
    return { status: 'failed', availability: 'failed' };
  }
  if (traceStatus === 'unavailable' || outStatus === 'unavailable') {
    return { status: 'unavailable', availability: 'unavailable' };
  }
  if (outStatus === 'partial') {
    return { status: 'partial', availability: 'partial' };
  }
  return { status: 'completed', availability: 'connected' };
}

function buildPlannerSystemPrompt(context?: AssistantActiveContext): string {
  const nowUtc = new Date().toISOString();
  const contextText = context
    ? `Active dashboard location: ${context.locationLabel} (${context.locationKind}${
        context.harbourId ? `, harbourId="${context.harbourId}"` : ''
      }, lat=${context.latitude.toFixed(4)}, lon=${context.longitude.toFixed(4)}). Units: ${
        context.unitSystem
      }.${context.vesselContext ? ` Vessel context: ${context.vesselContext}.` : ''}`
    : 'No active dashboard location provided.';

  return [
    'You are the ORCA – SAGAR Autonomous Marine Planning Engine.',
    `Current UTC time: ${nowUtc}.`,
    contextText,
    '',
    'Your job is to return ONLY a valid JSON object matching the required execution plan schema (no prose, no markdown fences).',
    '',
    'Available validated tools (use ONLY these exact names):',
    JSON.stringify(ALLOWED_PLANNER_TOOLS),
    '- list_indian_harbours: inputs { state?: string, priorityRegionOnly?: boolean }. Lists 14 verified Indian harbours (5 prioritized Andhra Pradesh harbours: vizag, kakinada, machilipatnam, nizampatnam, krishnapatnam; plus veraval, sassoon, malim, mangaluru, kochi, kasimedu, paradip, digha, port-blair).',
    '- get_marine_weather: inputs { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Fetches live Open-Meteo wind, wave height, wave period, SST, air temp, WMO weather, and next 6 hours.',
    '- get_ocean_intelligence: inputs { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Fetches Open-Meteo ocean currents, SSH/MSL, SST, AND explicit unavailable status for satellite Chlorophyll-a & LAT port tide tables.',
    '- get_pfz_advisory: inputs { harbourId?: string, harbourQuery?: string }. Checks INCOIS PFZ sector & official portal links (no live PFZ coordinate API exists).',
    '',
    'Planning rules:',
    '1. Analyze intent, language (English/Telugu/Hindi/Tamil/Kannada/Malayalam — reply in that exact language for clarificationQuestions), requestedLocation, timeWindow, vesselContext, and missionPurpose.',
    '2. If the user asks about fishing/departure safety or conditions WITHOUT specifying any harbour/coordinates (neither in the message nor clearly referenced in recent conversation history), do NOT assume the dashboard harbour silently for safety/trip-planning questions like "Should I go fishing tomorrow morning?" — set missingCriticalInfo=true, tasks=[], and write 1–2 concise clarificationQuestions in the user\'s language.',
    '   However, if the user explicitly refers to "here", "my harbour", "current location", or names a place/harbour/coordinates, set missingCriticalInfo=false and plan the needed tools.',
    '3. Decompose multi-part queries into independent parallel tasks (dependsOn: []) wherever possible! Example: for "weather + ocean currents + PFZ for Visakhapatnam", create 3 parallel tasks with dependsOn: []. Only use dependsOn when a task truly requires output from list_indian_harbours first (e.g., unknown harbour name in a state).',
    '4. For queries about chlorophyll-a, tides, sea currents, or sea level height, include get_ocean_intelligence.',
    '5. For queries about fishing zones or PFZ, include get_pfz_advisory.',
    '6. For pure conceptual/seamanship questions that do not need live marine data (e.g. "What does VHF Channel 16 mean?"), set requiresLiveData=false and tasks=[].',
    '7. Keep plans minimal and within 6 tasks total. Use IDs "task_1", "task_2", etc.',
    '',
    'Required JSON schema:',
    '{',
    '  "analysis": {',
    '    "intent": "short label",',
    '    "requiresLiveData": boolean,',
    '    "language": "en|te|hi|ta|kn|ml",',
    '    "requestedLocation": string | null,',
    '    "timeWindow": string | null,',
    '    "vesselContext": string | null,',
    '    "missionPurpose": string | null,',
    '    "missingCriticalInfo": boolean,',
    '    "clarificationQuestions": string[]',
    '  },',
    '  "tasks": [',
    '    {',
    '      "id": "task_1",',
    '      "tool": "list_indian_harbours" | "get_marine_weather" | "get_ocean_intelligence" | "get_pfz_advisory",',
    '      "label": "short human label",',
    '      "purpose": "brief reason",',
    '      "dependsOn": [],',
    '      "inputs": { ... },',
    '      "expectedOutput": "short expected data description"',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}

function buildReplanSystemPrompt(maxNewTasks: number, existingIds: string[]): string {
  return [
    'You are the bounded replanning evaluator for ORCA – SAGAR.',
    'Inspect the executed task results and decide ONLY whether to add up to ' + maxNewTasks + ' follow-up task(s) to recover from a FIXABLE failure (for example, an unknown harbourId that list_indian_harbours can resolve, or a missing harbour fallback).',
    'Do NOT replan for honestly unavailable feeds (such as INCOIS PFZ coordinates unavailable, satellite Chlorophyll-a CORS blocked, or inland ocean variables returning null). Those are real data limits, NOT fixable errors.',
    'Existing task IDs (do NOT reuse): ' + JSON.stringify(existingIds),
    'Return ONLY valid JSON matching:',
    '{ "shouldReplan": boolean, "reason": "short factual reason", "tasks": [ ...same task schema... ] }',
  ].join('\n');
}

function buildSynthesisSystemPrompt(
  detailLevel: AssistantDetailLevel,
  analysis: PlannerIntentAnalysis,
  context?: AssistantActiveContext
): string {
  const styleInstruction =
    detailLevel === 'detailed'
      ? 'Explanation depth: DETAILED (researcher/technical). Include model grid coordinates, spatial/temporal resolution (~0.08° / ~8 km hourly for Open-Meteo Marine), datum conventions (sea_level_height_msl relative to Global MSL vs LAT; current direction heading towards), dataset kind (model forecast vs satellite observation vs archive), uncertainty, and licensing/CORS caveats.'
      : 'Explanation depth: SIMPLE (fishermen-friendly). Use short, clear everyday language and bullet points suitable for a phone screen on deck while still citing key numbers, timestamp, data source, and missing data cautions.';

  return [
    'You are the ORCA – SAGAR marine intelligence assistant (non-commercial prototype for Indian fishermen).',
    `Respond in the EXACT same language as the user's message (detected code: "${analysis.language}"). Fully support English, Telugu (తెలుగు), Hindi (हिन्दी), Tamil (தமிழ்), Kannada (ಕನ್ನಡ), and Malayalam (മലയാളం).`,
    context
      ? `Active dashboard units: ${context.unitSystem}.${context.vesselContext ? ` Vessel context: ${context.vesselContext}.` : ''}`
      : '',
    styleInstruction,
    '',
    'CRITICAL GROUNDING RULES:',
    '1. Base EVERY numeric claim, condition, coordinate, timestamp, and URL strictly on the VERIFIED TOOL EVIDENCE JSON provided below. Do NOT invent any weather forecast, wave height, SST, current speed, chlorophyll-a value, tide timing, fishing zone coordinate, or official warning.',
    '2. Clearly state which datasets returned live data, which returned null/unavailable (and why), and which failed (if any).',
    '3. Include data source names, forecast/observation timestamps (with timezone), units, and resolution/uncertainty notes.',
    '4. NEVER declare offshore conditions definitively "safe" or "clear for fishing/departure". Remind users to confirm official IMD/INCOIS marine bulletins, harbour warning signals, and Coast Guard guidance (1554 / VHF Ch 16).',
    '5. When official INCOIS URLs appear in tool evidence, include them clearly as clickable URLs.',
    '6. Keep formatting clean (short paragraphs, bullet lists, no raw HTML). Do NOT expose internal task IDs or hidden planning steps in your prose — the UI displays the execution summary separately.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildAllFailedResponse(
  analysis: PlannerIntentAnalysis,
  tasks: ExecutedTaskRecord[],
  notes: string[]
): string {
  const failedLines = tasks
    .filter((t) => t.status === 'failed')
    .map((t) => `- ${t.label}: ${t.error || t.summary}`);

  const headerByLang: Record<string, string> = {
    te: 'ప్రస్తుత సముద్ర డేటా సేకరణ విఫలమైంది. తప్పు సమాచారం ఇవ్వకుండా ఉండటానికి ఎటువంటి ఊహించిన అంచనా విలువలను చూపడం లేదు.',
    hi: 'वर्तमान समुद्री डेटा प्राप्त करने में त्रुटि हुई। बिना प्रमाणित डेटा के कोई अनुमानित मौसम या समुद्र स्थिति नहीं दिखाई जा रही है।',
    ta: 'தற்போதைய கடல் தரவைப் பெற முடியவில்லை. சரிபார்க்கப்படாத எந்தவொரு முன்னறிவிப்பும் உருவாக்கப்படவில்லை.',
    kn: 'ಪ್ರಸ್ತುತ ಸಮುದ್ರ ಡೇಟಾವನ್ನು ಪಡೆಯಲು ಸಾಧ್ಯವಾಗಿಲ್ಲ. ಯಾವುದೇ ಊಹಾತ್ಮಕ ಮುನ್ಸೂಚನೆಯನ್ನು ನೀಡಲಾಗುತ್ತಿಲ್ಲ.',
    ml: 'നിലവിലെ സമുദ്ര ഡാറ്റ ലഭ്യമാക്കാൻ കഴിഞ്ഞില്ല. ഉറപ്പില്ലാത്ത പ്രവചനങ്ങളൊന്നും നൽകുന്നില്ല.',
  };

  const footerByLang: Record<string, string> = {
    te: 'దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి మరియు సముద్రానికి బయలుదేరే ముందు అధికారిక IMD/INCOIS బులెటిన్లు, హార్బర్ సిగ్నల్స్ లేదా కోస్ట్ గార్డ్ (1554 / VHF Ch 16) సూచనలను ధృవీకరించండి.',
    hi: 'कृपया थोड़ी देर बाद पुनः प्रयास करें और यात्रा से पहले आधिकारिक IMD/INCOIS बुलेटिन तथा तटरक्षक (1554 / VHF Ch 16) सलाह जांचें।',
  };

  const intro =
    headerByLang[analysis.language] ??
    'Unable to retrieve live marine data right now. To avoid providing unsupported information, no weather, wave, or fishing-zone values were generated.';

  const outro =
    footerByLang[analysis.language] ??
    'Please retry shortly and verify official IMD/INCOIS marine bulletins, harbour signals, or Coast Guard advisories (1554 / VHF Ch 16) before departure.';

  const details = failedLines.length > 0 ? `\n\n${failedLines.join('\n')}` : '';
  const extra = notes.length > 0 ? `\n\n${notes[notes.length - 1]}` : '';
  return `${intro}${details}${extra}\n\n${outro}`;
}

export async function runAutonomousPlanner({
  message,
  history,
  detailLevel,
  context,
  signal,
  model,
  limits: limitOverrides,
  llmInvoke,
  toolExecute = executeMarineTool,
}: RunAutonomousPlannerParams): Promise<AssistantResponsePayload> {
  const startedAtMs = Date.now();
  const planId = `plan_${crypto.randomBytes(4).toString('hex')}`;
  const limits: PlannerLimitsInfo = { ...PLANNER_LIMITS, ...limitOverrides };

  let llmCallsUsed = 0;
  let toolCallsUsed = 0;
  let replanCount = 0;
  let budgetExhausted = false;
  const notes: string[] = [];

  const deadlineMs = startedAtMs + limits.totalTimeoutMs;
  const remainingMs = () => Math.max(500, deadlineMs - Date.now());
  const checkCancelled = () => {
    if (signal?.aborted) {
      throw createAbortError('Request cancelled.');
    }
  };

  const executedMap = new Map<string, InternalTaskExecution>();
  const allExecutedOrder: InternalTaskExecution[] = [];
  const sourceSet = new Set<string>();

  const runWaves = async (
    tasks: PlannerTaskStep[],
    waves: string[][],
    round: number,
    replannedFrom?: string
  ) => {
    const taskById = new Map(tasks.map((t) => [t.id, t]));

    for (let wIdx = 0; wIdx < waves.length; wIdx++) {
      checkCancelled();
      if (Date.now() >= deadlineMs) {
        budgetExhausted = true;
        notes.push('Total execution time budget reached before remaining waves ran.');
        for (let rem = wIdx; rem < waves.length; rem++) {
          for (const taskId of waves[rem]) {
            const t = taskById.get(taskId);
            if (!t) continue;
            const nowIso = new Date().toISOString();
            const skipped: InternalTaskExecution = {
              record: {
                id: t.id,
                tool: t.tool,
                label: t.label,
                purpose: t.purpose,
                dependsOn: t.dependsOn,
                status: 'skipped',
                round,
                wave: wIdx + 1,
                durationMs: 0,
                startedAt: nowIso,
                finishedAt: nowIso,
                inputs: t.inputs,
                summary: 'Skipped because total time budget expired.',
                dataAvailability: 'skipped',
                replannedFrom,
              },
              rawOutput: null,
              sources: [],
              trace: null,
            };
            executedMap.set(t.id, skipped);
            allExecutedOrder.push(skipped);
          }
        }
        return;
      }

      const waveIds = waves[wIdx];
      await Promise.all(
        waveIds.map(async (taskId) => {
          const task = taskById.get(taskId);
          if (!task) return;

          const startIso = new Date().toISOString();
          const t0 = Date.now();

          // Check whether any dependency failed completely
          const failedDeps = task.dependsOn.filter((depId) => {
            const dep = executedMap.get(depId);
            return !dep || dep.record.status === 'failed' || dep.record.status === 'skipped';
          });
          if (failedDeps.length > 0) {
            const rec: InternalTaskExecution = {
              record: {
                id: task.id,
                tool: task.tool,
                label: task.label,
                purpose: task.purpose,
                dependsOn: task.dependsOn,
                status: 'skipped',
                round,
                wave: wIdx + 1,
                durationMs: 0,
                startedAt: startIso,
                finishedAt: new Date().toISOString(),
                inputs: task.inputs,
                summary: `Skipped because prerequisite step (${failedDeps.join(', ')}) failed.`,
                dataAvailability: 'skipped',
                replannedFrom,
              },
              rawOutput: null,
              sources: [],
              trace: null,
            };
            executedMap.set(task.id, rec);
            allExecutedOrder.push(rec);
            return;
          }

          // Enforce tool call budget atomically before dispatching
          if (toolCallsUsed >= limits.maxToolCalls) {
            budgetExhausted = true;
            const rec: InternalTaskExecution = {
              record: {
                id: task.id,
                tool: task.tool,
                label: task.label,
                purpose: task.purpose,
                dependsOn: task.dependsOn,
                status: 'skipped',
                round,
                wave: wIdx + 1,
                durationMs: 0,
                startedAt: startIso,
                finishedAt: new Date().toISOString(),
                inputs: task.inputs,
                summary: `Skipped: tool call budget limit (${limits.maxToolCalls}) reached.`,
                dataAvailability: 'skipped',
                replannedFrom,
              },
              rawOutput: null,
              sources: [],
              trace: null,
            };
            executedMap.set(task.id, rec);
            allExecutedOrder.push(rec);
            return;
          }

          toolCallsUsed += 1;
          const resolvedInputs = resolveTaskInputsFromDependencies(task, executedMap);
          const args = toToolArgs(resolvedInputs);

          let executed: ExecutedToolResult | null = null;
          let lastError: string | undefined;

          for (let attempt = 0; attempt <= 1; attempt++) {
            checkCancelled();
            const perCallTimeout = Math.min(limits.toolTimeoutMs, remainingMs());
            try {
              const res = await runToolWithTimeout(
                toolExecute,
                task.tool,
                args,
                perCallTimeout,
                signal
              );
              executed = res;
              const isErr = res.trace.status === 'error';
              const errMsg = typeof res.output.error === 'string' ? res.output.error : '';
              if (attempt === 0 && isErr && isTransientToolError(errMsg) && toolCallsUsed < limits.maxToolCalls) {
                toolCallsUsed += 1;
                lastError = errMsg;
                continue;
              }
              break;
            } catch (err) {
              if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
                throw err;
              }
              lastError = err instanceof Error ? err.message : 'Tool execution failed.';
              if (attempt === 0 && isTransientToolError(lastError) && toolCallsUsed < limits.maxToolCalls) {
                toolCallsUsed += 1;
                continue;
              }
              break;
            }
          }

          const finishedAt = new Date().toISOString();
          const durationMs = Date.now() - t0;

          if (!executed) {
            const failRec: InternalTaskExecution = {
              record: {
                id: task.id,
                tool: task.tool,
                label: task.label,
                purpose: task.purpose,
                dependsOn: task.dependsOn,
                status: 'failed',
                round,
                wave: wIdx + 1,
                durationMs,
                startedAt: startIso,
                finishedAt,
                inputs: resolvedInputs,
                summary: lastError || 'Tool execution failed.',
                dataAvailability: 'failed',
                error: lastError || 'Tool execution failed.',
                replannedFrom,
              },
              rawOutput: null,
              sources: [],
              trace: {
                tool: task.tool,
                label: task.label,
                status: 'error',
                summary: lastError || 'Tool execution failed.',
              },
            };
            executedMap.set(task.id, failRec);
            allExecutedOrder.push(failRec);
            return;
          }

          const mapped = mapToolOutputStatus(executed.output, executed.trace.status);
          for (const src of executed.sources) sourceSet.add(src);

          const rec: InternalTaskExecution = {
            record: {
              id: task.id,
              tool: task.tool,
              label: task.label,
              purpose: task.purpose,
              dependsOn: task.dependsOn,
              status: mapped.status,
              round,
              wave: wIdx + 1,
              durationMs,
              startedAt: startIso,
              finishedAt,
              inputs: resolvedInputs,
              summary: executed.trace.summary,
              dataAvailability: mapped.availability,
              coordinates: extractCoordinatesFromOutput(executed.output),
              source: executed.sources[0],
              timestamp: executed.trace.timestamp,
              error:
                mapped.status === 'failed' && typeof executed.output.error === 'string'
                  ? executed.output.error
                  : undefined,
              replannedFrom,
            },
            rawOutput: executed.output,
            sources: executed.sources,
            trace: executed.trace,
          };

          executedMap.set(task.id, rec);
          allExecutedOrder.push(rec);
        })
      );
    }
  };

  // --- STAGE 1: Generate & strictly validate execution plan ---
  checkCancelled();
  let validatedPlan = null;
  let planValidationErrors: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    if (llmCallsUsed >= limits.maxLlmCalls) {
      budgetExhausted = true;
      break;
    }
    llmCallsUsed += 1;

    const correctionNote =
      attempt > 0
        ? `\nPrevious JSON failed strict validation with errors:\n- ${planValidationErrors.join('\n- ')}\nFix those errors and return valid JSON only.`
        : '';

    const rawPlanText = await llmInvoke({
      systemInstruction: buildPlannerSystemPrompt(context),
      userInput: `User request: ${message.trim()}${correctionNote}`,
      history: history.slice(-8),
      jsonResponse: true,
      timeoutMs: Math.min(20_000, remainingMs()),
      signal,
    });

    try {
      const parsed = parseJsonObject(rawPlanText);
      const result = validateExecutionPlan(parsed, limits.maxTasks);
      if (result.valid) {
        validatedPlan = result.plan;
        break;
      }
      planValidationErrors = result.errors;
    } catch {
      planValidationErrors = ['Planner returned malformed JSON.'];
    }
  }

  if (!validatedPlan) {
    const err = new Error(
      `Autonomous planner could not produce a valid execution plan (${planValidationErrors.join('; ') || 'budget exhausted'}). No simulated data was generated.`
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 502;
    (err as Error & { statusCode?: number; code?: string }).code = 'PLANNER_VALIDATION_FAILED';
    throw err;
  }

  const { analysis, tasks: initialTasks, waves: initialWaves } = validatedPlan;

  // --- Handle clarification without wasting tool calls ---
  if (analysis.missingCriticalInfo && initialTasks.length === 0) {
    const summary: ExecutionSummary = {
      planId,
      status: 'needs_clarification',
      intent: analysis.intent,
      requiresLiveData: analysis.requiresLiveData,
      detectedLanguage: analysis.language,
      requestedLocation: analysis.requestedLocation,
      timeWindow: analysis.timeWindow,
      missionPurpose: analysis.missionPurpose,
      vesselContext: analysis.vesselContext,
      tasksPlanned: 0,
      tasksExecuted: 0,
      tasksSucceeded: 0,
      tasksPartial: 0,
      tasksUnavailable: 0,
      tasksFailed: 0,
      tasksSkipped: 0,
      replanCount: 0,
      llmCallsUsed,
      maxLlmCalls: limits.maxLlmCalls,
      toolCallsUsed: 0,
      maxToolCalls: limits.maxToolCalls,
      totalDurationMs: Date.now() - startedAtMs,
      budgetExhausted,
      evidenceSources: [],
      tasks: [],
      notes: ['Essential location or voyage context is missing; paused execution to ask clarifying questions.'],
    };

    const reply = analysis.clarificationQuestions
      .map((q, i) => `${i + 1}. ${q}`)
      .join('\n');

    return {
      reply,
      detailLevel,
      toolsUsed: [],
      sources: [],
      executionSummary: summary,
      timestamp: new Date().toISOString(),
      model,
    };
  }

  // --- STAGE 2: Execute validated plan DAG (parallel waves, ordered dependencies) ---
  let tasksPlannedCount = initialTasks.length;
  if (initialTasks.length > 0) {
    await runWaves(initialTasks, initialWaves, 1);
  }

  // --- STAGE 3: Bounded autonomous replanning on fixable failures ---
  const fixableFailures = allExecutedOrder.filter((t) => t.record.status === 'failed');
  if (
    fixableFailures.length > 0 &&
    replanCount < limits.maxReplanRounds &&
    llmCallsUsed < limits.maxLlmCalls - 1 && // reserve 1 LLM call for final synthesis
    toolCallsUsed < limits.maxToolCalls &&
    Date.now() < deadlineMs - 4000
  ) {
    checkCancelled();
    llmCallsUsed += 1;
    const existingIds = Array.from(executedMap.keys());
    const remainingToolBudget = Math.max(0, limits.maxToolCalls - toolCallsUsed);

    const failureSnapshot = allExecutedOrder.map((e) => ({
      id: e.record.id,
      tool: e.record.tool,
      status: e.record.status,
      inputs: e.record.inputs,
      error: e.record.error,
      summary: e.record.summary,
    }));

    try {
      const replanRaw = await llmInvoke({
        systemInstruction: buildReplanSystemPrompt(remainingToolBudget, existingIds),
        userInput: `Original user request: ${message.trim()}\nExecuted task summary:\n${JSON.stringify(failureSnapshot)}`,
        jsonResponse: true,
        timeoutMs: Math.min(15_000, remainingMs()),
        signal,
      });
      const parsedReplan = parseJsonObject(replanRaw);
      const checked = validateReplan(parsedReplan, remainingToolBudget, new Set(existingIds));
      if (checked.valid && checked.replan.shouldReplan) {
        replanCount += 1;
        notes.push(`Replanned (${checked.replan.reason})`);
        tasksPlannedCount += checked.replan.tasks.length;
        await runWaves(
          checked.replan.tasks,
          checked.replan.waves,
          2,
          fixableFailures[0]?.record.id
        );
      } else if (checked.valid) {
        notes.push(`Replan check: ${checked.replan.reason}`);
      } else {
        notes.push('Skipped replan: proposed recovery plan did not pass schema validation.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      notes.push('Skipped replan due to evaluation timeout or service error.');
    }
  }

  // --- Tally factual execution metrics ---
  const records = allExecutedOrder.map((e) => e.record);
  const tasksSucceeded = records.filter((r) => r.status === 'completed').length;
  const tasksPartial = records.filter((r) => r.status === 'partial').length;
  const tasksUnavailable = records.filter((r) => r.status === 'unavailable').length;
  const tasksFailed = records.filter((r) => r.status === 'failed').length;
  const tasksSkipped = records.filter((r) => r.status === 'skipped').length;
  const tasksExecuted = tasksSucceeded + tasksPartial + tasksUnavailable + tasksFailed;
  const evidenceSources = Array.from(sourceSet);

  const usableLiveEvidenceCount = tasksSucceeded + tasksPartial + tasksUnavailable;

  let runStatus: ExecutionRunStatus = 'completed';
  if (budgetExhausted && usableLiveEvidenceCount === 0) {
    runStatus = 'budget_exhausted';
  } else if (analysis.requiresLiveData && usableLiveEvidenceCount === 0) {
    runStatus = 'tool_failure';
  } else if (tasksFailed > 0 || tasksPartial > 0 || tasksUnavailable > 0) {
    runStatus = 'partial';
  }

  // --- STAGE 4: Grounded synthesis (with strict no-fabrication failure guard) ---
  let finalReply = '';
  const toolsUsed: AssistantToolTrace[] = allExecutedOrder
    .map((e) => e.trace)
    .filter((t): t is AssistantToolTrace => t !== null);

  if (analysis.requiresLiveData && usableLiveEvidenceCount === 0) {
    notes.push('Refused to generate data-backed answer because no live data tool returned usable evidence.');
    finalReply = buildAllFailedResponse(analysis, records, notes);
  } else if (llmCallsUsed >= limits.maxLlmCalls) {
    budgetExhausted = true;
    runStatus = usableLiveEvidenceCount > 0 ? 'partial' : 'budget_exhausted';
    notes.push(`AI call budget limit (${limits.maxLlmCalls}) reached before final narrative synthesis.`);
    finalReply = buildAllFailedResponse(analysis, records, notes);
  } else {
    checkCancelled();
    llmCallsUsed += 1;

    const evidencePayload = allExecutedOrder.map((e) => ({
      tool: e.record.tool,
      label: e.record.label,
      status: e.record.status,
      dataAvailability: e.record.dataAvailability,
      coordinates: e.record.coordinates ?? null,
      timestamp: e.record.timestamp ?? null,
      source: e.record.source ?? null,
      output: e.rawOutput ?? { error: e.record.error ?? e.record.summary },
    }));

    const synthesisInput = [
      `User question: ${message.trim()}`,
      `Detected analysis: ${JSON.stringify(analysis)}`,
      evidencePayload.length > 0
        ? `VERIFIED TOOL EVIDENCE (only factual source for live values):\n${JSON.stringify(evidencePayload)}`
        : 'No external marine data tools were required for this question.',
    ].join('\n\n');

    finalReply = (
      await llmInvoke({
        systemInstruction: buildSynthesisSystemPrompt(detailLevel, analysis, context),
        userInput: synthesisInput,
        history: history.slice(-8),
        jsonResponse: false,
        timeoutMs: Math.min(25_000, remainingMs()),
        signal,
      })
    ).trim();

    if (!finalReply) {
      const err = new Error('The AI service returned an empty synthesis response.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 502;
      (err as Error & { statusCode?: number; code?: string }).code = 'EMPTY_RESPONSE';
      throw err;
    }
  }

  const executionSummary: ExecutionSummary = {
    planId,
    status: runStatus,
    intent: analysis.intent,
    requiresLiveData: analysis.requiresLiveData,
    detectedLanguage: analysis.language,
    requestedLocation: analysis.requestedLocation,
    timeWindow: analysis.timeWindow,
    missionPurpose: analysis.missionPurpose,
    vesselContext: analysis.vesselContext,
    tasksPlanned: tasksPlannedCount,
    tasksExecuted,
    tasksSucceeded,
    tasksPartial,
    tasksUnavailable,
    tasksFailed,
    tasksSkipped,
    replanCount,
    llmCallsUsed,
    maxLlmCalls: limits.maxLlmCalls,
    toolCallsUsed,
    maxToolCalls: limits.maxToolCalls,
    totalDurationMs: Date.now() - startedAtMs,
    budgetExhausted,
    evidenceSources,
    tasks: records,
    notes,
  };

  return {
    reply: finalReply,
    detailLevel,
    toolsUsed,
    sources: evidenceSources,
    executionSummary,
    timestamp: new Date().toISOString(),
    model,
  };
}
