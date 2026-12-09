/**
 * Base Task Payload Builder
 *
 * Constructs flat legacy payload from input sources.
 */

import {
  BaseTaskPayloadBuilderInput,
  BaseTaskPayload,
} from '../models/task-payload.model';
import type { IntelligentPanelFieldRow } from '../models/field-domain.model';
import { TASK_REQUEST_DEFAULTS } from '../features/planner/project/task-payload-defaults';
import { RisSerializerBuilder } from './ris-serializer.builder';
import { ObstacleSerializerBuilder, type BuildingObstacleSkipRecord } from './obstacle-serializer.builder';
import { normalizeProjectNetworkType } from '../utils/default-path-loss-model.util';
import { normalizePublicSolverConfig } from '../utils/solver-config.util';
import { normalizeEvaluationFuncForApi } from './evaluation-func.serializer';

export class BaseTaskPayloadBuilder {
  private readonly risSerializer = new RisSerializerBuilder();
  private readonly obstacleSerializer = new ObstacleSerializerBuilder();

  /** Building rows/meshes skipped during obstacle serialization (latest `build()`). Used for SimFinal diagnostics. */
  lastObstacleBuildingSkips: BuildingObstacleSkipRecord[] = [];

  private safeRatio(value: unknown, fallback = 0.95): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  private cloneEvaluationFunc(defaults: any): any {
    return JSON.parse(JSON.stringify(defaults?.evaluationFunc ?? {}));
  }

  private buildEvaluationFuncFromPlanning(input: BaseTaskPayloadBuilderInput, defaults: any): any {
    const planning: any = input.planning ?? {};
    const mode = planning.selectedPlanningMode ?? 'current';
    const ef = this.cloneEvaluationFunc(defaults);

    const whole = planning.wholeObjectives ?? {};
    const ue = planning.ueObjectives ?? {};
    const area = planning.areaObjectives ?? {};

    const fieldSource = mode === 'area' ? area : whole;
    const ueSource = ue;

    if (!ef.field) ef.field = {};
    if (!ef.ue) ef.ue = {};

    if (!ef.field.coverage) ef.field.coverage = {};
    if (!ef.field.sinr) ef.field.sinr = {};
    if (!ef.field.rsrp) ef.field.rsrp = {};
    if (!ef.field.throughput) ef.field.throughput = {};

    if (!ef.ue.coverage) ef.ue.coverage = {};
    if (!ef.ue.sinr) ef.ue.sinr = {};
    if (!ef.ue.throughput) ef.ue.throughput = {};

    const applyField = mode === 'whole' || mode === 'area';
    const applyUe = mode === 'ue';

    if (applyField) {
      ef.field.coverage.activate = !!fieldSource?.coverage?.enabled;
      ef.field.coverage.ratio = this.safeRatio(fieldSource?.coverage?.ratio);

      ef.field.sinr.activate = !!fieldSource?.sinr?.enabled;
      ef.field.sinr.ratio = fieldSource?.sinr?.enabled
        ? [
            {
              areaRatio: this.safeRatio(fieldSource?.sinr?.ratio),
              compliance: 'moreThan',
              value: Number(fieldSource?.sinr?.threshold ?? 15),
            },
          ]
        : [];

      ef.field.rsrp.activate = !!fieldSource?.rsrp?.enabled;
      ef.field.rsrp.ratio = fieldSource?.rsrp?.enabled
        ? [
            {
              areaRatio: this.safeRatio(fieldSource?.rsrp?.ratio),
              compliance: 'moreThan',
              value: Number(fieldSource?.rsrp?.threshold ?? -90),
            },
          ]
        : [];

      ef.field.throughput.activate = !!fieldSource?.throughput?.enabled;
      ef.field.throughput.ratio = fieldSource?.throughput?.enabled
        ? [
            {
              areaRatio: this.safeRatio(fieldSource?.throughput?.ratio),
              countRatio: this.safeRatio(fieldSource?.throughput?.ratio),
              compliance: 'moreThan',
              ULValue: 150,
              DLValue: 200,
            },
          ]
        : [];
    }

    if (applyUe) {
      ef.ue.coverage.activate = !!ueSource?.coverage?.enabled;
      ef.ue.coverage.ratio = this.safeRatio(ueSource?.coverage?.ratio);

      ef.ue.sinr.activate = !!ueSource?.sinr?.enabled;
      ef.ue.sinr.ratio = ueSource?.sinr?.enabled
        ? [
            {
              areaRatio: this.safeRatio(ueSource?.sinr?.ratio),
              compliance: 'moreThan',
              value: Number(ueSource?.sinr?.threshold ?? 15),
            },
          ]
        : [];

      ef.ue.throughput.activate = !!ueSource?.throughput?.enabled;
      ef.ue.throughput.ratio = ueSource?.throughput?.enabled
        ? [
            {
              areaRatio: this.safeRatio(ueSource?.throughput?.ratio),
              countRatio: this.safeRatio(ueSource?.throughput?.ratio),
              compliance: 'moreThan',
              ULValue: 150,
              DLValue: 200,
            },
          ]
        : [];
    }

    if (!ef.ue.throughputByDistance) ef.ue.throughputByDistance = { activate: false, ratio: [] };
    if (!ef.ue.throughputByRsrp) ef.ue.throughputByRsrp = { activate: false, ratio: [] };

    return normalizeEvaluationFuncForApi(ef) as typeof ef;
  }

  private buildLegacyPlanningFlags(input: BaseTaskPayloadBuilderInput): Record<string, any> {
    const planning: any = input.planning ?? {};
    const mode = planning.selectedPlanningMode ?? 'current';

    const whole = planning.wholeObjectives ?? {};
    const ue = planning.ueObjectives ?? {};
    const area = planning.areaObjectives ?? {};

    const fieldSource = mode === 'area' ? area : whole;
    const applyField = mode === 'whole' || mode === 'area';
    const applyUe = mode === 'ue';

    return {
      isCoverage: applyField ? !!fieldSource?.coverage?.enabled : false,
      coverageRatio: applyField ? this.safeRatio(fieldSource?.coverage?.ratio) : 0,

      isAverageSinr: applyField ? !!fieldSource?.sinr?.enabled : false,
      sinrRatio: applyField ? this.safeRatio(fieldSource?.sinr?.ratio) : 0,

      isAverageRsrp: applyField ? !!fieldSource?.rsrp?.enabled : false,
      rsrpRatio: applyField ? this.safeRatio(fieldSource?.rsrp?.ratio) : 0,
      rsrpThreshold: applyField
        ? Number(fieldSource?.rsrp?.threshold ?? -90)
        : Number((input.planning as any)?.rsrpThreshold ?? (input.payloadDefaults as any)?.rsrpThreshold ?? -90),

      isAvgThroughput: applyField ? !!fieldSource?.throughput?.enabled : false,
      throughputRatio: applyField ? this.safeRatio(fieldSource?.throughput?.ratio) : 0,

      isUeCoverage: applyUe ? !!ue?.coverage?.enabled : false,
      ueCoverageRatio: applyUe ? this.safeRatio(ue?.coverage?.ratio) : 0,

      isUeAvgSinr: applyUe ? !!ue?.sinr?.enabled : false,
      ueAvgSinrRatio: applyUe ? this.safeRatio(ue?.sinr?.ratio) : 0,

      isUeAvgThroughput: applyUe ? !!ue?.throughput?.enabled : false,
      ueAvgThroughputRatio: applyUe ? this.safeRatio(ue?.throughput?.ratio) : 0,
    };
  }

  /**
   * Build complete task payload from input
   */
  build(input: BaseTaskPayloadBuilderInput): BaseTaskPayload {
    this.lastObstacleBuildingSkips = [];
    const templateBase = {
      ...TASK_REQUEST_DEFAULTS,
      ...input.payloadDefaults,
    } as any;

        const taskMeta = this.buildTaskMeta(input, templateBase);
    
        const mapMeta = this.buildMapSection(input, templateBase);
    
        const obstacleMeta = this.buildObstacleSection(input, templateBase);
    
        const risMeta = this.buildRisSection(input, templateBase);
    
        const dynamicEvaluationFunc = this.buildEvaluationFuncFromPlanning(input, templateBase);
    
        const legacyPlanningFlags = this.buildLegacyPlanningFlags(input);
    
    const ueMeta = this.buildUeSection(input);
  
    const payload = this.cloneTemplate(templateBase) as BaseTaskPayload;

    payload.taskid = this.asString(taskMeta.taskid, this.asString(TASK_REQUEST_DEFAULTS.taskid, ''));
    payload.sessionid = this.asString(taskMeta.sessionid, this.asString(TASK_REQUEST_DEFAULTS.sessionid, ''));
    payload.taskName = this.asString(taskMeta.taskName, this.asString(TASK_REQUEST_DEFAULTS.taskName, ''));
    payload.createTime = this.asString(taskMeta.createTime, this.formatCreateTime(new Date()));
    payload.width = this.asNumber(mapMeta.width, 0);
    payload.height = this.asNumber(mapMeta.height, 0);
    payload.altitude = this.asNumber(mapMeta.altitude, 0);
    (payload as any).mapProtocol = this.asString((mapMeta as any).mapProtocol, this.asString((payload as any).mapProtocol, '5G'));
    (payload as any).lteBand = this.asString((mapMeta as any).lteBand, this.asString((payload as any).lteBand, 'n78'));
    (payload as any).wifiBand = this.asString((mapMeta as any).wifiBand, this.asString((payload as any).wifiBand, ''));
    payload.obstacleInfo = this.asString(
      (obstacleMeta as any).obstacleInfo,
      this.asString((payload as any).obstacleInfo, '')
    );
    payload.risList = {
      defaultRis: this.asArray((risMeta as any).ris, this.asArray((payload as any).risList?.defaultRis, [])),
      candidateRis: [],
    };
    (payload as any).evaluationFunc = dynamicEvaluationFunc;
    Object.assign(payload as any, legacyPlanningFlags);
    (payload as any).goalMode =
      (input.planning as any)?.selectedPlanningMode === 'current' ? 'simulation' : 'planning';
    (payload as any).planningMode =
      (input.planning as any)?.selectedPlanningMode ?? 'current';
    payload.solverConfig = normalizePublicSolverConfig(
      (input.basicField as any)?.solverConfig ?? (payload as any).solverConfig
    );

  // Apply UE section to payload
  (payload as any).ueCoordinate = (ueMeta as any).ueCoordinate ?? '';
  (payload as any).ueRxGain = (ueMeta as any).ueRxGain ?? '[]';
  (payload as any).useUeCoordinate = (ueMeta as any).useUeCoordinate ?? 0;

    const taskMetaCompat: any = {};
    Object.defineProperty(taskMetaCompat, 'taskid', {
      get: () => payload.taskid,
      set: (v: string) => { payload.taskid = this.asString(v, ''); },
      enumerable: true,
    });
    Object.defineProperty(taskMetaCompat, 'sessionid', {
      get: () => payload.sessionid,
      set: (v: string) => { payload.sessionid = this.asString(v, ''); },
      enumerable: true,
    });
    Object.defineProperty(taskMetaCompat, 'task_id', {
      get: () => payload.taskid,
      set: (v: string) => { payload.taskid = this.asString(v, ''); },
      enumerable: true,
    });
    taskMetaCompat.taskName = payload.taskName;
    taskMetaCompat.createTime = payload.createTime;
    taskMetaCompat.isSimulation = payload.isSimulation;

    const mapCompat: any = {};
    Object.defineProperty(mapCompat, 'width', { get: () => payload.width, enumerable: true });
    Object.defineProperty(mapCompat, 'height', { get: () => payload.height, enumerable: true });
    Object.defineProperty(mapCompat, 'altitude', { get: () => payload.altitude, enumerable: true });

    Object.defineProperty(payload, 'task_meta', {
      value: taskMetaCompat,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(payload, 'map', {
      value: mapCompat,
      enumerable: false,
      configurable: true,
    });

    
    return payload;
  }

  /**
   * Build task metadata section
   */
  private buildTaskMeta(input: BaseTaskPayloadBuilderInput, defaults: any): Partial<BaseTaskPayload> {
    return {
      taskid: this.asString(input.taskMeta.taskId ?? input.taskMeta.task_id ?? defaults.taskid, ''),
      sessionid: this.asString(input.taskMeta.sessionId ?? defaults.sessionid, ''),
      createTime: this.formatCreateTime(input.taskMeta.now || new Date()),
      taskName: this.asString(input.taskMeta.task_name || input.basicField.projectName || defaults.taskName, 'Untitled Task'),
      isSimulation: true,
    };
  }

  /**
   * Build map section
   */
  private buildMapSection(input: BaseTaskPayloadBuilderInput, defaults: any): Partial<BaseTaskPayload> {
    const gridResolution = this.gridToResolution(input.basicField.heatmapGrid);
    const resolution = !isNaN(gridResolution) ? gridResolution : this.asNumber(defaults.resolution, 1);
    const zValueArray =
      input.basicField.cutHeights && input.basicField.cutHeights.length > 0
        ? input.basicField.cutHeights
        : [];

    const zValue = JSON.stringify(zValueArray);
    const networkType = normalizeProjectNetworkType(input.basicField.networkType);
    const lteBand = networkType === 'WiFi'
      ? ''
      : this.asString(input.basicField.band || defaults.lteBand, 'n78');
    const wifiBand = networkType === '5G'
      ? ''
      : this.asString((input.basicField as any).wifiBand || defaults.wifiBand, '2.4GHz');

    return {
      width: this.asNumber(input.basicField.length, 0),
      height: this.asNumber(input.basicField.width, 0),
      altitude: this.asNumber(input.basicField.height, 0),
      mapName: this.asString(defaults.mapName, this.asString(TASK_REQUEST_DEFAULTS.mapName, 'test_999')),
      mapProtocol: this.asString(input.basicField.networkType || defaults.mapProtocol, '5G'),
      lteBand,
      wifiBand,
      geographicalNorth: this.asNumber(defaults.geographicalNorth, 0),
      resolution,
      zValue,
    };
  }

  /**
   * Build RIS section
   */
  private buildRisSection(input: BaseTaskPayloadBuilderInput, defaults: any): Partial<BaseTaskPayload> {
    const bf = input.basicField as any;
    const fromPanels: IntelligentPanelFieldRow[] = Array.isArray(bf.intelligentPanels)
      ? bf.intelligentPanels
      : [];
    const fromRisList = Array.isArray(bf.risList) ? bf.risList : [];
    const panelRows: IntelligentPanelFieldRow[] =
      fromPanels.length > 0
        ? fromPanels
        : fromRisList.length > 0
        ? (fromRisList as any[]).map((item: any, idx: number) => {
            const pos = Array.isArray(item.position) ? item.position : [];
            const x = Number(pos[0] ?? item.x);
            const y = Number(pos[1] ?? item.y);
            const z = Number(pos[2] ?? item.z);
            return {
              id: `ris_collect_${idx}`,
              seq: idx + 1,
              category: 'intelligentPanel',
              risID: item.risID ?? item.risId ?? null,
              risId: item.risID ?? item.risId ?? null,
              profileID: item.profileID ?? item.profileId ?? null,
              profileId: item.profileID ?? item.profileId ?? null,
              x: Number.isFinite(x) ? x : 0,
              y: Number.isFinite(y) ? y : 0,
              z: Number.isFinite(z) ? z : 0,
              position: { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, z: Number.isFinite(z) ? z : 0 },
              insHorizontal: item.insHorizontal ?? 0,
              insVertical: item.insVertical ?? 0,
              installHorizontalAngle: item.insHorizontal ?? 0,
              installVerticalAngle: item.insVertical ?? 0,
            } as IntelligentPanelFieldRow;
          })
        : [];
    const ris = this.risSerializer.serialize(panelRows);
    const candidateRis: any[] = [];

    return {
      defaultRis: null,
      candidateRis: null,
      candidateRisList: candidateRis,
      ris,
      risList: {
        defaultRis: ris,
        candidateRis,
      },
      availableNewRisNumber: this.asNumber(defaults.availableNewRisNumber, 0),
    };
  }

  /**
   * Build UE section
   */
  private buildUeSection(input: BaseTaskPayloadBuilderInput): Partial<BaseTaskPayload> {
    // Single source of truth: basicField.ueList (already normalised by EditScene before passing in)
    const rawList: any[] = Array.isArray(input.basicField.ueList) ? input.basicField.ueList : [];

    // Sort ascending by id string so ordering is deterministic
    const ueSource = [...rawList].sort((a, b) => {
      const ai = String(a?.id ?? '');
      const bi = String(b?.id ?? '');
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    });

    const ueCoordinates: Array<[number, number, number]> = ueSource.map(ue => [
      Number(ue.x ?? 0),
      Number(ue.y ?? 0),
      Number(ue.z ?? 0),
    ]);
    const ueCoordinate = ueSource.length > 0 ? this.encodeVector3PipeList(ueCoordinates) : '';
    const rxGainValues: number[] = ueSource.map(ue => {
      const g = Number(ue.rxGain);
      return Number.isFinite(g) ? g : 0;
    });
    const ueRxGain = ueSource.length > 0 ? this.encodeNumberArray(rxGainValues) : '[]';
    // useUeCoordinate is driven entirely by whether there are UE rows in the store
    const useUeCoordinate = ueSource.length > 0 ? 1 : 0;

    
    return {
      ueCoordinate,
      ueRxGain,
      useUeCoordinate,
    };
  }

  /**
   * Build obstacle section
   */
  private buildObstacleSection(input: BaseTaskPayloadBuilderInput, defaults: any): Partial<BaseTaskPayload> {
    const obstacleInfo = this.obstacleSerializer.serializeObstacleInfo({
      basicRows: input.basicField.obstacles,
      // Add map-generated / OSM buildings into the same legacy obstacleInfo tuple flow.
      // Missing critical geometry fields are handled by serializer as warn + skip.
      buildingRows: (input.basicField as any).buildingRows ?? [],
      buildingMeshes: input.basicField.buildingMeshes ?? [],
    });
    this.lastObstacleBuildingSkips = [...this.obstacleSerializer.getLastBuildingSkips()];

    return {
      obstacleInfo: obstacleInfo || this.asString(defaults.obstacleInfo, ''),
    };
  }

  /**
   * Encode number array to JSON array string format
   * Format: "[1,2,3]"
   */
  private encodeNumberArray(values: number[]): string {
    return JSON.stringify(values);
  }

  /**
   * Encode Vector3 points to pipe-delimited string
   * Format: "[x1,y1,z1]|[x2,y2,z2]|..."
   */
  private encodeVector3PipeList(points: Array<[number, number, number]>): string {
    return points.map(([x, y, z]) => `[${x},${y},${z}]`).join('|');
  }

  /**
   * Convert grid string to resolution number
   * Supports: '1x1' => 1, '0.5x0.5' => 0.5, others => NaN
   */
  private gridToResolution(grid?: string): number {
    if (!grid) return NaN;

    const match = grid.match(/([\d.]+)x([\d.]+)/);
    if (!match) return NaN;

    const value = parseFloat(match[1]);
    return isNaN(value) ? NaN : value;
  }

  /**
   * Format create time to YYYY-MM-DD HH:mm:ss
   */
  private formatCreateTime(now: Date | number): string {
    const date = typeof now === 'number' ? new Date(now) : now;

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');

    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
  }

  private asNumber(value: unknown, fallback: number): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private asString(value: unknown, fallback: string): string {
    if (typeof value === 'string') return value;
    if (value === null || value === undefined) return fallback;
    return String(value);
  }

  private asArray<T = any>(value: unknown, fallback: T[]): T[] {
    return Array.isArray(value) ? value as T[] : fallback;
  }

  private cloneTemplate<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
