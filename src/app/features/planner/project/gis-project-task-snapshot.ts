import type { BaseTaskPayloadBuilder } from '../../../builders/base-task-payload.builder';
import { normalizeEvaluationFuncForApi } from '../../../builders/evaluation-func.serializer';
import { prepareProjectTaskPayloads, type ProjectTaskSnapshot } from '../../../builders/project-task-payload';
import { serializeGisRegionalDivisions } from '../../../builders/regional-division-payload.serializer';
import { serializeSubfieldPayloadRows } from '../../../builders/subfield-payload.serializer';
import type { FieldDomainState } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { GisTaskWorkflow } from '../../../services/gis-task-workflow.service';
import type { ResourceCatalogService } from '../../../services/resource-catalog.service';
import type { ProjectSaveAction } from '../../../services/gis-task-workflow.service';
import type {
  BaseTaskPayload,
  BaseTaskPayloadBuilderInput,
  TaskPayloadSubfieldItem,
} from '../../../models/task-payload.model';
import type { BuildingObstacleMeasurement } from '../../../utils/building-obstacle-normalize.helper';
import { buildRectangleVertices } from '../../../utils/field-rectangle.util';
import {
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  primaryPathLossModelId,
} from '../../../utils/default-path-loss-model.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import { positiveResourceId } from '../../../utils/resource-catalog.util';
import { normalizePublicSolverConfig } from '../../../utils/solver-config.util';
import type { FieldSettings } from '../field/field-settings';
import type { GoalMode } from '../editing/editor-events';
import type { GisFieldSceneSync } from '../scene/gis-field-scene-sync';
import type { GisSceneTaskMeasurements } from '../scene/gis-scene-task-measurements';
import type { GisProjectSettings } from './gis-project-settings';
import { GIS_SIMULATION_DEFAULTS } from './task-payload-defaults';
import {
  isUserPlacedGisObstacle,
  serializeGisTaskObstacle,
  type GisTaskObstacleMeasurement,
} from './gis-task-obstacle';

export type CommittedMapMeta = {
  bbox: { south: number; west: number; north: number; east: number };
  widthMeters: number;
  heightMeters: number;
  altitudeMeters: number;
  centerLatitude: number;
  centerLongitude: number;
};

interface GisProjectSnapshotInput {
  settings: FieldSettings;
  field: FieldDomainState;
  meta: CommittedMapMeta | null;
  sceneName: string;
  taskId: string;
  sessionId: string;
  now: Date;
  sceneBuildingMeshes: BuildingObstacleMeasurement[];
  obstacleList: Record<string, unknown>[];
  userPlacedObstacles: FieldDomainState['obstacles'];
  subfieldList: TaskPayloadSubfieldItem[];
  floorHeight: number;
  planningMode: boolean;
  planningSettings: Record<string, unknown> | null;
  onlyRealBsPosition: boolean;
  gpsAnchor: GpsAnchor | null;
}

export interface GisTaskSceneMeasurements {
  sceneBuildingMeshes: BuildingObstacleMeasurement[];
  floorHeight: number;
  obstacles: GisTaskObstacleMeasurement[];
  legacyObservations: { x: number; y: number; width: number; length: number; angleDeg: number }[];
}

interface GisProjectSnapshotSource {
  field: FieldDomainStoreService;
  catalog: Pick<ResourceCatalogService, 'defaultRis' | 'firstProfile'>;
  readSettings(): FieldSettings;
  readProject(): Pick<
    GisProjectSnapshotInput,
    'meta' | 'sceneName' | 'taskId' | 'sessionId' | 'planningMode' | 'planningSettings' | 'gpsAnchor'
  > & { onlyRealBsPosition?: boolean };
  registerMapBuildings(): void;
  measure(
    field: FieldDomainState,
    settings: FieldSettings,
    mapAltitude: number | undefined,
  ): GisTaskSceneMeasurements;
}

export interface GisStoreDraft {
  payload: BaseTaskPayload;
  editorState: string;
}

export class GisProjectTasks {
  private savedState: string | null = null;

  constructor(
    private readonly source: {
      field: FieldDomainStoreService;
      catalog: GisProjectSnapshotSource['catalog'];
      settings: GisProjectSettings;
      sync: GisFieldSceneSync;
      measurements: GisSceneTaskMeasurements;
      workflow: Pick<GisTaskWorkflow, 'projectTaskId' | 'save'>;
      builder: BaseTaskPayloadBuilder;
      readEditor(): {
        sceneName: string;
        sessionId: string;
        goalMode: GoalMode;
        planningSettings: Record<string, unknown> | null;
      };
    },
  ) {}

  get taskName(): string {
    return this.source.settings.taskName(this.source.readEditor().sceneName);
  }

  get hasChanges(): boolean {
    return this.editorState() !== this.savedState;
  }

  markLoaded(): void {
    this.savedState = this.editorState();
  }

  private editorState(projectName = this.source.settings.field.projectName): string {
    const { settings, field, readEditor } = this.source;
    const { goalMode, planningSettings } = readEditor();
    return JSON.stringify([{ ...settings.field, projectName }, field.snapshot, goalMode, planningSettings]);
  }

  prepare(signal?: AbortSignal) {
    const { field, catalog, settings, sync, measurements, workflow, builder, readEditor } = this.source;
    return prepareGisProjectTaskPayloads(
      {
        field,
        catalog,
        readSettings: () => settings.field,
        readProject: () => {
          const { sceneName, sessionId, goalMode, planningSettings } = readEditor();
          const diagnostics = globalThis as typeof globalThis & { __simOnlyRealBsPosition?: boolean };
          return {
            meta: settings.map,
            sceneName,
            taskId: workflow.projectTaskId,
            sessionId,
            planningMode: goalMode === 'planning',
            planningSettings,
            onlyRealBsPosition: diagnostics.__simOnlyRealBsPosition,
            gpsAnchor: settings.gpsAnchor,
          };
        },
        registerMapBuildings: () => sync.registerMapBuildings(),
        measure: (field, settings, altitude) => measurements.read(field, settings, altitude),
      },
      builder,
      signal,
    );
  }

  async prepareForCompute(signal: AbortSignal) {
    const payloads = await this.prepare(signal);
    // The editor may change while storeTask is in flight. Only acknowledge this snapshot.
    const submitted = this.editorState();
    return {
      ...payloads,
      onStored: () => {
        this.savedState = submitted;
      },
    };
  }

  async storePayload(signal?: AbortSignal) {
    return (await this.prepare(signal)).store;
  }

  async captureStoreDraft(name: string, signal?: AbortSignal): Promise<GisStoreDraft> {
    const payload = await this.storePayload(signal);
    // Preparing the payload also settles field defaults such as floor height.
    return { payload, editorState: this.editorState(name) };
  }

  async save(action: ProjectSaveAction, name: string, signal?: AbortSignal, draft?: GisStoreDraft) {
    let preparedState: string | null = null;
    const saved = await this.source.workflow.save(
      action,
      name,
      async (runSignal) => {
        const captured = draft ?? (await this.captureStoreDraft(name, runSignal));
        preparedState = captured.editorState;
        return captured.payload;
      },
      signal,
    );
    if (preparedState !== null && !signal?.aborted) {
      this.savedState = preparedState;
    }
    return saved;
  }
}

export async function prepareGisProjectTaskPayloads(
  source: GisProjectSnapshotSource,
  builder: BaseTaskPayloadBuilder,
  signal?: AbortSignal,
) {
  const snapshot = await captureGisProjectTaskSnapshot(source, signal);
  signal?.throwIfAborted();
  const settings = source.readSettings();
  if (snapshot.floorHeight > 0 && settings.height !== snapshot.floorHeight) {
    settings.height = snapshot.floorHeight;
  }
  return prepareProjectTaskPayloads(snapshot, builder);
}

async function fillMissingRisIds(
  field: FieldDomainStoreService,
  catalog: GisProjectSnapshotSource['catalog'],
  signal?: AbortSignal,
): Promise<void> {
  const panels = [...field.snapshot.intelligentPanels, ...field.snapshot.candidateRis];
  const missingRis = panels.some((row) => positiveResourceId(row.risID ?? row.risId) === null);
  if (!missingRis && panels.every((row) => positiveResourceId(row.profileID ?? row.profileId) !== null))
    return;
  const defaults = missingRis ? await catalog.defaultRis(signal) : { risID: null, profileID: null };
  const profiles = new Map<number, number | null>();
  if (defaults.risID !== null) profiles.set(defaults.risID, defaults.profileID);

  for (const row of panels) {
    signal?.throwIfAborted();
    const currentRis = positiveResourceId(row.risID ?? row.risId);
    const currentProfile = positiveResourceId(row.profileID ?? row.profileId);
    const risID = currentRis ?? defaults.risID;
    if (risID === null) throw new Error('RIS 目錄為空，請先新增 RIS 或為場域物件指定型號');
    // Give a default RIS only a profile that belongs to that model.
    let profileID = currentRis === null ? null : currentProfile;
    if (profileID === null) {
      if (!profiles.has(risID)) profiles.set(risID, await catalog.firstProfile(risID, signal));
      profileID = profiles.get(risID) ?? null;
    }
    if (profileID === null) throw new Error('RIS 配置目錄為空，請先新增配置或為場域物件指定配置');
    signal?.throwIfAborted();
    if (currentRis !== risID || currentProfile !== profileID) {
      const ids = { risID, risId: risID, profileID, profileId: profileID };
      if (row.category === 'candidateRis') field.updateCandidateRis(row.id, ids);
      else field.updateIntelligentPanel(row.id, ids);
    }
  }
}

export async function captureGisProjectTaskSnapshot(
  source: GisProjectSnapshotSource,
  signal?: AbortSignal,
): Promise<ProjectTaskSnapshot> {
  await fillMissingRisIds(source.field, source.catalog, signal);
  signal?.throwIfAborted();
  if (source.readSettings().fieldMapSource === 'gis') {
    try {
      source.registerMapBuildings();
    } catch (error) {
      console.warn('[StoreTask] could not register committed map buildings', error);
    }
  }
  const field = source.field.snapshot;
  const settings = { ...source.readSettings() };
  const now = new Date();
  const project = source.readProject();
  const { sceneBuildingMeshes, floorHeight, obstacles, legacyObservations } = source.measure(
    field,
    settings,
    project.meta?.altitudeMeters,
  );
  const subfieldList = field.subfields.length
    ? serializeSubfieldPayloadRows(field.subfields)
    : legacyObservations.map(
        ({ x, y, width, length, angleDeg }, index): TaskPayloadSubfieldItem => ({
          subfieldId: index + 1,
          floorId: 1,
          shape: {
            id: 0,
            vertices: buildRectangleVertices(x, y, width, length, angleDeg),
            verticesRotated: true,
            radius: 0,
            rotateAngle: angleDeg,
            rotateCenter: [x, y],
          },
        }),
      );
  return buildGisProjectTaskSnapshot({
    ...project,
    onlyRealBsPosition: project.onlyRealBsPosition ?? true,
    settings,
    field,
    now,
    floorHeight,
    sceneBuildingMeshes,
    subfieldList,
    obstacleList: obstacles.map(serializeGisTaskObstacle),
    userPlacedObstacles: field.obstacles.filter(isUserPlacedGisObstacle),
  });
}

export function parseGisHeatmapGrid(raw: string): number {
  const match = String(raw ?? '')
    .trim()
    .match(/^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i);
  return match ? Number(match[1]) : 1;
}

export function buildGisProjectTaskSnapshot({
  settings: fs,
  field: snapshot,
  meta,
  sceneName,
  taskId,
  sessionId,
  now,
  sceneBuildingMeshes,
  obstacleList,
  userPlacedObstacles,
  subfieldList: fieldSubfieldList,
  floorHeight,
  planningMode,
  planningSettings,
  onlyRealBsPosition,
  gpsAnchor,
}: GisProjectSnapshotInput): ProjectTaskSnapshot {
  // Task metadata（已儲存過則用 storedTaskId；新建專案首次 create 前為空字串）
  const createTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

  const safeNumberOr = (value: unknown, fallback: number): number => {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  // cutHeights：空字串要視為未填（不能因 Number('') => 0 而送出 0）
  const cutHeights = fs.cutHeights
    .map((v) => {
      const s = String(v ?? '').trim();
      if (!s) return NaN;
      return Number(s);
    })
    .filter((v) => Number.isFinite(v));
  const finalCutHeights = cutHeights.length > 0 ? cutHeights : [1.05];

  const heatmapGridMeters = parseGisHeatmapGrid(fs.heatmapGrid);
  const objectiveIndex = safeNumberOr(
    (snapshot as any)?.objectiveIndex,
    GIS_SIMULATION_DEFAULTS.objectiveIndex,
  );

  const ueSource = Array.isArray((snapshot as any)?.ueList)
    ? (snapshot as any).ueList
    : Array.isArray((snapshot as any)?.ue)
      ? (snapshot as any).ue
      : [];

  const ueListNormalized = (ueSource as any[]).map((ue: any) => ({
    id: ue.entityId ?? ue.seq,
    floorId: ue.floorId,
    x: safeNumberOr(ue?.x ?? ue?.position?.x, 0),
    y: safeNumberOr(ue?.y ?? ue?.position?.y, 0),
    z: safeNumberOr(ue?.z ?? ue?.position?.z, 1.5),
    rxGain: safeNumberOr(ue?.rxGain, 0),
  }));

  const regionalDivisionRows = Array.isArray(snapshot.regionalDivisions) ? snapshot.regionalDivisions : [];
  const subfieldRows = Array.isArray(snapshot.subfields) ? snapshot.subfields : [];

  const risSource = snapshot.intelligentPanels ?? [];

  const networkType = normalizeProjectNetworkType(fs.networkType);
  const defaultPathLossModel = normalizeDefaultPathLossModel(fs.defaultPathLossModel, networkType);
  const pathLossModelId = primaryPathLossModelId(defaultPathLossModel);

  const fieldRegionalDivision = serializeGisRegionalDivisions(snapshot, {
    fallbackPathLossModelId: pathLossModelId,
  });

  const evaluationFunc = normalizeEvaluationFuncForApi({
    field: {
      coverage: { activate: true, ratio: GIS_SIMULATION_DEFAULTS.coverageRatio },
      rsrp: { activate: true, ratio: [fs.rsrpThreshold] },
      sinr: { activate: true, ratio: [fs.sinrThreshold] },
      throughput: { activate: true, ratio: [100, 20] },
      subfield: [],
    },
    ue: {
      coverage: { activate: true, ratio: GIS_SIMULATION_DEFAULTS.ueCoverageRatio },
      sinr: { activate: true, ratio: [fs.sinrThreshold] },
      throughput: { activate: true, ratio: [100, 20] },
      throughputByDistance: { activate: false, ratio: [GIS_SIMULATION_DEFAULTS.ueTpByDistanceRatio] },
      throughputByRsrp: { activate: false, ratio: [GIS_SIMULATION_DEFAULTS.ueTpByRsrpRatio] },
    },
    subfield: [],
  });

  // Field data：場域設定欄位完全來自 fieldSettingsState
  const fieldData = {
    obstacles: userPlacedObstacles,
    existingBs: snapshot.existingBs || [],
    intelligentPanels: risSource,
    risList: risSource.map((r: any) => ({
      risID: r.risID ?? r.risId ?? null,
      profileID: r.profileID ?? r.profileId ?? null,
      position: [
        safeNumberOr(r.x ?? r.position?.x, 0),
        safeNumberOr(r.y ?? r.position?.y, 0),
        safeNumberOr(r.z ?? r.position?.z, 0),
      ] as [number, number, number],
      insHorizontal: r.insHorizontal ?? r.installHorizontalAngle ?? 0,
      insVertical: r.insVertical ?? r.installVerticalAngle ?? 0,
    })),
    candidateBs: snapshot.candidateBs || [],
    candidateRis: snapshot.candidateRis || [],
    ue: snapshot.ueList || [],
    zones: snapshot.zones || [],
    observe: snapshot.observes || [],
    regionalDivisions: regionalDivisionRows,
    subfields: subfieldRows,
    projectName: fs.projectName || sceneName || 'Untitled Project',
    length: fs.length,
    width: fs.width,
    height: fs.height,
    cutHeights: finalCutHeights,
    heatmapGrid: fs.heatmapGrid,
    heatmapGridMeters,
    networkType,
    defaultPathLossModel,
    band: fs.band,
    wifiBand: fs.wifiBand,
    rsrpThreshold: fs.rsrpThreshold,
    sinrThreshold: fs.sinrThreshold,
    solverConfig: normalizePublicSolverConfig(fs.solverConfig),
    ueList: ueListNormalized,
    // OSM buildings → buildingMeshes + mapSource bbox (not in obstacleList / basicRows).
    buildingRows: [],
    buildingMeshes: fs.fieldMapSource === 'gis' ? sceneBuildingMeshes : [],
  };

  const mapContext = {
    width_m: fs.length,
    height_m: fs.width,
    altitudeMeters: fs.height,
    center_latitude: meta?.centerLatitude ?? 0,
    center_longitude: meta?.centerLongitude ?? 0,
    bbox: meta?.bbox ?? null,
  };

  // Planning input
  const planningSeed: any = {
    planning_type: 'coverage' as const,
    objective_function: 'maximize_coverage',
    constraints: [],
    coverageRatio: GIS_SIMULATION_DEFAULTS.coverageRatio,
    ueCoverageRatio: GIS_SIMULATION_DEFAULTS.ueCoverageRatio,
    sinrRatio: GIS_SIMULATION_DEFAULTS.sinrRatio,
    throughputRatio: GIS_SIMULATION_DEFAULTS.throughputRatio,
    ueAvgSinrRatio: GIS_SIMULATION_DEFAULTS.ueAvgSinrRatio,
    ueAvgThroughputRatio: GIS_SIMULATION_DEFAULTS.ueAvgThroughputRatio,
    ueTpByDistanceRatio: GIS_SIMULATION_DEFAULTS.ueTpByDistanceRatio,
    ueTpByRsrpRatio: GIS_SIMULATION_DEFAULTS.ueTpByRsrpRatio,
    maxConnectionNum: GIS_SIMULATION_DEFAULTS.maxConnectionNum,
  };
  const planning: any = {
    ...planningSeed,
    ...(planningSettings ?? {}),
  };

  // Radio input
  const radio: any = {
    frequency_ghz: 4.85,
    bandwidth_mhz: 100,
    tx_power_dbm: 24,
    pathloss_model: 'COST231',
    duplex: GIS_SIMULATION_DEFAULTS.duplex,
    lteBand: GIS_SIMULATION_DEFAULTS.lteBand,
    pathLossModelId,
    powerMinRange: GIS_SIMULATION_DEFAULTS.powerMinRange,
    powerMaxRange: GIS_SIMULATION_DEFAULTS.powerMaxRange,
    tddFrameRatio: GIS_SIMULATION_DEFAULTS.tddFrameRatio,
    scs: 30,
    bandwidth: 100,
    frequency: 4850,
    txPower: 24,
    mimo: GIS_SIMULATION_DEFAULTS.mctsMimo,
    mcs: '256QAM-table',
    dlMcsTable: '256QAM-table',
    ulMcsTable: '64QAM-table',
  };

  const payloadDefaults = {
    objectiveIndex,
    createTime,
    evaluationFunc,
    pathLossModelId,
    lteBand: fs.band || GIS_SIMULATION_DEFAULTS.lteBand,
    wifiBand: fs.wifiBand,
    duplex: GIS_SIMULATION_DEFAULTS.duplex,
    coverageRatio: planning.coverageRatio,
    ueCoverageRatio: planning.ueCoverageRatio,
    sinrRatio: planning.sinrRatio,
    throughputRatio: planning.throughputRatio,
    ueAvgSinrRatio: planning.ueAvgSinrRatio,
    ueAvgThroughputRatio: planning.ueAvgThroughputRatio,
    ueTpByDistanceRatio: planning.ueTpByDistanceRatio,
    ueTpByRsrpRatio: planning.ueTpByRsrpRatio,
    maxConnectionNum: planning.maxConnectionNum,
    rsrpThreshold: fs.rsrpThreshold,
    sinrThreshold: fs.sinrThreshold,
    rssiThreshold: GIS_SIMULATION_DEFAULTS.rssiThreshold,
    snrThreshold: GIS_SIMULATION_DEFAULTS.snrThreshold,
    powerMinRange: radio.powerMinRange,
    powerMaxRange: radio.powerMaxRange,
    tddFrameRatio: radio.tddFrameRatio,
    scs: String(radio.scs),
    bandwidth: String(radio.bandwidth),
    frequency: String(radio.frequency),
    txPower: String(radio.txPower),
    mimoNumber: JSON.stringify([radio.mimo, radio.mimo]),
    ulMcsTableList: [radio.ulMcsTable, radio.ulMcsTable],
    dlMcsTableList: [radio.dlMcsTable, radio.dlMcsTable],
    mctsC: GIS_SIMULATION_DEFAULTS.mctsC,
    mctsMimo: GIS_SIMULATION_DEFAULTS.mctsMimo,
    mctsTemperature: GIS_SIMULATION_DEFAULTS.mctsTemperature,
    mctsTestTime: GIS_SIMULATION_DEFAULTS.mctsTestTime,
    mctsTime: GIS_SIMULATION_DEFAULTS.mctsTime,
    mctsTotalTime: GIS_SIMULATION_DEFAULTS.mctsTotalTime,
    isSimulation: true,
    isCoverage: true,
    isAverageSinr: true,
    isAvgThroughput: true,
    isUeCoverage: true,
    isUeAvgSinr: true,
    isUeAvgThroughput: true,
    isUeTpByDistance: false,
    isUeTpByRsrp: false,
    isBsNumberOptimization: false,
    isRisNumberOptimization: false,
    resolution: heatmapGridMeters,
    ueCoordinate: '',
    ueRxGain: '[]',
    useUeCoordinate: 0,
    zValue: finalCutHeights,
    subfieldList: fieldSubfieldList,
    field: {
      defaultPathLossModel,
      regionalDivision: fieldRegionalDivision,
      subfieldList: fieldSubfieldList,
    },
    regionalDivision: fieldRegionalDivision,
  };

  // Build input
  const input: BaseTaskPayloadBuilderInput = {
    taskMeta: {
      task_name: fs.projectName || sceneName || 'Untitled Task',
      task_id: taskId,
      project_name: fs.projectName || sceneName || 'Untitled Project',
      created_by: 'system',
      taskId: taskId,
      sessionId: sessionId,
      now: now,
      objectiveIndex,
      createTime,
    } as any,
    mapContext: mapContext,
    basicField: fieldData,
    planning: planning as any,
    radio: radio as any,
    payloadDefaults,
  };

  const { fieldMapSource } = fs;
  const bbox = fieldMapSource === 'gis' ? meta?.bbox : null;
  const mapSource = bbox
    ? { type: 'gis', provider: 'openstreetmap' }
    : fieldMapSource === 'glb'
      ? { type: 'glb', assetId: null, url: null }
      : null;
  return structuredClone<ProjectTaskSnapshot>({
    input,
    floorHeight,
    regionalDivision: fieldRegionalDivision,
    subfieldList: fieldSubfieldList,
    obstacleList,
    planningMode,
    onlyRealBsPosition,
    ...(fs.slice && { slice: fs.slice }),
    mapContext: {
      fieldMapSource,
      ...(fs.floorInfo && { map: { floorInfo: fs.floorInfo } }),
      ...(fs.coordinateSystem ? { coordinateSystem: fs.coordinateSystem } : {}),
      ...(mapSource ? { mapSource } : {}),
      ...(gpsAnchor ? { gpsAnchor } : {}),
      ...(bbox
        ? {
            gpsBounds: {
              latitudeMin: bbox.south,
              latitudeMax: bbox.north,
              longitudeMin: bbox.west,
              longitudeMax: bbox.east,
            },
          }
        : {}),
    },
  });
}
