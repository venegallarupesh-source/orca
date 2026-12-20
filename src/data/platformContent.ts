import type { ChecklistItemDef, HarbourOption, ModuleCardDef } from '../types/navigation';

export const HERO_IMAGE = '/src/assets/images/hero_indian_fishing_coast_1797743920940.jpg';
export const OCEAN_MAPS_IMAGE = '/src/assets/images/ocean_maps_aerial_1797743920095.jpg';
export const HARBOUR_SAFETY_IMAGE = '/src/assets/images/harbour_dawn_safety_1797743921616.jpg';
export const MISSION_PLANNING_IMAGE = '/src/assets/images/mission_planning_desk_1797743924752.jpg';

export const INDIAN_HARBOURS: HarbourOption[] = [
  // Andhra Pradesh priority coastal fishing regions
  { id: 'vizag', name: 'Visakhapatnam Fishing Harbour', state: 'Andhra Pradesh', basin: 'Bay of Bengal', latitude: 17.6958, longitude: 83.3025, pfzSector: 'North Andhra Pradesh', priorityRegion: 'andhra-pradesh' },
  { id: 'kakinada', name: 'Kakinada Fishing Harbour', state: 'Andhra Pradesh', basin: 'Bay of Bengal', latitude: 16.9313, longitude: 82.3058, pfzSector: 'North Andhra Pradesh', priorityRegion: 'andhra-pradesh' },
  { id: 'machilipatnam', name: 'Machilipatnam / Gilakaladindi', state: 'Andhra Pradesh', basin: 'Bay of Bengal', latitude: 16.1468, longitude: 81.1623, pfzSector: 'South Andhra Pradesh', priorityRegion: 'andhra-pradesh' },
  { id: 'nizampatnam', name: 'Nizampatnam Fishing Harbour', state: 'Andhra Pradesh', basin: 'Bay of Bengal', latitude: 15.8840, longitude: 80.6387, pfzSector: 'South Andhra Pradesh', priorityRegion: 'andhra-pradesh' },
  { id: 'krishnapatnam', name: 'Krishnapatnam Port', state: 'Andhra Pradesh', basin: 'Bay of Bengal', latitude: 14.2500, longitude: 80.1333, pfzSector: 'South Andhra Pradesh', priorityRegion: 'andhra-pradesh' },
  // Other Indian coastal harbours
  { id: 'veraval', name: 'Veraval Fishing Harbour', state: 'Gujarat', basin: 'Arabian Sea', latitude: 20.9019, longitude: 70.3755, pfzSector: 'Gujarat' },
  { id: 'sassoon', name: 'Sassoon Dock, Mumbai', state: 'Maharashtra', basin: 'Arabian Sea', latitude: 18.9116, longitude: 72.8261, pfzSector: 'Maharashtra' },
  { id: 'malim', name: 'Malim Jetty, Panaji', state: 'Goa', basin: 'Arabian Sea', latitude: 15.5052, longitude: 73.8339, pfzSector: 'Goa' },
  { id: 'mangaluru', name: 'Mangaluru Old Port', state: 'Karnataka', basin: 'Arabian Sea', latitude: 12.8483, longitude: 74.8364, pfzSector: 'Karnataka' },
  { id: 'kochi', name: 'Thoppumpady, Kochi', state: 'Kerala', basin: 'Arabian Sea', latitude: 9.9387, longitude: 76.2624, pfzSector: 'Kerala' },
  { id: 'kasimedu', name: 'Kasimedu, Chennai', state: 'Tamil Nadu', basin: 'Bay of Bengal', latitude: 13.1236, longitude: 80.2998, pfzSector: 'North Tamil Nadu' },
  { id: 'paradip', name: 'Paradip Fishing Harbour', state: 'Odisha', basin: 'Bay of Bengal', latitude: 20.2777, longitude: 86.6928, pfzSector: 'Odisha' },
  { id: 'digha', name: 'Shankarpur / Digha', state: 'West Bengal', basin: 'Bay of Bengal', latitude: 21.6391, longitude: 87.5741, pfzSector: 'West Bengal' },
  { id: 'port-blair', name: 'Junglighat, Port Blair', state: 'Andaman & Nicobar', basin: 'Andaman Sea', latitude: 11.6619, longitude: 92.7305, pfzSector: 'Andaman & Nicobar Islands' },
];

export const PLATFORM_MODULES: ModuleCardDef[] = [
  {
    id: 'weather',
    number: '01',
    title: 'Marine Weather',
    shortLabel: 'Weather',
    summary:
      'Live coastal wind speed, wind direction, wave height, wave period, sea surface temperature, air temperature, and hourly forecasts via Open-Meteo.',
    connectionStatus: 'Connected · Open-Meteo non-commercial API',
    ctaLabel: 'Open Marine Weather',
  },
  {
    id: 'maps',
    number: '02',
    title: 'Ocean Maps',
    shortLabel: 'Ocean Maps',
    summary:
      'Interactive Leaflet map of India’s coastline with harbour markers, tap-to-inspect forecast popups, and GPS lookup using OpenStreetMap base tiles.',
    connectionStatus: 'Connected · Prototype OSM map (non-navigational)',
    imageUrl: OCEAN_MAPS_IMAGE,
    imageAlt: 'Aerial view of deep indigo ocean transitioning to coastal turquoise shallows',
    ctaLabel: 'Open Ocean Maps',
  },
  {
    id: 'planning',
    number: '03',
    title: 'Mission Planning',
    shortLabel: 'Planning',
    summary:
      'Record vessel departures, crew count, harbour selections, and voyage notes locally on your device while live routing integrations remain pending.',
    connectionStatus: 'Local trip notes active · Routing not connected',
    imageUrl: MISSION_PLANNING_IMAGE,
    imageAlt: 'Wooden wheelhouse chart desk with nautical divider compass and blank logbook',
    ctaLabel: 'Open Mission Planning',
  },
  {
    id: 'assistant',
    number: '04',
    title: 'AI Assistant',
    shortLabel: 'Assistant',
    summary:
      'Conversational marine assistant in English, Telugu, Hindi, Tamil, Kannada, and Malayalam backed by real Open-Meteo weather, ocean model data, and official INCOIS portal links.',
    connectionStatus: 'Connected · Server-side Gemini (non-commercial prototype)',
    ctaLabel: 'Open AI Assistant',
  },
  {
    id: 'safety',
    number: '05',
    title: 'Safety Advisories',
    shortLabel: 'Safety',
    summary:
      'Verified national coastal helpline references and a local pre-departure safety gear checklist while live official warning feeds are pending.',
    connectionStatus: 'Live warning feed not connected',
    imageUrl: HARBOUR_SAFETY_IMAGE,
    imageAlt: 'Indian fishing trawlers moored quietly along a coastal harbour quay at dawn',
    ctaLabel: 'Open Safety Advisories',
  },
];

export const WEATHER_DATA_SLOTS = [
  { id: 'wind', label: 'Surface Wind', unitMetric: 'km/h', unitNautical: 'kn', detail: 'Direction & gusts near harbour' },
  { id: 'swell', label: 'Significant Wave Height', unitMetric: 'm', unitNautical: 'm', detail: 'Combined wind wave and swell' },
  { id: 'period', label: 'Swell Period', unitMetric: 's', unitNautical: 's', detail: 'Time between wave crests' },
  { id: 'sst', label: 'Sea Surface Temp', unitMetric: '°C', unitNautical: '°C', detail: 'Upper ocean temperature' },
  { id: 'visibility', label: 'Visibility', unitMetric: 'km', unitNautical: 'nm', detail: 'Horizontal sea visibility' },
  { id: 'pressure', label: 'Barometric Pressure', unitMetric: 'hPa', unitNautical: 'hPa', detail: 'Mean sea-level pressure' },
  { id: 'rain', label: 'Coastal Rainfall', unitMetric: 'mm/h', unitNautical: 'mm/h', detail: 'Precipitation outlook' },
  { id: 'tide', label: 'Tide Window', unitMetric: 'local', unitNautical: 'local', detail: 'Next high & low water times' },
];

export const MAP_LAYER_SPECS = [
  {
    id: 'pfz',
    title: 'Potential Fishing Zones',
    description: 'Planned overlay for satellite-derived thermal front and chlorophyll zone advisories.',
    status: 'Not connected',
  },
  {
    id: 'bathymetry',
    title: 'Bathymetry & Depth Contours',
    description: 'Planned seabed depth contours to support safe draft clearance and gear selection.',
    status: 'Not connected',
  },
  {
    id: 'imbl',
    title: 'Maritime Boundary Lines',
    description: 'Planned reference for International Maritime Boundary Lines and coastal jurisdiction zones.',
    status: 'Not connected',
  },
  {
    id: 'harbours',
    title: 'Harbour Approaches & Shelters',
    description: 'Planned entry channels, breakwaters, and designated rough-weather shelter points.',
    status: 'Not connected',
  },
  {
    id: 'cyclone',
    title: 'Storm & Squall Track Overlay',
    description: 'Planned area polygons for official cyclone tracks and rough-sea advisories.',
    status: 'Not connected',
  },
];

export const SAFETY_CHECKLIST_ITEMS: ChecklistItemDef[] = [
  {
    id: 'life-jackets',
    label: 'Life jackets for every crew member',
    category: 'Safety',
    detail: 'Verify straps, whistles, and buoyancy condition before casting off.',
  },
  {
    id: 'vhf-radio',
    label: 'VHF marine radio and charged battery',
    category: 'Navigation',
    detail: 'Confirm Channel 16 listening capability and backup power source.',
  },
  {
    id: 'fuel-reserve',
    label: 'Fuel reserve checked for return leg',
    category: 'Vessel',
    detail: 'Account for rough-sea drag or detour back to nearest shelter harbour.',
  },
  {
    id: 'drinking-water',
    label: 'Fresh drinking water and dry rations',
    category: 'Safety',
    detail: 'Carry extra supply beyond planned voyage duration.',
  },
  {
    id: 'first-aid',
    label: 'Watertight first aid kit onboard',
    category: 'Safety',
    detail: 'Inspect bandages, antiseptic, and seasickness supplies.',
  },
  {
    id: 'nav-lights',
    label: 'Navigation lights and signal flares',
    category: 'Navigation',
    detail: 'Test port, starboard, masthead, and stern lamps before dusk trips.',
  },
  {
    id: 'docs',
    label: 'Vessel registration and crew list ashore',
    category: 'Vessel',
    detail: 'Leave planned return time and zone with harbour contact or family.',
  },
];

export const COASTAL_BASINS = [
  {
    name: 'Arabian Sea · West Coast',
    states: 'Gujarat, Maharashtra, Goa, Karnataka, Kerala, Lakshadweep',
    note: 'Monsoon swell dynamics and deep continental shelf fisheries.',
  },
  {
    name: 'Bay of Bengal · East Coast',
    states: 'Tamil Nadu, Puducherry, Andhra Pradesh, Odisha, West Bengal',
    note: 'High sensitivity to seasonal depressions and cyclonic systems.',
  },
  {
    name: 'Andaman Sea · Island Territories',
    states: 'Andaman & Nicobar Islands',
    note: 'Extended offshore transit legs requiring strict radio and fuel planning.',
  },
];

export const STATIC_REFERENCE_TOPICS = [
  {
    id: 'pre-departure',
    question: 'What official checks should happen before sailing?',
    answer:
      'Before leaving harbour, skippers should check the latest official marine weather bulletin, harbour warning signals, tide timings, and sea-state alerts from government meteorological and oceanographic agencies, and inform a shore contact of the planned return time.',
  },
  {
    id: 'rough-sea',
    question: 'What should crew verify when sea conditions deteriorate?',
    answer:
      'Have all crew wear life jackets, secure loose deck gear and fish holds, reduce speed to avoid slamming into waves, monitor marine VHF advisories, and head toward the nearest safe harbour or sheltered anchorage.',
  },
  {
    id: 'boundary-awareness',
    question: 'Why does boundary awareness matter for offshore boats?',
    answer:
      'Near maritime borders, relying on clear position fixing and keeping a safety margin inside domestic waters helps avoid accidental crossings. Always cross-check navigation instruments before long offshore legs.',
  },
  {
    id: 'gear-care',
    question: 'How should emergency communication gear be maintained?',
    answer:
      'Store handheld radios, backup phones, and distress beacons inside sealed waterproof pouches. Test battery charge levels and check antenna connectors before every trip.',
  },
];

export const EMERGENCY_CONTACTS = [
  {
    number: '1554',
    title: 'Indian Coast Guard',
    scope: 'Toll-free 24x7 maritime search and rescue helpline',
    note: 'Verify network availability and use VHF Channel 16 when out of mobile range.',
  },
  {
    number: '1093',
    title: 'Coastal Police Helpline',
    scope: 'State coastal security & marine police reporting',
    note: 'For coastal security alerts, vessel incidents, and local police coordination.',
  },
  {
    number: '112',
    title: 'National Emergency Number',
    scope: 'Integrated land & coastal emergency dispatch',
    note: 'Use when direct marine numbers are unreachable inside mobile coverage.',
  },
];
