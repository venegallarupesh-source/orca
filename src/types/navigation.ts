export type AppView =
  | 'home'
  | 'dashboard'
  | 'weather'
  | 'maps'
  | 'planning'
  | 'assistant'
  | 'safety';

export type ThemeMode = 'light' | 'dark';

export type UnitSystem = 'nautical' | 'metric';

export interface HarbourOption {
  id: string;
  name: string;
  state: string;
  basin: 'Arabian Sea' | 'Bay of Bengal' | 'Andaman Sea';
}

export interface PlannedTrip {
  id: string;
  vesselName: string;
  harbourId: string;
  departureDate: string;
  departureTime: string;
  crewCount: string;
  notes: string;
  createdAt: string;
}

export interface ChecklistItemDef {
  id: string;
  label: string;
  category: 'Safety' | 'Navigation' | 'Vessel';
  detail: string;
}

export interface ModuleCardDef {
  id: Exclude<AppView, 'home' | 'dashboard'>;
  number: string;
  title: string;
  shortLabel: string;
  summary: string;
  connectionStatus: string;
  imageUrl?: string;
  imageAlt?: string;
  ctaLabel: string;
}
