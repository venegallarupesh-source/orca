import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react';
import { INDIAN_HARBOURS } from '../data/platformContent';
import {
  formatCoordinates,
  formatUpdatedTime,
} from '../services/marineWeatherService';
import {
  fetchOfficialPfzAdvisory,
  OFFICIAL_PFZ_LINKS,
  PFZ_DISCLAIMER,
  PFZ_SOURCE_NAME,
} from '../services/pfzAdvisoryService';
import type {
  AppView,
  PfzAdvisoryRecord,
  PfzAdvisoryStatus,
} from '../types/navigation';

interface PfzViewProps {
  onNavigate: (view: AppView) => void;
  selectedHarbourId: string;
  onSelectHarbour: (id: string) => void;
}

const STATUS_META: Record<
  PfzAdvisoryStatus,
  { label: string; summary: string; textClass: string; borderClass: string; bgClass: string }
> = {
  current: {
    label: 'Current',
    summary: 'Verified advisory within its official validity period.',
    textClass: 'text-[#166534] dark:text-[#86EFAC]',
    borderClass: 'border-[#B9E2C6] dark:border-[#245338]',
    bgClass: 'bg-[#F0FAF3] dark:bg-[#0B2216]',
  },
  expired: {
    label: 'Expired',
    summary: 'Official validity period has ended—do not rely on this advisory.',
    textClass: 'text-[#9A3412] dark:text-[#FDBA74]',
    borderClass: 'border-[#EFC9AE] dark:border-[#633519]',
    bgClass: 'bg-[#FFF7F0] dark:bg-[#23140A]',
  },
  unavailable: {
    label: 'Unavailable',
    summary: 'No authorized live PFZ feed connected for this harbour.',
    textClass: 'text-[#5C3A0E] dark:text-[#F6D59D]',
    borderClass: 'border-[#E6C79C] dark:border-[#5E4521]',
    bgClass: 'bg-[#FDF7EE] dark:bg-[#1D160B]',
  },
};

export function PfzView({
  onNavigate,
  selectedHarbourId,
  onSelectHarbour,
}: PfzViewProps) {
  const [regionFilter, setRegionFilter] = useState<'ap' | 'all'>('ap');
  const [record, setRecord] = useState<PfzAdvisoryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleHarbours =
    regionFilter === 'ap'
      ? INDIAN_HARBOURS.filter((h) => h.priorityRegion === 'andhra-pradesh')
      : INDIAN_HARBOURS;

  const selectedHarbour =
    INDIAN_HARBOURS.find((h) => h.id === selectedHarbourId) ?? INDIAN_HARBOURS[0];

  const loadAdvisory = useCallback(async (harbourId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchOfficialPfzAdvisory(harbourId, signal);
      if (!signal?.aborted) {
        setRecord(next);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!signal?.aborted) {
        setRecord(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to check official PFZ advisory status right now.'
        );
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadAdvisory(selectedHarbour.id, controller.signal);
    return () => controller.abort();
  }, [selectedHarbour.id, loadAdvisory]);

  const activeRecord = record?.harbourId === selectedHarbour.id ? record : null;
  const activeStatus: PfzAdvisoryStatus = activeRecord?.status ?? 'unavailable';
  const statusStyle = STATUS_META[activeStatus];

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
            Official Fishing Zone Intelligence · Andhra Pradesh Priority
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Potential Fishing Zones (PFZ)
          </h1>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            Select your fishing harbour to inspect its official INCOIS coastal sector and open
            verified government advisory portals. No synthetic coordinates or heatmaps are
            generated.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAdvisory(selectedHarbour.id)}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-4 py-2 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-55 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading ? 'Checking…' : 'Check feed status'}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('maps')}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer whitespace-nowrap"
          >
            Open Ocean Maps
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Availability & Safety Disclaimer */}
      <div
        role="status"
        className="mt-8 flex items-start gap-3 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-4 text-sm text-[#5C3A0E] dark:text-[#F6D59D]"
      >
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
          aria-hidden="true"
        />
        <p className="leading-relaxed">
          <strong className="font-bold">Important notice:</strong> {PFZ_DISCLAIMER}
        </p>
      </div>

      {/* Harbour Selection (Prioritizing Andhra Pradesh) */}
      <section className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              <Anchor className="h-5 w-5 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
              Harbour selection
            </h2>
          </div>

          <div
            role="group"
            aria-label="Filter harbours by coastal priority"
            className="inline-flex w-full rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-[#F4F7F9] dark:bg-[#081927] p-1"
          >
            <button
              type="button"
              onClick={() => setRegionFilter('ap')}
              className={`min-h-[42px] flex-1 rounded-lg px-3 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                regionFilter === 'ap'
                  ? 'bg-[#0A5E7A] text-white dark:bg-[#38BDF8] dark:text-[#04131E]'
                  : 'text-[#3A5166] dark:text-[#A9C0D4]'
              }`}
            >
              Andhra Pradesh (5)
            </button>
            <button
              type="button"
              onClick={() => setRegionFilter('all')}
              className={`min-h-[42px] flex-1 rounded-lg px-3 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                regionFilter === 'all'
                  ? 'bg-[#0A5E7A] text-white dark:bg-[#38BDF8] dark:text-[#04131E]'
                  : 'text-[#3A5166] dark:text-[#A9C0D4]'
              }`}
            >
              All Indian Ports ({INDIAN_HARBOURS.length})
            </button>
          </div>

          <div className="divide-y divide-[#E9EFF4] dark:divide-[#162F44] border-y border-[#E9EFF4] dark:border-[#162F44] max-h-[380px] overflow-y-auto">
            {visibleHarbours.map((harbour) => {
              const active = harbour.id === selectedHarbour.id;
              return (
                <button
                  key={harbour.id}
                  type="button"
                  onClick={() => onSelectHarbour(harbour.id)}
                  aria-pressed={active}
                  className={`flex min-h-[60px] w-full flex-col items-start justify-center py-3 px-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEF6FA] dark:bg-[#10273B] text-[#0A5E7A] dark:text-[#38BDF8]'
                      : 'hover:bg-[#F6F9FB] dark:hover:bg-[#0D2234] text-[#0B1F33] dark:text-[#ECF3F8]'
                  }`}
                >
                  <span className="text-sm sm:text-base font-bold leading-snug">
                    {harbour.name}
                  </span>
                  <span className="mt-0.5 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                    {harbour.pfzSector} · {harbour.state}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Harbour Advisory Status Panel */}
        <div className="lg:col-span-7 space-y-6">
          {error ? (
            <div
              role="alert"
              className="rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] p-6 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
            >
              <p className="font-bold">Advisory status check failed</p>
              <p className="mt-1">{error}</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 sm:p-7">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-5 border-b border-[#E6EDF3] dark:border-[#162F44]">
                <div>
                  <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    Selected harbour · INCOIS coastal sector
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {selectedHarbour.name}
                  </h2>
                  <p className="mt-1 text-sm text-[#425B70] dark:text-[#96B0C6]">
                    {selectedHarbour.pfzSector} ·{' '}
                    <span className="font-mono text-xs tabular-nums">
                      {formatCoordinates(selectedHarbour.latitude, selectedHarbour.longitude)}
                    </span>
                  </p>
                </div>

                <div
                  className={`rounded-xl border px-4 py-2 text-sm font-bold shrink-0 ${statusStyle.borderClass} ${statusStyle.bgClass} ${statusStyle.textClass}`}
                >
                  {loading ? 'Checking…' : `Status: ${statusStyle.label}`}
                </div>
              </div>

              <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    Advisory source
                  </dt>
                  <dd className="mt-1 font-semibold text-[#0B1F33] dark:text-[#ECF3F8] leading-snug">
                    {activeRecord?.sourceName ?? PFZ_SOURCE_NAME}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    Issue date
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                    {activeRecord?.issueDate ?? '— (Not connected)'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    Validity period
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                    {activeRecord?.validFrom && activeRecord?.validUntil
                      ? `${activeRecord.validFrom} – ${activeRecord.validUntil}`
                      : '— (Verify on official portal)'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                    Verified zone coordinates
                  </dt>
                  <dd className="mt-1 font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                    {activeRecord && activeRecord.zones.length > 0
                      ? `${activeRecord.zones.length} verified zone(s)`
                      : '0 plotted (live feed unauthorized)'}
                  </dd>
                </div>
              </dl>

              <p className="mt-5 pt-4 border-t border-[#E6EDF3] dark:border-[#162F44] text-sm leading-relaxed text-[#425B70] dark:text-[#A9C0D4]">
                {activeRecord?.statusReason ??
                  'Checking official PFZ feed availability…'}
              </p>

              {activeRecord && (
                <p className="mt-2 text-xs text-[#526A7E] dark:text-[#7E9AB3] font-mono tabular-nums">
                  Status checked: {formatUpdatedTime(activeRecord.checkedAt)}
                </p>
              )}
            </div>
          )}

          {/* Status Legend distinguishing Current, Expired, and Unavailable */}
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] p-5">
            <h3 className="text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              How advisory states are labeled
            </h3>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs leading-relaxed">
              {(['current', 'expired', 'unavailable'] as const).map((key) => {
                const meta = STATUS_META[key];
                return (
                  <div key={key} className="space-y-1">
                    <p className={`font-bold ${meta.textClass}`}>{meta.label}</p>
                    <p className="text-[#425B70] dark:text-[#96B0C6]">{meta.summary}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Official INCOIS Advisory Access Links */}
      <section className="mt-12" aria-labelledby="official-links-heading">
        <div className="max-w-2xl mb-6">
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            Verified official documents
          </p>
          <h2
            id="official-links-heading"
            className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            Access official INCOIS PFZ advisories directly
          </h2>
          <p className="mt-2 text-sm text-[#425B70] dark:text-[#96B0C6]">
            Each link opens the official Government of India INCOIS web portal (verified HTTP
            200) in a new browser tab.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {OFFICIAL_PFZ_LINKS.map((link) => (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-h-[120px] flex-col justify-between rounded-2xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] hover:border-[#0A5E7A] dark:hover:border-[#38BDF8] hover:bg-[#F4F8FB] dark:hover:bg-[#10273B] p-6 transition-colors"
            >
              <div>
                <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                  {link.typeLabel} · incois.gov.in
                </p>
                <h3 className="mt-1.5 font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8] group-hover:text-[#0A5E7A] dark:group-hover:text-[#38BDF8] transition-colors">
                  {link.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
                  {link.description}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-[#0A5E7A] dark:text-[#38BDF8]">
                Open official site
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </span>
            </a>
          ))}
        </div>
      </section>

      {/* Transparent Data-Access Requirements */}
      <section className="mt-10 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] px-6 py-5 text-xs sm:text-sm leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
        <div className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
          <div className="space-y-2">
            <p className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Why live PFZ zones are not plotted on the map yet
            </p>
            <p>
              Direct browser requests to INCOIS portals and GeoServer WMS endpoints do not
              expose CORS headers (<code className="font-mono text-xs">Access-Control-Allow-Origin</code>), and automated redistribution
              of daily PFZ coordinate advisories requires formal registration or an institutional
              MoU with INCOIS. To respect provider terms and keep fishermen safe from stale or
              fabricated points, ORCA – SAGAR plots PFZ markers on the Leaflet map only when
              authorized live coordinate records are present.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
