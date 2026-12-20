import type {
  EvidenceConflict,
  EvidenceCountBreakdown,
  EvidenceFreshness,
  EvidenceRecord,
  SpatialTemporalCorrelationReport,
  SpatialTemporalMissionWindow,
  TemporalMetadata,
} from '../types/agents';
import {
  buildTemporalMetadata,
  correlateEvidence,
  DEFAULT_SPATIAL_TOLERANCE_KM,
  evaluateTemporalValidity,
  haversineKm,
  inferProviderKey,
  parseMissionTimeWindow,
  type SpatialTemporalConfig,
} from './spatialTemporalEngine';

export interface AddEvidenceInput
  extends Omit<EvidenceRecord, 'id' | 'providerKey' | 'temporal'> {
  providerKey?: string;
  temporal?: TemporalMetadata;
  sourceTimezone?: string | null;
  forecastIssueTime?: string | null;
  forecastValidTime?: string | null;
  validUntil?: string | null;
  observationTime?: string | null;
}

/**
 * Classifies observation freshness safely using the Phase 9 spatial-temporal engine.
 * - Missing, empty, or invalid timestamps strictly return 'unknown' (never 'fresh').
 * - Future forecast timestamps are validated against the requested mission window
 *   instead of automatically being classified as 'fresh'.
 */
export function classifyEvidenceFreshness(
  observedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
  options: {
    sourceTimezone?: string | null;
    missionWindow?: SpatialTemporalMissionWindow | null;
    validUntilRaw?: string | null;
    freshMaxAgeHours?: number;
    recentMaxAgeHours?: number;
    temporalToleranceHours?: number;
  } = {}
): EvidenceFreshness {
  return evaluateTemporalValidity(observedAtIso, {
    nowMs,
    sourceTimezone: options.sourceTimezone,
    missionWindow: options.missionWindow,
    validUntilRaw: options.validUntilRaw,
    freshMaxAgeHours: options.freshMaxAgeHours,
    recentMaxAgeHours: options.recentMaxAgeHours,
    temporalToleranceHours: options.temporalToleranceHours,
  }).freshness;
}

function hasValidNumericObservation(
  observations: Record<string, unknown>,
  keys?: string[]
): boolean {
  const entries = keys
    ? keys.map((k) => [k, observations[k]] as const)
    : Object.entries(observations);
  return entries.some(([, value]) => typeof value === 'number' && Number.isFinite(value));
}

export interface EvidenceCheckOptions {
  relevantKeys?: string[];
  nowMs?: number;
  missionWindow?: SpatialTemporalMissionWindow | null;
  missionCoordinates?: { latitude: number; longitude: number } | null;
  spatialToleranceKm?: number;
}

/**
 * Shared evidence workspace allowing specialized agents to exchange real,
 * provenance-tagged tool observations without re-fetching or hallucinating data.
 */
export class EvidenceWorkspace {
  private readonly records: EvidenceRecord[] = [];
  private seq = 0;

  add(record: AddEvidenceInput): EvidenceRecord {
    this.seq += 1;
    const providerKey = inferProviderKey(record.source, record.providerKey);
    const temporal =
      record.temporal ??
      buildTemporalMetadata({
        observationTime: record.observationTime ?? null,
        forecastIssueTime: record.forecastIssueTime ?? null,
        forecastValidTime: record.forecastValidTime ?? record.observedAt ?? null,
        validUntil: record.validUntil ?? null,
        retrievedAt: record.fetchedAt,
        sourceTimezone: record.sourceTimezone ?? null,
      });

    // Normalize observedAt to UTC ISO when parseable; never keep garbage strings as valid timestamps
    const observedAt = temporal.primaryTimeUtc;

    // Enforce Phase 9 safety rule: missing/invalid timestamps can NEVER be marked fresh/recent
    const freshness: EvidenceFreshness =
      observedAt === null ? 'unknown' : record.freshness;

    const {
      sourceTimezone: _tz,
      forecastIssueTime: _fi,
      forecastValidTime: _fv,
      validUntil: _vu,
      observationTime: _ot,
      ...rest
    } = record;

    const saved: EvidenceRecord = {
      ...rest,
      id: `ev_${this.seq}`,
      providerKey,
      observedAt,
      freshness,
      temporal,
    };
    this.records.push(saved);
    return saved;
  }

  getAll(): EvidenceRecord[] {
    return [...this.records];
  }

  getByVariableGroup(group: EvidenceRecord['variableGroup']): EvidenceRecord[] {
    return this.records.filter((r) => r.variableGroup === group);
  }

  getSources(): string[] {
    const out = new Set<string>();
    for (const r of this.records) {
      if (
        r.availability === 'connected' ||
        r.availability === 'partial' ||
        r.availability === 'unavailable'
      ) {
        if (r.source) out.add(r.source);
      }
    }
    return Array.from(out);
  }

  getDistinctProviderKeys(): string[] {
    const out = new Set<string>();
    for (const r of this.records) {
      if (
        r.relevantToLiveQuery &&
        (r.availability === 'connected' || r.availability === 'partial')
      ) {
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
  isUsableLiveRecord(
    record: EvidenceRecord,
    optionsOrKeys?: string[] | EvidenceCheckOptions
  ): boolean {
    const opts: EvidenceCheckOptions = Array.isArray(optionsOrKeys)
      ? { relevantKeys: optionsOrKeys }
      : (optionsOrKeys ?? {});

    if (!record.relevantToLiveQuery) return false;
    if (
      record.availability === 'unavailable' ||
      record.availability === 'failed' ||
      record.availability === 'skipped'
    ) {
      return false;
    }

    const temporalCheck = evaluateTemporalValidity(
      record.temporal.primaryTimeUtc ?? record.observedAt,
      {
        sourceTimezone: record.temporal.sourceTimezone,
        nowMs: opts.nowMs,
        missionWindow: opts.missionWindow,
        validUntilRaw: record.temporal.validUntilUtc,
      }
    );

    if (
      record.freshness === 'stale' ||
      record.freshness === 'unknown' ||
      temporalCheck.freshness === 'stale' ||
      temporalCheck.freshness === 'unknown'
    ) {
      return false;
    }

    if (temporalCheck.timeAlignment === 'misaligned') {
      return false;
    }

    const spatialTol =
      opts.spatialToleranceKm ??
      opts.missionWindow?.spatialToleranceKm ??
      DEFAULT_SPATIAL_TOLERANCE_KM;
    const missionCoords =
      opts.missionCoordinates ?? opts.missionWindow?.missionCoordinates ?? null;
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

  getUsableLiveEvidence(
    optionsOrKeys?: string[] | EvidenceCheckOptions
  ): EvidenceRecord[] {
    return this.records.filter((r) => this.isUsableLiveRecord(r, optionsOrKeys));
  }

  /**
   * Produces an accurate breakdown of evidence usability, strictly separating
   * usable live, stale, unknown-timestamp, misaligned-window, spatial-mismatch,
   * unavailable, failed, skipped, rejected partial, and irrelevant records.
   */
  countEvidenceBreakdown(
    optionsOrKeys?: string[] | EvidenceCheckOptions
  ): EvidenceCountBreakdown {
    const opts: EvidenceCheckOptions = Array.isArray(optionsOrKeys)
      ? { relevantKeys: optionsOrKeys }
      : (optionsOrKeys ?? {});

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

    const spatialTol =
      opts.spatialToleranceKm ??
      opts.missionWindow?.spatialToleranceKm ??
      DEFAULT_SPATIAL_TOLERANCE_KM;
    const missionCoords =
      opts.missionCoordinates ?? opts.missionWindow?.missionCoordinates ?? null;

    for (const r of this.records) {
      if (!r.relevantToLiveQuery) {
        irrelevantCount += 1;
        continue;
      }
      if (r.availability === 'failed') {
        failedCount += 1;
        continue;
      }
      if (r.availability === 'skipped') {
        skippedCount += 1;
        continue;
      }
      if (r.availability === 'unavailable') {
        unavailableCount += 1;
        continue;
      }

      const temporalCheck = evaluateTemporalValidity(
        r.temporal.primaryTimeUtc ?? r.observedAt,
        {
          sourceTimezone: r.temporal.sourceTimezone,
          nowMs: opts.nowMs,
          missionWindow: opts.missionWindow,
          validUntilRaw: r.temporal.validUntilUtc,
        }
      );

      if (r.freshness === 'stale' || temporalCheck.freshness === 'stale') {
        staleCount += 1;
        continue;
      }
      if (r.freshness === 'unknown' || temporalCheck.freshness === 'unknown') {
        unknownTimeCount += 1;
        continue;
      }
      if (temporalCheck.timeAlignment === 'misaligned') {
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
        if (r.availability === 'partial') {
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
      irrelevantCount,
    };
  }

  /**
   * Runs the full Phase 9 multi-source spatial-temporal correlation engine
   * across all records in the workspace.
   */
  correlate(params: {
    userQuery: string;
    missionLabel?: string | null;
    missionCoordinates?: { latitude: number; longitude: number } | null;
    requestedTimeWindow?: string | null;
    nowMs?: number;
    config?: SpatialTemporalConfig;
  }): SpatialTemporalCorrelationReport {
    return correlateEvidence({
      records: this.records,
      userQuery: params.userQuery,
      missionLabel: params.missionLabel,
      missionCoordinates: params.missionCoordinates,
      requestedTimeWindow: params.requestedTimeWindow,
      nowMs: params.nowMs,
      config: params.config,
    });
  }

  /**
   * Detects conflicting numeric observations using normalized units, spatial/temporal
   * matching tolerances, and provider provenance deduplication.
   */
  detectConflicts(options?: {
    missionWindow?: SpatialTemporalMissionWindow | null;
    spatialToleranceKm?: number;
    nowMs?: number;
  }): EvidenceConflict[] {
    const window =
      options?.missionWindow ??
      parseMissionTimeWindow(
        null,
        options?.nowMs ?? Date.now(),
        null,
        null,
        options?.spatialToleranceKm ? { spatialToleranceKm: options.spatialToleranceKm } : {}
      );

    return correlateEvidence({
      records: this.records,
      userQuery: '',
      missionCoordinates: window.missionCoordinates,
      requestedTimeWindow: window.rawText,
      nowMs: options?.nowMs,
      config: {
        spatialToleranceKm: options?.spatialToleranceKm ?? window.spatialToleranceKm,
        temporalToleranceHours: window.temporalToleranceHours,
      },
    }).conflicts;
  }
}
