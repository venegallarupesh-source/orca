import { CloudRain, Compass, Map, MessageSquare, ShieldAlert } from 'lucide-react';
import type { AppView } from '../types/navigation';

interface MobileBottomNavProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
}

const TABS: Array<{ id: Exclude<AppView, 'home' | 'dashboard'>; label: string; Icon: typeof CloudRain }> = [
  { id: 'weather', label: 'Weather', Icon: CloudRain },
  { id: 'maps', label: 'Maps', Icon: Map },
  { id: 'planning', label: 'Plan', Icon: Compass },
  { id: 'assistant', label: 'Assistant', Icon: MessageSquare },
  { id: 'safety', label: 'Safety', Icon: ShieldAlert },
];

export function MobileBottomNav({ currentView, onNavigate }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed bottom-0 left-0 right-0 z-40 lg:hidden border-t border-[#D8E2EA] dark:border-[#162F44] bg-white/95 dark:bg-[#06131F]/95 backdrop-blur-md pb-safe"
    >
      <div className="grid grid-cols-5 h-[58px]">
        {TABS.map(({ id, label, Icon }) => {
          const active = currentView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors cursor-pointer ${
                active
                  ? 'text-[#0A5E7A] dark:text-[#38BDF8]'
                  : 'text-[#4C6478] dark:text-[#8CA8C0] hover:text-[#0B1F33] dark:hover:text-[#ECF3F8]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-3 right-3 h-[2px] bg-[#0A5E7A] dark:bg-[#38BDF8]"
                />
              )}
              <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.3 : 1.8} aria-hidden="true" />
              <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
