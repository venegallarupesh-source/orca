import type {
  AgentCatalogEntry,
  AgentCollaborationSummary,
  SpatialTemporalCorrelationReport,
} from './agents';
import type {
  MissionContext,
  VesselDigitalProfile,
  VesselRiskAssessment,
} from './vesselRisk';

export type AssistantDetailLevel = 'simple' | 'detailed';

export type AssistantToolStatus = 'ok' | 'unavailable' | 'error';

export type GeminiAuthStatus = 'unconfigured' | 'unchecked' | 'verified' | 'failed';

export type PlannerAllowedTool =
  | 'list_indian_harbours'
  | 'get_marine_weather'
  | 'get_ocean_intelligence'
  | 'get_pfz_advisory';

export type PlannerTaskStatus =
  | 'planned'
  | 'running'
  | 'completed'
  | 'partial'
  | 'unavailable'
  | 'failed'
  | 'skipped';

export type ExecutionRunStatus =
  | 'completed'
  | 'partial'
  | 'needs_clarification'
  | 'tool_failure'
  | 'budget_exhausted';

export interface AssistantToolTrace {
  tool: string;
  label: string;
  status: AssistantToolStatus;
  summary: string;
  timestamp?: string;
}

export interface PlannerTaskInputs {
  harbourId?: string;
  latitude?: number;
  longitude?: number;
  state?: string;
  priorityRegionOnly?: boolean;
  harbourQuery?: string;
}

export interface PlannerTaskStep {
  id: string;
  tool: PlannerAllowedTool;
  label: string;
  purpose: string;
  dependsOn: string[];
  inputs: PlannerTaskInputs;
  expectedOutput: string;
}

export interface PlannerIntentAnalysis {
  intent: string;
  requiresLiveData: boolean;
  language: string;
  requestedLocation: string | null;
  timeWindow: string | null;
  vesselContext: string | null;
  missionPurpose: string | null;
  missingCriticalInfo: boolean;
  clarificationQuestions: string[];
}

export interface ExecutedTaskRecord {
  id: string;
  tool: PlannerAllowedTool;
  label: string;
  purpose: string;
  dependsOn: string[];
  status: PlannerTaskStatus;
  round: number;
  wave: number;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  inputs: PlannerTaskInputs;
  summary: string;
  dataAvailability: 'connected' | 'partial' | 'unavailable' | 'failed' | 'skipped';
  coordinates?: { latitude: number; longitude: number } | null;
  source?: string;
  timestamp?: string;
  error?: string;
  replannedFrom?: string;
}

export interface ExecutionSummary {
  planId: string;
  status: ExecutionRunStatus;
  intent: string;
  requiresLiveData: boolean;
  detectedLanguage: string;
  requestedLocation: string | null;
  timeWindow: string | null;
  missionPurpose: string | null;
  vesselContext: string | null;
  tasksPlanned: number;
  tasksExecuted: number;
  tasksSucceeded: number;
  tasksPartial: number;
  tasksUnavailable: number;
  tasksFailed: number;
  tasksSkipped: number;
  replanCount: number;
  llmCallsUsed: number;
  maxLlmCalls: number;
  toolCallsUsed: number;
  maxToolCalls: number;
  totalDurationMs: number;
  budgetExhausted: boolean;
  evidenceSources: string[];
  tasks: ExecutedTaskRecord[];
  notes: string[];
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  detailLevel?: AssistantDetailLevel;
  toolsUsed?: AssistantToolTrace[];
  sources?: string[];
  executionSummary?: ExecutionSummary;
  collaborationSummary?: AgentCollaborationSummary;
  correlationReport?: SpatialTemporalCorrelationReport;
  riskAssessment?: VesselRiskAssessment;
  error?: boolean;
}

export interface AssistantActiveContext {
  locationLabel: string;
  locationKind: 'harbour' | 'gps' | 'point';
  harbourId?: string;
  latitude: number;
  longitude: number;
  unitSystem: 'nautical' | 'metric';
  vesselContext?: string;
  vesselProfile?: VesselDigitalProfile;
  missionContext?: MissionContext;
}

export interface AssistantHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantRequestPayload {
  message: string;
  history: AssistantHistoryTurn[];
  detailLevel: AssistantDetailLevel;
  context?: AssistantActiveContext;
}

export interface AssistantResponsePayload {
  reply: string;
  detailLevel: AssistantDetailLevel;
  toolsUsed: AssistantToolTrace[];
  sources: string[];
  executionSummary?: ExecutionSummary;
  collaborationSummary?: AgentCollaborationSummary;
  correlationReport?: SpatialTemporalCorrelationReport;
  riskAssessment?: VesselRiskAssessment;
  timestamp: string;
  model: string;
}

export interface PlannerLimitsInfo {
  maxTasks: number;
  maxToolCalls: number;
  maxReplanRounds: number;
  maxLlmCalls: number;
  toolTimeoutMs: number;
  totalTimeoutMs: number;
}

export interface AssistantStatusResponse {
  configured: boolean;
  authStatus: GeminiAuthStatus;
  modelAvailable: boolean | null;
  authMessage?: string;
  model: string;
  prototype: boolean;
  supportedLanguages: string[];
  connectedFeeds: string[];
  unavailableFeeds: string[];
  plannerLimits: PlannerLimitsInfo;
  agentCatalog: AgentCatalogEntry[];
}
