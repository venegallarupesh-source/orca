import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Crosshair,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react';
import { INDIAN_HARBOURS } from '../data/platformContent';
import {
  degreesToCompass,
  formatCoordinates,
  formatForecastTimestamp,
  formatHourLabel,
  formatUpdatedTime,
} from '../services/marineWeatherService';
import { OCEAN_PROVIDER_AUDIT } from '../services/oceanIntelligenceService';
import type { ActiveLocation, AppView, UnitSystem } from '../types/navigation';
import type {
  DatasetAccessStatus,
  DatasetKind,
  OceanDatasetRecord,
  OceanIntelligenceSnapshot,
} from '../types/oceanIntelligence';

interface OceanIntelligenceViewProps {
  onNavigate: (view: AppView) => void;
  selectedHarbourId: string;
  onSelectHarbour: (id: string) => void;
  activeLocation: ActiveLocation;
  onUseGps: () => void;
  onUseHarbour: () => void;
  gpsLoading: boolean;
  gpsError: string | null;
  snapshot: OceanIntelligenceSnapshot | null;
  loading: boolean;
  error: string | null;
  cooldownSeconds: number;
  onRefresh: () => void;
  unitSystem: UnitSystem;
}

const KIND_LABELS: Record<DatasetKind, string> = {
  satellite_observation: 'Satellite observation',
  model_forecast: 'Model forecast',
  historical_archive: 'Historical / station archive',
};

const ACCESS_LABELS: Record<DatasetAccessStatus, { label: string; className: string }> = {
  connected: { label: 'Connected (live)', className: 'text-[#166534] dark:text-[#86EFAC]' },
  cors_blocked: { label: 'CORS blocked in browser', className: 'text-[#B45309] dark:text-[#FBBF24]' },
  auth_required: { label: 'Registration / auth required', className: 'text-[#B45309] dark:text-[#FBBF24]' },
  unavailable: { label: 'Unavailable', className: 'text-[#9A3412] dark:text-[#FDBA74]' },
};

function convertCurrentSpeed(kmh: number, unitSystem: UnitSystem): number {
  return unitSystem === 'nautical' ? kmh / 1.852 : kmh;
}

function OceanSeriesChart({
  dataset,
  unitSystem,
}: {
  dataset: OceanDatasetRecord;
  unitSystem: UnitSystem;
}) {
  const isCurrent = dataset.variable === 'ocean_surface_currents';
  const unitLabel = isCurrent
    ? unitSystem === 'nautical'
      ? 'kn'
      : 'km/h'
    : dataset.unit;

  const validPoints = dataset.series
    .filter((p): p is { time: string; value: number } => p.value !== null)
    .map((p) => ({
      time: p.time,
      value: isCurrent ? convertCurrentSpeed(p.value, unitSystem) : p.value,
    }));

  if (validPoints.length < 2) {
    return null;
  }

  const width = 560;
  const height = 132;
  const padX = 10;
  const padY = 14;

  const values = validPoints.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(maxVal - minVal, 0.05);

  const coords = validPoints.map((pt, idx) => {
    const x = padX + (idx / (validPoints.length - 1)) * (width - padX * 2);
    const y = height - padY - ((pt.value - minVal) / span) * (height - padY * 2);
    return { x, y, pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const first = validPoints[0];
  const last = validPoints[validPoints.length - 1];

  return (
    <div className="mt-4 pt-4 border-t border-[#E6EDF3] dark:border-[#162F44]">
      <div className="flex items-center justify-between gap-2 text-xs text-[#526A7E] dark:text-[#8CA8C0] mb-2">
        <span>24-hour model forecast series ({validPoints.length} hourly points)</span>
        <span className="font-mono tabular-nums">
          Min {minVal.toFixed(2)} · Max {maxVal.toFixed(2)} {unitLabel}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${dataset.title} 24-hour model forecast trend from ${minVal.toFixed(2)} to ${maxVal.toFixed(2)} ${unitLabel}`}
        className="w-full h-[120px] rounded-xl bg-[#F4F7F9] dark:bg-[#081927]"
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={height / 2}
          y2={height / 2}
          stroke="currentColor"
          strokeOpacity={0.12}
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-[#0A5E7A] dark:text-[#38BDF8]"
          points={polyline}
        />
        {coords.map((c, idx) =>
          idx === 0 || idx === coords.length - 1 ? (
            <circle
              key={c.pt.time}
              cx={c.x}
              cy={c.y}
              r={4}
              className="fill-[#0A5E7A] dark:fill-[#38BDF8]"
            />
          ) : null
        )}
      </svg>

      <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-[#526A7E] dark:text-[#7E9AB3] tabular-nums">
        <span>{formatHourLabel(first.time)}</span>
        <span>{formatHourLabel(last.time)}</span>
      </div>
    </div>
  );
}

export function OceanIntelligenceView({
  onNavigate,
  selectedHarbourId,
  onSelectHarbour,
  activeLocation,
  onUseGps,
  onUseHarbour,
  gpsLoading,
  gpsError,
  snapshot,
  loading,
  error,
  cooldownSeconds,
  onRefresh,
  unitSystem,
}: OceanIntelligenceViewProps) {
  const [showSchemaPreview, setShowSchemaPreview] = useState(false);

  const connectedDatasets =
    snapshot?.datasets.filter((d) => d.accessStatus === 'connected') ?? [];
  const unavailableDatasets =
    snapshot?.datasets.filter((d) => d.accessStatus !== 'connected') ?? [];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <button
        type="button"
        onClick={() => onNavigate('dashboard')}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Fishermen Dashboard
      </button>

      {/* Header */}
      <div className="mt-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            Satellite Earth Observation &amp; Ocean Intelligence · Non-commercial prototype
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Ocean intelligence dashboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            {activeLocation.label} ·{' '}
            <span className="font-mono text-xs sm:text-sm tabular-nums">
              {formatCoordinates(activeLocation.latitude, activeLocation.longitude)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select harbour for ocean intelligence"
            value={activeLocation.kind === 'harbour' ? activeLocation.id : selectedHarbourId}
            onChange={(e) => onSelectHarbour(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-3.5 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            {INDIAN_HARBOURS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.state})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onUseGps}
            disabled={gpsLoading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Crosshair
              className={`h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8] ${gpsLoading ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            {gpsLoading ? 'Locating…' : 'Use GPS'}
          </button>

          {(activeLocation.kind === 'gps' || activeLocation.kind === 'point') && (
            <button
              type="button"
              onClick={onUseHarbour}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer whitespace-nowrap"
            >
              Use Harbour
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || cooldownSeconds > 0}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-4 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-55 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading
              ? 'Loading…'
              : cooldownSeconds > 0
                ? `Refresh (${cooldownSeconds}s)`
                : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Data Type Legend */}
      <div className="mt-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] px-5 py-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed">
          <div>
            <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">Model forecast</p>
            <p className="mt-0.5 text-[#425B70] dark:text-[#96B0C6]">
              Numerical ocean physics output (~8 km grid). Currently active for SST, surface
              currents, and combined sea level height (MSL).
            </p>
          </div>
          <div>
            <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">Satellite observation</p>
            <p className="mt-0.5 text-[#425B70] dark:text-[#96B0C6]">
              Direct space-borne radiometer/ocean-colour measurements. Requires CORS proxy or
              agency registration for browser apps.
            </p>
          </div>
          <div>
            <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Historical / station archive
            </p>
            <p className="mt-0.5 text-[#425B70] dark:text-[#96B0C6]">
              Archived composites (e.g. 2022 MODIS CHLA) or official port tide-gauge tables
              referenced to Lowest Astronomical Tide (LAT).
            </p>
          </div>
        </div>
      </div>

      {gpsError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] px-5 py-3.5 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{gpsError}</p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] px-5 py-4 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
        >
          <p>
            <strong>Ocean intelligence request failed:</strong> {error}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] rounded-xl border border-[#DC8F8F] dark:border-[#7F3636] px-4 text-sm font-semibold cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {snapshot && snapshot.warnings.length > 0 && (
        <div
          role="status"
          className="mt-6 flex items-start gap-3 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-3.5 text-sm text-[#5C3A0E] dark:text-[#F6D59D]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#FBBF24]" aria-hidden="true" />
          <ul className="space-y-1">
            {snapshot.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Connected Live Datasets */}
      <section className="mt-8" aria-labelledby="connected-datasets-heading">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <h2
            id="connected-datasets-heading"
            className="font-display text-xl sm:text-2xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            Connected ocean model datasets
          </h2>
          {snapshot && (
            <p className="text-xs text-[#526A7E] dark:text-[#8CA8C0] font-mono tabular-nums">
              Updated {formatUpdatedTime(snapshot.fetchedAt)}
              {snapshot.fromCache ? ' (cached)' : ''}
              {snapshot.modelGridLocation.latitude !== null &&
              snapshot.modelGridLocation.longitude !== null
                ? ` · Grid ${formatCoordinates(
                    snapshot.modelGridLocation.latitude,
                    snapshot.modelGridLocation.longitude
                  )}`
                : ''}
            </p>
          )}
        </div>

        {loading && !snapshot ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-64 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {connectedDatasets.map((dataset) => {
              const isCurrent = dataset.variable === 'ocean_surface_currents';
              const displayUnit = isCurrent
                ? unitSystem === 'nautical'
                  ? 'kn'
                  : 'km/h'
                : dataset.unit;
              const displayVal =
                dataset.currentValue !== null
                  ? (isCurrent
                      ? convertCurrentSpeed(dataset.currentValue, unitSystem)
                      : dataset.currentValue
                    ).toFixed(isCurrent ? 2 : dataset.variable === 'sea_surface_temperature' ? 1 : 2)
                  : '—';

              return (
                <article
                  key={dataset.variable}
                  className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                      {KIND_LABELS[dataset.kind]} · {dataset.spatialResolution}
                    </p>
                    <span className="text-xs font-bold text-[#166534] dark:text-[#86EFAC]">
                      {ACCESS_LABELS[dataset.accessStatus].label}
                    </span>
                  </div>

                  <h3 className="mt-2 font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {dataset.title}
                  </h3>

                  <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1">
                    <p className="font-mono text-3xl font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                      {displayVal}{' '}
                      <span className="text-sm font-normal text-[#526A7E] dark:text-[#8CA8C0]">
                        {displayUnit}
                      </span>
                    </p>
                    {dataset.secondaryValue !== undefined && dataset.secondaryValue !== null && (
                      <p className="text-sm font-mono text-[#3A5166] dark:text-[#A9C0D4] tabular-nums">
                        {dataset.secondaryLabel}: {degreesToCompass(dataset.secondaryValue)}{' '}
                        {Math.round(dataset.secondaryValue)}
                        {dataset.secondaryUnit}
                      </p>
                    )}
                  </div>

                  <dl className="mt-4 pt-4 border-t border-[#E6EDF3] dark:border-[#162F44] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Source</dt>
                      <dd className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                        {dataset.sourceAgency}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Observation time</dt>
                      <dd className="font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                        {formatForecastTimestamp(
                          dataset.observationTime,
                          snapshot?.timezoneAbbreviation
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Data freshness</dt>
                      <dd className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                        {dataset.freshnessLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Temporal cadence</dt>
                      <dd className="text-[#0B1F33] dark:text-[#ECF3F8]">
                        {dataset.temporalResolution}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-3 text-xs leading-relaxed text-[#526A7E] dark:text-[#8CA8C0]">
                    {dataset.datumOrConvention}. {dataset.caveat}
                  </p>

                  <OceanSeriesChart dataset={dataset} unitSystem={unitSystem} />
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Unavailable / Auth-Required Datasets */}
      {unavailableDatasets.length > 0 && (
        <section className="mt-10" aria-labelledby="pending-datasets-heading">
          <h2
            id="pending-datasets-heading"
            className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8] mb-4"
          >
            Not connected in browser prototype
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {unavailableDatasets.map((dataset) => (
              <article
                key={dataset.variable}
                className="rounded-2xl border border-dashed border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    {KIND_LABELS[dataset.kind]} · {dataset.spatialResolution}
                  </p>
                  <span
                    className={`text-xs font-bold ${ACCESS_LABELS[dataset.accessStatus].className}`}
                  >
                    {ACCESS_LABELS[dataset.accessStatus].label}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  {dataset.title}
                </h3>
                <p className="mt-2 font-mono text-2xl font-medium text-[#6B8499] dark:text-[#63849F]">
                  — <span className="text-sm font-normal">{dataset.unit}</span>
                </p>
                <p className="mt-2 text-xs font-medium text-[#425B70] dark:text-[#96B0C6]">
                  Source: {dataset.sourceAgency}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-[#526A7E] dark:text-[#8CA8C0]">
                  {dataset.caveat}
                </p>
                <a
                  href={dataset.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline"
                >
                  Open provider documentation
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Provider Data Access Audit Table */}
      <section className="mt-12 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E3EAF0] dark:border-[#162F44]">
          <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
            Earth observation provider access audit
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#526A7E] dark:text-[#8CA8C0]">
            Verified registration, CORS, licensing, and probe outcomes across major Indian and
            global ocean agencies.
          </p>
        </div>

        <div className="divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
          {OCEAN_PROVIDER_AUDIT.map((entry) => (
            <div key={entry.id} className="p-6 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  {entry.provider}
                </h3>
                <span className={`text-xs font-bold ${ACCESS_LABELS[entry.accessStatus].className}`}>
                  {ACCESS_LABELS[entry.accessStatus].label}
                </span>
              </div>
              <p className="text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                {KIND_LABELS[entry.datasetKind]} · {entry.resolutionNote} · {entry.platformOrService}
              </p>
              <p className="text-sm text-[#3A5166] dark:text-[#B5CBDD]">
                <strong>Variables:</strong> {entry.variablesCovered}
              </p>
              <p className="text-xs leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
                <strong>Access &amp; terms:</strong> {entry.authAndLicensing}
              </p>
              <p className="text-xs leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
                <strong>Verification result:</strong> {entry.testedOutcome}
              </p>
              <a
                href={entry.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline pt-1"
              >
                Visit official portal
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Standardized AI-Agent Schema Inspector */}
      <section className="mt-8 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSchemaPreview((prev) => !prev)}
          aria-expanded={showSchemaPreview}
          className="flex min-h-[58px] w-full items-center justify-between gap-4 px-6 py-4 text-left cursor-pointer hover:bg-[#EEF4F8] dark:hover:bg-[#0F263A] transition-colors"
        >
          <span className="flex items-center gap-2.5 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
            <Info className="h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            Standardized dataset payload (for future collaborative AI agents)
          </span>
          <ChevronDown
            className={`h-5 w-5 text-[#526A7E] dark:text-[#8CA8C0] transition-transform ${
              showSchemaPreview ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {showSchemaPreview && (
          <div className="px-6 pb-6">
            <p className="text-xs text-[#526A7E] dark:text-[#8CA8C0] mb-3">
              Live serialized OceanIntelligenceSnapshot schema version 1.0. No AI agents are
              connected in this phase.
            </p>
            <pre className="max-h-80 overflow-auto rounded-xl border border-[#D8E2EA] dark:border-[#162F44] bg-white dark:bg-[#06131F] p-4 text-[11px] font-mono leading-relaxed text-[#0B1F33] dark:text-[#CBDCEB]">
              {snapshot
                ? JSON.stringify(
                    {
                      ...snapshot,
                      datasets: snapshot.datasets.map((d) => ({
                        ...d,
                        seriesCount: d.series.length,
                        series: d.series.slice(0, 2),
                      })),
                    },
                    null,
                    2
                  )
                : 'Load a coastal location above to preview the live snapshot JSON.'}
            </pre>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigate('maps')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
              >
                Inspect on Ocean Maps
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('pfz')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
              >
                Open INCOIS PFZ section
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
