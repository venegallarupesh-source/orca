import { INDIAN_HARBOURS } from '../data/platformContent';
import type { AssistantToolTrace } from '../types/assistant';
import type { HarbourOption } from '../types/navigation';
import {
  DATA_SOURCE_LABEL,
  DATA_SOURCE_LICENSE_NOTE,
  degreesToCompass,
  describeWeatherCode,
  fetchMarineWeather,
} from '../services/marineWeatherService';
import {
  fetchOceanIntelligence,
  OCEAN_PROVIDER_AUDIT,
} from '../services/oceanIntelligenceService';
import {
  fetchOfficialPfzAdvisory,
  OFFICIAL_PFZ_LINKS,
  PFZ_ACCESS_LIMITATION,
  PFZ_DISCLAIMER,
  PFZ_SOURCE_NAME,
} from '../services/pfzAdvisoryService';

/**
 * Validated tool declarations for Gemini function calling.
 * All JSON Schema types are lowercase per Gemini Interactions API requirements.
 */
export const MARINE_TOOL_DECLARATIONS = [
  {
    type: 'function' as const,
    name: 'list_indian_harbours',
    description:
      'List verified Indian fishing harbours supported by ORCA – SAGAR, including IDs, states, basins, PFZ sectors, and exact latitude/longitude coordinates. Use this when resolving a harbour name or checking which Andhra Pradesh or coastal harbours are supported.',
    parameters: {
      type: 'object',
      properties: {
        state: {
          type: 'string',
          description: 'Optional state filter such as "Andhra Pradesh", "Kerala", or "Tamil Nadu".',
        },
        priorityRegionOnly: {
          type: 'boolean',
          description: 'If true, return only prioritized Andhra Pradesh coastal harbours.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_marine_weather',
    description:
      'Fetch live coastal marine weather and atmospheric forecast data from Open-Meteo (non-commercial tier) for a verified harbourId or explicit latitude/longitude coordinates. Returns wind speed (kn & km/h), wind direction, wave height (m), wave period (s), sea surface temperature (°C), air temperature (°C), WMO weather condition, timestamps, next 6 hourly steps, and any missing-data/inland warnings.',
    parameters: {
      type: 'object',
      properties: {
        harbourId: {
          type: 'string',
          description:
            'Optional verified harbour ID (e.g. "vizag", "kakinada", "machilipatnam", "nizampatnam", "krishnapatnam", "kochi", "kasimedu", "veraval", "sassoon", "malim", "mangaluru", "paradip", "digha", "port-blair").',
        },
        latitude: {
          type: 'number',
          description: 'Optional latitude in decimal degrees (-90 to 90). Use with longitude when no harbourId is provided.',
        },
        longitude: {
          type: 'number',
          description: 'Optional longitude in decimal degrees (-180 to 180). Use with latitude when no harbourId is provided.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_ocean_intelligence',
    description:
      'Fetch current oceanographic model variables and dataset availability status for a verified harbourId or latitude/longitude coordinates. Returns connected Open-Meteo Marine model data (sea surface temperature, ocean surface current speed & direction heading towards, combined sea level height relative to MSL) along with explicit unavailable/auth-required statuses for satellite chlorophyll-a and official port LAT tide tables.',
    parameters: {
      type: 'object',
      properties: {
        harbourId: {
          type: 'string',
          description: 'Optional verified harbour ID (e.g. "vizag", "kakinada", "kochi").',
        },
        latitude: {
          type: 'number',
          description: 'Optional latitude in decimal degrees (-90 to 90).',
        },
        longitude: {
          type: 'number',
          description: 'Optional longitude in decimal degrees (-180 to 180).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_pfz_advisory',
    description:
      'Check official INCOIS Potential Fishing Zone (PFZ) advisory availability, coastal sector mapping, access limitations, and verified official government links for a harbourId. Does not return fabricated fishing coordinates.',
    parameters: {
      type: 'object',
      properties: {
        harbourId: {
          type: 'string',
          description: 'Verified harbour ID (e.g. "vizag", "kakinada", "machilipatnam", "nizampatnam", "krishnapatnam").',
        },
      },
      required: ['harbourId'],
    },
  },
];

export interface ExecutedToolResult {
  output: Record<string, unknown>;
  trace: AssistantToolTrace;
  sources: string[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 120) : undefined;
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function findHarbour(idOrName?: string): HarbourOption | undefined {
  if (!idOrName) return undefined;
  const needle = idOrName.toLowerCase();
  return INDIAN_HARBOURS.find(
    (h) =>
      h.id.toLowerCase() === needle ||
      h.name.toLowerCase() === needle ||
      h.name.toLowerCase().includes(needle)
  );
}

function resolveCoordinates(args: Record<string, unknown>): {
  harbour?: HarbourOption;
  label: string;
  latitude: number;
  longitude: number;
} | { error: string } {
  const harbourId = asOptionalString(args.harbourId);
  const lat = asOptionalNumber(args.latitude);
  const lon = asOptionalNumber(args.longitude);

  if (harbourId) {
    const harbour = findHarbour(harbourId);
    if (!harbour) {
      return {
        error: `Unknown harbourId "${harbourId}". Call list_indian_harbours to check valid IDs, or provide valid latitude and longitude.`,
      };
    }
    return {
      harbour,
      label: harbour.name,
      latitude: harbour.latitude,
      longitude: harbour.longitude,
    };
  }

  if (lat !== undefined && lon !== undefined) {
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { error: 'Coordinates out of range. Latitude must be -90..90 and longitude -180..180.' };
    }
    return {
      label: `Coordinate (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      latitude: lat,
      longitude: lon,
    };
  }

  return {
    error: 'Missing location. Specify a valid harbourId or both latitude and longitude.',
  };
}

export async function executeMarineTool(
  name: string,
  rawArgs: unknown,
  signal?: AbortSignal
): Promise<ExecutedToolResult> {
  const args = asRecord(rawArgs);

  if (name === 'list_indian_harbours') {
    const stateFilter = asOptionalString(args.state)?.toLowerCase();
    const priorityOnly = args.priorityRegionOnly === true;

    const matches = INDIAN_HARBOURS.filter((h) => {
      if (priorityOnly && h.priorityRegion !== 'andhra-pradesh') return false;
      if (stateFilter && !h.state.toLowerCase().includes(stateFilter)) return false;
      return true;
    }).map((h) => ({
      id: h.id,
      name: h.name,
      state: h.state,
      basin: h.basin,
      pfzSector: h.pfzSector,
      priorityRegion: h.priorityRegion ?? null,
      latitude: h.latitude,
      longitude: h.longitude,
    }));

    return {
      output: {
        count: matches.length,
        harbours: matches,
        source: 'ORCA – SAGAR verified harbour coordinate registry',
      },
      trace: {
        tool: name,
        label: 'Harbour Registry',
        status: 'ok',
        summary: `Returned ${matches.length} supported Indian harbour${matches.length === 1 ? '' : 's'}`,
      },
      sources: ['ORCA – SAGAR Harbour Registry'],
    };
  }

  if (name === 'get_marine_weather') {
    const resolved = resolveCoordinates(args);
    if ('error' in resolved) {
      return {
        output: { status: 'error', error: resolved.error },
        trace: {
          tool: name,
          label: 'Marine Weather',
          status: 'error',
          summary: resolved.error,
        },
        sources: [],
      };
    }

    try {
      const data = await fetchMarineWeather({
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        signal,
      });

      const hasMarineValues =
        data.waveHeightM !== null || data.wavePeriodS !== null || data.seaSurfaceTempC !== null;
      const windSpeedKmh =
        data.windSpeedKn !== null ? Number((data.windSpeedKn * 1.852).toFixed(1)) : null;

      return {
        output: {
          status: hasMarineValues ? 'ok' : 'partial',
          location: resolved.label,
          requestedCoordinates: {
            latitude: resolved.latitude,
            longitude: resolved.longitude,
          },
          modelGridCoordinates: {
            weatherLat: data.weatherGridLatitude,
            weatherLon: data.weatherGridLongitude,
            marineLat: data.marineGridLatitude,
            marineLon: data.marineGridLongitude,
          },
          forecastTime: data.forecastTime,
          timezone: data.timezone,
          timezoneAbbreviation: data.timezoneAbbreviation,
          fetchedAtUtc: data.fetchedAt,
          fromCache: data.fromCache,
          current: {
            condition: describeWeatherCode(data.weatherCode),
            windSpeedKn: data.windSpeedKn,
            windSpeedKmh,
            windDirectionDeg: data.windDirectionDeg,
            windDirectionCompass: degreesToCompass(data.windDirectionDeg),
            waveHeightM: data.waveHeightM,
            wavePeriodS: data.wavePeriodS,
            seaSurfaceTempC: data.seaSurfaceTempC,
            airTemperatureC: data.airTemperatureC,
          },
          nextHours: data.hourly.slice(0, 6).map((h) => ({
            time: h.time,
            condition: describeWeatherCode(h.weatherCode),
            windSpeedKn: h.windSpeedKn,
            windSpeedKmh: h.windSpeedKn !== null ? Number((h.windSpeedKn * 1.852).toFixed(1)) : null,
            windDirectionDeg: h.windDirectionDeg,
            waveHeightM: h.waveHeightM,
            wavePeriodS: h.wavePeriodS,
            seaSurfaceTempC: h.seaSurfaceTempC,
            airTemperatureC: h.airTemperatureC,
          })),
          weatherStatus: data.weatherStatus,
          marineStatus: data.marineStatus,
          missingDataWarnings: data.partialWarnings,
          source: DATA_SOURCE_LABEL,
          licenseNote: DATA_SOURCE_LICENSE_NOTE,
          safetyDisclaimer:
            'Model forecast only. Not an official marine warning or offshore safety clearance. Always verify IMD/INCOIS bulletins and harbour signals before sailing.',
        },
        trace: {
          tool: name,
          label: 'Open-Meteo Marine Weather',
          status: hasMarineValues ? 'ok' : 'unavailable',
          summary: hasMarineValues
            ? `${resolved.label} · Wind ${data.windSpeedKn ?? '—'} kn, Wave ${data.waveHeightM ?? '—'} m, SST ${data.seaSurfaceTempC ?? '—'} °C`
            : `${resolved.label} · Atmospheric data loaded; marine wave/SST unavailable (null)`,
          timestamp: data.forecastTime
            ? `${data.forecastTime}${data.timezoneAbbreviation ? ` ${data.timezoneAbbreviation}` : ''}`
            : data.fetchedAt,
        },
        sources: ['Open-Meteo Weather & Marine APIs (non-commercial tier, CC BY 4.0)'],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch marine weather data.';
      return {
        output: { status: 'error', error: msg, source: DATA_SOURCE_LABEL },
        trace: {
          tool: name,
          label: 'Open-Meteo Marine Weather',
          status: 'error',
          summary: msg,
        },
        sources: [],
      };
    }
  }

  if (name === 'get_ocean_intelligence') {
    const resolved = resolveCoordinates(args);
    if ('error' in resolved) {
      return {
        output: { status: 'error', error: resolved.error },
        trace: {
          tool: name,
          label: 'Ocean Intelligence',
          status: 'error',
          summary: resolved.error,
        },
        sources: [],
      };
    }

    try {
      const snapshot = await fetchOceanIntelligence({
        label: resolved.label,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        signal,
      });

      const connectedCount = snapshot.datasets.filter(
        (d) => d.accessStatus === 'connected' && d.currentValue !== null
      ).length;

      return {
        output: {
          status: connectedCount > 0 ? 'ok' : 'partial',
          location: snapshot.requestedLocation,
          modelGridLocation: snapshot.modelGridLocation,
          timezone: snapshot.timezone,
          timezoneAbbreviation: snapshot.timezoneAbbreviation,
          fetchedAtUtc: snapshot.fetchedAt,
          fromCache: snapshot.fromCache,
          prototypeDesignation: snapshot.prototypeDesignation,
          datasets: snapshot.datasets.map((d) => ({
            variable: d.variable,
            title: d.title,
            sourceAgency: d.sourceAgency,
            kind: d.kind,
            accessStatus: d.accessStatus,
            spatialResolution: d.spatialResolution,
            temporalResolution: d.temporalResolution,
            datumOrConvention: d.datumOrConvention,
            unit: d.unit,
            currentValue: d.currentValue,
            secondaryValue: d.secondaryValue ?? null,
            secondaryLabel: d.secondaryLabel ?? null,
            secondaryUnit: d.secondaryUnit ?? null,
            observationTime: d.observationTime,
            freshnessLabel: d.freshnessLabel,
            caveat: d.caveat,
          })),
          warnings: snapshot.warnings,
          providerAuditSummary: OCEAN_PROVIDER_AUDIT.map((p) => ({
            provider: p.provider,
            accessStatus: p.accessStatus,
            variablesCovered: p.variablesCovered,
            authAndLicensing: p.authAndLicensing,
          })),
        },
        trace: {
          tool: name,
          label: 'Ocean Intelligence',
          status: connectedCount > 0 ? 'ok' : 'unavailable',
          summary:
            connectedCount > 0
              ? `${resolved.label} · ${connectedCount} model variables loaded; Chlorophyll-a & LAT tide tables unavailable`
              : `${resolved.label} · Ocean model values unavailable (null) at this coordinate`,
          timestamp: snapshot.datasets[0]?.observationTime
            ? `${snapshot.datasets[0].observationTime}${snapshot.timezoneAbbreviation ? ` ${snapshot.timezoneAbbreviation}` : ''}`
            : snapshot.fetchedAt,
        },
        sources: ['Open-Meteo Marine Physics Model (non-commercial tier, CC BY 4.0)'],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch ocean intelligence data.';
      return {
        output: { status: 'error', error: msg },
        trace: {
          tool: name,
          label: 'Ocean Intelligence',
          status: 'error',
          summary: msg,
        },
        sources: [],
      };
    }
  }

  if (name === 'get_pfz_advisory') {
    const harbourId = asOptionalString(args.harbourId);
    const harbour = findHarbour(harbourId);
    if (!harbour) {
      return {
        output: {
          status: 'error',
          error: `Unknown harbourId "${harbourId ?? ''}". Call list_indian_harbours to check valid IDs.`,
        },
        trace: {
          tool: name,
          label: 'INCOIS PFZ Advisory',
          status: 'error',
          summary: 'Harbour ID not recognized',
        },
        sources: [],
      };
    }

    const record = await fetchOfficialPfzAdvisory(harbour.id, signal);
    return {
      output: {
        harbourId: harbour.id,
        harbourName: harbour.name,
        state: harbour.state,
        sector: record.sector,
        sourceName: PFZ_SOURCE_NAME,
        status: record.status,
        accessLimitation: PFZ_ACCESS_LIMITATION,
        issueDate: record.issueDate,
        validFrom: record.validFrom,
        validUntil: record.validUntil,
        verifiedZoneCoordinates: record.zones,
        officialLinks: OFFICIAL_PFZ_LINKS.map((l) => ({
          title: l.title,
          typeLabel: l.typeLabel,
          url: l.url,
        })),
        disclaimer: PFZ_DISCLAIMER,
        checkedAtUtc: record.checkedAt,
      },
      trace: {
        tool: name,
        label: 'INCOIS PFZ Access',
        status: 'unavailable',
        summary: `${harbour.pfzSector} · No live authorized PFZ coordinate feed; official INCOIS portal links provided`,
        timestamp: record.checkedAt,
      },
      sources: ['INCOIS Official Portal Links (live API feed not connected)'],
    };
  }

  return {
    output: { status: 'error', error: `Unsupported tool "${name}".` },
    trace: {
      tool: name,
      label: name,
      status: 'error',
      summary: 'Unsupported tool call',
    },
    sources: [],
  };
}
