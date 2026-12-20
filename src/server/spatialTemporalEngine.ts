import type {
  CorrelatedObservationEntry,
  CorroborationMode,
  DuplicateSourceEntry,
  EvidenceCompletenessReport,
  EvidenceConflict,
  EvidenceFreshness,
  EvidenceRecord,
  RequiredVariableAssessment,
  SpatialTemporalCorrelationReport,
  SpatialTemporalMissionWindow,
  TemporalMetadata,
  TemporalTrendAnalysis,
  TimeAlignmentStatus,
  VariableCoverageStatus,
} from '../types/agents';
import type { PlannerAllowedTool } from '../types/assistant';

export const DEFAULT_SPATIAL_TOLERANCE_KM = 25;
export const DEFAULT_TEMPORAL_TOLERANCE_HOURS = 6;
export const DEFAULT_FRESH_MAX_AGE_HOURS = 6;
export const DEFAULT_RECENT_MAX_AGE_HOURS = 24;
const CONFLICT_TIME_TOLERANCE_HOURS = 3;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (India observes no DST)

export interface SpatialTemporalConfig {
  spatialToleranceKm?: number;
  temporalToleranceHours?: number;
  freshMaxAgeHours?: number;
  recentMaxAgeHours?: number;
}

export interface CanonicalVariableSpec {
  canonical: string;
  label: string;
  canonicalUnit: string;
  aliases: string[];
  conflictThreshold: number | null;
  steadyTrendThreshold: number | null;
  preferredTools: PlannerAllowedTool[];
  unavailableFeed?: boolean;
  queryRegex: RegExp;
}

export const CANONICAL_VARIABLES: Record<string, CanonicalVariableSpec> = {
  windSpeed: {
    canonical: 'windSpeed',
    label: 'Wind Speed',
    canonicalUnit: 'kn',
    aliases: ['windSpeedKn', 'windSpeedKmh', 'wind_speed', 'windSpeedMs'],
    conflictThreshold: 3.0, // kn
    steadyTrendThreshold: 2.0, // kn
    preferredTools: ['get_marine_weather'],
    queryRegex: /\b(wind|gust|breeze|knots?|km\/h)\b|గాలి|हवा|காற்று|ಗಾಳಿ|കാറ്റ്/i,
  },
  windDirection: {
    canonical: 'windDirection',
    label: 'Wind Direction',
    canonicalUnit: '°',
    aliases: ['windDirectionDeg', 'wind_direction'],
    conflictThreshold: 35, // degrees
    steadyTrendThreshold: null,
    preferredTools: ['get_marine_weather'],
    queryRegex: /\b(wind\s+direction|bearing|heading)\b|గాలి\s*దిశ|हवा\s*की\s*दिशा/i,
  },
  waveHeight: {
    canonical: 'waveHeight',
    label: 'Wave Height',
    canonicalUnit: 'm',
    aliases: ['waveHeightM', 'wave_height', 'waveHeightFt'],
    conflictThreshold: 0.25, // m
    steadyTrendThreshold: 0.15, // m
    preferredTools: ['get_marine_weather'],
    queryRegex: /\b(wave|waves|swell|surf|chop|sea\s*state)\b|అల|అలలు|लहर|अले|அலை|ಅಲೆ|തിരമാല/i,
  },
  wavePeriod: {
    canonical: 'wavePeriod',
    label: 'Wave Period',
    canonicalUnit: 's',
    aliases: ['wavePeriodS', 'wave_period'],
    conflictThreshold: 1.5, // s
    steadyTrendThreshold: 1.0, // s
    preferredTools: ['get_marine_weather'],
    queryRegex: /\b(wave\s+period|swell\s+period|period)\b/i,
  },
  seaSurfaceTemp: {
    canonical: 'seaSurfaceTemp',
    label: 'Sea Surface Temperature',
    canonicalUnit: '°C',
    aliases: ['seaSurfaceTempC', 'sea_surface_temperature', 'sst', 'seaSurfaceTempF'],
    conflictThreshold: 0.5, // °C
    steadyTrendThreshold: 0.3, // °C
    preferredTools: ['get_marine_weather', 'get_ocean_intelligence'],
    queryRegex: /\b(sst|sea\s*(?:surface)?\s*temp(?:erature)?|water\s*temp(?:erature)?)\b|సముద్ర\s*ఉష్ణోగ్రత|समुद्री\s*तापमान/i,
  },
  airTemp: {
    canonical: 'airTemp',
    label: 'Air Temperature',
    canonicalUnit: '°C',
    aliases: ['airTemperatureC', 'airTempC', 'temperature_2m', 'airTemperatureF'],
    conflictThreshold: 1.5, // °C
    steadyTrendThreshold: 1.0, // °C
    preferredTools: ['get_marine_weather'],
    queryRegex: /\b(air\s*temp(?:erature)?|weather\s*temp(?:erature)?)\b|ఉష్ణోగ్రత|तापमान/i,
  },
  oceanCurrentSpeed: {
    canonical: 'oceanCurrentSpeed',
    label: 'Ocean Surface Current',
    canonicalUnit: 'km/h',
    aliases: ['oceanCurrentSpeedKmh', 'ocean_current_velocity', 'currentSpeedMs', 'currentSpeedKn'],
    conflictThreshold: 0.75, // km/h
    steadyTrendThreshold: 0.3, // km/h
    preferredTools: ['get_ocean_intelligence'],
    queryRegex: /\b(current|currents|drift|ocean\s*flow)\b|ప్రవాహ|धारा|நீரோட்டம்|ಪ್ರವಾಹ|ഒഴുക്ക്/i,
  },
  seaLevelHeight: {
    canonical: 'seaLevelHeight',
    label: 'Sea Level Height (MSL)',
    canonicalUnit: 'm',
    aliases: ['seaLevelHeightMslM', 'sea_level_height_msl', 'ssh', 'seaLevelHeightCm'],
    conflictThreshold: 0.2, // m
    steadyTrendThreshold: 0.1, // m
    preferredTools: ['get_ocean_intelligence'],
    queryRegex: /\b(sea\s*level|ssh|msl|water\s*level|sea\s*surface\s*height)\b|సముద్ర\s*మట్టం|समुद्र\s*स्तर/i,
  },
  chlorophyllA: {
    canonical: 'chlorophyllA',
    label: 'Satellite Chlorophyll-a',
    canonicalUnit: 'mg/m³',
    aliases: ['chlorophyllA', 'chlorophyll'],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ['get_ocean_intelligence'],
    unavailableFeed: true,
    queryRegex: /\b(chlorophyll|chl-?a|plankton|ocean\s*colou?r)\b|క్లోరోఫిల్|क्लोरोफिल/i,
  },
  officialTideLat: {
    canonical: 'officialTideLat',
    label: 'Official Port Tide Table (LAT)',
    canonicalUnit: 'm',
    aliases: ['officialPortTideLat', 'tideLat'],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ['get_ocean_intelligence'],
    unavailableFeed: true,
    queryRegex: /\b(tides?|tidal|high\s*tide|low\s*tide)\b|ఆటుపోట్లు|ज्वार|அலை\s*ఏற்றம்/i,
  },
  pfzCoordinates: {
    canonical: 'pfzCoordinates',
    label: 'Official INCOIS PFZ Coordinates',
    canonicalUnit: 'coords',
    aliases: ['verifiedZoneCoordinates', 'pfzCoordinates'],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ['get_pfz_advisory'],
    unavailableFeed: true,
    queryRegex: /\b(pfz|potential\s*fishing\s*zone|fishing\s*zone|where\s*to\s*fish|fish\s*zone)\b|చేపల\s*మండల|मछली\s*क्षेत्र/i,
  },
};

const ALIAS_TO_CANONICAL = new Map<string, CanonicalVariableSpec>();
for (const spec of Object.values(CANONICAL_VARIABLES)) {
  for (const alias of spec.aliases) {
    ALIAS_TO_CANONICAL.set(alias, spec);
  }
  ALIAS_TO_CANONICAL.set(spec.canonical, spec);
}

// ---------- 1. Geospatial helpers ----------

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function kmToNm(km: number): number {
  return km / 1.852;
}

export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

export function isWithinSpatialTolerance(
  a: { latitude: number; longitude: number } | null,
  b: { latitude: number; longitude: number } | null,
  toleranceKm: number = DEFAULT_SPATIAL_TOLERANCE_KM
): boolean {
  if (!a || !b) return false;
  return haversineKm(a.latitude, a.longitude, b.latitude, b.longitude) <= toleranceKm;
}

// ---------- 2. Timestamp UTC normalization & IST formatting ----------

function timezoneToOffsetSuffix(timezone?: string | null): string | null {
  if (!timezone) return null;
  const tz = timezone.trim();
  if (/^(utc|gmt|z)$/i.test(tz)) return 'Z';
  if (/^(asia\/kolkata|asia\/calcutta|ist)$/i.test(tz)) return '+05:30';
  const match = tz.match(/^([+-]\d{2}:?\d{2})$/);
  if (match) {
    const raw = match[1];
    return raw.includes(':') ? raw : `${raw.slice(0, 3)}:${raw.slice(3)}`;
  }
  return null;
}

/**
 * Parses a timestamp string strictly into a normalized UTC ISO string.
 * Returns null for missing, empty, or invalid timestamps.
 * Never fabricates a fallback time.
 */
export function parseTimestampToUtc(
  raw: string | null | undefined,
  sourceTimezone?: string | null
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;

  // Reject pure non-date placeholders or absurd strings
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;

  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed);
  let candidate = trimmed;
  if (!hasZone) {
    // Handle space separator "YYYY-MM-DD HH:mm"
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(candidate)) {
      candidate = candidate.replace(/\s+/, 'T');
    }
    const offset = timezoneToOffsetSuffix(sourceTimezone);
    if (offset) {
      candidate = `${candidate}${offset}`;
    } else {
      // Explicit UTC assumption when provider omits timezone metadata
      candidate = `${candidate}Z`;
    }
  }

  const parsedMs = Date.parse(candidate);
  if (Number.isNaN(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}

/**
 * Formats a UTC ISO timestamp as local Indian Standard Time (IST, UTC+05:30).
 * Uses deterministic offset math so output is consistent regardless of host TZ.
 */
export function formatIstDisplay(utcIso: string | null | undefined): string | null {
  if (!utcIso) return null;
  const ms = Date.parse(utcIso);
  if (Number.isNaN(ms)) return null;
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthNames[ist.getUTCMonth()];
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hh}:${mm} IST`;
}

export function buildTemporalMetadata(params: {
  observationTime?: string | null;
  forecastIssueTime?: string | null;
  forecastValidTime?: string | null;
  validUntil?: string | null;
  retrievedAt?: string | null;
  sourceTimezone?: string | null;
}): TemporalMetadata {
  const tz = params.sourceTimezone?.trim() || null;
  const observationTimeUtc = parseTimestampToUtc(params.observationTime, tz);
  const forecastIssueTimeUtc = parseTimestampToUtc(params.forecastIssueTime, tz);
  const forecastValidTimeUtc = parseTimestampToUtc(params.forecastValidTime, tz);
  const validUntilUtc = parseTimestampToUtc(params.validUntil, tz);
  const retrievedAtUtc =
    parseTimestampToUtc(params.retrievedAt, 'UTC') ?? new Date().toISOString();

  let primaryTimeUtc: string | null = null;
  let primaryTimeKind: TemporalMetadata['primaryTimeKind'] = 'none';

  if (observationTimeUtc) {
    primaryTimeUtc = observationTimeUtc;
    primaryTimeKind = 'observation';
  } else if (forecastValidTimeUtc) {
    primaryTimeUtc = forecastValidTimeUtc;
    primaryTimeKind = 'forecast_valid';
  } else if (forecastIssueTimeUtc) {
    primaryTimeUtc = forecastIssueTimeUtc;
    primaryTimeKind = 'forecast_issue';
  }

  return {
    observationTimeUtc,
    forecastIssueTimeUtc,
    forecastValidTimeUtc,
    validUntilUtc,
    retrievedAtUtc,
    sourceTimezone: tz,
    displayTimeIst: formatIstDisplay(primaryTimeUtc),
    primaryTimeUtc,
    primaryTimeKind,
  };
}

/**
 * Parses a natural-language or ISO mission time window into UTC bounds anchored to IST.
 */
export function parseMissionTimeWindow(
  rawTimeWindow: string | null | undefined,
  nowMs: number = Date.now(),
  missionLabel: string | null = null,
  missionCoordinates: { latitude: number; longitude: number } | null = null,
  config: SpatialTemporalConfig = {}
): SpatialTemporalMissionWindow {
  const spatialToleranceKm = config.spatialToleranceKm ?? DEFAULT_SPATIAL_TOLERANCE_KM;
  const temporalToleranceHours =
    config.temporalToleranceHours ?? DEFAULT_TEMPORAL_TOLERANCE_HOURS;
  const trimmed = rawTimeWindow?.trim() || null;

  // Compute IST calendar day start in UTC ms
  const nowIst = new Date(nowMs + IST_OFFSET_MS);
  const istMidnightUtcMs =
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 0, 0, 0) -
    IST_OFFSET_MS;

  let startMs = nowMs - 2 * 60 * 60 * 1000;
  let endMs = nowMs + temporalToleranceHours * 60 * 60 * 1000;

  if (trimmed) {
    const lower = trimmed.toLowerCase();
    const explicitUtc = parseTimestampToUtc(trimmed, 'Asia/Kolkata');

    if (explicitUtc) {
      const targetMs = Date.parse(explicitUtc);
      startMs = targetMs - 2 * 60 * 60 * 1000;
      endMs = targetMs + 2 * 60 * 60 * 1000;
    } else if (/next\s+(\d{1,2})\s*h/.test(lower)) {
      const hrs = Math.min(48, Math.max(1, Number(lower.match(/next\s+(\d{1,2})\s*h/)?.[1] ?? 6)));
      startMs = nowMs;
      endMs = nowMs + hrs * 60 * 60 * 1000;
    } else if (/\btomorrow\b|రేపు|कल|நாளை|ನಾಳೆ|നാളെ/.test(lower)) {
      const tomStart = istMidnightUtcMs + 24 * 60 * 60 * 1000;
      if (/morning|dawn|ఉదయం|सुबह/.test(lower)) {
        startMs = tomStart + 5 * 60 * 60 * 1000;
        endMs = tomStart + 12 * 60 * 60 * 1000;
      } else if (/afternoon|మధ్యాహ్నం|दोपहर/.test(lower)) {
        startMs = tomStart + 12 * 60 * 60 * 1000;
        endMs = tomStart + 17 * 60 * 60 * 1000;
      } else if (/evening|night|సాయంత్రం|రాత్రి|शाम|रात/.test(lower)) {
        startMs = tomStart + 17 * 60 * 60 * 1000;
        endMs = tomStart + 24 * 60 * 60 * 1000;
      } else {
        startMs = tomStart;
        endMs = tomStart + 24 * 60 * 60 * 1000;
      }
    } else if (/\btonight\b|ఈ\s*రాత్రి/.test(lower)) {
      startMs = istMidnightUtcMs + 18 * 60 * 60 * 1000;
      endMs = istMidnightUtcMs + 29 * 60 * 60 * 1000;
    } else if (/\btoday\b|ఈరోజు|आज|இன்று|ಇಂದು|ഇന്ന്/.test(lower)) {
      startMs = istMidnightUtcMs;
      endMs = istMidnightUtcMs + 24 * 60 * 60 * 1000;
    }
  }

  const targetStartUtc = new Date(startMs).toISOString();
  const targetEndUtc = new Date(endMs).toISOString();
  const displayWindowIst = `${formatIstDisplay(targetStartUtc) ?? targetStartUtc} → ${
    formatIstDisplay(targetEndUtc) ?? targetEndUtc
  }`;

  return {
    rawText: trimmed,
    targetStartUtc,
    targetEndUtc,
    displayWindowIst,
    spatialToleranceKm,
    temporalToleranceHours,
    missionLabel,
    missionCoordinates,
  };
}

export interface TemporalValidityResult {
  utcIso: string | null;
  freshness: EvidenceFreshness;
  timeAlignment: TimeAlignmentStatus;
  timeOffsetHours: number | null;
}

/**
 * Evaluates both freshness AND alignment against the requested mission time window.
 * - Missing/invalid timestamps strictly return freshness='unknown', timeAlignment='unknown'.
 * - Future timestamps are validated against missionWindow instead of blindly marked 'fresh'.
 */
export function evaluateTemporalValidity(
  primaryTimeRaw: string | null | undefined,
  options: {
    sourceTimezone?: string | null;
    nowMs?: number;
    missionWindow?: SpatialTemporalMissionWindow | null;
    freshMaxAgeHours?: number;
    recentMaxAgeHours?: number;
    temporalToleranceHours?: number;
    validUntilRaw?: string | null;
  } = {}
): TemporalValidityResult {
  const nowMs = options.nowMs ?? Date.now();
  const freshMaxMs = (options.freshMaxAgeHours ?? DEFAULT_FRESH_MAX_AGE_HOURS) * 60 * 60 * 1000;
  const recentMaxMs = (options.recentMaxAgeHours ?? DEFAULT_RECENT_MAX_AGE_HOURS) * 60 * 60 * 1000;
  const toleranceMs =
    (options.missionWindow?.temporalToleranceHours ??
      options.temporalToleranceHours ??
      DEFAULT_TEMPORAL_TOLERANCE_HOURS) *
    60 *
    60 *
    1000;

  const utcIso = parseTimestampToUtc(primaryTimeRaw, options.sourceTimezone);
  if (!utcIso) {
    return {
      utcIso: null,
      freshness: 'unknown',
      timeAlignment: 'unknown',
      timeOffsetHours: null,
    };
  }

  const tsMs = Date.parse(utcIso);
  const validUntilIso = parseTimestampToUtc(options.validUntilRaw, options.sourceTimezone);
  const validEndMs = validUntilIso ? Date.parse(validUntilIso) : tsMs;
  const ageMs = nowMs - validEndMs;

  // Evaluate alignment against requested mission window
  let timeAlignment: TimeAlignmentStatus = 'unknown';
  let timeOffsetHours: number | null = null;

  if (options.missionWindow) {
    const winStart = Date.parse(options.missionWindow.targetStartUtc);
    const winEnd = Date.parse(options.missionWindow.targetEndUtc);

    const overlaps = validEndMs >= winStart && tsMs <= winEnd;
    if (overlaps) {
      timeAlignment = 'aligned';
      timeOffsetHours = 0;
    } else if (tsMs > winEnd) {
      const diffMs = tsMs - winEnd;
      timeOffsetHours = Number((diffMs / (60 * 60 * 1000)).toFixed(2));
      timeAlignment = diffMs <= toleranceMs ? 'within_tolerance' : 'misaligned';
    } else {
      const diffMs = winStart - validEndMs;
      timeOffsetHours = Number((-diffMs / (60 * 60 * 1000)).toFixed(2));
      timeAlignment = diffMs <= toleranceMs ? 'within_tolerance' : 'misaligned';
    }
  } else {
    // Default current-time window check: future forecasts > tolerance ahead are NOT automatically fresh
    if (tsMs > nowMs + toleranceMs) {
      const diffMs = tsMs - (nowMs + toleranceMs);
      timeOffsetHours = Number(((tsMs - nowMs) / (60 * 60 * 1000)).toFixed(2));
      timeAlignment = diffMs > 0 ? 'misaligned' : 'within_tolerance';
    } else if (nowMs - validEndMs > toleranceMs) {
      timeOffsetHours = Number(((validEndMs - nowMs) / (60 * 60 * 1000)).toFixed(2));
      timeAlignment = 'misaligned';
    } else {
      timeAlignment = 'aligned';
      timeOffsetHours = Number(((tsMs - nowMs) / (60 * 60 * 1000)).toFixed(2));
    }
  }

  // Evaluate freshness: past timestamps expire cleanly; future timestamps must align with the mission window
  let freshness: EvidenceFreshness;
  if (ageMs > recentMaxMs) {
    freshness = 'stale';
  } else if (ageMs > freshMaxMs) {
    freshness = 'recent';
  } else if (tsMs > nowMs) {
    // Future forecast: only fresh if aligned or within tolerance of requested mission window
    freshness = timeAlignment === 'misaligned' ? 'unknown' : 'fresh';
  } else {
    freshness = 'fresh';
  }

  return {
    utcIso,
    freshness,
    timeAlignment,
    timeOffsetHours,
  };
}

// ---------- 3. Unit normalization ----------

export interface NormalizedValue {
  value: number;
  unit: string;
  normalized: boolean;
}

/**
 * Normalizes a numeric observation value to the canonical unit for its variable.
 * Returns null if the unit is incompatible (never silently compares mismatched units).
 */
export function normalizeUnitValue(
  value: number,
  rawUnit: string | null | undefined,
  canonicalUnit: string
): NormalizedValue | null {
  if (!Number.isFinite(value)) return null;
  const from = (rawUnit ?? '').trim().toLowerCase();
  const to = canonicalUnit.trim().toLowerCase();

  if (!from || from === to) {
    return { value: Number(value.toFixed(3)), unit: canonicalUnit, normalized: false };
  }

  // Speed conversions (kn, km/h, m/s)
  if (from === 'kn' || from === 'kt' || from === 'kts' || from === 'knots') {
    if (to === 'km/h') return { value: Number((value * 1.852).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === 'm/s') return { value: Number((value * 0.514444).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === 'km/h' || from === 'kmh' || from === 'kph') {
    if (to === 'kn') return { value: Number((value / 1.852).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === 'm/s') return { value: Number((value / 3.6).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === 'm/s' || from === 'ms') {
    if (to === 'kn') return { value: Number((value / 0.514444).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === 'km/h') return { value: Number((value * 3.6).toFixed(3)), unit: canonicalUnit, normalized: true };
  }

  // Length / wave height / sea level conversions (m, cm, ft)
  if (from === 'cm') {
    if (to === 'm') return { value: Number((value / 100).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === 'ft' || from === 'feet') {
    if (to === 'm') return { value: Number((value * 0.3048).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === 'm' || from === 'meters') {
    if (to === 'cm') return { value: Number((value * 100).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === 'ft') return { value: Number((value / 0.3048).toFixed(3)), unit: canonicalUnit, normalized: true };
  }

  // Temperature conversions (°C, °F, K)
  if (from === '°f' || from === 'f' || from === 'degf') {
    if (to === '°c') return { value: Number((((value - 32) * 5) / 9).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === 'k' || from === 'kelvin') {
    if (to === '°c') return { value: Number((value - 273.15).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === '°c' || from === 'c' || from === 'degc') {
    if (to === '°f') return { value: Number(((value * 9) / 5 + 32).toFixed(3)), unit: canonicalUnit, normalized: true };
  }

  // Degrees normalization
  if ((from === 'deg' || from === 'degrees') && to === '°') {
    return { value: Number((((value % 360) + 360) % 360).toFixed(1)), unit: canonicalUnit, normalized: true };
  }

  // Seconds normalization
  if ((from === 'sec' || from === 'seconds') && to === 's') {
    return { value: Number(value.toFixed(2)), unit: canonicalUnit, normalized: true };
  }

  // Incompatible units — refuse silent comparison
  return null;
}

function inferDefaultRawUnit(key: string, spec: CanonicalVariableSpec): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('kmh')) return 'km/h';
  if (lower.endsWith('ms')) return 'm/s';
  if (lower.endsWith('kn')) return 'kn';
  if (lower.endsWith('ft')) return 'ft';
  if (lower.endsWith('cm')) return 'cm';
  if (lower.endsWith('f')) return '°F';
  if (lower.endsWith('c')) return '°C';
  if (lower.endsWith('deg')) return '°';
  if (lower.endsWith('s') && spec.canonical === 'wavePeriod') return 's';
  return spec.canonicalUnit;
}

// ---------- 4. Provider provenance fingerprinting ----------

export function inferProviderKey(source: string, explicitProviderKey?: string): string {
  if (explicitProviderKey && explicitProviderKey.trim().length > 0) {
    return explicitProviderKey.trim().toLowerCase();
  }
  const s = source.toLowerCase();
  if (s.includes('open-meteo')) return 'open-meteo';
  if (s.includes('incois')) return 'incois';
  if (s.includes('copernicus') || s.includes('cmems')) return 'copernicus-marine';
  if (s.includes('noaa')) return 'noaa';
  if (s.includes('nasa')) return 'nasa';
  if (s.includes('isro') || s.includes('nrsc') || s.includes('mosdac')) return 'isro-mosdac';
  if (s.includes('imd')) return 'imd';
  if (s.includes('orca')) return 'orca-local';
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown-provider';
}

// ---------- 5. Query-specific required variable extraction ----------

export function extractRequiredVariables(userQuery: string): CanonicalVariableSpec[] {
  const matched: CanonicalVariableSpec[] = [];
  for (const spec of Object.values(CANONICAL_VARIABLES)) {
    if (spec.queryRegex.test(userQuery)) {
      matched.push(spec);
    }
  }
  return matched;
}

export function getCanonicalKeysForSpec(spec: CanonicalVariableSpec): string[] {
  return Array.from(new Set([spec.canonical, ...spec.aliases]));
}

// ---------- 6. Temporal trend analysis from real hourly series ----------

const HOURLY_SERIES_FIELDS: Array<{ field: string; spec: CanonicalVariableSpec }> = [
  { field: 'waveHeightM', spec: CANONICAL_VARIABLES.waveHeight },
  { field: 'windSpeedKn', spec: CANONICAL_VARIABLES.windSpeed },
  { field: 'wavePeriodS', spec: CANONICAL_VARIABLES.wavePeriod },
  { field: 'seaSurfaceTempC', spec: CANONICAL_VARIABLES.seaSurfaceTemp },
  { field: 'airTemperatureC', spec: CANONICAL_VARIABLES.airTemp },
];

export function analyzeTemporalTrends(records: EvidenceRecord[]): TemporalTrendAnalysis[] {
  const trends: TemporalTrendAnalysis[] = [];
  const seenProviderVar = new Set<string>();

  for (const record of records) {
    if (
      record.availability === 'failed' ||
      record.availability === 'skipped' ||
      record.availability === 'unavailable'
    ) {
      continue;
    }
    const rawHours = record.rawOutput?.nextHours;
    if (!Array.isArray(rawHours) || rawHours.length === 0) continue;

    const tz =
      (typeof record.rawOutput?.timezone === 'string' ? record.rawOutput.timezone : null) ??
      record.temporal.sourceTimezone;

    for (const { field, spec } of HOURLY_SERIES_FIELDS) {
      const dedupKey = `${record.providerKey}:${spec.canonical}`;
      if (seenProviderVar.has(dedupKey)) continue;

      const points = rawHours
        .map((row) => {
          if (!row || typeof row !== 'object') return null;
          const rec = row as Record<string, unknown>;
          const val = rec[field];
          const t = typeof rec.time === 'string' ? parseTimestampToUtc(rec.time, tz) : null;
          if (typeof val !== 'number' || !Number.isFinite(val) || !t) return null;
          return { timeUtc: t, ms: Date.parse(t), value: val };
        })
        .filter((p): p is { timeUtc: string; ms: number; value: number } => p !== null)
        .sort((a, b) => a.ms - b.ms);

      if (points.length === 0) continue;
      seenProviderVar.add(dedupKey);

      if (points.length < 2) {
        trends.push({
          canonicalVariable: spec.canonical,
          label: spec.label,
          unit: spec.canonicalUnit,
          source: record.source,
          providerKey: record.providerKey,
          direction: 'insufficient_points',
          pointsCount: points.length,
          startTimeUtc: points[0].timeUtc,
          endTimeUtc: points[0].timeUtc,
          startTimeIst: formatIstDisplay(points[0].timeUtc),
          endTimeIst: formatIstDisplay(points[0].timeUtc),
          startValue: points[0].value,
          endValue: points[0].value,
          minValue: points[0].value,
          maxValue: points[0].value,
          delta: 0,
          ratePerHour: null,
          summary: `${spec.label}: only 1 hourly point (${points[0].value} ${spec.canonicalUnit}); trend cannot be computed.`,
        });
        continue;
      }

      const first = points[0];
      const last = points[points.length - 1];
      const minValue = Math.min(...points.map((p) => p.value));
      const maxValue = Math.max(...points.map((p) => p.value));
      const delta = Number((last.value - first.value).toFixed(2));
      const spanHours = (last.ms - first.ms) / (60 * 60 * 1000);
      const ratePerHour = spanHours > 0 ? Number((delta / spanHours).toFixed(3)) : null;
      const threshold = spec.steadyTrendThreshold ?? 0.2;

      const direction: TemporalTrendAnalysis['direction'] =
        delta > threshold ? 'rising' : delta < -threshold ? 'falling' : 'steady';

      trends.push({
        canonicalVariable: spec.canonical,
        label: spec.label,
        unit: spec.canonicalUnit,
        source: record.source,
        providerKey: record.providerKey,
        direction,
        pointsCount: points.length,
        startTimeUtc: first.timeUtc,
        endTimeUtc: last.timeUtc,
        startTimeIst: formatIstDisplay(first.timeUtc),
        endTimeIst: formatIstDisplay(last.timeUtc),
        startValue: Number(first.value.toFixed(2)),
        endValue: Number(last.value.toFixed(2)),
        minValue: Number(minValue.toFixed(2)),
        maxValue: Number(maxValue.toFixed(2)),
        delta,
        ratePerHour,
        summary: `${spec.label}: ${direction} from ${first.value.toFixed(2)} to ${last.value.toFixed(2)} ${spec.canonicalUnit} (Δ ${delta >= 0 ? '+' : ''}${delta} ${spec.canonicalUnit}, range ${minValue.toFixed(2)}–${maxValue.toFixed(2)} across ${points.length} hourly points).`,
      });
    }
  }

  return trends;
}

// ---------- 7. Circular difference helper for angles ----------

function angularDeltaDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return Number(diff.toFixed(1));
}

// ---------- 8. Main Multi-Source Spatial-Temporal Correlation Engine ----------

export interface CorrelateEvidenceParams {
  records: EvidenceRecord[];
  userQuery: string;
  missionLabel?: string | null;
  missionCoordinates?: { latitude: number; longitude: number } | null;
  requestedTimeWindow?: string | null;
  nowMs?: number;
  config?: SpatialTemporalConfig;
}

export function correlateEvidence({
  records,
  userQuery,
  missionLabel = null,
  missionCoordinates = null,
  requestedTimeWindow = null,
  nowMs = Date.now(),
  config = {},
}: CorrelateEvidenceParams): SpatialTemporalCorrelationReport {
  const evaluatedAtUtc = new Date(nowMs).toISOString();
  const evaluatedAtIst = formatIstDisplay(evaluatedAtUtc) ?? evaluatedAtUtc;

  const inferredCoords =
    missionCoordinates ??
    records.find((r) => r.relevantToLiveQuery && r.coordinates !== null)?.coordinates ??
    null;

  const mission = parseMissionTimeWindow(
    requestedTimeWindow,
    nowMs,
    missionLabel,
    inferredCoords,
    config
  );

  const completeness: EvidenceCompletenessReport = {
    available: [],
    missing: [],
    stale: [],
    misaligned: [],
    spatialMismatch: [],
    conflicting: [],
    unavailable: [],
    irrelevant: [],
  };

  const candidates: Array<CorrelatedObservationEntry & { rawTimestampMs: number | null }> = [];
  const staleVars = new Set<string>();
  const misalignedVars = new Set<string>();
  const spatialMismatchVars = new Set<string>();
  const unavailableVars = new Set<string>();

  for (const record of records) {
    if (!record.relevantToLiveQuery) {
      completeness.irrelevant.push(`${record.label} (${record.variableGroup})`);
      continue;
    }
    if (record.availability === 'unavailable') {
      completeness.unavailable.push(`${record.label} (${record.source})`);
      if (record.variableGroup === 'pfz_advisory') {
        unavailableVars.add('pfzCoordinates');
      }
      continue;
    }
    if (record.availability === 'failed' || record.availability === 'skipped') {
      completeness.unavailable.push(`${record.label} (${record.availability})`);
      continue;
    }

    // Track explicit unavailable variables inside ocean_model payloads
    if (record.variableGroup === 'ocean_model') {
      if (record.observations.chlorophyllA === null || record.observations.chlorophyllA === undefined) {
        unavailableVars.add('chlorophyllA');
      }
      if (record.observations.officialPortTideLat === null || record.observations.officialPortTideLat === undefined) {
        unavailableVars.add('officialTideLat');
      }
    }

    const temporalCheck = evaluateTemporalValidity(
      record.temporal.primaryTimeUtc ?? record.observedAt,
      {
        sourceTimezone: record.temporal.sourceTimezone,
        nowMs,
        missionWindow: mission,
        freshMaxAgeHours: config.freshMaxAgeHours,
        recentMaxAgeHours: config.recentMaxAgeHours,
        validUntilRaw: record.temporal.validUntilUtc,
      }
    );

    const distanceKm =
      mission.missionCoordinates && record.coordinates
        ? Number(
            haversineKm(
              mission.missionCoordinates.latitude,
              mission.missionCoordinates.longitude,
              record.coordinates.latitude,
              record.coordinates.longitude
            ).toFixed(2)
          )
        : null;

    const spatialMatchStatus: CorrelatedObservationEntry['spatialMatchStatus'] =
      distanceKm === null
        ? 'unknown'
        : distanceKm <= mission.spatialToleranceKm
          ? 'within_tolerance'
          : 'spatial_mismatch';

    for (const [obsKey, obsVal] of Object.entries(record.observations)) {
      if (typeof obsVal !== 'number' || !Number.isFinite(obsVal)) continue;
      const spec = ALIAS_TO_CANONICAL.get(obsKey);
      if (!spec) continue;

      const rawUnit = record.units[obsKey] ?? inferDefaultRawUnit(obsKey, spec);
      const norm = normalizeUnitValue(obsVal, rawUnit, spec.canonicalUnit);
      if (!norm) continue;

      if (temporalCheck.freshness === 'unknown') {
        completeness.missing.push(`${spec.label} from ${record.source} (missing/invalid timestamp)`);
        continue;
      }
      if (temporalCheck.freshness === 'stale') {
        staleVars.add(spec.canonical);
        completeness.stale.push(
          `${spec.label} from ${record.source} (${record.temporal.displayTimeIst ?? temporalCheck.utcIso})`
        );
        continue;
      }
      if (temporalCheck.timeAlignment === 'misaligned') {
        misalignedVars.add(spec.canonical);
        completeness.misaligned.push(
          `${spec.label} from ${record.source} (valid ${record.temporal.displayTimeIst ?? temporalCheck.utcIso}, offset ${temporalCheck.timeOffsetHours ?? '?'}h outside mission window)`
        );
        continue;
      }
      if (spatialMatchStatus === 'spatial_mismatch') {
        spatialMismatchVars.add(spec.canonical);
        completeness.spatialMismatch.push(
          `${spec.label} from ${record.source} (${distanceKm} km from mission exceeds ${mission.spatialToleranceKm} km tolerance)`
        );
        continue;
      }

      candidates.push({
        canonicalVariable: spec.canonical,
        label: spec.label,
        evidenceId: record.id,
        producerAgent: record.producerAgent,
        source: record.source,
        providerKey: inferProviderKey(record.source, record.providerKey),
        modelFamily: record.modelFamily ?? null,
        value: norm.value,
        unit: norm.unit,
        rawValue: obsVal,
        rawUnit,
        normalizedFromUnit: norm.normalized,
        coordinates: record.coordinates,
        distanceFromMissionKm: distanceKm,
        distanceFromMissionNm: distanceKm !== null ? Number(kmToNm(distanceKm).toFixed(2)) : null,
        spatialMatchStatus,
        spatialResolution: record.spatialResolution ?? null,
        temporal: record.temporal,
        freshness: temporalCheck.freshness,
        timeAlignment: temporalCheck.timeAlignment,
        timeOffsetHours: temporalCheck.timeOffsetHours,
        corroborationStatus: 'single_source',
        rawTimestampMs: temporalCheck.utcIso ? Date.parse(temporalCheck.utcIso) : null,
      });
    }
  }

  // Group by canonical variable, detect duplicates (same providerKey & modelFamily) & conflicts
  const byVar = new Map<string, typeof candidates>();
  for (const c of candidates) {
    const list = byVar.get(c.canonicalVariable) ?? [];
    list.push(c);
    byVar.set(c.canonicalVariable, list);
  }

  const correlatedObservations: CorrelatedObservationEntry[] = [];
  const duplicateSources: DuplicateSourceEntry[] = [];
  const conflicts: EvidenceConflict[] = [];
  let conflictCounter = 0;

  for (const [canonicalVar, entries] of byVar.entries()) {
    const spec = CANONICAL_VARIABLES[canonicalVar];
    if (!spec) continue;

    // 1. Check intra-provider discrepancies before deduplicating, and record duplicates cleanly
    const keptByProvider = new Map<string, (typeof candidates)[number]>();
    const keptEntries: Array<(typeof candidates)[number]> = [];

    for (const entry of entries) {
      const existing = keptByProvider.get(entry.providerKey);
      if (!existing) {
        keptByProvider.set(entry.providerKey, entry);
        keptEntries.push(entry);
        continue;
      }

      // Same underlying provider! Never count as independent corroboration.
      const distKm =
        existing.coordinates && entry.coordinates
          ? Number(
              haversineKm(
                existing.coordinates.latitude,
                existing.coordinates.longitude,
                entry.coordinates.latitude,
                entry.coordinates.longitude
              ).toFixed(2)
            )
          : null;

      const timeDeltaH =
        existing.rawTimestampMs !== null && entry.rawTimestampMs !== null
          ? Number((Math.abs(existing.rawTimestampMs - entry.rawTimestampMs) / (60 * 60 * 1000)).toFixed(2))
          : null;

      const withinDist = distKm === null || distKm <= mission.spatialToleranceKm;
      const withinTime = timeDeltaH === null || timeDeltaH <= CONFLICT_TIME_TOLERANCE_HOURS;

      if (spec.conflictThreshold !== null && withinDist && withinTime) {
        const delta =
          spec.canonical === 'windDirection'
            ? angularDeltaDeg(existing.value, entry.value)
            : Number(Math.abs(existing.value - entry.value).toFixed(3));
        if (delta > spec.conflictThreshold) {
          conflictCounter += 1;
          conflicts.push({
            id: `conflict_${conflictCounter}`,
            variable: spec.label,
            canonicalVariable: spec.canonical,
            unit: spec.canonicalUnit,
            locationLabel: existing.coordinates
              ? `${existing.coordinates.latitude.toFixed(2)}°, ${existing.coordinates.longitude.toFixed(2)}°`
              : mission.missionLabel ?? spec.label,
            conflictKind: 'intra_provider_discrepancy',
            distanceKm: distKm,
            timeDeltaHours: timeDeltaH,
            records: [
              {
                evidenceId: existing.evidenceId,
                agentId: existing.producerAgent,
                source: existing.source,
                providerKey: existing.providerKey,
                value: existing.value,
                rawValue: existing.rawValue,
                rawUnit: existing.rawUnit,
                observedAt: existing.temporal.primaryTimeUtc,
                displayTimeIst: existing.temporal.displayTimeIst,
              },
              {
                evidenceId: entry.evidenceId,
                agentId: entry.producerAgent,
                source: entry.source,
                providerKey: entry.providerKey,
                value: entry.value,
                rawValue: entry.rawValue,
                rawUnit: entry.rawUnit,
                observedAt: entry.temporal.primaryTimeUtc,
                displayTimeIst: entry.temporal.displayTimeIst,
              },
            ],
            delta,
            threshold: spec.conflictThreshold,
            resolutionStatus: 'unresolved',
            note: `Same underlying provider (${entry.providerKey}) reported conflicting ${spec.label} values differing by ${delta} ${spec.canonicalUnit} (tolerance ${spec.conflictThreshold} ${spec.canonicalUnit}). Not counted as independent corroboration.`,
          });
          completeness.conflicting.push(`${spec.label} (intra-provider discrepancy: Δ ${delta} ${spec.canonicalUnit})`);
        }
      }

      duplicateSources.push({
        variable: spec.label,
        canonicalVariable: spec.canonical,
        providerKey: entry.providerKey,
        modelFamily: entry.modelFamily,
        keptEvidenceId: existing.evidenceId,
        duplicateEvidenceId: entry.evidenceId,
        keptSource: existing.source,
        duplicateSource: entry.source,
        reason: `Both records originate from the same underlying provider ("${entry.providerKey}"); excluded from independent multi-source corroboration.`,
      });
    }

    // 2. Compare genuinely independent providers for corroboration or conflict
    let varHasConflict = conflicts.some((c) => c.canonicalVariable === spec.canonical);

    for (let i = 0; i < keptEntries.length; i++) {
      for (let j = i + 1; j < keptEntries.length; j++) {
        const a = keptEntries[i];
        const b = keptEntries[j];
        const distKm =
          a.coordinates && b.coordinates
            ? Number(
                haversineKm(
                  a.coordinates.latitude,
                  a.coordinates.longitude,
                  b.coordinates.latitude,
                  b.coordinates.longitude
                ).toFixed(2)
              )
            : null;
        const timeDeltaH =
          a.rawTimestampMs !== null && b.rawTimestampMs !== null
            ? Number((Math.abs(a.rawTimestampMs - b.rawTimestampMs) / (60 * 60 * 1000)).toFixed(2))
            : null;

        const compatibleSpace = distKm === null || distKm <= mission.spatialToleranceKm;
        const compatibleTime = timeDeltaH === null || timeDeltaH <= CONFLICT_TIME_TOLERANCE_HOURS;
        if (!compatibleSpace || !compatibleTime) continue;

        if (spec.conflictThreshold !== null) {
          const delta =
            spec.canonical === 'windDirection'
              ? angularDeltaDeg(a.value, b.value)
              : Number(Math.abs(a.value - b.value).toFixed(3));
          if (delta > spec.conflictThreshold) {
            varHasConflict = true;
            conflictCounter += 1;
            conflicts.push({
              id: `conflict_${conflictCounter}`,
              variable: spec.label,
              canonicalVariable: spec.canonical,
              unit: spec.canonicalUnit,
              locationLabel: a.coordinates
                ? `${a.coordinates.latitude.toFixed(2)}°, ${a.coordinates.longitude.toFixed(2)}°`
                : mission.missionLabel ?? spec.label,
              conflictKind: 'independent_sources',
              distanceKm: distKm,
              timeDeltaHours: timeDeltaH,
              records: [
                {
                  evidenceId: a.evidenceId,
                  agentId: a.producerAgent,
                  source: a.source,
                  providerKey: a.providerKey,
                  value: a.value,
                  rawValue: a.rawValue,
                  rawUnit: a.rawUnit,
                  observedAt: a.temporal.primaryTimeUtc,
                  displayTimeIst: a.temporal.displayTimeIst,
                },
                {
                  evidenceId: b.evidenceId,
                  agentId: b.producerAgent,
                  source: b.source,
                  providerKey: b.providerKey,
                  value: b.value,
                  rawValue: b.rawValue,
                  rawUnit: b.rawUnit,
                  observedAt: b.temporal.primaryTimeUtc,
                  displayTimeIst: b.temporal.displayTimeIst,
                },
              ],
              delta,
              threshold: spec.conflictThreshold,
              resolutionStatus: 'unresolved',
              note: `${spec.label} differs by ${delta} ${spec.canonicalUnit} (tolerance ${spec.conflictThreshold} ${spec.canonicalUnit}) between independent providers ${a.providerKey} and ${b.providerKey}${distKm !== null ? ` (${distKm} km apart` : ''}${timeDeltaH !== null ? `, ${timeDeltaH}h apart` : ''}${distKm !== null || timeDeltaH !== null ? ')' : ''}.`,
            });
            completeness.conflicting.push(
              `${spec.label} (${a.providerKey} vs ${b.providerKey}: Δ ${delta} ${spec.canonicalUnit})`
            );
          }
        }
      }
    }

    const independentCount = keptEntries.length;
    const varStatus: CorrelatedObservationEntry['corroborationStatus'] = varHasConflict
      ? 'conflicting'
      : independentCount >= 2
        ? 'multi_source_corroborated'
        : 'single_source';

    for (const entry of keptEntries) {
      const { rawTimestampMs: _ignore, ...cleanEntry } = entry;
      correlatedObservations.push({
        ...cleanEntry,
        corroborationStatus: varStatus,
      });
    }

    completeness.available.push(
      `${spec.label} (${independentCount} independent source${independentCount === 1 ? '' : 's'})`
    );
  }

  // 3. Query-specific required variable assessment
  const requiredSpecs = extractRequiredVariables(userQuery);
  const requiredVariables: RequiredVariableAssessment[] = requiredSpecs.map((spec) => {
    const matched = correlatedObservations.filter((o) => o.canonicalVariable === spec.canonical);
    const providers = Array.from(new Set(matched.map((m) => m.providerKey)));
    const sources = Array.from(new Set(matched.map((m) => m.source)));

    let status: VariableCoverageStatus;
    let missingReason: string | undefined;

    if (matched.some((m) => m.corroborationStatus === 'conflicting')) {
      status = 'conflicting';
      missingReason = 'Unresolved conflicting values exist across records.';
    } else if (providers.length >= 2) {
      status = 'corroborated_multi_source';
    } else if (providers.length === 1) {
      status = 'supported_single_source';
    } else if (staleVars.has(spec.canonical)) {
      status = 'stale';
      missingReason = 'Only stale data (>24h old) was found for this variable.';
    } else if (misalignedVars.has(spec.canonical)) {
      status = 'misaligned_time';
      missingReason = 'Available forecast timestamp does not align with the requested mission window.';
    } else if (spatialMismatchVars.has(spec.canonical)) {
      status = 'spatial_mismatch';
      missingReason = `Available coordinates exceed the ${mission.spatialToleranceKm} km spatial matching tolerance.`;
    } else if (spec.unavailableFeed || unavailableVars.has(spec.canonical)) {
      status = 'unavailable_feed';
      missingReason = `No authorized live API feed is connected for ${spec.label}.`;
    } else {
      status = 'missing';
      missingReason = `No fresh, aligned numeric observation retrieved for ${spec.label}.`;
      completeness.missing.push(spec.label);
    }

    return {
      canonicalVariable: spec.canonical,
      label: spec.label,
      status,
      supportingSources: sources,
      distinctProviderKeys: providers,
      missingReason,
    };
  });

  const requiredVariablesSatisfied =
    requiredVariables.length === 0
      ? correlatedObservations.length > 0
      : requiredVariables.every(
          (v) =>
            v.status === 'supported_single_source' ||
            v.status === 'corroborated_multi_source'
        );

  // 4. Overall corroboration mode (never inflate single-provider duplicates!)
  const distinctProviders = Array.from(new Set(correlatedObservations.map((o) => o.providerKey)));
  let corroborationMode: CorroborationMode = 'none';
  if (conflicts.length > 0) {
    corroborationMode = 'conflicting';
  } else if (
    correlatedObservations.some((o) => o.corroborationStatus === 'multi_source_corroborated')
  ) {
    corroborationMode = 'multi_source_corroborated';
  } else if (distinctProviders.length >= 1) {
    corroborationMode = 'single_source';
  }

  // 5. Hourly temporal trends (strictly from real series)
  const trends = analyzeTemporalTrends(records);

  const limitations: string[] = [];
  if (corroborationMode === 'single_source') {
    limitations.push(
      'Single-source analysis only: all fresh numeric observations originate from one underlying provider family; no independent cross-agency corroboration is currently connected.'
    );
  }
  if (duplicateSources.length > 0) {
    limitations.push(
      `Excluded ${duplicateSources.length} duplicate observation(s) from the same underlying provider so they are not counted as independent corroboration.`
    );
  }
  if (conflicts.length > 0) {
    limitations.push(
      `Detected ${conflicts.length} unresolved conflict(s) across compatible observations; neither value was silently selected.`
    );
  }
  if (completeness.stale.length > 0) {
    limitations.push('Stale observations (>24h old) were excluded from live evidence.');
  }
  if (completeness.misaligned.length > 0) {
    limitations.push(
      'One or more forecast timestamps did not align with the requested mission time window and were excluded.'
    );
  }
  if (completeness.spatialMismatch.length > 0) {
    limitations.push(
      `One or more observations exceeded the ${mission.spatialToleranceKm} km spatial matching tolerance and were excluded.`
    );
  }
  limitations.push(
    'Non-commercial prototype. No fabricated correlations, confidence percentages, satellite observations, or official warnings.'
  );

  return {
    evaluatedAtUtc,
    evaluatedAtIst,
    mission,
    corroborationMode,
    independentSourceCount: distinctProviders.length,
    distinctProviders,
    duplicateRecordsExcluded: duplicateSources.length,
    requiredVariablesSatisfied,
    requiredVariables,
    completeness: {
      available: Array.from(new Set(completeness.available)),
      missing: Array.from(new Set(completeness.missing)),
      stale: Array.from(new Set(completeness.stale)),
      misaligned: Array.from(new Set(completeness.misaligned)),
      spatialMismatch: Array.from(new Set(completeness.spatialMismatch)),
      conflicting: Array.from(new Set(completeness.conflicting)),
      unavailable: Array.from(new Set(completeness.unavailable)),
      irrelevant: Array.from(new Set(completeness.irrelevant)),
    },
    correlatedObservations,
    duplicateSources,
    conflicts,
    trends,
    limitations,
    disclaimer:
      'Spatial-temporal correlation summarizes retrieved model data only and NEVER issues offshore safety clearance. Verify official IMD/INCOIS bulletins and Coast Guard guidance (1554 / VHF Ch 16).',
  };
}
