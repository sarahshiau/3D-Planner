/**
 * Serialize legacy / builder payloads to v2 TaskInputPayload for POST /api/storeTask.
 */

import { normalizeStoreTaskApList, normalizeStoreTaskBsList } from './bs-legacy-serializer';
import {
  buildDefaultPathLossModelForNetwork,
  DefaultPathLossModel,
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  toStoreTaskMapProtocol,
} from '../utils/default-path-loss-model.util';
import { normalizePublicSolverConfig } from '../utils/solver-config.util';
import type {
  SimulationRequestOptions,
  StoreTaskAction,
  StoreTaskRequestOptions,
  TaskInputPayload,
  TaskInputRegionalDivision,
  TaskInputRisItem,
  TaskInputSubfield,
} from '../models/store-task-v2.model';
import {
  applyPublicCoordinates,
  ApiCoordinateContext,
  buildPublicMapRecord,
  resolveApiCoordinateContext,
} from '../utils/api-coordinate.util';

export type { SimulationRequestOptions, StoreTaskAction, StoreTaskRequestOptions, TaskInputPayload };

/** yaml `field.threshold.opt` 預設（TaskInput 範例） */
export const DEFAULT_FIELD_THRESHOLD_OPT = { sinr: 0, rsrp: -105 };

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function ensureFieldThresholdOpt(
  threshold: NonNullable<TaskInputPayload['field']>['threshold']
): NonNullable<TaskInputPayload['field']>['threshold'] {
  if (!threshold) {
    return { opt: { ...DEFAULT_FIELD_THRESHOLD_OPT } };
  }
  const optSrc =
    threshold.opt && typeof threshold.opt === 'object'
      ? threshold.opt
      : {};
  return {
    ...threshold,
    opt: {
      sinr:
        optSrc.sinr != null
          ? Number(optSrc.sinr)
          : DEFAULT_FIELD_THRESHOLD_OPT.sinr,
      rsrp:
        optSrc.rsrp != null
          ? Number(optSrc.rsrp)
          : DEFAULT_FIELD_THRESHOLD_OPT.rsrp,
    },
  };
}

function isTaskInputPayload(payload: unknown): payload is TaskInputPayload {
  if (!payload || typeof payload !== 'object') return false;
  const p = payload as TaskInputPayload;
  return (
    typeof p.action === 'string' &&
    typeof p.sessionId === 'string' &&
    typeof p.taskId === 'string' &&
    typeof p.taskName === 'string'
  );
}

function parseZValue(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  } catch {
    // ignore
  }
  return [];
}

/** 內部仍用公尺三元組。接受陣列、`{coordinate}`、`{x,y,z}` 與 `{xM,yM,heightM}`。 */
function readLegacyPosition(raw: unknown): [number, number, number] {
  if (Array.isArray(raw)) {
    return [Number(raw[0] ?? 0), Number(raw[1] ?? 0), Number(raw[2] ?? 0)];
  }
  if (!raw || typeof raw !== 'object') return [0, 0, 0];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj['coordinate'])) return readLegacyPosition(obj['coordinate']);

  const num = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  const x = num(obj['xM'] ?? obj['x']);
  if (x == null) return [0, 0, 0];
  if (obj['yM'] != null || obj['y'] != null) {
    return [x, num(obj['yM'] ?? obj['y']) ?? 0, num(obj['heightM'] ?? obj['z']) ?? 0];
  }
  return [x, num(obj['z']) ?? 0, num(obj['heightM']) ?? 0];
}

function parseNumericArrayString(value: unknown): number[] {
  if (Array.isArray(value)) return value.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  } catch {
    // ignore
  }
  return [];
}

type LegacyShape = {
  id: number;
  vertices: [number, number][];
  radius: number;
  rotateAngle: number;
  rotateCenter: [number, number];
};

function normalizeShape(raw: unknown): LegacyShape {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const idRaw = source['id'] ?? source['ID'];
  const id = Number(idRaw);
  const verticesRaw = Array.isArray(source['vertices']) ? source['vertices'] : [];
  const vertices = verticesRaw
    .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2)
    .map((p) => [Number(p[0] ?? 0), Number(p[1] ?? 0)] as [number, number]);
  const rotateCenterRaw = source['rotateCenter'];
  const rotateCenter: [number, number] = Array.isArray(rotateCenterRaw) && rotateCenterRaw.length >= 2
    ? [Number(rotateCenterRaw[0] ?? 0), Number(rotateCenterRaw[1] ?? 0)]
    : [0, 0];

  return {
    id: Number.isFinite(id) ? id : 0,
    vertices,
    radius: Number(source['radius'] ?? 0),
    rotateAngle: Number(source['rotateAngle'] ?? 0),
    rotateCenter,
  };
}

export function normalizeRegionalDivisionItem(raw: unknown): TaskInputRegionalDivision | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const regionId = Number(item['regionId'] ?? item['regionID']);
  if (!Number.isFinite(regionId)) return null;

  const plm = item['pathLossModel'];
  let modelId = 0;
  if (plm && typeof plm === 'object') {
    const plmObj = plm as Record<string, unknown>;
    modelId = Number(plmObj['id'] ?? plmObj['ID'] ?? 0);
  }
  if (!Number.isFinite(modelId)) return null;

  const floorId = Number(item['floorId'] ?? 1);
  return {
    regionId,
    floorId: Number.isFinite(floorId) ? floorId : 1,
    color: String(item['color'] ?? ''),
    pathLossModel: { id: modelId },
    shape: normalizeShape(item['shape']),
  };
}

export function normalizeSubfieldItem(raw: unknown): TaskInputSubfield | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const subfieldId = Number(item['subfieldId'] ?? item['subfieldID']);
  if (!Number.isFinite(subfieldId)) return null;
  const floorId = Number(item['floorId'] ?? 1);
  return {
    subfieldId,
    floorId: Number.isFinite(floorId) ? floorId : 1,
    shape: normalizeShape(item['shape']),
  };
}

export function normalizeRisItem(raw: unknown): TaskInputRisItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const risId = Number(item['risId'] ?? item['risID']);
  const profileId = Number(item['profileId'] ?? item['profileID']);
  if (!Number.isFinite(risId) || risId <= 0 || !Number.isFinite(profileId) || profileId <= 0) {
    return null;
  }

  const loc = item['location'];
  const [x, y, z] = readLegacyPosition(loc ?? item['position']);

  const floorId = Number(item['floorId'] ?? 1);
  return {
    risId,
    floorId: Number.isFinite(floorId) ? floorId : 1,
    position: [x, y, z],
    profileId,
    insHorizontal: Number(item['insHorizontal'] ?? 0),
    insVertical: Number(item['insVertical'] ?? 0),
  };
}

function normalizeRegionalDivisionList(raw: unknown): TaskInputRegionalDivision[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeRegionalDivisionItem(item))
    .filter((x): x is TaskInputRegionalDivision => x != null);
}

function normalizeSubfieldList(raw: unknown): TaskInputSubfield[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeSubfieldItem(item))
    .filter((x): x is TaskInputSubfield => x != null);
}

function normalizeRisList(raw: unknown): { defaultRis: TaskInputRisItem[]; candidateRis: TaskInputRisItem[] } {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultRis = (Array.isArray(source['defaultRis']) ? source['defaultRis'] : [])
    .map((item) => normalizeRisItem(item))
    .filter((x): x is TaskInputRisItem => x != null);
  const candidateRis = (Array.isArray(source['candidateRis']) ? source['candidateRis'] : [])
    .map((item) => normalizeRisItem(item))
    .filter((x): x is TaskInputRisItem => x != null);
  return { defaultRis, candidateRis };
}

/** TaskInput `slice`：空場景為 `{ list: [], bsMap: {}, ueMap: {} }`（與 yaml 範例一致）。 */
function normalizeStoreTaskSlice(raw: unknown): TaskInputPayload['slice'] {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(source['list']) ? source['list'] : [];
  const bsMap =
    source['bsMap'] && typeof source['bsMap'] === 'object'
      ? (source['bsMap'] as Record<string, unknown>)
      : {};
  const ueMap =
    source['ueMap'] && typeof source['ueMap'] === 'object'
      ? (source['ueMap'] as Record<string, unknown>)
      : {};
  return { list, bsMap, ueMap };
}

function resolveDefaultPathLossModel(payload: Record<string, unknown>): DefaultPathLossModel {
  const mapObj =
    payload['map'] && typeof payload['map'] === 'object'
      ? (payload['map'] as Record<string, unknown>)
      : null;
  const network = normalizeProjectNetworkType(
    payload['mapProtocol'] ?? payload['networkType'] ?? mapObj?.['protocol']
  );
  const field = payload['field'];
  const fromField =
    field && typeof field === 'object'
      ? (field as Record<string, unknown>)['defaultPathLossModel']
      : undefined;
  if (fromField && typeof fromField === 'object') {
    return normalizeDefaultPathLossModel(fromField as DefaultPathLossModel, network);
  }

  const legacyId = Number(payload['pathLossModelId']);
  if (Number.isFinite(legacyId) && legacyId > 0) {
    const base = buildDefaultPathLossModelForNetwork(network);
    if (network === 'WiFi') return { '5g': -1, wifi: legacyId };
    if (network === '5G+WiFi') return { '5g': legacyId, wifi: legacyId };
    return { '5g': legacyId, wifi: base.wifi };
  }

  return buildDefaultPathLossModelForNetwork(network);
}

function buildFieldSection(payload: Record<string, unknown>): TaskInputPayload['field'] {
  const fieldSrc =
    payload['field'] && typeof payload['field'] === 'object'
      ? (payload['field'] as Record<string, unknown>)
      : {};

  const regionalDivision = normalizeRegionalDivisionList(
    fieldSrc['regionalDivision'] ?? payload['regionalDivision']
  );

  const subfieldList = normalizeSubfieldList(
    fieldSrc['subfieldList'] ?? payload['subfieldList']
  );

  const field: NonNullable<TaskInputPayload['field']> = {
    defaultPathLossModel: resolveDefaultPathLossModel(payload),
    regionalDivision,
    subfieldList,
  };

  const thresholdSrc = fieldSrc['threshold'];
  if (thresholdSrc && typeof thresholdSrc === 'object') {
    field.threshold = ensureFieldThresholdOpt(
      thresholdSrc as NonNullable<TaskInputPayload['field']>['threshold']
    );
  } else {
    const threshold: NonNullable<TaskInputPayload['field']>['threshold'] = {};
    if (payload['sinrThreshold'] != null) threshold.sinr = Number(payload['sinrThreshold']);
    if (payload['snrThreshold'] != null) threshold.snr = Number(payload['snrThreshold']);
    if (payload['rsrpThreshold'] != null) threshold.rsrp = Number(payload['rsrpThreshold']);
    if (payload['rssiThreshold'] != null) threshold.rssi = Number(payload['rssiThreshold']);
    const optInfo = payload['optInfo'];
    if (optInfo && typeof optInfo === 'object') {
      const opt = optInfo as Record<string, unknown>;
      const optBlock: { sinr?: number; rsrp?: number } = {};
      if (opt['sinr'] != null) optBlock.sinr = Number(opt['sinr']);
      if (opt['rsrp'] != null) optBlock.rsrp = Number(opt['rsrp']);
      if (Object.keys(optBlock).length > 0) threshold.opt = optBlock;
    }
    if (Object.keys(threshold).length > 0) {
      field.threshold = ensureFieldThresholdOpt(threshold);
    } else {
      field.threshold = ensureFieldThresholdOpt(undefined);
    }
  }

  return field;
}

function buildMapSection(
  payload: Record<string, unknown>,
  taskName: string,
  ctx: ApiCoordinateContext = resolveApiCoordinateContext(payload)
): Record<string, unknown> {
  const mapSrc = asRecord(payload['map']);
  const savedFloor = asRecord(asRecord(mapSrc['floorInfo'])[0]);

  const floorHeightRaw = Number(
    payload['sceneFloorHeight'] ??
      payload['altitude'] ??
      savedFloor['floorHeight']
  );
  const floorHeight = Number.isFinite(floorHeightRaw) && floorHeightRaw > 0 ? floorHeightRaw : 0;
  const zValues = parseZValue(payload['zValue'] ?? mapSrc['height']);

  const floorInfo =
    floorHeight > 0
      ? [
          {
            floorId: 1,
            floorName: 'F1',
            floorHeight,
            ceilingMaterialId: 2,
            floorMaterialId: 2,
          },
        ]
      : [];
  const height = zValues.length > 0 ? [{ floorId: 1, sliceHeight: zValues }] : [];

  return buildPublicMapRecord(payload, taskName, ctx, {
    floorInfo,
    height,
    resolution: Number(payload['resolution'] ?? mapSrc['resolution'] ?? 1),
    protocol: toStoreTaskMapProtocol(payload['mapProtocol'] ?? mapSrc['protocol'] ?? '5G'),
  });
}

function parseUeList(payload: Record<string, unknown>): TaskInputPayload['ueList'] {
  const existing = payload['ueList'];
  if (Array.isArray(existing) && existing.length > 0) {
    return existing
      .map((row, idx) => {
        if (!row || typeof row !== 'object') return null;
        const r = row as Record<string, unknown>;
        const id = Number(r['id'] ?? idx + 1);
        return {
          id: Number.isFinite(id) ? id : idx + 1,
          floorId: Number(r['floorId'] ?? 1),
          position: readLegacyPosition(r['position']),
          rxGain: Number(r['rxGain'] ?? 0),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);
  }

  const ueCoordinate = payload['ueCoordinate'];
  if (typeof ueCoordinate !== 'string' || !ueCoordinate.trim()) return [];

  const gains = parseNumericArrayString(payload['ueRxGain']);
  return ueCoordinate
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((token, idx) => {
      try {
        const pos = JSON.parse(token);
        if (!Array.isArray(pos) || pos.length < 3) return null;
        return {
          id: idx + 1,
          floorId: 1,
          position: readLegacyPosition(pos),
          rxGain: Number(gains[idx] ?? 0),
        };
      } catch {
        return null;
      }
    })
    .filter((item): item is NonNullable<typeof item> => !!item);
}

function parseObstacleList(payload: Record<string, unknown>): unknown[] {
  const existing = payload['obstacleList'];
  // Explicit obstacleList (even []) wins — do not merge OSM buildings from legacy obstacleInfo.
  if (Array.isArray(existing)) return existing;

  const obstacleInfo = payload['obstacleInfo'];
  if (typeof obstacleInfo !== 'string' || !obstacleInfo.trim()) return [];

  return obstacleInfo
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((token) => {
      try {
        const tuple = JSON.parse(token);
        if (!Array.isArray(tuple) || tuple.length < 10) return null;
        const colorRaw = String(tuple[9] ?? '#73805c').replace(/^"+|"+$/g, '');
        return {
          floorId: 1,
          position: [Number(tuple[0] ?? 0), Number(tuple[1] ?? 0), Number(tuple[2] ?? 0)],
          obstLength: Number(tuple[3] ?? 0),
          obstWidth: Number(tuple[4] ?? 0),
          obstHeight: Number(tuple[5] ?? 0),
          angle: Number(tuple[6] ?? 0),
          materialId: Number(tuple[7] ?? 0),
          shape: Number(tuple[8] ?? 0),
          color: colorRaw || '#73805c',
        };
      } catch {
        return null;
      }
    })
    .filter((item): item is NonNullable<typeof item> => !!item);
}

/** yaml：僅 shape=4 多邊形柱可帶 footprintPoints；立方體/圓柱等不得帶此欄位 */
function normalizeStoreTaskObstacleEntity(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const shape = Number(src['shape'] ?? 0);
  const entity: Record<string, unknown> = { ...src };
  if (shape !== 4) {
    delete entity['footprintPoints'];
  }
  return entity;
}

function normalizeObstacleList(list: unknown): unknown[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => normalizeStoreTaskObstacleEntity(item))
    .filter((item): item is Record<string, unknown> => !!item);
}

/**
 * POST /api/storeTask TaskInput 範例格式：僅保留 isSimulation、maxConnectionNum、bs、ris。
 * 不帶 evaluationFunc、optInfo、bs.setting（規劃設定仍存於 builder 內部，送出前剝離）。
 */
function normalizeStoreTaskAlgorithm(
  raw: unknown,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const algorithm: Record<string, unknown> = {
    isSimulation: !!(source['isSimulation'] ?? payload['isSimulation']),
  };

  const maxConn = source['maxConnectionNum'] ?? payload['maxConnectionNum'];
  if (maxConn != null) {
    algorithm['maxConnectionNum'] = Number(maxConn);
  }

  const bsSrc =
    source['bs'] && typeof source['bs'] === 'object'
      ? (source['bs'] as Record<string, unknown>)
      : {};
  const bs: Record<string, unknown> = {};
  const availableNew =
    bsSrc['availableNewNumber'] ?? payload['availableNewBsNumber'];
  if (availableNew != null) {
    bs['availableNewNumber'] = Number(availableNew);
  }
  const addFixed = bsSrc['addFixedNumber'] ?? payload['addFixedBsNumber'];
  if (addFixed != null) {
    bs['addFixedNumber'] = Number(addFixed);
  }
  const bsOpt = bsSrc['isNumberOptimization'] ?? payload['isBsNumberOptimization'];
  if (bsOpt != null) {
    bs['isNumberOptimization'] = !!bsOpt;
  }
  if (Object.keys(bs).length > 0) {
    algorithm['bs'] = bs;
  }

  const risSrc =
    source['ris'] && typeof source['ris'] === 'object'
      ? (source['ris'] as Record<string, unknown>)
      : {};
  const ris: Record<string, unknown> = {};
  const risNew = risSrc['availableNewNumber'] ?? payload['availableNewRisNumber'];
  if (risNew != null) {
    ris['availableNewNumber'] = Number(risNew);
  }
  const risOpt = risSrc['isNumberOptimization'] ?? payload['isRisNumberOptimization'];
  if (risOpt != null) {
    ris['isNumberOptimization'] = !!risOpt;
  }
  if (Object.keys(ris).length > 0) {
    algorithm['ris'] = ris;
  }

  return algorithm;
}

function buildAlgorithmSection(payload: Record<string, unknown>): Record<string, unknown> {
  if (payload['algorithm'] && typeof payload['algorithm'] === 'object') {
    return normalizeStoreTaskAlgorithm(payload['algorithm'], payload);
  }
  return normalizeStoreTaskAlgorithm(null, payload);
}

function resolveSolverConfig(payload: Record<string, unknown>): ReturnType<typeof normalizePublicSolverConfig> {
  return normalizePublicSolverConfig(payload['solverConfig']);
}

/**
 * Convert legacy builder payload or partial v2 payload to strict TaskInputPayload.
 */
export function buildStoreTaskV2Payload(
  payload: unknown,
  options?: StoreTaskRequestOptions
): TaskInputPayload {
  if (isTaskInputPayload(payload) && !options) {
    const p = payload as TaskInputPayload;
    const src = p as unknown as Record<string, unknown>;
    const ctx = resolveApiCoordinateContext(src);
    const map = buildMapSection(src, p.taskName, ctx);
    return applyPublicCoordinates(
      {
        ...p,
        map,
        field: p.field
          ? {
              ...p.field,
              regionalDivision: normalizeRegionalDivisionList(p.field.regionalDivision),
              subfieldList: normalizeSubfieldList(p.field.subfieldList),
              threshold: ensureFieldThresholdOpt(p.field.threshold),
            }
          : p.field,
        risList: p.risList ? normalizeRisList(p.risList) : p.risList,
        bsList: p.bsList ? normalizeStoreTaskBsList(p.bsList, { planningMode: true }) : p.bsList,
        apList: p.apList ? normalizeStoreTaskApList(p.apList, { planningMode: true }) : p.apList,
        obstacleList: normalizeObstacleList(p.obstacleList),
        algorithm: normalizeStoreTaskAlgorithm(p.algorithm, src),
        solverConfig: normalizePublicSolverConfig(p.solverConfig),
      },
      ctx
    );
  }

  const src = asRecord(payload);
  const legacyMeta = asRecord(src['task_meta']);
  const taskId =
    options?.taskId !== undefined
      ? String(options.taskId)
      : String(src['taskId'] ?? src['taskid'] ?? legacyMeta['taskid'] ?? '');
  const sessionId = String(
    src['sessionId'] ?? src['sessionid'] ?? legacyMeta['sessionid'] ?? ''
  );
  const taskName =
    options?.taskName !== undefined
      ? String(options.taskName)
      : String(src['taskName'] ?? legacyMeta['taskName'] ?? '');
  const action: StoreTaskAction = options?.action ?? (taskId ? 'update' : 'create');
  const ctx = resolveApiCoordinateContext(src);

  return applyPublicCoordinates({
    action,
    sessionId,
    taskId,
    taskName,
    createTime: String(src['createTime'] ?? ''),
    map: buildMapSection(src, taskName, ctx),
    field: buildFieldSection(src),
    bsList: normalizeStoreTaskBsList(src['bsList'], {
      planningMode: !src['isSimulation'],
    }),
    apList: normalizeStoreTaskApList(src['apList'], {
      planningMode: !src['isSimulation'],
    }),
    risList: normalizeRisList(src['risList']),
    ueList: parseUeList(src),
    obstacleList: normalizeObstacleList(parseObstacleList(src)),
    slice: normalizeStoreTaskSlice(src['slice']),
    algorithm: buildAlgorithmSection(src),
    solverConfig: resolveSolverConfig(src),
  }, ctx);
}

/**
 * Convert legacy / builder payload to v2 TaskInputPayload for POST /api/simulation.
 * Aligns with yaml `TaskInputPayload` + `TaskSimulation*` examples (no `action` field).
 */
export function buildSimulationV2Payload(
  payload: unknown,
  options?: SimulationRequestOptions
): Record<string, unknown> {
  const src: Record<string, unknown> = { ...asRecord(payload), isSimulation: true };
  const legacyMeta = asRecord(src['task_meta']);

  const taskId =
    options?.taskId !== undefined
      ? String(options.taskId)
      : String(src['taskId'] ?? src['taskid'] ?? legacyMeta['taskid'] ?? '');
  const sessionId =
    options?.sessionId !== undefined
      ? String(options.sessionId)
      : String(
          src['sessionId'] ?? src['sessionid'] ?? legacyMeta['sessionid'] ?? ''
        );
  const taskName =
    options?.taskName !== undefined
      ? String(options.taskName)
      : String(src['taskName'] ?? legacyMeta['taskName'] ?? '');

  const ctx = resolveApiCoordinateContext(src);
  const body: Record<string, unknown> = {
    sessionId,
    taskName,
    createTime: String(src['createTime'] ?? ''),
    map: buildMapSection(src, taskName, ctx),
    field: buildFieldSection(src),
    bsList: normalizeStoreTaskBsList(src['bsList'], { planningMode: false }),
    apList: normalizeStoreTaskApList(src['apList'], { planningMode: false }),
    risList: normalizeRisList(src['risList']),
    ueList: parseUeList(src),
    obstacleList: normalizeObstacleList(parseObstacleList(src)),
    slice: normalizeStoreTaskSlice(src['slice']),
    algorithm: {
      ...normalizeStoreTaskAlgorithm(src['algorithm'], src),
      isSimulation: true,
    },
    solverConfig: resolveSolverConfig(src),
  };

  if (taskId) {
    body['taskId'] = taskId;
  }

  return applyPublicCoordinates(body, ctx);
}
