import {
  ArrowRight,
  CloudRain,
  Compass,
  Map,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';
import {
  COASTAL_BASINS,
  HERO_IMAGE,
  PLATFORM_MODULES,
} from '../data/platformContent';
import type { AppView, ThemeMode } from '../types/navigation';
import { ResilientImage } from './ResilientImage';
import { ThemeToggle } from './ThemeToggle';

interface HomeViewProps {
  onNavigate: (view: AppView) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const MODULE_ICONS: Record<string, typeof CloudRain> = {
  weather: CloudRain,
  maps: Map,
  planning: Compass,
  assistant: MessageSquare,
  safety: ShieldAlert,
};

const FOUNDATION_HIGHLIGHTS = [
  {
    title: 'Built for Indian coast',
    body: 'Structured around harbours across the Arabian Sea, Bay of Bengal, and Andaman Sea.',
  },
  {
    title: 'Large touch controls',
    body: 'High-contrast buttons sized for phones used on deck and in moving vessels.',
  },
  {
    title: 'Day & dark watch modes',
    body: 'Switch between bright sunlight readability and low-glare night viewing in one tap.',
  },
  {
    title: 'Zero fake readings',
    body: 'Unconnected weather, map, and AI services are clearly marked instead of simulated.',
  },
];

export function HomeView({ onNavigate, theme, onToggleTheme }: HomeViewProps) {
  const weatherMod = PLATFORM_MODULES[0];
  const mapsMod = PLATFORM_MODULES[1];
  const planningMod = PLATFORM_MODULES[2];
  const assistantMod = PLATFORM_MODULES[3];
  const safetyMod = PLATFORM_MODULES[4];

  return (
    <div className="w-full">
      {/* Full-bleed Hero */}
      <section className="relative overflow-hidden bg-[#061826]">
        <div className="absolute inset-0">
          <ResilientImage
            src={HERO_IMAGE}
            alt="Indian coastal fishing boats moored beside a stone breakwater at golden sunrise"
            className="h-full w-full"
            aspectClassName="h-full w-full"
            priority
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#04101B]/95 via-[#061A2B]/65 to-[#061A2B]/35"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#04101B]/90 via-[#04101B]/50 to-transparent"
          />
        </div>

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-16 pb-16 sm:pt-24 sm:pb-24 lg:pt-28 lg:pb-28">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#7DD3FC] tracking-wide">
              Marine intelligence for Indian fishermen
            </p>
            <h1 className="mt-4 font-display font-extrabold tracking-tight text-white text-[clamp(2.25rem,5vw,3.75rem)] leading-[1.08]">
              Not just data. Real decisions.
            </h1>
            <p className="mt-5 max-w-xl text-base sm:text-lg leading-relaxed text-[#DAE7F2]">
              ORCA – SAGAR is a mobile-first workspace designed to bring coastal weather, ocean
              maps, voyage planning, and safety advisories into one clear interface for fishing
              crews across India.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-[#38BDF8] hover:bg-[#7DD3FC] px-7 py-3.5 text-base font-bold text-[#04131E] transition-colors cursor-pointer whitespace-nowrap"
              >
                Open Fishermen Dashboard
                <ArrowRight className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
              </button>
              <a
                href="#platform-modules"
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl border border-white/30 bg-white/10 hover:bg-white/20 backdrop-blur-sm px-6 py-3.5 text-base font-semibold text-white transition-colors whitespace-nowrap"
              >
                Explore modules
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Utility Strip & Foundation Pillars (full-width below hero) */}
      <section className="border-b border-[#D8E2EA] dark:border-[#162F44] bg-white dark:bg-[#081927]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b border-[#E6EDF3] dark:border-[#162F44]">
            <p className="text-sm font-medium text-[#3A5166] dark:text-[#A9C0D4]">
              Phase 6 · Non-commercial prototype · Weather, Leaflet map, Ocean Intelligence, INCOIS PFZ access &amp; AI Assistant active
            </p>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {FOUNDATION_HIGHLIGHTS.map((item) => (
              <div key={item.title} className="space-y-2">
                <h2 className="font-display text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  {item.title}
                </h2>
                <p className="text-sm leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Core Modules Asymmetric Bento Grid */}
      <section
        id="platform-modules"
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 sm:py-20"
      >
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
              Platform modules
            </p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
              Five tools organized around every voyage
            </h2>
          </div>
          <p className="text-sm text-[#425B70] dark:text-[#96B0C6] max-w-sm">
            Every section is ready to open today with transparent connection labels and zero
            simulated ocean data.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Row 1 Left: Ocean Maps (Featured wide visual card) */}
          <article className="lg:col-span-7 flex flex-col overflow-hidden rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E]">
            {mapsMod.imageUrl && (
              <div className="aspect-[16/9] w-full overflow-hidden bg-[#0A2235]">
                <ResilientImage
                  src={mapsMod.imageUrl}
                  alt={mapsMod.imageAlt || mapsMod.title}
                  className="h-full w-full"
                  aspectClassName="h-full w-full"
                />
              </div>
            )}
            <div className="flex flex-1 flex-col p-6 sm:p-8">
              <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                {mapsMod.number} · {mapsMod.connectionStatus}
              </p>
              <h3 className="mt-2 font-display text-2xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                {mapsMod.title}
              </h3>
              <p className="mt-2.5 text-sm sm:text-base leading-relaxed text-[#425B70] dark:text-[#96B0C6] flex-1">
                {mapsMod.summary}
              </p>
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => onNavigate('maps')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-5 py-3 text-sm font-bold text-white dark:text-[#04131E] transition-colors cursor-pointer"
                >
                  {mapsMod.ctaLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>

          {/* Row 1 Right: Marine Weather + AI Assistant stacked cleanly */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            {[weatherMod, assistantMod].map((mod) => {
              const Icon = MODULE_ICONS[mod.id];
              return (
                <article
                  key={mod.id}
                  className="flex flex-1 flex-col rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 sm:p-7"
                >
                  <div className="flex items-start justify-between gap-4">
                    <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                      {mod.number} · {mod.connectionStatus}
                    </p>
                    <Icon
                      className="h-5 w-5 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="mt-3 font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {mod.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#425B70] dark:text-[#96B0C6] flex-1">
                    {mod.summary}
                  </p>
                  <div className="mt-6">
                    <button
                      type="button"
                      onClick={() => onNavigate(mod.id)}
                      className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-transparent hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-5 py-2.5 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8] transition-colors cursor-pointer"
                    >
                      {mod.ctaLabel}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Row 2: Mission Planning + Safety Advisories balanced split */}
          {[planningMod, safetyMod].map((mod) => (
            <article
              key={mod.id}
              className="lg:col-span-6 flex flex-col overflow-hidden rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E]"
            >
              {mod.imageUrl && (
                <div className="aspect-[16/10] w-full overflow-hidden bg-[#0A2235]">
                  <ResilientImage
                    src={mod.imageUrl}
                    alt={mod.imageAlt || mod.title}
                    className="h-full w-full"
                    aspectClassName="h-full w-full"
                  />
                </div>
              )}
              <div className="flex flex-1 flex-col p-6 sm:p-7">
                <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
                  {mod.number} · {mod.connectionStatus}
                </p>
                <h3 className="mt-2 font-display text-2xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  {mod.title}
                </h3>
                <p className="mt-2 text-sm sm:text-base leading-relaxed text-[#425B70] dark:text-[#96B0C6] flex-1">
                  {mod.summary}
                </p>
                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => onNavigate(mod.id)}
                    className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-transparent hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-5 py-2.5 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8] transition-colors cursor-pointer"
                  >
                    {mod.ctaLabel}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Coastal Coverage & Honest Engineering Section */}
      <section className="border-t border-[#D8E2EA] dark:border-[#162F44] bg-white dark:bg-[#081927]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
                Coastal coverage focus
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
                Designed across India’s three marine basins
              </h2>
              <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
                Fishermen along each coast face distinct sea conditions. This foundation prepares
                harbour selectors, unit toggles, and safety checklists without presenting
                unverified forecasts.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('safety')}
                className="mt-7 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#B8C9D7] dark:border-[#24445E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-5 py-2.5 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8] transition-colors cursor-pointer"
              >
                View safety references
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="lg:col-span-7 divide-y divide-[#E3EAF0] dark:divide-[#162F44] border-y border-[#E3EAF0] dark:border-[#162F44]">
              {COASTAL_BASINS.map((basin, idx) => (
                <div key={basin.name} className="py-6 first:pt-6 last:pb-6">
                  <p className="text-xs font-mono text-[#526A7E] dark:text-[#8CA8C0] tabular-nums">
                    0{idx + 1} · Basin reference
                  </p>
                  <h3 className="mt-1.5 font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {basin.name}
                  </h3>
                  <p className="mt-1 text-sm font-medium text-[#2A4257] dark:text-[#B9CEE0]">
                    {basin.states}
                  </p>
                  <p className="mt-1.5 text-sm text-[#526A7E] dark:text-[#8CA8C0] leading-relaxed">
                    {basin.note}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Bottom Action Band */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="rounded-3xl border border-[#CBD8E3] dark:border-[#1A3449] bg-[#0B2336] px-6 py-12 sm:px-12 sm:py-14 text-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Start from the fishermen dashboard
            </h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#C9DBE9]">
              Select your reference harbour, tick off your vessel safety checklist, save local
              voyage notes, and jump directly between all five marine workspace sections.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex min-h-[54px] shrink-0 items-center justify-center gap-2.5 rounded-xl bg-[#38BDF8] hover:bg-[#7DD3FC] px-7 py-3.5 text-base font-bold text-[#04131E] transition-colors cursor-pointer whitespace-nowrap"
          >
            Open Fishermen Dashboard
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}
