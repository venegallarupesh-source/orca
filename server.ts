import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AssistantActiveContext,
  AssistantDetailLevel,
  AssistantHistoryTurn,
  AssistantStatusResponse,
} from './src/types/assistant';
import {
  getConfiguredModel,
  getGeminiAuthState,
  isGeminiConfigured,
  runMarineAssistant,
} from './src/server/geminiAssistant';
import { getAgentCatalog } from './src/server/agentRegistry';
import { PLANNER_LIMITS } from './src/server/planSchema';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 12;
const MAX_HISTORY_TURN_CHARS = 4000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const requestLogByIp = new Map<string, number[]>();

function isRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (requestLogByIp.get(ipKey) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    requestLogByIp.set(ipKey, timestamps);
    return true;
  }
  timestamps.push(now);
  requestLogByIp.set(ipKey, timestamps);
  return false;
}

function sanitizeHistory(raw: unknown): AssistantHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AssistantHistoryTurn[] = [];
  for (const entry of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const role = rec.role === 'user' || rec.role === 'assistant' ? rec.role : null;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!role || !text) continue;
    cleaned.push({ role, text: text.slice(0, MAX_HISTORY_TURN_CHARS) });
  }
  return cleaned;
}

function sanitizeContext(raw: unknown): AssistantActiveContext | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const lat = typeof rec.latitude === 'number' && Number.isFinite(rec.latitude) ? rec.latitude : null;
  const lon = typeof rec.longitude === 'number' && Number.isFinite(rec.longitude) ? rec.longitude : null;
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return undefined;
  }

  const locationLabel =
    typeof rec.locationLabel === 'string' && rec.locationLabel.trim().length > 0
      ? rec.locationLabel.trim().slice(0, 120)
      : 'Selected location';
  const locationKind =
    rec.locationKind === 'harbour' || rec.locationKind === 'gps' || rec.locationKind === 'point'
      ? rec.locationKind
      : 'point';
  const unitSystem = rec.unitSystem === 'metric' ? 'metric' : 'nautical';
  const harbourId =
    typeof rec.harbourId === 'string' && rec.harbourId.trim().length > 0
      ? rec.harbourId.trim().slice(0, 64)
      : undefined;
  const vesselContext =
    typeof rec.vesselContext === 'string' && rec.vesselContext.trim().length > 0
      ? rec.vesselContext.trim().slice(0, 200)
      : undefined;

  return {
    locationLabel,
    locationKind,
    harbourId,
    latitude: lat,
    longitude: lon,
    unitSystem,
    vesselContext,
  };
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/assistant/status', async (req: Request, res: Response) => {
    const forceVerify = req.query.verify === '1';
    const auth = await getGeminiAuthState(forceVerify);
    const status: AssistantStatusResponse = {
      configured: auth.configured,
      authStatus: auth.authStatus,
      modelAvailable: auth.modelAvailable,
      authMessage: auth.authMessage,
      model: auth.model || getConfiguredModel(),
      prototype: true,
      supportedLanguages: [
        'English',
        'Telugu (తెలుగు)',
        'Hindi (हिन्दी)',
        'Tamil (தமிழ்)',
        'Kannada (ಕನ್ನಡ)',
        'Malayalam (മലയാളం)',
      ],
      connectedFeeds: [
        'Open-Meteo Weather & Marine Forecast API (non-commercial tier, CC BY 4.0)',
        'Open-Meteo Marine Physics Model (SST, ocean currents, sea level height MSL)',
        'ORCA – SAGAR Verified Indian Harbour Registry (14 harbours)',
      ],
      unavailableFeeds: [
        'INCOIS Live PFZ Coordinate API (official portal links only; authorization/MoU required)',
        'Live Satellite Chlorophyll-a (CORS blocked / account token required)',
        'Official Indian Port Tide Tables (LAT datum API not connected)',
        'Live Cyclone & Rough-Sea Warning Feed (not connected)',
      ],
      plannerLimits: PLANNER_LIMITS,
      agentCatalog: getAgentCatalog(),
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(status);
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');

    const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Too many requests in a short window. Please wait a minute before asking again.',
        code: 'LOCAL_RATE_LIMIT',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!rawMessage) {
      res.status(400).json({
        error: 'Enter a question before sending.',
        code: 'EMPTY_MESSAGE',
      });
      return;
    }

    if (rawMessage.length > MAX_MESSAGE_CHARS) {
      res.status(400).json({
        error: `Please keep each message under ${MAX_MESSAGE_CHARS} characters.`,
        code: 'MESSAGE_TOO_LONG',
      });
      return;
    }

    const detailLevel: AssistantDetailLevel =
      body?.detailLevel === 'detailed' ? 'detailed' : 'simple';
    const history = sanitizeHistory(body?.history);
    const context = sanitizeContext(body?.context);

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    try {
      const result = await runMarineAssistant({
        message: rawMessage,
        history,
        detailLevel,
        context,
        signal: abortController.signal,
      });

      if (!res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }
      const typed = err as { statusCode?: number; code?: string; message?: string };
      const statusCode =
        typeof typed?.statusCode === 'number' && typed.statusCode >= 400 && typed.statusCode < 600
          ? typed.statusCode
          : 502;
      const code = typeof typed?.code === 'string' ? typed.code : 'UPSTREAM_ERROR';
      const safeMessage =
        typeof typed?.message === 'string' && typed.message.trim().length > 0
          ? typed.message
          : 'Unable to complete the AI request right now. No simulated response was generated.';

      res.status(statusCode).json({ error: safeMessage, code });
    } finally {
      res.off('close', onClose);
    }
  });

  // Catch malformed JSON payloads cleanly
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (err && err.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Invalid JSON request payload.', code: 'BAD_JSON' });
        return;
      }
      next(err);
    }
  );

  // Unknown API route guard so SPA fallback never masks /api/* mistakes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  if (IS_PRODUCTION) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ORCA – SAGAR server listening on http://localhost:${PORT} (AI configured: ${isGeminiConfigured()})`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start ORCA – SAGAR server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
