import { useEffect, useState } from 'react';
import {
  CloudRain,
  Compass,
  Fish,
  LayoutDashboard,
  Map,
  Menu,
  MessageSquare,
  ShieldAlert,
  Home,
  Waves,
  X,
} from 'lucide-react';
import type { AppView, ThemeMode } from '../types/navigation';
import { ThemeToggle } from './ThemeToggle';

interface HeaderProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const DESKTOP_LINKS: Array<{ id: AppView; label: string }> = [
  { id: 'weather', label: 'Weather' },
  { id: 'maps', label: 'Ocean Maps' },
  { id: 'planning', label: 'Planning' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'safety', label: 'Safety' },
];

const DRAWER_ITEMS: Array<{
  id: AppView;
  label: string;
  subtitle: string;
  Icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', subtitle: 'Overview & startup introduction', Icon: Home },
  { id: 'dashboard', label: 'Fishermen Dashboard', subtitle: 'Quick launch, checklist & harbour', Icon: LayoutDashboard },
  { id: 'weather', label: 'Marine Weather', subtitle: 'Open-Meteo marine feed', Icon: CloudRain },
  { id: 'maps', label: 'Ocean Maps', subtitle: 'Interactive OSM map (prototype)', Icon: Map },
  { id: 'ocean', label: 'Ocean Intelligence', subtitle: 'SST, currents, SSH & audit', Icon: Waves },
  { id: 'pfz', label: 'Fishing Zones (PFZ)', subtitle: 'Official INCOIS portal access', Icon: Fish },
  { id: 'planning', label: 'Mission Planning', subtitle: 'Local trip notes active', Icon: Compass },
  { id: 'assistant', label: 'AI Assistant', subtitle: 'Multilingual marine briefing', Icon: MessageSquare },
  { id: 'safety', label: 'Safety Advisories', subtitle: 'Helplines & gear checklist', Icon: ShieldAlert },
];

export function Header({ currentView, onNavigate, theme, onToggleTheme }: HeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const handleSelect = (view: AppView) => {
    setDrawerOpen(false);
    onNavigate(view);
  };

  return (
    <>
      <header className="sticky top-0 z-40 h-14 lg:h-[72px] border-b border-[#D8E2EA] dark:border-[#162F44] bg-white/95 dark:bg-[#06131F]/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleSelect('home')}
            className="font-display text-lg font-extrabold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8] hover:text-[#0A5E7A] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px] flex items-center"
          >
            ORCA – SAGAR
          </button>

          {/* Zone 2: 5 concise single-line text links (desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-7"
          >
            {DESKTOP_LINKS.map((link) => {
              const active = currentView === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => handleSelect(link.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[44px] flex items-center ${
                    active
                      ? 'text-[#0A5E7A] dark:text-[#38BDF8]'
                      : 'text-[#3A5166] dark:text-[#A9C0D4] hover:text-[#0B1F33] dark:hover:text-[#ECF3F8]'
                  }`}
                >
                  {link.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 left-0 right-0 h-[2px] bg-[#0A5E7A] dark:bg-[#38BDF8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action (desktop) */}
          <div className="hidden lg:flex items-center shrink-0">
            <button
              type="button"
              onClick={() => handleSelect('dashboard')}
              aria-current={currentView === 'dashboard' ? 'page' : undefined}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] text-white dark:text-[#04131E] text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dashboard
            </button>
          </div>

          {/* Mobile compact controls */}
          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open full navigation menu"
              aria-expanded={drawerOpen}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] text-[#0B1F33] dark:text-[#ECF3F8] hover:bg-[#EAF1F6] dark:hover:bg-[#122C42] transition-colors cursor-pointer"
            >
              <Menu className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-Up Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="ORCA – SAGAR navigation menu"
        >
          <div
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-[#04101A]/65 backdrop-blur-sm"
            aria-hidden="true"
          />
          <div className="relative rounded-t-3xl border-t border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] px-5 pt-3 pb-6 max-h-[88vh] overflow-y-auto shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#CBD8E3] dark:bg-[#24445E]" aria-hidden="true" />
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E3EAF0] dark:border-[#1A3449]">
              <div>
                <p className="font-display text-lg font-extrabold text-[#0B1F33] dark:text-[#ECF3F8]">
                  ORCA – SAGAR
                </p>
                <p className="text-xs text-[#4C6478] dark:text-[#96B0C6]">
                  Not just data. Real decisions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 flex flex-col divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
              {DRAWER_ITEMS.map(({ id, label, subtitle, Icon }) => {
                const active = currentView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelect(id)}
                    className={`flex min-h-[58px] w-full items-center gap-4 py-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'text-[#0A5E7A] dark:text-[#38BDF8]'
                        : 'text-[#0B1F33] dark:text-[#ECF3F8]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        active
                          ? 'bg-[#0A5E7A]/12 dark:bg-[#38BDF8]/15 text-[#0A5E7A] dark:text-[#38BDF8]'
                          : 'bg-[#F0F4F8] dark:bg-[#10273B] text-[#3A5166] dark:text-[#A9C0D4]'
                      }`}
                    >
                      <Icon className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold leading-tight">{label}</span>
                      <span className="block text-xs text-[#4C6478] dark:text-[#8CA8C0] mt-0.5">
                        {subtitle}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-[#E3EAF0] dark:border-[#1A3449] flex items-center justify-between gap-4">
              <span className="text-sm font-medium text-[#3A5166] dark:text-[#A9C0D4]">
                Display contrast mode
              </span>
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
