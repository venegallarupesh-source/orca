import { Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../types/navigation';

interface ThemeToggleProps {
  theme: ThemeMode;
  onToggle: () => void;
  compact?: boolean;
}

export function ThemeToggle({ theme, onToggle, compact = false }: ThemeToggleProps) {
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Switch to light mode (Day Watch)' : 'Switch to dark mode (Night Watch)'}
      aria-pressed={isDark}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] text-[#0B1F33] dark:text-[#ECF3F8] hover:bg-[#EAF1F6] dark:hover:bg-[#122C42] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[44px] ${
        compact ? 'min-w-[44px] px-2.5' : 'px-4 py-2 text-sm font-semibold'
      }`}
    >
      {isDark ? (
        <Sun className="h-[18px] w-[18px] text-[#FBBF24]" strokeWidth={2} aria-hidden="true" />
      ) : (
        <Moon className="h-[18px] w-[18px] text-[#0A5E7A]" strokeWidth={2} aria-hidden="true" />
      )}
      {!compact && <span>{isDark ? 'Day Mode' : 'Dark Mode'}</span>}
    </button>
  );
}
