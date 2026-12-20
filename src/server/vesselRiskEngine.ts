import type { SpatialTemporalCorrelationReport } from '../types/agents';
import type {
  IdentifiedHazard,
  MissionContext,
  MissionDigitalTwin,
  OfficialWarningInput,
  RiskDecisionStatus,
  ScenarioComparisonResult,
  SupportingObservationItem,
  VesselDigitalProfile,
  VesselRiskAssessment,
} from '../types/vesselRisk';
import {
  bearingDeg,
  formatIstDisplay,
  haversineKm,
  kmToNm,
  parseTimestampToUtc,
} from './spatialTemporalEngine';

export const PROTOTYPE_RISK_NOTICE =
  'Unvalidated research prototype: vessel-specific risk assessments are NOT certified by marine surveyors or regulatory authorities and must be reviewed by qualified maritime experts before operational use.';

export const VALIDATION_REQUIREMENTS: string[] = [
  'Independent validation of vessel-specific operational envelopes by qualified naval architects or MMD/IRS surveyors.',
  'Integration of authorized live IMD cyclone, squall, and rough-sea warning feeds and port signal status.',
  'Integration of live visibility, harbour bar depth/wave-breaking, and official LAT tide tables.',
  'Multi-agency cross-validation beyond single-provider Open-Meteo model forecasts.',
];

function hasAnyDocumentedLimit(vessel: VesselDigitalProfile): boolean {
  const l = vessel.documentedLimits;
  return (
    l.maxWindSpeedKn !== null ||
    l.maxWaveHeightM !== null ||
    l.minWavePeriodS !== null ||
    l.maxCurrentSpeedKmh !== null ||
    l.maxDurationHours !== null ||
    l.maxDistanceOffshoreNm !== null
  );
}

function getPlannedDurationHours(mission: MissionContext | null): {
  depUtc: string | null;
  retUtc: string | null;
  durationHours: number | null;
  invalidOrder: boolean;
} {
  if (!mission) {
    return { depUtc: null, retUtc: null, durationHours: null, invalidOrder: false };
  }
  const depUtc = parseTimestampToUtc(mission.departureTimeIso, 'Asia/Kolkata');
  const retUtc = parseTimestampToUtc(mission.expectedReturnTimeIso, 'Asia/Kolkata');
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
    durationHours: Number((diffMs / (60 * 60 * 1000)).toFixed(2)),
    invalidOrder: false,
  };
}

export function buildMissionDigitalTwin(
  vessel: VesselDigitalProfile | null,
  mission: MissionContext | null,
  correlationReport: SpatialTemporalCorrelationReport | null,
  nowMs: number = Date.now()
): MissionDigitalTwin | null {
  if (!vessel || !mission) return null;
  const dur = getPlannedDurationHours(mission);
  const dest = mission.destination;
  const distKm = dest
    ? Number(
        haversineKm(
          mission.departure.latitude,
          mission.departure.longitude,
          dest.latitude,
          dest.longitude
        ).toFixed(2)
      )
    : null;
  const brg = dest
    ? bearingDeg(
        mission.departure.latitude,
        mission.departure.longitude,
        dest.latitude,
        dest.longitude
      )
    : null;

  return {
    createdAtUtc: new Date(nowMs).toISOString(),
    vesselSummary: {
      name: vessel.name.trim() || 'Unnamed vessel',
      category: vessel.category,
      lengthM: vessel.lengthM,
      beamM: vessel.beamM,
      draftM: vessel.draftM,
      engineCapacityHp: vessel.engineCapacityHp,
      crewSize: vessel.crewSize,
      fuelCapacityL: vessel.fuelCapacityL,
      hasDocumentedLimits: hasAnyDocumentedLimit(vessel),
      limitSourceCitation: vessel.documentedLimits.limitSourceCitation.trim() || null,
    },
    missionSummary: {
      departureLabel: mission.departure.label,
      departureCoordinates: {
        latitude: mission.departure.latitude,
        longitude: mission.departure.longitude,
      },
      destinationLabel: dest ? dest.label : null,
      destinationCoordinates: dest
        ? { latitude: dest.latitude, longitude: dest.longitude }
        : null,
      straightLineDistanceKm: distKm,
      straightLineDistanceNm: distKm !== null ? Number(kmToNm(distKm).toFixed(2)) : null,
      bearingDeg: brg,
      missionPurpose: mission.missionPurpose.trim() || 'Not specified',
      departureTimeUtc: dur.depUtc,
      departureTimeIst: formatIstDisplay(dur.depUtc),
      expectedReturnTimeUtc: dur.retUtc,
      expectedReturnTimeIst: formatIstDisplay(dur.retUtc),
      plannedDurationHours: dur.durationHours,
    },
    environmentSnapshot: {
      corroborationMode: correlationReport?.corroborationMode ?? 'none',
      independentSourceCount: correlationReport?.independentSourceCount ?? 0,
      observationCount: correlationReport?.correlatedObservations.length ?? 0,
      keyConditions: (correlationReport?.correlatedObservations ?? []).map((obs) => ({
        label: obs.label,
        value: obs.value,
        unit: obs.unit,
        source: obs.source,
        temporal: obs.temporal,
      })),
    },
  };
}

export interface AssessVesselMissionRiskParams {
  vessel: VesselDigitalProfile | null;
  mission: MissionContext | null;
  correlationReport: SpatialTemporalCorrelationReport | null;
  officialWarnings?: OfficialWarningInput[];
  nowMs?: number;
}

/**
 * Deterministic, explainable vessel-specific and mission-specific risk assessment engine.
 * - Never invents universal safety thresholds for vessel categories.
 * - Never issues definitive offshore safety clearance.
 * - Never fabricates risk percentages, confidence scores, or official warnings.
 */
export function assessVesselMissionRisk({
  vessel,
  mission,
  correlationReport,
  officialWarnings = [],
  nowMs = Date.now(),
}: AssessVesselMissionRiskParams): VesselRiskAssessment {
  const evaluatedAtUtc = new Date(nowMs).toISOString();
  const evaluatedAtIst = formatIstDisplay(evaluatedAtUtc) ?? evaluatedAtUtc;

  const hazards: IdentifiedHazard[] = [];
  const missingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];
  const recommendedPrecautions: string[] = [];
  const limitations: string[] = [
    PROTOTYPE_RISK_NOTICE,
    'No universal vessel-category safety thresholds are assumed; only explicitly supplied, cited operational limits are evaluated.',
    'Live visibility, harbour bar conditions, official port LAT tide tables, and IMD live cyclone/warning feeds are not connected.',
  ];

  let hazardSeq = 0;
  const pushHazard = (h: Omit<IdentifiedHazard, 'id'>) => {
    hazardSeq += 1;
    hazards.push({ ...h, id: `haz_${hazardSeq}` });
  };

  // --- 1. Official warnings (highest conservative priority) ---
  let hasOfficialWarning = false;
  for (const w of officialWarnings) {
    hasOfficialWarning = true;
    pushHazard({
      category: 'weather_warning',
      severity: 'warning',
      title: w.title,
      detail: w.description,
      observedValue: null,
      thresholdValue: null,
      unit: null,
      source: w.source,
      timestampUtc: w.issuedAtUtc,
      displayTimeIst: formatIstDisplay(w.issuedAtUtc),
    });
  }
  if (!hasOfficialWarning) {
    missingEvidence.push('Live official IMD cyclone / rough-sea warning feed (not connected)');
  }

  // --- 2. Supporting observations & source/timestamp ledger ---
  const correlated = correlationReport?.correlatedObservations ?? [];
  const supportingObservations: SupportingObservationItem[] = correlated.map((o) => ({
    variable: o.canonicalVariable,
    label: o.label,
    value: o.value,
    unit: o.unit,
    source: o.source,
    providerKey: o.providerKey,
    timestampUtc: o.temporal.primaryTimeUtc,
    displayTimeIst: o.temporal.displayTimeIst,
    distanceFromMissionKm: o.distanceFromMissionKm,
    corroborationStatus: o.corroborationStatus,
  }));

  const seenSourceKeys = new Set<string>();
  const dataSourcesAndTimestamps: VesselRiskAssessment['dataSourcesAndTimestamps'] = [];
  for (const o of correlated) {
    const key = `${o.source}|${o.temporal.primaryTimeUtc ?? ''}`;
    if (seenSourceKeys.has(key)) continue;
    seenSourceKeys.add(key);
    dataSourcesAndTimestamps.push({
      source: o.source,
      providerKey: o.providerKey,
      primaryTimeUtc: o.temporal.primaryTimeUtc,
      displayTimeIst: o.temporal.displayTimeIst,
      retrievedAtUtc: o.temporal.retrievedAtUtc,
    });
  }

  // --- 3. Conflicts from spatial-temporal correlation ---
  const conflicts = correlationReport?.conflicts ?? [];
  for (const c of conflicts) {
    conflictingEvidence.push(c.note);
    pushHazard({
      category: 'data_conflict',
      severity: 'caution',
      title: `Unresolved conflict: ${c.variable}`,
      detail: c.note,
      observedValue: c.delta,
      thresholdValue: c.threshold,
      unit: c.unit,
      source: c.records.map((r) => r.source).join(' vs '),
      timestampUtc: c.records[0]?.observedAt ?? null,
      displayTimeIst: c.records[0]?.displayTimeIst ?? null,
    });
  }

  // --- 4. Vessel profile completeness check ---
  const hasVesselProfile = Boolean(vessel && (vessel.category !== 'unspecified' || vessel.name.trim()));
  let limitsConfigured = false;
  let limitsCited = false;
  let hasLimitExceeded = false;
  let needsExpertReview = false;

  if (!vessel || !hasVesselProfile) {
    missingEvidence.push('Vessel Digital Profile (vessel category/name and specifications not provided)');
  } else {
    if (vessel.lengthM === null) missingEvidence.push('Vessel length (m)');
    if (vessel.engineCapacityHp === null && vessel.category !== 'non_motorized') {
      missingEvidence.push('Engine capacity (HP)');
    }
    if (vessel.crewSize === null) missingEvidence.push('Crew size');
    if (vessel.fuelCapacityL === null && vessel.category !== 'non_motorized') {
      missingEvidence.push('Fuel capacity (L)');
    }

    limitsConfigured = hasAnyDocumentedLimit(vessel);
    limitsCited = vessel.documentedLimits.limitSourceCitation.trim().length > 0;

    if (!limitsConfigured) {
      missingEvidence.push(
        'Documented vessel operational limits (no universal category thresholds are assumed)'
      );
    } else if (!limitsCited) {
      needsExpertReview = true;
      missingEvidence.push(
        'Source citation for vessel operational limits (unverified thresholds require expert review)'
      );
    }
  }

  // --- 5. Mission context & duration check ---
  const durationInfo = getPlannedDurationHours(mission);
  if (!mission) {
    missingEvidence.push('Mission context (departure, destination, purpose, and time window)');
  } else {
    if (durationInfo.invalidOrder) {
      needsExpertReview = true;
      pushHazard({
        category: 'mission_duration',
        severity: 'caution',
        title: 'Invalid mission time window',
        detail: 'Expected return time is earlier than or equal to departure time.',
        observedValue: null,
        thresholdValue: null,
        unit: 'h',
        source: 'Mission form input',
        timestampUtc: durationInfo.depUtc,
        displayTimeIst: formatIstDisplay(durationInfo.depUtc),
      });
    } else if (durationInfo.durationHours === null) {
      missingEvidence.push('Expected departure and return timestamps for mission duration check');
    } else if (
      vessel &&
      vessel.documentedLimits.maxDurationHours !== null &&
      durationInfo.durationHours > vessel.documentedLimits.maxDurationHours
    ) {
      if (limitsCited) {
        hasLimitExceeded = true;
      } else {
        needsExpertReview = true;
      }
      pushHazard({
        category: 'mission_duration',
        severity: limitsCited ? 'exceedance' : 'caution',
        title: 'Planned mission duration exceeds documented limit',
        detail: `Planned duration (${durationInfo.durationHours} h) exceeds supplied limit (${vessel.documentedLimits.maxDurationHours} h).`,
        observedValue: durationInfo.durationHours,
        thresholdValue: vessel.documentedLimits.maxDurationHours,
        unit: 'h',
        source: 'Mission context vs Vessel Digital Profile',
        timestampUtc: durationInfo.depUtc,
        displayTimeIst: formatIstDisplay(durationInfo.depUtc),
        citation: vessel.documentedLimits.limitSourceCitation.trim() || undefined,
      });
    }
  }

  // --- 6. Environmental evidence checks (strictly via Phase 9 correlation report) ---
  const findObs = (canonical: string) =>
    correlated.find((o) => o.canonicalVariable === canonical);

  const windObs = findObs('windSpeed');
  const waveObs = findObs('waveHeight');
  const periodObs = findObs('wavePeriod');
  const currentObs = findObs('oceanCurrentSpeed');
  const visibilityObs = findObs('visibility');

  if (!correlationReport) {
    missingEvidence.push('Fresh, mission-aligned live marine weather / ocean observations');
  } else {
    if (correlationReport.completeness.stale.length > 0) {
      missingEvidence.push(
        `Excluded stale observations: ${correlationReport.completeness.stale.join('; ')}`
      );
    }
    if (correlationReport.completeness.misaligned.length > 0) {
      missingEvidence.push(
        `Excluded time-misaligned forecasts: ${correlationReport.completeness.misaligned.join('; ')}`
      );
    }
    if (correlationReport.completeness.spatialMismatch.length > 0) {
      missingEvidence.push(
        `Excluded spatially distant records: ${correlationReport.completeness.spatialMismatch.join('; ')}`
      );
    }
    if (correlated.length === 0) {
      missingEvidence.push('Fresh, mission-aligned live marine weather / ocean observations');
    } else {
      if (!windObs) missingEvidence.push('Aligned wind speed observation/forecast');
      if (!waveObs) missingEvidence.push('Aligned wave height observation/forecast');
      if (!currentObs) missingEvidence.push('Aligned ocean current forecast');
      if (!visibilityObs) {
        missingEvidence.push('Live horizontal visibility data (not connected in free forecast feed)');
        pushHazard({
          category: 'visibility',
          severity: 'unknown',
          title: 'Visibility data unavailable',
          detail: 'No live visibility observation is connected; visually verify fog/rain/squall visibility at harbour before sailing.',
          observedValue: null,
          thresholdValue: null,
          unit: 'km',
          source: 'ORCA – SAGAR feed audit',
          timestampUtc: null,
          displayTimeIst: null,
        });
      }
    }
  }

  // Evaluate ONLY explicitly documented operational limits (never invent defaults!)
  if (vessel && limitsConfigured) {
    const limits = vessel.documentedLimits;
    const citation = limits.limitSourceCitation.trim() || undefined;
    const sev = limitsCited ? 'exceedance' : 'caution';

    const checkMax = (
      obs: typeof windObs,
      limit: number | null,
      category: IdentifiedHazard['category'],
      label: string
    ) => {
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
          title: `${label} exceeds ${limitsCited ? 'documented' : 'uncited'} vessel limit`,
          detail: `${label} is ${obs.value} ${obs.unit}, exceeding supplied limit of ${limit} ${obs.unit}${
            limitsCited ? ` (source: ${citation}).` : ' (citation missing — requires expert verification).'
          }`,
          observedValue: obs.value,
          thresholdValue: limit,
          unit: obs.unit,
          source: obs.source,
          timestampUtc: obs.temporal.primaryTimeUtc,
          displayTimeIst: obs.temporal.displayTimeIst,
          citation,
        });
      }
    };

    checkMax(windObs, limits.maxWindSpeedKn, 'wind', 'Wind speed');
    checkMax(waveObs, limits.maxWaveHeightM, 'waves', 'Wave height');
    checkMax(currentObs, limits.maxCurrentSpeedKmh, 'currents', 'Ocean current speed');

    if (periodObs && limits.minWavePeriodS !== null && periodObs.value < limits.minWavePeriodS) {
      if (limitsCited) {
        hasLimitExceeded = true;
      } else {
        needsExpertReview = true;
      }
      pushHazard({
        category: 'waves',
        severity: sev,
        title: `Wave period below ${limitsCited ? 'documented' : 'uncited'} vessel limit`,
        detail: `Wave period is ${periodObs.value} ${periodObs.unit}, below supplied minimum of ${limits.minWavePeriodS} ${periodObs.unit} (shorter, steeper wave periods).`,
        observedValue: periodObs.value,
        thresholdValue: limits.minWavePeriodS,
        unit: periodObs.unit,
        source: periodObs.source,
        timestampUtc: periodObs.temporal.primaryTimeUtc,
        displayTimeIst: periodObs.temporal.displayTimeIst,
        citation,
      });
    }

    if (
      mission?.destination &&
      limits.maxDistanceOffshoreNm !== null
    ) {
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
          category: 'equipment_limitation',
          severity: sev,
          title: 'Straight-line mission leg exceeds documented distance limit',
          detail: `Straight-line distance (${distNm} nm) exceeds supplied vessel distance limit (${limits.maxDistanceOffshoreNm} nm).`,
          observedValue: distNm,
          thresholdValue: limits.maxDistanceOffshoreNm,
          unit: 'nm',
          source: 'Mission geometry vs Vessel Digital Profile',
          timestampUtc: null,
          displayTimeIst: null,
          citation,
        });
      }
    }
  }

  // --- 7. Equipment gap disclosures (factual only, no invented regulatory ratings) ---
  if (vessel && hasVesselProfile) {
    const hasComm = vessel.communicationEquipment.length > 0;
    const hasVhf = vessel.communicationEquipment.includes('vhf_radio');
    const hasLifeJackets = vessel.safetyEquipment.includes('life_jackets');
    const hasNav = vessel.navigationEquipment.length > 0;

    if (!hasLifeJackets) {
      pushHazard({
        category: 'equipment_limitation',
        severity: 'caution',
        title: 'Life jackets not recorded in vessel profile',
        detail: 'Confirm serviceable life jackets for every crew member before departure.',
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: 'Vessel Digital Profile',
        timestampUtc: null,
        displayTimeIst: null,
      });
    }
    if (!hasComm || !hasVhf) {
      pushHazard({
        category: 'equipment_limitation',
        severity: 'caution',
        title: !hasComm
          ? 'No communication equipment recorded'
          : 'VHF marine radio (Ch 16) not recorded',
        detail:
          'Verify reliable marine communication (VHF Ch 16 / Coast Guard 1554 reachability) before leaving harbour.',
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: 'Vessel Digital Profile',
        timestampUtc: null,
        displayTimeIst: null,
      });
    }
    if (!hasNav) {
      pushHazard({
        category: 'equipment_limitation',
        severity: 'caution',
        title: 'No navigation equipment recorded',
        detail: 'Verify compass, GPS, or backup navigation instruments prior to departure.',
        observedValue: null,
        thresholdValue: null,
        unit: null,
        source: 'Vessel Digital Profile',
        timestampUtc: null,
        displayTimeIst: null,
      });
    }
  }

  if (conflicts.length > 0) {
    needsExpertReview = true;
  }

  // --- 8. Conservative decision-support status (NEVER issues safety clearance) ---
  let status: RiskDecisionStatus;
  let statusSummary: string;

  if (hasOfficialWarning) {
    status = 'official_warning_identified';
    statusSummary =
      'Official marine warning identified. Review the official advisory directly and consult harbour authorities before any departure.';
  } else if (hasLimitExceeded) {
    status = 'operational_limit_exceeded';
    statusSummary =
      'One or more documented, cited vessel operational limits are exceeded by available forecast conditions or planned mission parameters.';
  } else if (needsExpertReview) {
    status = 'expert_review_required';
    statusSummary =
      'Unresolved data conflicts, invalid mission timing, or uncited vessel thresholds require qualified maritime expert review.';
  } else if (!hasVesselProfile || !limitsConfigured || !correlationReport || correlated.length === 0) {
    status = 'insufficient_evidence';
    statusSummary =
      'Insufficient verified evidence to evaluate vessel-specific operational limits. No safety clearance or risk score is issued.';
  } else {
    status = 'hazard_identified';
    statusSummary =
      'No supplied cited operational limits were exceeded, but data gaps (official warning/visibility feeds) or equipment disclosures remain. This is NOT a safety clearance.';
  }

  // --- 9. Factual precautions ---
  recommendedPrecautions.push(
    'Confirm current IMD marine bulletins, INCOIS advisories, and local harbour warning signals before sailing.'
  );
  if (hasLimitExceeded || hasOfficialWarning) {
    recommendedPrecautions.push(
      'Consult experienced harbour authorities and consider postponing departure or shortening the mission window.'
    );
  }
  if (conflicts.length > 0) {
    recommendedPrecautions.push(
      'Cross-check conflicting source values against harbour observations or official bulletins before deciding.'
    );
  }
  if (!limitsConfigured) {
    recommendedPrecautions.push(
      'Record your vessel’s builder/surveyor-documented operating limits with source citations in the Vessel Digital Profile.'
    );
  }
  recommendedPrecautions.push(
    'File your departure and expected return plan with a trusted shore contact and keep Coast Guard helpline 1554 / VHF Ch 16 ready.'
  );

  if (correlationReport?.corroborationMode === 'single_source') {
    limitations.push(
      'Environmental assessment relies on a single underlying forecast provider (no independent cross-agency corroboration connected).'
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
    validationRequirements: VALIDATION_REQUIREMENTS,
  };
}

/**
 * Compares two real deterministic assessments (baseline vs modified what-if scenario).
 * Never invents numbers or risk percentages.
 */
export function compareWhatIfScenarios(
  baselineLabel: string,
  baseline: VesselRiskAssessment,
  scenarioLabel: string,
  scenario: VesselRiskAssessment
): ScenarioComparisonResult {
  const baseHazardTitles = new Set(baseline.hazards.map((h) => h.title));
  const scenHazardTitles = new Set(scenario.hazards.map((h) => h.title));

  const addedHazards = scenario.hazards
    .map((h) => h.title)
    .filter((t) => !baseHazardTitles.has(t));
  const resolvedHazards = baseline.hazards
    .map((h) => h.title)
    .filter((t) => !scenHazardTitles.has(t));

  const trackedVars: Array<{ key: string; label: string; unit: string }> = [
    { key: 'windSpeed', label: 'Wind Speed', unit: 'kn' },
    { key: 'waveHeight', label: 'Wave Height', unit: 'm' },
    { key: 'wavePeriod', label: 'Wave Period', unit: 's' },
    { key: 'oceanCurrentSpeed', label: 'Ocean Current', unit: 'km/h' },
  ];

  const environmentalDeltas = trackedVars.map(({ key, label, unit }) => {
    const b = baseline.supportingObservations.find((o) => o.variable === key)?.value ?? null;
    const s = scenario.supportingObservations.find((o) => o.variable === key)?.value ?? null;
    return {
      label,
      unit,
      baselineValue: b,
      scenarioValue: s,
      delta: b !== null && s !== null ? Number((s - b).toFixed(2)) : null,
    };
  });

  const baseDur = baseline.digitalTwin?.missionSummary.plannedDurationHours ?? null;
  const scenDur = scenario.digitalTwin?.missionSummary.plannedDurationHours ?? null;
  const durationDeltaHours =
    baseDur !== null && scenDur !== null ? Number((scenDur - baseDur).toFixed(2)) : null;

  const statusChanged = baseline.status !== scenario.status;
  const summary = statusChanged
    ? `Status changed from "${baseline.status.replace(/_/g, ' ')}" to "${scenario.status.replace(/_/g, ' ')}". Added ${addedHazards.length} hazard(s), resolved ${resolvedHazards.length}.`
    : `Status remains "${scenario.status.replace(/_/g, ' ')}". Added ${addedHazards.length} hazard(s), resolved ${resolvedHazards.length}.`;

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
    disclaimer:
      'What-if comparison reflects retrieved forecast data and supplied vessel inputs only. Neither scenario represents offshore safety clearance.',
  };
}
