import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runAutonomousPlanner } from '../src/server/autonomousPlanner';
import { classifyEvidenceFreshness, EvidenceWorkspace } from '../src/server/evidenceWorkspace';
import {
  analyzeTemporalTrends,
  evaluateTemporalValidity,
  formatIstDisplay,
  haversineKm,
  normalizeUnitValue,
  parseMissionTimeWindow,
  parseTimestampToUtc,
} from '../src/server/spatialTemporalEngine';

const FIXED_NOW_ISO = '2026-12-20T06:00:00.000Z'; // 11:30 IST
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);
const STALE_ISO = '2026-12-18T00:00:00.000Z'; // 54h old
const FAR_FUTURE_ISO = '2026-12-25T06:00:00.000Z'; // +5 days ahead
const TOMORROW_MORNING_ISO = '2026-12-21T02:30:00.000Z'; // 08:00 IST tomorrow

const VIZAG_COORDS = { latitude: 17.6956, longitude: 83.3022 };
const KOCHI_COORDS = { latitude: 9.9399, longitude: 76.2602 };

describe('Phase 9: Multi-Source Spatial-Temporal Reasoning Engine', () => {
  it('1. missing, empty, and invalid timestamps never qualify as fresh live evidence', () => {
    assert.equal(parseTimestampToUtc(null), null);
    assert.equal(parseTimestampToUtc(''), null);
    assert.equal(parseTimestampToUtc('not-a-timestamp'), null);
    assert.equal(classifyEvidenceFreshness(null, FIXED_NOW_MS), 'unknown');
    assert.equal(classifyEvidenceFreshness('', FIXED_NOW_MS), 'unknown');
    assert.equal(classifyEvidenceFreshness('TBD', FIXED_NOW_MS), 'unknown');

    const ws = new EvidenceWorkspace();
    // Even if a caller mistakenly passes freshness: 'fresh', workspace enforces 'unknown' when timestamp is missing/invalid
    const rec = ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Missing timestamp weather',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: null,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { waveHeightM: 'm' },
      uncertainty: 'Missing timestamp',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.4 },
      warnings: [],
      rawOutput: null,
    });

    assert.equal(rec.freshness, 'unknown');
    assert.equal(ws.isUsableLiveRecord(rec, { nowMs: FIXED_NOW_MS }), false);

    const bd = ws.countEvidenceBreakdown({ nowMs: FIXED_NOW_MS });
    assert.equal(bd.usableLiveCount, 0);
    assert.equal(bd.unknownTimeCount, 1);

    const report = ws.correlate({
      userQuery: 'wave height at Visakhapatnam',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(report.corroborationMode, 'none');
    assert.equal(report.requiredVariables[0].status, 'missing');
  });

  it('2. stale observations (>24h old) are excluded from live evidence and flagged in completeness report', () => {
    const ws = new EvidenceWorkspace();
    const rec = ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Stale weather',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'connected',
      freshness: classifyEvidenceFreshness(STALE_ISO, FIXED_NOW_MS),
      observedAt: STALE_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { waveHeightM: 'm', seaSurfaceTempC: '°C' },
      uncertainty: 'Stale model run',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.2, seaSurfaceTempC: 28.4 },
      warnings: [],
      rawOutput: null,
    });

    assert.equal(rec.freshness, 'stale');
    assert.equal(ws.isUsableLiveRecord(rec, { nowMs: FIXED_NOW_MS }), false);

    const bd = ws.countEvidenceBreakdown({ nowMs: FIXED_NOW_MS });
    assert.equal(bd.usableLiveCount, 0);
    assert.equal(bd.staleCount, 1);

    const report = ws.correlate({
      userQuery: 'What is the wave height near Visakhapatnam?',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(report.requiredVariables[0].canonicalVariable, 'waveHeight');
    assert.equal(report.requiredVariables[0].status, 'stale');
    assert.ok(report.completeness.stale.length >= 1);
  });

  it('3. validates future forecast timestamps against requested mission window and formats IST', () => {
    assert.equal(parseTimestampToUtc('2026-12-20T11:30', 'Asia/Kolkata'), FIXED_NOW_ISO);
    assert.equal(formatIstDisplay(FIXED_NOW_ISO), '20 Dec 2026, 11:30 IST');

    const nowWindow = parseMissionTimeWindow('now', FIXED_NOW_MS, 'Visakhapatnam', VIZAG_COORDS);
    const farFutureCheck = evaluateTemporalValidity(FAR_FUTURE_ISO, {
      nowMs: FIXED_NOW_MS,
      missionWindow: nowWindow,
    });
    assert.equal(farFutureCheck.timeAlignment, 'misaligned');
    assert.equal(farFutureCheck.freshness, 'unknown');

    // Tomorrow morning window aligns with tomorrow 08:00 IST, but rejects today's now timestamp
    const tomorrowWindow = parseMissionTimeWindow(
      'tomorrow morning',
      FIXED_NOW_MS,
      'Visakhapatnam',
      VIZAG_COORDS
    );
    const aligned = evaluateTemporalValidity(TOMORROW_MORNING_ISO, {
      nowMs: FIXED_NOW_MS,
      missionWindow: tomorrowWindow,
    });
    assert.equal(aligned.timeAlignment, 'aligned');
    assert.equal(aligned.freshness, 'fresh');

    const wrongDay = evaluateTemporalValidity(FIXED_NOW_ISO, {
      nowMs: FIXED_NOW_MS,
      missionWindow: tomorrowWindow,
    });
    assert.equal(wrongDay.timeAlignment, 'misaligned');

    const ws = new EvidenceWorkspace();
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Today forecast',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { waveHeightM: 'm' },
      uncertainty: 'Model grid',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.1 },
      warnings: [],
      rawOutput: null,
    });

    const report = ws.correlate({
      userQuery: 'wave height tomorrow morning',
      missionCoordinates: VIZAG_COORDS,
      requestedTimeWindow: 'tomorrow morning',
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(report.requiredVariables[0].status, 'misaligned_time');
    assert.ok(report.completeness.misaligned.length >= 1);
  });

  it('4. normalizes compatible measurement units and rejects incompatible ones', () => {
    const kmhToKn = normalizeUnitValue(18.52, 'km/h', 'kn');
    assert.deepEqual(kmhToKn, { value: 10, unit: 'kn', normalized: true });

    const ftToM = normalizeUnitValue(3.28084, 'ft', 'm');
    assert.equal(ftToM?.unit, 'm');
    assert.ok(ftToM && Math.abs(ftToM.value - 1) < 0.01);

    const fToC = normalizeUnitValue(86, '°F', '°C');
    assert.deepEqual(fToC, { value: 30, unit: '°C', normalized: true });

    const kToC = normalizeUnitValue(300.15, 'K', '°C');
    assert.deepEqual(kToC, { value: 27, unit: '°C', normalized: true });

    const incompatible = normalizeUnitValue(12, 'kg', 'm');
    assert.equal(incompatible, null);
  });

  it('5. flags geographic mismatch outside configurable spatial matching tolerance', () => {
    const distKm = haversineKm(
      VIZAG_COORDS.latitude,
      VIZAG_COORDS.longitude,
      KOCHI_COORDS.latitude,
      KOCHI_COORDS.longitude
    );
    assert.ok(distKm > 1000, `Expected Vizag–Kochi > 1000 km, got ${distKm}`);

    const ws = new EvidenceWorkspace();
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Kochi Weather',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: KOCHI_COORDS,
      units: { waveHeightM: 'm' },
      uncertainty: 'Model grid',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.5 },
      warnings: [],
      rawOutput: null,
    });

    const report = ws.correlate({
      userQuery: 'wave height at Visakhapatnam',
      missionLabel: 'Visakhapatnam',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
      config: { spatialToleranceKm: 25 },
    });
    assert.equal(report.requiredVariables[0].status, 'spatial_mismatch');
    assert.ok(report.completeness.spatialMismatch.length === 1);

    const bd = ws.countEvidenceBreakdown({
      missionCoordinates: VIZAG_COORDS,
      spatialToleranceKm: 25,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(bd.usableLiveCount, 0);
    assert.equal(bd.spatialMismatchCount, 1);
  });

  it('6. prevents duplicate observations from same underlying provider from counting as multi-source corroboration', () => {
    const ws = new EvidenceWorkspace();
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Open-Meteo Marine Weather',
      source: 'Open-Meteo Weather & Marine APIs',
      providerKey: 'open-meteo',
      modelFamily: 'open-meteo-forecast/marine',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { seaSurfaceTempC: '°C' },
      uncertainty: 'Model grid',
      relevantToLiveQuery: true,
      observations: { seaSurfaceTempC: 28.4 },
      warnings: [],
      rawOutput: null,
    });
    ws.add({
      producerAgent: 'ocean_analytics',
      tool: 'get_ocean_intelligence',
      variableGroup: 'ocean_model',
      label: 'Open-Meteo Ocean Physics Model',
      source: 'Open-Meteo Marine Physics Model',
      providerKey: 'open-meteo',
      modelFamily: 'open-meteo-marine-physics',
      availability: 'partial',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { seaSurfaceTempC: '°C' },
      uncertainty: 'Model grid',
      relevantToLiveQuery: true,
      observations: { seaSurfaceTempC: 28.4 },
      warnings: [],
      rawOutput: null,
    });

    const report = ws.correlate({
      userQuery: 'sea surface temperature at Visakhapatnam',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(report.corroborationMode, 'single_source');
    assert.equal(report.independentSourceCount, 1);
    assert.equal(report.duplicateRecordsExcluded, 1);
    assert.equal(report.duplicateSources.length, 1);
    assert.equal(report.requiredVariables[0].status, 'supported_single_source');
  });

  it('7. detects genuine multi-source corroboration AND unresolved conflicts after unit normalization', () => {
    // 7a. Genuine independent corroboration (10 kn vs 18.52 km/h agree)
    const wsAgree = new EvidenceWorkspace();
    wsAgree.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Open-Meteo Wind',
      source: 'Open-Meteo Weather & Marine APIs',
      providerKey: 'open-meteo',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { windSpeedKn: 'kn' },
      uncertainty: 'Model',
      relevantToLiveQuery: true,
      observations: { windSpeedKn: 10 },
      warnings: [],
      rawOutput: null,
    });
    wsAgree.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'NOAA Buoy Wind',
      source: 'NOAA Marine Buoy',
      providerKey: 'noaa',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { windSpeedKmh: 'km/h' },
      uncertainty: 'Buoy obs',
      relevantToLiveQuery: true,
      observations: { windSpeedKmh: 18.52 },
      warnings: [],
      rawOutput: null,
    });

    const agreeReport = wsAgree.correlate({
      userQuery: 'wind speed at Visakhapatnam',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(agreeReport.corroborationMode, 'multi_source_corroborated');
    assert.equal(agreeReport.independentSourceCount, 2);
    assert.equal(agreeReport.conflicts.length, 0);
    assert.equal(agreeReport.requiredVariables[0].status, 'corroborated_multi_source');

    // 7b. Independent conflict (28.0 °C vs 86 °F = 30.0 °C -> Δ 2.0 °C)
    const wsConflict = new EvidenceWorkspace();
    wsConflict.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Open-Meteo SST',
      source: 'Open-Meteo Marine',
      providerKey: 'open-meteo',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { seaSurfaceTempC: '°C' },
      uncertainty: 'Model',
      relevantToLiveQuery: true,
      observations: { seaSurfaceTempC: 28.0 },
      warnings: [],
      rawOutput: null,
    });
    wsConflict.add({
      producerAgent: 'ocean_analytics',
      tool: 'get_ocean_intelligence',
      variableGroup: 'ocean_model',
      label: 'NOAA SST',
      source: 'NOAA Satellite SST',
      providerKey: 'noaa',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { seaSurfaceTempF: '°F' },
      uncertainty: 'Satellite',
      relevantToLiveQuery: true,
      observations: { seaSurfaceTempF: 86.0 },
      warnings: [],
      rawOutput: null,
    });

    const conflictReport = wsConflict.correlate({
      userQuery: 'sea surface temperature at Visakhapatnam',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(conflictReport.corroborationMode, 'conflicting');
    assert.equal(conflictReport.conflicts.length, 1);
    assert.equal(conflictReport.conflicts[0].conflictKind, 'independent_sources');
    assert.equal(conflictReport.conflicts[0].delta, 2);
    assert.equal(conflictReport.conflicts[0].unit, '°C');
    assert.equal(conflictReport.requiredVariables[0].status, 'conflicting');
  });

  it('8. enforces query-specific evidence requirements (temperature does NOT satisfy wave-height query)', () => {
    const ws = new EvidenceWorkspace();
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Temperature only',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'partial',
      freshness: 'fresh',
      observedAt: FIXED_NOW_ISO,
      fetchedAt: FIXED_NOW_ISO,
      coordinates: VIZAG_COORDS,
      units: { airTemperatureC: '°C', seaSurfaceTempC: '°C' },
      uncertainty: 'Marine wave API missing',
      relevantToLiveQuery: true,
      observations: { airTemperatureC: 29.5, seaSurfaceTempC: 28.4, waveHeightM: null },
      warnings: ['Wave height unavailable'],
      rawOutput: null,
    });

    const report = ws.correlate({
      userQuery: 'What is the wave height near Visakhapatnam?',
      missionCoordinates: VIZAG_COORDS,
      nowMs: FIXED_NOW_MS,
    });
    assert.equal(report.requiredVariablesSatisfied, false);
    assert.equal(report.requiredVariables[0].canonicalVariable, 'waveHeight');
    assert.equal(report.requiredVariables[0].status, 'missing');
    assert.ok(report.completeness.missing.includes('Wave Height'));
  });

  it('9. handles partial API failures, computes real hourly trends, and runs bounded follow-up retrieval', async () => {
    const nowIso = new Date().toISOString();
    const h1 = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const h2 = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const ws = new EvidenceWorkspace();
    const trendRec = ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Hourly Forecast',
      source: 'Open-Meteo Weather & Marine APIs',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: nowIso,
      fetchedAt: nowIso,
      coordinates: VIZAG_COORDS,
      units: { waveHeightM: 'm' },
      uncertainty: 'Model',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.0 },
      warnings: [],
      rawOutput: {
        timezone: 'UTC',
        nextHours: [
          { time: nowIso, waveHeightM: 1.0 },
          { time: h1, waveHeightM: 1.3 },
          { time: h2, waveHeightM: 1.6 },
        ],
      },
    });
    const trends = analyzeTemporalTrends([trendRec]);
    assert.equal(trends.length, 1);
    assert.equal(trends[0].direction, 'rising');
    assert.equal(trends[0].delta, 0.6);

    // Planner integration: plan asks only for weather, query also asks for ocean currents ->
    // Stage 2C triggers bounded follow-up to get_ocean_intelligence (which returns partial failure).
    const calledTools: string[] = [];
    const result = await runAutonomousPlanner({
      message: 'Tell me the wave height and ocean currents near Visakhapatnam.',
      history: [],
      detailLevel: 'simple',
      model: 'gemini-helium',
      context: {
        locationLabel: 'Visakhapatnam',
        locationKind: 'harbour',
        harbourId: 'vizag',
        latitude: VIZAG_COORDS.latitude,
        longitude: VIZAG_COORDS.longitude,
        unitSystem: 'nautical',
      },
      llmInvoke: async (opts) => {
        if (opts.jsonResponse) {
          return JSON.stringify({
            analysis: {
              intent: 'Check wave height and currents',
              requiresLiveData: true,
              language: 'en',
              requestedLocation: 'Visakhapatnam',
              timeWindow: 'now',
              vesselContext: null,
              missionPurpose: null,
              missingCriticalInfo: false,
              clarificationQuestions: [],
            },
            tasks: [
              {
                id: 'task_1',
                tool: 'get_marine_weather',
                label: 'Marine weather',
                purpose: 'Fetch wave height',
                dependsOn: [],
                inputs: { harbourId: 'vizag' },
                expectedOutput: 'Wave height',
              },
            ],
          });
        }
        return 'Wave height is 1.0 m rising to 1.6 m (single-source model). Ocean current retrieval failed.';
      },
      toolExecute: async (name) => {
        calledTools.push(name);
        if (name === 'get_marine_weather') {
          return {
            output: {
              status: 'ok',
              forecastTime: nowIso,
              fetchedAtUtc: nowIso,
              timezone: 'UTC',
              requestedCoordinates: VIZAG_COORDS,
              current: { waveHeightM: 1.0, windSpeedKn: 10 },
              nextHours: [
                { time: nowIso, waveHeightM: 1.0 },
                { time: h1, waveHeightM: 1.3 },
                { time: h2, waveHeightM: 1.6 },
              ],
              missingDataWarnings: [],
            },
            trace: {
              tool: name,
              label: 'Marine Weather',
              status: 'ok',
              summary: 'Wave 1.0 m',
            },
            sources: ['Open-Meteo Weather & Marine APIs'],
          };
        }
        // Partial API failure: ocean model fails
        throw new Error('Ocean physics upstream timeout');
      },
    });

    assert.ok(calledTools.includes('get_marine_weather'));
    assert.ok(
      calledTools.includes('get_ocean_intelligence'),
      `Expected bounded follow-up to get_ocean_intelligence, got: ${calledTools.join(', ')}`
    );
    assert.ok(result.correlationReport, 'Expected correlationReport on planner response');
    assert.equal(result.correlationReport.corroborationMode, 'single_source');
    assert.equal(result.correlationReport.requiredVariablesSatisfied, false);
    assert.equal(result.executionSummary?.status, 'partial');
    assert.ok(
      result.correlationReport.trends.some((t) => t.canonicalVariable === 'waveHeight' && t.direction === 'rising')
    );
    assert.ok(
      result.correlationReport.requiredVariables.some(
        (v) => v.canonicalVariable === 'waveHeight' && v.status === 'supported_single_source'
      )
    );
    assert.ok(
      result.correlationReport.requiredVariables.some(
        (v) => v.canonicalVariable === 'oceanCurrentSpeed' && v.status === 'missing'
      )
    );
  });
});
