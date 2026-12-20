import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runAutonomousPlanner } from '../src/server/autonomousPlanner';
import { classifyEvidenceFreshness, EvidenceWorkspace } from '../src/server/evidenceWorkspace';
import {
  assessVesselMissionRisk,
  buildMissionDigitalTwin,
  compareWhatIfScenarios,
} from '../src/server/vesselRiskEngine';
import {
  EMPTY_VESSEL_PROFILE,
  type MissionContext,
  type VesselDigitalProfile,
} from '../src/types/vesselRisk';

const NOW_ISO = '2026-12-20T06:00:00.000Z'; // 11:30 IST
const NOW_MS = Date.parse(NOW_ISO);
const STALE_ISO = '2026-12-18T00:00:00.000Z'; // 54h old
const VIZAG = { harbourId: 'vizag', label: 'Visakhapatnam', latitude: 17.6956, longitude: 83.3022 };
const KAKINADA = { harbourId: 'kakinada', label: 'Kakinada', latitude: 16.9604, longitude: 82.256 };

function makeCitedVessel(overrides?: Partial<VesselDigitalProfile>): VesselDigitalProfile {
  return {
    ...EMPTY_VESSEL_PROFILE,
    name: 'Matsya Kiran',
    category: 'motorized_frp',
    lengthM: 9.5,
    beamM: 2.6,
    draftM: 1.1,
    engineCapacityHp: 45,
    crewSize: 4,
    fuelCapacityL: 220,
    communicationEquipment: ['vhf_radio', 'mobile_phone'],
    navigationEquipment: ['gps_unit', 'magnetic_compass'],
    safetyEquipment: ['life_jackets', 'lifebuoy'],
    documentedLimits: {
      maxWindSpeedKn: 18,
      maxWaveHeightM: 1.5,
      minWavePeriodS: 6,
      maxCurrentSpeedKmh: 3.0,
      maxDurationHours: 12,
      maxDistanceOffshoreNm: 25,
      limitSourceCitation: 'Builder operating booklet p.12',
    },
    ...overrides,
  };
}

function makeMission(overrides?: Partial<MissionContext>): MissionContext {
  return {
    departure: VIZAG,
    destination: null,
    missionPurpose: 'Coastal gillnetting',
    departureTimeIso: '2026-12-20T11:30', // 06:00Z
    expectedReturnTimeIso: '2026-12-20T19:30', // 14:00Z (8h)
    ...overrides,
  };
}

function makeFreshCorrelation(obs: {
  windSpeedKn?: number;
  waveHeightM?: number;
  wavePeriodS?: number;
  oceanCurrentKmh?: number;
  observedAt?: string;
}) {
  const ws = new EvidenceWorkspace();
  const observedAt = obs.observedAt ?? NOW_ISO;
  ws.add({
    producerAgent: 'weather_intelligence',
    tool: 'get_marine_weather',
    variableGroup: 'marine_weather',
    label: 'Open-Meteo Marine Weather',
    source: 'Open-Meteo Weather & Marine APIs',
    providerKey: 'open-meteo',
    availability: 'connected',
    freshness: classifyEvidenceFreshness(observedAt, NOW_MS),
    observedAt,
    fetchedAt: NOW_ISO,
    coordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
    units: {
      windSpeedKn: 'kn',
      waveHeightM: 'm',
      wavePeriodS: 's',
    },
    uncertainty: 'Model grid',
    relevantToLiveQuery: true,
    observations: {
      windSpeedKn: obs.windSpeedKn ?? null,
      waveHeightM: obs.waveHeightM ?? null,
      wavePeriodS: obs.wavePeriodS ?? null,
    },
    warnings: [],
    rawOutput: null,
  });
  if (obs.oceanCurrentKmh !== undefined) {
    ws.add({
      producerAgent: 'ocean_analytics',
      tool: 'get_ocean_intelligence',
      variableGroup: 'ocean_model',
      label: 'Open-Meteo Ocean Physics Model',
      source: 'Open-Meteo Marine Physics Model',
      providerKey: 'open-meteo',
      availability: 'partial',
      freshness: classifyEvidenceFreshness(observedAt, NOW_MS),
      observedAt,
      fetchedAt: NOW_ISO,
      coordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
      units: { oceanCurrentSpeedKmh: 'km/h' },
      uncertainty: 'Model grid',
      relevantToLiveQuery: true,
      observations: { oceanCurrentSpeedKmh: obs.oceanCurrentKmh },
      warnings: [],
      rawOutput: null,
    });
  }
  return ws.correlate({
    userQuery: 'wind waves wave period ocean currents',
    missionLabel: VIZAG.label,
    missionCoordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
    requestedTimeWindow: NOW_ISO,
    nowMs: NOW_MS,
  });
}

describe('Phase 10: Vessel-Specific and Mission-Specific Marine Risk Intelligence', () => {
  it('1. returns insufficient_evidence when vessel profile is missing and never issues safety clearance', () => {
    const corr = makeFreshCorrelation({ windSpeedKn: 10, waveHeightM: 0.9, wavePeriodS: 8 });
    const assessment = assessVesselMissionRisk({
      vessel: EMPTY_VESSEL_PROFILE,
      mission: makeMission(),
      correlationReport: corr,
      nowMs: NOW_MS,
    });

    assert.equal(assessment.status, 'insufficient_evidence');
    assert.equal(assessment.safetyClearanceIssued, false);
    assert.ok(
      assessment.missingEvidence.some((m) => m.includes('Vessel Digital Profile')),
      'Expected missing vessel profile disclosure'
    );
    assert.match(assessment.prototypeNotice, /unvalidated research prototype/i);
  });

  it('2. returns insufficient_evidence when forecasts are missing or stale', () => {
    const vessel = makeCitedVessel();
    const mission = makeMission();

    const noData = assessVesselMissionRisk({
      vessel,
      mission,
      correlationReport: null,
      nowMs: NOW_MS,
    });
    assert.equal(noData.status, 'insufficient_evidence');
    assert.equal(noData.safetyClearanceIssued, false);

    const staleCorr = makeFreshCorrelation({
      windSpeedKn: 25,
      waveHeightM: 2.8,
      observedAt: STALE_ISO,
    });
    const staleResult = assessVesselMissionRisk({
      vessel,
      mission,
      correlationReport: staleCorr,
      nowMs: NOW_MS,
    });
    assert.equal(staleResult.status, 'insufficient_evidence');
    assert.equal(staleResult.supportingObservations.length, 0);
    assert.ok(
      staleResult.missingEvidence.some((m) => /stale/i.test(m)),
      'Expected stale observation exclusion disclosure'
    );
  });

  it('3. flags conflicting independent observations as expert_review_required', () => {
    const ws = new EvidenceWorkspace();
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'Open-Meteo Wave',
      source: 'Open-Meteo Marine',
      providerKey: 'open-meteo',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: NOW_ISO,
      fetchedAt: NOW_ISO,
      coordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
      units: { waveHeightM: 'm' },
      uncertainty: 'Model',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 1.0 },
      warnings: [],
      rawOutput: null,
    });
    ws.add({
      producerAgent: 'weather_intelligence',
      tool: 'get_marine_weather',
      variableGroup: 'marine_weather',
      label: 'NOAA Wave Buoy',
      source: 'NOAA Marine Buoy',
      providerKey: 'noaa',
      availability: 'connected',
      freshness: 'fresh',
      observedAt: NOW_ISO,
      fetchedAt: NOW_ISO,
      coordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
      units: { waveHeightM: 'm' },
      uncertainty: 'Buoy',
      relevantToLiveQuery: true,
      observations: { waveHeightM: 2.2 },
      warnings: [],
      rawOutput: null,
    });
    const corr = ws.correlate({
      userQuery: 'wave height',
      missionCoordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
      requestedTimeWindow: NOW_ISO,
      nowMs: NOW_MS,
    });

    const assessment = assessVesselMissionRisk({
      vessel: makeCitedVessel({ documentedLimits: { ...makeCitedVessel().documentedLimits, maxWaveHeightM: 3.0 } }),
      mission: makeMission(),
      correlationReport: corr,
      nowMs: NOW_MS,
    });
    assert.equal(assessment.status, 'expert_review_required');
    assert.ok(assessment.conflictingEvidence.length >= 1);
    assert.ok(assessment.hazards.some((h) => h.category === 'data_conflict'));
  });

  it('4. detects documented cited limit exceedances (wind, waves, period, current, duration, distance)', () => {
    const vessel = makeCitedVessel();
    const mission = makeMission({
      destination: KAKINADA, // ~74 nm straight-line from Vizag > 25 nm limit
      departureTimeIso: '2026-12-20T06:00',
      expectedReturnTimeIso: '2026-12-20T22:00', // 16h > 12h limit
    });
    const corr = makeFreshCorrelation({
      windSpeedKn: 22, // > 18
      waveHeightM: 1.9, // > 1.5
      wavePeriodS: 4.5, // < 6
      oceanCurrentKmh: 3.8, // > 3.0
    });

    const assessment = assessVesselMissionRisk({
      vessel,
      mission,
      correlationReport: corr,
      nowMs: NOW_MS,
    });

    assert.equal(assessment.status, 'operational_limit_exceeded');
    assert.equal(assessment.safetyClearanceIssued, false);
    const exceedances = assessment.hazards.filter((h) => h.severity === 'exceedance');
    assert.equal(exceedances.length, 6);
    assert.ok(exceedances.every((h) => h.citation === 'Builder operating booklet p.12'));
  });

  it('5. flags uncited vessel limits as expert_review_required instead of silent exceedance', () => {
    const vessel = makeCitedVessel({
      documentedLimits: {
        ...makeCitedVessel().documentedLimits,
        limitSourceCitation: '',
      },
    });
    const corr = makeFreshCorrelation({ windSpeedKn: 24, waveHeightM: 2.0, wavePeriodS: 7 });

    const assessment = assessVesselMissionRisk({
      vessel,
      mission: makeMission(),
      correlationReport: corr,
      nowMs: NOW_MS,
    });

    assert.equal(assessment.status, 'expert_review_required');
    assert.equal(assessment.hazards.some((h) => h.severity === 'exceedance'), false);
    assert.ok(assessment.missingEvidence.some((m) => /citation/i.test(m)));
  });

  it('6. prioritizes official warnings and discloses equipment gaps conservatively', () => {
    const vessel = makeCitedVessel({
      communicationEquipment: [],
      navigationEquipment: [],
      safetyEquipment: [],
    });
    const corr = makeFreshCorrelation({ windSpeedKn: 24, waveHeightM: 2.1, wavePeriodS: 5 });

    const assessment = assessVesselMissionRisk({
      vessel,
      mission: makeMission(),
      correlationReport: corr,
      officialWarnings: [
        {
          id: 'w1',
          source: 'IMD Marine Bulletin',
          title: 'Squally weather warning',
          description: 'Gusty winds along Andhra Pradesh coast.',
          issuedAtUtc: NOW_ISO,
        },
      ],
      nowMs: NOW_MS,
    });

    assert.equal(assessment.status, 'official_warning_identified');
    assert.ok(assessment.hazards.some((h) => h.category === 'weather_warning'));
    assert.ok(assessment.hazards.some((h) => h.title.includes('Life jackets')));
    assert.ok(assessment.hazards.some((h) => h.title.includes('No communication equipment')));
    assert.ok(assessment.hazards.some((h) => h.title.includes('No navigation equipment')));
  });

  it('7. builds MissionDigitalTwin and compares what-if scenarios accurately', () => {
    const vessel = makeCitedVessel();
    const baselineMission = makeMission({ destination: KAKINADA });
    const baseCorr = makeFreshCorrelation({
      windSpeedKn: 14,
      waveHeightM: 1.1,
      wavePeriodS: 8,
      oceanCurrentKmh: 1.2,
    });
    const twin = buildMissionDigitalTwin(vessel, baselineMission, baseCorr, NOW_MS);
    assert.ok(twin);
    assert.ok((twin.missionSummary.straightLineDistanceNm ?? 0) > 60);
    assert.equal(twin.missionSummary.plannedDurationHours, 8);
    assert.equal(twin.environmentSnapshot.corroborationMode, 'single_source');

    const baseline = assessVesselMissionRisk({
      vessel: makeCitedVessel({
        documentedLimits: { ...makeCitedVessel().documentedLimits, maxDistanceOffshoreNm: 100 },
      }),
      mission: baselineMission,
      correlationReport: baseCorr,
      nowMs: NOW_MS,
    });
    const scenario = assessVesselMissionRisk({
      vessel: makeCitedVessel({
        documentedLimits: { ...makeCitedVessel().documentedLimits, maxDistanceOffshoreNm: 100 },
      }),
      mission: makeMission({
        destination: KAKINADA,
        departureTimeIso: '2026-12-20T06:00',
        expectedReturnTimeIso: '2026-12-20T21:00', // 15h > 12h
      }),
      correlationReport: makeFreshCorrelation({
        windSpeedKn: 20, // > 18 (+6 kn)
        waveHeightM: 1.7, // > 1.5 (+0.6 m)
        wavePeriodS: 7,
        oceanCurrentKmh: 1.8,
      }),
      nowMs: NOW_MS,
    });

    const diff = compareWhatIfScenarios('Baseline', baseline, 'Extended + rougher', scenario);
    assert.equal(diff.statusChanged, true);
    assert.equal(diff.baselineStatus, 'hazard_identified');
    assert.equal(diff.scenarioStatus, 'operational_limit_exceeded');
    assert.equal(diff.durationDeltaHours, 7);
    const windDelta = diff.environmentalDeltas.find((d) => d.label === 'Wind Speed');
    assert.equal(windDelta?.delta, 6);
    assert.ok(diff.addedHazards.length >= 2);
  });

  it('8. forwards vesselProfile and missionContext through runAutonomousPlanner to riskAssessmentAgent', async () => {
    const nowIso = new Date().toISOString();
    const vessel = makeCitedVessel({
      documentedLimits: {
        ...makeCitedVessel().documentedLimits,
        maxWaveHeightM: 1.2,
      },
    });
    const mission = makeMission({
      departureTimeIso: nowIso,
      expectedReturnTimeIso: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
    });

    const result = await runAutonomousPlanner({
      message: 'Assess risk for my vessel departing Visakhapatnam now.',
      history: [],
      detailLevel: 'detailed',
      model: 'gemini-helium',
      context: {
        locationLabel: 'Visakhapatnam',
        locationKind: 'harbour',
        harbourId: 'vizag',
        latitude: VIZAG.latitude,
        longitude: VIZAG.longitude,
        unitSystem: 'nautical',
        vesselProfile: vessel,
        missionContext: mission,
      },
      llmInvoke: async (opts) => {
        if (opts.jsonResponse) {
          return JSON.stringify({
            analysis: {
              intent: 'Vessel mission risk assessment',
              requiresLiveData: true,
              language: 'en',
              requestedLocation: 'Visakhapatnam',
              timeWindow: 'now',
              vesselContext: 'Matsya Kiran (9.5 m FRP)',
              missionPurpose: 'Coastal gillnetting',
              missingCriticalInfo: false,
              clarificationQuestions: [],
            },
            tasks: [
              {
                id: 't1',
                tool: 'get_marine_weather',
                label: 'Weather',
                purpose: 'Fetch wind and waves',
                dependsOn: [],
                inputs: { harbourId: 'vizag' },
                expectedOutput: 'Wind and waves',
              },
            ],
          });
        }
        return 'Wave height exceeds your documented limit of 1.2 m (unvalidated prototype, not a safety clearance).';
      },
      toolExecute: async (name) => ({
        output: {
          status: 'ok',
          forecastTime: nowIso,
          fetchedAtUtc: nowIso,
          timezone: 'UTC',
          requestedCoordinates: { latitude: VIZAG.latitude, longitude: VIZAG.longitude },
          current: { waveHeightM: 1.8, windSpeedKn: 14, wavePeriodS: 7 },
          nextHours: [],
          missingDataWarnings: [],
        },
        trace: {
          tool: name,
          label: 'Marine Weather',
          status: 'ok',
          summary: 'Wave 1.8 m, Wind 14 kn',
        },
        sources: ['Open-Meteo Weather & Marine APIs'],
      }),
    });

    assert.ok(result.riskAssessment, 'Expected riskAssessment on planner response');
    assert.equal(result.riskAssessment.status, 'operational_limit_exceeded');
    assert.equal(result.riskAssessment.safetyClearanceIssued, false);
    assert.ok(result.riskAssessment.hazards.some((h) => h.category === 'waves' && h.severity === 'exceedance'));
  });
});
