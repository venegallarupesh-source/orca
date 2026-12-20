import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchOceanIntelligence,
  OCEAN_REFRESH_COOLDOWN_MS,
} from '../services/oceanIntelligenceService';
import type { ActiveLocation } from '../types/navigation';
import type { OceanIntelligenceSnapshot } from '../types/oceanIntelligence';

export interface OceanIntelligenceController {
  snapshot: OceanIntelligenceSnapshot | null;
  loading: boolean;
  error: string | null;
  cooldownSeconds: number;
  refresh: () => void;
}

function getLocationKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

export function useOceanIntelligence(
  location: ActiveLocation
): OceanIntelligenceController {
  const [entry, setEntry] = useState<{
    key: string;
    snapshot: OceanIntelligenceSnapshot;
  } | null>(null);
  const [errorEntry, setErrorEntry] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [cooldownUntilByKey, setCooldownUntilByKey] = useState<Record<string, number>>({});
  const [, setTick] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const locKey = getLocationKey(location.latitude, location.longitude);

  const runFetch = useCallback(
    async (
      bypassCache: boolean,
      targetLabel: string,
      targetLat: number,
      targetLon: number,
      targetKey: string
    ) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingKey(targetKey);
      setErrorEntry((prev) => (prev?.key === targetKey ? null : prev));

      try {
        const result = await fetchOceanIntelligence({
          label: targetLabel,
          latitude: targetLat,
          longitude: targetLon,
          bypassCache,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setEntry({ key: targetKey, snapshot: result });
          setErrorEntry((prev) => (prev?.key === targetKey ? null : prev));
          if (bypassCache) {
            setCooldownUntilByKey((prev) => ({
              ...prev,
              [targetKey]: Date.now() + OCEAN_REFRESH_COOLDOWN_MS,
            }));
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setErrorEntry({
            key: targetKey,
            message:
              err instanceof Error
                ? err.message
                : 'Unable to load ocean intelligence data.',
          });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingKey((prev) => (prev === targetKey ? null : prev));
        }
      }
    },
    []
  );

  useEffect(() => {
    void runFetch(false, location.label, location.latitude, location.longitude, locKey);
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [runFetch, location.label, location.latitude, location.longitude, locKey]);

  const snapshot = entry?.key === locKey ? entry.snapshot : null;
  const error = errorEntry?.key === locKey ? errorEntry.message : null;
  const loading = loadingKey === locKey || (!snapshot && !error);

  const cooldownUntil = cooldownUntilByKey[locKey] ?? 0;
  const remainingMs = Math.max(0, cooldownUntil - Date.now());
  const cooldownSeconds = Math.ceil(remainingMs / 1000);

  useEffect(() => {
    if (remainingMs <= 0) return;
    const id = window.setInterval(() => {
      setTick((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [remainingMs]);

  const refresh = useCallback(() => {
    if (loadingKey === locKey) return;
    if ((cooldownUntilByKey[locKey] ?? 0) > Date.now()) return;
    void runFetch(true, location.label, location.latitude, location.longitude, locKey);
  }, [loadingKey, locKey, cooldownUntilByKey, runFetch, location.label, location.latitude, location.longitude]);

  return {
    snapshot,
    loading,
    error,
    cooldownSeconds,
    refresh,
  };
}
