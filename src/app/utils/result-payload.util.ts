/**
 * Normalize v2 TaskOutputPayload + HeatmapPayload for legacy result/heatmap consumers.
 */

export type ResultProtocolKey = '5G' | 'Wi-Fi';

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

/** Per-protocol block from merged `completeCalcResult.heatmap` (v2 getHeatmap). */
export function getProtocolHeatmapBlock(
  completeRes: unknown,
  protocol: ResultProtocolKey
): Record<string, unknown> | null {
  if (!completeRes || typeof completeRes !== 'object') return null;
  const heatmap = (completeRes as Record<string, unknown>)['heatmap'];
  if (!heatmap || typeof heatmap !== 'object') return null;
  const block = pickProtocolBlock(heatmap as Record<string, unknown>, protocol);
  return block && typeof block === 'object' ? (block as Record<string, unknown>) : null;
}

export type HeatmapLegacyMapKey =
  | 'sinrMap'
  | 'rsrpMap'
  | 'dlThroughputMap'
  | 'ulThroughputMap'
  | 'coverageMap';

export type HeatmapDistributionModeKey = 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate' | 'coverage';

export function heatmapMapKeyForDistributionMode(
  mode: HeatmapDistributionModeKey
): HeatmapLegacyMapKey | null {
  switch (mode) {
    case 'sinr':
      return 'sinrMap';
    case 'rsrp':
      return 'rsrpMap';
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
    const rawV2 =
      mapKey === 'dlThroughputMap'
        ? heatmapBlock['dlThroughputMap'] ?? heatmapBlock['throughputMap']
        : heatmapBlock[mapKey];
    const fromHeatmap = convertV2PerFloorHeatmapToLegacyRaw(rawV2 as any, floorId);
    if (fromHeatmap?.length) return fromHeatmap;
  }

  if (!completeRes || typeof completeRes !== 'object') return null;
  const src = completeRes as Record<string, unknown>;
  const outputKey = resolveResultOutputKey(protocol);
  const mergedOut = src[outputKey];
  if (mergedOut && typeof mergedOut === 'object') {
    const mo = mergedOut as Record<string, unknown>;
    const rawLegacy =
      mapKey === 'dlThroughputMap'
        ? mo['throughputMap'] ?? mo['dlThroughputMap']
        : mo[mapKey];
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
  if (pickProtocolBlock(heatmap, '5G')) protocols.add('5G');
  if (pickProtocolBlock(heatmap, 'Wi-Fi')) protocols.add('Wi-Fi');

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

  const analysis = proto['bsPerformanceAnalysis'];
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
  };
}

/** Bridge v2 `/api/completeCalcResult` (`output['5G']`) to legacy `5GOutput` consumers. */
export function normalizeCompleteCalcResultResponse(raw: unknown): any {
  if (!raw || typeof raw !== 'object') return raw;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...src };

  const output =
    src['output'] && typeof src['output'] === 'object'
      ? (src['output'] as Record<string, unknown>)
      : null;

  const proto5g = output?.['5G'];
  if (proto5g && typeof proto5g === 'object') {
    out['5GOutput'] = {
      ...((out['5GOutput'] as Record<string, unknown>) ?? {}),
      ...bridgeCalcOutputProtocol(proto5g as Record<string, unknown>),
    };
  }

  const protoWifi = output?.['Wi-Fi'];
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
    const protocolHeatmap =
      heatmap && typeof heatmap === 'object'
        ? pickProtocolBlock(heatmap as Record<string, unknown>, protocolKey)
        : null;
    if (!protocolHeatmap || typeof protocolHeatmap !== 'object') return;
    const protocolHeatmapObj = protocolHeatmap as Record<string, unknown>;

    const legacyMaps: Record<string, any[][] | null> = {
      sinrMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['sinrMap'] as any),
      rsrpMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['rsrpMap'] as any),
      dlThroughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['dlThroughputMap'] as any),
      ulThroughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['ulThroughputMap'] as any),
      throughputMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['dlThroughputMap'] as any),
      coverageMap: convertV2PerFloorHeatmapToLegacyRaw(protocolHeatmapObj['coverageMap'] as any),
    };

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
