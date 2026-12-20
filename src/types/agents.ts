import type { PlannerAllowedTool, PlannerTaskInputs } from './assistant';

export type AgentId =
  | 'data_discovery'
  | 'weather_intelligence'
  | 'ocean_analytics'
  | 'geospatial_reasoning'
  | 'marine_advisories'
  | 'risk_assessment'
  | 'route_planning'
  | 'visualization'
  | 'reporting';

export type AgentStatus =
  | 'completed'
  | 'partial'
  | 'unavailable'
  | 'insufficient_evidence'
  | 'failed'
  | 'skipped';

export type EvidenceAvailability =
  | 'connected'
  | 'partial'
  | 'unavailable'
  | 'failed'
  | 'skipped';

export type EvidenceFreshness = 'fresh' | 'recent' | 'stale' | 'unknown';

export type TimeAlignmentStatus =
  | 'aligned'
  | 'within_tolerance'
  | 'misaligned'
  | 'unknown';

export type CorroborationMode =
  | 'none'
  | 'single_source'
  | 'multi_source_corroborated'
  | 'conflicting';

export type VariableCoverageStatus =
  | 'corroborated_multi_source'
  | 'supported_single_source'
  | 'conflicting'
  | 'stale'
  | 'misaligned_time'
  | 'spatial_mismatch'
  | 'unavailable_feed'
  | 'missing';

export interface TemporalMetadata {
  /** Time an actual instrument/satellite observed the ocean (null for pure model forecasts). */
  observationTimeUtc: string | null;
  /** Time a forecast/advisory bulletin was issued by the provider (null if provider omits it). */
  forecastIssueTimeUtc: string | null;
  /** Start/point UTC timestamp for which a forecast or advisory value is valid. */
  forecastValidTimeUtc: string | null;
  /** End UTC timestamp for validity period (null for instantaneous point). */
  validUntilUtc: string | null;
  /** Time ORCA – SAGAR retrieved the payload from the provider (UTC ISO). */
  retrievedAtUtc: string;
  /** Source timezone metadata (e.g. "Asia/Kolkata" or "GMT"). */
  sourceTimezone: string | null;
  /** Local Indian Standard Time (IST, UTC+05:30) display string for the primary timestamp. */
  displayTimeIst: string | null;
  /** UTC ISO string of the primary timestamp used for freshness/alignment checks. */
  primaryTimeUtc: string | null;
  /** Which timestamp kind primaryTimeUtc represents. */
  primaryTimeKind: 'observation' | 'forecast_valid' | 'forecast_issue' | 'none';
}

export interface EvidenceRecord {
  id: string;
  producerAgent: AgentId;
  tool: PlannerAllowedTool | 'workspace_analysis';
  variableGroup:
    | 'harbour_registry'
    | 'marine_weather'
    | 'ocean_model'
    | 'pfz_advisory'
    | 'geospatial'
    | 'risk'
    | 'route'
    | 'visualization';
  label: string;
  source: string;
  /** Underlying provider identifier used to detect duplicate/non-independent sources. */
  providerKey: string;
  /** Underlying model or dataset family identifier (e.g. "open-meteo-marine-gfs/ecmwf"). */
  modelFamily?: string;
  /** Spatial resolution description (e.g. "~0.08° (~8 km) hourly model grid"). */
  spatialResolution?: string;
  availability: EvidenceAvailability;
  freshness: EvidenceFreshness;
  /** Backward-compatible primary timestamp (UTC ISO when parseable). */
  observedAt: string | null;
  fetchedAt: string;
  /** Full Phase 9 timestamp distinction metadata. */
  temporal: TemporalMetadata;
  coordinates: { latitude: number; longitude: number } | null;
  units: Record<string, string>;
  uncertainty: string;
  relevantToLiveQuery: boolean;
  observations: Record<string, unknown>;
  warnings: string[];
  rawOutput: Record<string, unknown> | null;
}

export interface EvidenceConflict {
  id: string;
  variable: string;
  canonicalVariable?: string;
  unit: string;
  locationLabel: string;
  conflictKind: 'independent_sources' | 'intra_provider_discrepancy';
  distanceKm: number | null;
  timeDeltaHours: number | null;
  records: Array<{
    evidenceId: string;
    agentId: AgentId;
    source: string;
    providerKey: string;
    value: number;
    rawValue?: number;
    rawUnit?: string;
    observedAt: string | null;
    displayTimeIst?: string | null;
  }>;
  delta: number;
  threshold: number;
  resolutionStatus: 'unresolved';
  note: string;
}

export interface DuplicateSourceEntry {
  variable: string;
  canonicalVariable: string;
  providerKey: string;
  modelFamily: string | null;
  keptEvidenceId: string;
  duplicateEvidenceId: string;
  keptSource: string;
  duplicateSource: string;
  reason: string;
}

export interface CorrelatedObservationEntry {
  canonicalVariable: string;
  label: string;
  evidenceId: string;
  producerAgent: AgentId;
  source: string;
  providerKey: string;
  modelFamily: string | null;
  value: number;
  unit: string;
  rawValue: number;
  rawUnit: string;
  normalizedFromUnit: boolean;
  coordinates: { latitude: number; longitude: number } | null;
  distanceFromMissionKm: number | null;
  distanceFromMissionNm: number | null;
  spatialMatchStatus: 'within_tolerance' | 'spatial_mismatch' | 'unknown';
  spatialResolution: string | null;
  temporal: TemporalMetadata;
  freshness: EvidenceFreshness;
  timeAlignment: TimeAlignmentStatus;
  timeOffsetHours: number | null;
  corroborationStatus: 'single_source' | 'multi_source_corroborated' | 'conflicting';
}

export interface TemporalTrendAnalysis {
  canonicalVariable: string;
  label: string;
  unit: string;
  source: string;
  providerKey: string;
  direction: 'rising' | 'falling' | 'steady' | 'insufficient_points';
  pointsCount: number;
  startTimeUtc: string | null;
  endTimeUtc: string | null;
  startTimeIst: string | null;
  endTimeIst: string | null;
  startValue: number | null;
  endValue: number | null;
  minValue: number | null;
  maxValue: number | null;
  delta: number | null;
  ratePerHour: number | null;
  summary: string;
}

export interface RequiredVariableAssessment {
  canonicalVariable: string;
  label: string;
  status: VariableCoverageStatus;
  supportingSources: string[];
  distinctProviderKeys: string[];
  missingReason?: string;
}

export interface SpatialTemporalMissionWindow {
  rawText: string | null;
  targetStartUtc: string;
  targetEndUtc: string;
  displayWindowIst: string;
  spatialToleranceKm: number;
  temporalToleranceHours: number;
  missionLabel: string | null;
  missionCoordinates: { latitude: number; longitude: number } | null;
}

export interface EvidenceCompletenessReport {
  available: string[];
  missing: string[];
  stale: string[];
  misaligned: string[];
  spatialMismatch: string[];
  conflicting: string[];
  unavailable: string[];
  irrelevant: string[];
}

export interface SpatialTemporalCorrelationReport {
  evaluatedAtUtc: string;
  evaluatedAtIst: string;
  mission: SpatialTemporalMissionWindow;
  corroborationMode: CorroborationMode;
  independentSourceCount: number;
  distinctProviders: string[];
  duplicateRecordsExcluded: number;
  requiredVariablesSatisfied: boolean;
  requiredVariables: RequiredVariableAssessment[];
  completeness: EvidenceCompletenessReport;
  correlatedObservations: CorrelatedObservationEntry[];
  duplicateSources: DuplicateSourceEntry[];
  conflicts: EvidenceConflict[];
  trends: TemporalTrendAnalysis[];
  limitations: string[];
  disclaimer: string;
}

export interface FollowUpEvidenceRequest {
  id: string;
  requestingAgent: AgentId;
  targetAgent: AgentId;
  tool: PlannerAllowedTool;
  inputs: PlannerTaskInputs;
  reason: string;
}

export interface AgentExecutionResult {
  agentId: AgentId;
  agentName: string;
  role: string;
  status: AgentStatus;
  taskId: string;
  wave: number;
  dependsOn: string[];
  toolsInvoked: PlannerAllowedTool[];
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  inputs: PlannerTaskInputs;
  output: Record<string, unknown>;
  summary: string;
  evidenceIdsProduced: string[];
  followUpRequests: FollowUpEvidenceRequest[];
  uncertainty: string;
  limitations: string[];
  error?: string;
}

export interface EvidenceCountBreakdown {
  totalRecords: number;
  usableLiveCount: number;
  partialAcceptedCount: number;
  partialRejectedCount: number;
  staleCount: number;
  unknownTimeCount: number;
  misalignedCount: number;
  spatialMismatchCount: number;
  unavailableCount: number;
  failedCount: number;
  skippedCount: number;
  irrelevantCount: number;
}

export interface VisualizationSpec {
  type: 'hourly_trend' | 'map_marker';
  title: string;
  source: string;
  pointsCount: number;
  variables: string[];
}

export interface AgentCollaborationSummary {
  orchestrationId: string;
  status:
    | 'completed'
    | 'partial'
    | 'needs_clarification'
    | 'insufficient_evidence'
    | 'tool_failure'
    | 'budget_exhausted';
  evidence: EvidenceCountBreakdown;
  conflicts: EvidenceConflict[];
  followUpRequestsExecuted: number;
  agents: AgentExecutionResult[];
  visualizationSpecs: VisualizationSpec[];
  correlationReport?: SpatialTemporalCorrelationReport;
  notes: string[];
}

export interface AgentCatalogEntry {
  id: AgentId;
  name: string;
  responsibility: string;
  permittedTools: PlannerAllowedTool[];
  capabilitiesAvailable: boolean;
  executionMode: 'deterministic_tool' | 'deterministic_analysis';
}
