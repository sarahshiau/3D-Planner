import type { CommittedMapData } from '../../../models/committed-map-data.model';
import { readProjectStations } from '../../../models/existing-bs-defaults.helper';
import { normalizeWifiFieldBand } from '../../../utils/radio-band-options.util';
import {
  fieldSizeFromGpsBounds,
  readHistoryGeoBBox,
  readHistoryMapKind,
} from '../../../utils/api-coordinate.util';
import type { ProjectNetworkType } from '../../../utils/default-path-loss-model.util';
import {
  normalizeCompleteCalcResultResponse,
  resolveTaskOutputMetadata,
} from '../../../utils/result-payload.util';

function networkFromHistory(raw: unknown): ProjectNetworkType {
  const protocol = String(raw ?? '').toLowerCase();
  const wifi = protocol.includes('wi-fi') || protocol.includes('wifi');
  if (!wifi) return '5G';
  return protocol.includes('5g') ? '5G+WiFi' : 'WiFi';
}

function readHistoryMap(map: any) {
  const bbox = readHistoryGeoBBox(map);
  const boundsSize = fieldSizeFromGpsBounds(map?.gpsBounds);
  const height = Number(Array.isArray(map?.floorInfo) ? map.floorInfo[0]?.floorHeight : undefined);
  const resolution = Number(map?.resolution);
  const savedSlices: unknown[] = Array.isArray(map?.height?.[0]?.sliceHeight)
    ? map.height[0].sliceHeight
    : [1.05];
  const cutValues =
    map?.height?.[0]?.floorId == null
      ? savedSlices.map(Number).filter((value) => Number.isFinite(value) && value > 0)
      : savedSlices.filter((value) => typeof value === 'number' && Number.isFinite(value));
  const cutHeights = cutValues.slice(0, 3).map(String);
  const committed: CommittedMapData | null = bbox
    ? { provider: 'osm', zoom: 17, committedAtISO: new Date().toISOString(), bbox }
    : null;
  return {
    committed,
    meta: {
      fieldMapSource: (readHistoryMapKind(map) === 'glb' ? 'glb' : 'gis') as 'glb' | 'gis',
      fieldSize: {
        length: Number(map?.length ?? boundsSize?.length ?? 0) || 0,
        width: Number(map?.width ?? boundsSize?.width ?? 0) || 0,
        height: Number.isFinite(height) && height > 0 ? height : 3.5,
      },
      heatmapGrid: Number.isFinite(resolution) && resolution > 0 ? `${resolution}x${resolution}` : '1x1',
      cutHeights,
    },
  };
}

function readCalculationSettings(input: any) {
  const threshold = input?.field?.threshold;
  return {
    solverConfig: input?.solverConfig,
    defaultPathLossModel: input?.field?.defaultPathLossModel,
    rsrpThreshold: threshold?.rsrp ?? undefined,
    sinrThreshold: threshold?.sinr ?? undefined,
  };
}

function readWifiBand(input: any, network: ProjectNetworkType) {
  if (network === '5G') return '';
  const saved = String(input?.apList?.defaultAp?.[0]?.params?.band ?? input?.wifiBand ?? '').trim();
  return normalizeWifiFieldBand(saved || '2.4GHz');
}

export function readGisHistoryListLaunch(detail: unknown, row: { taskId: string; taskName: string }) {
  const history = normalizeCompleteCalcResultResponse(detail);
  const metadata = resolveTaskOutputMetadata(history);
  const input = history?.input;
  const map = input?.map;
  const parsed = readHistoryMap(map);
  const networkType = networkFromHistory(map?.protocol ?? input?.mapProtocol ?? row.taskName);
  return {
    committed: parsed.committed,
    history: { ...history, taskId: metadata.taskId || row.taskId },
    meta: {
      ...parsed.meta,
      ...readCalculationSettings(input),
      projectName: String(metadata.taskName || history?.taskName || row.taskName || '未命名專案'),
      networkType,
      band:
        networkType === 'WiFi'
          ? ''
          : String(input?.bsList?.defaultBs?.[0]?.params?.band ?? '').trim() || 'n78',
      wifiBand: readWifiBand(input, networkType),
    },
  };
}

export function readGisHistoryFallback(history: any) {
  const input = history?.input;
  const map = input?.map;
  const parsed = readHistoryMap(map);
  const networkType = networkFromHistory(map?.protocol ?? input?.mapProtocol);
  return {
    committed: parsed.committed,
    meta: {
      ...parsed.meta,
      projectName:
        String(resolveTaskOutputMetadata(history).taskName || history?.taskName || '').trim() || '未命名專案',
      networkType,
      wifiBand: readWifiBand(input, networkType),
      band: String(input?.bsList?.defaultBs?.[0]?.params?.band ?? '').trim() || 'n78',
      cutHeights: parsed.meta.cutHeights.length ? parsed.meta.cutHeights : ['1.05'],
      ...readCalculationSettings(input),
    },
  };
}

const rows = (value: unknown): any[] => (Array.isArray(value) ? value : []);

export function readCandidatePoolRows(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  return value && typeof value === 'object' && 'position' in value ? rows(value.position) : [];
}

export function readGisHistoryEntities(input: any, chosenAps?: unknown) {
  const { defaultBs, defaultAp } = readProjectStations(input);
  // storeResult may persist the assigned channel in input. Only the matching
  // Wi-Fi result can tell us that the user requested automatic selection.
  const assigned = new Map(rows(chosenAps).map((ap) => [String(ap?.id), ap?.params]));
  const editableAps = defaultAp.map((ap) => {
    const p = ap?.params;
    const result = assigned.get(String(ap?.id));
    if (
      ap?.id == null ||
      !p?.band ||
      !p.channel ||
      p.isAutoChannel != null ||
      result?.isAutoChannel !== true ||
      p.band !== result.band ||
      Number(p.bandwidth) !== Number(result.bandwidth) ||
      String(p.channel) !== String(result.channel)
    )
      return ap;
    return { ...ap, params: { ...p, channel: 'Auto-channel' } };
  });
  return {
    ueList: rows(input?.ueList),
    obstacleList: rows(input?.obstacleList),
    defaultBs,
    defaultAp: editableAps,
    defaultRis: rows(input?.risList?.defaultRis),
    candidateBs: readCandidatePoolRows(input?.bsList?.candidateBs),
    candidateAp: readCandidatePoolRows(input?.apList?.candidateAp),
    candidateRis: readCandidatePoolRows(input?.risList?.candidateRis),
    regionalDivisionList: rows(input?.field?.regionalDivision),
    subfieldList: rows(input?.field?.subfieldList),
  };
}

export type GisHistoryEntities = ReturnType<typeof readGisHistoryEntities>;
