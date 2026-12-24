import type { FieldDomainState } from '../models/field-domain.model';
import {
  defaultFddConfig,
  defaultTddConfig,
  defaultUeObjectives,
  defaultWholeObjectives,
  type ObjectiveTargetState,
} from '../models/planning-settings';
import type { buildPlanningAlgorithm, PlanningSettings } from './planning-algorithm';

type Algorithm = ReturnType<typeof buildPlanningAlgorithm>;
type SavedLimit = {
  areaRatio?: number;
  countRatio?: number;
  compliance?: string;
  value?: number;
  ULValue?: number;
  DLValue?: number;
};
type SavedMetric = { activate?: boolean; ratio?: number | SavedLimit[]; expectedDelay?: number };
type AreaPlans = PlanningSettings['observeAreaPlans'];
type Scene = Pick<FieldDomainState, 'observes' | 'subfields' | 'candidateBs' | 'candidateRis'>;

interface SavedInput {
  algorithm?: Partial<Algorithm>;
  field?: { ueScalingFactor?: number };
  bsList?: { candidateBs?: { antenna?: { modelId?: number; id?: number[] } } };
}

function restoreMetric(
  target: ObjectiveTargetState,
  metric?: SavedMetric,
  kind?: 'sinr' | 'rsrp' | 'throughput',
) {
  target.enabled = metric?.activate === true;
  if (!target.enabled || !metric) return;
  if (metric.expectedDelay != null) target.threshold = metric.expectedDelay;
  if (!Array.isArray(metric.ratio)) {
    target.ratio = metric.ratio ?? target.ratio;
    return;
  }
  const limits = metric.ratio;
  const first = limits[0];
  if (!first) return;
  target.ratio = first.areaRatio ?? first.countRatio ?? target.ratio;
  const share = (row: SavedLimit) => ({
    areaPct: Number(((row.areaRatio ?? row.countRatio ?? target.ratio) * 100).toFixed(10)),
    op: row.compliance === 'lessThan' ? '<=' : '>=',
  });
  if (kind === 'throughput') {
    target.ulMbps = limits.find((row) => row.ULValue != null)?.ULValue ?? target.ulMbps;
    target.dlMbps = limits.find((row) => row.DLValue != null)?.DLValue ?? target.dlMbps;
    // The default UL and DL pair is serialized as a single limit.
    if (
      limits.length === 1 &&
      first.ULValue != null &&
      first.DLValue != null &&
      first.compliance !== 'lessThan'
    )
      return;
    target.rows = limits.flatMap((row) =>
      (['UL', 'DL'] as const).flatMap((ulDl) => {
        const mbps = row[`${ulDl}Value`];
        return mbps == null ? [] : [{ ...share(row), ulDl, mbps }];
      }),
    );
  } else if (kind) {
    target.threshold = first.value ?? target.threshold;
    target.rows = limits.map((row) => ({
      ...share(row),
      [kind === 'sinr' ? 'qualityDb' : 'strengthDbm']: row.value,
    }));
  }
}

function restoreAreas(saved: Algorithm['evaluationFunc']['subfield'], scene: Scene) {
  const plans: AreaPlans = {};
  const types = new Map<string, AreaPlans[string][number]['goal']>([
    ['coverage', 'coverage'],
    ['signalQuality', 'quality'],
    ['signalStrength', 'strength'],
    ['dlThroughput', 'throughput'],
    ['ulThroughput', 'ulThroughput'],
    ['throughput', 'throughput'],
  ]);
  for (const entry of saved ?? []) {
    const region = scene.subfields?.find((row) => row.subfieldID === Number(entry.id));
    if (!region) continue;
    const observe = scene.observes?.find(
      (row) =>
        row.id === region.id ||
        (region.sceneObjectId != null && String(row.meshId ?? row.ownerMeshId) === region.sceneObjectId),
    );
    if (!observe || !Array.isArray(entry.func)) continue;
    plans[observe.id] = entry.func.flatMap((item) => {
      const goal = types.get(item.type);
      const value = goal === 'coverage' ? Number((item.areaRatio * 100).toFixed(10)) : item.value;
      return !goal || value == null || !Number.isFinite(value)
        ? []
        : [{ goal, op: goal !== 'coverage' && item.compliance === 'lessThan' ? '<=' : '>=', value }];
    });
  }
  return plans;
}

function restoreRadio(input: SavedInput, algorithm: Partial<Algorithm>) {
  const tdd = defaultTddConfig();
  const fdd = defaultFddConfig();
  const station = algorithm.bs?.setting;
  const duplex = station?.duplex;
  const isFdd = duplex?.isFdd === true;
  const carrier = duplex?.[isFdd ? 'fddParam' : 'tddParam'];
  const antenna = input.bsList?.candidateBs?.antenna;
  const modelId = antenna?.modelId ?? antenna?.id?.[0];
  if (modelId != null) tdd.antenna = String(modelId);
  tdd.bsTypeDistributed = algorithm.enabled?.das ?? tdd.bsTypeDistributed;
  tdd.spreadFactor = input.field?.ueScalingFactor ?? tdd.spreadFactor;
  tdd.duplexMode = isFdd ? 'FDD' : 'TDD';
  tdd.noiseFigure = station?.noiseFigure ?? tdd.noiseFigure;
  tdd.txGain = station?.txGain ?? tdd.txGain;
  tdd.avgPowerW = station?.energy ?? tdd.avgPowerW;
  tdd.bsCost = station?.cost ?? tdd.bsCost;
  tdd.txPowerUnit = station?.powerUnit === 'watt' ? 'mW' : 'dBm';
  const scale = tdd.txPowerUnit === 'mW' ? 1000 : 1;
  if (station?.txPowerRange?.length === 2) {
    tdd.txPowerMin = station.txPowerRange[0] * scale;
    tdd.txPowerMax = station.txPowerRange[1] * scale;
  }
  if (carrier && typeof carrier === 'object') {
    const { dl, ul } = carrier;
    tdd.ulLayers = ul?.mimo ?? tdd.ulLayers;
    tdd.dlLayers = dl?.mimo ?? tdd.dlLayers;
    tdd.ulMcsTable = ul?.mcsTable ?? tdd.ulMcsTable;
    tdd.dlMcsTable = dl?.mcsTable ?? tdd.dlMcsTable;
    if (isFdd) {
      fdd.ulCenterFreqMHz = ul?.frequency ?? fdd.ulCenterFreqMHz;
      fdd.dlCenterFreqMHz = dl?.frequency ?? fdd.dlCenterFreqMHz;
      fdd.ulScsKHz = ul?.scs ?? fdd.ulScsKHz;
      fdd.dlScsKHz = dl?.scs ?? fdd.dlScsKHz;
      fdd.ulBandwidthMHz = ul?.bandwidth ?? fdd.ulBandwidthMHz;
      fdd.dlBandwidthMHz = dl?.bandwidth ?? fdd.dlBandwidthMHz;
    } else {
      tdd.centerFreqMHz = dl?.frequency ?? tdd.centerFreqMHz;
      tdd.scsKHz = dl?.scs ?? tdd.scsKHz;
      tdd.bandwidthMHz = dl?.bandwidth ?? tdd.bandwidthMHz;
      const uplink = {
        ulCenterFreqMHz: ul?.frequency ?? tdd.centerFreqMHz,
        ulScsKHz: ul?.scs ?? tdd.scsKHz,
        ulBandwidthMHz: ul?.bandwidth ?? tdd.bandwidthMHz,
      };
      if (uplink.ulCenterFreqMHz !== tdd.centerFreqMHz ||
          uplink.ulScsKHz !== tdd.scsKHz || uplink.ulBandwidthMHz !== tdd.bandwidthMHz) {
        tdd.uplink = uplink;
      }
      if (dl?.frameRatio === 60) tdd.ulDlRatio = 'D:U=6:4';
    }
  }
  return { duplexMode: tdd.duplexMode, tddConfig: tdd, fddConfig: fdd };
}

/** Rebuild editor state after the scene has assigned fresh observation row IDs. */
export function restorePlanningSettings(
  input: SavedInput | null | undefined,
  scene: Scene,
): PlanningSettings | null {
  if (!input) return null;
  const algorithm = input.algorithm ?? {};
  const { field, ue, subfield } = algorithm.evaluationFunc ?? {};
  const hasGoal = field || ue || (Array.isArray(subfield) && subfield.length > 0);
  // Simulation drafts also have algorithm.enabled and zero station counts.
  // Incomplete planning drafts can already contain placements before a goal is set.
  if (
    !hasGoal &&
    !scene.candidateBs?.some(row => row.pool !== 'ap') &&
    !scene.candidateRis?.length &&
    !algorithm.bs?.plannedCount &&
    !algorithm.ris?.plannedCount &&
    !algorithm.enabled?.bsCountOptimization &&
    !algorithm.enabled?.risCountOptimization
  ) return null;
  const wholeObjectives = defaultWholeObjectives();
  if (!hasGoal) wholeObjectives.coverage.enabled = false;
  const ueObjectives = defaultUeObjectives();
  if (field) {
    restoreMetric(wholeObjectives.coverage, field.coverage);
    restoreMetric(wholeObjectives.sinr, field.sinr, 'sinr');
    restoreMetric(wholeObjectives.rsrp, field.rsrp, 'rsrp');
    restoreMetric(wholeObjectives.throughput, field.throughput, 'throughput');
  }
  if (ue) {
    restoreMetric(ueObjectives.coverage, ue.coverage);
    restoreMetric(ueObjectives.throughput, ue.throughput, 'throughput');
    restoreMetric(ueObjectives.delay, ue.latency);
  }
  return {
    selectedPlanningMode: field || !hasGoal ? 'whole' : ue ? 'ue' : 'area',
    maxUePerTx: algorithm.bs?.setting?.maxConnections ?? 75,
    txCountMode: algorithm.enabled?.bsCountOptimization ? 'auto' : 'manual',
    txCountManual: algorithm.bs?.plannedCount ?? 0,
    risCountMode: algorithm.enabled?.risCountOptimization ? 'auto' : 'manual',
    risCountManual: algorithm.ris?.plannedCount ?? 0,
    wholeObjectives,
    ueObjectives,
    areaObjectives: defaultWholeObjectives(),
    observeAreaPlans: restoreAreas(subfield, scene),
    ...restoreRadio(input, algorithm),
  };
}
