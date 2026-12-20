// server.ts
import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

// src/server/geminiAssistant.ts
import { GoogleGenAI } from "@google/genai";

// src/server/autonomousPlanner.ts
import crypto from "node:crypto";

// src/data/platformContent.ts
var INDIAN_HARBOURS = [
  // Andhra Pradesh priority coastal fishing regions
  { id: "vizag", name: "Visakhapatnam Fishing Harbour", state: "Andhra Pradesh", basin: "Bay of Bengal", latitude: 17.6958, longitude: 83.3025, pfzSector: "North Andhra Pradesh", priorityRegion: "andhra-pradesh" },
  { id: "kakinada", name: "Kakinada Fishing Harbour", state: "Andhra Pradesh", basin: "Bay of Bengal", latitude: 16.9313, longitude: 82.3058, pfzSector: "North Andhra Pradesh", priorityRegion: "andhra-pradesh" },
  { id: "machilipatnam", name: "Machilipatnam / Gilakaladindi", state: "Andhra Pradesh", basin: "Bay of Bengal", latitude: 16.1468, longitude: 81.1623, pfzSector: "South Andhra Pradesh", priorityRegion: "andhra-pradesh" },
  { id: "nizampatnam", name: "Nizampatnam Fishing Harbour", state: "Andhra Pradesh", basin: "Bay of Bengal", latitude: 15.884, longitude: 80.6387, pfzSector: "South Andhra Pradesh", priorityRegion: "andhra-pradesh" },
  { id: "krishnapatnam", name: "Krishnapatnam Port", state: "Andhra Pradesh", basin: "Bay of Bengal", latitude: 14.25, longitude: 80.1333, pfzSector: "South Andhra Pradesh", priorityRegion: "andhra-pradesh" },
  // Other Indian coastal harbours
  { id: "veraval", name: "Veraval Fishing Harbour", state: "Gujarat", basin: "Arabian Sea", latitude: 20.9019, longitude: 70.3755, pfzSector: "Gujarat" },
  { id: "sassoon", name: "Sassoon Dock, Mumbai", state: "Maharashtra", basin: "Arabian Sea", latitude: 18.9116, longitude: 72.8261, pfzSector: "Maharashtra" },
  { id: "malim", name: "Malim Jetty, Panaji", state: "Goa", basin: "Arabian Sea", latitude: 15.5052, longitude: 73.8339, pfzSector: "Goa" },
  { id: "mangaluru", name: "Mangaluru Old Port", state: "Karnataka", basin: "Arabian Sea", latitude: 12.8483, longitude: 74.8364, pfzSector: "Karnataka" },
  { id: "kochi", name: "Thoppumpady, Kochi", state: "Kerala", basin: "Arabian Sea", latitude: 9.9387, longitude: 76.2624, pfzSector: "Kerala" },
  { id: "kasimedu", name: "Kasimedu, Chennai", state: "Tamil Nadu", basin: "Bay of Bengal", latitude: 13.1236, longitude: 80.2998, pfzSector: "North Tamil Nadu" },
  { id: "paradip", name: "Paradip Fishing Harbour", state: "Odisha", basin: "Bay of Bengal", latitude: 20.2777, longitude: 86.6928, pfzSector: "Odisha" },
  { id: "digha", name: "Shankarpur / Digha", state: "West Bengal", basin: "Bay of Bengal", latitude: 21.6391, longitude: 87.5741, pfzSector: "West Bengal" },
  { id: "port-blair", name: "Junglighat, Port Blair", state: "Andaman & Nicobar", basin: "Andaman Sea", latitude: 11.6619, longitude: 92.7305, pfzSector: "Andaman & Nicobar Islands" }
];

// src/server/spatialTemporalEngine.ts
var DEFAULT_SPATIAL_TOLERANCE_KM = 25;
var DEFAULT_TEMPORAL_TOLERANCE_HOURS = 6;
var DEFAULT_FRESH_MAX_AGE_HOURS = 6;
var DEFAULT_RECENT_MAX_AGE_HOURS = 24;
var CONFLICT_TIME_TOLERANCE_HOURS = 3;
var IST_OFFSET_MS = 5.5 * 60 * 60 * 1e3;
var CANONICAL_VARIABLES = {
  windSpeed: {
    canonical: "windSpeed",
    label: "Wind Speed",
    canonicalUnit: "kn",
    aliases: ["windSpeedKn", "windSpeedKmh", "wind_speed", "windSpeedMs"],
    conflictThreshold: 3,
    // kn
    steadyTrendThreshold: 2,
    // kn
    preferredTools: ["get_marine_weather"],
    queryRegex: /\b(wind|gust|breeze|knots?|km\/h)\b|గాలి|हवा|காற்று|ಗಾಳಿ|കാറ്റ്/i
  },
  windDirection: {
    canonical: "windDirection",
    label: "Wind Direction",
    canonicalUnit: "\xB0",
    aliases: ["windDirectionDeg", "wind_direction"],
    conflictThreshold: 35,
    // degrees
    steadyTrendThreshold: null,
    preferredTools: ["get_marine_weather"],
    queryRegex: /\b(wind\s+direction|bearing|heading)\b|గాలి\s*దిశ|हवा\s*की\s*दिशा/i
  },
  waveHeight: {
    canonical: "waveHeight",
    label: "Wave Height",
    canonicalUnit: "m",
    aliases: ["waveHeightM", "wave_height", "waveHeightFt"],
    conflictThreshold: 0.25,
    // m
    steadyTrendThreshold: 0.15,
    // m
    preferredTools: ["get_marine_weather"],
    queryRegex: /\b(wave|waves|swell|surf|chop|sea\s*state)\b|అల|అలలు|लहर|अले|அலை|ಅಲೆ|തിരമാല/i
  },
  wavePeriod: {
    canonical: "wavePeriod",
    label: "Wave Period",
    canonicalUnit: "s",
    aliases: ["wavePeriodS", "wave_period"],
    conflictThreshold: 1.5,
    // s
    steadyTrendThreshold: 1,
    // s
    preferredTools: ["get_marine_weather"],
    queryRegex: /\b(wave\s+period|swell\s+period|period)\b/i
  },
  seaSurfaceTemp: {
    canonical: "seaSurfaceTemp",
    label: "Sea Surface Temperature",
    canonicalUnit: "\xB0C",
    aliases: ["seaSurfaceTempC", "sea_surface_temperature", "sst", "seaSurfaceTempF"],
    conflictThreshold: 0.5,
    // °C
    steadyTrendThreshold: 0.3,
    // °C
    preferredTools: ["get_marine_weather", "get_ocean_intelligence"],
    queryRegex: /\b(sst|sea\s*(?:surface)?\s*temp(?:erature)?|water\s*temp(?:erature)?)\b|సముద్ర\s*ఉష్ణోగ్రత|समुद्री\s*तापमान/i
  },
  airTemp: {
    canonical: "airTemp",
    label: "Air Temperature",
    canonicalUnit: "\xB0C",
    aliases: ["airTemperatureC", "airTempC", "temperature_2m", "airTemperatureF"],
    conflictThreshold: 1.5,
    // °C
    steadyTrendThreshold: 1,
    // °C
    preferredTools: ["get_marine_weather"],
    queryRegex: /\b(air\s*temp(?:erature)?|weather\s*temp(?:erature)?)\b|ఉష్ణోగ్రత|तापमान/i
  },
  oceanCurrentSpeed: {
    canonical: "oceanCurrentSpeed",
    label: "Ocean Surface Current",
    canonicalUnit: "km/h",
    aliases: ["oceanCurrentSpeedKmh", "ocean_current_velocity", "currentSpeedMs", "currentSpeedKn"],
    conflictThreshold: 0.75,
    // km/h
    steadyTrendThreshold: 0.3,
    // km/h
    preferredTools: ["get_ocean_intelligence"],
    queryRegex: /\b(current|currents|drift|ocean\s*flow)\b|ప్రవాహ|धारा|நீரோட்டம்|ಪ್ರವಾಹ|ഒഴുക്ക്/i
  },
  seaLevelHeight: {
    canonical: "seaLevelHeight",
    label: "Sea Level Height (MSL)",
    canonicalUnit: "m",
    aliases: ["seaLevelHeightMslM", "sea_level_height_msl", "ssh", "seaLevelHeightCm"],
    conflictThreshold: 0.2,
    // m
    steadyTrendThreshold: 0.1,
    // m
    preferredTools: ["get_ocean_intelligence"],
    queryRegex: /\b(sea\s*level|ssh|msl|water\s*level|sea\s*surface\s*height)\b|సముద్ర\s*మట్టం|समुद्र\s*स्तर/i
  },
  chlorophyllA: {
    canonical: "chlorophyllA",
    label: "Satellite Chlorophyll-a",
    canonicalUnit: "mg/m\xB3",
    aliases: ["chlorophyllA", "chlorophyll"],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ["get_ocean_intelligence"],
    unavailableFeed: true,
    queryRegex: /\b(chlorophyll|chl-?a|plankton|ocean\s*colou?r)\b|క్లోరోఫిల్|क्लोरोफिल/i
  },
  officialTideLat: {
    canonical: "officialTideLat",
    label: "Official Port Tide Table (LAT)",
    canonicalUnit: "m",
    aliases: ["officialPortTideLat", "tideLat"],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ["get_ocean_intelligence"],
    unavailableFeed: true,
    queryRegex: /\b(tides?|tidal|high\s*tide|low\s*tide)\b|ఆటుపోట్లు|ज्वार|அலை\s*ఏற்றம்/i
  },
  pfzCoordinates: {
    canonical: "pfzCoordinates",
    label: "Official INCOIS PFZ Coordinates",
    canonicalUnit: "coords",
    aliases: ["verifiedZoneCoordinates", "pfzCoordinates"],
    conflictThreshold: null,
    steadyTrendThreshold: null,
    preferredTools: ["get_pfz_advisory"],
    unavailableFeed: true,
    queryRegex: /\b(pfz|potential\s*fishing\s*zone|fishing\s*zone|where\s*to\s*fish|fish\s*zone)\b|చేపల\s*మండల|मछली\s*क्षेत्र/i
  }
};
var ALIAS_TO_CANONICAL = /* @__PURE__ */ new Map();
for (const spec of Object.values(CANONICAL_VARIABLES)) {
  for (const alias of spec.aliases) {
    ALIAS_TO_CANONICAL.set(alias, spec);
  }
  ALIAS_TO_CANONICAL.set(spec.canonical, spec);
}
function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}
function kmToNm(km) {
  return km / 1.852;
}
function bearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const toDeg = (rad) => rad * 180 / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}
function timezoneToOffsetSuffix(timezone) {
  if (!timezone) return null;
  const tz = timezone.trim();
  if (/^(utc|gmt|z)$/i.test(tz)) return "Z";
  if (/^(asia\/kolkata|asia\/calcutta|ist)$/i.test(tz)) return "+05:30";
  const match = tz.match(/^([+-]\d{2}:?\d{2})$/);
  if (match) {
    const raw = match[1];
    return raw.includes(":") ? raw : `${raw.slice(0, 3)}:${raw.slice(3)}`;
  }
  return null;
}
function parseTimestampToUtc(raw, sourceTimezone) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed);
  let candidate = trimmed;
  if (!hasZone) {
    if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(candidate)) {
      candidate = candidate.replace(/\s+/, "T");
    }
    const offset = timezoneToOffsetSuffix(sourceTimezone);
    if (offset) {
      candidate = `${candidate}${offset}`;
    } else {
      candidate = `${candidate}Z`;
    }
  }
  const parsedMs = Date.parse(candidate);
  if (Number.isNaN(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}
function formatIstDisplay(utcIso) {
  if (!utcIso) return null;
  const ms = Date.parse(utcIso);
  if (Number.isNaN(ms)) return null;
  const ist = new Date(ms + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = monthNames[ist.getUTCMonth()];
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hh}:${mm} IST`;
}
function buildTemporalMetadata(params) {
  const tz = params.sourceTimezone?.trim() || null;
  const observationTimeUtc = parseTimestampToUtc(params.observationTime, tz);
  const forecastIssueTimeUtc = parseTimestampToUtc(params.forecastIssueTime, tz);
  const forecastValidTimeUtc = parseTimestampToUtc(params.forecastValidTime, tz);
  const validUntilUtc = parseTimestampToUtc(params.validUntil, tz);
  const retrievedAtUtc = parseTimestampToUtc(params.retrievedAt, "UTC") ?? (/* @__PURE__ */ new Date()).toISOString();
  let primaryTimeUtc = null;
  let primaryTimeKind = "none";
  if (observationTimeUtc) {
    primaryTimeUtc = observationTimeUtc;
    primaryTimeKind = "observation";
  } else if (forecastValidTimeUtc) {
    primaryTimeUtc = forecastValidTimeUtc;
    primaryTimeKind = "forecast_valid";
  } else if (forecastIssueTimeUtc) {
    primaryTimeUtc = forecastIssueTimeUtc;
    primaryTimeKind = "forecast_issue";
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
    primaryTimeKind
  };
}
function parseMissionTimeWindow(rawTimeWindow, nowMs = Date.now(), missionLabel = null, missionCoordinates = null, config = {}) {
  const spatialToleranceKm = config.spatialToleranceKm ?? DEFAULT_SPATIAL_TOLERANCE_KM;
  const temporalToleranceHours = config.temporalToleranceHours ?? DEFAULT_TEMPORAL_TOLERANCE_HOURS;
  const trimmed = rawTimeWindow?.trim() || null;
  const nowIst = new Date(nowMs + IST_OFFSET_MS);
  const istMidnightUtcMs = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 0, 0, 0) - IST_OFFSET_MS;
  let startMs = nowMs - 2 * 60 * 60 * 1e3;
  let endMs = nowMs + temporalToleranceHours * 60 * 60 * 1e3;
  if (trimmed) {
    const lower = trimmed.toLowerCase();
    const explicitUtc = parseTimestampToUtc(trimmed, "Asia/Kolkata");
    if (explicitUtc) {
      const targetMs = Date.parse(explicitUtc);
      startMs = targetMs - 2 * 60 * 60 * 1e3;
      endMs = targetMs + 2 * 60 * 60 * 1e3;
    } else if (/next\s+(\d{1,2})\s*h/.test(lower)) {
      const hrs = Math.min(48, Math.max(1, Number(lower.match(/next\s+(\d{1,2})\s*h/)?.[1] ?? 6)));
      startMs = nowMs;
      endMs = nowMs + hrs * 60 * 60 * 1e3;
    } else if (/\btomorrow\b|రేపు|कल|நாளை|ನಾಳೆ|നാളെ/.test(lower)) {
      const tomStart = istMidnightUtcMs + 24 * 60 * 60 * 1e3;
      if (/morning|dawn|ఉదయం|सुबह/.test(lower)) {
        startMs = tomStart + 5 * 60 * 60 * 1e3;
        endMs = tomStart + 12 * 60 * 60 * 1e3;
      } else if (/afternoon|మధ్యాహ్నం|दोपहर/.test(lower)) {
        startMs = tomStart + 12 * 60 * 60 * 1e3;
        endMs = tomStart + 17 * 60 * 60 * 1e3;
      } else if (/evening|night|సాయంత్రం|రాత్రి|शाम|रात/.test(lower)) {
        startMs = tomStart + 17 * 60 * 60 * 1e3;
        endMs = tomStart + 24 * 60 * 60 * 1e3;
      } else {
        startMs = tomStart;
        endMs = tomStart + 24 * 60 * 60 * 1e3;
      }
    } else if (/\btonight\b|ఈ\s*రాత్రి/.test(lower)) {
      startMs = istMidnightUtcMs + 18 * 60 * 60 * 1e3;
      endMs = istMidnightUtcMs + 29 * 60 * 60 * 1e3;
    } else if (/\btoday\b|ఈరోజు|आज|இன்று|ಇಂದು|ഇന്ന്/.test(lower)) {
      startMs = istMidnightUtcMs;
      endMs = istMidnightUtcMs + 24 * 60 * 60 * 1e3;
    }
  }
  const targetStartUtc = new Date(startMs).toISOString();
  const targetEndUtc = new Date(endMs).toISOString();
  const displayWindowIst = `${formatIstDisplay(targetStartUtc) ?? targetStartUtc} \u2192 ${formatIstDisplay(targetEndUtc) ?? targetEndUtc}`;
  return {
    rawText: trimmed,
    targetStartUtc,
    targetEndUtc,
    displayWindowIst,
    spatialToleranceKm,
    temporalToleranceHours,
    missionLabel,
    missionCoordinates
  };
}
function evaluateTemporalValidity(primaryTimeRaw, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const freshMaxMs = (options.freshMaxAgeHours ?? DEFAULT_FRESH_MAX_AGE_HOURS) * 60 * 60 * 1e3;
  const recentMaxMs = (options.recentMaxAgeHours ?? DEFAULT_RECENT_MAX_AGE_HOURS) * 60 * 60 * 1e3;
  const toleranceMs = (options.missionWindow?.temporalToleranceHours ?? options.temporalToleranceHours ?? DEFAULT_TEMPORAL_TOLERANCE_HOURS) * 60 * 60 * 1e3;
  const utcIso = parseTimestampToUtc(primaryTimeRaw, options.sourceTimezone);
  if (!utcIso) {
    return {
      utcIso: null,
      freshness: "unknown",
      timeAlignment: "unknown",
      timeOffsetHours: null
    };
  }
  const tsMs = Date.parse(utcIso);
  const validUntilIso = parseTimestampToUtc(options.validUntilRaw, options.sourceTimezone);
  const validEndMs = validUntilIso ? Date.parse(validUntilIso) : tsMs;
  const ageMs = nowMs - validEndMs;
  let timeAlignment = "unknown";
  let timeOffsetHours = null;
  if (options.missionWindow) {
    const winStart = Date.parse(options.missionWindow.targetStartUtc);
    const winEnd = Date.parse(options.missionWindow.targetEndUtc);
    const overlaps = validEndMs >= winStart && tsMs <= winEnd;
    if (overlaps) {
      timeAlignment = "aligned";
      timeOffsetHours = 0;
    } else if (tsMs > winEnd) {
      const diffMs = tsMs - winEnd;
      timeOffsetHours = Number((diffMs / (60 * 60 * 1e3)).toFixed(2));
      timeAlignment = diffMs <= toleranceMs ? "within_tolerance" : "misaligned";
    } else {
      const diffMs = winStart - validEndMs;
      timeOffsetHours = Number((-diffMs / (60 * 60 * 1e3)).toFixed(2));
      timeAlignment = diffMs <= toleranceMs ? "within_tolerance" : "misaligned";
    }
  } else {
    if (tsMs > nowMs + toleranceMs) {
      const diffMs = tsMs - (nowMs + toleranceMs);
      timeOffsetHours = Number(((tsMs - nowMs) / (60 * 60 * 1e3)).toFixed(2));
      timeAlignment = diffMs > 0 ? "misaligned" : "within_tolerance";
    } else if (nowMs - validEndMs > toleranceMs) {
      timeOffsetHours = Number(((validEndMs - nowMs) / (60 * 60 * 1e3)).toFixed(2));
      timeAlignment = "misaligned";
    } else {
      timeAlignment = "aligned";
      timeOffsetHours = Number(((tsMs - nowMs) / (60 * 60 * 1e3)).toFixed(2));
    }
  }
  let freshness;
  if (ageMs > recentMaxMs) {
    freshness = "stale";
  } else if (ageMs > freshMaxMs) {
    freshness = "recent";
  } else if (tsMs > nowMs) {
    freshness = timeAlignment === "misaligned" ? "unknown" : "fresh";
  } else {
    freshness = "fresh";
  }
  return {
    utcIso,
    freshness,
    timeAlignment,
    timeOffsetHours
  };
}
function normalizeUnitValue(value, rawUnit, canonicalUnit) {
  if (!Number.isFinite(value)) return null;
  const from = (rawUnit ?? "").trim().toLowerCase();
  const to = canonicalUnit.trim().toLowerCase();
  if (!from || from === to) {
    return { value: Number(value.toFixed(3)), unit: canonicalUnit, normalized: false };
  }
  if (from === "kn" || from === "kt" || from === "kts" || from === "knots") {
    if (to === "km/h") return { value: Number((value * 1.852).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === "m/s") return { value: Number((value * 0.514444).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "km/h" || from === "kmh" || from === "kph") {
    if (to === "kn") return { value: Number((value / 1.852).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === "m/s") return { value: Number((value / 3.6).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "m/s" || from === "ms") {
    if (to === "kn") return { value: Number((value / 0.514444).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === "km/h") return { value: Number((value * 3.6).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "cm") {
    if (to === "m") return { value: Number((value / 100).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "ft" || from === "feet") {
    if (to === "m") return { value: Number((value * 0.3048).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "m" || from === "meters") {
    if (to === "cm") return { value: Number((value * 100).toFixed(3)), unit: canonicalUnit, normalized: true };
    if (to === "ft") return { value: Number((value / 0.3048).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "\xB0f" || from === "f" || from === "degf") {
    if (to === "\xB0c") return { value: Number(((value - 32) * 5 / 9).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "k" || from === "kelvin") {
    if (to === "\xB0c") return { value: Number((value - 273.15).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if (from === "\xB0c" || from === "c" || from === "degc") {
    if (to === "\xB0f") return { value: Number((value * 9 / 5 + 32).toFixed(3)), unit: canonicalUnit, normalized: true };
  }
  if ((from === "deg" || from === "degrees") && to === "\xB0") {
    return { value: Number(((value % 360 + 360) % 360).toFixed(1)), unit: canonicalUnit, normalized: true };
  }
  if ((from === "sec" || from === "seconds") && to === "s") {
    return { value: Number(value.toFixed(2)), unit: canonicalUnit, normalized: true };
  }
  return null;
}
function inferDefaultRawUnit(key, spec) {
  const lower = key.toLowerCase();
  if (lower.endsWith("kmh")) return "km/h";
  if (lower.endsWith("ms")) return "m/s";
  if (lower.endsWith("kn")) return "kn";
  if (lower.endsWith("ft")) return "ft";
  if (lower.endsWith("cm")) return "cm";
  if (lower.endsWith("f")) return "\xB0F";
  if (lower.endsWith("c")) return "\xB0C";
  if (lower.endsWith("deg")) return "\xB0";
  if (lower.endsWith("s") && spec.canonical === "wavePeriod") return "s";
  return spec.canonicalUnit;
}
function inferProviderKey(source, explicitProviderKey) {
  if (explicitProviderKey && explicitProviderKey.trim().length > 0) {
    return explicitProviderKey.trim().toLowerCase();
  }
  const s = source.toLowerCase();
  if (s.includes("open-meteo")) return "open-meteo";
  if (s.includes("incois")) return "incois";
  if (s.includes("copernicus") || s.includes("cmems")) return "copernicus-marine";
  if (s.includes("noaa")) return "noaa";
  if (s.includes("nasa")) return "nasa";
  if (s.includes("isro") || s.includes("nrsc") || s.includes("mosdac")) return "isro-mosdac";
  if (s.includes("imd")) return "imd";
  if (s.includes("orca")) return "orca-local";
  return s.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "unknown-provider";
}
function extractRequiredVariables(userQuery) {
  const matched = [];
  for (const spec of Object.values(CANONICAL_VARIABLES)) {
    if (spec.queryRegex.test(userQuery)) {
      matched.push(spec);
    }
  }
  return matched;
}
var HOURLY_SERIES_FIELDS = [
  { field: "waveHeightM", spec: CANONICAL_VARIABLES.waveHeight },
  { field: "windSpeedKn", spec: CANONICAL_VARIABLES.windSpeed },
  { field: "wavePeriodS", spec: CANONICAL_VARIABLES.wavePeriod },
  { field: "seaSurfaceTempC", spec: CANONICAL_VARIABLES.seaSurfaceTemp },
  { field: "airTemperatureC", spec: CANONICAL_VARIABLES.airTemp }
];
function analyzeTemporalTrends(records) {
  const trends = [];
  const seenProviderVar = /* @__PURE__ */ new Set();
  for (const record of records) {
    if (record.availability === "failed" || record.availability === "skipped" || record.availability === "unavailable") {
      continue;
    }
    const rawHours = record.rawOutput?.nextHours;
    if (!Array.isArray(rawHours) || rawHours.length === 0) continue;
    const tz = (typeof record.rawOutput?.timezone === "string" ? record.rawOutput.timezone : null) ?? record.temporal.sourceTimezone;
    for (const { field, spec } of HOURLY_SERIES_FIELDS) {
      const dedupKey = `${record.providerKey}:${spec.canonical}`;
      if (seenProviderVar.has(dedupKey)) continue;
      const points = rawHours.map((row) => {
        if (!row || typeof row !== "object") return null;
        const rec = row;
        const val = rec[field];
        const t = typeof rec.time === "string" ? parseTimestampToUtc(rec.time, tz) : null;
        if (typeof val !== "number" || !Number.isFinite(val) || !t) return null;
        return { timeUtc: t, ms: Date.parse(t), value: val };
      }).filter((p) => p !== null).sort((a, b) => a.ms - b.ms);
      if (points.length === 0) continue;
      seenProviderVar.add(dedupKey);
      if (points.length < 2) {
        trends.push({
          canonicalVariable: spec.canonical,
          label: spec.label,
          unit: spec.canonicalUnit,
          source: record.source,
          providerKey: record.providerKey,
          direction: "insufficient_points",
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
          summary: `${spec.label}: only 1 hourly point (${points[0].value} ${spec.canonicalUnit}); trend cannot be computed.`
        });
        continue;
      }
      const first = points[0];
      const last = points[points.length - 1];
      const minValue = Math.min(...points.map((p) => p.value));
      const maxValue = Math.max(...points.map((p) => p.value));
      const delta = Number((last.value - first.value).toFixed(2));
      const spanHours = (last.ms - first.ms) / (60 * 60 * 1e3);
      const ratePerHour = spanHours > 0 ? Number((delta / spanHours).toFixed(3)) : null;
      const threshold = spec.steadyTrendThreshold ?? 0.2;
      const direction = delta > threshold ? "rising" : delta < -threshold ? "falling" : "steady";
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
        summary: `${spec.label}: ${direction} from ${first.value.toFixed(2)} to ${last.value.toFixed(2)} ${spec.canonicalUnit} (\u0394 ${delta >= 0 ? "+" : ""}${delta} ${spec.canonicalUnit}, range ${minValue.toFixed(2)}\u2013${maxValue.toFixed(2)} across ${points.length} hourly points).`
      });
    }
  }
  return trends;
}
function angularDeltaDeg(a, b) {
  const diff = Math.abs(((a - b) % 360 + 540) % 360 - 180);
  return Number(diff.toFixed(1));
}
function correlateEvidence({
  records,
  userQuery,
  missionLabel = null,
  missionCoordinates = null,
  requestedTimeWindow = null,
  nowMs = Date.now(),
  config = {}
}) {
  const evaluatedAtUtc = new Date(nowMs).toISOString();
  const evaluatedAtIst = formatIstDisplay(evaluatedAtUtc) ?? evaluatedAtUtc;
  const inferredCoords = missionCoordinates ?? records.find((r) => r.relevantToLiveQuery && r.coordinates !== null)?.coordinates ?? null;
  const mission = parseMissionTimeWindow(
    requestedTimeWindow,
    nowMs,
    missionLabel,
    inferredCoords,
    config
  );
  const completeness = {
    available: [],
    missing: [],
    stale: [],
    misaligned: [],
    spatialMismatch: [],
    conflicting: [],
    unavailable: [],
    irrelevant: []
  };
  const candidates = [];
  const staleVars = /* @__PURE__ */ new Set();
  const misalignedVars = /* @__PURE__ */ new Set();
  const spatialMismatchVars = /* @__PURE__ */ new Set();
  const unavailableVars = /* @__PURE__ */ new Set();
  for (const record of records) {
    if (!record.relevantToLiveQuery) {
      completeness.irrelevant.push(`${record.label} (${record.variableGroup})`);
      continue;
    }
    if (record.availability === "unavailable") {
      completeness.unavailable.push(`${record.label} (${record.source})`);
      if (record.variableGroup === "pfz_advisory") {
        unavailableVars.add("pfzCoordinates");
      }
      continue;
    }
    if (record.availability === "failed" || record.availability === "skipped") {
      completeness.unavailable.push(`${record.label} (${record.availability})`);
      continue;
    }
    if (record.variableGroup === "ocean_model") {
      if (record.observations.chlorophyllA === null || record.observations.chlorophyllA === void 0) {
        unavailableVars.add("chlorophyllA");
      }
      if (record.observations.officialPortTideLat === null || record.observations.officialPortTideLat === void 0) {
        unavailableVars.add("officialTideLat");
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
        validUntilRaw: record.temporal.validUntilUtc
      }
    );
    const distanceKm = mission.missionCoordinates && record.coordinates ? Number(
      haversineKm(
        mission.missionCoordinates.latitude,
        mission.missionCoordinates.longitude,
        record.coordinates.latitude,
        record.coordinates.longitude
      ).toFixed(2)
    ) : null;
    const spatialMatchStatus = distanceKm === null ? "unknown" : distanceKm <= mission.spatialToleranceKm ? "within_tolerance" : "spatial_mismatch";
    for (const [obsKey, obsVal] of Object.entries(record.observations)) {
      if (typeof obsVal !== "number" || !Number.isFinite(obsVal)) continue;
      const spec = ALIAS_TO_CANONICAL.get(obsKey);
      if (!spec) continue;
      const rawUnit = record.units[obsKey] ?? inferDefaultRawUnit(obsKey, spec);
      const norm = normalizeUnitValue(obsVal, rawUnit, spec.canonicalUnit);
      if (!norm) continue;
      if (temporalCheck.freshness === "unknown") {
        completeness.missing.push(`${spec.label} from ${record.source} (missing/invalid timestamp)`);
        continue;
      }
      if (temporalCheck.freshness === "stale") {
        staleVars.add(spec.canonical);
        completeness.stale.push(
          `${spec.label} from ${record.source} (${record.temporal.displayTimeIst ?? temporalCheck.utcIso})`
        );
        continue;
      }
      if (temporalCheck.timeAlignment === "misaligned") {
        misalignedVars.add(spec.canonical);
        completeness.misaligned.push(
          `${spec.label} from ${record.source} (valid ${record.temporal.displayTimeIst ?? temporalCheck.utcIso}, offset ${temporalCheck.timeOffsetHours ?? "?"}h outside mission window)`
        );
        continue;
      }
      if (spatialMatchStatus === "spatial_mismatch") {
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
        corroborationStatus: "single_source",
        rawTimestampMs: temporalCheck.utcIso ? Date.parse(temporalCheck.utcIso) : null
      });
    }
  }
  const byVar = /* @__PURE__ */ new Map();
  for (const c of candidates) {
    const list = byVar.get(c.canonicalVariable) ?? [];
    list.push(c);
    byVar.set(c.canonicalVariable, list);
  }
  const correlatedObservations = [];
  const duplicateSources = [];
  const conflicts = [];
  let conflictCounter = 0;
  for (const [canonicalVar, entries] of byVar.entries()) {
    const spec = CANONICAL_VARIABLES[canonicalVar];
    if (!spec) continue;
    const keptByProvider = /* @__PURE__ */ new Map();
    const keptEntries = [];
    for (const entry of entries) {
      const existing = keptByProvider.get(entry.providerKey);
      if (!existing) {
        keptByProvider.set(entry.providerKey, entry);
        keptEntries.push(entry);
        continue;
      }
      const distKm = existing.coordinates && entry.coordinates ? Number(
        haversineKm(
          existing.coordinates.latitude,
          existing.coordinates.longitude,
          entry.coordinates.latitude,
          entry.coordinates.longitude
        ).toFixed(2)
      ) : null;
      const timeDeltaH = existing.rawTimestampMs !== null && entry.rawTimestampMs !== null ? Number((Math.abs(existing.rawTimestampMs - entry.rawTimestampMs) / (60 * 60 * 1e3)).toFixed(2)) : null;
      const withinDist = distKm === null || distKm <= mission.spatialToleranceKm;
      const withinTime = timeDeltaH === null || timeDeltaH <= CONFLICT_TIME_TOLERANCE_HOURS;
      if (spec.conflictThreshold !== null && withinDist && withinTime) {
        const delta = spec.canonical === "windDirection" ? angularDeltaDeg(existing.value, entry.value) : Number(Math.abs(existing.value - entry.value).toFixed(3));
        if (delta > spec.conflictThreshold) {
          conflictCounter += 1;
          conflicts.push({
            id: `conflict_${conflictCounter}`,
            variable: spec.label,
            canonicalVariable: spec.canonical,
            unit: spec.canonicalUnit,
            locationLabel: existing.coordinates ? `${existing.coordinates.latitude.toFixed(2)}\xB0, ${existing.coordinates.longitude.toFixed(2)}\xB0` : mission.missionLabel ?? spec.label,
            conflictKind: "intra_provider_discrepancy",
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
                displayTimeIst: existing.temporal.displayTimeIst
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
                displayTimeIst: entry.temporal.displayTimeIst
              }
            ],
            delta,
            threshold: spec.conflictThreshold,
            resolutionStatus: "unresolved",
            note: `Same underlying provider (${entry.providerKey}) reported conflicting ${spec.label} values differing by ${delta} ${spec.canonicalUnit} (tolerance ${spec.conflictThreshold} ${spec.canonicalUnit}). Not counted as independent corroboration.`
          });
          completeness.conflicting.push(`${spec.label} (intra-provider discrepancy: \u0394 ${delta} ${spec.canonicalUnit})`);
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
        reason: `Both records originate from the same underlying provider ("${entry.providerKey}"); excluded from independent multi-source corroboration.`
      });
    }
    let varHasConflict = conflicts.some((c) => c.canonicalVariable === spec.canonical);
    for (let i = 0; i < keptEntries.length; i++) {
      for (let j = i + 1; j < keptEntries.length; j++) {
        const a = keptEntries[i];
        const b = keptEntries[j];
        const distKm = a.coordinates && b.coordinates ? Number(
          haversineKm(
            a.coordinates.latitude,
            a.coordinates.longitude,
            b.coordinates.latitude,
            b.coordinates.longitude
          ).toFixed(2)
        ) : null;
        const timeDeltaH = a.rawTimestampMs !== null && b.rawTimestampMs !== null ? Number((Math.abs(a.rawTimestampMs - b.rawTimestampMs) / (60 * 60 * 1e3)).toFixed(2)) : null;
        const compatibleSpace = distKm === null || distKm <= mission.spatialToleranceKm;
        const compatibleTime = timeDeltaH === null || timeDeltaH <= CONFLICT_TIME_TOLERANCE_HOURS;
        if (!compatibleSpace || !compatibleTime) continue;
        if (spec.conflictThreshold !== null) {
          const delta = spec.canonical === "windDirection" ? angularDeltaDeg(a.value, b.value) : Number(Math.abs(a.value - b.value).toFixed(3));
          if (delta > spec.conflictThreshold) {
            varHasConflict = true;
            conflictCounter += 1;
            conflicts.push({
              id: `conflict_${conflictCounter}`,
              variable: spec.label,
              canonicalVariable: spec.canonical,
              unit: spec.canonicalUnit,
              locationLabel: a.coordinates ? `${a.coordinates.latitude.toFixed(2)}\xB0, ${a.coordinates.longitude.toFixed(2)}\xB0` : mission.missionLabel ?? spec.label,
              conflictKind: "independent_sources",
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
                  displayTimeIst: a.temporal.displayTimeIst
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
                  displayTimeIst: b.temporal.displayTimeIst
                }
              ],
              delta,
              threshold: spec.conflictThreshold,
              resolutionStatus: "unresolved",
              note: `${spec.label} differs by ${delta} ${spec.canonicalUnit} (tolerance ${spec.conflictThreshold} ${spec.canonicalUnit}) between independent providers ${a.providerKey} and ${b.providerKey}${distKm !== null ? ` (${distKm} km apart` : ""}${timeDeltaH !== null ? `, ${timeDeltaH}h apart` : ""}${distKm !== null || timeDeltaH !== null ? ")" : ""}.`
            });
            completeness.conflicting.push(
              `${spec.label} (${a.providerKey} vs ${b.providerKey}: \u0394 ${delta} ${spec.canonicalUnit})`
            );
          }
        }
      }
    }
    const independentCount = keptEntries.length;
    const varStatus = varHasConflict ? "conflicting" : independentCount >= 2 ? "multi_source_corroborated" : "single_source";
    for (const entry of keptEntries) {
      const { rawTimestampMs: _ignore, ...cleanEntry } = entry;
      correlatedObservations.push({
        ...cleanEntry,
        corroborationStatus: varStatus
      });
    }
    completeness.available.push(
      `${spec.label} (${independentCount} independent source${independentCount === 1 ? "" : "s"})`
    );
  }
  const requiredSpecs = extractRequiredVariables(userQuery);
  const requiredVariables = requiredSpecs.map((spec) => {
    const matched = correlatedObservations.filter((o) => o.canonicalVariable === spec.canonical);
    const providers = Array.from(new Set(matched.map((m) => m.providerKey)));
    const sources = Array.from(new Set(matched.map((m) => m.source)));
    let status;
    let missingReason;
    if (matched.some((m) => m.corroborationStatus === "conflicting")) {
      status = "conflicting";
      missingReason = "Unresolved conflicting values exist across records.";
    } else if (providers.length >= 2) {
      status = "corroborated_multi_source";
    } else if (providers.length === 1) {
      status = "supported_single_source";
    } else if (staleVars.has(spec.canonical)) {
      status = "stale";
      missingReason = "Only stale data (>24h old) was found for this variable.";
    } else if (misalignedVars.has(spec.canonical)) {
      status = "misaligned_time";
      missingReason = "Available forecast timestamp does not align with the requested mission window.";
    } else if (spatialMismatchVars.has(spec.canonical)) {
      status = "spatial_mismatch";
      missingReason = `Available coordinates exceed the ${mission.spatialToleranceKm} km spatial matching tolerance.`;
    } else if (spec.unavailableFeed || unavailableVars.has(spec.canonical)) {
      status = "unavailable_feed";
      missingReason = `No authorized live API feed is connected for ${spec.label}.`;
    } else {
      status = "missing";
      missingReason = `No fresh, aligned numeric observation retrieved for ${spec.label}.`;
      completeness.missing.push(spec.label);
    }
    return {
      canonicalVariable: spec.canonical,
      label: spec.label,
      status,
      supportingSources: sources,
      distinctProviderKeys: providers,
      missingReason
    };
  });
  const requiredVariablesSatisfied = requiredVariables.length === 0 ? correlatedObservations.length > 0 : requiredVariables.every(
    (v) => v.status === "supported_single_source" || v.status === "corroborated_multi_source"
  );
  const distinctProviders = Array.from(new Set(correlatedObservations.map((o) => o.providerKey)));
  let corroborationMode = "none";
  if (conflicts.length > 0) {
    corroborationMode = "conflicting";
  } else if (correlatedObservations.some((o) => o.corroborationStatus === "multi_source_corroborated")) {
    corroborationMode = "multi_source_corroborated";
  } else if (distinctProviders.length >= 1) {
    corroborationMode = "single_source";
  }
  const trends = analyzeTemporalTrends(records);
  const limitations = [];
  if (corroborationMode === "single_source") {
    limitations.push(
      "Single-source analysis only: all fresh numeric observations originate from one underlying provider family; no independent cross-agency corroboration is currently connected."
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
    limitations.push("Stale observations (>24h old) were excluded from live evidence.");
  }
  if (completeness.misaligned.length > 0) {
    limitations.push(
      "One or more forecast timestamps did not align with the requested mission time window and were excluded."
    );
  }
  if (completeness.spatialMismatch.length > 0) {
    limitations.push(
      `One or more observations exceeded the ${mission.spatialToleranceKm} km spatial matching tolerance and were excluded.`
    );
  }
  limitations.push(
    "Non-commercial prototype. No fabricated correlations, confidence percentages, satellite observations, or official warnings."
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
      irrelevant: Array.from(new Set(completeness.irrelevant))
    },
    correlatedObservations,
    duplicateSources,
    conflicts,
    trends,
    limitations,
    disclaimer: "Spatial-temporal correlation summarizes retrieved model data only and NEVER issues offshore safety clearance. Verify official IMD/INCOIS bulletins and Coast Guard guidance (1554 / VHF Ch 16)."
  };
}

// src/server/evidenceWorkspace.ts
function classifyEvidenceFreshness(observedAtIso, nowMs = Date.now(), options = {}) {
  return evaluateTemporalValidity(observedAtIso, {
    nowMs,
    sourceTimezone: options.sourceTimezone,
    missionWindow: options.missionWindow,
    validUntilRaw: options.validUntilRaw,
    freshMaxAgeHours: options.freshMaxAgeHours,
    recentMaxAgeHours: options.recentMaxAgeHours,
    temporalToleranceHours: options.temporalToleranceHours
  }).freshness;
}
function hasValidNumericObservation(observations, keys) {
  const entries = keys ? keys.map((k) => [k, observations[k]]) : Object.entries(observations);
  return entries.some(([, value]) => typeof value === "number" && Number.isFinite(value));
}
var EvidenceWorkspace = class {
  constructor() {
    this.records = [];
    this.seq = 0;
  }
  add(record) {
    this.seq += 1;
    const providerKey = inferProviderKey(record.source, record.providerKey);
    const temporal = record.temporal ?? buildTemporalMetadata({
      observationTime: record.observationTime ?? null,
      forecastIssueTime: record.forecastIssueTime ?? null,
      forecastValidTime: record.forecastValidTime ?? record.observedAt ?? null,
      validUntil: record.validUntil ?? null,
      retrievedAt: record.fetchedAt,
      sourceTimezone: record.sourceTimezone ?? null
    });
    const observedAt = temporal.primaryTimeUtc;
    const freshness = observedAt === null ? "unknown" : record.freshness;
    const {
      sourceTimezone: _tz,
      forecastIssueTime: _fi,
      forecastValidTime: _fv,
      validUntil: _vu,
      observationTime: _ot,
      ...rest
    } = record;
    const saved = {
      ...rest,
      id: `ev_${this.seq}`,
      providerKey,
      observedAt,
      freshness,
      temporal
    };
    this.records.push(saved);
    return saved;
  }
  getAll() {
    return [...this.records];
  }
  getByVariableGroup(group) {
    return this.records.filter((r) => r.variableGroup === group);
  }
  getSources() {
    const out = /* @__PURE__ */ new Set();
    for (const r of this.records) {
      if (r.availability === "connected" || r.availability === "partial" || r.availability === "unavailable") {
        if (r.source) out.add(r.source);
      }
    }
    return Array.from(out);
  }
  getDistinctProviderKeys() {
    const out = /* @__PURE__ */ new Set();
    for (const r of this.records) {
      if (r.relevantToLiveQuery && (r.availability === "connected" || r.availability === "partial")) {
        out.add(r.providerKey);
      }
    }
    return Array.from(out);
  }
  /**
   * Determines whether a single record represents genuinely usable live evidence.
   * Unavailable, failed, skipped, stale, unknown/invalid-timestamp, misaligned-window,
   * spatial-mismatch, or non-live metadata records are strictly excluded.
   */
  isUsableLiveRecord(record, optionsOrKeys) {
    const opts = Array.isArray(optionsOrKeys) ? { relevantKeys: optionsOrKeys } : optionsOrKeys ?? {};
    if (!record.relevantToLiveQuery) return false;
    if (record.availability === "unavailable" || record.availability === "failed" || record.availability === "skipped") {
      return false;
    }
    const temporalCheck = evaluateTemporalValidity(
      record.temporal.primaryTimeUtc ?? record.observedAt,
      {
        sourceTimezone: record.temporal.sourceTimezone,
        nowMs: opts.nowMs,
        missionWindow: opts.missionWindow,
        validUntilRaw: record.temporal.validUntilUtc
      }
    );
    if (record.freshness === "stale" || record.freshness === "unknown" || temporalCheck.freshness === "stale" || temporalCheck.freshness === "unknown") {
      return false;
    }
    if (temporalCheck.timeAlignment === "misaligned") {
      return false;
    }
    const spatialTol = opts.spatialToleranceKm ?? opts.missionWindow?.spatialToleranceKm ?? DEFAULT_SPATIAL_TOLERANCE_KM;
    const missionCoords = opts.missionCoordinates ?? opts.missionWindow?.missionCoordinates ?? null;
    if (missionCoords && record.coordinates) {
      const distKm = haversineKm(
        missionCoords.latitude,
        missionCoords.longitude,
        record.coordinates.latitude,
        record.coordinates.longitude
      );
      if (distKm > spatialTol) {
        return false;
      }
    }
    return hasValidNumericObservation(record.observations, opts.relevantKeys);
  }
  getUsableLiveEvidence(optionsOrKeys) {
    return this.records.filter((r) => this.isUsableLiveRecord(r, optionsOrKeys));
  }
  /**
   * Produces an accurate breakdown of evidence usability, strictly separating
   * usable live, stale, unknown-timestamp, misaligned-window, spatial-mismatch,
   * unavailable, failed, skipped, rejected partial, and irrelevant records.
   */
  countEvidenceBreakdown(optionsOrKeys) {
    const opts = Array.isArray(optionsOrKeys) ? { relevantKeys: optionsOrKeys } : optionsOrKeys ?? {};
    let usableLiveCount = 0;
    let partialAcceptedCount = 0;
    let partialRejectedCount = 0;
    let staleCount = 0;
    let unknownTimeCount = 0;
    let misalignedCount = 0;
    let spatialMismatchCount = 0;
    let unavailableCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let irrelevantCount = 0;
    const spatialTol = opts.spatialToleranceKm ?? opts.missionWindow?.spatialToleranceKm ?? DEFAULT_SPATIAL_TOLERANCE_KM;
    const missionCoords = opts.missionCoordinates ?? opts.missionWindow?.missionCoordinates ?? null;
    for (const r of this.records) {
      if (!r.relevantToLiveQuery) {
        irrelevantCount += 1;
        continue;
      }
      if (r.availability === "failed") {
        failedCount += 1;
        continue;
      }
      if (r.availability === "skipped") {
        skippedCount += 1;
        continue;
      }
      if (r.availability === "unavailable") {
        unavailableCount += 1;
        continue;
      }
      const temporalCheck = evaluateTemporalValidity(
        r.temporal.primaryTimeUtc ?? r.observedAt,
        {
          sourceTimezone: r.temporal.sourceTimezone,
          nowMs: opts.nowMs,
          missionWindow: opts.missionWindow,
          validUntilRaw: r.temporal.validUntilUtc
        }
      );
      if (r.freshness === "stale" || temporalCheck.freshness === "stale") {
        staleCount += 1;
        continue;
      }
      if (r.freshness === "unknown" || temporalCheck.freshness === "unknown") {
        unknownTimeCount += 1;
        continue;
      }
      if (temporalCheck.timeAlignment === "misaligned") {
        misalignedCount += 1;
        continue;
      }
      if (missionCoords && r.coordinates) {
        const distKm = haversineKm(
          missionCoords.latitude,
          missionCoords.longitude,
          r.coordinates.latitude,
          r.coordinates.longitude
        );
        if (distKm > spatialTol) {
          spatialMismatchCount += 1;
          continue;
        }
      }
      if (hasValidNumericObservation(r.observations, opts.relevantKeys)) {
        if (r.availability === "partial") {
          partialAcceptedCount += 1;
        }
        usableLiveCount += 1;
      } else {
        partialRejectedCount += 1;
      }
    }
    return {
      totalRecords: this.records.length,
      usableLiveCount,
      partialAcceptedCount,
      partialRejectedCount,
      staleCount,
      unknownTimeCount,
      misalignedCount,
      spatialMismatchCount,
      unavailableCount,
      failedCount,
      skippedCount,
      irrelevantCount
    };
  }
  /**
   * Runs the full Phase 9 multi-source spatial-temporal correlation engine
   * across all records in the workspace.
   */
  correlate(params) {
    return correlateEvidence({
      records: this.records,
      userQuery: params.userQuery,
      missionLabel: params.missionLabel,
      missionCoordinates: params.missionCoordinates,
      requestedTimeWindow: params.requestedTimeWindow,
      nowMs: params.nowMs,
      config: params.config
    });
  }
  /**
   * Detects conflicting numeric observations using normalized units, spatial/temporal
   * matching tolerances, and provider provenance deduplication.
   */
  detectConflicts(options) {
    const window = options?.missionWindow ?? parseMissionTimeWindow(
      null,
      options?.nowMs ?? Date.now(),
      null,
      null,
      options?.spatialToleranceKm ? { spatialToleranceKm: options.spatialToleranceKm } : {}
    );
    return correlateEvidence({
      records: this.records,
      userQuery: "",
      missionCoordinates: window.missionCoordinates,
      requestedTimeWindow: window.rawText,
      nowMs: options?.nowMs,
      config: {
        spatialToleranceKm: options?.spatialToleranceKm ?? window.spatialToleranceKm,
        temporalToleranceHours: window.temporalToleranceHours
      }
    }).conflicts;
  }
};

// src/server/vesselRiskEngine.ts
var PROTOTYPE_RISK_NOTICE = "Unvalidated research prototype: vessel-specific risk assessments are NOT certified by marine surveyors or regulatory authorities and must be reviewed by qualified maritime experts before operational use.";
var VALIDATION_REQUIREMENTS = [
  "Independent validation of vessel-specific operational envelopes by qualified naval architects or MMD/IRS surveyors.",
  "Integration of authorized live IMD cyclone, squall, and rough-sea warning feeds and port signal status.",
  "Integration of live visibility, harbour bar depth/wave-breaking, and official LAT tide tables.",
  "Multi-agency cross-validation beyond single-provider Open-Meteo model forecasts."
];
function hasAnyDocumentedLimit(vessel) {
  const l = vessel.documentedLimits;
  return l.maxWindSpeedKn !== null || l.maxWaveHeightM !== null || l.minWavePeriodS !== null || l.maxCurrentSpeedKmh !== null || l.maxDurationHours !== null || l.maxDistanceOffshoreNm !== null;
}
function getPlannedDurationHours(mission) {
  if (!mission) {
    return { depUtc: null, retUtc: null, durationHours: null, invalidOrder: false };
  }
  const depUtc = parseTimestampToUtc(mission.departureTimeIso, "Asia/Kolkata");
  const retUtc = parseTimestampToUtc(mission.expectedReturnTimeIso, "Asia/Kolkata");
  if (!depUtc || !retUtc) {
    return { depUtc, retUtc, durationHours: null, invalidOrder: false };
  }
  const diffMs = Date.parse(retUtc) - Date.parse(depUtc);
  if (diffMs <= 0) {
    return { depUtc, retUtc, durationHours: null, invalidOrder: true };
  }
  return {
    depUtc,
    retUtc,
    durationHours: Number((diffMs / (60 * 60 * 1e3)).toFixed(2)),
    invalidOrder: false
  };
}
function buildMissionDigitalTwin(vessel, mission, correlationReport, nowMs = Date.now()) {
  if (!vessel || !mission) return null;
  const dur = getPlannedDurationHours(mission);
  const dest = mission.destination;
  const distKm = dest ? Number(
    haversineKm(
      mission.departure.latitude,
      mission.departure.longitude,
      dest.latitude,
      dest.longitude
    ).toFixed(2)
  ) : null;
  const brg = dest ? bearingDeg(
    mission.departure.latitude,
    mission.departure.longitude,
    dest.latitude,
    dest.longitude
  ) : null;
  return {
    createdAtUtc: new Date(nowMs).toISOString(),
    vesselSummary: {
      name: vessel.name.trim() || "Unnamed vessel",
      category: vessel.category,
      lengthM: vessel.lengthM,
      beamM: vessel.beamM,
      draftM: vessel.draftM,
      engineCapacityHp: vessel.engineCapacityHp,
      crewSize: vessel.crewSize,
      fuelCapacityL: vessel.fuelCapacityL,
      hasDocumentedLimits: hasAnyDocumentedLimit(vessel),
      limitSourceCitation: vessel.documentedLimits.limitSourceCitation.trim() || null
    },
    missionSummary: {
      departureLabel: mission.departure.label,
      departureCoordinates: {
        latitude: mission.departure.latitude,
        longitude: mission.departure.longitude
      },
      destinationLabel: dest ? dest.label : null,
      destinationCoordinates: dest ? { latitude: dest.latitude, longitude: dest.longitude } : null,
      straightLineDistanceKm: distKm,
      straightLineDistanceNm: distKm !== null ? Number(kmToNm(distKm).toFixed(2)) : null,
      bearingDeg: brg,
      missionPurpose: mission.missionPurpose.trim() || "Not specified",
      departureTimeUtc: dur.depUtc,
      departureTimeIst: formatIstDisplay(dur.depUtc),
      expectedReturnTimeUtc: dur.retUtc,
      expectedReturnTimeIst: formatIstDisplay(dur.retUtc),
      plannedDurationHours: dur.durationHours
    },
    environmentSnapshot: {
      corroborationMode: correlationReport?.corroborationMode ?? "none",
      independentSourceCount: correlationReport?.independentSourceCount ?? 0,
      observationCount: correlationReport?.correlatedObservations.length ?? 0,
      keyConditions: (correlationReport?.correlatedObservations ?? []).map((obs) => ({
        label: obs.label,
        value: obs.value,
        unit: obs.unit,
        source: obs.source,
        temporal: obs.temporal
      }))
    }
  };
}
function assessVesselMissionRisk({
  vessel,
  mission,
  correlationReport,
  officialWarnings = [],
  nowMs = Date.now()
}) {
  const evaluatedAtUtc = new Date(nowMs).toISOString();
  const evaluatedAtIst = formatIstDisplay(evaluatedAtUtc) ?? evaluatedAtUtc;
  const hazards = [];
  const missingEvidence = [];
  const conflictingEvidence = [];
  const recommendedPrecautions = [];
  const limitations = [
    PROTOTYPE_RISK_NOTICE,
    "No universal vessel-category safety thresholds are assumed; only explicitly supplied, cited operational limits are evaluated.",
    "Live visibility, harbour bar conditions, official port LAT tide tables, and IMD live cyclone/warning feeds are not connected."
  ];
  let hazardSeq = 0;
  const pushHazard = (h) => {
    hazardSeq += 1;
    hazards.push({ ...h, id: `haz_${hazardSeq}` });
  };
  let hasOfficialWarning = false;
  for (const w of officialWarnings) {
    hasOfficialWarning = true;
    pushHazard({
      category: "weather_warning",
      severity: "warning",
      title: w.title,
      detail: w.description,
      observedValue: null,
      thresholdValue: null,
      unit: null,
      source: w.source,
      timestampUtc: w.issuedAtUtc,
      displayTimeIst: formatIstDisplay(w.issuedAtUtc)
    });
  }
  if (!hasOfficialWarning) {
    missingEvidence.push("Live official IMD cyclone / rough-sea warning feed (not connected)");
  }
  const correlated = correlationReport?.correlatedObservations ?? [];
  const supportingObservations = correlated.map((o) => ({
    variable: o.canonicalVariable,
    label: o.label,
    value: o.value,
    unit: o.unit,
    source: o.source,
    providerKey: o.providerKey,
    timestampUtc: o.temporal.primaryTimeUtc,
    displayTimeIst: o.temporal.displayTimeIst,
    distanceFromMissionKm: o.distanceFromMissionKm,
    corroborationStatus: o.corroborationStatus
  }));
  const seenSourceKeys = /* @__PURE__ */ new Set();
  const dataSourcesAndTimestamps = [];
  for (const o of correlated) {
    const key = `${o.source}|${o.temporal.primaryTimeUtc ?? ""}`;
    if (seenSourceKeys.has(key)) continue;
    seenSourceKeys.add(key);
    dataSourcesAndTimestamps.push({
      source: o.source,
      providerKey: o.providerKey,
      primaryTimeUtc: o.temporal.primaryTimeUtc,
      displayTimeIst: o.temporal.displayTimeIst,
      retrievedAtUtc: o.temporal.retrievedAtUtc
    });
  }
  const conflicts = correlationReport?.conflicts ?? [];
  for (const c of conflicts) {
    conflictingEvidence.push(c.note);
    pushHazard({
      category: "data_conflict",
      severity: "caution",
      title: `Unresolved conflict: ${c.variable}`,
      detail: c.note,
      observedValue: c.delta,
      thresholdValue: c.threshold,
      unit: c.unit,
      source: c.records.map((r) => r.source).join(" vs "),
      timestampUtc: c.records[0]?.observedAt ?? null,
      displayTimeIst: c.records[0]?.displayTimeIst ?? null
    });
  }
  const hasVesselProfile = Boolean(vessel && (vessel.category !== "unspecified" || vessel.name.trim()));
  let limitsConfigured = false;
  let limitsCited = false;
  let hasLimitExceeded = false;
  let needsExpertReview = false;
  if (!vessel || !hasVesselProfile) {
    missingEvidence.push("Vessel Digital Profile (vessel category/name and specifications not provided)");
  } else {
    if (vessel.lengthM === null) missingEvidence.push("Vessel length (m)");
    if (vessel.engineCapacityHp === null && vessel.category !== "non_motorized") {
      missingEvidence.push("Engine capacity (HP)");
    }
    if (vessel.crewSize === null) missingEvidence.push("Crew size");
    if (vessel.fuelCapacityL === null && vessel.category !== "non_motorized") {
      missingEvidence.push("Fuel capacity (L)");
    }
    limitsConfigured = hasAnyDocumentedLimit(vessel);
    limitsCited = vessel.documentedLimits.limitSourceCitation.trim().length > 0;
    if (!limitsConfigured) {
      missingEvidence.push(
        "Documented vessel operational limits (no universal category thresholds are assumed)"
      );
    } else if (!limitsCited) {
      needsExpertReview = true;
      missingEvidence.push(
        "Source citation for vessel operational limits (unverified thresholds require expert review)"
      );
    }
  }
  const durationInfo = getPlannedDurationHours(mission);
  if (!mission) {
    missingEvidence.push("Mission context (departure, destination, purpose, and time window)");
  } else {
    if (durationInfo.invalidOrder) {
      needsExpertReview = true;
      pushHazard({
        category: "mission_duration",
        severity: "caution",
        title: "Invalid mission time window",
        detail: "Expected return time is earlier than or equal to departure time.",
        observedValue: null,
        thresholdValue: null,
        unit: "h",
        source: "Mission form input",
        timestampUtc: durationInfo.depUtc,
        displayTimeIst: formatIstDisplay(durationInfo.depUtc)
      });
    } else if (durationInfo.durationHours === null) {
      missingEvidence.push("Expected departure and return timestamps for mission duration check");
    } else if (vessel && vessel.documentedLimits.maxDurationHours !== null && durationInfo.durationHours > vessel.documentedLimits.maxDurationHours) {
      if (limitsCited) {
        hasLimitExceeded = true;
      } else {
        needsExpertReview = true;
      }
      pushHazard({
        category: "mission_duration",
        severity: limitsCited ? "exceedance" : "caution",
        title: "Planned mission duration exceeds documented limit",
        detail: `Planned duration (${durationInfo.durationHours} h) exceeds supplied limit (${vessel.documentedLimits.maxDurationHours} h).`,
        observedValue: durationInfo.durationHours,
        thresholdValue: vessel.documentedLimits.maxDurationHours,
        unit: "h",
        source: "Mission context vs Vessel Digital Profile",
        timestampUtc: durationInfo.depUtc,
        displayTimeIst: formatIstDisplay(durationInfo.depUtc),
        citation: vessel.documentedLimits.limitSourceCitation.trim() || void 0
      });
    }
  }
  const findObs = (canonical) => correlated.find((o) => o.canonicalVariable === canonical);
  const windObs = findObs("windSpeed");
  const waveObs = findObs("waveHeight");
  const periodObs = findObs("wavePeriod");
  const currentObs = findObs("oceanCurrentSpeed");
  const visibilityObs = findObs("visibility");
  if (!correlationReport) {
    missingEvidence.push("Fresh, mission-aligned live marine weather / ocean observations");
  } else {
    if (correlationReport.completeness.stale.length > 0) {
      missingEvidence.push(
        `Excluded stale observations: ${correlationReport.completeness.stale.join("; ")}`
      );
    }
    if (correlationReport.completeness.misaligned.length > 0) {
      missingEvidence.push(
        `Excluded time-misaligned forecasts: ${correlationReport.completeness.misaligned.join("; ")}`
      );
    }
    if (correlationReport.completeness.spatialMismatch.length > 0) {
      missingEvidence.push(
        `Excluded spatially distant records: ${correlationReport.completeness.spatialMismatch.join("; ")}`
      );
    }
    if (correlated.length === 0) {
      missingEvidence.push("Fresh, mission-aligned live marine weather / ocean observations");
    } else {
      if (!windObs) missingEvidence.push("Aligned wind speed observation/forecast");
      if (!waveObs) missingEvidence.push("Aligned wave height observation/forecast");
      if (!currentObs) missingEvidence.push("Aligned ocean current forecast");
      if (!visibilityObs) {
        missingEvidence.push("Live horizontal visibility data (not connected in free forecast feed)");
        pushHazard({
          category: "visibility",
          severity: "unknown",
          title: "Visibility data unavailable",
          detail: "No live visibility observation is connected; visually verify fog/rain/squall visibility at harbour before sailing.",
          observedValue: null,
          thresholdValue: null,
          unit: "km",
          source: "ORCA \u2013 SAGAR feed audit",
          timestampUtc: null,
          displayTimeIst: null
        });
      }
    }
  }
  if (vessel && limitsConfigured) {
    const limits = vessel.documentedLimits;
    const citation = limits.limitSourceCitation.trim() || void 0;
    const sev = limitsCited ? "exceedance" : "caution";
    const checkMax = (obs, limit, category, label) => {
      if (!obs || limit === null) return;
      if (obs.value > limit) {
        if (limitsCited) {
          hasLimitExceeded = true;
        } else {
          needsExpertReview = true;
        }
        pushHazard({
          category,
          severity: sev,
          title: `${label} exceeds ${limitsCited ? "documented" : "uncited"} vessel limit`,
          detail: `${label} is ${obs.value} ${obs.unit}, exceeding supplied limit of ${limit} ${obs.unit}${limitsCited ? ` (source: ${citation}).` : " (citation missing \u2014 requires expert verification)."}`,
          observedValue: obs.value,
          thresholdValue: limit,
          unit: obs.unit,
          source: obs.source,
          timestampUtc: obs.temporal.primaryTimeUtc,
          displayTimeIst: obs.temporal.displayTimeIst,
          citation
        });
      }
    };
    checkMax(windObs, limits.maxWindSpeedKn, "wind", "Wind speed");
    checkMax(waveObs, limits.maxWaveHeightM, "waves", "Wave height");
    checkMax(currentObs, limits.maxCurrentSpeedKmh, "currents", "Ocean current speed");
    if (periodObs && limits.minWavePeriodS !== null && periodObs.value < limits.minWavePeriodS) {
      if (limitsCited) {
        hasLimitExceeded = true;
      } else {
        needsExpertReview = true;
      }
      pushHazard({
        category: "waves",
        severity: sev,
        title: `Wave period below ${limitsCited ? "documented" : "uncited"} vessel limit`,
        detail: `Wave period is ${periodObs.value} ${periodObs.unit}, below supplied minimum of ${limits.minWavePeriodS} ${periodObs.unit} (shorter, steeper wave periods).`,
        observedValue: periodObs.value,
        thresholdValue: limits.minWavePeriodS,
        unit: periodObs.unit,
        source: periodObs.source,
        timestampUtc: periodObs.temporal.primaryTimeUtc,
        displayTimeIst: periodObs.temporal.displayTimeIst,
        citation
      });
    }
    if (mission?.destination && limits.maxDistanceOffshoreNm !== null) {
      const distNm = Number(
        kmToNm(
          haversineKm(
            mission.departure.latitude,
            mission.departure.longitude,
            mission.destination.latitude,
            mission.destination.longitude
          )
        ).toFixed(2)
      );
      if (distNm > limits.maxDistanceOffshoreNm) {
        if (limitsCited) {
          hasLimitExceeded = true;
        } else {
          needsExpertReview = true;
        }
        pushHazard({
          category: "equipment_limitation",
          severity: sev,
          title: "Straight-line mission leg exceeds documented distance limit",
          detail: `Straight-line distance (${distNm} nm) exceeds supplied vessel distance limit (${limits.maxDistanceOffshoreNm} nm).`,
          observedValue: distNm,
          thresholdValue: limits.maxDistanceOffshoreNm,
          unit: "nm",
          source: "Mission geometry vs Vessel Digital Profile",
          timestampUtc: null,
          displayTimeIst: null,
          citation
        });
      }
    }
  }
  if (vessel && hasVesselProfile) {
    const hasComm = vessel.communicationEquipment.length > 0;
    const hasVhf = vessel.communicationEquipment.includes("vhf_radio");
    const hasLifeJackets = vessel.safetyEquipment.includes("life_jackets");
    const hasNav = vessel.navigationEquipment.length > 0;
    if (!hasLifeJackets) {
      pushHazard({
        category: "equipment_limitation",
        severity: "caution",
        title: "Life jackets not recorded in vessel profile",
        detail: "Confirm serviceable life jackets for every crew member before departure.",
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: "Vessel Digital Profile",
        timestampUtc: null,
        displayTimeIst: null
      });
    }
    if (!hasComm || !hasVhf) {
      pushHazard({
        category: "equipment_limitation",
        severity: "caution",
        title: !hasComm ? "No communication equipment recorded" : "VHF marine radio (Ch 16) not recorded",
        detail: "Verify reliable marine communication (VHF Ch 16 / Coast Guard 1554 reachability) before leaving harbour.",
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: "Vessel Digital Profile",
        timestampUtc: null,
        displayTimeIst: null
      });
    }
    if (!hasNav) {
      pushHazard({
        category: "equipment_limitation",
        severity: "caution",
        title: "No navigation equipment recorded",
        detail: "Verify compass, GPS, or backup navigation instruments prior to departure.",
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: "Vessel Digital Profile",
        timestampUtc: null,
        displayTimeIst: null
      });
    }
  }
  if (conflicts.length > 0) {
    needsExpertReview = true;
  }
  let status;
  let statusSummary;
  if (hasOfficialWarning) {
    status = "official_warning_identified";
    statusSummary = "Official marine warning identified. Review the official advisory directly and consult harbour authorities before any departure.";
  } else if (hasLimitExceeded) {
    status = "operational_limit_exceeded";
    statusSummary = "One or more documented, cited vessel operational limits are exceeded by available forecast conditions or planned mission parameters.";
  } else if (needsExpertReview) {
    status = "expert_review_required";
    statusSummary = "Unresolved data conflicts, invalid mission timing, or uncited vessel thresholds require qualified maritime expert review.";
  } else if (!hasVesselProfile || !limitsConfigured || !correlationReport || correlated.length === 0) {
    status = "insufficient_evidence";
    statusSummary = "Insufficient verified evidence to evaluate vessel-specific operational limits. No safety clearance or risk score is issued.";
  } else {
    status = "hazard_identified";
    statusSummary = "No supplied cited operational limits were exceeded, but data gaps (official warning/visibility feeds) or equipment disclosures remain. This is NOT a safety clearance.";
  }
  recommendedPrecautions.push(
    "Confirm current IMD marine bulletins, INCOIS advisories, and local harbour warning signals before sailing."
  );
  if (hasLimitExceeded || hasOfficialWarning) {
    recommendedPrecautions.push(
      "Consult experienced harbour authorities and consider postponing departure or shortening the mission window."
    );
  }
  if (conflicts.length > 0) {
    recommendedPrecautions.push(
      "Cross-check conflicting source values against harbour observations or official bulletins before deciding."
    );
  }
  if (!limitsConfigured) {
    recommendedPrecautions.push(
      "Record your vessel\u2019s builder/surveyor-documented operating limits with source citations in the Vessel Digital Profile."
    );
  }
  recommendedPrecautions.push(
    "File your departure and expected return plan with a trusted shore contact and keep Coast Guard helpline 1554 / VHF Ch 16 ready."
  );
  if (correlationReport?.corroborationMode === "single_source") {
    limitations.push(
      "Environmental assessment relies on a single underlying forecast provider (no independent cross-agency corroboration connected)."
    );
  }
  const digitalTwin = buildMissionDigitalTwin(vessel, mission, correlationReport, nowMs);
  return {
    prototypeNotice: PROTOTYPE_RISK_NOTICE,
    safetyClearanceIssued: false,
    evaluatedAtUtc,
    evaluatedAtIst,
    status,
    statusSummary,
    vesselContext: vessel,
    missionContext: mission,
    digitalTwin,
    hazards,
    supportingObservations,
    dataSourcesAndTimestamps,
    missingEvidence: Array.from(new Set(missingEvidence)),
    conflictingEvidence: Array.from(new Set(conflictingEvidence)),
    recommendedPrecautions: Array.from(new Set(recommendedPrecautions)),
    limitations: Array.from(new Set(limitations)),
    validationRequirements: VALIDATION_REQUIREMENTS
  };
}
function compareWhatIfScenarios(baselineLabel, baseline, scenarioLabel, scenario) {
  const baseHazardTitles = new Set(baseline.hazards.map((h) => h.title));
  const scenHazardTitles = new Set(scenario.hazards.map((h) => h.title));
  const addedHazards = scenario.hazards.map((h) => h.title).filter((t) => !baseHazardTitles.has(t));
  const resolvedHazards = baseline.hazards.map((h) => h.title).filter((t) => !scenHazardTitles.has(t));
  const trackedVars = [
    { key: "windSpeed", label: "Wind Speed", unit: "kn" },
    { key: "waveHeight", label: "Wave Height", unit: "m" },
    { key: "wavePeriod", label: "Wave Period", unit: "s" },
    { key: "oceanCurrentSpeed", label: "Ocean Current", unit: "km/h" }
  ];
  const environmentalDeltas = trackedVars.map(({ key, label, unit }) => {
    const b = baseline.supportingObservations.find((o) => o.variable === key)?.value ?? null;
    const s = scenario.supportingObservations.find((o) => o.variable === key)?.value ?? null;
    return {
      label,
      unit,
      baselineValue: b,
      scenarioValue: s,
      delta: b !== null && s !== null ? Number((s - b).toFixed(2)) : null
    };
  });
  const baseDur = baseline.digitalTwin?.missionSummary.plannedDurationHours ?? null;
  const scenDur = scenario.digitalTwin?.missionSummary.plannedDurationHours ?? null;
  const durationDeltaHours = baseDur !== null && scenDur !== null ? Number((scenDur - baseDur).toFixed(2)) : null;
  const statusChanged = baseline.status !== scenario.status;
  const summary = statusChanged ? `Status changed from "${baseline.status.replace(/_/g, " ")}" to "${scenario.status.replace(/_/g, " ")}". Added ${addedHazards.length} hazard(s), resolved ${resolvedHazards.length}.` : `Status remains "${scenario.status.replace(/_/g, " ")}". Added ${addedHazards.length} hazard(s), resolved ${resolvedHazards.length}.`;
  return {
    baselineLabel,
    scenarioLabel,
    baselineStatus: baseline.status,
    scenarioStatus: scenario.status,
    statusChanged,
    addedHazards,
    resolvedHazards,
    environmentalDeltas,
    durationDeltaHours,
    summary,
    disclaimer: "What-if comparison reflects retrieved forecast data and supplied vessel inputs only. Neither scenario represents offshore safety clearance."
  };
}

// src/server/agentRegistry.ts
var TOOL_TO_AGENT_MAP = {
  list_indian_harbours: "data_discovery",
  get_marine_weather: "weather_intelligence",
  get_ocean_intelligence: "ocean_analytics",
  get_pfz_advisory: "marine_advisories"
};
function getAgentIdForTool(tool) {
  return TOOL_TO_AGENT_MAP[tool];
}
function toToolArgs(inputs) {
  const args = {};
  if (inputs.harbourId) args.harbourId = inputs.harbourId;
  if (inputs.latitude !== void 0 && inputs.longitude !== void 0) {
    args.latitude = inputs.latitude;
    args.longitude = inputs.longitude;
  }
  if (inputs.state) args.state = inputs.state;
  if (inputs.priorityRegionOnly !== void 0) args.priorityRegionOnly = inputs.priorityRegionOnly;
  return args;
}
function extractCoordinates(output) {
  if (!output) return null;
  const req = output.requestedCoordinates;
  if (req && typeof req.latitude === "number" && typeof req.longitude === "number") {
    return { latitude: req.latitude, longitude: req.longitude };
  }
  const loc = output.location;
  if (loc && typeof loc.latitude === "number" && typeof loc.longitude === "number") {
    return { latitude: loc.latitude, longitude: loc.longitude };
  }
  return null;
}
function makeBaseResult(agent, ctx, startedAt, t0) {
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
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    inputs: ctx.inputs,
    followUpRequests: [],
    uncertainty: "",
    limitations: []
  };
}
function buildUnknownHarbourFollowUp(requestingAgent, ctx, errorText) {
  if (!/unknown harbourId|missing location/i.test(errorText)) return [];
  return [
    {
      id: `req_${ctx.taskId}_harbours`,
      requestingAgent,
      targetAgent: "data_discovery",
      tool: "list_indian_harbours",
      inputs: {},
      reason: "Resolve unknown or missing harbour ID against verified Indian harbour registry."
    }
  ];
}
var dataDiscoveryAgent = {
  id: "data_discovery",
  name: "Marine Data Discovery Agent",
  responsibility: "Discovers verified Indian fishing harbours, sectors, and coordinate references.",
  permittedTools: ["list_indian_harbours"],
  inputSchema: { type: "object", properties: { state: { type: "string" }, priorityRegionOnly: { type: "boolean" } } },
  outputSchema: { type: "object", properties: { count: { type: "number" }, harbours: { type: "array" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_tool",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    const res = await ctx.runTool("list_indian_harbours", toToolArgs(ctx.inputs), ctx.signal);
    const ev = ctx.workspace.add({
      producerAgent: this.id,
      tool: "list_indian_harbours",
      variableGroup: "harbour_registry",
      label: "Verified Indian Harbour Registry",
      source: "ORCA \u2013 SAGAR Harbour Registry",
      availability: "connected",
      freshness: "fresh",
      observedAt: (/* @__PURE__ */ new Date()).toISOString(),
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
      coordinates: null,
      units: {},
      uncertainty: "Static verified harbour coordinate reference (not live sea observation).",
      relevantToLiveQuery: false,
      observations: { harbourCount: typeof res.output.count === "number" ? res.output.count : 0 },
      warnings: [],
      rawOutput: res.output
    });
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: "completed",
      toolsInvoked: ["list_indian_harbours"],
      output: res.output,
      summary: res.trace.summary,
      evidenceIdsProduced: [ev.id],
      uncertainty: "Static registry metadata; does not represent live sea conditions.",
      limitations: ["Covers 14 verified coastal harbours (Andhra Pradesh prioritized)."]
    };
  }
};
var weatherIntelligenceAgent = {
  id: "weather_intelligence",
  name: "Weather Intelligence Agent",
  responsibility: "Retrieves live atmospheric wind, weather condition, air temp, waves, wave period, and SST.",
  permittedTools: ["get_marine_weather"],
  inputSchema: { type: "object", properties: { harbourId: { type: "string" }, latitude: { type: "number" }, longitude: { type: "number" } } },
  outputSchema: { type: "object", properties: { current: { type: "object" }, nextHours: { type: "array" }, missingDataWarnings: { type: "array" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_tool",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool("get_marine_weather", toToolArgs(ctx.inputs), ctx.signal);
      const outStatus = typeof res.output.status === "string" ? res.output.status : "";
      const isErr = res.trace.status === "error" || outStatus === "error";
      const coords = extractCoordinates(res.output);
      const current = res.output.current ?? {};
      const warnings = Array.isArray(res.output.missingDataWarnings) ? res.output.missingDataWarnings.filter((w) => typeof w === "string") : [];
      const forecastTime = typeof res.output.forecastTime === "string" ? res.output.forecastTime : null;
      const sourceTimezone = typeof res.output.timezone === "string" ? res.output.timezone : null;
      const fetchedAtUtc = typeof res.output.fetchedAtUtc === "string" ? res.output.fetchedAtUtc : (/* @__PURE__ */ new Date()).toISOString();
      const missionWin = parseMissionTimeWindow(
        ctx.requestedTimeWindow,
        Date.now(),
        ctx.missionLabel ?? null,
        ctx.missionCoordinates ?? coords
      );
      const temporal = buildTemporalMetadata({
        forecastValidTime: forecastTime,
        retrievedAt: fetchedAtUtc,
        sourceTimezone
      });
      const freshness = classifyEvidenceFreshness(temporal.primaryTimeUtc, Date.now(), {
        sourceTimezone,
        missionWindow: missionWin
      });
      const observations = {
        windSpeedKn: current.windSpeedKn ?? null,
        windDirectionDeg: current.windDirectionDeg ?? null,
        waveHeightM: current.waveHeightM ?? null,
        wavePeriodS: current.wavePeriodS ?? null,
        seaSurfaceTempC: current.seaSurfaceTempC ?? null,
        airTemperatureC: current.airTemperatureC ?? null
      };
      const availability = isErr ? "failed" : outStatus === "partial" ? "partial" : res.trace.status === "unavailable" ? "unavailable" : "connected";
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: "get_marine_weather",
        variableGroup: "marine_weather",
        label: "Open-Meteo Marine Weather",
        source: "Open-Meteo Weather & Marine APIs (non-commercial tier, CC BY 4.0)",
        providerKey: "open-meteo",
        modelFamily: "open-meteo-forecast/marine",
        spatialResolution: "~0.08\xB0\u20130.1\xB0 (~8\u201311 km) hourly model grid",
        availability,
        freshness,
        observedAt: temporal.primaryTimeUtc,
        fetchedAt: temporal.retrievedAtUtc,
        temporal,
        coordinates: coords,
        units: {
          windSpeedKn: "kn",
          windDirectionDeg: "\xB0",
          waveHeightM: "m",
          wavePeriodS: "s",
          seaSurfaceTempC: "\xB0C",
          airTemperatureC: "\xB0C"
        },
        uncertainty: "Numerical model forecast (~8\u201311 km grid); localized squalls and harbour currents may differ.",
        relevantToLiveQuery: true,
        observations,
        warnings,
        rawOutput: isErr ? null : res.output
      });
      const errMsg = typeof res.output.error === "string" ? res.output.error : void 0;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? "failed" : outStatus === "partial" ? "partial" : availability === "unavailable" ? "unavailable" : "completed",
        toolsInvoked: ["get_marine_weather"],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: "Model grid (~8\u201311 km); not a direct buoy measurement.",
        limitations: [
          ...warnings,
          "Non-commercial free API tier (CC BY 4.0). Not an official IMD storm warning."
        ],
        error: isErr ? errMsg : void 0
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Marine weather request failed.";
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: "get_marine_weather",
        variableGroup: "marine_weather",
        label: "Open-Meteo Marine Weather",
        source: "Open-Meteo Weather & Marine APIs",
        availability: "failed",
        freshness: "unknown",
        observedAt: null,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        coordinates: null,
        units: {},
        uncertainty: "Unavailable due to request failure.",
        relevantToLiveQuery: true,
        observations: {},
        warnings: [msg],
        rawOutput: null
      });
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: "failed",
        toolsInvoked: ["get_marine_weather"],
        output: { status: "error", error: msg },
        summary: msg,
        evidenceIdsProduced: [ev.id],
        uncertainty: "Data unavailable due to upstream failure.",
        limitations: ["No weather or wave values were fabricated."],
        error: msg
      };
    }
  }
};
var oceanAnalyticsAgent = {
  id: "ocean_analytics",
  name: "Ocean Analytics Agent",
  responsibility: "Analyses ocean model SST, surface currents, sea level height (MSL), and satellite dataset access gaps.",
  permittedTools: ["get_ocean_intelligence"],
  inputSchema: { type: "object", properties: { harbourId: { type: "string" }, latitude: { type: "number" }, longitude: { type: "number" } } },
  outputSchema: { type: "object", properties: { datasets: { type: "array" }, warnings: { type: "array" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_tool",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool("get_ocean_intelligence", toToolArgs(ctx.inputs), ctx.signal);
      const outStatus = typeof res.output.status === "string" ? res.output.status : "";
      const isErr = res.trace.status === "error" || outStatus === "error";
      const coords = extractCoordinates(res.output);
      const datasets = Array.isArray(res.output.datasets) ? res.output.datasets : [];
      const warnings = Array.isArray(res.output.warnings) ? res.output.warnings.filter((w) => typeof w === "string") : [];
      const byVar = new Map(datasets.map((d) => [String(d.variable), d]));
      const sstRec = byVar.get("sea_surface_temperature");
      const curRec = byVar.get("ocean_surface_currents");
      const sshRec = byVar.get("sea_surface_height");
      const obsTime = (typeof sstRec?.observationTime === "string" ? sstRec.observationTime : null) ?? (typeof curRec?.observationTime === "string" ? curRec.observationTime : null) ?? (typeof sshRec?.observationTime === "string" ? sshRec.observationTime : null);
      const observations = {
        seaSurfaceTempC: typeof sstRec?.currentValue === "number" ? sstRec.currentValue : null,
        oceanCurrentSpeedKmh: typeof curRec?.currentValue === "number" ? curRec.currentValue : null,
        oceanCurrentHeadingDeg: typeof curRec?.secondaryValue === "number" ? curRec.secondaryValue : null,
        seaLevelHeightMslM: typeof sshRec?.currentValue === "number" ? sshRec.currentValue : null,
        chlorophyllA: null,
        officialPortTideLat: null
      };
      const hasAnyConnected = Object.entries(observations).some(
        ([k, v]) => k !== "chlorophyllA" && k !== "officialPortTideLat" && typeof v === "number"
      );
      const availability = isErr ? "failed" : hasAnyConnected ? "partial" : "unavailable";
      const sourceTimezone = typeof res.output.timezone === "string" ? res.output.timezone : null;
      const fetchedAtUtc = typeof res.output.fetchedAtUtc === "string" ? res.output.fetchedAtUtc : (/* @__PURE__ */ new Date()).toISOString();
      const missionWin = parseMissionTimeWindow(
        ctx.requestedTimeWindow,
        Date.now(),
        ctx.missionLabel ?? null,
        ctx.missionCoordinates ?? coords
      );
      const temporal = buildTemporalMetadata({
        forecastValidTime: obsTime,
        retrievedAt: fetchedAtUtc,
        sourceTimezone
      });
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: "get_ocean_intelligence",
        variableGroup: "ocean_model",
        label: "Open-Meteo Ocean Physics Model",
        source: "Open-Meteo Marine Physics Model (non-commercial tier, CC BY 4.0)",
        providerKey: "open-meteo",
        modelFamily: "open-meteo-marine-physics",
        spatialResolution: "~0.08\xB0 (~8 km) hourly ocean model grid",
        availability,
        freshness: classifyEvidenceFreshness(temporal.primaryTimeUtc, Date.now(), {
          sourceTimezone,
          missionWindow: missionWin
        }),
        observedAt: temporal.primaryTimeUtc,
        fetchedAt: temporal.retrievedAtUtc,
        temporal,
        coordinates: coords,
        units: {
          seaSurfaceTempC: "\xB0C",
          oceanCurrentSpeedKmh: "km/h",
          oceanCurrentHeadingDeg: "\xB0",
          seaLevelHeightMslM: "m"
        },
        uncertainty: "Model resolution ~0.08\xB0 (~8 km); sea level is relative to Global MSL, NOT LAT chart datum.",
        relevantToLiveQuery: true,
        observations,
        warnings,
        rawOutput: isErr ? null : res.output
      });
      const errMsg = typeof res.output.error === "string" ? res.output.error : void 0;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? "failed" : hasAnyConnected ? "partial" : "unavailable",
        toolsInvoked: ["get_ocean_intelligence"],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: "~8 km ocean model grid; not direct satellite swath or port tide gauge.",
        limitations: [
          ...warnings,
          "Live satellite Chlorophyll-a unavailable (CORS/auth required).",
          "Official port LAT tide tables unavailable (not connected)."
        ],
        error: isErr ? errMsg : void 0
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ocean intelligence request failed.";
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: "get_ocean_intelligence",
        variableGroup: "ocean_model",
        label: "Open-Meteo Ocean Physics Model",
        source: "Open-Meteo Marine Physics Model",
        availability: "failed",
        freshness: "unknown",
        observedAt: null,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        coordinates: null,
        units: {},
        uncertainty: "Unavailable due to request failure.",
        relevantToLiveQuery: true,
        observations: {},
        warnings: [msg],
        rawOutput: null
      });
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: "failed",
        toolsInvoked: ["get_ocean_intelligence"],
        output: { status: "error", error: msg },
        summary: msg,
        evidenceIdsProduced: [ev.id],
        uncertainty: "Data unavailable due to upstream failure.",
        limitations: ["No ocean currents, SST, chlorophyll, or tide values were fabricated."],
        error: msg
      };
    }
  }
};
var marineAdvisoriesAgent = {
  id: "marine_advisories",
  name: "Marine Advisories Agent",
  responsibility: "Checks INCOIS PFZ advisory availability, sector metadata, and verified official government links.",
  permittedTools: ["get_pfz_advisory"],
  inputSchema: { type: "object", properties: { harbourId: { type: "string" } }, required: ["harbourId"] },
  outputSchema: { type: "object", properties: { status: { type: "string" }, officialLinks: { type: "array" } } },
  capabilitiesAvailable: false,
  executionMode: "deterministic_tool",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    try {
      const res = await ctx.runTool("get_pfz_advisory", toToolArgs(ctx.inputs), ctx.signal);
      const isErr = res.trace.status === "error" || res.output.status === "error";
      const ev = ctx.workspace.add({
        producerAgent: this.id,
        tool: "get_pfz_advisory",
        variableGroup: "pfz_advisory",
        label: "INCOIS PFZ Advisory Status",
        source: "INCOIS Official Portal Links (live API feed not connected)",
        providerKey: "incois",
        availability: isErr ? "failed" : "unavailable",
        freshness: "unknown",
        observedAt: null,
        forecastIssueTime: typeof res.output.issueDate === "string" ? res.output.issueDate : null,
        forecastValidTime: typeof res.output.validFrom === "string" ? res.output.validFrom : null,
        validUntil: typeof res.output.validUntil === "string" ? res.output.validUntil : null,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        coordinates: null,
        units: {},
        uncertainty: "No authorized live PFZ JSON/GeoJSON feed connected; portal links provided only.",
        relevantToLiveQuery: true,
        observations: {},
        warnings: ["No live PFZ coordinates or live IMD cyclone warnings are connected."],
        rawOutput: isErr ? null : res.output
      });
      const errMsg = typeof res.output.error === "string" ? res.output.error : void 0;
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: isErr ? "failed" : "unavailable",
        toolsInvoked: ["get_pfz_advisory"],
        output: res.output,
        summary: res.trace.summary,
        evidenceIdsProduced: [ev.id],
        followUpRequests: isErr && errMsg ? buildUnknownHarbourFollowUp(this.id, ctx, errMsg) : [],
        uncertainty: "Live official advisory ingestion requires authorization/MoU.",
        limitations: [
          "Live INCOIS PFZ coordinates unavailable \u2014 official links only.",
          "Live cyclone/rough-sea warning feed not connected."
        ],
        error: isErr ? errMsg : void 0
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "PFZ advisory check failed.";
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: "failed",
        toolsInvoked: ["get_pfz_advisory"],
        output: { status: "error", error: msg },
        summary: msg,
        evidenceIdsProduced: [],
        uncertainty: "Advisory check failed.",
        limitations: ["No fishing zone coordinates were fabricated."],
        error: msg
      };
    }
  }
};
var geospatialReasoningAgent = {
  id: "geospatial_reasoning",
  name: "Geospatial Reasoning Agent",
  responsibility: "Computes distances/bearings to nearest verified Indian harbours; flags unavailable geofencing/IMBL layers.",
  permittedTools: [],
  inputSchema: { type: "object", properties: { latitude: { type: "number" }, longitude: { type: "number" } } },
  outputSchema: { type: "object", properties: { nearestHarbours: { type: "array" }, geofencingStatus: { type: "string" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_analysis",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    const refCoords = (ctx.inputs.latitude !== void 0 && ctx.inputs.longitude !== void 0 ? { latitude: ctx.inputs.latitude, longitude: ctx.inputs.longitude } : null) ?? ctx.workspace.getAll().find((r) => r.coordinates !== null)?.coordinates ?? null;
    if (!refCoords) {
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: "insufficient_evidence",
        output: { geofencingStatus: "unavailable", reason: "No target coordinates in workspace." },
        summary: "Skipped distance calculation: no target coordinates available in evidence workspace.",
        evidenceIdsProduced: [],
        uncertainty: "No coordinates provided.",
        limitations: ["Geofencing and maritime boundary (IMBL) checks are not connected."]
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
        bearingDeg: bearingDeg(refCoords.latitude, refCoords.longitude, h.latitude, h.longitude)
      };
    }).sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 3);
    const output = {
      referenceCoordinates: refCoords,
      nearestHarbours,
      geofencingStatus: "unavailable",
      imblBoundaryStatus: "unavailable"
    };
    const ev = ctx.workspace.add({
      producerAgent: this.id,
      tool: "workspace_analysis",
      variableGroup: "geospatial",
      label: "Nearest Verified Harbour Analysis",
      source: "ORCA \u2013 SAGAR Haversine Geometry (verified harbour coordinates)",
      availability: "partial",
      freshness: "fresh",
      observedAt: (/* @__PURE__ */ new Date()).toISOString(),
      fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
      coordinates: refCoords,
      units: { distanceKm: "km", distanceNm: "nm", bearingDeg: "\xB0" },
      uncertainty: "Great-circle straight-line distance (not navigable sea route).",
      relevantToLiveQuery: false,
      observations: { nearestDistanceKm: nearestHarbours[0]?.distanceKm ?? null },
      warnings: ["Maritime boundary / IMBL geofencing datasets are not connected."],
      rawOutput: output
    });
    const top = nearestHarbours[0];
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: "partial",
      output,
      summary: top ? `Nearest harbour: ${top.name} (${top.distanceKm} km / ${top.distanceNm} nm, bearing ${top.bearingDeg}\xB0). Geofencing/IMBL unavailable.` : "Computed harbour references; geofencing unavailable.",
      evidenceIdsProduced: [ev.id],
      uncertainty: "Straight-line great-circle distance only; excludes shoreline/depth hazards.",
      limitations: [
        "Automated geofencing and International Maritime Boundary Line (IMBL) checks are not connected."
      ]
    };
  }
};
var riskAssessmentAgent = {
  id: "risk_assessment",
  name: "Risk Assessment Agent",
  responsibility: "Reviews usable live evidence and unresolved conflicts without issuing vessel risk ratings or offshore safety clearance.",
  permittedTools: [],
  inputSchema: { type: "object", properties: {} },
  outputSchema: { type: "object", properties: { assessmentStatus: { type: "string" }, safetyClearanceIssued: { type: "boolean" }, observations: { type: "array" } } },
  capabilitiesAvailable: false,
  executionMode: "deterministic_analysis",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    const correlation = ctx.workspace.correlate({
      userQuery: ctx.userQuery,
      missionLabel: ctx.missionLabel,
      missionCoordinates: ctx.missionCoordinates,
      requestedTimeWindow: ctx.requestedTimeWindow
    });
    const assessment = assessVesselMissionRisk({
      vessel: ctx.vesselProfile ?? null,
      mission: ctx.missionContext ?? null,
      correlationReport: correlation
    });
    const mappedStatus = assessment.status === "insufficient_evidence" ? "insufficient_evidence" : "partial";
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: mappedStatus,
      output: {
        assessmentStatus: assessment.status,
        safetyClearanceIssued: false,
        validatedVesselRiskModelConnected: false,
        corroborationMode: correlation.corroborationMode,
        hazardsCount: assessment.hazards.length,
        missingEvidence: assessment.missingEvidence,
        unresolvedConflicts: assessment.conflictingEvidence,
        riskAssessment: assessment
      },
      summary: `${assessment.status.replace(/_/g, " ").toUpperCase()}: ${assessment.statusSummary}`,
      evidenceIdsProduced: [],
      uncertainty: "Unvalidated research prototype; requires qualified marine expert review.",
      limitations: assessment.limitations
    };
  }
};
var routePlanningAgent = {
  id: "route_planning",
  name: "Route Planning Agent",
  responsibility: "Voyage route optimization, fuel estimation, and weather routing (pending future phase).",
  permittedTools: [],
  inputSchema: { type: "object", properties: {} },
  outputSchema: { type: "object", properties: { status: { type: "string" }, routes: { type: "array" } } },
  capabilitiesAvailable: false,
  executionMode: "deterministic_analysis",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: "unavailable",
      output: {
        status: "unavailable",
        routes: [],
        reason: "Automated route optimization, bathymetry clearance, and fuel modeling are not connected in Phase 8."
      },
      summary: "Unavailable: automated route optimization and fuel estimation are not connected yet.",
      evidenceIdsProduced: [],
      uncertainty: "Not applicable \u2014 capability not connected.",
      limitations: ["No waypoints, safe corridors, or fuel estimates were fabricated."]
    };
  }
};
var visualizationAgent = {
  id: "visualization",
  name: "Visualization Agent",
  responsibility: "Builds chart and map metadata specs strictly from genuine verified series and coordinates in workspace.",
  permittedTools: [],
  inputSchema: { type: "object", properties: {} },
  outputSchema: { type: "object", properties: { specs: { type: "array" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_analysis",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    const specs = [];
    for (const r of ctx.workspace.getUsableLiveEvidence()) {
      if (r.coordinates) {
        specs.push({
          type: "map_marker",
          title: r.label,
          source: r.source,
          pointsCount: 1,
          variables: Object.keys(r.observations).filter((k) => typeof r.observations[k] === "number")
        });
      }
      const rawHourly = r.rawOutput?.nextHours;
      if (Array.isArray(rawHourly) && rawHourly.length > 0) {
        specs.push({
          type: "hourly_trend",
          title: "Next hours coastal forecast",
          source: r.source,
          pointsCount: rawHourly.length,
          variables: ["windSpeedKn", "waveHeightM", "wavePeriodS", "seaSurfaceTempC"]
        });
      }
    }
    if (specs.length === 0) {
      return {
        ...makeBaseResult(this, ctx, startedAt, t0),
        status: "unavailable",
        output: { specs: [] },
        summary: "No chart/map specs produced because no verified live series or coordinates exist.",
        evidenceIdsProduced: [],
        uncertainty: "No genuine data available to visualize.",
        limitations: ["Never creates artificial heatmaps or synthetic chart points."]
      };
    }
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status: "completed",
      output: { specs },
      summary: `Prepared ${specs.length} verified map/chart descriptor${specs.length === 1 ? "" : "s"} from real data.`,
      evidenceIdsProduced: [],
      uncertainty: "Visual descriptors reflect underlying model grid resolution.",
      limitations: ["Map tiles remain non-navigational OpenStreetMap prototype layers."]
    };
  }
};
var reportingAgent = {
  id: "reporting",
  name: "Reporting Agent",
  responsibility: "Assembles verified evidence provenance, conflicts, data gaps, and citations for grounded multilingual synthesis.",
  permittedTools: [],
  inputSchema: { type: "object", properties: {} },
  outputSchema: { type: "object", properties: { usableLiveEvidenceCount: { type: "number" }, conflictCount: { type: "number" }, sources: { type: "array" } } },
  capabilitiesAvailable: true,
  executionMode: "deterministic_analysis",
  async execute(ctx) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const t0 = Date.now();
    const correlation = ctx.workspace.correlate({
      userQuery: ctx.userQuery,
      missionLabel: ctx.missionLabel,
      missionCoordinates: ctx.missionCoordinates,
      requestedTimeWindow: ctx.requestedTimeWindow
    });
    const breakdown = ctx.workspace.countEvidenceBreakdown({
      missionWindow: correlation.mission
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
      requiresLiveData: ctx.requiresLiveData
    };
    const status = ctx.requiresLiveData && breakdown.usableLiveCount === 0 ? "insufficient_evidence" : conflicts.length > 0 || !correlation.requiredVariablesSatisfied || breakdown.unavailableCount > 0 || breakdown.failedCount > 0 || breakdown.misalignedCount > 0 || breakdown.spatialMismatchCount > 0 ? "partial" : "completed";
    return {
      ...makeBaseResult(this, ctx, startedAt, t0),
      status,
      output,
      summary: `Compiled ${breakdown.usableLiveCount} usable live record(s) (${correlation.corroborationMode.replace(/_/g, " ")}, ${correlation.independentSourceCount} independent source${correlation.independentSourceCount === 1 ? "" : "s"}, ${correlation.duplicateRecordsExcluded} duplicate excluded), ${conflicts.length} conflict(s).`,
      evidenceIdsProduced: [],
      uncertainty: "Synthesis strictly constrained to verified workspace evidence.",
      limitations: [
        ...correlation.limitations,
        "Prohibits fabricated forecasts, coordinates, or offshore safety clearance."
      ]
    };
  }
};
var AGENT_REGISTRY = {
  data_discovery: dataDiscoveryAgent,
  weather_intelligence: weatherIntelligenceAgent,
  ocean_analytics: oceanAnalyticsAgent,
  geospatial_reasoning: geospatialReasoningAgent,
  marine_advisories: marineAdvisoriesAgent,
  risk_assessment: riskAssessmentAgent,
  route_planning: routePlanningAgent,
  visualization: visualizationAgent,
  reporting: reportingAgent
};
function getAgentCatalog() {
  return Object.values(AGENT_REGISTRY).map((a) => ({
    id: a.id,
    name: a.name,
    responsibility: a.responsibility,
    permittedTools: a.permittedTools,
    capabilitiesAvailable: a.capabilitiesAvailable,
    executionMode: a.executionMode
  }));
}

// src/services/marineWeatherService.ts
var WEATHER_API_BASE = "https://api.open-meteo.com/v1/forecast";
var MARINE_API_BASE = "https://marine-api.open-meteo.com/v1/marine";
var DATA_SOURCE_LABEL = "Open-Meteo Weather & Marine APIs";
var DATA_SOURCE_LICENSE_NOTE = "Free Open-Meteo endpoints are for non-commercial use only (CC BY 4.0 attribution). Commercial startup operation requires a paid Open-Meteo subscription and authorized API key.";
var REQUEST_TIMEOUT_MS = 1e4;
var CACHE_TTL_MS = 5 * 60 * 1e3;
var forecastCache = /* @__PURE__ */ new Map();
function buildCacheKey(latitude, longitude) {
  return `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}
function asFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function asStringOrNull(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}
async function fetchJsonWithTimeout(url, signal) {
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
      throw new DOMException("Request cancelled.", "AbortError");
    }
    signal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (response.status === 429) {
      throw new Error("Rate limit reached. Please wait a moment before refreshing.");
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Unable to retrieve forecast data.`);
    }
    const payload = await response.json();
    if (!payload || typeof payload !== "object") {
      throw new Error("Unexpected response format received from forecast API.");
    }
    return payload;
  } catch (err) {
    if (timedOut) {
      throw new Error("Request timed out after 10 seconds. Check connection and try again.");
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error("Network error while fetching forecast data.");
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", forwardAbort);
    }
  }
}
function getArrayNumber(arr, idx) {
  if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return null;
  return asFiniteNumber(arr[idx]);
}
function mergeHourlyForecast(weatherHourly, marineHourly, referenceTimeIso) {
  const weatherTimes = Array.isArray(weatherHourly?.time) ? weatherHourly.time : [];
  const marineTimes = Array.isArray(marineHourly?.time) ? marineHourly.time : [];
  const timeList = weatherTimes.length > 0 ? weatherTimes : marineTimes;
  if (timeList.length === 0) return [];
  const marineIndexByTime = /* @__PURE__ */ new Map();
  marineTimes.forEach((t, idx) => {
    if (typeof t === "string") {
      marineIndexByTime.set(t, idx);
    }
  });
  const weatherIndexByTime = /* @__PURE__ */ new Map();
  weatherTimes.forEach((t, idx) => {
    if (typeof t === "string") {
      weatherIndexByTime.set(t, idx);
    }
  });
  const refPrefix = referenceTimeIso ? referenceTimeIso.slice(0, 13) : "";
  let startIndex = 0;
  if (refPrefix) {
    const found = timeList.findIndex((t) => typeof t === "string" && t.slice(0, 13) >= refPrefix);
    if (found >= 0) {
      startIndex = found;
    }
  }
  const points = [];
  const maxPoints = 12;
  for (let i = startIndex; i < timeList.length && points.length < maxPoints; i++) {
    const time = timeList[i];
    if (typeof time !== "string") continue;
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
      seaSurfaceTempC: getArrayNumber(marineHourly?.sea_surface_temperature, mIdx)
    });
  }
  return points;
}
async function fetchMarineWeather({
  latitude,
  longitude,
  bypassCache = false,
  signal
}) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("Invalid coordinates supplied for weather lookup.");
  }
  const cacheKey2 = buildCacheKey(latitude, longitude);
  if (!bypassCache) {
    const cached = forecastCache.get(cacheKey2);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.data, fromCache: true };
    }
  }
  const latParam = latitude.toFixed(4);
  const lonParam = longitude.toFixed(4);
  const weatherParams = new URLSearchParams({
    latitude: latParam,
    longitude: lonParam,
    current: "temperature_2m,weather_code,wind_speed_10m,wind_direction_10m",
    hourly: "temperature_2m,weather_code,wind_speed_10m,wind_direction_10m",
    wind_speed_unit: "kn",
    timezone: "auto",
    forecast_days: "2"
  });
  const marineParams = new URLSearchParams({
    latitude: latParam,
    longitude: lonParam,
    current: "wave_height,wave_period,sea_surface_temperature",
    hourly: "wave_height,wave_period,sea_surface_temperature",
    cell_selection: "sea",
    timezone: "auto",
    forecast_days: "2"
  });
  const [weatherResult, marineResult] = await Promise.allSettled([
    fetchJsonWithTimeout(`${WEATHER_API_BASE}?${weatherParams.toString()}`, signal),
    fetchJsonWithTimeout(`${MARINE_API_BASE}?${marineParams.toString()}`, signal)
  ]);
  if (signal?.aborted) {
    throw new DOMException("Request cancelled.", "AbortError");
  }
  const partialWarnings = [];
  if (weatherResult.status === "rejected" && marineResult.status === "rejected") {
    const firstMsg = weatherResult.reason instanceof Error ? weatherResult.reason.message : "Unable to reach weather service.";
    throw new Error(`Could not load forecast data. ${firstMsg}`);
  }
  let weatherPayload = null;
  let marinePayload = null;
  if (weatherResult.status === "fulfilled") {
    weatherPayload = weatherResult.value;
  } else {
    partialWarnings.push(
      `Atmospheric weather feed unavailable: ${weatherResult.reason instanceof Error ? weatherResult.reason.message : "Request failed"}`
    );
  }
  if (marineResult.status === "fulfilled") {
    marinePayload = marineResult.value;
  } else {
    partialWarnings.push(
      `Marine wave/SST feed unavailable: ${marineResult.reason instanceof Error ? marineResult.reason.message : "Request failed"}`
    );
  }
  const weatherCurrent = weatherPayload?.current ?? null;
  const marineCurrent = marinePayload?.current ?? null;
  const weatherHourly = weatherPayload?.hourly ?? null;
  const marineHourly = marinePayload?.hourly ?? null;
  const forecastTime = asStringOrNull(weatherCurrent?.time) ?? asStringOrNull(marineCurrent?.time);
  const timezone = asStringOrNull(weatherPayload?.timezone) ?? asStringOrNull(marinePayload?.timezone) ?? "Local";
  const timezoneAbbreviation = asStringOrNull(weatherPayload?.timezone_abbreviation) ?? asStringOrNull(marinePayload?.timezone_abbreviation) ?? "";
  const waveHeightM = asFiniteNumber(marineCurrent?.wave_height);
  const wavePeriodS = asFiniteNumber(marineCurrent?.wave_period);
  const seaSurfaceTempC = asFiniteNumber(marineCurrent?.sea_surface_temperature);
  if (marinePayload && waveHeightM === null && wavePeriodS === null && seaSurfaceTempC === null) {
    partialWarnings.push(
      "Marine wave and sea surface temperature values are unavailable at this coordinate (for example, an inland location outside the ocean model grid)."
    );
  }
  const data = {
    requestedLatitude: latitude,
    requestedLongitude: longitude,
    weatherGridLatitude: asFiniteNumber(weatherPayload?.latitude),
    weatherGridLongitude: asFiniteNumber(weatherPayload?.longitude),
    marineGridLatitude: asFiniteNumber(marinePayload?.latitude),
    marineGridLongitude: asFiniteNumber(marinePayload?.longitude),
    timezone,
    timezoneAbbreviation,
    forecastTime,
    fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
    windSpeedKn: asFiniteNumber(weatherCurrent?.wind_speed_10m),
    windDirectionDeg: asFiniteNumber(weatherCurrent?.wind_direction_10m),
    airTemperatureC: asFiniteNumber(weatherCurrent?.temperature_2m),
    weatherCode: asFiniteNumber(weatherCurrent?.weather_code),
    waveHeightM,
    wavePeriodS,
    seaSurfaceTempC,
    hourly: mergeHourlyForecast(weatherHourly, marineHourly, forecastTime),
    weatherStatus: weatherPayload ? "ok" : "error",
    marineStatus: marinePayload ? "ok" : "error",
    partialWarnings,
    sourceLabel: DATA_SOURCE_LABEL,
    fromCache: false
  };
  if (weatherPayload && marinePayload) {
    forecastCache.set(cacheKey2, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data
    });
  }
  return data;
}
function degreesToCompass(degrees) {
  if (degrees === null) return "\u2014";
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const normalized = (degrees % 360 + 360) % 360;
  return dirs[Math.round(normalized / 22.5) % 16];
}
var WMO_WEATHER_LABELS = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail"
};
function describeWeatherCode(code) {
  if (code === null) return "Unavailable";
  return WMO_WEATHER_LABELS[Math.round(code)] ?? `WMO code ${Math.round(code)}`;
}

// src/services/oceanIntelligenceService.ts
var REQUEST_TIMEOUT_MS2 = 1e4;
var CACHE_TTL_MS2 = 5 * 60 * 1e3;
var snapshotCache = /* @__PURE__ */ new Map();
function cacheKey(lat, lon) {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}
function asFiniteNumber2(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asString(v) {
  return typeof v === "string" && v.length > 0 ? v : null;
}
function computeDataFreshness(observationTimeIso, utcOffsetSeconds) {
  if (!observationTimeIso) return "Timestamp unavailable";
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
      const offsetMs = typeof utcOffsetSeconds === "number" ? utcOffsetSeconds * 1e3 : 0;
      obsMs = utcGuess - offsetMs;
    }
  }
  if (Number.isNaN(obsMs)) return "Unknown age";
  const diffMin = Math.round((Date.now() - obsMs) / 6e4);
  if (diffMin < -15) return "Forecast ahead of now";
  if (Math.abs(diffMin) <= 60) return "Current (within 1 hr)";
  const hours = Math.round(diffMin / 60);
  if (hours <= 6) return `Recent (${hours} hr old)`;
  if (hours <= 36) return `Aging (${hours} hr old)`;
  const days = Math.round(hours / 24);
  return `Historical / stale (${days} d old)`;
}
var OCEAN_PROVIDER_AUDIT = [
  {
    id: "open-meteo-marine",
    provider: "Open-Meteo Marine API",
    platformOrService: "Global ocean physics model endpoint (marine-api.open-meteo.com)",
    variablesCovered: "Sea surface temperature, ocean current velocity/direction, combined sea level height (MSL)",
    datasetKind: "model_forecast",
    accessStatus: "connected",
    resolutionNote: "~0.08\xB0 (~8 km) spatial \xB7 Hourly temporal",
    authAndLicensing: "Non-commercial free tier with attribution (CC BY 4.0); commercial use requires paid subscription + API key.",
    portalUrl: "https://open-meteo.com/en/docs/marine-weather-api",
    testedOutcome: "HTTP 200 with Access-Control-Allow-Origin: * \u2014 live values verified for coastal harbours and null handling on inland points."
  },
  {
    id: "noaa-coastwatch-erddap",
    provider: "NOAA CoastWatch / PFEG ERDDAP",
    platformOrService: "jplMURSST41 (1 km SST) & erdMH1chla8day (Chlorophyll-a)",
    variablesCovered: "Satellite sea surface temperature (SST) and chlorophyll-a concentration",
    datasetKind: "satellite_observation",
    accessStatus: "cors_blocked",
    resolutionNote: "0.01\xB0 (~1 km) SST \xB7 4 km MODIS CHLA composite",
    authAndLicensing: "Open public scientific data with attribution. Browser direct fetch blocked because ERDDAP nodes returned no CORS header.",
    portalUrl: "https://coastwatch.pfeg.noaa.gov/erddap/",
    testedOutcome: "jplMURSST41 returned HTTP 200 (2026-12-18T09:00Z, 26.14 \xB0C) with CORS: none. erdMH1chla8day ended in 2022-05-21 (historical archive)."
  },
  {
    id: "incois",
    provider: "INCOIS (Ministry of Earth Sciences, India)",
    platformOrService: "ERDDAP, GeoServer WMS & PFZ WebGIS",
    variablesCovered: "Regional Indian Ocean SST, chlorophyll-a, ocean state forecasts, PFZ advisories",
    datasetKind: "satellite_observation",
    accessStatus: "auth_required",
    resolutionNote: "Regional Indian Ocean & coastal Andhra sectors",
    authAndLicensing: "Public web portals available; automated redistribution/API ingestion requires institutional authorization or MoU.",
    portalUrl: "https://incois.gov.in/",
    testedOutcome: "PFZ portals returned HTTP 200 without CORS headers. Direct ERDDAP metadata probe did not expose CORS JSON access."
  },
  {
    id: "copernicus-marine",
    provider: "Copernicus Marine Service (EU)",
    platformOrService: "CMEMS Global Ocean Physics & Biogeochemistry",
    variablesCovered: "SST, chlorophyll-a, 3D ocean currents, sea surface height (SLA/ADT)",
    datasetKind: "model_forecast",
    accessStatus: "auth_required",
    resolutionNote: "1/12\xB0 (~9 km) physics \xB7 0.25\xB0 biogeochemistry",
    authAndLicensing: "Free & open license with attribution; requires free account registration and token-authenticated server-side download.",
    portalUrl: "https://marine.copernicus.eu/",
    testedOutcome: "Requires account credentials & backend proxy; not called from browser SPA."
  },
  {
    id: "nasa-earthdata",
    provider: "NASA Earthdata / OceanColor / PO.DAAC",
    platformOrService: "CMR, Harmony API & MODIS/VIIRS/PACE Ocean Color",
    variablesCovered: "Satellite chlorophyll-a, SST, sea surface height (altimetry)",
    datasetKind: "satellite_observation",
    accessStatus: "auth_required",
    resolutionNote: "1\u20134 km L2/L3 ocean colour & SST",
    authAndLicensing: "Open public data with attribution; programmatic API requires free Earthdata Login + OAuth2 bearer token.",
    portalUrl: "https://earthdata.nasa.gov/",
    testedOutcome: "Requires Earthdata Login token & server-side proxy; not called from browser SPA."
  },
  {
    id: "isro-nrsc",
    provider: "ISRO / NRSC (Bhoonidhi & MOSDAC)",
    platformOrService: "OceanSat OCM chlorophyll, SST & coastal geoportal",
    variablesCovered: "Indian satellite chlorophyll-a, SST, coastal ocean colour",
    datasetKind: "satellite_observation",
    accessStatus: "auth_required",
    resolutionNote: "360 m\u20131 km OceanSat products (varies by product)",
    authAndLicensing: "Requires verifiable user registration & acceptance of Indian Space Policy / NRSC / MOSDAC terms; raw commercial redistribution restricted.",
    portalUrl: "https://www.mosdac.gov.in/",
    testedOutcome: "Requires registered account & credentialed server access; not called from browser SPA."
  }
];
function extractSeries(times, values, referenceTimeIso, maxPoints = 24) {
  if (!Array.isArray(times) || !Array.isArray(values) || times.length === 0) {
    return [];
  }
  const refPrefix = referenceTimeIso ? referenceTimeIso.slice(0, 13) : "";
  let startIdx = 0;
  if (refPrefix) {
    const found = times.findIndex(
      (t) => typeof t === "string" && t.slice(0, 13) >= refPrefix
    );
    if (found >= 0) startIdx = found;
  }
  const out = [];
  for (let i = startIdx; i < times.length && out.length < maxPoints; i++) {
    const t = times[i];
    if (typeof t !== "string") continue;
    out.push({
      time: t,
      value: asFiniteNumber2(values[i])
    });
  }
  return out;
}
async function fetchOceanIntelligence({
  label,
  latitude,
  longitude,
  bypassCache = false,
  signal
}) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("Invalid coordinates supplied for ocean intelligence lookup.");
  }
  const key = cacheKey(latitude, longitude);
  if (!bypassCache) {
    const cached = snapshotCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.snapshot,
        requestedLocation: { label, latitude, longitude },
        fromCache: true
      };
    }
  }
  const params = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current: "sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl",
    hourly: "sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl",
    cell_selection: "sea",
    timezone: "auto",
    forecast_days: "2"
  });
  const controller = new AbortController();
  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS2);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      globalThis.clearTimeout(timer);
      throw new DOMException("Request cancelled.", "AbortError");
    }
    signal.addEventListener("abort", forwardAbort, { once: true });
  }
  let payload;
  try {
    const response = await fetch(`${MARINE_API_BASE}?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (response.status === 429) {
      throw new Error("Rate limit reached. Please wait before refreshing.");
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: Failed to fetch ocean model data.`);
    }
    const json = await response.json();
    if (!json || typeof json !== "object") {
      throw new Error("Unexpected response format from ocean model API.");
    }
    payload = json;
  } catch (err) {
    if (timedOut) {
      throw new Error("Ocean intelligence request timed out after 10 seconds.");
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", forwardAbort);
  }
  const current = payload.current ?? null;
  const hourly = payload.hourly ?? null;
  const obsTime = asString(current?.time);
  const utcOffsetSeconds = asFiniteNumber2(payload.utc_offset_seconds);
  const freshness = computeDataFreshness(obsTime, utcOffsetSeconds);
  const timezone = asString(payload.timezone) ?? "Local";
  const timezoneAbbreviation = asString(payload.timezone_abbreviation) ?? "";
  const sst = asFiniteNumber2(current?.sea_surface_temperature);
  const currVel = asFiniteNumber2(current?.ocean_current_velocity);
  const currDir = asFiniteNumber2(current?.ocean_current_direction);
  const seaLevel = asFiniteNumber2(current?.sea_level_height_msl);
  const warnings = [];
  if (sst === null && currVel === null && seaLevel === null) {
    warnings.push(
      "Ocean model variables are null at this coordinate (likely inland or outside the ocean model mask)."
    );
  }
  const datasets = [
    {
      variable: "sea_surface_temperature",
      title: "Sea Surface Temperature (SST)",
      datasetId: "open-meteo/marine:sea_surface_temperature",
      sourceAgency: "Open-Meteo Marine API (non-commercial tier)",
      kind: "model_forecast",
      accessStatus: "connected",
      spatialResolution: "~0.08\xB0 (~8 km)",
      temporalResolution: "Hourly",
      datumOrConvention: "Upper ocean model surface layer",
      unit: "\xB0C",
      currentValue: sst,
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.sea_surface_temperature, obsTime, 24),
      caveat: `Model forecast (not direct satellite IR swath). ${DATA_SOURCE_LICENSE_NOTE}`,
      docsUrl: "https://open-meteo.com/en/docs/marine-weather-api"
    },
    {
      variable: "ocean_surface_currents",
      title: "Ocean Surface Currents",
      datasetId: "open-meteo/marine:ocean_current_velocity+direction",
      sourceAgency: "Open-Meteo Marine API (non-commercial tier)",
      kind: "model_forecast",
      accessStatus: "connected",
      spatialResolution: "~0.08\xB0 (~8 km)",
      temporalResolution: "Hourly",
      datumOrConvention: "Direction indicates where current is heading towards (0\xB0 = N, 90\xB0 = E)",
      unit: "km/h",
      currentValue: currVel,
      secondaryValue: currDir,
      secondaryLabel: "Heading towards",
      secondaryUnit: "\xB0",
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.ocean_current_velocity, obsTime, 24),
      caveat: "Includes Eulerian, wave, and tidal components at ~8 km resolution; not for narrow harbour channels.",
      docsUrl: "https://open-meteo.com/en/docs/marine-weather-api"
    },
    {
      variable: "sea_surface_height",
      title: "Sea Level Height (Combined SSH + Tides)",
      datasetId: "open-meteo/marine:sea_level_height_msl",
      sourceAgency: "Open-Meteo Marine API (non-commercial tier)",
      kind: "model_forecast",
      accessStatus: "connected",
      spatialResolution: "~0.08\xB0 (~8 km)",
      temporalResolution: "Hourly",
      datumOrConvention: "Relative to Global Mean Sea Level (MSL), NOT Lowest Astronomical Tide (LAT)",
      unit: "m",
      currentValue: seaLevel,
      observationTime: obsTime,
      freshnessLabel: freshness,
      series: extractSeries(hourly?.time, hourly?.sea_level_height_msl, obsTime, 24),
      caveat: "Combines ocean tides, inverted barometer effect, and SSH. Not suitable for official port depth or keel clearance.",
      docsUrl: "https://open-meteo.com/en/docs/marine-weather-api"
    },
    {
      variable: "chlorophyll_a",
      title: "Chlorophyll-a Concentration",
      datasetId: "noaa-coastwatch/nasa-oceancolor (pending proxy/auth)",
      sourceAgency: "NOAA CoastWatch / NASA OceanColor / ISRO OceanSat",
      kind: "satellite_observation",
      accessStatus: "cors_blocked",
      spatialResolution: "1\u20134 km (varies by sensor)",
      temporalResolution: "Daily / 8-day composite",
      datumOrConvention: "Mass concentration in surface water (mg/m\xB3)",
      unit: "mg/m\xB3",
      currentValue: null,
      observationTime: null,
      freshnessLabel: "Not connected",
      series: [],
      caveat: "Live satellite chlorophyll-a endpoints tested lacked browser CORS headers or timed out; MODIS erdMH1chla8day ended in May 2022 (historical only). NASA Earthdata / Copernicus / ISRO MOSDAC require free account registration and a server-side proxy.",
      docsUrl: "https://coastwatch.pfeg.noaa.gov/erddap/"
    },
    {
      variable: "tidal_information",
      title: "Official Port Tide Tables (LAT)",
      datasetId: "hydrographic-port-tide-tables (unavailable)",
      sourceAgency: "Indian Hydrographic / Survey of India / Port Authorities",
      kind: "historical_archive",
      accessStatus: "auth_required",
      spatialResolution: "Port tide gauge station",
      temporalResolution: "High/low water times",
      datumOrConvention: "Referenced to local Chart Datum / Lowest Astronomical Tide (LAT)",
      unit: "m (LAT)",
      currentValue: null,
      observationTime: null,
      freshnessLabel: "Not connected",
      series: [],
      caveat: "No open authorized JSON API for official Indian port tide tables is connected. Use Sea Level Height (MSL) above only as a coarse regional model indication\u2014never as official harbour tide timings.",
      docsUrl: "https://incois.gov.in/"
    }
  ];
  const snapshot = {
    schemaVersion: "1.0",
    requestedLocation: { label, latitude, longitude },
    modelGridLocation: {
      latitude: asFiniteNumber2(payload.latitude),
      longitude: asFiniteNumber2(payload.longitude)
    },
    timezone,
    timezoneAbbreviation,
    fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
    fromCache: false,
    prototypeDesignation: "non-commercial-prototype",
    datasets,
    warnings
  };
  snapshotCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS2,
    snapshot
  });
  return snapshot;
}

// src/services/pfzAdvisoryService.ts
var PFZ_SOURCE_NAME = "INCOIS (Indian National Centre for Ocean Information Services, Ministry of Earth Sciences, Govt. of India)";
var PFZ_ACCESS_LIMITATION = "No authorized live INCOIS PFZ JSON/GeoJSON API feed is connected. Direct browser requests to incois.gov.in portals and WMS endpoints lack CORS headers, and automated third-party data ingestion requires formal authorization or an institutional MoU with INCOIS. Use the verified official links below to read current advisories directly.";
var PFZ_DISCLAIMER = "Potential Fishing Zone (PFZ) advisories indicate oceanographic conditions that may favour fish aggregation. They do not guarantee fish availability, catch volume, or safe travel conditions. Always check official IMD/INCOIS marine bulletins and harbour advisories before departure.";
var OFFICIAL_PFZ_LINKS = [
  {
    id: "incois-advisory",
    title: "INCOIS PFZ Advisory Portal",
    description: "Official daily Potential Fishing Zone advisories, regional maps, and sector schedules published by INCOIS.",
    url: "https://incois.gov.in/MarineFisheries/PfzAdvisory.jsp",
    typeLabel: "Official Portal"
  },
  {
    id: "incois-text",
    title: "PFZ Sector Text Advisories (North & South Andhra)",
    description: "Direct access to official coastal sector text listings covering North Andhra Pradesh, South Andhra Pradesh, and other Indian coasts.",
    url: "https://incois.gov.in/MarineFisheries/TextDataHome?mfid=1&request_type=portal",
    typeLabel: "Text Bulletins"
  },
  {
    id: "incois-webgis",
    title: "INCOIS PFZ WebGIS Map",
    description: "Official interactive WebGIS interface displaying authorized satellite-derived SST, chlorophyll, and PFZ layers.",
    url: "https://incois.gov.in/MarineFisheries/PfzWebGis",
    typeLabel: "Official WebGIS"
  },
  {
    id: "incois-home",
    title: "INCOIS Home & SAMUDRA App Information",
    description: "Ministry of Earth Sciences marine services portal, official data disclaimers, and the official SAMUDRA mobile application.",
    url: "https://incois.gov.in/",
    typeLabel: "Official Home"
  }
];
var VERIFIED_PFZ_ZONES = [];
function classifyAdvisoryStatus(validFromIso, validUntilIso, nowMs = Date.now()) {
  if (!validFromIso || !validUntilIso) {
    return "unavailable";
  }
  const fromMs = Date.parse(validFromIso);
  const untilMs = Date.parse(validUntilIso);
  if (Number.isNaN(fromMs) || Number.isNaN(untilMs)) {
    return "unavailable";
  }
  if (fromMs > untilMs) {
    return "unavailable";
  }
  if (nowMs < fromMs) {
    return "unavailable";
  }
  return nowMs <= untilMs ? "current" : "expired";
}
async function fetchOfficialPfzAdvisory(harbourId, signal) {
  if (signal?.aborted) {
    throw new DOMException("Request cancelled.", "AbortError");
  }
  const harbour = INDIAN_HARBOURS.find((h) => h.id === harbourId) ?? INDIAN_HARBOURS[0];
  const matchingZones = VERIFIED_PFZ_ZONES.filter(
    (z) => z.sector.toLowerCase() === harbour.pfzSector.toLowerCase()
  );
  if (matchingZones.length === 0) {
    return {
      harbourId: harbour.id,
      sector: harbour.pfzSector,
      sourceName: PFZ_SOURCE_NAME,
      status: "unavailable",
      statusReason: PFZ_ACCESS_LIMITATION,
      issueDate: null,
      validFrom: null,
      validUntil: null,
      zones: [],
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const latest = matchingZones[0];
  return {
    harbourId: harbour.id,
    sector: harbour.pfzSector,
    sourceName: latest.sourceName,
    status: classifyAdvisoryStatus(latest.issueDate, latest.validUntil),
    statusReason: "Loaded from authorized verified zone feed.",
    issueDate: latest.issueDate,
    validFrom: latest.issueDate,
    validUntil: latest.validUntil,
    zones: matchingZones,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// src/server/marineTools.ts
function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function asOptionalString(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 120) : void 0;
}
function asOptionalNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
function findHarbour(idOrName) {
  if (!idOrName) return void 0;
  const needle = idOrName.toLowerCase();
  return INDIAN_HARBOURS.find(
    (h) => h.id.toLowerCase() === needle || h.name.toLowerCase() === needle || h.name.toLowerCase().includes(needle)
  );
}
function resolveCoordinates(args) {
  const harbourId = asOptionalString(args.harbourId);
  const lat = asOptionalNumber(args.latitude);
  const lon = asOptionalNumber(args.longitude);
  if (harbourId) {
    const harbour = findHarbour(harbourId);
    if (!harbour) {
      return {
        error: `Unknown harbourId "${harbourId}". Call list_indian_harbours to check valid IDs, or provide valid latitude and longitude.`
      };
    }
    return {
      harbour,
      label: harbour.name,
      latitude: harbour.latitude,
      longitude: harbour.longitude
    };
  }
  if (lat !== void 0 && lon !== void 0) {
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { error: "Coordinates out of range. Latitude must be -90..90 and longitude -180..180." };
    }
    return {
      label: `Coordinate (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      latitude: lat,
      longitude: lon
    };
  }
  return {
    error: "Missing location. Specify a valid harbourId or both latitude and longitude."
  };
}
async function executeMarineTool(name, rawArgs, signal) {
  const args = asRecord(rawArgs);
  if (name === "list_indian_harbours") {
    const stateFilter = asOptionalString(args.state)?.toLowerCase();
    const priorityOnly = args.priorityRegionOnly === true;
    const matches = INDIAN_HARBOURS.filter((h) => {
      if (priorityOnly && h.priorityRegion !== "andhra-pradesh") return false;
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
      longitude: h.longitude
    }));
    return {
      output: {
        count: matches.length,
        harbours: matches,
        source: "ORCA \u2013 SAGAR verified harbour coordinate registry"
      },
      trace: {
        tool: name,
        label: "Harbour Registry",
        status: "ok",
        summary: `Returned ${matches.length} supported Indian harbour${matches.length === 1 ? "" : "s"}`
      },
      sources: ["ORCA \u2013 SAGAR Harbour Registry"]
    };
  }
  if (name === "get_marine_weather") {
    const resolved = resolveCoordinates(args);
    if ("error" in resolved) {
      return {
        output: { status: "error", error: resolved.error },
        trace: {
          tool: name,
          label: "Marine Weather",
          status: "error",
          summary: resolved.error
        },
        sources: []
      };
    }
    try {
      const data = await fetchMarineWeather({
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        signal
      });
      const hasMarineValues = data.waveHeightM !== null || data.wavePeriodS !== null || data.seaSurfaceTempC !== null;
      const windSpeedKmh = data.windSpeedKn !== null ? Number((data.windSpeedKn * 1.852).toFixed(1)) : null;
      return {
        output: {
          status: hasMarineValues ? "ok" : "partial",
          location: resolved.label,
          requestedCoordinates: {
            latitude: resolved.latitude,
            longitude: resolved.longitude
          },
          modelGridCoordinates: {
            weatherLat: data.weatherGridLatitude,
            weatherLon: data.weatherGridLongitude,
            marineLat: data.marineGridLatitude,
            marineLon: data.marineGridLongitude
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
            airTemperatureC: data.airTemperatureC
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
            airTemperatureC: h.airTemperatureC
          })),
          weatherStatus: data.weatherStatus,
          marineStatus: data.marineStatus,
          missingDataWarnings: data.partialWarnings,
          source: DATA_SOURCE_LABEL,
          licenseNote: DATA_SOURCE_LICENSE_NOTE,
          safetyDisclaimer: "Model forecast only. Not an official marine warning or offshore safety clearance. Always verify IMD/INCOIS bulletins and harbour signals before sailing."
        },
        trace: {
          tool: name,
          label: "Open-Meteo Marine Weather",
          status: hasMarineValues ? "ok" : "unavailable",
          summary: hasMarineValues ? `${resolved.label} \xB7 Wind ${data.windSpeedKn ?? "\u2014"} kn, Wave ${data.waveHeightM ?? "\u2014"} m, SST ${data.seaSurfaceTempC ?? "\u2014"} \xB0C` : `${resolved.label} \xB7 Atmospheric data loaded; marine wave/SST unavailable (null)`,
          timestamp: data.forecastTime ? `${data.forecastTime}${data.timezoneAbbreviation ? ` ${data.timezoneAbbreviation}` : ""}` : data.fetchedAt
        },
        sources: ["Open-Meteo Weather & Marine APIs (non-commercial tier, CC BY 4.0)"]
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to fetch marine weather data.";
      return {
        output: { status: "error", error: msg, source: DATA_SOURCE_LABEL },
        trace: {
          tool: name,
          label: "Open-Meteo Marine Weather",
          status: "error",
          summary: msg
        },
        sources: []
      };
    }
  }
  if (name === "get_ocean_intelligence") {
    const resolved = resolveCoordinates(args);
    if ("error" in resolved) {
      return {
        output: { status: "error", error: resolved.error },
        trace: {
          tool: name,
          label: "Ocean Intelligence",
          status: "error",
          summary: resolved.error
        },
        sources: []
      };
    }
    try {
      const snapshot = await fetchOceanIntelligence({
        label: resolved.label,
        latitude: resolved.latitude,
        longitude: resolved.longitude,
        signal
      });
      const connectedCount = snapshot.datasets.filter(
        (d) => d.accessStatus === "connected" && d.currentValue !== null
      ).length;
      return {
        output: {
          status: connectedCount > 0 ? "ok" : "partial",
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
            caveat: d.caveat
          })),
          warnings: snapshot.warnings,
          providerAuditSummary: OCEAN_PROVIDER_AUDIT.map((p) => ({
            provider: p.provider,
            accessStatus: p.accessStatus,
            variablesCovered: p.variablesCovered,
            authAndLicensing: p.authAndLicensing
          }))
        },
        trace: {
          tool: name,
          label: "Ocean Intelligence",
          status: connectedCount > 0 ? "ok" : "unavailable",
          summary: connectedCount > 0 ? `${resolved.label} \xB7 ${connectedCount} model variables loaded; Chlorophyll-a & LAT tide tables unavailable` : `${resolved.label} \xB7 Ocean model values unavailable (null) at this coordinate`,
          timestamp: snapshot.datasets[0]?.observationTime ? `${snapshot.datasets[0].observationTime}${snapshot.timezoneAbbreviation ? ` ${snapshot.timezoneAbbreviation}` : ""}` : snapshot.fetchedAt
        },
        sources: ["Open-Meteo Marine Physics Model (non-commercial tier, CC BY 4.0)"]
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to fetch ocean intelligence data.";
      return {
        output: { status: "error", error: msg },
        trace: {
          tool: name,
          label: "Ocean Intelligence",
          status: "error",
          summary: msg
        },
        sources: []
      };
    }
  }
  if (name === "get_pfz_advisory") {
    const harbourId = asOptionalString(args.harbourId);
    const harbour = findHarbour(harbourId);
    if (!harbour) {
      return {
        output: {
          status: "error",
          error: `Unknown harbourId "${harbourId ?? ""}". Call list_indian_harbours to check valid IDs.`
        },
        trace: {
          tool: name,
          label: "INCOIS PFZ Advisory",
          status: "error",
          summary: "Harbour ID not recognized"
        },
        sources: []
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
          url: l.url
        })),
        disclaimer: PFZ_DISCLAIMER,
        checkedAtUtc: record.checkedAt
      },
      trace: {
        tool: name,
        label: "INCOIS PFZ Access",
        status: "unavailable",
        summary: `${harbour.pfzSector} \xB7 No live authorized PFZ coordinate feed; official INCOIS portal links provided`,
        timestamp: record.checkedAt
      },
      sources: ["INCOIS Official Portal Links (live API feed not connected)"]
    };
  }
  return {
    output: { status: "error", error: `Unsupported tool "${name}".` },
    trace: {
      tool: name,
      label: name,
      status: "error",
      summary: "Unsupported tool call"
    },
    sources: []
  };
}

// src/server/planSchema.ts
var ALLOWED_PLANNER_TOOLS = [
  "list_indian_harbours",
  "get_marine_weather",
  "get_ocean_intelligence",
  "get_pfz_advisory"
];
var ALLOWED_TOOL_SET = new Set(ALLOWED_PLANNER_TOOLS);
var TASK_ID_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;
var PLANNER_LIMITS = {
  maxTasks: 6,
  maxToolCalls: 6,
  maxReplanRounds: 1,
  maxLlmCalls: 4,
  toolTimeoutMs: 1e4,
  totalTimeoutMs: 5e4
};
function asRecord2(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function asBoundedString(value, maxLen) {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}
function asNullableString(value, maxLen) {
  const s = asBoundedString(value, maxLen);
  return s.length > 0 ? s : null;
}
function sanitizeTaskInputs(tool, rawInputs, hasListDependency, errors, taskId) {
  const rec = asRecord2(rawInputs) ?? {};
  const cleaned = {};
  if (tool === "list_indian_harbours") {
    const state = asBoundedString(rec.state, 80);
    if (state) cleaned.state = state;
    if (typeof rec.priorityRegionOnly === "boolean") {
      cleaned.priorityRegionOnly = rec.priorityRegionOnly;
    }
    return cleaned;
  }
  const harbourId = asBoundedString(rec.harbourId, 64);
  const harbourQuery = asBoundedString(rec.harbourQuery, 80);
  const lat = typeof rec.latitude === "number" && Number.isFinite(rec.latitude) ? rec.latitude : void 0;
  const lon = typeof rec.longitude === "number" && Number.isFinite(rec.longitude) ? rec.longitude : void 0;
  if (harbourId) cleaned.harbourId = harbourId;
  if (harbourQuery) cleaned.harbourQuery = harbourQuery;
  if (lat !== void 0 || lon !== void 0) {
    if (lat === void 0 || lon === void 0) {
      errors.push(`Task "${taskId}" must provide both latitude and longitude together.`);
    } else if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      errors.push(`Task "${taskId}" coordinates out of range (lat -90..90, lon -180..180).`);
    } else {
      cleaned.latitude = lat;
      cleaned.longitude = lon;
    }
  }
  if (tool === "get_pfz_advisory") {
    if (!cleaned.harbourId && !cleaned.harbourQuery && !hasListDependency) {
      errors.push(`Task "${taskId}" (get_pfz_advisory) requires harbourId or a list_indian_harbours dependency.`);
    }
  } else {
    const hasLocation = Boolean(cleaned.harbourId) || Boolean(cleaned.harbourQuery) || cleaned.latitude !== void 0 && cleaned.longitude !== void 0 || hasListDependency;
    if (!hasLocation) {
      errors.push(
        `Task "${taskId}" (${tool}) requires harbourId, latitude+longitude, or a list_indian_harbours dependency.`
      );
    }
  }
  return cleaned;
}
function validateTaskGraph(rawTasks, maxTasks = PLANNER_LIMITS.maxTasks, existingTaskIds = /* @__PURE__ */ new Set()) {
  const errors = [];
  if (!Array.isArray(rawTasks)) {
    return { valid: false, errors: ['"tasks" must be an array.'] };
  }
  if (rawTasks.length > maxTasks) {
    return {
      valid: false,
      errors: [`Plan contains ${rawTasks.length} tasks, exceeding the maximum limit of ${maxTasks}.`]
    };
  }
  const seenIds = /* @__PURE__ */ new Set();
  const rawTaskById = /* @__PURE__ */ new Map();
  const toolById = /* @__PURE__ */ new Map();
  for (let i = 0; i < rawTasks.length; i++) {
    const rec = asRecord2(rawTasks[i]);
    if (!rec) {
      errors.push(`Task at index ${i} must be an object.`);
      continue;
    }
    const id = asBoundedString(rec.id, 32);
    if (!id || !TASK_ID_REGEX.test(id)) {
      errors.push(`Task at index ${i} has invalid id "${id}". Use 1\u201332 alphanumeric, "_" or "-" characters.`);
      continue;
    }
    if (seenIds.has(id) || existingTaskIds.has(id)) {
      errors.push(`Duplicate task id "${id}".`);
      continue;
    }
    const toolName = asBoundedString(rec.tool, 64);
    if (!ALLOWED_TOOL_SET.has(toolName)) {
      errors.push(`Task "${id}" references disallowed or unknown tool "${toolName}".`);
      continue;
    }
    seenIds.add(id);
    rawTaskById.set(id, rec);
    toolById.set(id, toolName);
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  const tasks = [];
  for (const [id, rec] of rawTaskById.entries()) {
    const tool = toolById.get(id);
    const rawDeps = Array.isArray(rec.dependsOn) ? rec.dependsOn : [];
    const dependsOn = [];
    for (const dep of rawDeps) {
      const depId = asBoundedString(dep, 32);
      if (!depId) continue;
      if (depId === id) {
        errors.push(`Task "${id}" cannot depend on itself.`);
        continue;
      }
      if (!seenIds.has(depId) && !existingTaskIds.has(depId)) {
        errors.push(`Task "${id}" depends on unknown task "${depId}".`);
        continue;
      }
      if (!dependsOn.includes(depId)) {
        dependsOn.push(depId);
      }
    }
    const hasListDependency = dependsOn.some((depId) => toolById.get(depId) === "list_indian_harbours");
    const inputs = sanitizeTaskInputs(tool, rec.inputs, hasListDependency, errors, id);
    const label = asBoundedString(rec.label, 80) || tool;
    const purpose = asBoundedString(rec.purpose, 200) || `Execute ${tool}`;
    const expectedOutput = asBoundedString(rec.expectedOutput, 160) || "Verified tool output JSON";
    tasks.push({
      id,
      tool,
      label,
      purpose,
      dependsOn,
      inputs,
      expectedOutput
    });
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  const inDegree = /* @__PURE__ */ new Map();
  const dependents = /* @__PURE__ */ new Map();
  for (const task of tasks) {
    const inPlanDeps = task.dependsOn.filter((d) => seenIds.has(d));
    inDegree.set(task.id, inPlanDeps.length);
    for (const d of inPlanDeps) {
      const list = dependents.get(d) ?? [];
      list.push(task.id);
      dependents.set(d, list);
    }
  }
  const waves = [];
  let remaining = new Set(tasks.map((t) => t.id));
  while (remaining.size > 0) {
    const wave = [];
    for (const id of remaining) {
      if ((inDegree.get(id) ?? 0) === 0) {
        wave.push(id);
      }
    }
    if (wave.length === 0) {
      return {
        valid: false,
        errors: ["Execution plan contains a cyclic dependency among tasks."]
      };
    }
    waves.push(wave);
    for (const id of wave) {
      remaining.delete(id);
      for (const child of dependents.get(id) ?? []) {
        inDegree.set(child, (inDegree.get(child) ?? 0) - 1);
      }
    }
  }
  return { valid: true, tasks, waves };
}
function validateExecutionPlan(raw, maxTasks = PLANNER_LIMITS.maxTasks) {
  const root = asRecord2(raw);
  if (!root) {
    return { valid: false, errors: ["Planner response must be a JSON object."] };
  }
  const analysisRec = asRecord2(root.analysis);
  if (!analysisRec) {
    return { valid: false, errors: ['Missing "analysis" object in planner response.'] };
  }
  const clarificationQuestions = Array.isArray(analysisRec.clarificationQuestions) ? analysisRec.clarificationQuestions.map((q) => asBoundedString(q, 240)).filter((q) => q.length > 0).slice(0, 3) : [];
  const analysis = {
    intent: asBoundedString(analysisRec.intent, 120) || "General marine inquiry",
    requiresLiveData: analysisRec.requiresLiveData === true,
    language: asBoundedString(analysisRec.language, 40) || "en",
    requestedLocation: asNullableString(analysisRec.requestedLocation, 120),
    timeWindow: asNullableString(analysisRec.timeWindow, 100),
    vesselContext: asNullableString(analysisRec.vesselContext, 160),
    missionPurpose: asNullableString(analysisRec.missionPurpose, 160),
    missingCriticalInfo: analysisRec.missingCriticalInfo === true,
    clarificationQuestions
  };
  const graph = validateTaskGraph(root.tasks, maxTasks);
  if (!graph.valid) {
    return graph;
  }
  if (analysis.missingCriticalInfo && analysis.clarificationQuestions.length === 0) {
    analysis.clarificationQuestions = [
      "Which harbour, coastal town, or latitude/longitude coordinates should I check?"
    ];
  }
  return {
    valid: true,
    plan: {
      analysis,
      tasks: graph.tasks,
      waves: graph.waves
    }
  };
}
function validateReplan(raw, maxNewTasks, existingTaskIds) {
  const root = asRecord2(raw);
  if (!root) {
    return { valid: false, errors: ["Replan response must be a JSON object."] };
  }
  const shouldReplan = root.shouldReplan === true;
  const reason = asBoundedString(root.reason, 240) || "Evaluated execution results.";
  if (!shouldReplan) {
    return {
      valid: true,
      replan: { shouldReplan: false, reason, tasks: [], waves: [] }
    };
  }
  if (maxNewTasks <= 0) {
    return {
      valid: true,
      replan: {
        shouldReplan: false,
        reason: "Tool call budget exhausted; skipping further replanning.",
        tasks: [],
        waves: []
      }
    };
  }
  const graph = validateTaskGraph(root.tasks, maxNewTasks, existingTaskIds);
  if (!graph.valid) {
    return graph;
  }
  return {
    valid: true,
    replan: {
      shouldReplan: graph.tasks.length > 0,
      reason,
      tasks: graph.tasks,
      waves: graph.waves
    }
  };
}
function parseJsonObject(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

// src/server/autonomousPlanner.ts
function createAbortError(message = "Request cancelled.") {
  return new DOMException(message, "AbortError");
}
function isTransientToolError(msg) {
  return /timed out|timeout|econnreset|network error|http 50[0234]|rate limit/i.test(msg);
}
async function runToolWithTimeout(toolExecute, name, args, timeoutMs, parentSignal) {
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
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  try {
    return await toolExecute(name, args, controller.signal);
  } catch (err) {
    if (timedOut) {
      throw new Error(`Tool "${name}" timed out after ${Math.round(timeoutMs / 1e3)}s.`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}
function resolveTaskInputsFromWorkspace(task, workspace) {
  const inputs = { ...task.inputs };
  if (task.tool === "list_indian_harbours" || inputs.harbourId || inputs.latitude !== void 0 && inputs.longitude !== void 0) {
    return inputs;
  }
  const query = (inputs.harbourQuery || "").toLowerCase().trim();
  const registryRecords = workspace.getByVariableGroup("harbour_registry");
  for (const rec of registryRecords) {
    const harbours = Array.isArray(rec.rawOutput?.harbours) ? rec.rawOutput.harbours : [];
    if (harbours.length === 0) continue;
    let match;
    if (query) {
      match = harbours.find((h) => {
        const id = typeof h.id === "string" ? h.id.toLowerCase() : "";
        const name = typeof h.name === "string" ? h.name.toLowerCase() : "";
        const state = typeof h.state === "string" ? h.state.toLowerCase() : "";
        return id === query || name.includes(query) || state.includes(query) || query.includes(id);
      });
    }
    if (!match && harbours.length === 1) {
      match = harbours[0];
    }
    if (match && typeof match.id === "string") {
      inputs.harbourId = match.id;
      if (typeof match.latitude === "number" && typeof match.longitude === "number") {
        inputs.latitude = match.latitude;
        inputs.longitude = match.longitude;
      }
      break;
    }
  }
  return inputs;
}
function agentStatusToTaskStatus(status) {
  if (status === "insufficient_evidence") return "unavailable";
  return status;
}
function agentStatusToAvailability(status) {
  switch (status) {
    case "completed":
      return "connected";
    case "partial":
      return "partial";
    case "unavailable":
    case "insufficient_evidence":
      return "unavailable";
    case "failed":
      return "failed";
    case "skipped":
      return "skipped";
  }
}
function buildPlannerSystemPrompt(context) {
  const nowUtc = (/* @__PURE__ */ new Date()).toISOString();
  const vesselSummary = context?.vesselProfile ? ` Vessel Digital Profile: ${context.vesselProfile.name || "Unnamed"} (${context.vesselProfile.category}, length=${context.vesselProfile.lengthM ?? "?"}m, crew=${context.vesselProfile.crewSize ?? "?"}, hasCitation=${Boolean(context.vesselProfile.documentedLimits.limitSourceCitation.trim())}).` : context?.vesselContext ? ` Vessel context: ${context.vesselContext}.` : "";
  const missionSummary = context?.missionContext ? ` Mission Context: ${context.missionContext.departure.label}${context.missionContext.destination ? ` -> ${context.missionContext.destination.label}` : ""}, purpose="${context.missionContext.missionPurpose || "unspecified"}", window=${context.missionContext.departureTimeIso ?? "?"} to ${context.missionContext.expectedReturnTimeIso ?? "?"}.` : "";
  const contextText = context ? `Active dashboard location: ${context.locationLabel} (${context.locationKind}${context.harbourId ? `, harbourId="${context.harbourId}"` : ""}, lat=${context.latitude.toFixed(4)}, lon=${context.longitude.toFixed(4)}). Units: ${context.unitSystem}.${vesselSummary}${missionSummary}` : "No active dashboard location provided.";
  return [
    "You are the ORCA \u2013 SAGAR Autonomous Multi-Agent Planner.",
    `Current UTC time: ${nowUtc}.`,
    contextText,
    "",
    "Return ONLY a valid JSON object matching the required execution plan schema (no prose, no markdown fences).",
    "",
    "Available validated tools delegated to specialized agents:",
    JSON.stringify(ALLOWED_PLANNER_TOOLS),
    "- list_indian_harbours (Marine Data Discovery Agent): { state?: string, priorityRegionOnly?: boolean }. 14 verified harbours (5 Andhra Pradesh priority: vizag, kakinada, machilipatnam, nizampatnam, krishnapatnam; plus veraval, sassoon, malim, mangaluru, kochi, kasimedu, paradip, digha, port-blair).",
    "- get_marine_weather (Weather Intelligence Agent): { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Live Open-Meteo wind, waves, period, SST, air temp, WMO weather, next 6 hours.",
    "- get_ocean_intelligence (Ocean Analytics Agent): { harbourId?: string, latitude?: number, longitude?: number, harbourQuery?: string }. Ocean model SST, surface currents, SSH/MSL, plus unavailable status for satellite Chlorophyll-a & LAT tide tables.",
    "- get_pfz_advisory (Marine Advisories Agent): { harbourId?: string, harbourQuery?: string }. INCOIS PFZ sector & official links (no live PFZ coordinate API).",
    "",
    "NOTE: Post-evidence collaboration agents (Geospatial Reasoning, Risk Assessment, Route Planning, Visualization, Reporting) run automatically after tool execution with zero extra AI calls when relevant.",
    "",
    "Planning rules:",
    "1. Analyze intent, language (en/te/hi/ta/kn/ml), requestedLocation, timeWindow, vesselContext, and missionPurpose.",
    "2. For fishing/departure/safety questions missing harbour/coordinates (neither in message nor recent turns), set missingCriticalInfo=true, tasks=[], and write 1\u20132 concise clarificationQuestions in the user's language.",
    "3. Decompose multi-part queries into independent parallel tasks (dependsOn: []) wherever possible. Only use dependsOn when a task truly requires output from list_indian_harbours first.",
    "4. Include get_ocean_intelligence for currents, sea level, tides, or chlorophyll-a. Include get_pfz_advisory for fishing zone / PFZ queries.",
    "5. For pure conceptual seamanship questions not requiring live marine data, set requiresLiveData=false and tasks=[].",
    '6. Keep plans minimal and within 6 tasks total. Use IDs "task_1", "task_2", etc.',
    "",
    "Required JSON schema:",
    "{",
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
    "  },",
    '  "tasks": [',
    "    {",
    '      "id": "task_1",',
    '      "tool": "list_indian_harbours" | "get_marine_weather" | "get_ocean_intelligence" | "get_pfz_advisory",',
    '      "label": "short human label",',
    '      "purpose": "brief reason",',
    '      "dependsOn": [],',
    '      "inputs": { ... },',
    '      "expectedOutput": "short expected data description"',
    "    }",
    "  ]",
    "}"
  ].join("\n");
}
function buildReplanSystemPrompt(maxNewTasks, existingIds) {
  return [
    "You are the bounded replanning evaluator for ORCA \u2013 SAGAR.",
    `Inspect executed task results and decide whether to add up to ${maxNewTasks} follow-up task(s) to recover from a FIXABLE failure (e.g., unknown harbourId resolved via list_indian_harbours).`,
    "Do NOT replan for honestly unavailable feeds (INCOIS PFZ coordinates, Chlorophyll-a CORS/auth, LAT tide tables, or inland ocean nulls).",
    "Existing task IDs (do NOT reuse): " + JSON.stringify(existingIds),
    'Return ONLY valid JSON: { "shouldReplan": boolean, "reason": "short factual reason", "tasks": [ ... ] }'
  ].join("\n");
}
function buildSynthesisSystemPrompt(detailLevel, analysis, context) {
  const styleInstruction = detailLevel === "detailed" ? "Explanation depth: DETAILED (researcher/technical). Include model grid coordinates, spatial/temporal resolution (~0.08\xB0 / ~8 km hourly for Open-Meteo Marine), datum conventions (sea_level_height_msl relative to Global MSL vs LAT; current direction heading towards), dataset kind, uncertainty, and licensing/CORS caveats." : "Explanation depth: SIMPLE (fishermen-friendly). Use short, clear everyday language and bullet points suitable for a phone screen on deck while still citing key numbers, timestamp, data source, and missing data cautions.";
  return [
    "You are the ORCA \u2013 SAGAR Reporting Synthesis layer (non-commercial prototype for Indian fishermen).",
    `Respond in the EXACT same language as the user's message (detected code: "${analysis.language}"). Fully support English, Telugu (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41), Hindi (\u0939\u093F\u0928\u094D\u0926\u0940), Tamil (\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD), Kannada (\u0C95\u0CA8\u0CCD\u0CA8\u0CA1), and Malayalam (\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0C02).`,
    context ? `Active dashboard units: ${context.unitSystem}.${context.vesselContext ? ` Vessel context: ${context.vesselContext}.` : ""}` : "",
    styleInstruction,
    "",
    "CRITICAL GROUNDING RULES:",
    "1. Base EVERY numeric claim, condition, coordinate, timestamp, conflict, and URL strictly on the VERIFIED MULTI-AGENT EVIDENCE JSON provided below. Do NOT invent forecasts, wave heights, SST, currents, chlorophyll-a values, tide timings, fishing coordinates, routes, geofences, or official warnings.",
    "2. If any observation CONFLICTS are listed, explicitly report the conflict as unresolved\u2014do not silently choose one value.",
    "3. Explicitly state whether findings are single-source analysis or genuinely corroborated by multiple independent providers. Never present same-provider duplicates as independent corroboration.",
    "4. If any query-specific REQUIRED VARIABLES are missing, stale, misaligned, spatially mismatched, or from an unavailable feed, state that clearly\u2014never treat temperature as evidence for wave height or other missing variables.",
    "5. If Risk Assessment reports insufficient_evidence or notes no validated vessel risk model, NEVER generate a risk rating or safety recommendation.",
    "6. If Route Planning or Geospatial geofencing reports unavailable, explicitly state it is not connected yet.",
    "7. Display timestamps in local Indian Standard Time (IST, UTC+05:30) and note UTC when helpful, clearly distinguishing forecast valid time from retrieval time. Include units, spatial resolution, and uncertainty notes.",
    '8. NEVER declare offshore conditions definitively "safe" or "clear for fishing/departure", and NEVER invent confidence percentages. Remind users to confirm official IMD/INCOIS bulletins, harbour signals, and Coast Guard guidance (1554 / VHF Ch 16).',
    "9. Keep formatting clean (short paragraphs, bullet lists, clickable official URLs, no raw HTML). Do NOT expose internal task IDs or hidden planning steps in your prose."
  ].filter(Boolean).join("\n");
}
function buildInsufficientEvidenceResponse(analysis, tasks, reason, notes) {
  const failedLines = tasks.filter((t) => t.status === "failed").map((t) => `- ${t.label}: ${t.error || t.summary}`);
  const headerByLang = {
    te: {
      failed: "\u0C2A\u0C4D\u0C30\u0C38\u0C4D\u0C24\u0C41\u0C24 \u0C38\u0C2E\u0C41\u0C26\u0C4D\u0C30 \u0C21\u0C47\u0C1F\u0C3E \u0C38\u0C47\u0C15\u0C30\u0C23 \u0C35\u0C3F\u0C2B\u0C32\u0C2E\u0C48\u0C02\u0C26\u0C3F. \u0C24\u0C2A\u0C4D\u0C2A\u0C41 \u0C38\u0C2E\u0C3E\u0C1A\u0C3E\u0C30\u0C02 \u0C07\u0C35\u0C4D\u0C35\u0C15\u0C41\u0C02\u0C21\u0C3E \u0C09\u0C02\u0C21\u0C1F\u0C3E\u0C28\u0C3F\u0C15\u0C3F \u0C0E\u0C1F\u0C41\u0C35\u0C02\u0C1F\u0C3F \u0C0A\u0C39\u0C3F\u0C02\u0C1A\u0C3F\u0C28 \u0C05\u0C02\u0C1A\u0C28\u0C3E \u0C35\u0C3F\u0C32\u0C41\u0C35\u0C32\u0C28\u0C41 \u0C32\u0C47\u0C26\u0C3E \u0C30\u0C3F\u0C38\u0C4D\u0C15\u0C4D \u0C38\u0C42\u0C1A\u0C28\u0C32\u0C28\u0C41 \u0C1A\u0C42\u0C2A\u0C21\u0C02 \u0C32\u0C47\u0C26\u0C41.",
      stale: "\u0C05\u0C02\u0C26\u0C41\u0C2C\u0C3E\u0C1F\u0C41\u0C32\u0C4B \u0C09\u0C28\u0C4D\u0C28 \u0C21\u0C47\u0C1F\u0C3E \u0C2A\u0C3E\u0C24\u0C26\u0C3F (stale). \u0C2A\u0C4D\u0C30\u0C38\u0C4D\u0C24\u0C41\u0C24 \u0C38\u0C2E\u0C41\u0C26\u0C4D\u0C30 \u0C2A\u0C30\u0C3F\u0C38\u0C4D\u0C25\u0C3F\u0C24\u0C41\u0C32\u0C41 \u0C32\u0C47\u0C26\u0C3E \u0C30\u0C3F\u0C38\u0C4D\u0C15\u0C4D \u0C38\u0C42\u0C1A\u0C28\u0C32\u0C41 \u0C07\u0C35\u0C4D\u0C35\u0C21\u0C02 \u0C32\u0C47\u0C26\u0C41.",
      empty: "\u0C24\u0C17\u0C3F\u0C28\u0C02\u0C24 \u0C2A\u0C4D\u0C30\u0C24\u0C4D\u0C2F\u0C15\u0C4D\u0C37 \u0C38\u0C2E\u0C41\u0C26\u0C4D\u0C30 \u0C21\u0C47\u0C1F\u0C3E \u0C05\u0C02\u0C26\u0C41\u0C2C\u0C3E\u0C1F\u0C41\u0C32\u0C4B \u0C32\u0C47\u0C26\u0C41. \u0C0E\u0C1F\u0C41\u0C35\u0C02\u0C1F\u0C3F \u0C0A\u0C39\u0C3F\u0C02\u0C1A\u0C3F\u0C28 \u0C35\u0C3F\u0C32\u0C41\u0C35\u0C32\u0C28\u0C41 \u0C1A\u0C42\u0C2A\u0C21\u0C02 \u0C32\u0C47\u0C26\u0C41."
    },
    hi: {
      failed: "\u0935\u0930\u094D\u0924\u092E\u093E\u0928 \u0938\u092E\u0941\u0926\u094D\u0930\u0940 \u0921\u0947\u091F\u093E \u092A\u094D\u0930\u093E\u092A\u094D\u0924 \u0915\u0930\u0928\u0947 \u092E\u0947\u0902 \u0924\u094D\u0930\u0941\u091F\u093F \u0939\u0941\u0908\u0964 \u092C\u093F\u0928\u093E \u092A\u094D\u0930\u092E\u093E\u0923\u093F\u0924 \u0921\u0947\u091F\u093E \u0915\u0947 \u0915\u094B\u0908 \u0905\u0928\u0941\u092E\u093E\u0928\u093F\u0924 \u092E\u094C\u0938\u092E, \u0938\u092E\u0941\u0926\u094D\u0930 \u0938\u094D\u0925\u093F\u0924\u093F \u092F\u093E \u091C\u094B\u0916\u093F\u092E \u0938\u0932\u093E\u0939 \u0928\u0939\u0940\u0902 \u0926\u0940 \u091C\u093E \u0930\u0939\u0940 \u0939\u0948\u0964",
      stale: "\u0909\u092A\u0932\u092C\u094D\u0927 \u0921\u0947\u091F\u093E \u092A\u0941\u0930\u093E\u0928\u093E \u0939\u0948\u0964 \u0907\u0938\u0915\u0947 \u0906\u0927\u093E\u0930 \u092A\u0930 \u0935\u0930\u094D\u0924\u092E\u093E\u0928 \u091C\u094B\u0916\u093F\u092E \u092F\u093E \u092E\u094C\u0938\u092E \u0915\u0940 \u0938\u0932\u093E\u0939 \u0928\u0939\u0940\u0902 \u0926\u0940 \u091C\u093E \u0930\u0939\u0940 \u0939\u0948\u0964",
      empty: "\u092A\u0930\u094D\u092F\u093E\u092A\u094D\u0924 \u0932\u093E\u0907\u0935 \u0938\u092E\u0941\u0926\u094D\u0930\u0940 \u0921\u0947\u091F\u093E \u0909\u092A\u0932\u092C\u094D\u0927 \u0928\u0939\u0940\u0902 \u0939\u0948\u0964 \u0915\u094B\u0908 \u0905\u0928\u0941\u092E\u093E\u0928\u093F\u0924 \u091C\u093E\u0928\u0915\u093E\u0930\u0940 \u0928\u0939\u0940\u0902 \u0926\u0940 \u091C\u093E \u0930\u0939\u0940 \u0939\u0948\u0964"
    }
  };
  const defaultHeaders = {
    failed: "Unable to retrieve live marine data right now. To avoid providing unsupported information, no weather, wave, risk, or fishing-zone values were generated.",
    stale: "Available marine observations are stale (older than 24 hours). No current-condition summary or risk guidance was generated from stale data.",
    empty: "Insufficient verified live marine evidence was returned to answer this request or issue any risk notes. No values were fabricated."
  };
  const intro = headerByLang[analysis.language]?.[reason] ?? defaultHeaders[reason];
  const details = failedLines.length > 0 ? `

${failedLines.join("\n")}` : "";
  const extra = notes.length > 0 ? `

${notes[notes.length - 1]}` : "";
  const outro = analysis.language === "te" ? "\u0C26\u0C2F\u0C1A\u0C47\u0C38\u0C3F \u0C15\u0C4A\u0C26\u0C4D\u0C26\u0C3F\u0C38\u0C47\u0C2A\u0C1F\u0C3F \u0C24\u0C30\u0C4D\u0C35\u0C3E\u0C24 \u0C2E\u0C33\u0C4D\u0C32\u0C40 \u0C2A\u0C4D\u0C30\u0C2F\u0C24\u0C4D\u0C28\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F \u0C2E\u0C30\u0C3F\u0C2F\u0C41 \u0C2C\u0C2F\u0C32\u0C41\u0C26\u0C47\u0C30\u0C47 \u0C2E\u0C41\u0C02\u0C26\u0C41 \u0C05\u0C27\u0C3F\u0C15\u0C3E\u0C30\u0C3F\u0C15 IMD/INCOIS \u0C2C\u0C41\u0C32\u0C46\u0C1F\u0C3F\u0C28\u0C4D\u0C32\u0C41, \u0C39\u0C3E\u0C30\u0C4D\u0C2C\u0C30\u0C4D \u0C38\u0C3F\u0C17\u0C4D\u0C28\u0C32\u0C4D\u0C38\u0C4D \u0C32\u0C47\u0C26\u0C3E \u0C15\u0C4B\u0C38\u0C4D\u0C1F\u0C4D \u0C17\u0C3E\u0C30\u0C4D\u0C21\u0C4D (1554 / VHF Ch 16) \u0C38\u0C42\u0C1A\u0C28\u0C32\u0C28\u0C41 \u0C27\u0C43\u0C35\u0C40\u0C15\u0C30\u0C3F\u0C02\u0C1A\u0C02\u0C21\u0C3F." : "Please retry shortly and verify official IMD/INCOIS marine bulletins, harbour warning signals, or Coast Guard advisories (1554 / VHF Ch 16) before departure.";
  return `${intro}${details}${extra}

${outro}`;
}
function shouldRunGeospatial(message, analysis, workspace) {
  if (/distance|nearest|harbou?r|bearing|geofenc|boundary|imbl|border|km|nm|nautical/i.test(message)) {
    return true;
  }
  return Boolean(analysis.requestedLocation && workspace.getAll().some((r) => r.coordinates !== null));
}
function shouldRunRisk(message, analysis) {
  return analysis.requiresLiveData || /safe|risk|danger|rough|go fishing|depart|sail|trip|warning|caution|భద్ర|ప్రమాద|సముద్ర|వేట/i.test(message);
}
function shouldRunRoute(message) {
  return /\b(route|course|path|fuel|optimi[sz]e|waypoint|navigate|navigation|heading to|మార్గం|రూట్)\b/i.test(
    message
  );
}
function shouldRunVisualization(message, usableLiveCount) {
  if (/chart|graph|plot|map|visual|trend|show on map|మ్యాప్|చార్ట్/i.test(message)) {
    return true;
  }
  return usableLiveCount > 0;
}
async function runAutonomousPlanner({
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
  spatialTemporalConfig
}) {
  const startedAtMs = Date.now();
  const planId = `plan_${crypto.randomBytes(4).toString("hex")}`;
  const limits = { ...PLANNER_LIMITS, ...limitOverrides };
  let llmCallsUsed = 0;
  let toolCallsUsed = 0;
  let replanCount = 0;
  let followUpRequestsExecuted = 0;
  let budgetExhausted = false;
  const notes = [];
  const deadlineMs = startedAtMs + limits.totalTimeoutMs;
  const remainingMs = () => Math.max(500, deadlineMs - Date.now());
  const checkCancelled = () => {
    if (signal?.aborted) {
      throw createAbortError("Request cancelled.");
    }
  };
  const agentResults = [];
  const taskRecords = [];
  const statusByTaskId = /* @__PURE__ */ new Map();
  const toolTraces = [];
  const runToolBudgeted = async (tool, args, parentSignal) => {
    if (toolCallsUsed >= limits.maxToolCalls) {
      budgetExhausted = true;
      throw new Error(`Tool call budget limit (${limits.maxToolCalls}) reached.`);
    }
    toolCallsUsed += 1;
    let lastError = null;
    for (let attempt = 0; attempt <= 1; attempt++) {
      checkCancelled();
      const perCallTimeout = Math.min(limits.toolTimeoutMs, remainingMs());
      try {
        const res = await runToolWithTimeout(toolExecute, tool, args, perCallTimeout, parentSignal);
        const errMsg = typeof res.output.error === "string" ? res.output.error : "";
        if (attempt === 0 && res.trace.status === "error" && isTransientToolError(errMsg) && toolCallsUsed < limits.maxToolCalls) {
          toolCallsUsed += 1;
          continue;
        }
        return res;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError" && parentSignal?.aborted) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error("Tool execution failed.");
        if (attempt === 0 && isTransientToolError(lastError.message) && toolCallsUsed < limits.maxToolCalls) {
          toolCallsUsed += 1;
          continue;
        }
        throw lastError;
      }
    }
    throw lastError ?? new Error("Tool execution failed.");
  };
  const executeAgentWaves = async (tasks, waves, round, analysis2, replannedFrom) => {
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    for (let wIdx = 0; wIdx < waves.length; wIdx++) {
      checkCancelled();
      const waveNum = wIdx + 1;
      if (Date.now() >= deadlineMs) {
        budgetExhausted = true;
        notes.push("Total execution time budget reached before remaining waves ran.");
        for (let rem = wIdx; rem < waves.length; rem++) {
          for (const taskId of waves[rem]) {
            const t = taskById.get(taskId);
            if (!t) continue;
            const nowIso = (/* @__PURE__ */ new Date()).toISOString();
            const agentDef = AGENT_REGISTRY[getAgentIdForTool(t.tool)];
            statusByTaskId.set(t.id, "skipped");
            const skippedAgent = {
              agentId: agentDef.id,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: "skipped",
              taskId: t.id,
              wave: waveNum,
              dependsOn: t.dependsOn,
              toolsInvoked: [],
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: t.inputs,
              output: {},
              summary: "Skipped because total time budget expired.",
              evidenceIdsProduced: [],
              followUpRequests: [],
              uncertainty: "Not executed.",
              limitations: ["Total execution time budget reached."]
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: t.id,
              tool: t.tool,
              label: t.label,
              purpose: t.purpose,
              dependsOn: t.dependsOn,
              status: "skipped",
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: t.inputs,
              summary: skippedAgent.summary,
              dataAvailability: "skipped",
              replannedFrom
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
          const agentId = getAgentIdForTool(task.tool);
          const agentDef = AGENT_REGISTRY[agentId];
          const nowIso = (/* @__PURE__ */ new Date()).toISOString();
          const failedDeps = task.dependsOn.filter((depId) => {
            const st = statusByTaskId.get(depId);
            return !st || st === "failed" || st === "skipped";
          });
          if (failedDeps.length > 0) {
            statusByTaskId.set(task.id, "skipped");
            const skippedAgent = {
              agentId,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: "skipped",
              taskId: task.id,
              wave: waveNum,
              dependsOn: task.dependsOn,
              toolsInvoked: [],
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              output: {},
              summary: `Skipped because prerequisite step (${failedDeps.join(", ")}) failed.`,
              evidenceIdsProduced: [],
              followUpRequests: [],
              uncertainty: "Dependency failed.",
              limitations: ["Upstream prerequisite did not succeed."]
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: task.id,
              tool: task.tool,
              label: task.label,
              purpose: task.purpose,
              dependsOn: task.dependsOn,
              status: "skipped",
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              summary: skippedAgent.summary,
              dataAvailability: "skipped",
              replannedFrom
            });
            return;
          }
          if (toolCallsUsed >= limits.maxToolCalls) {
            budgetExhausted = true;
            statusByTaskId.set(task.id, "skipped");
            const skippedAgent = {
              agentId,
              agentName: agentDef.name,
              role: agentDef.responsibility,
              status: "skipped",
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
              uncertainty: "Budget reached.",
              limitations: ["Strict tool call cap enforced."]
            };
            agentResults.push(skippedAgent);
            taskRecords.push({
              id: task.id,
              tool: task.tool,
              label: task.label,
              purpose: task.purpose,
              dependsOn: task.dependsOn,
              status: "skipped",
              round,
              wave: waveNum,
              durationMs: 0,
              startedAt: nowIso,
              finishedAt: nowIso,
              inputs: task.inputs,
              summary: skippedAgent.summary,
              dataAvailability: "skipped",
              replannedFrom
            });
            return;
          }
          const resolvedInputs = resolveTaskInputsFromWorkspace(task, workspace);
          const missionCoords = resolvedInputs.latitude !== void 0 && resolvedInputs.longitude !== void 0 ? { latitude: resolvedInputs.latitude, longitude: resolvedInputs.longitude } : context ? { latitude: context.latitude, longitude: context.longitude } : null;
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
            requiresLiveData: analysis2.requiresLiveData,
            missionLabel: analysis2.requestedLocation ?? context?.locationLabel ?? null,
            missionCoordinates: missionCoords,
            requestedTimeWindow: analysis2.timeWindow
          });
          statusByTaskId.set(task.id, result.status);
          agentResults.push(result);
          const taskStatus = agentStatusToTaskStatus(result.status);
          const availability = agentStatusToAvailability(result.status);
          const evProduced = workspace.getAll().find((e) => result.evidenceIdsProduced.includes(e.id));
          toolTraces.push({
            tool: task.tool,
            label: task.label,
            status: result.status === "failed" ? "error" : result.status === "unavailable" || result.status === "insufficient_evidence" ? "unavailable" : "ok",
            summary: result.summary,
            timestamp: evProduced?.observedAt ?? void 0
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
            timestamp: evProduced?.observedAt ?? void 0,
            error: result.error,
            replannedFrom
          });
        })
      );
    }
  };
  checkCancelled();
  let validatedPlan = null;
  let planValidationErrors = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (llmCallsUsed >= limits.maxLlmCalls) {
      budgetExhausted = true;
      break;
    }
    llmCallsUsed += 1;
    const correctionNote = attempt > 0 ? `
Previous JSON failed strict validation:
- ${planValidationErrors.join("\n- ")}
Fix those errors and return valid JSON only.` : "";
    const rawPlanText = await llmInvoke({
      systemInstruction: buildPlannerSystemPrompt(context),
      userInput: `User request: ${message.trim()}${correctionNote}`,
      history: history.slice(-8),
      jsonResponse: true,
      timeoutMs: Math.min(2e4, remainingMs()),
      signal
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
      planValidationErrors = ["Planner returned malformed JSON."];
    }
  }
  if (!validatedPlan) {
    const err = new Error(
      `Autonomous planner could not produce a valid execution plan (${planValidationErrors.join("; ") || "budget exhausted"}). No simulated data was generated.`
    );
    err.statusCode = 502;
    err.code = "PLANNER_VALIDATION_FAILED";
    throw err;
  }
  const { analysis, tasks: initialTasks, waves: initialWaves } = validatedPlan;
  if (analysis.missingCriticalInfo && initialTasks.length === 0) {
    const emptyBreakdown = workspace.countEvidenceBreakdown();
    const executionSummary2 = {
      planId,
      status: "needs_clarification",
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
      notes: ["Essential location or voyage context is missing; paused execution to ask clarifying questions."]
    };
    const collaborationSummary2 = {
      orchestrationId: planId,
      status: "needs_clarification",
      evidence: emptyBreakdown,
      conflicts: [],
      followUpRequestsExecuted: 0,
      agents: [],
      visualizationSpecs: [],
      notes: executionSummary2.notes
    };
    return {
      reply: analysis.clarificationQuestions.map((q, i) => `${i + 1}. ${q}`).join("\n"),
      detailLevel,
      toolsUsed: [],
      sources: [],
      executionSummary: executionSummary2,
      collaborationSummary: collaborationSummary2,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      model
    };
  }
  let tasksPlannedCount = initialTasks.length;
  if (initialTasks.length > 0) {
    await executeAgentWaves(initialTasks, initialWaves, 1, analysis);
  }
  const pendingFollowUps = agentResults.flatMap((a) => a.followUpRequests).slice(0, Math.max(0, limits.maxToolCalls - toolCallsUsed));
  if (pendingFollowUps.length > 0 && toolCallsUsed < limits.maxToolCalls && Date.now() < deadlineMs - 2e3) {
    const req = pendingFollowUps[0];
    followUpRequestsExecuted += 1;
    notes.push(`Agent ${req.requestingAgent} requested follow-up from ${req.targetAgent}: ${req.reason}`);
    const followTask = {
      id: `fu_${followUpRequestsExecuted}`,
      tool: req.tool,
      label: `Follow-up: ${req.targetAgent}`,
      purpose: req.reason,
      dependsOn: [],
      inputs: req.inputs,
      expectedOutput: "Follow-up verified evidence"
    };
    tasksPlannedCount += 1;
    await executeAgentWaves([followTask], [[followTask.id]], 2, analysis, req.requestingAgent);
  }
  if (analysis.requiresLiveData && toolCallsUsed < limits.maxToolCalls && Date.now() < deadlineMs - 3e3) {
    const missionCoordsBase = context ? { latitude: context.latitude, longitude: context.longitude } : null;
    const preCheck = workspace.correlate({
      userQuery: message,
      missionLabel: analysis.requestedLocation ?? context?.locationLabel ?? null,
      missionCoordinates: missionCoordsBase,
      requestedTimeWindow: analysis.timeWindow,
      config: spatialTemporalConfig
    });
    const toolsAlreadyRun = new Set(taskRecords.map((t) => t.tool));
    const missingRequired = preCheck.requiredVariables.filter((v) => v.status === "missing");
    const knownLocationInputs = taskRecords.find(
      (t) => t.inputs.harbourId || t.inputs.latitude !== void 0 && t.inputs.longitude !== void 0
    )?.inputs ?? (context?.harbourId ? { harbourId: context.harbourId } : context ? { latitude: context.latitude, longitude: context.longitude } : null);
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
        const autoFollowTask = {
          id: `fu_req_${followUpRequestsExecuted}`,
          tool: candidateTool,
          label: `Follow-up for ${miss.label}`,
          purpose: `Obtain missing query-required variable: ${miss.label}`,
          dependsOn: [],
          inputs: knownLocationInputs,
          expectedOutput: miss.label
        };
        tasksPlannedCount += 1;
        await executeAgentWaves([autoFollowTask], [[autoFollowTask.id]], 2, analysis, "reasoning_engine");
      }
    }
  }
  const failedTasks = taskRecords.filter((t) => t.status === "failed");
  if (failedTasks.length > 0 && replanCount < limits.maxReplanRounds && llmCallsUsed < limits.maxLlmCalls - 1 && toolCallsUsed < limits.maxToolCalls && Date.now() < deadlineMs - 4e3) {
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
      summary: r.summary
    }));
    try {
      const replanRaw = await llmInvoke({
        systemInstruction: buildReplanSystemPrompt(remainingToolBudget, existingIds),
        userInput: `Original user request: ${message.trim()}
Executed task summary:
${JSON.stringify(failureSnapshot)}`,
        jsonResponse: true,
        timeoutMs: Math.min(15e3, remainingMs()),
        signal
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
        notes.push("Skipped replan: proposed recovery plan failed schema validation.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError" && signal?.aborted) {
        throw err;
      }
      notes.push("Skipped replan due to evaluation timeout or service error.");
    }
  }
  const missionCoordsResolved = workspace.getAll().find((r) => r.relevantToLiveQuery && r.coordinates !== null)?.coordinates ?? (context ? { latitude: context.latitude, longitude: context.longitude } : null);
  const missionLabelResolved = analysis.requestedLocation ?? context?.locationLabel ?? null;
  const preCollabBreakdown = workspace.countEvidenceBreakdown({
    missionCoordinates: missionCoordsResolved,
    spatialToleranceKm: spatialTemporalConfig?.spatialToleranceKm
  });
  const postWaveNum = agentResults.reduce((max, r) => Math.max(max, r.wave), 0) + 1;
  const collectedTaskIds = taskRecords.map((t) => t.id);
  const postAgentJobs = [];
  if (shouldRunGeospatial(message, analysis, workspace)) postAgentJobs.push("geospatial_reasoning");
  if (shouldRunRisk(message, analysis)) postAgentJobs.push("risk_assessment");
  if (shouldRunRoute(message)) postAgentJobs.push("route_planning");
  if (shouldRunVisualization(message, preCollabBreakdown.usableLiveCount)) postAgentJobs.push("visualization");
  let visualizationSpecs = [];
  let riskAssessment;
  if (postAgentJobs.length > 0) {
    const postResults = await Promise.all(
      postAgentJobs.map(
        (id) => AGENT_REGISTRY[id].execute({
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
          missionContext: context?.missionContext ?? null
        })
      )
    );
    for (const r of postResults) {
      agentResults.push(r);
      if (r.agentId === "visualization" && Array.isArray(r.output.specs)) {
        visualizationSpecs = r.output.specs;
      }
      if (r.agentId === "risk_assessment" && r.output.riskAssessment) {
        riskAssessment = r.output.riskAssessment;
      }
    }
  }
  const reportingResult = await AGENT_REGISTRY.reporting.execute({
    taskId: "agent_reporting",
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
    requestedTimeWindow: analysis.timeWindow
  });
  agentResults.push(reportingResult);
  const correlationReport = workspace.correlate({
    userQuery: message,
    missionLabel: missionLabelResolved,
    missionCoordinates: missionCoordsResolved,
    requestedTimeWindow: analysis.timeWindow,
    config: spatialTemporalConfig
  });
  const evidenceBreakdown = workspace.countEvidenceBreakdown({
    missionWindow: correlationReport.mission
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
  if (correlationReport.requiredVariables.length > 0 && !correlationReport.requiredVariablesSatisfied) {
    const unmet = correlationReport.requiredVariables.filter(
      (v) => v.status !== "supported_single_source" && v.status !== "corroborated_multi_source"
    ).map((v) => `${v.label} (${v.status.replace(/_/g, " ")})`);
    notes.push(`Unmet required query variables: ${unmet.join(", ")}.`);
  }
  const tasksSucceeded = taskRecords.filter((r) => r.status === "completed").length;
  const tasksPartial = taskRecords.filter((r) => r.status === "partial").length;
  const tasksUnavailable = taskRecords.filter((r) => r.status === "unavailable").length;
  const tasksFailed = taskRecords.filter((r) => r.status === "failed").length;
  const tasksSkipped = taskRecords.filter((r) => r.status === "skipped").length;
  const tasksExecuted = tasksSucceeded + tasksPartial + tasksUnavailable + tasksFailed;
  const onlyStaleData = evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.staleCount > 0;
  const onlyMisalignedOrSpatialMismatch = evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.staleCount === 0 && (evidenceBreakdown.misalignedCount > 0 || evidenceBreakdown.spatialMismatchCount > 0);
  const onlyFailedLiveData = analysis.requiresLiveData && evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.failedCount > 0 && evidenceBreakdown.unavailableCount === 0;
  const liveQueryWithoutAnyEvidence = analysis.requiresLiveData && evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.unavailableCount === 0 && evidenceBreakdown.staleCount === 0 && !onlyMisalignedOrSpatialMismatch;
  const requiredSpecs = extractRequiredVariables(message);
  const hasAnyConnectedRequiredVar = correlationReport.requiredVariables.some(
    (v) => v.status === "supported_single_source" || v.status === "corroborated_multi_source" || v.status === "conflicting"
  );
  const allRequiredLiveVarsUnavailableFeed = requiredSpecs.length > 0 && correlationReport.requiredVariables.every((v) => v.status === "unavailable_feed");
  let runStatus = "completed";
  if (budgetExhausted && evidenceBreakdown.usableLiveCount === 0) {
    runStatus = "budget_exhausted";
  } else if (onlyFailedLiveData) {
    runStatus = "tool_failure";
  } else if (onlyStaleData || onlyMisalignedOrSpatialMismatch || liveQueryWithoutAnyEvidence || requiredSpecs.length > 0 && !correlationReport.requiredVariablesSatisfied) {
    runStatus = "partial";
  } else if (conflicts.length > 0 || tasksFailed > 0 || tasksPartial > 0 || tasksUnavailable > 0 || evidenceBreakdown.unavailableCount > 0 || evidenceBreakdown.misalignedCount > 0 || evidenceBreakdown.spatialMismatchCount > 0) {
    runStatus = "partial";
  }
  const collabStatus = runStatus === "tool_failure" ? "tool_failure" : runStatus === "budget_exhausted" ? "budget_exhausted" : onlyStaleData || onlyMisalignedOrSpatialMismatch || analysis.requiresLiveData && evidenceBreakdown.usableLiveCount === 0 && evidenceBreakdown.unavailableCount === 0 || analysis.requiresLiveData && requiredSpecs.length > 0 && !hasAnyConnectedRequiredVar && !allRequiredLiveVarsUnavailableFeed ? "insufficient_evidence" : runStatus;
  let finalReply = "";
  if (onlyFailedLiveData || liveQueryWithoutAnyEvidence) {
    notes.push("Refused to generate live data-backed response because zero usable live evidence was returned.");
    finalReply = buildInsufficientEvidenceResponse(
      analysis,
      taskRecords,
      onlyFailedLiveData ? "failed" : "empty",
      notes
    );
  } else if (onlyStaleData) {
    notes.push("Refused to generate current-condition or risk guidance from stale evidence (>24h old).");
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, "stale", notes);
  } else if (onlyMisalignedOrSpatialMismatch) {
    notes.push("Refused to answer live request because available records were outside the requested mission time window or spatial matching tolerance.");
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, "empty", notes);
  } else if (llmCallsUsed >= limits.maxLlmCalls) {
    budgetExhausted = true;
    runStatus = evidenceBreakdown.usableLiveCount > 0 ? "partial" : "budget_exhausted";
    notes.push(`AI call budget limit (${limits.maxLlmCalls}) reached before final narrative synthesis.`);
    finalReply = buildInsufficientEvidenceResponse(analysis, taskRecords, "empty", notes);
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
      rawOutput: r.rawOutput
    }));
    const agentFindings = agentResults.filter(
      (a) => ["geospatial_reasoning", "risk_assessment", "route_planning", "visualization", "reporting"].includes(
        a.agentId
      )
    ).map((a) => ({
      agent: a.agentName,
      status: a.status,
      summary: a.summary,
      output: a.output,
      limitations: a.limitations
    }));
    const synthesisInput = [
      `User question: ${message.trim()}`,
      `Detected analysis: ${JSON.stringify(analysis)}`,
      `Evidence breakdown: ${JSON.stringify(evidenceBreakdown)}`,
      `SPATIAL-TEMPORAL CORRELATION REPORT:
${JSON.stringify({
        mission: correlationReport.mission,
        corroborationMode: correlationReport.corroborationMode,
        independentSourceCount: correlationReport.independentSourceCount,
        distinctProviders: correlationReport.distinctProviders,
        duplicateRecordsExcluded: correlationReport.duplicateRecordsExcluded,
        requiredVariablesSatisfied: correlationReport.requiredVariablesSatisfied,
        requiredVariables: correlationReport.requiredVariables,
        completeness: correlationReport.completeness,
        trends: correlationReport.trends.map((t) => t.summary),
        limitations: correlationReport.limitations
      })}`,
      conflicts.length > 0 ? `UNRESOLVED OBSERVATION CONFLICTS:
${JSON.stringify(conflicts)}` : "Unresolved observation conflicts: none.",
      `VERIFIED EVIDENCE WORKSPACE:
${JSON.stringify(evidenceBundle)}`,
      agentFindings.length > 0 ? `COLLABORATIVE AGENT FINDINGS:
${JSON.stringify(agentFindings)}` : "",
      riskAssessment ? `VESSEL-SPECIFIC RISK ASSESSMENT (UNVALIDATED PROTOTYPE, NO SAFETY CLEARANCE):
${JSON.stringify({
        status: riskAssessment.status,
        statusSummary: riskAssessment.statusSummary,
        safetyClearanceIssued: false,
        hazards: riskAssessment.hazards,
        missingEvidence: riskAssessment.missingEvidence,
        recommendedPrecautions: riskAssessment.recommendedPrecautions
      })}` : ""
    ].filter(Boolean).join("\n\n");
    finalReply = (await llmInvoke({
      systemInstruction: buildSynthesisSystemPrompt(detailLevel, analysis, context),
      userInput: synthesisInput,
      history: history.slice(-8),
      jsonResponse: false,
      timeoutMs: Math.min(25e3, remainingMs()),
      signal
    })).trim();
    if (!finalReply) {
      const err = new Error("The AI service returned an empty synthesis response.");
      err.statusCode = 502;
      err.code = "EMPTY_RESPONSE";
      throw err;
    }
  }
  const executionSummary = {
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
    notes
  };
  const collaborationSummary = {
    orchestrationId: planId,
    status: collabStatus,
    evidence: evidenceBreakdown,
    conflicts,
    followUpRequestsExecuted,
    agents: agentResults,
    visualizationSpecs,
    correlationReport,
    notes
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
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    model
  };
}

// src/server/geminiAssistant.ts
var DEFAULT_GEMINI_MODEL = "gemini-helium";
var MODEL_NAME_REGEX = /^[a-zA-Z0-9._-]{3,80}$/;
var MAX_TRANSIENT_RETRIES = 1;
var AUTH_CACHE_TTL_MS = 5 * 60 * 1e3;
function getConfiguredModel() {
  const envModel = process.env.GEMINI_MODEL?.trim();
  if (envModel && MODEL_NAME_REGEX.test(envModel)) {
    return envModel;
  }
  return DEFAULT_GEMINI_MODEL;
}
function isGeminiConfigured() {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === "string" && key.trim().length > 0 && key.trim() !== "MY_GEMINI_API_KEY";
}
var cachedClient = null;
var cachedKey = "";
var cachedAuthState = {
  status: "unchecked",
  modelAvailable: null,
  checkedAt: 0,
  model: DEFAULT_GEMINI_MODEL
};
function getGeminiClient() {
  const key = process.env.GEMINI_API_KEY?.trim() ?? "";
  if (!key || key === "MY_GEMINI_API_KEY") {
    const err = new Error(
      "GEMINI_API_KEY is not configured on the server. Add a valid key in Settings > Secrets to enable the live assistant."
    );
    err.statusCode = 503;
    err.code = "API_KEY_MISSING";
    throw err;
  }
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
    cachedKey = key;
  }
  return cachedClient;
}
function recordAuthSuccess(model) {
  cachedAuthState = {
    status: "verified",
    modelAvailable: true,
    message: `Authenticated and verified access to model "${model}".`,
    checkedAt: Date.now(),
    model
  };
}
function recordAuthFailure(model, message, modelMissing = false) {
  cachedAuthState = {
    status: "failed",
    modelAvailable: modelMissing ? false : cachedAuthState.modelAvailable,
    message,
    checkedAt: Date.now(),
    model
  };
}
async function getGeminiAuthState(forceVerify = false) {
  const model = getConfiguredModel();
  if (!isGeminiConfigured()) {
    return {
      configured: false,
      authStatus: "unconfigured",
      modelAvailable: null,
      authMessage: "GEMINI_API_KEY is not configured in server secrets.",
      model
    };
  }
  const cacheFresh = cachedAuthState.model === model && cachedAuthState.status !== "unchecked" && Date.now() - cachedAuthState.checkedAt < AUTH_CACHE_TTL_MS;
  if (!forceVerify && cacheFresh) {
    return {
      configured: true,
      authStatus: cachedAuthState.status,
      modelAvailable: cachedAuthState.modelAvailable,
      authMessage: cachedAuthState.message,
      model
    };
  }
  try {
    const ai = getGeminiClient();
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 8e3);
    try {
      const modelInfo = await ai.models.get({
        model: model.startsWith("models/") ? model : `models/${model}`,
        config: { abortSignal: controller.signal }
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
    const isModelNotFound = classified.statusCode === 404 || /not found|unsupported model/i.test(String(err?.message ?? ""));
    recordAuthFailure(
      model,
      isModelNotFound ? `Configured model "${model}" was not found for this API account.` : classified.message,
      isModelNotFound
    );
  }
  return {
    configured: true,
    authStatus: cachedAuthState.status,
    modelAvailable: cachedAuthState.modelAvailable,
    authMessage: cachedAuthState.message,
    model
  };
}
function classifyGeminiError(err) {
  const anyErr = err;
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);
  const rawMessage = typeof anyErr?.message === "string" ? anyErr.message : "";
  if (anyErr?.code === "API_KEY_MISSING") {
    return { statusCode: 503, code: "API_KEY_MISSING", message: rawMessage };
  }
  if (anyErr?.code === "PLANNER_VALIDATION_FAILED") {
    return { statusCode: 502, code: "PLANNER_VALIDATION_FAILED", message: rawMessage };
  }
  if (status === 429 || /quota|rate.?limit|resource_exhausted/i.test(rawMessage)) {
    return {
      statusCode: 429,
      code: "QUOTA_EXCEEDED",
      message: "Free-tier AI quota or rate limit was reached. Wait a moment and try again. No simulated response was generated."
    };
  }
  if (status === 401 || status === 403 || /api.?key|permission.?denied|unauthenticated/i.test(rawMessage)) {
    return {
      statusCode: 502,
      code: "AUTH_ERROR",
      message: "The server AI API key was rejected or lacks permission. Verify GEMINI_API_KEY in Settings > Secrets."
    };
  }
  if (status === 404 || /model.*not.?found/i.test(rawMessage)) {
    return {
      statusCode: 502,
      code: "MODEL_UNAVAILABLE",
      message: `The configured AI model "${getConfiguredModel()}" is not available for this account.`
    };
  }
  if (status === 400) {
    return {
      statusCode: 400,
      code: "INVALID_REQUEST",
      message: "The AI service rejected the request format. Try shortening your message or clearing the conversation."
    };
  }
  if (anyErr?.name === "AbortError" || /abort|timed out|continuationinterrupted/i.test(rawMessage)) {
    return {
      statusCode: 504,
      code: "TIMEOUT_OR_CANCELLED",
      message: "The request timed out or was cancelled before a reply arrived."
    };
  }
  return {
    statusCode: 502,
    code: "UPSTREAM_ERROR",
    message: "Unable to reach the AI service right now. Check connectivity and retry. No simulated response was generated."
  };
}
function isTransientError(err) {
  const anyErr = err;
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);
  if (status === 429 || status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  if (status === 500 || status === 503 || status === 504) return true;
  return /unavailable|overloaded|internal error|econnreset/i.test(anyErr?.message ?? "");
}
async function sleep(ms, signal) {
  await new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(resolve, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Request cancelled.", "AbortError"));
    };
    if (signal) {
      if (signal.aborted) {
        globalThis.clearTimeout(timer);
        reject(new DOMException("Request cancelled.", "AbortError"));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}
async function callGeminiInteraction(options) {
  const ai = getGeminiClient();
  const model = getConfiguredModel();
  const inputSteps = [];
  for (const turn of (options.history ?? []).slice(-8)) {
    if (!turn.text.trim()) continue;
    inputSteps.push({
      type: turn.role === "user" ? "user_input" : "model_output",
      content: [{ type: "text", text: turn.text.trim() }]
    });
  }
  inputSteps.push({
    type: "user_input",
    content: [{ type: "text", text: options.userInput }]
  });
  const payload = {
    model,
    system_instruction: options.systemInstruction,
    input: inputSteps,
    ...options.jsonResponse ? { response_format: { type: "text", mime_type: "application/json" } } : {},
    stream: false,
    store: false
  };
  let attempt = 0;
  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException("Request cancelled.", "AbortError");
    }
    try {
      const interaction = await ai.interactions.create(payload, {
        timeout_ms: options.timeoutMs,
        signal: options.signal,
        maxRetries: 0
      });
      if (!("steps" in interaction)) {
        throw new Error("Unexpected streaming response received from AI service.");
      }
      recordAuthSuccess(model);
      return typeof interaction.output_text === "string" ? interaction.output_text : "";
    } catch (err) {
      const status = Number(
        err?.status ?? err?.statusCode ?? 0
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
async function runMarineAssistant({
  message,
  history,
  detailLevel,
  context,
  signal
}) {
  getGeminiClient();
  const model = getConfiguredModel();
  const requestController = new AbortController();
  const timer = globalThis.setTimeout(() => requestController.abort(), PLANNER_LIMITS.totalTimeoutMs);
  const forwardAbort = () => requestController.abort();
  if (signal) {
    if (signal.aborted) {
      globalThis.clearTimeout(timer);
      throw { statusCode: 499, code: "CANCELLED", message: "Request cancelled." };
    }
    signal.addEventListener("abort", forwardAbort, { once: true });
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
      llmInvoke: callGeminiInteraction
    });
  } catch (err) {
    const anyErr = err;
    if (anyErr?.code === "EMPTY_RESPONSE" || anyErr?.code === "CANCELLED") {
      throw anyErr;
    }
    throw classifyGeminiError(err);
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", forwardAbort);
    }
  }
}

// src/types/vesselRisk.ts
var EQUIPMENT_LABELS = {
  vhf_radio: "VHF marine radio (Ch 16)",
  ais_transponder: "AIS transponder",
  mobile_phone: "Mobile phone (waterproof pouch)",
  epirb_plb: "EPIRB / PLB beacon",
  satellite_phone: "Satellite phone",
  gps_unit: "GPS receiver",
  magnetic_compass: "Magnetic compass",
  chartplotter: "Chartplotter",
  depth_sounder: "Depth sounder / echo sounder",
  radar: "Marine radar",
  life_jackets: "Life jackets (all crew)",
  lifebuoy: "Lifebuoy ring",
  distress_flares: "Distress flares / signal kit",
  first_aid_kit: "First aid kit",
  fire_extinguisher: "Fire extinguisher",
  bilge_pump: "Bilge pump"
};

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var IS_PRODUCTION = process.env.NODE_ENV === "production";
var MAX_MESSAGE_CHARS = 2e3;
var MAX_HISTORY_TURNS = 12;
var MAX_HISTORY_TURN_CHARS = 4e3;
var RATE_LIMIT_WINDOW_MS = 6e4;
var RATE_LIMIT_MAX_REQUESTS = 20;
var requestLogByIp = /* @__PURE__ */ new Map();
function isRateLimited(ipKey) {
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
function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const cleaned = [];
  for (const entry of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry;
    const role = rec.role === "user" || rec.role === "assistant" ? rec.role : null;
    const text = typeof rec.text === "string" ? rec.text.trim() : "";
    if (!role || !text) continue;
    cleaned.push({ role, text: text.slice(0, MAX_HISTORY_TURN_CHARS) });
  }
  return cleaned;
}
function sanitizeContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const rec = raw;
  const lat = typeof rec.latitude === "number" && Number.isFinite(rec.latitude) ? rec.latitude : null;
  const lon = typeof rec.longitude === "number" && Number.isFinite(rec.longitude) ? rec.longitude : null;
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return void 0;
  }
  const locationLabel = typeof rec.locationLabel === "string" && rec.locationLabel.trim().length > 0 ? rec.locationLabel.trim().slice(0, 120) : "Selected location";
  const locationKind = rec.locationKind === "harbour" || rec.locationKind === "gps" || rec.locationKind === "point" ? rec.locationKind : "point";
  const unitSystem = rec.unitSystem === "metric" ? "metric" : "nautical";
  const harbourId = typeof rec.harbourId === "string" && rec.harbourId.trim().length > 0 ? rec.harbourId.trim().slice(0, 64) : void 0;
  const vesselContext = typeof rec.vesselContext === "string" && rec.vesselContext.trim().length > 0 ? rec.vesselContext.trim().slice(0, 200) : void 0;
  return {
    locationLabel,
    locationKind,
    harbourId,
    latitude: lat,
    longitude: lon,
    unitSystem,
    vesselContext,
    vesselProfile: sanitizeVesselProfile(rec.vesselProfile),
    missionContext: sanitizeMissionContext(rec.missionContext)
  };
}
var VALID_VESSEL_CATEGORIES = /* @__PURE__ */ new Set([
  "non_motorized",
  "motorized_frp",
  "mechanized_trawler",
  "gillnetter",
  "longliner",
  "other",
  "unspecified"
]);
var VALID_EQUIPMENT_KEYS = new Set(Object.keys(EQUIPMENT_LABELS));
function asPositiveOrNull(raw, max) {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > max) return null;
  return raw;
}
function sanitizeEquipmentList(raw) {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw.filter((item) => typeof item === "string" && VALID_EQUIPMENT_KEYS.has(item))
    )
  ).slice(0, 20);
}
function sanitizeDocumentedLimits(raw) {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    maxWindSpeedKn: asPositiveOrNull(rec.maxWindSpeedKn, 150),
    maxWaveHeightM: asPositiveOrNull(rec.maxWaveHeightM, 30),
    minWavePeriodS: asPositiveOrNull(rec.minWavePeriodS, 40),
    maxCurrentSpeedKmh: asPositiveOrNull(rec.maxCurrentSpeedKmh, 40),
    maxDurationHours: asPositiveOrNull(rec.maxDurationHours, 720),
    maxDistanceOffshoreNm: asPositiveOrNull(rec.maxDistanceOffshoreNm, 500),
    limitSourceCitation: typeof rec.limitSourceCitation === "string" ? rec.limitSourceCitation.trim().slice(0, 240) : ""
  };
}
function sanitizeVesselProfile(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const rec = raw;
  const category = typeof rec.category === "string" && VALID_VESSEL_CATEGORIES.has(rec.category) ? rec.category : "unspecified";
  return {
    name: typeof rec.name === "string" ? rec.name.trim().slice(0, 100) : "",
    category,
    lengthM: asPositiveOrNull(rec.lengthM, 200),
    beamM: asPositiveOrNull(rec.beamM, 60),
    draftM: asPositiveOrNull(rec.draftM, 30),
    engineCapacityHp: asPositiveOrNull(rec.engineCapacityHp, 2e4),
    crewSize: asPositiveOrNull(rec.crewSize, 500),
    fuelCapacityL: asPositiveOrNull(rec.fuelCapacityL, 2e5),
    communicationEquipment: sanitizeEquipmentList(rec.communicationEquipment),
    navigationEquipment: sanitizeEquipmentList(rec.navigationEquipment),
    safetyEquipment: sanitizeEquipmentList(rec.safetyEquipment),
    documentedLimits: sanitizeDocumentedLimits(rec.documentedLimits)
  };
}
function sanitizeLocationRef(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw;
  const lat = typeof rec.latitude === "number" && Number.isFinite(rec.latitude) ? rec.latitude : null;
  const lon = typeof rec.longitude === "number" && Number.isFinite(rec.longitude) ? rec.longitude : null;
  if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    harbourId: typeof rec.harbourId === "string" && rec.harbourId.trim() ? rec.harbourId.trim().slice(0, 64) : void 0,
    label: typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 120) : "Selected coordinate",
    latitude: lat,
    longitude: lon
  };
}
function sanitizeMissionContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const rec = raw;
  const departure = sanitizeLocationRef(rec.departure);
  if (!departure) return void 0;
  return {
    departure,
    destination: sanitizeLocationRef(rec.destination),
    missionPurpose: typeof rec.missionPurpose === "string" ? rec.missionPurpose.trim().slice(0, 160) : "",
    departureTimeIso: typeof rec.departureTimeIso === "string" && rec.departureTimeIso.trim() ? rec.departureTimeIso.trim().slice(0, 40) : null,
    expectedReturnTimeIso: typeof rec.expectedReturnTimeIso === "string" && rec.expectedReturnTimeIso.trim() ? rec.expectedReturnTimeIso.trim().slice(0, 40) : null,
    notes: typeof rec.notes === "string" ? rec.notes.trim().slice(0, 400) : void 0
  };
}
async function evaluateLiveMissionRisk(vessel, mission, signal) {
  const workspace = new EvidenceWorkspace();
  const targetCoords = mission?.departure ?? null;
  if (targetCoords) {
    const toolArgs = targetCoords.harbourId ? { harbourId: targetCoords.harbourId } : { latitude: targetCoords.latitude, longitude: targetCoords.longitude };
    const requestedWindow = mission?.departureTimeIso ?? null;
    await Promise.all([
      AGENT_REGISTRY.weather_intelligence.execute({
        taskId: "risk_weather",
        wave: 1,
        dependsOn: [],
        inputs: toolArgs,
        purpose: "Fetch weather evidence for mission risk assessment",
        workspace,
        runTool: (tool, args, sig) => executeMarineTool(tool, args, sig),
        signal,
        userQuery: "wind waves wave period sea surface temperature",
        requiresLiveData: true,
        missionLabel: targetCoords.label,
        missionCoordinates: { latitude: targetCoords.latitude, longitude: targetCoords.longitude },
        requestedTimeWindow: requestedWindow
      }),
      AGENT_REGISTRY.ocean_analytics.execute({
        taskId: "risk_ocean",
        wave: 1,
        dependsOn: [],
        inputs: toolArgs,
        purpose: "Fetch ocean current evidence for mission risk assessment",
        workspace,
        runTool: (tool, args, sig) => executeMarineTool(tool, args, sig),
        signal,
        userQuery: "ocean currents sea level",
        requiresLiveData: true,
        missionLabel: targetCoords.label,
        missionCoordinates: { latitude: targetCoords.latitude, longitude: targetCoords.longitude },
        requestedTimeWindow: requestedWindow
      })
    ]);
  }
  const correlationReport = workspace.correlate({
    userQuery: "wind waves wave period ocean currents sea surface temperature",
    missionLabel: targetCoords?.label ?? null,
    missionCoordinates: targetCoords ? { latitude: targetCoords.latitude, longitude: targetCoords.longitude } : null,
    requestedTimeWindow: mission?.departureTimeIso ?? null
  });
  const assessment = assessVesselMissionRisk({
    vessel,
    mission,
    correlationReport
  });
  return { assessment, correlationReport };
}
async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));
  app.get("/api/assistant/status", async (req, res) => {
    const forceVerify = req.query.verify === "1";
    const auth = await getGeminiAuthState(forceVerify);
    const status = {
      configured: auth.configured,
      authStatus: auth.authStatus,
      modelAvailable: auth.modelAvailable,
      authMessage: auth.authMessage,
      model: auth.model || getConfiguredModel(),
      prototype: true,
      supportedLanguages: [
        "English",
        "Telugu (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41)",
        "Hindi (\u0939\u093F\u0928\u094D\u0926\u0940)",
        "Tamil (\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD)",
        "Kannada (\u0C95\u0CA8\u0CCD\u0CA8\u0CA1)",
        "Malayalam (\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0C02)"
      ],
      connectedFeeds: [
        "Open-Meteo Weather & Marine Forecast API (non-commercial tier, CC BY 4.0)",
        "Open-Meteo Marine Physics Model (SST, ocean currents, sea level height MSL)",
        "ORCA \u2013 SAGAR Verified Indian Harbour Registry (14 harbours)"
      ],
      unavailableFeeds: [
        "INCOIS Live PFZ Coordinate API (official portal links only; authorization/MoU required)",
        "Live Satellite Chlorophyll-a (CORS blocked / account token required)",
        "Official Indian Port Tide Tables (LAT datum API not connected)",
        "Live Cyclone & Rough-Sea Warning Feed (not connected)"
      ],
      plannerLimits: PLANNER_LIMITS,
      agentCatalog: getAgentCatalog()
    };
    res.setHeader("Cache-Control", "no-store");
    res.json(status);
  });
  app.post("/api/assistant", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ipKey = req.ip || req.socket.remoteAddress || "unknown";
    if (isRateLimited(ipKey)) {
      res.status(429).json({
        error: "Too many requests in a short window. Please wait a minute before asking again.",
        code: "LOCAL_RATE_LIMIT"
      });
      return;
    }
    const body = req.body;
    const rawMessage = typeof body?.message === "string" ? body.message.trim() : "";
    if (!rawMessage) {
      res.status(400).json({
        error: "Enter a question before sending.",
        code: "EMPTY_MESSAGE"
      });
      return;
    }
    if (rawMessage.length > MAX_MESSAGE_CHARS) {
      res.status(400).json({
        error: `Please keep each message under ${MAX_MESSAGE_CHARS} characters.`,
        code: "MESSAGE_TOO_LONG"
      });
      return;
    }
    const detailLevel = body?.detailLevel === "detailed" ? "detailed" : "simple";
    const history = sanitizeHistory(body?.history);
    const context = sanitizeContext(body?.context);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on("close", onClose);
    try {
      const result = await runMarineAssistant({
        message: rawMessage,
        history,
        detailLevel,
        context,
        signal: abortController.signal
      });
      if (!res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }
      const typed = err;
      const statusCode = typeof typed?.statusCode === "number" && typed.statusCode >= 400 && typed.statusCode < 600 ? typed.statusCode : 502;
      const code = typeof typed?.code === "string" ? typed.code : "UPSTREAM_ERROR";
      const safeMessage = typeof typed?.message === "string" && typed.message.trim().length > 0 ? typed.message : "Unable to complete the AI request right now. No simulated response was generated.";
      res.status(statusCode).json({ error: safeMessage, code });
    } finally {
      res.off("close", onClose);
    }
  });
  app.post("/api/risk/assess", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ipKey = req.ip || req.socket.remoteAddress || "unknown";
    if (isRateLimited(ipKey)) {
      res.status(429).json({
        error: "Too many requests in a short window. Please wait a minute before trying again.",
        code: "LOCAL_RATE_LIMIT"
      });
      return;
    }
    const body = req.body ?? {};
    const vessel = sanitizeVesselProfile(body.vesselProfile) ?? null;
    const mission = sanitizeMissionContext(body.missionContext) ?? null;
    const rawScenario = body.whatIfScenario;
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on("close", onClose);
    try {
      const baseline = await evaluateLiveMissionRisk(vessel, mission, abortController.signal);
      let comparison = null;
      let scenarioAssessment = null;
      if (rawScenario && typeof rawScenario === "object" && mission) {
        const cleanScenarioIso = (raw, fallback) => {
          if (raw === void 0) return fallback;
          if (raw === null || raw === "") return null;
          return typeof raw === "string" && raw.trim().length <= 64 ? raw.trim() : fallback;
        };
        const scenMission = {
          ...mission,
          departure: sanitizeLocationRef(rawScenario.departure) ?? mission.departure,
          destination: rawScenario.destination !== void 0 ? sanitizeLocationRef(rawScenario.destination) : mission.destination,
          departureTimeIso: cleanScenarioIso(
            rawScenario.departureTimeIso,
            mission.departureTimeIso
          ),
          expectedReturnTimeIso: cleanScenarioIso(
            rawScenario.expectedReturnTimeIso,
            mission.expectedReturnTimeIso
          )
        };
        const scenVessel = vessel ? {
          ...vessel,
          ...sanitizeVesselProfile({ ...vessel, ...rawScenario.vesselOverrides ?? {} }),
          documentedLimits: sanitizeDocumentedLimits({
            ...vessel.documentedLimits,
            ...rawScenario.vesselOverrides?.documentedLimits ?? {},
            ...rawScenario.documentedLimitOverrides ?? {}
          })
        } : null;
        const scenEval = await evaluateLiveMissionRisk(
          scenVessel,
          scenMission,
          abortController.signal
        );
        scenarioAssessment = scenEval.assessment;
        comparison = compareWhatIfScenarios(
          "Baseline mission",
          baseline.assessment,
          typeof rawScenario.label === "string" && rawScenario.label.trim() ? rawScenario.label.trim().slice(0, 80) : "What-if scenario",
          scenEval.assessment
        );
      }
      if (!res.writableEnded) {
        res.json({
          assessment: baseline.assessment,
          correlationReport: baseline.correlationReport,
          scenarioAssessment,
          comparison
        });
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) return;
      const msg = err instanceof Error ? err.message : "Unable to evaluate mission risk right now.";
      res.status(502).json({ error: msg, code: "RISK_ASSESSMENT_ERROR" });
    } finally {
      res.off("close", onClose);
    }
  });
  app.use(
    (err, _req, res, next) => {
      if (err && err.type === "entity.parse.failed") {
        res.status(400).json({ error: "Invalid JSON request payload.", code: "BAD_JSON" });
        return;
      }
      next(err);
    }
  );
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found.", code: "NOT_FOUND" });
  });
  if (IS_PRODUCTION) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ORCA \u2013 SAGAR server listening on http://localhost:${PORT} (AI configured: ${isGeminiConfigured()})`);
  });
}
createApp().catch((err) => {
  console.error("Failed to start ORCA \u2013 SAGAR server:", err instanceof Error ? err.message : err);
  process.exit(1);
});
