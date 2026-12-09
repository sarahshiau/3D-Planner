import { BaseTaskPayloadBuilder } from './base-task-payload.builder';
import {
  buildStoreTaskApListV2,
  buildStoreTaskBsListV2,
  buildStoreTaskCandidateBsFromFieldRows,
  hasStoreTaskCandidateBsData,
  normalizeStoreTaskApList,
  normalizeStoreTaskBsList,
  normalizeStoreTaskCandidateBs,
  partitionExistingBsRowsByProtocol,
} from './bs-legacy-serializer';
import { buildStoreTaskRisListV2 } from './ris-serializer.builder';
import { GIS_SIMULATION_DEFAULTS, LEGACY_SIMULATION_REQUEST_DEFAULTS } from '../features/planner/project/task-payload-defaults';
import type {
  BaseTaskPayload, BaseTaskPayloadBuilderInput, TaskPayloadRegionalDivisionItem, TaskPayloadSubfieldItem,
} from '../models/task-payload.model';
import {
  normalizeDefaultPathLossModel, normalizeProjectNetworkType, primaryPathLossModelId, toStoreTaskMapProtocol,
} from '../utils/default-path-loss-model.util';
import type { GpsAnchor } from '../utils/gps-coordinate.util';

export interface ProjectTaskSnapshot {
  readonly input: BaseTaskPayloadBuilderInput;
  readonly floorHeight: number;
  readonly regionalDivision: TaskPayloadRegionalDivisionItem[];
  readonly subfieldList: TaskPayloadSubfieldItem[];
  readonly obstacleList: Record<string, unknown>[];
  readonly planningMode: boolean;
  readonly onlyRealBsPosition: boolean;
  readonly mapContext: {
    mapSource?: Record<string, unknown>;
    fieldMapSource: 'gis' | 'glb';
    gpsAnchor?: GpsAnchor;
    gpsBounds?: { latitudeMin: number; latitudeMax: number; longitudeMin: number; longitudeMax: number };
  };
}

export function prepareProjectTaskPayloads(snapshot: ProjectTaskSnapshot, builder: BaseTaskPayloadBuilder) {
  const base = builder.build(snapshot.input);
  return {
    store: buildProjectStorePayload(snapshot, base),
    buildSimulation: () => buildProjectSimulationPayload(snapshot, base),
  };
}

function buildProjectStorePayload(snapshot: ProjectTaskSnapshot, payload: BaseTaskPayload): BaseTaskPayload {
  const { input, floorHeight, planningMode } = snapshot;
  const field = input.basicField;
  const { cellularRows, wifiRows } = partitionExistingBsRowsByProtocol(field.existingBs);
  let candidateBs: ReturnType<typeof buildStoreTaskCandidateBsFromFieldRows> | null = null;
  if (planningMode) {
    const fromPayload = normalizeStoreTaskCandidateBs(payload.bsList?.candidateBs);
    if (hasStoreTaskCandidateBsData(fromPayload)) {
      candidateBs = fromPayload;
    } else if (field.candidateBs.length > 0) {
      const firstCellular = cellularRows[0];
      candidateBs = buildStoreTaskCandidateBsFromFieldRows(field.candidateBs, {
        id: firstCellular?.antenna?.antennaID,
        frequency: firstCellular?.antennaRuntime?.selectedFrequency ?? undefined,
      });
    }
  }
  const listOptions = { planningMode, candidateBs, wifiBand: field.wifiBand, fiveGBand: field.band };
  const defaultPathLossModel = normalizeDefaultPathLossModel(
    field.defaultPathLossModel,
    normalizeProjectNetworkType(field.networkType),
  );
  const risList = buildStoreTaskRisListV2(field.intelligentPanels);
  return Object.assign({}, payload, snapshot.mapContext, {
    altitude: floorHeight,
    sceneFloorHeight: floorHeight,
    bsList: normalizeStoreTaskBsList(buildStoreTaskBsListV2(cellularRows, listOptions), { planningMode }),
    apList: normalizeStoreTaskApList(buildStoreTaskApListV2(wifiRows, listOptions), { planningMode }),
    defaultBs: '',
    defaultBsAnt: '',
    candidateBs: '',
    candidateBsAnt: '',
    risList,
    ris: risList.defaultRis,
    ...(!field.ueList?.length ? { ueCoordinate: '', ueRxGain: '[]', useUeCoordinate: 0 } : {}),
    obstacleList: snapshot.obstacleList,
    ...(!snapshot.obstacleList.length && !field.buildingMeshes?.length ? { obstacleInfo: '' } : {}),
    isSimulation: !planningMode,
    mapProtocol: toStoreTaskMapProtocol(field.networkType),
    field: {
      ...payload.field,
      defaultPathLossModel,
      regionalDivision: snapshot.regionalDivision,
      subfieldList: snapshot.subfieldList,
      threshold: {
        sinr: Number(field.sinrThreshold),
        snr: GIS_SIMULATION_DEFAULTS.snrThreshold,
        rsrp: Number(field.rsrpThreshold),
        rssi: GIS_SIMULATION_DEFAULTS.rssiThreshold,
        opt: { sinr: 0, rsrp: -105 },
      },
    },
    pathLossModelId: primaryPathLossModelId(defaultPathLossModel),
    solverConfig: field.solverConfig,
  });
}

function buildProjectSimulationPayload(
  snapshot: ProjectTaskSnapshot,
  base: BaseTaskPayload,
) {
  const { input, floorHeight, subfieldList, regionalDivision, obstacleList } = snapshot;
  const field = input.basicField;
  const defaults = LEGACY_SIMULATION_REQUEST_DEFAULTS;
  const sessionId = base.sessionid || base.task_meta?.sessionid || input.taskMeta.sessionId || defaults.sessionid;
  const cutHeights = (field.cutHeights ?? []).filter(height => Number.isFinite(height) && height !== 0);
  const listOptions = { planningMode: false, wifiBand: field.wifiBand, fiveGBand: field.band };
  const { cellularRows, wifiRows } = partitionExistingBsRowsByProtocol(field.existingBs);

  // Keep the established simulation fallback for projects with no radios.
  const simulatedAps = normalizeProjectNetworkType(field.networkType) === '5G' ? [] : wifiRows;
  const equipment = field.existingBs.length > 0
    ? {
        bsList: normalizeStoreTaskBsList(buildStoreTaskBsListV2(cellularRows, listOptions), listOptions),
        apList: normalizeStoreTaskApList(buildStoreTaskApListV2(simulatedAps, listOptions), listOptions),
        obstacleList,
      }
    : {};

  let planningOverrides = {};
  if (!snapshot.onlyRealBsPosition) {
    const planning = input.planning as LegacySimulationPlanning;
    const planningMode = String(planning.mode ?? planning.planningMode ?? '').toLowerCase() === 'planning';
    const objectives = planning.selectedPlanningMode === 'whole' ? planning.wholeObjectives
      : planning.selectedPlanningMode === 'area' ? planning.areaObjectives
      : undefined;
    planningOverrides = {
      rsrpThreshold: objectives?.rsrp?.threshold ?? -90,
      maxConnectionNum: Number(planning.maxUePerTx ?? defaults.maxConnectionNum ?? 75),
      availableNewBsNumber: planningMode && planning.txCountMode === 'manual' ? Number(planning.txCountManual ?? 0) : 0,
      availableNewRisNumber: planning.risCountMode === 'manual'
        ? Number(planning.risCountManual ?? 0)
        : Number(defaults.availableNewRisNumber ?? 0),
    };
  }

  return {
    ...defaults,
    ...snapshot.mapContext,
    ...equipment,
    width: field.length ?? 0,
    height: field.width ?? 0,
    altitude: floorHeight > 0 ? floorHeight : (field.height ?? 0),
    resolution: field.heatmapGridMeters ?? 1,
    mapProtocol: toStoreTaskMapProtocol(field.networkType ?? defaults.mapProtocol),
    taskName: input.taskMeta.task_name || field.projectName || defaults.taskName,
    taskid: base.taskid || '',
    sessionid: sessionId,
    zValue: JSON.stringify(cutHeights.length > 0 ? cutHeights : [1.05]),
    ...(typeof field.rsrpThreshold === 'number' ? { rsrpThreshold: field.rsrpThreshold } : {}),
    ...(typeof field.sinrThreshold === 'number' ? { sinrThreshold: field.sinrThreshold } : {}),
    ...planningOverrides,
    obstacleInfo: String(base.obstacleInfo ?? defaults.obstacleInfo ?? ''),
    ueCoordinate: base.ueCoordinate ?? '',
    ueRxGain: base.ueRxGain ?? '[]',
    useUeCoordinate: base.useUeCoordinate ?? 0,
    risList: base.risList ?? { defaultRis: [], candidateRis: [] },
    subfieldList,
    field: { ...(base.field ?? defaults.field), regionalDivision, subfieldList },
    isSimulation: true,
    solverConfig: field.solverConfig,
  };
}

interface LegacySimulationPlanning {
  mode?: string;
  planningMode?: string;
  selectedPlanningMode?: string;
  wholeObjectives?: { rsrp?: { threshold?: number } };
  areaObjectives?: { rsrp?: { threshold?: number } };
  maxUePerTx?: number;
  txCountMode?: string;
  txCountManual?: number;
  risCountMode?: string;
  risCountManual?: number;
}

