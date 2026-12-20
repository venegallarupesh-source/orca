import { INDIAN_HARBOURS } from '../data/platformContent';
import type {
  OfficialPfzLink,
  PfzAdvisoryRecord,
  PfzAdvisoryStatus,
  PfzZoneCoordinate,
} from '../types/navigation';

/**
 * Official INCOIS Potential Fishing Zone (PFZ) advisory service module.
 *
 * Integration findings (verified 2026-12-19):
 * 1. Official web portals return HTTP 200:
 *    - https://incois.gov.in/MarineFisheries/PfzAdvisory.jsp
 *    - https://incois.gov.in/MarineFisheries/TextDataHome?mfid=1&request_type=portal
 *      (lists North Andhra and South Andhra sectors)
 *    - https://incois.gov.in/MarineFisheries/PfzWebGis
 *    - https://incois.gov.in/geoserver/wms?service=WMS&request=GetCapabilities
 * 2. Neither the HTML portals nor GeoServer WMS return browser CORS headers
 *    (Access-Control-Allow-Origin), and there is no documented open public
 *    self-service JSON/GeoJSON REST API for direct commercial/third-party app ingestion.
 * 3. Automated redistribution or API integration with INCOIS operational advisories
 *    typically requires formal registration / institutional authorization (MoU).
 *
 * Therefore, this non-commercial prototype NEVER scrapes INCOIS pages, NEVER fabricates
 * coordinates or heatmaps, and returns `unavailable` until an authorized official feed
 * is configured.
 */

export const PFZ_SOURCE_NAME =
  'INCOIS (Indian National Centre for Ocean Information Services, Ministry of Earth Sciences, Govt. of India)';

export const PFZ_ACCESS_LIMITATION =
  'No authorized live INCOIS PFZ JSON/GeoJSON API feed is connected. Direct browser requests to incois.gov.in portals and WMS endpoints lack CORS headers, and automated third-party data ingestion requires formal authorization or an institutional MoU with INCOIS. Use the verified official links below to read current advisories directly.';

export const PFZ_DISCLAIMER =
  'Potential Fishing Zone (PFZ) advisories indicate oceanographic conditions that may favour fish aggregation. They do not guarantee fish availability, catch volume, or safe travel conditions. Always check official IMD/INCOIS marine bulletins and harbour advisories before departure.';

export const OFFICIAL_PFZ_LINKS: OfficialPfzLink[] = [
  {
    id: 'incois-advisory',
    title: 'INCOIS PFZ Advisory Portal',
    description:
      'Official daily Potential Fishing Zone advisories, regional maps, and sector schedules published by INCOIS.',
    url: 'https://incois.gov.in/MarineFisheries/PfzAdvisory.jsp',
    typeLabel: 'Official Portal',
  },
  {
    id: 'incois-text',
    title: 'PFZ Sector Text Advisories (North & South Andhra)',
    description:
      'Direct access to official coastal sector text listings covering North Andhra Pradesh, South Andhra Pradesh, and other Indian coasts.',
    url: 'https://incois.gov.in/MarineFisheries/TextDataHome?mfid=1&request_type=portal',
    typeLabel: 'Text Bulletins',
  },
  {
    id: 'incois-webgis',
    title: 'INCOIS PFZ WebGIS Map',
    description:
      'Official interactive WebGIS interface displaying authorized satellite-derived SST, chlorophyll, and PFZ layers.',
    url: 'https://incois.gov.in/MarineFisheries/PfzWebGis',
    typeLabel: 'Official WebGIS',
  },
  {
    id: 'incois-home',
    title: 'INCOIS Home & SAMUDRA App Information',
    description:
      'Ministry of Earth Sciences marine services portal, official data disclaimers, and the official SAMUDRA mobile application.',
    url: 'https://incois.gov.in/',
    typeLabel: 'Official Home',
  },
];

/**
 * Only genuine, authorized zone coordinates may be placed here.
 * Remains strictly empty until an authorized INCOIS live feed is connected.
 */
export const VERIFIED_PFZ_ZONES: PfzZoneCoordinate[] = [];

/**
 * Classifies an advisory record based on verified validity timestamps.
 * Both `validFromIso` and `validUntilIso` must be present, valid timestamps,
 * and properly ordered (`validFrom <= validUntil`) before an advisory can be
 * classified as `current` or `expired`.
 */
export function classifyAdvisoryStatus(
  validFromIso: string | null,
  validUntilIso: string | null,
  nowMs: number = Date.now()
): PfzAdvisoryStatus {
  if (!validFromIso || !validUntilIso) {
    return 'unavailable';
  }
  const fromMs = Date.parse(validFromIso);
  const untilMs = Date.parse(validUntilIso);
  if (Number.isNaN(fromMs) || Number.isNaN(untilMs)) {
    return 'unavailable';
  }
  if (fromMs > untilMs) {
    return 'unavailable';
  }
  if (nowMs < fromMs) {
    return 'unavailable';
  }
  return nowMs <= untilMs ? 'current' : 'expired';
}

export async function fetchOfficialPfzAdvisory(
  harbourId: string,
  signal?: AbortSignal
): Promise<PfzAdvisoryRecord> {
  if (signal?.aborted) {
    throw new DOMException('Request cancelled.', 'AbortError');
  }

  const harbour = INDIAN_HARBOURS.find((h) => h.id === harbourId) ?? INDIAN_HARBOURS[0];
  const matchingZones = VERIFIED_PFZ_ZONES.filter(
    (z) => z.sector.toLowerCase() === harbour.pfzSector.toLowerCase()
  );

  // Without an authorized INCOIS API endpoint/key configured, we honestly return
  // an `unavailable` record rather than scraping HTML or inventing coordinates.
  if (matchingZones.length === 0) {
    return {
      harbourId: harbour.id,
      sector: harbour.pfzSector,
      sourceName: PFZ_SOURCE_NAME,
      status: 'unavailable',
      statusReason: PFZ_ACCESS_LIMITATION,
      issueDate: null,
      validFrom: null,
      validUntil: null,
      zones: [],
      checkedAt: new Date().toISOString(),
    };
  }

  const latest = matchingZones[0];
  return {
    harbourId: harbour.id,
    sector: harbour.pfzSector,
    sourceName: latest.sourceName,
    status: classifyAdvisoryStatus(latest.issueDate, latest.validUntil),
    statusReason: 'Loaded from authorized verified zone feed.',
    issueDate: latest.issueDate,
    validFrom: latest.issueDate,
    validUntil: latest.validUntil,
    zones: matchingZones,
    checkedAt: new Date().toISOString(),
  };
}
