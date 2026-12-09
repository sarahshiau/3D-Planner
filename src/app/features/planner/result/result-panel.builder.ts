import { resolveSubfieldStatRow } from './subfield-result.extractor';
import { sourceText, type UiText } from '../../../utils/ui-text';
import type { ObserveFieldRow, SubfieldRow } from '../../../models/field-domain.model';
import type { ResultCardVm, ResultGroupVm, ResultPanelVm, ResultStatus } from './result-panel.model';
import { asFiniteNumber } from './result-sidebar-cards';

import {
  areaActual,
  compare,
  fromSnapshotMetric,
  fromSubmittedMetric,
  matchStatus,
  ratio,
  record,
  rows,
  wholeActual,
  type AreaGoal,
  type Comparison,
  type Metric,
  type RecordValue,
  type Scope,
} from './planning-goal-metrics';

const metrics: ReadonlyArray<Metric> = ['coverage', 'sinr', 'rsrp', 'throughput', 'latency'];
const units: Record<Exclude<Metric, 'coverage'>, string> = {
  sinr: 'dB',
  rsrp: 'dBm',
  throughput: 'Mbps',
  latency: 'ms',
};
const labels: Record<Scope, Partial<Record<Metric, string>>> = {
  field: {
    coverage: '強化整體場域內訊號覆蓋量',
    sinr: '強化整體場域訊號品質',
    rsrp: '強化整體場域訊號強度',
    throughput: '強化整體場域訊號傳輸速率',
  },
  ue: {
    coverage: '強化行動終端有訊號覆蓋的比率',
    sinr: '強化行動終端訊號品質',
    throughput: '強化行動終端傳輸速率上限',
    latency: '強化行動終端延遲表現',
  },
};
const areaMetrics = {
  coverage: ['coverage', '訊號覆蓋', '覆蓋率'],
  quality: ['sinr', '訊號品質', '平均訊號品質'],
  strength: ['rsrp', '訊號強度', '平均訊號強度'],
  throughput: ['throughput', '傳輸速率', '平均傳輸速率'],
} as const;

function statusText(status: ResultStatus): string {
  return status === 'passed' ? '達標' : status === 'failed' ? '未達標' : '無法判定';
}

function display(value: number | null, unit: string): string {
  if (value === null) return '—';
  if (unit === '%') return Number((value * 100).toFixed(2)) + '%';
  return Number(value.toFixed(2)) + ' ' + unit;
}

function makeCard(
  key: string,
  order: number,
  subject: string,
  op: Comparison,
  unit: string,
  target: number | null,
  actual: number | null,
  suffix = '',
): ResultCardVm {
  const status = matchStatus(actual, target, op);
  const actualValueText = display(actual, unit);
  const messagePrefix = suffix ? subject : subject + ' =';
  return {
    id: key + '-' + order,
    order,
    status,
    statusText: statusText(status),
    templateType: suffix ? 'threshold-area-single' : 'coverage-single',
    targetText:
      subject + ' ' + (suffix ? '' : op + ' ') + display(target, unit) + (suffix ? ' ' + suffix : ''),
    resultText: messagePrefix + ' ' + actualValueText + (actual !== null && suffix ? ' ' + suffix : ''),
    messagePrefix,
    actualValueText,
    messageSuffix: actual === null ? '' : suffix,
    targetRaw: { value: target, unit, op },
    actualRaw: { value: actual, unit },
  };
}

function summarizeGroup(key: string, title: string, cards: ResultCardVm[]): ResultGroupVm {
  const status = cards.some((card) => card.status === 'failed')
    ? 'failed'
    : cards.every((card) => card.status === 'passed')
      ? 'passed'
      : 'unknown';
  return { key, title, status, cards };
}

function wholeGroups(
  scope: Scope,
  objectives: unknown,
  submitted: RecordValue,
  output: RecordValue,
  localize: UiText,
): ResultGroupVm[] {
  const groupSpec = labels[scope];
  return metrics.flatMap((metric) => {
    const title = groupSpec[metric];
    if (!title) return [];
    const goals =
      objectives == null
        ? fromSubmittedMetric(scope, metric, submitted[metric])
        : fromSnapshotMetric(scope, metric, record(objectives)[metric === 'latency' ? 'delay' : metric]);
    if (!goals.length) return [];
    const key = scope + '-' + metric;
    const directionIndexes = { UL: 0, DL: 0 };
    const cards = goals.map((goal, index) => {
      const filter = goal.threshold;
      const direction = filter?.direction;
      const actual = wholeActual(
        scope,
        goal,
        output,
        submitted,
        direction ? directionIndexes[direction]++ : index,
      );
      const subject = filter ? (scope === 'field' ? '場域內面積' : '終端數量') : '覆蓋率';
      const suffix =
        filter && metric !== 'coverage'
          ? [direction, filter.op, display(filter.value, units[metric])].filter(Boolean).join(' ')
          : '';
      return makeCard(key, index + 1, localize(subject), '>=', '%', goal.target, actual, suffix);
    });
    return [summarizeGroup(key, localize(title), cards)];
  });
}

function areaGroups(
  plans: unknown,
  output: RecordValue,
  observations: readonly ObserveFieldRow[],
  subfields: readonly SubfieldRow[],
  localize: UiText,
): ResultGroupVm[] {
  const evaluated = record(output['evaluationResult'])['subfield'];
  const statistics = output['subfieldStatisticsAnalysis'] ?? output['subfieldStatistics'];
  return Object.entries(record(plans)).flatMap(([id, entries]) => {
    const observe = observations.find((item) => item.id === id);
    const meshId = observe?.meshId ?? observe?.ownerMeshId;
    const subfield = subfields.find(
      (item) =>
        item.id === id ||
        (meshId != null && item.sceneObjectId != null && item.sceneObjectId === String(meshId)),
    );
    const candidates = [evaluated, statistics].filter(Array.isArray);
    const statRows = subfield
      ? candidates.map((list) => resolveSubfieldStatRow(list, subfield.subfieldID))
      : [];
    const name =
      subfield?.name || (observe ? localize('觀測區域{{id}}', { id: observe.seq }) : localize('觀測區域'));
    return rows(entries).flatMap((entry, index) => {
      const input = record(entry);
      const kind = input['goal'];
      if (kind !== 'coverage' && kind !== 'quality' && kind !== 'strength' && kind !== 'throughput')
        return [];
      const [metric, title, subject] = areaMetrics[kind];
      const configured = asFiniteNumber(input['value']);
      const target = metric === 'coverage' && configured !== null ? ratio(configured / 100) : configured;
      if (target === null) return [];
      const goal: AreaGoal = { metric, op: compare(input['op']), target };
      const actual = statRows.map((row) => areaActual(goal, row)).find((value) => value !== null) ?? null;
      const key = 'subfield-' + id + '-' + index;
      return [
        summarizeGroup(key, localize('強化{{name}}{{metric}}', { name, metric: localize(title) }), [
          makeCard(
            key,
            1,
            localize(subject),
            goal.op,
            metric === 'coverage' ? '%' : units[metric],
            goal.target,
            actual,
          ),
        ]),
      ];
    });
  });
}

export function buildResultPanelVm(
  input: {
    evaluationFunc: unknown;
    output: unknown;
    snapshot: unknown;
    observations: readonly ObserveFieldRow[];
    subfields: readonly SubfieldRow[];
  },
  localize: UiText = sourceText,
): ResultPanelVm {
  const snapshot = record(input.snapshot);
  const submitted = record(input.evaluationFunc);
  const output = record(input.output);
  const mode = snapshot['selectedPlanningMode'];
  let groups: ResultGroupVm[];
  if (mode === 'area') {
    groups = areaGroups(snapshot['observeAreaPlans'], output, input.observations, input.subfields, localize);
  } else if (
    mode === 'ue' ||
    (input.snapshot == null && submitted['field'] == null && submitted['ue'] != null)
  ) {
    groups = wholeGroups('ue', snapshot['ueObjectives'], record(submitted['ue']), output, localize);
  } else {
    const objectives =
      snapshot['wholeObjectives'] ??
      (submitted['field'] == null ? { coverage: { enabled: true, ratio: 0.95 } } : undefined);
    groups = wholeGroups('field', objectives, record(submitted['field']), output, localize);
  }
  const cards = groups.flatMap((group) => group.cards);
  return {
    counts: {
      all: cards.length,
      passed: cards.filter((card) => card.status === 'passed').length,
      failed: cards.filter((card) => card.status === 'failed').length,
    },
    groups,
    emptyText: groups.length === 0 ? '尚未設定規劃目標' : undefined,
  };
}
