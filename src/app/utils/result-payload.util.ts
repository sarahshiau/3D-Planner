/**
 * Normalize v2 TaskOutputPayload + HeatmapPayload for legacy result/heatmap consumers.
 */

export type ResultProtocolKey = '5G' | 'Wi-Fi';

export type TaskOutputMetadata = {
  taskId: string;
  sessionId: string;
  taskName: string;
  result: number | null;
  userId: string;
  groupId: number | null;
  createTime: string;
  finishTime: string | null;
};

/** Resolve task metadata from v2 `metadata` block or legacy flat fields. */
export function resolveTaskOutputMetadata(raw: unknown): TaskOutputMetadata {
  if (!raw || typeof raw !== 'object') {
    return {
      taskId: '',
      sessionId: '',
      taskName: '',
      result: null,
      userId: '',
      groupId: null,
      createTime: '',
      finishTime: null,
    };
  }

  const src = raw as Record<string, unknown>;
  const meta =
    src['metadata'] && typeof src['metadata'] === 'object'
      ? (src['metadata'] as Record<string, unknown>)
      : {};

  const resultRaw = meta['result'] ?? src['result'];
  const resultNum = resultRaw == null ? null : Number(resultRaw);
  const groupRaw = meta['groupId'] ?? src['groupId'];
  const groupNum = groupRaw == null ? null : Number(groupRaw);

  return {
    taskId: String(meta['taskId'] ?? src['taskId'] ?? '').trim(),
    sessionId: String(meta['sessionId'] ?? src['sessionId'] ?? '').trim(),
    taskName: String(meta['taskName'] ?? src['taskName'] ?? '').trim(),
    result: Number.isFinite(resultNum as number) ? (resultNum as number) : null,
    userId: String(meta['userId'] ?? src['userId'] ?? '').trim(),
    groupId: Number.isFinite(groupNum as number) ? (groupNum as number) : null,
    createTime: String(meta['createTime'] ?? src['createTime'] ?? '').trim(),
    finishTime:
      meta['finishTime'] == null && src['finishTime'] == null
        ? null
        : String(meta['finishTime'] ?? src['finishTime'] ?? '').trim() || null,
  };
}

/** Flatten metadata onto root for legacy consumers (`taskId`, `result`, etc.). */
export function flattenTaskOutputMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const meta = resolveTaskOutputMetadata(raw);
  const flat: Record<string, unknown> = { ...src };
  if (meta.taskId) flat['taskId'] = meta.taskId;
  if (meta.sessionId) flat['sessionId'] = meta.sessionId;
  if (meta.taskName) flat['taskName'] = meta.taskName;
  if (meta.result != null) flat['result'] = meta.result;
  if (meta.userId) flat['userId'] = meta.userId;
  if (meta.groupId != null) flat['groupId'] = meta.groupId;
  if (meta.createTime) flat['createTime'] = meta.createTime;
  if (meta.finishTime != null) flat['finishTime'] = meta.finishTime;
  return flat;
}

export type ComputeEngineMode = 'pathLoss' | 'rayTracing';

export type RayTracingRadioMapMetric = 'rss' | 'sinr';

type PerFloorV2Heatmap = Record<string, number[][][] | null> | null | undefined;

/** v2 getHeatmap per-floor `[sliceHeight][x][y]` → legacy `raw[x][z]` (cell may be multi-height array). */
export function convertV2PerFloorHeatmapToLegacyRaw(
  perFloorMap: PerFloorV2Heatmap | any[][],
  preferredFloorId = '1'
): any[][] | null {
  if (perFloorMap == null) return null;

  if (Array.isArray(perFloorMap)) {
    return perFloorMap.length > 0 ? (perFloorMap as any[][]) : null;
  }

  if (typeof perFloorMap !== 'object') return null;

  const floorKey =
    perFloorMap[preferredFloorId] != null
      ? preferredFloorId
      : Object.keys(perFloorMap).find((k) => Array.isArray(perFloorMap[k])) ?? null;
  if (!floorKey) return null;

  const floorData = perFloorMap[floorKey];
  if (!Array.isArray(floorData) || floorData.length === 0) return null;

  const sliceCount = floorData.length;
  const nx = floorData[0]?.length ?? 0;
  if (nx <= 0) return null;
  const nz = floorData[0]?.[0]?.length ?? 0;
  if (nz <= 0) return null;

  const raw: any[][] = new Array(nx);
  for (let x = 0; x < nx; x++) {
    raw[x] = new Array(nz);
    for (let z = 0; z < nz; z++) {
      if (sliceCount === 1) {
        const v = floorData[0]?.[x]?.[z];
        raw[x][z] = v == null ? null : Number(v);
      } else {
        const heights: (number | null)[] = [];
        for (let s = 0; s < sliceCount; s++) {
          const v = floorData[s]?.[x]?.[z];
          heights.push(v == null ? null : Number(v));
        }
        raw[x][z] = heights;
      }
    }
  }
  return raw;
}

export function resolveResultOutputKey(protocol: ResultProtocolKey): '5GOutput' | 'WiFiOutput' {
  return protocol === 'Wi-Fi' ? 'WiFiOutput' : '5GOutput';
}

export function pickProtocolBlock(src: Record<string, unknown> | null, protocol: ResultProtocolKey): unknown {
  if (!src) return undefined;
  if (protocol === '5G') {
    return src['5G'] ?? src['5g'];
  }
  return src['Wi-Fi'] ?? src['WiFi'] ?? src['wifi'];
}

/** Resolve v2 getHeatmap `pathLoss` root (falls back to legacy flat heatmap). */
export function getHeatmapPathLossRoot(heatmap: unknown): Record<string, unknown> | null {
  if (!heatmap || typeof heatmap !== 'object') return null;
  const hm = heatmap as Record<string, unknown>;
  if (hm['pathLoss'] && typeof hm['pathLoss'] === 'object') {
    return hm['pathLoss'] as Record<string, unknown>;
  }
  return hm;
}

/** Ray tracing block from merged `completeCalcResult.heatmap.rayTracing`. */
export function getRayTracingHeatmapBlock(completeRes: unknown): Record<string, unknown> | null {
  if (!completeRes || typeof completeRes !== 'object') return null;
  const heatmap = (completeRes as Record<string, unknown>)['heatmap'];
  if (!heatmap || typeof heatmap !== 'object') return null;
  const rt = (heatmap as Record<string, unknown>)['rayTracing'];
  return rt && typeof rt === 'object' ? (rt as Record<string, unknown>) : null;
}

/** `output.rayTracing` from completeCalcResult / historyDetail (5G-only; may be null). */
export function getRayTracingOutput(completeRes: unknown): Record<string, unknown> | null {
  if (!completeRes || typeof completeRes !== 'object') return null;
  const src = completeRes as Record<string, unknown>;
  const output =
    src['output'] && typeof src['output'] === 'object'
      ? (src['output'] as Record<string, unknown>)
      : null;
  const rt = output?.['rayTracing'];
  return rt && typeof rt === 'object' ? (rt as Record<string, unknown>) : null;
}

export function isRayTracingOutputAvailable(completeRes: unknown): boolean {
  const rt = getRayTracingOutput(completeRes);
  if (!rt) return false;
  const paths = rt['paths'];
  if (paths && typeof paths === 'object') {
    const items = (paths as Record<string, unknown>)['items'];
    const segments = (paths as Record<string, unknown>)['segments'];
    if (Array.isArray(items) && items.length > 0) return true;
    if (Array.isArray(segments) && segments.length > 0) return true;
  }
  return rt['statusCode'] === '200' || rt['channel'] != null;
}

/** Map distribution mode → rayTracing radioMap metric key. */
export function rayTracingMetricForDistributionMode(
  mode: HeatmapDistributionModeKey
): RayTracingRadioMapMetric {
  if (mode === 'rsrp') return 'rss';
  return 'sinr';
}

function readHeatmapSliceCell(
  slice: unknown[],
  x: number,
  z: number,
  layout: 'xz' | 'zx'
): number | null {
  const v =
    layout === 'xz'
      ? (slice[x] as unknown[] | undefined)?.[z]
      : (slice[z] as unknown[] | undefined)?.[x];
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Transpose raw[x][z] when first storage axis is field-Y instead of field-X. */
export function transposeHeatmapRawXZ(raw: any[][]): any[][] {
  const outer = raw.length;
  const inner = Array.isArray(raw[0]) ? raw[0].length : 0;
  if (outer <= 0 || inner <= 0) return raw;
  const out: any[][] = new Array(inner);
  for (let x = 0; x < inner; x++) {
    out[x] = new Array(outer);
    for (let z = 0; z < outer; z++) {
      out[x][z] = raw[z]?.[x];
    }
  }
  return out;
}

/**
 * Ensure raw[x][z]: x aligns with input.width, z with input.height (field bottom-left origin).
 */
export function orientHeatmapRawToFieldAxes(
  rawMap: any[][],
  fieldWidth: unknown,
  fieldHeight: unknown,
  cellSize: number
): any[][] {
  if (!Array.isArray(rawMap) || rawMap.length === 0) return rawMap;

  const w = Number(fieldWidth);
  const h = Number(fieldHeight);
  const res = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 1;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return rawMap;

  const len0 = rawMap.length;
  const len1 = Array.isArray(rawMap[0]) ? rawMap[0].length : 0;
  if (len0 <= 0 || len1 <= 0) return rawMap;

  const expNx = Math.round(w / res);
  const expNz = Math.round(h / res);
  const tol = Math.max(2, Math.floor(Math.min(expNx, expNz) * 0.05));

  const direct = Math.abs(len0 - expNx) <= tol && Math.abs(len1 - expNz) <= tol;
  const swapped = Math.abs(len0 - expNz) <= tol && Math.abs(len1 - expNx) <= tol;

  if (swapped && !direct) {
    return transposeHeatmapRawXZ(rawMap);
  }
  return rawMap;
}

/**
 * Parse `input.zValue` height levels in backend order (= radioMap `values[]` index order).
 */
export function parseBackendZValueLevels(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return raw.map(Number).filter((n) => Number.isFinite(n));
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(Number).filter((n) => Number.isFinite(n));
      }
    } catch {
      /* ignore */
    }
  }
  return [];
}

/** Ray-tracing slice-height options: preserve backend `zValue` order (do not sort). */
export function parseRayTracingSliceHeightOptions(completeRes: unknown): number[] {
  const input =
    completeRes && typeof completeRes === 'object'
      ? (completeRes as Record<string, unknown>)['input']
      : null;
  const zRaw =
    input && typeof input === 'object'
      ? (input as Record<string, unknown>)['zValue']
      : null;
  return parseBackendZValueLevels(zRaw);
}

function rayTracingRadioMapValuesLength(completeRes: unknown): number {
  const rtBlock = getRayTracingHeatmapBlock(completeRes);
  const radioMap =
    rtBlock?.['radioMap'] && typeof rtBlock['radioMap'] === 'object'
      ? (rtBlock['radioMap'] as Record<string, unknown>)
      : null;
  if (!radioMap) return 0;
  for (const key of ['sinr', 'rss'] as const) {
    const section = radioMap[key];
    if (!section || typeof section !== 'object') continue;
    const values = (section as Record<string, unknown>)['values'];
    if (Array.isArray(values) && values.length > 0) return values.length;
  }
  return 0;
}

/**
 * Map UI sliceHeight → `radioMap.*.values` index.
 * Contract: `values[i]` aligns with `input.zValue[i]` (same order, bottom-left origin).
 */
export function resolveRayTracingSliceIndex(
  completeRes: unknown,
  sliceHeight: number
): number {
  const input =
    completeRes && typeof completeRes === 'object'
      ? (completeRes as Record<string, unknown>)['input']
      : null;
  const zRaw =
    input && typeof input === 'object'
      ? (input as Record<string, unknown>)['zValue']
      : null;
  const zLevels = parseBackendZValueLevels(zRaw);
  const target = Number(sliceHeight);
  const valuesLen = rayTracingRadioMapValuesLength(completeRes);

  if (!Number.isFinite(target) || zLevels.length === 0) {
    console.log('[HEATMAP][RT_SLICE_INDEX]', {
      sliceHeight: target,
      zLevels,
      valuesLen,
      resolvedIndex: 0,
      reason: 'empty-zLevels-or-invalid-target',
    });
    return 0;
  }

  let idx = zLevels.findIndex((v) => Number(v) === target);
  let matchMode: 'exact' | 'fuzzy' | 'fallback-0' = 'exact';
  if (idx < 0) {
    idx = zLevels.findIndex((v) => Math.abs(Number(v) - target) < 0.05);
    matchMode = 'fuzzy';
  }
  if (idx < 0) {
    console.warn('[HEATMAP][RT_SLICE_INDEX] sliceHeight not in input.zValue; fallback 0', {
      sliceHeight: target,
      zLevels,
    });
    idx = 0;
    matchMode = 'fallback-0';
  }

  if (valuesLen > 0 && idx >= valuesLen) {
    console.warn('[HEATMAP][RT_SLICE_INDEX] zIndex clamped to values.length - 1', {
      zIndex: idx,
      valuesLen,
      sliceHeight: target,
    });
    idx = valuesLen - 1;
  }

  console.log('[HEATMAP][RT_SLICE_INDEX]', {
    sliceHeight: target,
    zLevels,
    valuesLen,
    resolvedIndex: idx,
    matchMode,
  });

  return idx;
}

/**
 * Backend contract (RadioMapSection): `values[slice][x][y]`, shape `[S, X, Y]`.
 * Index 0 along x and y = field bottom-left origin (0,0). No transpose or orientation guessing.
 */
export function convertRayTracingSliceToLegacyRaw(
  slice: unknown[],
  _shape?: unknown,
  _diagTag?: string
): any[][] | null {
  if (!Array.isArray(slice) || slice.length === 0) return null;

  const dimX = slice.length;
  const dimY = Array.isArray(slice[0]) ? (slice[0] as unknown[]).length : 0;
  if (dimX <= 0 || dimY <= 0) return null;

  const raw: any[][] = new Array(dimX);
  for (let x = 0; x < dimX; x++) {
    raw[x] = new Array(dimY);
    const row = slice[x] as unknown[] | undefined;
    for (let y = 0; y < dimY; y++) {
      const cell = row?.[y];
      if (cell == null) {
        raw[x][y] = null;
        continue;
      }
      const n = Number(cell);
      raw[x][y] = Number.isFinite(n) ? n : null;
    }
  }
  return raw;
}

/**
 * Convert `[slice][x][y]` (or `[slice][y][x]`) to legacy `raw[x][z]`.
 * Index 0 along x/z = field bottom-left origin (0,0).
 */
export function convertHeatmapSliceToLegacyRaw(
  slice: unknown[],
  shape?: unknown
): any[][] | null {
  if (!Array.isArray(slice) || slice.length === 0) return null;

  const actualRows = slice.length;
  const actualCols = Array.isArray(slice[0]) ? (slice[0] as unknown[]).length : 0;
  if (actualRows <= 0 || actualCols <= 0) return null;

  let dimX = actualRows;
  let dimZ = actualCols;
  if (Array.isArray(shape) && shape.length >= 3) {
    const shapeX = Number(shape[1]);
    const shapeZ = Number(shape[2]);
    if (Number.isFinite(shapeX) && shapeX > 0) dimX = shapeX;
    if (Number.isFinite(shapeZ) && shapeZ > 0) dimZ = shapeZ;
  }

  const storedAsXZ = actualRows === dimX && actualCols === dimZ;
  const storedAsZX = actualRows === dimZ && actualCols === dimX;
  const layout: 'xz' | 'zx' = storedAsZX && !storedAsXZ ? 'zx' : 'xz';
  if (dimX <= 0 || dimZ <= 0) return null;

  const raw: any[][] = new Array(dimX);
  for (let x = 0; x < dimX; x++) {
    raw[x] = new Array(dimZ);
    for (let z = 0; z < dimZ; z++) {
      if (storedAsXZ || storedAsZX) {
        raw[x][z] = readHeatmapSliceCell(slice, x, z, layout);
      } else {
        const fallback =
          (slice[x] as unknown[] | undefined)?.[z] ??
          (slice[z] as unknown[] | undefined)?.[x];
        raw[x][z] =
          fallback == null
            ? null
            : Number.isFinite(Number(fallback))
              ? Number(fallback)
              : null;
      }
    }
  }
  return raw;
}

/**
 * Convert rayTracing `radioMap.rss|sinr` section (`values` = [slice][x][y]) to legacy raw[x][z].
 */
export function convertRayTracingRadioMapSectionToLegacyRaw(
  section: unknown,
  sliceIndex = 0
): { raw: any[][]; min: number; max: number; title: string; unit: string } | null {
  if (!section || typeof section !== 'object') return null;
  const sec = section as Record<string, unknown>;
  const values = sec['values'];
  if (!Array.isArray(values) || values.length === 0) return null;

  const sliceIdx = Math.max(0, Math.min(sliceIndex, values.length - 1));
  const slice = values[sliceIdx];
  if (!Array.isArray(slice) || slice.length === 0) return null;

  const raw = convertRayTracingSliceToLegacyRaw(slice, sec['shape']);
  if (!raw) return null;

  console.log('[HEATMAP][RT_SLICE_RESOLVED]', {
    requestedSliceIndex: sliceIndex,
    actualSliceIndex: sliceIdx,
    valuesLength: values.length,
    sectionTitle: sec['title'],
    sectionUnit: sec['unit'],
    shape: sec['shape'],
    rawDims: { x: raw.length, z: raw[0]?.length ?? 0 },
    requestedIndexClampedToLastSlice:
      sliceIndex > sliceIdx ? `WARNING: requested ${sliceIndex} > valuesLen-1=${values.length - 1}` : 'ok',
  });

  const min = Number(sec['min']);
  const max = Number(sec['max']);
  return {
    raw,
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : 1,
    title: String(sec['title'] ?? ''),
    unit: String(sec['unit'] ?? 'dB'),
  };
}

export function resolveRayTracingHeatmapLegacyRaw(
  completeRes: unknown,
  mode: HeatmapDistributionModeKey,
  sliceIndex = 0
): { raw: any[][]; min: number; max: number; title: string; unit: string } | null {
  const rtBlock = getRayTracingHeatmapBlock(completeRes);
  const radioMap =
    rtBlock?.['radioMap'] && typeof rtBlock['radioMap'] === 'object'
      ? (rtBlock['radioMap'] as Record<string, unknown>)
      : null;
  if (!radioMap) return null;

  const metric = rayTracingMetricForDistributionMode(mode);
  const section = radioMap[metric];
  return convertRayTracingRadioMapSectionToLegacyRaw(section, sliceIndex);
}

/** Per-protocol block from merged `completeCalcResult.heatmap` (v2 getHeatmap). */
export function getProtocolHeatmapBlock(
  completeRes: unknown,
  protocol: ResultProtocolKey
): Record<string, unknown> | null {
  if (!completeRes || typeof completeRes !== 'object') return null;
  const heatmap = (completeRes as Record<string, unknown>)['heatmap'];
  if (!heatmap || typeof heatmap !== 'object') return null;
  const pathLossRoot = getHeatmapPathLossRoot(heatmap);
  const block = pickProtocolBlock(pathLossRoot, protocol);
  return block && typeof block === 'object' ? (block as Record<string, unknown>) : null;
}

export type HeatmapLegacyMapKey =
  | 'sinrMap'
  | 'rsrpMap'
  | 'snrMap'
  | 'rssiMap'
  | 'dlThroughputMap'
  | 'ulThroughputMap'
  | 'coverageMap';

export type HeatmapDistributionModeKey = 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate' | 'coverage';

/** Map UI distribution mode → backend heatmap field (protocol-specific for RF metrics). */
export function heatmapMapKeyForDistributionMode(
  mode: HeatmapDistributionModeKey,
  protocol: ResultProtocolKey = '5G'
): HeatmapLegacyMapKey | null {
  switch (mode) {
    case 'sinr':
      return protocol === 'Wi-Fi' ? 'snrMap' : 'sinrMap';
    case 'rsrp':
      return protocol === 'Wi-Fi' ? 'rssiMap' : 'rsrpMap';
    case 'dl_rate':
      return 'dlThroughputMap';
    case 'ul_rate':
      return 'ulThroughputMap';
    case 'coverage':
      return 'coverageMap';
    default:
      return null;
  }
}

function resolveHeatmapBlockField(
  block: Record<string, unknown>,
  mapKey: HeatmapLegacyMapKey
): unknown {
  switch (mapKey) {
    case 'dlThroughputMap':
      return block['dlThroughputMap'] ?? block['throughputMap'];
    case 'snrMap':
      return block['snrMap'] ?? block['sinrMap'];
    case 'rssiMap':
      return block['rssiMap'] ?? block['rsrpMap'];
    case 'sinrMap':
      return block['sinrMap'] ?? block['snrMap'];
    case 'rsrpMap':
      return block['rsrpMap'] ?? block['rssiMap'];
    default:
      return block[mapKey];
  }
}

/** Prefer first floor from task input; fallback `'1'` (v2 getHeatmap floorId key). */
export function resolvePreferredHeatmapFloorId(completeRes: unknown): string {
  if (!completeRes || typeof completeRes !== 'object') return '1';
  const input = (completeRes as Record<string, unknown>)['input'];
  if (!input || typeof input !== 'object') return '1';
  const map = (input as Record<string, unknown>)['map'];
  if (map && typeof map === 'object') {
    const floorInfo = (map as Record<string, unknown>)['floorInfo'];
    if (Array.isArray(floorInfo) && floorInfo.length > 0) {
      const first = floorInfo[0] as Record<string, unknown>;
      const floorId = first?.['floorId'];
      if (floorId != null && String(floorId).trim() !== '') {
        return String(floorId);
      }
    }
  }
  return '1';
}

/**
 * Resolve legacy `raw[x][z]` grid for a protocol + map key.
 * Priority: `completeRes.heatmap['5G'|'Wi-Fi']` (authoritative getHeatmap) → merged `5GOutput`/`WiFiOutput`.
 */
export function resolveProtocolHeatmapLegacyRawMap(
  completeRes: unknown,
  protocol: ResultProtocolKey,
  mapKey: HeatmapLegacyMapKey,
  preferredFloorId?: string
): any[][] | null {
  const floorId = preferredFloorId ?? resolvePreferredHeatmapFloorId(completeRes);

  const heatmapBlock = getProtocolHeatmapBlock(completeRes, protocol);
  if (heatmapBlock) {
    const rawV2 = resolveHeatmapBlockField(heatmapBlock, mapKey);
    const fromHeatmap = convertV2PerFloorHeatmapToLegacyRaw(rawV2 as any, floorId);
    if (fromHeatmap?.length) return fromHeatmap;
  }

  if (!completeRes || typeof completeRes !== 'object') return null;
  const src = completeRes as Record<string, unknown>;
  const outputKey = resolveResultOutputKey(protocol);
  const mergedOut = src[outputKey];
  if (mergedOut && typeof mergedOut === 'object') {
    const mo = mergedOut as Record<string, unknown>;
    const rawLegacy = resolveHeatmapBlockField(mo, mapKey);
    if (Array.isArray(rawLegacy) && rawLegacy.length > 0) {
      return rawLegacy as any[][];
    }
    const converted = convertV2PerFloorHeatmapToLegacyRaw(rawLegacy as any, floorId);
    if (converted?.length) return converted;
  }

  return null;
}

/** UE hover arrays from getHeatmap (`ue.sinr` / `ue.rsrp` / `ue.latency`, index = ueList order). */
export function getProtocolHeatmapUe(
  completeRes: unknown,
  protocol: ResultProtocolKey
): Record<string, unknown> | null {
  if (!completeRes || typeof completeRes !== 'object') return null;
  const src = completeRes as Record<string, unknown>;
  const outputKey = resolveResultOutputKey(protocol);
  const fromOutput = src[outputKey];
  if (fromOutput && typeof fromOutput === 'object' && (fromOutput as Record<string, unknown>)['ue']) {
    const ue = (fromOutput as Record<string, unknown>)['ue'];
    return ue && typeof ue === 'object' ? (ue as Record<string, unknown>) : null;
  }
  const fromHeatmap = getProtocolHeatmapBlock(completeRes, protocol);
  const ue = fromHeatmap?.['ue'];
  return ue && typeof ue === 'object' ? (ue as Record<string, unknown>) : null;
}

export function resolveAvailableResultProtocols(completeRes: unknown): ResultProtocolKey[] {
  if (!completeRes || typeof completeRes !== 'object') return ['5G'];
  const src = completeRes as Record<string, unknown>;
  const protocols = new Set<ResultProtocolKey>();

  if (src['5GOutput']) protocols.add('5G');
  if (src['WiFiOutput']) protocols.add('Wi-Fi');

  const output =
    src['output'] && typeof src['output'] === 'object'
      ? (src['output'] as Record<string, unknown>)
      : null;
  if (pickProtocolBlock(output, '5G')) protocols.add('5G');
  if (pickProtocolBlock(output, 'Wi-Fi')) protocols.add('Wi-Fi');

  const heatmap =
    src['heatmap'] && typeof src['heatmap'] === 'object'
      ? (src['heatmap'] as Record<string, unknown>)
      : null;
  const pathLossRoot = getHeatmapPathLossRoot(heatmap);
  if (pickProtocolBlock(pathLossRoot, '5G')) protocols.add('5G');
  if (pickProtocolBlock(pathLossRoot, 'Wi-Fi')) protocols.add('Wi-Fi');
  if (!pathLossRoot && heatmap) {
    if (pickProtocolBlock(heatmap, '5G')) protocols.add('5G');
    if (pickProtocolBlock(heatmap, 'Wi-Fi')) protocols.add('Wi-Fi');
  }

  return protocols.size > 0 ? Array.from(protocols) : ['5G'];
}

export function pickDefaultResultProtocol(protocols: ResultProtocolKey[]): ResultProtocolKey {
  if (protocols.includes('5G')) return '5G';
  return protocols[0] ?? '5G';
}

function pickEvaluationGoal(metric: unknown): string | null {
  if (!metric || typeof metric !== 'object') return null;
  const goal = (metric as Record<string, unknown>)['goal'];
  return goal == null ? null : String(goal);
}

function extractV2SliceCountsMatrix(field: unknown): number[][] {
  if (!Array.isArray(field)) return [];
  const rows: number[][] = [];
  for (const floor of field) {
    const slices = Array.isArray((floor as Record<string, unknown>)?.['slices'])
      ? ((floor as Record<string, unknown>)['slices'] as unknown[])
      : [];
    for (const slice of slices) {
      const counts = (slice as Record<string, unknown>)?.['counts'];
      if (Array.isArray(counts)) {
        rows.push(counts.map((v) => Number(v) || 0));
      }
    }
  }
  return rows;
}

function bridgeFieldStatistics(proto: Record<string, unknown>): Record<string, unknown> | undefined {
  const legacy = proto['fieldStatistics'];
  if (legacy && typeof legacy === 'object') {
    return legacy as Record<string, unknown>;
  }

  const fsa = proto['fieldStatisticsAnalysis'];
  if (!fsa || typeof fsa !== 'object') return undefined;

  const src = fsa as Record<string, unknown>;
  const avg = src['avg'];
  const dataRows: Record<string, unknown>[] = [];
  const floors = Array.isArray(src['data']) ? src['data'] : [];

  for (const floor of floors) {
    if (!floor || typeof floor !== 'object') continue;
    const floorObj = floor as Record<string, unknown>;
    const slices = Array.isArray(floorObj['slices']) ? floorObj['slices'] : [];
    for (const slice of slices) {
      if (!slice || typeof slice !== 'object') continue;
      const sliceObj = slice as Record<string, unknown>;
      dataRows.push({
        ...sliceObj,
        floorId: floorObj['floorId'],
        floorName: floorObj['floorName'],
        ID: sliceObj['zValue'],
        zValue: sliceObj['zValue'],
      });
    }
  }

  return {
    avg,
    data: dataRows.length > 0 ? dataRows : avg ? [avg] : [],
    analysis: fsa,
  };
}

function bridgeBsPerformanceList(proto: Record<string, unknown>): unknown[] | undefined {
  const legacy =
    proto['bsPerformanceList'] ??
    proto['bsPerformance'] ??
    proto['bsAnalysis'];
  if (Array.isArray(legacy) && legacy.length > 0) return legacy;

  const analysis = proto['bsPerformanceAnalysis'] ?? proto['apPerformanceAnalysis'];
  if (!analysis || typeof analysis !== 'object') return undefined;
  const list = Array.isArray((analysis as Record<string, unknown>)['list'])
    ? ((analysis as Record<string, unknown>)['list'] as unknown[])
    : [];
  if (!list.length) return undefined;

  return list.map((item, index) => {
    const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const bsId = row['bsId'] ?? row['id'] ?? index + 1;
    const dlTpt = row['dlTpt'];
    const ulTpt = row['ulTpt'];
    const avgDlTpt = row['avgDlTpt'];
    const avgUlTpt = row['avgUlTpt'];
    const fmt = (v: unknown) =>
      v != null && Number.isFinite(Number(v)) ? `${Number(v)} Mbps` : '—';

    return {
      ...row,
      siteLabel: `基站 ${bsId}`,
      bsName: String(bsId),
      ueCount: Number(row['ueCount'] ?? 0),
      totalDl: fmt(dlTpt),
      totalUl: fmt(ulTpt),
      avgDl: fmt(avgDlTpt),
      avgUl: fmt(avgUlTpt),
      dlTpt,
      ulTpt,
      avgDlTpt,
      avgUlTpt,
    };
  });
}

function bridgeUePerformance(proto: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const uePerf = proto['uePerformanceAnalysis'];
  if (!Array.isArray(uePerf) || uePerf.length === 0) return patch;

  const total =
    uePerf.find((row) => {
      if (!row || typeof row !== 'object') return false;
      const r = row as Record<string, unknown>;
      return r['floorId'] === -1 || r['floorName'] === 'Total';
    }) ?? uePerf[0];

  if (!total || typeof total !== 'object') return patch;
  const t = total as Record<string, unknown>;
  if (t['coverage'] != null) patch['ueCoverage'] = t['coverage'];
  if (t['averageSinr'] != null) patch['ueAverageSinr'] = t['averageSinr'];
  if (t['averageRsrp'] != null) patch['ueAverageRsrp'] = t['averageRsrp'];
  if (t['averageSnr'] != null) patch['ueAverageSnr'] = t['averageSnr'];
  if (t['averageRssi'] != null) patch['ueAverageRssi'] = t['averageRssi'];
  if (t['avgLatency'] != null) patch['ueAvgLatency'] = t['avgLatency'];
  patch['uePerformanceAnalysis'] = uePerf;
  return patch;
}

function bridgeChartData(proto: Record<string, unknown>): Record<string, unknown> {
  const chartData = proto['chartData'];
  if (!chartData || typeof chartData !== 'object') return {};

  const cd = chartData as Record<string, unknown>;
  const patch: Record<string, unknown> = {};

  if (cd['layeredModulationCount'] != null) {
    patch['layeredModulationCount'] = cd['layeredModulationCount'];
  }

  if (cd['layeredSignalLevelCount'] != null) {
    patch['layeredSignalLevelCount'] = cd['layeredSignalLevelCount'];
  }

  if (cd['ueModulationCount'] != null) patch['ueModulationCount'] = cd['ueModulationCount'];
  if (cd['ueSignalLevelCount'] != null) patch['ueSignalLevelCount'] = cd['ueSignalLevelCount'];
  return patch;
}

function bridgeWifiApOutputNaming(proto: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  const chosenApList =
    proto['chosenApList'] && typeof proto['chosenApList'] === 'object'
      ? (proto['chosenApList'] as Record<string, unknown>)
      : null;
  if (chosenApList && !proto['chosenBsList']) {
    patch['chosenBsList'] = {
      defaultBs: chosenApList['defaultAp'] ?? [],
      candidateBs: chosenApList['candidateAp'] ?? [],
    };
  }

  const ueConnection =
    proto['ueConnection'] && typeof proto['ueConnection'] === 'object'
      ? (proto['ueConnection'] as Record<string, unknown>)
      : null;
  if (ueConnection) {
    const perAp = ueConnection['ueConnectionPerAp'];
    const connectedAp = ueConnection['connectedApPerUe'];
    if (perAp != null || connectedAp != null) {
      patch['ueCon'] = {
        ...(proto['ueCon'] && typeof proto['ueCon'] === 'object'
          ? (proto['ueCon'] as Record<string, unknown>)
          : {}),
        ...(perAp != null ? { perBsUeConnection: perAp } : {}),
        ...(connectedAp != null ? { connectedBsPerUe: connectedAp } : {}),
      };
    }
  }

  const ueThroughput =
    proto['ueThroughput'] && typeof proto['ueThroughput'] === 'object'
      ? (proto['ueThroughput'] as Record<string, unknown>)
      : null;
  const perAp = ueThroughput?.['perAp'];
  if (perAp && typeof perAp === 'object') {
    const perApObj = perAp as Record<string, unknown>;
    patch['ueTpt'] = {
      ...(proto['ueTpt'] && typeof proto['ueTpt'] === 'object'
        ? (proto['ueTpt'] as Record<string, unknown>)
        : {}),
      dlTptIndividualBs: perApObj['dl'],
      ulTptIndividualBs: perApObj['ul'],
    };
  }

  if (proto['apPerformanceAnalysis'] && !proto['bsPerformanceAnalysis']) {
    patch['bsPerformanceAnalysis'] = proto['apPerformanceAnalysis'];
  }

  return patch;
}

function bridgeCalcOutputProtocol(proto: Record<string, unknown>): Record<string, unknown> {
  const evaluationResult =
    proto['evaluationResult'] && typeof proto['evaluationResult'] === 'object'
      ? (proto['evaluationResult'] as Record<string, unknown>)
      : {};
  const evalField =
    evaluationResult['field'] && typeof evaluationResult['field'] === 'object'
      ? (evaluationResult['field'] as Record<string, unknown>)
      : {};
  const evalUe =
    evaluationResult['ue'] && typeof evaluationResult['ue'] === 'object'
      ? (evaluationResult['ue'] as Record<string, unknown>)
      : null;

  const fieldStatistics = bridgeFieldStatistics(proto);
  const bsPerformanceList = bridgeBsPerformanceList(proto);
  const uePatch = bridgeUePerformance(proto);
  const chartPatch = bridgeChartData(proto);

  const subfieldStatistics =
    proto['subfieldStatisticsAnalysis'] ??
    evaluationResult['subfield'] ??
    proto['subfieldStatistics'];

  return {
    ...proto,
    ...bridgeWifiApOutputNaming(proto),
    ...uePatch,
    ...chartPatch,
    sinr: pickEvaluationGoal(evalField['sinr']),
    rsrp: pickEvaluationGoal(evalField['rsrp']),
    throughput: pickEvaluationGoal(evalField['throughput']),
    coverage: pickEvaluationGoal(evalField['coverage']),
    evaluationResult,
    ue: evalUe
      ? {
          ...evalUe,
          throughputByRsrp: pickEvaluationGoal(evalUe['throughput']),
          coverage: pickEvaluationGoal(evalUe['coverage']),
        }
      : proto['ue'],
    ...(fieldStatistics ? { fieldStatistics } : {}),
    ...(bsPerformanceList ? { bsPerformanceList } : {}),
    subfieldStatistics,
    chosenRisList: proto['chosenRisList'],
    chosenBsList: proto['chosenBsList'],
    chosenApList: proto['chosenApList'],
  };
}

/** Bridge v2 `/api/completeCalcResult` (`output.pathLoss['5G']`) to legacy `5GOutput` consumers. */
export function normalizeCompleteCalcResultResponse(raw: unknown): any {
  if (!raw || typeof raw !== 'object') return raw;
  const flattened = flattenTaskOutputMetadata(raw);
  const src = (flattened ?? raw) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...src };

  const output =
    src['output'] && typeof src['output'] === 'object'
      ? (src['output'] as Record<string, unknown>)
      : null;

  const pathLossRoot =
    output?.['pathLoss'] && typeof output['pathLoss'] === 'object'
      ? (output['pathLoss'] as Record<string, unknown>)
      : output;

  const proto5g = pathLossRoot?.['5G'] ?? output?.['5G'];
  if (proto5g && typeof proto5g === 'object') {
    out['5GOutput'] = {
      ...((out['5GOutput'] as Record<string, unknown>) ?? {}),
      ...bridgeCalcOutputProtocol(proto5g as Record<string, unknown>),
    };
  }

  const protoWifi = pathLossRoot?.['Wi-Fi'] ?? output?.['Wi-Fi'];
  if (protoWifi && typeof protoWifi === 'object') {
    out['WiFiOutput'] = {
      ...((out['WiFiOutput'] as Record<string, unknown>) ?? {}),
      ...bridgeCalcOutputProtocol(protoWifi as Record<string, unknown>),
    };
  }

  const input =
    src['input'] && typeof src['input'] === 'object'
      ? ({ ...(src['input'] as Record<string, unknown>) } as Record<string, unknown>)
      : null;
  if (input && !input['zValue']) {
    const map =
      input['map'] && typeof input['map'] === 'object'
        ? (input['map'] as Record<string, unknown>)
        : null;
    const heightRows = Array.isArray(map?.['height']) ? map['height'] : [];
    const heights = heightRows
      .flatMap((row) =>
        row && typeof row === 'object' && Array.isArray((row as Record<string, unknown>)['sliceHeight'])
          ? ((row as Record<string, unknown>)['sliceHeight'] as unknown[])
          : []
      )
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v));
    if (heights.length > 0) {
      input['zValue'] = JSON.stringify(heights);
      out['input'] = input;
    }
  }

  return out;
}

/** Merge v2 `/api/getHeatmap` maps into legacy `5GOutput` / `WiFiOutput` heatmap fields. */
export function mergeHeatmapIntoCompleteCalcResult(completeRes: any, heatmap: any): any {
  if (!completeRes) return completeRes;
  const merged = { ...completeRes };

  const attachMaps = (targetKey: string, protocolKey: '5G' | 'Wi-Fi') => {
    const pathLossRoot =
      heatmap && typeof heatmap === 'object'
        ? getHeatmapPathLossRoot(heatmap)
        : null;
    const protocolHeatmap = pathLossRoot
      ? pickProtocolBlock(pathLossRoot, protocolKey)
      : heatmap && typeof heatmap === 'object'
        ? pickProtocolBlock(heatmap as Record<string, unknown>, protocolKey)
        : null;
    if (!protocolHeatmap || typeof protocolHeatmap !== 'object') return;
    const protocolHeatmapObj = protocolHeatmap as Record<string, unknown>;

    const sinrSource =
      protocolKey === 'Wi-Fi'
        ? protocolHeatmapObj['snrMap'] ?? protocolHeatmapObj['sinrMap']
        : protocolHeatmapObj['sinrMap'];
    const rsrpSource =
      protocolKey === 'Wi-Fi'
        ? protocolHeatmapObj['rssiMap'] ?? protocolHeatmapObj['rsrpMap']
        : protocolHeatmapObj['rsrpMap'];

    const legacyMaps: Record<string, any[][] | null> = {
      sinrMap: convertV2PerFloorHeatmapToLegacyRaw(sinrSource as any),
      rsrpMap: convertV2PerFloorHeatmapToLegacyRaw(rsrpSource as any),
      dlThroughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['dlThroughputMap'] as any),
      ulThroughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['ulThroughputMap'] as any),
      throughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['dlThroughputMap'] as any),
      coverageMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['coverageMap'] as any),
    };

    if (protocolKey === 'Wi-Fi') {
      const snrMap = convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['snrMap'] as any);
      const rssiMap = convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['rssiMap'] as any);
      if (snrMap) legacyMaps['snrMap'] = snrMap;
      if (rssiMap) legacyMaps['rssiMap'] = rssiMap;
    }

    const patch = Object.fromEntries(
      Object.entries(legacyMaps).filter(([, value]) => value != null)
    );
    const ueBlock = protocolHeatmapObj['ue'];
    if (ueBlock && typeof ueBlock === 'object') {
      (patch as Record<string, unknown>)['ue'] = ueBlock;
    }
    if (Object.keys(patch).length === 0) return;

    merged[targetKey] = {
      ...(merged[targetKey] ?? {}),
      ...patch,
    };
  };

  attachMaps('5GOutput', '5G');
  attachMaps('WiFiOutput', 'Wi-Fi');

  merged.heatmap = heatmap ?? null;
  return merged;
}
