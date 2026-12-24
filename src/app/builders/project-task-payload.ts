import { BaseTaskPayloadBuilder } from './base-task-payload.builder';
import {
  buildStoreTaskApListV2,
  buildStoreTaskBsListV2,
  buildStoreTaskCandidateBsFromFieldRows,
  normalizeStoreTaskApList,
  normalizeStoreTaskBsList,
  partitionExistingBsRowsByProtocol,
} from './bs-legacy-serializer';
import { buildStoreTaskRisListV2 } from './ris-serializer.builder';
import { buildPlanningAlgorithm, validatePlanning, type PlanningSettings } from './planning-algorithm';
import { GIS_SIMULATION_DEFAULTS, LEGACY_SIMULATION_REQUEST_DEFAULTS } from '../features/planner/project/task-payload-defaults';
import type {
  BaseTaskPayload, BaseTaskPayloadBuilderInput, TaskPayloadRegionalDivisionItem, TaskPayloadSubfieldItem,
} from '../models/task-payload.model';
import {
  normalizeDefaultPathLossModel, normalizeProjectNetworkType, primaryPathLossModelId, toStoreTaskMapProtocol,
} from '../utils/default-path-loss-model.util';
import type { GpsAnchor } from '../utils/gps-coordinate.util';
import type { ApiCoordinateSystem } from '../utils/api-coordinate.util';
import type { TaskSlices } from '../utils/task-input-compatibility';

export interface ProjectTaskSnapshot {
  readonly input: BaseTaskPayloadBuilderInput;
  readonly floorHeight: number;
  readonly regionalDivision: TaskPayloadRegionalDivisionItem[];
  readonly subfieldList: TaskPayloadSubfieldItem[];
  readonly obstacleList: Record<string, unknown>[];
  readonly planningMode: boolean;
  readonly onlyRealBsPosition: boolean;
  readonly slice?: TaskSlices;
  readonly mapContext: {
    map?: { floorInfo: Record<string, unknown>[] };
    mapSource?: Record<string, unknown>;
    fieldMapSource: 'gis' | 'glb';
    coordinateSystem?: ApiCoordinateSystem;
    gpsAnchor?: GpsAnchor;
    gpsBounds?: { latitudeMin: number; latitudeMax: number; longitudeMin: number; longitudeMax: number };
  };
}

export function prepareProjectTaskPayloads(snapshot: ProjectTaskSnapshot, builder: BaseTaskPayloadBuilder) {
  const base = builder.build(snapshot.input);
  const settings = snapshot.input.planning as unknown as PlanningSettings;
  const field = snapshot.input.basicField;
  const terminals = field.ueList?.map((ue, i) => ({
    id: ue.id ?? i + 1, ...(ue.floorId != null && { floorId: ue.floorId }), position: [ue.x, ue.y, ue.z], rxGain: ue.rxGain ?? 0,
  }));
  const members = {
    ...(snapshot.slice && { slice: snapshot.slice }),
    ...(terminals?.length && { ueList: terminals }),
  };
  const algorithm = snapshot.planningMode && settings.tddConfig ? buildPlanningAlgorithm(settings, field) : undefined;
  return {
    store: { ...buildProjectStorePayload(snapshot, base, settings, algorithm), ...members },
    validatePlanning: () => validatePlanning(settings, field, algorithm),
    buildSimulation: () => ({ ...buildProjectSimulationPayload(snapshot, base), ...members }),
  };
}

function buildProjectStorePayload(snapshot: ProjectTaskSnapshot, payload: BaseTaskPayload, settings: PlanningSettings, algorithm?: ReturnType<typeof buildPlanningAlgorithm>): BaseTaskPayload {
  const { input, floorHeight, planningMode } = snapshot;
  const field = input.basicField;
  const { cellularRows, wifiRows } = partitionExistingBsRowsByProtocol(field.existingBs);
  // Keep both independent pools in drafts, even when their coordinates coincide.
  // Calculation filtering is performed separately by the workflow.
  const candidates = field.candidateBs ?? [];
  const keepPools = planningMode || candidates.some(row => row.pool != null);
  const candidateAp = buildStoreTaskCandidateBsFromFieldRows(candidates.filter(row => row.pool === 'ap'));
  const candidateBs = keepPools ? buildStoreTaskCandidateBsFromFieldRows(candidates.filter(row => row.pool !== 'ap'), {
    id: Number(settings.tddConfig?.antenna), frequency: Number(settings.duplexMode === 'FDD'
      ? settings.fddConfig?.dlCenterFreqMHz : settings.tddConfig?.centerFreqMHz),
  }) : null;
  const listOptions = { planningMode: keepPools, candidateBs, candidateAp, wifiBand: field.wifiBand, fiveGBand: field.band };
  const defaultPathLossModel = normalizeDefaultPathLossModel(
    field.defaultPathLossModel,
    normalizeProjectNetworkType(field.networkType),
  );
  const risList = buildStoreTaskRisListV2(field.intelligentPanels, planningMode ? field.candidateRis : []);
  return Object.assign({}, payload, snapshot.mapContext, {
    altitude: floorHeight,
    sceneFloorHeight: floorHeight,
    bsList: normalizeStoreTaskBsList(buildStoreTaskBsListV2(cellularRows, listOptions), { planningMode: keepPools }),
    apList: normalizeStoreTaskApList(buildStoreTaskApListV2(wifiRows, listOptions), { planningMode: keepPools }),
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
    ...(algorithm && { algorithm }),
    mapProtocol: toStoreTaskMapProtocol(field.networkType),
    field: {
      ...payload.field,
      ...(algorithm && { ueScalingFactor: Number(settings.tddConfig.spreadFactor) }),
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
  const cutHeights = (field.cutHeights ?? []).filter(height => Number.isFinite(height));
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

