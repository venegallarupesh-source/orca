import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchMarineWeather,
  MANUAL_REFRESH_COOLDOWN_MS,
  requestBrowserLocation,
} from '../services/marineWeatherService';
import type { ActiveLocation, MarineWeatherData } from '../types/navigation';

export interface MarineWeatherController {
  data: MarineWeatherData | null;
  loading: boolean;
  error: string | null;
  gpsLoading: boolean;
  gpsError: string | null;
  cooldownSeconds: number;
  refresh: () => void;
  activateGps: () => Promise<void>;
  clearGpsError: () => void;
}

function getLocationKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

export function useMarineWeather(
  location: ActiveLocation,
  onGpsResolved?: (coords: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  }) => void
): MarineWeatherController {
  // Scope fetched data and errors strictly to their location key so a previous
  // location's forecast can NEVER render under a newly selected location.
  const [dataEntry, setDataEntry] = useState<{ key: string; data: MarineWeatherData } | null>(null);
  const [errorEntry, setErrorEntry] = useState<{ key: string; message: string } | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [cooldownUntilByKey, setCooldownUntilByKey] = useState<Record<string, number>>({});
  const [, setTick] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const locKey = getLocationKey(location.latitude, location.longitude);

  const runFetch = useCallback(
    async (bypassCache: boolean, targetLat: number, targetLon: number, targetKey: string) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingKey(targetKey);
      setErrorEntry((prev) => (prev?.key === targetKey ? null : prev));

      try {
        const result = await fetchMarineWeather({
          latitude: targetLat,
          longitude: targetLon,
          bypassCache,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setDataEntry({ key: targetKey, data: result });
          setErrorEntry((prev) => (prev?.key === targetKey ? null : prev));
          if (bypassCache) {
            setCooldownUntilByKey((prev) => ({
              ...prev,
              [targetKey]: Date.now() + MANUAL_REFRESH_COOLDOWN_MS,
            }));
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!controller.signal.aborted) {
          setErrorEntry({
            key: targetKey,
            message:
              err instanceof Error
                ? err.message
                : 'Unable to load marine weather data right now.',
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
    void runFetch(false, location.latitude, location.longitude, locKey);
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [runFetch, location.latitude, location.longitude, locKey]);

  const data = dataEntry?.key === locKey ? dataEntry.data : null;
  const error = errorEntry?.key === locKey ? errorEntry.message : null;
  const loading = loadingKey === locKey || (!data && !error);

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
    void runFetch(true, location.latitude, location.longitude, locKey);
  }, [loadingKey, locKey, cooldownUntilByKey, runFetch, location.latitude, location.longitude]);

  const activateGps = useCallback(async () => {
    setGpsLoading(true);
    setGpsError(null);
    try {
      const coords = await requestBrowserLocation();
      onGpsResolved?.(coords);
    } catch (err) {
      setGpsError(
        err instanceof Error ? err.message : 'Unable to determine browser GPS location.'
      );
    } finally {
      setGpsLoading(false);
    }
  }, [onGpsResolved]);

  const clearGpsError = useCallback(() => setGpsError(null), []);

  return {
    data,
    loading,
    error,
    gpsLoading,
    gpsError,
    cooldownSeconds,
    refresh,
    activateGps,
    clearGpsError,
  };
}
