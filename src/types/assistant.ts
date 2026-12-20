export type AssistantDetailLevel = 'simple' | 'detailed';

export type AssistantToolStatus = 'ok' | 'unavailable' | 'error';

export interface AssistantToolTrace {
  tool: string;
  label: string;
  status: AssistantToolStatus;
  summary: string;
  timestamp?: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  detailLevel?: AssistantDetailLevel;
  toolsUsed?: AssistantToolTrace[];
  sources?: string[];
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
  timestamp: string;
  model: string;
}

export interface AssistantStatusResponse {
  configured: boolean;
  model: string;
  prototype: boolean;
  supportedLanguages: string[];
  connectedFeeds: string[];
  unavailableFeeds: string[];
}
