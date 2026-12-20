import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Fish,
  Info,
  Maximize2,
  RefreshCw,
} from 'lucide-react';
import { INDIAN_HARBOURS } from '../data/platformContent';
import { VERIFIED_PFZ_ZONES } from '../services/pfzAdvisoryService';
import {
  DATA_SOURCE_LICENSE_NOTE,
  degreesToCompass,
  formatCoordinates,
  formatForecastTimestamp,
  formatUpdatedTime,
  formatWindValue,
  getWindUnitLabel,
} from '../services/marineWeatherService';
import type {
  ActiveLocation,
  AppView,
  MarineWeatherData,
  UnitSystem,
} from '../types/navigation';
import type { OceanIntelligenceSnapshot } from '../types/oceanIntelligence';

const INDIA_COAST_BOUNDS: L.LatLngBoundsExpression = [
  [6.2, 66.5],
  [23.8, 95.5],
];

interface OceanMapsViewProps {
  onNavigate: (view: AppView) => void;
  selectedHarbourId: string;
  onSelectHarbour: (id: string) => void;
  activeLocation: ActiveLocation;
  onSelectMapPoint: (latitude: number, longitude: number) => void;
  onUseGps: () => void;
  weatherData: MarineWeatherData | null;
  weatherLoading: boolean;
  weatherError: string | null;
  weatherCooldown: number;
  gpsLoading: boolean;
  gpsError: string | null;
  onRefreshWeather: () => void;
  unitSystem: UnitSystem;
  oceanSnapshot?: OceanIntelligenceSnapshot | null;
  oceanLoading?: boolean;
}

function createHarbourIcon(isSelected: boolean): L.DivIcon {
  const size = isSelected ? 22 : 16;
  const fill = isSelected ? '#0A5E7A' : '#0B2336';
  const stroke = isSelected ? '#7DD3FC' : '#FFFFFF';
  const strokeWidth = isSelected ? 3 : 2;
  const svg = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="display:block;filter:drop-shadow(0 1px 3px rgba(0,0,0,0.45));"><circle cx="12" cy="12" r="9" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/></svg>`;

  return L.divIcon({
    className: 'orca-harbour-marker',
    html: svg,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 2],
  });
}

function createPointIcon(): L.DivIcon {
  const svg = `<svg width="26" height="32" viewBox="0 0 26 32" aria-hidden="true" style="display:block;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.45));"><path d="M13 1C6.9 1 2 5.9 2 12c0 8.2 11 19 11 19s11-10.8 11-19C24 5.9 19.1 1 13 1z" fill="#0A5E7A" stroke="#FFFFFF" stroke-width="2"/><circle cx="13" cy="12" r="4.5" fill="#7DD3FC"/></svg>`;

  return L.divIcon({
    className: 'orca-selected-marker',
    html: svg,
    iconSize: [26, 32],
    iconAnchor: [13, 30],
    popupAnchor: [0, -28],
  });
}

function buildPopupElement(
  location: ActiveLocation,
  data: MarineWeatherData | null,
  loading: boolean,
  error: string | null,
  unitSystem: UnitSystem
): HTMLElement {
  const container = document.createElement('div');
  container.style.minWidth = '210px';
  container.style.maxWidth = '260px';
  container.style.lineHeight = '1.4';

  const title = document.createElement('p');
  title.textContent = location.label;
  title.style.margin = '0';
  title.style.fontWeight = '700';
  title.style.fontSize = '14px';
  container.appendChild(title);

  const coords = document.createElement('p');
  coords.textContent = formatCoordinates(location.latitude, location.longitude);
  coords.style.margin = '2px 0 8px';
  coords.style.fontSize = '11px';
  coords.style.opacity = '0.78';
  coords.style.fontFamily = 'var(--font-mono)';
  container.appendChild(coords);

  if (loading && !data) {
    const status = document.createElement('p');
    status.textContent = 'Loading marine forecast…';
    status.style.margin = '6px 0 0';
    status.style.fontSize = '12px';
    container.appendChild(status);
    return container;
  }

  if (error) {
    const err = document.createElement('p');
    err.textContent = `Forecast error: ${error}`;
    err.style.margin = '6px 0 0';
    err.style.fontSize = '12px';
    err.style.color = '#dc2626';
    container.appendChild(err);
    return container;
  }

  if (!data) {
    const empty = document.createElement('p');
    empty.textContent = 'No forecast data loaded yet.';
    empty.style.margin = '6px 0 0';
    empty.style.fontSize = '12px';
    container.appendChild(empty);
    return container;
  }

  const windUnit = getWindUnitLabel(unitSystem);
  const rows: Array<[string, string]> = [
    [
      'Wind',
      data.windSpeedKn !== null
        ? `${formatWindValue(data.windSpeedKn, unitSystem)} ${windUnit}${
            data.windDirectionDeg !== null ? ` (${degreesToCompass(data.windDirectionDeg)})` : ''
          }`
        : '—',
    ],
    ['Wave height', data.waveHeightM !== null ? `${data.waveHeightM.toFixed(2)} m` : '—'],
    ['Wave period', data.wavePeriodS !== null ? `${data.wavePeriodS.toFixed(1)} s` : '—'],
    [
      'Sea surface temp',
      data.seaSurfaceTempC !== null ? `${data.seaSurfaceTempC.toFixed(1)} °C` : '—',
    ],
  ];

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.rowGap = '4px';
  list.style.borderTop = '1px solid rgba(148, 163, 184, 0.35)';
  list.style.paddingTop = '8px';
  list.style.fontSize = '12px';

  for (const [label, value] of rows) {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.gap = '12px';

    const k = document.createElement('span');
    k.textContent = label;
    k.style.opacity = '0.78';

    const v = document.createElement('span');
    v.textContent = value;
    v.style.fontWeight = '600';
    v.style.fontFamily = 'var(--font-mono)';

    row.appendChild(k);
    row.appendChild(v);
    list.appendChild(row);
  }
  container.appendChild(list);

  const meta = document.createElement('p');
  meta.textContent = `Valid: ${formatForecastTimestamp(data.forecastTime, data.timezoneAbbreviation)}`;
  meta.style.margin = '8px 0 0';
  meta.style.fontSize = '11px';
  meta.style.opacity = '0.72';
  container.appendChild(meta);

  const source = document.createElement('p');
  source.textContent = 'Source: Open-Meteo (non-commercial) · Not a safety clearance';
  source.style.margin = '2px 0 0';
  source.style.fontSize = '10px';
  source.style.opacity = '0.68';
  container.appendChild(source);

  return container;
}

export function OceanMapsView({
  onNavigate,
  selectedHarbourId,
  onSelectHarbour,
  activeLocation,
  onSelectMapPoint,
  onUseGps,
  weatherData,
  weatherLoading,
  weatherError,
  weatherCooldown,
  gpsLoading,
  gpsError,
  onRefreshWeather,
  unitSystem,
  oceanSnapshot = null,
  oceanLoading = false,
}: OceanMapsViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const harbourMarkersRef = useRef<Record<string, L.Marker>>({});
  const customMarkerRef = useRef<L.Marker | null>(null);
  const onSelectHarbourRef = useRef(onSelectHarbour);
  const onSelectMapPointRef = useRef(onSelectMapPoint);
  const [tileErrorCount, setTileErrorCount] = useState(0);
  const [tilesLoaded, setTilesLoaded] = useState(false);

  onSelectHarbourRef.current = onSelectHarbour;
  onSelectMapPointRef.current = onSelectMapPoint;

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      zoomControl: true,
      scrollWheelZoom: true,
      minZoom: 3,
      maxZoom: 18,
    });

    map.fitBounds(INDIA_COAST_BOUNDS, { padding: [16, 16] });

    const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 18,
      crossOrigin: true,
    });

    tileLayer.on('tileload', () => {
      setTilesLoaded(true);
      setTileErrorCount(0);
    });

    tileLayer.on('tileerror', () => {
      setTileErrorCount((prev) => prev + 1);
    });

    tileLayer.addTo(map);

    // Interactive harbour markers
    const markers: Record<string, L.Marker> = {};
    for (const harbour of INDIAN_HARBOURS) {
      const marker = L.marker([harbour.latitude, harbour.longitude], {
        icon: createHarbourIcon(false),
        title: `${harbour.name} (${harbour.state})`,
        alt: harbour.name,
      });

      marker.on('click', () => {
        onSelectHarbourRef.current(harbour.id);
      });

      marker.addTo(map);
      markers[harbour.id] = marker;
    }
    harbourMarkersRef.current = markers;

    // Plot official PFZ zone coordinates ONLY when genuine verified records exist.
    // VERIFIED_PFZ_ZONES stays empty until authorized INCOIS live access is configured.
    for (const zone of VERIFIED_PFZ_ZONES) {
      const zoneMarker = L.circleMarker([zone.latitude, zone.longitude], {
        radius: 9,
        color: '#0A5E7A',
        fillColor: '#38BDF8',
        fillOpacity: 0.45,
        weight: 2,
      });
      const zoneEl = document.createElement('div');
      const zTitle = document.createElement('p');
      zTitle.textContent = `${zone.label} (Official PFZ)`;
      zTitle.style.margin = '0';
      zTitle.style.fontWeight = '700';
      zTitle.style.fontSize = '13px';
      const zMeta = document.createElement('p');
      zMeta.textContent = `Valid until: ${zone.validUntil} · ${zone.sourceName}`;
      zMeta.style.margin = '4px 0 0';
      zMeta.style.fontSize = '11px';
      zoneEl.appendChild(zTitle);
      zoneEl.appendChild(zMeta);
      zoneMarker.bindPopup(zoneEl);
      zoneMarker.addTo(map);
    }

    // Click anywhere on the map to select a custom point and fetch its marine forecast
    map.on('click', (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng;
      const wrappedLng = ((((lng + 180) % 360) + 360) % 360) - 180;
      onSelectMapPointRef.current(Number(lat.toFixed(4)), Number(wrappedLng.toFixed(4)));
    });

    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      harbourMarkersRef.current = {};
      customMarkerRef.current = null;
    };
  }, []);

  // Update active marker visuals, pan gently, and keep popup synced with strictly scoped forecast
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const popupNode = buildPopupElement(
      activeLocation,
      weatherData,
      weatherLoading,
      weatherError,
      unitSystem
    );

    // Highlight active harbour marker
    for (const harbour of INDIAN_HARBOURS) {
      const marker = harbourMarkersRef.current[harbour.id];
      if (!marker) continue;
      const isSelected = activeLocation.kind === 'harbour' && activeLocation.id === harbour.id;
      marker.setIcon(createHarbourIcon(isSelected));
      marker.setZIndexOffset(isSelected ? 500 : 0);

      if (isSelected) {
        if (!marker.getPopup()) {
          marker.bindPopup(popupNode, { closeButton: true, autoPan: true });
        } else {
          marker.setPopupContent(popupNode);
        }
        marker.openPopup();
      }
    }

    // Manage custom clicked point or GPS marker
    if (activeLocation.kind === 'point' || activeLocation.kind === 'gps') {
      const latlng: L.LatLngExpression = [activeLocation.latitude, activeLocation.longitude];
      if (!customMarkerRef.current) {
        customMarkerRef.current = L.marker(latlng, {
          icon: createPointIcon(),
          title: activeLocation.label,
          alt: activeLocation.label,
          zIndexOffset: 600,
        }).addTo(map);
        customMarkerRef.current.bindPopup(popupNode, { closeButton: true, autoPan: true });
      } else {
        customMarkerRef.current.setLatLng(latlng);
        customMarkerRef.current.setPopupContent(popupNode);
      }
      customMarkerRef.current.openPopup();
    } else if (customMarkerRef.current) {
      customMarkerRef.current.remove();
      customMarkerRef.current = null;
    }
  }, [activeLocation, weatherData, weatherLoading, weatherError, unitSystem]);

  // Center map gently when location coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const currentZoom = map.getZoom();
    map.panTo([activeLocation.latitude, activeLocation.longitude], { animate: true });
    if (currentZoom < 6) {
      map.setView([activeLocation.latitude, activeLocation.longitude], 7, { animate: true });
    }
  }, [activeLocation.latitude, activeLocation.longitude]);

  const handleResetView = () => {
    mapRef.current?.fitBounds(INDIA_COAST_BOUNDS, { padding: [16, 16] });
  };

  const windUnit = getWindUnitLabel(unitSystem);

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

      <div className="mt-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            02 · Ocean Maps
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Interactive coastal map
          </h1>
          <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            Select any harbour marker or tap any ocean location to retrieve its forecast from
            Open-Meteo. Selections sync automatically with the Fishermen Dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onUseGps}
            disabled={gpsLoading}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Crosshair
              className={`h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8] ${gpsLoading ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            {gpsLoading ? 'Locating…' : 'Use GPS'}
          </button>

          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 py-2 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
            India Coast
          </button>

          <button
            type="button"
            onClick={onRefreshWeather}
            disabled={weatherLoading || weatherCooldown > 0}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-4 py-2 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-55 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${weatherLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {weatherLoading
              ? 'Loading…'
              : weatherCooldown > 0
                ? `Refresh (${weatherCooldown}s)`
                : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Navigational chart disclaimer */}
      <div
        role="status"
        className="mt-6 flex items-start gap-3 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-3.5 text-sm text-[#5C3A0E] dark:text-[#F6D59D]"
      >
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309] dark:text-[#FBBF24]"
          aria-hidden="true"
        />
        <p>
          <strong>Not an official navigational chart.</strong> This non-commercial prototype map
          displays OpenStreetMap base tiles only—no fishing zones, cyclone boundaries, maritime
          boundaries, risk zones, or weather overlays are plotted. Do not use for vessel
          navigation, depth clearance, or boundary checks.
        </p>
      </div>

      {gpsError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-2xl border border-[#E6B8B8] dark:border-[#632929] bg-[#FDF2F2] dark:bg-[#1F0D0D] px-5 py-3.5 text-sm text-[#7F1D1D] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{gpsError}</p>
        </div>
      )}

      {tileErrorCount >= 3 && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-2xl border border-[#E6C79C] dark:border-[#5E4521] bg-[#FDF7EE] dark:bg-[#1D160B] px-5 py-3.5 text-sm text-[#5C3A0E] dark:text-[#F6D59D]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Some OpenStreetMap map tiles could not be loaded. Check your internet connection; you
            can still select harbours and read forecasts using the panel below.
          </p>
        </div>
      )}

      {/* Map + Synchronized Selection Sidebar */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 relative overflow-hidden rounded-2xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-[#DAE6F0] dark:bg-[#0B1E2E]">
          {!tilesLoaded && tileErrorCount === 0 && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[400] rounded-lg border border-[#CBD8E3] dark:border-[#24445E] bg-white/92 dark:bg-[#0B1E2E]/92 px-3 py-1.5 text-xs font-medium text-[#3A5166] dark:text-[#A9C0D4]"
            >
              Loading OpenStreetMap tiles…
            </div>
          )}
          <div
            ref={mapContainerRef}
            aria-label="Interactive coastal map of India showing fishing harbour markers"
            className="orca-leaflet-map h-[420px] sm:h-[520px] lg:h-[580px] w-full"
          />
        </div>

        {/* Synchronized Forecast & Harbour Panel */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Active Point Summary */}
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5">
            <p className="text-xs font-medium text-[#526A7E] dark:text-[#8CA8C0]">
              Selected location (synced)
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              {activeLocation.label}
            </h2>
            <p className="mt-0.5 text-xs font-mono text-[#425B70] dark:text-[#96B0C6] tabular-nums">
              {formatCoordinates(activeLocation.latitude, activeLocation.longitude)}
            </p>

            {weatherLoading && !weatherData ? (
              <p className="mt-4 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
                Loading marine forecast…
              </p>
            ) : weatherError ? (
              <p
                role="alert"
                className="mt-4 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {weatherError}
              </p>
            ) : weatherData ? (
              <dl className="mt-4 pt-4 border-t border-[#E6EDF3] dark:border-[#162F44] space-y-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Wind speed</dt>
                  <dd className="font-mono font-semibold text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                    {weatherData.windSpeedKn !== null
                      ? `${formatWindValue(weatherData.windSpeedKn, unitSystem)} ${windUnit}`
                      : '—'}
                    {weatherData.windDirectionDeg !== null
                      ? ` (${degreesToCompass(weatherData.windDirectionDeg)})`
                      : ''}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Wave height</dt>
                  <dd className="font-mono font-semibold text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                    {weatherData.waveHeightM !== null ? `${weatherData.waveHeightM.toFixed(2)} m` : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Wave period</dt>
                  <dd className="font-mono font-semibold text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                    {weatherData.wavePeriodS !== null ? `${weatherData.wavePeriodS.toFixed(1)} s` : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#526A7E] dark:text-[#8CA8C0]">Sea surface temp</dt>
                  <dd className="font-mono font-semibold text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                    {weatherData.seaSurfaceTempC !== null
                      ? `${weatherData.seaSurfaceTempC.toFixed(1)} °C`
                      : '—'}
                  </dd>
                </div>
                <div className="pt-2 border-t border-[#E6EDF3] dark:border-[#162F44] text-xs text-[#526A7E] dark:text-[#8CA8C0] space-y-0.5">
                  <p>
                    Forecast valid:{' '}
                    <span className="font-mono tabular-nums">
                      {formatForecastTimestamp(
                        weatherData.forecastTime,
                        weatherData.timezoneAbbreviation
                      )}
                    </span>
                  </p>
                  <p>
                    Updated:{' '}
                    <span className="font-mono tabular-nums">
                      {formatUpdatedTime(weatherData.fetchedAt)}
                    </span>
                  </p>
                </div>
              </dl>
            ) : null}

            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-3 text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
              >
                Dashboard
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('weather')}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-3 text-xs font-bold text-white dark:text-[#04131E] cursor-pointer"
              >
                Full Forecast
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Harbour Quick Selector (accessible alternative to map clicks) */}
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5">
            <label
              htmlFor="map-harbour-select"
              className="flex items-center gap-2 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
            >
              <Anchor className="h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
              Jump to harbour
            </label>
            <select
              id="map-harbour-select"
              value={activeLocation.kind === 'harbour' ? activeLocation.id : selectedHarbourId}
              onChange={(e) => onSelectHarbour(e.target.value)}
              className="mt-3 min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8]"
            >
              {INDIAN_HARBOURS.map((harbour) => (
                <option key={harbour.id} value={harbour.id}>
                  {harbour.name} ({harbour.state})
                </option>
              ))}
            </select>
          </div>
          {/* Official PFZ Status Link */}
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5">
            <p className="flex items-center gap-2 text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              <Fish className="h-4 w-4 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
              Official Fishing Zones (PFZ)
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#526A7E] dark:text-[#8CA8C0]">
              {VERIFIED_PFZ_ZONES.length > 0
                ? `${VERIFIED_PFZ_ZONES.length} verified INCOIS zone(s) plotted.`
                : 'No PFZ zones plotted on map yet—authorized live INCOIS coordinate feed is unavailable.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('pfz')}
              className="mt-3.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
            >
              Open INCOIS PFZ advisories
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Ocean Intelligence Summary (Currents & Sea Level MSL) */}
          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5">
            <p className="text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Ocean intelligence (~8 km model)
            </p>
            {oceanLoading && !oceanSnapshot ? (
              <p className="mt-2 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                Loading ocean currents &amp; sea level height…
              </p>
            ) : oceanSnapshot ? (
              <dl className="mt-3 space-y-2 text-xs">
                {oceanSnapshot.datasets
                  .filter(
                    (d) =>
                      d.variable === 'ocean_surface_currents' ||
                      d.variable === 'sea_surface_height'
                  )
                  .map((d) => {
                    const isCurr = d.variable === 'ocean_surface_currents';
                    const val =
                      d.currentValue !== null
                        ? isCurr
                          ? `${(unitSystem === 'nautical'
                              ? d.currentValue / 1.852
                              : d.currentValue
                            ).toFixed(2)} ${unitSystem === 'nautical' ? 'kn' : 'km/h'}`
                          : `${d.currentValue.toFixed(2)} ${d.unit}`
                        : '—';
                    return (
                      <div key={d.variable} className="flex justify-between gap-2">
                        <dt className="text-[#526A7E] dark:text-[#8CA8C0]">
                          {isCurr ? 'Currents' : 'Sea level (MSL)'}
                        </dt>
                        <dd className="font-mono font-semibold text-[#0B1F33] dark:text-[#ECF3F8] tabular-nums">
                          {val}
                          {isCurr && d.secondaryValue !== undefined && d.secondaryValue !== null
                            ? ` → ${degreesToCompass(d.secondaryValue)}`
                            : ''}
                        </dd>
                      </div>
                    );
                  })}
              </dl>
            ) : (
              <p className="mt-2 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                No ocean model snapshot loaded.
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('ocean')}
              className="mt-3.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] px-4 text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] cursor-pointer"
            >
              Open Ocean Intelligence
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>

      {/* Prototype Attribution & License Notices */}
      <div className="mt-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#F8FAFC] dark:bg-[#081927] px-5 py-4 text-xs leading-relaxed text-[#425B70] dark:text-[#96B0C6]">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">
                Non-commercial prototype notice:
              </strong>{' '}
              ORCA – SAGAR is running as a low-volume, non-commercial prototype. OpenStreetMap
              public tiles (© OpenStreetMap contributors) are permitted only for light prototype
              testing—commercial or heavy production traffic requires a paid tile provider or
              self-hosted tiles.
            </p>
            <p>
              <strong className="text-[#0B1F33] dark:text-[#ECF3F8]">
                Weather API licensing:
              </strong>{' '}
              {DATA_SOURCE_LICENSE_NOTE} Forecasts do not constitute a safety clearance for
              fishing.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
