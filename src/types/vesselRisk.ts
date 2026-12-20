import type { CorroborationMode, TemporalMetadata } from './agents';

export type VesselCategory =
  | 'non_motorized'
  | 'motorized_frp'
  | 'mechanized_trawler'
  | 'gillnetter'
  | 'longliner'
  | 'other'
  | 'unspecified';

export type EquipmentKey =
  | 'vhf_radio'
  | 'ais_transponder'
  | 'mobile_phone'
  | 'epirb_plb'
  | 'satellite_phone'
  | 'gps_unit'
  | 'magnetic_compass'
  | 'chartplotter'
  | 'depth_sounder'
  | 'radar'
  | 'life_jackets'
  | 'lifebuoy'
  | 'distress_flares'
  | 'first_aid_kit'
  | 'fire_extinguisher'
  | 'bilge_pump';

export interface DocumentedOperationalLimits {
  maxWindSpeedKn: number | null;
  maxWaveHeightM: number | null;
  minWavePeriodS: number | null;
  maxCurrentSpeedKmh: number | null;
  maxDurationHours: number | null;
  maxDistanceOffshoreNm: number | null;
  /** Traceable source (e.g., builder manual, MMD/IRS certificate, owner operating sheet). */
  limitSourceCitation: string;
}

export interface VesselDigitalProfile {
  name: string;
  category: VesselCategory;
  lengthM: number | null;
  beamM: number | null;
  draftM: number | null;
  engineCapacityHp: number | null;
  crewSize: number | null;
  fuelCapacityL: number | null;
  communicationEquipment: EquipmentKey[];
  navigationEquipment: EquipmentKey[];
  safetyEquipment: EquipmentKey[];
  documentedLimits: DocumentedOperationalLimits;
  updatedAt?: string;
}

export interface MissionLocationRef {
  harbourId?: string;
  label: string;
  latitude: number;
  longitude: number;
}

export interface MissionContext {
  departure: MissionLocationRef;
  destination: MissionLocationRef | null;
  missionPurpose: string;
  departureTimeIso: string | null;
  expectedReturnTimeIso: string | null;
  notes?: string;
}

export type RiskDecisionStatus =
  | 'insufficient_evidence'
  | 'hazard_identified'
  | 'official_warning_identified'
  | 'operational_limit_exceeded'
  | 'expert_review_required';

export type HazardCategory =
  | 'wind'
  | 'waves'
  | 'currents'
  | 'visibility'
  | 'weather_warning'
  | 'equipment_limitation'
  | 'mission_duration'
  | 'data_conflict'
  | 'missing_data';

export type HazardSeverity = 'exceedance' | 'warning' | 'caution' | 'unknown';

export interface IdentifiedHazard {
  id: string;
  category: HazardCategory;
  severity: HazardSeverity;
  title: string;
  detail: string;
  observedValue: number | null;
  thresholdValue: number | null;
  unit: string | null;
  source: string;
  timestampUtc: string | null;
  displayTimeIst: string | null;
  citation?: string;
}

export interface OfficialWarningInput {
  id: string;
  source: string;
  title: string;
  description: string;
  issuedAtUtc: string;
  validUntilUtc?: string | null;
}

export interface SupportingObservationItem {
  variable: string;
  label: string;
  value: number;
  unit: string;
  source: string;
  providerKey: string;
  timestampUtc: string | null;
  displayTimeIst: string | null;
  distanceFromMissionKm: number | null;
  corroborationStatus: string;
}

export interface MissionDigitalTwin {
  createdAtUtc: string;
  vesselSummary: {
    name: string;
    category: VesselCategory;
    lengthM: number | null;
    beamM: number | null;
    draftM: number | null;
    engineCapacityHp: number | null;
    crewSize: number | null;
    fuelCapacityL: number | null;
    hasDocumentedLimits: boolean;
    limitSourceCitation: string | null;
  };
  missionSummary: {
    departureLabel: string;
    departureCoordinates: { latitude: number; longitude: number };
    destinationLabel: string | null;
    destinationCoordinates: { latitude: number; longitude: number } | null;
    straightLineDistanceKm: number | null;
    straightLineDistanceNm: number | null;
    bearingDeg: number | null;
    missionPurpose: string;
    departureTimeUtc: string | null;
    departureTimeIst: string | null;
    expectedReturnTimeUtc: string | null;
    expectedReturnTimeIst: string | null;
    plannedDurationHours: number | null;
  };
  environmentSnapshot: {
    corroborationMode: CorroborationMode;
    independentSourceCount: number;
    observationCount: number;
    keyConditions: Array<{
      label: string;
      value: number;
      unit: string;
      source: string;
      temporal: TemporalMetadata;
    }>;
  };
}

export interface VesselRiskAssessment {
  prototypeNotice: string;
  safetyClearanceIssued: false;
  evaluatedAtUtc: string;
  evaluatedAtIst: string;
  status: RiskDecisionStatus;
  statusSummary: string;
  vesselContext: VesselDigitalProfile | null;
  missionContext: MissionContext | null;
  digitalTwin: MissionDigitalTwin | null;
  hazards: IdentifiedHazard[];
  supportingObservations: SupportingObservationItem[];
  dataSourcesAndTimestamps: Array<{
    source: string;
    providerKey: string;
    primaryTimeUtc: string | null;
    displayTimeIst: string | null;
    retrievedAtUtc: string;
  }>;
  missingEvidence: string[];
  conflictingEvidence: string[];
  recommendedPrecautions: string[];
  limitations: string[];
  validationRequirements: string[];
}

export interface WhatIfScenarioInput {
  label: string;
  departureTimeIso?: string | null;
  expectedReturnTimeIso?: string | null;
  departure?: MissionLocationRef;
  destination?: MissionLocationRef | null;
  vesselOverrides?: Partial<VesselDigitalProfile>;
  documentedLimitOverrides?: Partial<DocumentedOperationalLimits>;
}

export interface ScenarioComparisonResult {
  baselineLabel: string;
  scenarioLabel: string;
  baselineStatus: RiskDecisionStatus;
  scenarioStatus: RiskDecisionStatus;
  statusChanged: boolean;
  addedHazards: string[];
  resolvedHazards: string[];
  environmentalDeltas: Array<{
    label: string;
    unit: string;
    baselineValue: number | null;
    scenarioValue: number | null;
    delta: number | null;
  }>;
  durationDeltaHours: number | null;
  summary: string;
  disclaimer: string;
}

export const EMPTY_VESSEL_PROFILE: VesselDigitalProfile = {
  name: '',
  category: 'unspecified',
  lengthM: null,
  beamM: null,
  draftM: null,
  engineCapacityHp: null,
  crewSize: null,
  fuelCapacityL: null,
  communicationEquipment: [],
  navigationEquipment: [],
  safetyEquipment: [],
  documentedLimits: {
    maxWindSpeedKn: null,
    maxWaveHeightM: null,
    minWavePeriodS: null,
    maxCurrentSpeedKmh: null,
    maxDurationHours: null,
    maxDistanceOffshoreNm: null,
    limitSourceCitation: '',
  },
};

export const EQUIPMENT_LABELS: Record<EquipmentKey, string> = {
  vhf_radio: 'VHF marine radio (Ch 16)',
  ais_transponder: 'AIS transponder',
  mobile_phone: 'Mobile phone (waterproof pouch)',
  epirb_plb: 'EPIRB / PLB beacon',
  satellite_phone: 'Satellite phone',
  gps_unit: 'GPS receiver',
  magnetic_compass: 'Magnetic compass',
  chartplotter: 'Chartplotter',
  depth_sounder: 'Depth sounder / echo sounder',
  radar: 'Marine radar',
  life_jackets: 'Life jackets (all crew)',
  lifebuoy: 'Lifebuoy ring',
  distress_flares: 'Distress flares / signal kit',
  first_aid_kit: 'First aid kit',
  fire_extinguisher: 'Fire extinguisher',
  bilge_pump: 'Bilge pump',
};

export const VESSEL_CATEGORY_LABELS: Record<VesselCategory, string> = {
  unspecified: 'Not specified',
  non_motorized: 'Non-motorized craft',
  motorized_frp: 'Motorized FRP boat',
  mechanized_trawler: 'Mechanized trawler',
  gillnetter: 'Gillnetter',
  longliner: 'Longliner',
  other: 'Other vessel type',
};
