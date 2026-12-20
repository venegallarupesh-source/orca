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
  availability: EvidenceAvailability;
  freshness: EvidenceFreshness;
  observedAt: string | null;
  fetchedAt: string;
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
  unit: string;
  locationLabel: string;
  records: Array<{
    evidenceId: string;
    agentId: AgentId;
    source: string;
    value: number;
    observedAt: string | null;
  }>;
  delta: number;
  threshold: number;
  resolutionStatus: 'unresolved';
  note: string;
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
