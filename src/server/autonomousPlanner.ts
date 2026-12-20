import crypto from 'node:crypto';
import type {
  AgentCollaborationSummary,
  AgentExecutionResult,
  AgentId,
  VisualizationSpec,
} from '../types/agents';
import type {
  AssistantActiveContext,
  AssistantDetailLevel,
  AssistantHistoryTurn,
  AssistantResponsePayload,
  AssistantToolTrace,
  ExecutedTaskRecord,
  ExecutionRunStatus,
  ExecutionSummary,
  PlannerAllowedTool,
  PlannerIntentAnalysis,
  PlannerLimitsInfo,
  PlannerTaskInputs,
  PlannerTaskStep,
} from '../types/assistant';
import type { VesselRiskAssessment } from '../types/vesselRisk';
import { AGENT_REGISTRY, getAgentIdForTool } from './agentRegistry';
import { EvidenceWorkspace } from './evidenceWorkspace';
import { executeMarineTool, type ExecutedToolResult } from './marineTools';
import {
  CANONICAL_VARIABLES,
  extractRequiredVariables,
  type SpatialTemporalConfig,
} from './spatialTemporalEngine';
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
  workspace?: EvidenceWorkspace;
  spatialTemporalConfig?: SpatialTemporalConfig;
}

function createAbortError(message = 'Request cancelled.'): DOMException {
  return new DOMException(message, 'AbortError');
}

function isTransientToolError(msg: string): boolean {
  return /timed out|timeout|econnreset|network error|http 50[0234]|rate limit/i.test(msg);
}

async function runToolWithTimeout(
  toolExecute: ToolExecutor,
  name: PlannerAllowedTool,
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

function resolveTaskInputsFromWorkspace(
  task: PlannerTaskStep,
  workspace: EvidenceWorkspace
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
  const registryRecords = workspace.getByVariableGroup('harbour_registry');

  for (const rec of registryRecords) {
    const harbours = Array.isArray(rec.rawOutput?.harbours)
      ? (rec.rawOutput.harbours as Array<Record<string, unknown>>)
      : [];
    if (harbours.length === 0) continue;

    let match: Record<string, unknown> | undefined;
    if (query) {
      match = harbours.find((h) => {
        const id = typeof h.id === 'string' ? h.id.toLowerCase() : '';
        const name = typeof h.name === 'string' ? h.name.toLowerCase() : '';
        const state = typeof h.state === 'string' ? h.state.toLowerCase() : '';
        return id === query || name.includes(query) || state.includes(query) || query.includes(id);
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

function agentStatusToTaskStatus(status: AgentExecutionResult['status']): ExecutedTaskRecord['status'] {
  if (status === 'insufficient_evidence') return 'unavailable';
  return status;
}

function agentStatusToAvailability(
  status: AgentExecutionResult['status']
): ExecutedTaskRecord['dataAvailability'] {
  switch (status) {
    case 'completed':
      return 'connected';
    case 'partial':
      return 'partial';
    case 'unavailable':
    case 'insufficient_evidence':
      return 'unavailable';
    case 'failed':
      return 'failed';
    case 'skipped':
      return 'skipped';
  }
}

function buildPlannerSystemPrompt(context?: AssistantActiveContext): string {
  const nowUtc = new Date().toISOString();
  const vesselSummary = context?.vesselProfile
    ? ` Vessel Digital Profile: ${context.vesselProfile.name || 'Unnamed'} (${context.vesselProfile.category}, length=${context.vesselProfile.lengthM ?? '?'}m, crew=${context.vesselProfile.crewSize ?? '?'}, hasCitation=${Boolean(context.vesselProfile.documentedLimits.limitSourceCitation.trim())}).`
    : context?.vesselContext
      ? ` Vessel context: ${context.vesselContext}.`
      : '';
  const missionSummary = context?.missionContext
    ? ` Mission Context: ${context.missionContext.departure.label}${context.missionContext.destination ? ` -> ${context.missionContext.destination.label}` : ''}, purpose="${context.missionContext.missionPurpose || 'unspecified'}", window=${context.missionContext.departureTimeIso ?? '?'} to ${context.missionContext.expectedReturnTimeIso ?? '?'}.`
    : '';
  const contextText = context
    ? `Active dashboard location: ${context.locationLabel} (${context.locationKind}${
        context.harbourId ? `, harbourId="${context.harbourId}"` : ''
      }, lat=${context.latitude.toFixed(4)}, lon=${context.longitude.toFixed(4)}). Units: ${
        context.unitSystem
      }.${vesselSummary}${missionSummary}`
    : 'No active dashboard location provided.';

  return [
    'You are the ORCA – SAGAR Autonomous Multi-Agent Planner.',
    `Current UTC time: ${nowUtc}.`,
    contextText,
    '',
    'Return ONLY a valid JSON object matching the required execution plan schema (no prose, no markdown fences).',
    '',
    'Available validated tools delegated to specialized agents:',
    JSON.stringify(ALLOWED_PLANNER_TOOLS),
    '- list_indian_harbours (Marine Data Discovery Agent): { state?: string, priorityRegionOnly?: boolean }. 14 verified harbours (5 Andhra Pradesh priority: vizag, kakinada, machilipatnam, nizampatnam, krishnapatnam; plus veraval, sassoon, malim, mangaluru, kochi, kasimedu, paradip, digha, port-blair).',
    '- get_marine_weather (Weather Intelligence Agent): { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Live Open-Meteo wind, waves, period, SST, air temp, WMO weather, next 6 hours.',
    '- get_ocean_intelligence (Ocean Analytics Agent): { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Ocean model SST, surface currents, SSH/MSL, plus unavailable status for satellite Chlorophyll-a & LAT tide tables.',
    '- get_pfz_advisory (Marine Advisories Agent): { harbourId?: string, harbourQuery?: string }. INCOIS PFZ sector & official links (no live PFZ coordinate API).',
    '',
    'NOTE: Post-evidence collaboration agents (Geospatial Reasoning, Risk Assessment, Route Planning, Visualization, Reporting) run automatically after tool execution with zero extra AI calls when relevant.',
    '',
    'Planning rules:',
    '1. Analyze intent, language (en/te/hi/ta/kn/ml), requestedLocation, timeWindow, vesselContext, and missionPurpose.',
    '2. For fishing/departure/safety questions missing harbour/coordinates (neither in message nor recent turns), set missingCriticalInfo=true, tasks=[], and write 1–2 concise clarificationQuestions in the user\'s language.',
    '3. Decompose multi-part queries into independent parallel tasks (dependsOn: []) wherever possible. Only use dependsOn when a task truly requires output from list_indian_harbours first.',
    '4. Include get_ocean_intelligence for currents, sea level, tides, or chlorophyll-a. Include get_pfz_advisory for fishing zone / PFZ queries.',
    '5. For pure conceptual seamanship questions not requiring live marine data, set requiresLiveData=false and tasks=[].',
    '6. Keep plans minimal and within 6 tasks total. Use IDs "task_1", "task_2", etc.',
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
    `Inspect executed task results and decide whether to add up to ${maxNewTasks} follow-up task(s) to recover from a FIXABLE failure (e.g., unknown harbourId resolved via list_indian_harbours).`,
    'Do NOT replan for honestly unavailable feeds (INCOIS PFZ coordinates, Chlorophyll-a CORS/auth, LAT tide tables, or inland ocean nulls).',
    'Existing task IDs (do NOT reuse): ' + JSON.stringify(existingIds),
    'Return ONLY valid JSON: { "shouldReplan": boolean, "reason": "short factual reason", "tasks": [ ... ] }',
  ].join('\n');
}

function buildSynthesisSystemPrompt(
  detailLevel: AssistantDetailLevel,
  analysis: PlannerIntentAnalysis,
  context?: AssistantActiveContext
): string {
  const styleInstruction =
    detailLevel === 'detailed'
      ? 'Explanation depth: DETAILED (researcher/technical). Include model grid coordinates, spatial/temporal resolution (~0.08° / ~8 km hourly for Open-Meteo Marine), datum conventions (sea_level_height_msl relative to Global MSL vs LAT; current direction heading towards), dataset kind, uncertainty, and licensing/CORS caveats.'
      : 'Explanation depth: SIMPLE (fishermen-friendly). Use short, clear everyday language and bullet points suitable for a phone screen on deck while still citing key numbers, timestamp, data source, and missing data cautions.';

  return [
    'You are the ORCA – SAGAR Reporting Synthesis layer (non-commercial prototype for Indian fishermen).',
    `Respond in the EXACT same language as the user's message (detected code: "${analysis.language}"). Fully support English, Telugu (తెలుగు), Hindi (हिन्दी), Tamil (தமிழ்), Kannada (ಕನ್ನಡ), and Malayalam (മലയാളం).`,
    context
      ? `Active dashboard units: ${context.unitSystem}.${context.vesselContext ? ` Vessel context: ${context.vesselContext}.` : ''}`
      : '',
    styleInstruction,
    '',
    'CRITICAL GROUNDING RULES:',
    '1. Base EVERY numeric claim, condition, coordinate, timestamp, conflict, and URL strictly on the VERIFIED MULTI-AGENT EVIDENCE JSON provided below. Do NOT invent forecasts, wave heights, SST, currents, chlorophyll-a values, tide timings, fishing coordinates, routes, geofences, or official warnings.',
    '2. If any observation CONFLICTS are listed, explicitly report the conflict as unresolved—do not silently choose one value.',
    '3. Explicitly state whether findings are single-source analysis or genuinely corroborated by multiple independent providers. Never present same-provider duplicates as independent corroboration.',
    '4. If any query-specific REQUIRED VARIABLES are missing, stale, misaligned, spatially mismatched, or from an unavailable feed, state that clearly—never treat temperature as evidence for wave height or other missing variables.',
    '5. If Risk Assessment reports insufficient_evidence or notes no validated vessel risk model, NEVER generate a risk rating or safety recommendation.',
    '6. If Route Planning or Geospatial geofencing reports unavailable, explicitly state it is not connected yet.',
    '7. Display timestamps in local Indian Standard Time (IST, UTC+05:30) and note UTC when helpful, clearly distinguishing forecast valid time from retrieval time. Include units, spatial resolution, and uncertainty notes.',
    '8. NEVER declare offshore conditions definitively "safe" or "clear for fishing/departure", and NEVER invent confidence percentages. Remind users to confirm official IMD/INCOIS bulletins, harbour signals, and Coast Guard guidance (1554 / VHF Ch 16).',
    '9. Keep formatting clean (short paragraphs, bullet lists, clickable official URLs, no raw HTML). Do NOT expose internal task IDs or hidden planning steps in your prose.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildInsufficientEvidenceResponse(
  analysis: PlannerIntentAnalysis,
  tasks: ExecutedTaskRecord[],
  reason: 'failed' | 'stale' | 'empty',
  notes: string[]
): string {
  const failedLines = tasks
    .filter((t) => t.status === 'failed')
    .map((t) => `- ${t.label}: ${t.error || t.summary}`);

  const headerByLang: Record<string, Record<'failed' | 'stale' | 'empty', string>> = {
    te: {
      failed: 'ప్రస్తుత సముద్ర డేటా సేకరణ విఫలమైంది. తప్పు సమాచారం ఇవ్వకుండా ఉండటానికి ఎటువంటి ఊహించిన అంచనా విలువలను లేదా రిస్క్ సూచనలను చూపడం లేదు.',
      stale: 'అందుబాటులో ఉన్న డేటా పాతది (stale). ప్రస్తుత సముద్ర పరిస్థితులు లేదా రిస్క్ సూచనలు ఇవ్వడం లేదు.',
      empty: 'తగినంత ప్రత్యక్ష సముద్ర డేటా అందుబాటులో లేదు. ఎటువంటి ఊహించిన విలువలను చూపడం లేదు.',
    },
    hi: {
      failed: 'वर्तमान समुद्री डेटा प्राप्त करने में त्रुटि हुई। बिना प्रमाणित डेटा के कोई अनुमानित मौसम, समुद्र स्थिति या जोखिम सलाह नहीं दी जा रही है।',
      stale: 'उपलब्ध डेटा पुराना है। इसके आधार पर वर्तमान जोखिम या मौसम की सलाह नहीं दी जा रही है।',
      empty: 'पर्याप्त लाइव समुद्री डेटा उपलब्ध नहीं है। कोई अनुमानित जानकारी नहीं दी जा रही है।',
    },
  };

  const defaultHeaders: Record<'failed' | 'stale' | 'empty', string> = {
    failed: 'Unable to retrieve live marine data right now. To avoid providing unsupported information, no weather, wave, risk, or fishing-zone values were generated.',
    stale: 'Available marine observations are stale (older than 24 hours). No current-condition summary or risk guidance was generated from stale data.',
    empty: 'Insufficient verified live marine evidence was returned to answer this request or issue any risk notes. No values were fabricated.',
  };

  const intro = headerByLang[analysis.language]?.[reason] ?? defaultHeaders[reason];
  const details = failedLines.length > 0 ? `\n\n${failedLines.join('\n')}` : '';
  const extra = notes.length > 0 ? `\n\n${notes[notes.length - 1]}` : '';
  const outro =
    analysis.language === 'te'
      ? 'దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి మరియు బయలుదేరే ముందు అధికారిక IMD/INCOIS బులెటిన్లు, హార్బర్ సిగ్నల్స్ లేదా కోస్ట్ గార్డ్ (1554 / VHF Ch 16) సూచనలను ధృవీకరించండి.'
      : 'Please retry shortly and verify official IMD/INCOIS marine bulletins, harbour warning signals, or Coast Guard advisories (1554 / VHF Ch 16) before departure.';

  return `${intro}${details}${extra}\n\n${outro}`;
}

function shouldRunGeospatial(message: string, analysis: PlannerIntentAnalysis, workspace: EvidenceWorkspace): boolean {
  if (/distance|nearest|harbou?r|bearing|geofenc|boundary|imbl|border|km|nm|nautical/i.test(message)) {
    return true;
  }
  return Boolean(analysis.requestedLocation && workspace.getAll().some((r) => r.coordinates !== null));
}

function shouldRunRisk(message: string, analysis: PlannerIntentAnalysis): boolean {
  return (
    analysis.requiresLiveData ||
    /safe|risk|danger|rough|go fishing|depart|sail|trip|warning|caution|భద్ర|ప్రమాద|సముద్ర|వేట/i.test(message)
  );
}

function shouldRunRoute(message: string): boolean {
  return /\b(route|course|path|fuel|optimi[sz]e|waypoint|navigate|navigation|heading to|మార్గం|రూట్)\b/i.test(
    message
  );
}

function shouldRunVisualization(message: string, usableLiveCount: number): boolean {
  if (/chart|graph|plot|map|visual|trend|show on map|మ్యాప్|చార్ట్/i.test(message)) {
    return true;
  }
  return usableLiveCount > 0;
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
  workspace = new EvidenceWorkspace(),
  spatialTemporalConfig,
}: RunAutonomousPlannerParams): Promise<AssistantResponsePayload> {
  const startedAtMs = Date.now();
  const planId = `plan_${crypto.randomBytes(4).toString('hex')}`;
  const limits: PlannerLimitsInfo = { ...PLANNER_LIMITS, ...limitOverrides };

  let llmCallsUsed = 0;
  let toolCallsUsed = 0;
  let replanCount = 0;
  let followUpRequestsExecuted = 0;
  let budgetExhausted = false;
  const notes: string[] = [];

  const deadlineMs = startedAtMs + limits.totalTimeoutMs;
  const remainingMs = () => Math.max(500, deadlineMs - Date.now());
  const checkCancelled = () => {
    if (signal?.aborted) {
      throw createAbortError('Request cancelled.');
    }
  };

  const agentResults: AgentExecutionResult[] = [];
  const taskRecords: ExecutedTaskRecord[] = [];
  const statusByTaskId = new Map<string, AgentExecutionResult['status']>();
  const toolTraces: AssistantToolTrace[] = [];

  const runToolBudgeted = async (
    tool: PlannerAllowedTool,
    args: Record<string, unknown>,
    parentSignal?: AbortSignal
  ): Promise<ExecutedToolResult> => {
    if (toolCallsUsed >= limits.maxToolCalls) {
      budgetExhausted = true;
      throw new Error(`Tool call budget limit (${limits.maxToolCalls}) reached.`);
    }
    toolCallsUsed += 1;

    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= 1; attempt++) {
      checkCancelled();
      const perCallTimeout = Math.min(limits.toolTimeoutMs, remainingMs());
      try {
        const res = await runToolWithTimeout(toolExecute, tool, args, perCallTimeout, parentSignal);
        const errMsg = typeof res.output.error === 'string' ? res.output.error : '';
        if (
          attempt === 0 &&
          res.trace.status === 'error' &&
          isTransientToolError(errMsg) &&
          toolCallsUsed < limits.maxToolCalls
        ) {
          toolCallsUsed += 1;
          continue;
        }
        return res;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError' && parentSignal?.aborted) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('Tool execution failed.');
        if (attempt === 0 && isTransientToolError(lastError.message) && toolCallsUsed < limits.maxToolCalls) {
          toolCallsUsed += 1;
          continue;
        }
        throw lastError;
      }
    }
    throw lastError ?? new Error('Tool execution failed.');
  };

  const executeAgentWaves = async (
    tasks: PlannerTaskStep[],
    waves: string[][],
    round: number,
    analysis: PlannerIntentAnalysis,
    replannedFrom?: string
  ) => {
    const taskById = new Map(tasks.map((t) => [t.id, t]));

    for (let wIdx = 0; wIdx < waves.length; wIdx++) {
      checkCancelled();
      const waveNum = wIdx + 1;

      if (Date.now() >= deadlineMs) {
        budgetExhausted = true;
        notes.push('Total execution time budget reached before remaining waves ran.');
        for (let rem = wIdx; rem < waves.length; rem++) {
          for (const taskId of waves[rem]) {
            const t = taskById.get(taskId);
            if (!t) continue;
            const nowIso = new Date().toISOString();
            const agentDef = AGENT_REGISTRY[getAgentIdForTool(t.tool)];
            statusByTaskId.set(t.id, 'skipped');
            const skippedAgent: AgentExecutionResult = {
              agentId: agentDef.id,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: 'skipped',
              taskId: t.id,
              wave: waveNum,
              dependsOn: t.dependsOn,
              toolsInvoked: [],
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: t.inputs,
              output: {},
              summary: 'Skipped because total time budget expired.',
              evidenceIdsProduced: [],
              followUpRequests: [],
              uncertainty: 'Not executed.',
              limitations: ['Total execution time budget reached.'],
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: t.id,
              tool: t.tool,
              label: t.label,
              purpose: t.purpose,
              dependsOn: t.dependsOn,
              status: 'skipped',
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: t.inputs,
              summary: skippedAgent.summary,
              dataAvailability: 'skipped',
              replannedFrom,
            });
          }
        }
        return;
      }

      const waveIds = waves[wIdx];
      await Promise.all(
        waveIds.map(async (taskId) => {
          const task = taskById.get(taskId);
          if (!task) return;

          const agentId: AgentId = getAgentIdForTool(task.tool);
          const agentDef = AGENT_REGISTRY[agentId];
          const nowIso = new Date().toISOString();

          const failedDeps = task.dependsOn.filter((depId) => {
            const st = statusByTaskId.get(depId);
            return !st || st === 'failed' || st === 'skipped';
          });

          if (failedDeps.length > 0) {
            statusByTaskId.set(task.id, 'skipped');
            const skippedAgent: AgentExecutionResult = {
              agentId,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: 'skipped',
              taskId: task.id,
              wave: waveNum,
              dependsOn: task.dependsOn,
              toolsInvoked: [],
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              output: {},
              summary: `Skipped because prerequisite step (${failedDeps.join(', ')}) failed.`,
              evidenceIdsProduced: [],
              followUpRequests: [],
              uncertainty: 'Dependency failed.',
              limitations: ['Upstream prerequisite did not succeed.'],
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: task.id,
              tool: task.tool,
              label: task.label,
              purpose: task.purpose,
              dependsOn: task.dependsOn,
              status: 'skipped',
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              summary: skippedAgent.summary,
              dataAvailability: 'skipped',
              replannedFrom,
            });
            return;
          }

          if (toolCallsUsed >= limits.maxToolCalls) {
            budgetExhausted = true;
            statusByTaskId.set(task.id, 'skipped');
            const skippedAgent: AgentExecutionResult = {
              agentId,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: 'skipped',
              taskId: task.id,
              wave: waveNum,
              dependsOn: task.dependsOn,
              toolsInvoked: [],
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              output: {},
              summary: `Skipped: tool call budget limit (${limits.maxToolCalls}) reached.`,
              evidenceIdsProduced: [],
              followUpRequests: [],
              uncertainty: 'Budget reached.',
              limitations: ['Strict tool call cap enforced.'],
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: task.id,
              tool: task.tool,
              label: task.label,
              purpose: task.purpose,
              dependsOn: task.dependsOn,
              status: 'skipped',
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              summary: skippedAgent.summary,
              dataAvailability: 'skipped',
              replannedFrom,
            });
            return;
          }

          const resolvedInputs = resolveTaskInputsFromWorkspace(task, workspace);
          const missionCoords =
            resolvedInputs.latitude !== undefined && resolvedInputs.longitude !== undefined
              ? { latitude: resolvedInputs.latitude, longitude: resolvedInputs.longitude }
              : context
                ? { latitude: context.latitude, longitude: context.longitude }
                : null;
          const result = await agentDef.execute({
            taskId: task.id,
            wave: waveNum,
            dependsOn: task.dependsOn,
            inputs: resolvedInputs,
            purpose: task.purpose,
            workspace,
            runTool: runToolBudgeted,
            signal,
            userQuery: message,
            requiresLiveData: analysis.requiresLiveData,
            missionLabel: analysis.requestedLocation ?? context?.locationLabel ?? null,
            missionCoordinates: missionCoords,
            requestedTimeWindow: analysis.timeWindow,
          });

          statusByTaskId.set(task.id, result.status);
          agentResults.push(result);

          const taskStatus = agentStatusToTaskStatus(result.status);
          const availability = agentStatusToAvailability(result.status);
          const evProduced = workspace.getAll().find((e) => result.evidenceIdsProduced.includes(e.id));

          toolTraces.push({
            tool: task.tool,
            label: task.label,
            status:
              result.status === 'failed'
                ? 'error'
                : result.status === 'unavailable' || result.status === 'insufficient_evidence'
                  ? 'unavailable'
                  : 'ok',
            summary: result.summary,
            timestamp: evProduced?.observedAt ?? undefined,
          });

          taskRecords.push({
            id: task.id,
            tool: task.tool,
            label: task.label,
            purpose: task.purpose,
            dependsOn: task.dependsOn,
            status: taskStatus,
            round,
            wave: waveNum,
            durationMs: result.durationMs,
            startedAt: result.startedAt,
            finishedAt: result.finishedAt,
            inputs: resolvedInputs,
            summary: result.summary,
            dataAvailability: availability,
            coordinates: evProduced?.coordinates ?? null,
            source: evProduced?.source,
            timestamp: evProduced?.observedAt ?? undefined,
            error: result.error,
            replannedFrom,
          });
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
        ? `\nPrevious JSON failed strict validation:\n- ${planValidationErrors.join('\n- ')}\nFix those errors and return valid JSON only.`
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

  // --- Handle clarification without invoking data tools or extra LLM calls ---
  if (analysis.missingCriticalInfo && initialTasks.length === 0) {
    const emptyBreakdown = workspace.countEvidenceBreakdown();
    const executionSummary: ExecutionSummary = {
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

    const collaborationSummary: AgentCollaborationSummary = {
      orchestrationId: planId,
      status: 'needs_clarification',
      evidence: emptyBreakdown,
      conflicts: [],
      followUpRequestsExecuted: 0,
      agents: [],
      visualizationSpecs: [],
      notes: executionSummary.notes,
    };

    return {
      reply: analysis.clarificationQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n'),
      detailLevel,
      toolsUsed: [],
      sources: [],
      executionSummary,
      collaborationSummary,
      timestamp: new Date().toISOString(),
      model,
    };
  }

  // --- STAGE 2: Delegate initial tasks to specialized agents in parallel waves ---
  let tasksPlannedCount = initialTasks.length;
  if (initialTasks.length > 0) {
    await executeAgentWaves(initialTasks, initialWaves, 1, analysis);
  }

  // --- STAGE 2B: Execute bounded agent-initiated follow-up evidence requests ---
  const pendingFollowUps = agentResults
    .flatMap((a) => a.followUpRequests)
    .slice(0, Math.max(0, limits.maxToolCalls - toolCallsUsed));

  if (pendingFollowUps.length > 0 && toolCallsUsed < limits.maxToolCalls && Date.now() < deadlineMs - 2000) {
    const req = pendingFollowUps[0];
    followUpRequestsExecuted += 1;
    notes.push(`Agent ${req.requestingAgent} requested follow-up from ${req.targetAgent}: ${req.reason}`);
    const followTask: PlannerTaskStep = {
      id: `fu_${followUpRequestsExecuted}`,
      tool: req.tool,
      label: `Follow-up: ${req.targetAgent}`,
      purpose: req.reason,
      dependsOn: [],
      inputs: req.inputs,
      expectedOutput: 'Follow-up verified evidence',
    };
    tasksPlannedCount += 1;
    await executeAgentWaves([followTask], [[followTask.id]], 2, analysis, req.requestingAgent);
  }

  // --- STAGE 2C: Bounded spatial-temporal retrieval when essential query variables are missing ---
  if (
    analysis.requiresLiveData &&
    toolCallsUsed < limits.maxToolCalls &&
    Date.now() < deadlineMs - 3000
  ) {
    const missionCoordsBase =
      context ? { latitude: context.latitude, longitude: context.longitude } : null;
    const preCheck = workspace.correlate({
      userQuery: message,
      missionLabel: analysis.requestedLocation ?? context?.locationLabel ?? null,
      missionCoordinates: missionCoordsBase,
      requestedTimeWindow: analysis.timeWindow,
      config: spatialTemporalConfig,
    });
    const toolsAlreadyRun = new Set(taskRecords.map((t) => t.tool));
    const missingRequired = preCheck.requiredVariables.filter((v) => v.status === 'missing');
    const knownLocationInputs =
      taskRecords.find(
        (t) => t.inputs.harbourId || (t.inputs.latitude !== undefined && t.inputs.longitude !== undefined)
      )?.inputs ??
      (context?.harbourId
        ? { harbourId: context.harbourId }
        : context
          ? { latitude: context.latitude, longitude: context.longitude }
          : null);

    if (missingRequired.length > 0 && knownLocationInputs) {
      for (const miss of missingRequired) {
        if (toolCallsUsed >= limits.maxToolCalls) break;
        const spec = CANONICAL_VARIABLES[miss.canonicalVariable];
        if (!spec || spec.unavailableFeed) continue;
        const candidateTool = spec.preferredTools.find((t) => !toolsAlreadyRun.has(t));
        if (!candidateTool) continue;

        toolsAlreadyRun.add(candidateTool);
        followUpRequestsExecuted += 1;
        notes.push(
          `Reasoning engine requested bounded follow-up via ${candidateTool} to obtain missing variable "${miss.label}".`
        );
        const autoFollowTask: PlannerTaskStep = {
          id: `fu_req_${followUpRequestsExecuted}`,
          tool: candidateTool,
          label: `Follow-up for ${miss.label}`,
          purpose: `Obtain missing query-required variable: ${miss.label}`,
          dependsOn: [],
          inputs: knownLocationInputs,
          expectedOutput: miss.label,
        };
        tasksPlannedCount += 1;
        await executeAgentWaves([autoFollowTask], [[autoFollowTask.id]], 2, analysis, 'reasoning_engine');
      }
    }
  }

  // --- STAGE 3: Bounded autonomous replanning on fixable failures ---
  const failedTasks = taskRecords.filter((t) => t.status === 'failed');
  if (
    failedTasks.length > 0 &&
    replanCount < limits.maxReplanRounds &&
    llmCallsUsed < limits.maxLlmCalls - 1 &&
    toolCallsUsed < limits.maxToolCalls &&
    Date.now() < deadlineMs - 4000
  ) {
    checkCancelled();
    llmCallsUsed += 1;
    const existingIds = taskRecords.map((t) => t.id);
    const remainingToolBudget = Math.max(0, limits.maxToolCalls - toolCallsUsed);

    const failureSnapshot = taskRecords.map((r) => ({
      id: r.id,
      tool: r.tool,
      status: r.status,
      inputs: r.inputs,
      error: r.error,
      summary: r.summary,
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
        await executeAgentWaves(
          checked.replan.tasks,
          checked.replan.waves,
          3,
          analysis,
          failedTasks[0]?.id
        );
      } else if (checked.valid) {
        notes.push(`Replan check: ${checked.replan.reason}`);
      } else {
        notes.push('Skipped replan: proposed recovery plan failed schema validation.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      notes.push('Skipped replan due to evaluation timeout or service error.');
    }
  }

  // --- STAGE 4: Deterministic Post-Evidence Collaborative Agents (zero extra LLM calls) ---
  const missionCoordsResolved =
    workspace.getAll().find((r) => r.relevantToLiveQuery && r.coordinates !== null)?.coordinates ??
    (context ? { latitude: context.latitude, longitude: context.longitude } : null);
  const missionLabelResolved = analysis.requestedLocation ?? context?.locationLabel ?? null;

  const preCollabBreakdown = workspace.countEvidenceBreakdown({
    missionCoordinates: missionCoordsResolved,
    spatialToleranceKm: spatialTemporalConfig?.spatialToleranceKm,
  });
  const postWaveNum =
    agentResults.reduce((max, r) => Math.max(max, r.wave), 0) + 1;
  const collectedTaskIds = taskRecords.map((t) => t.id);

  const postAgentJobs: AgentId[] = [];
  if (shouldRunGeospatial(message, analysis, workspace)) postAgentJobs.push('geospatial_reasoning');
  if (shouldRunRisk(message, analysis)) postAgentJobs.push('risk_assessment');
  if (shouldRunRoute(message)) postAgentJobs.push('route_planning');
  if (shouldRunVisualization(message, preCollabBreakdown.usableLiveCount)) postAgentJobs.push('visualization');

  let visualizationSpecs: VisualizationSpec[] = [];
  let riskAssessment: VesselRiskAssessment | undefined;

  if (postAgentJobs.length > 0) {
    const postResults = await Promise.all(
      postAgentJobs.map((id) =>
        AGENT_REGISTRY[id].execute({
          taskId: `agent_${id}`,
          wave: postWaveNum,
          dependsOn: collectedTaskIds,
          inputs: {},
          purpose: AGENT_REGISTRY[id].responsibility,
          workspace,
          runTool: runToolBudgeted,
          signal,
          userQuery: message,
          requiresLiveData: analysis.requiresLiveData,
          missionLabel: missionLabelResolved,
          missionCoordinates: missionCoordsResolved,
          requestedTimeWindow: analysis.timeWindow ?? context?.missionContext?.departureTimeIso ?? null,
          vesselProfile: context?.vesselProfile ?? null,
          missionContext: context?.missionContext ?? null,
        })
      )
    );
    for (const r of postResults) {
      agentResults.push(r);
      if (r.agentId === 'visualization' && Array.isArray(r.output.specs)) {
        visualizationSpecs = r.output.specs as VisualizationSpec[];
      }
      if (r.agentId === 'risk_assessment' && r.output.riskAssessment) {
        riskAssessment = r.output.riskAssessment as VesselRiskAssessment;
      }
    }
  }

  // Reporting Agent compiles final evidence & conflict summary
  const reportingResult = await AGENT_REGISTRY.reporting.execute({
    taskId: 'agent_reporting',
    wave: postWaveNum + (postAgentJobs.length > 0 ? 1 : 0),
    dependsOn: agentResults.map((a) => a.taskId),
    inputs: {},
    purpose: AGENT_REGISTRY.reporting.responsibility,
    workspace,
    runTool: runToolBudgeted,
    signal,
    userQuery: message,
    requiresLiveData: analysis.requiresLiveData,
    missionLabel: missionLabelResolved,
    missionCoordinates: missionCoordsResolved,
    requestedTimeWindow: analysis.timeWindow,
  });
  agentResults.push(reportingResult);

  // --- Authoritative Phase 9 Spatial-Temporal Correlation & Evidence Completeness ---
  const correlationReport = workspace.correlate({
    userQuery: message,
    missionLabel: missionLabelResolved,
    missionCoordinates: missionCoordsResolved,
    requestedTimeWindow: analysis.timeWindow,
    config: spatialTemporalConfig,
  });
  const evidenceBreakdown = workspace.countEvidenceBreakdown({
    missionWindow: correlationReport.mission,
  });
  const conflicts = correlationReport.conflicts;
  const evidenceSources = workspace.getSources();

  if (conflicts.length > 0) {
    notes.push(
      `Detected ${conflicts.length} unresolved observation conflict(s) across workspace sources.`
    );
  }
  if (correlationReport.duplicateRecordsExcluded > 0) {
    notes.push(
      `Excluded ${correlationReport.duplicateRecordsExcluded} duplicate observation(s) from the same underlying provider.`
    );
  }
  if (
    correlationReport.requiredVariables.length > 0 &&
    !correlationReport.requiredVariablesSatisfied
  ) {
    const unmet = correlationReport.requiredVariables
      .filter(
        (v) =>
          v.status !== 'supported_single_source' &&
          v.status !== 'corroborated_multi_source'
      )
      .map((v) => `${v.label} (${v.status.replace(/_/g, ' ')})`);
    notes.push(`Unmet required query variables: ${unmet.join(', ')}.`);
  }

  const tasksSucceeded = taskRecords.filter((r) => r.status === 'completed').length;
  const tasksPartial = taskRecords.filter((r) => r.status === 'partial').length;
  const tasksUnavailable = taskRecords.filter((r) => r.status === 'unavailable').length;
  const tasksFailed = taskRecords.filter((r) => r.status === 'failed').length;
  const tasksSkipped = taskRecords.filter((r) => r.status === 'skipped').length;
  const tasksExecuted = tasksSucceeded + tasksPartial + tasksUnavailable + tasksFailed;

  const onlyStaleData =
    evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.staleCount > 0;
  const onlyMisalignedOrSpatialMismatch =
    evidenceBreakdown.usableLiveCount === 0 &&
    evidenceBreakdown.staleCount === 0 &&
    (evidenceBreakdown.misalignedCount > 0 || evidenceBreakdown.spatialMismatchCount > 0);
  const onlyFailedLiveData =
    analysis.requiresLiveData &&
    evidenceBreakdown.usableLiveCount === 0 &&
    evidenceBreakdown.failedCount > 0 &&
    evidenceBreakdown.unavailableCount === 0;
  const liveQueryWithoutAnyEvidence =
    analysis.requiresLiveData &&
    evidenceBreakdown.usableLiveCount === 0 &&
    evidenceBreakdown.unavailableCount === 0 &&
    evidenceBreakdown.staleCount === 0 &&
    !onlyMisalignedOrSpatialMismatch;

  const requiredSpecs = extractRequiredVariables(message);
  const hasAnyConnectedRequiredVar = correlationReport.requiredVariables.some(
    (v) =>
      v.status === 'supported_single_source' ||
      v.status === 'corroborated_multi_source' ||
      v.status === 'conflicting'
  );
  const allRequiredLiveVarsUnavailableFeed =
    requiredSpecs.length > 0 &&
    correlationReport.requiredVariables.every((v) => v.status === 'unavailable_feed');

  let runStatus: ExecutionRunStatus = 'completed';
  if (budgetExhausted && evidenceBreakdown.usableLiveCount === 0) {
    runStatus = 'budget_exhausted';
  } else if (onlyFailedLiveData) {
    runStatus = 'tool_failure';
  } else if (
    onlyStaleData ||
    onlyMisalignedOrSpatialMismatch ||
    liveQueryWithoutAnyEvidence ||
    (requiredSpecs.length > 0 && !correlationReport.requiredVariablesSatisfied)
  ) {
    runStatus = 'partial';
  } else if (
    conflicts.length > 0 ||
    tasksFailed > 0 ||
    tasksPartial > 0 ||
    tasksUnavailable > 0 ||
    evidenceBreakdown.unavailableCount > 0 ||
    evidenceBreakdown.misalignedCount > 0 ||
    evidenceBreakdown.spatialMismatchCount > 0
  ) {
    runStatus = 'partial';
  }

  const collabStatus: AgentCollaborationSummary['status'] =
    runStatus === 'tool_failure'
      ? 'tool_failure'
      : runStatus === 'budget_exhausted'
        ? 'budget_exhausted'
        : onlyStaleData ||
            onlyMisalignedOrSpatialMismatch ||
            (analysis.requiresLiveData &&
              evidenceBreakdown.usableLiveCount === 0 &&
              evidenceBreakdown.unavailableCount === 0) ||
            (analysis.requiresLiveData &&
              requiredSpecs.length > 0 &&
              !hasAnyConnectedRequiredVar &&
              !allRequiredLiveVarsUnavailableFeed)
          ? 'insufficient_evidence'
          : runStatus;

  // --- STAGE 5: Grounded synthesis (with strict no-fabrication failure/stale/mismatch guard) ---
  let finalReply = '';
  if (onlyFailedLiveData || liveQueryWithoutAnyEvidence) {
    notes.push('Refused to generate live data-backed response because zero usable live evidence was returned.');
    finalReply = buildInsufficientEvidenceResponse(
      analysis,
      taskRecords,
      onlyFailedLiveData ? 'failed' : 'empty',
      notes
    );
  } else if (onlyStaleData) {
    notes.push('Refused to generate current-condition or risk guidance from stale evidence (>24h old).');
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, 'stale', notes);
  } else if (onlyMisalignedOrSpatialMismatch) {
    notes.push('Refused to answer live request because available records were outside the requested mission time window or spatial matching tolerance.');
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, 'empty', notes);
  } else if (llmCallsUsed >= limits.maxLlmCalls) {
    budgetExhausted = true;
    runStatus = evidenceBreakdown.usableLiveCount > 0 ? 'partial' : 'budget_exhausted';
    notes.push(`AI call budget limit (${limits.maxLlmCalls}) reached before final narrative synthesis.`);
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, 'empty', notes);
  } else {
    checkCancelled();
    llmCallsUsed += 1;

    const evidenceBundle = workspace.getAll().map((r) => ({
      id: r.id,
      agent: r.producerAgent,
      variableGroup: r.variableGroup,
      source: r.source,
      availability: r.availability,
      freshness: r.freshness,
      observedAt: r.observedAt,
      coordinates: r.coordinates,
      units: r.units,
      uncertainty: r.uncertainty,
      observations: r.observations,
      warnings: r.warnings,
      rawOutput: r.rawOutput,
    }));

    const agentFindings = agentResults
      .filter((a) =>
        ['geospatial_reasoning', 'risk_assessment', 'route_planning', 'visualization', 'reporting'].includes(
          a.agentId
        )
      )
      .map((a) => ({
        agent: a.agentName,
        status: a.status,
        summary: a.summary,
        output: a.output,
        limitations: a.limitations,
      }));

    const synthesisInput = [
      `User question: ${message.trim()}`,
      `Detected analysis: ${JSON.stringify(analysis)}`,
      `Evidence breakdown: ${JSON.stringify(evidenceBreakdown)}`,
      `SPATIAL-TEMPORAL CORRELATION REPORT:\n${JSON.stringify({
        mission: correlationReport.mission,
        corroborationMode: correlationReport.corroborationMode,
        independentSourceCount: correlationReport.independentSourceCount,
        distinctProviders: correlationReport.distinctProviders,
        duplicateRecordsExcluded: correlationReport.duplicateRecordsExcluded,
        requiredVariablesSatisfied: correlationReport.requiredVariablesSatisfied,
        requiredVariables: correlationReport.requiredVariables,
        completeness: correlationReport.completeness,
        trends: correlationReport.trends.map((t) => t.summary),
        limitations: correlationReport.limitations,
      })}`,
      conflicts.length > 0
        ? `UNRESOLVED OBSERVATION CONFLICTS:\n${JSON.stringify(conflicts)}`
        : 'Unresolved observation conflicts: none.',
      `VERIFIED EVIDENCE WORKSPACE:\n${JSON.stringify(evidenceBundle)}`,
      agentFindings.length > 0
        ? `COLLABORATIVE AGENT FINDINGS:\n${JSON.stringify(agentFindings)}`
        : '',
      riskAssessment
        ? `VESSEL-SPECIFIC RISK ASSESSMENT (UNVALIDATED PROTOTYPE, NO SAFETY CLEARANCE):\n${JSON.stringify({
            status: riskAssessment.status,
            statusSummary: riskAssessment.statusSummary,
            safetyClearanceIssued: false,
            hazards: riskAssessment.hazards,
            missingEvidence: riskAssessment.missingEvidence,
            recommendedPrecautions: riskAssessment.recommendedPrecautions,
          })}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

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
    tasks: taskRecords,
    notes,
  };

  const collaborationSummary: AgentCollaborationSummary = {
    orchestrationId: planId,
    status: collabStatus,
    evidence: evidenceBreakdown,
    conflicts,
    followUpRequestsExecuted,
    agents: agentResults,
    visualizationSpecs,
    correlationReport,
    notes,
  };

  return {
    reply: finalReply,
    detailLevel,
    toolsUsed: toolTraces,
    sources: evidenceSources,
    executionSummary,
    collaborationSummary,
    correlationReport,
    riskAssessment,
    timestamp: new Date().toISOString(),
    model,
  };
}
