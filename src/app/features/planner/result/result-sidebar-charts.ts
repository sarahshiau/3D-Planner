const modulationLabels = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];

const signalLevelLabels = ['0', '1', '2', '3', '4', '5'];

export class ResultChartScheduler {
  private frame: number | null = null;

  constructor(
    private readonly requestFrame = (callback: FrameRequestCallback) => requestAnimationFrame(callback),
    private readonly cancelFrame = (id: number) => cancelAnimationFrame(id),
  ) {}

  schedule(hostReady: () => boolean, draw: () => void): void {
    this.cancel();
    const render = (retries: number) => {
      this.frame = null;
      if (hostReady()) draw();
      else if (retries < 20) this.frame = this.requestFrame(() => render(retries + 1));
    };
    this.frame = this.requestFrame(() => {
      this.frame = this.requestFrame(() => render(0));
    });
  }

  cancel(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
  }
}

function parseZValues(data: any): number[] {
  const raw = data?.layeredCoverage ?? data?.layeredAverageSinr;
  if (Array.isArray(raw)) {
    return raw.map((v: any) => {
      const n = typeof v === 'string' ? parseFloat(v) : Number(v);
      return Number.isFinite(n) ? n : 0;
    });
  }
  return [0];
}

function extractLayeredCountSeries(
  raw: any,
  fallbackZValues: number[] = [],
): Array<{ counts: number[]; zValue: number | null; traceName: string }> {
  if (!Array.isArray(raw)) return [];

  if (raw.every((row: any) => Array.isArray(row))) {
    return raw
      .filter((row: any) => Array.isArray(row))
      .map((row: any[], index: number) => {
        const zValue = Number(fallbackZValues[index]);
        return {
          counts: row.map((v) => Number(v) || 0),
          zValue: Number.isFinite(zValue) ? zValue : null,
          traceName: Number.isFinite(zValue) ? `z=${zValue} m` : `Layer ${index + 1}`,
        };
      });
  }

  const series: Array<{ counts: number[]; zValue: number | null; traceName: string }> = [];
  for (const floor of raw) {
    const slices = Array.isArray(floor?.slices) ? floor.slices : [];
    for (const slice of slices) {
      if (Array.isArray(slice?.counts)) {
        const zValue = Number(slice?.zValue);
        const floorName = typeof floor?.floorName === 'string' ? floor.floorName : '';
        const traceName = Number.isFinite(zValue)
          ? `z=${zValue} m`
          : floorName || `Layer ${series.length + 1}`;
        series.push({
          counts: slice.counts.map((v: any) => Number(v) || 0),
          zValue: Number.isFinite(zValue) ? zValue : null,
          traceName,
        });
      }
    }
  }
  return series;
}

function normalizeRowsToPercent(rows: number[][]): number[][] {
  return rows.map((row) => {
    const sum = row.reduce((a, b) => a + b, 0);
    if (sum <= 0) return row.map(() => 0);
    return row.map((v) => (v / sum) * 100);
  });
}

function buildCdfRows(rows: number[][]): number[][] {
  return rows.map((row) => {
    const cdf: number[] = [];
    let acc = 0;
    for (const v of row) {
      acc += v;
      cdf.push(acc);
    }
    return cdf;
  });
}

function normalizeArrayToPercent(arr: number[]): number[] {
  const a = Array.isArray(arr) ? arr.map(Number) : [];
  const sum = a.reduce((x, y) => x + y, 0);
  if (sum <= 0) return a.map(() => 0);
  return a.map((v) => (v / sum) * 100);
}

function buildCdfArray(arr: number[]): number[] {
  const cdf: number[] = [];
  let acc = 0;
  for (const v of arr) {
    acc += v;
    cdf.push(acc);
  }
  return cdf;
}

export function buildFieldChartData(
  data: Record<string, unknown> | null | undefined,
  metric: 'modulation' | 'sinr',
): {
  bar: { labels: string[]; rows: number[][]; traceNames: string[] };
  cdf: { labels: string[]; rows: number[][]; traceNames: string[] };
} {
  const zValues = parseZValues(data);
  const raw = metric === 'modulation' ? data?.layeredModulationCount : data?.layeredSignalLevelCount;
  const series = extractLayeredCountSeries(raw, zValues);
  const normBar = normalizeRowsToPercent(series.map((item) => item.counts));
  const cdfRows = buildCdfRows(normBar);
  const labels = metric === 'modulation' ? modulationLabels : signalLevelLabels;
  const traceNames = series.map((item, index) => item.traceName || `Layer ${index + 1}`);
  const actualLabels =
    labels.slice(0, normBar[0]?.length ?? 0).length > 0 ? labels.slice(0, normBar[0].length) : labels;
  return {
    bar: { labels: actualLabels, rows: normBar, traceNames },
    cdf: { labels: actualLabels, rows: cdfRows, traceNames },
  };
}

export function buildUeChartData(
  data: Record<string, unknown> | null | undefined,
  metric: 'modulation' | 'sinr',
): { bar: { labels: string[]; values: number[] }; cdf: { labels: string[]; values: number[] } } {
  const raw = metric === 'modulation' ? data?.ueModulationCount : data?.ueSignalLevelCount;
  const arr = Array.isArray(raw) ? raw : [];
  const norm = normalizeArrayToPercent(arr);
  const cdf = buildCdfArray(norm);
  const labels = metric === 'modulation' ? modulationLabels : signalLevelLabels;
  const actualLabels = labels.slice(0, norm.length);
  return { bar: { labels: actualLabels, values: norm }, cdf: { labels: actualLabels, values: cdf } };
}

const fieldChartColors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];
type FieldChartSeries = ReturnType<typeof buildFieldChartData>['bar'];
type UeChartSeries = ReturnType<typeof buildUeChartData>['bar'];

export function readStatsChartSource(data: Record<string, unknown> | null | undefined) {
  return data?.layeredModulationCount && data.layeredSignalLevelCount ? data : null;
}

export function buildFieldBarTraces({ labels, rows, traceNames }: FieldChartSeries) {
  return rows.map((row, index) => ({
    x: labels,
    y: row,
    type: 'bar' as const,
    name: traceNames[index] ?? `Layer ${index}`,
    marker: { color: fieldChartColors[index % fieldChartColors.length] },
    text: row.map((value) => `${Math.round(value)}%`),
    textposition: 'outside' as const,
    cliponaxis: false,
  }));
}

export function buildFieldCdfTraces({ labels, rows, traceNames }: FieldChartSeries) {
  return rows.map((row, index) => ({
    x: labels,
    y: row,
    type: 'scatter' as const,
    mode: 'lines+markers' as const,
    name: traceNames[index] ?? `Layer ${index}`,
    line: { color: fieldChartColors[index % fieldChartColors.length] },
    text: row.map((value) => `${Math.round(value)}%`),
    textposition: 'top center' as const,
  }));
}

export function buildUeBarTraces({ labels, values }: UeChartSeries) {
  return [
    {
      x: labels,
      y: values,
      type: 'bar' as const,
      name: 'UE',
      marker: { color: fieldChartColors[0] },
      text: values.map((value) => `${Math.round(value)}%`),
      textposition: 'outside' as const,
      cliponaxis: false,
    },
  ];
}

export function buildUeCdfTraces({ labels, values }: UeChartSeries) {
  return [
    {
      x: labels,
      y: values,
      type: 'scatter' as const,
      mode: 'lines+markers' as const,
      name: 'UE',
      line: { color: fieldChartColors[0] },
      text: values.map((value) => `${Math.round(value)}%`),
      textposition: 'top center' as const,
    },
  ];
}

export interface StatsChartTextConfig {
  barTitle: string;
  cdfTitle: string;
  xAxisTitle: string;
  barYAxisTitle: string;
  cdfYAxisTitle: string;
}

export function hasUeStatsData(data: Record<string, unknown> | null): boolean {
  if (!data) return false;
  return (
    (Array.isArray(data.ueModulationCount) && data.ueModulationCount.length > 0) ||
    (Array.isArray(data.ueSignalLevelCount) && data.ueSignalLevelCount.length > 0)
  );
}

export function getStatsChartTextConfig(
  metric: 'modulation' | 'sinr',
  scope: 'field' | 'ue',
  localize: (message: string) => string = (message) => message,
): StatsChartTextConfig {
  const prefix = scope === 'ue' ? '行動終端' : '場域';
  if (metric === 'modulation') {
    return {
      barTitle: localize(`${prefix}Modulation統計`),
      cdfTitle: localize(`${prefix}Modulation CDF圖`),
      xAxisTitle: localize('調變類型'),
      barYAxisTitle: localize(`${prefix}數量百分比`),
      cdfYAxisTitle: localize('累計百分比'),
    };
  }
  return {
    barTitle: localize(`${prefix}訊號強度統計`),
    cdfTitle: localize(`${prefix}訊號強度CDF圖`),
    xAxisTitle: localize('訊號強度(格數)'),
    barYAxisTitle: localize(`${prefix}數量百分比`),
    cdfYAxisTitle: localize('累計百分比'),
  };
}
