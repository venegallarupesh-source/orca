/**
 * Standardized ocean intelligence dataset interfaces designed for
 * direct consumption by UI components and future collaborative AI agents.
 */

export type DatasetKind =
  | 'satellite_observation'
  | 'model_forecast'
  | 'historical_archive';

export type DatasetAccessStatus =
  | 'connected'
  | 'cors_blocked'
  | 'auth_required'
  | 'unavailable';

export type OceanVariableKey =
  | 'sea_surface_temperature'
  | 'chlorophyll_a'
  | 'ocean_surface_currents'
  | 'tidal_information'
  | 'sea_surface_height';

export interface OceanSeriesPoint {
  time: string;
  value: number | null;
}

export interface OceanDatasetRecord {
  variable: OceanVariableKey;
  title: string;
  datasetId: string;
  sourceAgency: string;
  kind: DatasetKind;
  accessStatus: DatasetAccessStatus;
  spatialResolution: string;
  temporalResolution: string;
  datumOrConvention: string;
  unit: string;
  currentValue: number | null;
  secondaryValue?: number | null;
  secondaryLabel?: string;
  secondaryUnit?: string;
  observationTime: string | null;
  freshnessLabel: string;
  series: OceanSeriesPoint[];
  caveat: string;
  docsUrl: string;
}

export interface OceanIntelligenceSnapshot {
  schemaVersion: '1.0';
  requestedLocation: {
    label: string;
    latitude: number;
    longitude: number;
  };
  modelGridLocation: {
    latitude: number | null;
    longitude: number | null;
  };
  timezone: string;
  timezoneAbbreviation: string;
  fetchedAt: string;
  fromCache: boolean;
  prototypeDesignation: 'non-commercial-prototype';
  datasets: OceanDatasetRecord[];
  warnings: string[];
}

export interface OceanProviderAuditEntry {
  id: string;
  provider: string;
  platformOrService: string;
  variablesCovered: string;
  datasetKind: DatasetKind;
  accessStatus: DatasetAccessStatus;
  resolutionNote: string;
  authAndLicensing: string;
  portalUrl: string;
  testedOutcome: string;
}
