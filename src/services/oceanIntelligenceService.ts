import type {
  OceanDatasetRecord,
  OceanIntelligenceSnapshot,
  OceanProviderAuditEntry,
  OceanSeriesPoint,
} from '../types/oceanIntelligence';
import {
  DATA_SOURCE_LICENSE_NOTE,
  MARINE_API_BASE,
} from './marineWeatherService';

const REQUEST_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OCEAN_REFRESH_COOLDOWN_MS = 15000;

interface CacheEntry {
  expiresAt: number;
  snapshot: OceanIntelligenceSnapshot;
}

const snapshotCache = new Map<string, CacheEntry>();

function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

function asFiniteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

export function computeDataFreshness(
  observationTimeIso: string | null,
  utcOffsetSeconds: number | null
): string {
  if (!observationTimeIso) return 'Timestamp unavailable';

  // Handle Open-Meteo local ISO without timezone offset (e.g. "2026-12-20T11:15")
  const hasExplicitZone = /[zZ]$|[+-]\d{2}:\d{2}$/.test(observationTimeIso);
  let obsMs = NaN;

  if (hasExplicitZone) {
    obsMs = Date.parse(observationTimeIso);
  } else {
    const m = observationTimeIso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (m) {
      const utcGuess = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5])
      );
      const offsetMs = typeof utcOffsetSeconds === 'number' ? utcOffsetSeconds * 1000 : 0;
      obsMs = utcGuess - offsetMs;
    }
  }

  if (Number.isNaN(obsMs)) return 'Unknown age';

  const diffMin = Math.round((Date.now() - obsMs) / 60000);
  if (diffMin < -15) return 'Forecast ahead of now';
  if (Math.abs(diffMin) <= 60) return 'Current (within 1 hr)';
  const hours = Math.round(diffMin / 60);
  if (hours <= 6) return `Recent (${hours} hr old)`;
  if (hours <= 36) return `Aging (${hours} hr old)`;
  const days = Math.round(hours / 24);
  return `Historical / stale (${days} d old)`;
}

/**
 * Audited catalog of Earth Observation & ocean data providers
 * (documented 2026-12-19 from live HTTP/CORS probes and provider terms).
 */
export const OCEAN_PROVIDER_AUDIT: OceanProviderAuditEntry[] = [
  {
    id: 'open-meteo-marine',
    provider: 'Open-Meteo Marine API',
    platformOrService: 'Global ocean physics model endpoint (marine-api.open-meteo.com)',
    variablesCovered: 'Sea surface temperature, ocean current velocity/direction, combined sea level height (MSL)',
    datasetKind: 'model_forecast',
    accessStatus: 'connected',
    resolutionNote: '~0.08° (~8 km) spatial · Hourly temporal',
    authAndLicensing: 'Non-commercial free tier with attribution (CC BY 4.0); commercial use requires paid subscription + API key.',
    portalUrl: 'https://open-meteo.com/en/docs/marine-weather-api',
    testedOutcome: 'HTTP 200 with Access-Control-Allow-Origin: * — live values verified for coastal harbours and null handling on inland points.',
  },
  {
    id: 'noaa-coastwatch-erddap',
    provider: 'NOAA CoastWatch / PFEG ERDDAP',
    platformOrService: 'jplMURSST41 (1 km SST) & erdMH1chla8day (Chlorophyll-a)',
    variablesCovered: 'Satellite sea surface temperature (SST) and chlorophyll-a concentration',
    datasetKind: 'satellite_observation',
    accessStatus: 'cors_blocked',
    resolutionNote: '0.01° (~1 km) SST · 4 km MODIS CHLA composite',
    authAndLicensing: 'Open public scientific data with attribution. Browser direct fetch blocked because ERDDAP nodes returned no CORS header.',
    portalUrl: 'https://coastwatch.pfeg.noaa.gov/erddap/',
    testedOutcome: 'jplMURSST41 returned HTTP 200 (2026-12-18T09:00Z, 26.14 °C) with CORS: none. erdMH1chla8day ended in 2022-05-21 (historical archive).',
  },
  {
    id: 'incois',
    provider: 'INCOIS (Ministry of Earth Sciences, India)',
    platformOrService: 'ERDDAP, GeoServer WMS & PFZ WebGIS',
    variablesCovered: 'Regional Indian Ocean SST, chlorophyll-a, ocean state forecasts, PFZ advisories',
    datasetKind: 'satellite_observation',
    accessStatus: 'auth_required',
    resolutionNote: 'Regional Indian Ocean & coastal Andhra sectors',
    authAndLicensing: 'Public web portals available; automated redistribution/API ingestion requires institutional authorization or MoU.',
    portalUrl: 'https://incois.gov.in/',
    testedOutcome: 'PFZ portals returned HTTP 200 without CORS headers. Direct ERDDAP metadata probe did not expose CORS JSON access.',
  },
  {
    id: 'copernicus-marine',
    provider: 'Copernicus Marine Service (EU)',
    platformOrService: 'CMEMS Global Ocean Physics & Biogeochemistry',
    variablesCovered: 'SST, chlorophyll-a, 3D ocean currents, sea surface height (SLA/ADT)',
    datasetKind: 'model_forecast',
    accessStatus: 'auth_required',
    resolutionNote: '1/12° (~9 km) physics · 0.25° biogeochemistry',
    authAndLicensing: 'Free & open license with attribution; requires free account registration and token-authenticated server-side download.',
    portalUrl: 'https://marine.copernicus.eu/',
    testedOutcome: 'Requires account credentials & backend proxy; not called from browser SPA.',
  },
  {
    id: 'nasa-earthdata',
    provider: 'NASA Earthdata / OceanColor / PO.DAAC',
    platformOrService: 'CMR, Harmony API & MODIS/VIIRS/PACE Ocean Color',
    variablesCovered: 'Satellite chlorophyll-a, SST, sea surface height (altimetry)',
    datasetKind: 'satellite_observation',
    accessStatus: 'auth_required',
    resolutionNote: '1–4 km L2/L3 ocean colour & SST',
    authAndLicensing: 'Open public data with attribution; programmatic API requires free Earthdata Login + OAuth2 bearer token.',
    portalUrl: 'https://earthdata.nasa.gov/',
    testedOutcome: 'Requires Earthdata Login token & server-side proxy; not called from browser SPA.',
  },
  {
    id: 'isro-nrsc',
    provider: 'ISRO / NRSC (Bhoonidhi & MOSDAC)',
    platformOrService: 'OceanSat OCM chlorophyll, SST & coastal geoportal',
    variablesCovered: 'Indian satellite chlorophyll-a, SST, coastal ocean colour',
    datasetKind: 'satellite_observation',
    accessStatus: 'auth_required',
    resolutionNote: '360 m–1 km OceanSat products (varies by product)',
    authAndLicensing: 'Requires verifiable user registration & acceptance of Indian Space Policy / NRSC / MOSDAC terms; raw commercial redistribution restricted.',
    portalUrl: 'https://www.mosdac.gov.in/',
    testedOutcome: 'Requires registered account & credentialed server access; not called from browser SPA.',
  },
];

function extractSeries(
  times: unknown,
  values: unknown,
  referenceTimeIso: string | null,
  maxPoints = 24
): OceanSeriesPoint[] {
  if (!Array.isArray(times) || !Array.isArray(values) || times.length === 0) {
    return [];
  }

  const refPrefix = referenceTimeIso ? referenceTimeIso.slice(0, 13) : '';
  let startIdx = 0;
  if (refPrefix) {
    const found = times.findIndex(
      (t) => typeof t === 'string' && t.slice(0, 13) >= refPrefix
    );
    if (found >= 0) startIdx = found;
  }

  const out: OceanSeriesPoint[] = [];
  for (let i = startIdx; i < times.length && out.length < maxPoints; i++) {
    const t = times[i];
    if (typeof t !== 'string') continue;
    out.push({
      time: t,
      value: asFiniteNumber(values[i]),
    });
  }
  return out;
}

export interface FetchOceanIntelligenceOptions {
  label: string;
  latitude: number;
  longitude: number;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

export async function fetchOceanIntelligence({
  label,
  latitude,
  longitude,
  bypassCache = false,
  signal,
}: FetchOceanIntelligenceOptions): Promise<OceanIntelligenceSnapshot> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('Invalid coordinates supplied for ocean intelligence lookup.');
  }

  const key = cacheKey(latitude, longitude);
  if (!bypassCache) {
    const cached = snapshotCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.snapshot,
        requestedLocation: { label, latitude, longitude },
        fromCache: true,
      };
    }
  }

  const params = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current:
      'sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl',
    hourly:
      'sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl',
    cell_selection: 'sea',
    timezone: 'auto',
    forecast_days: '2',
  });

  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      globalThis.clearTimeout(timer);
      throw new DOMException('Request cancelled.', 'AbortError');
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  let payload: Record<string, unknown>;
  try {
    const response = await fetch(`${MARINE_API_BASE}?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (response.status === 429) {
      throw new Error('Rate limit reached. Please wait before refreshing.');
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Failed to fetch ocean model data.`);
    }
    const json: unknown = await response.json();
    if (!json || typeof json !== 'object') {
      throw new Error('Unexpected response format from ocean model API.');
    }
    payload = json as Record<string, unknown>;
  } catch (err) {
    if (timedOut) {
      throw new Error('Ocean intelligence request timed out after 10 seconds.');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }

  const current = (payload.current ?? null) as Record<string, unknown> | null;
  const hourly = (payload.hourly ?? null) as Record<string, unknown> | null;
  const obsTime = asString(current?.time);
  const utcOffsetSeconds = asFiniteNumber(payload.utc_offset_seconds);
  const freshness = computeDataFreshness(obsTime, utcOffsetSeconds);
  const timezone = asString(payload.timezone) ?? 'Local';
  const timezoneAbbreviation = asString(payload.timezone_abbreviation) ?? '';

  const sst = asFiniteNumber(current?.sea_surface_temperature);
  const currVel = asFiniteNumber(current?.ocean_current_velocity);
  const currDir = asFiniteNumber(current?.ocean_current_direction);
  const seaLevel = asFiniteNumber(current?.sea_level_height_msl);

  const warnings: string[] = [];
  if (sst === null && currVel === null && seaLevel === null) {
    warnings.push(
      'Ocean model variables are null at this coordinate (likely inland or outside the ocean model mask).'
    );
  }

  const datasets: OceanDatasetRecord[] = [
    {
      variable: 'sea_surface_temperature',
      title: 'Sea Surface Temperature (SST)',
      datasetId: 'open-meteo/marine:sea_surface_temperature',
      sourceAgency: 'Open-Meteo Marine API (non-commercial tier)',
      kind: 'model_forecast',
      accessStatus: 'connected',
      spatialResolution: '~0.08° (~8 km)',
      temporalResolution: 'Hourly',
      datumOrConvention: 'Upper ocean model surface layer',
      unit: '°C',
      currentValue: sst,
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.sea_surface_temperature, obsTime, 24),
      caveat: `Model forecast (not direct satellite IR swath). ${DATA_SOURCE_LICENSE_NOTE}`,
      docsUrl: 'https://open-meteo.com/en/docs/marine-weather-api',
    },
    {
      variable: 'ocean_surface_currents',
      title: 'Ocean Surface Currents',
      datasetId: 'open-meteo/marine:ocean_current_velocity+direction',
      sourceAgency: 'Open-Meteo Marine API (non-commercial tier)',
      kind: 'model_forecast',
      accessStatus: 'connected',
      spatialResolution: '~0.08° (~8 km)',
      temporalResolution: 'Hourly',
      datumOrConvention: 'Direction indicates where current is heading towards (0° = N, 90° = E)',
      unit: 'km/h',
      currentValue: currVel,
      secondaryValue: currDir,
      secondaryLabel: 'Heading towards',
      secondaryUnit: '°',
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.ocean_current_velocity, obsTime, 24),
      caveat: 'Includes Eulerian, wave, and tidal components at ~8 km resolution; not for narrow harbour channels.',
      docsUrl: 'https://open-meteo.com/en/docs/marine-weather-api',
    },
    {
      variable: 'sea_surface_height',
      title: 'Sea Level Height (Combined SSH + Tides)',
      datasetId: 'open-meteo/marine:sea_level_height_msl',
      sourceAgency: 'Open-Meteo Marine API (non-commercial tier)',
      kind: 'model_forecast',
      accessStatus: 'connected',
      spatialResolution: '~0.08° (~8 km)',
      temporalResolution: 'Hourly',
      datumOrConvention: 'Relative to Global Mean Sea Level (MSL), NOT Lowest Astronomical Tide (LAT)',
      unit: 'm',
      currentValue: seaLevel,
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.sea_level_height_msl, obsTime, 24),
      caveat: 'Combines ocean tides, inverted barometer effect, and SSH. Not suitable for official port depth or keel clearance.',
      docsUrl: 'https://open-meteo.com/en/docs/marine-weather-api',
    },
    {
      variable: 'chlorophyll_a',
      title: 'Chlorophyll-a Concentration',
      datasetId: 'noaa-coastwatch/nasa-oceancolor (pending proxy/auth)',
      sourceAgency: 'NOAA CoastWatch / NASA OceanColor / ISRO OceanSat',
      kind: 'satellite_observation',
      accessStatus: 'cors_blocked',
      spatialResolution: '1–4 km (varies by sensor)',
      temporalResolution: 'Daily / 8-day composite',
      datumOrConvention: 'Mass concentration in surface water (mg/m³)',
      unit: 'mg/m³',
      currentValue: null,
      observationTime: null,
      freshnessLabel: 'Not connected',
      series: [],
      caveat:
        'Live satellite chlorophyll-a endpoints tested lacked browser CORS headers or timed out; MODIS erdMH1chla8day ended in May 2022 (historical only). NASA Earthdata / Copernicus / ISRO MOSDAC require free account registration and a server-side proxy.',
      docsUrl: 'https://coastwatch.pfeg.noaa.gov/erddap/',
    },
    {
      variable: 'tidal_information',
      title: 'Official Port Tide Tables (LAT)',
      datasetId: 'hydrographic-port-tide-tables (unavailable)',
      sourceAgency: 'Indian Hydrographic / Survey of India / Port Authorities',
      kind: 'historical_archive',
      accessStatus: 'auth_required',
      spatialResolution: 'Port tide gauge station',
      temporalResolution: 'High/low water times',
      datumOrConvention: 'Referenced to local Chart Datum / Lowest Astronomical Tide (LAT)',
      unit: 'm (LAT)',
      currentValue: null,
      observationTime: null,
      freshnessLabel: 'Not connected',
      series: [],
      caveat:
        'No open authorized JSON API for official Indian port tide tables is connected. Use Sea Level Height (MSL) above only as a coarse regional model indication—never as official harbour tide timings.',
      docsUrl: 'https://incois.gov.in/',
    },
  ];

  const snapshot: OceanIntelligenceSnapshot = {
    schemaVersion: '1.0',
    requestedLocation: { label, latitude, longitude },
    modelGridLocation: {
      latitude: asFiniteNumber(payload.latitude),
      longitude: asFiniteNumber(payload.longitude),
    },
    timezone,
    timezoneAbbreviation,
    fetchedAt: new Date().toISOString(),
    fromCache: false,
    prototypeDesignation: 'non-commercial-prototype',
    datasets,
    warnings,
  };

  snapshotCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    snapshot,
  });

  return snapshot;
}
