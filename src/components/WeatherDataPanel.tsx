import { AlertTriangle, Crosshair, Info, RefreshCw } from 'lucide-react';
import {
  DATA_SOURCE_LICENSE_NOTE,
  degreesToCompass,
  describeWeatherCode,
  formatCoordinates,
  formatForecastTimestamp,
  formatUpdatedTime,
  formatWindValue,
  getWindUnitLabel,
} from '../services/marineWeatherService';
import type { ActiveLocation, MarineWeatherData, UnitSystem } from '../types/navigation';

interface WeatherDataPanelProps {
  location: ActiveLocation;
  data: MarineWeatherData | null;
  loading: boolean;
  error: string | null;
  cooldownSeconds: number;
  unitSystem: UnitSystem;
  onRefresh: () => void;
  gpsLoading: boolean;
  gpsError: string | null;
  onUseGps: () => void;
  onUseHarbour?: () => void;
}

export function WeatherDataPanel({
  location,
  data,
  loading,
  error,
  cooldownSeconds,
  unitSystem,
  onRefresh,
  gpsLoading,
  gpsError,
  onUseGps,
  onUseHarbour,
}: WeatherDataPanelProps) {
  const windUnit = getWindUnitLabel(unitSystem);

  const cards = [
    {
      id: 'wind-speed',
      label: 'Wind Speed',
      value: data ? formatWindValue(data.windSpeedKn, unitSystem) : '—',
      unit: windUnit,
      detail: data?.windSpeedKn !== null && data?.windSpeedKn !== undefined
        ? '10 m surface wind'
        : 'Unavailable',
    },
    {
      id: 'wind-dir',
      label: 'Wind Direction',
      value:
        data && data.windDirectionDeg !== null
          ? `${degreesToCompass(data.windDirectionDeg)}`
          : '—',
      unit:
        data && data.windDirectionDeg !== null
          ? `${Math.round(data.windDirectionDeg)}°`
          : 'deg',
      detail: 'Coming from bearing',
    },
    {
      id: 'wave-height',
      label: 'Wave Height',
      value: data && data.waveHeightM !== null ? data.waveHeightM.toFixed(2) : '—',
      unit: 'm',
      detail:
        data && data.waveHeightM !== null ? 'Combined significant height' : 'No marine grid data',
    },
    {
      id: 'wave-period',
      label: 'Wave Period',
      value: data && data.wavePeriodS !== null ? data.wavePeriodS.toFixed(1) : '—',
      unit: 's',
      detail: data && data.wavePeriodS !== null ? 'Mean wave period' : 'No marine grid data',
    },
    {
      id: 'sst',
      label: 'Sea Surface Temp',
      value: data && data.seaSurfaceTempC !== null ? data.seaSurfaceTempC.toFixed(1) : '—',
      unit: '°C',
      detail:
        data && data.seaSurfaceTempC !== null ? 'Upper ocean model grid' : 'No marine grid data',
    },
    {
      id: 'air-temp',
      label: 'Air Temperature',
      value: data && data.airTemperatureC !== null ? data.airTemperatureC.toFixed(1) : '—',
      unit: '°C',
      detail: data && data.airTemperatureC !== null ? '2 m air temperature' : 'Unavailable',
    },
    {
      id: 'condition',
      label: 'Weather Condition',
      value: data ? describeWeatherCode(data.weatherCode) : '—',
      unit: '',
      detail:
        data && data.weatherCode !== null
          ? `WMO code ${Math.round(data.weatherCode)}`
          : 'Unavailable',
      isTextValue: true,
    },
    {
      id: 'timestamp',
      label: 'Forecast Timestamp',
      value: data ? formatForecastTimestamp(data.forecastTime, data.timezoneAbbreviation) : '—',
      unit: '',
      detail: data?.timezone ? `Zone: ${data.timezone}` : 'Model valid time',
      isTextValue: true,
    },
  ];

  const refreshDisabled = loading || cooldownSeconds > 0;

  return (
    <div className="space-y-4">
      {/* Control & Attribution Row */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="text-xs sm:text-sm text-[#425B70] dark:text-[#96B0C6] space-y-0.5">
          <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
            {location.label} ·{' '}
            <span className="font-mono font-normal tabular-nums">
              {formatCoordinates(location.latitude, location.longitude)}
            </span>
          </p>
          <p>
            Source: {data?.sourceLabel ?? 'Open-Meteo Weather & Marine APIs'} · Last updated:{' '}
            <span className="font-mono tabular-nums">
              {data ? formatUpdatedTime(data.fetchedAt) : loading ? 'Fetching…' : 'Not loaded'}
            </span>
            {data?.fromCache ? ' (cached)' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onUseGps}
            disabled={gpsLoading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Crosshair
              className={`h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8] ${gpsLoading ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            {gpsLoading ? 'Locating…' : 'Use GPS'}
          </button>

          {(location.kind === 'gps' || location.kind === 'point') && onUseHarbour && (
            <button
              type="button"
              onClick={onUseHarbour}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] transition-colors cursor-pointer whitespace-nowrap"
            >
              Use Harbour
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshDisabled}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-4 py-2 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading
              ? 'Refreshing…'
              : cooldownSeconds > 0
                ? `Refresh (${cooldownSeconds}s)`
                : 'Refresh'}
          </button>
        </div>
      </div>

      {/* GPS Error Notice */}
      {gpsError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] px-5 py-3.5 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{gpsError}</p>
        </div>
      )}

      {/* API Error Notice */}
      {error && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] px-5 py-4 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold">Forecast request failed</p>
              <p className="mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[40px] shrink-0 rounded-xl border border-[#DC8F8F] dark:border-[#7F3636] px-4 text-sm font-semibold hover:bg-[#F9E1E1] dark:hover:bg-[#2E1414] transition-colors cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {/* Partial Feed Warnings (e.g., inland GPS coordinate or one endpoint down) */}
      {data && data.partialWarnings.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-3.5 text-sm text-[#5C3A0E] dark:text-[#F6D59D]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
            aria-hidden="true"
          />
          <ul className="space-y-1">
            {data.partialWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Metric Grid (preserves existing card style & tabular numerals) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <div
            key={card.id}
            className={`rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5 ${
              loading && !data ? 'animate-pulse' : ''
            }`}
          >
            <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
              {card.label}
            </p>
            {loading && !data ? (
              <div className="mt-3 h-8 w-24 rounded-md bg-[#E3EAF0] dark:bg-[#162F44]" />
            ) : card.isTextValue ? (
              <p className="mt-3 font-display text-lg sm:text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8] leading-snug">
                {card.value}
              </p>
            ) : (
              <p className="mt-3 font-mono text-2xl sm:text-3xl font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                {card.value}{' '}
                {card.unit && (
                  <span className="text-sm font-normal text-[#526A7E] dark:text-[#8CA8C0]">
                    {card.unit}
                  </span>
                )}
              </p>
            )}
            <p className="mt-2 text-xs text-[#526A7E] dark:text-[#8CA8C0] leading-relaxed">
              {card.detail}
            </p>
          </div>
        ))}
      </div>

      {/* Model Grid Coordinates + Commercial License & Safety Disclaimer */}
      <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] px-5 py-4 text-xs leading-relaxed text-[#425B70] dark:text-[#96B0C6] space-y-2">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">
                Not a safety clearance:
              </strong>{' '}
              ORCA – SAGAR does not declare sea conditions safe for fishing. Always check official
              IMD / INCOIS marine bulletins, harbour warning signals, and local Coast Guard
              advisories before departing port.
            </p>
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">
                API license notice:
              </strong>{' '}
              {DATA_SOURCE_LICENSE_NOTE}
            </p>
            {data && (data.marineGridLatitude !== null && data.marineGridLongitude !== null) && (
              <p className="font-mono text-[11px] text-[#526A7E] dark:text-[#7E9AB3] tabular-nums">
                Nearest ocean model cell:{' '}
                {formatCoordinates(data.marineGridLatitude, data.marineGridLongitude)} (snapped
                offshore via cell_selection=sea)
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
