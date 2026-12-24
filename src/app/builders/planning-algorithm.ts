import type { UiText } from '../utils/ui-text';
import type { EditTaskPanelComponent } from '../features/planner/panels/edit-task-panel/edit-task-panel.component';
import type { BuilderBasicFieldInput } from '../models/task-payload.model';
import type { OverallQualityRow } from '../components/modals/overall-quality-target-dialog/overall-quality-target-dialog.component';
import type { OverallStrengthRow } from '../components/modals/overall-strength-target-dialog/overall-strength-target-dialog.component';
import type { OverallThroughputRow } from '../components/modals/overall-throughput-target-dialog/overall-throughput-target-dialog.component';

export type PlanningSettings = ReturnType<EditTaskPanelComponent['getPlanningPayloadSnapshot']>;
type Metric = PlanningSettings['wholeObjectives']['coverage'];

function compliance(op: string) {
  return op === '<=' ? 'lessThan' : 'moreThan';
}

function throughput(target: Metric, share: 'areaRatio' | 'countRatio') {
  const rows = target.rows as OverallThroughputRow[] | undefined;
  const ratio = rows?.length
    ? rows.map((row) => ({
        [share]: Number(row.areaPct) / 100,
        compliance: compliance(row.op),
        [row.ulDl === 'UL' ? 'ULValue' : 'DLValue']: Number(row.mbps),
      }))
    : [{ [share]: target.ratio, compliance: 'moreThan', ULValue: target.ulMbps, DLValue: target.dlMbps }];
  return { activate: true, ratio };
}

function signalMetric(target: Metric) {
  const rows = target.rows as (OverallQualityRow | OverallStrengthRow)[] | undefined;
  const ratio = rows?.length
    ? rows.map((row) => ({
        areaRatio: Number(row.areaPct) / 100,
        compliance: compliance(row.op),
        value: Number('strengthDbm' in row ? row.strengthDbm : row.qualityDb),
      }))
    : [{ areaRatio: target.ratio, compliance: 'moreThan', value: target.threshold }];
  return { activate: true, ratio };
}

function evaluation(settings: PlanningSettings, field: BuilderBasicFieldInput) {
  if (settings.selectedPlanningMode === 'whole') {
    const { coverage, throughput: speed, sinr, rsrp } = settings.wholeObjectives;
    return {
      field: {
        ...(coverage.enabled && { coverage: { activate: true, ratio: coverage.ratio } }),
        ...(sinr.enabled && { sinr: signalMetric(sinr) }),
        ...(rsrp.enabled && { rsrp: signalMetric(rsrp) }),
        ...(speed.enabled && { throughput: throughput(speed, 'areaRatio') }),
      },
    };
  }
  if (settings.selectedPlanningMode === 'ue') {
    const { coverage, throughput: speed, delay } = settings.ueObjectives;
    return {
      ue: {
        ...(coverage.enabled && { coverage: { activate: true, ratio: coverage.ratio } }),
        ...(speed.enabled && { throughput: throughput(speed, 'countRatio') }),
        ...(delay.enabled && {
          latency: { activate: true, ratio: delay.ratio, expectedDelay: delay.threshold },
        }),
      },
    };
  }
  if (settings.selectedPlanningMode === 'area') {
    const types = {
      coverage: 'coverage',
      quality: 'signalQuality',
      strength: 'signalStrength',
      throughput: 'dlThroughput',
      ulThroughput: 'ulThroughput',
    };
    const subfield = Object.entries(settings.observeAreaPlans).flatMap(([key, goals]) => {
      const observe = field.observe.find((row) => row.id === key);
      const mesh = observe?.meshId ?? observe?.ownerMeshId;
      const region = field.subfields?.find(
        (row) => row.id === key || (mesh != null && row.sceneObjectId === String(mesh)),
      );
      if (!region || !goals.length) return [];
      return [
        {
          id: region.subfieldID,
          func: goals.map(({ goal, op, value }) => ({
            type: types[goal],
            areaRatio: goal === 'coverage' ? value / 100 : 1,
            compliance: compliance(goal === 'coverage' ? '>=' : op),
            ...(goal !== 'coverage' && { value }),
          })),
        },
      ];
    });
    return { subfield };
  }
  return {};
}

export function buildPlanningAlgorithm(settings: PlanningSettings, field: BuilderBasicFieldInput) {
  const radio = settings.tddConfig;
  const fdd = settings.fddConfig;
  const isTdd = settings.duplexMode === 'TDD';
  const dlShare = radio.ulDlRatio === 'D:U=6:4' ? 60 : 70;
  const uplink = isTdd ? radio.uplink : fdd;
  const band = (direction: 'dl' | 'ul') => ({
    frequency: Number(
      direction === 'ul' ? uplink?.ulCenterFreqMHz ?? radio.centerFreqMHz : isTdd ? radio.centerFreqMHz : fdd.dlCenterFreqMHz,
    ),
    bandwidth: Number(
      direction === 'ul' ? uplink?.ulBandwidthMHz ?? radio.bandwidthMHz : isTdd ? radio.bandwidthMHz : fdd.dlBandwidthMHz,
    ),
    scs: Number(direction === 'ul' ? uplink?.ulScsKHz ?? radio.scsKHz : isTdd ? radio.scsKHz : fdd.dlScsKHz),
    mcsTable: radio[direction === 'dl' ? 'dlMcsTable' : 'ulMcsTable'],
    mimo: Number(radio[direction === 'dl' ? 'dlLayers' : 'ulLayers']),
    ...(isTdd && { frameRatio: direction === 'dl' ? dlShare : 100 - dlShare }),
  });
  return {
    enabled: {
      das: radio.bsTypeDistributed,
      bsCountOptimization: settings.txCountMode === 'auto',
      risCountOptimization: settings.risCountMode === 'auto',
    },
    bs: {
      plannedCount: settings.txCountMode === 'manual' ? Number(settings.txCountManual) : 0,
      setting: {
        maxConnections: Number(settings.maxUePerTx),
        ...buildPlanningPowerSetting(radio),
        txGain: Number(radio.txGain),
        energy: Number(radio.avgPowerW),
        cost: Number(radio.bsCost),
        noiseFigure: Number(radio.noiseFigure),
        duplex: {
          isTdd,
          isFdd: !isTdd,
          [isTdd ? 'tddParam' : 'fddParam']: { dl: band('dl'), ul: band('ul') },
        },
      },
    },
    ris: { plannedCount: settings.risCountMode === 'manual' ? Number(settings.risCountManual) : 0 },
    evaluationFunc: evaluation(settings, field),
    optInfo: {},
  };
}

/** Keep API errors intact. Interpolate counts only after translating the validation key. */
export function planningMessage(message: string, localize: UiText): string {
  const match = /^規劃(基站|反射面板)數量必須介於 0 與已放置的候選位置數量 (\d+) 之間$/.exec(message);
  if (!match) return localize(message);
  const key = match[1] === '基站' ? '規劃基站數量必須介於 0 與已放置的候選位置數量 {{count}} 之間'
    : '規劃反射面板數量必須介於 0 與已放置的候選位置數量 {{count}} 之間';
  return localize(key, {count: match[2]});
}

export function validatePlanning(
  settings: PlanningSettings,
  field: BuilderBasicFieldInput,
  algorithm?: ReturnType<typeof buildPlanningAlgorithm>,
) {
  if (field.networkType !== '5G') throw new Error('規劃僅支援 5G 場域');
  if (!algorithm) throw new Error('規劃前請先設定規劃目標與基站參數');
  if (!field.existingBs.length && !field.candidateBs.length)
    throw new Error('規劃前請先放置 5G 基站或候選基站位置');
  if (![1, 0.8, 0.75, 0.4].includes(Number(settings.tddConfig.spreadFactor)))
    throw new Error('規劃終端速率係數必須是 1、0.8、0.75 或 0.4');
  const { evaluationFunc, bs, ris } = algorithm;
  if (evaluationFunc.ue && !field.ue.length) throw new Error('規劃終端目標前，請先放置至少 1 個行動終端');
  if (evaluationFunc.subfield) {
    if (
      !evaluationFunc.subfield.length ||
      evaluationFunc.subfield.length !==
        Object.values(settings.observeAreaPlans).filter((goals) => goals.length).length
    ) {
      throw new Error('規劃觀測區前，請先放置觀測區並設定該區的目標');
    }
    if (
      evaluationFunc.subfield.some((area) => area.func.filter((goal) => goal.type === 'coverage').length > 1)
    ) {
      throw new Error('規劃時每個觀測區只能設定一項訊號覆蓋目標');
    }
  } else if (!Object.keys(evaluationFunc.field ?? evaluationFunc.ue ?? {}).length) {
    throw new Error('規劃前請至少啟用一項所選範圍的目標');
  }
  for (const [count, pool, label] of [
    [bs.plannedCount, field.candidateBs.length, '基站'],
    [ris.plannedCount, field.candidateRis.length, '反射面板'],
  ] as const) {
    if (!Number.isInteger(count) || count < 0 || count > pool)
      throw new Error('規劃' + label + '數量必須介於 0 與已放置的候選位置數量 ' + pool + ' 之間');
  }
  if (field.candidateBs.length && !(Number(settings.tddConfig.antenna) > 0))
    throw new Error('規劃候選基站前，請在基站參數中選擇天線型號');
  if (!Number.isInteger(bs.setting.maxConnections) || bs.setting.maxConnections < 1)
    throw new Error('規劃基站的最大連線數必須至少為 1');
  const powerError = planningPowerRangeError(bs.setting);
  if (powerError) throw new Error(powerError);
}

interface PlanningPowerSetting {
  powerUnit: 'dbm' | 'watt';
  txPowerRange?: [number, number];
}

export function buildPlanningPowerSetting(
  radio: Pick<PlanningSettings['tddConfig'], 'txPowerMin' | 'txPowerMax' | 'txPowerUnit'>,
): PlanningPowerSetting {
  const powerUnit = radio.txPowerUnit === 'mW' ? 'watt' : 'dbm';
  const readNumber = (value: unknown) => {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') return Number(value);
    return NaN;
  };
  const min = readNumber(radio.txPowerMin);
  const max = readNumber(radio.txPowerMax);
  // A draft can omit the range. A cleared number input must not become 0 dBm.
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { powerUnit };
  return { txPowerRange: powerUnit === 'watt' ? [min / 1000, max / 1000] : [min, max], powerUnit };
}

export function planningPowerRangeError({ txPowerRange, powerUnit }: PlanningPowerSetting): string | null {
  if (!txPowerRange || txPowerRange.length !== 2 || !txPowerRange.every(Number.isFinite))
    return '規劃前請在傳輸功率的下限和上限都填入數字。';
  const [min, max] = txPowerRange;
  if (min > max) return '規劃時，傳輸功率下限必須小於或等於上限。';
  if (powerUnit === 'watt' && min <= 0) return '規劃時若使用 mW，傳輸功率的上下限都必須大於 0。';
  if (min === max) return null;

  const toDbm = (power: number) => (powerUnit === 'watt' ? 10 * Math.log10(power * 1000) : power);
  if (Math.ceil(toDbm(min)) > Math.floor(toDbm(max)))
    return '規劃時，功率範圍須包含至少一個整數 dBm。若要固定功率，請將上下限填成相同數值。';
  return null;
}
