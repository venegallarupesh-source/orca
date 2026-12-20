export type AppView =
  | 'home'
  | 'dashboard'
  | 'weather'
  | 'maps'
  | 'ocean'
  | 'pfz'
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
  latitude: number;
  longitude: number;
  pfzSector: string;
  priorityRegion?: 'andhra-pradesh';
}

export type PfzAdvisoryStatus = 'current' | 'expired' | 'unavailable';

export interface PfzZoneCoordinate {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  sector: string;
  issueDate: string;
  validUntil: string;
  sourceName: string;
}

export interface PfzAdvisoryRecord {
  harbourId: string;
  sector: string;
  sourceName: string;
  status: PfzAdvisoryStatus;
  statusReason: string;
  issueDate: string | null;
  validFrom: string | null;
  validUntil: string | null;
  zones: PfzZoneCoordinate[];
  checkedAt: string;
}

export interface OfficialPfzLink {
  id: string;
  title: string;
  description: string;
  url: string;
  typeLabel: string;
}

export type ActiveLocation =
  | {
      kind: 'harbour';
      id: string;
      label: string;
      subtitle: string;
      latitude: number;
      longitude: number;
    }
  | {
      kind: 'gps';
      label: string;
      subtitle: string;
      latitude: number;
      longitude: number;
      accuracyMeters: number | null;
    }
  | {
      kind: 'point';
      label: string;
      subtitle: string;
      latitude: number;
      longitude: number;
    };

export interface HourlyForecastPoint {
  time: string;
  windSpeedKn: number | null;
  windDirectionDeg: number | null;
  airTemperatureC: number | null;
  weatherCode: number | null;
  waveHeightM: number | null;
  wavePeriodS: number | null;
  seaSurfaceTempC: number | null;
}

export interface MarineWeatherData {
  requestedLatitude: number;
  requestedLongitude: number;
  weatherGridLatitude: number | null;
  weatherGridLongitude: number | null;
  marineGridLatitude: number | null;
  marineGridLongitude: number | null;
  timezone: string;
  timezoneAbbreviation: string;
  forecastTime: string | null;
  fetchedAt: string;
  windSpeedKn: number | null;
  windDirectionDeg: number | null;
  airTemperatureC: number | null;
  weatherCode: number | null;
  waveHeightM: number | null;
  wavePeriodS: number | null;
  seaSurfaceTempC: number | null;
  hourly: HourlyForecastPoint[];
  weatherStatus: 'ok' | 'error';
  marineStatus: 'ok' | 'error';
  partialWarnings: string[];
  sourceLabel: string;
  fromCache: boolean;
}

export interface PlannedTrip {
  id: string;
  vesselName: string;
  harbourId: string;
  destinationHarbourId?: string;
  missionPurpose?: string;
  departureDate: string;
  departureTime: string;
  expectedReturnTime?: string;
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
