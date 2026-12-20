import type { HourlyForecastPoint, MarineWeatherData, UnitSystem } from '../types/navigation';

/**
 * Reusable marine weather & atmospheric forecast service powered by Open-Meteo.
 *
 * Licensing note:
 * - Free public endpoints (`api.open-meteo.com` / `marine-api.open-meteo.com`)
 *   are licensed strictly for NON-COMMERCIAL use with attribution (CC BY 4.0).
 * - Commercial / startup production deployment requires a paid Open-Meteo API
 *   subscription and switching to `customer-api.open-meteo.com` /
 *   `customer-marine-api.open-meteo.com` with an authorized API key.
 */

export const WEATHER_API_BASE = 'https://api.open-meteo.com/v1/forecast';
export const MARINE_API_BASE = 'https://marine-api.open-meteo.com/v1/marine';
export const DATA_SOURCE_LABEL = 'Open-Meteo Weather & Marine APIs';
export const DATA_SOURCE_LICENSE_NOTE =
  'Free Open-Meteo endpoints are for non-commercial use only (CC BY 4.0 attribution). Commercial startup operation requires a paid Open-Meteo subscription and authorized API key.';

const REQUEST_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes to respect rate limits
export const MANUAL_REFRESH_COOLDOWN_MS = 15000; // 15s cooldown per location

interface CacheEntry {
  expiresAt: number;
  data: MarineWeatherData;
}

const forecastCache = new Map<string, CacheEntry>();

function buildCacheKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function fetchJsonWithTimeout(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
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

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (response.status === 429) {
      throw new Error('Rate limit reached. Please wait a moment before refreshing.');
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Unable to retrieve forecast data.`);
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object') {
      throw new Error('Unexpected response format received from forecast API.');
    }
    return payload as Record<string, unknown>;
  } catch (err) {
    if (timedOut) {
      throw new Error('Request timed out after 10 seconds. Check connection and try again.');
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Network error while fetching forecast data.');
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}

interface RawSeries {
  time?: unknown;
  temperature_2m?: unknown;
  weather_code?: unknown;
  wind_speed_10m?: unknown;
  wind_direction_10m?: unknown;
  wave_height?: unknown;
  wave_period?: unknown;
  sea_surface_temperature?: unknown;
}

function getArrayNumber(arr: unknown, idx: number): number | null {
  if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return null;
  return asFiniteNumber(arr[idx]);
}

function mergeHourlyForecast(
  weatherHourly: RawSeries | null,
  marineHourly: RawSeries | null,
  referenceTimeIso: string | null
): HourlyForecastPoint[] {
  const weatherTimes = Array.isArray(weatherHourly?.time) ? (weatherHourly.time as unknown[]) : [];
  const marineTimes = Array.isArray(marineHourly?.time) ? (marineHourly.time as unknown[]) : [];

  const timeList = weatherTimes.length > 0 ? weatherTimes : marineTimes;
  if (timeList.length === 0) return [];

  const marineIndexByTime = new Map<string, number>();
  marineTimes.forEach((t, idx) => {
    if (typeof t === 'string') {
      marineIndexByTime.set(t, idx);
    }
  });

  const weatherIndexByTime = new Map<string, number>();
  weatherTimes.forEach((t, idx) => {
    if (typeof t === 'string') {
      weatherIndexByTime.set(t, idx);
    }
  });

  // Start at the first hourly timestamp at or after the current hour prefix
  const refPrefix = referenceTimeIso ? referenceTimeIso.slice(0, 13) : '';
  let startIndex = 0;
  if (refPrefix) {
    const found = timeList.findIndex((t) => typeof t === 'string' && t.slice(0, 13) >= refPrefix);
    if (found >= 0) {
      startIndex = found;
    }
  }

  const points: HourlyForecastPoint[] = [];
  const maxPoints = 12;

  for (let i = startIndex; i < timeList.length && points.length < maxPoints; i++) {
    const time = timeList[i];
    if (typeof time !== 'string') continue;

    const wIdx = weatherIndexByTime.get(time) ?? -1;
    const mIdx = marineIndexByTime.get(time) ?? -1;

    points.push({
      time,
      windSpeedKn: getArrayNumber(weatherHourly?.wind_speed_10m, wIdx),
      windDirectionDeg: getArrayNumber(weatherHourly?.wind_direction_10m, wIdx),
      airTemperatureC: getArrayNumber(weatherHourly?.temperature_2m, wIdx),
      weatherCode: getArrayNumber(weatherHourly?.weather_code, wIdx),
      waveHeightM: getArrayNumber(marineHourly?.wave_height, mIdx),
      wavePeriodS: getArrayNumber(marineHourly?.wave_period, mIdx),
      seaSurfaceTempC: getArrayNumber(marineHourly?.sea_surface_temperature, mIdx),
    });
  }

  return points;
}

export interface FetchMarineWeatherOptions {
  latitude: number;
  longitude: number;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

export async function fetchMarineWeather({
  latitude,
  longitude,
  bypassCache = false,
  signal,
}: FetchMarineWeatherOptions): Promise<MarineWeatherData> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('Invalid coordinates supplied for weather lookup.');
  }

  const cacheKey = buildCacheKey(latitude, longitude);
  if (!bypassCache) {
    const cached = forecastCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.data, fromCache: true };
    }
  }

  const latParam = latitude.toFixed(4);
  const lonParam = longitude.toFixed(4);

  const weatherParams = new URLSearchParams({
    latitude: latParam,
    longitude: lonParam,
    current: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m',
    hourly: 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m',
    wind_speed_unit: 'kn',
    timezone: 'auto',
    forecast_days: '2',
  });

  const marineParams = new URLSearchParams({
    latitude: latParam,
    longitude: lonParam,
    current: 'wave_height,wave_period,sea_surface_temperature',
    hourly: 'wave_height,wave_period,sea_surface_temperature',
    cell_selection: 'sea',
    timezone: 'auto',
    forecast_days: '2',
  });

  const [weatherResult, marineResult] = await Promise.allSettled([
    fetchJsonWithTimeout(`${WEATHER_API_BASE}?${weatherParams.toString()}`, signal),
    fetchJsonWithTimeout(`${MARINE_API_BASE}?${marineParams.toString()}`, signal),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Request cancelled.', 'AbortError');
  }

  const partialWarnings: string[] = [];

  if (weatherResult.status === 'rejected' && marineResult.status === 'rejected') {
    const firstMsg =
      weatherResult.reason instanceof Error
        ? weatherResult.reason.message
        : 'Unable to reach weather service.';
    throw new Error(`Could not load forecast data. ${firstMsg}`);
  }

  let weatherPayload: Record<string, unknown> | null = null;
  let marinePayload: Record<string, unknown> | null = null;

  if (weatherResult.status === 'fulfilled') {
    weatherPayload = weatherResult.value;
  } else {
    partialWarnings.push(
      `Atmospheric weather feed unavailable: ${
        weatherResult.reason instanceof Error ? weatherResult.reason.message : 'Request failed'
      }`
    );
  }

  if (marineResult.status === 'fulfilled') {
    marinePayload = marineResult.value;
  } else {
    partialWarnings.push(
      `Marine wave/SST feed unavailable: ${
        marineResult.reason instanceof Error ? marineResult.reason.message : 'Request failed'
      }`
    );
  }

  const weatherCurrent = (weatherPayload?.current ?? null) as Record<string, unknown> | null;
  const marineCurrent = (marinePayload?.current ?? null) as Record<string, unknown> | null;
  const weatherHourly = (weatherPayload?.hourly ?? null) as RawSeries | null;
  const marineHourly = (marinePayload?.hourly ?? null) as RawSeries | null;

  const forecastTime =
    asStringOrNull(weatherCurrent?.time) ?? asStringOrNull(marineCurrent?.time);

  const timezone =
    asStringOrNull(weatherPayload?.timezone) ??
    asStringOrNull(marinePayload?.timezone) ??
    'Local';
  const timezoneAbbreviation =
    asStringOrNull(weatherPayload?.timezone_abbreviation) ??
    asStringOrNull(marinePayload?.timezone_abbreviation) ??
    '';

  const waveHeightM = asFiniteNumber(marineCurrent?.wave_height);
  const wavePeriodS = asFiniteNumber(marineCurrent?.wave_period);
  const seaSurfaceTempC = asFiniteNumber(marineCurrent?.sea_surface_temperature);

  if (
    marinePayload &&
    waveHeightM === null &&
    wavePeriodS === null &&
    seaSurfaceTempC === null
  ) {
    partialWarnings.push(
      'Marine wave and sea surface temperature values are unavailable at this coordinate (for example, an inland location outside the ocean model grid).'
    );
  }

  const data: MarineWeatherData = {
    requestedLatitude: latitude,
    requestedLongitude: longitude,
    weatherGridLatitude: asFiniteNumber(weatherPayload?.latitude),
    weatherGridLongitude: asFiniteNumber(weatherPayload?.longitude),
    marineGridLatitude: asFiniteNumber(marinePayload?.latitude),
    marineGridLongitude: asFiniteNumber(marinePayload?.longitude),
    timezone,
    timezoneAbbreviation,
    forecastTime,
    fetchedAt: new Date().toISOString(),
    windSpeedKn: asFiniteNumber(weatherCurrent?.wind_speed_10m),
    windDirectionDeg: asFiniteNumber(weatherCurrent?.wind_direction_10m),
    airTemperatureC: asFiniteNumber(weatherCurrent?.temperature_2m),
    weatherCode: asFiniteNumber(weatherCurrent?.weather_code),
    waveHeightM,
    wavePeriodS,
    seaSurfaceTempC,
    hourly: mergeHourlyForecast(weatherHourly, marineHourly, forecastTime),
    weatherStatus: weatherPayload ? 'ok' : 'error',
    marineStatus: marinePayload ? 'ok' : 'error',
    partialWarnings,
    sourceLabel: DATA_SOURCE_LABEL,
    fromCache: false,
  };

  if (weatherPayload && marinePayload) {
    forecastCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data,
    });
  }

  return data;
}

export function requestBrowserLocation(): Promise<{
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS location is not supported by this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : null,
        });
      },
      (geoError) => {
        if (geoError.code === geoError.PERMISSION_DENIED) {
          reject(
            new Error(
              'Location permission denied. Allow location access in your browser settings or pick a harbour.'
            )
          );
          return;
        }
        if (geoError.code === geoError.POSITION_UNAVAILABLE) {
          reject(
            new Error('Your device could not determine a GPS position. Try selecting a harbour.')
          );
          return;
        }
        if (geoError.code === geoError.TIMEOUT) {
          reject(new Error('GPS location request timed out. Try again or select a harbour.'));
          return;
        }
        reject(new Error('Unable to read GPS location right now.'));
      },
      {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  });
}

export function formatWindValue(windSpeedKn: number | null, unitSystem: UnitSystem): string {
  if (windSpeedKn === null) return '—';
  const value = unitSystem === 'nautical' ? windSpeedKn : windSpeedKn * 1.852;
  return value.toFixed(1);
}

export function getWindUnitLabel(unitSystem: UnitSystem): string {
  return unitSystem === 'nautical' ? 'kn' : 'km/h';
}

export function degreesToCompass(degrees: number | null): string {
  if (degrees === null) return '—';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((degrees % 360) + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}

export function formatCoordinates(latitude: number, longitude: number): string {
  const latLabel = `${Math.abs(latitude).toFixed(4)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(longitude).toFixed(4)}° ${longitude >= 0 ? 'E' : 'W'}`;
  return `${latLabel}, ${lonLabel}`;
}

export function formatForecastTimestamp(isoString: string | null, tzAbbr = ''): string {
  if (!isoString) return 'Unavailable';
  // Open-Meteo returns local ISO strings without offset when timezone=auto (e.g., "2026-12-20T10:45")
  const match = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return isoString;
  const [, year, month, day, hour, minute] = match;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = Number(month) - 1;
  const monthLabel = monthNames[mIdx] ?? month;
  return `${Number(day)} ${monthLabel} ${year}, ${hour}:${minute}${tzAbbr ? ` ${tzAbbr}` : ''}`;
}

export function formatHourLabel(isoString: string): string {
  const match = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return isoString;
  const [, , month, day, hour, minute] = match;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = monthNames[Number(month) - 1] ?? month;
  return `${Number(day)} ${monthLabel} · ${hour}:${minute}`;
}

export function formatUpdatedTime(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'Not loaded';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

export function describeWeatherCode(code: number | null): string {
  if (code === null) return 'Unavailable';
  return WMO_WEATHER_LABELS[Math.round(code)] ?? `WMO code ${Math.round(code)}`;
}
