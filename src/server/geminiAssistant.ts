import { GoogleGenAI } from '@google/genai';
import type {
  AssistantActiveContext,
  AssistantDetailLevel,
  AssistantHistoryTurn,
  AssistantResponsePayload,
  GeminiAuthStatus,
} from '../types/assistant';
import { runAutonomousPlanner, type LlmInvokeOptions } from './autonomousPlanner';
import { PLANNER_LIMITS } from './planSchema';

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const MODEL_NAME_REGEX = /^[a-zA-Z0-9._-]{3,80}$/;
const MAX_TRANSIENT_RETRIES = 1;
const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;

export function getConfiguredModel(): string {
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (envModel && MODEL_NAME_REGEX.test(envModel)) {
    return envModel;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === 'string' && key.trim().length > 0 && key.trim() !== 'MY_GEMINI_API_KEY';
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

let cachedAuthState: {
  status: GeminiAuthStatus;
  modelAvailable: boolean | null;
  message?: string;
  checkedAt: number;
  model: string;
} = {
  status: 'unchecked',
  modelAvailable: null,
  checkedAt: 0,
  model: DEFAULT_GEMINI_MODEL,
};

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

function recordAuthSuccess(model: string) {
  cachedAuthState = {
    status: 'verified',
    modelAvailable: true,
    message: `Authenticated and verified access to model "${model}".`,
    checkedAt: Date.now(),
    model,
  };
}

function recordAuthFailure(model: string, message: string, modelMissing = false) {
  cachedAuthState = {
    status: 'failed',
    modelAvailable: modelMissing ? false : cachedAuthState.modelAvailable,
    message,
    checkedAt: Date.now(),
    model,
  };
}

export async function getGeminiAuthState(forceVerify = false): Promise<{
  configured: boolean;
  authStatus: GeminiAuthStatus;
  modelAvailable: boolean | null;
  authMessage?: string;
  model: string;
}> {
  const model = getConfiguredModel();
  if (!isGeminiConfigured()) {
    return {
      configured: false,
      authStatus: 'unconfigured',
      modelAvailable: null,
      authMessage: 'GEMINI_API_KEY is not configured in server secrets.',
      model,
    };
  }

  const cacheFresh =
    cachedAuthState.model === model &&
    cachedAuthState.status !== 'unchecked' &&
    Date.now() - cachedAuthState.checkedAt < AUTH_CACHE_TTL_MS;

  if (!forceVerify && cacheFresh) {
    return {
      configured: true,
      authStatus: cachedAuthState.status,
      modelAvailable: cachedAuthState.modelAvailable,
      authMessage: cachedAuthState.message,
      model,
    };
  }

  try {
    const ai = getGeminiClient();
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 8000);
    try {
      const modelInfo = await ai.models.get({
        model: model.startsWith('models/') ? model : `models/${model}`,
        config: { abortSignal: controller.signal },
      });
      if (modelInfo?.name) {
        recordAuthSuccess(model);
      } else {
        recordAuthFailure(model, `Model "${model}" could not be confirmed by the API.`, true);
      }
    } finally {
      globalThis.clearTimeout(timer);
    }
  } catch (err) {
    const classified = classifyGeminiError(err);
    const isModelNotFound =
      classified.statusCode === 404 || /not found|unsupported model/i.test(String((err as { message?: string })?.message ?? ''));
    recordAuthFailure(
      model,
      isModelNotFound
        ? `Configured model "${model}" was not found for this API account.`
        : classified.message,
      isModelNotFound
    );
  }

  return {
    configured: true,
    authStatus: cachedAuthState.status,
    modelAvailable: cachedAuthState.modelAvailable,
    authMessage: cachedAuthState.message,
    model,
  };
}

export function classifyGeminiError(err: unknown): {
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

  if (anyErr?.code === 'PLANNER_VALIDATION_FAILED') {
    return { statusCode: 502, code: 'PLANNER_VALIDATION_FAILED', message: rawMessage };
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

  if (status === 404 || /model.*not.?found/i.test(rawMessage)) {
    return {
      statusCode: 502,
      code: 'MODEL_UNAVAILABLE',
      message: `The configured AI model "${getConfiguredModel()}" is not available for this account.`,
    };
  }

  if (status === 400) {
    return {
      statusCode: 400,
      code: 'INVALID_REQUEST',
      message:
        'The AI service rejected the request format. Try shortening your message or clearing the conversation.',
    };
  }

  if (anyErr?.name === 'AbortError' || /abort|timed out|continuationinterrupted/i.test(rawMessage)) {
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
  if (status === 429 || status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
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

/**
 * Invokes Gemini Interactions API using official SDK request cancellation and timeout options:
 * `fetch_options: { signal }` and `timeout_ms`, with SDK internal retries disabled (`maxRetries: 0`)
 * so our planner enforces strict exact API call budgets.
 */
async function callGeminiInteraction(options: LlmInvokeOptions): Promise<string> {
  const ai = getGeminiClient();
  const model = getConfiguredModel();

  const inputSteps: Array<Record<string, unknown>> = [];
  for (const turn of (options.history ?? []).slice(-8)) {
    if (!turn.text.trim()) continue;
    inputSteps.push({
      type: turn.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: turn.text.trim() }],
    });
  }
  inputSteps.push({
    type: 'user_input',
    content: [{ type: 'text', text: options.userInput }],
  });

  const payload = {
    model,
    system_instruction: options.systemInstruction,
    input: inputSteps as unknown as Parameters<GoogleGenAI['interactions']['create']>[0]['input'],
    ...(options.jsonResponse
      ? { response_format: { type: 'text' as const, mime_type: 'application/json' as const } }
      : {}),
    stream: false as const,
    store: false,
  };

  let attempt = 0;
  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException('Request cancelled.', 'AbortError');
    }

    try {
      const interaction = await ai.interactions.create(payload, {
        timeout_ms: options.timeoutMs,
        signal: options.signal,
        maxRetries: 0,
      });

      if (!('steps' in interaction)) {
        throw new Error('Unexpected streaming response received from AI service.');
      }

      recordAuthSuccess(model);
      return typeof interaction.output_text === 'string' ? interaction.output_text : '';
    } catch (err) {
      const status = Number(
        (err as { status?: number; statusCode?: number })?.status ??
          (err as { statusCode?: number })?.statusCode ??
          0
      );
      if (status === 401 || status === 403) {
        recordAuthFailure(model, classifyGeminiError(err).message);
      }
      if (attempt < MAX_TRANSIENT_RETRIES && isTransientError(err) && !options.signal?.aborted) {
        attempt += 1;
        await sleep(800 * attempt, options.signal);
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
  // Confirm API key presence before running planner
  getGeminiClient();
  const model = getConfiguredModel();

  const requestController = new AbortController();
  const timer = globalThis.setTimeout(() => requestController.abort(), PLANNER_LIMITS.totalTimeoutMs);
  const forwardAbort = () => requestController.abort();

  if (signal) {
    if (signal.aborted) {
      globalThis.clearTimeout(timer);
      throw { statusCode: 499, code: 'CANCELLED', message: 'Request cancelled.' };
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    return await runAutonomousPlanner({
      message,
      history,
      detailLevel,
      context,
      signal: requestController.signal,
      model,
      limits: PLANNER_LIMITS,
      llmInvoke: callGeminiInteraction,
    });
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
