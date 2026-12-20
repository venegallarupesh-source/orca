import type { AppView, ThemeMode } from '../types/navigation';
import { ThemeToggle } from './ThemeToggle';

interface FooterProps {
  onNavigate: (view: AppView) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const FOOTER_LINKS: Array<{ id: AppView; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'dashboard', label: 'Fishermen Dashboard' },
  { id: 'weather', label: 'Marine Weather' },
  { id: 'maps', label: 'Ocean Maps' },
  { id: 'ocean', label: 'Ocean Intelligence' },
  { id: 'pfz', label: 'Fishing Zones (PFZ)' },
  { id: 'planning', label: 'Mission Planning' },
  { id: 'assistant', label: 'AI Assistant' },
  { id: 'safety', label: 'Safety Advisories' },
];

export function Footer({ onNavigate, theme, onToggleTheme }: FooterProps) {
  return (
    <footer className="border-t border-[#D8E2EA] dark:border-[#162F44] bg-white dark:bg-[#081927] pb-20 lg:pb-0">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:items-start">
          <div className="md:col-span-5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="font-display text-xl font-extrabold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
            >
              ORCA – SAGAR
            </button>
            <p className="mt-2 text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
              Not just data. Real decisions.
            </p>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
              Non-commercial prototype built for Indian coastal fishing communities across the
              Arabian Sea, Bay of Bengal, and Andaman Sea. Weather uses Open-Meteo and maps use
              OpenStreetMap prototype tiles (not for navigation). The AI Assistant queries connected
              feeds server-side. Live routing, cyclone warnings, chlorophyll-a, and official PFZ API
              feeds remain unavailable.
            </p>
            <div className="mt-6">
              <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            </div>
          </div>

          <div className="md:col-span-4">
            <h2 className="font-display text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Platform sections
            </h2>
            <ul className="mt-4 grid grid-cols-2 gap-y-2.5 gap-x-6">
              {FOOTER_LINKS.map((link) => (
                <li key={link.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(link.id)}
                    className="text-sm font-medium text-[#425B70] dark:text-[#96B0C6] hover:text-[#0A5E7A] dark:hover:text-[#38BDF8] transition-colors cursor-pointer text-left min-h-[36px]"
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="md:col-span-3">
            <h2 className="font-display text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              National helplines
            </h2>
            <div className="mt-4 space-y-2.5 text-sm text-[#425B70] dark:text-[#96B0C6]">
              <p>
                Coast Guard Search &amp; Rescue:{' '}
                <strong className="font-mono font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                  1554
                </strong>
              </p>
              <p>
                Coastal Police:{' '}
                <strong className="font-mono font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                  1093
                </strong>
              </p>
              <p>
                National Emergency:{' '}
                <strong className="font-mono font-medium text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                  112
                </strong>
              </p>
              <p className="pt-1 text-xs leading-relaxed text-[#567085] dark:text-[#7E9AB3]">
                Static reference only. Always verify local harbour guidance before sailing.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-[#E3EAF0] dark:border-[#162F44] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-[#567085] dark:text-[#7E9AB3]">
          <p>© {new Date().getFullYear()} ORCA – SAGAR. Marine intelligence foundation.</p>
          <p>Non-commercial prototype · Open-Meteo &amp; © OpenStreetMap contributors · Not a navigational chart</p>
        </div>
      </div>
    </footer>
  );
}
