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
  throughput: ['throughput', '下行傳輸速率', '平均下行傳輸速率'],
  ulThroughput: ['throughput', '上行傳輸速率', '平均上行傳輸速率'],
} as const;

function statusText(status: ResultStatus): string {
  return status === 'passed' ? '達標' : status === 'failed' ? '未達標' : '無法判定';
}

function display(value: number | null, unit: string): string {
  if (value === null) return '—';
  if (unit === '%') return Number((value * 100).toFixed(2)) + '%';
  return Number(value.toFixed(2)) + ' ' + unit;
}

// The engine decides before rounding the displayed ratio. A metric verdict
// applies to the entire group, not to every threshold within that group.
function engineStatus(metric: RecordValue): ResultStatus | undefined {
  if (metric['goal'] === 'achieved') return 'passed';
  if (metric['goal'] === 'unachieved') return 'failed';
  return undefined;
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
  status = matchStatus(actual, target, op),
): ResultCardVm {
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
    const evaluated = record(record(record(output['evaluationResult'])[scope])[metric]);
    const status = engineStatus(evaluated);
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
      return makeCard(
        key,
        index + 1,
        localize(subject),
        '>=',
        '%',
        goal.target,
        actual,
        suffix,
        goals.length === 1 ? status : undefined,
      );
    });
    const label =
      scope === 'field' && metric === 'coverage' && evaluated['ratio'] != null
        ? '整體場域訊號覆蓋率（取樣格點）'
        : title;
    const group = summarizeGroup(key, localize(label), cards);
    if (status) group.status = status;
    return [group];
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
      if (
        kind !== 'coverage' &&
        kind !== 'quality' &&
        kind !== 'strength' &&
        kind !== 'throughput' &&
        kind !== 'ulThroughput'
      )
        return [];
      const [metric, title, subject] = areaMetrics[kind];
      const configured = asFiniteNumber(input['value']);
      const target = metric === 'coverage' && configured !== null ? ratio(configured / 100) : configured;
      if (target === null) return [];
      const goal: AreaGoal = {
        metric,
        direction: kind === 'ulThroughput' ? 'UL' : 'DL',
        op: metric === 'coverage' ? '>=' : compare(input['op']),
        target,
      };
      const actual = statRows.map((row) => areaActual(goal, row)).find((value) => value !== null) ?? null;
      const key = 'subfield-' + id + '-' + index;
      const evaluatedRow =
        subfield && Array.isArray(evaluated)
          ? record(resolveSubfieldStatRow(evaluated, subfield.subfieldID))
          : {};
      const status = metric === 'coverage' ? engineStatus(record(evaluatedRow['coverage'])) : undefined;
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
            '',
            status,
          ),
        ]),
      ];
    });
  });
}

function submittedAreaGroups(
  areas: unknown[],
  output: RecordValue,
  subfields: readonly SubfieldRow[],
  localize: UiText,
): ResultGroupVm[] {
  const results = rows(record(output['evaluationResult'])['subfield']);
  return areas.flatMap((entry) => {
    const area = record(entry);
    const id = Number(area['id']);
    const result = record(resolveSubfieldStatRow(results, id));
    const name = subfields.find((item) => item.subfieldID === id)?.name || localize('觀測區域{{id}}', { id });
    const indices = new Map<string, number>();
    const goals = rows(area['func']);
    return goals.flatMap((raw, i) => {
      const goal = record(raw);
      const type = String(goal['type']);
      const speed = type === 'ulThroughput' || type === 'dlThroughput';
      const metric = speed ? 'throughput' : type;
      const actual = record(result[metric]);
      const sameMetric = goals.filter((entry) => {
        const other = record(entry)['type'];
        return speed ? other === 'ulThroughput' || other === 'dlThroughput' : other === type;
      });
      const status = sameMetric.length === 1 ? engineStatus(actual) : undefined;
      const target = ratio(goal['areaRatio']);
      if (target === null) return [];
      const index = indices.get(type) ?? 0;
      indices.set(type, index + 1);
      const ratios = rows(actual['ratio']);
      const returned = (speed ? ratios.filter((row) => record(row)[type] != null) : ratios)[index];
      const share = ratio(type === 'coverage' ? actual['ratio'] : speed ? record(returned)[type] : returned);
      const key = 'subfield-' + id + '-' + i;
      const title =
        type === 'coverage'
          ? '訊號覆蓋'
          : type === 'signalQuality'
            ? '訊號品質'
            : type === 'signalStrength'
              ? '訊號強度'
              : '傳輸速率';
      const unit = speed ? 'Mbps' : type === 'signalQuality' ? 'dB' : 'dBm';
      const suffix =
        type === 'coverage'
          ? ''
          : [
              speed ? (type === 'ulThroughput' ? 'UL' : 'DL') : '',
              compare(goal['compliance']),
              display(asFiniteNumber(goal['value']), unit),
            ]
              .filter(Boolean)
              .join(' ');
      return [
        summarizeGroup(key, localize('強化{{name}}{{metric}}', { name, metric: localize(title) }), [
          makeCard(key, 1, localize('場域內面積'), '>=', '%', target, share, suffix, status),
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
  if (
    Array.isArray(submitted['subfield']) &&
    submitted['subfield'].length &&
    !submitted['field'] &&
    !submitted['ue']
  ) {
    groups = submittedAreaGroups(submitted['subfield'], output, input.subfields, localize);
  } else if (mode === 'area') {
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
