import { GoogleGenAI } from '@google/genai';
import type {
  AssistantActiveContext,
  AssistantDetailLevel,
  AssistantHistoryTurn,
  AssistantResponsePayload,
  AssistantToolTrace,
} from '../types/assistant';
import { executeMarineTool, MARINE_TOOL_DECLARATIONS } from './marineTools';

export const GEMINI_MODEL = 'gemini-helium';
const MAX_TOOL_ROUNDS = 4;
const MAX_TRANSIENT_RETRIES = 1;
const REQUEST_TIMEOUT_MS = 45000;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === 'string' && key.trim().length > 0 && key.trim() !== 'MY_GEMINI_API_KEY';
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!key || key === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add a valid key in Settings > Secrets to enable the live assistant.'
    );
    (err as Error & { statusCode?: number; code?: string }).statusCode = 503;
    (err as Error & { statusCode?: number; code?: string }).code = 'API_KEY_MISSING';
    throw err;
  }

  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = key;
  }
  return cachedClient;
}

function buildSystemInstruction(
  detailLevel: AssistantDetailLevel,
  context?: AssistantActiveContext
): string {
  const nowUtc = new Date().toISOString();
  const contextLine = context
    ? `Active dashboard location: ${context.locationLabel} (${context.locationKind}${
        context.harbourId ? `, harbourId="${context.harbourId}"` : ''
      }, lat=${context.latitude.toFixed(4)}, lon=${context.longitude.toFixed(4)}). Preferred units: ${
        context.unitSystem
      }.${context.vesselContext ? ` User vessel context: ${context.vesselContext}.` : ''}`
    : 'No active dashboard harbour or coordinates supplied yet.';

  const styleInstruction =
    detailLevel === 'detailed'
      ? 'Explanation depth: DETAILED (researcher/technical). Include model grid coordinates, spatial/temporal resolution (~0.08° / ~8 km hourly for Open-Meteo Marine), datum conventions (sea_level_height_msl relative to Global MSL vs LAT; current direction heading towards), dataset kind distinctions (model forecast vs satellite observation vs historical archive), uncertainty, and licensing/CORS caveats.'
      : 'Explanation depth: SIMPLE (fishermen-friendly). Use short, clear, everyday words and bullet points suitable for a phone screen on deck. Avoid dense jargon while still clearly stating wind, waves, sea temperature, timestamp, data source, and any missing data or caution.';

  return [
    'You are the ORCA – SAGAR marine intelligence assistant, built as a non-commercial prototype for Indian fishermen.',
    `Current server time (UTC): ${nowUtc}.`,
    contextLine,
    styleInstruction,
    '',
    'CRITICAL RULES:',
    '1. LANGUAGE MATCHING: Automatically detect the language of the user message and reply in that exact same language. You fully support English, Telugu (తెలుగు), Hindi (हिन्दी), Tamil (தமிழ்), Kannada (ಕನ್ನಡ), and Malayalam (മലയാളం). Keep proper nouns (like Open-Meteo, INCOIS, IMD, Visakhapatnam) and numeric units clear and accurate.',
    '2. CONTEXT & INTENT: Understand intent, requested location, time window, mission purpose, and vessel type/context across multi-turn follow-ups. If the user asks about fishing/voyage conditions without specifying a location (and none is clearly implied by context or active harbour) OR asks a trip-specific question missing essential details (such as boat type/size or departure window), ask 1–2 brief clarifying questions rather than guessing.',
    '3. LIVE DATA BEFORE ANSWERING: Whenever a question depends on current/upcoming weather, wind, waves, SST, ocean currents, sea level height, chlorophyll-a, tides, or PFZ advisories, you MUST invoke the appropriate validated tool(s) first before answering. Do not answer from memory.',
    '4. ZERO FABRICATION: Never invent weather forecasts, wave heights, fishing zone coordinates, chlorophyll-a values, port tide timings, cyclone tracks, or satellite observations. If a value is null or a feed is unavailable/CORS-blocked/auth-required (such as live INCOIS PFZ coordinates, satellite chlorophyll-a, or official LAT port tide tables), clearly state that it is unavailable and why.',
    '5. CITE METADATA: In every data-backed response, include the data source name, forecast/observation timestamp (with timezone), units, uncertainty/model-resolution note, and missing-data limitations.',
    '6. NO SAFETY CLEARANCE: NEVER declare offshore conditions definitively "safe" or "clear for fishing/departure". Present the observed/forecast numbers neutrally and remind users to confirm official IMD/INCOIS marine bulletins, harbour warning signals, and local Coast Guard advisories (1554 / VHF Ch 16) before sailing.',
    '7. HONEST PROTOTYPE SCOPE: Clearly distinguish connected feeds (Open-Meteo Weather & Marine APIs, non-commercial free tier CC BY 4.0) from unavailable/unconnected feeds (INCOIS live PFZ API, live satellite Chlorophyll-a, official port LAT tide tables, live cyclone warnings). Provide verified official INCOIS URLs when returned by get_pfz_advisory.',
    '8. Keep formatting clean and readable: short paragraphs, simple bullet lists, no raw HTML tags, and do not mention internal tool names or developer terms to the user.',
  ].join('\n');
}

function classifyGeminiError(err: unknown): {
  statusCode: number;
  code: string;
  message: string;
} {
  const anyErr = err as {
    name?: string;
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
  };
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);
  const rawMessage = typeof anyErr?.message === 'string' ? anyErr.message : '';

  if (anyErr?.code === 'API_KEY_MISSING') {
    return { statusCode: 503, code: 'API_KEY_MISSING', message: rawMessage };
  }

  if (status === 429 || /quota|rate.?limit|resource_exhausted/i.test(rawMessage)) {
    return {
      statusCode: 429,
      code: 'QUOTA_EXCEEDED',
      message:
        'Free-tier AI quota or rate limit was reached. Wait a moment and try again. No simulated response was generated.',
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    /api.?key|permission.?denied|unauthenticated/i.test(rawMessage)
  ) {
    return {
      statusCode: 502,
      code: 'AUTH_ERROR',
      message:
        'The server AI API key was rejected or lacks permission. Verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (status === 400) {
    return {
      statusCode: 400,
      code: 'INVALID_REQUEST',
      message: 'The AI service rejected the request format. Try shortening your message or clearing the conversation.',
    };
  }

  if (anyErr?.name === 'AbortError' || /abort|timed out/i.test(rawMessage)) {
    return {
      statusCode: 504,
      code: 'TIMEOUT_OR_CANCELLED',
      message: 'The request timed out or was cancelled before a reply arrived.',
    };
  }

  return {
    statusCode: 502,
    code: 'UPSTREAM_ERROR',
    message:
      'Unable to reach the AI service right now. Check connectivity and retry. No simulated response was generated.',
  };
}

function isTransientError(err: unknown): boolean {
  const anyErr = err as { status?: number; statusCode?: number; message?: string };
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);
  if (status === 429 || status === 400 || status === 401 || status === 403) return false;
  if (status === 500 || status === 503 || status === 504) return true;
  return /unavailable|overloaded|internal error|econnreset/i.test(anyErr?.message ?? '');
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(resolve, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Request cancelled.', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        globalThis.clearTimeout(timer);
        reject(new DOMException('Request cancelled.', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function createInteractionWithRetry(
  ai: GoogleGenAI,
  payload: Parameters<GoogleGenAI['interactions']['create']>[0],
  signal?: AbortSignal
) {
  let attempt = 0;
  while (true) {
    if (signal?.aborted) {
      throw new DOMException('Request cancelled.', 'AbortError');
    }
    try {
      return await ai.interactions.create(payload);
    } catch (err) {
      if (attempt < MAX_TRANSIENT_RETRIES && isTransientError(err) && !signal?.aborted) {
        attempt += 1;
        await sleep(900 * attempt, signal);
        continue;
      }
      throw err;
    }
  }
}

export interface RunAssistantParams {
  message: string;
  history: AssistantHistoryTurn[];
  detailLevel: AssistantDetailLevel;
  context?: AssistantActiveContext;
  signal?: AbortSignal;
}

export async function runMarineAssistant({
  message,
  history,
  detailLevel,
  context,
  signal,
}: RunAssistantParams): Promise<AssistantResponsePayload> {
  const ai = getGeminiClient();
  const systemInstruction = buildSystemInstruction(detailLevel, context);

  const timeoutController = new AbortController();
  const timer = globalThis.setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = () => timeoutController.abort();
  if (signal) {
    if (signal.aborted) {
      globalThis.clearTimeout(timer);
      throw { statusCode: 499, code: 'CANCELLED', message: 'Request cancelled.' };
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  const toolsUsed: AssistantToolTrace[] = [];
  const sourceSet = new Set<string>();

  try {
    // Build stateless turn history preserving prior user/assistant exchanges
    // without storing user chats on the API server (`store: false`).
    const conversationSteps: Array<Record<string, unknown>> = [];

    for (const turn of history.slice(-10)) {
      if (!turn.text.trim()) continue;
      if (turn.role === 'user') {
        conversationSteps.push({
          type: 'user_input',
          content: [{ type: 'text', text: turn.text.trim() }],
        });
      } else {
        conversationSteps.push({
          type: 'model_output',
          content: [{ type: 'text', text: turn.text.trim() }],
        });
      }
    }

    conversationSteps.push({
      type: 'user_input',
      content: [{ type: 'text', text: message.trim() }],
    });

    let lastOutputText = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const interaction = await createInteractionWithRetry(
        ai,
        {
          model: GEMINI_MODEL,
          system_instruction: systemInstruction,
          input: conversationSteps as unknown as Parameters<
            GoogleGenAI['interactions']['create']
          >[0]['input'],
          tools: MARINE_TOOL_DECLARATIONS,
          stream: false,
          store: false,
        },
        timeoutController.signal
      );

      if (!('steps' in interaction)) {
        throw new Error('Unexpected streaming response received from AI service.');
      }

      const steps = interaction.steps ?? [];
      const functionCalls = steps.filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> =>
          step.type === 'function_call'
      );

      if (typeof interaction.output_text === 'string' && interaction.output_text.trim().length > 0) {
        lastOutputText = interaction.output_text.trim();
      }

      if (functionCalls.length === 0) {
        break;
      }

      // Execute all requested marine tools in parallel with validated arguments
      const toolResults = await Promise.all(
        functionCalls.map(async (call) => {
          const executed = await executeMarineTool(
            call.name,
            call.arguments,
            timeoutController.signal
          );
          toolsUsed.push(executed.trace);
          for (const src of executed.sources) {
            sourceSet.add(src);
          }
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(executed.output),
          };
        })
      );

      // Append exact model steps (preserving thought signatures + calls) and results
      conversationSteps.push(...(steps as unknown as Array<Record<string, unknown>>));
      conversationSteps.push(...(toolResults as unknown as Array<Record<string, unknown>>));
    }

    if (!lastOutputText) {
      const err = new Error(
        'The AI service did not return a text answer after checking available marine tools. Please rephrase your question.'
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 502;
      (err as Error & { statusCode?: number; code?: string }).code = 'EMPTY_RESPONSE';
      throw err;
    }

    return {
      reply: lastOutputText,
      detailLevel,
      toolsUsed,
      sources: Array.from(sourceSet),
      timestamp: new Date().toISOString(),
      model: GEMINI_MODEL,
    };
  } catch (err) {
    const anyErr = err as { statusCode?: number; code?: string; message?: string };
    if (anyErr?.code === 'EMPTY_RESPONSE' || anyErr?.code === 'CANCELLED') {
      throw anyErr;
    }
    throw classifyGeminiError(err);
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}
