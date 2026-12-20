import { INDIAN_HARBOURS } from '../data/platformContent';
import type {
  AgentCatalogEntry,
  AgentExecutionResult,
  AgentId,
  FollowUpEvidenceRequest,
  VisualizationSpec,
} from '../types/agents';
import type { PlannerAllowedTool, PlannerTaskInputs } from '../types/assistant';
import type { ExecutedToolResult } from './marineTools';
import { classifyEvidenceFreshness, type EvidenceWorkspace } from './evidenceWorkspace';
import {
  bearingDeg,
  buildTemporalMetadata,
  haversineKm,
  parseMissionTimeWindow,
} from './spatialTemporalEngine';

export type AgentToolRunner = (
  tool: PlannerAllowedTool,
  args: Record<string, unknown>,
  signal?: AbortSignal
) => Promise<ExecutedToolResult>;

export interface AgentExecutionContext {
  taskId: string;
  wave: number;
  dependsOn: string[];
  inputs: PlannerTaskInputs;
  purpose: string;
  workspace: EvidenceWorkspace;
  runTool: AgentToolRunner;
  signal?: AbortSignal;
  userQuery: string;
  requiresLiveData: boolean;
  missionLabel?: string | null;
  missionCoordinates?: { latitude: number; longitude: number } | null;
  requestedTimeWindow?: string | null;
}

export interface MarineAgentDefinition {
  id: AgentId;
  name: string;
  responsibility: string;
  permittedTools: PlannerAllowedTool[];
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  capabilitiesAvailable: boolean;
  executionMode: 'deterministic_tool' | 'deterministic_analysis';
  execute: (ctx: AgentExecutionContext) => Promise<AgentExecutionResult>;
}

const TOOL_TO_AGENT_MAP: Record<PlannerAllowedTool, AgentId> = {
  list_indian_harbours: 'data_discovery',
  get_marine_weather: 'weather_intelligence',
  get_ocean_intelligence: 'ocean_analytics',
  get_pfz_advisory: 'marine_advisories',
};

export function getAgentIdForTool(tool: PlannerAllowedTool): AgentId {
  return TOOL_TO_AGENT_MAP[tool];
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

function extractCoordinates(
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

function makeBaseResult(
  agent: MarineAgentDefinition,
  ctx: AgentExecutionContext,
  startedAt: string,
  t0: number
): Omit<AgentExecutionResult, 'status' | 'output' | 'summary' | 'evidenceIdsProduced'> {
  return {
    agentId: agent.id,
    agentName: agent.name,
    role: agent.responsibility,
    taskId: ctx.taskId,
    wave: ctx.wave,
    dependsOn: ctx.dependsOn,
    toolsInvoked: [],
    durationMs: Date.now() - t0,
    startedAt,
    finishedAt: new Date().toISOString(),
    inputs: ctx.inputs,
    followUpRequests: [],
    uncertainty: '',
    limitations: [],
  };
}

function buildUnknownHarbourFollowUp(
  requestingAgent: AgentId,
  ctx: AgentExecutionContext,
  errorText: string
): FollowUpEvidenceRequest[] {
  if (!/unknown harbourId|missing location/i.test(errorText)) return [];
  return [
    {
      id: `req_${ctx.taskId}_harbours`,
      requestingAgent,
      targetAgent: 'data_discovery',
      tool: 'list_indian_harbours',
      inputs: {},
      reason: 'Resolve unknown or missing harbour ID against verified Indian harbour registry.',
    },
  ];
}

// ---------------- 1. Marine Data Discovery Agent ----------------
const dataDiscoveryAgent: MarineAgentDefinition = {
  id: 'data_discovery',
  name: 'Marine Data Discovery Agent',
  responsibility: 'Discovers verified Indian fishing harbours, sectors, and coordinate references.',
  permittedTools: ['list_indian_harbours'],
  inputSchema: { type: 'object', properties: { state: { type: 'string' }, priorityRegionOnly: { type: 'boolean' } } },
  outputSchema: { type: 'object', properties: { count: { type: 'number' }, harbours: { type: 'array' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_tool',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const res = await ctx.runTool('list_indian_harbours', toToolArgs(ctx.inputs), ctx.signal);
    const ev = ctx.workspace.add({
      producerAgent: this.id,
      tool: 'list_indian_harbours',
      variableGroup: 'harbour_registry',
      label: 'Verified Indian Harbour Registry',
      source: 'ORCA – SAGAR Harbour Registry',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      coordinates: null,
      units: {},
      uncertainty: 'Static verified harbour coordinate reference (not live sea observation).',
      relevantToLiveQuery: false,
      observations: { harbourCount: typeof res.output.count === 'number' ? res.output.count : 0 },
      warnings: [],
      rawOutput: res.output,
    });

    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: 'completed',
      toolsInvoked: ['list_indian_harbours'],
      output: res.output,
      summary: res.trace.summary,
      evidenceIdsProduced: [ev.id],
      uncertainty: 'Static registry metadata; does not represent live sea conditions.',
      limitations: ['Covers 14 verified coastal harbours (Andhra Pradesh prioritized).'],
    };
  },
};

// ---------------- 2. Weather Intelligence Agent ----------------
const weatherIntelligenceAgent: MarineAgentDefinition = {
  id: 'weather_intelligence',
  name: 'Weather Intelligence Agent',
  responsibility: 'Retrieves live atmospheric wind, weather condition, air temp, waves, wave period, and SST.',
  permittedTools: ['get_marine_weather'],
  inputSchema: { type: 'object', properties: { harbourId: { type: 'string' }, latitude: { type: 'number' }, longitude: { type: 'number' } } },
  outputSchema: { type: 'object', properties: { current: { type: 'object' }, nextHours: { type: 'array' }, missingDataWarnings: { type: 'array' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_tool',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool('get_marine_weather', toToolArgs(ctx.inputs), ctx.signal);
      const outStatus = typeof res.output.status === 'string' ? res.output.status : '';
      const isErr = res.trace.status === 'error' || outStatus === 'error';
      const coords = extractCoordinates(res.output);
      const current = (res.output.current ?? {}) as Record<string, unknown>;
      const warnings = Array.isArray(res.output.missingDataWarnings)
        ? res.output.missingDataWarnings.filter((w): w is string => typeof w === 'string')
        : [];
      const forecastTime = typeof res.output.forecastTime === 'string' ? res.output.forecastTime : null;
      const sourceTimezone = typeof res.output.timezone === 'string' ? res.output.timezone : null;
      const fetchedAtUtc =
        typeof res.output.fetchedAtUtc === 'string' ? res.output.fetchedAtUtc : new Date().toISOString();
      const missionWin = parseMissionTimeWindow(
        ctx.requestedTimeWindow,
        Date.now(),
        ctx.missionLabel ?? null,
        ctx.missionCoordinates ?? coords
      );
      const temporal = buildTemporalMetadata({
        forecastValidTime: forecastTime,
        retrievedAt: fetchedAtUtc,
        sourceTimezone,
      });
      const freshness = classifyEvidenceFreshness(temporal.primaryTimeUtc, Date.now(), {
        sourceTimezone,
        missionWindow: missionWin,
      });

      const observations: Record<string, unknown> = {
        windSpeedKn: current.windSpeedKn ?? null,
        windDirectionDeg: current.windDirectionDeg ?? null,
        waveHeightM: current.waveHeightM ?? null,
        wavePeriodS: current.wavePeriodS ?? null,
        seaSurfaceTempC: current.seaSurfaceTempC ?? null,
        airTemperatureC: current.airTemperatureC ?? null,
      };

      const availability = isErr
        ? 'failed'
        : outStatus === 'partial'
          ? 'partial'
          : res.trace.status === 'unavailable'
            ? 'unavailable'
            : 'connected';

      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: 'get_marine_weather',
        variableGroup: 'marine_weather',
        label: 'Open-Meteo Marine Weather',
        source: 'Open-Meteo Weather & Marine APIs (non-commercial tier, CC BY 4.0)',
        providerKey: 'open-meteo',
        modelFamily: 'open-meteo-forecast/marine',
        spatialResolution: '~0.08°–0.1° (~8–11 km) hourly model grid',
        availability,
        freshness,
        observedAt: temporal.primaryTimeUtc,
        fetchedAt: temporal.retrievedAtUtc,
        temporal,
        coordinates: coords,
        units: {
          windSpeedKn: 'kn',
          windDirectionDeg: '°',
          waveHeightM: 'm',
          wavePeriodS: 's',
          seaSurfaceTempC: '°C',
          airTemperatureC: '°C',
        },
        uncertainty: 'Numerical model forecast (~8–11 km grid); localized squalls and harbour currents may differ.',
        relevantToLiveQuery: true,
        observations,
        warnings,
        rawOutput: isErr ? null : res.output,
      });

      const errMsg = typeof res.output.error === 'string' ? res.output.error : undefined;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? 'failed' : outStatus === 'partial' ? 'partial' : availability === 'unavailable' ? 'unavailable' : 'completed',
        toolsInvoked: ['get_marine_weather'],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: 'Model grid (~8–11 km); not a direct buoy measurement.',
        limitations: [
          ...warnings,
          'Non-commercial free API tier (CC BY 4.0). Not an official IMD storm warning.',
        ],
        error: isErr ? errMsg : undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Marine weather request failed.';
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: 'get_marine_weather',
        variableGroup: 'marine_weather',
        label: 'Open-Meteo Marine Weather',
        source: 'Open-Meteo Weather & Marine APIs',
        availability: 'failed',
        freshness: 'unknown',
        observedAt: null,
        fetchedAt: new Date().toISOString(),
        coordinates: null,
        units: {},
        uncertainty: 'Unavailable due to request failure.',
        relevantToLiveQuery: true,
        observations: {},
        warnings: [msg],
        rawOutput: null,
      });
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'failed',
        toolsInvoked: ['get_marine_weather'],
        output: { status: 'error', error: msg },
        summary: msg,
        evidenceIdsProduced: [ev.id],
        uncertainty: 'Data unavailable due to upstream failure.',
        limitations: ['No weather or wave values were fabricated.'],
        error: msg,
      };
    }
  },
};

// ---------------- 3. Ocean Analytics Agent ----------------
const oceanAnalyticsAgent: MarineAgentDefinition = {
  id: 'ocean_analytics',
  name: 'Ocean Analytics Agent',
  responsibility: 'Analyses ocean model SST, surface currents, sea level height (MSL), and satellite dataset access gaps.',
  permittedTools: ['get_ocean_intelligence'],
  inputSchema: { type: 'object', properties: { harbourId: { type: 'string' }, latitude: { type: 'number' }, longitude: { type: 'number' } } },
  outputSchema: { type: 'object', properties: { datasets: { type: 'array' }, warnings: { type: 'array' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_tool',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool('get_ocean_intelligence', toToolArgs(ctx.inputs), ctx.signal);
      const outStatus = typeof res.output.status === 'string' ? res.output.status : '';
      const isErr = res.trace.status === 'error' || outStatus === 'error';
      const coords = extractCoordinates(res.output);
      const datasets = Array.isArray(res.output.datasets)
        ? (res.output.datasets as Array<Record<string, unknown>>)
        : [];
      const warnings = Array.isArray(res.output.warnings)
        ? res.output.warnings.filter((w): w is string => typeof w === 'string')
        : [];

      const byVar = new Map(datasets.map((d) => [String(d.variable), d]));
      const sstRec = byVar.get('sea_surface_temperature');
      const curRec = byVar.get('ocean_surface_currents');
      const sshRec = byVar.get('sea_surface_height');

      const obsTime =
        (typeof sstRec?.observationTime === 'string' ? sstRec.observationTime : null) ??
        (typeof curRec?.observationTime === 'string' ? curRec.observationTime : null) ??
        (typeof sshRec?.observationTime === 'string' ? sshRec.observationTime : null);

      const observations: Record<string, unknown> = {
        seaSurfaceTempC: typeof sstRec?.currentValue === 'number' ? sstRec.currentValue : null,
        oceanCurrentSpeedKmh: typeof curRec?.currentValue === 'number' ? curRec.currentValue : null,
        oceanCurrentHeadingDeg: typeof curRec?.secondaryValue === 'number' ? curRec.secondaryValue : null,
        seaLevelHeightMslM: typeof sshRec?.currentValue === 'number' ? sshRec.currentValue : null,
        chlorophyllA: null,
        officialPortTideLat: null,
      };

      const hasAnyConnected = Object.entries(observations).some(
        ([k, v]) => k !== 'chlorophyllA' && k !== 'officialPortTideLat' && typeof v === 'number'
      );

      const availability = isErr
        ? 'failed'
        : hasAnyConnected
          ? 'partial' // Chlorophyll-a & LAT port tide tables are unavailable
          : 'unavailable';

      const sourceTimezone = typeof res.output.timezone === 'string' ? res.output.timezone : null;
      const fetchedAtUtc =
        typeof res.output.fetchedAtUtc === 'string' ? res.output.fetchedAtUtc : new Date().toISOString();
      const missionWin = parseMissionTimeWindow(
        ctx.requestedTimeWindow,
        Date.now(),
        ctx.missionLabel ?? null,
        ctx.missionCoordinates ?? coords
      );
      const temporal = buildTemporalMetadata({
        forecastValidTime: obsTime,
        retrievedAt: fetchedAtUtc,
        sourceTimezone,
      });

      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: 'get_ocean_intelligence',
        variableGroup: 'ocean_model',
        label: 'Open-Meteo Ocean Physics Model',
        source: 'Open-Meteo Marine Physics Model (non-commercial tier, CC BY 4.0)',
        providerKey: 'open-meteo',
        modelFamily: 'open-meteo-marine-physics',
        spatialResolution: '~0.08° (~8 km) hourly ocean model grid',
        availability,
        freshness: classifyEvidenceFreshness(temporal.primaryTimeUtc, Date.now(), {
          sourceTimezone,
          missionWindow: missionWin,
        }),
        observedAt: temporal.primaryTimeUtc,
        fetchedAt: temporal.retrievedAtUtc,
        temporal,
        coordinates: coords,
        units: {
          seaSurfaceTempC: '°C',
          oceanCurrentSpeedKmh: 'km/h',
          oceanCurrentHeadingDeg: '°',
          seaLevelHeightMslM: 'm',
        },
        uncertainty: 'Model resolution ~0.08° (~8 km); sea level is relative to Global MSL, NOT LAT chart datum.',
        relevantToLiveQuery: true,
        observations,
        warnings,
        rawOutput: isErr ? null : res.output,
      });

      const errMsg = typeof res.output.error === 'string' ? res.output.error : undefined;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? 'failed' : hasAnyConnected ? 'partial' : 'unavailable',
        toolsInvoked: ['get_ocean_intelligence'],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: '~8 km ocean model grid; not direct satellite swath or port tide gauge.',
        limitations: [
          ...warnings,
          'Live satellite Chlorophyll-a unavailable (CORS/auth required).',
          'Official port LAT tide tables unavailable (not connected).',
        ],
        error: isErr ? errMsg : undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ocean intelligence request failed.';
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: 'get_ocean_intelligence',
        variableGroup: 'ocean_model',
        label: 'Open-Meteo Ocean Physics Model',
        source: 'Open-Meteo Marine Physics Model',
        availability: 'failed',
        freshness: 'unknown',
        observedAt: null,
        fetchedAt: new Date().toISOString(),
        coordinates: null,
        units: {},
        uncertainty: 'Unavailable due to request failure.',
        relevantToLiveQuery: true,
        observations: {},
        warnings: [msg],
        rawOutput: null,
      });
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'failed',
        toolsInvoked: ['get_ocean_intelligence'],
        output: { status: 'error', error: msg },
        summary: msg,
        evidenceIdsProduced: [ev.id],
        uncertainty: 'Data unavailable due to upstream failure.',
        limitations: ['No ocean currents, SST, chlorophyll, or tide values were fabricated.'],
        error: msg,
      };
    }
  },
};

// ---------------- 4. Marine Advisories Agent ----------------
const marineAdvisoriesAgent: MarineAgentDefinition = {
  id: 'marine_advisories',
  name: 'Marine Advisories Agent',
  responsibility: 'Checks INCOIS PFZ advisory availability, sector metadata, and verified official government links.',
  permittedTools: ['get_pfz_advisory'],
  inputSchema: { type: 'object', properties: { harbourId: { type: 'string' } }, required: ['harbourId'] },
  outputSchema: { type: 'object', properties: { status: { type: 'string' }, officialLinks: { type: 'array' } } },
  capabilitiesAvailable: false,
  executionMode: 'deterministic_tool',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool('get_pfz_advisory', toToolArgs(ctx.inputs), ctx.signal);
      const isErr = res.trace.status === 'error' || res.output.status === 'error';
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: 'get_pfz_advisory',
        variableGroup: 'pfz_advisory',
        label: 'INCOIS PFZ Advisory Status',
        source: 'INCOIS Official Portal Links (live API feed not connected)',
        providerKey: 'incois',
        availability: isErr ? 'failed' : 'unavailable',
        freshness: 'unknown',
        observedAt: null,
        forecastIssueTime: typeof res.output.issueDate === 'string' ? res.output.issueDate : null,
        forecastValidTime: typeof res.output.validFrom === 'string' ? res.output.validFrom : null,
        validUntil: typeof res.output.validUntil === 'string' ? res.output.validUntil : null,
        fetchedAt: new Date().toISOString(),
        coordinates: null,
        units: {},
        uncertainty: 'No authorized live PFZ JSON/GeoJSON feed connected; portal links provided only.',
        relevantToLiveQuery: true,
        observations: {},
        warnings: ['No live PFZ coordinates or live IMD cyclone warnings are connected.'],
        rawOutput: isErr ? null : res.output,
      });

      const errMsg = typeof res.output.error === 'string' ? res.output.error : undefined;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? 'failed' : 'unavailable',
        toolsInvoked: ['get_pfz_advisory'],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: 'Live official advisory ingestion requires authorization/MoU.',
        limitations: [
          'Live INCOIS PFZ coordinates unavailable — official links only.',
          'Live cyclone/rough-sea warning feed not connected.',
        ],
        error: isErr ? errMsg : undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PFZ advisory check failed.';
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'failed',
        toolsInvoked: ['get_pfz_advisory'],
        output: { status: 'error', error: msg },
        summary: msg,
        evidenceIdsProduced: [],
        uncertainty: 'Advisory check failed.',
        limitations: ['No fishing zone coordinates were fabricated.'],
        error: msg,
      };
    }
  },
};

// ---------------- 5. Geospatial Reasoning Agent ----------------
const geospatialReasoningAgent: MarineAgentDefinition = {
  id: 'geospatial_reasoning',
  name: 'Geospatial Reasoning Agent',
  responsibility: 'Computes distances/bearings to nearest verified Indian harbours; flags unavailable geofencing/IMBL layers.',
  permittedTools: [],
  inputSchema: { type: 'object', properties: { latitude: { type: 'number' }, longitude: { type: 'number' } } },
  outputSchema: { type: 'object', properties: { nearestHarbours: { type: 'array' }, geofencingStatus: { type: 'string' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_analysis',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();

    const refCoords =
      (ctx.inputs.latitude !== undefined && ctx.inputs.longitude !== undefined
        ? { latitude: ctx.inputs.latitude, longitude: ctx.inputs.longitude }
        : null) ??
      ctx.workspace.getAll().find((r) => r.coordinates !== null)?.coordinates ??
      null;

    if (!refCoords) {
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'insufficient_evidence',
        output: { geofencingStatus: 'unavailable', reason: 'No target coordinates in workspace.' },
        summary: 'Skipped distance calculation: no target coordinates available in evidence workspace.',
        evidenceIdsProduced: [],
        uncertainty: 'No coordinates provided.',
        limitations: ['Geofencing and maritime boundary (IMBL) checks are not connected.'],
      };
    }

    const nearestHarbours = INDIAN_HARBOURS.map((h) => {
      const distKm = haversineKm(refCoords.latitude, refCoords.longitude, h.latitude, h.longitude);
      return {
        id: h.id,
        name: h.name,
        state: h.state,
        distanceKm: Number(distKm.toFixed(1)),
        distanceNm: Number((distKm / 1.852).toFixed(1)),
        bearingDeg: bearingDeg(refCoords.latitude, refCoords.longitude, h.latitude, h.longitude),
      };
    })
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 3);

    const output = {
      referenceCoordinates: refCoords,
      nearestHarbours,
      geofencingStatus: 'unavailable',
      imblBoundaryStatus: 'unavailable',
    };

    const ev = ctx.workspace.add({
      producerAgent: this.id,
      tool: 'workspace_analysis',
      variableGroup: 'geospatial',
      label: 'Nearest Verified Harbour Analysis',
      source: 'ORCA – SAGAR Haversine Geometry (verified harbour coordinates)',
      availability: 'partial',
      freshness: 'fresh',
      observedAt: new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      coordinates: refCoords,
      units: { distanceKm: 'km', distanceNm: 'nm', bearingDeg: '°' },
      uncertainty: 'Great-circle straight-line distance (not navigable sea route).',
      relevantToLiveQuery: false,
      observations: { nearestDistanceKm: nearestHarbours[0]?.distanceKm ?? null },
      warnings: ['Maritime boundary / IMBL geofencing datasets are not connected.'],
      rawOutput: output,
    });

    const top = nearestHarbours[0];
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: 'partial',
      output,
      summary: top
        ? `Nearest harbour: ${top.name} (${top.distanceKm} km / ${top.distanceNm} nm, bearing ${top.bearingDeg}°). Geofencing/IMBL unavailable.`
        : 'Computed harbour references; geofencing unavailable.',
      evidenceIdsProduced: [ev.id],
      uncertainty: 'Straight-line great-circle distance only; excludes shoreline/depth hazards.',
      limitations: [
        'Automated geofencing and International Maritime Boundary Line (IMBL) checks are not connected.',
      ],
    };
  },
};

// ---------------- 6. Risk Assessment Agent ----------------
const riskAssessmentAgent: MarineAgentDefinition = {
  id: 'risk_assessment',
  name: 'Risk Assessment Agent',
  responsibility: 'Reviews usable live evidence and unresolved conflicts without issuing vessel risk ratings or offshore safety clearance.',
  permittedTools: [],
  inputSchema: { type: 'object', properties: {} },
  outputSchema: { type: 'object', properties: { assessmentStatus: { type: 'string' }, safetyClearanceIssued: { type: 'boolean' }, observations: { type: 'array' } } },
  capabilitiesAvailable: false,
  executionMode: 'deterministic_analysis',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const correlation = ctx.workspace.correlate({
      userQuery: ctx.userQuery,
      missionLabel: ctx.missionLabel,
      missionCoordinates: ctx.missionCoordinates,
      requestedTimeWindow: ctx.requestedTimeWindow,
    });
    const breakdown = ctx.workspace.countEvidenceBreakdown({
      missionWindow: correlation.mission,
    });
    const conflicts = correlation.conflicts;

    // Strict gate: never generate risk-related recommendations from missing/insufficient evidence
    if (breakdown.usableLiveCount === 0) {
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'insufficient_evidence',
        output: {
          assessmentStatus: 'insufficient_evidence',
          safetyClearanceIssued: false,
          usableLiveEvidenceCount: 0,
          unresolvedConflicts: conflicts.length,
        },
        summary: 'No risk assessment generated: zero usable live marine evidence records available.',
        evidenceIdsProduced: [],
        uncertainty: 'Cannot assess sea state without fresh, aligned verified observations/forecasts.',
        limitations: [
          'Validated vessel-specific risk models are not connected.',
          'Always verify official IMD/INCOIS bulletins and Coast Guard (1554 / VHF Ch 16).',
        ],
      };
    }

    const usable = ctx.workspace.getUsableLiveEvidence({ missionWindow: correlation.mission });
    const factors: string[] = [];
    for (const r of usable) {
      if (typeof r.observations.windSpeedKn === 'number') {
        factors.push(`Model surface wind: ${r.observations.windSpeedKn} kn`);
      }
      if (typeof r.observations.waveHeightM === 'number') {
        factors.push(`Model wave height: ${r.observations.waveHeightM} m`);
      }
      if (typeof r.observations.wavePeriodS === 'number') {
        factors.push(`Model wave period: ${r.observations.wavePeriodS} s`);
      }
      if (typeof r.observations.oceanCurrentSpeedKmh === 'number') {
        factors.push(`Model current speed: ${r.observations.oceanCurrentSpeedKmh} km/h`);
      }
    }

    const hasCriticalConflict = conflicts.length > 0;
    const status = hasCriticalConflict ? 'insufficient_evidence' : 'partial';

    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status,
      output: {
        assessmentStatus: hasCriticalConflict ? 'conflicting_evidence' : 'observations_only_no_clearance',
        safetyClearanceIssued: false,
        validatedVesselRiskModelConnected: false,
        corroborationMode: correlation.corroborationMode,
        observedFactors: factors,
        missingOfficialFeeds: ['IMD live storm/cyclone warnings', 'Harbour signal flags', 'Validated vessel stability/risk model'],
        unresolvedConflicts: conflicts.map((c) => c.note),
      },
      summary: hasCriticalConflict
        ? `Paused risk notes due to ${conflicts.length} unresolved observation conflict(s). No safety clearance issued.`
        : `Summarized ${factors.length} neutral model factor(s) (${correlation.corroborationMode.replace(/_/g, ' ')}). No vessel risk rating or offshore safety clearance issued.`,
      evidenceIdsProduced: [],
      uncertainty: 'No validated vessel-type risk model or live cyclone warning feed connected.',
      limitations: [
        'NEVER issues offshore safety clearance.',
        'Confirm official IMD/INCOIS bulletins and harbour guidance before sailing.',
      ],
    };
  },
};

// ---------------- 7. Route Planning Agent ----------------
const routePlanningAgent: MarineAgentDefinition = {
  id: 'route_planning',
  name: 'Route Planning Agent',
  responsibility: 'Voyage route optimization, fuel estimation, and weather routing (pending future phase).',
  permittedTools: [],
  inputSchema: { type: 'object', properties: {} },
  outputSchema: { type: 'object', properties: { status: { type: 'string' }, routes: { type: 'array' } } },
  capabilitiesAvailable: false,
  executionMode: 'deterministic_analysis',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: 'unavailable',
      output: {
        status: 'unavailable',
        routes: [],
        reason: 'Automated route optimization, bathymetry clearance, and fuel modeling are not connected in Phase 8.',
      },
      summary: 'Unavailable: automated route optimization and fuel estimation are not connected yet.',
      evidenceIdsProduced: [],
      uncertainty: 'Not applicable — capability not connected.',
      limitations: ['No waypoints, safe corridors, or fuel estimates were fabricated.'],
    };
  },
};

// ---------------- 8. Visualization Agent ----------------
const visualizationAgent: MarineAgentDefinition = {
  id: 'visualization',
  name: 'Visualization Agent',
  responsibility: 'Builds chart and map metadata specs strictly from genuine verified series and coordinates in workspace.',
  permittedTools: [],
  inputSchema: { type: 'object', properties: {} },
  outputSchema: { type: 'object', properties: { specs: { type: 'array' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_analysis',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const specs: VisualizationSpec[] = [];

    for (const r of ctx.workspace.getUsableLiveEvidence()) {
      if (r.coordinates) {
        specs.push({
          type: 'map_marker',
          title: r.label,
          source: r.source,
          pointsCount: 1,
          variables: Object.keys(r.observations).filter((k) => typeof r.observations[k] === 'number'),
        });
      }
      const rawHourly = r.rawOutput?.nextHours;
      if (Array.isArray(rawHourly) && rawHourly.length > 0) {
        specs.push({
          type: 'hourly_trend',
          title: 'Next hours coastal forecast',
          source: r.source,
          pointsCount: rawHourly.length,
          variables: ['windSpeedKn', 'waveHeightM', 'wavePeriodS', 'seaSurfaceTempC'],
        });
      }
    }

    if (specs.length === 0) {
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: 'unavailable',
        output: { specs: [] },
        summary: 'No chart/map specs produced because no verified live series or coordinates exist.',
        evidenceIdsProduced: [],
        uncertainty: 'No genuine data available to visualize.',
        limitations: ['Never creates artificial heatmaps or synthetic chart points.'],
      };
    }

    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: 'completed',
      output: { specs },
      summary: `Prepared ${specs.length} verified map/chart descriptor${specs.length === 1 ? '' : 's'} from real data.`,
      evidenceIdsProduced: [],
      uncertainty: 'Visual descriptors reflect underlying model grid resolution.',
      limitations: ['Map tiles remain non-navigational OpenStreetMap prototype layers.'],
    };
  },
};

// ---------------- 9. Reporting Agent ----------------
const reportingAgent: MarineAgentDefinition = {
  id: 'reporting',
  name: 'Reporting Agent',
  responsibility: 'Assembles verified evidence provenance, conflicts, data gaps, and citations for grounded multilingual synthesis.',
  permittedTools: [],
  inputSchema: { type: 'object', properties: {} },
  outputSchema: { type: 'object', properties: { usableLiveEvidenceCount: { type: 'number' }, conflictCount: { type: 'number' }, sources: { type: 'array' } } },
  capabilitiesAvailable: true,
  executionMode: 'deterministic_analysis',
  async execute(ctx) {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const correlation = ctx.workspace.correlate({
      userQuery: ctx.userQuery,
      missionLabel: ctx.missionLabel,
      missionCoordinates: ctx.missionCoordinates,
      requestedTimeWindow: ctx.requestedTimeWindow,
    });
    const breakdown = ctx.workspace.countEvidenceBreakdown({
      missionWindow: correlation.mission,
    });
    const conflicts = correlation.conflicts;
    const sources = ctx.workspace.getSources();

    const output = {
      evidenceBreakdown: breakdown,
      corroborationMode: correlation.corroborationMode,
      independentSourceCount: correlation.independentSourceCount,
      duplicateRecordsExcluded: correlation.duplicateRecordsExcluded,
      requiredVariablesSatisfied: correlation.requiredVariablesSatisfied,
      completeness: correlation.completeness,
      conflicts,
      sources,
      requiresLiveData: ctx.requiresLiveData,
    };

    const status =
      ctx.requiresLiveData && breakdown.usableLiveCount === 0
        ? 'insufficient_evidence'
        : conflicts.length > 0 ||
            !correlation.requiredVariablesSatisfied ||
            breakdown.unavailableCount > 0 ||
            breakdown.failedCount > 0 ||
            breakdown.misalignedCount > 0 ||
            breakdown.spatialMismatchCount > 0
          ? 'partial'
          : 'completed';

    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status,
      output,
      summary: `Compiled ${breakdown.usableLiveCount} usable live record(s) (${correlation.corroborationMode.replace(/_/g, ' ')}, ${correlation.independentSourceCount} independent source${correlation.independentSourceCount === 1 ? '' : 's'}, ${correlation.duplicateRecordsExcluded} duplicate excluded), ${conflicts.length} conflict(s).`,
      evidenceIdsProduced: [],
      uncertainty: 'Synthesis strictly constrained to verified workspace evidence.',
      limitations: [
        ...correlation.limitations,
        'Prohibits fabricated forecasts, coordinates, or offshore safety clearance.',
      ],
    };
  },
};

export const AGENT_REGISTRY: Record<AgentId, MarineAgentDefinition> = {
  data_discovery: dataDiscoveryAgent,
  weather_intelligence: weatherIntelligenceAgent,
  ocean_analytics: oceanAnalyticsAgent,
  geospatial_reasoning: geospatialReasoningAgent,
  marine_advisories: marineAdvisoriesAgent,
  risk_assessment: riskAssessmentAgent,
  route_planning: routePlanningAgent,
  visualization: visualizationAgent,
  reporting: reportingAgent,
};

export function getAgentCatalog(): AgentCatalogEntry[] {
  return Object.values(AGENT_REGISTRY).map((a) => ({
    id: a.id,
    name: a.name,
    responsibility: a.responsibility,
    permittedTools: a.permittedTools,
    capabilitiesAvailable: a.capabilitiesAvailable,
    executionMode: a.executionMode,
  }));
}
