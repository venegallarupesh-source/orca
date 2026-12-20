import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Layers,
  MessageSquareOff,
  Phone,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  EMERGENCY_CONTACTS,
  HARBOUR_SAFETY_IMAGE,
  INDIAN_HARBOURS,
  MAP_LAYER_SPECS,
  MISSION_PLANNING_IMAGE,
  OCEAN_MAPS_IMAGE,
  SAFETY_CHECKLIST_ITEMS,
  STATIC_REFERENCE_TOPICS,
} from '../data/platformContent';
import {
  degreesToCompass,
  describeWeatherCode,
  formatHourLabel,
  formatWindValue,
  getWindUnitLabel,
} from '../services/marineWeatherService';
import type {
  ActiveLocation,
  AppView,
  MarineWeatherData,
  PlannedTrip,
  UnitSystem,
} from '../types/navigation';
import { ConnectionNotice } from './ConnectionNotice';
import { ResilientImage } from './ResilientImage';
import { WeatherDataPanel } from './WeatherDataPanel';

interface BackBarProps {
  onNavigate: (view: AppView) => void;
}

function BackBar({ onNavigate }: BackBarProps) {
  return (
    <button
      type="button"
      onClick={() => onNavigate('dashboard')}
      className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:underline cursor-pointer"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to Fishermen Dashboard
    </button>
  );
}

/* ---------------- MARINE WEATHER ---------------- */

interface MarineWeatherViewProps {
  onNavigate: (view: AppView) => void;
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
  onChangeUnitSystem: (u: UnitSystem) => void;
}

export function MarineWeatherView({
  onNavigate,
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
}: MarineWeatherViewProps) {
  const windUnit = getWindUnitLabel(unitSystem);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <BackBar onNavigate={onNavigate} />

      <div className="mt-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            01 · Marine Weather
          </p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
            Coastal forecast workspace
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
            {activeLocation.label} · {activeLocation.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select reference harbour"
            value={selectedHarbourId}
            onChange={(e) => onSelectHarbour(e.target.value)}
            className="min-h-[48px] rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] px-4 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            {INDIAN_HARBOURS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.state})
              </option>
            ))}
          </select>

          <div className="inline-flex items-center rounded-xl border border-[#CBD8E3] dark:border-[#1E3B52] bg-white dark:bg-[#0B1E2E] p-1">
            {(['nautical', 'metric'] as const).map((system) => {
              const active = unitSystem === system;
              return (
                <button
                  key={system}
                  type="button"
                  onClick={() => onChangeUnitSystem(system)}
                  className={`min-h-[40px] rounded-lg px-3.5 text-sm font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0A5E7A] text-white dark:bg-[#38BDF8] dark:text-[#04131E]'
                      : 'text-[#3A5166] dark:text-[#A9C0D4]'
                  }`}
                >
                  {system === 'nautical' ? 'Nautical' : 'Metric'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-8">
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
      </div>

      {/* Upcoming Hourly Forecast Table */}
      <section className="mt-10 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E3EAF0] dark:border-[#162F44] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Next 12 hours forecast
            </h2>
            <p className="mt-0.5 text-xs sm:text-sm text-[#526A7E] dark:text-[#8CA8C0]">
              Hourly model output in local time ({weatherData?.timezoneAbbreviation || weatherData?.timezone || 'local'}) · Missing fields appear as —
            </p>
          </div>
        </div>

        {weatherLoading && !weatherData ? (
          <div className="p-6 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
            Loading hourly forecast…
          </div>
        ) : !weatherData || weatherData.hourly.length === 0 ? (
          <div className="p-6 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
            No hourly forecast entries available right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] text-xs font-semibold text-[#425B70] dark:text-[#96B0C6]">
                <tr>
                  <th className="px-5 py-3.5">Time</th>
                  <th className="px-4 py-3.5">Condition</th>
                  <th className="px-4 py-3.5 text-right">Wind ({windUnit})</th>
                  <th className="px-4 py-3.5 text-right">Dir</th>
                  <th className="px-4 py-3.5 text-right">Wave (m)</th>
                  <th className="px-4 py-3.5 text-right">Period (s)</th>
                  <th className="px-4 py-3.5 text-right">SST (°C)</th>
                  <th className="px-5 py-3.5 text-right">Air (°C)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
                {weatherData.hourly.map((point) => (
                  <tr
                    key={point.time}
                    className="hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors"
                  >
                    <td className="px-5 py-3.5 font-mono text-xs sm:text-sm whitespace-nowrap tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                      {formatHourLabel(point.time)}
                    </td>
                    <td className="px-4 py-3.5 text-[#3A5166] dark:text-[#B5CBDD] whitespace-nowrap">
                      {describeWeatherCode(point.weatherCode)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                      {formatWindValue(point.windSpeedKn, unitSystem)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#3A5166] dark:text-[#A9C0D4]">
                      {point.windDirectionDeg !== null
                        ? `${degreesToCompass(point.windDirectionDeg)} ${Math.round(point.windDirectionDeg)}°`
                        : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                      {point.waveHeightM !== null ? point.waveHeightM.toFixed(2) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#3A5166] dark:text-[#A9C0D4]">
                      {point.wavePeriodS !== null ? point.wavePeriodS.toFixed(1) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                      {point.seaSurfaceTempC !== null ? point.seaSurfaceTempC.toFixed(1) : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#3A5166] dark:text-[#A9C0D4]">
                      {point.airTemperatureC !== null ? point.airTemperatureC.toFixed(1) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------------- OCEAN MAPS ---------------- */

interface OceanMapsViewProps {
  onNavigate: (view: AppView) => void;
}

export function OceanMapsView({ onNavigate }: OceanMapsViewProps) {
  const [selectedLayerId, setSelectedLayerId] = useState(MAP_LAYER_SPECS[0].id);
  const activeLayer =
    MAP_LAYER_SPECS.find((l) => l.id === selectedLayerId) ?? MAP_LAYER_SPECS[0];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <BackBar onNavigate={onNavigate} />

      <div className="mt-4 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
          02 · Ocean Maps
        </p>
        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
          Chart &amp; layer workspace
        </h1>
        <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
          Review planned maritime map overlays for Indian coastal waters. No live chart tiles or
          satellite layers are rendered yet.
        </p>
      </div>

      <div className="mt-8">
        <ConnectionNotice
          title="Interactive map service not connected"
          description="This image below is a static visual placeholder only—not a navigable nautical chart. Do not use it for positioning, boundary clearance, or route navigation."
        />
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 relative overflow-hidden rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-[#061826] min-h-[320px]">
          <ResilientImage
            src={OCEAN_MAPS_IMAGE}
            alt="Aerial ocean coastline reference image (interactive chart service not connected)"
            className="h-full w-full"
            aspectClassName="h-full w-full"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#04101B]/92 via-[#04101B]/45 to-transparent"
          />
          <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-8 text-white">
            <p className="text-xs font-medium text-[#FBBF24]">
              Static preview image · Not a live map
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-bold">{activeLayer.title}</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#D8E6F2]">
              {activeLayer.description}
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
            <Layers className="h-5 w-5 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            Planned map overlays
          </h2>
          <p className="mt-1 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
            Select any layer to inspect its intended purpose.
          </p>

          <div className="mt-5 flex flex-col divide-y divide-[#E6EDF3] dark:divide-[#162F44]">
            {MAP_LAYER_SPECS.map((layer) => {
              const selected = layer.id === selectedLayerId;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setSelectedLayerId(layer.id)}
                  aria-pressed={selected}
                  className={`flex min-h-[58px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'text-[#0A5E7A] dark:text-[#38BDF8]'
                      : 'text-[#0B1F33] dark:text-[#ECF3F8] hover:text-[#0A5E7A] dark:hover:text-[#38BDF8]'
                  }`}
                >
                  <span className="text-sm sm:text-base font-semibold">{layer.title}</span>
                  <span className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24] shrink-0">
                    {layer.status}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- MISSION PLANNING ---------------- */

interface MissionPlanningViewProps {
  onNavigate: (view: AppView) => void;
  selectedHarbourId: string;
  trips: PlannedTrip[];
  onAddTrip: (trip: Omit<PlannedTrip, 'id' | 'createdAt'>) => void;
  onDeleteTrip: (id: string) => void;
}

export function MissionPlanningView({
  onNavigate,
  selectedHarbourId,
  trips,
  onAddTrip,
  onDeleteTrip,
}: MissionPlanningViewProps) {
  const [vesselName, setVesselName] = useState('');
  const [harbourId, setHarbourId] = useState(selectedHarbourId);
  const [departureDate, setDepartureDate] = useState('');
  const [departureTime, setDepartureTime] = useState('04:30');
  const [crewCount, setCrewCount] = useState('4');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [savedFeedback, setSavedFeedback] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!vesselName.trim()) {
      setError('Enter a vessel name before saving your trip note.');
      return;
    }
    setError('');
    onAddTrip({
      vesselName: vesselName.trim(),
      harbourId,
      departureDate: departureDate || 'Date not set',
      departureTime: departureTime || 'Time not set',
      crewCount: crewCount.trim() || 'Not specified',
      notes: notes.trim(),
    });
    setVesselName('');
    setNotes('');
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 3000);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <BackBar onNavigate={onNavigate} />

      <div className="mt-4 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
          03 · Mission Planning
        </p>
        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
          Local departure logbook
        </h1>
        <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
          Record upcoming voyage plans directly in your browser. Route optimization, fuel
          estimation, and weather routing services are not yet connected.
        </p>
      </div>

      <div className="mt-8">
        <ConnectionNotice
          title="Automated routing & cloud sync not connected"
          description="Entries saved here stay strictly in your device's browser storage. They are not transmitted to harbour authorities or external servers."
        />
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 sm:p-7 space-y-5"
        >
          <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
            Add local trip note
          </h2>

          <div>
            <label
              htmlFor="vessel-name"
              className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
            >
              Vessel name
            </label>
            <input
              id="vessel-name"
              type="text"
              value={vesselName}
              onChange={(e) => setVesselName(e.target.value)}
              placeholder="e.g. Matsya Kiran"
              className="min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-4 text-base text-[#0B1F33] dark:text-[#ECF3F8]"
            />
          </div>

          <div>
            <label
              htmlFor="trip-harbour"
              className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
            >
              Departure harbour
            </label>
            <select
              id="trip-harbour"
              value={harbourId}
              onChange={(e) => setHarbourId(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-4 text-base text-[#0B1F33] dark:text-[#ECF3F8]"
            >
              {INDIAN_HARBOURS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.state})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="trip-date"
                className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
              >
                Date
              </label>
              <input
                id="trip-date"
                type="date"
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
              />
            </div>
            <div>
              <label
                htmlFor="trip-time"
                className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
              >
                Time
              </label>
              <input
                id="trip-time"
                type="time"
                value={departureTime}
                onChange={(e) => setDepartureTime(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
              />
            </div>
            <div>
              <label
                htmlFor="crew-count"
                className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
              >
                Crew count
              </label>
              <input
                id="crew-count"
                type="number"
                min="1"
                max="100"
                value={crewCount}
                onChange={(e) => setCrewCount(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="trip-notes"
              className="block text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
            >
              Notes (shore contact, planned gear, return window)
            </label>
            <textarea
              id="trip-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write down notes for your crew or shore contact..."
              className="w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] p-4 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
              {error}
            </p>
          )}
          {savedFeedback && (
            <p role="status" className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
              Trip note saved locally on this device.
            </p>
          )}

          <button
            type="submit"
            className="min-h-[52px] w-full rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-6 py-3 text-base font-bold text-white dark:text-[#04131E] transition-colors cursor-pointer"
          >
            Save trip note locally
          </button>
        </form>

        <div className="lg:col-span-6 space-y-6">
          <div className="overflow-hidden rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] aspect-[16/9]">
            <ResilientImage
              src={MISSION_PLANNING_IMAGE}
              alt="Wheelhouse wooden desk with nautical divider compass and blank coastal logbook"
              className="h-full w-full"
              aspectClassName="h-full w-full"
            />
          </div>

          <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3EAF0] dark:border-[#162F44]">
              <h2 className="font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Saved local trip notes ({trips.length})
              </h2>
            </div>

            {trips.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                  No trip notes recorded yet
                </p>
                <p className="mt-1.5 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
                  Use the form to save a departure note directly in your browser.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
                {trips.map((trip) => {
                  const harbour = INDIAN_HARBOURS.find((h) => h.id === trip.harbourId);
                  return (
                    <li key={trip.id} className="p-5 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                          {trip.vesselName}
                        </p>
                        <p className="mt-1 text-xs text-[#425B70] dark:text-[#96B0C6] font-mono tabular-nums">
                          {harbour ? harbour.name : trip.harbourId} · {trip.departureDate} ·{' '}
                          {trip.departureTime} · Crew: {trip.crewCount}
                        </p>
                        {trip.notes && (
                          <p className="mt-2 text-sm leading-relaxed text-[#3A5166] dark:text-[#B5CBDD]">
                            {trip.notes}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteTrip(trip.id)}
                        aria-label={`Delete trip note for ${trip.vesselName}`}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#CBD8E3] dark:border-[#24445E] text-[#526A7E] hover:text-[#B91C1C] dark:text-[#8CA8C0] dark:hover:text-[#FCA5A5] transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI ASSISTANT ---------------- */

interface AssistantViewProps {
  onNavigate: (view: AppView) => void;
}

export function AssistantView({ onNavigate }: AssistantViewProps) {
  const [openTopicId, setOpenTopicId] = useState<string>(STATIC_REFERENCE_TOPICS[0].id);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <BackBar onNavigate={onNavigate} />

      <div className="mt-4 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
          04 · AI Assistant
        </p>
        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
          Maritime briefing assistant
        </h1>
        <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
          Planned plain-language interface for weather briefings and trip questions in future
          phases.
        </p>
      </div>

      <div className="mt-8">
        <ConnectionNotice
          title="AI Assistant service not connected"
          description="Live chat, automated weather summaries, and personalized predictions are disabled in this foundation phase. Below you will find static general seamanship reference notes only."
        />
      </div>

      {/* Disabled composer clearly reflecting unconnected status */}
      <div className="mt-8 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6">
        <div className="flex items-start gap-3">
          <MessageSquareOff
            className="mt-0.5 h-5 w-5 shrink-0 text-[#6B8499] dark:text-[#7E9AB3]"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Live message box (offline)
            </h2>
            <p className="mt-1 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
              Messaging will turn on once the assistant backend and verified ocean data feeds are
              connected.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            disabled
            placeholder="AI Assistant is not connected in this phase"
            aria-label="Disabled AI Assistant message input"
            className="min-h-[50px] flex-1 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] bg-[#EEF3F7] dark:bg-[#06131F] px-4 text-sm text-[#6B8499] dark:text-[#63849F] cursor-not-allowed"
          />
          <button
            type="button"
            disabled
            className="min-h-[50px] rounded-xl bg-[#CBD8E3] dark:bg-[#1A3449] px-6 text-sm font-bold text-[#526A7E] dark:text-[#7E9AB3] cursor-not-allowed whitespace-nowrap"
          >
            Not connected
          </button>
        </div>
      </div>

      {/* Static Seamanship Reference Accordion */}
      <section className="mt-10">
        <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
          Static seamanship reference notes
        </h2>
        <p className="mt-1 text-sm text-[#526A7E] dark:text-[#8CA8C0]">
          General written reminders—not AI-generated replies or live forecasts.
        </p>

        <div className="mt-4 divide-y divide-[#E3EAF0] dark:divide-[#162F44] rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
          {STATIC_REFERENCE_TOPICS.map((topic) => {
            const expanded = openTopicId === topic.id;
            return (
              <div key={topic.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenTopicId(expanded ? '' : topic.id)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-4 px-6 py-4 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
                >
                  <span className="text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {topic.question}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-[#526A7E] dark:text-[#8CA8C0] transition-transform ${
                      expanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {expanded && (
                  <div className="px-6 pb-5 text-sm sm:text-base leading-relaxed text-[#425B70] dark:text-[#A9C0D4]">
                    {topic.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ---------------- SAFETY ADVISORIES ---------------- */

interface SafetyAdvisoriesViewProps {
  onNavigate: (view: AppView) => void;
  checkedItems: Record<string, boolean>;
  onToggleChecklistItem: (id: string) => void;
  onResetChecklist: () => void;
}

export function SafetyAdvisoriesView({
  onNavigate,
  checkedItems,
  onToggleChecklistItem,
  onResetChecklist,
}: SafetyAdvisoriesViewProps) {
  const completedCount = SAFETY_CHECKLIST_ITEMS.filter((item) => checkedItems[item.id]).length;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <BackBar onNavigate={onNavigate} />

      <div className="mt-4 pb-8 border-b border-[#D8E2EA] dark:border-[#162F44]">
        <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
          05 · Safety Advisories
        </p>
        <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]">
          Safety &amp; emergency reference
        </h1>
        <p className="mt-2 max-w-2xl text-sm sm:text-base text-[#425B70] dark:text-[#96B0C6]">
          Keep verified coastal helpline numbers and your departure safety checklist within easy
          reach on mobile.
        </p>
      </div>

      <div className="mt-8">
        <ConnectionNotice
          title="Live cyclone & rough-sea advisory feed not connected"
          description="No automated weather warnings, harbour signal flags, or storm alerts are being received in this app yet. Always confirm official warnings from radio, local harbour office, or coastal authorities before sailing."
        />
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Emergency Contacts */}
        <div className="lg:col-span-6 space-y-6">
          <div className="overflow-hidden rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] aspect-[16/10]">
            <ResilientImage
              src={HARBOUR_SAFETY_IMAGE}
              alt="Fishing trawlers moored cleanly beside a harbour jetty at early morning dawn"
              className="h-full w-full"
              aspectClassName="h-full w-full"
            />
          </div>

          <section aria-labelledby="emergency-numbers-heading" className="space-y-3.5">
            <h2
              id="emergency-numbers-heading"
              className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]"
            >
              India maritime helpline reference
            </h2>
            {EMERGENCY_CONTACTS.map((contact) => (
              <div
                key={contact.number}
                className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {contact.title}
                  </p>
                  <p className="text-sm text-[#425B70] dark:text-[#96B0C6] mt-0.5">
                    {contact.scope}
                  </p>
                  <p className="text-xs text-[#526A7E] dark:text-[#7E9AB3] mt-1">{contact.note}</p>
                </div>
                <a
                  href={`tel:${contact.number}`}
                  className="inline-flex min-h-[52px] min-w-[104px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-4 text-base font-mono font-bold text-white dark:text-[#04131E] tabular-nums transition-colors"
                >
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  {contact.number}
                </a>
              </div>
            ))}
          </section>
        </div>

        {/* Shared Checklist */}
        <section className="lg:col-span-6 rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5 border-b border-[#E3EAF0] dark:border-[#162F44]">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Gear readiness checklist
              </h2>
              <p className="text-sm text-[#425B70] dark:text-[#96B0C6] mt-0.5">
                {completedCount} of {SAFETY_CHECKLIST_ITEMS.length} checked · Synced locally with
                dashboard
              </p>
            </div>
            <button
              type="button"
              onClick={onResetChecklist}
              disabled={completedCount === 0}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#CBD8E3] dark:border-[#24445E] px-4 text-sm font-semibold text-[#0B1F33] dark:text-[#ECF3F8] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset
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
                    className="flex min-h-[64px] w-full items-start gap-4 px-6 py-4 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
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
                        {item.detail}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
