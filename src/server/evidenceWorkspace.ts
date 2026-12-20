import type {
  EvidenceConflict,
  EvidenceCountBreakdown,
  EvidenceFreshness,
  EvidenceRecord,
} from '../types/agents';

const FRESH_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours
const RECENT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
const CONFLICT_PROXIMITY_DEG = 0.5;

const CONFLICT_THRESHOLDS: Record<string, { threshold: number; unit: string; label: string }> = {
  seaSurfaceTempC: { threshold: 0.5, unit: '°C', label: 'Sea Surface Temperature' },
  waveHeightM: { threshold: 0.2, unit: 'm', label: 'Wave Height' },
  windSpeedKn: { threshold: 3.0, unit: 'kn', label: 'Wind Speed' },
};

/**
 * Classifies observation freshness safely.
 * Returns `unknown` when timestamp is missing/unparseable rather than assuming fresh.
 */
export function classifyEvidenceFreshness(
  observedAtIso: string | null,
  nowMs: number = Date.now()
): EvidenceFreshness {
  if (!observedAtIso || observedAtIso.trim().length === 0) return 'unknown';
  const trimmed = observedAtIso.trim();
  // Open-Meteo local timestamps without offset (e.g. "2026-12-20T11:30") are parsed carefully
  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed);
  const parsed = Date.parse(hasZone ? trimmed : `${trimmed}Z`);
  if (Number.isNaN(parsed)) return 'unknown';

  const ageMs = nowMs - parsed;
  // Allow modest timezone-offset skew (up to 14 hours ahead when offset wasn't provided)
  if (!hasZone && ageMs < 0 && Math.abs(ageMs) <= 14 * 60 * 60 * 1000) {
    return 'fresh';
  }
  if (ageMs < -2 * 60 * 60 * 1000) return 'fresh'; // Near-term forecast
  if (ageMs <= FRESH_MAX_AGE_MS) return 'fresh';
  if (ageMs <= RECENT_MAX_AGE_MS) return 'recent';
  return 'stale';
}

function hasValidNumericObservation(observations: Record<string, unknown>, keys?: string[]): boolean {
  const entries = keys
    ? keys.map((k) => [k, observations[k]] as const)
    : Object.entries(observations);
  return entries.some(([, value]) => typeof value === 'number' && Number.isFinite(value));
}

function isNearCoordinate(
  a: { latitude: number; longitude: number } | null,
  b: { latitude: number; longitude: number } | null
): boolean {
  if (!a || !b) return false;
  return (
    Math.abs(a.latitude - b.latitude) <= CONFLICT_PROXIMITY_DEG &&
    Math.abs(a.longitude - b.longitude) <= CONFLICT_PROXIMITY_DEG
  );
}

/**
 * Shared evidence workspace allowing specialized agents to exchange real,
 * provenance-tagged tool observations without re-fetching or hallucinating data.
 */
export class EvidenceWorkspace {
  private readonly records: EvidenceRecord[] = [];
  private seq = 0;

  add(record: Omit<EvidenceRecord, 'id'>): EvidenceRecord {
    this.seq += 1;
    const saved: EvidenceRecord = {
      ...record,
      id: `ev_${this.seq}`,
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
      if (r.availability === 'connected' || r.availability === 'partial' || r.availability === 'unavailable') {
        if (r.source) out.add(r.source);
      }
    }
    return Array.from(out);
  }

  /**
   * Determines whether a single record represents genuinely usable live evidence.
   * Unavailable, failed, skipped, stale, or non-live metadata records are strictly excluded.
   * Partial records are accepted ONLY if they contain at least one valid numeric observation
   * for the relevant live variables.
   */
  isUsableLiveRecord(record: EvidenceRecord, relevantKeys?: string[]): boolean {
    if (!record.relevantToLiveQuery) return false;
    if (record.availability === 'unavailable' || record.availability === 'failed' || record.availability === 'skipped') {
      return false;
    }
    if (record.freshness === 'stale') {
      return false;
    }
    if (record.availability === 'partial') {
      return hasValidNumericObservation(record.observations, relevantKeys);
    }
    return hasValidNumericObservation(record.observations, relevantKeys);
  }

  getUsableLiveEvidence(relevantKeys?: string[]): EvidenceRecord[] {
    return this.records.filter((r) => this.isUsableLiveRecord(r, relevantKeys));
  }

  /**
   * Fixes usableLiveEvidenceCount so unavailable, failed, skipped, stale,
   * irrelevant metadata, or empty partial responses never count as usable live evidence.
   */
  countEvidenceBreakdown(relevantKeys?: string[]): EvidenceCountBreakdown {
    let usableLiveCount = 0;
    let partialAcceptedCount = 0;
    let partialRejectedCount = 0;
    let staleCount = 0;
    let unavailableCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let irrelevantCount = 0;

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
      if (r.freshness === 'stale') {
        staleCount += 1;
        continue;
      }
      if (r.availability === 'partial') {
        if (hasValidNumericObservation(r.observations, relevantKeys)) {
          partialAcceptedCount += 1;
          usableLiveCount += 1;
        } else {
          partialRejectedCount += 1;
        }
        continue;
      }
      if (hasValidNumericObservation(r.observations, relevantKeys)) {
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
      unavailableCount,
      failedCount,
      skippedCount,
      irrelevantCount,
    };
  }

  /**
   * Detects conflicting numeric observations across independent live evidence records
   * for nearby coordinates (e.g., SST mismatch > 0.5 °C between two feeds).
   */
  detectConflicts(): EvidenceConflict[] {
    const conflicts: EvidenceConflict[] = [];
    const liveCandidates = this.records.filter(
      (r) =>
        r.relevantToLiveQuery &&
        (r.availability === 'connected' || r.availability === 'partial') &&
        r.freshness !== 'stale'
    );

    let conflictIdx = 0;

    for (const [varKey, meta] of Object.entries(CONFLICT_THRESHOLDS)) {
      const observations = liveCandidates
        .map((r) => ({
          record: r,
          value: r.observations[varKey],
        }))
        .filter(
          (entry): entry is { record: EvidenceRecord; value: number } =>
            typeof entry.value === 'number' && Number.isFinite(entry.value)
        );

      for (let i = 0; i < observations.length; i++) {
        for (let j = i + 1; j < observations.length; j++) {
          const a = observations[i];
          const b = observations[j];
          // Skip identical record pairs or distant locations
          if (a.record.id === b.record.id) continue;
          if (
            a.record.coordinates &&
            b.record.coordinates &&
            !isNearCoordinate(a.record.coordinates, b.record.coordinates)
          ) {
            continue;
          }
          const delta = Math.abs(a.value - b.value);
          if (delta > meta.threshold) {
            conflictIdx += 1;
            const locLabel = a.record.coordinates
              ? `${a.record.coordinates.latitude.toFixed(2)}°, ${a.record.coordinates.longitude.toFixed(2)}°`
              : a.record.label;
            conflicts.push({
              id: `conflict_${conflictIdx}`,
              variable: meta.label,
              unit: meta.unit,
              locationLabel: locLabel,
              records: [
                {
                  evidenceId: a.record.id,
                  agentId: a.record.producerAgent,
                  source: a.record.source,
                  value: Number(a.value.toFixed(2)),
                  observedAt: a.record.observedAt,
                },
                {
                  evidenceId: b.record.id,
                  agentId: b.record.producerAgent,
                  source: b.record.source,
                  value: Number(b.value.toFixed(2)),
                  observedAt: b.record.observedAt,
                },
              ],
              delta: Number(delta.toFixed(2)),
              threshold: meta.threshold,
              resolutionStatus: 'unresolved',
              note: `${meta.label} differs by ${delta.toFixed(2)} ${meta.unit} (exceeds tolerance ${meta.threshold} ${meta.unit}) between ${a.record.source} and ${b.record.source}.`,
            });
          }
        }
      }
    }

    return conflicts;
  }
}
