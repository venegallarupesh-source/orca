import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Compass,
  GitCompare,
  Loader2,
  ShieldAlert,
  Ship,
} from 'lucide-react';
import { INDIAN_HARBOURS } from '../data/platformContent';
import type { SpatialTemporalCorrelationReport } from '../types/agents';
import type {
  DocumentedOperationalLimits,
  EquipmentKey,
  MissionContext,
  RiskDecisionStatus,
  ScenarioComparisonResult,
  VesselCategory,
  VesselDigitalProfile,
  VesselRiskAssessment,
  WhatIfScenarioInput,
} from '../types/vesselRisk';
import { EQUIPMENT_LABELS, VESSEL_CATEGORY_LABELS } from '../types/vesselRisk';

const COMM_EQUIPMENT: EquipmentKey[] = [
  'vhf_radio',
  'ais_transponder',
  'mobile_phone',
  'epirb_plb',
  'satellite_phone',
];
const NAV_EQUIPMENT: EquipmentKey[] = [
  'gps_unit',
  'magnetic_compass',
  'chartplotter',
  'depth_sounder',
  'radar',
];
const SAFETY_EQUIPMENT: EquipmentKey[] = [
  'life_jackets',
  'lifebuoy',
  'distress_flares',
  'first_aid_kit',
  'fire_extinguisher',
  'bilge_pump',
];

const VESSEL_CATEGORIES: VesselCategory[] = [
  'unspecified',
  'non_motorized',
  'motorized_frp',
  'mechanized_trawler',
  'gillnetter',
  'longliner',
  'other',
];

const STATUS_META: Record<
  RiskDecisionStatus,
  { label: string; border: string; bg: string; text: string }
> = {
  insufficient_evidence: {
    label: 'INSUFFICIENT EVIDENCE',
    border: 'border-[#CBD8E3] dark:border-[#24445E]',
    bg: 'bg-[#F4F7F9] dark:bg-[#081927]',
    text: 'text-[#425B70] dark:text-[#A9C0D4]',
  },
  hazard_identified: {
    label: 'HAZARD IDENTIFIED',
    border: 'border-[#F5CBA7] dark:border-[#7C3A12]',
    bg: 'bg-[#FFF8F1] dark:bg-[#23140A]',
    text: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
  official_warning_identified: {
    label: 'OFFICIAL WARNING IDENTIFIED',
    border: 'border-[#F3B8B8] dark:border-[#6B2626]',
    bg: 'bg-[#FEF2F2] dark:bg-[#2A1014]',
    text: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  operational_limit_exceeded: {
    label: 'OPERATIONAL LIMIT EXCEEDED',
    border: 'border-[#F3B8B8] dark:border-[#6B2626]',
    bg: 'bg-[#FEF2F2] dark:bg-[#2A1014]',
    text: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  expert_review_required: {
    label: 'EXPERT REVIEW REQUIRED',
    border: 'border-[#F5CBA7] dark:border-[#7C3A12]',
    bg: 'bg-[#FFF8F1] dark:bg-[#23140A]',
    text: 'text-[#9A3412] dark:text-[#FDBA74]',
  },
};

function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(iso)) {
    return iso.slice(0, 16);
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // Format in Asia/Kolkata (IST, UTC+05:30) for local display in datetime-local input
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 16);
}

function shiftDatetimeLocalIst(base: string | null, addHours: number): string {
  let baseMs = Date.now();
  if (base) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(base) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(base)) {
      const parsed = Date.parse(`${base.slice(0, 16)}:00+05:30`);
      if (!Number.isNaN(parsed)) baseMs = parsed;
    } else {
      const parsed = Date.parse(base);
      if (!Number.isNaN(parsed)) baseMs = parsed;
    }
  }
  const shiftedIstMs = baseMs + addHours * 60 * 60 * 1000 + 5.5 * 60 * 60 * 1000;
  return new Date(shiftedIstMs).toISOString().slice(0, 16);
}

interface MissionRiskPanelProps {
  vesselProfile: VesselDigitalProfile;
  onChangeVesselProfile: (next: VesselDigitalProfile) => void;
  missionContext: MissionContext;
  onChangeMissionContext: (next: MissionContext) => void;
}

interface AssessApiResponse {
  assessment: VesselRiskAssessment;
  correlationReport: SpatialTemporalCorrelationReport | null;
  scenarioAssessment: VesselRiskAssessment | null;
  comparison: ScenarioComparisonResult | null;
  error?: string;
}

export function MissionRiskPanel({
  vesselProfile,
  onChangeVesselProfile,
  missionContext,
}: MissionRiskPanelProps) {
  const [profileOpen, setProfileOpen] = useState(true);
  const [whatIfOpen, setWhatIfOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<VesselRiskAssessment | null>(null);
  const [comparison, setComparison] = useState<ScenarioComparisonResult | null>(null);
  const [scenarioAssessment, setScenarioAssessment] = useState<VesselRiskAssessment | null>(null);

  // What-if scenario controls
  const [scenarioLabel, setScenarioLabel] = useState('Shift departure +6h');
  const [scenarioDepartureLocal, setScenarioDepartureLocal] = useState('');
  const [scenarioReturnLocal, setScenarioReturnLocal] = useState('');
  const [scenarioDepartureHarbourId, setScenarioDepartureHarbourId] = useState('');
  const [scenarioDestinationHarbourId, setScenarioDestinationHarbourId] = useState('');
  const [scenarioMaxWave, setScenarioMaxWave] = useState('');
  const [scenarioMaxWind, setScenarioMaxWind] = useState('');

  const updateField = <K extends keyof VesselDigitalProfile>(
    key: K,
    value: VesselDigitalProfile[K]
  ) => {
    onChangeVesselProfile({
      ...vesselProfile,
      [key]: value,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateLimit = <K extends keyof DocumentedOperationalLimits>(
    key: K,
    value: DocumentedOperationalLimits[K]
  ) => {
    onChangeVesselProfile({
      ...vesselProfile,
      documentedLimits: {
        ...vesselProfile.documentedLimits,
        [key]: value,
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const toggleEquipment = (
    group: 'communicationEquipment' | 'navigationEquipment' | 'safetyEquipment',
    item: EquipmentKey
  ) => {
    const current = vesselProfile[group];
    const next = current.includes(item)
      ? current.filter((k) => k !== item)
      : [...current, item];
    updateField(group, next);
  };

  const buildWhatIfPayload = (): WhatIfScenarioInput | undefined => {
    const overrides: Partial<DocumentedOperationalLimits> = {};
    const maxWave = parseNullableNumber(scenarioMaxWave);
    const maxWind = parseNullableNumber(scenarioMaxWind);
    if (maxWave !== null) overrides.maxWaveHeightM = maxWave;
    if (maxWind !== null) overrides.maxWindSpeedKn = maxWind;

    const depHarbour = scenarioDepartureHarbourId
      ? INDIAN_HARBOURS.find((h) => h.id === scenarioDepartureHarbourId)
      : undefined;
    const destHarbour =
      scenarioDestinationHarbourId === '__none__'
        ? null
        : scenarioDestinationHarbourId
          ? INDIAN_HARBOURS.find((h) => h.id === scenarioDestinationHarbourId)
          : undefined;

    const hasAnyChange =
      Boolean(scenarioDepartureLocal) ||
      Boolean(scenarioReturnLocal) ||
      Boolean(depHarbour) ||
      destHarbour !== undefined ||
      Object.keys(overrides).length > 0;

    if (!hasAnyChange) return undefined;

    return {
      label: scenarioLabel.trim() || 'What-if scenario',
      departureTimeIso: scenarioDepartureLocal || undefined,
      expectedReturnTimeIso: scenarioReturnLocal || undefined,
      departure: depHarbour
        ? {
            harbourId: depHarbour.id,
            label: depHarbour.name,
            latitude: depHarbour.latitude,
            longitude: depHarbour.longitude,
          }
        : undefined,
      destination:
        destHarbour === null
          ? null
          : destHarbour
            ? {
                harbourId: destHarbour.id,
                label: destHarbour.name,
                latitude: destHarbour.latitude,
                longitude: destHarbour.longitude,
              }
            : undefined,
      documentedLimitOverrides: Object.keys(overrides).length > 0 ? overrides : undefined,
    };
  };

  const runAssessment = async (includeWhatIf: boolean) => {
    setLoading(true);
    setError(null);

    try {
      const whatIfScenario = includeWhatIf ? buildWhatIfPayload() : undefined;
      if (includeWhatIf && !whatIfScenario) {
        setError('Adjust at least one what-if parameter (time, harbour, or limit) before comparing.');
        setLoading(false);
        return;
      }

      const response = await fetch('/api/risk/assess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vesselProfile,
          missionContext,
          whatIfScenario,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as Partial<AssessApiResponse>;
      if (!response.ok || !payload.assessment) {
        throw new Error(payload.error || `Risk evaluation failed (HTTP ${response.status}).`);
      }

      setAssessment(payload.assessment);
      setComparison(payload.comparison ?? null);
      setScenarioAssessment(payload.scenarioAssessment ?? null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to evaluate mission risk right now. No simulated assessment was created.'
      );
    } finally {
      setLoading(false);
    }
  };

  const applyTimeShift = (hours: number) => {
    const dep = shiftDatetimeLocalIst(missionContext.departureTimeIso, hours);
    const ret = missionContext.expectedReturnTimeIso
      ? shiftDatetimeLocalIst(missionContext.expectedReturnTimeIso, hours)
      : '';
    setScenarioDepartureLocal(dep);
    setScenarioReturnLocal(ret);
    setScenarioLabel(`Shift departure +${hours}h`);
  };

  const hasLimits =
    vesselProfile.documentedLimits.maxWindSpeedKn !== null ||
    vesselProfile.documentedLimits.maxWaveHeightM !== null ||
    vesselProfile.documentedLimits.minWavePeriodS !== null ||
    vesselProfile.documentedLimits.maxCurrentSpeedKmh !== null ||
    vesselProfile.documentedLimits.maxDurationHours !== null ||
    vesselProfile.documentedLimits.maxDistanceOffshoreNm !== null;

  const statusMeta = assessment ? STATUS_META[assessment.status] : null;

  return (
    <section
      aria-labelledby="vessel-risk-heading"
      className="mt-10 space-y-6"
    >
      <div className="pb-4 border-b border-[#D8E2EA] dark:border-[#162F44] flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#0A5E7A] dark:text-[#38BDF8]">
            Vessel-Specific Risk Intelligence (Research Prototype)
          </p>
          <h2
            id="vessel-risk-heading"
            className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0B1F33] dark:text-[#ECF3F8]"
          >
            Vessel profile &amp; mission risk check
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-[#425B70] dark:text-[#96B0C6]">
            Evaluates live forecasts strictly against your vessel&apos;s documented, cited
            operational limits. No universal vessel thresholds, risk percentages, or safety
            clearances are ever generated.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runAssessment(false)}
          disabled={loading}
          className="inline-flex min-h-[50px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0A5E7A] hover:bg-[#084B62] dark:bg-[#38BDF8] dark:hover:bg-[#7DD3FC] px-5 text-sm font-bold text-white dark:text-[#04131E] disabled:opacity-60 transition-colors cursor-pointer"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          )}
          Evaluate mission risk (live data)
        </button>
      </div>

      {/* Explicit unvalidated prototype banner */}
      <div className="rounded-2xl border border-[#F5CBA7] dark:border-[#7C3A12] bg-[#FFF8F1] dark:bg-[#23140A] px-5 py-4 text-xs sm:text-sm text-[#7C2D12] dark:text-[#FED7AA] flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#9A3412] dark:text-[#FDBA74]" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong className="font-bold text-[#9A3412] dark:text-[#FDBA74]">
            Unvalidated research prototype · No offshore safety clearance issued.
          </strong>{' '}
          All outputs require review by qualified maritime experts and cross-checking against
          official IMD / INCOIS bulletins and local harbour authorities.
        </p>
      </div>

      {/* Collapsible Vessel Digital Profile */}
      <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
        <button
          type="button"
          aria-expanded={profileOpen}
          onClick={() => setProfileOpen((v) => !v)}
          className="flex min-h-[60px] w-full items-center justify-between gap-4 px-6 py-4 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <Ship className="h-5 w-5 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Vessel Digital Profile
              </span>
              <span className="block text-xs text-[#526A7E] dark:text-[#8CA8C0] truncate">
                {vesselProfile.name.trim() || VESSEL_CATEGORY_LABELS[vesselProfile.category]}
                {vesselProfile.lengthM !== null ? ` · ${vesselProfile.lengthM} m` : ''}
                {hasLimits ? ' · Operational limits entered' : ' · No operational limits entered yet'}
              </span>
            </span>
          </span>
          <ChevronDown
            className={`h-5 w-5 shrink-0 text-[#526A7E] dark:text-[#8CA8C0] transition-transform ${
              profileOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {profileOpen && (
          <div className="border-t border-[#E3EAF0] dark:border-[#162F44] p-6 space-y-6">
            {/* Identity & Dimensions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="vp-name"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Vessel name
                </label>
                <input
                  id="vp-name"
                  type="text"
                  maxLength={80}
                  value={vesselProfile.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="e.g. Matsya Kiran"
                  className="min-h-[46px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="vp-category"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Vessel type
                </label>
                <select
                  id="vp-category"
                  value={vesselProfile.category}
                  onChange={(e) => updateField('category', e.target.value as VesselCategory)}
                  className="min-h-[46px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                >
                  {VESSEL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {VESSEL_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              {[
                { id: 'vp-length', label: 'Length (m)', key: 'lengthM' as const, step: '0.1' },
                { id: 'vp-beam', label: 'Beam (m)', key: 'beamM' as const, step: '0.1' },
                { id: 'vp-draft', label: 'Draft (m)', key: 'draftM' as const, step: '0.1' },
                { id: 'vp-engine', label: 'Engine (HP)', key: 'engineCapacityHp' as const, step: '1' },
                { id: 'vp-crew', label: 'Crew size', key: 'crewSize' as const, step: '1' },
                { id: 'vp-fuel', label: 'Fuel capacity (L)', key: 'fuelCapacityL' as const, step: '1' },
              ].map((field) => (
                <div key={field.id}>
                  <label
                    htmlFor={field.id}
                    className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                  >
                    {field.label}
                  </label>
                  <input
                    id={field.id}
                    type="number"
                    min="0"
                    step={field.step}
                    value={vesselProfile[field.key] ?? ''}
                    onChange={(e) => updateField(field.key, parseNullableNumber(e.target.value))}
                    placeholder="—"
                    className="min-h-[46px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]"
                  />
                </div>
              ))}
            </div>

            {/* Equipment checkboxes */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-[#E3EAF0] dark:border-[#162F44]">
              {[
                {
                  title: 'Communication equipment',
                  group: 'communicationEquipment' as const,
                  items: COMM_EQUIPMENT,
                },
                {
                  title: 'Navigation equipment',
                  group: 'navigationEquipment' as const,
                  items: NAV_EQUIPMENT,
                },
                {
                  title: 'Safety equipment',
                  group: 'safetyEquipment' as const,
                  items: SAFETY_EQUIPMENT,
                },
              ].map((section) => (
                <fieldset key={section.group} className="space-y-2">
                  <legend className="text-xs font-bold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5">
                    {section.title}
                  </legend>
                  {section.items.map((key) => {
                    const checked = vesselProfile[section.group].includes(key);
                    return (
                      <label
                        key={key}
                        className="flex min-h-[36px] items-center gap-2.5 text-xs sm:text-sm text-[#3A5166] dark:text-[#B5CBDD] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEquipment(section.group, key)}
                          className="h-4 w-4 accent-[#0A5E7A] dark:accent-[#38BDF8] rounded"
                        />
                        <span>{EQUIPMENT_LABELS[key]}</span>
                      </label>
                    );
                  })}
                </fieldset>
              ))}
            </div>

            {/* Documented operational limits + required citation */}
            <div className="pt-4 border-t border-[#E3EAF0] dark:border-[#162F44] space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                  Documented operational limits (optional — leave blank if unknown)
                </h3>
                <p className="mt-0.5 text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                  Enter only limits documented by your vessel builder manual, MMD/IRS certificate,
                  or owner operating sheet. Uncited limits trigger an expert-review flag.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  { id: 'lim-wind', label: 'Max wind speed (kn)', key: 'maxWindSpeedKn' as const, step: '0.5' },
                  { id: 'lim-wave', label: 'Max wave height (m)', key: 'maxWaveHeightM' as const, step: '0.1' },
                  { id: 'lim-period', label: 'Min wave period (s)', key: 'minWavePeriodS' as const, step: '0.5' },
                  { id: 'lim-current', label: 'Max current speed (km/h)', key: 'maxCurrentSpeedKmh' as const, step: '0.1' },
                  { id: 'lim-dur', label: 'Max duration (hours)', key: 'maxDurationHours' as const, step: '0.5' },
                  { id: 'lim-dist', label: 'Max distance offshore (nm)', key: 'maxDistanceOffshoreNm' as const, step: '1' },
                ].map((lim) => (
                  <div key={lim.id}>
                    <label
                      htmlFor={lim.id}
                      className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                    >
                      {lim.label}
                    </label>
                    <input
                      id={lim.id}
                      type="number"
                      min="0"
                      step={lim.step}
                      value={vesselProfile.documentedLimits[lim.key] ?? ''}
                      onChange={(e) => updateLimit(lim.key, parseNullableNumber(e.target.value))}
                      placeholder="Not entered"
                      className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label
                  htmlFor="lim-citation"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Source citation for documented limits (required for exceedance checks)
                </label>
                <input
                  id="lim-citation"
                  type="text"
                  maxLength={200}
                  value={vesselProfile.documentedLimits.limitSourceCitation}
                  onChange={(e) => updateLimit('limitSourceCitation', e.target.value)}
                  placeholder="e.g. Builder stability booklet p.14 / MMD inspection certificate #..."
                  className="min-h-[46px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                />
              </div>
              <p className="text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
                Saved locally in your browser and automatically shared with the AI Assistant when
                you ask mission-planning questions.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Collapsible What-if Scenario Comparison */}
      <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] overflow-hidden">
        <button
          type="button"
          aria-expanded={whatIfOpen}
          onClick={() => setWhatIfOpen((v) => !v)}
          className="flex min-h-[56px] w-full items-center justify-between gap-4 px-6 py-3.5 text-left hover:bg-[#F4F8FB] dark:hover:bg-[#0F263A] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3">
            <GitCompare className="h-5 w-5 shrink-0 text-[#0A5E7A] dark:text-[#38BDF8]" aria-hidden="true" />
            <span>
              <span className="block font-display text-base font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                What-if scenario comparison
              </span>
              <span className="block text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                Compare your baseline mission against another departure time, harbour, or limit
              </span>
            </span>
          </span>
          <ChevronDown
            className={`h-5 w-5 shrink-0 text-[#526A7E] dark:text-[#8CA8C0] transition-transform ${
              whatIfOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {whatIfOpen && (
          <div className="border-t border-[#E3EAF0] dark:border-[#162F44] p-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold text-[#526A7E] dark:text-[#8CA8C0]">
                Quick time shift (IST):
              </span>
              {[6, 12, 24].map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  onClick={() => applyTimeShift(hrs)}
                  className="min-h-[38px] rounded-lg border border-[#CBD8E3] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-xs font-semibold text-[#0A5E7A] dark:text-[#38BDF8] hover:border-[#0A5E7A] dark:hover:border-[#38BDF8] cursor-pointer"
                >
                  +{hrs}h
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="wi-label"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Scenario label
                </label>
                <input
                  id="wi-label"
                  type="text"
                  maxLength={80}
                  value={scenarioLabel}
                  onChange={(e) => setScenarioLabel(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3.5 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                />
              </div>

              <div>
                <label
                  htmlFor="wi-dep-time"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Alternate departure (IST)
                </label>
                <input
                  id="wi-dep-time"
                  type="datetime-local"
                  value={scenarioDepartureLocal}
                  onChange={(e) => setScenarioDepartureLocal(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                />
              </div>

              <div>
                <label
                  htmlFor="wi-ret-time"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Alternate return (IST)
                </label>
                <input
                  id="wi-ret-time"
                  type="datetime-local"
                  value={scenarioReturnLocal}
                  onChange={(e) => setScenarioReturnLocal(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                />
              </div>

              <div>
                <label
                  htmlFor="wi-dep-harbour"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Alternate departure harbour
                </label>
                <select
                  id="wi-dep-harbour"
                  value={scenarioDepartureHarbourId}
                  onChange={(e) => setScenarioDepartureHarbourId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                >
                  <option value="">Keep baseline ({missionContext.departure.label})</option>
                  {INDIAN_HARBOURS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.state})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="wi-dest-harbour"
                  className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                >
                  Alternate destination
                </label>
                <select
                  id="wi-dest-harbour"
                  value={scenarioDestinationHarbourId}
                  onChange={(e) => setScenarioDestinationHarbourId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm text-[#0B1F33] dark:text-[#ECF3F8]"
                >
                  <option value="">
                    Keep baseline ({missionContext.destination?.label ?? 'None'})
                  </option>
                  <option value="__none__">No destination harbour</option>
                  {INDIAN_HARBOURS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.state})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="wi-wave"
                    className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                  >
                    Wave limit (m)
                  </label>
                  <input
                    id="wi-wave"
                    type="number"
                    min="0"
                    step="0.1"
                    value={scenarioMaxWave}
                    onChange={(e) => setScenarioMaxWave(e.target.value)}
                    placeholder="Keep"
                    className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="wi-wind"
                    className="block text-xs font-semibold text-[#0B1F33] dark:text-[#ECF3F8] mb-1.5"
                  >
                    Wind limit (kn)
                  </label>
                  <input
                    id="wi-wind"
                    type="number"
                    min="0"
                    step="0.5"
                    value={scenarioMaxWind}
                    onChange={(e) => setScenarioMaxWind(e.target.value)}
                    placeholder="Keep"
                    className="min-h-[44px] w-full rounded-xl border border-[#B8C9D7] dark:border-[#24445E] bg-[#F8FAFC] dark:bg-[#081927] px-3 text-sm font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void runAssessment(true)}
                disabled={loading}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#0A5E7A] dark:border-[#38BDF8] bg-white dark:bg-[#081927] px-5 text-sm font-bold text-[#0A5E7A] dark:text-[#38BDF8] hover:bg-[#EDF3F7] dark:hover:bg-[#122C42] disabled:opacity-60 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <GitCompare className="h-4 w-4" aria-hidden="true" />
                )}
                Compare baseline vs scenario
              </button>
              <span className="text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                Current mission departure:{' '}
                {toDatetimeLocalValue(missionContext.departureTimeIso) || 'not set'}
              </span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F3B8B8] dark:border-[#6B2626] bg-[#FEF2F2] dark:bg-[#2A1014] px-5 py-3.5 text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      {/* Scenario Comparison Output */}
      {comparison && (
        <div className="rounded-2xl border border-[#CBD8E3] dark:border-[#24445E] bg-white dark:bg-[#0B1E2E] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Scenario comparison: {comparison.baselineLabel} vs {comparison.scenarioLabel}
            </h3>
            <span className="font-mono text-xs text-[#0A5E7A] dark:text-[#38BDF8]">
              {comparison.baselineStatus.replace(/_/g, ' ').toUpperCase()} →{' '}
              {comparison.scenarioStatus.replace(/_/g, ' ').toUpperCase()}
            </span>
          </div>
          <p className="text-sm text-[#3A5166] dark:text-[#B5CBDD]">{comparison.summary}</p>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs sm:text-sm">
              <thead className="border-b border-[#E3EAF0] dark:border-[#162F44] text-xs font-semibold text-[#526A7E] dark:text-[#8CA8C0]">
                <tr>
                  <th className="py-2 pr-4">Variable</th>
                  <th className="py-2 px-3 text-right">Baseline</th>
                  <th className="py-2 px-3 text-right">Scenario</th>
                  <th className="py-2 pl-3 text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E9EFF4] dark:divide-[#162F44] font-mono tabular-nums">
                {comparison.environmentalDeltas.map((row) => (
                  <tr key={row.label}>
                    <td className="py-2 pr-4 font-sans text-[#0B1F33] dark:text-[#ECF3F8]">
                      {row.label} ({row.unit})
                    </td>
                    <td className="py-2 px-3 text-right text-[#425B70] dark:text-[#A9C0D4]">
                      {row.baselineValue !== null ? row.baselineValue : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#0B1F33] dark:text-[#ECF3F8]">
                      {row.scenarioValue !== null ? row.scenarioValue : '—'}
                    </td>
                    <td className="py-2 pl-3 text-right text-[#0A5E7A] dark:text-[#38BDF8]">
                      {row.delta !== null ? (row.delta > 0 ? `+${row.delta}` : row.delta) : '—'}
                    </td>
                  </tr>
                ))}
                {comparison.durationDeltaHours !== null && (
                  <tr>
                    <td className="py-2 pr-4 font-sans text-[#0B1F33] dark:text-[#ECF3F8]">
                      Planned duration (h)
                    </td>
                    <td className="py-2 px-3 text-right text-[#425B70] dark:text-[#A9C0D4]">
                      {assessment?.digitalTwin?.missionSummary.plannedDurationHours ?? '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#0B1F33] dark:text-[#ECF3F8]">
                      {scenarioAssessment?.digitalTwin?.missionSummary.plannedDurationHours ?? '—'}
                    </td>
                    <td className="py-2 pl-3 text-right text-[#0A5E7A] dark:text-[#38BDF8]">
                      {comparison.durationDeltaHours > 0
                        ? `+${comparison.durationDeltaHours}`
                        : comparison.durationDeltaHours}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {(comparison.addedHazards.length > 0 || comparison.resolvedHazards.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {comparison.addedHazards.length > 0 && (
                <div>
                  <p className="font-bold text-[#9A3412] dark:text-[#FDBA74]">Added hazards</p>
                  <ul className="mt-1 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#B5CBDD]">
                    {comparison.addedHazards.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}
              {comparison.resolvedHazards.length > 0 && (
                <div>
                  <p className="font-bold text-[#0E7490] dark:text-[#38BDF8]">Resolved hazards</p>
                  <ul className="mt-1 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#B5CBDD]">
                    {comparison.resolvedHazards.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <p className="text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">{comparison.disclaimer}</p>
        </div>
      )}

      {/* Explainable Risk Assessment Output */}
      {assessment && statusMeta && (
        <div className="rounded-2xl border border-[#D8E2EA] dark:border-[#1A3449] bg-white dark:bg-[#0B1E2E] p-6 space-y-6">
          <div
            className={`rounded-xl border ${statusMeta.border} ${statusMeta.bg} p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3`}
          >
            <div>
              <p className={`font-mono text-xs font-bold tracking-wide ${statusMeta.text}`}>
                {statusMeta.label}
              </p>
              <p className="mt-1 text-sm font-medium text-[#0B1F33] dark:text-[#ECF3F8]">
                {assessment.statusSummary}
              </p>
            </div>
            <div className="text-[11px] font-mono text-[#526A7E] dark:text-[#8CA8C0] shrink-0 sm:text-right tabular-nums">
              <p>IST: {assessment.evaluatedAtIst}</p>
              <p>Safety clearance: NOT ISSUED</p>
            </div>
          </div>

          {/* Mission Digital Twin Snapshot */}
          {assessment.digitalTwin && (
            <div className="rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] p-4 space-y-3">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0A5E7A] dark:text-[#38BDF8]">
                <Compass className="h-4 w-4" aria-hidden="true" />
                Preliminary Mission Digital Twin
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">Vessel</p>
                  <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {assessment.digitalTwin.vesselSummary.name}
                  </p>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">
                    {VESSEL_CATEGORY_LABELS[assessment.digitalTwin.vesselSummary.category]}
                    {assessment.digitalTwin.vesselSummary.lengthM !== null
                      ? ` · ${assessment.digitalTwin.vesselSummary.lengthM} m`
                      : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">Route geometry (straight-line)</p>
                  <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {assessment.digitalTwin.missionSummary.departureLabel}
                    {assessment.digitalTwin.missionSummary.destinationLabel
                      ? ` → ${assessment.digitalTwin.missionSummary.destinationLabel}`
                      : ''}
                  </p>
                  <p className="font-mono tabular-nums text-[#526A7E] dark:text-[#8CA8C0]">
                    {assessment.digitalTwin.missionSummary.straightLineDistanceNm !== null
                      ? `${assessment.digitalTwin.missionSummary.straightLineDistanceNm} nm (${assessment.digitalTwin.missionSummary.straightLineDistanceKm} km) · ${assessment.digitalTwin.missionSummary.bearingDeg}°`
                      : 'No destination specified'}
                  </p>
                </div>
                <div>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">Mission window (IST)</p>
                  <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {assessment.digitalTwin.missionSummary.plannedDurationHours !== null
                      ? `${assessment.digitalTwin.missionSummary.plannedDurationHours} h planned`
                      : 'Duration not set'}
                  </p>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">
                    {assessment.digitalTwin.missionSummary.departureTimeIst ?? 'Departure unset'}
                  </p>
                </div>
                <div>
                  <p className="text-[#526A7E] dark:text-[#8CA8C0]">Evidence mode</p>
                  <p className="font-semibold text-[#0B1F33] dark:text-[#ECF3F8]">
                    {assessment.digitalTwin.environmentSnapshot.corroborationMode.replace(/_/g, ' ')}
                  </p>
                  <p className="font-mono tabular-nums text-[#526A7E] dark:text-[#8CA8C0]">
                    {assessment.digitalTwin.environmentSnapshot.independentSourceCount} independent source
                    {assessment.digitalTwin.environmentSnapshot.independentSourceCount === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Identified Hazards */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
              Identified hazards &amp; disclosures ({assessment.hazards.length})
            </h3>
            {assessment.hazards.length === 0 ? (
              <p className="text-xs text-[#526A7E] dark:text-[#8CA8C0]">
                No hazards recorded from available data. Missing live feeds remain listed below.
              </p>
            ) : (
              <ul className="space-y-2">
                {assessment.hazards.map((h) => (
                  <li
                    key={h.id}
                    className="rounded-xl border border-[#E3EAF0] dark:border-[#162F44] bg-[#F8FAFC] dark:bg-[#081927] px-4 py-3 text-xs sm:text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">{h.title}</span>
                      <span className="font-mono text-[10px] uppercase text-[#9A3412] dark:text-[#FDBA74]">
                        {h.severity} · {h.category.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-[#3A5166] dark:text-[#B5CBDD]">{h.detail}</p>
                    <p className="mt-1 font-mono text-[10px] text-[#526A7E] dark:text-[#7E9AB3]">
                      Source: {h.source}
                      {h.displayTimeIst ? ` · IST: ${h.displayTimeIst}` : ''}
                      {h.citation ? ` · Citation: ${h.citation}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Supporting Observations */}
          {assessment.supportingObservations.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Supporting observations (sources &amp; timestamps)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="border-b border-[#E3EAF0] dark:border-[#162F44] text-[#526A7E] dark:text-[#8CA8C0]">
                    <tr>
                      <th className="py-2 pr-3">Variable</th>
                      <th className="py-2 px-3 text-right">Value</th>
                      <th className="py-2 px-3">Source</th>
                      <th className="py-2 pl-3">Valid / Obs Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9EFF4] dark:divide-[#162F44]">
                    {assessment.supportingObservations.map((obs, i) => (
                      <tr key={`${obs.variable}-${i}`}>
                        <td className="py-2 pr-3 font-medium text-[#0B1F33] dark:text-[#ECF3F8]">
                          {obs.label}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0B1F33] dark:text-[#ECF3F8]">
                          {obs.value} {obs.unit}
                        </td>
                        <td className="py-2 px-3 text-[#425B70] dark:text-[#A9C0D4]">{obs.source}</td>
                        <td className="py-2 pl-3 font-mono tabular-nums text-[#526A7E] dark:text-[#8CA8C0]">
                          {obs.displayTimeIst ?? obs.timestampUtc ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Missing & Conflicting Evidence */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div>
              <h3 className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Missing evidence ({assessment.missingEvidence.length})
              </h3>
              <ul className="mt-1.5 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#A9C0D4]">
                {assessment.missingEvidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="font-bold text-[#0B1F33] dark:text-[#ECF3F8]">
                Recommended precautions
              </h3>
              <ul className="mt-1.5 list-disc pl-4 space-y-1 text-[#425B70] dark:text-[#A9C0D4]">
                {assessment.recommendedPrecautions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {assessment.conflictingEvidence.length > 0 && (
            <div className="rounded-xl border border-[#F5CBA7] dark:border-[#7C3A12] bg-[#FFF8F1] dark:bg-[#23140A] p-3.5 text-xs text-[#7C2D12] dark:text-[#FED7AA]">
              <p className="font-bold text-[#9A3412] dark:text-[#FDBA74]">Conflicting evidence</p>
              <ul className="mt-1 list-disc pl-4 space-y-1">
                {assessment.conflictingEvidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-3 border-t border-[#E3EAF0] dark:border-[#162F44] grid grid-cols-1 md:grid-cols-2 gap-4 text-[11px] text-[#526A7E] dark:text-[#7E9AB3]">
            <div>
              <p className="font-bold text-[#425B70] dark:text-[#A9C0D4]">Limitations</p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {assessment.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-bold text-[#425B70] dark:text-[#A9C0D4]">
                Expert validation requirements before operational use
              </p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {assessment.validationRequirements.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
