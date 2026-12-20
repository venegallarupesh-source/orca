import { useCallback, useEffect, useMemo, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HomeView } from './components/HomeView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OceanIntelligenceView } from './components/OceanIntelligenceView';
import { OceanMapsView } from './components/OceanMapsView';
import { PfzView } from './components/PfzView';
import { AssistantView } from './components/AssistantView';
import {
  MarineWeatherView,
  MissionPlanningView,
  SafetyAdvisoriesView,
} from './components/ServiceViews';
import { INDIAN_HARBOURS } from './data/platformContent';
import { useMarineWeather } from './hooks/useMarineWeather';
import { useOceanIntelligence } from './hooks/useOceanIntelligence';
import type {
  ActiveLocation,
  AppView,
  PlannedTrip,
  ThemeMode,
  UnitSystem,
} from './types/navigation';

import type {
  MissionContext,
  VesselDigitalProfile,
} from './types/vesselRisk';
import { EMPTY_VESSEL_PROFILE } from './types/vesselRisk';

const STORAGE_KEYS = {
  theme: 'orca-sagar-theme',
  harbour: 'orca-sagar-harbour',
  units: 'orca-sagar-units',
  checklist: 'orca-sagar-checklist',
  trips: 'orca-sagar-trips',
  vesselProfile: 'orca-sagar-vessel-profile',
  missionContext: 'orca-sagar-mission-context',
};

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [currentView, setCurrentView] = useState<AppView>('home');
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [selectedHarbourId, setSelectedHarbourId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.harbour);
      if (saved && INDIAN_HARBOURS.some((h) => h.id === saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'kochi';
  });
  const [gpsLocation, setGpsLocation] = useState<{
    latitude: number;
    longitude: number;
    accuracyMeters: number | null;
  } | null>(null);
  const [mapPoint, setMapPoint] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.units);
      if (saved === 'metric' || saved === 'nautical') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'nautical';
  });
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>(() =>
    readJson<Record<string, boolean>>(STORAGE_KEYS.checklist, {})
  );
  const [trips, setTrips] = useState<PlannedTrip[]>(() =>
    readJson<PlannedTrip[]>(STORAGE_KEYS.trips, [])
  );
  const [vesselProfile, setVesselProfile] = useState<VesselDigitalProfile>(() => {
    const saved = readJson<Partial<VesselDigitalProfile> | null>(
      STORAGE_KEYS.vesselProfile,
      null
    );
    if (!saved || typeof saved !== 'object') return EMPTY_VESSEL_PROFILE;
    return {
      ...EMPTY_VESSEL_PROFILE,
      ...saved,
      communicationEquipment: Array.isArray(saved.communicationEquipment)
        ? saved.communicationEquipment
        : [],
      navigationEquipment: Array.isArray(saved.navigationEquipment)
        ? saved.navigationEquipment
        : [],
      safetyEquipment: Array.isArray(saved.safetyEquipment) ? saved.safetyEquipment : [],
      documentedLimits: {
        ...EMPTY_VESSEL_PROFILE.documentedLimits,
        ...(saved.documentedLimits ?? {}),
      },
    };
  });
  const [missionContext, setMissionContext] = useState<MissionContext>(() => {
    const saved = readJson<MissionContext | null>(STORAGE_KEYS.missionContext, null);
    if (saved && saved.departure && typeof saved.departure.latitude === 'number') {
      return saved;
    }
    const defaultHarbour =
      INDIAN_HARBOURS.find((h) => h.id === 'kochi') ?? INDIAN_HARBOURS[0];
    return {
      departure: {
        harbourId: defaultHarbour.id,
        label: defaultHarbour.name,
        latitude: defaultHarbour.latitude,
        longitude: defaultHarbour.longitude,
      },
      destination: null,
      missionPurpose: '',
      departureTimeIso: null,
      expectedReturnTimeIso: null,
      notes: '',
    };
  });

  const activeLocation: ActiveLocation = useMemo(() => {
    if (mapPoint) {
      return {
        kind: 'point',
        label: 'Selected map point',
        subtitle: 'Custom ocean coordinate',
        latitude: mapPoint.latitude,
        longitude: mapPoint.longitude,
      };
    }
    if (gpsLocation) {
      return {
        kind: 'gps',
        label: 'Your GPS location',
        subtitle:
          gpsLocation.accuracyMeters !== null
            ? `Browser geolocation · ±${Math.round(gpsLocation.accuracyMeters)} m`
            : 'Browser geolocation',
        latitude: gpsLocation.latitude,
        longitude: gpsLocation.longitude,
        accuracyMeters: gpsLocation.accuracyMeters,
      };
    }
    const harbour =
      INDIAN_HARBOURS.find((h) => h.id === selectedHarbourId) ?? INDIAN_HARBOURS[0];
    return {
      kind: 'harbour',
      id: harbour.id,
      label: harbour.name,
      subtitle: `${harbour.state} · ${harbour.basin}`,
      latitude: harbour.latitude,
      longitude: harbour.longitude,
    };
  }, [mapPoint, gpsLocation, selectedHarbourId]);

  const handleGpsResolved = useCallback(
    (coords: { latitude: number; longitude: number; accuracyMeters: number | null }) => {
      setMapPoint(null);
      setGpsLocation(coords);
    },
    []
  );

  const weather = useMarineWeather(activeLocation, handleGpsResolved);
  const ocean = useOceanIntelligence(activeLocation);

  const handleSelectHarbour = (id: string) => {
    setSelectedHarbourId(id);
    setMapPoint(null);
    setGpsLocation(null);
    weather.clearGpsError();
  };

  const handleSelectMapPoint = (latitude: number, longitude: number) => {
    setGpsLocation(null);
    setMapPoint({ latitude, longitude });
    weather.clearGpsError();
  };

  const handleUseHarbour = () => {
    setMapPoint(null);
    setGpsLocation(null);
    weather.clearGpsError();
  };

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.harbour, selectedHarbourId);
    } catch {
      // Ignore storage access errors
    }
  }, [selectedHarbourId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.units, unitSystem);
    } catch {
      // Ignore storage access errors
    }
  }, [unitSystem]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.checklist, JSON.stringify(checkedItems));
    } catch {
      // Ignore storage access errors
    }
  }, [checkedItems]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.trips, JSON.stringify(trips));
    } catch {
      // Ignore storage access errors
    }
  }, [trips]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.vesselProfile, JSON.stringify(vesselProfile));
    } catch {
      // Ignore storage access errors
    }
  }, [vesselProfile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.missionContext, JSON.stringify(missionContext));
    } catch {
      // Ignore storage access errors
    }
  }, [missionContext]);

  const handleNavigate = (view: AppView) => {
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleToggleChecklistItem = (id: string) => {
    setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleResetChecklist = () => {
    setCheckedItems({});
  };

  const handleAddTrip = (input: Omit<PlannedTrip, 'id' | 'createdAt'>) => {
    const next: PlannedTrip = {
      ...input,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
    };
    setTrips((prev) => [next, ...prev]);
  };

  const handleDeleteTrip = (id: string) => {
    setTrips((prev) => prev.filter((trip) => trip.id !== id));
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7F9] text-[#0B1F33] dark:bg-[#06131F] dark:text-[#ECF3F8] transition-colors">
      <Header
        currentView={currentView}
        onNavigate={handleNavigate}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <main className="flex-1">
        {currentView === 'home' && (
          <HomeView
            onNavigate={handleNavigate}
            theme={theme}
            onToggleTheme={handleToggleTheme}
          />
        )}

        {currentView === 'dashboard' && (
          <DashboardView
            onNavigate={handleNavigate}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            selectedHarbourId={selectedHarbourId}
            onSelectHarbour={handleSelectHarbour}
            activeLocation={activeLocation}
            onUseGps={() => void weather.activateGps()}
            onUseHarbour={handleUseHarbour}
            weatherData={weather.data}
            weatherLoading={weather.loading}
            weatherError={weather.error}
            weatherCooldown={weather.cooldownSeconds}
            gpsLoading={weather.gpsLoading}
            gpsError={weather.gpsError}
            onRefreshWeather={weather.refresh}
            unitSystem={unitSystem}
            onChangeUnitSystem={setUnitSystem}
            checkedItems={checkedItems}
            onToggleChecklistItem={handleToggleChecklistItem}
            onResetChecklist={handleResetChecklist}
            tripCount={trips.length}
          />
        )}

        {currentView === 'weather' && (
          <MarineWeatherView
            onNavigate={handleNavigate}
            selectedHarbourId={selectedHarbourId}
            onSelectHarbour={handleSelectHarbour}
            activeLocation={activeLocation}
            onUseGps={() => void weather.activateGps()}
            onUseHarbour={handleUseHarbour}
            weatherData={weather.data}
            weatherLoading={weather.loading}
            weatherError={weather.error}
            weatherCooldown={weather.cooldownSeconds}
            gpsLoading={weather.gpsLoading}
            gpsError={weather.gpsError}
            onRefreshWeather={weather.refresh}
            unitSystem={unitSystem}
            onChangeUnitSystem={setUnitSystem}
          />
        )}

        {currentView === 'maps' && (
          <OceanMapsView
            onNavigate={handleNavigate}
            selectedHarbourId={selectedHarbourId}
            onSelectHarbour={handleSelectHarbour}
            activeLocation={activeLocation}
            onSelectMapPoint={handleSelectMapPoint}
            onUseGps={() => void weather.activateGps()}
            weatherData={weather.data}
            weatherLoading={weather.loading}
            weatherError={weather.error}
            weatherCooldown={weather.cooldownSeconds}
            gpsLoading={weather.gpsLoading}
            gpsError={weather.gpsError}
            onRefreshWeather={weather.refresh}
            unitSystem={unitSystem}
            oceanSnapshot={ocean.snapshot}
            oceanLoading={ocean.loading}
          />
        )}

        {currentView === 'ocean' && (
          <OceanIntelligenceView
            onNavigate={handleNavigate}
            selectedHarbourId={selectedHarbourId}
            onSelectHarbour={handleSelectHarbour}
            activeLocation={activeLocation}
            onUseGps={() => void weather.activateGps()}
            onUseHarbour={handleUseHarbour}
            gpsLoading={weather.gpsLoading}
            gpsError={weather.gpsError}
            snapshot={ocean.snapshot}
            loading={ocean.loading}
            error={ocean.error}
            cooldownSeconds={ocean.cooldownSeconds}
            onRefresh={ocean.refresh}
            unitSystem={unitSystem}
          />
        )}

        {currentView === 'pfz' && (
          <PfzView
            onNavigate={handleNavigate}
            selectedHarbourId={selectedHarbourId}
            onSelectHarbour={handleSelectHarbour}
          />
        )}

        {currentView === 'planning' && (
          <MissionPlanningView
            onNavigate={handleNavigate}
            selectedHarbourId={selectedHarbourId}
            trips={trips}
            onAddTrip={handleAddTrip}
            onDeleteTrip={handleDeleteTrip}
            vesselProfile={vesselProfile}
            onChangeVesselProfile={setVesselProfile}
            missionContext={missionContext}
            onChangeMissionContext={setMissionContext}
          />
        )}

        {currentView === 'assistant' && (
          <AssistantView
            onNavigate={handleNavigate}
            activeLocation={activeLocation}
            unitSystem={unitSystem}
            vesselProfile={vesselProfile}
            missionContext={missionContext}
          />
        )}

        {currentView === 'safety' && (
          <SafetyAdvisoriesView
            onNavigate={handleNavigate}
            checkedItems={checkedItems}
            onToggleChecklistItem={handleToggleChecklistItem}
            onResetChecklist={handleResetChecklist}
          />
        )}
      </main>

      <Footer
        onNavigate={handleNavigate}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <MobileBottomNav currentView={currentView} onNavigate={handleNavigate} />
    </div>
  );
}
