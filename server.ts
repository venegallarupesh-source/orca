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
import { getAgentCatalog, AGENT_REGISTRY } from './src/server/agentRegistry';
import { PLANNER_LIMITS } from './src/server/planSchema';
import { EvidenceWorkspace } from './src/server/evidenceWorkspace';
import { executeMarineTool } from './src/server/marineTools';
import {
  assessVesselMissionRisk,
  compareWhatIfScenarios,
} from './src/server/vesselRiskEngine';
import type {
  DocumentedOperationalLimits,
  EquipmentKey,
  MissionContext,
  MissionLocationRef,
  VesselCategory,
  VesselDigitalProfile,
  WhatIfScenarioInput,
} from './src/types/vesselRisk';
import { EQUIPMENT_LABELS } from './src/types/vesselRisk';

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
    vesselProfile: sanitizeVesselProfile(rec.vesselProfile),
    missionContext: sanitizeMissionContext(rec.missionContext),
  };
}

const VALID_VESSEL_CATEGORIES = new Set<VesselCategory>([
  'non_motorized',
  'motorized_frp',
  'mechanized_trawler',
  'gillnetter',
  'longliner',
  'other',
  'unspecified',
]);
const VALID_EQUIPMENT_KEYS = new Set<string>(Object.keys(EQUIPMENT_LABELS));

function asPositiveOrNull(raw: unknown, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > max) return null;
  return raw;
}

function sanitizeEquipmentList(raw: unknown): EquipmentKey[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter((item): item is EquipmentKey => typeof item === 'string' && VALID_EQUIPMENT_KEYS.has(item))
    )
  ).slice(0, 20);
}

function sanitizeDocumentedLimits(raw: unknown): DocumentedOperationalLimits {
  const rec = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    maxWindSpeedKn: asPositiveOrNull(rec.maxWindSpeedKn, 150),
    maxWaveHeightM: asPositiveOrNull(rec.maxWaveHeightM, 30),
    minWavePeriodS: asPositiveOrNull(rec.minWavePeriodS, 40),
    maxCurrentSpeedKmh: asPositiveOrNull(rec.maxCurrentSpeedKmh, 40),
    maxDurationHours: asPositiveOrNull(rec.maxDurationHours, 720),
    maxDistanceOffshoreNm: asPositiveOrNull(rec.maxDistanceOffshoreNm, 500),
    limitSourceCitation:
      typeof rec.limitSourceCitation === 'string' ? rec.limitSourceCitation.trim().slice(0, 240) : '',
  };
}

function sanitizeVesselProfile(raw: unknown): VesselDigitalProfile | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const category: VesselCategory =
    typeof rec.category === 'string' && VALID_VESSEL_CATEGORIES.has(rec.category as VesselCategory)
      ? (rec.category as VesselCategory)
      : 'unspecified';

  return {
    name: typeof rec.name === 'string' ? rec.name.trim().slice(0, 100) : '',
    category,
    lengthM: asPositiveOrNull(rec.lengthM, 200),
    beamM: asPositiveOrNull(rec.beamM, 60),
    draftM: asPositiveOrNull(rec.draftM, 30),
    engineCapacityHp: asPositiveOrNull(rec.engineCapacityHp, 20000),
    crewSize: asPositiveOrNull(rec.crewSize, 500),
    fuelCapacityL: asPositiveOrNull(rec.fuelCapacityL, 200000),
    communicationEquipment: sanitizeEquipmentList(rec.communicationEquipment),
    navigationEquipment: sanitizeEquipmentList(rec.navigationEquipment),
    safetyEquipment: sanitizeEquipmentList(rec.safetyEquipment),
    documentedLimits: sanitizeDocumentedLimits(rec.documentedLimits),
  };
}

function sanitizeLocationRef(raw: unknown): MissionLocationRef | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const lat = typeof rec.latitude === 'number' && Number.isFinite(rec.latitude) ? rec.latitude : null;
  const lon = typeof rec.longitude === 'number' && Number.isFinite(rec.longitude) ? rec.longitude : null;
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    harbourId:
      typeof rec.harbourId === 'string' && rec.harbourId.trim() ? rec.harbourId.trim().slice(0, 64) : undefined,
    label: typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim().slice(0, 120) : 'Selected coordinate',
    latitude: lat,
    longitude: lon,
  };
}

function sanitizeMissionContext(raw: unknown): MissionContext | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const departure = sanitizeLocationRef(rec.departure);
  if (!departure) return undefined;
  return {
    departure,
    destination: sanitizeLocationRef(rec.destination),
    missionPurpose:
      typeof rec.missionPurpose === 'string' ? rec.missionPurpose.trim().slice(0, 160) : '',
    departureTimeIso:
      typeof rec.departureTimeIso === 'string' && rec.departureTimeIso.trim()
        ? rec.departureTimeIso.trim().slice(0, 40)
        : null,
    expectedReturnTimeIso:
      typeof rec.expectedReturnTimeIso === 'string' && rec.expectedReturnTimeIso.trim()
        ? rec.expectedReturnTimeIso.trim().slice(0, 40)
        : null,
    notes: typeof rec.notes === 'string' ? rec.notes.trim().slice(0, 400) : undefined,
  };
}

async function evaluateLiveMissionRisk(
  vessel: VesselDigitalProfile | null,
  mission: MissionContext | null,
  signal?: AbortSignal
) {
  const workspace = new EvidenceWorkspace();
  const targetCoords = mission?.departure ?? null;

  if (targetCoords) {
    const toolArgs = targetCoords.harbourId
      ? { harbourId: targetCoords.harbourId }
      : { latitude: targetCoords.latitude, longitude: targetCoords.longitude };
    const requestedWindow = mission?.departureTimeIso ?? null;

    await Promise.all([
      AGENT_REGISTRY.weather_intelligence.execute({
        taskId: 'risk_weather',
        wave: 1,
        dependsOn: [],
        inputs: toolArgs,
        purpose: 'Fetch weather evidence for mission risk assessment',
        workspace,
        runTool: (tool, args, sig) => executeMarineTool(tool, args, sig),
        signal,
        userQuery: 'wind waves wave period sea surface temperature',
        requiresLiveData: true,
        missionLabel: targetCoords.label,
        missionCoordinates: { latitude: targetCoords.latitude, longitude: targetCoords.longitude },
        requestedTimeWindow: requestedWindow,
      }),
      AGENT_REGISTRY.ocean_analytics.execute({
        taskId: 'risk_ocean',
        wave: 1,
        dependsOn: [],
        inputs: toolArgs,
        purpose: 'Fetch ocean current evidence for mission risk assessment',
        workspace,
        runTool: (tool, args, sig) => executeMarineTool(tool, args, sig),
        signal,
        userQuery: 'ocean currents sea level',
        requiresLiveData: true,
        missionLabel: targetCoords.label,
        missionCoordinates: { latitude: targetCoords.latitude, longitude: targetCoords.longitude },
        requestedTimeWindow: requestedWindow,
      }),
    ]);
  }

  const correlationReport = workspace.correlate({
    userQuery: 'wind waves wave period ocean currents sea surface temperature',
    missionLabel: targetCoords?.label ?? null,
    missionCoordinates: targetCoords
      ? { latitude: targetCoords.latitude, longitude: targetCoords.longitude }
      : null,
    requestedTimeWindow: mission?.departureTimeIso ?? null,
  });

  const assessment = assessVesselMissionRisk({
    vessel,
    mission,
    correlationReport,
  });

  return { assessment, correlationReport };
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

  // Deterministic live Vessel-Specific Risk Assessment & What-If Scenario endpoint (zero LLM quota)
  app.post('/api/risk/assess', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ipKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ipKey)) {
      res.status(429).json({
        error: 'Too many requests in a short window. Please wait a minute before trying again.',
        code: 'LOCAL_RATE_LIMIT',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const vessel = sanitizeVesselProfile(body.vesselProfile) ?? null;
    const mission = sanitizeMissionContext(body.missionContext) ?? null;
    const rawScenario = body.whatIfScenario as WhatIfScenarioInput | undefined;

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    try {
      const baseline = await evaluateLiveMissionRisk(vessel, mission, abortController.signal);
      let comparison = null;
      let scenarioAssessment = null;

      if (rawScenario && typeof rawScenario === 'object' && mission) {
        const cleanScenarioIso = (raw: unknown, fallback: string | null): string | null => {
          if (raw === undefined) return fallback;
          if (raw === null || raw === '') return null;
          return typeof raw === 'string' && raw.trim().length <= 64 ? raw.trim() : fallback;
        };
        const scenMission: MissionContext = {
          ...mission,
          departure: sanitizeLocationRef(rawScenario.departure) ?? mission.departure,
          destination:
            rawScenario.destination !== undefined
              ? sanitizeLocationRef(rawScenario.destination)
              : mission.destination,
          departureTimeIso: cleanScenarioIso(
            rawScenario.departureTimeIso,
            mission.departureTimeIso
          ),
          expectedReturnTimeIso: cleanScenarioIso(
            rawScenario.expectedReturnTimeIso,
            mission.expectedReturnTimeIso
          ),
        };
        const scenVessel: VesselDigitalProfile | null = vessel
          ? {
              ...vessel,
              ...sanitizeVesselProfile({ ...vessel, ...(rawScenario.vesselOverrides ?? {}) }),
              documentedLimits: sanitizeDocumentedLimits({
                ...vessel.documentedLimits,
                ...(rawScenario.vesselOverrides?.documentedLimits ?? {}),
                ...(rawScenario.documentedLimitOverrides ?? {}),
              }),
            }
          : null;

        const scenEval = await evaluateLiveMissionRisk(
          scenVessel,
          scenMission,
          abortController.signal
        );
        scenarioAssessment = scenEval.assessment;
        comparison = compareWhatIfScenarios(
          'Baseline mission',
          baseline.assessment,
          typeof rawScenario.label === 'string' && rawScenario.label.trim()
            ? rawScenario.label.trim().slice(0, 80)
            : 'What-if scenario',
          scenEval.assessment
        );
      }

      if (!res.writableEnded) {
        res.json({
          assessment: baseline.assessment,
          correlationReport: baseline.correlationReport,
          scenarioAssessment,
          comparison,
        });
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) return;
      const msg = err instanceof Error ? err.message : 'Unable to evaluate mission risk right now.';
      res.status(502).json({ error: msg, code: 'RISK_ASSESSMENT_ERROR' });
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
