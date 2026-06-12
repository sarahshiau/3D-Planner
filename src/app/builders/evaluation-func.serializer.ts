/**
 * Normalize evaluationFunc to v2 API schema (EvalMetricRatioList / EvalMetricThroughput).
 */

export type EvalRatioItem = {
  areaRatio: number;
  compliance: 'moreThan' | 'lessThan';
  value: number;
};

export type EvalThroughputItem = {
  areaRatio: number;
  countRatio: number;
  compliance: 'moreThan' | 'lessThan';
  ULValue: number;
  DLValue: number;
};

function asCompliance(raw: unknown): 'moreThan' | 'lessThan' {
  return raw === 'lessThan' ? 'lessThan' : 'moreThan';
}

function normalizeRatioListItem(raw: unknown, defaultValue: number): EvalRatioItem | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    if ('areaRatio' in o || 'value' in o || 'compliance' in o) {
      const value = Number(o['value'] ?? defaultValue);
      if (!Number.isFinite(value)) return null;
      return {
        areaRatio: Number(o['areaRatio'] ?? 0.95),
        compliance: asCompliance(o['compliance']),
        value,
      };
    }
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isFinite(num)) {
    return { areaRatio: 0.95, compliance: 'moreThan', value: num };
  }
  return null;
}

function normalizeEvalMetricRatioList(
  metric: unknown,
  defaultValue: number
): { activate: boolean; ratio: EvalRatioItem[] } {
  const src = metric && typeof metric === 'object' ? (metric as Record<string, unknown>) : {};
  const activate = !!src['activate'];
  let ratioRaw = src['ratio'];

  if (typeof ratioRaw === 'number') {
    ratioRaw = [ratioRaw];
  }
  if (!Array.isArray(ratioRaw)) {
    return { activate, ratio: [] };
  }

  const ratio = ratioRaw
    .map((item) => normalizeRatioListItem(item, defaultValue))
    .filter((x): x is EvalRatioItem => x != null);

  return { activate, ratio };
}

function coerceThroughputValue(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** API 驗證要求 ULValue / DLValue 皆為 number（不可 null）。 */
function finalizeThroughputItem(partial: {
  areaRatio: number;
  countRatio: number;
  compliance: 'moreThan' | 'lessThan';
  ULValue?: unknown;
  DLValue?: unknown;
}): EvalThroughputItem {
  const ul = coerceThroughputValue(partial.ULValue, 0);
  const dl = coerceThroughputValue(partial.DLValue, ul);
  return {
    areaRatio: partial.areaRatio,
    countRatio: partial.countRatio,
    compliance: partial.compliance,
    ULValue: ul,
    DLValue: dl,
  };
}

function normalizeThroughputItem(raw: unknown): EvalThroughputItem | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    if (
      'areaRatio' in o ||
      'ULValue' in o ||
      'DLValue' in o ||
      'countRatio' in o ||
      'compliance' in o
    ) {
      return finalizeThroughputItem({
        areaRatio: Number(o['areaRatio'] ?? 0.95),
        countRatio: Number(o['countRatio'] ?? o['areaRatio'] ?? 0.95),
        compliance: asCompliance(o['compliance']),
        ULValue: o['ULValue'],
        DLValue: o['DLValue'],
      });
    }
  }
  return null;
}

function normalizeEvalMetricThroughput(metric: unknown): { activate: boolean; ratio: EvalThroughputItem[] } {
  const src = metric && typeof metric === 'object' ? (metric as Record<string, unknown>) : {};
  const activate = !!src['activate'];
  if (!activate) {
    return { activate: false, ratio: [] };
  }

  let ratioRaw = src['ratio'];

  if (typeof ratioRaw === 'number') {
    ratioRaw = [ratioRaw];
  }
  if (!Array.isArray(ratioRaw)) {
    return { activate, ratio: [] };
  }

  const objectItems = ratioRaw
    .map((item) => normalizeThroughputItem(item))
    .filter((x): x is EvalThroughputItem => x != null);
  if (objectItems.length > 0) {
    return { activate, ratio: objectItems };
  }

  const numbers = ratioRaw
    .map((x) => (typeof x === 'number' ? x : Number(x)))
    .filter((n) => Number.isFinite(n));

  if (numbers.length >= 2) {
    return {
      activate,
      ratio: [
        finalizeThroughputItem({
          areaRatio: 0.95,
          countRatio: 0.95,
          compliance: 'moreThan',
          ULValue: numbers[0],
          DLValue: numbers[1],
        }),
      ],
    };
  }

  if (numbers.length === 1) {
    return {
      activate,
      ratio: [
        finalizeThroughputItem({
          areaRatio: 0.95,
          countRatio: 0.95,
          compliance: 'moreThan',
          ULValue: numbers[0],
          DLValue: numbers[0],
        }),
      ],
    };
  }

  return { activate, ratio: [] };
}

function normalizeCoverageMetric(metric: unknown): { activate: boolean; ratio: number } {
  const src = metric && typeof metric === 'object' ? (metric as Record<string, unknown>) : {};
  const activate = !!src['activate'];
  const ratioRaw = src['ratio'];
  const ratio =
    typeof ratioRaw === 'number' && Number.isFinite(ratioRaw)
      ? ratioRaw
      : Array.isArray(ratioRaw) && ratioRaw.length > 0
        ? Number(ratioRaw[0])
        : 0.95;
  return { activate, ratio: Number.isFinite(ratio) ? ratio : 0.95 };
}

/** Normalize legacy / builder evaluationFunc before POST /api/storeTask. */
export function normalizeEvaluationFuncForApi(raw: unknown): Record<string, unknown> {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const field =
    src['field'] && typeof src['field'] === 'object'
      ? (src['field'] as Record<string, unknown>)
      : {};
  const ue =
    src['ue'] && typeof src['ue'] === 'object' ? (src['ue'] as Record<string, unknown>) : {};

  const normalized: Record<string, unknown> = {
    subfield: Array.isArray(src['subfield']) ? src['subfield'] : [],
    field: {
      coverage: normalizeCoverageMetric(field['coverage']),
      sinr: normalizeEvalMetricRatioList(field['sinr'], 15),
      rsrp: normalizeEvalMetricRatioList(field['rsrp'], -90),
      throughput: normalizeEvalMetricThroughput(field['throughput']),
      subfield: Array.isArray(field['subfield']) ? field['subfield'] : [],
    },
    ue: {
      coverage: normalizeCoverageMetric(ue['coverage']),
      sinr: normalizeEvalMetricRatioList(ue['sinr'], 15),
      throughput: normalizeEvalMetricThroughput(ue['throughput']),
      throughputByRsrp: normalizeEvalMetricThroughput(ue['throughputByRsrp']),
      throughputByDistance: normalizeEvalMetricThroughput(ue['throughputByDistance']),
    },
  };

  if (ue['latency'] && typeof ue['latency'] === 'object') {
    (normalized['ue'] as Record<string, unknown>)['latency'] = ue['latency'];
  }

  return normalized;
}
