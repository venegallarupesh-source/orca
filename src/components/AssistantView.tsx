import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Database,
  Loader2,
  MapPin,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { STATIC_REFERENCE_TOPICS } from '../data/platformContent';
import { formatCoordinates } from '../services/marineWeatherService';
import type {
  AgentCollaborationSummary,
  AgentExecutionResult,
  SpatialTemporalCorrelationReport,
  VariableCoverageStatus,
} from '../types/agents';
import type {
  AssistantDetailLevel,
  AssistantMessage,
  AssistantResponsePayload,
  AssistantStatusResponse,
  ExecutedTaskRecord,
  ExecutionSummary,
} from '../types/assistant';
import type { ActiveLocation, AppView, UnitSystem } from '../types/navigation';
import type {
  MissionContext,
  RiskDecisionStatus,
  VesselDigitalProfile,
  VesselRiskAssessment,
} from '../types/vesselRisk';
import { VESSEL_CATEGORY_LABELS } from '../types/vesselRisk';
import { ConnectionNotice } from './ConnectionNotice';

const HISTORY_STORAGE_KEY = 'orca-sagar-assistant-history';
const VESSEL_STORAGE_KEY = 'orca-sagar-assistant-vessel';
const DETAIL_STORAGE_KEY = 'orca-sagar-assistant-detail';
const MAX_LOCAL_MESSAGES = 40;
const MAX_MANUAL_RETRIES = 2;

const STARTER_PROMPTS: Array<{ label: string; lang: string; prompt: string }> = [
  {
    label: 'Visakhapatnam weather',
    lang: 'English',
    prompt: 'What are the current wind, wave height, wave period, and sea temperature near Visakhapatnam?',
  },
  {
    label: 'విశాఖపట్నం వాతావరణం',
    lang: 'Telugu',
    prompt: 'విశాఖపట్నం వద్ద ఈరోజు గాలి, అలలు మరియు సముద్ర ఉష్ణోగ్రత ఎలా ఉన్నాయి?',
  },
  {
    label: 'Chlorophyll & PFZ status',
    lang: 'English',
    prompt: 'Do you have live chlorophyll-a values and Potential Fishing Zone coordinates for Kakinada?',
  },
  {
    label: 'Ask before departure',
    lang: 'English',
    prompt: 'I want to plan a fishing trip tomorrow morning. What details should I confirm first?',
  },
];

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safely renders light Markdown (bold, bullets, and http/https links) as React nodes.
 * Never uses dangerouslySetInnerHTML.
 */
function renderInlineSegments(text: string): ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|https?:\/\/[^\s)<>]+)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (/^https?:\/\//.test(part)) {
      const cleaned = part.replace(/[.,;:]+$/, '');
      const trailing = part.slice(cleaned.length);
      if (isSafeHttpUrl(cleaned)) {
        return (
          <span key={idx}>
            <a
              href={cleaned}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#0A5E7A] dark:text-[#38BDF8] underline underline-offset-2 break-all"
            >
              {cleaned}
            </a>
            {trailing}
          </span>
        );
      }
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedAssistantText({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keySuffix}`} className="list-disc pl-5 space-y-1.5">
        {listItems.map((item, i) => (
          <li key={i} className="leading-relaxed">
            {renderInlineSegments(item)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }

    flushList(idx);

    const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${idx}`} className="font-display font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
          {renderInlineSegments(headingMatch[1])}
        </p>
      );
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineSegments(line)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="space-y-2.5 text-sm sm:text-[15px]">{blocks}</div>;
}

function readStoredMessages(): AssistantMessage[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is AssistantMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string' &&
          typeof m.id === 'string'
      )
      .slice(-MAX_LOCAL_MESSAGES);
  } catch {
    return [];
  }
}

const RUN_STATUS_META: Record<
  ExecutionSummary['status'],
  { label: string; className: string }
> = {
  completed: {
    label: 'COMPLETED',
    className: 'text-[#0E7490] dark:text-[#38BDF8]',
  },
  partial: {
    label: 'PARTIAL DATA',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
  needs_clarification: {
    label: 'CLARIFICATION NEEDED',
    className: 'text-[#0A5E7A] dark:text-[#7DD3FC]',
  },
  tool_failure: {
    label: 'TOOL FAILURE',
    className: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  budget_exhausted: {
    label: 'BUDGET REACHED',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
};

function taskStatusBadge(status: ExecutedTaskRecord['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'OK', className: 'text-[#0E7490] dark:text-[#38BDF8]' };
    case 'partial':
      return { label: 'PARTIAL', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'unavailable':
      return { label: 'UNAVAILABLE', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'failed':
      return { label: 'FAILED', className: 'text-[#B91C1C] dark:text-[#FCA5A5]' };
    case 'skipped':
      return { label: 'SKIPPED', className: 'text-[#526A7E] dark:text-[#7E9AB3]' };
    default:
      return { label: status.toUpperCase(), className: 'text-[#526A7E] dark:text-[#7E9AB3]' };
  }
}

const COLLAB_STATUS_META: Record<
  AgentCollaborationSummary['status'],
  { label: string; className: string }
> = {
  completed: {
    label: 'COMPLETED',
    className: 'text-[#0E7490] dark:text-[#38BDF8]',
  },
  partial: {
    label: 'PARTIAL DATA',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
  insufficient_evidence: {
    label: 'INSUFFICIENT EVIDENCE',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
  needs_clarification: {
    label: 'CLARIFICATION NEEDED',
    className: 'text-[#0A5E7A] dark:text-[#7DD3FC]',
  },
  tool_failure: {
    label: 'TOOL FAILURE',
    className: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  budget_exhausted: {
    label: 'BUDGET REACHED',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
};

function agentStatusBadge(status: AgentExecutionResult['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'completed':
      return { label: 'OK', className: 'text-[#0E7490] dark:text-[#38BDF8]' };
    case 'partial':
      return { label: 'PARTIAL', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'unavailable':
      return { label: 'UNAVAILABLE', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'insufficient_evidence':
      return { label: 'INSUFFICIENT', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'failed':
      return { label: 'FAILED', className: 'text-[#B91C1C] dark:text-[#FCA5A5]' };
    case 'skipped':
      return { label: 'SKIPPED', className: 'text-[#526A7E] dark:text-[#7E9AB3]' };
    default:
      return { label: String(status).toUpperCase(), className: 'text-[#526A7E] dark:text-[#7E9AB3]' };
  }
}

function AgentCollaborationPanel({
  collaboration,
  executionSummary,
}: {
  collaboration: AgentCollaborationSummary;
  executionSummary?: ExecutionSummary;
}) {
  const [open, setOpen] = useState(false);
  const meta = COLLAB_STATUS_META[collaboration.status];
  const ev = collaboration.evidence;

  return (
    <div className="mt-3 pt-3 border-t border-[#E3EAF0] dark:border-[#1A3449]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] flex-wrap items-center gap-2 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer text-left"
      >
        <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Agent collaboration · {collaboration.agents.length} agent
          {collaboration.agents.length === 1 ? '' : 's'}
          {ev.usableLiveCount > 0 ? ` · ${ev.usableLiveCount} live` : ' · 0 live'}
          {collaboration.conflicts.length > 0
            ? ` · ${collaboration.conflicts.length} conflict${collaboration.conflicts.length === 1 ? '' : 's'}`
            : ''}
        </span>
        <span className={`font-mono text-[11px] font-medium ${meta.className}`}>
          {meta.label}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-2.5 space-y-3 rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-white dark:bg-[#06131F] p-3.5 text-xs">
          {executionSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[#425B70] dark:text-[#96B0C6]">
              <p>
                <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Intent:</strong>{' '}
                {executionSummary.intent}
              </p>
              <p className="font-mono text-[11px] tabular-nums">
                Run {collaboration.orchestrationId} · {(executionSummary.totalDurationMs / 1000).toFixed(2)}s
              </p>
              {executionSummary.requestedLocation && (
                <p>
                  <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Location:</strong>{' '}
                  {executionSummary.requestedLocation}
                </p>
              )}
              {executionSummary.timeWindow && (
                <p>
                  <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Window:</strong>{' '}
                  {executionSummary.timeWindow}
                </p>
              )}
              {executionSummary.missionPurpose && (
                <p>
                  <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Purpose:</strong>{' '}
                  {executionSummary.missionPurpose}
                </p>
              )}
              {executionSummary.vesselContext && (
                <p>
                  <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Vessel:</strong>{' '}
                  {executionSummary.vesselContext}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1 border-y border-[#E3EAF0] dark:border-[#162F44] py-2 font-mono text-[11px] text-[#425B70] dark:text-[#96B0C6] tabular-nums">
            <span>
              Evidence: {ev.usableLiveCount} usable live · {ev.staleCount} stale ·{' '}
              {ev.unavailableCount} unavail · {ev.failedCount} fail
              {ev.skippedCount > 0 ? ` · ${ev.skippedCount} skip` : ''}
              {ev.irrelevantCount > 0 ? ` · ${ev.irrelevantCount} meta` : ''}
            </span>
            {collaboration.followUpRequestsExecuted > 0 && (
              <span>Follow-ups: {collaboration.followUpRequestsExecuted}</span>
            )}
            {collaboration.conflicts.length > 0 && (
              <span className="text-[#9A3412] dark:text-[#FDBA74]">
                Conflicts: {collaboration.conflicts.length} unresolved
              </span>
            )}
            {collaboration.visualizationSpecs.length > 0 && (
              <span>Visual specs: {collaboration.visualizationSpecs.length}</span>
            )}
            {executionSummary && (
              <span>
                Budget: {executionSummary.llmCallsUsed}/{executionSummary.maxLlmCalls} AI calls ·{' '}
                {executionSummary.toolCallsUsed}/{executionSummary.maxToolCalls} tool calls
                {executionSummary.replanCount > 0 ? ` · ${executionSummary.replanCount} replan` : ''}
              </span>
            )}
          </div>

          {collaboration.conflicts.length > 0 && (
            <div className="rounded-lg border border-[#F5CBA7] dark:border-[#7C3A12] bg-[#FFF8F1] dark:bg-[#23140A] p-3 space-y-1.5">
              <p className="font-bold text-[#9A3412] dark:text-[#FDBA74]">
                Unresolved observation conflicts
              </p>
              {collaboration.conflicts.map((conflict) => (
                <div key={conflict.id} className="text-[11px] text-[#7C2D12] dark:text-[#FED7AA]">
                  <p className="font-semibold">
                    {conflict.variable} ({conflict.unit}) · delta {conflict.delta} (threshold{' '}
                    {conflict.threshold}) · {conflict.locationLabel}
                  </p>
                  <p className="mt-0.5 opacity-90">{conflict.note}</p>
                </div>
              ))}
            </div>
          )}

          {collaboration.agents.length > 0 && (
            <ul className="space-y-2">
              {collaboration.agents.map((agent) => {
                const badge = agentStatusBadge(agent.status);
                return (
                  <li
                    key={`${agent.taskId}-${agent.agentId}`}
                    className="rounded-lg border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                        {agent.agentName}
                        <span className="ml-2 font-mono text-[10px] font-normal text-[#526A7E] dark:text-[#7E9AB3]">
                          wave {agent.wave}
                          {agent.dependsOn.length > 0 ? ` · after ${agent.dependsOn.join(', ')}` : ''}
                        </span>
                      </span>
                      <span className={`font-mono text-[11px] font-medium ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-1 text-[#425B70] dark:text-[#96B0C6]">{agent.summary}</p>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-[#526A7E] dark:text-[#7E9AB3] tabular-nums">
                      <span>{agent.durationMs} ms</span>
                      {agent.toolsInvoked.length > 0 && (
                        <span>Tools: {agent.toolsInvoked.join(', ')}</span>
                      )}
                      {agent.evidenceIdsProduced.length > 0 && (
                        <span>Evidence: {agent.evidenceIdsProduced.length}</span>
                      )}
                    </div>
                    {agent.uncertainty && (
                      <p className="mt-1 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
                        Uncertainty: {agent.uncertainty}
                      </p>
                    )}
                    {agent.limitations.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
                        Limits: {agent.limitations.join(' · ')}
                      </p>
                    )}
                    {agent.error && (
                      <p className="mt-1 text-[#B91C1C] dark:text-[#FCA5A5]">
                        Error: {agent.error}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {collaboration.notes.length > 0 && (
            <div className="space-y-1 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
              {collaboration.notes.map((n, i) => (
                <p key={i}>Note: {n}</p>
              ))}
            </div>
          )}

          <p className="text-[10px] text-[#6B8499] dark:text-[#63849F]">
            Shows factual deterministic tool-backed agent runs and validated evidence only; no
            simulated agent activity or hidden model reasoning is exposed.
          </p>
        </div>
      )}
    </div>
  );
}

const CORROBORATION_META: Record<
  SpatialTemporalCorrelationReport['corroborationMode'],
  { label: string; className: string }
> = {
  multi_source_corroborated: {
    label: 'MULTI-SOURCE CORROBORATED',
    className: 'text-[#0E7490] dark:text-[#38BDF8]',
  },
  single_source: {
    label: 'SINGLE-SOURCE ANALYSIS',
    className: 'text-[#0A5E7A] dark:text-[#7DD3FC]',
  },
  conflicting: {
    label: 'CONFLICTING SOURCES',
    className: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  none: {
    label: 'NO LIVE EVIDENCE',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
};

function variableStatusBadge(status: VariableCoverageStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'corroborated_multi_source':
      return { label: 'CORROBORATED', className: 'text-[#0E7490] dark:text-[#38BDF8]' };
    case 'supported_single_source':
      return { label: 'SINGLE SOURCE', className: 'text-[#0A5E7A] dark:text-[#7DD3FC]' };
    case 'conflicting':
      return { label: 'CONFLICTING', className: 'text-[#B91C1C] dark:text-[#FCA5A5]' };
    case 'stale':
      return { label: 'STALE', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'misaligned_time':
      return { label: 'TIME MISALIGNED', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'spatial_mismatch':
      return { label: 'FAR LOCATION', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'unavailable_feed':
      return { label: 'UNAVAILABLE', className: 'text-[#9A3412] dark:text-[#FDBA74]' };
    case 'missing':
      return { label: 'MISSING', className: 'text-[#B91C1C] dark:text-[#FCA5A5]' };
  }
}

function EvidenceCorrelationPanel({ report }: { report: SpatialTemporalCorrelationReport }) {
  const [open, setOpen] = useState(false);
  const meta = CORROBORATION_META[report.corroborationMode];

  return (
    <div className="mt-2.5 pt-2.5 border-t border-[#E3EAF0] dark:border-[#1A3449]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] flex-wrap items-center gap-2 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer text-left"
      >
        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Evidence &amp; data correlation · {report.independentSourceCount} independent source
          {report.independentSourceCount === 1 ? '' : 's'}
          {report.duplicateRecordsExcluded > 0
            ? ` · ${report.duplicateRecordsExcluded} dup excluded`
            : ''}
        </span>
        <span className={`font-mono text-[11px] font-medium ${meta.className}`}>
          {meta.label}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-2.5 space-y-3 rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-white dark:bg-[#06131F] p-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[#425B70] dark:text-[#96B0C6]">
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Mission window (IST):</strong>{' '}
              {report.mission.displayWindowIst}
            </p>
            <p className="font-mono text-[11px] tabular-nums">
              Tolerance: ±{report.mission.spatialToleranceKm} km · ±
              {report.mission.temporalToleranceHours}h
            </p>
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Evaluated:</strong>{' '}
              {report.evaluatedAtIst}
              <span className="ml-1 font-mono text-[10px] opacity-75">
                ({report.evaluatedAtUtc})
              </span>
            </p>
            {report.mission.missionCoordinates && (
              <p className="font-mono text-[11px] tabular-nums">
                Mission: {report.mission.missionCoordinates.latitude.toFixed(4)}°,{' '}
                {report.mission.missionCoordinates.longitude.toFixed(4)}°
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 border-y border-[#E3EAF0] dark:border-[#162F44] py-2 font-mono text-[11px] text-[#425B70] dark:text-[#96B0C6] tabular-nums">
            <span>Available: {report.completeness.available.length}</span>
            <span>Missing: {report.completeness.missing.length}</span>
            <span>Stale: {report.completeness.stale.length}</span>
            <span>Time misaligned: {report.completeness.misaligned.length}</span>
            <span>Spatial mismatch: {report.completeness.spatialMismatch.length}</span>
            <span>Unavailable: {report.completeness.unavailable.length}</span>
            <span>Conflicts: {report.conflicts.length}</span>
          </div>

          {report.requiredVariables.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Query-specific evidence requirements
              </p>
              <ul className="space-y-1">
                {report.requiredVariables.map((req) => {
                  const badge = variableStatusBadge(req.status);
                  return (
                    <li
                      key={req.canonicalVariable}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-3 py-1.5"
                    >
                      <span className="text-[#0B1F33] dark:text-[#ECF3F8] font-medium">
                        {req.label}
                        {req.missingReason && (
                          <span className="block text-[11px] font-normal text-[#526A7E] dark:text-[#7E9AB3]">
                            {req.missingReason}
                          </span>
                        )}
                      </span>
                      <span className={`font-mono text-[10px] font-semibold ${badge.className}`}>
                        {badge.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {report.correlatedObservations.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Correlated observations (normalized units · UTC &amp; IST)
              </p>
              <ul className="space-y-1.5">
                {report.correlatedObservations.map((obs) => (
                  <li
                    key={`${obs.evidenceId}-${obs.canonicalVariable}`}
                    className="rounded-lg border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                        {obs.label}:{' '}
                        <span className="font-mono tabular-nums">
                          {obs.value} {obs.unit}
                        </span>
                        {obs.normalizedFromUnit && (
                          <span className="ml-1.5 font-mono text-[10px] font-normal text-[#526A7E] dark:text-[#7E9AB3]">
                            (from {obs.rawValue} {obs.rawUnit})
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[10px] uppercase text-[#526A7E] dark:text-[#7E9AB3]">
                        {obs.corroborationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#425B70] dark:text-[#96B0C6]">
                      {obs.source} · provider: <span className="font-mono">{obs.providerKey}</span>
                      {obs.spatialResolution ? ` · ${obs.spatialResolution}` : ''}
                    </p>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-[#526A7E] dark:text-[#7E9AB3] tabular-nums">
                      {obs.temporal.displayTimeIst && (
                        <span>
                          {obs.temporal.primaryTimeKind === 'observation'
                            ? 'Observed'
                            : obs.temporal.primaryTimeKind === 'forecast_issue'
                              ? 'Issued'
                              : 'Valid'}
                          : {obs.temporal.displayTimeIst}
                        </span>
                      )}
                      {obs.temporal.primaryTimeUtc && (
                        <span>UTC: {obs.temporal.primaryTimeUtc}</span>
                      )}
                      <span>Retrieved: {obs.temporal.retrievedAtUtc}</span>
                      {obs.distanceFromMissionKm !== null && (
                        <span>
                          Dist: {obs.distanceFromMissionKm} km ({obs.distanceFromMissionNm} nm)
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.duplicateSources.length > 0 && (
            <div className="rounded-lg border border-[#CBD8E3] dark:border-[#1E3B52] bg-[#F4F7F9] dark:bg-[#081927] p-2.5 space-y-1 text-[11px] text-[#425B70] dark:text-[#96B0C6]">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Same-provider duplicates excluded from independent corroboration
              </p>
              {report.duplicateSources.map((dup, i) => (
                <p key={i}>
                  {dup.variable} ({dup.providerKey}): kept {dup.keptSource}, excluded{' '}
                  {dup.duplicateSource} as duplicate.
                </p>
              ))}
            </div>
          )}

          {report.conflicts.length > 0 && (
            <div className="rounded-lg border border-[#F5CBA7] dark:border-[#7C3A12] bg-[#FFF8F1] dark:bg-[#23140A] p-2.5 space-y-1 text-[11px] text-[#7C2D12] dark:text-[#FED7AA]">
              <p className="font-bold text-[#9A3412] dark:text-[#FDBA74]">
                Unresolved observation conflicts
              </p>
              {report.conflicts.map((c) => (
                <p key={c.id}>
                  <span className="font-mono uppercase text-[10px]">
                    [{c.conflictKind.replace(/_/g, ' ')}]
                  </span>{' '}
                  {c.note}
                </p>
              ))}
            </div>
          )}

          {report.trends.length > 0 && (
            <div className="space-y-1">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Hourly forecast trends (from real series)
              </p>
              <ul className="space-y-0.5 text-[11px] text-[#425B70] dark:text-[#96B0C6]">
                {report.trends.map((t) => (
                  <li key={`${t.providerKey}-${t.canonicalVariable}`}>{t.summary}</li>
                ))}
              </ul>
            </div>
          )}

          {report.limitations.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
              {report.limitations.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
          )}

          <p className="text-[10px] text-[#6B8499] dark:text-[#63849F]">{report.disclaimer}</p>
        </div>
      )}
    </div>
  );
}

function ExecutionSummaryPanel({ summary }: { summary: ExecutionSummary }) {
  const [open, setOpen] = useState(false);
  const meta = RUN_STATUS_META[summary.status];

  return (
    <div className="mt-3 pt-3 border-t border-[#E3EAF0] dark:border-[#1A3449]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] flex-wrap items-center gap-2 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer text-left"
      >
        <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Execution summary · {summary.tasksExecuted} task{summary.tasksExecuted === 1 ? '' : 's'}
          {summary.replanCount > 0 ? ` · ${summary.replanCount} replan` : ''}
        </span>
        <span className={`font-mono text-[11px] font-medium ${meta.className}`}>
          {meta.label}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-2.5 space-y-3 rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-white dark:bg-[#06131F] p-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[#425B70] dark:text-[#96B0C6]">
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Intent:</strong>{' '}
              {summary.intent}
            </p>
            <p className="font-mono text-[11px] tabular-nums">
              Plan {summary.planId} · {(summary.totalDurationMs / 1000).toFixed(2)}s
            </p>
            {summary.requestedLocation && (
              <p>
                <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Location:</strong>{' '}
                {summary.requestedLocation}
              </p>
            )}
            {summary.timeWindow && (
              <p>
                <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Window:</strong>{' '}
                {summary.timeWindow}
              </p>
            )}
            {summary.missionPurpose && (
              <p>
                <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Purpose:</strong>{' '}
                {summary.missionPurpose}
              </p>
            )}
            {summary.vesselContext && (
              <p>
                <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Vessel:</strong>{' '}
                {summary.vesselContext}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 border-y border-[#E3EAF0] dark:border-[#162F44] py-2 font-mono text-[11px] text-[#425B70] dark:text-[#96B0C6] tabular-nums">
            <span>
              Tasks: {summary.tasksSucceeded} ok · {summary.tasksPartial} partial ·{' '}
              {summary.tasksUnavailable} unavail · {summary.tasksFailed} fail
              {summary.tasksSkipped > 0 ? ` · ${summary.tasksSkipped} skip` : ''}
            </span>
            <span>
              Budget: {summary.llmCallsUsed}/{summary.maxLlmCalls} AI calls ·{' '}
              {summary.toolCallsUsed}/{summary.maxToolCalls} tool calls
            </span>
            {summary.replanCount > 0 && <span>Replans: {summary.replanCount}</span>}
          </div>

          {summary.tasks.length > 0 && (
            <ul className="space-y-2">
              {summary.tasks.map((task) => {
                const badge = taskStatusBadge(task.status);
                return (
                  <li
                    key={`${task.id}-${task.round}`}
                    className="rounded-lg border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                        {task.label}
                        <span className="ml-2 font-mono text-[10px] font-normal text-[#526A7E] dark:text-[#7E9AB3]">
                          wave {task.wave}
                          {task.dependsOn.length > 0 ? ` · after ${task.dependsOn.join(', ')}` : ''}
                          {task.replannedFrom ? ` · replan of ${task.replannedFrom}` : ''}
                        </span>
                      </span>
                      <span className={`font-mono text-[11px] font-medium ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-1 text-[#425B70] dark:text-[#96B0C6]">{task.summary}</p>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-[#526A7E] dark:text-[#7E9AB3] tabular-nums">
                      <span>{task.durationMs} ms</span>
                      {task.coordinates && (
                        <span>
                          {task.coordinates.latitude.toFixed(4)}°,{' '}
                          {task.coordinates.longitude.toFixed(4)}°
                        </span>
                      )}
                      {task.timestamp && <span>Data time: {task.timestamp}</span>}
                    </div>
                    {task.error && (
                      <p className="mt-1 text-[#B91C1C] dark:text-[#FCA5A5]">
                        Error: {task.error}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {summary.notes.length > 0 && (
            <div className="space-y-1 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
              {summary.notes.map((n, i) => (
                <p key={i}>Note: {n}</p>
              ))}
            </div>
          )}

          <p className="text-[10px] text-[#6B8499] dark:text-[#63849F]">
            Shows factual executed steps and validated tool outcomes only; hidden model reasoning
            is not exposed.
          </p>
        </div>
      )}
    </div>
  );
}

const RISK_STATUS_LABEL_CLASS: Record<RiskDecisionStatus, { label: string; className: string }> = {
  insufficient_evidence: {
    label: 'INSUFFICIENT EVIDENCE',
    className: 'text-[#425B70] dark:text-[#A9C0D4]',
  },
  hazard_identified: {
    label: 'HAZARD IDENTIFIED',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
  official_warning_identified: {
    label: 'OFFICIAL WARNING IDENTIFIED',
    className: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  operational_limit_exceeded: {
    label: 'OPERATIONAL LIMIT EXCEEDED',
    className: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  expert_review_required: {
    label: 'EXPERT REVIEW REQUIRED',
    className: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
};

function VesselRiskAssessmentPanel({ assessment }: { assessment: VesselRiskAssessment }) {
  const [open, setOpen] = useState(false);
  const meta = RISK_STATUS_LABEL_CLASS[assessment.status];

  return (
    <div className="mt-2.5 pt-2.5 border-t border-[#E3EAF0] dark:border-[#1A3449]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[36px] flex-wrap items-center gap-2 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer text-left"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Vessel risk assessment · {assessment.hazards.length} hazard
          {assessment.hazards.length === 1 ? '' : 's'}
        </span>
        <span className={`font-mono text-[11px] font-medium ${meta.className}`}>{meta.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="mt-2.5 space-y-2.5 rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-white dark:bg-[#06131F] p-3.5 text-xs">
          <p className="font-semibold text-[#9A3412] dark:text-[#FDBA74]">
            Unvalidated research prototype · Safety clearance: NOT ISSUED
          </p>
          <p className="text-[#3A5166] dark:text-[#B5CBDD]">{assessment.statusSummary}</p>
          {assessment.hazards.length > 0 && (
            <ul className="space-y-1.5">
              {assessment.hazards.map((h) => (
                <li
                  key={h.id}
                  className="rounded-lg border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-3 py-2"
                >
                  <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">{h.title}</p>
                  <p className="mt-0.5 text-[11px] text-[#425B70] dark:text-[#96B0C6]">{h.detail}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-[#526A7E] dark:text-[#7E9AB3]">
                    {h.source}
                    {h.displayTimeIst ? ` · IST: ${h.displayTimeIst}` : ''}
                    {h.citation ? ` · ${h.citation}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {assessment.missingEvidence.length > 0 && (
            <div className="text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">Missing evidence</p>
              <ul className="mt-0.5 list-disc pl-4 space-y-0.5">
                {assessment.missingEvidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {assessment.recommendedPrecautions.length > 0 && (
            <div className="text-[11px] text-[#425B70] dark:text-[#96B0C6]">
              <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">Precautions</p>
              <ul className="mt-0.5 list-disc pl-4 space-y-0.5">
                {assessment.recommendedPrecautions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface AssistantViewProps {
  onNavigate: (view: AppView) => void;
  activeLocation: ActiveLocation;
  unitSystem: UnitSystem;
  vesselProfile?: VesselDigitalProfile;
  missionContext?: MissionContext;
}

export function AssistantView({
  onNavigate,
  activeLocation,
  unitSystem,
  vesselProfile,
  missionContext,
}: AssistantViewProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>(readStoredMessages);
  const [input, setInput] = useState('');
  const [vesselContext, setVesselContext] = useState<string>(() => {
    try {
      return localStorage.getItem(VESSEL_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [detailLevel, setDetailLevel] = useState<AssistantDetailLevel>(() => {
    try {
      const saved = localStorage.getItem(DETAIL_STORAGE_KEY);
      return saved === 'detailed' ? 'detailed' : 'simple';
    } catch {
      return 'simple';
    }
  });
  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [showCoverage, setShowCoverage] = useState(false);
  const [openTopicId, setOpenTopicId] = useState<string>(STATIC_REFERENCE_TOPICS[0].id);

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch('/api/assistant/status', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as AssistantStatusResponse;
      })
      .then((data) => {
        if (active) {
          setStatus(data);
          setStatusError(null);
        }
      })
      .catch((err) => {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) return;
        setStatusError('Could not check assistant server status. Ensure the backend server is running.');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_LOCAL_MESSAGES)));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(VESSEL_STORAGE_KEY, vesselContext);
    } catch {
      // Ignore storage access errors
    }
  }, [vesselContext]);

  useEffect(() => {
    try {
      localStorage.setItem(DETAIL_STORAGE_KEY, detailLevel);
    } catch {
      // Ignore storage access errors
    }
  }, [detailLevel]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setErrorMsg('Request cancelled. No response was added.');
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setMessages([]);
    setErrorMsg(null);
    setLastFailedMessage(null);
    setRetryCount(0);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const sendMessage = async (rawText: string, isRetry = false) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    if (isRetry && retryCount >= MAX_MANUAL_RETRIES) {
      setErrorMsg(
        'Retry limit reached (2 retries). Please wait a moment or adjust your question before sending again.'
      );
      return;
    }

    setErrorMsg(null);
    setLoading(true);

    if (isRetry) {
      setRetryCount((c) => c + 1);
    } else {
      setRetryCount(0);
      setInput('');
      setMessages((prev) => [
        ...prev.slice(-(MAX_LOCAL_MESSAGES - 1)),
        {
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          text: trimmed,
          createdAt: new Date().toISOString(),
        },
      ]);
    }

    const historyForRequest = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: isRetry ? historyForRequest.slice(0, -1) : historyForRequest,
          detailLevel,
          context: {
            locationLabel: activeLocation.label,
            locationKind: activeLocation.kind,
            harbourId: activeLocation.kind === 'harbour' ? activeLocation.id : undefined,
            latitude: activeLocation.latitude,
            longitude: activeLocation.longitude,
            unitSystem,
            vesselContext: vesselContext.trim() || undefined,
            vesselProfile,
            missionContext,
          },
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as Partial<AssistantResponsePayload> & {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        const messageText =
          payload.error ||
          (response.status === 429
            ? 'Free-tier quota reached. Please wait a moment before trying again.'
            : `Assistant request failed (HTTP ${response.status}).`);
        throw new Error(messageText);
      }

      if (!payload.reply) {
        throw new Error('Server returned an empty response. Please try again.');
      }

      setLastFailedMessage(null);
      setRetryCount(0);
      setMessages((prev) => [
        ...prev.slice(-(MAX_LOCAL_MESSAGES - 1)),
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: payload.reply!,
          createdAt: payload.timestamp || new Date().toISOString(),
          detailLevel: payload.detailLevel || detailLevel,
          toolsUsed: payload.toolsUsed ?? [],
          sources: payload.sources ?? [],
          executionSummary: payload.executionSummary,
          collaborationSummary: payload.collaborationSummary,
          correlationReport:
            payload.correlationReport ?? payload.collaborationSummary?.correlationReport,
          riskAssessment: payload.riskAssessment,
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to reach the assistant server right now. No simulated response was generated.';
      setErrorMsg(message);
      setLastFailedMessage(trimmed);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage(input, false);
  };

  const formatMsgTime = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <button
        type="button"
        onClick={() => onNavigate('dashboard')}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Fishermen Dashboard
      </button>

      <div className="mt-4 pb-6 border-b border-[#D8E2EA] dark:border-[#162F44] flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            04 · AI Assistant
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Marine briefing assistant
          </h1>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            Ask in English, తెలుగు (Telugu), हिन्दी, தமிழ், ಕನ್ನಡ, or മലയാളం. Replies pull real
            connected marine data first and never invent forecasts or fishing coordinates.
          </p>
        </div>

        <button
          type="button"
          onClick={handleClearChat}
          disabled={messages.length === 0 && !errorMsg}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Clear chat
        </button>
      </div>

      {/* Honest status notices */}
      <div className="mt-6 space-y-4">
        {status && !status.configured && (
          <ConnectionNotice
            title="AI server key not configured"
            description="The assistant backend is running, but GEMINI_API_KEY is not configured in server secrets. Live replies are unavailable and no simulated answers will be generated."
          />
        )}
        {status && status.configured && status.authStatus === 'failed' && (
          <ConnectionNotice
            title="AI key configured, authentication failed"
            description={
              status.authMessage ||
              'GEMINI_API_KEY is present on the server, but API authentication or model access failed.'
            }
          />
        )}
        {statusError && (
          <ConnectionNotice
            title="Assistant backend unreachable"
            description={statusError}
          />
        )}
        <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-[#425B70] dark:text-[#96B0C6]">
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">Non-commercial prototype</strong>
              {' · '}Never issues definitive offshore safety clearance. Confirm IMD/INCOIS bulletins before sailing.
            </p>
            <button
              type="button"
              onClick={() => setShowCoverage((v) => !v)}
              aria-expanded={showCoverage}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer"
            >
              Data sources &amp; limits
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${showCoverage ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          {showCoverage && status && (
            <div className="mt-4 pt-4 border-t border-[#E3EAF0] dark:border-[#162F44] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="font-bold text-[#0E7490] dark:text-[#38BDF8]">Connected live feeds</p>
                <ul className="mt-1.5 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#96B0C6]">
                  {status.connectedFeeds.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-bold text-[#9A3412] dark:text-[#FDBA74]">
                  Unavailable / not connected
                </p>
                <ul className="mt-1.5 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#96B0C6]">
                  {status.unavailableFeeds.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              <p className="md:col-span-2 text-[#526A7E] dark:text-[#7E9AB3]">
                Model: <span className="font-mono">{status.model}</span> · Auth:{' '}
                <span className="font-mono">
                  {status.authStatus === 'verified'
                    ? 'verified'
                    : status.authStatus === 'failed'
                      ? 'failed'
                      : status.authStatus === 'unconfigured'
                        ? 'key missing'
                        : 'unchecked'}
                </span>
                {' · '}Planner limits: {status.plannerLimits.maxTasks} tasks,{' '}
                {status.plannerLimits.maxToolCalls} tool calls,{' '}
                {status.plannerLimits.maxReplanRounds} replan,{' '}
                {status.plannerLimits.maxLlmCalls} AI calls max
                {status.agentCatalog && status.agentCatalog.length > 0
                  ? ` · Registered agents: ${status.agentCatalog.length} deterministic (${status.agentCatalog.filter((a) => !a.capabilitiesAvailable).length} unavailable)`
                  : ''}
                .
              </p>
              <p className="md:col-span-2 text-[#526A7E] dark:text-[#7E9AB3]">
                Supported languages: {status.supportedLanguages.join(' · ')}. Conversation history
                stays only in your browser&apos;s local storage and is not stored on the server.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Synced Context & Explanation Depth Controls */}
      <div className="mt-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#526A7E] dark:text-[#8CA8C0]">
            <MapPin className="h-3.5 w-3.5 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            Synced location context
          </p>
          <p className="mt-1 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
            {activeLocation.label}
          </p>
          <p className="font-mono text-xs text-[#526A7E] dark:text-[#8CA8C0] tabular-nums">
            {formatCoordinates(activeLocation.latitude, activeLocation.longitude)} ·{' '}
            {unitSystem === 'nautical' ? 'Nautical (kn)' : 'Metric (km/h)'}
          </p>
          {(vesselProfile && (vesselProfile.name.trim() || vesselProfile.category !== 'unspecified')) ||
          missionContext?.missionPurpose?.trim() ? (
            <p className="mt-1 text-[11px] text-[#0A5E7A] dark:text-[#38BDF8] truncate">
              Synced profile:{' '}
              {vesselProfile?.name.trim() ||
                (vesselProfile ? VESSEL_CATEGORY_LABELS[vesselProfile.category] : 'No vessel')}
              {missionContext?.destination ? ` → ${missionContext.destination.label}` : ''}
              {missionContext?.missionPurpose?.trim() ? ` · ${missionContext.missionPurpose.trim()}` : ''}
            </p>
          ) : null}
        </div>

        <div className="md:col-span-4">
          <label
            htmlFor="assistant-vessel-context"
            className="block text-xs font-semibold text-[#526A7E] dark:text-[#8CA8C0] mb-1.5"
          >
            Optional vessel context (local only)
          </label>
          <input
            id="assistant-vessel-context"
            type="text"
            maxLength={160}
            value={vesselContext}
            onChange={(e) => setVesselContext(e.target.value)}
            placeholder="e.g. 9 m FRP boat, daytime trip"
            className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
          />
        </div>

        <div className="md:col-span-3">
          <p className="text-xs font-semibold text-[#526A7E] dark:text-[#8CA8C0] mb-1.5">
            Explanation depth
          </p>
          <div
            role="group"
            aria-label="Explanation depth"
            className="grid grid-cols-2 rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-[#F4F7F9] dark:bg-[#06131F] p-1"
          >
            {(['simple', 'detailed'] as const).map((mode) => {
              const active = detailLevel === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDetailLevel(mode)}
                  aria-pressed={active}
                  className={`min-h-[36px] rounded-lg px-2 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0A5E7A] text-white dark:bg-[#38BDF8] dark:text-[#04131E]'
                      : 'text-[#3A5166] dark:text-[#A9C0D4]'
                  }`}
                >
                  {mode === 'simple' ? 'Simple' : 'Detailed'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chat Workspace */}
      <section
        aria-label="Marine AI conversation"
        className="mt-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden flex flex-col"
      >
        <div className="p-4 sm:p-6 space-y-5 min-h-[300px] max-h-[560px] overflow-y-auto">
          {messages.length === 0 ? (
            <div className="space-y-5 py-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  Start a marine briefing
                </h2>
                <p className="mt-1 text-sm text-[#425B70] dark:text-[#96B0C6]">
                  Ask about wind, waves, sea temperature, currents, sea level, or INCOIS PFZ access
                  in your preferred language. Follow-up questions keep context automatically.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendMessage(item.prompt, false)}
                    className="min-h-[68px] rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] hover:border-[#0A5E7A] dark:hover:border-[#38BDF8] p-4 text-left transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <span className="block text-xs font-mono text-[#0A5E7A] dark:text-[#38BDF8]">
                      {item.lang}
                    </span>
                    <span className="mt-1 block text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <article
                  className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 sm:px-5 py-3.5 sm:py-4 ${
                    msg.role === 'user'
                      ? 'bg-[#0A5E7A] text-white dark:bg-[#0C4A6E] dark:text-[#ECF3F8]'
                      : 'border border-[#D8E2EA] dark:border-[#1E3B52] bg-[#F8FAFC] dark:bg-[#081927] text-[#1F3549] dark:text-[#D5E3EF]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-4 text-[11px] font-mono opacity-80 tabular-nums">
                    <span>
                      {msg.role === 'user'
                        ? 'You'
                        : `ORCA – SAGAR Assistant · ${msg.detailLevel === 'detailed' ? 'Detailed' : 'Simple'}`}
                    </span>
                    <span>{formatMsgTime(msg.createdAt)}</span>
                  </div>

                  {msg.role === 'user' ? (
                    <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </p>
                  ) : (
                    <>
                      <FormattedAssistantText text={msg.text} />
                      {msg.collaborationSummary ? (
                        <AgentCollaborationPanel
                          collaboration={msg.collaborationSummary}
                          executionSummary={msg.executionSummary}
                        />
                      ) : msg.executionSummary ? (
                        <ExecutionSummaryPanel summary={msg.executionSummary} />
                      ) : (
                        msg.toolsUsed &&
                        msg.toolsUsed.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-[#E3EAF0] dark:border-[#1A3449] text-xs text-[#526A7E] dark:text-[#7E9AB3]">
                            Checked {msg.toolsUsed.length} data source
                            {msg.toolsUsed.length === 1 ? '' : 's'}
                          </div>
                        )
                      )}
                      {(msg.correlationReport ?? msg.collaborationSummary?.correlationReport) && (
                        <EvidenceCorrelationPanel
                          report={
                            (msg.correlationReport ??
                              msg.collaborationSummary?.correlationReport)!
                          }
                        />
                      )}
                      {msg.riskAssessment && (
                        <VesselRiskAssessmentPanel assessment={msg.riskAssessment} />
                      )}
                      {msg.sources && msg.sources.length > 0 && (
                        <p className="mt-2.5 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
                          Sources: {msg.sources.join(' · ')}
                        </p>
                      )}
                    </>
                  )}
                </article>
              </div>
            ))
          )}

          {loading && (
            <div className="flex justify-start" role="status" aria-live="polite">
              <div className="inline-flex items-center gap-3 rounded-2xl border border-[#D8E2EA] dark:border-[#1E3B52] bg-[#F8FAFC] dark:bg-[#081927] px-4 py-3 text-sm text-[#425B70] dark:text-[#A9C0D4]">
                <Loader2 className="h-4 w-4 animate-spin text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
                Checking available marine data and preparing reply…
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Error banner with bounded retry */}
        {errorMsg && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mb-4 rounded-xl border border-[#F3B8B8] dark:border-[#6B2626] bg-[#FEF2F2] dark:bg-[#2A1014] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
            {lastFailedMessage && retryCount < MAX_MANUAL_RETRIES && (
              <button
                type="button"
                onClick={() => void sendMessage(lastFailedMessage, true)}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#DC2626]/40 bg-white dark:bg-[#0B1E2E] px-3.5 text-xs font-bold text-[#991B1B] dark:text-[#FCA5A5] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry ({retryCount}/{MAX_MANUAL_RETRIES})
              </button>
            )}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="border-t border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <label htmlFor="assistant-message-input" className="sr-only">
              Ask a marine weather or fishing zone question
            </label>
            <textarea
              id="assistant-message-input"
              rows={2}
              maxLength={2000}
              value={input}
              disabled={loading}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input, false);
                }
              }}
              placeholder="Ask in English, తెలుగు, हिन्दी, தமிழ், ಕನ್ನಡ, or മലയാളం…"
              className="flex-1 rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 py-3 text-sm sm:text-base text-[#0B1F33] dark:text-[#ECF3F8] placeholder:text-[#6B8499] dark:placeholder:text-[#63849F] resize-none disabled:opacity-60"
            />
            <div className="flex sm:flex-col gap-2 shrink-0">
              {loading ? (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex min-h-[50px] flex-1 sm:w-[120px] items-center justify-center gap-2 rounded-xl border border-[#DC2626] bg-[#FEF2F2] dark:bg-[#2A1014] px-5 text-sm font-bold text-[#B91C1C] dark:text-[#FCA5A5] cursor-pointer"
                >
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  Cancel
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex min-h-[50px] flex-1 sm:w-[120px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-5 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Send
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 text-xs text-[#526A7E] dark:text-[#7E9AB3]">
            Avoid sharing personal phone numbers or private documents. Press Enter to send, Shift+Enter for a new line.
          </p>
        </form>
      </section>

      {/* Static Seamanship Reference Accordion (preserved) */}
      <section className="mt-10">
        <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
          Static seamanship reference notes
        </h2>
        <p className="mt-1 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
          General written reminders—independent of live AI replies.
        </p>

        <div className="mt-4 divide-y divide-[#E3EAF0] dark:divide-[#162F44] rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
          {STATIC_REFERENCE_TOPICS.map((topic) => {
            const expanded = openTopicId === topic.id;
            return (
              <div key={topic.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenTopicId(expanded ? '' : topic.id)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-4 px-6 py-4 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
                >
                  <span className="text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {topic.question}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-[#526A7E] dark:text-[#8CA8C0] transition-transform ${
                      expanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {expanded && (
                  <div className="px-6 pb-5 text-sm sm:text-base leading-relaxed text-[#425B70] dark:text-[#A9C0D4]">
                    {topic.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
