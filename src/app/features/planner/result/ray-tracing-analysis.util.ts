/**
 * Ray tracing analysis view-models (paths table + CIR/CFR chart options).
 */

export type RayPathRowVm = {
  index: number;
  tx: string;
  rx: string;
  reflectionCount: number;
  delayNs: number;
  delaySec: number | null;
};

export type RayChannelChartVm = {
  title: string;
  xLabel: string;
  yLabel: string;
  x: number[];
  y: number[];
};

function coordKey(pt: unknown): string | null {
  const nums = Array.isArray(pt) ? pt.map((value) => Number(value)) : parseApiPoint(pt);
  if (!nums || nums.length < 3) return null;
  if (!nums.every((n) => Number.isFinite(n))) return null;
  return nums.map((n) => n.toFixed(4)).join(',');
}

/** RT 路徑點：舊陣列，或 `{xM,yM,zM}` / GPS `{latitude,longitude,zM}`。 */
function parseApiPoint(raw: unknown): number[] | null {
  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);
    if (![x, y, z].every((n) => Number.isFinite(n))) return null;
    return [x, y, z];
  }
  if (!raw || typeof raw !== 'object') return null;
  const point = raw as Record<string, unknown>;
  const x = Number(point['xM'] ?? point['latitude']);
  const y = Number(point['yM'] ?? point['longitude']);
  const z = Number(point['zM'] ?? point['heightM']);
  if (![x, y, z].every((n) => Number.isFinite(n))) return null;
  return [x, y, z];
}

type ParsedRaySegment = {
  index: number;
  start: number[];
  end: number[];
  startKey: string;
  endKey: string;
  pathIndex: number | null;
};

type OrientedRaySegment = {
  seg: ParsedRaySegment;
  reversed: boolean;
};

function parseRaySegments(segments: unknown[]): ParsedRaySegment[] {
  const parsed: ParsedRaySegment[] = [];
  segments.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const seg = raw as Record<string, unknown>;
    const start = parseApiPoint(seg['start']);
    const end = parseApiPoint(seg['end']);
    const startKey = start ? coordKey(start) : null;
    const endKey = end ? coordKey(end) : null;
    if (!start || !end || !startKey || !endKey) return;

    const pathIndexRaw = seg['pathIndex'] ?? seg['pathId'] ?? seg['itemIndex'];
    const pathIndexNum = Number(pathIndexRaw);
    parsed.push({
      index,
      start,
      end,
      startKey,
      endKey,
      pathIndex: Number.isFinite(pathIndexNum) && pathIndexNum >= 0 ? pathIndexNum : null,
    });
  });
  return parsed;
}

function orientedTailKey(oriented: OrientedRaySegment): string {
  return oriented.reversed ? oriented.seg.startKey : oriented.seg.endKey;
}

function orientedHeadKey(oriented: OrientedRaySegment): string {
  return oriented.reversed ? oriented.seg.endKey : oriented.seg.startKey;
}

function appendSegmentToChain(chain: OrientedRaySegment[], seg: ParsedRaySegment, reversed: boolean): void {
  chain.push({ seg, reversed });
}

function prependSegmentToChain(chain: OrientedRaySegment[], seg: ParsedRaySegment, reversed: boolean): void {
  chain.unshift({ seg, reversed });
}

function extendChainForward(
  chain: OrientedRaySegment[],
  parsed: ParsedRaySegment[],
  used: Set<number>,
): void {
  let extended = true;
  while (extended) {
    extended = false;
    const tailKey = orientedTailKey(chain[chain.length - 1]);
    for (const cand of parsed) {
      if (used.has(cand.index)) continue;
      if (cand.startKey === tailKey) {
        appendSegmentToChain(chain, cand, false);
        used.add(cand.index);
        extended = true;
        break;
      }
      if (cand.endKey === tailKey) {
        appendSegmentToChain(chain, cand, true);
        used.add(cand.index);
        extended = true;
        break;
      }
    }
  }
}

function extendChainBackward(
  chain: OrientedRaySegment[],
  parsed: ParsedRaySegment[],
  used: Set<number>,
): void {
  let extended = true;
  while (extended) {
    extended = false;
    const headKey = orientedHeadKey(chain[0]);
    for (const cand of parsed) {
      if (used.has(cand.index)) continue;
      if (cand.endKey === headKey) {
        prependSegmentToChain(chain, cand, false);
        used.add(cand.index);
        extended = true;
        break;
      }
      if (cand.startKey === headKey) {
        prependSegmentToChain(chain, cand, true);
        used.add(cand.index);
        extended = true;
        break;
      }
    }
  }
}

function orientedChainToApiPoints(chain: OrientedRaySegment[]): number[][] {
  if (chain.length === 0) return [];
  const first = chain[0];
  const points: number[][] = [first.reversed ? [...first.seg.end] : [...first.seg.start]];
  for (const oriented of chain) {
    const endPt = oriented.reversed ? oriented.seg.start : oriented.seg.end;
    const last = points[points.length - 1];
    const endKey = coordKey(endPt);
    const lastKey = last ? coordKey(last) : null;
    if (endKey && lastKey && endKey === lastKey) continue;
    points.push([...endPt]);
  }
  return points;
}

function groupParsedSegmentsByPathIndex(parsed: ParsedRaySegment[]): number[][][] | null {
  const withPathIndex = parsed.filter((seg) => seg.pathIndex != null);
  if (withPathIndex.length !== parsed.length) return null;

  const buckets = new Map<number, ParsedRaySegment[]>();
  for (const seg of parsed) {
    const key = seg.pathIndex as number;
    const list = buckets.get(key) ?? [];
    list.push(seg);
    buckets.set(key, list);
  }

  const paths: number[][][] = [];
  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  for (const key of sortedKeys) {
    const segs = buckets.get(key) ?? [];
    const used = new Set<number>();
    for (const seed of segs) {
      if (used.has(seed.index)) continue;
      const chain: OrientedRaySegment[] = [{ seg: seed, reversed: false }];
      used.add(seed.index);
      extendChainForward(chain, segs, used);
      extendChainBackward(chain, segs, used);
      const points = orientedChainToApiPoints(chain);
      if (points.length >= 2) paths.push(points);
    }
  }
  return paths.length > 0 ? paths : null;
}

/** Extract ordered `[x, y, z]` polylines from `paths.items[].points`. */
export function extractRayTracingItemPaths(items: unknown[]): number[][][] {
  if (!Array.isArray(items)) return [];

  const paths: number[][][] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const points = item['points'];
    if (!Array.isArray(points) || points.length < 2) continue;

    const polyline: number[][] = [];
    for (const pt of points) {
      const parsed = parseApiPoint(pt);
      if (parsed) polyline.push(parsed);
    }
    if (polyline.length >= 2) paths.push(polyline);
  }
  return paths;
}

export function resolveRayPathPaletteIndex(item: Record<string, unknown>, fallbackIndex: number): number {
  const pathIndex = Number(item['pathIndex'] ?? item['itemIndex'] ?? fallbackIndex);
  return Number.isFinite(pathIndex) && pathIndex >= 0 ? pathIndex : fallbackIndex;
}

/**
 * Group `paths.segments` into polylines by matching segment start/end coordinates.
 * Each returned path is an ordered list of API field points `[x, y, z]`.
 */
export function groupRayTracingSegmentsIntoPaths(segments: unknown[]): number[][][] {
  const parsed = parseRaySegments(segments);
  if (parsed.length === 0) return [];

  const byPathIndex = groupParsedSegmentsByPathIndex(parsed);
  if (byPathIndex) return byPathIndex;

  const used = new Set<number>();
  const paths: number[][][] = [];

  for (const seed of parsed) {
    if (used.has(seed.index)) continue;
    const chain: OrientedRaySegment[] = [{ seg: seed, reversed: false }];
    used.add(seed.index);
    extendChainForward(chain, parsed, used);
    extendChainBackward(chain, parsed, used);
    const points = orientedChainToApiPoints(chain);
    if (points.length >= 2) paths.push(points);
  }

  return paths;
}

function reflectionCountFromItem(item: Record<string, unknown>): number {
  const explicit =
    item['reflectionCount'] ?? item['reflections'] ?? item['numReflections'] ?? item['bounceCount'];
  const n = Number(explicit);
  if (Number.isFinite(n) && n >= 0) return Math.round(n);

  const points = item['points'];
  if (Array.isArray(points) && points.length >= 2) {
    return Math.max(0, points.length - 2);
  }
  return 0;
}

export function buildRayPathRows(rayTracing: Record<string, unknown> | null): RayPathRowVm[] {
  if (!rayTracing) return [];
  const paths = rayTracing['paths'];
  if (!paths || typeof paths !== 'object') return [];
  const items = (paths as Record<string, unknown>)['items'];
  if (!Array.isArray(items)) return [];

  return items.map((raw, index) => {
    const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const delaySecRaw = item['delaySec'];
    const delaySec = delaySecRaw == null ? null : Number(delaySecRaw);
    const delayNs = delaySec != null && Number.isFinite(delaySec) ? delaySec * 1e9 : 0;
    return {
      index: index + 1,
      tx: String(item['tx'] ?? '—'),
      rx: String(item['rx'] ?? '—'),
      reflectionCount: reflectionCountFromItem(item),
      delayNs,
      delaySec: Number.isFinite(delaySec as number) ? (delaySec as number) : null,
    };
  });
}

export function buildRayChannelChartVm(
  block: unknown,
  fallbackTitle: string,
  fallbackXLabel: string,
  fallbackYLabel: string,
): RayChannelChartVm | null {
  if (!block || typeof block !== 'object') return null;
  const src = block as Record<string, unknown>;
  const title = String(src['title'] ?? fallbackTitle);
  const xLabel = String(src['xLabel'] ?? fallbackXLabel);
  const yLabel = String(src['yLabel'] ?? fallbackYLabel);
  const xRaw = src['x'];
  const yRaw = src['y'];

  if (!Array.isArray(xRaw) || !Array.isArray(yRaw) || xRaw.length !== yRaw.length) return null;
  // Keep samples paired. Number(null) and Number('') would invent a zero reading.
  const numeric = (value: unknown) =>
    typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < xRaw.length; i++) {
    const xi = numeric(xRaw[i]);
    const yi = numeric(yRaw[i]);
    if (!Number.isFinite(xi) || !Number.isFinite(yi)) continue;
    x.push(xi);
    y.push(yi);
  }
  return x.length ? { title, xLabel, yLabel, x, y } : null;
}

export type RayChartTheme = 'dark' | 'light';

const RAY_CHART_PALETTE = {
  dark: {
    title: '#fff',
    axisName: '#aaa',
    axisLabel: '#ccc',
    axisLine: 'rgba(255,255,255,0.25)',
    splitLine: 'rgba(255,255,255,0.12)',
  },
  light: {
    title: '#111827',
    axisName: '#4b5563',
    axisLabel: '#374151',
    axisLine: '#9ca3af',
    splitLine: '#e5e7eb',
  },
} as const;

function rayChartAxisStyle(theme: RayChartTheme) {
  const p = RAY_CHART_PALETTE[theme];
  return {
    nameTextStyle: { color: p.axisName },
    axisLabel: { color: p.axisLabel, fontSize: 10 },
    axisLine: { lineStyle: { color: p.axisLine } },
  };
}

const RAY_CHART_X_AXIS_NAME = {
  nameLocation: 'middle',
  nameGap: 28,
};

const RAY_CHART_Y_AXIS_NAME = {
  nameLocation: 'middle',
  nameRotate: 90,
  nameGap: 44,
};

const RAY_CHART_GRID = { left: 56, right: 16, top: 48, bottom: 44 };

function rayChartYAxisLabel(theme: RayChartTheme) {
  return {
    ...rayChartAxisStyle(theme).axisLabel,
    formatter: (value: number) => Number(value).toFixed(4),
  };
}

const RAY_CHART_LINE_COLOR = '#4da3ff';

function rayChartPoints(vm: RayChannelChartVm): [number, number][] {
  return vm.x.map((xv, i) => [xv, vm.y[i]]);
}

function rayChartTooltip4(value: [number, number], xLabel: string, yLabel: string): string {
  return `${xLabel}: ${value[0].toFixed(4)}<br/>${yLabel}: ${value[1].toFixed(4)}`;
}

function buildEvenIntegerTicks(
  first: number,
  last: number,
  tickCount = 6,
): { min: number; max: number; interval: number } {
  const min = Math.floor(Math.min(first, last));
  const max = Math.ceil(Math.max(first, last));
  if (min === max) return { min: min - 1, max: max + 1, interval: 1 };
  const interval = Math.max(1, Math.round((max - min) / Math.max(1, tickCount - 1)));
  return { min, max, interval };
}

/** Pick a readable axis interval that keeps tick labels from overlapping. */
function buildAdaptiveTickInterval(min: number, max: number, maxTickCount = 6): number {
  const range = max - min;
  if (range <= 0) return 1;
  const raw = range / Math.max(1, maxTickCount - 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  let nice: number;
  if (normalized <= 1) nice = 1;
  else if (normalized <= 2) nice = 2;
  else if (normalized <= 5) nice = 5;
  else nice = 10;
  return nice * magnitude;
}

/** CIR stem chart: vertical stems per delay with markers; x-axis ticks every 100 ns. */
export function buildRayCirChartOption(
  vm: RayChannelChartVm,
  theme: RayChartTheme = 'dark',
): Record<string, unknown> {
  const palette = RAY_CHART_PALETTE[theme];
  const axisStyle = rayChartAxisStyle(theme);
  const points = rayChartPoints(vm);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const xMin = Math.floor(Math.min(...xs) / 100) * 100;
  const xMax = Math.max(xMin + 100, Math.ceil(Math.max(...xs) / 100) * 100);
  const xInterval = buildAdaptiveTickInterval(xMin, xMax, 6);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const yPad = (yMax - yMin) * 0.05 || 1;
  const yBase = yMin - yPad;

  return {
    backgroundColor: 'transparent',
    title: {
      text: vm.title,
      left: 'center',
      textStyle: { color: palette.title, fontSize: 13 },
    },
    grid: RAY_CHART_GRID,
    tooltip: {
      trigger: 'item',
      formatter: (params: { value?: [number, number] }) => {
        const value = params?.value;
        if (!value) return '';
        return rayChartTooltip4(value, vm.xLabel, vm.yLabel);
      },
    },
    xAxis: {
      type: 'value',
      min: xMin,
      max: xMax,
      interval: xInterval,
      name: vm.xLabel,
      ...RAY_CHART_X_AXIS_NAME,
      ...axisStyle,
      splitLine: { show: false },
      minorSplitLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: yBase,
      max: yMax + yPad,
      name: vm.yLabel,
      ...RAY_CHART_Y_AXIS_NAME,
      ...axisStyle,
      axisLabel: rayChartYAxisLabel(theme),
      splitLine: { lineStyle: { color: palette.splitLine } },
    },
    series: [
      {
        type: 'custom',
        renderItem: (
          _params: unknown,
          api: {
            value: (index: number) => number;
            coord: (value: [number, number]) => [number, number];
          },
        ) => {
          const x = api.value(0);
          const y = api.value(1);
          const top = api.coord([x, y]);
          const base = api.coord([x, yBase]);
          return {
            type: 'group',
            children: [
              {
                type: 'line',
                shape: {
                  x1: top[0],
                  y1: base[1],
                  x2: top[0],
                  y2: top[1],
                },
                style: { stroke: RAY_CHART_LINE_COLOR, lineWidth: 1 },
              },
              {
                type: 'circle',
                shape: { cx: top[0], cy: top[1], r: 4 },
                style: { fill: RAY_CHART_LINE_COLOR },
              },
            ],
          };
        },
        data: points,
        encode: { x: 0, y: 1 },
      },
    ],
  };
}

/** CFR line chart: y-axis zoomed to data range; x-axis integer ticks from first to last value. */
export function buildRayCfrChartOption(
  vm: RayChannelChartVm,
  theme: RayChartTheme = 'dark',
): Record<string, unknown> {
  const palette = RAY_CHART_PALETTE[theme];
  const axisStyle = rayChartAxisStyle(theme);
  const points = rayChartPoints(vm);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const { min: xMin, max: xMax, interval: xInterval } = buildEvenIntegerTicks(xs[0], xs[xs.length - 1]);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const yPad = Math.max(0.5, (yMax - yMin) * 0.1);

  return {
    backgroundColor: 'transparent',
    title: {
      text: vm.title,
      left: 'center',
      textStyle: { color: palette.title, fontSize: 13 },
    },
    grid: RAY_CHART_GRID,
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ value?: [number, number] }> | { value?: [number, number] }) => {
        const item = Array.isArray(params) ? params[0] : params;
        const value = item?.value;
        if (!value) return '';
        return rayChartTooltip4(value, vm.xLabel, vm.yLabel);
      },
    },
    xAxis: {
      type: 'value',
      min: xMin,
      max: xMax,
      interval: xInterval,
      name: vm.xLabel,
      ...RAY_CHART_X_AXIS_NAME,
      ...axisStyle,
      splitLine: { show: false },
      minorSplitLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: yMin - yPad,
      max: yMax + yPad,
      scale: true,
      name: vm.yLabel,
      ...RAY_CHART_Y_AXIS_NAME,
      ...axisStyle,
      axisLabel: rayChartYAxisLabel(theme),
      splitLine: { lineStyle: { color: palette.splitLine } },
    },
    series: [
      {
        type: 'line',
        data: points,
        showSymbol: yMin === yMax && xs.every((x) => x === xs[0]),
        symbol: 'circle',
        itemStyle: { color: RAY_CHART_LINE_COLOR },
        lineStyle: { width: 2, color: RAY_CHART_LINE_COLOR },
      },
    ],
  };
}

/** Assign palette index per path item for segment coloring. */
export function resolveRayPathColorIndex(
  segment: Record<string, unknown>,
  items: unknown[],
  fallbackIndex: number,
): number {
  const segTx = segment['tx'];
  const segRx = segment['rx'];
  if (segTx != null || segRx != null) {
    const idx = items.findIndex((raw) => {
      if (!raw || typeof raw !== 'object') return false;
      const item = raw as Record<string, unknown>;
      const txMatch = segTx == null || String(item['tx']) === String(segTx);
      const rxMatch = segRx == null || String(item['rx']) === String(segRx);
      return txMatch && rxMatch;
    });
    if (idx >= 0) return idx;
  }

  const startKey = coordKey(segment['start']);
  const endKey = coordKey(segment['end']);
  if (startKey && endKey) {
    const idx = items.findIndex((raw) => {
      if (!raw || typeof raw !== 'object') return false;
      const points = (raw as Record<string, unknown>)['points'];
      if (!Array.isArray(points) || points.length < 2) return false;
      const first = coordKey(points[0]);
      const last = coordKey(points[points.length - 1]);
      return first === startKey && last === endKey;
    });
    if (idx >= 0) return idx;
  }

  const pathIndex = Number(segment['pathIndex'] ?? segment['pathId'] ?? segment['itemIndex']);
  if (Number.isFinite(pathIndex) && pathIndex >= 0) return pathIndex;

  return fallbackIndex;
}

export const RAY_PATH_PALETTE: Array<[number, number, number]> = [
  [0.2, 0.75, 1],
  [1, 0.55, 0.2],
  [0.45, 1, 0.35],
  [1, 0.35, 0.65],
  [0.85, 0.75, 0.2],
  [0.65, 0.45, 1],
  [0.35, 0.9, 0.85],
  [1, 0.85, 0.4],
];
