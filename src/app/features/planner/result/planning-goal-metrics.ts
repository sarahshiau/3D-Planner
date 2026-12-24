import type { ResultStatus } from './result-panel.model';
import { asFiniteNumber } from './result-sidebar-cards';

export type RecordValue = Record<string, unknown>;
export type Metric = 'coverage' | 'sinr' | 'rsrp' | 'throughput' | 'latency';
type Direction = 'UL' | 'DL';
export type Scope = 'field' | 'ue';
export type Comparison = '>=' | '<=';
type Threshold = { op: Comparison | '<'; value: number; direction?: Direction };
type RatioGoal = { metric: Metric; target: number | null; threshold?: Threshold };
export type AreaGoal = { direction?: Direction; metric: Metric; target: number; op: Comparison };

export function record(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as RecordValue) : {};
}

export function rows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function ratio(value: unknown): number | null {
  const n = asFiniteNumber(value);
  return n === null || n < 0 || n > 100 ? null : n > 1 ? n / 100 : n;
}

// Statistics already use percent, even for very low coverage. Evaluation
// results carry fractions in explicit ratio fields.
function statisticsRatio(value: unknown): number | null {
  const percent = asFiniteNumber(value);
  return percent === null || percent < 0 || percent > 100 ? null : percent / 100;
}

function ratioMetric(value: unknown): number | null {
  const node = record(value);
  return ratio(node['ratio']) ?? ratio(node['areaRatio']) ?? ratio(node['countRatio']) ?? ratio(value);
}

export function compare(value: unknown): Comparison {
  return value === 'lessThan' || value === '<=' ? '<=' : '>=';
}

export function matchStatus(actual: number | null, target: number | null, op: Comparison): ResultStatus {
  if (actual === null || target === null) return 'unknown';
  return (op === '<=' ? actual <= target : actual >= target) ? 'passed' : 'failed';
}

function threshold(value: unknown, op: unknown, direction?: Direction): Threshold | undefined {
  const parsed = asFiniteNumber(value);
  return parsed === null ? undefined : { value: parsed, op: op === '<' ? '<' : compare(op), direction };
}

export function fromSubmittedMetric(scope: Scope, metric: Metric, value: unknown): RatioGoal[] {
  const node = record(value);
  if (node['activate'] !== true) return [];
  if (metric === 'coverage') return [{ metric, target: ratioMetric(node) ?? ratio(rows(node['ratio'])[0]) }];
  if (metric === 'latency' && node['expectedDelay'] != null) {
    return [{ metric, target: ratio(node['ratio']), threshold: threshold(node['expectedDelay'], '<') }];
  }
  const list = Array.isArray(node['ratio']) ? node['ratio'] : [node['ratio']];
  return list.flatMap((entry) => {
    const row = record(entry);
    const target = ratio(scope === 'ue' ? (row['countRatio'] ?? row['areaRatio']) : row['areaRatio']);
    const op = metric === 'latency' ? '<' : (row['compliance'] ?? '>=');
    const filters =
      metric === 'throughput'
        ? [threshold(row['ULValue'], op, 'UL'), threshold(row['DLValue'], op, 'DL')]
        : [threshold(row['value'] ?? (metric === 'latency' ? row['threshold'] : entry), op)];
    return filters.flatMap((item) => (item ? [{ metric, target: target ?? 0.95, threshold: item }] : []));
  });
}

export function fromSnapshotMetric(scope: Scope, metric: Metric, value: unknown): RatioGoal[] {
  const node = record(value);
  if (node['enabled'] !== true) return [];
  if (metric === 'coverage') return [{ metric, target: ratio(node['ratio']) }];
  const list = rows(node['rows']);
  const defaults =
    metric === 'throughput'
      ? [
          { ulDl: 'UL', mbps: node['ulMbps'] ?? (scope === 'ue' ? 5 : 250) },
          { ulDl: 'DL', mbps: node['dlMbps'] ?? (scope === 'ue' ? 5 : 350) },
        ]
      : [{ value: node['threshold'] ?? (metric === 'sinr' ? 15 : metric === 'rsrp' ? -90 : 5) }];
  return (list.length ? list : defaults).flatMap((entry) => {
    const row = record(entry);
    const dir = metric === 'throughput' ? (row['ulDl'] === 'UL' ? 'UL' : 'DL') : undefined;
    const filter = threshold(
      row['value'] ?? row[metric === 'sinr' ? 'qualityDb' : metric === 'rsrp' ? 'strengthDbm' : 'mbps'],
      metric === 'latency' ? '<' : (row['op'] ?? '>='),
      dir,
    );
    const areaPct = asFiniteNumber(row['areaPct']);
    const target = areaPct === null ? ratio(node['ratio']) : ratio(areaPct / 100);
    return filter ? [{ metric, target, threshold: filter }] : [];
  });
}

function matchedThreshold(a: Threshold | undefined, b: Threshold | undefined): boolean {
  return a?.value === b?.value && a?.op === b?.op && a?.direction === b?.direction;
}

function readRatioAt(node: unknown, index: number, direction?: Direction): number | null {
  const metric = record(node);
  const raw = metric['ratio'];
  const row = Array.isArray(raw)
    ? raw[index]
    : index === 0
      ? (raw ?? (typeof node === 'object' ? node : undefined))
      : undefined;
  if (!direction) return ratioMetric(row);
  const data = record(row);
  return ratioMetric(data[direction === 'DL' ? 'dlThroughput' : 'ulThroughput'] ?? data[direction + 'Value']);
}

function readEvaluatedGoal(
  goal: RatioGoal,
  value: unknown,
  submitted: unknown,
  fallbackIndex: number,
): number | null {
  const actual = record(value);
  const actualRows = rows(actual['ratio']);
  if (goal.metric === 'latency' && typeof actual['ratio'] === 'number') return ratio(actual['ratio']);
  const direction = goal.threshold?.direction;
  if (!goal.threshold) return ratioMetric(value);
  const returnedIndex = actualRows.findIndex((entry) => {
    const row = record(entry);
    return matchedThreshold(
      goal.threshold,
      threshold(
        direction ? row[direction + 'Threshold'] : (row['threshold'] ?? row['value']),
        row['compliance'] ?? goal.threshold?.op,
        direction,
      ),
    );
  });
  if (returnedIndex >= 0) return readRatioAt(value, returnedIndex, direction);

  const targets = rows(record(submitted)['ratio']);
  const index = targets.length
    ? targets.findIndex((entry) => {
        const row = record(entry);
        const limit = direction ? row[direction + 'Value'] : (row['value'] ?? row['threshold'] ?? entry);
        return matchedThreshold(
          goal.threshold,
          threshold(limit, row['compliance'] ?? goal.threshold?.op, direction),
        );
      })
    : fallbackIndex;
  // Some results pack one DL and one UL measurement in a single row.
  if (direction && index === 1 && targets.length === 2 && actualRows.length === 1) {
    const combined = record(actualRows[0]);
    const first = record(targets[0]);
    if (
      first[direction + 'Value'] == null &&
      combined['dlThroughput'] != null &&
      combined['ulThroughput'] != null
    ) {
      return readRatioAt(value, 0, direction);
    }
  }
  return index < 0 ? null : readRatioAt(value, index, direction);
}

function fieldSummary(output: RecordValue): RecordValue {
  const stats = record(output['fieldStatistics'] ?? output['fieldStatisticsAnalysis']);
  if (stats['avg'] != null) return record(stats['avg']);
  const data = rows(stats['data']);
  return data.length === 1 && !Array.isArray(record(data[0])['slices']) ? record(data[0]) : {};
}

export function wholeActual(
  scope: Scope,
  goal: RatioGoal,
  output: RecordValue,
  submitted: RecordValue,
  index: number,
): number | null {
  const metric = goal.metric;
  const evaluated = record(record(output['evaluationResult'])[scope]);
  const legacy = scope === 'field' ? output : record(output['ue']);
  if (Object.prototype.hasOwnProperty.call(evaluated, metric) && evaluated[metric] === null) return null;
  const value = evaluated[metric] ?? legacy[metric];
  const actual = readEvaluatedGoal(goal, value, submitted[metric], index);
  if (actual !== null) return actual;

  if (scope === 'ue') {
    if (metric !== 'coverage') return null;
    const total = rows(output['uePerformanceAnalysis'])
      .map(record)
      .find((row) => row['floorId'] === -1 || row['floorName'] === 'Total');
    return statisticsRatio(output['ueCoverage'] ?? total?.['coverage']);
  }

  const stats = fieldSummary(output);
  if (metric === 'coverage') return statisticsRatio(stats['coverage']);
  if (goal.threshold?.op !== '>=') return null;
  if (metric === 'sinr' && goal.threshold?.value === 15)
    return statisticsRatio(stats['coverageSignalQuality'] ?? stats['coverageQuality']);
  if (metric === 'rsrp' && goal.threshold?.value === -90)
    return statisticsRatio(stats['coverageSignalStrength'] ?? stats['coverageHigh']);
  return null;
}

export function areaActual(goal: AreaGoal, row: unknown): number | null {
  const stat = record(row);
  const avg = record(stat['avg'] ?? stat);
  switch (goal.metric) {
    case 'coverage':
      return (
        ratioMetric(record(stat['coverage'])['ratio'] ?? avg['coverageRatio']) ??
        statisticsRatio(avg['coverage'])
      );
    case 'sinr':
      return asFiniteNumber(
        record(stat['signalQuality'])['avg'] ??
          avg['signalQualityAvg'] ??
          avg['averageSinr'] ??
          avg['avgSinr'] ??
          avg['averageSnr'],
      );
    case 'rsrp':
      return asFiniteNumber(
        record(stat['signalStrength'])['avg'] ??
          avg['signalStrengthAvg'] ??
          avg['averageRsrp'] ??
          avg['rsrpAvg'] ??
          avg['averageRssi'],
      );
    case 'throughput':
      if (goal.direction === 'UL') {
        return asFiniteNumber(
          record(record(stat['throughput'])['avg'])['ulThroughput'] ??
            avg['ulTptAvg'] ??
            avg['averageUlThroughput'] ??
            avg['ulThroughput'],
        );
      }
      return asFiniteNumber(
        record(record(stat['throughput'])['avg'])['dlThroughput'] ??
          avg['dlTptAvg'] ??
          avg['averageDlThroughput'] ??
          avg['dlThroughput'] ??
          avg['averageThroughput'] ??
          avg['throughputAvg'] ??
          avg['avgThroughput'],
      );
    default:
      return null;
  }
}
