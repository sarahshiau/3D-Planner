import {
  heatmapMapKeyForDistributionMode,
  orientHeatmapRawToFieldAxes,
  parseRayTracingSliceHeightOptions,
  resolveProtocolHeatmapLegacyRawMap,
  resolveRayTracingHeatmapLegacyRaw,
  resolveRayTracingSliceIndex,
  resolveResultOutputKey,
  type ResultProtocolKey,
  type ComputeEngineMode,
} from '../../../utils/result-payload.util';
export type DistributionMode = 'rsrp' | 'sinr' | 'ul_rate' | 'dl_rate' | 'coverage';
type CoverageFilter = 'rsrp_minus_120' | 'rsrp_minus_90' | 'sinr_15';
export const FIXED_RANGE_BY_MODE = {
  sinr: { min: 0, max: 28.9 },
  rsrp: { min: -140, max: -40 },
  ul_rate: { min: 0, max: 200 },
  dl_rate: { min: 0, max: 1000 },
} as const;
export const HM_COLORSCALE_COVERAGE_BINARY: any[] = [
  [0.0, '#8c1d18'],
  [1.0, '#34c759'],
];
export const HM_COVERAGE_UNCOVERED_COLOR = '#8c1d18';
export const HM_COVERAGE_BS_PALETTE: readonly string[] = [
  '#34c759',
  '#0a84ff',
  '#ff9f0a',
  '#bf5af2',
  '#ff375f',
  '#64d2ff',
  '#ffd60a',
  '#5e5ce6',
  '#ff6482',
  '#30d158',
  '#ac8e68',
  '#00c7be',
];
export const HM_COLORSCALE_STRONG_RED: any = [
  [0.0, '#1f3cff'],
  [0.1, '#0080ff'],
  [0.2, '#00c8ff'],
  [0.3, '#00ff88'],
  [0.4, '#7fff00'],
  [0.5, '#ffff00'],
  [0.6, '#ffc800'],
  [0.7, '#ff9800'],
  [0.8, '#ff6600'],
  [0.9, '#ff3300'],
  [1.0, '#ff0000'],
];
export const DIST_MODE_META = {
  rsrp: { title: 'RSRP (dBm)', unit: 'dBm', colorscale: HM_COLORSCALE_STRONG_RED },
  sinr: { title: 'SINR (dB)', unit: 'dB', colorscale: HM_COLORSCALE_STRONG_RED },
  ul_rate: { title: 'UL Rate (Mbps)', unit: 'Mbps', colorscale: HM_COLORSCALE_STRONG_RED },
  dl_rate: { title: 'DL Rate (Mbps)', unit: 'Mbps', colorscale: HM_COLORSCALE_STRONG_RED },
} as const;
export const MAX_PLOTLY_HEATMAP_CELLS = 100000;
export interface ResultSelection {
  protocol: ResultProtocolKey;
  engine: ComputeEngineMode;
  sliceHeight: number;
}

export interface HeatmapFrameOptions {
  threshold: string;
  range?: { min: number; max: number };
  useExtractedRange?: boolean;
}
/** Data conversion uses an explicit selection and never changes editor controls. */
export class ResultHeatmapData {
  private readonly DEBUG_HEATMAP = false;
  readonly resultProtocol: ResultProtocolKey;
  readonly computeEngineMode: ComputeEngineMode;
  readonly heatmapSliceHeight: number;
  readonly plotlyHeatmapSliceHeight: number;
  constructor(selection: ResultSelection) {
    this.resultProtocol = selection.protocol;
    this.computeEngineMode = selection.engine;
    this.heatmapSliceHeight = selection.sliceHeight;
    this.plotlyHeatmapSliceHeight = selection.sliceHeight;
  }

  frameCacheKey(mode: DistributionMode, { threshold, range }: HeatmapFrameOptions): string {
    const channel = `${this.resultProtocol}|${this.computeEngineMode}|${mode}`;
    const slice = Number(this.heatmapSliceHeight);
    return mode === 'coverage'
      ? `v7|${channel}|th:${threshold}|slice:${slice}`
      : `v6|${channel}|r:${range?.min ?? 0}:${range?.max ?? 0}|slice:${slice}`;
  }

  selectFrameData(result: unknown, mode: DistributionMode, options: HeatmapFrameOptions) {
    const rayTracing = this.computeEngineMode === 'rayTracing';
    if (mode === 'coverage') {
      const matrix = rayTracing
        ? this.buildRayTracingCoverageHeatmapMatrix(result, options.threshold)
        : this.buildCoverageHeatmapMatrix(result, options.threshold);
      if (!matrix) return null;
      const coverageUsesBsId = 'coverageBsIds' in matrix && matrix.coverageBsIds === true;
      const bs = coverageUsesBsId ? this.collectCoverageBsIds(matrix.z) : null;
      return {
        matrix,
        coverageUsesBsId,
        range: bs ? { min: -0.5, max: bs.maxId + 0.5 } : { min: 0, max: 1 },
        plot: {
          colorscale: bs
            ? this.buildDiscreteCoverageBsColorscale(bs.maxId, bs.uniqueIds)
            : HM_COLORSCALE_COVERAGE_BINARY,
          zsmooth: false as const,
        },
        source: rayTracing
          ? 'getHeatmap.rayTracing.radioMap (coverage derived)'
          : 'backend coverageMap (renderBackendHeatmapFromCompleteCalcResult)',
      };
    }

    const ray = rayTracing
      ? resolveRayTracingHeatmapLegacyRaw(
          result,
          mode,
          resolveRayTracingSliceIndex(result, this.heatmapSliceHeight),
        )
      : null;
    let raw = rayTracing ? ray?.raw : this.getBackendHeatmapSourceByMode(result, mode);
    if (!rayTracing && mode === 'sinr' && !raw?.length) raw = this.pickLegacySinrRawMapFromResult(result);
    const matrix = this.extractBackendHeatmapMatrix(raw, result, rayTracing);
    if (!matrix) return null;
    if (ray && Number.isFinite(ray.min) && Number.isFinite(ray.max) && ray.min < ray.max) {
      matrix.min = ray.min;
      matrix.max = ray.max;
    }
    const range = !rayTracing && options.useExtractedRange ? undefined : options.range;
    const source = rayTracing
      ? 'getHeatmap.rayTracing.radioMap'
      : mode === 'sinr' || mode === 'rsrp'
        ? `backend ${this.resultProtocol} ${heatmapMapKeyForDistributionMode(mode, this.resultProtocol)}`
        : `backend ${mode === 'dl_rate' ? 'dlThroughputMap' : 'ulThroughputMap'} (renderBackendHeatmapFromCompleteCalcResult)`;
    return {
      matrix,
      range: range ?? { min: matrix.min, max: matrix.max },
      coverageUsesBsId: false,
      plot: {},
      source,
    };
  }
  private parseBackendZValues(raw: unknown): number[] {
    if (Array.isArray(raw)) {
      return raw.map(Number).filter((n) => Number.isFinite(n));
    }
    if (typeof raw === 'string' && raw.trim() !== '') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(Number).filter((n) => Number.isFinite(n));
        }
      } catch (err) {
        if (this.DEBUG_HEATMAP) {
          console.warn('[HEATMAP][Z_LEVELS] failed to parse zValue', raw, err);
        }
      }
    }
    return [];
  }
  private resolveHeatmapZIndex(zLevels: number[], sliceHeight: number): number {
    const exact = zLevels.findIndex((v) => Number(v) === Number(sliceHeight));
    if (exact >= 0) return exact;
    const fuzzy = zLevels.findIndex((v) => Math.abs(Number(v) - Number(sliceHeight)) < 1e-6);
    if (fuzzy >= 0) return fuzzy;
    return 0;
  }
  extractBackendHeatmapMatrix(
    rawMap: any,
    result: any,
    skipOrient = false,
  ): {
    z: (number | null)[][];
    nx: number;
    nz: number;
    cellSize: number;
    sliceY: number;
    width: number;
    height: number;
    min: number;
    max: number;
  } | null {
    if (rawMap == null || !Array.isArray(rawMap) || rawMap.length === 0) {
      return null;
    }
    const inputMeta = result?.input ?? result ?? {};
    const resolutionNum = Number(inputMeta?.resolution ?? inputMeta?.map?.resolution) || 1;
    const cellSizeForOrient = Number.isFinite(resolutionNum) && resolutionNum > 0 ? resolutionNum : 1;
    const widthMetaForOrient = Number(inputMeta?.width ?? inputMeta?.map?.length);
    const heightMetaForOrient = Number(inputMeta?.height ?? inputMeta?.map?.width);
    // skipOrient=true means the caller already guarantees raw[fieldX][fieldY] with bottom-left
    // origin (ray tracing backend always sends this layout — no per-slice guessing needed).
    const orientedRawMap = skipOrient
      ? (rawMap as any[][])
      : orientHeatmapRawToFieldAxes(
          rawMap as any[][],
          widthMetaForOrient,
          heightMetaForOrient,
          cellSizeForOrient,
        );
    // Step 1: dimensions (iterative). Backend layout: raw[i][j] where i = X-axis, j = Z-axis.
    const nx_raw = orientedRawMap.length;
    let nz_raw = 0;
    for (let i = 0; i < nx_raw; i++) {
      const row = orientedRawMap[i];
      const len = Array.isArray(row) ? row.length : 0;
      if (len > nz_raw) nz_raw = len;
    }
    if (nx_raw <= 0 || nz_raw <= 0) {
      return null;
    }
    // Step 1.5: z-level — ray tracing passes a pre-sliced 2D grid; pathloss may still be 3D per cell.
    const zLevels = this.parseBackendZValues(result?.input?.zValue);
    const zIndex = skipOrient ? -1 : this.resolveHeatmapZIndex(zLevels, this.heatmapSliceHeight);
    // Step 2: parse cells.
    // Backend layout: raw[x][y], origin bottom-left. Plotly needs z[y][x] (row=y, col=x).
    const parsed: (number | null)[][] = new Array(nx_raw);
    for (let i = 0; i < nx_raw; i++) {
      const row = orientedRawMap[i];
      const safeRow = Array.isArray(row) ? row : [];
      const outRow: (number | null)[] = new Array(nz_raw);
      for (let j = 0; j < nz_raw; j++) {
        if (j < safeRow.length) {
          const cell = safeRow[j];
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            outRow[j] = cell;
          } else if (!skipOrient && Array.isArray(cell)) {
            const picked = cell[zIndex];
            const num = picked == null ? NaN : Number(picked);
            outRow[j] = Number.isFinite(num) ? num : null;
          } else {
            const num = cell == null ? NaN : Number(cell);
            outRow[j] = Number.isFinite(num) ? num : null;
          }
        } else {
          outRow[j] = null;
        }
      }
      parsed[i] = outRow;
    }
    // Step 3: raw[x][y] → z[y][x] for Plotly (row=field-Y, col=field-X); same for every slice.
    const z: (number | null)[][] = new Array(nz_raw);
    for (let j = 0; j < nz_raw; j++) {
      const zRow: (number | null)[] = new Array(nx_raw);
      for (let i = 0; i < nx_raw; i++) {
        zRow[i] = parsed[i]?.[j] ?? null;
      }
      z[j] = zRow;
    }
    const nz = nz_raw;
    const nx = nx_raw;
    if (nz <= 0 || nx <= 0) {
      return null;
    }
    // Min/max without spread (Math.min(...hugeArray) overflows the call stack).
    let min = 0;
    let max = 0;
    let hasFinite = false;
    for (let j = 0; j < nz; j++) {
      const row = z[j];
      for (let i = 0; i < nx; i++) {
        const v = row[i];
        if (v != null && Number.isFinite(v)) {
          if (!hasFinite) {
            min = v;
            max = v;
            hasFinite = true;
          } else {
            if (v < min) min = v;
            if (v > max) max = v;
          }
        }
      }
    }
    if (!hasFinite) {
      min = 0;
      max = 0;
    }
    const cellSize = cellSizeForOrient;
    const sliceY = skipOrient
      ? Number(this.heatmapSliceHeight)
      : Number.isFinite(zLevels[zIndex])
        ? zLevels[zIndex]
        : Number(this.plotlyHeatmapSliceHeight) || 1.5;
    const widthMeta = Number(inputMeta?.width ?? inputMeta?.map?.length);
    const heightMeta = Number(inputMeta?.height ?? inputMeta?.map?.width);
    const resolvedWidth = Number.isFinite(widthMeta) ? widthMeta : nx * cellSize;
    const resolvedHeight = Number.isFinite(heightMeta) ? heightMeta : nz * cellSize;
    if (this.DEBUG_HEATMAP) {
    }
    return {
      z,
      nx,
      nz,
      cellSize,
      sliceY,
      width: resolvedWidth,
      height: resolvedHeight,
      min,
      max,
    };
  }
  buildRayTracingCoverageHeatmapMatrix(
    result: any,
    threshold: string,
  ): {
    z: (number | null)[][];
    nx: number;
    nz: number;
    cellSize: number;
    sliceY: number;
    width: number;
    height: number;
    min: number;
    max: number;
  } | null {
    const th: CoverageFilter =
      threshold === 'rsrp_minus_90' || threshold === 'sinr_15' || threshold === 'rsrp_minus_120'
        ? threshold
        : 'rsrp_minus_120';
    const metricMode = th === 'sinr_15' ? 'sinr' : 'rsrp';
    const rtSliceIndex = resolveRayTracingSliceIndex(result, this.heatmapSliceHeight);
    const section = resolveRayTracingHeatmapLegacyRaw(result, metricMode, rtSliceIndex);
    if (!section?.raw?.length) {
      console.warn('[HEATMAP][RAY_TRACING_COVERAGE] missing radioMap section', { threshold: th });
      return null;
    }
    // Ray tracing data: backend always sends raw[fieldX][fieldY], bottom-left origin → skipOrient.
    const metricExtracted = this.extractBackendHeatmapMatrix(section.raw, result, true);
    if (!metricExtracted) return null;
    const { z: zMetric, nx, nz } = metricExtracted;
    const zOut: (number | null)[][] = [];
    for (let j = 0; j < nz; j++) {
      const row: (number | null)[] = [];
      for (let i = 0; i < nx; i++) {
        const v = zMetric[j]?.[i];
        if (v == null || !Number.isFinite(Number(v))) {
          row.push(null);
          continue;
        }
        const vn = Number(v);
        let covered: boolean;
        if (th === 'sinr_15') {
          covered = vn >= 15;
        } else if (th === 'rsrp_minus_90') {
          covered = vn >= -90;
        } else {
          covered = vn >= -120;
        }
        row.push(covered ? 1 : 0);
      }
      zOut.push(row);
    }
    return {
      z: zOut,
      nx,
      nz,
      cellSize: metricExtracted.cellSize,
      sliceY: metricExtracted.sliceY,
      width: metricExtracted.width,
      height: metricExtracted.height,
      min: 0,
      max: 1,
    };
  }
  buildDiscreteCoverageBsColorscale(maxId: number, uniqueIds: number[]): Array<[number, string]> {
    const count = Math.max(1, Math.round(maxId) + 1);
    if (count <= 1) {
      return [
        [0, HM_COVERAGE_UNCOVERED_COLOR],
        [1, HM_COVERAGE_UNCOVERED_COLOR],
      ];
    }
    const palette = HM_COVERAGE_BS_PALETTE;
    const bands: {
      id: number;
      color: string;
    }[] = [{ id: 0, color: HM_COVERAGE_UNCOVERED_COLOR }];
    uniqueIds.forEach((id, idx) => {
      if (id >= 1 && id <= maxId) {
        bands.push({ id, color: palette[idx % palette.length] });
      }
    });
    const stops: Array<[number, string]> = [];
    const eps = 1 / (count * 1000);
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      const t0 = band.id / count;
      const t1 = (band.id + 1) / count;
      const prev = stops.length > 0 ? stops[stops.length - 1][0] : -1;
      const start = Math.min(1, Math.max(t0, prev + eps));
      stops.push([start, band.color]);
      const isLast = b === bands.length - 1;
      const end = isLast ? 1 : Math.min(1, t1 - eps);
      if (end > start) {
        stops.push([end, band.color]);
      }
    }
    return stops;
  }
  collectCoverageBsIds(z: (number | null)[][]): {
    maxId: number;
    uniqueIds: number[];
  } | null {
    const seen = new Set<number>();
    let maxId = 0;
    for (const row of z) {
      if (!row) continue;
      for (const v of row) {
        if (v == null || !Number.isFinite(v)) continue;
        const id = Math.round(v);
        if (id < 1) continue;
        seen.add(id);
        if (id > maxId) maxId = id;
      }
    }
    if (maxId < 1 || seen.size === 0) return null;
    return { maxId, uniqueIds: [...seen].sort((a, b) => a - b) };
  }
  buildCoverageHeatmapFromCoverageMap(result: any): {
    z: (number | null)[][];
    nx: number;
    nz: number;
    cellSize: number;
    sliceY: number;
    width: number;
    height: number;
    min: number;
    max: number;
    coverageBsIds: true;
  } | null {
    const rawMap = this.getBackendHeatmapSourceByMode(result, 'coverage');
    if (!rawMap) return null;
    const metricExtracted = this.extractBackendHeatmapMatrix(rawMap, result);
    if (!metricExtracted) return null;
    const { z: zMetric, nx, nz } = metricExtracted;
    const zOut: (number | null)[][] = [];
    for (let j = 0; j < nz; j++) {
      const row: (number | null)[] = [];
      for (let i = 0; i < nx; i++) {
        const v = zMetric[j]?.[i];
        if (v == null || !Number.isFinite(Number(v))) {
          row.push(0);
          continue;
        }
        const id = Math.round(Number(v));
        row.push(id >= 1 ? id : 0);
      }
      zOut.push(row);
    }
    return {
      z: zOut,
      nx,
      nz,
      cellSize: metricExtracted.cellSize,
      sliceY: metricExtracted.sliceY,
      width: metricExtracted.width,
      height: metricExtracted.height,
      min: 0,
      max: 1,
      coverageBsIds: true,
    };
  }
  buildCoverageHeatmapMatrix(
    result: any,
    threshold: string,
  ): {
    z: (number | null)[][];
    nx: number;
    nz: number;
    cellSize: number;
    sliceY: number;
    width: number;
    height: number;
    min: number;
    max: number;
    coverageBsIds?: boolean;
  } | null {
    const fromCoverageMap = this.buildCoverageHeatmapFromCoverageMap(result);
    if (fromCoverageMap) {
      return fromCoverageMap;
    }
    const th: CoverageFilter =
      threshold === 'rsrp_minus_90' || threshold === 'sinr_15' || threshold === 'rsrp_minus_120'
        ? threshold
        : 'rsrp_minus_120';
    const out = this.getActiveProtocolOutput(result);
    const isWifi = this.resultProtocol === 'Wi-Fi';
    const qualityKey = isWifi ? 'snrMap' : 'sinrMap';
    const strengthKey = isWifi ? 'rssiMap' : 'rsrpMap';
    const qualityMap = out?.[qualityKey] ?? out?.sinrMap;
    const strengthMap = out?.[strengthKey] ?? out?.rsrpMap;
    const hasQualityMap = Array.isArray(qualityMap) && qualityMap.length > 0;
    const hasStrengthMap = Array.isArray(strengthMap) && strengthMap.length > 0;
    let metricExtracted: ReturnType<ResultHeatmapData['extractBackendHeatmapMatrix']> | null = null;
    if (th === 'sinr_15') {
      if (!hasQualityMap) {
        if (this.DEBUG_HEATMAP) {
          console.warn('[HEATMAP][COVERAGE_BUILD] sinr_15 requires quality map', { qualityKey });
        }
        return null;
      }
      metricExtracted = this.extractBackendHeatmapMatrix(qualityMap, result);
    } else {
      if (!hasStrengthMap) {
        if (this.DEBUG_HEATMAP) {
          console.warn('[HEATMAP][COVERAGE_BUILD] strength thresholds require strength map', {
            strengthKey,
          });
        }
        return null;
      }
      metricExtracted = this.extractBackendHeatmapMatrix(strengthMap, result);
    }
    if (!metricExtracted) {
      return null;
    }
    const { z: zMetric, nx, nz } = metricExtracted;
    const zOut: (number | null)[][] = [];
    let coveredCount = 0;
    let uncoveredCount = 0;
    let nullCount = 0;
    for (let j = 0; j < nz; j++) {
      const row: (number | null)[] = [];
      for (let i = 0; i < nx; i++) {
        const v = zMetric[j]?.[i];
        if (v == null || !Number.isFinite(Number(v))) {
          row.push(null);
          nullCount++;
          continue;
        }
        const vn = Number(v);
        let covered: boolean;
        if (th === 'sinr_15') {
          covered = vn >= 15;
        } else if (th === 'rsrp_minus_90') {
          covered = vn >= -90;
        } else {
          covered = vn >= -120;
        }
        if (covered) {
          row.push(1);
          coveredCount++;
        } else {
          row.push(0);
          uncoveredCount++;
        }
      }
      zOut.push(row);
    }
    return {
      z: zOut,
      nx,
      nz,
      cellSize: metricExtracted.cellSize,
      sliceY: metricExtracted.sliceY,
      width: metricExtracted.width,
      height: metricExtracted.height,
      min: 0,
      max: 1,
    };
  }
  downsampleHeatmapMatrixForDisplay(
    matrix: (number | null)[][],
    maxCells: number,
  ): {
    displayMatrix: (number | null)[][];
    displayNx: number;
    displayNz: number;
    rowStep: number;
    colStep: number;
    applied: boolean;
  } {
    const rawNz = matrix.length;
    const rawNx = rawNz > 0 ? (matrix[0]?.length ?? 0) : 0;
    const total = rawNz * rawNx;
    if (total <= maxCells || rawNz <= 0 || rawNx <= 0) {
      return {
        displayMatrix: matrix,
        displayNx: rawNx,
        displayNz: rawNz,
        rowStep: 1,
        colStep: 1,
        applied: false,
      };
    }
    const scale = Math.sqrt(total / maxCells);
    let targetNz = Math.max(1, Math.ceil(rawNz / scale));
    let targetNx = Math.max(1, Math.ceil(rawNx / scale));
    while (targetNz * targetNx > maxCells) {
      if (targetNx >= targetNz && targetNx > 1) {
        targetNx--;
      } else if (targetNz > 1) {
        targetNz--;
      } else {
        break;
      }
    }
    const rowStep = Math.ceil(rawNz / targetNz);
    const colStep = Math.ceil(rawNx / targetNx);
    const outNz = Math.ceil(rawNz / rowStep);
    const outNx = Math.ceil(rawNx / colStep);
    const displayMatrix: (number | null)[][] = new Array(outNz);
    for (let j = 0; j < outNz; j++) {
      const srcJ = j * rowStep;
      const srcRow = matrix[srcJ] ?? [];
      const row: (number | null)[] = new Array(outNx);
      for (let i = 0; i < outNx; i++) {
        const srcI = i * colStep;
        row[i] = srcRow[srcI] ?? null;
      }
      displayMatrix[j] = row;
    }
    return {
      displayMatrix,
      displayNx: outNx,
      displayNz: outNz,
      rowStep,
      colStep,
      applied: true,
    };
  }
  getBackendHeatmapSourceByMode(
    result: any,
    mode: DistributionMode,
    protocol: ResultProtocolKey = this.resultProtocol,
  ): any[][] | null {
    const mapKey = heatmapMapKeyForDistributionMode(
      mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate' | 'coverage',
      protocol,
    );
    if (!mapKey) {
      return null;
    }
    const raw = resolveProtocolHeatmapLegacyRawMap(result, protocol, mapKey);
    const hasSource = Array.isArray(raw) && raw.length > 0;
    return hasSource ? raw : null;
  }
  pickLegacySinrRawMapFromResult(result: any): any[][] | null {
    const mapKey = heatmapMapKeyForDistributionMode('sinr', this.resultProtocol);
    return mapKey ? resolveProtocolHeatmapLegacyRawMap(result, this.resultProtocol, mapKey) : null;
  }
  parseSliceHeightOptionsFromCompleteCalcResult(result: any): number[] {
    // Ray tracing: values[i] aligns with input.zValue[i] — preserve backend order, no sort/merge.
    if (this.computeEngineMode === 'rayTracing') {
      const rtLevels = parseRayTracingSliceHeightOptions(result);
      if (rtLevels.length > 0) return rtLevels;
    }
    const candidates: number[] = [];
    const activeOut = this.getActiveProtocolOutput(result);
    const rawInputZ = result?.input?.zValue;
    if (typeof rawInputZ === 'string' && rawInputZ.trim() !== '') {
      try {
        const parsed = JSON.parse(rawInputZ);
        if (Array.isArray(parsed)) {
          for (const v of parsed) {
            const n = Number(v);
            if (Number.isFinite(n)) candidates.push(n);
          }
        }
      } catch (err) {
        console.warn('[SliceHeight] failed to parse input.zValue', rawInputZ, err);
      }
    }
    const fieldStats = activeOut?.fieldStatistics?.data;
    if (Array.isArray(fieldStats)) {
      for (const row of fieldStats) {
        const n = Number(row?.zValue);
        if (Number.isFinite(n)) candidates.push(n);
      }
    }
    const subStats = activeOut?.subfieldStatistics;
    if (Array.isArray(subStats)) {
      for (const row of subStats) {
        const n = Number(row?.zValue);
        if (Number.isFinite(n)) candidates.push(n);
      }
    }
    return Array.from(new Set(candidates)).sort((a, b) => a - b);
  }
  getActiveProtocolOutput(result: any): any {
    const res = result;
    if (!res) return null;
    const key = resolveResultOutputKey(this.resultProtocol);
    const output = res?.output;
    const outputByProtocol =
      this.resultProtocol === 'Wi-Fi'
        ? (output?.['Wi-Fi'] ?? output?.WiFi ?? output?.wifi)
        : (output?.['5G'] ?? output?.['5g']);
    return res[key] ?? outputByProtocol ?? null;
  }
}
