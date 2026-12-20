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

export function useMarineWeather(
  location: ActiveLocation,
  onGpsResolved?: (coords: {
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  }) => void
): MarineWeatherController {
  const [data, setData] = useState<MarineWeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [cooldownUntilByKey, setCooldownUntilByKey] = useState<Record<string, number>>({});
  const [, setTick] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const locKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;

  const runFetch = useCallback(
    async (bypassCache: boolean) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const result = await fetchMarineWeather({
          latitude: location.latitude,
          longitude: location.longitude,
          bypassCache,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setData(result);
          if (bypassCache) {
            setCooldownUntilByKey((prev) => ({
              ...prev,
              [locKey]: Date.now() + MANUAL_REFRESH_COOLDOWN_MS,
            }));
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load marine weather data right now.'
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [location.latitude, location.longitude, locKey]
  );

  useEffect(() => {
    void runFetch(false);
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [runFetch]);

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
    if (loading) return;
    if ((cooldownUntilByKey[locKey] ?? 0) > Date.now()) return;
    void runFetch(true);
  }, [loading, cooldownUntilByKey, locKey, runFetch]);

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
