import {
  Anchor,
  ArrowRight,
  Check,
  CloudRain,
  Compass,
  Fish,
  Map,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import { INDIAN_HARBOURS, SAFETY_CHECKLIST_ITEMS } from '../data/platformContent';
import type {
  ActiveLocation,
  AppView,
  MarineWeatherData,
  ThemeMode,
  UnitSystem,
} from '../types/navigation';
import { ConnectionNotice } from './ConnectionNotice';
import { ThemeToggle } from './ThemeToggle';
import { WeatherDataPanel } from './WeatherDataPanel';

interface DashboardViewProps {
  onNavigate: (view: AppView) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  selectedHarbourId: string;
  onSelectHarbour: (id: string) => void;
  activeLocation: ActiveLocation;
  onUseGps: () => void;
  onUseHarbour: () => void;
  weatherData: MarineWeatherData | null;
  weatherLoading: boolean;
  weatherError: string | null;
  weatherCooldown: number;
  gpsLoading: boolean;
  gpsError: string | null;
  onRefreshWeather: () => void;
  unitSystem: UnitSystem;
  onChangeUnitSystem: (units: UnitSystem) => void;
  checkedItems: Record<string, boolean>;
  onToggleChecklistItem: (id: string) => void;
  onResetChecklist: () => void;
  tripCount: number;
}

const QUICK_MODULES: Array<{
  id: Exclude<AppView, 'home' | 'dashboard'>;
  title: string;
  status: string;
  Icon: typeof CloudRain;
}> = [
  { id: 'weather', title: 'Marine Weather', status: 'Live Open-Meteo feed', Icon: CloudRain },
  { id: 'maps', title: 'Ocean Maps', status: 'Interactive OSM map', Icon: Map },
  { id: 'ocean', title: 'Ocean Intelligence', status: 'SST, currents & MSL', Icon: Waves },
  { id: 'pfz', title: 'Fishing Zones (PFZ)', status: 'Official INCOIS links', Icon: Fish },
  { id: 'planning', title: 'Mission Planning', status: 'Local log active', Icon: Compass },
  { id: 'assistant', title: 'AI Assistant', status: 'Live multilingual chat', Icon: MessageSquare },
  { id: 'safety', title: 'Safety Advisories', status: 'Helplines & checklist', Icon: ShieldAlert },
];

export function DashboardView({
  onNavigate,
  theme,
  onToggleTheme,
  selectedHarbourId,
  onSelectHarbour,
  activeLocation,
  onUseGps,
  onUseHarbour,
  weatherData,
  weatherLoading,
  weatherError,
  weatherCooldown,
  gpsLoading,
  gpsError,
  onRefreshWeather,
  unitSystem,
  onChangeUnitSystem,
  checkedItems,
  onToggleChecklistItem,
  onResetChecklist,
  tripCount,
}: DashboardViewProps) {
  const completedCount = SAFETY_CHECKLIST_ITEMS.filter((item) => checkedItems[item.id]).length;
  const totalCount = SAFETY_CHECKLIST_ITEMS.length;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            Fishermen Dashboard
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Daily voyage workspace
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            {activeLocation.label} · {activeLocation.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] p-1">
            {(['nautical', 'metric'] as const).map((system) => {
              const active = unitSystem === system;
              return (
                <button
                  key={system}
                  type="button"
                  onClick={() => onChangeUnitSystem(system)}
                  className={`min-h-[40px] rounded-lg px-3.5 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0A5E7A] text-white dark:bg-[#38BDF8] dark:text-[#04131E]'
                      : 'text-[#3A5166] dark:text-[#A9C0D4] hover:text-[#0B1F33] dark:hover:text-[#ECF3F8]'
                  }`}
                >
                  {system === 'nautical' ? 'Nautical' : 'Metric'}
                </button>
              );
            })}
          </div>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </div>

      {/* Honest Data Connection Notice */}
      <div className="mt-8">
        <ConnectionNotice
          title="Non-commercial prototype · Remaining modules pending"
          description="Marine Weather uses Open-Meteo (non-commercial tier), Ocean Maps uses OpenStreetMap prototype tiles (not for navigation), and the AI Assistant queries connected feeds server-side. Automated routing, live PFZ coordinates, chlorophyll-a, and live cyclone warnings remain unavailable."
        />
      </div>

      {/* Reference Harbour Selector & Local Summary */}
      <section className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6">
          <label
            htmlFor="harbour-select"
            className="flex items-center gap-2 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            <Anchor className="h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            Reference fishing harbour
          </label>
          <p className="mt-1 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
            Linked to verified harbour coordinates for Open-Meteo weather and marine forecast lookup.
          </p>
          <select
            id="harbour-select"
            value={selectedHarbourId}
            onChange={(e) => onSelectHarbour(e.target.value)}
            className="mt-4 min-h-[50px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-4 text-base font-semibold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            {INDIAN_HARBOURS.map((harbour) => (
              <option key={harbour.id} value={harbour.id}>
                {harbour.name} ({harbour.state})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 flex flex-col justify-between">
            <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
              Safety checklist
            </p>
            <p className="mt-3 font-mono text-3xl font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
              {completedCount}/{totalCount}
            </p>
            <p className="mt-1 text-xs text-[#425B70] dark:text-[#96B0C6]">Saved on device</p>
          </div>
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 flex flex-col justify-between">
            <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
              Local trip notes
            </p>
            <p className="mt-3 font-mono text-3xl font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
              {tripCount}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('planning')}
              className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer text-left"
            >
              Open trip log
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Large Accessible Module Quick Actions */}
      <section className="mt-10" aria-labelledby="quick-access-heading">
        <h2
          id="quick-access-heading"
          className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
        >
          Workspace sections
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {QUICK_MODULES.map(({ id, title, status, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className="group flex min-h-[92px] flex-col items-start justify-between rounded-2xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] hover:border-[#0A5E7A] dark:hover:border-[#38BDF8] hover:bg-[#F0F6FA] dark:hover:bg-[#10273B] p-5 text-left transition-colors cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <Icon
                  className="h-6 w-6 text-[#0A5E7A] dark:text-[#38BDF8]"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <ArrowRight
                  className="h-4 w-4 text-[#6B8499] dark:text-[#7E9AB3] group-hover:translate-x-0.5 transition-transform"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-4">
                <span className="block text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  {title}
                </span>
                <span className="block text-xs text-[#526A7E] dark:text-[#8CA8C0] mt-0.5">
                  {status}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Live Marine Conditions */}
      <section className="mt-10" aria-labelledby="conditions-slots-heading">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <h2
            id="conditions-slots-heading"
            className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            Marine conditions
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('weather')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer self-start sm:self-auto"
          >
            View hourly forecast
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <WeatherDataPanel
          location={activeLocation}
          data={weatherData}
          loading={weatherLoading}
          error={weatherError}
          cooldownSeconds={weatherCooldown}
          unitSystem={unitSystem}
          onRefresh={onRefreshWeather}
          gpsLoading={gpsLoading}
          gpsError={gpsError}
          onUseGps={onUseGps}
          onUseHarbour={onUseHarbour}
        />
      </section>

      {/* Functional Local Tool: Pre-Departure Checklist */}
      <section className="mt-12 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-6 py-5 border-b border-[#E3EAF0] dark:border-[#162F44]">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Pre-departure vessel checklist
            </h2>
            <p className="mt-1 text-sm text-[#425B70] dark:text-[#96B0C6]">
              Practical self-check saved only in your browser · {completedCount} of {totalCount}{' '}
              checked
            </p>
          </div>
          <button
            type="button"
            onClick={onResetChecklist}
            disabled={completedCount === 0}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset checks
          </button>
        </div>

        <ul className="divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
          {SAFETY_CHECKLIST_ITEMS.map((item) => {
            const checked = Boolean(checkedItems[item.id]);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => onToggleChecklistItem(item.id)}
                  className="flex min-h-[68px] w-full items-start gap-4 px-6 py-4 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
                >
                  <span
                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      checked
                        ? 'border-[#0A5E7A] bg-[#0A5E7A] dark:border-[#38BDF8] dark:bg-[#38BDF8] text-white dark:text-[#04131E]'
                        : 'border-[#9BB1C4] dark:border-[#335877] bg-white dark:bg-[#06131F]'
                    }`}
                  >
                    {checked && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-base font-semibold leading-snug ${
                        checked
                          ? 'text-[#526A7E] dark:text-[#7E9AB3] line-through'
                          : 'text-[#0B1F33] dark:text-[#ECF3F8]'
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="mt-0.5 block text-xs sm:text-sm text-[#526A7E] dark:text-[#8CA8C0]">
                      {item.category} · {item.detail}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
