// EditScene.component.ts
// 其餘你既有邏輯（Leaflet、MapPreview、StageB runtime）保持不動。

import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
  OnDestroy,
  OnInit,
  effect, inject,
  isDevMode,
  NgZone,
  signal,
  computed
} from '@angular/core';

import { Router } from '@angular/router';

import {
  Engine,
  Scene,
  ArcRotateCamera,
  UniversalCamera,
  HemisphericLight,
  Vector3,
  SceneLoader,
  AbstractMesh,
  Color4,
  Viewport,
  TransformNode,
  MeshBuilder,
  Mesh,
  StandardMaterial,
  PBRMaterial,
  Color3,
  FreeCamera,
  Camera,
  PointerEventTypes,
  Matrix,
  GizmoManager,
  DynamicTexture,
  Ray,
  Texture,
  Material,
  VertexBuffer,
  PointerDragBehavior,
  AssetContainer,
} from '@babylonjs/core';

import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';

import '@babylonjs/loaders/glTF';
import { GLTF2Export } from '@babylonjs/serializers/glTF';
import '@babylonjs/serializers/glTF/2.0/Extensions';
import earcut from 'earcut';

import { CreateGreasedLine } from '@babylonjs/core/Meshes/Builders/greasedLineBuilder';

import * as L from 'leaflet';
import * as Plotly from 'plotly.js-dist-min';

import { MapPreviewService } from '../../services/map-preview.service';
import { Renderer2 } from '@angular/core';
import { MapCoordinateService } from 'src/app/services/map-coordinate.service';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { CommittedMapData } from 'src/app/models/committed-map-data.model';
import { ResultDataService, ResultApiResponse, ResultMvpData } from 'src/app/services/result-data.service';
import { RisService } from 'src/app/services/ris.service';
import { createMapPin } from 'src/app/utils/map-pin.util';
import { sceneToMath, mathToScene } from 'src/app/utils/field-coordinate.util';
import { anchorFromFieldCenter, GpsAnchor, relativeToGps, RelativeMeters } from 'src/app/utils/gps-coordinate.util';
import { CoordInputMode } from 'src/app/components/coord-input/coord-input.component';
import {
  fieldSizeFromGpsBounds,
  formatSiteCoordinate,
  readHistoryGeoBBox,
  readHistoryMapKind,
  readRelativeMeters,
  readRelativePoint2D,
} from 'src/app/utils/api-coordinate.util';
import {
  clipPolygonToAxisAlignedRect,
  polygonXZAreaAbs,
} from 'src/app/utils/polygon-clip.util';
import { prepareSceneMaterialsForGlbExport } from 'src/app/utils/glb-export-material.util';
import { isDuplicateTaskName } from 'src/app/utils/task-name.util';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import {
  ObstacleFieldRow,
  ZoneFieldRow,
  ObserveFieldRow,
  FieldDomainState,
  FieldRowBase,
  RegionalDivisionFieldRow,
  SubfieldRow,
  ExistingBsFieldRow,
  IntelligentPanelFieldRow,
  CandidateBsFieldRow,
  CandidateRisFieldRow,
  UeFieldRow,
  SuggestedInstallPick,
} from 'src/app/models/field-domain.model';
import {
  fieldRowIdHasObjectPrefix,
  formatFieldObjectId,
  isLegacyCategoryFieldRowId,
  isNameBasedFieldRowId,
} from 'src/app/utils/field-object-id.util';
import { Subscription, firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { HttpClient } from '@angular/common/http';

// ===== [SIM_API_PHASE1] Imports =====
import { BaseTaskPayloadBuilder } from 'src/app/builders/base-task-payload.builder';
import { serializeRegionalDivisionPayloadRows } from 'src/app/builders/regional-division-payload.serializer';
import { serializeSubfieldPayloadRows } from 'src/app/builders/subfield-payload.serializer';
import { normalizeEvaluationFuncForApi } from 'src/app/builders/evaluation-func.serializer';
import { StoreTaskAction, TaskApiService } from 'src/app/services/task-api.service';
import { SimulationApiService } from 'src/app/services/simulation-api.service';
import { ResultApiService } from 'src/app/services/result-api.service';
import { AlertService } from 'src/app/services/alert.service';
import { BaseTaskPayloadBuilderInput } from 'src/app/models/task-payload.model';
import { TASK_PAYLOAD_MOCK_DEFAULTS } from 'src/app/mocks/task-payload.mock';
import { EditTaskPanelComponent } from './components/panels/edit-task-panel/edit-task-panel.component';
import {
  EditFieldPanelComponent,
  FieldCardSelectPayload,
} from './components/panels/edit-field-panel/edit-field-panel.component';
import { AntennaService } from 'src/app/services/antenna.service';
import { AuthService } from 'src/app/services/auth.service';
import { ModelToolIconService } from 'src/app/services/model-tool-icon.service';
import { buildOutdoorStandardAntennaMesh } from 'src/app/utils/outdoor-standard-antenna-mesh.util';
import { AntennaApiDto } from 'src/app/models/antenna/antenna.api.dto';
import {
  toBsSourceRows,
  serializeBsPositionsToLegacy,
  serializeBsAntennaToLegacy,
  buildStoreTaskApListV2,
  buildStoreTaskBsListV2,
  buildStoreTaskCandidateBsFromFieldRows,
  hasStoreTaskCandidateBsData,
  normalizeStoreTaskApList,
  normalizeStoreTaskBsList,
  partitionExistingBsRowsByProtocol,
} from 'src/app/builders/bs-legacy-serializer';
import {
  buildStoreTaskRisListV2,
  unwrapApiListResponse,
} from 'src/app/builders/ris-serializer.builder';
import {
  MOCK_RIS_LIST,
  MOCK_RIS_PROFILES_BY_RISID,
} from 'src/app/mocks/ris.mock';
import {
  getExistingBsFieldDefaults,
  getWifiExistingBsFieldDefaults,
  isWifiExistingBsProtocol,
} from 'src/app/models/existing-bs-defaults.helper';
import {
  buildExistingBsSettingsPatch,
  mapApParamsToExistingBsRow,
  mapBsParamsToExistingBsRow,
  resolveAntennaDisplayFieldsFromAntenna,
} from 'src/app/models/existing-bs-settings.helper';
import { normalizeBuildingObstacle } from 'src/app/utils/building-obstacle-normalize.helper';
import { isWifiAntennaName } from 'src/app/utils/radio-band-options.util';

import { ViewFilters, type ComputeEngineMode } from './components/banner/banner.component';
import { environment } from 'src/environments/environment';
import {
  getProtocolHeatmapUe,
  getRayTracingOutput,
  heatmapMapKeyForDistributionMode,
  isRayTracingOutputAvailable,
  mergeHeatmapIntoCompleteCalcResult,
  normalizeCompleteCalcResultResponse,
  resolveTaskOutputMetadata,
  pickDefaultResultProtocol,
  resolveAvailableResultProtocols,
  orientHeatmapRawToFieldAxes,
  parseRayTracingSliceHeightOptions,
  resolveProtocolHeatmapLegacyRawMap,
  resolveRayTracingHeatmapLegacyRaw,
  resolveRayTracingSliceIndex,
  resolveResultOutputKey,
  type ResultProtocolKey,
} from 'src/app/utils/result-payload.util';
import type { DynamicRange } from './components/banner/banner.component';
import {
  buildDefaultPathLossModelForNetwork,
  DefaultPathLossModel,
  is5gPathLossEnabled,
  isWifiPathLossEnabled,
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  primaryPathLossModelId,
  ProjectNetworkType,
  toStoreTaskMapProtocol,
} from 'src/app/utils/default-path-loss-model.util';
import {
  createDefaultPublicSolverConfig,
  normalizePublicSolverConfig,
  PublicSolverConfig,
} from 'src/app/utils/solver-config.util';
import {
  OBSTACLE_MATERIAL_DEFAULT_ID_LANDSCAPE,
  resolveObstacleMaterialFields,
  resolveObstacleMaterialId,
} from 'src/app/utils/obstacle-material.util';
import { ObstacleMasterService } from 'src/app/services/obstacle-master.service';
import { ReportPdfService } from 'src/app/services/report/report-pdf.service';
import { buildReportDocument } from 'src/app/services/report/report-document.builder';
import {
  composeSceneHeatmapImage,
  pixelsToCanvas,
  type ReportSceneLabel,
} from 'src/app/services/report/report-scene-figure.util';
import { buildHeatmapCanvas } from 'src/app/services/report/report-colorscale.util';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Constants } from '@babylonjs/core/Engines/constants';
import type {
  ReportCell,
  ReportFieldObjectsData,
  ReportHeatmapLayer,
  ReportHeatmapModeGroup,
  ReportHeatmapOverlay,
  ReportHeatmapSet,
  ReportOverlayObstacle,
  ReportOverlayPoint,
  ReportPanelSnapshot,
} from 'src/app/services/report/report.model';

// 你原本的型別（此處維持）
export type RightPanelType = 'file' | 'task' | 'field' | null;
// 用途：左側工具（Edit + Result 共用同一個 leftToolType 來切換 panel）
export type LeftToolType =
  // ===== Result Mode =====
  | 'existing'
  | 'coverage'
  | 'bsPerf'
  | 'uePerf'
  | 'charts'
  // ===== Edit Mode =====
  | 'primitive'
  | 'marker'
  | 'antenna'
  | 'ris'
  | 'model'
  | 'landscape'
  | 'terminal'
  | 'observe'
  | 'zone'
  | null;

type DistributionMode = 'rsrp' | 'sinr' | 'ul_rate' | 'dl_rate' | 'coverage';
type CoverageFilter = 'rsrp_minus_120' | 'rsrp_minus_90' | 'sinr_15';

/** Phase 8: per-mode heatmap PNG + hover snapshot (keyed by buildHeatmapCacheKey) */
type CachedHeatmapRender = {
  /** Full PNG data URL from exportPlotlyToPngDataUrl */
  imageBase64: string;
  hoverZ: (number | null)[][];
  hoverMeta: any;
  unit: string;
  mode: DistributionMode;
  cellSize: number;
  sliceY: number;
  coverageThreshold?: string;
  dynamicRange?: { min: number; max: number };
  /** True when hover Z stores coverageMap base-station ids (not binary covered/uncovered). */
  coverageUsesBsId?: boolean;
};
type PlanningModeType = 'current' | 'whole' | 'ue' | 'area';
type GoalMode = 'planning' | 'simulation';

type ContextMenuKind =
  | 'obstacle'
  | 'existingBs'
  | 'candidateBs'
  | 'ris'
  | 'candidateRis'
  | 'ue'
  | 'observe'
  | 'zone';

type ContextMenuItem = {
  id: string;
  label: string;
};

type ContextMenuResolvedTarget = {
  rowId: string | null;
  kind: ContextMenuKind | null;
  seq: number | null;
  displayId: string;
  isBuildingObstacle?: boolean;
  row?: any | null;
};

type ObstacleRowResolveSource = 'fieldRowId' | 'registry' | 'osmId' | 'none';

/** 場域設定統一狀態（simulation payload 唯一來源；New Project 僅提供初始值） */
export type EditSceneFieldSettingsState = {
  projectName: string;
  networkType: ProjectNetworkType;
  defaultPathLossModel: DefaultPathLossModel;
  band: string;
  wifiBand: string;
  fieldMapSource: 'gis' | 'glb';
  length: number;
  width: number;
  height: number;
  cutHeights: [string, string, string];
  heatmapGrid: string;
  rsrpThreshold: number;
  sinrThreshold: number;
  solverConfig: PublicSolverConfig;
  /** 相對座標 0,0,0 對應的 GPS。地圖場域由框選範圍帶入西南角。 */
  gpsOriginLat: number | null;
  gpsOriginLon: number | null;
  gpsOriginAlt: number;
};

export type CommittedMapMeta = {
  bbox: { south: number; west: number; north: number; east: number };
  widthMeters: number;
  heightMeters: number;
  altitudeMeters: number;
  centerLatitude: number;
  centerLongitude: number;
};

const SIMULATION_SEED_FALLBACK = {
  objectiveIndex: 1,
  coverageRatio: 0.95,
  ueCoverageRatio: 0.95,
  sinrRatio: 5,
  throughputRatio: 5,
  ueAvgSinrRatio: 16,
  ueAvgThroughputRatio: 100,
  ueTpByDistanceRatio: 100,
  ueTpByRsrpRatio: 100,
  rsrpThreshold: -90,
  sinrThreshold: 15,
  rssiThreshold: -70,
  snrThreshold: 20,
  maxConnectionNum: 75,
  powerMinRange: 10,
  powerMaxRange: 24,
  tddFrameRatio: 70,
  mctsC: 1.2,
  mctsMimo: 2,
  mctsTemperature: 300,
  mctsTestTime: 300,
  mctsTime: 30,
  mctsTotalTime: 500,
  lteBand: 'n79',
  duplex: 'tdd',
  pathLossModelId: 12,
  useUeCoordinate: 1,
  resolution: 1,
};

const SIMULATION_REFERENCE_SEED = {
  addFixedBsNumber: 0,
  availableNewBsNumber: 2,
  availableNewRisNumber: 0,
  bandwidth: '[100,100]',
  bandwidthList: '[100,100]',
  beamId: '[,]',
  beamMaxId: 0,
  beamMinId: 0,
  bsNoiseFigure: '[0,0]',
  bsSetting: {
    isDAS: false,
    txPowerRange: [10, 24],
    powerUnit: 'dbm',
    txGain: 0,
    bsEnergy: 0,
    bsCost: 0,
    noiseFigure: 0,
    scalingFactor: 1,
    duplex: {
      isTdd: true,
      isFdd: false,
      tddParam: {
        frameRatio: 70,
        dl: { frequency: 4850, bandwidth: 10, scs: 15, mcsTable: '256QAM-table', mimo: 1 },
        ul: { frequency: 4850, bandwidth: 10, scs: 15, mcsTable: '64QAM-table', mimo: 1 },
      },
      fddParam: {
        dl: { frequency: 4900, bandwidth: 10, scs: 15, mcsTable: '256QAM-table', mimo: 1 },
        ul: { frequency: 4700, bandwidth: 10, scs: 15, mcsTable: '64QAM-table', mimo: 1 },
      },
    },
  },
  candidateBs: '',
  candidateBsAnt: '',
  candidateRis: null,
  candidateRisList: [],
  coverageRatio: 0.95,
  defaultRis: null,
  dlBandwidth: '[]',
  dlFrequency: '[]',
  dlMcsTable: '[256QAM-table,256QAM-table]',
  dlMimoLayer: '[1,1]',
  dlScs: '[]',
  duplex: 'tdd',
  evaluationFunc: {
    field: {
      sinr: { activate: false, ratio: [] },
      rsrp: { activate: false, ratio: [] },
      coverage: { activate: false, ratio: null },
      throughput: { activate: false, ratio: [] },
      subfield: [],
    },
    ue: {
      sinr: { activate: false, ratio: [] },
      coverage: { activate: false, ratio: null },
      throughput: { activate: false, ratio: [] },
      throughputByDistance: { activate: false, ratio: [] },
      throughputByRsrp: { activate: false, ratio: [] },
    },
    subfield: [],
  },
  field: {
    defaultPathLossModel: { '5g': 12, wifi: -1 },
    regionalDivision: [
      {
        regionId: 1,
        floorId: 1,
        color: 'hsl(55,54%,40%)',
        pathLossModel: { id: 1 },
        shape: {
          id: 0,
          vertices: [[1.6, 18.4], [1.6, 19.4], [2.6, 19.4], [2.6, 18.4]],
          radius: 0,
          rotateAngle: 0,
          rotateCenter: [2.1, 18.9],
        },
      },
    ],
  },
  frequency: '[4850,4850]',
  frequencyList: '[4850,4850]',
  geographicalNorth: 0,
  guardInterval: '',
  isAverageSinr: false,
  isAvgThroughput: false,
  isBsNumberOptimization: false,
  isCoverage: false,
  isRisNumberOptimization: false,
  isSimulation: true,
  isUeAvgSinr: false,
  isUeAvgThroughput: false,
  isUeCoverage: false,
  isUeTpByDistance: false,
  isUeTpByRsrp: false,
  lteBand: 'n79',
  mapProtocol: '5G',
  maxConnectionNum: 75,
  mctsC: 1.2,
  mctsMimo: 2,
  mctsTemperature: 300,
  mctsTestTime: 300,
  mctsTime: 30,
  mctsTotalTime: 500,
  mimoNumber: '[]',
  objectiveIndex: 1,
  optInfo: {},
  pathLossModelId: 12,
  powerMaxRange: 24,
  powerMinRange: 10,
  resolution: 1,
  ris: [],
  risList: { defaultRis: [], candidateRis: [] },
  rsrpThreshold: -90,
  rssiThreshold: -70,
  scalingFactor: 1,
  scs: '[30,30]',
  sinrRatio: 5,
  sinrThreshold: 15,
  snrThreshold: 20,
  taskName: '78館304_期末',
  tddFrameRatio: 70,
  throughputRatio: 5,
  txPower: '[24,24]',
  ueAvgSinrRatio: 16,
  ueAvgThroughputRatio: 100,
  ueCoverageRatio: 0.95,
  ueRsrp: null,
  ueSignallevel: null,
  ueSinr: null,
  ueTpByDistanceRatio: 100,
  ueTpByRsrpRatio: 100,
  ulBandwidth: '[]',
  ulFrequency: '[]',
  ulMcsTable: '[64QAM-table,64QAM-table]',
  ulMimoLayer: '[1,1]',
  ulScs: '[]',
  useUeCoordinate: 1,
  wifiBand: '',
  wifiMimo: '',
  wifiProtocol: '',
};

interface PlanningModeCommittedEvent {
  fromPlanningMode: PlanningModeType;
  toPlanningMode: PlanningModeType;
  fromGoalMode: GoalMode;
  toGoalMode: GoalMode;
}

// ===== [A-FINAL][STEP1][RESULT-MVP-MOCK] =====
const RESULT_MVP_MOCK: ResultMvpData = {
  meta: {
    projectName: '工業技術研究院 中興院區',
    createdAt: '2026-01-11 15:30:45',
    siteSizeM: { length: 50, width: 30, height: 3.5 },
    sliceHeightM: 1.05,
    maxUePerTx: 32,
    gridM: { x: 0.5, y: 0.5 },
    pathLoss: {
      name: '3GPP TR 38.901 Indoor Open Office',
      formula: 'PL = 32.4 + 17.3 log10(d) + 20 log10(fc)',
    },
    goal: {
      title: '全場域 RSRP >= -95 dBm 且 覆蓋率達 95%',
      thresholdCoveragePct: 95,
      // siteMeta.actualResult.coverage = 0.972 -> 97.2%
      resultCoveragePct: 97.2,
      passed: true,
    },
  },

  bsSubmission: {
    networkType: '5G NR',
    band: 'n79',
    duplex: 'TDD',
    installableCount: 5,
    existingCount: 2,
    powerRangeDbm: { min: 15, max: 30 },
  },

  risSubmission: {
    existingCount: 1,
  },

  // 新假資料只有 count，這裡用占位資料補出清單（避免 UI 出現空）
  existingComponents: {
    bs: [
      { id: 'BS-001', name: '既有基站-1' },
      { id: 'BS-002', name: '既有基站-2' },
    ],
    ris: [{ id: 'RIS-001', name: '既有RIS-1' }],
  },

  analysis: {
    // coverageAnalysis: avgSignalStrength=-82.6, avgSignalQuality=19.4
    // coverage_rsrp_120=0.998 -> 99.8%
    overallCoverage: {
      coveragePct: 99.8,
      avgRsrpDbm: -82.6,
      avgSinrDb: 19.4,
    },

    // 由 output.bsPerformanceList 映射，並補齊 Phase4-3 的 9 欄位（功率/頻率/SCS/頻寬/調變/層數）
    bsPerformance: [
      {
        bsId: 'BS-001',
        bsName: '既有',
        servedUe: 18,
        avgThroughputMbps: 47.25,

        txPowerDbm: 23,
        centerFreqMhz: 4900,
        scsKhz: 30,
        bandwidthMhz: 100,
        ulModulation: '64QAM',
        dlModulation: '256QAM',
        ulLayers: 2,
        dlLayers: 4,

        dlTotalRateMbps: 850.5,
        ulTotalRateMbps: 210.3,
        dlAvgRateMbps: 47.25,
        ulAvgRateMbps: 11.68,
      },
      {
        bsId: 'BS-101',
        bsName: '建議規劃',
        servedUe: 14,
        avgThroughputMbps: 44.3,

        txPowerDbm: 27,
        centerFreqMhz: 4900,
        scsKhz: 30,
        bandwidthMhz: 100,
        ulModulation: '64QAM',
        dlModulation: '256QAM',
        ulLayers: 2,
        dlLayers: 4,

        dlTotalRateMbps: 620.2,
        ulTotalRateMbps: 180.5,
        dlAvgRateMbps: 44.3,
        ulAvgRateMbps: 12.89,
      },
    ],

    // uePerformance.ueCoverage = 0.945 -> 94.5%
    // 你目前系統需要 totalUe/coveredUe/avgThroughputMbps，我用 servedUe 總和當作 totalUe 的 MVP 近似
    ueAnalysis: {
      totalUe: 32,
      coveredUe: Math.round(32 * 0.945), // ≈ 30
      coveragePct: 94.5,
      avgThroughputMbps: 95.4,
    },

    // 用途：結果頁「統計資訊」四張圖（Modulation/Strength + CDF）與 RSRP 分布假資料
  charts: [
    // (1) 場域 Modulation 統計（Bar）
    {
      id: 'modulation_hist',
      title: '場域Modulation統計',
      type: 'bar',
      unit: '%',
      data: [
        { label: 'QPSK', value: 0 },
        { label: '16-QAM', value: 0 },
        { label: '64-QAM', value: 0 },
        { label: '256-QAM', value: 100 },
      ],
    },

    // (2) 場域 Modulation CDF（Line）
    {
      id: 'modulation_cdf',
      title: '場域Modulation CDF圖',
      type: 'line',
      unit: '%',
      data: [
        { label: 'QPSK', value: 0 },
        { label: '16-QAM', value: 0 },
        { label: '64-QAM', value: 0 },
        { label: '256-QAM', value: 100 },
      ],
    },

    // (3) 場域訊號強度統計（Bar）
    {
      id: 'strength_hist',
      title: '場域訊號強度統計',
      type: 'bar',
      unit: '%',
      data: [
        { label: '0', value: 0 },
        { label: '1', value: 0 },
        { label: '2', value: 0 },
        { label: '3', value: 21.67 },
        { label: '4', value: 76.97 },
        { label: '5', value: 1.36 },
      ],
    },

    // (4) 場域訊號強度 CDF（Line）
    {
      id: 'strength_cdf',
      title: '場域訊號強度CDF圖',
      type: 'line',
      unit: '%',
      data: [
        { label: '0', value: 0 },
        { label: '1', value: 0 },
        { label: '2', value: 0 },
        { label: '3', value: 21.67 },
        { label: '4', value: 98.64 },
        { label: '5', value: 100 },
      ],
    },

    // （保留）你原本 already 有的 RSRP 分布
    {
      id: 'rsrpDistribution',
      title: 'RSRP 分布',
      type: 'bar',
      unit: '%',
      data: [
        { label: '-80 ~ -70 dBm', value: 35 },
        { label: '-90 ~ -80 dBm', value: 45 },
        { label: '-100 ~ -90 dBm', value: 15 },
        { label: '< -100 dBm', value: 5 },
      ],
    },
  ],
  },
};

// ===== [A-FINAL][STEP1][RESULT-API-MOCK] =====
const RESULT_API_MOCK: ResultApiResponse = {
  taskId: 'task_2026_01',
  taskName: '新系統測試專案',
  output: {
    evaluationResult: {
      field: { coverage: 0.9916, sinr: 23.596, rsrp: -94.561, dlThroughput: 1200 },
    },
    chosenBsList: {
      defaultBs: [],
      candidateBs: [],
    },
    subfieldStatistics: [
      {
        ID: '1.05 公尺',
        coverage: 0.9916,
        coverageHigh: 0.3571,
        coverageQuality: 0.7969,
        signalQualityAvg: 23.596,
        rsrpAvg: -94.561,
      },
    ],
  },
};

type AntennaLabelVM = {
  id: number;
  ownerUniqueId: number;
  antennaNo: number;
  title: string;
  positionText: string;
  worldOffsetY: number;
  anchorWorldX: number;
  anchorWorldY: number;
  anchorWorldZ: number;
  anchorScreenX: number | null;
  anchorScreenY: number | null;
  screenX: number | null;
  screenY: number | null;
  cardOffsetPxX: number;
  cardOffsetPxY: number;
  stemHeightPx: number | null;
  isHovered: boolean;
  visible: boolean;
};

type UiKind = 'antenna' | 'ris' | 'terminal' | 'basic' | 'building';

type UiMeta = {
  kind: UiKind;
  seq?: number;
  title: string;
  subtitle?: string;
  pickable: true;
};

type InteractiveCardVM = {
  ownerUniqueId: number;
  kind: UiKind;
  title: string;
  subtitle?: string;
  worldOffsetY: number;
  anchorScreenX: number | null;
  anchorScreenY: number | null;
  screenX: number | null;
  screenY: number | null;
  cardW: number;
  cardH: number;
  stemHeightPx: number | null;
  visible: boolean;
  isPinned: boolean;
  isHovered: boolean;
};

// ========== [Step2A][Registry] Scene Object Registry Types ==========
/**
 * Registry categories for different scene object types
 */
export type RegistryCategory =
  | 'existingBs'
  | 'intelligentPanel'
  | 'candidateBs'
  | 'candidateRis'
  | 'ue'
  | 'observe'
  | 'zone'
  | 'obstacle';

/**
 * Entry for a scene object in the registry
 * Tracks relationships between field row IDs and scene nodes
 */
export interface SceneObjectRegistryEntry {
  rowId: string;
  category: RegistryCategory;
  ownerNode: TransformNode | AbstractMesh;
  rootMesh: AbstractMesh | null;
  childMeshIds: number[];
  metadataType?: string | null;
  itemId?: string | number | null;
}

@Component({
  selector: 'app-edit-scene',
  templateUrl: './EditScene.component.html',
  styleUrls: ['./EditScene.component.scss'],
  providers: [BaseTaskPayloadBuilder] // [SIM_API_PHASE1]
})
export class EditSceneComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('renderCanvas', { static: false })
  renderCanvas!: ElementRef<HTMLCanvasElement>;

  @ViewChild('babylonHost', { static: false }) babylonHostRef!: ElementRef<HTMLDivElement>;
  @ViewChild('babylonMountStageB', { static: false }) babylonMountStageBRef!: ElementRef<HTMLDivElement>;
  @ViewChild('plotlyHost', { static: false }) private plotlyHostRef?: ElementRef<HTMLDivElement>;
  @ViewChild('plotlyColorbarHost', { static: false }) plotlyColorbarHostRef?: ElementRef<HTMLElement>;
  @ViewChild('floatingMenu', { static: false }) private floatingMenuRef?: ElementRef<HTMLDivElement>;
  @ViewChild('rightSidebarRef', { static: false }) rightSidebarRef?: any;
  @ViewChild(EditTaskPanelComponent) private editTaskPanel?: EditTaskPanelComponent;
  @ViewChild(EditFieldPanelComponent) private editFieldPanel?: EditFieldPanelComponent;

  /* ================== Services ================== */
  private readonly fieldDomainStore = inject(FieldDomainStoreService);
  private readonly antennaService = inject(AntennaService);
  public readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly modelToolIconService = inject(ModelToolIconService);
  private readonly obstacleMasterService = inject(ObstacleMasterService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  // ===== [Patch 1] Antenna Preload State =====
  antennaList: AntennaApiDto[] = [];
  defaultAntenna: AntennaApiDto | null = null;
  antennaLoaded = false;
  antennaLoadError: string | null = null;
  private antennaPreloadStarted = false;

  // ===== [SAVE_TASK] Save flow state =====
  saveConfirmOpen = false;
  saveSource: 'banner' | 'edit-file' | null = null;
  isSavingTask = false;
  saveErrorMsg = '';
  pendingSaveMeta: any = null;
  lastSavedAt: string | null = null;
  isSavingResult = false;
  /** 後端回傳的 taskId（create / update / simulation 後更新） */
  storedTaskId = '';
  /** 最後一次成功 storeResult 的 taskId；「運算結果」必須打這筆，不可沿用進頁快取 */
  private lastStoredResultTaskId = '';
  /** 上次成功儲存時的專案名稱，用於判斷 update vs storeAsNew */
  lastSavedTaskName = '';
  private loadedHistoryDetail: any | null = null;
  private loadedHistorySessionId = '';
  historyResultAvailable = false;
  isLoadingStoredResult = false;

  // ===== [SIM_API_PHASE1] Component State =====
  lastCompleteCalcResult: any = null;
  latestPlanningSnapshot: any = null;
  onPlanningSnapshotChange(snapshot: any): void {
    this.latestPlanningSnapshot = snapshot;
    if (snapshot && typeof snapshot === 'object') {
      this.planningGoalSnapshot = snapshot;
    }
  }


  // ===== Simulation Result =====
  completeCalcResult: any = null; // 先用 any，之後再補 DTO
  sliceHeight = 1.5;
  sliceHeightOptions: number[] = [];

  private viewFilters: ViewFilters = {
    showTerminals: true,
    showObstacles: true,
    showAntennas: true,
    showObserveZones: true,
    showCustomRegions: true,
    showSuggestedBsInstalls: true,
    showSuggestedRisInstalls: true,
  };

  /** 規劃結果頁尚未接選定 API，進結果頁時從可放置位置隨機抽幾處。 */
  readonly suggestedInstalls = signal<SuggestedInstallPick[]>([]);
  private readonly suggestedMarkerMaterialBaseline = new Map<
    StandardMaterial,
    { diffuse: Color3; emissive: Color3 }
  >();
  private suggestedBeaconNodes: TransformNode[] = [];
  private suggestedBeaconRings: { ring: Mesh; mat: StandardMaterial; phase: number }[] = [];
  private suggestedBeaconObserver: any = null;
  private readonly risCatalogService = inject(RisService);

  // ===== [Step2A][Registry] Scene Object Registry =====
  private sceneObjectRegistry = new Map<string, SceneObjectRegistryEntry>();

  // ===== [Patch 5A] Field Domain Store Sync =====
  private fieldSceneSyncSub?: Subscription;
  private isApplyingFieldStoreToScene = false;

  // ===== [Patch 6] Scene to Field Store Sync =====
  private isApplyingSceneToFieldStore = false;
  private positionDragEndObserver: any = null;
  private rotationDragEndObserver: any = null;
  private scaleDragObserver: any = null;
  private scaleDragEndObserver: any = null;
  private gizmoScalePreserveMinY: number | null = null;
  private gizmoScalePreserveOwner: AbstractMesh | null = null;
  private gizmoScaleAttachedMesh: AbstractMesh | null = null;
  /** 僅在使用者於場域面板修改幾何欄位時，才將 extruded 建物 row 套用至場景 */
  private readonly extrudedObstacleGeometryDirtyIds = new Set<string>();
  private gizmoAttachedAtMs = 0;

  // ===== [AntennaLabel][MVP] =====
  private antennaLabelSeq = 1;
  private antennaNoSeq = 1;
  private hoveredAntennaOwnerUniqueId: number | null = null;
  private hoveredOwnerUniqueId: number | null = null;
  private pinnedOwnerUniqueId: number | null = null;
  public activeCardVM: InteractiveCardVM | null = null;
  activeAnalysisTitle = signal<string | null>(null);
  readonly analysisData = computed(() => {
    return this.rightSidebarRef?.analysisData?.() ?? [];
  });
  readonly avgData = computed(() => {
    return this.rightSidebarRef?.avgData?.() ?? { coverage120: '—', coverage90: '—', coverageSinr: '—', signalQuality: '—', signalStrength: '—' };
  });
  get showCustomZoneAnalysisTab(): boolean {
    const snapshot = this.fieldDomainStore.snapshot;
    return (snapshot?.zones?.length ?? 0) > 0 || (snapshot?.regionalDivisions?.length ?? 0) > 0;
  }

  get showObserveAnalysisTab(): boolean {
    const snapshot = this.fieldDomainStore.snapshot;
    return (snapshot?.observes?.length ?? 0) > 0 || (snapshot?.subfields?.length ?? 0) > 0;
  }

  private hasRegistryCategory(category: RegistryCategory): boolean {
    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry?.category === category) return true;
    }
    return false;
  }

  get hasTerminals(): boolean { return this.hasRegistryCategory('ue'); }
  get hasAntennas(): boolean  { return this.hasRegistryCategory('existingBs'); }
  get hasObserveZones(): boolean { return this.hasRegistryCategory('observe'); }
  get hasCustomRegions(): boolean { return this.hasRegistryCategory('zone'); }
  get hasObstacles(): boolean { return this.hasRegistryCategory('obstacle'); }

  get analysisSubfields(): any[] {
    return this.fieldDomainStore.snapshot?.subfields ?? [];
  }
  private highlightLayer: HighlightLayer | null = null;
  private outlinedHighlightMeshes = new Map<number, {
    mesh: AbstractMesh;
    hadEdgesRenderer: boolean;
    edgesWidth: number;
    edgesColor: Color4 | null;
  }>();
  /** Owner root mesh for hover highlight (never a child pick target). */
  private hoveredPickMesh: AbstractMesh | null = null;
  /** Owner root mesh for pinned highlight (never a child pick target). */
  private pinnedPickMesh: AbstractMesh | null = null;
  /** 戰情室統一強調色 --war-accent: rgb(128, 255, 232) */
  private readonly HL_WAR_ACCENT = new Color3(128 / 255, 1, 232 / 255);
  private readonly HL_COLOR_HOVER = this.HL_WAR_ACCENT.scale(0.75);
  private readonly HL_COLOR_PINNED = this.HL_WAR_ACCENT.clone();

  /**
   * 基站 / RIS / 行動終端等小物件在畫面上只有數個像素，HighlightLayer 的光暈會被模糊稀釋，
   * 另以面向鏡頭的環形光圈標示，並保證最小螢幕半徑。
   */
  private readonly HALO_OWNER_TYPES = new Set(['antenna', 'terminal', 'ris', 'antenna_placeable', 'ris_placeable']);
  private readonly HALO_MIN_RADIUS_PX = 30;
  private selectionHalos: Record<'pinned' | 'hover', { mesh: Mesh; owner: AbstractMesh | TransformNode | null } | null> = {
    pinned: null,
    hover: null,
  };
  private selectionHaloObserver: any = null;
  antennaLabels: AntennaLabelVM[] = [];
  private antennaLabelBeforeRenderObserver: any = null;

  private ensureUiMeta(mesh: Mesh, meta: UiMeta): void {
    if (!mesh) return;

    const metadata = ((mesh as any).metadata = (mesh as any).metadata ?? {});
    const existing = metadata.__ui ?? null;

    if (!existing) {
      metadata.__ui = { ...meta };
      return;
    }

    metadata.__ui = {
      ...meta,
      ...existing,
      title: existing.title ?? meta.title,
      seq: existing.seq ?? meta.seq,
    };
  }

  private isOsmBuildingFieldRow(
    row: ObstacleFieldRow | Record<string, any> | null | undefined,
    target?: AbstractMesh | TransformNode | null
  ): boolean {
    if (!row && !target) return false;
    const rowMeta = (row as any)?.metadata ?? {};
    if (rowMeta.osmId != null || rowMeta.osm_id != null) return true;
    if (target) {
      const tm = (target as any).metadata ?? {};
      if (tm.osmId != null || tm.osm_id != null) return true;
    }
    return false;
  }

  /** ExtrudePolygon 建物（OSM 或 history shape=4）：不可套用 box 的位移/縮放/旋轉 */
  private isExtrudedPolygonBuilding(
    row: ObstacleFieldRow | Record<string, any> | null | undefined,
    target?: AbstractMesh | TransformNode | null
  ): boolean {
    if (this.isOsmBuildingFieldRow(row, target)) return true;
    const rowMeta = (row as any)?.metadata ?? {};
    const targetMeta = (target as any)?.metadata ?? {};
    const footprint =
      rowMeta.footprintVertices ??
      rowMeta.footprintPoints ??
      targetMeta.footprintVertices ??
      targetMeta.footprintPoints;
    const hasPolygonFootprint = Array.isArray(footprint) && footprint.length >= 3;
    const isBuilding =
      (row as any)?.isBuildingObstacle === true ||
      String((row as any)?.shape ?? '').toLowerCase() === 'building' ||
      targetMeta.isBuildingObstacle === true ||
      targetMeta.type === 'building' ||
      targetMeta.obstacleKind === 'building';
    return isBuilding && hasPolygonFootprint;
  }

  private applyOsmBuildingMaterial(mesh: Mesh): void {
    if (!this.scene) return;
    const mat = new StandardMaterial(`osm_building_mat_${mesh.uniqueId}`, this.scene);
    mat.diffuseColor = this.OSM_BUILDING_DIFFUSE.clone();
    mat.emissiveColor = this.OSM_BUILDING_EMISSIVE.clone();
    mat.specularColor = Color3.Black();
    mat.specularPower = 16;
    mat.backFaceCulling = false;
    mesh.material = mat;
  }

  private ensureEarcutForExtrudePolygon(): void {
    const w = window as any;
    if (!w.earcut) {
      w.earcut = earcut;
    }
  }

  private removeDuplicateClosingFootprintPoint(
    points: Array<{ x: number; z: number }>
  ): Array<{ x: number; z: number }> {
    if (points.length < 4) return points;
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < 0.001) {
      return points.slice(0, -1);
    }
    return points;
  }

  /** 移除異常遠點，避免 earcut 產生尖刺三角面 */
  private sanitizePolygonSceneVerts(
    verts: Array<{ x: number; z: number }>
  ): Array<{ x: number; z: number }> {
    if (verts.length < 3) return verts;

    const bounds = this.getFloorBoundsForFieldRows();
    const maxEdge =
      bounds != null
        ? Math.hypot(bounds.floorW, bounds.floorD) * 1.25
        : 2000;

    let cleaned = this.removeDuplicateClosingFootprintPoint(verts);
    if (cleaned.length < 3) return verts;

    for (let pass = 0; pass < 2; pass++) {
      const next: Array<{ x: number; z: number }> = [];
      let removed = false;
      for (let i = 0; i < cleaned.length; i++) {
        const prev = cleaned[(i - 1 + cleaned.length) % cleaned.length];
        const cur = cleaned[i];
        const nxt = cleaned[(i + 1) % cleaned.length];
        const edgeA = Math.hypot(cur.x - prev.x, cur.z - prev.z);
        const edgeB = Math.hypot(nxt.x - cur.x, nxt.z - cur.z);
        if (edgeA > maxEdge || edgeB > maxEdge) {
          removed = true;
          continue;
        }
        next.push(cur);
      }
      if (!removed || next.length < 3) break;
      cleaned = next;
    }

    return cleaned.length >= 3 ? cleaned : verts;
  }

  /**
   * footprintPoints（場域座標或舊版場景座標）→ 場景世界 XZ。
   * 超出地圖邊界的頂點仍視為場域座標（可為負值或 > floorW）。
   */
  private resolveFootprintSceneVertices(
    footprintPoints: Array<{ x?: number; z?: number }>
  ): Array<{ x: number; z: number }> {
    const parsed = footprintPoints
      .map((fp) => ({ x: Number(fp?.x), z: Number(fp?.z) }))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));
    if (parsed.length < 3) return [];

    const bounds = this.getFloorBoundsForFieldRows();
    if (bounds) {
      const asField = parsed.map((p) => {
        const w = this.floorRowToSceneWorld(p.x, p.z, 0);
        return { x: w.x, z: w.z };
      });
      const fieldVerts = this.sanitizePolygonSceneVerts(asField);
      if (fieldVerts.length >= 3) {
        return fieldVerts;
      }
    }

    const asField = parsed.map((p) => {
      const w = this.floorRowToSceneWorld(p.x, p.z, 0);
      return { x: w.x, z: w.z };
    });
    const asScene = parsed;

    if (!bounds) {
      return this.sanitizePolygonSceneVerts(asField);
    }

    const scoreFootprint = (verts: Array<{ x: number; z: number }>): number => {
      const pad = Math.max(bounds.floorW, bounds.floorD) * 0.75;
      let inCount = 0;
      for (const v of verts) {
        if (
          v.x >= bounds.floorMin.x - pad &&
          v.x <= bounds.floorMax.x + pad &&
          v.z >= bounds.floorMin.z - pad &&
          v.z <= bounds.floorMax.z + pad
        ) {
          inCount++;
        }
      }
      return inCount;
    };

    const chosen = scoreFootprint(asField) >= scoreFootprint(asScene) ? asField : asScene;
    return this.sanitizePolygonSceneVerts(chosen);
  }

  private getFloorClipRectForBuildings(): {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
  } | null {
    const bounds = this.getFloorBoundsForFieldRows();
    if (!bounds) return null;
    return {
      minX: bounds.floorMin.x,
      minZ: bounds.floorMin.z,
      maxX: bounds.floorMax.x,
      maxZ: bounds.floorMax.z,
    };
  }

  /**
   * 與 map-generator OSM 建物相同：shape 頂點為場景絕對 XZ，ExtrudePolygon 沿 +Y，pivot 鎖底。
   */
  private extrudePolygonBuildingLikeOsm(
    name: string,
    sceneVerts: Array<{ x: number; z: number }>,
    height: number,
    startHeight = 0
  ): Mesh | null {
    if (!this.scene || sceneVerts.length < 3) return null;

    this.ensureEarcutForExtrudePolygon();
    let cleaned = this.sanitizePolygonSceneVerts(sceneVerts);
    if (cleaned.length < 3) return null;

    const clipRect = this.getFloorClipRectForBuildings();
    if (clipRect) {
      const clipped = clipPolygonToAxisAlignedRect(cleaned, clipRect);
      if (clipped.length < 3 || polygonXZAreaAbs(clipped) < 0.5) {
        return null;
      }
      cleaned = clipped;
    }

    const shape = cleaned.map((v) => new Vector3(v.x, 0, v.z));
    let mesh: Mesh;
    try {
      mesh = MeshBuilder.ExtrudePolygon(
        name,
        { shape, depth: Math.max(0.1, height) },
        this.scene
      );
    } catch (e) {
      console.warn('[Building][ExtrudePolygon] failed', {
        name,
        pointCount: shape.length,
        error: e,
      });
      return null;
    }
    mesh.refreshBoundingInfo(false, false);
    const localMinY = mesh.getBoundingInfo().boundingBox.minimum.y;
    mesh.setPivotPoint(new Vector3(0, localMinY, 0));
    mesh.position.y = startHeight - localMinY;
    mesh.isPickable = true;
    this.applyOsmBuildingMaterial(mesh);

    const buildingsRoot = this.committedMapData?.buildingsRoot as TransformNode | undefined;
    if (buildingsRoot) {
      mesh.setParent(buildingsRoot);
    }

    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      footprintVertices: cleaned.map((v) => ({
        x: this.roundFootprintCoord(v.x),
        z: this.roundFootprintCoord(v.z),
      })),
    };
    this.assignBuildingSceneWorldFootprint(mesh);

    return mesh;
  }

  /** User-placed primitives / landscape only — OSM buildings use mapSource bbox. */
  private isUserPlacedObstacleRow(row: any): boolean {
    if (!row) return false;
    if (row.isBuildingObstacle === true) return false;
    const shape = String(row.shape ?? '').toLowerCase();
    if (shape === 'building') return false;
    const meta = (row as any).metadata ?? {};
    if (meta.osmId != null || meta.osm_id != null) return false;
    return true;
  }

  private resolveObstacleShapeIdForApi(row: any): number {
    const meta = (row as any)?.metadata ?? {};
    const footprintVertices = Array.isArray(meta.footprintVertices)
      ? meta.footprintVertices
      : Array.isArray((row as any).footprintPoints)
        ? (row as any).footprintPoints
        : [];
    const isBuilding =
      row?.isBuildingObstacle === true || String(row?.shape ?? '').toLowerCase() === 'building';
    if (isBuilding && footprintVertices.length >= 3) {
      return 4;
    }

    const s = String(row?.shape ?? '').toLowerCase();
    if (s === 'sphere' || s === 'circle') return 1;
    if (s === 'cylinder') return 2;
    return 0;
  }

  private buildStoreTaskObstacleFootprintPoints(row: any): Array<{ x: number; z: number }> | null {
    const meta = (row as any)?.metadata ?? {};
    const raw = Array.isArray(meta.footprintVertices)
      ? meta.footprintVertices
      : Array.isArray((row as any).footprintPoints)
        ? (row as any).footprintPoints
        : [];
    if (raw.length < 3) return null;
    const mesh = this.resolveObstacleMeshFromRow(row);
    const points = this.footprintVerticesToFieldFootprintPoints(raw, mesh);
    return points.length >= 3 ? points : null;
  }

  private buildStoreTaskObstacleListFromRows(rows: any[]): any[] {
    return (rows ?? [])
      .map((row) => this.buildStoreTaskObstacleEntityFromRow(row))
      .filter((item): item is Record<string, unknown> => !!item);
  }

  private buildStoreTaskObstacleEntityFromRow(row: any): Record<string, unknown> | null {
    if (!row) return null;

    const enriched = this.enrichObstacleRowFromSceneMesh(row);
    const shapeId = this.resolveObstacleShapeIdForApi(enriched);
    const footprintPoints =
      shapeId === 4 ? this.buildStoreTaskObstacleFootprintPoints(enriched) : null;
    const displayName = String(enriched?.id ?? enriched?.name ?? '').trim();
    const [posX, posY, posZ] = this.resolveObstacleFieldPositionForApi(enriched);

    const entity: Record<string, unknown> = {
      floorId: 1,
      position: [posX, posY, posZ],
      // Backend obstacle axes are named opposite to the UI row fields here.
      obstLength: Number(enriched.width ?? 0),
      obstWidth: Number(enriched.length ?? 0),
      obstHeight: Number(enriched.height ?? 0),
      angle: Number(enriched.angle ?? 0),
      materialId: resolveObstacleMaterialId(enriched, {
        fallbackId: this.BUILDING_DEFAULT_MATERIAL_ID,
      }),
      shape: shapeId,
      color: this.normalizeObstacleColorHex(enriched.color),
      name: displayName || null,
    };

    if (shapeId === 4 && footprintPoints) {
      entity['footprintPoints'] = footprintPoints;
    }

    return entity;
  }

  /** 從場景 mesh metadata 補齊 building 列的 footprintVertices（storeTask shape=4 需要） */
  private enrichObstacleRowFromSceneMesh(row: any): any {
    if (!row || !this.scene) return row;
    const isBuildingRow =
      row.isBuildingObstacle === true || String(row.shape ?? '').toLowerCase() === 'building';
    if (!isBuildingRow) return row;

    const meshUid = Number(row.meshId ?? row.ownerMeshId ?? 0);
    if (!Number.isFinite(meshUid) || meshUid <= 0) return row;

    const mesh =
      this.scene.getMeshByUniqueId(meshUid) ??
      (this.scene.meshes ?? []).find((m) => m.uniqueId === meshUid) ??
      null;
    if (!mesh) return row;

    const meta = { ...((mesh as any).metadata ?? {}) };
    const footprintVertices =
      Array.isArray(meta.footprintVertices) && meta.footprintVertices.length >= 3
        ? meta.footprintVertices
        : Array.isArray(row.metadata?.footprintVertices)
          ? row.metadata.footprintVertices
          : undefined;

    return {
      ...row,
      isBuildingObstacle:
        row.isBuildingObstacle === true ||
        meta.isBuildingObstacle === true ||
        meta.type === 'building' ||
        String(row.shape ?? '').toLowerCase() === 'building',
      metadata: {
        ...(row.metadata ?? {}),
        ...meta,
        ...(footprintVertices ? { footprintVertices } : {}),
      },
    };
  }

  private resolveAllObstaclesForStoreTask(): any[] {
    if (this.fieldSettingsState.fieldMapSource === 'gis' && this.committedMapData?.buildingsRoot) {
      try {
        this.syncCommittedBuildingsToFieldStore();
      } catch (e) {
        console.warn('[StoreTask] syncCommittedBuildingsToFieldStore before save failed', e);
      }
    }
    return this.fieldDomainStore.snapshot?.obstacles ?? [];
  }

  private resolveHistoryObstacleRowId(obstacle: any): string | null {
    const apiName = String(obstacle?.name ?? '').trim();
    if (apiName) {
      const byName = (this.fieldDomainStore.snapshot?.obstacles ?? []).find(
        (row) => row.id === apiName
      );
      if (byName) {
        return byName.id;
      }
    }

    const shapeNum = Number(obstacle?.shape ?? 0);
    if (
      shapeNum === 4 ||
      apiName.startsWith('building_') ||
      Array.isArray(obstacle?.footprintPoints)
    ) {
      return this.findBuildingObstacleRowIdFromHistory(obstacle);
    }

    return null;
  }

  /** 歷史專案已儲存多邊形建築物時，跳過 OSM 建物生成 */
  private shouldRestoreBuildingsFromObstacleList(input: any): boolean {
    const obstacleList = Array.isArray(input?.obstacleList) ? input.obstacleList : [];
    if (obstacleList.length === 0) return false;
    return obstacleList.some((obstacle) => {
      const shape = Number(obstacle?.shape ?? 0);
      const name = String(obstacle?.name ?? '');
      const footprint = Array.isArray(obstacle?.footprintPoints) ? obstacle.footprintPoints : [];
      return shape === 4 || name.startsWith('building_') || footprint.length >= 3;
    });
  }

  private fieldFootprintFromApiPoints(raw: unknown[]): Array<{ x: number; z: number }> {
    const anchor = this.currentGpsAnchor();
    return (Array.isArray(raw) ? raw : [])
      .map((point) => {
        const rel = readRelativePoint2D(point, anchor);
        if (!rel) return null;
        return { x: rel.x, z: rel.y };
      })
      .filter((point): point is { x: number; z: number } => !!point);
  }

  private spawnPolygonObstacleFromHistory(
    footprintPoints: Array<{ x?: number; z?: number } | Record<string, unknown>>,
    patch: Record<string, unknown>,
    apiName: string
  ): void {
    if (!this.scene || !this.guardEditWrite('spawnPolygonObstacleFromHistory')) return;
    const fieldFootprint = this.fieldFootprintFromApiPoints(footprintPoints);
    if (fieldFootprint.length < 3) return;

    const startHeight = Number(patch['startHeight'] ?? 0);
    const height = Math.max(0.1, Number(patch['height'] ?? 1));
    const sceneVerts = this.resolveFootprintSceneVertices(fieldFootprint);

    if (sceneVerts.length < 3) return;

    const mesh = this.extrudePolygonBuildingLikeOsm(
      `building_history_${apiName || Date.now()}`,
      sceneVerts,
      height,
      startHeight
    );
    if (!mesh) return;

    const sceneFootprint = (mesh.metadata?.footprintVertices ?? []).map((v: any) => ({
      x: this.roundFootprintCoord(Number(v?.x)),
      z: this.roundFootprintCoord(Number(v?.z)),
    }));

    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      type: 'building',
      obstacleKind: 'building',
      isBuildingObstacle: true,
      placedOn: 'ground',
      footprintVertices: sceneFootprint,
      footprintSpace: 'scene-world',
    };

    const fieldXs = fieldFootprint.map((p) => Number(p.x)).filter((n) => Number.isFinite(n));
    const fieldZs = fieldFootprint.map((p) => Number(p.z)).filter((n) => Number.isFinite(n));
    const rowX =
      fieldXs.length > 0
        ? this.roundFieldNum((Math.min(...fieldXs) + Math.max(...fieldXs)) / 2)
        : Number(patch['x'] ?? 0);
    const rowY =
      fieldZs.length > 0
        ? this.roundFieldNum((Math.min(...fieldZs) + Math.max(...fieldZs)) / 2)
        : Number(patch['y'] ?? 0);

    const obstacleRow = this.fieldDomainStore.addObstacle({
      x: rowX,
      y: rowY,
      startHeight,
      height,
      length: this.resolveHistoryBuildingPlanSize(mesh, patch, 'length'),
      width: this.resolveHistoryBuildingPlanSize(mesh, patch, 'width'),
      angle: Number(patch['angle'] ?? 0),
      material: String(patch['material'] ?? this.BUILDING_DEFAULT_MATERIAL_NAME),
      materialId: Number(patch['materialId'] ?? this.BUILDING_DEFAULT_MATERIAL_ID),
      materialName: String(patch['materialName'] ?? this.BUILDING_DEFAULT_MATERIAL_NAME),
      shape: 'building',
      color: this.normalizeObstacleColorHex(patch['color'], this.OSM_BUILDING_COLOR_HEX),
      isBuildingObstacle: true,
      position: { x: rowX, y: rowY, z: startHeight },
      meshId: mesh.uniqueId,
      ownerMeshId: mesh.uniqueId,
      metadata: {
        footprintVertices: sceneFootprint.length >= 3 ? sceneFootprint : fieldFootprint,
        footprintSpace: 'scene-world',
      },
      objectName: 'building',
    } as any);

    let finalRowId = obstacleRow.id;
    if (apiName && apiName !== obstacleRow.id) {
      this.fieldDomainStore.restoreObstacle({ ...obstacleRow, id: apiName }, obstacleRow.id);
      finalRowId = apiName;
    }

    this.attachFieldRowMetadata(mesh, finalRowId);
    this.registerSceneObjectForFieldRow(
      finalRowId,
      'obstacle',
      mesh,
      mesh,
      'building'
    );
  }

  /**
   * Multi-pick at current pointer position and return all interactable owners,
   * sorted by INTERACTION_PICK_PRIORITY (preferred types first).
   * Only call this on click/rightclick events — never on hover (performance).
   */
  private collectInteractionOwnersAtPointer(): AbstractMesh[] {
    if (!this.scene?.activeCamera) return [];

    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      Matrix.Identity(),
      this.scene.activeCamera
    );
    if (!ray) return [];

    const hits =
      (this.scene.multiPickWithRay(ray, (m) => {
        if (!m.isPickable) return false;
        const t = (m as any)?.metadata?.type ?? null;
        if (t === 'ground' || t === 'floor') return false;
        const n = (m as any).name?.toLowerCase?.() ?? '';
        if (n.includes('ground') || n.includes('floor')) return false;
        return true;
      }) ?? []).slice().sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

    const owners: AbstractMesh[] = [];
    const seen = new Set<number>();
    for (const hit of hits) {
      if (!hit.pickedMesh) continue;
      const owner =
        (this.resolveSceneObjectOwner(hit.pickedMesh as any) ??
          hit.pickedMesh) as AbstractMesh;
      if (!owner || owner === this.floorMesh) continue;
      const meta = (owner as any).metadata ?? {};
      const type = meta.type ?? null;
      if (type === 'ground' || type === 'floor') continue;
      const uid = owner.uniqueId;
      if (seen.has(uid)) continue;
      seen.add(uid);
      owners.push(owner);
    }
    return owners;
  }

  private isLargeHoverOccluder(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    const type = (owner as any)?.metadata?.type ?? null;
    return (
      type === 'building' ||
      type === 'obstacle' ||
      type === 'landscape' ||
      type === 'observeZone' ||
      type === 'observe' ||
      type === 'customZone' ||
      type === 'zone'
    );
  }

  private resolvePreferredInteractionOwnerAtPointer(): AbstractMesh | null {
    const owners = this.collectInteractionOwnersAtPointer();
    return this.selectOwnerByPickPriority(owners);
  }

  private selectOwnerByPickPriority(
    owners: AbstractMesh[]
  ): AbstractMesh | null {
    if (!owners.length) return null;
    for (const t of this.INTERACTION_PICK_PRIORITY) {
      const found = owners.find((o) => ((o as any).metadata?.type ?? null) === t);
      if (found) return found;
    }
    return owners[0] ?? null;
  }

  private getInteractionPickPriorityRank(
    owner: AbstractMesh | TransformNode | null | undefined
  ): number {
    const type = (owner as any)?.metadata?.type ?? null;
    const idx = this.INTERACTION_PICK_PRIORITY.indexOf(type);
    return idx >= 0 ? idx : this.INTERACTION_PICK_PRIORITY.length;
  }

  /**
   * Resolve the first picked owner at the current pointer position.
   * Uses ray multi-pick sorted by distance so overlapping objects pick the frontmost mesh.
   * When the frontmost hit is a large occluder (building / obstacle), still prefer a
   * higher-priority object behind it (e.g. UE / antenna inside a building).
   *
   * ⚠ Only call this on click/rightclick — not in hover handlers (performance).
   */
  private resolveInteractionOwnerAtPointer(): AbstractMesh | null {
    if (!this.scene?.activeCamera) return null;

    const owners = this.collectInteractionOwnersAtPointer();
    if (!owners.length) return null;
    if (owners.length === 1) return owners[0];

    const closest = owners[0];
    if (this.isLargeHoverOccluder(closest)) {
      const preferred = this.selectOwnerByPickPriority(owners);
      if (
        preferred &&
        preferred.uniqueId !== closest.uniqueId &&
        this.getInteractionPickPriorityRank(preferred) <
          this.getInteractionPickPriorityRank(closest)
      ) {
        return preferred;
      }
    }

    return closest;
  }

  /**
   * Hover normally uses the fast single pick. Large blockers can sit in front of
   * antennas / RIS / UE, so only then do a ray multi-pick and apply the same
   * owner priority used by clicks.
   */
  private resolveHoverOwnerFromPickedMesh(
    picked: AbstractMesh | null | undefined
  ): AbstractMesh | TransformNode | null {
    const fastOwner = this.resolveOwnerMeshForInteraction(picked);
    if (!fastOwner || !this.isLargeHoverOccluder(fastOwner)) {
      return fastOwner;
    }

    return this.resolvePreferredInteractionOwnerAtPointer() ?? fastOwner;
  }

  /**
   * Resolve the interactable owner from a specific picked mesh.
   * Does NOT do multiPick — safe to call from hover (POINTERMOVE) handlers.
   */
  private resolveOwnerMeshForInteraction(
    target: AbstractMesh | TransformNode | null | undefined
  ): AbstractMesh | TransformNode | null {
    if (!target) return null;

    const owner = this.resolveSceneObjectOwner(target as any) ?? target;

    if (!owner) return null;

    const meta = (owner as any).metadata ?? {};
    const type = meta.type ?? null;
    const name = (owner as any).name?.toLowerCase?.() ?? '';

    if (owner === this.floorMesh) return null;
    if (type === 'ground' || type === 'floor') return null;
    if (name.includes('ground') || name.includes('floor')) {
      return null;
    }

    return owner as any;
  }

  private resolvePickTarget(
    picked: AbstractMesh | null | undefined
  ): AbstractMesh | null {
    if (!picked) return null;

    const owner = this.resolveOwnerMeshForInteraction(picked);
    if (!owner) return null;

    return owner instanceof AbstractMesh ? owner : null;
  }

  /** Owner-only pick mesh for hover/pin; never falls back to the raw picked child. */
  private resolvePickTargetMesh(picked: AbstractMesh | null | undefined): AbstractMesh | null {
    return this.resolvePickTarget(picked);
  }

  private getInteractionNodeByUniqueId(
    uid: number | null | undefined
  ): AbstractMesh | TransformNode | null {
    if (uid == null || !this.scene) return null;
    return (
      (this.scene.getMeshByUniqueId(uid) as AbstractMesh | null) ??
      (this.scene.getTransformNodeByUniqueId(uid) as TransformNode | null) ??
      null
    );
  }

  private isAntennaOwnerNode(node: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!node) return false;
    const meta = (node as any).metadata ?? {};
    if (meta.type === 'antenna') return true;
    const n = (node as any).name?.toLowerCase?.() ?? '';
    return n.startsWith('antenna');
  }

  private ensureHighlightLayer(): void {
    if (!this.scene) return;
    if (this.highlightLayer) return;

    // Babylon 7.x 的 HighlightLayer 只在建構時讀取 blur 大小，事後設定 blurHorizontalSize 不會生效。
    // 模糊放大後 alpha 會被攤薄，光暈看起來灰；收小 blur，讓戰情室綠留在輪廓上。
    this.highlightLayer = new HighlightLayer('hl_main', this.scene, {
      mainTextureRatio: 1,
      blurTextureSizeRatio: 0.5,
      alphaBlendingMode: Constants.ALPHA_COMBINE,
      blurHorizontalSize: 2.2,
      blurVerticalSize: 2.2,
    });
    this.highlightLayer.outerGlow = true;
    this.highlightLayer.innerGlow = false;

    // HighlightLayer 依 stencil 排除物件本體；熱力圖 / 區域 / 選取光圈所在的 group 2、3
    // 若照預設清除 stencil，光暈會整片蓋在物件上。
    for (const groupId of [2, 3]) {
      this.scene.setRenderingAutoClearDepthStencil(groupId, true, true, false);
    }
  }

  private isGlowExcluded(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return true;

    if (this.floorMesh && mesh === this.floorMesh) return true;

    const meshType = (mesh as any)?.metadata?.type ?? null;
    if (meshType === 'ground' || meshType === 'floor') return true;

    const meshName = (mesh as any)?.name?.toLowerCase?.() ?? '';
    if (meshName.includes('ground') || meshName.includes('floor')) return true;

    return false;
  }

  private isHighlightExcludedMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return false;

    if (this.plotlyHeatmapPlane && mesh === this.plotlyHeatmapPlane) return true;

    const meshName = (mesh as any)?.name?.toLowerCase?.() ?? '';
    if (meshName === 'plotly_heatmap_plane' || meshName.includes('plotly_heatmap_plane')) return true;

    return false;
  }

  private isHighlightDisabledMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return true;
    if (this.isGlowExcluded(mesh)) return true;
    if (this.isHighlightExcludedMesh(mesh)) return true;
    return false;
  }

  private shouldUseOutlineHighlight(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    const type = (owner as any)?.metadata?.type ?? null;
    return (
      type === 'landscape'
    );
  }

  private clearOutlineHighlights(): void {
    for (const state of this.outlinedHighlightMeshes.values()) {
      const mesh = state.mesh as any;
      if (!mesh || mesh.isDisposed?.()) continue;
      if (!state.hadEdgesRenderer) {
        mesh.disableEdgesRendering?.();
        continue;
      }
      mesh.edgesWidth = state.edgesWidth;
      mesh.edgesColor = state.edgesColor ?? mesh.edgesColor;
    }
    this.outlinedHighlightMeshes.clear();
  }

  private addOutlineHighlight(mesh: AbstractMesh, color: Color3): void {
    if (this.isHighlightDisabledMesh(mesh)) return;
    if (mesh.isVisible === false || mesh.visibility <= 0.01) return;

    if (!this.outlinedHighlightMeshes.has(mesh.uniqueId)) {
      const meshAny = mesh as any;
      this.outlinedHighlightMeshes.set(mesh.uniqueId, {
        mesh,
        hadEdgesRenderer: !!meshAny.edgesRenderer,
        edgesWidth: Number(meshAny.edgesWidth ?? 1),
        edgesColor: (meshAny.edgesColor?.clone?.() as Color4 | undefined) ?? null,
      });
    }

    const meshAny = mesh as any;
    meshAny.enableEdgesRendering?.(0.95, true);
    meshAny.edgesColor = new Color4(color.r, color.g, color.b, 1.0);
    meshAny.edgesWidth = 160.0;
  }

  private recomputeActiveCardVM(): void {
    const targetId = this.hoveredOwnerUniqueId ?? this.pinnedOwnerUniqueId;
    if (targetId == null || !this.scene) {
      this.activeCardVM = null;
      return;
    }

    const ownerNode = this.getInteractionNodeByUniqueId(targetId);
    if (!ownerNode) {
      this.activeCardVM = null;
      return;
    }

    const meta = (ownerNode as any).metadata ?? {};
    const ui = meta.__ui as UiMeta | undefined;
    const kind: UiKind = ui?.kind ?? 'basic';
    const title = ui?.title ?? ownerNode.name ?? '物件';
    const subtitle = ui?.subtitle ?? (ui?.seq != null ? `#${ui.seq}` : undefined);

    this.activeCardVM = {
      ownerUniqueId: targetId,
      kind,
      title,
      subtitle,
      worldOffsetY: 0.5,
      anchorScreenX: null,
      anchorScreenY: null,
      screenX: null,
      screenY: null,
      cardW: 260,
      cardH: 140,
      stemHeightPx: null,
      visible: true,
      isPinned: targetId === this.pinnedOwnerUniqueId,
      isHovered: targetId === this.hoveredOwnerUniqueId,
    };
  }

  private updateHighlight(): void {
    if (!this.scene) return;
    this.ensureHighlightLayer();
    if (!this.highlightLayer) return;
    this.highlightLayer.removeAllMeshes();
    this.clearOutlineHighlights();

    let pinnedOwner = this.resolveOwnerMeshForInteraction(this.pinnedPickMesh as any);
    if (!pinnedOwner && this.pinnedOwnerUniqueId != null) {
      pinnedOwner = this.resolveOwnerMeshForInteraction(
        this.getInteractionNodeByUniqueId(this.pinnedOwnerUniqueId) as any
      );
    }

    let hoveredOwner = this.resolveOwnerMeshForInteraction(this.hoveredPickMesh as any);
    if (!hoveredOwner && this.hoveredOwnerUniqueId != null) {
      hoveredOwner = this.resolveOwnerMeshForInteraction(
        this.getInteractionNodeByUniqueId(this.hoveredOwnerUniqueId) as any
      );
    }


    const addOwnerHierarchy = (
      owner: AbstractMesh | TransformNode | null | undefined,
      color: Color3
    ): void => {
      if (!owner || !this.highlightLayer) return;

      if (this.shouldUseOutlineHighlight(owner)) {
        if (owner instanceof AbstractMesh) {
          this.addOutlineHighlight(owner, color);
        }
        const outlineChildren = owner.getChildMeshes?.(false) ?? [];
        for (const child of outlineChildren) {
          this.addOutlineHighlight(child, color);
        }
        return;
      }

      if (
        owner instanceof Mesh &&
        !this.isHighlightDisabledMesh(owner) &&
        owner.isVisible !== false &&
        owner.visibility > 0.01
      ) {
        this.highlightLayer.addMesh(owner, color);
      }

      // 基站 / 天線等 GLB 模型的可見 mesh 位於 __root__ 之下多層，需取全部後代
      const children = owner.getChildMeshes?.(false) ?? [];
      for (const child of children) {
        if (!(child instanceof Mesh)) continue;
        if (this.isHighlightDisabledMesh(child)) continue;
        if (child.isVisible === false || child.visibility <= 0.01) continue;
        this.highlightLayer.addMesh(child, color);
      }
    };

    if (pinnedOwner) {
      addOwnerHierarchy(pinnedOwner, this.HL_COLOR_PINNED);
    }

    const hoverDistinct =
      hoveredOwner && (!pinnedOwner || hoveredOwner.uniqueId !== pinnedOwner.uniqueId)
        ? hoveredOwner
        : null;
    if (hoverDistinct) {
      addOwnerHierarchy(hoverDistinct, this.HL_COLOR_HOVER);
    }

    this.setSelectionHalo('pinned', pinnedOwner);
    this.setSelectionHalo('hover', hoverDistinct);
  }

  private needsSelectionHalo(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!owner) return false;
    const type = (owner as any).metadata?.type ?? '';
    return this.HALO_OWNER_TYPES.has(type);
  }

  private createSelectionHaloMesh(kind: 'pinned' | 'hover'): Mesh {
    const scene = this.scene!;
    const size = 512;
    const tex = new DynamicTexture(`selection_halo_tex_${kind}`, { width: size, height: size }, scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const c = size / 2;
    const [r, g, b] = [128, 255, 232];
    const peak = kind === 'pinned' ? 1 : 0.75;
    // 加色混合疊在亮色地面會整段飽和成白色，光圈看起來一邊粗一邊細。
    // 改成一般 alpha 混合，並在亮環兩側加深色描邊，任何背景下寬度都一致。
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
    grad.addColorStop(0.72, `rgba(${r},${g},${b},${0.06 * peak})`);
    grad.addColorStop(0.765, `rgba(0,40,34,${0.45 * peak})`);
    grad.addColorStop(0.778, `rgba(${r},${g},${b},${peak})`);
    grad.addColorStop(0.79, `rgba(235,255,250,${peak})`);
    grad.addColorStop(0.802, `rgba(${r},${g},${b},${peak})`);
    grad.addColorStop(0.815, `rgba(0,40,34,${0.45 * peak})`);
    grad.addColorStop(0.84, `rgba(0,40,34,0)`);
    grad.addColorStop(1, `rgba(0,40,34,0)`);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.update();

    const mat = new StandardMaterial(`selection_halo_mat_${kind}`, scene);
    mat.diffuseColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.specularColor = Color3.Black();

    const plane = MeshBuilder.CreatePlane(`selection_halo_${kind}`, { size: 1 }, scene);
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    plane.alphaIndex = 1000;
    plane.renderingGroupId = 3;
    plane.metadata = { type: 'selection_halo' };
    plane.setEnabled(false);
    return plane;
  }

  private setSelectionHalo(kind: 'pinned' | 'hover', owner: AbstractMesh | TransformNode | null | undefined): void {
    if (!this.scene) return;
    const target = this.needsSelectionHalo(owner) ? owner! : null;

    let halo = this.selectionHalos[kind];
    if (halo && (halo.mesh as any).isDisposed?.()) halo = this.selectionHalos[kind] = null;
    if (!target) {
      if (halo) {
        halo.owner = null;
        halo.mesh.setEnabled(false);
      }
      return;
    }

    if (!halo) {
      halo = this.selectionHalos[kind] = { mesh: this.createSelectionHaloMesh(kind), owner: null };
    }
    halo.owner = target;
    this.updateSelectionHaloTransform(kind);
    halo.mesh.setEnabled(true);

    if (!this.selectionHaloObserver) {
      this.selectionHaloObserver = this.scene.onBeforeRenderObservable.add(() => {
        this.updateSelectionHaloTransform('pinned');
        this.updateSelectionHaloTransform('hover');
      });
    }
  }

  private updateSelectionHaloTransform(kind: 'pinned' | 'hover'): void {
    const halo = this.selectionHalos[kind];
    const owner = halo?.owner;
    const camera = this.scene?.activeCamera;
    if (!halo || !owner || !camera || !this.engine) return;
    if ((owner as any).isDisposed?.()) {
      halo.owner = null;
      halo.mesh.setEnabled(false);
      return;
    }

    const { min, max } = owner.getHierarchyBoundingVectors(true, (m) => {
      if (!m.isVisible || m.visibility <= 0.01) return false;
      // 建議標記的光柱、地面圈和字牌不是圖釘本體，算進去光圈會變得很大
      let node: any = m;
      while (node) {
        if (String(node.name ?? '').startsWith('suggest_')) return false;
        node = node.parent;
      }
      return true;
    });
    if (!isFinite(min.x) || !isFinite(max.x)) return;
    // 基站模型的包圍盒會延伸到地面以下，只取 owner 原點以上的部分
    const bottomY = Math.min(max.y, Math.max(min.y, owner.getAbsolutePosition().y));
    const visMin = new Vector3(min.x, bottomY, min.z);
    const center = visMin.add(max).scale(0.5);
    const boundRadius = max.subtract(visMin).length() * 0.5;

    const dist = Vector3.Distance(camera.globalPosition, center);
    const fov = (camera as any).fov ?? 0.8;
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(1, this.engine.getRenderHeight());
    const radius = Math.max(boundRadius * 1.2, this.HALO_MIN_RADIUS_PX * worldPerPx);
    const pulse = kind === 'pinned' ? 1 + 0.04 * Math.sin(performance.now() / 260) : 1;
    const diameter = (radius / 0.79) * 2 * pulse;

    halo.mesh.position.copyFrom(center);
    halo.mesh.scaling.set(diameter, diameter, diameter);
  }

  private applyPinnedHighlight(target: AbstractMesh | TransformNode | null): void {
    this.ensureHighlightLayer();
    if (!target) {
      this.pinnedPickMesh = null;
      this.pinnedOwnerUniqueId = null;
      this.updateHighlight();
      return;
    }

    const owner = this.resolveOwnerMeshForInteraction(target as any);
    if (!owner) {
      this.pinnedPickMesh = null;
      this.pinnedOwnerUniqueId = null;
      this.updateHighlight();
      return;
    }

    this.pinnedPickMesh = owner instanceof AbstractMesh ? owner : null;
    this.pinnedOwnerUniqueId = owner.uniqueId;
    this.updateHighlight();
  }

  /** 結果頁點選：熱力圖蓋在場景上，需跳過熱力圖與地面，才能點到 RIS / 基站。 */
  private onResultModeObjectClick(): void {
    if (!this.scene) return;

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      if (!mesh?.isPickable || mesh.isVisible === false) return false;
      if (this.isHeatmapPlaneMesh(mesh) || this.isHighlightDisabledMesh(mesh)) return false;
      const type = (mesh as any).metadata?.type;
      if (type === 'selection_halo' || type === 'ground' || type === 'floor') return false;
      return true;
    });

    const owner = this.resolveOwnerMeshForInteraction(pick?.pickedMesh as AbstractMesh | null);
    if (!owner || this.pinnedOwnerUniqueId === owner.uniqueId) {
      this.clearPinnedHighlight();
      return;
    }
    this.applyPinnedHighlight(owner);
  }

  private clearPinnedHighlight(): void {
    this.pinnedPickMesh = null;
    this.pinnedOwnerUniqueId = null;
    this.ensureHighlightLayer();
    this.updateHighlight();
  }

  // ===== [SAVE_TASK] Save flow methods =====

  openSaveConfirm(source: 'banner' | 'edit-file', meta?: any): void {
    if (this.isSavingTask) return;
    this.saveSource = source;
    this.pendingSaveMeta = meta ?? null;
    this.saveConfirmOpen = true;

    void this.fetchExistingTaskNames().then((existingTaskNames) => {
      if (source === 'edit-file') {
        this.alertService
          .saveProjectWithRename(this.resolveCurrentTaskName(), existingTaskNames)
          .subscribe((result) => {
            this.saveConfirmOpen = false;
            if (!result?.confirmed) {
              this.closeSaveConfirm();
              return;
            }
            const taskName = result.taskName.trim();
            void this.saveCurrentTask(this.resolveSaveAction(taskName), taskName);
          });
        return;
      }

      const message = '是否要儲存目前規劃內容？';
      this.alertService.question(message).subscribe((confirmed) => {
        this.saveConfirmOpen = false;
        if (!confirmed) {
          this.closeSaveConfirm();
          return;
        }
        const currentName = this.resolveCurrentTaskName();
        const action = this.resolveSaveAction(currentName);
        if (
          action === 'storeAsNew' &&
          this.isTaskNameTaken(currentName, existingTaskNames)
        ) {
          this.alertService.error('專案名稱重複，請修改名稱後再儲存。');
          return;
        }
        void this.saveCurrentTask(action, currentName);
      });
    });
  }

  closeSaveConfirm(): void {
    this.saveConfirmOpen = false;
    this.saveSource = null;
    this.pendingSaveMeta = null;
  }

  private resolveCurrentTaskName(): string {
    return String(this.fieldSettingsState.projectName || this.sceneName || '未命名專案').trim();
  }

  private async fetchExistingTaskNames(): Promise<string[]> {
    const id = this.auth.getUserId();
    const sessionId = this.auth.getSessionInfo();
    try {
      const res = await firstValueFrom(
        this.taskApiService.getTaskNameGroupList(id, sessionId)
      );
      return (res?.taskNameGroupList ?? [])
        .map((item) => String(item.taskName ?? '').trim())
        .filter(Boolean);
    } catch (err) {
      console.error('[EditScene] load taskNameGroupList failed', err);
      return [];
    }
  }

  private isTaskNameTaken(name: string, existingTaskNames: string[]): boolean {
    return isDuplicateTaskName(name, existingTaskNames);
  }

  private applyProjectName(name: string): void {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return;
    this.fieldSettingsState.projectName = trimmed;
    this.sceneName = trimmed;
    this.restoreCoordInputMode();
  }

  private parseTaskIdFromStoreResponse(resp: { body?: string | null }): string | null {
    try {
      const respBody = resp?.body;
      if (!respBody || typeof respBody !== 'string') return null;
      const parsed = JSON.parse(respBody);
      return this.extractTaskId(parsed);
    } catch {
      return null;
    }
  }

  private extractTaskId(raw: unknown): string | null {
    const meta = resolveTaskOutputMetadata(raw);
    const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const nestedMeta =
      src?.['metadata'] && typeof src['metadata'] === 'object'
        ? (src['metadata'] as Record<string, unknown>)
        : null;
    const id = String(
      meta.taskId ||
      nestedMeta?.['taskId'] ||
      src?.['taskId'] ||
      src?.['taskid'] ||
      ''
    ).trim();
    return id || null;
  }

  private extractSessionId(raw: unknown): string | null {
    const meta = resolveTaskOutputMetadata(raw);
    const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const nestedMeta =
      src?.['metadata'] && typeof src['metadata'] === 'object'
        ? (src['metadata'] as Record<string, unknown>)
        : null;
    const id = String(
      meta.sessionId ||
      nestedMeta?.['sessionId'] ||
      src?.['sessionId'] ||
      src?.['sessionid'] ||
      ''
    ).trim();
    return id || null;
  }

  private rememberStoredTaskId(taskId: string | null | undefined): void {
    const trimmed = String(taskId ?? '').trim();
    if (trimmed) {
      this.storedTaskId = trimmed;
    }
  }

  private rememberStoredResultTaskId(taskId: string | null | undefined): void {
    const trimmed = String(taskId ?? '').trim();
    if (!trimmed) return;
    this.lastStoredResultTaskId = trimmed;
  }

  private async executeStoreTask(
    action: StoreTaskAction,
    taskNameOverride?: string
  ): Promise<string | null> {
    const taskName = (taskNameOverride ?? this.resolveCurrentTaskName()).trim();
    if (!taskName) {
      throw new Error('專案名稱不可為空');
    }

    const payload = await this.buildStoreTaskPayloadForSave();
    payload.taskName = taskName;

    const taskIdForRequest =
      action === 'create' || action === 'storeAsCopy' ? '' : (this.storedTaskId || '');
    const resp = await firstValueFrom(
      this.taskApiService.postStoreTask(payload, {
        action,
        taskId: taskIdForRequest,
        taskName,
      })
    );

    this.rememberStoredTaskId(this.parseTaskIdFromStoreResponse(resp));

    if (action !== 'storeAsCopy') {
      this.lastSavedTaskName = taskName;
      this.applyProjectName(taskName);
    }

    this.lastSavedAt = new Date().toISOString();
    return this.storedTaskId || null;
  }

  /**
   * create：新建，taskId 必須是空字串。
   * storeAsNew：把已存在的 task 存成新名稱，必須帶原 taskId。
   * update：名稱沒變，更新同一筆。
   */
  private resolveSaveAction(taskName: string): StoreTaskAction {
    const existingId = String(this.storedTaskId ?? '').trim();
    if (!existingId) return 'create';
    return taskName !== this.lastSavedTaskName ? 'storeAsNew' : 'update';
  }

  async saveCurrentTask(action: StoreTaskAction, taskNameOverride?: string): Promise<void> {
    if (this.isSavingTask) return;
    this.isSavingTask = true;
    this.saveErrorMsg = '';
    try {
      await this.executeStoreTask(action, taskNameOverride);
      this.closeSaveConfirm();
      this.alertService.success('儲存成功！');
    } catch (err) {
      this.saveErrorMsg = err instanceof Error ? err.message : '儲存失敗，請稍後再試';
      console.error('[SaveTask] error', { action, err });
      this.alertService.error(this.saveErrorMsg);
    } finally {
      this.isSavingTask = false;
    }
  }

  openStoreResultConfirm(): void {
    if (this.isSavingResult) return;

    this.alertService.question('是否儲存運算結果？').subscribe((confirmed) => {
      if (!confirmed) return;
      void this.storeCurrentResult();
    });
  }

  storeResultAfterConfirm(): void {
    if (this.isSavingResult) return;
    void this.storeCurrentResult();
  }

  private async storeCurrentResult(): Promise<void> {
    const taskId = String(
      this.storedTaskId ||
      this.extractTaskId(this.completeCalcResult) ||
      this.lastStoredResultTaskId ||
      ''
    ).trim();
    const sessionId = String(
      this.extractSessionId(this.completeCalcResult) ||
      this.loadedHistorySessionId ||
      this.resolvePhase1SessionId() ||
      ''
    ).trim();
    const taskName = this.resolveCurrentTaskName();
    const userId = this.auth.getUserId();

    if (!taskId) {
      this.alertService.error('儲存結果失敗：找不到 taskId，請先儲存專案或完成運算。');
      return;
    }

    if (!sessionId) {
      this.alertService.error('儲存結果失敗：找不到 sessionId，請重新登入後再試。');
      return;
    }

    if (!taskName) {
      this.alertService.error('儲存結果失敗：專案名稱不可為空。');
      return;
    }

    this.isSavingResult = true;
    try {
      const res = await firstValueFrom(
        this.taskApiService.postStoreResult({
          userId,
          sessionId,
          taskId,
          taskName,
        })
      );
      this.rememberStoredResultTaskId(taskId);
      this.rememberStoredTaskId(taskId);
      this.historyResultAvailable = true;
      this.alertService.success(res?.msg || '運算結果儲存成功。');
    } catch (err: any) {
      console.error('[StoreResult] failed', err);
      const msg = String(err?.error?.msg ?? err?.message ?? '').trim();
      this.alertService.error(msg ? `儲存結果失敗：${msg}` : '儲存結果失敗，請稍後再試。');
    } finally {
      this.isSavingResult = false;
    }
  }

  /**
   * 場景內所有可視物件（GLB / OSM 建物等）相對地面的最高 Y，作為 storeTask `floorHeight`。
   */
  private computeSceneMaxFloorHeightMeters(): number {
    if (!this.scene) {
      const h = Number(this.fieldSettingsState.height);
      return Number.isFinite(h) && h > 0 ? this.roundFieldNum(h) : 0;
    }

    const floorMinY =
      this.floorMesh?.getBoundingInfo()?.boundingBox?.minimumWorld?.y ?? 0;
    let maxTopY = floorMinY;

    for (const mesh of this.scene.meshes) {
      if (!mesh || mesh === this.floorMesh) continue;
      const meta = (mesh as any).metadata ?? {};
      const type = String(meta.type ?? '').toLowerCase();
      const name = String((mesh as any).name ?? '').toLowerCase();
      if (type === 'ground' || type === 'floor' || name.includes('ground') || name.includes('floor')) {
        continue;
      }
      const topY = this.getMeshTopWorldY(mesh);
      if (topY != null && Number.isFinite(topY)) {
        maxTopY = Math.max(maxTopY, topY);
      }
    }

    const heightM = Math.max(0, maxTopY - floorMinY);
    if (heightM > 0) {
      return this.roundFieldNum(heightM);
    }

    const fromSettings = Number(this.fieldSettingsState.height);
    if (Number.isFinite(fromSettings) && fromSettings > 0) {
      return this.roundFieldNum(fromSettings);
    }

    const fromMeta = Number(this.committedMapMeta?.altitudeMeters);
    if (Number.isFinite(fromMeta) && fromMeta > 0) {
      return this.roundFieldNum(fromMeta);
    }

    return 0;
  }

  /** 依場域設定組裝 mapSource（/api/storeTask、/api/simulation 共用）。 */
  private buildMapSourcePayload(): Record<string, unknown> | null {
    const fs = this.fieldSettingsState;
    const mapMeta = this.committedMapMeta;
    if (fs.fieldMapSource === 'gis' && mapMeta?.bbox) {
      return { type: 'gis', provider: 'openstreetmap' };
    }
    if (fs.fieldMapSource === 'glb') {
      return { type: 'glb', assetId: null, url: null };
    }
    return null;
  }

  /** 畫面上的自訂分區存在 zones，組 payload 時寫進 field.regionalDivision。 */
  private regionalDivisionFromZones(
    zoneList: ZoneFieldRow[],
    pathLossModelId: number
  ): Array<Record<string, unknown>> {
    return zoneList.map((zone, idx) => {
      const x = Number(zone?.x ?? 0) || 0;
      const y = Number(zone?.y ?? 0) || 0;
      const length = Number(zone?.length ?? 0) || 0;
      const width = Number(zone?.width ?? 0) || 0;
      const rotateAngle = Number(zone?.angle ?? 0) || 0;
      const zonePathLoss = Number(zone?.pathLossModelId);
      const modelId =
        Number.isFinite(zonePathLoss) && zonePathLoss > 0 ? zonePathLoss : pathLossModelId;
      return {
        regionId: zone?.seq ?? idx + 1,
        floorId: 1,
        color: (zone as { color?: string }).color ?? 'hsl(110, 98%, 21%)',
        pathLossModel: { id: modelId },
        shape: {
          id: 0,
          radius: 0,
          rotateAngle,
          rotateCenter: [x, y],
          vertices: this.buildRectangleVertices(x, y, length, width, rotateAngle),
        },
      };
    });
  }

  /** 觀測區域存在 observes，組 payload 時寫進 field.subfieldList。 */
  private subfieldListFromObserves(rows: ObserveFieldRow[]): Array<Record<string, unknown>> {
    return rows.map((row, idx) => {
      const mesh = this.resolveObstacleMeshFromRow(row);
      let x = Number(row?.x ?? 0) || 0;
      let y = Number(row?.y ?? 0) || 0;
      let sizeX = 50;
      let sizeZ = 50;
      let rotateAngle = 0;
      if (mesh) {
        const bounds = this.getWorldBoundsInfo(mesh);
        const local = this.sceneWorldToFloorLocalRow(bounds.centerX, bounds.centerZ);
        x = local.x;
        y = local.y;
        sizeX = bounds.sizeX;
        sizeZ = bounds.sizeZ;
        rotateAngle = this.degFromRad(mesh.rotation?.y ?? 0);
      }
      return {
        subfieldId: idx + 1,
        floorId: 1,
        shape: {
          id: 0,
          vertices: this.buildRectangleVertices(x, y, sizeX, sizeZ, rotateAngle),
          radius: 0,
          rotateAngle,
          rotateCenter: [x, y],
        },
      };
    });
  }

  /** 組裝 /api/storeTask 用 payload：不帶 mock 假資料，空元件維持空陣列。 */
  private prepareStoreTaskPayload(payload: any, input: BaseTaskPayloadBuilderInput): any {
    const snapshot = this.fieldDomainStore.snapshot;
    const existingBsRows = input?.basicField?.existingBs ?? snapshot?.existingBs ?? [];
    const intelligentPanels =
      (snapshot?.intelligentPanels?.length ? snapshot.intelligentPanels : null) ??
      input?.basicField?.intelligentPanels ??
      [];
    const ueRows = input?.basicField?.ueList ?? snapshot?.ueList ?? [];

    const floorHeight = this.computeSceneMaxFloorHeightMeters();
    payload.altitude = floorHeight;
    payload.sceneFloorHeight = floorHeight;
    if (this.fieldSettingsState.height !== floorHeight && floorHeight > 0) {
      this.fieldSettingsState.height = floorHeight;
    }

    const isPlanningMode = this.goalMode === 'planning';
    const candidateBsRows = snapshot?.candidateBs ?? [];
    const { cellularRows, wifiRows } = partitionExistingBsRowsByProtocol(existingBsRows);

    let candidateBsForStore: ReturnType<typeof buildStoreTaskCandidateBsFromFieldRows> | null =
      null;
    if (isPlanningMode) {
      const fromPayload = payload?.bsList?.candidateBs;
      if (hasStoreTaskCandidateBsData(fromPayload)) {
        candidateBsForStore = fromPayload;
      } else if (candidateBsRows.length > 0) {
        const firstCellular = cellularRows[0];
        candidateBsForStore = buildStoreTaskCandidateBsFromFieldRows(candidateBsRows, {
          id: firstCellular?.antenna?.antennaID,
          frequency: firstCellular?.antennaRuntime?.selectedFrequency ?? undefined,
        });
      }
    }
    const listOptions = {
      planningMode: isPlanningMode,
      candidateBs: candidateBsForStore,
      wifiBand: this.fieldSettingsState.wifiBand,
      fiveGBand: this.fieldSettingsState.band,
    };

    payload.bsList = normalizeStoreTaskBsList(
      buildStoreTaskBsListV2(cellularRows, listOptions),
      { planningMode: isPlanningMode }
    );
    payload.apList = normalizeStoreTaskApList(
      buildStoreTaskApListV2(wifiRows, listOptions),
      { planningMode: isPlanningMode }
    );
    payload.defaultBs = '';
    payload.defaultBsAnt = '';
    payload.candidateBs = '';
    payload.candidateBsAnt = '';

    payload.risList = buildStoreTaskRisListV2(intelligentPanels as IntelligentPanelFieldRow[]);
    payload.ris = payload.risList.defaultRis;
    
    if (!ueRows.length) {
      payload.ueCoordinate = '';
      payload.ueRxGain = '[]';
      payload.useUeCoordinate = 0;
    }

    const obstacles = this.resolveAllObstaclesForStoreTask();
    payload.obstacleList = this.buildStoreTaskObstacleListFromRows(obstacles);
    
    if (
      !obstacles.length &&
      !(input?.basicField?.buildingMeshes?.length)
    ) {
      payload.obstacleInfo = '';
    }

    payload.isSimulation = this.goalMode === 'simulation';

    // storeTask `map.protocol`：新建專案 5G+WiFi → API「5G + Wi-Fi」
    payload.mapProtocol = toStoreTaskMapProtocol(this.fieldSettingsState.networkType);

    const network = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    const defaultPathLossModel = normalizeDefaultPathLossModel(
      this.fieldSettingsState.defaultPathLossModel,
      network
    );
    const pathLossModelId = primaryPathLossModelId(defaultPathLossModel);
    const fs = this.fieldSettingsState;
    const regionalRows = snapshot?.regionalDivisions ?? [];
    const subfieldRows = snapshot?.subfields ?? [];
    const zoneRows = snapshot?.zones ?? [];
    const observeRows = snapshot?.observes ?? [];
    const regionalDivision =
      regionalRows.length > 0
        ? serializeRegionalDivisionPayloadRows(regionalRows, { fallbackPathLossModelId: pathLossModelId })
        : zoneRows.length > 0
          ? this.regionalDivisionFromZones(zoneRows, pathLossModelId)
          : Array.isArray(payload.field?.regionalDivision)
            ? payload.field.regionalDivision
            : [];
    const subfieldList =
      subfieldRows.length > 0
        ? serializeSubfieldPayloadRows(subfieldRows)
        : observeRows.length > 0
          ? this.subfieldListFromObserves(observeRows)
          : Array.isArray(payload.field?.subfieldList)
            ? payload.field.subfieldList
            : [];

    payload.field = {
      ...(payload.field && typeof payload.field === 'object' ? payload.field : {}),
      defaultPathLossModel,
      regionalDivision,
      subfieldList,
      threshold: {
        sinr: Number(fs.sinrThreshold),
        snr: SIMULATION_SEED_FALLBACK.snrThreshold,
        rsrp: Number(fs.rsrpThreshold),
        rssi: SIMULATION_SEED_FALLBACK.rssiThreshold,
        opt: { sinr: 0, rsrp: -105 },
      },
    };
    payload.pathLossModelId = pathLossModelId;

    payload.solverConfig = normalizePublicSolverConfig(this.fieldSettingsState.solverConfig);

    const mapSource = this.buildMapSourcePayload();
    if (mapSource) {
      payload.mapSource = mapSource;
    }
    this.attachApiCoordinateContext(payload);

    return payload;
  }

  /** 讓 serializer 用與座標輸入框相同的原點，把相對公尺換成公開 API 座標。 */
  private attachApiCoordinateContext(payload: any): void {
    const fs = this.fieldSettingsState;
    const originLat = Number(fs.gpsOriginLat);
    const originLon = Number(fs.gpsOriginLon);
    if (Number.isFinite(originLat) && Number.isFinite(originLon)) {
      const originAlt = Number(fs.gpsOriginAlt);
      payload.gpsAnchor = {
        originLat,
        originLon,
        originAlt: Number.isFinite(originAlt) ? originAlt : 0,
      };
    }
    payload.fieldMapSource = fs.fieldMapSource;
    const bbox = this.committedMapMeta?.bbox;
    if (fs.fieldMapSource === 'gis' && bbox) {
      payload.gpsBounds = {
        latitudeMin: bbox.south,
        latitudeMax: bbox.north,
        longitudeMin: bbox.west,
        longitudeMax: bbox.east,
      };
    }
  }

  private currentGpsAnchor(): GpsAnchor | null {
    const originLat = Number(this.fieldSettingsState.gpsOriginLat);
    const originLon = Number(this.fieldSettingsState.gpsOriginLon);
    if (!Number.isFinite(originLat) || !Number.isFinite(originLon)) return null;
    const originAlt = Number(this.fieldSettingsState.gpsOriginAlt);
    return {
      originLat,
      originLon,
      originAlt: Number.isFinite(originAlt) ? originAlt : 0,
    };
  }

  async buildStoreTaskPayloadForSave(): Promise<any> {
    await this.ensureIntelligentPanelsRisLibraryIds();
    const input = this.collectExecutionInputs();
    const payload = this.baseTaskPayloadBuilder.build(input);
        return this.prepareStoreTaskPayload(payload, input);
  }

  private finitePositiveId(value: unknown): number | null {
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  private resolveDefaultRisInitFromCatalog(): { risID: number | null; profileID: number | null } {
    const firstRis = MOCK_RIS_LIST[0];
    if (!firstRis) {
      return { risID: null, profileID: null };
    }
    const risID = this.finitePositiveId(firstRis.risID);
    if (risID == null) {
      return { risID: null, profileID: null };
    }
    const profiles = MOCK_RIS_PROFILES_BY_RISID[risID] ?? [];
    const profileID = this.finitePositiveId(profiles[0]?.profileID);
    return { risID, profileID };
  }

  private profileIdFromCatalog(risID: number): number | null {
    const profiles = MOCK_RIS_PROFILES_BY_RISID[risID] ?? [];
    return this.finitePositiveId(profiles[0]?.profileID);
  }

  /** 解析預設 lib ris / profile（API → catalog mock）。 */
  private async resolveDefaultRisLibraryIds(): Promise<{
    risID: number | null;
    profileID: number | null;
  }> {
    const session = this.resolvePhase1SessionId();
    if (!session) {
      console.warn('[RIS][LIB_DEFAULT] missing session, use catalog fallback');
      return this.resolveDefaultRisInitFromCatalog();
    }

    try {
      const risResp = await firstValueFrom(
        this.http.get<unknown>(`${environment.apiUrl}/api/getRis/${session}`)
      );
      const risRows = unwrapApiListResponse(risResp);
      const firstRis = risRows[0] as Record<string, unknown> | undefined;
      const risID = this.finitePositiveId(firstRis?.['risID'] ?? firstRis?.['risId']);
      if (risID == null) {
        console.warn('[RIS][LIB_DEFAULT] API RIS list empty, use catalog fallback');
        return this.resolveDefaultRisInitFromCatalog();
      }

      const profileResp = await firstValueFrom(
        this.http.get<unknown>(`${environment.apiUrl}/api/getRisProfiles/${risID}/${session}`)
      );
      const profileRows = unwrapApiListResponse(profileResp);
      const firstProfile = profileRows[0] as Record<string, unknown> | undefined;
      let profileID = this.finitePositiveId(
        firstProfile?.['profileID'] ?? firstProfile?.['profileId']
      );
      if (profileID == null) {
        profileID = this.profileIdFromCatalog(risID);
      }

      return { risID, profileID };
    } catch (err) {
      console.warn('[RIS][LIB_DEFAULT] API failed, use catalog fallback', err);
      return this.resolveDefaultRisInitFromCatalog();
    }
  }

  private async resolveFirstProfileIdForRis(risID: number): Promise<number | null> {
    const session = this.resolvePhase1SessionId();
    if (!session) {
      return this.profileIdFromCatalog(risID);
    }
    try {
      const profileResp = await firstValueFrom(
        this.http.get<unknown>(`${environment.apiUrl}/api/getRisProfiles/${risID}/${session}`)
      );
      const profileRows = unwrapApiListResponse(profileResp);
      const firstProfile = profileRows[0] as Record<string, unknown> | undefined;
      const profileID = this.finitePositiveId(
        firstProfile?.['profileID'] ?? firstProfile?.['profileId']
      );
      return profileID ?? this.profileIdFromCatalog(risID);
    } catch (err) {
      console.warn('[RIS][PROFILE_DEFAULT] fetch failed, use catalog', { risID, err });
      return this.profileIdFromCatalog(risID);
    }
  }

  /** 儲存 / storeTask 前：補齊場域列上缺的 risID、profileID。 */
  private async ensureIntelligentPanelsRisLibraryIds(): Promise<void> {
    const panels = this.fieldDomainStore.snapshot?.intelligentPanels ?? [];
    if (!panels.length) {
      return;
    }

    const globalDefaults = await this.resolveDefaultRisLibraryIds();

    for (const row of panels) {
      let risID = this.finitePositiveId(row.risID ?? row.risId);
      let profileID = this.finitePositiveId(row.profileID ?? row.profileId);

      if (risID == null && globalDefaults.risID != null) {
        risID = globalDefaults.risID;
      }
      if (risID == null) {
        console.warn('[RIS][STORE_HYDRATE] skip row: no risID', { rowId: row.id });
        continue;
      }

      if (profileID == null) {
        profileID =
          (await this.resolveFirstProfileIdForRis(risID)) ??
          (risID === globalDefaults.risID ? globalDefaults.profileID : null);
      }
      if (profileID == null) {
        console.warn('[RIS][STORE_HYDRATE] skip row: no profileID', { rowId: row.id, risID });
        continue;
      }

      const prevRis = this.finitePositiveId(row.risID ?? row.risId);
      const prevProfile = this.finitePositiveId(row.profileID ?? row.profileId);
      if (prevRis === risID && prevProfile === profileID) {
        continue;
      }

      this.fieldDomainStore.updateIntelligentPanel(row.id, {
        risID,
        risId: risID,
        profileID,
        profileId: profileID,
      } as Partial<IntelligentPanelFieldRow>);
    }
  }

  private async autoStoreTaskOnEnterEdit(): Promise<void> {
    if (this.initialStoreTaskTriggered) return;
    this.initialStoreTaskTriggered = true;

    const hasExistingTaskId = String(this.storedTaskId ?? '').trim().length > 0;
    if (hasExistingTaskId) {
            return;
    }

    try {
      await this.executeStoreTask('create');
          } catch (err) {
      console.error('[AutoStoreTask][enter-edit] failed', err);
    }
  }

    // ===== [RESULT:A-FEATURE] RightSidebar actions =====
  onRightSidebarSaveProject(): void {
    // MVP：目前只做 UI 成功提示（RightSidebar 已顯示），這裡保留 log 方便驗收
        // 未來若接 API：在此呼叫 save API，成功後再通知 sidebar 顯示成功
  }

  async onRightSidebarExportProject(): Promise<void> {
        await this.exportSceneAsGlb();
  }

  isExportingGlb = false;
  lastExportedGlbFileName: string | null = null;

  async exportSceneAsGlb(): Promise<void> {
    if (this.isExportingGlb) return;

    const scene = this.scene;
    if (!scene) {
      console.warn('[Export] abort: this.scene is null');
      this.alertService.info('場景尚未就緒，無法匯出 GLB');
      return;
    }

    this.isExportingGlb = true;
    this.lastExportedGlbFileName = null;
    const baseName = this.resolveExportBaseName();
    const fileName = `${baseName}.glb`;

    let restoreMaterials: (() => void) | null = null;
    try {
      await scene.whenReadyAsync();
      restoreMaterials = prepareSceneMaterialsForGlbExport(scene);
            const glb = await GLTF2Export.GLBAsync(scene, baseName, {
        shouldExportNode: (node: any) => this.shouldExportNode(node),
      });

      const glbBlob = glb.glTFFiles[fileName] as Blob | undefined;
      if (!glbBlob) {
        throw new Error(`GLB blob missing for ${fileName}`);
      }

      this.downloadBlob(glbBlob, fileName);
            this.lastExportedGlbFileName = fileName;
      this.alertService.success('GLB 匯出成功');
    } catch (err) {
      console.error('[Export] GLB failed', err);
      this.alertService.error('GLB 匯出失敗，請稍後再試');
    } finally {
      restoreMaterials?.();
      this.isExportingGlb = false;
    }
  }

  private resolveExportBaseName(): string {
    const raw = this.fieldSettingsState?.projectName || this.sceneName || 'project';
    return String(raw).replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '_').trim() || 'project';
  }

  handleOpenAnalysis(type: string): void {
    const titleMap: Record<string, string> = {
      field: '整體場域範圍分析',
      bs: '基站效能分析',
      ue: '行動終端效能分析',
      stats: '統計資訊',
    };
    this.activeAnalysisTitle.set(titleMap[type] ?? '分析內容');
  }

  private resolveContextMenuTarget(): ContextMenuResolvedTarget {
    let owner =
      this.getActiveSelectedOwner?.() ??
      this.selectedOwner ??
      (this.selectedMesh
        ? this.resolveSceneObjectOwner(this.selectedMesh as any) ?? this.selectedMesh
        : null) ??
      this.ctxMenuTargetMesh ??
      null;

    if (!owner && this.selectedMesh) {
      owner = this.findContextOwnerViaParentWalk(this.selectedMesh as any, 5);
    }

    if (!owner) {
      return {
        rowId: null,
        kind: null,
        seq: null,
        displayId: '未選取物件',
        isBuildingObstacle: false,
        row: null,
      };
    }

    owner = this.applyContextMenuOwnerParentFallback(owner);

    if (!owner) {
      return {
        rowId: null,
        kind: null,
        seq: null,
        displayId: '未選取物件',
        isBuildingObstacle: false,
        row: null,
      };
    }

    const meta = (owner as any).metadata ?? {};
    const type = meta.type ?? null;
    const entry = this.findRegistryEntryByTarget(owner as any);
    const baseRowId = meta.fieldRowId ?? entry?.rowId ?? null;
    let rowId = baseRowId;
    let resolvedRow: any | null = null;
    let resolvedRowResult: { rowId: string | null; row: any | null; source: ObstacleRowResolveSource; isBuildingObstacle: boolean } = {
      rowId: null,
      row: null,
      source: 'none',
      isBuildingObstacle: false,
    };

    let kind: ContextMenuKind | null = null;

    const isBuildingCandidate =
      type === 'building' ||
      meta?.osmId != null ||
      meta?.tags?.building != null ||
      false;

    const rowCategory = meta?.category ?? null;
    const isObstacleRowId =
      rowCategory === 'obstacle' ||
      rowCategory === 'landscape' ||
      (typeof rowId === 'string' &&
        (isLegacyCategoryFieldRowId(rowId, 'obs') ||
          (isNameBasedFieldRowId(rowId) &&
            fieldRowIdHasObjectPrefix(rowId, [
              'tree',
              'box',
              'sphere',
              'cylinder',
              'obstacle',
              'landscape',
              'building',
            ])) ||
          rowId.startsWith('obstacle_') ||
          rowId.startsWith('landscape_')));

    if (type === 'obstacle' || type === 'landscape' || isBuildingCandidate || isObstacleRowId) {
      resolvedRowResult = this.resolveObstacleRowForOwner(owner as any);
      rowId = resolvedRowResult.rowId ?? rowId;
      resolvedRow = resolvedRowResult.row;
      kind = 'obstacle';
    }
    else if (type === 'antenna_placeable' || type === 'candidateBs' || rowCategory === 'candidateBs') {
      kind = 'candidateBs';
      const rows = this.fieldDomainStore.snapshot.candidateBs ?? [];
      const ownerUid = (owner as any)?.uniqueId;
      resolvedRow =
        (typeof rowId === 'string' ? rows.find((r: any) => r.id === rowId) ?? null : null) ??
        rows.find((r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid) ??
        null;
      if (resolvedRow?.id) rowId = resolvedRow.id;
    }
    else if (
      type === 'antenna' ||
      type === 'existingBs'
    ) {
      kind = 'existingBs';
      const existingBs = this.fieldDomainStore.snapshot.existingBs ?? [];
      const ownerUid = (owner as any)?.uniqueId;
      resolvedRow =
        (typeof rowId === 'string'
          ? existingBs.find((r: any) => r.id === rowId) ?? null
          : null) ??
        existingBs.find(
          (r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid
        ) ??
        null;
      if (resolvedRow?.id) {
        rowId = resolvedRow.id;
      }
    } else if (type === 'ris_placeable' || type === 'candidateRis' || rowCategory === 'candidateRis') {
      kind = 'candidateRis';
      const rows = this.fieldDomainStore.snapshot.candidateRis ?? [];
      const ownerUid = (owner as any)?.uniqueId;
      resolvedRow =
        (typeof rowId === 'string' ? rows.find((r: any) => r.id === rowId) ?? null : null) ??
        rows.find((r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid) ??
        null;
      if (resolvedRow?.id) rowId = resolvedRow.id;
    } else if (
      type === 'intelligentPanel' ||
      type === 'ris'
    ) {
      kind = 'ris';
      const panels = this.fieldDomainStore.snapshot.intelligentPanels ?? [];
      const ownerUid = (owner as any)?.uniqueId;
      resolvedRow =
        (typeof rowId === 'string'
          ? panels.find((r: any) => r.id === rowId) ?? null
          : null) ??
        panels.find(
          (r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid
        ) ??
        null;
      if (resolvedRow?.id) {
        rowId = resolvedRow.id;
      }
    } else if (type === 'terminal' || type === 'ue') kind = 'ue';
    else if (type === 'observeZone' || type === 'observe') kind = 'observe';
    else if (type === 'customZone' || type === 'zone') kind = 'zone';

    if (kind === null) {
      kind = this.inferContextMenuKindFallback(
        meta,
        rowId,
        entry,
        (owner as any)?.name ?? null,
        this.selectedMesh?.name ?? null
      );
    }

    if (
      kind === 'obstacle' &&
      resolvedRowResult.source === 'none' &&
      resolvedRow == null
    ) {
      resolvedRowResult = this.resolveObstacleRowForOwner(owner as any);
      rowId = resolvedRowResult.rowId ?? rowId;
      resolvedRow = resolvedRowResult.row;
    }

    if (kind === 'zone') {
      const zones = this.fieldDomainStore.snapshot.zones ?? [];
      const ownerUid = (owner as any)?.uniqueId;

      resolvedRow =
        (typeof rowId === 'string'
          ? zones.find((r: any) => r.id === rowId) ?? null
          : null) ??
        zones.find((r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid) ??
        null;

      if (resolvedRow?.id) {
        rowId = resolvedRow.id;
      }
    }

    if (kind === 'observe') {
      const observes = this.fieldDomainStore.snapshot.observes ?? [];
      const ownerUid = (owner as any)?.uniqueId;

      resolvedRow =
        (typeof rowId === 'string'
          ? observes.find((r: any) => r.id === rowId) ?? null
          : null) ??
        observes.find((r: any) => r.meshId === ownerUid || r.ownerMeshId === ownerUid) ??
        resolvedRow;

      if (resolvedRow?.id) {
        rowId = resolvedRow.id;
      }
    }

    const seq =
      typeof resolvedRow?.seq === 'number'
        ? resolvedRow.seq
        : typeof meta.seq === 'number'
          ? meta.seq
          : null;
    const subtitleText = this.friendlyContextDisplayId(kind, rowId, seq, entry?.itemId, resolvedRow);

    
    const result: ContextMenuResolvedTarget = {
      rowId,
      kind,
      seq,
      displayId: subtitleText,
      isBuildingObstacle: resolvedRowResult.isBuildingObstacle === true,
      row: resolvedRow,
    };
    const storeRow =
      result.row?.id != null
        ? this.fieldDomainStore?.snapshot?.obstacles?.find((r: any) => r.id === result.row?.id) ?? null
        : null;
                    return result;
  }

  /** 從 picked mesh 往上最多 depth 層，找第一個帶有 type/category/fieldRowId/itemId 的節點並 resolve 成場景 owner */
  private findContextOwnerViaParentWalk(
    start: AbstractMesh | TransformNode | null | undefined,
    maxDepth: number
  ): TransformNode | AbstractMesh | null {
    if (!start) return null;
    let cur: any = start;
    let d = 0;
    while (cur && d < maxDepth) {
      const m = cur.metadata ?? {};
      const hasHint =
        !!m.type ||
        !!m.category ||
        !!m.fieldRowId ||
        (m.itemId != null && String(m.itemId).trim() !== '');
      if (hasHint) {
        return (this.resolveSceneObjectOwner(cur as any) ?? cur) as any;
      }
      cur = cur.parent ?? null;
      d += 1;
    }
    return null;
  }

  /**
   * 若目前 owner 的 metadata 過於空泛（常見於只點到 child），用 selectedMesh 往上找有提示的祖先。
   */
  private applyContextMenuOwnerParentFallback(
    owner: TransformNode | AbstractMesh | null
  ): TransformNode | AbstractMesh | null {
    if (!owner) return null;
    const om = (owner as any).metadata ?? {};
    const complete =
      !!om.type ||
      !!om.category ||
      !!om.fieldRowId ||
      (om.itemId != null && String(om.itemId).trim() !== '');
    if (complete) return owner;
    if (!this.selectedMesh) return owner;
    const alt = this.findContextOwnerViaParentWalk(this.selectedMesh as any, 5);
    return alt ?? owner;
  }

  /**
   * 當 metadata.type 未命中主鏈時，用 category / itemId / fieldRowId 前綴 / registry entry / mesh 名稱推斷 context menu kind。
   */
  private inferContextMenuKindFallback(
    meta: any,
    rowId: string | null,
    entry: SceneObjectRegistryEntry | null | undefined,
    ownerName: string | null | undefined,
    selectedMeshName: string | null | undefined
  ): ContextMenuKind | null {
    const cat = meta?.category ?? null;
    if (cat === 'candidateBs') return 'candidateBs';
    if (cat === 'existingBs') return 'existingBs';
    if (cat === 'candidateRis') return 'candidateRis';
    if (cat === 'intelligentPanel') return 'ris';
    if (cat === 'ue') return 'ue';
    if (cat === 'observe') return 'observe';
    if (cat === 'zone' || cat === 'regionalDivision') return 'zone';
    if (cat === 'obstacle' || cat === 'landscape' || cat === 'building') return 'obstacle';

    const itemId = meta?.itemId != null ? String(meta.itemId) : '';
    if (itemId === 'antenna_placeable') return 'candidateBs';
    if (itemId === 'das_antenna') return 'existingBs';
    if (itemId === 'ris_placeable') return 'candidateRis';

    const ridRaw = typeof rowId === 'string' ? rowId : '';
    const rid = ridRaw.toLowerCase();
    if (
      rid.startsWith('bs_') ||
      rid.startsWith('cbs_') ||
      rid.startsWith('ant_') ||
      rid.startsWith('antenna_') ||
      rid.startsWith('candidate_bs_') ||
      (isNameBasedFieldRowId(rid) &&
        fieldRowIdHasObjectPrefix(rid, ['antenna', 'antenna_placeable']))
    ) {
      return 'existingBs';
    }
    if (
      rid.startsWith('ris_') ||
      rid.startsWith('cris_') ||
      rid.startsWith('candidate_ris_') ||
      (isNameBasedFieldRowId(rid) &&
        fieldRowIdHasObjectPrefix(rid, ['ris', 'ris_panel', 'ris_placeable']))
    ) {
      return 'ris';
    }
    if (
      rid.startsWith('ue_') ||
      rid.startsWith('terminal_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['phone', 'ue', 'terminal']))
    ) {
      return 'ue';
    }
    if (
      rid.startsWith('obs_') ||
      rid.startsWith('obstacle_') ||
      rid.startsWith('tree_') ||
      rid.startsWith('box_') ||
      rid.startsWith('sphere_') ||
      rid.startsWith('landscape_')
    ) return 'obstacle';
    if (
      rid.startsWith('obv_') ||
      rid.startsWith('observe_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['observe', 'observe_zone']))
    ) {
      return 'observe';
    }
    if (
      rid.startsWith('zone_') ||
      rid.startsWith('rdiv_') ||
      rid.startsWith('region_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['zone', 'custom_zone']))
    ) {
      return 'zone';
    }

    const ec = entry?.category as string | null | undefined;
    if (ec === 'candidateBs') return 'candidateBs';
    if (ec === 'existingBs') return 'existingBs';
    if (ec === 'candidateRis') return 'candidateRis';
    if (ec === 'intelligentPanel') return 'ris';
    if (ec === 'ue') return 'ue';
    if (ec === 'obstacle' || ec === 'landscape') return 'obstacle';
    if (ec === 'observe') return 'observe';
    if (ec === 'zone' || ec === 'regionalDivision') return 'zone';

    const fromOwner = this.inferContextMenuKindFromMeshName(ownerName);
    if (fromOwner) return fromOwner;
    return this.inferContextMenuKindFromMeshName(selectedMeshName);
  }

  /** 最後手段：由 mesh 名稱推斷 kind（皆轉小寫比對） */
  private inferContextMenuKindFromMeshName(name: string | null | undefined): ContextMenuKind | null {
    if (!name) return null;
    const n = name.toLowerCase();

    if (
      n.includes('ris_panel') ||
      n.includes('ris-') ||
      n.includes('ris_') ||
      n.includes('panel_ris') ||
      n.includes('intelligentpanel')
    ) {
      return 'ris';
    }
    if (
      n.includes('antenna_panel') ||
      n.includes('antenna-') ||
      n.includes('antenna_') ||
      n.includes('bs_panel') ||
      n.includes('bs-') ||
      n.includes('bs_') ||
      n.includes('gnb') ||
      n.includes('existingbs')
    ) {
      return 'existingBs';
    }
    if (n.includes('ue_panel') || n.includes('ue-') || n.includes('ue_') || n.includes('terminal')) {
      return 'ue';
    }
    if (
      n.includes('obstacle') ||
      n.includes('building') ||
      n.includes('landscape') ||
      n.startsWith('obj_')
    ) {
      return 'obstacle';
    }
    if (
      n.includes('observezone') ||
      n.startsWith('obv_') ||
      n.includes('observe_') ||
      (n.includes('observe') && !n.includes('observer'))
    ) {
      return 'observe';
    }
    if (
      n.startsWith('rdiv_') ||
      n.includes('region_') ||
      n.includes('customzone') ||
      n.startsWith('zone_')
    ) {
      return 'zone';
    }

    return null;
  }

  private resolveObstacleRowForOwner(
    owner: AbstractMesh | TransformNode | null | undefined
  ): { rowId: string | null; row: any | null; source: ObstacleRowResolveSource; isBuildingObstacle: boolean } {
    if (!owner) return { rowId: null, row: null, source: 'none', isBuildingObstacle: false };
    const meta = (owner as any)?.metadata ?? {};
    const ownerBuildingCandidate =
      meta?.type === 'building' ||
      meta?.osmId != null ||
      meta?.tags?.building != null;
    const withBuildingIdentity = (row: any) => {
      if (!row) return row;
      if (!ownerBuildingCandidate) return row;
      return {
        ...row,
        isBuildingObstacle: true,
        shape: row.shape ?? 'building',
      };
    };

    const rowIdFromMeta = meta?.fieldRowId ?? null;
    if (rowIdFromMeta) {
      const rowFromMeta = this.fieldDomainStore.snapshot.obstacles.find((r: any) => r.id === rowIdFromMeta) ?? null;
      if (rowFromMeta) {
        const finalRow = withBuildingIdentity(rowFromMeta);
        return { rowId: finalRow.id, row: finalRow, source: 'fieldRowId', isBuildingObstacle: finalRow.isBuildingObstacle === true || String(finalRow.shape ?? '').toLowerCase() === 'building' };
      }
    }

    const entry = this.findRegistryEntryByTarget(owner as any);
    if (entry?.rowId) {
      const rowFromRegistry = this.fieldDomainStore.snapshot.obstacles.find((r: any) => r.id === entry.rowId) ?? null;
      if (rowFromRegistry) {
        this.attachFieldRowMetadata(owner as any, rowFromRegistry.id);
        const finalRow = withBuildingIdentity(rowFromRegistry);
        return { rowId: finalRow.id, row: finalRow, source: 'registry', isBuildingObstacle: finalRow.isBuildingObstacle === true || String(finalRow.shape ?? '').toLowerCase() === 'building' };
      }
    }

    const ownerOsmId = String(meta?.osmId ?? '').trim();
    if (ownerOsmId) {
      const rowFromOsm = this.fieldDomainStore.snapshot.obstacles.find((r: any) => {
        const rowMeta = (r as any)?.metadata ?? {};
        return (
          String(r?.id ?? '') === ownerOsmId ||
          String((r as any)?.osmId ?? '') === ownerOsmId ||
          String(rowMeta?.osmId ?? '') === ownerOsmId
        );
      }) ?? null;
      if (rowFromOsm?.id) {
        this.attachFieldRowMetadata(owner as any, rowFromOsm.id);
        const finalRow = withBuildingIdentity(rowFromOsm);
        return { rowId: finalRow.id, row: finalRow, source: 'osmId', isBuildingObstacle: true };
      }
    }

    return { rowId: null, row: null, source: 'none', isBuildingObstacle: false };
  }

  private existingBsObjectName(itemId: unknown, row?: { protocol?: string } | null): string {
    const id = String(itemId ?? '');
    if (id === 'das_antenna') return 'das_antenna';
    const protocol = String(row?.protocol ?? '').toLowerCase();
    if (protocol.includes('wifi')) return 'das_antenna';
    return 'antenna';
  }

  /** 右鍵選單與刪除確認用的物件名稱：基站用 antenna_001，建物用 building_001。 */
  private friendlyContextDisplayId(
    kind: ContextMenuKind | null,
    rowId: string | null,
    seq: number | null,
    itemId: unknown,
    row: any
  ): string {
    const isBuilding =
      kind === 'obstacle' &&
      (row?.isBuildingObstacle === true ||
        String(row?.shape ?? '').toLowerCase() === 'building' ||
        (typeof rowId === 'string' && /^building_\d{3}$/.test(rowId)));
    if (isBuilding) {
      if (typeof rowId === 'string' && /^building_\d{3}$/.test(rowId)) return rowId;
      if (seq != null) return formatFieldObjectId('building', seq);
    }
    if (kind === 'existingBs') {
      const shape = this.existingBsObjectName(itemId, row);
      if (typeof rowId === 'string' && new RegExp(`^${shape}_\\d{3}$`).test(rowId)) return rowId;
      if (seq != null) return formatFieldObjectId(shape, seq);
    }
    if (typeof rowId === 'string' && rowId) return rowId;
    if (
      kind === 'obstacle' &&
      (row?.isBuildingObstacle === true || String(row?.shape ?? '').toLowerCase() === 'building')
    ) {
      return seq != null ? formatFieldObjectId('building', seq) : '建築物';
    }
    return this.buildContextMenuDisplayId(kind, rowId, seq);
  }

  private sceneObjectDisplayName(owner: any): string {
    const obstacleHit = this.resolveObstacleRowForOwner(owner);
    if (obstacleHit?.rowId) {
      const seq = typeof obstacleHit.row?.seq === 'number' ? obstacleHit.row.seq : null;
      const label = this.friendlyContextDisplayId(
        'obstacle',
        obstacleHit.rowId,
        seq,
        null,
        obstacleHit.row
      );
      if (label && label !== '未識別障礙物') return label;
    }

    const rowId =
      String(owner?.metadata?.fieldRowId ?? '').trim() ||
      this.getFieldRowIdFromSceneNode(owner) ||
      '';
    const entry = rowId
      ? this.getRegistryEntryByRowId(rowId)
      : this.findRegistryEntryByTarget(owner);
    const category = entry?.category ?? owner?.metadata?.category ?? null;
    let kind: ContextMenuKind | null = null;
    if (category === 'existingBs' || owner?.metadata?.type === 'antenna') kind = 'existingBs';
    else if (category === 'candidateBs' || owner?.metadata?.type === 'antenna_placeable') kind = 'candidateBs';
    else if (category === 'obstacle' || owner?.metadata?.type === 'building' || owner?.metadata?.type === 'obstacle') {
      kind = 'obstacle';
    } else if (category === 'candidateRis' || owner?.metadata?.type === 'ris_placeable') kind = 'candidateRis';
    else if (category === 'intelligentPanel' || owner?.metadata?.type === 'ris') kind = 'ris';
    else if (category === 'ue' || owner?.metadata?.type === 'terminal') kind = 'ue';
    else if (category === 'zone') kind = 'zone';
    else if (category === 'observe') kind = 'observe';

    const row = rowId ? this.findSnapshotRowAndCategoryByRowId(rowId)?.row : null;
    const seq = typeof row?.seq === 'number' ? row.seq : null;
    const label = this.friendlyContextDisplayId(kind, rowId || null, seq, entry?.itemId, row);
    if (label && label !== '未識別物件' && label !== '未識別障礙物') return label;
    return owner?.name ?? '未命名物件';
  }

  private buildContextMenuDisplayId(
    kind: ContextMenuKind | null,
    rowId: string | null,
    seq: number | null
  ): string {
    const n = seq ?? '—';
    switch (kind) {
      case 'obstacle': return rowId || '未識別障礙物';
      case 'existingBs': return `基站${n}`;
      case 'candidateBs': return `可放置基站位置 ${n}`;
      case 'ris': return `智慧反射面板${n}`;
      case 'candidateRis': return `可放置RIS位置 ${n}`;
      case 'ue': return `行動終端${n}`;
      case 'observe': return `觀測區域${n}`;
      case 'zone': return `自訂分區${n}`;
      default: return '未識別物件';
    }
  }

  get isPlaceableContextMenu(): boolean {
    const kind = this.resolveContextMenuTarget().kind;
    return kind === 'candidateBs' || kind === 'candidateRis';
  }

  getContextMenuItems(): ContextMenuItem[] {
    const resolved = this.resolveContextMenuTarget();
    if (!resolved.kind) {
      return [
        { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
        { id: 'delete', label: '刪除物件' },
        { id: 'duplicate', label: '複製物件' },
        { id: 'properties', label: '物件大小/位置設定' },
      ];
    }
    return this.contextMenuItemsByKind[resolved.kind] ?? [];
  }

  getContextMenuDisplayId(): string {
    if (this.isPropertiesMode && this.propertiesLockedDisplayId) {
      return this.propertiesLockedDisplayId;
    }
    const resolved = this.resolveContextMenuTarget();
    const inputSubtitle = resolved.displayId;
    const finalSubtitle = inputSubtitle;
        return finalSubtitle;
  }

  /** Field panel 已成功依 pending 開啟 RIS/UE modal 後呼叫，清除 pending 避免殘留重複開啟 */
  onFieldPanelSettingsActionConsumed(): void {
    this.pendingSettingsOpenAction = null;
  }

  onFieldCardSelect(payload: FieldCardSelectPayload): void {
    const { kind, rowId } = payload;

    if (
      this.selectedFieldCard &&
      this.selectedFieldCard.kind === kind &&
      this.selectedFieldCard.rowId === rowId
    ) {
      this.clearCurrentSelection();
      return;
    }

    const owner = this.findSceneOwnerByFieldRow(kind, rowId);
    if (!owner) {
      console.warn('[FieldCardSelect] owner not found', payload);
      return;
    }

    this.selectedFieldCard = payload;
    this.selectedContextRowId = rowId;
    if (!this.isPlaceableMarkerNode(owner)) {
      this.attachGizmoToOwner(owner);
    } else {
      this.detachGizmo();
    }
    this.applyPinnedHighlight(owner);
    this.recomputeActiveCardVM();
  }

  /** 場域面板幾何欄位變更：標記該 row 需套用至場景（避免載入/點選時誤重建建物） */
  onObstacleGeometryEdit(rowId: string): void {
    if (!rowId) return;
    this.extrudedObstacleGeometryDirtyIds.add(rowId);
  }

  clearCurrentSelection(): void {
    this.detachGizmo();
    this.selectedFieldCard = null;
    this.selectedOwner = null;
    this.selectedContextRowId = null;
    this.clearPinnedHighlight();
    this.recomputeActiveCardVM();
  }

  onObjectCardSelect(payload: any): void {
    const owner = this.findSceneOwnerByObjectCardPayload(payload);
    if (!owner) {
      console.warn('[ObjectCardSelect] owner not found', payload);
      return;
    }
    const isSame = this.pinnedOwnerUniqueId != null && owner.uniqueId === this.pinnedOwnerUniqueId;
    if (isSame) {
      this.clearPinnedHighlight();
      return;
    }
    this.applyPinnedHighlight(owner);
    this.updateHighlight();
  }

  private findSceneOwnerByApiBsId(
    apiId: number,
    sourceType: 'default' | 'candidate'
  ): TransformNode | AbstractMesh | null {
    const input =
      this.completeCalcResult?.input ??
      this.lastCompleteCalcResult?.input ??
      null;
    if (!input) return null;

    const isCandidate = sourceType === 'candidate';
    const list = isCandidate
      ? [
          ...this.candidatePoolRows(input?.bsList?.candidateBs),
          ...this.candidatePoolRows(input?.apList?.candidateAp),
        ]
      : [
          ...(Array.isArray(input?.bsList?.defaultBs) ? input.bsList.defaultBs : []),
          ...(Array.isArray(input?.apList?.defaultAp) ? input.apList.defaultAp : []),
        ];

    const hit = list.find((r: any) => Number(r?.id ?? r?.ID) === Number(apiId));
    const rawPos = hit?.position ?? (isCandidate ? hit : null);
    if (!rawPos) return null;

    const pos = this.historyPositionToFloorRow(rawPos);
    const storeKey = isCandidate ? 'candidateBs' : 'existingBs';
    const snap = this.fieldDomainStore.snapshot[storeKey] ?? [];
    const tol = 0.6;
    const row = snap.find(
      (r: any) =>
        Math.abs((Number(r?.x) || 0) - pos.x) < tol &&
        Math.abs((Number(r?.y) || 0) - pos.y) < tol
    );
    if (!row) return null;

    const target = this.getSceneTargetByFieldRow(row);
    if (!target) return null;
    return this.resolveSceneObjectOwner(target as any) ?? target;
  }

  private risInputList(sourceType: 'default' | 'candidate'): any[] {
    const input =
      this.completeCalcResult?.input ??
      this.lastCompleteCalcResult?.input ??
      null;
    const list = sourceType === 'candidate'
      ? input?.risList?.candidateRis
      : input?.risList?.defaultRis;
    return Array.isArray(list) ? list : [];
  }

  /** 同型號 RIS 的 id 會重複，用位置對回場景上的那一面。 */
  private findSceneOwnerByRisPosition(
    rawPosition: any,
    sourceType: 'default' | 'candidate'
  ): TransformNode | AbstractMesh | null {
    if (rawPosition == null) return null;
    const pos = this.historyPositionToFloorRow(rawPosition);
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null;

    const storeKey = sourceType === 'candidate' ? 'candidateRis' : 'intelligentPanels';
    const snap = (this.fieldDomainStore.snapshot as any)[storeKey] ?? [];
    const tol = 1.5;
    const row = snap.find(
      (r: any) =>
        Math.abs((Number(r?.x) || 0) - pos.x) < tol &&
        Math.abs((Number(r?.y) || 0) - pos.y) < tol
    );
    if (row) {
      const target = this.getSceneTargetByFieldRow(row);
      if (target) return this.resolveSceneObjectOwner(target as any) ?? target;
    }

    return this.findSceneOwnerNearWorld(pos.world, ['ris', 'ris_placeable']);
  }

  private findSceneOwnerNearWorld(
    world: Vector3,
    types: string[]
  ): TransformNode | AbstractMesh | null {
    if (!this.scene || !world) return null;
    const wanted = new Set(types);
    let best: TransformNode | AbstractMesh | null = null;
    let bestDist = 2.5;
    const nodes: Array<TransformNode | AbstractMesh> = [
      ...this.scene.transformNodes,
      ...this.scene.meshes,
    ];
    for (const node of nodes) {
      const meta = (node as any).metadata ?? {};
      if (!wanted.has(meta.type) || meta.isSceneObjectOwner !== true) continue;
      const p = node.getAbsolutePosition?.();
      if (!p) continue;
      const dist = Math.hypot(p.x - world.x, p.z - world.z);
      if (dist < bestDist) {
        bestDist = dist;
        best = node;
      }
    }
    return best ? (this.resolveSceneObjectOwner(best as any) ?? best) : null;
  }

  private findSceneOwnerByApiRisId(
    apiId: number,
    sourceType: 'default' | 'candidate'
  ): TransformNode | AbstractMesh | null {
    const input =
      this.completeCalcResult?.input ??
      this.lastCompleteCalcResult?.input ??
      null;
    if (!input) return null;

    const isCandidate = sourceType === 'candidate';
    const list = isCandidate
      ? (Array.isArray(input?.risList?.candidateRis) ? input.risList.candidateRis : [])
      : (Array.isArray(input?.risList?.defaultRis) ? input.risList.defaultRis : []);

    const hit = list.find(
      (r: any) =>
        Number(r?.risId ?? r?.risID ?? r?.modelId ?? r?.id ?? r?.ID) === Number(apiId)
    );
    const rawPos = hit?.position ?? (isCandidate ? hit : null);
    if (!rawPos) return null;

    const pos = this.historyPositionToFloorRow(rawPos);
    const storeKey = isCandidate ? 'candidateRis' : 'intelligentPanels';
    const snap = this.fieldDomainStore.snapshot[storeKey] ?? [];
    const tol = 0.6;
    const row = snap.find(
      (r: any) =>
        Math.abs((Number(r?.x) || 0) - pos.x) < tol &&
        Math.abs((Number(r?.y) || 0) - pos.y) < tol
    );
    if (!row) return null;

    const target = this.getSceneTargetByFieldRow(row);
    if (!target) return null;
    return this.resolveSceneObjectOwner(target as any) ?? target;
  }

  private findSceneOwnerByObjectCardPayload(payload: any): any | null {
    // object card kind -> field panel kind
    const fieldKind =
      payload.objectKind === 'bs'
        ? (payload.sourceType === 'candidate' ? 'candidateBs' : 'existingBs')
        : payload.objectKind === 'ris'
          ? (payload.sourceType === 'candidate' ? 'candidateRis' : 'intelligentPanel')
          : null;

    // A. rowId 優先：直接複用既有 field card 血統
    if (payload.rowId && fieldKind) {
      const owner = this.findSceneOwnerByFieldRow(fieldKind as any, payload.rowId);
      if (owner) return owner;
    }

    // B. backendId fallback（保留）
    if (payload.objectKind === 'bs') {
      const allBs = [
        ...(this.fieldDomainStore.snapshot.existingBs || []),
        ...(this.fieldDomainStore.snapshot.candidateBs || []),
      ];

      const row = allBs.find((r: any) => r.id === payload.backendId);

      if (row) {
        const target = this.getSceneTargetByFieldRow(row);
        if (target) return this.resolveSceneObjectOwner(target as any) ?? target;
      }
    }

    if (payload.objectKind === 'ris') {
      const allRis = [
        ...(this.fieldDomainStore.snapshot.intelligentPanels || []),
        ...(this.fieldDomainStore.snapshot.candidateRis || []),
      ];

      const row = allRis.find((r: any) => r.id === payload.backendId);

      if (row) {
        const target = this.getSceneTargetByFieldRow(row);
        if (target) return this.resolveSceneObjectOwner(target as any) ?? target;
      }
    }

    if (payload.objectKind === 'bs' && payload.backendId != null) {
      const byApi = this.findSceneOwnerByApiBsId(
        Number(payload.backendId),
        payload.sourceType === 'candidate' ? 'candidate' : 'default'
      );
      if (byApi) return byApi;
    }

    if (payload.objectKind === 'ris') {
      const sourceType = payload.sourceType === 'candidate' ? 'candidate' : 'default';
      const byPos = this.findSceneOwnerByRisPosition(payload.rawPosition, sourceType);
      if (byPos) return byPos;

      if (payload.rowIndex != null) {
        const list = this.risInputList(sourceType);
        const entry = list[Number(payload.rowIndex)];
        const byIndex = this.findSceneOwnerByRisPosition(entry?.position ?? entry, sourceType);
        if (byIndex) return byIndex;
      }

      if (payload.backendId != null) {
        const byApi = this.findSceneOwnerByApiRisId(Number(payload.backendId), sourceType);
        if (byApi) return byApi;
      }
    }

    return null;
  }

  onSectionCollapsed(sectionId: string): void {
    if (!this.selectedFieldCard) return;

    if (this.selectedFieldCard.sectionId === sectionId) {
      this.clearCurrentSelection();
    }
  }

  openExistingBsSettings(row: ExistingBsFieldRow): void {
    this.existingBsSettingsTarget = row;
    this.existingBsSettingsOpen = true;
  }

  closeExistingBsSettings(): void {
    this.existingBsSettingsOpen = false;
    this.existingBsSettingsTarget = null;
  }

  onConfirmExistingBsSettings(payload: any): void {
    const beforeRow =
      this.fieldDomainStore.snapshot.existingBs.find((item) => item.id === payload.rowId) ?? null;

    this.fieldDomainStore.updateExistingBs(
      payload.rowId,
      buildExistingBsSettingsPatch(payload, beforeRow)
    );

    this.closeExistingBsSettings();
  }

  openZonePathLoss(rowId?: string): void {
    const zones = this.fieldDomainStore.snapshot.zones ?? [];
    const defaultModelId = this.resolveDefaultPathLossModelId();
    this.zonePathLossDefaultModelId = defaultModelId;

    // Determine effective rowId: prefer explicit param, then selectedContextRowId
    const effectiveRowId = rowId ?? this.selectedContextRowId ?? null;

    const selectedRow = effectiveRowId
      ? zones.find((row) => row.id === effectiveRowId) ?? null
      : null;

    // If a specific zone was targeted but not found in store yet, use all zones as fallback
    this.zonePathLossRows = selectedRow ? [selectedRow] : [...zones];

    // Last resort: try resolveContextMenuTarget (right-click path)
    if (this.zonePathLossRows.length === 0) {
      const resolved = this.resolveContextMenuTarget();
      if (resolved.kind === 'zone' && resolved.row) {
        this.zonePathLossRows = [resolved.row as any];
      }
    }

    this.zonePathLossOpen = true;

    if (this.zonePathLossRows.length === 0) {
      console.warn('[ZonePathLoss] no zone rows available for modal', { effectiveRowId, zonesCount: zones.length });
    }
  }

  private resolveDefaultPathLossModelId(): number | null {
    const network = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    const model = normalizeDefaultPathLossModel(
      this.fieldSettingsState.defaultPathLossModel,
      network
    );
    const primary = primaryPathLossModelId(model);
    return Number.isFinite(primary) && primary > 0 ? primary : 1;
  }

  closeZonePathLoss(): void {
    this.zonePathLossOpen = false;
  }

  onConfirmZonePathLoss(payload: any[]): void {
    
    (payload || []).forEach((p) => {
      this.fieldDomainStore.updateZone(p.rowId, {
        pathLossModelId: p.pathLossModelId,
      } as any);
      const zone = this.fieldDomainStore.snapshot.zones.find((row) => row.id === p.rowId);
      const meshId = zone?.meshId ?? zone?.ownerMeshId;
      const regionalDivision = this.fieldDomainStore.snapshot.regionalDivisions.find((row) =>
        row.sceneObjectId != null && String(row.sceneObjectId) === String(meshId)
      );
      if (regionalDivision) {
        this.fieldDomainStore.updateRegionalDivision(regionalDivision.id, {
          pathLossModelId: p.pathLossModelId,
        });
      }
    });

    this.closeZonePathLoss();
  }

  openObjectSettings(row: any): void {
    const sceneTarget = this.getSceneTargetByFieldRow(row);
    const owner = this.resolveSceneObjectOwner(sceneTarget as any) ?? sceneTarget;
    const bounds = this.getWorldBoundsInfo(sceneTarget as any);
    const meshHeight = bounds?.sizeY;
    const targetMeta = (sceneTarget as any)?.metadata ?? {};
    const ownerMeta = (owner as any)?.metadata ?? {};
    const rowMeta = (row as any)?.metadata ?? {};
    const baseHeightM = Number(
      rowMeta?.baseHeightM ??
      ownerMeta?.baseHeightM ??
      targetMeta?.baseHeightM
    );
    const rowIsBuildingCandidate = this.isBuildingObstacle(row, sceneTarget, owner);

    
    this.objectSettingsTarget = {
      ...row,
      ...resolveObstacleMaterialFields({
        materialId: row.materialId,
        material: row.materialName ?? row.material,
        materialName: row.materialName ?? row.material,
        materialDecay: (row as any).materialDecay,
      }),
      metadata: {
        ...ownerMeta,
        ...targetMeta,
        ...rowMeta,
      },
      baseHeightM: Number.isFinite(baseHeightM) ? baseHeightM : null,
      meshHeight: Number.isFinite(meshHeight) ? meshHeight : null,
      isBuildingObstacle: rowIsBuildingCandidate,
    };
    this.objectSettingsOpen = true;
  }

  closeObjectSettings(): void {
    this.objectSettingsOpen = false;
    this.objectSettingsTarget = null;
  }

  onConfirmObjectSettings(payload: any): void {
    this.applyObjectSettingsPatch(payload, true);
  }

  onLiveObjectSettingsChange(payload: any): void {
    this.applyObjectSettingsPatch(payload, false);
  }

  private applyObjectSettingsPatch(payload: any, closeModal: boolean): void {
    
    const target = this.objectSettingsTarget;
    if (!target) {
      if (closeModal) this.closeObjectSettings();
      return;
    }

    const materialFields = resolveObstacleMaterialFields({
      materialId: payload.materialId,
      material: payload.materialName || target.material,
      materialName: payload.materialName || target.material,
      materialDecay: payload.materialDecay,
    });
    const patch = {
      startHeight: payload.startHeight,
      height: payload.height,
      width: payload.width,
      length: payload.length,
      angle: payload.angle,
      shape: payload.shape || target.shape,
      color: this.normalizeObstacleColorHex(payload.color || target.color),
      position: {
        x: target.x,
        y: target.y,
        z: payload.startHeight,
      },
      material: materialFields.material,
      materialId: materialFields.materialId,
      materialName: materialFields.materialName,
      materialDecay: payload.materialDecay ?? materialFields.materialDecay,
    } as any;

    let updated = false;

    if (target.category === 'landscape') {
      if ((this.fieldDomainStore as any).updateLandscape) {
        (this.fieldDomainStore as any).updateLandscape(payload.rowId, patch);
        updated = true;
      }
    } else if ((this.fieldDomainStore as any).updatePrimitive) {
      (this.fieldDomainStore as any).updatePrimitive(payload.rowId, patch);
      updated = true;
    }

    if (!updated) {
      this.fieldDomainStore.updateObstacle(payload.rowId, patch);
    }

    this.objectSettingsTarget = {
      ...target,
      ...patch,
    };

    const sceneNode =
      this.getSceneTargetByFieldRow(target) ??
      this.findSceneNodeByFieldRowId(payload.rowId);
    if (sceneNode) {
      this.applyObstacleColorToScene(sceneNode, patch.color);
    }

    if (closeModal) {
            this.closeObjectSettings();
    }
  }

  private isBuildingObstacle(
    row: any,
    sceneTarget?: AbstractMesh | TransformNode | null,
    ownerTarget?: AbstractMesh | TransformNode | null
  ): boolean {
    const rowMeta = (row as any)?.metadata ?? {};
    const sceneMeta = (sceneTarget as any)?.metadata ?? {};
    const ownerMeta = (ownerTarget as any)?.metadata ?? {};
    return (
      row?.isBuildingObstacle === true ||
      String(row?.shape ?? '').toLowerCase() === 'building' ||
      rowMeta?.osmId != null ||
      rowMeta?.tags?.building != null ||
      sceneMeta?.osmId != null ||
      sceneMeta?.tags?.building != null ||
      ownerMeta?.osmId != null ||
      ownerMeta?.tags?.building != null
    );
  }

  openAntennaSettings(row: ExistingBsFieldRow | CandidateBsFieldRow, antennaNo = 1): void {
    const no = Number.isFinite(antennaNo) && antennaNo > 0 ? Math.floor(antennaNo) : 1;
    this.antennaSettingsAntennaNo = no;
    const draft = this.bsAntennaUiState.get(row.id)?.drafts[no];
    this.antennaSettingsTarget = draft
      ? ({
          ...row,
          antennaInstallation: draft.installation,
          antennaGain: draft.gain,
          antennaAngleMode: draft.angleMode,
        } as unknown as ExistingBsFieldRow)
      : (row as ExistingBsFieldRow);
    this.antennaSettingsVariant = this.fieldDomainStore.snapshot.candidateBs.some((item) => item.id === row.id)
      ? 'placeable'
      : 'full';
    this.antennaSettingsOpen = true;
  }

  closeAntennaSettings(): void {
    this.antennaSettingsOpen = false;
    this.antennaSettingsTarget = null;
  }

  onConfirmAntennaSettings(payload: any): void {
    const installationMap: Record<string, string> = {
      custom: 'Customized',
      ceiling: 'Ceiling',
      wall: 'Hanging',
    };
    const installation = installationMap[payload.installation] ?? 'Customized';
    const candidate = this.fieldDomainStore.snapshot.candidateBs.find((item) => item.id === payload.rowId) ?? null;
    if (candidate) {
      this.fieldDomainStore.updateCandidateBs(payload.rowId, { installation });
      this.closeAntennaSettings();
      return;
    }

    const state = this.bsAntennaUiState.get(payload.rowId) ?? { nextNo: 1, drafts: {} };
    state.drafts[this.antennaSettingsAntennaNo] = {
      installation: payload.installation === 'ceiling' || payload.installation === 'wall' ? payload.installation : 'custom',
      angleMode: payload.angleMode === 'custom' ? 'custom' : 'system',
      gain: Number(payload.gain) || 0,
    };
    if (this.antennaSettingsAntennaNo > state.nextNo) state.nextNo = this.antennaSettingsAntennaNo;
    this.bsAntennaUiState.set(payload.rowId, state);
    this.closeAntennaSettings();
  }

  risSettingsOpen = false;
  risSettingsTarget: IntelligentPanelFieldRow | CandidateRisFieldRow | null = null;
  risSettingsVariant: 'full' | 'placeable' = 'full';

  openRisSettings(row: IntelligentPanelFieldRow | CandidateRisFieldRow): void {
    this.risSettingsTarget = row;
    this.risSettingsVariant = this.fieldDomainStore.snapshot.candidateRis.some((item) => item.id === row.id)
      ? 'placeable'
      : 'full';
    this.risSettingsOpen = true;
  }

  closeRisSettings(): void {
    this.risSettingsOpen = false;
    this.risSettingsTarget = null;
  }

  onConfirmRisSettings(payload: any): void {
    const installationMap: Record<string, string> = {
      custom: 'Customized',
      ceiling: 'Ceiling',
      wall: 'Hanging',
    };
    const risID = payload?.risId == null ? null : Number(payload.risId);
    const profileID = payload?.profileId == null ? null : Number(payload.profileId);
    const candidate = this.fieldDomainStore.snapshot.candidateRis.find((item) => item.id === payload.rowId) ?? null;
    if (candidate) {
      this.fieldDomainStore.updateCandidateRis(payload.rowId, {
        risID,
        risId: risID,
        profileID,
        profileId: profileID,
        installation: installationMap[payload.installation] ?? candidate.installation ?? 'Hanging',
      });
      this.closeRisSettings();
      return;
    }

    const insHorizontal = Number(payload?.installHorizontalAngle ?? 0);
    const insVertical = Number(payload?.installVerticalAngle ?? 0);

    this.fieldDomainStore.updateIntelligentPanel(payload.rowId, {
      risID,
      risId: risID,
      profileID,
      profileId: profileID,
      insHorizontal,
      installHorizontalAngle: insHorizontal,
      insVertical,
      installVerticalAngle: insVertical,
    } as any);
    const updatedRow = this.fieldDomainStore.snapshot?.intelligentPanels?.find((r: any) => r.id === payload.rowId) as any;
        
    this.closeRisSettings();
  }

  // ===== [RIGHT_CLICK_MENU:ACTIONS] =====
  // Purpose: Handle context menu actions
  // ======================================
  onMenuAction(action: string): void {
    if (!this.guardEditWrite('onMenuAction')) return;
    this.isMenuVisible = false; // Close menu after action
    
    if (!this.selectedMesh && action !== 'delete' && action !== 'duplicate') {
      console.warn('[RightClickMenu] No mesh selected');
      return;
    }

    
    switch (action) {
      case 'enterScaleEdit': {
        if (this.stage !== 'edit') break;
        
        const target =
          (this.ctxMenuTargetMesh
            ? this.resolveSceneObjectOwner(this.ctxMenuTargetMesh as any) ??
              this.ctxMenuTargetMesh
            : null) ?? this.getActiveSelectedOwner();
        
        if (!target) {
          console.warn('[CTX][GIZMO] abort: missing ctxMenuTargetMesh');
          return;
        }

                this.enterGizmoMode(target as AbstractMesh);
        break;
      }
      case 'delete':
        {
          const activeTarget =
            this.getActiveSelectedOwner() ??
            this.selectedOwner ??
            this.ctxMenuTargetMesh ??
            this.selectedMesh;

          if (!activeTarget) {
            console.warn('[Delete] abort: no active target');
            break;
          }

          const owner =
            this.resolveSceneObjectOwner(activeTarget as any) ??
            (activeTarget as any);
          const ownerName = this.sceneObjectDisplayName(owner);

          this.alertService.question(`確定要刪除「${ownerName}」嗎？`).subscribe(async ok => {
            if (ok) {
              this.deleteSceneObjectByOwner(owner as any);
            }
          });
          break;
        }
      
      case 'duplicate': {
        const activeTarget =
          this.getActiveSelectedOwner() ??
          this.selectedOwner ??
          this.ctxMenuTargetMesh ??
          this.selectedMesh;
        if (!activeTarget) {
          console.warn('[Duplicate] no target');
          break;
        }
        const dupOwner =
          this.resolveSceneObjectOwner(activeTarget as any) ?? (activeTarget as any);
        this.duplicateSceneObjectByOwner(dupOwner);
        break;
      }

      case 'bsParams': {
        const resolved = this.resolveContextMenuTarget();
        const rowId = resolved.rowId;
        const row = rowId
          ? (this.fieldDomainStore.snapshot.existingBs.find((r) => r.id === rowId) ??
             (this.fieldDomainStore.snapshot.candidateBs as any[])?.find((r: any) => r.id === rowId) ??
             null)
          : null;

                
        if (!row) {
          console.warn('[bsParams] row not found');
          return;
        }

        this.openExistingBsSettings(row);

        return;
      }

      case 'antennaParams': {
        const resolved = this.resolveContextMenuTarget();
        const rowId = resolved.rowId;
        const row = rowId
          ? (this.fieldDomainStore.snapshot.existingBs.find((r) => r.id === rowId) ??
             (this.fieldDomainStore.snapshot.candidateBs as any[])?.find((r: any) => r.id === rowId) ??
             null)
          : null;

                
        if (!row) {
          console.warn('[antennaParams] row not found');
          return;
        }

        this.openAntennaSettings(row, 1);

        return;
      }

      case 'addAntenna': {
        const resolved = this.resolveContextMenuTarget();
        const rowId = resolved.rowId;
        const row = rowId
          ? this.fieldDomainStore.snapshot.existingBs.find((item) => item.id === rowId) ?? null
          : null;
        if (!row) {
          console.warn('[addAntenna] row not found');
          return;
        }
        const state = this.bsAntennaUiState.get(row.id) ?? { nextNo: 1, drafts: {} };
        const antennaNo = state.nextNo + 1;
        state.nextNo = antennaNo;
        this.bsAntennaUiState.set(row.id, state);
        this.openAntennaSettings(row, antennaNo);
        return;
      }

      case 'risParams': {
        const resolved = this.resolveContextMenuTarget();
        const rowId = resolved.rowId;
        const row = rowId
          ? (this.fieldDomainStore.snapshot.intelligentPanels.find((r) => r.id === rowId) ??
             (this.fieldDomainStore.snapshot.candidateRis as any[])?.find((r: any) => r.id === rowId) ??
             null)
          : null;

                
        if (!row) {
          console.warn('[risParams] row not found');
          return;
        }

                this.openRisSettings(row);
        return;
      }

      case 'rxPower': {
        const resolved = this.resolveContextMenuTarget();
        this.rightPanelType = 'field';
        this.selectedContextRowId = resolved.rowId;
        this.pendingSettingsOpenAction = 'ue';
                return;
      }

      case 'zonePathLossModel': {
        const resolved = this.resolveContextMenuTarget();
        this.selectedContextRowId = resolved.rowId;
        this.openZonePathLoss(resolved.rowId ?? undefined);
        return;
      }

      case 'material': {
        const resolved = this.resolveContextMenuTarget?.();

        const row = resolved?.row ?? (
          resolved?.rowId != null
            ? this.fieldDomainStore.snapshot.obstacles.find((r: any) => r.id === resolved.rowId) ?? null
            : null
        );

        if (!row) {
          console.warn('[ObjectSettings] row not found', resolved);
          return;
        }

        const rowForModal =
          resolved?.isBuildingObstacle === true
            ? {
                ...row,
                isBuildingObstacle: true,
                shape: row.shape ?? 'building',
              }
            : row;

                
        this.openObjectSettings(rowForModal);
        return;
      }
      
      case 'properties':
        // 進入參數調整前先鎖定物件，之後點空白或旋轉視角都不能改目標
        this.capturePropertiesLock();
        // ✅ [FIX] Enter properties editing mode instead of showing alert
        this.isPropertiesMode = true;
        this.isMenuVisible = true; // Explicitly keep menu visible
        this.isCurrentlyRightClick = true; // Lock state to prevent accidental closure
        
        // ✅ [POSITION] Move menu to screen center when entering properties mode（並夾在螢幕／側欄內）
        this.menuPosition = this.clampMenuPosition(
          this.menuPosition.x,
          window.innerHeight / 2 - 150
        );
        this.scheduleMenuPositionReclamp();
                
        if (this.propertiesLockedRowId && this.propertiesLockedMesh) {
          const lockedObstacle = this.fieldDomainStore.snapshot.obstacles.find(
            (row) => row.id === this.propertiesLockedRowId
          );
          if (lockedObstacle) {
            this.backfillObstacleDisplayedDimensions(
              lockedObstacle,
              this.getTransformTargetMesh(this.propertiesLockedMesh)
            );
          }
        }

        // ✅ [SNAPSHOT] Capture initial transform state for cancel operation (owner for GLB proxies)
        if (this.propertiesLockedMesh) {
          const transformMesh = this.getTransformTargetMesh(this.propertiesLockedMesh);
          this.initialTransform = {
            position: transformMesh.position.clone(),
            rotation: transformMesh.rotation.clone(),
            scaling: transformMesh.scaling.clone(),
          };
                  }
        
        // Ensure Gizmo is not attached during properties view
        if (this.gizmoManager?.attachedMesh) {
                    this.gizmoManager.attachToMesh(null);
          this.phase2AttachGizmo(null);
        }
        
                        
        // ✅ [CRITICAL FIX] Return early to keep menu visible and persistent
        // Do NOT call closeContextMenu() when entering properties mode
        return;
    }
    
    // ✅ [FIX] Clear state after action (only for delete/duplicate)
    this.closeContextMenu();
  }

  // ===== [TEMPLATE_HELPER:NUMBER_CONVERSION] =====
  // Purpose: Safe number conversion for Angular templates
  // ==========================================
  toNum(val: any): number {
    return parseFloat(val) || 0;
  }

  // ===== [RIGHT_CLICK_MENU:DRAGGING] =====
  // Purpose: Allow floating menu to be dragged by header
  // ==========================================
  private browserContextMenuListener: ((event: MouseEvent) => void) | null = null;

  /** 場景與自訂選單上的右鍵不讓 Chrome 再跳出系統選單。輸入框仍保留。 */
  private installBrowserContextMenuBlock(): void {
    if (this.browserContextMenuListener) return;
    this.browserContextMenuListener = (event: MouseEvent) => {
      if (this.shouldBlockBrowserContextMenu(event)) {
        event.preventDefault();
      }
    };
    window.addEventListener('contextmenu', this.browserContextMenuListener, true);
  }

  private removeBrowserContextMenuBlock(): void {
    if (!this.browserContextMenuListener) return;
    window.removeEventListener('contextmenu', this.browserContextMenuListener, true);
    this.browserContextMenuListener = null;
  }

  private shouldBlockBrowserContextMenu(event: MouseEvent): boolean {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      return false;
    }
    const host = this.babylonHostRef?.nativeElement;
    const canvas = this.renderCanvas?.nativeElement;
    const menu = this.floatingMenuRef?.nativeElement;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (path.some((node) => node === host || node === canvas || node === menu)) return true;
    if (host?.contains(target) || menu?.contains(target)) return true;
    if (target.closest('.scene-container, .babylon-mount, .floating-menu')) return true;
    return this.stage === 'edit' && this.isMenuVisible;
  }

  onMenuHeaderMouseDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.isDraggingMenu = true;
    this.menuDragOffset = {
      x: event.clientX - this.menuPosition.x,
      y: event.clientY - this.menuPosition.y,
    };
    document.addEventListener('mousemove', this.menuMouseMoveListener);
    document.addEventListener('mouseup', this.menuMouseUpListener);
  }

  private getUiOverlayHorizontalInsets(): { left: number; right: number } {
    const pad = 12;
    let leftInset = pad;
    let rightInset = window.innerWidth - pad;

    const markLeft = (el: Element | null) => {
      if (!el) return;
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        leftInset = Math.max(leftInset, r.right + pad);
      }
    };
    const markRight = (el: Element | null) => {
      if (!el) return;
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        rightInset = Math.min(rightInset, r.left - pad);
      }
    };

    markLeft(document.querySelector('app-left-sidebar'));
    markLeft(document.querySelector('.left-panel'));
    markRight(document.querySelector('app-right-sidebar'));
    markRight(document.querySelector('.right-panel'));
    markRight(document.querySelector('.rs-result-panel'));
    markRight(document.querySelector('.rs-result-shell .rs-result-panel'));

    if (rightInset < leftInset + 80) {
      // 面板幾乎佔滿時仍保留最小可用寬度
      rightInset = Math.max(leftInset + 80, window.innerWidth - pad);
    }
    return { left: leftInset, right: rightInset };
  }

  private getScenePointerClientPosition(offsetX = 10, offsetY = 0): { x: number; y: number } {
    const host = this.babylonHostRef?.nativeElement;
    const rect = host?.getBoundingClientRect();
    if (!this.scene || !rect) {
      return { x: Math.max(0, offsetX), y: Math.max(0, offsetY) };
    }
    return {
      x: rect.left + this.scene.pointerX + offsetX,
      y: rect.top + this.scene.pointerY + offsetY,
    };
  }

  private clampMenuPosition(x: number, y: number): { x: number; y: number } {
    const el = this.floatingMenuRef?.nativeElement;
    const menuW = Math.max(
      el?.offsetWidth || 0,
      this.isPropertiesMode ? 420 : 220
    );
    const menuH = Math.max(
      el?.offsetHeight || 0,
      this.isPropertiesMode ? 680 : 260
    );
    const pad = 12;
    const insets = this.getUiOverlayHorizontalInsets();
    const minX = insets.left;
    const maxX = Math.max(minX, insets.right - menuW);
    const maxY = Math.max(pad, window.innerHeight - menuH - pad);
    return {
      x: Math.min(Math.max(minX, x), maxX),
      y: Math.min(Math.max(pad, y), maxY),
    };
  }

  /** 選單顯示後依實際 DOM 尺寸再夾一次（含右側 bar 展開） */
  private scheduleMenuPositionReclamp(): void {
    const run = () => {
      if (!this.isMenuVisible) return;
      this.menuPosition = this.clampMenuPosition(this.menuPosition.x, this.menuPosition.y);
      this.cdr.detectChanges();
    };
    queueMicrotask(run);
    requestAnimationFrame(run);
  }

  private onMenuMouseMove(event: MouseEvent): void {
    if (!this.isDraggingMenu) return;
    event.preventDefault();
    this.menuPosition = this.clampMenuPosition(
      event.clientX - this.menuDragOffset.x,
      event.clientY - this.menuDragOffset.y
    );
  }

  private onMenuMouseUp(event: MouseEvent): void {
    if (!this.isDraggingMenu) return;
    event.preventDefault();
    this.isDraggingMenu = false;
    this.teardownMenuDragListeners();
  }

  private logCameraHeight(tag: string, camera: Camera | null | undefined): void {
    if (!camera) {
            return;
    }

    const cameraAny = camera as any;
    const positionY = typeof cameraAny?.position?.y === 'number' ? cameraAny.position.y : null;

    let targetY: number | null = null;
    try {
      const target = typeof cameraAny?.getTarget === 'function' ? cameraAny.getTarget() : null;
      targetY = typeof target?.y === 'number' ? target.y : null;
    } catch {
      targetY = null;
    }

      }

  onMenuHeaderClose(event: MouseEvent): void {
    event.stopPropagation();
    this.closeContextMenu();
  }

  private teardownMenuDragListeners(): void {
    document.removeEventListener('mousemove', this.menuMouseMoveListener);
    document.removeEventListener('mouseup', this.menuMouseUpListener);
  }

  private openContextMenuFromScenePointer(): void {
    if (!this.scene) return;
    if (!this.isEditMode()) return;

    
    // [CRITICAL] Clear any existing Gizmo IMMEDIATELY
    if (this.gizmoManager?.attachedMesh) {
      if (!this.guardEditWrite('pointer:right-click detach gizmo')) return;
            this.gizmoManager.attachToMesh(null);
      this.phase2AttachGizmo(null);
    }

    // Perform pick to show menu for clicked mesh
    const pickResult = this.scene.pick(this.scene.pointerX, this.scene.pointerY);

    // ✅ [DIAGNOSTICS] Log pick result
    
    if (pickResult.hit && pickResult.pickedMesh) {
      const meshType = (pickResult.pickedMesh as any)?.metadata?.type;
      if (meshType === 'ground' || meshType === 'floor' || pickResult.pickedMesh.name.toLowerCase().includes('ground')) {
                return;
      }

      const pickedMesh = pickResult.pickedMesh as AbstractMesh;
      const owner =
        this.resolveInteractionOwnerAtPointer() ??
        this.resolveOwnerMeshForInteraction(pickedMesh) ??
        this.resolveSceneObjectOwner(pickedMesh as any);

      this.setSelectedSceneObject(pickedMesh);
      // 右鍵選單／Gizmo 一律以 owner 為操作對象（WiFi/GLB 子 mesh 不會誤操作）
      if (owner instanceof AbstractMesh) {
        this.selectedMesh = owner;
        this.selectedOwner = owner;
      }
      this.ctxMenuTargetMesh = owner as any;
      this.ctxMenuTargetUniqueId = owner?.uniqueId ?? null;

            const pointerClient = this.getScenePointerClientPosition(10, 0);
      this.menuPosition = this.clampMenuPosition(pointerClient.x, pointerClient.y);
      this.isMenuVisible = true;
      this.isCurrentlyRightClick = true;
      this.scheduleMenuPositionReclamp();

          } else {
            this.ctxMenuTargetMesh = null;
      this.ctxMenuTargetUniqueId = null;
    }
  }

  // ===== [RIGHT_CLICK_MENU:STATE_CLEANUP] =====
  // Purpose: Close menu and sync Gizmo state
  // ==========================================
  closeContextMenu(): void {
    this.isMenuVisible = false;
    this.isPropertiesMode = false;
    this.clearPropertiesLock();
    this.isCurrentlyRightClick = false; // ✅ [FIX] Reset right-click lock
    this.selectedMesh = null;
    this.selectedOwner = null;
    this.isDraggingMenu = false;
    this.initialTransform = null; // Clear snapshot
    this.teardownMenuDragListeners();
      }

  // ===== [Selection][OwnerOnly] helpers =====
  private setSelectedSceneObject(
    picked: AbstractMesh | null | undefined
  ): void {
    if (this.isPropertiesMode) return;
    const pickedMesh = picked ?? null;
    const owner = this.resolveSceneObjectOwner(pickedMesh as any);
    const effectiveMesh =
      owner instanceof AbstractMesh && owner !== pickedMesh ? owner : pickedMesh;

    this.selectedMesh = effectiveMesh;
    this.selectedOwner = owner;

      }

  private getActiveSelectedOwner(): TransformNode | AbstractMesh | null {
    if (this.selectedOwner) return this.selectedOwner;
    if (this.phase2EditingOwner) return this.phase2EditingOwner;
    if (this.phase2SelectedOwner) return this.phase2SelectedOwner;
    if (this.selectedMesh) {
      return this.resolveSceneObjectOwner(this.selectedMesh as any) ?? this.selectedMesh;
    }
    return null;
  }

  // ===== [Delete][OwnerOnly] helpers =====
  private getRegistryEntryByOwner(
    owner: TransformNode | AbstractMesh | null | undefined
  ): SceneObjectRegistryEntry | null {
    if (!owner) return null;

    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry?.ownerNode?.uniqueId === owner.uniqueId) {
        return entry;
      }
    }

    return null;
  }

  private unregisterSceneObjectByRowId(
    rowId: string | null | undefined
  ): void {
    if (!rowId) return;

    if (this.sceneObjectRegistry.has(rowId)) {
      this.sceneObjectRegistry.delete(rowId);
          }
  }

  private removeFieldRowByRegistryEntry(
    entry: SceneObjectRegistryEntry | null
  ): void {
    if (!entry?.rowId) return;

    const rowId = entry.rowId;
    const category = entry.category;

    try {
      switch (category) {
        case 'existingBs':
          this.fieldDomainStore.removeExistingBs?.(rowId);
          break;
        case 'intelligentPanel':
          this.fieldDomainStore.removeIntelligentPanel?.(rowId);
          break;
        case 'candidateBs':
          this.fieldDomainStore.removeCandidateBs?.(rowId);
          break;
        case 'candidateRis':
          this.fieldDomainStore.removeCandidateRis?.(rowId);
          break;
        case 'ue':
          this.fieldDomainStore.removeUe?.(rowId);
          break;
        case 'obstacle':
          this.fieldDomainStore.removeObstacle?.(rowId);
          break;
        default:
          console.warn('[Delete][FieldStore] unsupported registry category', {
            rowId,
            category,
          });
          break;
      }

          } catch (err) {
      console.error('[Delete][FieldStore] failed', {
        rowId,
        category,
        err,
      });
    }
  }

  private removeFieldRowByOwnerFallback(
    owner: TransformNode | AbstractMesh | null | undefined
  ): void {
    if (!owner) return;

    const meta = (owner as any).metadata ?? {};
    const rowId = meta.fieldRowId ?? null;
    const type = meta.type ?? null;

    if (!rowId) return;

    try {
      if (
        type === 'obstacle' ||
        type === 'landscape' ||
        type === 'building' ||
        meta?.category === 'building'
      ) {
        this.fieldDomainStore.removeObstacle?.(rowId);
      } else if (type === 'customZone') {
        this.fieldDomainStore.removeZone?.(rowId);
      } else if (type === 'observeZone' || type === 'observe') {
        this.fieldDomainStore.removeObserve?.(rowId);
      }

          } catch (err) {
      console.error('[Delete][FieldStoreFallback] failed', {
        rowId,
        type,
        err,
      });
    }
  }

  private clearOwnerInteractionState(
    owner: TransformNode | AbstractMesh | null | undefined
  ): void {
    const ownerUid = owner?.uniqueId ?? null;

    if (this.gizmoManager?.attachedMesh && ownerUid != null) {
      const attachedUid = (this.gizmoManager.attachedMesh as any)?.uniqueId ?? null;
      if (attachedUid === ownerUid) {
        this.gizmoManager.attachToMesh(null);
              }
    }

    if (this.selectedOwner?.uniqueId === ownerUid) {
      this.selectedOwner = null;
    }

    if (this.selectedMesh) {
      const selectedOwner = this.resolveSceneObjectOwner(this.selectedMesh as any);
      if (selectedOwner?.uniqueId === ownerUid) {
        this.selectedMesh = null;
      }
    }

    if (this.phase2EditingOwner?.uniqueId === ownerUid) {
      this.phase2EditingOwner = null;
    }

    if (this.phase2EditingMesh) {
      const editingOwner = this.resolveSceneObjectOwner(this.phase2EditingMesh as any);
      if (editingOwner?.uniqueId === ownerUid) {
        this.phase2EditingMesh = null;
      }
    }

    if (this.phase2SelectedOwner?.uniqueId === ownerUid) {
      this.phase2SelectedOwner = null;
    }

    if (this.ctxMenuTargetMesh) {
      const ctxOwner = this.resolveSceneObjectOwner(this.ctxMenuTargetMesh as any);
      if (ctxOwner?.uniqueId === ownerUid) {
        this.ctxMenuTargetMesh = null;
        this.ctxMenuTargetUniqueId = null;
      }
    }

    if (this.pinnedPickMesh) {
      const pinnedOwner = this.resolveSceneObjectOwner(this.pinnedPickMesh as any);
      if (pinnedOwner?.uniqueId === ownerUid) {
        this.pinnedPickMesh = null;
      }
    }

    if (this.hoveredPickMesh) {
      const hoveredOwner = this.resolveSceneObjectOwner(this.hoveredPickMesh as any);
      if (hoveredOwner?.uniqueId === ownerUid) {
        this.hoveredPickMesh = null;
      }
    }

    if (this.pinnedOwnerUniqueId === ownerUid) {
      this.pinnedOwnerUniqueId = null;
    }

    if (this.hoveredOwnerUniqueId === ownerUid) {
      this.hoveredOwnerUniqueId = null;
    }

    if (this.hoveredAntennaOwnerUniqueId === ownerUid) {
      this.hoveredAntennaOwnerUniqueId = null;
    }

    for (const vm of this.antennaLabels) {
      vm.isHovered = false;
      vm.visible = false;
    }

    this.activeCardVM = null;
    this.updateHighlight?.();

      }

  private deleteSceneObjectByOwner(
    target: TransformNode | AbstractMesh | null | undefined
  ): void {
    if (!this.guardEditWrite('deleteSceneObjectByOwner')) return;
    if (!target) return;

    const owner =
      this.resolveSceneObjectOwner(target as any) ?? (target as any);
    if (!owner) return;

    const entry = this.getRegistryEntryByOwner(owner as any);

    
    // 1) clear UI / interaction first
    this.clearOwnerInteractionState(owner as any);

    // 2) remove field store row
    if (entry) {
      this.removeFieldRowByRegistryEntry(entry);
    } else {
      this.removeFieldRowByOwnerFallback(owner as any);
    }

    // 3) unregister registry
    const rowId = entry?.rowId ?? (owner as any)?.metadata?.fieldRowId ?? null;
    this.unregisterSceneObjectByRowId(rowId);

    // 4) dispose owner hierarchy
    try {
      const childMeshes: AbstractMesh[] =
        (owner as any)?.getChildMeshes?.(false) ?? [];

      for (const child of childMeshes) {
        try {
          child.dispose(false, true);
        } catch (err) {
          console.warn('[Delete][DisposeChild] failed', {
            child: child?.name,
            err,
          });
        }
      }

      if ((owner as any).dispose) {
        (owner as any).dispose(false, true);
      }

          } catch (err) {
      console.error('[Delete][Dispose] failed', err);
    }

    // 5) close menu / properties mode
    this.isMenuVisible = false;
    this.isPropertiesMode = false;
    this.clearPropertiesLock();
  }

  // ===== [PROPERTIES:MODE_CONTROL] =====
  // Purpose: Enter/exit properties editing mode
  // ==========================================
  closePropertiesMode(): void {
        this.isPropertiesMode = false;
    this.clearPropertiesLock();
    // Keep menu visible but switch back to action buttons
  }

  // ===== [PROPERTIES:TRANSACTION] =====
  // Purpose: Confirm or cancel property changes
  // ==========================================
  confirmChanges(): void {
    if (!this.guardEditWrite('confirmChanges')) return;
        // Changes are already applied in real-time via updateMeshTransform
    // Just clear snapshot and close
    this.initialTransform = null;
    this.closeContextMenu();
  }

  cancelChanges(): void {
    if (!this.guardEditWrite('cancelChanges')) return;
    const mesh = this.getPropertiesEditMesh();
    if (mesh && this.initialTransform) {
      const transformMesh = this.getTransformTargetMesh(mesh);
      transformMesh.position.copyFrom(this.initialTransform.position);
      transformMesh.rotation.copyFrom(this.initialTransform.rotation);
      transformMesh.scaling.copyFrom(this.initialTransform.scaling);
      
          }
    
    this.initialTransform = null;
    this.closeContextMenu();
  }

  // ===== [PROPERTIES:ROTATION_GETTER] =====
  // Purpose: Get current rotation in degrees from radians
  // ==========================================
  getCurrentRotationDegrees(axis: 'x' | 'y' | 'z'): number {
    const mesh = this.getPropertiesEditMesh();
    if (!mesh) return 0;
    
    // ✅ Get transform from owner mesh if it's a GLB child
    const targetMesh = this.getTransformTargetMesh(mesh);
    
    const rotationRad = axis === 'x' ? targetMesh.rotation.x :
                       axis === 'y' ? targetMesh.rotation.y :
                       targetMesh.rotation.z;
    
    // Convert radians to degrees
    const degrees = rotationRad * (180 / Math.PI);
    return Math.round(degrees * 10) / 10; // Round to 1 decimal place
  }

  // ===== [PROPERTIES:SCALE_GETTER] =====
  // Purpose: Get current scale for individual axes
  // ==========================================
  getCurrentScale(axis: 'x' | 'y' | 'z'): number {
    const mesh = this.getPropertiesEditMesh();
    if (!mesh) return 1;
    
    const targetMesh = this.getTransformTargetMesh(mesh);
    
    const scale = axis === 'x' ? targetMesh.scaling.x :
                  axis === 'y' ? targetMesh.scaling.y :
                  targetMesh.scaling.z;
    
    return Math.round(scale * 100) / 100; // Round to 2 decimal places
  }

  /** 屬性面板：目前物件的相對座標（與場域設定同一組 x / y / z） */
  get propertiesCoordX(): number {
    return this.readPropertiesRelative().x;
  }

  get propertiesCoordY(): number {
    return this.readPropertiesRelative().y;
  }

  get propertiesCoordZ(): number {
    return this.readPropertiesRelative().z;
  }

  get propertiesCoordShowZ(): boolean {
    return this.readPropertiesRelative().showZ;
  }

  get propertiesCoordZLabel(): string {
    return this.readPropertiesRelative().zLabel;
  }

  get propertiesCoordKey(): string {
    return this.readPropertiesRelative().key;
  }

  /** 參數調整鎖定的是障礙物時，尺寸與場域障礙物資訊同一列資料。 */
  get propertiesObstacleRow(): ObstacleFieldRow | null {
    if (!this.isPropertiesMode || !this.propertiesLockedRowId) return null;
    return (
      this.fieldDomainStore.snapshot.obstacles.find((row) => row.id === this.propertiesLockedRowId) ??
      null
    );
  }

  isPropertiesCylinderObstacle(row: ObstacleFieldRow | null | undefined): boolean {
    return String(row?.shape ?? '').toLowerCase() === 'cylinder';
  }

  /** 基站、智慧反射面板、行動終端只調位置與 Y 軸旋轉。可放置標記只調位置。 */
  get propertiesOmitsSize(): boolean {
    const kind = this.propertiesLockedKind;
    if (kind === 'existingBs' || kind === 'ris' || kind === 'ue') return true;
    const rowId = this.propertiesLockedRowId;
    if (!rowId) return false;
    const snap = this.fieldDomainStore.snapshot;
    return (
      snap.existingBs.some((row) => row.id === rowId) ||
      snap.candidateBs.some((row) => row.id === rowId) ||
      snap.intelligentPanels.some((row) => row.id === rowId) ||
      snap.candidateRis.some((row) => row.id === rowId) ||
      snap.ueList.some((row) => row.id === rowId)
    );
  }

  get propertiesOmitsRotation(): boolean {
    const kind = this.propertiesLockedKind;
    if (kind === 'candidateBs' || kind === 'candidateRis') return true;
    const rowId = this.propertiesLockedRowId;
    if (!rowId) return false;
    const snap = this.fieldDomainStore.snapshot;
    return (
      snap.candidateBs.some((row) => row.id === rowId) ||
      snap.candidateRis.some((row) => row.id === rowId)
    );
  }

  get propertiesYawDegrees(): number {
    const row = this.findPropertiesActorRow();
    const stored = Number(row?.angle);
    if (Number.isFinite(stored)) return stored;
    return this.getCurrentRotationDegrees('y');
  }

  onPropertiesYawChange(value: number): void {
    if (!this.guardEditWrite('onPropertiesYawChange')) return;
    const raw = Number(value);
    if (!Number.isFinite(raw)) return;
    this.writePropertiesActorYaw(Math.round(raw * 100) / 100);
  }

  private findPropertiesActorRow():
    | ExistingBsFieldRow
    | CandidateBsFieldRow
    | IntelligentPanelFieldRow
    | CandidateRisFieldRow
    | UeFieldRow
    | null {
    const rowId = this.propertiesLockedRowId;
    if (!rowId) return null;
    const snap = this.fieldDomainStore.snapshot;
    return (
      snap.existingBs.find((row) => row.id === rowId) ??
      snap.candidateBs.find((row) => row.id === rowId) ??
      snap.intelligentPanels.find((row) => row.id === rowId) ??
      snap.candidateRis.find((row) => row.id === rowId) ??
      snap.ueList.find((row) => row.id === rowId) ??
      null
    );
  }

  private writePropertiesActorYaw(angle: number): void {
    const rowId = this.propertiesLockedRowId;
    if (!rowId) return;
    const snap = this.fieldDomainStore.snapshot;
    if (snap.existingBs.some((row) => row.id === rowId)) {
      this.fieldDomainStore.updateExistingBs(rowId, { angle });
      return;
    }
    if (snap.candidateBs.some((row) => row.id === rowId)) {
      this.fieldDomainStore.updateCandidateBs(rowId, { angle });
      return;
    }
    if (snap.intelligentPanels.some((row) => row.id === rowId)) {
      this.fieldDomainStore.updateIntelligentPanel(rowId, { angle });
      return;
    }
    if (snap.candidateRis.some((row) => row.id === rowId)) {
      this.fieldDomainStore.updateCandidateRis(rowId, { angle });
      return;
    }
    if (snap.ueList.some((row) => row.id === rowId)) {
      this.fieldDomainStore.updateUe(rowId, { angle });
    }
  }

  onPropertiesObstacleMetric(
    key: 'height' | 'length' | 'width' | 'angle',
    value: number
  ): void {
    if (!this.guardEditWrite('onPropertiesObstacleMetric')) return;
    const row = this.propertiesObstacleRow;
    if (!row) return;
    const raw = Number(value);
    if (!Number.isFinite(raw)) return;
    const next = key === 'angle' ? Math.round(raw * 100) / 100 : raw;
    this.onObstacleGeometryEdit(row.id);
    if (String(row.shape ?? '').toLowerCase() === 'cylinder' && (key === 'length' || key === 'width')) {
      this.fieldDomainStore.updateObstacle(row.id, { length: next, width: next });
      return;
    }
    this.fieldDomainStore.updateObstacle(row.id, { [key]: next } as Partial<ObstacleFieldRow>);
  }

  onPropertiesCoordinateChange(pos: RelativeMeters): void {
    if (!this.guardEditWrite('onPropertiesCoordinateChange')) return;
    const located = this.locatePropertiesFieldRow();
    const x = Number(pos.x);
    const y = Number(pos.y);
    const z = Number(pos.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

    if (!located) {
      this.applyPropertiesPositionWithoutRow({ x, y, z });
      return;
    }

    const row = located.row;
    switch (row.category) {
      case 'obstacle':
        this.onObstacleGeometryEdit(row.id);
        this.fieldDomainStore.updateObstacle(row.id, { x, y, startHeight: z });
        break;
      case 'existingBs':
        this.fieldDomainStore.updateExistingBs(row.id, { x, y, z });
        break;
      case 'candidateBs':
        this.fieldDomainStore.updateCandidateBs(row.id, { x, y, z });
        break;
      case 'intelligentPanel':
        this.fieldDomainStore.updateIntelligentPanel(row.id, {
          x,
          y,
          z,
          position: { x, y, z },
        });
        break;
      case 'candidateRis':
        this.fieldDomainStore.updateCandidateRis(row.id, { x, y, z });
        break;
      case 'ue':
        this.fieldDomainStore.updateUe(row.id, { x, y, z });
        break;
      case 'zone':
        this.fieldDomainStore.updateZone(row.id, { x, y });
        break;
      case 'observe':
        this.fieldDomainStore.updateObserve(row.id, { x, y });
        break;
      default:
        break;
    }
  }

  private locatePropertiesFieldRow(): { row: ObstacleFieldRow | ZoneFieldRow | ObserveFieldRow | ExistingBsFieldRow | IntelligentPanelFieldRow | CandidateBsFieldRow | CandidateRisFieldRow | UeFieldRow } | null {
    const resolved = this.isPropertiesMode ? null : this.resolveContextMenuTarget();
    const rowId = this.isPropertiesMode
      ? this.propertiesLockedRowId
      : (resolved?.row?.id ?? resolved?.rowId);
    if (typeof rowId !== 'string' || !rowId) return null;
    const snap = this.fieldDomainStore.snapshot;
    const lists = [
      snap.obstacles,
      snap.existingBs,
      snap.intelligentPanels,
      snap.candidateBs,
      snap.candidateRis,
      snap.ueList,
      snap.zones,
      snap.observes,
    ];
    for (const list of lists) {
      const row = list.find((item) => item.id === rowId);
      if (row) return { row };
    }
    return null;
  }

  private readPropertiesRelative(): {
    x: number;
    y: number;
    z: number;
    showZ: boolean;
    zLabel: string;
    key: string;
  } {
    const located = this.locatePropertiesFieldRow();
    if (located) {
      const row = located.row as {
        id: string;
        category: string;
        x?: number;
        y?: number;
        z?: number;
        startHeight?: number;
      };
      const isPlanar = row.category === 'zone' || row.category === 'observe';
      const z = row.category === 'obstacle' ? Number(row.startHeight ?? 0) : Number(row.z ?? 0);
      return {
        x: Number(row.x ?? 0),
        y: Number(row.y ?? 0),
        z: Number.isFinite(z) ? z : 0,
        showZ: !isPlanar,
        zLabel: row.category === 'obstacle' ? '起始高度' : 'Z',
        key: row.id,
      };
    }

    const local = this.readSelectedMeshFloorLocal();
    return {
      ...local,
      showZ: true,
      zLabel: 'Z',
      key: String(this.getPropertiesEditMesh()?.uniqueId ?? 'none'),
    };
  }

  private readSelectedMeshFloorLocal(): { x: number; y: number; z: number } {
    const mesh = this.getPropertiesEditMesh();
    if (!mesh) return { x: 0, y: 0, z: 0 };
    const target = this.getTransformTargetMesh(mesh);
    const abs = target.getAbsolutePosition ? target.getAbsolutePosition() : target.position;
    const floor = this.getFloorBoundsForFieldRows();
    if (!floor) {
      return { x: abs.x, y: abs.z, z: abs.y };
    }
    return {
      x: abs.x - floor.floorMin.x,
      y: abs.z - floor.floorMin.z,
      z: abs.y,
    };
  }

  private applyPropertiesPositionWithoutRow(pos: RelativeMeters): void {
    const mesh = this.getPropertiesEditMesh();
    if (!mesh) return;
    const target = this.getTransformTargetMesh(mesh);
    const scenePos = this.floorRowToSceneWorld(pos.x, pos.y, pos.z);
    target.position.x = scenePos.x;
    target.position.y = scenePos.y;
    target.position.z = scenePos.z;
    this.syncSelectedSceneObjectToFieldStore('position');
  }

  private capturePropertiesLock(): void {
    const mesh =
      (this.selectedMesh && !(this.selectedMesh as any).isDisposed?.() ? this.selectedMesh : null) ??
      (this.selectedOwner instanceof AbstractMesh ? this.selectedOwner : null) ??
      this.ctxMenuTargetMesh ??
      null;
    this.propertiesLockedMesh = mesh;
    const resolved = this.resolveContextMenuTarget();
    this.propertiesLockedDisplayId = resolved.displayId || '';
    this.propertiesLockedKind = resolved.kind;
    const rowId = resolved.row?.id ?? resolved.rowId;
    this.propertiesLockedRowId = typeof rowId === 'string' && rowId ? rowId : null;
  }

  private clearPropertiesLock(): void {
    this.propertiesLockedMesh = null;
    this.propertiesLockedDisplayId = '';
    this.propertiesLockedRowId = null;
    this.propertiesLockedKind = null;
  }

  /** 參數面板讀寫都用開啟當下的物件，不跟後續點選走。 */
  private getPropertiesEditMesh(): AbstractMesh | null {
    const locked = this.propertiesLockedMesh;
    if (this.isPropertiesMode && locked && !(locked as any).isDisposed?.()) {
      return locked;
    }
    return this.selectedMesh;
  }

  // ===== [PROPERTIES:OWNER_RESOLUTION] =====
  // Purpose: Resolve transform target (owner mesh for GLB children)
  // ==========================================
  private getTransformTargetMesh(mesh: AbstractMesh): AbstractMesh {
    const meta = (mesh as any)?.metadata;

    const debugOwnerUid = meta?.ownerMeshUniqueId ?? meta?.ownerMeshId;
    const debugOwner = (typeof debugOwnerUid === 'number' && this.scene)
      ? this.scene.getMeshByUniqueId(debugOwnerUid)
      : null;


    const ownerUid = meta?.ownerMeshUniqueId;

    if (typeof ownerUid === 'number' && this.scene) {
      const ownerMesh =
        this.scene.getMeshByUniqueId(ownerUid) ??
        (this.scene.getTransformNodeByUniqueId(ownerUid) as AbstractMesh | null);
      if (ownerMesh instanceof AbstractMesh) {
        return ownerMesh;
      }
    }

  
    
    return mesh;
  }

  // ===== [PROPERTIES:GROUND_ALIGNMENT] =====
  // Purpose: Align object bottom to ground surface after scaling
  // ==========================================
  private getObstacleGroundSurfaceY(): number {
    if (this.floorMesh) {
      this.refreshMeshWorldBounds(this.floorMesh);
    }
    return this.floorMesh?.getBoundingInfo()?.boundingBox?.minimumWorld?.y ?? 0;
  }

  private resolveObstacleBottomSurfaceY(row: { startHeight?: number | null }): number {
    const raw = row?.startHeight;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw;
    }
    return this.getObstacleGroundSurfaceY();
  }

  /** Align obstacle bottom to row.startHeight (or floor) without an intermediate ground snap. */
  private alignObstacleMeshToRowBottom(
    target: AbstractMesh,
    row: { startHeight?: number | null } | null | undefined
  ): void {
    const surfaceY = row
      ? this.resolveObstacleBottomSurfaceY(row)
      : this.getObstacleGroundSurfaceY();
    this.refreshMeshWorldBounds(target);
    const currentMinY = this.getWorldBoundsInfo(target).minY;
    if (Math.abs(currentMinY - surfaceY) < 1e-4) {
      return;
    }
    this.alignObstacleBottomToWorldY(target, surfaceY);
  }

  private refreshMeshWorldBounds(
    target: AbstractMesh | TransformNode | null | undefined
  ): void {
    if (!target) return;
    (target as any).computeWorldMatrix?.(true);
    if (typeof (target as any).refreshBoundingInfo === 'function') {
      (target as any).refreshBoundingInfo(true, true);
    }
    const children = (target as any).getChildMeshes?.(false) ?? [];
    for (const child of children) {
      child.computeWorldMatrix?.(true);
      child.refreshBoundingInfo?.(true, true);
    }
  }

  private isCylinderObstacleOwner(
    owner: AbstractMesh | TransformNode | null | undefined
  ): boolean {
    if (!owner) return false;
    const meta = (owner as any).metadata ?? {};
    const kind = String(meta.obstacleKind ?? meta.shape ?? '').toLowerCase();
    if (kind === 'cylinder' || kind === '2') return true;
    const name = String((owner as any).name ?? '').toLowerCase();
    return name.includes('cylinder') || name.includes('圓柱');
  }

  /** 基站／終端／RIS／景觀樹木：僅允許等比縮放 */
  private isUniformScaleOnlyOwner(
    owner: AbstractMesh | TransformNode | null | undefined
  ): boolean {
    if (!owner) return false;
    const meta = (owner as any).metadata ?? {};
    const t = String(meta.type ?? meta.category ?? '').toLowerCase();
    if (
      t === 'antenna' ||
      t === 'terminal' ||
      t === 'ris' ||
      t === 'intelligentpanel' ||
      t === 'landscape'
    ) {
      return true;
    }
    const itemId = String(meta.itemId ?? meta.shape ?? '').toLowerCase();
    if (
      itemId === 'antenna_1' ||
      itemId === 'das_antenna' ||
      itemId === 'phone' ||
      itemId === 'ris_panel' ||
      itemId === 'tree' ||
      itemId === 'landscape' ||
      itemId.includes('tree')
    ) {
      return true;
    }
    const entry = this.getRegistryEntryByOwner(owner as any);
    const cat = String(entry?.category ?? '').toLowerCase();
    if (
      cat === 'existingbs' ||
      cat === 'ue' ||
      cat === 'ris' ||
      cat === 'intelligentpanel'
    ) {
      return true;
    }
    // 景觀樹寫入 obstacle store，需再看 itemId／metadata
    if (cat === 'obstacle') {
      const shape = String(
        entry?.itemId ?? meta.shape ?? meta.itemId ?? ''
      ).toLowerCase();
      if (shape === 'tree' || shape === 'landscape' || shape.includes('tree')) {
        return true;
      }
    }
    return false;
  }

  private enforceUniformScaleOwner(owner: AbstractMesh): void {
    if (!this.isUniformScaleOnlyOwner(owner)) return;
    const s = Math.max(0.1, owner.scaling.x);
    owner.scaling.x = s;
    owner.scaling.y = s;
    owner.scaling.z = s;
  }

  private enforceCylinderUniformDiameter(owner: AbstractMesh): void {
    if (!this.isCylinderObstacleOwner(owner)) return;
    owner.scaling.z = owner.scaling.x;
    this.refreshMeshWorldBounds(owner);
  }

  private configureGizmoAxesForOwner(owner: AbstractMesh): void {
    const rotGizmo: any = this.gizmoManager?.gizmos?.rotationGizmo;
    const scaleGizmo: any = this.gizmoManager?.gizmos?.scaleGizmo;
    const isCylinder = this.isCylinderObstacleOwner(owner);
    const uniformOnly = this.isUniformScaleOnlyOwner(owner);

    if (rotGizmo) {
      if (rotGizmo.xGizmo) rotGizmo.xGizmo.isEnabled = false;
      if (rotGizmo.yGizmo) rotGizmo.yGizmo.isEnabled = true;
      if (rotGizmo.zGizmo) rotGizmo.zGizmo.isEnabled = false;
    }

    if (scaleGizmo) {
      if (uniformOnly) {
        if (scaleGizmo.xGizmo) scaleGizmo.xGizmo.isEnabled = false;
        if (scaleGizmo.yGizmo) scaleGizmo.yGizmo.isEnabled = false;
        if (scaleGizmo.zGizmo) scaleGizmo.zGizmo.isEnabled = false;
        if (scaleGizmo.uniformScaleGizmo) scaleGizmo.uniformScaleGizmo.isEnabled = true;
      } else if (isCylinder) {
        if (scaleGizmo.xGizmo) scaleGizmo.xGizmo.isEnabled = true;
        if (scaleGizmo.yGizmo) scaleGizmo.yGizmo.isEnabled = true;
        if (scaleGizmo.zGizmo) scaleGizmo.zGizmo.isEnabled = false;
        if (scaleGizmo.uniformScaleGizmo) scaleGizmo.uniformScaleGizmo.isEnabled = false;
      } else {
        if (scaleGizmo.xGizmo) scaleGizmo.xGizmo.isEnabled = true;
        if (scaleGizmo.yGizmo) scaleGizmo.yGizmo.isEnabled = true;
        if (scaleGizmo.zGizmo) scaleGizmo.zGizmo.isEnabled = true;
        if (scaleGizmo.uniformScaleGizmo) scaleGizmo.uniformScaleGizmo.isEnabled = true;
      }
    }
  }

  private alignToGround(target: AbstractMesh, surfaceY: number = 0): void {
    if (!target) return;
    
    try {
      // Ensure world matrix is up to date
      target.computeWorldMatrix(true);
      
      // Get bounding box in world coordinates
      const boundingVectors = target.getHierarchyBoundingVectors();
      const minBoundY = boundingVectors.min.y;
      
      // Calculate difference between current bottom and surface
      const diff = surfaceY - minBoundY;
      
      // Compensate position to align bottom to surface
      target.position.y += diff;
      
          } catch (error) {
      console.error('[alignToGround] Error aligning mesh:', error);
    }
  }

  /** Resolve building mesh when gizmo anchor or row lookup returns the anchor node. */
  private resolveBuildingObstacleMesh(
    target: AbstractMesh | TransformNode | null | undefined
  ): AbstractMesh | null {
    if (!target) return null;
    const meta = (target as any).metadata ?? {};
    if (meta.isGizmoAnchor && meta.__buildingMeshUid != null && this.scene) {
      const building = this.scene.getMeshByUniqueId(meta.__buildingMeshUid) as AbstractMesh | null;
      if (building && !(building as any).isDisposed?.()) {
        return building;
      }
    }
    if (target instanceof AbstractMesh) {
      if ((target as any).isDisposed?.()) return null;
      if (
        meta.type === 'building' ||
        meta.isBuildingObstacle === true ||
        meta.obstacleKind === 'building'
      ) {
        return target;
      }
      return target;
    }
    return null;
  }

  /** Move gizmo attach node so obstacle world bottom stays at the given Y. */
  private alignObstacleBottomToWorldY(owner: AbstractMesh, bottomY: number): void {
    this.refreshMeshWorldBounds(owner);
    const bounds = this.getWorldBoundsInfo(owner);
    const deltaY = bottomY - bounds.minY;
    if (!Number.isFinite(deltaY) || Math.abs(deltaY) < 1e-6) return;

    const moveNode = this.resolveGizmoMoveNodeForOwner(owner);
    moveNode.position.y += deltaY;
    this.refreshMeshWorldBounds(owner);
  }

  private resolveGizmoMoveNodeForOwner(
    owner: AbstractMesh
  ): AbstractMesh | TransformNode {
    const parent = owner.parent as any;
    if (parent?.metadata?.isGizmoAnchor) {
      return parent;
    }
    return owner;
  }

  private detachBuildingGizmoAnchor(building: AbstractMesh): void {
    const parent: any = building.parent;
    if (!parent?.metadata?.isGizmoAnchor) return;

    const nextParent = parent.parent ?? this.committedMapData?.buildingsRoot ?? null;
    building.setParent(nextParent, true);
    try {
      parent.dispose();
    } catch {
      /* ignore */
    }
    if (building.metadata) {
      delete building.metadata.__gizmoAnchorUid;
    }
  }

  private resolveBuildingFootprintSceneVertices(
    row: ObstacleFieldRow,
    building: AbstractMesh
  ): Array<{ x: number; z: number }> {
    const meta = { ...((building as any).metadata ?? {}) };
    const rowMeta = { ...((row as any).metadata ?? {}) };

    if (Array.isArray(meta.footprintVertices) && meta.footprintVertices.length >= 3) {
      if (meta.footprintSpace === 'scene-world') {
        const sceneVerts = meta.footprintVertices
          .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
          .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
        if (sceneVerts.length >= 3) {
          return this.sanitizePolygonSceneVerts(sceneVerts);
        }
      }

      const worldVerts = this.promoteBuildingFootprintToSceneWorld(building);
      if (worldVerts && worldVerts.length >= 3) {
        return this.sanitizePolygonSceneVerts(worldVerts);
      }
    }

    const raw =
      Array.isArray(rowMeta.footprintVertices) && rowMeta.footprintVertices.length >= 3
        ? rowMeta.footprintVertices
        : Array.isArray((row as any).footprintPoints) && (row as any).footprintPoints.length >= 3
          ? (row as any).footprintPoints
          : [];

    return raw.length >= 3 ? this.resolveFootprintSceneVertices(raw) : [];
  }

  /** 複製後把 footprint 跟著世界位移一起平移，避免之後重建時彈回原建物。 */
  private shiftClonedObstacleFootprint(
    clone: TransformNode | AbstractMesh,
    payload: Record<string, any>,
    dx: number,
    dz: number
  ): void {
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return;
    const meta = ((clone as any).metadata ?? {}) as Record<string, any>;
    if (Array.isArray(meta['footprintVertices'])) {
      meta['footprintVertices'] = this.translateFootprintSceneVerts(
        meta['footprintVertices']
          .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
          .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z)),
        dx,
        dz
      );
      meta['footprintSpace'] = meta['footprintSpace'] ?? 'scene-world';
      (clone as any).metadata = meta;
    }

    const rowMeta = (payload['metadata'] ?? {}) as Record<string, any>;
    const rowVerts = Array.isArray(rowMeta['footprintVertices']) ? rowMeta['footprintVertices'] : null;
    if (rowVerts && rowVerts.length >= 3) {
      rowMeta['footprintVertices'] = this.translateFootprintSceneVerts(
        rowVerts
          .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
          .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z)),
        dx,
        dz
      );
      payload['metadata'] = rowMeta;
    }
  }

  private translateFootprintSceneVerts(
    verts: Array<{ x: number; z: number }>,
    dx: number,
    dz: number
  ): Array<{ x: number; z: number }> {
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) {
      return verts;
    }
    return verts.map((v) => ({ x: v.x + dx, z: v.z + dz }));
  }

  private footprintCentroidXZ(verts: Array<{ x: number; z: number }>): { x: number; z: number } {
    if (!verts.length) return { x: 0, z: 0 };
    let sumX = 0;
    let sumZ = 0;
    for (const v of verts) {
      sumX += v.x;
      sumZ += v.z;
    }
    return { x: sumX / verts.length, z: sumZ / verts.length };
  }

  private rotateFootprintVertsXZ(
    verts: Array<{ x: number; z: number }>,
    angleDeg: number,
    center: { x: number; z: number } = { x: 0, z: 0 }
  ): Array<{ x: number; z: number }> {
    if (!Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-6) {
      return verts.map((v) => ({ x: v.x, z: v.z }));
    }
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return verts.map((v) => {
      const dx = v.x - center.x;
      const dz = v.z - center.z;
      return {
        x: center.x + dx * cos - dz * sin,
        z: center.z + dx * sin + dz * cos,
      };
    });
  }

  private footprintAxisExtentsXZ(verts: Array<{ x: number; z: number }>): {
    sizeX: number;
    sizeZ: number;
  } {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const v of verts) {
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    return {
      sizeX: Math.max(maxX - minX, 0.1),
      sizeZ: Math.max(maxZ - minZ, 0.1),
    };
  }

  private normalizeObstacleAngleDeg(angle: number): number {
    return ((angle % 180) + 180) % 180;
  }

  /** 由 footprint 最長邊推算建物朝向（度），extruded 建物 mesh.rotation 通常為 0 */
  private estimateFootprintAngleDegFromSceneVerts(
    sceneVerts: Array<{ x: number; z: number }>
  ): number {
    if (sceneVerts.length < 2) return 0;

    let maxLen = 0;
    let bestAngle = 0;
    for (let i = 0; i < sceneVerts.length; i++) {
      const a = sceneVerts[i];
      const b = sceneVerts[(i + 1) % sceneVerts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len > maxLen) {
        maxLen = len;
        bestAngle = (Math.atan2(dz, dx) * 180) / Math.PI;
      }
    }
    return this.normalizeObstacleAngleDeg(bestAngle);
  }

  private readBuildingObstacleAngleDeg(
    building: AbstractMesh,
    row?: ObstacleFieldRow
  ): number {
    const sceneVerts = this.resolveBuildingFootprintSceneVertices(row ?? ({} as ObstacleFieldRow), building);
    if (sceneVerts.length >= 3) {
      return this.roundFieldNum(this.estimateFootprintAngleDegFromSceneVerts(sceneVerts), 2);
    }
    return this.getObstacleAngleDeg(building);
  }

  /** 僅記錄 baseline，不移動/重建建物（保持 OSM 原始場景位置） */
  private seedBuildingFootprintBaselineFromScene(
    row: ObstacleFieldRow,
    building: AbstractMesh
  ): void {
    const sceneVerts = this.resolveBuildingFootprintSceneVertices(row, building);
    if (sceneVerts.length < 3) return;
    this.captureBuildingFootprintBaseline(building, row, sceneVerts);
  }

  /** 記錄建築 footprint 的 canonical 形狀（置中、去旋轉），供長/寬/角度欄位反覆套用。 */
  private captureBuildingFootprintBaseline(
    building: AbstractMesh,
    row: ObstacleFieldRow,
    sceneVerts: Array<{ x: number; z: number }>
  ): void {
    if (!building.metadata) {
      building.metadata = {};
    }
    const meta = building.metadata;
    const BASELINE_VERSION = 2;
    if (
      meta.fieldSyncBaselineVersion === BASELINE_VERSION &&
      Array.isArray(meta.fieldSyncBaseFootprintLocal) &&
      meta.fieldSyncBaseFootprintLocal.length >= 3
    ) {
      return;
    }

    const center = this.footprintCentroidXZ(sceneVerts);
    let localVerts = sceneVerts.map((v) => ({
      x: v.x - center.x,
      z: v.z - center.z,
    }));

    let angleDeg = Number(row.angle ?? 0);
    if (!Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-6) {
      angleDeg = this.estimateFootprintAngleDegFromSceneVerts(sceneVerts);
    }
    if (Number.isFinite(angleDeg) && Math.abs(angleDeg) > 1e-6) {
      localVerts = this.rotateFootprintVertsXZ(localVerts, -angleDeg);
    }

    const extents = this.footprintAxisExtentsXZ(localVerts);
    const baseLength = Math.max(extents.sizeX, 0.1);
    const baseWidth = Math.max(extents.sizeZ, 0.1);

    meta.fieldSyncBaseFootprintLocal = localVerts.map((v) => ({
      x: this.roundFootprintCoord(v.x),
      z: this.roundFootprintCoord(v.z),
    }));
    meta.fieldSyncBaseLength = baseLength;
    meta.fieldSyncBaseWidth = baseWidth;
    meta.fieldSyncBaselineVersion = BASELINE_VERSION;
    meta.fieldSyncBaseCenterScene = {
      x: this.roundFootprintCoord(center.x),
      z: this.roundFootprintCoord(center.z),
    };
    const rowCenter = this.sceneWorldToFloorLocalRow(center.x, center.z);
    meta.fieldSyncBaseRowCenter = {
      x: this.roundFieldNum(Number.isFinite(Number(row.x)) ? Number(row.x) : rowCenter.x),
      y: this.roundFieldNum(Number.isFinite(Number(row.y)) ? Number(row.y) : rowCenter.y),
    };
  }

  /** 從 footprint 或世界邊界推算建築長/寬（長→X、寬→Z，與 primitive 一致）。 */
  private readBuildingFootprintDimensions(
    building: AbstractMesh,
    angleDeg: number,
    bounds: { sizeX: number; sizeZ: number }
  ): { length: number; width: number } {
    const meta = (building as any).metadata ?? {};
    const rawVerts = Array.isArray(meta.footprintVertices) ? meta.footprintVertices : [];
    if (rawVerts.length >= 3) {
      const sceneVerts = rawVerts
        .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
        .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
      if (sceneVerts.length >= 3) {
        const center = this.footprintCentroidXZ(sceneVerts);
        let localVerts = sceneVerts.map((v) => ({
          x: v.x - center.x,
          z: v.z - center.z,
        }));
        if (Number.isFinite(angleDeg) && Math.abs(angleDeg) > 1e-6) {
          localVerts = this.rotateFootprintVertsXZ(localVerts, -angleDeg);
        }
        const extents = this.footprintAxisExtentsXZ(localVerts);
        return { length: extents.sizeX, width: extents.sizeZ };
      }
    }
    return { length: bounds.sizeX, width: bounds.sizeZ };
  }

  private resolveHistoryBuildingPlanSize(
    mesh: AbstractMesh,
    patch: Record<string, unknown>,
    key: 'length' | 'width'
  ): number {
    const stored = Number(patch[key] ?? 0);
    if (Number.isFinite(stored) && stored > 0) return this.roundFieldNum(stored);
    const bounds = this.getWorldBoundsInfo(mesh);
    const angleDeg = Number(patch['angle'] ?? 0);
    const dims = this.readBuildingFootprintDimensions(
      mesh,
      Number.isFinite(angleDeg) ? angleDeg : 0,
      bounds
    );
    return this.roundFieldNum(key === 'length' ? dims.length : dims.width);
  }

  /** 長寬尚未寫入時，用場景上的實際尺寸補上，不重建建物。 */
  private backfillObstacleDisplayedDimensions(
    row: ObstacleFieldRow,
    target: AbstractMesh
  ): void {
    const lengthMissing = !(Number(row.length) > 0);
    const widthMissing = !(Number(row.width) > 0);
    if (!lengthMissing && !widthMissing) return;

    const bounds = this.getWorldBoundsInfo(target);
    const isExtruded = this.isExtrudedPolygonBuilding(row, target);
    const angleDeg = isExtruded
      ? this.readBuildingObstacleAngleDeg(target, row)
      : this.getObstacleAngleDeg(target);

    let nextLength = Number(row.length);
    let nextWidth = Number(row.width);
    if (isExtruded) {
      const dims = this.readBuildingFootprintDimensions(target, angleDeg, bounds);
      if (lengthMissing) nextLength = this.roundFieldNum(dims.length);
      if (widthMissing) nextWidth = this.roundFieldNum(dims.width);
    } else {
      const semantic = this.readObstacleSemanticDimensions(target);
      if (lengthMissing) nextLength = semantic.length;
      if (widthMissing) nextWidth = semantic.width;
    }

    if (this.isCylinderObstacleOwner(target)) {
      const diameter = Math.max(nextLength, nextWidth);
      nextLength = diameter;
      nextWidth = diameter;
    }

    const patch: Partial<ObstacleFieldRow> = {};
    if (lengthMissing && nextLength > 0) patch.length = nextLength;
    if (widthMissing && nextWidth > 0) patch.width = nextWidth;
    if (patch.length == null && patch.width == null) return;
    this.fieldDomainStore.updateObstacle(row.id, patch);
  }

  /** 依 row 長/寬/角度/中心，將 canonical footprint 轉回場景座標。 */
  private transformBuildingFootprintFromRow(
    row: ObstacleFieldRow,
    building: AbstractMesh
  ): Array<{ x: number; z: number }> {
    const meta = building.metadata ?? {};
    const localVerts = Array.isArray(meta.fieldSyncBaseFootprintLocal)
      ? meta.fieldSyncBaseFootprintLocal
      : [];
    if (localVerts.length < 3) return [];

    const refLength = Math.max(Number(meta.fieldSyncBaseLength ?? 1), 0.1);
    const refWidth = Math.max(Number(meta.fieldSyncBaseWidth ?? 1), 0.1);
    const targetLength = Math.max(Number(row.length ?? refLength), 0.1);
    const targetWidth = Math.max(Number(row.width ?? refWidth), 0.1);
    const scaleX = targetLength / refLength;
    const scaleZ = targetWidth / refWidth;
    const angleDeg = Number(row.angle ?? 0);

    let transformed = localVerts.map((v: { x: number; z: number }) => ({
      x: v.x * scaleX,
      z: v.z * scaleZ,
    }));
    transformed = this.rotateFootprintVertsXZ(transformed, angleDeg);

    const fallbackCenter = this.floorRowToSceneWorld(Number(row.x), Number(row.y), 0);
    const baseCenterScene = meta.fieldSyncBaseCenterScene as { x?: number; z?: number } | undefined;
    const baseRowCenter = meta.fieldSyncBaseRowCenter as { x?: number; y?: number } | undefined;
    let targetCenter = fallbackCenter;
    if (
      baseCenterScene &&
      Number.isFinite(Number(baseCenterScene.x)) &&
      Number.isFinite(Number(baseCenterScene.z)) &&
      baseRowCenter &&
      Number.isFinite(Number(baseRowCenter.x)) &&
      Number.isFinite(Number(baseRowCenter.y))
    ) {
      const baseRowWorld = this.floorRowToSceneWorld(Number(baseRowCenter.x), Number(baseRowCenter.y), 0);
      targetCenter = {
        ...fallbackCenter,
        x: Number(baseCenterScene.x) + (fallbackCenter.x - baseRowWorld.x),
        z: Number(baseCenterScene.z) + (fallbackCenter.z - baseRowWorld.z),
      };
    }
    return transformed.map((v) => ({
      x: this.roundFootprintCoord(v.x + targetCenter.x),
      z: this.roundFootprintCoord(v.z + targetCenter.z),
    }));
  }

  private replaceExtrudedBuildingMesh(
    building: AbstractMesh,
    row: ObstacleFieldRow,
    sceneVerts: Array<{ x: number; z: number }>,
    height: number,
    startHeight: number
  ): AbstractMesh | null {
    if (!this.scene || sceneVerts.length < 3) return null;

    const preservedMeta = { ...((building as any).metadata ?? {}) };
    const rowId = String(preservedMeta.fieldRowId ?? row.id ?? '').trim();
    const material = building.material;
    const name = building.name || `building_${rowId || Date.now()}`;
    const oldUid = building.uniqueId;
    const wasEditing =
      this.phase2EditingOwner === building ||
      this.resolveBuildingObstacleMesh(this.phase2EditingOwner as any) === building;

    const newMesh = this.extrudePolygonBuildingLikeOsm(
      `${name}__rebuild_${Date.now()}`,
      sceneVerts,
      height,
      startHeight
    );
    if (!newMesh) return null;
    newMesh.name = name;

    newMesh.metadata = {
      ...preservedMeta,
      footprintVertices: sceneVerts.map((v) => ({
        x: this.roundFootprintCoord(v.x),
        z: this.roundFootprintCoord(v.z),
      })),
      fieldSyncBaseDepth: height,
      fieldRowId: rowId || preservedMeta.fieldRowId,
      isSceneObjectOwner: true,
      ownerMeshUniqueId: newMesh.uniqueId,
    };
    delete newMesh.metadata.__gizmoAnchorUid;

    if (material) {
      newMesh.material = material;
    }

    if (rowId) {
      this.attachFieldRowMetadata(newMesh, rowId);
      this.registerSceneObjectForFieldRow(
        rowId,
        'obstacle',
        newMesh,
        newMesh,
        preservedMeta.type ?? 'building',
        preservedMeta.osmId ?? preservedMeta.osm_id ?? null
      );

      if (oldUid !== newMesh.uniqueId) {
        this.fieldDomainStore.updateObstacle(rowId, {
          meshId: newMesh.uniqueId,
          ownerMeshId: newMesh.uniqueId,
        } as any);
      }
    }

    try {
      building.dispose();
    } catch {
      /* ignore */
    }

    if (wasEditing) {
      this.phase2AttachGizmo(newMesh);
    }

    return newMesh;
  }

  /** footprint 不可用時的後備：以底部 pivot 縮放高度與長寬、套用角度 */
  private applyExtrudedBuildingRowScaleFallback(
    row: ObstacleFieldRow,
    building: AbstractMesh,
    startHeight: number,
    targetHeight: number
  ): void {
    if (!building.metadata) {
      building.metadata = {};
    }
    if (!building.metadata.fieldSyncBaseDepth) {
      this.refreshMeshWorldBounds(building);
      const bounds = this.getWorldBoundsInfo(building);
      const sy = Math.max(building.scaling?.y ?? 1, 0.0001);
      building.metadata.fieldSyncBaseDepth = Math.max(0.1, bounds.sizeY / sy);
    }

    const baseDepth = Number(building.metadata.fieldSyncBaseDepth) || 1;
    const nextScaleY = targetHeight / baseDepth;
    if (Number.isFinite(nextScaleY)) {
      building.scaling.y = Math.max(0.01, nextScaleY);
    }

    this.refreshMeshWorldBounds(building);
    const currentRotationY = building.rotation?.y ?? 0;
    if (building.rotation) {
      building.rotation.y = 0;
      building.computeWorldMatrix?.(true);
    }

    const bounds = this.getWorldBoundsInfo(building);
    if (!building.metadata.fieldSyncRefBounds) {
      building.metadata.fieldSyncRefBounds = {
        sizeX: bounds.sizeX || 1,
        sizeY: bounds.sizeY || 1,
        sizeZ: bounds.sizeZ || 1,
      };
      building.metadata.fieldSyncBaseScale = {
        x: building.scaling.x,
        y: building.scaling.y,
        z: building.scaling.z,
      };
    }

    const ref = building.metadata.fieldSyncRefBounds;
    const base = building.metadata.fieldSyncBaseScale ?? {
      x: building.scaling.x,
      y: building.scaling.y,
      z: building.scaling.z,
    };
    const rowLength = Math.max(Number(row.length ?? ref.sizeX), 0.1);
    const rowWidth = Math.max(Number(row.width ?? ref.sizeZ), 0.1);
    const nextScaleX = base.x * (rowLength / (ref.sizeX || 1));
    const nextScaleZ = base.z * (rowWidth / (ref.sizeZ || 1));

    building.scaling.x = Number.isFinite(nextScaleX) ? Math.max(0.01, nextScaleX) : building.scaling.x;
    building.scaling.z = Number.isFinite(nextScaleZ) ? Math.max(0.01, nextScaleZ) : building.scaling.z;

    const angleRadians =
      typeof row.angle === 'number' && Number.isFinite(row.angle)
        ? (row.angle * Math.PI) / 180
        : currentRotationY;
    if (building.rotation) {
      building.rotation.y = angleRadians;
    }

    this.alignObstacleBottomToWorldY(building, startHeight);

    const targetCenter = this.floorRowToSceneWorld(Number(row.x), Number(row.y), 0);
    this.refreshMeshWorldBounds(building);
    const afterBounds = this.getWorldBoundsInfo(building);
    const moveNode = this.resolveGizmoMoveNodeForOwner(building);
    moveNode.position.x += targetCenter.x - afterBounds.centerX;
    moveNode.position.z += targetCenter.z - afterBounds.centerZ;

    this.applyObstacleColorToScene(building, row.color);
  }

  /**
   * ExtrudePolygon 建物：依 row 的 startHeight / height / x / y / length / width / angle 重建擠出 mesh，
   * 不走 primitive 的位移/縮放公式以免 footprint 歪斜。
   */
  private applyExtrudedBuildingRowToScene(
    row: ObstacleFieldRow,
    target: AbstractMesh
  ): void {
    const building = this.resolveBuildingObstacleMesh(target) ?? target;
    if (!(building instanceof AbstractMesh) || (building as any).isDisposed?.()) return;

    this.detachBuildingGizmoAnchor(building);

    const startHeight = Number(row.startHeight ?? 0);
    const targetHeight = Math.max(0.1, Number(row.height ?? 1));

    let sceneVerts = this.resolveBuildingFootprintSceneVertices(row, building);
    if (sceneVerts.length < 3) {
      this.applyExtrudedBuildingRowScaleFallback(row, building, startHeight, targetHeight);
      console.warn('[FieldSceneSync][Building] footprint missing, used scale fallback', {
        rowId: row.id,
        mesh: building.name,
      });
      return;
    }

    this.captureBuildingFootprintBaseline(building, row, sceneVerts);
    sceneVerts = this.transformBuildingFootprintFromRow(row, building);
    if (sceneVerts.length < 3) {
      this.applyExtrudedBuildingRowScaleFallback(row, building, startHeight, targetHeight);
      console.warn('[FieldSceneSync][Building] footprint transform failed, used scale fallback', {
        rowId: row.id,
      });
      return;
    }

    const newMesh = this.replaceExtrudedBuildingMesh(
      building,
      row,
      sceneVerts,
      targetHeight,
      startHeight
    );

    if (!newMesh) {
      this.applyExtrudedBuildingRowScaleFallback(row, building, startHeight, targetHeight);
      console.warn('[FieldSceneSync][Building] rebuild failed, used scale fallback', {
        rowId: row.id,
      });
      return;
    }

    this.applyObstacleColorToScene(newMesh, row.color);

      }

  private beginGizmoScaleBottomPreservation(
    owner: AbstractMesh,
    attachedMesh: AbstractMesh
  ): void {
    const preserveOwner = this.resolveBuildingObstacleMesh(owner) ?? owner;
    this.gizmoScalePreserveOwner = preserveOwner;
    this.gizmoScaleAttachedMesh = attachedMesh;
    this.refreshMeshWorldBounds(preserveOwner);
    this.gizmoScalePreserveMinY = this.getWorldBoundsInfo(preserveOwner).minY;
  }

  private preserveGizmoScaleBottomY(): void {
    if (
      this.gizmoScalePreserveMinY == null ||
      !this.gizmoScalePreserveOwner ||
      !this.gizmoScaleAttachedMesh
    ) {
      return;
    }

    this.refreshMeshWorldBounds(this.gizmoScalePreserveOwner);
    const currentMinY = this.getWorldBoundsInfo(this.gizmoScalePreserveOwner).minY;
    const deltaY = this.gizmoScalePreserveMinY - currentMinY;
    if (!Number.isFinite(deltaY) || Math.abs(deltaY) < 1e-6) {
      return;
    }

    this.gizmoScaleAttachedMesh.position.y += deltaY;
    this.refreshMeshWorldBounds(this.gizmoScalePreserveOwner);
  }

  private endGizmoScaleBottomPreservation(): void {
    this.gizmoScalePreserveMinY = null;
    this.gizmoScalePreserveOwner = null;
    this.gizmoScaleAttachedMesh = null;
  }

  // ===== [PROPERTIES:MESH_TRANSFORM_UPDATE] =====
  // Purpose: Update mesh properties in real-time
  // ==========================================
  updateMeshTransform(
    property: 'scale' | 'scaleX' | 'scaleY' | 'scaleZ' | 'height' | 'rotationX' | 'rotationY' | 'rotationZ',
    value: number,
    _unused1?: any,
    _unused2?: any
  ): void {
    if (!this.guardEditWrite('updateMeshTransform')) return;
    const editMesh = this.getPropertiesEditMesh();
    if (!editMesh) {
      console.warn('[updateMeshTransform] No mesh selected');
      return;
    }

    // ✅ [OWNER_RESOLUTION] Get transform target (owner for GLB children)
    const targetMesh = this.getTransformTargetMesh(editMesh);

    // OSM buildings must not be snapped to ground (they have their own base height)
    const targetMeta = (targetMesh as any)?.metadata ?? {};
    const targetIsBuilding =
      targetMeta.type === 'building' ||
      (targetMeta.isBuildingObstacle === true) ||
      targetMeta.osmId != null;
    const obstacleRow = targetMeta?.fieldRowId
      ? this.fieldDomainStore.snapshot.obstacles.find((r) => r.id === targetMeta.fieldRowId)
      : null;
    
    
    try {
      switch (property) {
        case 'scale':
          targetMesh.scaling.x = Math.max(0.1, value);
          targetMesh.scaling.y = Math.max(0.1, value);
          targetMesh.scaling.z = Math.max(0.1, value);
          if (!targetIsBuilding) {
            if (obstacleRow) {
              this.alignObstacleMeshToRowBottom(targetMesh, obstacleRow);
            } else {
              this.alignToGround(targetMesh, this.getObstacleGroundSurfaceY());
            }
          }
          break;

        case 'scaleX':
        case 'scaleY':
        case 'scaleZ':
          if (this.isUniformScaleOnlyOwner(targetMesh)) {
            const uniform = Math.max(0.1, value);
            targetMesh.scaling.x = uniform;
            targetMesh.scaling.y = uniform;
            targetMesh.scaling.z = uniform;
          } else if (property === 'scaleX') {
            targetMesh.scaling.x = Math.max(0.1, value);
          } else if (property === 'scaleY') {
            targetMesh.scaling.y = Math.max(0.1, value);
          } else {
            targetMesh.scaling.z = Math.max(0.1, value);
          }
          if (!targetIsBuilding) {
            if (obstacleRow) {
              this.alignObstacleMeshToRowBottom(targetMesh, obstacleRow);
            } else {
              this.alignToGround(targetMesh, this.getObstacleGroundSurfaceY());
            }
          }
          break;

        case 'height':
          targetMesh.position.y = Math.max(0, value);
          if (!targetIsBuilding) {
            targetMesh.computeWorldMatrix(true);
          }
          break;

        case 'rotationX':
          // Convert degrees to radians
          const radX = value * (Math.PI / 180);
          targetMesh.rotation.x = radX;
                    break;

        case 'rotationY':
          // Convert degrees to radians
          const radY = value * (Math.PI / 180);
          targetMesh.rotation.y = radY;
                    break;

        case 'rotationZ':
          // Convert degrees to radians
          const radZ = value * (Math.PI / 180);
          targetMesh.rotation.z = radZ;
                    break;
      }

      const syncReason: 'position' | 'rotation' | 'scale' | 'manual' =
        property === 'rotationX' || property === 'rotationY' || property === 'rotationZ'
          ? 'rotation'
          : property === 'scale' || property === 'scaleX' || property === 'scaleY' || property === 'scaleZ'
            ? 'scale'
            : 'position';
      this.syncSelectedSceneObjectToFieldStore(syncReason);

    } catch (error) {
      console.error('[updateMeshTransform] Error updating mesh:', error);
    }
  }

  // ===== [CANVAS_CLICK:HANDLER] =====
  // Purpose: Close menu when clicking outside (disabled in properties mode)
  // ====================================
  onCanvasClick(): void {
    if (!this.isEditMode()) return;
    // ✅ [LOCK] Completely block any action when properties mode is active
    if (this.isPropertiesMode) {
            return;
    }
    
    // ✅ [TRANSACTION] Do NOT auto-close when in properties editing mode
    // User must explicitly click Confirm or Cancel buttons
    if (this.isMenuVisible && !this.isPropertiesMode) {
      this.closeContextMenu();
    }
  }

  // -------------------- Phase 4: Left Sidebar → Placement Mode (Shape Buttons) --------------------
  // Template 會呼叫 onShapeButtonClick(shapeId)。
  // 這裡：基本物件(box/sphere/cylinder) + 觀測區域 + 自訂分區 + 天線(antenna/das_antenna)
  onShapeButtonClick(shapeId: string): void {
    if (!this.guardEditWrite('onShapeButtonClick')) return;
    // Stage gate
    if (this.stage !== 'edit') {
            return;
    }

    // Toggle: clicking the active button again cancels placement mode
    if (this.phase4PendingItemId === shapeId && this.placementMode !== 'none') {
      this.placementMode = 'none';
      this.phase4PendingItemId = null;
      this.phase4SingleShot = null;
      return;
    }

    // Phase 2：進入放置前先退出 gizmo（避免 click-chain 殘留）
    if (this.phase2EditingOwner) {
      this.phase2ExitEditing();
    }

    // Single-shot safety: changing mode cancels any pending click intent
    this.phase4SingleShot = null;

    // 記住使用者點的 item
    this.phase4PendingItemId = shapeId;

    // 分流：你若有更精準的 id 規則，可之後再改（目前用命名包含判斷，最不侵入）
    const id = (shapeId || '').toLowerCase();

    if ((id === 'ris_panel' || id === 'ris_placeable') && !this.auth.canUseRis()) {
      this.placementMode = 'none';
      this.phase4PendingItemId = null;
      this.phase4SingleShot = null;
      console.warn('[RIS][License] placement blocked by enable_ris=0');
      return;
    }

    // DAS 天線
    if (id === 'das_antenna') {
      this.placementMode = 'antenna';
      this.phase4PendingItemId = 'das_antenna';
    }
    // 標準天線與可放置基站位置
    else if (id === 'antenna_1' || id === 'antenna_placeable') {
      this.placementMode = 'antenna';
    }
    // RIS 智慧反射面板與可放置RIS位置
    else if (id === 'ris_panel' || id === 'ris_placeable') {
      this.placementMode = 'ris';
    }
    // 終端
    else if (id.includes('phone') || id.includes('terminal')) {
      this.placementMode = 'terminal';
    }
    // observe / observation 走觀測區域
    else if (id.includes('observe') || id.includes('observation')) {
      this.placementMode = 'observeZone';
    }
    // zone / partition 走自訂分區
    else if (id.includes('zone') || id.includes('partition')) {
      this.placementMode = 'customZone';
    }
    // 景觀（樹木等）
    else if (id.includes('tree') || id.includes('landscape')) {
      this.placementMode = 'landscape';
    }
    // 其餘視為 primitive：box/sphere/cylinder
    else {
      this.placementMode = 'obstacle';
    }

    
    
    // Entering placement mode should cancel Phase 2 click-chain
    this.phase2LastClickAt = 0;
    this.phase2LastClickPickId = null;
    this.phase2SelectedOwner = null;
  }

  // -------------------- End Phase 4: Shape Buttons --------------------
  // ===== [EXPORT] GLB + Project JSON (recommended) =====
  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  private buildProjectMetaJson(): any {
    const scene = this.scene;
    if (!scene) return null;

    // 只序列化你關心的「可恢復功能」資料：
    // - 元件：antenna / terminal / ris / obstacle ...
    // - 建築：building（含 OSM id/高度/自訂參數）
    // - 地圖：bbox / reference point（若你有 commit）
    const meshes = (scene.meshes ?? [])
      .filter((m: any) => !!m && !m.isDisposed?.())
      .map((m: any) => ({
        uniqueId: m.uniqueId,
        name: m.name,
        position: m.position ? { x: m.position.x, y: m.position.y, z: m.position.z } : null,
        rotation: m.rotation ? { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z } : null,
        scaling: m.scaling ? { x: m.scaling.x, y: m.scaling.y, z: m.scaling.z } : null,
        metadata: m.metadata ?? null,
      }));

    return {
      version: 1,
      exportedAtISO: new Date().toISOString(),
      projectName: this.sceneName ?? 'project',
      meshes,
      // TODO: 若你有 committed bbox/referencePoint，應該也一起存：
      // map: { bbox: ..., referencePoint: ... }
    };
  }

  private shouldExportNode(node: any): boolean {
    const name = (node?.name ?? '') as string;

    // 避免把「射線」也匯出進 GLB（不影響 B1-7）
    if (name.includes('signal_heat_ray')) return false;

    // 避免把 gizmo / helper 匯出
    if (name.toLowerCase().includes('gizmo')) return false;

    return true;
  }

  async exportProjectAsGlbAndJson(): Promise<void> {
    const baseName = this.resolveExportBaseName();
    await this.exportSceneAsGlb();

    const meta = this.buildProjectMetaJson();
    if (!meta) return;

    const metaBlob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
    this.downloadBlob(metaBlob, `${baseName}.project.json`);
      }

  // =====================
  // DEBUG Flag
  // =====================
  private readonly DEBUG_STAY_IN_EDITSCENE = true;
  private readonly DEBUG_HEATMAP = false;
  private readonly BUILDING_DEFAULT_MATERIAL_ID = 2;
  private readonly BUILDING_DEFAULT_MATERIAL_NAME = 'Reinforced concrete';
  /** 與 map-generator OSM 建物視覺一致 */
  private readonly OSM_BUILDING_DIFFUSE = new Color3(0.75, 0.75, 0.78);
  private readonly OSM_BUILDING_EMISSIVE = new Color3(0.12, 0.12, 0.12);
  private readonly OSM_BUILDING_COLOR_HEX = '#bfc0c7';
  /** 點選時優先於 OSM 建物（讓建物內的 UE / 基站可被選到） */
  private readonly INTERACTION_PICK_PRIORITY: string[] = [
    'terminal',
    'ue',
    'antenna',
    'existingBs',
    'antenna_placeable',
    'candidateBs',
    'ris',
    'intelligentPanel',
    'ris_placeable',
    'candidateRis',
    'observeZone',
    'observe',
    'customZone',
    'zone',
    'obstacle',
    'landscape',
    'building',
  ];


  // --- loading overlay ---
  private setLoading(on: boolean, message = '載入中...'): void {
    this.loading = on;
    this.loadingMessage = message || '載入中...';

    if (on) {
      this.loadingError = false;
      this.loadingErrorMessage = '';
    }
  }

  // --- 新增：左側面板所需的按鈕清單 ---
  public primitiveShapes = [
    { id: 'box', label: '立方體', icon: 'assets/icons/square3Dbtn.png' },
    { id: 'cylinder', label: '圓柱體', icon: 'assets/icons/cylinder3Dbtn.png' }
  ];

  public landscapeShapes = [
    { id: 'tree', label: '樹木', icon: 'assets/icons/tree3Dbtn.png' },
  ];

  public antennaShapes = [
    { id: 'antenna_1', label: '5G基站', icon: 'assets/icons/basestation3Dbtn.png' },
    { id: 'das_antenna', label: 'WiFi AP', icon: 'assets/icons/basestation3Dbtn.png' },
    { id: 'ris_panel', label: '智慧反射面板', icon: 'assets/icons/ris3Dbtn.png' },
    { id: 'antenna_placeable', label: '可放置基站位置', icon: 'assets/icons/candidateBs3Dbtn.png' },
    { id: 'ris_placeable', label: '可放置RIS位置', icon: 'assets/icons/candidateRis3Dbtn.png' }
  ];
  
  public goalMode: GoalMode = 'simulation';
  /** 規劃目標面板會被 *ngIf 卸掉，回來時用這份快照還原，避免跳回模擬模式。 */
  planningGoalSnapshot: any = null;

  /** 依專案網路種類（新建專案／場域設定）判斷是否可放置該基站元件 */
  private isAntennaShapeAllowedForNetwork(shapeId: string): boolean {
    const id = String(shapeId ?? '').toLowerCase();
    if (id !== 'antenna_1' && id !== 'das_antenna') {
      return true;
    }
    const network = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    if (id === 'antenna_1') {
      return is5gPathLossEnabled(network);
    }
    return isWifiPathLossEnabled(network);
  }

  private cancelBsPlacementIfNotAllowedForNetwork(): void {
    const pending = this.phase4PendingItemId;
    if (!pending || this.isAntennaShapeAllowedForNetwork(pending)) {
      return;
    }
    this.placementMode = 'none';
    this.phase4PendingItemId = null;
    this.phase4SingleShot = null;
  }

  private syncCommittedNetworkSettingsFromState(): void {
    this.committedNetworkType = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    this.committedFiveGBand = String(this.fieldSettingsState.band ?? '');
    this.committedWifiBand = String(this.fieldSettingsState.wifiBand ?? '');
    this.committedPathLossModel = {
      ...(this.fieldSettingsState.defaultPathLossModel ??
        buildDefaultPathLossModelForNetwork(this.committedNetworkType)),
    };
  }

  private revertNetworkTypeSettingsToCommitted(): void {
    this.fieldSettingsState.networkType = this.committedNetworkType;
    this.fieldSettingsState.band = this.committedFiveGBand;
    this.fieldSettingsState.wifiBand = this.committedWifiBand;
    this.fieldSettingsState.defaultPathLossModel = { ...this.committedPathLossModel };
    this.cdr.detectChanges();
  }

  /** 與目前網路種類不相符的既有基站／AP */
  private collectExistingBsNotAllowedForNetwork(
    network: ProjectNetworkType
  ): Array<{ id: string; owner: AbstractMesh | TransformNode | null }> {
    const allow5g = is5gPathLossEnabled(network);
    const allowWifi = isWifiPathLossEnabled(network);
    const rows = this.fieldDomainStore.snapshot?.existingBs ?? [];
    const out: Array<{ id: string; owner: AbstractMesh | TransformNode | null }> = [];

    for (const row of rows) {
      const isWifi = isWifiExistingBsProtocol(row.protocol);
      if ((isWifi && allowWifi) || (!isWifi && allow5g)) {
        continue;
      }
      const owner = this.findSceneOwnerByFieldRow('existingBs', row.id);
      out.push({ id: row.id, owner: owner as any });
    }
    return out;
  }

  private removeExistingBsNotAllowedForNetwork(
    targets: Array<{ id: string; owner: AbstractMesh | TransformNode | null }>
  ): void {
    for (const target of targets) {
      if (target.owner) {
        this.deleteSceneObjectByOwner(target.owner);
      } else {
        this.fieldDomainStore.removeExistingBs?.(target.id);
        this.unregisterSceneObjectByRowId(target.id);
      }
    }
  }

  private applyFieldNetworkTypeSideEffects(network: ProjectNetworkType): void {
    this.cancelBsPlacementIfNotAllowedForNetwork();

    // 已回到編輯頁時：只處理基站放置／清單，不要重啟結果頁 heatmap／上方工具列
    // （否則 completeCalcResult 仍在會 flash banner + heatmap，滑鼠移動後又被 edit mode 清掉）
    if (this.isEditMode()) {
      return;
    }

    if (!this.isSimulationDone && !this.completeCalcResult && !this.lastCompleteCalcResult) {
      return;
    }

    const targetProtocol = this.resultProtocolFromNetworkType(network);
    if (!this.resultProtocolOptions.includes(targetProtocol)) {
      return;
    }

    if (this.resultProtocol !== targetProtocol) {
      this.onResultProtocolChange(targetProtocol);
      return;
    }

    this.hideHeatmapTooltip();
    this.clearHeatmapRenderCache();
    void this.rerenderHeatmapByCurrentControls();
  }
  
  public get visibleAntennaShapes() {
    const allowedByLicense = this.antennaShapes.filter((shape) => {
      const id = String(shape.id ?? '').toLowerCase();
      if (!this.auth.canUseRis() && (id === 'ris_panel' || id === 'ris_placeable')) {
        return false;
      }
      return this.isAntennaShapeAllowedForNetwork(shape.id);
    });

    if (this.goalMode === 'planning') {
      return allowedByLicense;
    }
    return allowedByLicense.filter(
      (shape) => shape.id !== 'antenna_placeable' && shape.id !== 'ris_placeable'
    );
  }

  public terminalShapes = [{ id: 'phone', label: '行動終端', icon: 'assets/icons/phone3Dbtn.png' }];
  public observeShapes = [{ id: 'observe_rect', label: '觀測區', icon: 'assets/icons/observe.svg' }];
  public zoneShapes = [{ id: 'zone_rect', label: '自訂分區', icon: 'assets/icons/area.svg' }];

  // ===== [B1:RESULT_SERVICE] =====
  public readonly resultService = inject(ResultDataService);

  private isEditMode(): boolean {
    return this.resultService.viewMode() === 'edit';
  }

  private guardEditWrite(op: string): boolean {
    if (this.isEditMode()) return true;
        return false;
  }

  // ===== [B1:SIGRAY_MESH_CACHE] =====
  // Cache GreasedLine meshes created by drawSignalRays() so we can dispose them when back to edit.
  private __signalRayMeshes: any[] = [];

  // ===== [SIGRAY:P4.3:STATE] =====
  // Purpose: Keep references to last rendered ray lines for cleanup.
  // =================================
  private __sigRayLineMeshes: Mesh[] = [];
  private __rayTracingLineMeshes: Mesh[] = [];
  /** 熱力圖之後才畫，但保留建築物深度，射線不會被半透明熱力圖染色。 */
  private readonly RAY_TRACING_RENDERING_GROUP = 1;
  /** 射線在螢幕上約維持 2×RAY_TUBE_RADIUS_PX 像素寬，遠看最粗不超過原本的 0.55 m。 */
  private readonly RAY_TUBE_RADIUS_PX = 1.5;
  private readonly RAY_TUBE_MIN_RADIUS_M = 0.02;
  private readonly RAY_TUBE_MAX_RADIUS_M = 0.55;
  private readonly RAY_TUBE_SEGMENT_M = 8;
  private rayTubeWidthCameraState: { position: Vector3; screenH: number } | null = null;

  // ===== [RIGHT_CLICK_MENU:STATE] =====
  // Purpose: Manage context menu visibility and position
  // ====================================
  isMenuVisible: boolean = false;
  menuPosition = { x: 0, y: 0 };
  selectedMesh: AbstractMesh | null = null;
  /** Scene root for gizmo / picking; shared with phase2 gizmo flow (do not add a second owner ref). */
  selectedOwner: TransformNode | AbstractMesh | null = null;
  /** Field panel card selection; cleared when gizmo detaches. */
  private selectedFieldCard: FieldCardSelectPayload | null = null;
  private ctxMenuTargetMesh: import('@babylonjs/core').AbstractMesh | null = null;
  private ctxMenuTargetUniqueId: number | null = null;
  isCurrentlyRightClick: boolean = false; // Track right-click state globally
  isPropertiesMode: boolean = false; // Track if we're in properties editing mode
  /** 參數調整開啟當下的物件。點空白或旋轉視角時不改這份目標。 */
  private propertiesLockedMesh: AbstractMesh | null = null;
  private propertiesLockedDisplayId = '';
  private propertiesLockedRowId: string | null = null;
  private propertiesLockedKind: ContextMenuKind | null = null;
  isDraggingMenu: boolean = false;
  menuDragOffset = { x: 0, y: 0 };
  private menuMouseMoveListener = (event: MouseEvent) => this.onMenuMouseMove(event);
  private menuMouseUpListener = (event: MouseEvent) => this.onMenuMouseUp(event);

  private readonly contextMenuItemsByKind: Record<ContextMenuKind, ContextMenuItem[]> = {
    obstacle: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'material', label: '材質設定' },
    ],
    existingBs: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'duplicate', label: '複製' },
      { id: 'bsParams', label: '基站參數' },
      { id: 'antennaParams', label: '天線參數' },
      { id: 'addAntenna', label: '新增天線' },
    ],
    ris: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'risParams', label: 'RIS參數' },
    ],
    candidateBs: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'antennaParams', label: '天線參數' },
    ],
    candidateRis: [
      { id: 'delete', label: '刪除' },
      { id: 'properties', label: '位置設定' },
      { id: 'risParams', label: '參數設定' },
    ],
    ue: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'rxPower', label: '接收功率' },
    ],
    observe: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
    ],
    zone: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'zonePathLossModel', label: '分區衰減模型設定' },
    ],
  };
  
  // ===== [PROPERTIES:SNAPSHOT] =====
  // Purpose: Store initial transform state for cancel operation
  // ====================================
  private initialTransform: {
    position: Vector3;
    rotation: Vector3;
    scaling: Vector3;
  } | null = null;

  // ===== [SIMULATION:STATE] =====
  // Purpose: Track simulation progress and results
  // ====================================
  isSimulationDone: boolean = false;                    // 熱力圖控制工具列顯示標誌
  simulationGrid: Vector3[] = [];                       // 空間格點座標
  gridDataBuffer: Float32Array | null = null;          // SINR 運算結果
  private readonly GRID_MAX_POINTS = 50000;             // 性能限制：最多 50,000 個格點

  // ===== [HEATMAP:PLANE_MANAGEMENT] =====
  // Purpose: Manage heatmap plane rendering and interaction
  // ============================================
  private heatmapPlane: Mesh | null = null;            // 熱力圖平面 Mesh
  private heatmapTexture: DynamicTexture | null = null;// 動態紋理
  private heatmapDynTexture?: DynamicTexture;          // ✅ 新增：獨立的 DynamicTexture 參考
  private heatmapTexW = 512;                            // ✅ 新增：紋理寬度
  private heatmapTexH = 512;                            // ✅ 新增：紋理高度
  heatmapSliceHeight: number = 1.5;                     // 切片高度（預設 1.5m）
  heatmapMinValue: number = 0;                         // 色階最小值（SINR 預設 0dB）
  heatmapMaxValue: number = 30;                        // 色階最大值（SINR 預設 30dB）
  heatmapCurrentMode: string = 'sinr';                  // 當前顯示模式：'sinr' | 'rsrp' | 'coverage'

  // ✅ 目前 heatmap 模式（與 banner 同步）
  heatmapMode: DistributionMode = 'sinr';

  resultProtocol: ResultProtocolKey = '5G';
  resultProtocolOptions: ResultProtocolKey[] = ['5G'];
  bannerDynamicRange: DynamicRange = { min: 0, max: 28.9 };
  computeEngineMode: ComputeEngineMode = 'pathLoss';

  get showRayTracingBannerOption(): boolean {
    return this.auth.canUseRayTracing();
  }

  get rayTracingResultAvailable(): boolean {
    const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
    return isRayTracingOutputAvailable(result);
  }

  get rayTracingDisabledHint(): string {
    return '此任務無射線追蹤結果';
  }

  get rayTracingOutputForPanel(): Record<string, unknown> | null {
    return getRayTracingOutput(this.lastCompleteCalcResult ?? this.completeCalcResult);
  }

  // ===== PDF report =====
  private readonly reportPdfService = inject(ReportPdfService);
  reportGenerating = false;
  reportProgressText = '';

  private readonly REPORT_MODE_LABELS: Record<DistributionMode, string> = {
    sinr: '訊號品質',
    coverage: '訊號覆蓋',
    rsrp: '訊號強度',
    ul_rate: '上行傳輸速率',
    dl_rate: '下行傳輸速率',
  };

  async onDownloadReport(): Promise<void> {
    if (this.reportGenerating) return;
    const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
    if (!result || !this.rightSidebarRef?.buildReportSnapshot) {
      this.alertService.error('尚無運算結果，無法產生報告');
      return;
    }

    this.reportGenerating = true;
    this.setReportProgress(0);
    // Let the button render its busy state before the synchronous data pass.
    await new Promise((resolve) => setTimeout(resolve, 30));

    try {
      const protocols = [...this.resultProtocolOptions];
      const includeRay = this.showRayTracingBannerOption && this.rayTracingResultAvailable;
      const snapshot: ReportPanelSnapshot = this.rightSidebarRef.buildReportSnapshot(protocols);
      if (!includeRay) snapshot.ray = null;

      const heatmapSets = this.collectReportHeatmapSets(result, protocols, includeRay);
      const fieldObjects = this.collectReportFieldObjects(result);
      this.setReportProgress(0.03);

      await this.captureReportSceneImages(heatmapSets, (ratio) =>
        this.setReportProgress(0.03 + ratio * 0.47)
      );

      const doc = await buildReportDocument(
        {
          projectName: this.fieldSettingsState.projectName || this.sceneName || '',
          generatedAt: new Date(),
          snapshot,
          heatmapSets,
          fieldObjects,
        },
        this.reportPdfService,
        (ratio) => this.setReportProgress(0.5 + ratio * 0.15)
      );
      await this.reportPdfService.generatePdf(doc, (ratio) =>
        this.setReportProgress(0.65 + ratio * 0.35)
      );
    } catch (err) {
      console.error('[Report] generation failed', err);
      this.alertService.error('報告產生失敗，請稍後再試');
    } finally {
      this.reportGenerating = false;
      this.reportProgressText = '';
      this.cdr.detectChanges();
    }
  }

  private setReportProgress(ratio: number): void {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    this.reportProgressText = `產生中 ${pct}%`;
    this.cdr.detectChanges();
  }

  private readonly REPORT_OBLIQUE_SIZE = { width: 1600, height: 1000 };
  private readonly REPORT_TOP_WIDTH = 1600;
  /** Oblique camera tilt from straight down; viewed from the field's south edge looking north. */
  private readonly REPORT_OBLIQUE_TILT_RAD = (38 * Math.PI) / 180;
  /** Report-only meshes use this bit so the user's camera (mask 0x0FFFFFFF) never sees them. */
  private readonly REPORT_LAYER_MASK = 0x10000000;

  /**
   * Renders every heatmap layer off-screen: a report-only heatmap plane plus two capture
   * cameras (top-down orthographic, oblique perspective) drawing into render targets.
   * The live heatmap, camera and controls are never touched, so the screen does not flicker.
   */
  private async captureReportSceneImages(
    sets: ReportHeatmapSet[],
    onProgress: (ratio: number) => void
  ): Promise<void> {
    const scene = this.scene;
    const floor = this.floorMesh;
    if (!scene || !floor) return;

    const total = sets.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.layers.length, 0), 0);
    if (total === 0) return;

    floor.computeWorldMatrix(true);
    const bb = floor.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld.clone();
    const max = bb.maximumWorld.clone();
    const floorW = Math.max(1, max.x - min.x);
    const floorD = Math.max(1, max.z - min.z);
    const center = new Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);

    const plane = MeshBuilder.CreateGround('reportHeatmapPlane', { width: floorW, height: floorD }, scene);
    plane.position.set(center.x, min.y, center.z);
    plane.layerMask = this.REPORT_LAYER_MASK;
    plane.isPickable = false;
    plane.setEnabled(false);
    const mat = new StandardMaterial('reportHeatmapMat', scene);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.85;
    mat.useAlphaFromDiffuseTexture = true;
    mat.specularColor = new Color3(0, 0, 0);
    plane.material = mat;

    const top = this.buildReportTopCapture(scene, center, floorW, floorD, min.y);
    const oblique = this.buildReportObliqueCapture(scene, center, min, max);
    const clear = new Color4(0.95, 0.96, 0.97, 1);
    top.rtt.clearColor = clear;
    oblique.rtt.clearColor = clear;

    let done = 0;
    try {
      for (const set of sets) {
        const topLabels = this.projectReportLabels(top.camera, top.width, top.height, set.overlay);
        const obliqueLabels = this.projectReportLabels(
          oblique.camera,
          this.REPORT_OBLIQUE_SIZE.width,
          this.REPORT_OBLIQUE_SIZE.height,
          set.overlay
        );

        for (const group of set.groups) {
          for (const layer of group.layers) {
            let tex: DynamicTexture | null = null;
            try {
              const heatCanvas = buildHeatmapCanvas(layer);
              if (!heatCanvas) continue;
              tex = new DynamicTexture(
                'reportHeatmapTex',
                heatCanvas,
                scene,
                false,
                layer.smooth ? Texture.BILINEAR_SAMPLINGMODE : Texture.NEAREST_SAMPLINGMODE
              );
              tex.update(true);
              tex.hasAlpha = true;
              tex.wrapU = Texture.CLAMP_ADDRESSMODE;
              tex.wrapV = Texture.CLAMP_ADDRESSMODE;
              mat.diffuseTexture = tex;
              mat.emissiveTexture = tex;
              plane.position.y = layer.sliceHeight + 0.03;

              const topCanvas = await this.renderReportTarget(top.rtt, plane, top.width, top.height);
              const obliqueCanvas = await this.renderReportTarget(
                oblique.rtt,
                plane,
                this.REPORT_OBLIQUE_SIZE.width,
                this.REPORT_OBLIQUE_SIZE.height
              );
              if (topCanvas && obliqueCanvas) {
                const composed = composeSceneHeatmapImage(
                  [
                    { title: '俯瞰圖', canvas: topCanvas, labels: topLabels },
                    { title: '斜視圖', canvas: obliqueCanvas, labels: obliqueLabels },
                  ],
                  layer
                );
                layer.sceneImageDataUrl = composed.dataUrl;
                layer.sceneImageAspect = composed.aspect;
              }
            } catch (err) {
              console.warn('[Report] off-screen render failed, falling back to 2D figure', err);
            } finally {
              mat.diffuseTexture = null;
              mat.emissiveTexture = null;
              tex?.dispose();
            }
            done += 1;
            onProgress(done / total);
            // Yield so the page stays responsive between layers.
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
      }
    } finally {
      top.rtt.dispose();
      oblique.rtt.dispose();
      top.camera.dispose();
      oblique.camera.dispose();
      plane.dispose(false, true);
    }
  }

  private buildReportTopCapture(
    scene: Scene,
    center: Vector3,
    floorW: number,
    floorD: number,
    groundY: number
  ): { camera: ArcRotateCamera; rtt: RenderTargetTexture; width: number; height: number } {
    const width = this.REPORT_TOP_WIDTH;
    const height = Math.round(Math.max(500, Math.min(1100, (width * floorD) / floorW)));
    let halfW = (floorW / 2) * 1.04;
    let halfD = (floorD / 2) * 1.04;
    if (height / width > halfD / halfW) halfD = (halfW * height) / width;
    else halfW = (halfD * width) / height;

    const radius = Math.max(floorW, floorD) + 200;
    // beta ≈ 0 looks straight down; alpha = -π/2 keeps field north at the top of the image.
    const camera = new ArcRotateCamera('reportTopCam', -Math.PI / 2, 0.002, radius, center.clone(), scene);
    camera.lowerBetaLimit = null;
    camera.layerMask = 0xffffffff;
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    camera.minZ = 1;
    camera.maxZ = radius + Math.max(200, groundY + 50);
    camera.freezeProjectionMatrix(
      Matrix.OrthoOffCenterLH(-halfW, halfW, -halfD, halfD, camera.minZ, camera.maxZ)
    );

    const rtt = this.createReportRenderTarget(scene, 'reportTopRtt', width, height, camera);
    return { camera, rtt, width, height };
  }

  private buildReportObliqueCapture(
    scene: Scene,
    center: Vector3,
    min: Vector3,
    max: Vector3
  ): { camera: ArcRotateCamera; rtt: RenderTargetTexture } {
    const { width: W, height: H } = this.REPORT_OBLIQUE_SIZE;
    const fov = 0.75;
    const tilt = this.REPORT_OBLIQUE_TILT_RAD;

    const obstacleTops = (this.fieldDomainStore.snapshot?.obstacles ?? []).map(
      (r) => (Number(r.startHeight) || 0) + (Number(r.height) || 0)
    );
    const topY = Math.min(
      max.y + Math.max(3, ...obstacleTops),
      max.y + Math.max(max.x - min.x, max.z - min.z)
    );

    // Closed-form fit: every corner of the field box must fall inside the frustum.
    const forward = new Vector3(0, -Math.cos(tilt), Math.sin(tilt));
    const up = new Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const right = new Vector3(1, 0, 0);
    const tanV = Math.tan(fov / 2);
    const tanH = tanV * (W / H);
    let dist = 1;
    for (const x of [min.x, max.x]) {
      for (const z of [min.z, max.z]) {
        for (const y of [min.y, topY]) {
          const d = new Vector3(x, y, z).subtract(center);
          const along = Vector3.Dot(d, forward);
          dist = Math.max(
            dist,
            Math.abs(Vector3.Dot(d, right)) / tanH - along,
            Math.abs(Vector3.Dot(d, up)) / tanV - along
          );
        }
      }
    }
    dist *= 1.06;

    const camera = new ArcRotateCamera('reportObliqueCam', -Math.PI / 2, tilt, dist, center.clone(), scene);
    camera.lowerBetaLimit = null;
    camera.layerMask = 0xffffffff;
    camera.fov = fov;
    // Tight depth range keeps the depth buffer precise (avoids z-fighting between map and plane).
    camera.minZ = Math.max(0.1, dist * 0.05);
    camera.maxZ = dist * 4;
    camera.freezeProjectionMatrix(Matrix.PerspectiveFovLH(fov, W / H, camera.minZ, camera.maxZ));

    const rtt = this.createReportRenderTarget(scene, 'reportObliqueRtt', W, H, camera);
    return { camera, rtt };
  }

  private createReportRenderTarget(
    scene: Scene,
    name: string,
    width: number,
    height: number,
    camera: Camera
  ): RenderTargetTexture {
    const rtt = new RenderTargetTexture(
      name,
      { width, height },
      scene,
      false,
      true,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      true,
      false,
      false,
      Constants.TEXTUREFORMAT_RGBA,
      false,
      4
    );
    rtt.activeCamera = camera;
    rtt.renderParticles = false;
    rtt.renderSprites = false;
    return rtt;
  }

  /**
   * Visibility changes and the render happen in one synchronous block, so no frame
   * with the altered state ever reaches the screen.
   */
  private async renderReportTarget(
    rtt: RenderTargetTexture,
    plane: Mesh,
    width: number,
    height: number
  ): Promise<HTMLCanvasElement | null> {
    const scene = this.scene;
    if (!scene) return null;
    const excluded = this.collectLiveOnlyMeshes();

    let rendered = false;
    for (let attempt = 0; attempt < 60 && !rendered; attempt++) {
      const restore = this.forceReportObjectsVisible();
      plane.setEnabled(true);
      try {
        rtt.renderList = scene.meshes.filter((m) => !excluded.has(m));
        if (rtt.isReadyForRendering() || attempt === 59) {
          scene.incrementRenderId();
          scene.resetCachedMaterial();
          rtt.render();
          rendered = true;
        }
      } finally {
        plane.setEnabled(false);
        restore();
      }
      if (!rendered) await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    const pixels = await rtt.readPixels();
    rtt.renderList = [];
    if (!pixels) return null;
    return pixelsToCanvas(pixels, width, height);
  }

  /** Live heatmap / ray / debug meshes the report renders must not include. */
  private collectLiveOnlyMeshes(): Set<AbstractMesh> {
    const out = new Set<AbstractMesh>();
    if (this.heatmapPlane) out.add(this.heatmapPlane);
    for (const entry of this.coverageOverlayMap.values()) {
      if (entry?.mesh) out.add(entry.mesh);
    }
    for (const mesh of this.__rayTracingLineMeshes) {
      if (mesh) out.add(mesh as AbstractMesh);
    }
    for (const mesh of this.scene?.meshes ?? []) {
      if (mesh.name === 'reportHeatmapPlane') continue;
      if (mesh.metadata?.type === 'heatmap' || /^heatmap/i.test(mesh.name)) out.add(mesh);
    }
    return out;
  }

  /** Shows terminals / obstacles / antennas regardless of the user's view filters; returns a restore fn. */
  private forceReportObjectsVisible(): () => void {
    const prev = { ...this.viewFilters };
    this.setUeVisible(true);
    this.setObstaclesVisible(true);
    this.setExistingBsVisible(true);
    return () => {
      this.setUeVisible(prev.showTerminals);
      this.setObstaclesVisible(prev.showObstacles);
      this.setExistingBsVisible(prev.showAntennas);
    };
  }

  private projectReportLabels(
    camera: Camera,
    width: number,
    height: number,
    overlay: ReportHeatmapOverlay
  ): ReportSceneLabel[] {
    const transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix());
    const viewport = new Viewport(0, 0, width, height);
    const project = (points: ReportOverlayPoint[], kind: ReportSceneLabel['kind']): ReportSceneLabel[] =>
      points
        .map((p) => {
          const world = this.toSceneVector3FromMath({ x: p.x, y: p.y, z: Number(p.z) || 0 });
          const s = Vector3.Project(world, Matrix.Identity(), transform, viewport);
          return { x: s.x, y: s.y, z: s.z, text: p.label, kind };
        })
        .filter((s) => s.z > 0 && s.z < 1)
        .map(({ x, y, text, kind: k }) => ({ x, y, text, kind: k }));

    return [
      ...(overlay.ue.length <= 40 ? project(overlay.ue, 'ue') : []),
      ...project(overlay.ris, 'ris'),
      ...project(overlay.existingBs, 'existingBs'),
      ...project(overlay.suggestedBs, 'suggestedBs'),
    ];
  }

  /**
   * Heatmap extraction reads resultProtocol / computeEngineMode / heatmapSliceHeight,
   * so they are swapped synchronously here and restored before any re-render can happen.
   */
  private collectReportHeatmapSets(
    result: any,
    protocols: ResultProtocolKey[],
    includeRay: boolean
  ): ReportHeatmapSet[] {
    const saved = {
      protocol: this.resultProtocol,
      engine: this.computeEngineMode,
      slice: this.heatmapSliceHeight,
    };
    const sets: ReportHeatmapSet[] = [];
    try {
      for (const protocol of protocols) {
        this.resultProtocol = protocol;
        this.computeEngineMode = 'pathLoss';
        const set = this.buildReportHeatmapSet(result, protocol, 'pathLoss');
        if (set) sets.push(set);
      }
      if (includeRay && protocols.length > 0) {
        const rayProtocol: ResultProtocolKey = protocols.includes('5G') ? '5G' : protocols[0];
        this.resultProtocol = rayProtocol;
        this.computeEngineMode = 'rayTracing';
        const set = this.buildReportHeatmapSet(result, rayProtocol, 'rayTracing');
        if (set) sets.push(set);
      }
    } catch (err) {
      console.error('[Report] heatmap collection failed', err);
    } finally {
      this.resultProtocol = saved.protocol;
      this.computeEngineMode = saved.engine;
      this.heatmapSliceHeight = saved.slice;
    }
    return sets;
  }

  private buildReportHeatmapSet(
    result: any,
    protocol: ResultProtocolKey,
    engine: ComputeEngineMode
  ): ReportHeatmapSet | null {
    const parsedSlices = this.parseSliceHeightOptionsFromCompleteCalcResult(result);
    const slices = parsedSlices.length > 0 ? parsedSlices : [this.sliceHeight];
    const modes: DistributionMode[] =
      engine === 'rayTracing'
        ? ['sinr', 'rsrp']
        : ['sinr', 'coverage', 'rsrp', 'ul_rate', 'dl_rate'];
    const overlay = this.buildReportHeatmapOverlay(result, protocol);
    const dims = { width: 0, height: 0 };

    const groups: ReportHeatmapModeGroup[] = modes.map((mode) => {
      const layers: ReportHeatmapLayer[] = [];
      for (const slice of slices) {
        this.heatmapSliceHeight = slice;
        layers.push(...this.buildReportHeatmapLayers(result, protocol, engine, mode, slice, overlay.bsLabel, dims));
      }
      return { mode, label: this.REPORT_MODE_LABELS[mode], layers };
    });

    if (groups.every((g) => g.layers.length === 0)) return null;

    const input = result?.input ?? {};
    return {
      protocol,
      engine,
      fieldWidth: dims.width || Number(input.width) || this.fieldSettingsState.length || 1,
      fieldHeight: dims.height || Number(input.height) || this.fieldSettingsState.width || 1,
      overlay,
      groups,
    };
  }

  private buildReportHeatmapLayers(
    result: any,
    protocol: ResultProtocolKey,
    engine: ComputeEngineMode,
    mode: DistributionMode,
    sliceHeight: number,
    bsLabel: string,
    dims: { width: number; height: number }
  ): ReportHeatmapLayer[] {
    const isWifi = protocol === 'Wi-Fi';
    const trackDims = (m: { width: number; height: number }) => {
      if (!dims.width && m.width > 0) dims.width = m.width;
      if (!dims.height && m.height > 0) dims.height = m.height;
    };
    const display = (z: (number | null)[][]) =>
      this.downsampleHeatmapMatrixForDisplay(z, this.MAX_PLOTLY_HEATMAP_CELLS).displayMatrix;

    if (mode === 'coverage') {
      const fromMap = this.buildCoverageHeatmapFromCoverageMap(result);
      if (fromMap) {
        trackDims(fromMap);
        const bsIds = this.collectCoverageBsIds(fromMap.z);
        if (bsIds) {
          return [
            {
              sliceHeight,
              z: display(fromMap.z),
              zmin: -0.5,
              zmax: bsIds.maxId + 0.5,
              colorscale: this.buildDiscreteCoverageBsColorscale(bsIds.maxId, bsIds.uniqueIds),
              smooth: false,
              colorbarTitle: '覆蓋來源',
              discreteTicks: {
                values: [0, ...bsIds.uniqueIds],
                labels: ['無訊號', ...bsIds.uniqueIds.map((id) => `${bsLabel} ${id}`)],
              },
            },
          ];
        }
        return [this.buildReportBinaryCoverageLayer(display(fromMap.z), sliceHeight)];
      }

      const thresholds: Array<[CoverageFilter, string]> = [
        ['rsrp_minus_120', isWifi ? 'RSSI ≥ -120 dBm' : 'RSRP ≥ -120 dBm'],
        ['rsrp_minus_90', isWifi ? 'RSSI ≥ -90 dBm' : 'RSRP ≥ -90 dBm'],
        ['sinr_15', isWifi ? 'SNR ≥ 15 dB' : 'SINR ≥ 15 dB'],
      ];
      const layers: ReportHeatmapLayer[] = [];
      for (const [threshold, label] of thresholds) {
        const cov = this.buildCoverageHeatmapMatrix(result, threshold);
        if (!cov) continue;
        trackDims(cov);
        layers.push({
          ...this.buildReportBinaryCoverageLayer(display(cov.z), sliceHeight),
          variantLabel: `覆蓋門檻 ${label}`,
          coverageThreshold: threshold,
        });
      }
      return layers;
    }

    const metricMode = mode as 'sinr' | 'rsrp' | 'ul_rate' | 'dl_rate';
    let raw: any[][] | null = null;
    let colorbarTitle: string = this.DIST_MODE_META[metricMode].title;
    if (isWifi && metricMode === 'sinr') colorbarTitle = 'SNR (dB)';
    if (isWifi && metricMode === 'rsrp') colorbarTitle = 'RSSI (dBm)';

    if (engine === 'rayTracing') {
      const section = resolveRayTracingHeatmapLegacyRaw(
        result,
        metricMode,
        resolveRayTracingSliceIndex(result, sliceHeight)
      );
      raw = section?.raw ?? null;
      if (section?.title) {
        colorbarTitle = section.unit ? `${section.title} (${section.unit})` : section.title;
      }
    } else {
      raw = this.getBackendHeatmapSourceByMode(result, metricMode, protocol);
      if (metricMode === 'sinr' && !(Array.isArray(raw) && raw.length > 0)) {
        raw = this.pickLegacySinrRawMapFromResult(result);
      }
    }
    if (!Array.isArray(raw) || raw.length === 0) return [];

    const extracted = this.extractBackendHeatmapMatrix(raw, result, engine === 'rayTracing');
    if (!extracted) return [];
    trackDims(extracted);
    const range = this.FIXED_RANGE_BY_MODE[metricMode];
    return [
      {
        sliceHeight,
        z: display(extracted.z),
        zmin: range.min,
        zmax: range.max,
        colorscale: this.DIST_MODE_META[metricMode].colorscale,
        smooth: true,
        colorbarTitle,
      },
    ];
  }

  private buildReportBinaryCoverageLayer(
    z: (number | null)[][],
    sliceHeight: number
  ): ReportHeatmapLayer {
    return {
      sliceHeight,
      z,
      zmin: 0,
      zmax: 1,
      colorscale: this.HM_COLORSCALE_COVERAGE_BINARY,
      smooth: false,
      colorbarTitle: '覆蓋狀態',
      discreteTicks: { values: [0, 1], labels: ['未覆蓋', '覆蓋'] },
    };
  }

  /** Expects resultProtocol to already be set to `protocol`. */
  private buildReportHeatmapOverlay(result: any, protocol: ResultProtocolKey): ReportHeatmapOverlay {
    const isWifi = protocol === 'Wi-Fi';
    const input = result?.input ?? {};
    const out = this.getActiveProtocolOutput(result) ?? {};
    const bsPrefix = isWifi ? 'AP' : 'BS';
    const chosen = isWifi ? out?.chosenApList ?? out?.chosenBsList : out?.chosenBsList;
    const chosenDefault: any[] = (isWifi ? chosen?.defaultAp ?? chosen?.defaultBs : chosen?.defaultBs) ?? [];
    const chosenCandidateRaw = isWifi
      ? chosen?.candidateAp ?? chosen?.candidateBs
      : chosen?.candidateBs;
    const chosenCandidate: any[] = Array.isArray(chosenCandidateRaw)
      ? chosenCandidateRaw
      : this.candidatePoolRows(chosenCandidateRaw);
    const inputDefault: any[] = (isWifi ? input?.apList?.defaultAp : input?.bsList?.defaultBs) ?? [];

    const toPoints = (rows: any[], prefix: string): ReportOverlayPoint[] =>
      (Array.isArray(rows) ? rows : [])
        .map((row, idx) => this.reportPointFromRow(row, prefix, idx))
        .filter((p): p is ReportOverlayPoint => !!p);

    const risRows = [
      ...(input?.risList?.defaultRis ?? []),
      ...(out?.chosenRisList?.candidateRis ?? []),
    ];

    return {
      obstacles: this.collectReportOverlayObstacles(),
      existingBs: toPoints(chosenDefault.length > 0 ? chosenDefault : inputDefault, bsPrefix),
      suggestedBs: toPoints(chosenCandidate, bsPrefix),
      ris: toPoints(risRows, 'RIS'),
      ue: toPoints(input?.ueList ?? [], 'UE'),
      bsLabel: isWifi ? 'AP' : '基站',
    };
  }

  /** candidateBs / candidateAp 是 `{ position: [] }`，不是基站陣列。 */
  private candidatePoolRows(pool: unknown): any[] {
    if (Array.isArray(pool)) return pool;
    if (pool && typeof pool === 'object' && Array.isArray((pool as { position?: unknown }).position)) {
      return (pool as { position: any[] }).position;
    }
    return [];
  }

  private reportPointFromRow(row: any, prefix: string, idx: number): ReportOverlayPoint | null {
    const anchor = this.currentGpsAnchor();
    const sources = [row?.position, row?.coordinate, row?.antenna?.[0]?.position, row];
    let rel: { x: number; y: number; z: number } | null = null;
    for (const source of sources) {
      rel = readRelativeMeters(source, anchor);
      if (rel) break;
    }
    if (!rel || !Number.isFinite(rel.x) || !Number.isFinite(rel.y)) return null;
    const x = rel.x;
    const y = rel.y;
    const z = Number(rel?.z);
    const id = row?.id ?? row?.ID ?? row?.bsID ?? row?.risID ?? idx + 1;
    return { x, y, z: Number.isFinite(z) ? z : 0, label: `${prefix}${id}` };
  }

  private reportObstacleEntities(): Array<{ row: any; entity: Record<string, any> }> {
    const rows = this.fieldDomainStore.snapshot?.obstacles ?? [];
    const out: Array<{ row: any; entity: Record<string, any> }> = [];
    for (const row of rows) {
      try {
        const entity = this.buildStoreTaskObstacleEntityFromRow(row);
        if (entity) out.push({ row, entity });
      } catch (err) {
        console.warn('[Report] skip obstacle', row?.id, err);
      }
    }
    return out;
  }

  private collectReportOverlayObstacles(): ReportOverlayObstacle[] {
    const shapes: ReportOverlayObstacle[] = [];
    for (const { row, entity } of this.reportObstacleEntities()) {
      const anchor = this.currentGpsAnchor();
      const rel = readRelativeMeters(entity['position'], anchor);
      const cx = rel?.x ?? Number(row.x);
      const cy = rel?.y ?? Number(row.y);
      const sx = Number(row.length) || 0;
      const sy = Number(row.width) || 0;
      const shapeId = Number(entity['shape']);
      const footprint = Array.isArray(entity['footprintPoints']) ? entity['footprintPoints'] : [];
      if (shapeId === 4 && footprint.length >= 3) {
        shapes.push({
          kind: 'polygon',
          points: footprint
            .map((point) => readRelativePoint2D(point, anchor))
            .filter((point): point is { x: number; y: number } => !!point)
            .map((point) => [point.x, point.y] as [number, number]),
        });
      } else if (shapeId === 1 || shapeId === 2) {
        shapes.push({ kind: 'circle', cx, cy, r: Math.max(sx, sy) / 2 });
      } else if (sx > 0 && sy > 0 && Number.isFinite(cx) && Number.isFinite(cy)) {
        shapes.push({ kind: 'rect', cx, cy, sx, sy, angleDeg: Number(row.angle) || 0 });
      }
    }
    return shapes;
  }

  private collectReportFieldObjects(result: any): ReportFieldObjectsData {
    const fmt = (v: unknown): string => {
      const n = Number(v);
      return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '—';
    };
    const shapeLabel: Record<number, string> = { 0: '方塊', 1: '球體', 2: '圓柱', 4: '建物' };

    const obstacleRows: ReportCell[][] = this.reportObstacleEntities().map(({ row, entity }, idx) => {
      const rel = readRelativeMeters(entity['position'], this.currentGpsAnchor());
      const x = rel?.x ?? row.x;
      const y = rel?.y ?? row.y;
      return [
        String(row.seq ?? idx + 1),
        shapeLabel[Number(entity['shape'])] ?? String(row.shape ?? '—'),
        fmt(x),
        fmt(y),
        fmt(row.startHeight),
        fmt(row.height),
        fmt(row.length),
        fmt(row.width),
        fmt(row.angle),
        String(row.materialName || row.material || '—'),
      ];
    });

    const ueList: any[] = Array.isArray(result?.input?.ueList) ? result.input.ueList : [];
    const ueRows: ReportCell[][] = ueList.map((ue, idx) => {
      const pos = readRelativeMeters(ue?.position, this.currentGpsAnchor());
      return [
        String(ue?.id ?? ue?.ID ?? idx + 1),
        fmt(pos?.x),
        fmt(pos?.y),
        fmt(pos?.z),
      ];
    });

    return { obstacleRows, ueRows };
  }

  /**
   * 控制「熱力圖抽取到的 backend.min/backend.max」是否要同步回上方欄位
   * （committedRangeByMode / bannerDynamicRange）。
   *
   * 訊號品質（sinr）預設使用圖片資料的最小/最大值；其他模式切換時回復固定預設值。
   * 使用者手動按「確認」調整範圍後會關閉同步。
   */
  private allowHeatmapExtractedRangeSync: boolean = false;

  private distMode: DistributionMode = 'sinr';

  private readonly FIXED_RANGE_BY_MODE = {
    sinr: { min: 0, max: 28.9 },
    rsrp: { min: -140, max: -40 },
    ul_rate: { min: 0, max: 200 },
    dl_rate: { min: 0, max: 1000 },
  } as const;

  private committedRangeByMode: Record<'rsrp' | 'sinr' | 'ul_rate' | 'dl_rate', { min: number; max: number }> = {
    sinr: { min: 0, max: 28.9 },
    rsrp: { min: -140, max: -40 },
    ul_rate: { min: 0, max: 200 },
    dl_rate: { min: 0, max: 1000 },
  };

  /** Phase 8: skip Plotly/PNG when switching back to same mode + range + slice */
  private heatmapRenderCache = new Map<string, CachedHeatmapRender>();

  /** Last heatmap that actually succeeded (colorbar matches this, not transient distMode) */
  private currentRenderedColorbarState: {
    mode: DistributionMode;
    min: number;
    max: number;
    title: string;
    unit: string;
    colorscale?: any;
  } | null = null;

  /** Binary coverage heatmap: 0 = uncovered, 1 = covered (Plotly z) */
  private readonly HM_COLORSCALE_COVERAGE_BINARY: any[] = [
    [0.0, '#8c1d18'],
    [1.0, '#34c759'],
  ];

  /** No-signal cell in a base-station coverage map. */
  private readonly HM_COVERAGE_UNCOVERED_COLOR = '#8c1d18';

  /** Distinct colors for coverageMap base-station ids (1, 2, 3, …). */
  private readonly HM_COVERAGE_BS_PALETTE: readonly string[] = [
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

  private readonly HM_COLORSCALE_STRONG_RED: any = [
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

  private readonly DIST_MODE_META = {
    rsrp: { title: 'RSRP (dBm)', unit: 'dBm', colorscale: this.HM_COLORSCALE_STRONG_RED },
    sinr: { title: 'SINR (dB)', unit: 'dB', colorscale: this.HM_COLORSCALE_STRONG_RED },
    ul_rate: { title: 'UL Rate (Mbps)', unit: 'Mbps', colorscale: this.HM_COLORSCALE_STRONG_RED },
    dl_rate: { title: 'DL Rate (Mbps)', unit: 'Mbps', colorscale: this.HM_COLORSCALE_STRONG_RED },
  } as const;

  private getActiveResultOutputKey(): '5GOutput' | 'WiFiOutput' {
    return resolveResultOutputKey(this.resultProtocol);
  }

  private getActiveProtocolOutput(result?: any): any {
    const res = result ?? this.lastCompleteCalcResult ?? this.completeCalcResult;
    if (!res) return null;
    const key = this.getActiveResultOutputKey();
    const output = res?.output;
    const outputByProtocol =
      this.resultProtocol === 'Wi-Fi'
        ? output?.['Wi-Fi'] ?? output?.WiFi ?? output?.wifi
        : output?.['5G'] ?? output?.['5g'];
    return res[key] ?? outputByProtocol ?? null;
  }

  private resultProtocolFromNetworkType(network: ProjectNetworkType): ResultProtocolKey {
    return normalizeProjectNetworkType(network) === 'WiFi' ? 'Wi-Fi' : '5G';
  }

  private pickResultProtocolForProject(protocols: ResultProtocolKey[]): ResultProtocolKey {
    const fromNetwork = this.resultProtocolFromNetworkType(
      normalizeProjectNetworkType(this.fieldSettingsState.networkType)
    );
    if (protocols.includes(fromNetwork)) {
      return fromNetwork;
    }
    return pickDefaultResultProtocol(protocols);
  }

  private extractBackendRangeForMode(
    mode: 'rsrp' | 'sinr' | 'ul_rate' | 'dl_rate',
    protocol: ResultProtocolKey = this.resultProtocol
  ): { min: number; max: number } | null {
    const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
    if (!result) return null;

    const rawMap = this.getBackendHeatmapSourceByMode(result, mode, protocol);
    if (!rawMap?.length) return null;

    const extracted = this.extractBackendHeatmapMatrix(rawMap, result);
    if (!extracted) return null;
    if (!Number.isFinite(extracted.min) || !Number.isFinite(extracted.max)) return null;
    if (extracted.min === 0 && extracted.max === 0) return null;
    if (extracted.min === extracted.max) {
      const pad = Math.abs(extracted.min) > 0 ? Math.abs(extracted.min) * 0.05 : 1;
      return { min: extracted.min - pad, max: extracted.max + pad };
    }
    return { min: extracted.min, max: extracted.max };
  }

  private resolveCommittedRangeForMode(
    mode: 'rsrp' | 'sinr' | 'ul_rate' | 'dl_rate',
    _protocol: ResultProtocolKey = this.resultProtocol
  ): { min: number; max: number } {
    return { ...this.FIXED_RANGE_BY_MODE[mode] };
  }

  private resetCommittedRangesToDefaults(): void {
    this.committedRangeByMode = {
      rsrp: this.resolveCommittedRangeForMode('rsrp'),
      sinr: this.resolveCommittedRangeForMode('sinr'),
      ul_rate: this.resolveCommittedRangeForMode('ul_rate'),
      dl_rate: this.resolveCommittedRangeForMode('dl_rate'),
    };
  }

  private syncBannerDynamicRangeFromMode(mode: DistributionMode): void {
    if (mode === 'coverage') {
      this.bannerDynamicRange = { min: 0, max: 1 };
      return;
    }
    const range = this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'ul_rate' | 'dl_rate'];
    if (range) {
      this.bannerDynamicRange = { min: range.min, max: range.max };
    }
  }

  private applyHeatmapExtractedRange(
    mode: DistributionMode,
    min: number,
    max: number
  ): void {
    if (mode !== 'coverage' && !this.allowHeatmapExtractedRangeSync) return;
    if (mode === 'coverage') {
      this.bannerDynamicRange = { min: 0, max: 1 };
      return;
    }
    const range = { min, max };
    this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'ul_rate' | 'dl_rate'] = range;
    this.bannerDynamicRange = { ...range };
  }

  onResultProtocolChange(protocol: string): void {
    if (protocol !== '5G' && protocol !== 'Wi-Fi') return;
    if (this.resultProtocol === protocol) return;

    if (this.computeEngineMode === 'rayTracing') {
      this.computeEngineMode = 'pathLoss';
      this.clearRayTracingPathMeshes();
    }

    // 切換協定：允許抽取範圍同步（讓熱力圖/欄位呈現該協定的實際結果）
    this.allowHeatmapExtractedRangeSync = false;
    this.resultProtocol = protocol as ResultProtocolKey;
    this.hideHeatmapTooltip();
    this.clearHeatmapRenderCache();
    this.plotlyHoverZ = null;
    this.plotlyHoverMeta = null;
    this.resetCommittedRangesToDefaults();
    this.syncBannerDynamicRangeFromMode(this.distMode);
    void this.rerenderHeatmapByCurrentControlsAndSyncBanner();
  }

  onComputeEngineModeChange(mode: ComputeEngineMode): void {
    if (mode === this.computeEngineMode) return;
    if (mode === 'rayTracing') {
      if (!this.showRayTracingBannerOption || !this.rayTracingResultAvailable) return;
    }

    this.computeEngineMode = mode;
    this.allowHeatmapExtractedRangeSync = false;
    this.clearHeatmapRenderCache();
    this.hideHeatmapTooltip();
    this.plotlyHoverZ = null;
    this.plotlyHoverMeta = null;

    if (mode === 'rayTracing') {
      if (this.distMode !== 'sinr' && this.distMode !== 'rsrp') {
        this.distMode = 'sinr';
        this.heatmapMode = 'sinr';
        this.heatmapCurrentMode = 'sinr';
      }
      this.renderRayTracingPathsFromResult();
    } else {
      this.clearRayTracingPathMeshes();
    }

    this.resetCommittedRangesToDefaults();
    this.syncBannerDynamicRangeFromMode(this.distMode);

    const completeRes = this.lastCompleteCalcResult ?? this.completeCalcResult;
    if (completeRes) {
      this.sliceHeightOptions = this.parseSliceHeightOptionsFromCompleteCalcResult(completeRes);
      if (this.sliceHeightOptions.length > 0) {
        const hasCurrent = this.sliceHeightOptions.some(
          (h) => Math.abs(h - this.sliceHeight) < 0.05
        );
        this.sliceHeight = hasCurrent ? this.sliceHeight : this.sliceHeightOptions[0];
        this.heatmapSliceHeight = this.sliceHeight;
      }
    }

    void this.rerenderHeatmapByCurrentControlsAndSyncBanner();
  }

  private clearRayTracingPathMeshes(): void {
    for (const mesh of this.__rayTracingLineMeshes) {
      try {
        mesh?.dispose?.(false, true);
      } catch {}
    }
    this.__rayTracingLineMeshes = [];
    this.rayTubeWidthCameraState = null;
  }

  /** 射線用的 GPS 原點：場域設定優先，否則用地圖框西南角。 */
  private resolveRayGpsAnchor(): GpsAnchor | null {
    const current = this.currentGpsAnchor();
    if (current) return current;

    const alt = Number(this.fieldSettingsState.gpsOriginAlt);
    const originAlt = Number.isFinite(alt) ? alt : 0;
    const bbox = this.committedMapMeta?.bbox;
    if (bbox && Number.isFinite(bbox.south) && Number.isFinite(bbox.west)) {
      return { originLat: bbox.south, originLon: bbox.west, originAlt };
    }

    const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
    const bounds = result?.input?.map?.gpsBounds;
    const originLat = Number(bounds?.latitudeMin);
    const originLon = Number(bounds?.longitudeMin);
    if (Number.isFinite(originLat) && Number.isFinite(originLon)) {
      return { originLat, originLon, originAlt };
    }
    return null;
  }

  private anchorFromCommittedBBox(): GpsAnchor | null {
    const bbox = this.committedMapMeta?.bbox;
    if (!bbox || !Number.isFinite(bbox.south) || !Number.isFinite(bbox.west)) return null;
    const alt = Number(this.fieldSettingsState.gpsOriginAlt);
    return {
      originLat: bbox.south,
      originLon: bbox.west,
      originAlt: Number.isFinite(alt) ? alt : 0,
    };
  }

  private looksLikeGpsPair(lat: number, lon: number, anchor: GpsAnchor | null): boolean {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
    if (anchor) {
      return Math.abs(lat - anchor.originLat) < 1.5 && Math.abs(lon - anchor.originLon) < 1.5;
    }
    return Math.abs(lon) > 90;
  }

  private unwrapRtPoint(raw: unknown): unknown {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const obj = raw as Record<string, unknown>;
    if (
      obj['latitude'] != null || obj['lat'] != null ||
      obj['xM'] != null || obj['x'] != null
    ) {
      return raw;
    }
    if (obj['position'] != null) return this.unwrapRtPoint(obj['position']);
    if (obj['coordinate'] != null) return obj['coordinate'];
    return raw;
  }

  /** 陣列若是經緯度，改成 RtPoint，避免被當成場域公尺畫到地圖外面。 */
  private normalizeRtPoint(raw: unknown, anchor: GpsAnchor | null): unknown {
    const point = this.unwrapRtPoint(raw);
    if (Array.isArray(point)) {
      const x = Number(point[0]);
      const y = Number(point[1]);
      const z = Number(point[2] ?? 0);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return point;
      const direct = this.looksLikeGpsPair(x, y, anchor);
      const swapped = !direct && this.looksLikeGpsPair(y, x, anchor);
      if (direct || swapped) {
        return {
          latitude: swapped ? y : x,
          longitude: swapped ? x : y,
          zM: Number.isFinite(z) ? z : 0,
        };
      }
      return point;
    }

    if (!point || typeof point !== 'object') return point;
    const obj = point as Record<string, unknown>;
    const latitude = obj['latitude'] ?? obj['lat'];
    const longitude = obj['longitude'] ?? obj['lon'] ?? obj['lng'];
    if (latitude == null || longitude == null) return point;
    return {
      ...obj,
      latitude,
      longitude,
      zM: obj['zM'] ?? obj['heightM'] ?? obj['z'] ?? obj['alt'] ?? 0,
    };
  }

  private rayWorldInFloor(world: { x: number; y: number; z: number }): boolean {
    const bounds = this.getFloorBoundsForFieldRows();
    if (!bounds) return true;
    const slack = Math.max(80, bounds.floorW, bounds.floorD);
    return (
      world.x >= bounds.floorMin.x - slack &&
      world.x <= bounds.floorMax.x + slack &&
      world.z >= bounds.floorMin.z - slack &&
      world.z <= bounds.floorMax.z + slack
    );
  }

  private rayPointToWorld(raw: unknown, anchor: GpsAnchor | null): { x: number; y: number; z: number } | null {
    const rel = readRelativeMeters(this.normalizeRtPoint(raw, anchor), anchor);
    if (!rel) return null;
    const world = this.floorRowToSceneWorld(rel.x, rel.y, rel.z);
    if (![world.x, world.y, world.z].every((n) => Number.isFinite(n))) return null;
    return world;
  }

  private rtPointsToScene(rawPoints: unknown[], anchor: GpsAnchor | null): Vector3[] {
    const primary = rawPoints.map((pt) => this.rayPointToWorld(pt, anchor));
    const fallbackAnchor = this.anchorFromCommittedBBox();
    const useFallback =
      !!fallbackAnchor &&
      (anchor == null ||
        Math.abs(fallbackAnchor.originLat - anchor.originLat) > 1e-6 ||
        Math.abs(fallbackAnchor.originLon - anchor.originLon) > 1e-6) &&
      primary.some((world) => world != null && !this.rayWorldInFloor(world));
    const chosen = useFallback
      ? rawPoints.map((pt, index) => {
          const world = primary[index];
          if (world && this.rayWorldInFloor(world)) return world;
          return this.rayPointToWorld(pt, fallbackAnchor) ?? world;
        })
      : primary;

    const scenePoints: Vector3[] = [];
    for (const world of chosen) {
      if (!world) continue;
      const next = new Vector3(world.x, world.y + 0.35, world.z);
      const prev = scenePoints[scenePoints.length - 1];
      if (prev && Vector3.Distance(prev, next) < 0.05) continue;
      scenePoints.push(next);
    }
    return scenePoints.length >= 2 ? scenePoints : [];
  }

  private parseRaySegmentColor(raw: unknown, fallback: Color3): Color3 {
    if (typeof raw !== 'string' || !/^#([0-9a-fA-F]{6})$/.test(raw.trim())) return fallback;
    return Color3.FromHexString(raw.trim());
  }

  private looksLikeRtPoint(raw: unknown): boolean {
    if (Array.isArray(raw)) {
      return raw.length >= 2 && raw.slice(0, 3).every((n) => Number.isFinite(Number(n)));
    }
    if (!raw || typeof raw !== 'object') return false;
    const obj = raw as Record<string, unknown>;
    const hasGps = (obj['latitude'] ?? obj['lat']) != null && (obj['longitude'] ?? obj['lon'] ?? obj['lng']) != null;
    const hasMeters = (obj['xM'] ?? obj['x']) != null && (obj['yM'] ?? obj['y'] ?? obj['z']) != null;
    return hasGps || hasMeters;
  }

  /** 在 rayTracing 結果裡找出折線，不限定一定在 paths.items[].points。 */
  private collectRayPolylines(root: unknown): unknown[][] {
    const found: unknown[][] = [];
    const visit = (node: unknown, depth: number): void => {
      if (depth > 7 || node == null) return;
      if (Array.isArray(node)) {
        if (node.length >= 2 && node.every((pt) => this.looksLikeRtPoint(pt))) {
          found.push(node);
          return;
        }
        node.forEach((child) => visit(child, depth + 1));
        return;
      }
      if (typeof node !== 'object') return;
      const obj = node as Record<string, unknown>;
      const start = obj['start'] ?? obj['from'];
      const end = obj['end'] ?? obj['to'];
      if (this.looksLikeRtPoint(start) && this.looksLikeRtPoint(end)) {
        found.push([start, end]);
      }
      Object.values(obj).forEach((child) => visit(child, depth + 1));
    };
    visit(root, 0);
    return found;
  }

  private sceneRadioEndpointPositions(kind: 'antenna' | 'terminal'): Vector3[] {
    if (!this.scene) return [];
    const out: Vector3[] = [];
    for (const mesh of this.scene.meshes) {
      const meta = (mesh.metadata ?? {}) as { type?: string; ownerMeshUniqueId?: number };
      if (meta.type !== kind || meta.ownerMeshUniqueId != null) continue;
      mesh.computeWorldMatrix(true);
      const pos = mesh.getAbsolutePosition();
      if (![pos.x, pos.y, pos.z].every((n) => Number.isFinite(n))) continue;
      out.push(pos.clone());
    }
    return out;
  }

  /** 整條路徑都落在地圖外時，平移到最近的基站，避免射線畫在視野外面。 */
  private snapRayPathToAntenna(points: Vector3[]): Vector3[] {
    const antennas = this.sceneRadioEndpointPositions('antenna');
    if (antennas.length === 0 || points.length < 2) return points;
    const onField = points.some((pt) => this.rayWorldInFloor(pt));
    if (onField) return points;
    const start = points[0];
    let nearest = antennas[0];
    let best = Number.POSITIVE_INFINITY;
    for (const antenna of antennas) {
      const horizontal = Math.hypot(antenna.x - start.x, antenna.z - start.z);
      if (horizontal < best) {
        best = horizontal;
        nearest = antenna;
      }
    }
    const delta = nearest.subtract(start);
    return points.map((pt) => pt.add(delta));
  }

  /** 長線段切成多點，粗細才能沿線隨鏡頭距離漸變。 */
  private densifyRayPath(points: Vector3[]): Vector3[] {
    const out: Vector3[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const steps = Math.max(1, Math.ceil(Vector3.Distance(from, to) / this.RAY_TUBE_SEGMENT_M));
      for (let s = 1; s <= steps; s++) {
        out.push(Vector3.Lerp(from, to, s / steps));
      }
    }
    return out;
  }

  private rayTubeRadiusFunction(path: Vector3[]): (index: number) => number {
    const camera = this.scene?.activeCamera;
    const screenH = Math.max(1, this.engine?.getRenderHeight() ?? 1);
    const tanHalf = Math.tan((Number((camera as any)?.fov) || 0.8) / 2);
    const camPos = camera?.globalPosition ?? null;
    return (index: number) => {
      if (!camPos) return this.RAY_TUBE_MAX_RADIUS_M;
      const dist = Vector3.Distance(camPos, path[index] ?? path[0]);
      const worldPerPx = (2 * dist * tanHalf) / screenH;
      return Math.min(
        this.RAY_TUBE_MAX_RADIUS_M,
        Math.max(this.RAY_TUBE_MIN_RADIUS_M, worldPerPx * this.RAY_TUBE_RADIUS_PX)
      );
    };
  }

  private updateRayTubeWidths(): void {
    if (this.__rayTracingLineMeshes.length === 0) return;
    const camera = this.scene?.activeCamera;
    if (!camera || !this.engine) return;
    const camPos = camera.globalPosition;
    const screenH = this.engine.getRenderHeight();
    const last = this.rayTubeWidthCameraState;
    if (
      last &&
      last.screenH === screenH &&
      Vector3.Distance(last.position, camPos) < 0.3
    ) {
      return;
    }
    this.rayTubeWidthCameraState = { position: camPos.clone(), screenH };

    for (const tube of this.__rayTracingLineMeshes) {
      const path = (tube.metadata as { rayPath?: Vector3[] } | null)?.rayPath;
      if (!path || tube.isDisposed()) continue;
      MeshBuilder.CreateTube(tube.name, {
        path,
        radiusFunction: this.rayTubeRadiusFunction(path),
        tessellation: 6,
        cap: Mesh.CAP_ALL,
        instance: tube,
      });
    }
  }

  private addRayTracingPolyline(name: string, points: Vector3[], color: Color3): void {
    const scene = this.scene;
    if (!scene || points.length < 2) return;
    const path = this.densifyRayPath(this.snapRayPathToAntenna(points));
    try {
      const tube = MeshBuilder.CreateTube(
        name,
        {
          path,
          radiusFunction: this.rayTubeRadiusFunction(path),
          tessellation: 6,
          cap: Mesh.CAP_ALL,
          updatable: true,
        },
        scene
      );
      tube.metadata = { ...(tube.metadata ?? {}), rayPath: path };
      const mat = new StandardMaterial(`${name}_mat`, scene);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      mat.disableLighting = true;
      tube.material = mat;
      tube.isPickable = false;
      tube.renderingGroupId = this.RAY_TRACING_RENDERING_GROUP;
      scene.setRenderingAutoClearDepthStencil(this.RAY_TRACING_RENDERING_GROUP, false, false, false);
      this.__rayTracingLineMeshes.push(tube);
    } catch (err) {
      console.warn('[RayTracing][render path failed]', { name, err });
    }
  }

  private renderRayTracingPathsFromResult(): void {
    const scene = this.scene;
    if (!scene) return;

    this.clearRayTracingPathMeshes();

    const rt = getRayTracingOutput(this.lastCompleteCalcResult ?? this.completeCalcResult);
    if (!rt) {
      const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
      console.warn('[RayTracing][render] no output.rayTracing', {
        resultKeys: result ? Object.keys(result) : null,
        outputKeys: result?.output ? Object.keys(result.output) : null,
      });
      return;
    }

    const anchor = this.resolveRayGpsAnchor();
    const rayColor = new Color3(0.15, 0.95, 1);
    const paths = rt['paths'];
    const pathObj = paths && typeof paths === 'object' && !Array.isArray(paths)
      ? (paths as Record<string, unknown>)
      : {};
    const items = Array.isArray(pathObj['items'])
      ? pathObj['items']
      : Array.isArray(paths)
        ? paths
        : [];
    const fromItems = items.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const pts = (raw as Record<string, unknown>)['points'];
      return Array.isArray(pts) && pts.length >= 2 ? [pts] : [];
    });
    const segments = Array.isArray(pathObj['segments']) ? pathObj['segments'] : [];
    const fromSegments = segments.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const seg = raw as Record<string, unknown>;
      const start = seg['start'] ?? seg['from'];
      const end = seg['end'] ?? seg['to'];
      return this.looksLikeRtPoint(start) && this.looksLikeRtPoint(end) ? [[start, end]] : [];
    });
    const polylines = fromItems.length > 0
      ? fromItems
      : fromSegments.length > 0
        ? fromSegments
        : this.collectRayPolylines(paths ?? rt);
    let renderedCount = 0;

    polylines.forEach((apiPoints, index) => {
      const scenePoints = this.rtPointsToScene(apiPoints, anchor);
      if (scenePoints.length < 2) return;
      const color = this.parseRaySegmentColor(
        (apiPoints as unknown as { color?: unknown }).color,
        rayColor
      );
      this.addRayTracingPolyline(`ray_tracing_path_${index}`, scenePoints, color);
      renderedCount++;
    });

    if (renderedCount === 0) {
      console.warn('[RayTracing][render] no drawable paths', {
        pathKeys: Object.keys(pathObj),
        itemCount: items.length,
        segmentCount: segments.length,
        anchor,
        sample: polylines[0]?.[0] ?? null,
      });
    }
  }

  private async rerenderHeatmapByCurrentControlsAndSyncBanner(): Promise<void> {
    await this.requestHeatmapRerender('mode');
    if (this.distMode !== 'coverage') {
      this.syncBannerDynamicRangeFromMode(this.distMode);
      this.commitColorbarSnapshotForMode(this.distMode);
      this.cdr.detectChanges();
    }
  }

  private logHeatmapModeSourceAndRange(
    distributionMode: DistributionMode,
    zmin: number,
    zmax: number,
    actualSource: string
  ): void {
    const out = this.getActiveProtocolOutput();
    const modeForLog = distributionMode;

    
    const rangeUnit =
      distributionMode === 'coverage'
        ? 'state'
        : distributionMode === 'rsrp'
          ? 'dBm'
          : distributionMode === 'sinr'
            ? 'dB'
            : distributionMode === 'ul_rate' || distributionMode === 'dl_rate'
              ? 'Mbps'
              : '';

      }

  private debugHeatmapMatrix(tag: string, matrix: number[][]): void {
    if (!Array.isArray(matrix) || matrix.length === 0) {
            return;
    }

    const flat = matrix.flat().filter((v) => Number.isFinite(v));
    const sorted = [...flat].sort((a, b) => a - b);

    const pick = (p: number) => {
      if (!sorted.length) return null;
      const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
      return sorted[idx];
    };

    const headRows = matrix.slice(0, 3).map((row) => row.slice(0, 8));
    const midStart = Math.max(0, Math.floor(matrix.length / 2) - 1);
    const midRows = matrix.slice(midStart, midStart + 3).map((row) => row.slice(0, 8));
    const tailRows = matrix.slice(-3).map((row) => row.slice(0, 8));

    const mean = flat.length ? flat.reduce((a, b) => a + b, 0) / flat.length : null;
    const variance = flat.length
      ? flat.reduce((a, b) => a + Math.pow(b - (mean ?? 0), 2), 0) / flat.length
      : null;
    const std = variance != null ? Math.sqrt(variance) : null;

      }

  private coverageThreshold: CoverageFilter = 'rsrp_minus_120';
  private coverageOverlayMap = new Map<string, { mesh: AbstractMesh; rsrpRep: number; sinrRep: number }>();
  private coverageOverlayRoot: TransformNode | null = null;
  
  // ===== [HEATMAP:TOOLTIP] =====
  // Purpose: Interactive tooltip display (signal-backed for reliable CD on pointer moves)
  // ============================================
  readonly heatmapTooltip = signal({
    visible: false,
    screenX: 0,
    screenY: 0,
    tooltipKind: 'heatmap' as 'heatmap' | 'bs' | 'antenna' | 'ue' | 'ris',
    ueContentKind: null as 'quality' | 'coverage' | 'strength' | 'rate' | null,
    positionX: 0,
    positionY: 0,
    positionZ: 0,
    value: 0,
    unit: 'dB',
    valueLabel: '訊號強度',
    connectionTarget: '',
    objectName: '',
    txPower: null as number | null,
    txPowerUnit: 'dBm',
    signalQuality: null as number | null,
    latency: null as number | null,
    risName: '',
    profileName: '',
    insHorizontal: null as number | null,
    insVertical: null as number | null,
  });

  /** @deprecated Legacy mirror for debug helpers; template uses heatmapTooltip signal. */
  tooltipPosition = { x: 0, y: 0 };
  tooltipVisible: boolean = false;
  tooltipData = {
    positionX: 0,
    positionZ: 0,
    value: 0,
    unit: 'dB',
    valueLabel: '訊號強度',
    connectionTarget: ''
  };
  
  // ===== [HEATMAP:HOVER_TRACKING] =====
  // Purpose: Track hover position and manage 1.5-second delay before showing tooltip
  // ====================================================
  private hoverTimer: any = null;                       // 延遲顯示 Tooltip 的計時器
  private lastHoverPoint: Vector3 | null = null;        // 上次懸停位置
  private lastHoverGridIndex: number = -1;              // 上次懸停的格點索引
  private lastMouseClient = { x: 0, y: 0 };             // 目前滑鼠的 viewport 座標（clientX/Y）
  private readonly HOVER_DISTANCE_THRESHOLD = 0.2;      // 移動距離門檻（0.2m，更敏感）
  private readonly HOVER_DELAY_MS = 500;                // Tooltip 顯示延遲（0.5 秒）

  // ===== [PLOTLY_HEATMAP:STATE] =====
  // Purpose: Plotly-based heatmap pipeline state (dedicated, not reusing legacy fields)
  // ===================================================
  private plotlyHeatmapPlane: Mesh | null = null;       // Plotly heatmap plane Mesh
  private plotlyHeatmapTexture: DynamicTexture | null = null; // Plotly heatmap texture
  private plotlyHeatmapImageBase64: string | null = null;    // Base64 encoded heatmap image from Plotly
  private plotlyHeatmapCellSize = 1.0;                  // meters
  private plotlyHeatmapSliceHeight = 1.5;               // meters
  private heatmapMat?: StandardMaterial;                // Phase 5.1: Plotly heatmap material

  // ===== [PLOTLY_HEATMAP:HOVER_STATE] =====
  // Purpose: Provide world->grid mapping for tooltip on the baked PNG plane
  private plotlyHoverMeta: {
    min: Vector3;
    max: Vector3;
    nx: number;
    nz: number;
    cellSize: number;      // backend resolution (= input.resolution), kept for debug
    cellSizeX: number;     // backend resolution per cell, X axis (prioritized over floorWidth/nx)
    cellSizeZ: number;     // backend resolution per cell, Z axis (prioritized over floorDepth/nz)
    sliceY: number;
    /** Snapshot from last Plotly render (hover UV mapping must match). */
    plotlyReverseY?: boolean;
    textureFlipV?: boolean;
  } | null = null;

  private plotlyHoverZ: number[][] | null = null;
  private plotlyHoverUnit: 'dBm' | 'dB' | 'Mbps' | '' = 'dBm';
  /** coverageMap cells keep BS ids, so hover shows 「基站N」 instead of binary coverage. */
  private coverageHoverUsesBsId = false;
  private coverageHoverWinnerIdx: number[][] | null = null;
  private coverageHoverWinnerIdxAll: number[][] | null = null;
  private coverageWinnerOwnerUniqueIdGrid: Array<Array<number | null>> | null = null;
  private coverageHoverOwners: { name: string; uniqueId: number }[] = [];

  // ===== [PLOTLY_HEATMAP:HOVER_DELAY] =====
  private readonly PLOTLY_HOVER_DELAY_MS = 500;

  /** Phase 2: cap Plotly heatmap cell count; plotlyHoverZ matches the display matrix sent to Plotly. */
  private readonly MAX_PLOTLY_HEATMAP_CELLS = 100_000;

  private plotlyHoverTimer: any = null;
  private plotlyPendingHoverIndex: number | null = null;
  private plotlyPendingClientXY: { x: number; y: number } | null = null;
  private plotlyLastHoverGridIndex = -1;
  private initialStoreTaskTriggered = false;

  // ===== [HEATMAP_PHASE5.X:DBG_MARKERS] =====
  // Purpose: Dev-only debug markers for strongest point and antenna cell
  // ====================================
  private heatmapDbgStrongestMarker?: Mesh;             // Phase 5.4A: Strongest RSRP point marker
  private heatmapDbgAntennaCellMarker?: Mesh;           // Phase 5.4B: Antenna cell center marker
  private dbgAltStrongestMarker?: Mesh;

  // ===== [DEBUG:GRIDBUILDER] =====
  // Purpose: Quick toggle for debug visualization
  // ====================================
  private DEBUG_HEATMAP_GRID = false;

  // ===== [COMPUTE_MODE:GATE] =====
  // Purpose: Route onStartCompute() to either SignalHeatRay or Plotly heatmap flow
  // ====================================
  private computeMode: 'signal-heat-ray' | 'plotly-heatmap' = 'plotly-heatmap';

  // ===== [HEATMAP_RESOLUTION:STRATEGY] =====
  // Purpose: Resolution mode for Plotly heatmap pipeline (Phase 0)
  // ====================================
  private heatmapResolutionMode: 'preview' | 'standard' | 'detail' = 'preview';

  // ===== [DEV:DEBUG_CONTROLS] =====
  // Purpose: Dev-only keyboard handler for resolution mode switching
  // ====================================
  private devHeatmapKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

  // ===== [UI][StartCompute:CAN_START] =====
  // Used by template: disable "Start Compute" when it cannot run.
  public canStartCompute(): boolean {
    // Only allow in edit mode
    try {
      if (this.resultService?.viewMode && this.resultService.viewMode() !== 'edit') return false;
    } catch {}

    // Prevent click during loading
    if ((this as any).computeLoading === true) return false;

    // If scene not ready, disable
    const scene = (this as any).scene;
    if (!scene) return false;

    // Gate by "has at least 1 base station / antenna"
    // Prefer using existing collector if available; otherwise fall back to a safe heuristic.
    try {
      if (typeof (this as any).p2_collectSignalNodes === 'function') {
        const { antennas } = (this as any).p2_collectSignalNodes(scene);
        return Array.isArray(antennas) && antennas.length > 0;
      }
    } catch {}

    // Fallback (do not block UI if collector fails):
    return true;
  }

  private hasPlacedUeForCompute(): boolean {
    return (this.fieldDomainStore.snapshot?.ueList?.length ?? 0) > 0;
  }

  /** 有射線追蹤權限時，運算會走 RT，需至少 1 個行動終端。 */
  private needsUeForRayTracing(): boolean {
    return this.auth.canUseRayTracing() && !this.hasPlacedUeForCompute();
  }

  get startComputeHint(): string {
    if (!this.canStartCompute()) {
      return '請先放置至少 1 個基站';
    }
    if (this.needsUeForRayTracing()) {
      return '射線追蹤模式請先放置至少 1 個行動終端';
    }
    return '';
  }

  // -------------------- 開始運算 --------------------
  // async onStartCompute(): Promise<void> {
  //   console.log('[UI][StartCompute] ENTER onStartCompute', {
  //     time: new Date().toISOString(),
  //     viewMode: this.resultService.viewMode(),
  //     computeMode: this.computeMode,
  //   });

  //   if (!this.guardEditWrite('onStartCompute')) return;

  //   this.distMode = 'sinr';

  //   // ===== [SIM_API_PHASE3] API flow gate =====
  //   console.log('[SIM_API_PHASE3] Gate triggered, entering API flow');
  //   return this.runSimulationApiFlow();

  //   // ===== [COMPUTEMODE:OVERRIDE] =====
  //   // Allow runtime override via window.__computeModeOverride
    
  //   // ===== [WP6][ANCHOR:START_COMPUTE_LOADING] =====
  //   this.computeLoading = true;
  //   this.startComputeProgressTicker();

  //   const scene = this.scene;
  //   if (!scene) {
  //     console.warn('[SignalHeatRay][P1] abort: this.scene is null/undefined');
  //     return;
  //   }

  //   try {
  //     const forced = (window as any).__computeModeOverride;
  //     if (forced === 'plotly-heatmap' || forced === 'signal-heat-ray') {
  //       this.computeMode = forced;
  //     }

  //     console.log('[StartCompute] gate check', { computeMode: this.computeMode, heatmapResolutionMode: this.heatmapResolutionMode });
  //     console.log('[ComputeMode][DBG]', {
  //       computeMode: this.computeMode,
  //       override: (window as any).__computeModeOverride,
  //       enableRayOverlay: (window as any).__enableRayOverlay,
  //     });
  //     console.log('[HM][DEBUG] after gate check', {
  //       computeMode: this.computeMode,
  //     });

  //     // ===== [COMPUTE_MODE:GATE] =====
  //     // Route to Plotly heatmap flow if in plotly-heatmap mode
  //     if (this.computeMode === 'plotly-heatmap') {
  //       console.log('[HM][CHK] ENTER heatmap branch');
  //       // Phase 5.4C: Dev-only batch mode (3x resolution modes)
  //       const batch = (window as any).__hmBatch === true;
  //       if (batch) {
  //         const originalMode = this.heatmapResolutionMode;
  //         // Run preview (10m)
  //         this.heatmapResolutionMode = 'preview';
  //         console.log('[HM][CHK] BEFORE heatmap render');
  //         await this.runPlotlyHeatmapFlow();
  //         console.log('[HM][CHK] AFTER heatmap render');
  //         await new Promise(r => setTimeout(r, 50));

  //         // Run standard (5m)
  //         this.heatmapResolutionMode = 'standard';
  //         console.log('[HM][CHK] BEFORE heatmap render');
  //         await this.runPlotlyHeatmapFlow();
  //         console.log('[HM][CHK] AFTER heatmap render');
  //         await new Promise(r => setTimeout(r, 50));

  //         // Run detail (3m)
  //         this.heatmapResolutionMode = 'detail';
  //         console.log('[HM][CHK] BEFORE heatmap render');
  //         await this.runPlotlyHeatmapFlow();
  //         console.log('[HM][CHK] AFTER heatmap render');
  //         // ===== [SIGRAY:OVERLAY_AFTER_HEATMAP:CALL] =====
  //         // Overlay rays ONLY after the final (detail) heatmap render in batch mode
  //         this.overlaySignalRaysAfterHeatmap(scene, 'plotly-heatmap/batch/detail');
  //         // ===============================================
  //         await new Promise(r => setTimeout(r, 50));

  //         // Restore original mode
  //         this.heatmapResolutionMode = originalMode;
  //         console.log('[Heatmap][DBG] batch mode complete', { restoredMode: this.heatmapResolutionMode });
  //       } else {
  //         console.log('[HM][CHK] BEFORE heatmap render');
  //         await this.runPlotlyHeatmapFlow();
  //         console.log('[HM][CHK] AFTER heatmap render');
  //         // ===== [SIGRAY:OVERLAY_AFTER_HEATMAP:CALL] =====
  //         // Overlay rays after single heatmap render in non-batch mode
  //         this.overlaySignalRaysAfterHeatmap(scene, 'plotly-heatmap/single');
  //         // ===============================================
  //       }

  //       this.resultService.setResultData(RESULT_API_MOCK);
  //       this.resultService.setResultMvp(RESULT_MVP_MOCK);
  //       this.rightPanelType = null;
  //       console.log('[SignalHeatRay][Overlay] done (if enabled) before entering result mode');
  //       console.log('[Phase1] enter result mode after plotly heatmap');
  //       return;
  //     }

  //     console.log('[SignalHeatRay][P1] StartCompute clicked', {
  //       time: new Date().toISOString(),
  //     });

  //     // ✅ [Commit -1.2] 清理 legacy heatmap 資源
  //     this.disposeLegacyHeatmapAssets();

  //     // ✅ 清理舊有射線數據，確保乾淨狀態
  //     this.clearSignalRays();

  //     console.log('[SignalHeatRay][P1] scene ok', {
  //       meshCount: scene.meshes?.length ?? -1,
  //     });

  //     // Phase 1: mesh role scan (by metadata.type)
  //     let antenna = 0;
  //     let terminal = 0;
  //     let blocker = 0;

  //     for (const m of scene.meshes) {
  //       const t = (m as any)?.metadata?.type;
  //       if (t === 'antenna') antenna++;
  //       else if (t === 'terminal') terminal++;
  //       else if (t === 'building' || t === 'obstacle') blocker++;
  //     }

  //     console.log('[SignalHeatRay][P1] scan result', { antenna, terminal, blocker });

  //     // Phase 1: still do NOT compute rays, do NOT render
  //     // Phase 0：結果頁跳轉維持停用
  //     // this.router.navigate(['/result']);
    
  //     // ===== [SIGRAY:P2:LINK_GEOMETRY] =====
  //     // Purpose: Build a single link (A0 -> T0). Terminal determines ray direction.
  //     // Inputs: scene.meshes, metadata.type, mesh absolute positions
  //     // Outputs: from/to/distance/dir logs
  //     // Exit: return if missing antenna/terminal or invalid positions
  //     // Rollback: comment this block to keep only Phase 1 logs.
  //     // ====================================
  //     const { antennas, terminals, blockers } = this.p2_collectSignalNodes(scene);

  //     console.log('[SignalHeatRay][P2] nodes', {
  //       antenna: antennas.length,
  //       terminal: terminals.length,
  //       blocker: blockers.length,
  //     });

  //     // ✅ 檢查是否有基站（終端不是必需的，熱力圖模擬只需要基站）
  //     if (antennas.length === 0) {
  //       console.warn('[SignalHeatRay][P2] abort: need at least 1 antenna');
  //       return;
  //     }

  //     // ✅ 條件判斷：僅當同時有終端時才計算 Phase 2 link 資料
  //     if (antennas.length > 0 && terminals.length > 0) {
  //       const a0 = antennas[0];
  //       const t0 = terminals[0];

  //       const from = a0.getAbsolutePosition?.()?.clone?.() ?? a0.position?.clone?.();
  //       const to = t0.getAbsolutePosition?.()?.clone?.() ?? t0.position?.clone?.();

  //       if (!from || !to) {
  //         console.warn('[SignalHeatRay][P2] abort: cannot read positions', { from, to });
  //         return;
  //       }

  //       const vec = to.subtract(from);
  //       const distanceM = vec.length();
  //       const dir = vec.normalize();

  //       console.log('[SignalHeatRay][P2] link(A0->T0)', {
  //         antennaId: a0.uniqueId,
  //         terminalId: t0.uniqueId,
  //         from: from.toString?.() ?? from,
  //         to: to.toString?.() ?? to,
  //         distanceM,
  //         dir: dir.toString?.() ?? dir,
  //       });
  //     } else {
  //       console.log('[SignalHeatRay][P2] skip link calculation: no terminal available');
  //     }

  //   // ===== [SIGRAY:P4.4:FANOUT_ALL_ANTENNAS] =====
  //   // Purpose: render rays for ALL antennas (v1 multi-BS support)
  //   // Rollback: comment this block to disable ray fanout.
  //   // =============================================
  //   if (terminals.length === 0) {
  //     console.warn('[SignalHeatRay][P4.4] skip: no terminals -> no rays rendered');
  //   } else {
  //     this.p4_computeFanoutFromAntennas(scene, antennas, terminals, blockers);
  //   }

  //   // ✅ [Commit -1.1] 停用 legacy heatmap pipeline 入口
  //   console.log('[Heatmap][Plotly] start compute (legacy heatmap disabled)');
  //   // this.runHeatmapSimulation(scene, antennas, blockers);

  //   // ===== [GRIDBUILDER:PHASE1.3] =====
  //   // Purpose: Validate grid metadata and sample points (world grid verification)
  //   // ====================================
  //   if (this.floorMesh) {
  //     const gridMeta = this.buildHeatmapGridMeta(this.floorMesh, this.plotlyHeatmapCellSize);

  //     // Heatmap corner world points (for explicit (i,j)->(x,z) mapping)
  //     const nx = gridMeta.nx;
  //     const nz = gridMeta.nz;
  //     const p00 = this.getHeatmapSamplePoint(gridMeta.min, 0, 0, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight);
  //     const p10 = this.getHeatmapSamplePoint(gridMeta.min, nx - 1, 0, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight);
  //     const p01 = this.getHeatmapSamplePoint(gridMeta.min, 0, nz - 1, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight);
  //     const p11 = this.getHeatmapSamplePoint(gridMeta.min, nx - 1, nz - 1, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight);

  //     console.log('[DBG][HeatmapCorners]', {
  //       nx,
  //       nz,
  //       corner_00: { i: 0, j: 0, x: p00.x, z: p00.z },
  //       corner_10: { i: nx - 1, j: 0, x: p10.x, z: p10.z },
  //       corner_01: { i: 0, j: nz - 1, x: p01.x, z: p01.z },
  //       corner_11: { i: nx - 1, j: nz - 1, x: p11.x, z: p11.z },
  //     });

  //     // Sample three reference points: (0,0), (nx/2, nz/2), (nx-1, nz-1)
  //     const pMid = this.getHeatmapSamplePoint(
  //       gridMeta.min,
  //       Math.floor(nx / 2),
  //       Math.floor(nz / 2),
  //       this.plotlyHeatmapCellSize,
  //       this.plotlyHeatmapSliceHeight
  //     );

  //     console.log('[Heatmap][Grid] sample points', {
  //       p00_0_0: p00.toString?.() ?? p00,
  //       pMid: pMid.toString?.() ?? pMid,
  //       p11_max: p11.toString?.() ?? p11,
  //     });

  //     // Optional: antenna world -> heatmap grid index debug
  //     try {
  //       if ((window as any).__hmDebugWorldToIndex === true && scene) {
  //         const { antennas } = this.p2_collectSignalNodes(scene);
  //         const a0 = antennas[0] ?? null;
  //         if (a0 && typeof a0.getAbsolutePosition === 'function') {
  //           const pos = a0.getAbsolutePosition();
  //           const idx = this.hmDbgWorldToGridIndex(gridMeta.min, this.plotlyHeatmapCellSize, gridMeta.nx, gridMeta.nz, pos.x, pos.z);
  //           console.log('[DBG][WorldToHeatmapIndex]', {
  //             antennaName: a0.name,
  //             worldX: pos.x,
  //             worldZ: pos.z,
  //             i: idx.i,
  //             j: idx.j,
  //             nx,
  //             nz,
  //           });
  //         }
  //       }
  //     } catch (e) {
  //       console.warn('[DBG][WorldToHeatmapIndex] failed', e);
  //     }

  //     // ===== [DEBUG:GRIDBUILDER] =====
  //     // Purpose: Visualize grid sample points with debug spheres
  //     // ====================================
  //     const enableMarkers = (window as any).__hmDebugMarkers === true;
  //     if ((this.DEBUG_HEATMAP_GRID || enableMarkers) && scene) {
  //       const debugSpheres = [
  //         { pos: p00, name: '[DBG-HM-CORNER] 00', color: new Color3(1, 0, 0) }, // red
  //         { pos: p10, name: '[DBG-HM-CORNER] 10', color: new Color3(0, 1, 0) }, // green
  //         { pos: p01, name: '[DBG-HM-CORNER] 01', color: new Color3(0, 0, 1) }, // blue
  //         { pos: p11, name: '[DBG-HM-CORNER] 11', color: new Color3(1, 1, 0) }, // yellow
  //       ];

  //       for (const { pos, name, color } of debugSpheres) {
  //         const sphere = MeshBuilder.CreateSphere(name, { diameter: 0.3 }, scene);
  //         sphere.position = pos;
  //         sphere.material = new StandardMaterial(name + '_mat', scene);
  //         (sphere.material as StandardMaterial).emissiveColor = color;
  //       }

  //       console.log('[Heatmap][Grid] debug corner markers created', { nx, nz });
  //     }
  //   } else {
  //       console.warn('[Heatmap][Grid] abort: no floorMesh');
  //     }

  //     // ✅ 標記模擬完成，啟用 Banner 熱力圖控制工具列
  //     this.isSimulationDone = true;

  //     console.log('[SignalHeatRay][A-final] setResultMvp -> result mode');

  //     this.resultService.setResultData(RESULT_API_MOCK);
  //     this.resultService.setResultMvp(RESULT_MVP_MOCK);
  //   } finally {
  //     this.stopComputeProgressTicker();
  //     this.computeProgressPercent = 100;
  //     await new Promise(res => setTimeout(res, 120));

  //       this.computeLoading = false;
  //     }
  // }

  async onStartCompute(): Promise<void> {
    
    if (!this.guardEditWrite('onStartCompute')) return;

    if (this.needsUeForRayTracing()) {
      this.alertService.info('射線追蹤模式需放置行動終端，請先放置至少 1 個行動終端');
      return;
    }

    this.distMode = 'sinr';

    this.openComputeLoading();

    try {
      
      await this.runSimulationApiFlow();

      
      this.closeComputeLoading();

      } catch (e: any) {
        console.error('[SIM_API] flow failed', e);

        this.showComputeFailure(this.getComputeFailureMessage(e));
      }
  }

  // ===== [SIGRAY:OVERLAY_AFTER_HEATMAP:HELPER] =====
  // Purpose: Overlay signal rays on top of Plotly heatmap without switching computeMode.
  // Behavior:
  // - Clears previous rays to avoid duplicates
  // - Collects antennas/terminals/blockers
  // - Renders fanout rays if antennas+terminals exist
  // Toggle: window.__enableRayOverlay !== false (default ON)
  // Rollback: remove this helper and the call sites in onStartCompute().
  // ==================================================
  private overlaySignalRaysAfterHeatmap(scene: Scene, source: string): void {
    try {
      const enable = (window as any).__enableRayOverlay !== false; // default ON
      
      if (!enable) return;

      // Avoid stacking duplicate rays across multiple computes / batch steps
      this.clearSignalRays();
      
      const { antennas, terminals, blockers } = this.p2_collectSignalNodes(scene);
      
      if (antennas.length > 0 && terminals.length > 0) {
        this.p4_computeFanoutFromAntennas(scene, antennas, terminals, blockers);
              } else {
        console.warn('[SignalHeatRay][Overlay] skip: need antenna+terminal', { source });
      }
    } catch (e) {
      console.warn('[SignalHeatRay][Overlay] failed', { source, e });
    }
  }

  // ===== [CLEANUP:LEGACY_HEATMAP] =====
  // 目的：清理 legacy heatmap 場景資源（plane、texture、material）
  // 呼叫時機：onStartCompute() 開頭，在新運算開始前
  // ====================================
  private disposeLegacyHeatmapAssets(): void {
    if (!this.guardEditWrite('disposeLegacyHeatmapAssets')) return;
    // ✅ 清理 legacy plane
    this.heatmapPlane?.dispose();
    this.heatmapPlane = null;

    // ✅ 清理 legacy texture（舊欄位）
    this.heatmapTexture?.dispose();
    this.heatmapTexture = null;

    // ✅ 清理 new DynamicTexture
    this.heatmapDynTexture?.dispose();
    this.heatmapDynTexture = undefined;

      }

// 用途：從 resultMvp.analysis.charts 取得指定 id 的圖表資料
private getMvpChart(id: string): { title: string; unit: string; data: { label: string; value: number }[] } | null {
  const mvp: any = this.resultService.resultMvp?.() ?? null;
  const charts = mvp?.analysis?.charts ?? [];
  const found = charts.find((c: any) => c.id === id);
  return found ? { title: found.title, unit: found.unit, data: found.data } : null;
}

// 用途：建立 Bar 圖 option
private buildBarOption(title: string, labels: string[], values: number[]): any {
  return {
    backgroundColor: 'transparent',
    title: { text: title, left: 'center', textStyle: { color: '#fff', fontSize: 14 } },
    grid: { left: 40, right: 20, top: 50, bottom: 40 },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#fff' },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: '#fff', formatter: '{value}%' },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    series: [
      {
        type: 'bar',
        data: values,
        barMaxWidth: 90,
        label: { show: true, position: 'top', color: '#fff', formatter: (p: any) => `${Number(p.value).toFixed(2)}%` },
      },
    ],
  };
}

// 用途：建立 Line 圖 option（CDF 用）
private buildLineOption(title: string, labels: string[], values: number[]): any {
  return {
    backgroundColor: 'transparent',
    title: { text: title, left: 'center', textStyle: { color: '#fff', fontSize: 14 } },
    grid: { left: 40, right: 20, top: 50, bottom: 40 },
    xAxis: {
      type: 'category',
      data: labels,
      axisLabel: { color: '#fff' },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: '#fff', formatter: '{value}%' },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.25)' } },
    },
    series: [
      {
        type: 'line',
        data: values,
        smooth: false,
        symbol: 'circle',
        symbolSize: 6,
        label: { show: true, position: 'top', color: '#fff', formatter: (p: any) => `${Number(p.value).toFixed(2)}%` },
      },
    ],
  };
}

// 用途：從 resultMvp 建立四張圖表 options（你現在 NULL 的原因就是沒跑這個）
private buildStatsChartsFromMvp(): void {
  const mvp: any = this.resultService.resultMvp?.() ?? null;
  const ids = (mvp?.analysis?.charts ?? []).map((c: any) => c.id);
  
  const modHist = this.getMvpChart('modulation_hist');
  const modCdf = this.getMvpChart('modulation_cdf');
  const stHist = this.getMvpChart('strength_hist');
  const stCdf = this.getMvpChart('strength_cdf');

  if (!modHist || !modCdf || !stHist || !stCdf) {
    console.warn('[StatsCharts] missing chart data', { modHist, modCdf, stHist, stCdf });
    this.chartOptModHist = null;
    this.chartOptModCdf = null;
    this.chartOptStrengthHist = null;
    this.chartOptStrengthCdf = null;
    return;
  }

  this.chartOptModHist = this.buildBarOption(modHist.title, modHist.data.map(d => d.label), modHist.data.map(d => d.value));
  this.chartOptModCdf = this.buildLineOption(modCdf.title, modCdf.data.map(d => d.label), modCdf.data.map(d => d.value));
  this.chartOptStrengthHist = this.buildBarOption(stHist.title, stHist.data.map(d => d.label), stHist.data.map(d => d.value));
  this.chartOptStrengthCdf = this.buildLineOption(stCdf.title, stCdf.data.map(d => d.label), stCdf.data.map(d => d.value));

  }

// 用途：保存 echarts 實例並在 panel 顯示/切換後強制 resize，避免空白
private _echartsInstances: any[] = [];

onChartInit(ec: any): void {
    this._echartsInstances.push(ec);

  // 初次 init 後延遲一次 resize（確保 DOM layout 已完成）
  setTimeout(() => {
    try { ec.resize(); } catch {}
  }, 0);
}

private resizeAllCharts(): void {
  setTimeout(() => {
    for (const ec of this._echartsInstances) {
      try { ec.resize(); } catch {}
    }
  }, 0);
}

// ===== [SIGRAY:B1.7:CLEANUP_BRIDGE] =====
// Purpose: Dispose all rendered GreasedLine rays when returning to edit mode.
// Notes:
// - Real ray meshes are stored in __sigRayLineMeshes (p4_renderSingleRay pushes into it).
// - __signalRayMeshes is legacy/extra cache; keep best-effort cleanup but prioritize __sigRayLineMeshes.
// ========================================
private clearSignalRays(): void {
  if (!this.guardEditWrite('clearSignalRays')) return;
  const nGreased = this.__sigRayLineMeshes?.length ?? 0;
  const nLegacy = this.__signalRayMeshes?.length ?? 0;

  if (nGreased === 0 && nLegacy === 0) {
        return;
  }

  // 1) Primary: dispose GreasedLine meshes (actual rays)
  if (nGreased > 0) {
    try {
      
      
      this.p4_clearPreviousRay(); // already disposes + clears __sigRayLineMeshes

      
    } catch {}
  }

  // 2) Best-effort: dispose any legacy cached meshes (if any)
  if (nLegacy > 0) {
    for (const m of this.__signalRayMeshes) {
      try { m?.dispose?.(false, true); } catch {}
    }
    this.__signalRayMeshes = [];
  }

  }

  // ===== [SIGRAY:P2:NODE_COLLECTOR] =====
  // Purpose: Collect antennas/terminals/blockers from scene.meshes by metadata.type,
  //          but dedupe by top-level root mesh to avoid counting multi-mesh models.
  // =======================================
private p2_collectSignalNodes(scene: any): {
  antennas: any[];
  terminals: any[];
  blockers: any[];
} {
  const antennas: any[] = [];
  const terminals: any[] = [];
  const blockers: any[] = [];

  const seenA = new Set<number>();
  const seenT = new Set<number>();
  const seenB = new Set<number>();

  const findTypeUp = (m: any): string | null => {
    let cur = m;
    while (cur) {
      const t = (cur as any)?.metadata?.type;
      if (t) return t;
      cur = cur.parent;
    }
    return null;
  };

  const getTopRoot = (m: any): any => {
    let cur = m;
    while (cur?.parent) cur = cur.parent;
    return cur ?? m;
  };

  // 代表 mesh：用來取 position（root 可能是 TransformNode/空節點時，改用原 mesh）
  const pickRepresentative = (root: any, leaf: any): any => {
    const canPos = typeof root?.getAbsolutePosition === 'function' || root?.position;
    return canPos ? root : leaf;
  };

  for (const m of scene.meshes ?? []) {
    const type = findTypeUp(m);
    if (!type) continue;

    if (type === 'antenna') {
      const root = getTopRoot(m);
      const key = root.uniqueId;
      if (!seenA.has(key)) {
        seenA.add(key);
        antennas.push(pickRepresentative(root, m));
      }
    } else if (type === 'terminal') {
      const root = getTopRoot(m);
      const key = root.uniqueId;
      if (!seenT.has(key)) {
        seenT.add(key);
        terminals.push(pickRepresentative(root, m));
      }
    } else if (type === 'building' || type === 'obstacle') {
      // ✅ blocker：用建築 id 去重，但實際 push 的仍是 leaf mesh（確保只有 AbstractMesh）
      const root = getTopRoot(m);
      const key = m.metadata?.buildingId ?? root.uniqueId ?? m.name ?? m.uniqueId;
      if (!seenB.has(key)) {
        seenB.add(key);
        blockers.push(m); // ✅ 只 push leaf mesh，避免 TransformNode 進入 ray test
      }
    }
  }

  return { antennas, terminals, blockers };
}

// ===== [SIGRAY:P3:LINK_BUDGET] =====
// Purpose: Compute one link budget for A0->T0 with FSPL + penetration penalties.
// Inputs: scene, antenna mesh, terminal mesh, blockers (meshes)
// Outputs: console logs (hits/fspl/rxDbm)
// Notes: v1 uses per-hit fixed penalties and may over-count if a building has multiple meshes.
// ===================================
private p3_computeSingleLinkBudget(
  scene: any,
  antennaMesh: any,
  terminalMesh: any,
  blockers: any[]
): void {
  const from = antennaMesh.getAbsolutePosition?.()?.clone?.() ?? antennaMesh.position?.clone?.();
  const to = terminalMesh.getAbsolutePosition?.()?.clone?.() ?? terminalMesh.position?.clone?.();

  if (!from || !to) {
    console.warn('[SignalHeatRay][P3] abort: cannot read A/T positions');
    return;
  }

  const vec = to.subtract(from);
  const distanceM = vec.length();
  const dir = vec.normalize();

  // ---- v1 hardcode parameters ----
  const TX_DBM = 30;           // hardcode
  const FREQ_MHZ = 3500;       // hardcode
  const LOSS_DB_BUILDING = 15; // hardcode
  const LOSS_DB_OBSTACLE = 5;  // hardcode
  // --------------------------------

  // Ray length equals A->T distance (terminal decides direction)
  const ray = new Ray(from, dir, distanceM);

  // If you don't expose BABYLON to window, use imported Ray (recommended).
  // We'll assume you will import Ray from @babylonjs/core and replace the above with:
  // const ray = new Ray(from, dir, distanceM);

  if (!ray) {
    console.warn('[SignalHeatRay][P3] abort: Ray class not available. Import Ray from @babylonjs/core.');
    return;
  }

  // Build a quick lookup set for blocker ids to filter picks
  const blockerIdSet = new Set<number>((blockers ?? []).map((b: any) => b.uniqueId));

  const picks = scene.multiPickWithRay(ray, (m: any) => {
    if (!m || !m.isPickable) return false;
    return blockerIdSet.has(m.uniqueId);
  }) ?? [];

  const hits = picks
    .filter((p: any) => p?.hit && p?.pickedMesh && p?.pickedPoint)
    .sort((a: any, b: any) => (a.distance ?? 0) - (b.distance ?? 0))
    .map((p: any) => {
      const mesh = p.pickedMesh;
      // metadata might be on mesh itself; if not, treat unknown as obstacle for v1
      const t = (mesh as any)?.metadata?.type;
      const penaltyDb = (t === 'building') ? LOSS_DB_BUILDING : LOSS_DB_OBSTACLE;
      return {
        meshId: mesh.uniqueId,
        meshName: mesh.name,
        type: t ?? 'obstacle',
        distanceM: p.distance ?? 0,
        penaltyDb,
      };
    });

  // ----- [SIGRAY:P3.1:DEDUPE_HITS] -----
  // Dedupe hits by top root to avoid multi-mesh building over-penalization.
  const getTopRoot = (m: any) => {
    let cur = m;
    while (cur?.parent) cur = cur.parent;
    return cur ?? m;
  };

  const seenHitRoot = new Set<number>();
  const dedupedHits: any[] = [];

  for (const h of hits) {
    const root = getTopRoot(scene.getMeshByUniqueId?.(h.meshId) ?? null);
    const key = root?.uniqueId ?? h.meshId;
    if (seenHitRoot.has(key)) continue;
    seenHitRoot.add(key);
    dedupedHits.push(h);
  }

  // ===== [SIGRAY:P3:LOSS_ACCUM] =====
  // Purpose: Accumulate penetration loss from all hits (v1 = sum of per-hit penalty).
  // =================================
  const penalties = dedupedHits.map((h: any) => Number(h.penaltyDb ?? 0));
  const penetrationLossDb = penalties.reduce((sum: number, v: number) => sum + v, 0);

  
  // FSPL(dB)=32.44 + 20log10(f_MHz) + 20log10(d_km)
  const dKm = Math.max(distanceM / 1000, 0.001);
  const fsplDb = 32.44 + 20 * Math.log10(Math.max(FREQ_MHZ, 1)) + 20 * Math.log10(dKm);

  const rxDbm = TX_DBM - fsplDb - penetrationLossDb;

  // ===== [SIGRAY:P4:CALL_RENDER] =====
  this.p4_renderSingleRay(scene, from, to, rxDbm);

  
  // Optional: print first few hits to validate ordering & penalty
  
  if (hits.length > 0) {
    console.table(
      hits.slice(0, 10).map((h: any, idx: number) => ({
        idx,
        type: h.type,
        meshId: h.meshId,
        meshName: h.meshName,
        distanceM: Number(h.distanceM?.toFixed?.(2) ?? h.distanceM),
        penaltyDb: h.penaltyDb,
      }))
    );
  }
}

// ===== [SIGRAY:P4.4:FANOUT_ALL_ANTENNAS] =====
// Purpose: Multi-antenna fanout (each antenna -> all terminals)
// Notes:
// - Clears previous rays ONCE per run
// - Reuses existing single-antenna fanout logic
// - Does NOT change ray math / rendering / cache behavior
// =============================================
private p4_computeFanoutFromAntennas(
  scene: Scene,
  antennas: AbstractMesh[],
  terminals: AbstractMesh[],
  blockers: AbstractMesh[]
): void {
  if (!antennas.length || !terminals.length) {
    console.warn('[SignalHeatRay][P4.4] abort: no antennas or terminals');
    return;
  }

  // 清一次就好，讓多基站結果累積
  this.p4_clearPreviousRay();

  
  const before = this.__sigRayLineMeshes.length;

  antennas.forEach((antenna, ai) => {
    
    for (let ti = 0; ti < terminals.length; ti++) {
      const t = terminals[ti];

      // 重用你既有的「單一 A->T 計算 + 渲染」方法（不要改它的內容）
      this.p3_computeSingleLinkBudget(scene, antenna, t, blockers);

      // v1 guardrail：每台基站最多畫 50 條（沿用你原本 fanout 的規則）
      if (ti >= 49) {
        console.warn('[SignalHeatRay][P4.4] stop after 50 terminals (v1 guardrail)', {
          ai,
          antennaId: antenna?.uniqueId,
        });
        break;
      }
    }


      });

  }

// ===== [SIGRAY:P4:CLEAR] =====
// Purpose: Remove previously rendered ray line (so we don't accumulate lines).
// =================================
private p4_clearPreviousRay(): void {
  if (!this.guardEditWrite('p4_clearPreviousRay')) return;
  for (const m of this.__sigRayLineMeshes) {
    try { m.dispose(false, true); } catch {}
  }
  this.__sigRayLineMeshes = [];
}


// ===== [SIGRAY:P4:COLOR_MAP] =====
// Purpose: Map rx dBm to heat buckets required by spec.
// Spec: strong(red)=-1.0, mid(yellow/green)=-0.5, weak(blue)=0.0
// =================================
// ===== [SIGRAY:P4.2:COLOR_BUCKETS] =====
// Purpose: Discrete single-color buckets (no gradient).
// Strong -> Weak: Red -> Orange -> Yellow -> Green
// ======================================
private p4_mapRxToHeat(rxDbm: number): {
  bucket: 'red' | 'orange' | 'yellow' | 'green';
  label: 'strong' | 'good' | 'mid' | 'weak';
} {
  // v1 thresholds (hardcode, easy to tune)
  if (rxDbm >= -55) return { bucket: 'red', label: 'strong' };
  if (rxDbm >= -65) return { bucket: 'orange', label: 'good' };
  if (rxDbm >= -75) return { bucket: 'yellow', label: 'mid' };
  return { bucket: 'green', label: 'weak' };
}


private p4_bucketToColor3(bucket: 'red' | 'orange' | 'yellow' | 'green'): Color3 {
  switch (bucket) {
    case 'red': return new Color3(1, 0, 0);
    case 'orange': return new Color3(1, 0.5, 0);
    case 'yellow': return new Color3(1, 1, 0);
    case 'green': return new Color3(0, 1, 0);
  }
}


// ===== [SIGRAY:P4:RENDER_SINGLE] =====
// Purpose: Render one ray (A->T) as GreasedLine, colored by rxDbm.
// =================================
private p4_renderSingleRay(scene: any, from: any, to: any, rxDbm: number): void {
  if (!this.guardEditWrite('p4_renderSingleRay')) return;
  const { bucket, label } = this.p4_mapRxToHeat(rxDbm);
  const color = this.p4_bucketToColor3(bucket);

  

  const points = [from, to];
  const line = CreateGreasedLine('signal_heat_ray', { points }, scene) as any;

  // Configure via plugin material on the mesh (no GreasedLineMaterial import needed)
  const grlMat = line.greasedLineMaterial;
  if (!grlMat) {
    console.warn('[SignalHeatRay][P4] greasedLineMaterial not available on line mesh');
  } else {
    grlMat.width = 0.5;       // start a bit thicker for visibility; you can reduce later
    grlMat.setColor(color);
  }

  this.__sigRayLineMeshes.push(line);

  
}

  // -------------------- loading overlay --------------------
  loading = false;
  loadingMessage = '';

  loadingError = false;
  loadingErrorMessage = '';
  // ===== [SIM_API_PHASE5][COMPUTE_LOADING_STATE] =====
  computeLoading = false;
  computeLoadingError = false;
  computeLoadingErrorMessage = '';

  // [WP6][ANCHOR:T1] Compute loading state (separate from map/building loading)
  computeProgressPercent = 0;

  private openComputeLoading(): void {
    this.computeLoading = true;
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
  }

  private closeComputeLoading(): void {
    this.computeLoading = false;
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
  }

  private showComputeFailure(message = '運算失敗，請再試一次'): void {
    this.stopComputeProgressTicker();

    this.computeLoading = true;
    this.computeLoadingError = true;
    this.computeLoadingErrorMessage = message;
  }

  private getComputeFailureMessage(err: any): string {
  const status = Number(err?.status);

  if (status === 504) {
    return '運算逾時，請再試一次';
  }

  if (err instanceof TimeoutError || err?.name === 'TimeoutError') {
    return '運算逾時，請再試一次';
  }

  const message = String(err?.message ?? '').trim();

  if (
    message.includes('timeout') ||
    message.includes('Timeout') ||
    message.includes('progress polling timeout')
  ) {
    return '運算逾時，請再試一次';
  }

  return '運算失敗，請再試一次';
}

  private __computeProgressTimer: any = null;

  // [WP6][ANCHOR:T2] Start/stop lightweight progress ticker (0 -> 95, finalize to 100)
  private startComputeProgressTicker(): void {
    this.computeProgressPercent = 0;

    if (this.__computeProgressTimer) {
      clearInterval(this.__computeProgressTimer);
      this.__computeProgressTimer = null;
    }

    this.__computeProgressTimer = setInterval(() => {
      if (!this.computeLoading) return;
      if (this.computeProgressPercent >= 95) return;

      const inc = 1 + Math.floor(Math.random() * 3); // 1~3
      this.computeProgressPercent = Math.min(95, this.computeProgressPercent + inc);
    }, 120);
  }

  private stopComputeProgressTicker(): void {
    if (this.__computeProgressTimer) {
      clearInterval(this.__computeProgressTimer);
      this.__computeProgressTimer = null;
    }
  }

  // ===== [SIM_API_PHASE5][COMPUTE_LOADING_PROGRESS] =====
  retryStartCompute(): void {
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
    this.computeLoading = false;

    queueMicrotask(() => {
      void this.onStartCompute();
    });
  }

  cancelStartCompute(): void {
    this.stopComputeProgressTicker();
    this.computeLoading = false;
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
    try {
      this.resultService.resetToEdit();
    } catch {}
  }

  get toolbarProjectName(): string {
    return this.sceneName || this.fieldSettingsState.projectName || '未命名專案';
  }

  canOpenStoredResult(): boolean {
    return this.historyResultAvailable && !this.isLoadingStoredResult;
  }

  async onOpenStoredResult(): Promise<void> {
    if (!this.canOpenStoredResult()) return;

    const taskId = String(
      this.lastStoredResultTaskId ||
      this.storedTaskId ||
      this.extractTaskId(this.completeCalcResult) ||
      this.extractTaskId(this.loadedHistoryDetail) ||
      ''
    ).trim();
    const sessionId = String(
      this.loadedHistorySessionId ||
      this.extractSessionId(this.completeCalcResult) ||
      this.auth.getSessionInfo() ||
      this.resolvePhase1SessionId() ||
      ''
    ).trim();
    const userId = String(this.auth.getUserId() ?? '').trim();

    if (!taskId || !sessionId || !userId) {
      this.alertService.error('無法載入運算結果：缺少 taskId 或 sessionId。');
      return;
    }

    this.isLoadingStoredResult = true;
    this.setLoading(true, '載入運算結果...');
    try {
      const [detailRaw, heatmapRaw] = await Promise.all([
        firstValueFrom(this.taskApiService.getHistoryDetail(userId, sessionId, taskId)),
        firstValueFrom(this.resultApiService.getHeatmap(taskId, sessionId)),
      ]);

      const normalized = normalizeCompleteCalcResultResponse(detailRaw);
      const detailMeta = resolveTaskOutputMetadata(normalized);
      this.loadedHistoryDetail = normalized;
      if (detailMeta.sessionId) {
        this.loadedHistorySessionId = detailMeta.sessionId;
      }
      this.rememberStoredResultTaskId(detailMeta.taskId || taskId);

      const merged = mergeHeatmapIntoCompleteCalcResult(normalized, heatmapRaw);
      await this.enterResultModeFromCompleteResult(merged);
    } catch (err: any) {
      console.error('[HistoryResult] load failed', err);
      const msg = String(err?.error?.msg ?? err?.message ?? '').trim();
      this.alertService.error(msg ? `載入運算結果失敗：${msg}` : '載入運算結果失敗，請稍後再試。');
    } finally {
      this.setLoading(false);
      this.isLoadingStoredResult = false;
    }
  }

  onBackToNewProject(): void {
    this.router.navigate(['/project/new']);
  }

  // -------------------- Two-stage workflow state --------------------
  stage: 'edit' = 'edit';

  committedMapData: any | null = null; // GeneratedSceneAssets

  sceneName: string = '工研院'; 
  location: string = '戶外';

  /** MapPicker bbox 推導之場域尺寸與中心（Web Mercator m） */
  committedMapMeta: CommittedMapMeta | null = null;

  /** 場域設定：UI 與 /api/simulation 共用此狀態 */
  fieldSettingsState: EditSceneFieldSettingsState = {
    projectName: '',
    networkType: '5G',
    defaultPathLossModel: buildDefaultPathLossModelForNetwork('5G'),
    band: '',
    wifiBand: '2.4GHz',
    fieldMapSource: 'gis',
    length: 0,
    width: 0,
    height: 0,
    cutHeights: ['1.05', '', ''],
    //解析度調整
    heatmapGrid: '4x4',
    rsrpThreshold: SIMULATION_SEED_FALLBACK.rsrpThreshold,
    sinrThreshold: SIMULATION_SEED_FALLBACK.sinrThreshold,
    solverConfig: createDefaultPublicSolverConfig(),
    gpsOriginLat: null,
    gpsOriginLon: null,
    gpsOriginAlt: 0,
  };

  /** 使用者手動改過座標原點緯經度後，不再被地圖框選覆寫。 */
  private gpsOriginCustomized = false;

  /** 座標輸入與結果頁顯示共用。相對座標為 x,y,z（公尺）；經緯度另顯示高度（公尺）。 */
  coordInputMode: CoordInputMode = 'relative';

  /** 已確認的網路種類（切換需確認清除基站時可還原） */
  private committedNetworkType: ProjectNetworkType = '5G';
  private committedFiveGBand = '';
  private committedWifiBand = '2.4GHz';
  private committedPathLossModel: DefaultPathLossModel = buildDefaultPathLossModelForNetwork('5G');

  private readonly R_EARTH_META = 6378137;

  //---------------------左右工具欄--------------------
  // 用途：接收 LeftSidebar 的 toolChange（Edit/Result 共用），並在 charts 時生成圖表 options
  handleLeftToolChange(tool: LeftToolType): void {
    
        this.leftToolType = tool; // 更新後 *ngIf / ngSwitch 才會過關

    // 只在打開「統計資訊」時生成（避免時序問題導致 options 永遠是 null）
    if (tool === 'charts') {
      this.buildStatsChartsFromMvp();
    }

      }


  handleRightPanelChange(panel: RightPanelType): void {
        this.rightPanelType = panel;
  }

  // -------------------- Babylon --------------------
  engine: Engine | null = null;
  scene: Scene | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private windowResizeHandler: (() => void) | null = null;
  private resizeRafId: number | null = null;
  private lastResizeW = 0;
  private lastResizeH = 0;

  fpsCamera: UniversalCamera | null = null;

  light: HemisphericLight | null = null;

  // -------------------- Phase 4: Placement Mode --------------------
  // Stage B 放置系統的「放置模式」狀態。
  // - none: 不進入放置流程（點擊只做一般選取）
  // - antenna: 放置基站（src/assets/models/antenna.glb）
  // - terminal: 放置行動終端（src/assets/models/phone.glb）
  // - obstacle: 放置障礙物（primitive：box/cylinder/...）
  // - landscape: 景觀物件（tree）
  // - observeZone/customZone: 區域框選（半透明、穿牆、非障礙）
  placementMode:
    | 'none'
    | 'antenna'
    | 'terminal'
    | 'obstacle'
    | 'landscape'
    | 'observeZone'
    | 'customZone'
    | 'ris' = 'none';


    /**
   * Phase 4: pending placement item id（由左側按鈕決定）
   * - obstacle: 'box' | 'sphere' | 'cylinder'
   * - landscape: 'tree'
   * - observeZone/customZone: 你按鈕的 id（用於 debug）
   */
  phase4PendingItemId: string | null = null;

  // Phase 2: double-click to edit (gizmo)
  private phase2LastClickAt = 0;
  private phase2LastClickPickId: number | null = null;
  private readonly PHASE2_DBLCLICK_MS = 280; // 可微調，但先固定

  private phase2EditingMesh: AbstractMesh | null = null;

  // -------------------- Phase 2.2: selection / editing state --------------------
  private phase2SelectedOwner: AbstractMesh | null = null;
  private phase2EditingOwner: AbstractMesh | null = null;
  // -------------------- End Phase 2.2 --------------------

  /** XZ-plane drag behavior attached to the currently-editing mesh. Null when nothing is editing. */
  private movePointerDragBehavior: PointerDragBehavior | null = null;
  /** Mesh that currently owns movePointerDragBehavior; used for reliable detach without relying on Babylon private _attachedNode. */
  private movePointerDragOwner: AbstractMesh | null = null;

  /** Mutual-exclusion mode: 'drag' = PointerDragBehavior only; 'gizmo' = gizmo only; null = nothing selected. */
  private transformControlMode: 'drag' | 'gizmo' | null = null;

  // -------------------- Spawn defaults (Phase 4/5) --------------------
  // 先 hardcode，之後再參數化
  private readonly DEFAULT_ANTENNA_HEIGHT_M = 5;   // 你可調：6~15；GLB 天線 spawnAntennaAt 依此縮到目標高度
  /** 程序化 5G 基站從桿底到灰色機體頂端的高度（不含頂部細天線）。 */
  private readonly STANDARD_ANTENNA_TARGET_HEIGHT_M = 2.0;
  private readonly WIFI_AP_HEIGHT_M = 0.6;
  /** 手機原型約 0.15 m，放大到看得出形狀，仍明顯小於基站。 */
  private readonly DEFAULT_TERMINAL_HEIGHT_M = 0.5;
  /** 反射面板長邊（模型 6×4 比例）。 */
  private readonly RIS_PANEL_WIDTH_M = 1.2;
  private readonly RIS_PANEL_MODEL_WIDTH = 6;

  /**
   * 遠看時基站／RIS／手機／可放置位置會按同一倍率一起放大，讓 2 m 的參考尺寸至少佔
   * MODEL_VISIBLE_MIN_PX 像素；靠近時回到基準比例。
   * 可放置位置沒有實體尺寸，幾何比基站小一號，遠看仍用同一套倍率。
   */
  private readonly MODEL_VISIBLE_REF_M = 2;
  private readonly MODEL_VISIBLE_MIN_PX = 44;
  private readonly MODEL_VISIBLE_MAX_FACTOR = 12;
  private readonly MODEL_VISIBLE_CATEGORIES = new Set<RegistryCategory>([
    'existingBs',
    'intelligentPanel',
    'ue',
    'candidateBs',
    'candidateRis',
  ]);
  /** 可放置標記近看約 1.6 m，遠看跟基站同一套放大。 */
  private readonly PLACEABLE_MARKER_VISUAL_SCALE = 1.3;
  private readonly PLACEABLE_MARKER_HEAD_RADIUS_M = 0.22;
  private readonly PLACEABLE_MARKER_STEM_HEIGHT_M = 1.05;
  private readonly PLACEABLE_MARKER_STEM_RADIUS_M = 0.04;
  private readonly PLACEABLE_MARKER_BASE_RADIUS_M = 0.38;

  // 角度校正（若模型倒下，常見是 X 軸 +90°）
  // 若你調完發現反而更怪，把 X 改回 0 即可
  private readonly DEFAULT_ANTENNA_ROT = new Vector3(-Math.PI / 2, 0, 0);
  private readonly DEFAULT_TERMINAL_ROT = new Vector3(-Math.PI / 2, 0, 0);
  // -------------------- End defaults --------------------

/**
 * Phase 4: Single-shot placement guard.
 * When a placement click happens we store intent here so async template loading
 * (antenna/terminal) won't be canceled by immediately resetting placementMode to 'none'.
 */
private phase4SingleShot: null | {
  mode: 'antenna' | 'terminal' | 'obstacle' | 'landscape' | 'observeZone' | 'customZone' | 'ris';
  itemId: string | null;
  point: Vector3;
  placedOn: 'ground' | 'building';
} = null;

private __antennaPlaceableSeq = 0;
  private __placeableSeq = 0;

  private spawnPlaceablePinMarkerAt(
    markerType: 'antenna_placeable' | 'ris_placeable',
    color: Color3,
    point: Vector3,
    placedOn: 'ground' | 'building'
  ): void {
    if (!this.scene) return;

    const seq = ++this.__placeableSeq;

    // 不可見 Mesh 當 owner，選取／拖曳／gizmo 才能跟著整支標記走。
    // TransformNode 會被互動解析當成不可選，拖曳會落到子網格，位置就會亂飛。
    const root = MeshBuilder.CreateBox(`${markerType}_owner_${seq}`, { size: 0.05 }, this.scene);
    root.isVisible = false;
    root.isPickable = true;
    root.position.copyFrom(point);

    const headRadius = this.PLACEABLE_MARKER_HEAD_RADIUS_M;
    const stemHeight = this.PLACEABLE_MARKER_STEM_HEIGHT_M;
    const stemRadius = this.PLACEABLE_MARKER_STEM_RADIUS_M;
    const baseRadius = this.PLACEABLE_MARKER_BASE_RADIUS_M;

    // Material
    const mat = new StandardMaterial(`${markerType}_mat_${seq}`, this.scene);
    mat.diffuseColor = color;
    mat.emissiveColor = color.scale(0.15);
    mat.specularColor = new Color3(0.25, 0.25, 0.25);
    mat.specularPower = 64;

    // Head (sphere) — 永遠是正圓
    const head = MeshBuilder.CreateSphere(
      `${markerType}_head_${seq}`,
      { diameter: headRadius * 2, segments: 48 },
      this.scene
    );
    head.parent = root;
    head.material = mat;
    head.position.y = stemHeight + headRadius * 0.55;
    head.isPickable = true;

    // Stem
    const stem = MeshBuilder.CreateCylinder(
      `${markerType}_stem_${seq}`,
      { height: stemHeight, diameter: stemRadius * 2, tessellation: 24 },
      this.scene
    );
    stem.parent = root;
    stem.material = mat;
    stem.position.y = stemHeight * 0.5;
    stem.isPickable = true;

    // Base disc (shadow)
    const baseDisc = MeshBuilder.CreateDisc(
      `${markerType}_base_${seq}`,
      { radius: baseRadius, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE },
      this.scene
    );
    baseDisc.parent = root;
    baseDisc.rotation.x = Math.PI / 2;
    baseDisc.position.y = 0.01;

    const baseMat = new StandardMaterial(`${markerType}_base_mat_${seq}`, this.scene);
    baseMat.diffuseColor = color.scale(0.35);
    baseMat.emissiveColor = color.scale(0.05);
    baseMat.alpha = 0.85;
    baseDisc.material = baseMat;
    baseDisc.isPickable = true;

    // Metadata (put on all pickable meshes)
    const md = {
      type: markerType,
      itemId: markerType,
      placedOn,
    };

    head.metadata = { ...(head.metadata ?? {}), ...md };
    stem.metadata = { ...(stem.metadata ?? {}), ...md };
    baseDisc.metadata = { ...(baseDisc.metadata ?? {}), ...md };
    root.metadata = {
      ...(root.metadata ?? {}),
      ...md,
      visualBaseScale: this.PLACEABLE_MARKER_VISUAL_SCALE,
    };
    this.attachMeshesToOwner(root, [head, stem, baseDisc]);

    // 底部對齊點擊的表面，不要吸回世界座標 y=0（地圖地板常常不在 y=0）。
    root.computeWorldMatrix(true);
    let minY = Infinity;
    for (const mesh of [head, stem, baseDisc]) {
      mesh.computeWorldMatrix(true);
      minY = Math.min(minY, mesh.getBoundingInfo().boundingBox.minimumWorld.y);
    }
    if (Number.isFinite(minY)) {
      root.position.y += (point.y ?? 0) - minY;
    }
    root.computeWorldMatrix(true);

    // ===== Store Integration =====
    // 與基站／RIS 相同：列座標是地板左下角為原點，避免地圖不在世界原點時來回換算把標記甩走。
    const abs = root.getAbsolutePosition();
    const local = this.sceneWorldToFloorLocalRow(abs.x, abs.z);

    if (markerType === 'antenna_placeable') {
      const candidateBsRow = this.fieldDomainStore.addCandidateBs({
        x: local.x,
        y: local.y,
        z: abs.y,
        ownerMeshId: root.uniqueId,
        objectName: 'antenna_placeable',
      });
      // [Step2A][CandidateBsRegistry] Attach metadata and register
      this.attachFieldRowMetadata(root, candidateBsRow.id);
      const childMeshes = root.getChildMeshes ? root.getChildMeshes(false) : [];
      for (const m of childMeshes) {
        this.attachFieldRowMetadata(m, candidateBsRow.id);
      }
            this.registerSceneObjectForFieldRow(
        candidateBsRow.id,
        'candidateBs',
        root,
        childMeshes[0] ?? null,
        'candidateBs',
        'antenna_placeable'
      );
      this.finalizeOwnerHierarchy(
        root,
        candidateBsRow.id,
        'candidateBs',
        markerType,
        'spawnPlaceablePinMarkerAt'
      );

            this.debugFieldStore('CandidateBs');
    } else if (markerType === 'ris_placeable') {
      const candidateRisRow = this.fieldDomainStore.addCandidateRis({
        x: local.x,
        y: local.y,
        z: abs.y,
        ownerMeshId: root.uniqueId,
        objectName: 'ris_placeable',
      });
      // [Step2A][CandidateRisRegistry] Attach metadata and register
      this.attachFieldRowMetadata(root, candidateRisRow.id);
      const childMeshes = root.getChildMeshes ? root.getChildMeshes(false) : [];
      for (const m of childMeshes) {
        this.attachFieldRowMetadata(m, candidateRisRow.id);
      }
            this.registerSceneObjectForFieldRow(
        candidateRisRow.id,
        'candidateRis',
        root,
        childMeshes[0] ?? null,
        'candidateRis',
        'ris_placeable'
      );
      this.finalizeOwnerHierarchy(
        root,
        candidateRisRow.id,
        'candidateRis',
        markerType,
        'spawnPlaceablePinMarkerAt'
      );

            this.debugFieldStore('CandidateRis');
    }

      }

  // -------------------- Phase 4: Antenna GLB cache (Stage B spawn) --------------------
  // 用於快取載入後的天線模板（避免每次放置都重新 load glb）
  private antennaTemplateRoot: any | null = null;
  private isLoadingAntennaTemplate = false;
  // -------------------- Phase 4: DAS Antenna GLB cache (Stage B spawn) --------------------
  // DAS 天線模板快取（分開管理以支援多種天線類型）
  private dasAntennaAssetContainer: AssetContainer | null = null;
  private isLoadingDasAntennaTemplate = false;
  // -------------------- Phase 4: Terminal(Phone) GLB cache (Stage B spawn) --------------------
  private terminalTemplateRoot: any | null = null;
  private isLoadingTerminalTemplate = false;
  // -------------------- Landscape template (jungle_tree.glb) --------------------
  private mapleTreeTemplateRoot: TransformNode | null = null;
  private mapleTreeTemplatePromise: Promise<void> | null = null;

  // Stage B runtime
  gizmoManager: GizmoManager | null = null;
  floorMesh: Mesh | null = null;

  /** Debug-only marker meshes for building payload reprojection check. Cleared each run. */
  private buildingReprojectDebugMeshes: AbstractMesh[] = [];

  // 你原本既有狀態（保留）
  /** Phase 5: leaving field panel (rightPanelType !== 'field') clears card/gizmo via setter. */
  private _rightPanelType: RightPanelType = null;
  get rightPanelType(): RightPanelType {
    return this._rightPanelType;
  }
  set rightPanelType(value: RightPanelType) {
    const wasFieldPanel = this._rightPanelType === 'field';
    this._rightPanelType = value;
    if (wasFieldPanel && value !== 'field') {
      this.clearCurrentSelection();
    }
  }
  /** 右鍵選單導向場域 panel 時，帶入的 field row id（供 field panel 當 selected item） */
  selectedContextRowId: string | null = null;
  /** 右鍵要求開 RIS / UE 設定時，由 EditScene 記錄、由 EditFieldPanel 消費（不直接開 modal） */
  pendingSettingsOpenAction: 'ris' | 'ue' | null = null;
  existingBsSettingsOpen = false;
  existingBsSettingsTarget: ExistingBsFieldRow | null = null;
  antennaSettingsOpen = false;
  antennaSettingsTarget: ExistingBsFieldRow | CandidateBsFieldRow | null = null;
  antennaSettingsVariant: 'full' | 'placeable' = 'full';
  antennaSettingsAntennaNo = 1;
  /** 一般基站天線參數只留在畫面上，不寫回場域、也不打 API。 */
  private readonly bsAntennaUiState = new Map<string, {
    nextNo: number;
    drafts: Record<number, { installation: 'custom' | 'ceiling' | 'wall'; angleMode: 'system' | 'custom'; gain: number }>;
  }>();
  zonePathLossOpen = false;
  zonePathLossRows: any[] = [];
  zonePathLossDefaultModelId: number | null = null;
  objectSettingsOpen = false;
  objectSettingsTarget: any | null = null;
  leftToolType: LeftToolType = null;
  editorMode: 'view' | 'placing' | 'editing' = 'view';
  isPlacingObject = false;
  isGizmoDragging = false;
  private isObjectDragging = false;
  private altHeld = false;

  cityRoot: TransformNode | null = null;
  sceneScale = 100;
  verticalSpeed = 2;

  // 用途：ECharts 四張圖的 options（charts panel 使用）
  public chartOptModHist: any = null;
  public chartOptModCdf: any = null;
  public chartOptStrengthHist: any = null;
  public chartOptStrengthCdf: any = null;

  // -------------------- Stage B Camera Input (Keyboard State) --------------------
  private stageBKeyState: Record<string, boolean> = {};
  private stageBInputBound = false;

  private stageBKeyboardObserver?: any;
  private stageBBeforeRenderObserver?: any;

  // -------------------- Stage B Mouse Look --------------------
  private stageBMouseDown = false;
  private stageBMouseButton: number | null = null;
  private stageBLastMouseX = 0;
  private stageBLastMouseY = 0;
  private stageBMouseStartX = 0;
  private stageBMouseStartY = 0;
  private stageBMouseDragged = false;

  // sensitivity（之後可調，不在本次驗收範圍）
  private stageBMouseSensitivity = 0.001;  // 左鍵拖曳：旋轉視角靈敏度
  private stageBMousePanSensitivity = 0.1;  // 右鍵拖曳：平移視角靈敏度
  private readonly stageBRightClickDragThreshold = 4;
  
  // -------------------- Stage B Wheel Zoom (Position) --------------------
  private stageBWheelMoveStep = 5;

  // -------------------- Stage B Orbit (Left-drag) --------------------
  // Orbit target: the point the camera orbits around (Babylon Sandbox style)
  private orbitTarget: Vector3 = Vector3.Zero();
  private orbitRadius = 100;
  private orbitAlpha = Math.PI;  // azimuth angle (XZ plane)
  private orbitBeta = Math.PI / 3; // polar angle from Y axis
  private stageBOrbitSensitivity = 0.005; // radians per pixel
  // -------------------- Leaflet --------------------

  /* ===== [Patch 5A] Field Domain Store → Scene Sync ===== */

  private syncFieldRowsToScene(state: FieldDomainState): void {
    // Skip echo-back when we are mid-drag or already pushing scene→store; otherwise the
    // row we just wrote will be re-applied to all matching meshes (including the
    // duplicate's owner if any lookup fallback returns the wrong node), which manifests
    // as the duplicate / original snapping to each other's positions.
    if (this.isApplyingSceneToFieldStore) return;
    this.isApplyingFieldStoreToScene = true;

    try {
      // [Step2A][ClearPipeline] Remove scene objects whose rows were deleted from store
      this.reconcileRemovedRegisteredSceneObjects(state);

      const storeReadyForReconcile =
        !!state &&
        (
          (state.obstacles?.length ?? 0) > 0 ||
          (state.existingBs?.length ?? 0) > 0 ||
          (state.intelligentPanels?.length ?? 0) > 0 ||
          (state.ueList?.length ?? 0) > 0
        );
      if (storeReadyForReconcile) {
        this.reconcileRemovedObstacleSceneObjects(state);
      }

      // Obstacle
      for (const row of state.obstacles) {
        this.applyObstacleRowToScene(row);
      }

      // Zone
      for (const row of state.zones) {
        this.applyZoneRowToScene(row);
      }

      // Observe
      const observeRows = (state as any).observePoints ?? state.observes;
      for (const row of observeRows) {
        this.applyObserveRowToScene(row);
      }

      // existing BS
      for (const row of state.existingBs) {
        this.applyExistingBsRowToScene(row);
      }

      // RIS
      for (const row of state.intelligentPanels) {
        this.applyRisRowToScene(row);
      }

      // candidate BS
      for (const row of state.candidateBs) {
        this.applyCandidateBsRowToScene(row);
      }

      // candidate RIS
      for (const row of state.candidateRis) {
        this.applyPositionRowToScene(row);
      }

      // UE
      for (const row of state.ueList) {
        this.applyPositionRowToScene(row);
      }

    } finally {
      this.isApplyingFieldStoreToScene = false;
    }
  }

  // ===== [Patch 6.2] Attach row.id as metadata.fieldRowId for unified lookup =====
  private attachFieldRowMetadata(target: any, rowId: string): void {
    if (!target) return;

    if (!target.metadata) {
      target.metadata = {};
    }

    target.metadata.fieldRowId = rowId;
  }

  private debugOwnerHierarchy(
    owner: TransformNode | AbstractMesh | null | undefined,
    tag: string = 'debugOwnerHierarchy'
  ): void {
    if (!owner) {
      console.warn('[HierarchyCheck] no owner', { tag });
      return;
    }

    const children = owner.getChildMeshes?.(false) ?? [];

      }

  private debugOwnerTransform(
    owner: TransformNode | AbstractMesh | null | undefined,
    tag: string = 'debugOwnerTransform'
  ): void {
    if (!owner) {
      console.warn('[TransformDebug] no owner', { tag });
      return;
    }

    const ownerAny: any = owner;
    owner.computeWorldMatrix?.(true);

    const children = owner.getChildMeshes?.(false) ?? [];

    
    
    try {
      const hv = owner.getHierarchyBoundingVectors?.(true);
          } catch (err) {
      console.warn('[TransformDebug][Bounds] failed', { tag, err });
    }
  }

  private attachMeshesToOwner(
    owner: TransformNode | AbstractMesh,
    meshes: Array<AbstractMesh | null | undefined>
  ): void {
    if (!owner) return;

    for (const mesh of meshes) {
      if (!mesh) continue;
      if (mesh === owner) continue;
      mesh.parent = owner as any;
    }
  }

  private reparentLooseChildrenToOwner(
    owner: TransformNode | AbstractMesh,
    predicate: (mesh: AbstractMesh) => boolean
  ): void {
    if (!owner || !this.scene) return;

    const ownerUid = owner.uniqueId;

    for (const mesh of this.scene.meshes) {
      if (!mesh) continue;
      if (mesh === owner) continue;
      if (mesh.parent === owner) continue;
      if (
        mesh.parent &&
        this.resolveSceneObjectOwner(mesh.parent as any)?.uniqueId === ownerUid
      ) {
        continue;
      }

      if (predicate(mesh)) {
        mesh.parent = owner as any;

              }
    }
  }

  private bindSceneObjectOwner(
    owner: TransformNode | AbstractMesh,
    rowId: string,
    category: string,
    type: string
  ): void {
    if (!owner) return;

    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      isSceneObjectOwner: true,
      type: type ?? (owner as any)?.metadata?.type ?? null,
      category,
      ownerMeshUniqueId: owner.uniqueId,
      fieldRowId: rowId || ((owner as any)?.metadata?.fieldRowId ?? null),
    };

    if (rowId) {
      this.attachFieldRowMetadata(owner as any, rowId);
    }

    const childMeshes = owner.getChildMeshes?.(false) ?? [];
    for (const child of childMeshes) {
      child.metadata = {
        ...(child.metadata ?? {}),
        type: type ?? child.metadata?.type ?? null,
        category,
        ownerMeshUniqueId: owner.uniqueId,
      };
      if (rowId) {
        this.attachFieldRowMetadata(child, rowId);
      }
    }
  }

  private validateOwnerHierarchy(
    owner: TransformNode | AbstractMesh
  ): void {
    if (!owner) return;

    const ownerUid = owner.uniqueId;
    const children = owner.getChildMeshes?.(false) ?? [];

    for (const child of children) {
      const meta = (child as any).metadata ?? {};
      if (
        meta.ownerMeshUniqueId != null &&
        meta.ownerMeshUniqueId !== ownerUid
      ) {
        console.warn('[HierarchyValidate] owner uid mismatch', {
          owner: (owner as any).name ?? null,
          ownerUid,
          child: child.name,
          childUid: child.uniqueId,
          childOwnerMeshUniqueId: meta.ownerMeshUniqueId,
        });
      }
    }
  }

  private finalizeOwnerHierarchy(
    owner: TransformNode | AbstractMesh,
    rowId: string,
    category: string,
    type: string,
    tag: string
  ): void {
    if (!owner) return;

    this.bindSceneObjectOwner(owner as any, rowId, category, type);
    this.debugOwnerHierarchy(owner, tag);
    this.validateOwnerHierarchy(owner);
  }

  /** After Babylon.clone(), remap metadata / fieldRowId on all descendants (trees, RIS, etc.). */
  private finalizeOwnerHierarchyDeep(
    owner: TransformNode | AbstractMesh,
    rowId: string,
    category: string,
    type: string,
    tag: string
  ): void {
    if (!owner) return;

    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      isSceneObjectOwner: true,
      type: type ?? (owner as any)?.metadata?.type ?? null,
      category,
      ownerMeshUniqueId: owner.uniqueId,
      fieldRowId: rowId,
    };
    this.attachFieldRowMetadata(owner as any, rowId);

    // false → return ALL descendant meshes (recursive). Direct-only would leave deep child meshes
    // pointing at the original's ownerMeshUniqueId / fieldRowId, so picks would resolve back to
    // the original and the duplicate would jump when the original is moved.
    for (const child of owner.getChildMeshes?.(false) ?? []) {
      if (child === owner) continue;
      child.metadata = {
        ...(child.metadata ?? {}),
        type: type ?? child.metadata?.type ?? null,
        category,
        ownerMeshUniqueId: owner.uniqueId,
        fieldRowId: rowId,
      };
      this.attachFieldRowMetadata(child, rowId);
    }
    // Also remap any non-mesh transform nodes (TransformNode roots from GLB instances).
    const transformChildren =
      typeof (owner as any).getChildTransformNodes === 'function'
        ? (owner as any).getChildTransformNodes(false)
        : [];
    for (const node of transformChildren) {
      if (!node || node === owner) continue;
      node.metadata = {
        ...(node.metadata ?? {}),
        type: type ?? node.metadata?.type ?? null,
        category,
        ownerMeshUniqueId: owner.uniqueId,
        fieldRowId: rowId,
      };
      this.attachFieldRowMetadata(node, rowId);
    }

    this.debugOwnerHierarchy(owner, tag);
    this.validateOwnerHierarchy(owner);
  }

  /**
   * 複製後立刻切斷與原本共用的 metadata，並把 owner 指回複本自己。
   * 必須在任何 field store 寫入之前呼叫。
   */
  private isolateClonedMetadata(clone: TransformNode | AbstractMesh): void {
    const nodes: any[] = [clone];
    for (const node of clone.getChildTransformNodes?.(false) ?? []) nodes.push(node);
    for (const mesh of clone.getChildMeshes?.(false) ?? []) nodes.push(mesh);

    const seen = new Set<any>();
    for (const node of nodes) {
      if (!node || seen.has(node)) continue;
      seen.add(node);
      const src = node.metadata;
      let next: Record<string, any> = {};
      if (src && typeof src === 'object') {
        try {
          next = JSON.parse(JSON.stringify(src));
        } catch {
          next = { ...src };
        }
      }
      delete next['fieldRowId'];
      delete next['__gizmoAnchorUid'];
      delete next['isGizmoAnchor'];
      delete next['__buildingMeshUid'];
      delete next['fieldSyncRefBounds'];
      delete next['fieldSyncBaseScale'];
      delete next['fieldSyncBaseFootprintLocal'];
      delete next['fieldSyncBaseLength'];
      delete next['fieldSyncBaseWidth'];
      delete next['fieldSyncBaselineVersion'];
      delete next['fieldSyncBaseCenterScene'];
      delete next['fieldSyncBaseRowCenter'];
      next['ownerMeshUniqueId'] = clone.uniqueId;
      next['isSceneObjectOwner'] = node === clone;
      node.metadata = next;
    }
  }

  private duplicateFieldRowPayload(row: Record<string, any>): Record<string, any> {
    const raw = JSON.parse(JSON.stringify(row));
    delete raw.id;
    delete raw.seq;
    delete raw.category;
    delete raw.meshId;
    delete raw.ownerMeshId;
    return raw;
  }

  private findSnapshotRowAndCategoryByRowId(rowId: string): {
    row: any;
    category: RegistryCategory;
  } | null {
    const snap = this.fieldDomainStore.snapshot;
    const obs = snap.obstacles.find((r) => r.id === rowId);
    if (obs) return { row: obs, category: 'obstacle' };
    const bs = snap.existingBs.find((r) => r.id === rowId);
    if (bs) return { row: bs, category: 'existingBs' };
    const ris = snap.intelligentPanels.find((r) => r.id === rowId);
    if (ris) return { row: ris, category: 'intelligentPanel' };
    const cbs = snap.candidateBs.find((r) => r.id === rowId);
    if (cbs) return { row: cbs, category: 'candidateBs' };
    const cris = snap.candidateRis.find((r) => r.id === rowId);
    if (cris) return { row: cris, category: 'candidateRis' };
    const ue = snap.ueList.find((r) => r.id === rowId);
    if (ue) return { row: ue, category: 'ue' };
    const zone = snap.zones.find((r) => r.id === rowId);
    if (zone) return { row: zone, category: 'zone' };
    const obv = snap.observes.find((r) => r.id === rowId);
    if (obv) return { row: obv, category: 'observe' };
    return null;
  }

  private applyDuplicateWorldOffsetToClone(
    clone: TransformNode | AbstractMesh,
    owner: TransformNode | AbstractMesh
  ): void {
    owner.computeWorldMatrix(true);
    const bounds = this.getWorldBoundsInfo(owner as any);
    const spacing = Math.max(
      (this.sceneScale || 100) * 0.015,
      Math.max(bounds.sizeX, bounds.sizeZ, bounds.sizeY) * 0.5,
      1.5
    );
    const yaw = this.fpsCamera?.rotation?.y ?? 0;
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const offset = right.scale(spacing);
    const ownerWorld = owner.getAbsolutePosition();
    const targetWorld = ownerWorld.add(offset);
    if (typeof clone.setAbsolutePosition === 'function') {
      clone.setAbsolutePosition(targetWorld.clone());
    } else {
      clone.position.copyFrom(targetWorld);
    }
  }

  private duplicateSceneObjectByOwner(
    owner: TransformNode | AbstractMesh | null | undefined
  ): void {
    if (!this.guardEditWrite('duplicateSceneObjectByOwner')) return;
    if (!this.scene || !owner) return;

    const entry = this.getRegistryEntryByOwner(owner as any);
    const rowId = entry?.rowId ?? (owner as any)?.metadata?.fieldRowId;
    if (!rowId) {
      console.warn('[Duplicate] no field row id on target');
      return;
    }

    const resolved = this.findSnapshotRowAndCategoryByRowId(rowId);
    if (!resolved) {
      console.warn('[Duplicate] row not in field store', rowId);
      return;
    }

    const { row: oldRow, category } = resolved;
    const baseName = (owner as any).name ?? 'obj';
    const rawParent = (owner as any).parent ?? null;
    const keepParent = rawParent?.metadata?.isGizmoAnchor ? null : rawParent;
    const cloned = (owner as any).clone(
      `${baseName}_dup_${Date.now()}`,
      keepParent
    ) as TransformNode | AbstractMesh | null;
    if (!cloned) {
      console.warn('[Duplicate] clone() returned null', baseName);
      return;
    }
    // Mesh.clone(name, null) 會沿用 source.parent。建物的 gizmo anchor 若被複本繼續共用，
    // 拖曳時會帶動原本那棟，位置也會以 anchor 區域座標亂跳。
    if (cloned.parent !== keepParent) {
      cloned.parent = keepParent;
    }
    cloned.setEnabled(true);
    // clone() copies PointerDragBehavior; stale copies can move the wrong node or fight with our single managed drag.
    this.stripClonedPointerDragBehaviors(cloned);
    // Babylon clone 會共用同一份 metadata。若先寫入 fieldRowId，原本物件的列 id 會被改掉，
    // 之後拖曳會把兩個物件寫進同一列，同步時就互相瞬移。
    this.isolateClonedMetadata(cloned);
    this.refreshMeshWorldBounds(cloned);
    this.refreshMeshWorldBounds(owner);
    this.applyDuplicateWorldOffsetToClone(cloned, owner);
    // CRITICAL: force world-matrix recompute after assigning local position so subsequent
    // getAbsolutePosition() / getWorldBoundsInfo() reads do not return the stale (original)
    // world coordinates that would otherwise be written into the new field row.
    cloned.computeWorldMatrix(true);
    for (const m of cloned.getChildMeshes?.(false) ?? []) {
      m.computeWorldMatrix(true);
    }

    switch (category) {
      case 'obstacle':
        this.finishDuplicateObstacle(cloned, oldRow as ObstacleFieldRow, entry);
        break;
      case 'zone':
        this.finishDuplicateZone(cloned as AbstractMesh, oldRow as ZoneFieldRow);
        break;
      case 'observe':
        this.finishDuplicateObserve(cloned as AbstractMesh);
        break;
      case 'existingBs':
        this.finishDuplicateExistingBs(cloned as AbstractMesh, oldRow as ExistingBsFieldRow, entry);
        break;
      case 'intelligentPanel':
        this.finishDuplicateIntelligentPanel(cloned as AbstractMesh, oldRow as IntelligentPanelFieldRow, entry);
        break;
      case 'candidateBs':
        this.finishDuplicateCandidateBs(cloned as AbstractMesh, oldRow as CandidateBsFieldRow, (owner as any)?.metadata?.itemId ?? 'antenna_placeable');
        break;
      case 'candidateRis':
        this.finishDuplicateCandidateRis(cloned as AbstractMesh, oldRow as CandidateRisFieldRow, (owner as any)?.metadata?.itemId ?? 'ris_placeable');
        break;
      case 'ue':
        this.finishDuplicateUe(cloned as AbstractMesh, oldRow as UeFieldRow);
        break;
      default:
        console.warn('[Duplicate] unsupported category', category);
        try {
          cloned.dispose(false, true);
        } catch {
          /* ignore */
        }
        return;
    }

    this.recomputeActiveCardVM();
    this.debugFieldStore('Duplicate');
      }

  private finishDuplicateObstacle(
    clone: TransformNode | AbstractMesh,
    oldRow: ObstacleFieldRow,
    entry: SceneObjectRegistryEntry | null
  ): void {
    const meta = (clone as any).metadata ?? {};
    const type = meta.type ?? 'obstacle';
    const bounds = this.getWorldBoundsInfo(clone as AbstractMesh);
    const scenePos = {
      x: bounds.centerX,
      y: bounds.minY,
      z: bounds.centerZ,
    };
    const mathPos = this.toMathPositionFromSceneXYZ(scenePos.x, scenePos.y, scenePos.z);
    const floorBBWrite = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMinWrite = floorBBWrite?.minimumWorld ?? null;
    const fieldX = this.roundFieldNum(
      floorMinWrite ? scenePos.x - floorMinWrite.x : mathPos.x
    );
    const fieldY = this.roundFieldNum(
      floorMinWrite ? scenePos.z - floorMinWrite.z : mathPos.y
    );
    const fieldZ = this.roundFieldNum(scenePos.y);
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const oldWorld = this.floorRowToSceneWorld(Number(oldRow.x ?? 0), Number(oldRow.y ?? 0), 0);
    const dx = bounds.centerX - oldWorld.x;
    const dz = bounds.centerZ - oldWorld.z;
    this.shiftClonedObstacleFootprint(clone, payload, dx, dz);
    const isBuilding =
      (clone as any)?.metadata?.type === 'building' ||
      (clone as any)?.metadata?.isBuildingObstacle === true ||
      String(oldRow.shape ?? '').toLowerCase() === 'building' ||
      (oldRow as any).isBuildingObstacle === true;
    const newRow = this.fieldDomainStore.addObstacle({
      ...(payload as any),
      objectName: isBuilding ? 'building' : (payload['objectName'] ?? oldRow.shape ?? 'obstacle'),
      x: fieldX,
      y: fieldY,
      startHeight: fieldZ,
      position: { x: fieldX, y: fieldY, z: fieldZ },
      meshId: clone.uniqueId,
      ownerMeshId: clone.uniqueId,
    });
    const regType = entry?.metadataType ?? oldRow.shape ?? type;
    const itemId = (entry?.itemId ?? oldRow.shape ?? regType) as string | number | null;
    const rootForReg = clone instanceof AbstractMesh ? clone : null;
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'obstacle',
      clone as any,
      rootForReg,
      regType,
      itemId
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'obstacle', type, 'duplicateObstacle');
  }

  private finishDuplicateZone(clone: AbstractMesh, oldRow: ZoneFieldRow): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const scenePos = clone.position;
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
    const newRow = this.fieldDomainStore.addZone({
      ...(payload as any),
      x: this.roundFieldNum(local.x),
      y: this.roundFieldNum(local.y),
      meshId: clone.uniqueId,
    });
    this.registerSceneObjectForFieldRow(newRow.id, 'zone', clone, clone, 'customZone');
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'zone', 'customZone', 'duplicateZone');
  }

  private finishDuplicateObserve(clone: AbstractMesh): void {
    clone.computeWorldMatrix(true);
    const _obsBbox = clone.getBoundingInfo()?.boundingBox ?? null;
    const obsWidth = _obsBbox ? _obsBbox.maximumWorld.x - _obsBbox.minimumWorld.x : 50;
    const obsLength = _obsBbox ? _obsBbox.maximumWorld.z - _obsBbox.minimumWorld.z : 50;
    const obsAngleDeg = this.degFromRad(clone.rotation?.y ?? 0);
    const scenePos = { x: clone.position.x, y: clone.position.y, z: clone.position.z };
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
    const observeRow = this.fieldDomainStore.addObserve({
      x: this.roundFieldNum(local.x),
      y: this.roundFieldNum(local.y),
      z: this.roundFieldNum(scenePos.y),
      meshId: clone.uniqueId,
    });
    const obsCx = observeRow.x;
    const obsCy = observeRow.y;
    const obsVertices = this.buildRectangleVertices(obsCx, obsCy, obsWidth, obsLength, obsAngleDeg);
    this.fieldDomainStore.addSubfield({
      name: `觀測區域 ${observeRow.seq}`,
      shapeType: 'rectangle',
      radius: 0,
      rotateAngle: obsAngleDeg,
      rotateCenter: [Number(obsCx.toFixed(4)), Number(obsCy.toFixed(4))],
      vertices: obsVertices,
      visible: true,
      sceneObjectId: String(observeRow.meshId ?? clone.uniqueId ?? ''),
    });
    this.registerSceneObjectForFieldRow(observeRow.id, 'observe', clone, clone, 'observeZone');
    this.finalizeOwnerHierarchyDeep(clone, observeRow.id, 'observe', 'observeZone', 'duplicateObserve');
  }

  private finishDuplicateExistingBs(
    clone: AbstractMesh,
    oldRow: ExistingBsFieldRow,
    entry: SceneObjectRegistryEntry | null
  ): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const absPos = clone.getAbsolutePosition();
    const floorBBWrite = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMinWrite = floorBBWrite?.minimumWorld ?? null;
    const mathPos = this.toMathPositionFromSceneXYZ(absPos.x, absPos.y, absPos.z);
    const localX = floorMinWrite != null ? absPos.x - floorMinWrite.x : mathPos.x;
    const localY = floorMinWrite != null ? absPos.z - floorMinWrite.z : mathPos.y;
    const shapeName = this.existingBsObjectName(entry?.itemId, oldRow);
    const newRow = this.fieldDomainStore.addExistingBs({
      ...(payload as any),
      objectName: shapeName,
      x: localX,
      y: localY,
      z: absPos.y,
      ownerMeshId: clone.uniqueId,
    });
    const childMeshes = clone.getChildMeshes?.(false) ?? [];
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, newRow.id);
    }
    this.attachFieldRowMetadata(clone, newRow.id);
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'existingBs',
      clone as any,
      childMeshes[0] ?? null,
      'antenna',
      (entry?.itemId ?? 'antenna') as string | number | null
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'existingBs', 'antenna', 'duplicateExistingBs');
    if (clone instanceof Mesh) {
      this.registerAntennaLabelForOwner(clone, '基站');
    }
  }

  private finishDuplicateIntelligentPanel(
    clone: AbstractMesh,
    oldRow: IntelligentPanelFieldRow,
    entry: SceneObjectRegistryEntry | null
  ): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const absPos = clone.getAbsolutePosition();
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);
    const newRow = this.fieldDomainStore.addIntelligentPanel({
      ...(payload as any),
      objectName: 'ris_panel',
      x: local.x,
      y: local.y,
      z: absPos.y,
      position: { x: local.x, y: local.y, z: absPos.y },
      ownerMeshId: clone.uniqueId,
    });
    const childMeshes = clone.getChildMeshes?.(false) ?? [];
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, newRow.id);
    }
    this.attachFieldRowMetadata(clone, newRow.id);
    const rootMesh = childMeshes[0] ?? null;
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'intelligentPanel',
      clone as any,
      rootMesh,
      'ris',
      (entry?.itemId ?? 'ris_panel') as string | number | null
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'intelligentPanel', 'ris', 'duplicateRis');
  }

  private finishDuplicateCandidateBs(
    clone: AbstractMesh,
    oldRow: CandidateBsFieldRow,
    markerType: string
  ): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const absPos = clone.getAbsolutePosition();
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);
    const newRow = this.fieldDomainStore.addCandidateBs({
      ...(payload as any),
      x: local.x,
      y: local.y,
      z: absPos.y,
      ownerMeshId: clone.uniqueId,
    });
    const childMeshes = clone.getChildMeshes?.(false) ?? [];
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, newRow.id);
    }
    this.attachFieldRowMetadata(clone, newRow.id);
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'candidateBs',
      clone as any,
      childMeshes[0] ?? null,
      'candidateBs',
      markerType
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'candidateBs', markerType, 'duplicateCandidateBs');
  }

  private finishDuplicateCandidateRis(
    clone: AbstractMesh,
    oldRow: CandidateRisFieldRow,
    markerType: string
  ): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const absPos = clone.getAbsolutePosition();
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);
    const newRow = this.fieldDomainStore.addCandidateRis({
      ...(payload as any),
      x: local.x,
      y: local.y,
      z: absPos.y,
      ownerMeshId: clone.uniqueId,
    });
    const childMeshes = clone.getChildMeshes?.(false) ?? [];
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, newRow.id);
    }
    this.attachFieldRowMetadata(clone, newRow.id);
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'candidateRis',
      clone as any,
      childMeshes[0] ?? null,
      'candidateRis',
      markerType
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'candidateRis', markerType, 'duplicateCandidateRis');
  }

  private finishDuplicateUe(clone: AbstractMesh, oldRow: UeFieldRow): void {
    const payload = this.duplicateFieldRowPayload(oldRow as any);
    const absPos = clone.getAbsolutePosition();
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);
    const newRow = this.fieldDomainStore.addUe({
      ...(payload as any),
      x: local.x,
      y: local.y,
      z: absPos.y,
      ownerMeshId: clone.uniqueId,
    });
    const childMeshes = clone.getChildMeshes?.(false) ?? [];
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, newRow.id);
    }
    this.attachFieldRowMetadata(clone, newRow.id);
    this.registerSceneObjectForFieldRow(
      newRow.id,
      'ue',
      clone as any,
      childMeshes[0] ?? null,
      'terminal',
      'terminal'
    );
    this.finalizeOwnerHierarchyDeep(clone, newRow.id, 'ue', 'terminal', 'duplicateUe');
  }

  // ===== [Patch 6.2] Find scene node by rowId =====
  private findSceneNodeByFieldRowId(rowId: string): any {
    if (!this.scene) return null;

    const meshMatches: any[] = [];
    for (const mesh of this.scene.meshes) {
      if (mesh?.metadata?.fieldRowId === rowId) {
        meshMatches.push(mesh);
      }
    }

    const preferredMesh =
      meshMatches.find((m) => m?.metadata?.isGizmoAnchor !== true) ??
      meshMatches.find((m) => m?.metadata?.isBuildingObstacle === true || m?.metadata?.type === 'building') ??
      meshMatches[0];
    if (preferredMesh) return preferredMesh;

    for (const node of this.scene.transformNodes) {
      if (node?.metadata?.fieldRowId === rowId && node?.metadata?.isGizmoAnchor !== true) {
        return node;
      }
    }

    return null;
  }

  private findFieldRowSnapshotByCardKind(
    kind: FieldCardSelectPayload['kind'],
    rowId: string
  ): FieldRowBase | null {
    const snap = this.fieldDomainStore.snapshot;
    if (!snap) return null;
    const pick = <T extends { id: string }>(rows: T[] | undefined) =>
      rows?.find((r) => r.id === rowId) ?? null;
    switch (kind) {
      case 'obstacle':
        return pick(snap.obstacles);
      case 'existingBs':
        return pick(snap.existingBs);
      case 'candidateBs':
        return pick(snap.candidateBs);
      case 'intelligentPanel':
        return pick(snap.intelligentPanels);
      case 'candidateRis':
        return pick(snap.candidateRis);
      case 'ue':
        return pick(snap.ueList);
      case 'zone':
        return pick(snap.zones);
      case 'observe':
        return pick(snap.observes);
      default:
        return null;
    }
  }

  /** Resolve scene owner root for gizmo (never a child mesh). */
  private findSceneOwnerByFieldRow(
    kind: FieldCardSelectPayload['kind'],
    rowId: string
  ): TransformNode | AbstractMesh | null {
    const row = this.findFieldRowSnapshotByCardKind(kind, rowId);
    let target: AbstractMesh | TransformNode | null = row
      ? this.getSceneTargetByFieldRow(row)
      : null;
    if (!target) {
      target = this.findSceneNodeByFieldRowId(rowId) ?? null;
    }
    if (!target) return null;
    return this.resolveSceneObjectOwner(target as any) ?? target;
  }

  private getSceneTargetByFieldRow(row: { id?: string; meshId?: number; ownerMeshId?: number }): AbstractMesh | TransformNode | null {
    const sceneAny = this.scene as any;
    if (!sceneAny) return null;

    // meshId / ownerMeshId 優先於 metadata 掃描，避免誤選 gizmo anchor
    if (row.ownerMeshId != null && typeof sceneAny.getMeshByUniqueId === 'function') {
      const owner = sceneAny.getMeshByUniqueId(row.ownerMeshId);
      if (owner && !(owner as any).isDisposed?.()) {
        return owner;
      }
    }

    if (row.meshId != null && typeof sceneAny.getMeshByUniqueId === 'function') {
      const mesh = sceneAny.getMeshByUniqueId(row.meshId);
      if (mesh && !(mesh as any).isDisposed?.()) {
        return mesh;
      }
    }

    if (row.id != null) {
      const byMetadata = this.findSceneNodeByFieldRowId(row.id);
      if (byMetadata) return byMetadata;
    }

    if (row.ownerMeshId != null && typeof sceneAny.getTransformNodeByUniqueId === 'function') {
      const ownerNode = sceneAny.getTransformNodeByUniqueId(row.ownerMeshId);
      if (ownerNode) return ownerNode;
    }

    return null;
  }

  private isActivelyDraggingNode(
    target: TransformNode | AbstractMesh | null | undefined
  ): boolean {
    if (!this.isObjectDragging || !this.movePointerDragOwner || !target) return false;
    if (target === this.movePointerDragOwner) return true;
    if (target.uniqueId === this.movePointerDragOwner.uniqueId) return true;
    const owner = this.resolveSceneObjectOwner(target as any);
    return !!owner && owner.uniqueId === this.movePointerDragOwner.uniqueId;
  }

  private applyObstacleRowToScene(row: ObstacleFieldRow): void {
    let target: any =
      this.getSceneTargetByFieldRow(row) ?? this.resolveObstacleMeshFromRow(row);
    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    const isLandscape = this.isLandscapeFieldRowTarget(target);
    const isExtrudedBuilding = this.isExtrudedPolygonBuilding(row, target);

    // [Step2A][MaterialSync] Keep row.material identity attached on scene node metadata
    if (!target.metadata) {
      target.metadata = {};
    }
    target.metadata.material = row.material;
    target.metadata.materialId = resolveObstacleMaterialId(row as any, {
      fallbackId: this.BUILDING_DEFAULT_MATERIAL_ID,
    });
    const obstacleChildMeshes = target.getChildMeshes ? target.getChildMeshes(false) : [];
    for (const child of obstacleChildMeshes) {
      child.metadata = {
        ...(child.metadata ?? {}),
        material: row.material,
      };
    }

    // OSM / ExtrudePolygon 建物：僅在使用者於面板修改幾何欄位時才重建/位移
    if (isExtrudedBuilding) {
      const buildingTarget =
        this.resolveBuildingObstacleMesh(target) ??
        (target instanceof AbstractMesh ? target : null);
      if (buildingTarget) {
        if (!this.extrudedObstacleGeometryDirtyIds.has(row.id)) {
          this.seedBuildingFootprintBaselineFromScene(row, buildingTarget);
          this.backfillObstacleDisplayedDimensions(row, buildingTarget);
        } else {
          this.extrudedObstacleGeometryDirtyIds.delete(row.id);
          this.applyExtrudedBuildingRowToScene(row, buildingTarget);
        }
        this.applyObstacleColorToScene(buildingTarget, row.color);
      }
      return;
    }

    this.applySimpleFieldPosition(target, row);
    const obstacleMathPos = {
      x: row.x,
      y: row.y,
      z: row.startHeight ?? 0,
    };
    const obstacleScenePos = this.toScenePositionFromMath(obstacleMathPos);
    
    const angleRadians =
      typeof row.angle === 'number' && Number.isFinite(row.angle)
        ? (row.angle * Math.PI) / 180
        : null;

    // Landscape / GLB-like objects do not run primitive scale sync, so their angle can be applied immediately.
    if (isLandscape && angleRadians != null && target.rotation) {
      target.rotation.y = angleRadians;
          }

    if (!isLandscape) {
      this.refreshMeshWorldBounds(target);

      const currentRotationY = target.rotation?.y ?? 0;
      if (target.rotation && angleRadians != null) {
        target.rotation.y = 0;
        target.computeWorldMatrix?.(true);
      }

      const bounds = this.getWorldBoundsInfo(target);
      if (!target.metadata) {
        target.metadata = {};
      }
      if (!target.metadata.fieldSyncRefBounds) {
        target.metadata.fieldSyncRefBounds = {
          sizeX: bounds.sizeX || 1,
          sizeY: bounds.sizeY || 1,
          sizeZ: bounds.sizeZ || 1,
        };
        target.metadata.fieldSyncBaseScale = {
          x: target.scaling.x,
          y: target.scaling.y,
          z: target.scaling.z,
        };
      }

      const ref = target.metadata.fieldSyncRefBounds;
      const base = target.metadata.fieldSyncBaseScale ?? {
        x: target.scaling.x,
        y: target.scaling.y,
        z: target.scaling.z,
      };
      const refSizeX = ref.sizeX || 1;
      const refSizeY = ref.sizeY || 1;
      const refSizeZ = ref.sizeZ || 1;

      const isCylinder = this.isCylinderObstacleOwner(target);
      const rowLength = isCylinder
        ? Math.max(row.length, row.width)
        : row.length;
      const rowWidth = isCylinder
        ? Math.max(row.length, row.width)
        : row.width;

      const hasPlanSize = rowLength > 0 && rowWidth > 0;
      if (!hasPlanSize && target instanceof AbstractMesh) {
        this.backfillObstacleDisplayedDimensions(row, target);
      }

      const nextScaleX = hasPlanSize ? base.x * (rowLength / refSizeX) : target.scaling.x;
      const nextScaleY = base.y * (row.height / refSizeY);
      const nextScaleZ = hasPlanSize ? base.z * (rowWidth / refSizeZ) : target.scaling.z;

      target.scaling.x = Number.isFinite(nextScaleX) ? nextScaleX : target.scaling.x;
      target.scaling.y = Number.isFinite(nextScaleY) && row.height > 0 ? nextScaleY : target.scaling.y;
      target.scaling.z = Number.isFinite(nextScaleZ) ? nextScaleZ : target.scaling.z;

      if (isCylinder) {
        this.enforceCylinderUniformDiameter(target);
      }

      if (target.rotation) {
        target.rotation.y = angleRadians ?? currentRotationY;
      }

      this.refreshMeshWorldBounds(target);
    }

    this.alignObstacleMeshToRowBottom(target, row);

    
    this.applyObstacleColorToScene(target, row.color);

      }

  private applyZoneRowToScene(row: ZoneFieldRow): void {
    const target = this.getSceneTargetByFieldRow(row);
    if (!target || !(target instanceof AbstractMesh)) return;
    if (this.isActivelyDraggingNode(target)) return;

    const rowX = Number(row.x);
    const rowY = Number(row.y);
    const rowZ = target.position.y;
    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    target.position.x = scenePos.x;
    target.position.z = scenePos.z;

    // 用未旋轉的本地尺寸，避免每次同步都拿世界 AABB（旋轉後會變大）把縮放越乘越大。
    const plan = this.readLocalScaledPlanSize(target);
    const nextScaleX = plan.x > 0 ? target.scaling.x * (row.length / plan.x) : target.scaling.x;
    const nextScaleZ = plan.z > 0 ? target.scaling.z * (row.width / plan.z) : target.scaling.z;

    target.scaling.x = Number.isFinite(nextScaleX) ? nextScaleX : target.scaling.x;
    target.scaling.z = Number.isFinite(nextScaleZ) ? nextScaleZ : target.scaling.z;

    target.rotation.y = (row.angle * Math.PI) / 180;

    
      }

  private applyObserveRowToScene(row: ObserveFieldRow): void {
    const target = this.getSceneTargetByFieldRow(row);
    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    const zHeight =
      (row as any).z ?? (row as any).height ?? target.position.y;
    const rowX = Number(row.x);
    const rowY = Number(row.y);
    const rowZ = Number(zHeight);

    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    target.position.copyFrom(
      new Vector3(scenePos.x, scenePos.y, scenePos.z)
    );

    
      }

  private applyExistingBsRowToScene(row: any): void {
    // [Step2A][ExistingBsRegistry] Try registry lookup first
    let target = this.getOwnerNodeByFieldRowId(row.id);
    if (!target) {
      // Fallback to legacy lookup
      target = this.getSceneTargetByFieldRow(row);
    }
    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    this.applyStoredYaw(target, row.angle, (angle) => {
      this.fieldDomainStore.updateExistingBs(row.id, { angle });
    });
    const rowX = Number(row.x);
    const rowY = Number(row.y);
    const rowZ = Number(row.z ?? row.height ?? 0);
    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);

    if (
      this.isScenePosNearTarget(target, scenePos, 0.08)
    ) {
      return;
    }

        target.position.copyFrom(new Vector3(scenePos.x, scenePos.y, scenePos.z));

      }

  private applyRisRowToScene(row: any): void {
    // [Step2A][RisRegistry] Try registry lookup first
    let target = this.getOwnerNodeByFieldRowId(row.id);
    if (!target) {
      // Fallback to legacy lookup
      target = this.getSceneTargetByFieldRow(row);
    }
    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    this.applyStoredYaw(target, row.angle, (angle) => {
      this.fieldDomainStore.updateIntelligentPanel(row.id, { angle });
    });
    // [RowRead] Prefer floor-local row.x/row.y, legacy fallback supported.
    const rowX = Number(row.x);
    const rowY = Number(row.y);
    const rowZ = Number(row.z ?? row.height ?? 0);

    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    if (this.isScenePosNearTarget(target, scenePos, 0.08)) {
      return;
    }
    target.position.copyFrom(new Vector3(scenePos.x, scenePos.y, scenePos.z));

    
    
  }

  private applyCandidateBsRowToScene(row: any): void {
    // [Step2A][CandidateBsRegistry] Try registry lookup first
    let target = this.getOwnerNodeByFieldRowId(row.id);
    if (!target) {
      // Fallback to legacy lookup
      target = this.getSceneTargetByFieldRow(row);
    }
    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    // 與基站相同：列上的 x/y 是地板局部座標，z 是世界高度。
    this.applyStoredYaw(target, row.angle, (angle) => {
      this.fieldDomainStore.updateCandidateBs(row.id, { angle });
    });
    const rowX = Number(row.x);
    const rowY = Number(row.y);
    const rowZ = Number(row.z ?? row.height ?? 0);
    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    if (this.isScenePosNearTarget(target, scenePos, 0.08)) {
      return;
    }
    target.position.copyFrom(new Vector3(scenePos.x, scenePos.y, scenePos.z));

    
  }

  private applyPositionRowToScene(
    row:
      | ExistingBsFieldRow
      | IntelligentPanelFieldRow
      | CandidateBsFieldRow
      | CandidateRisFieldRow
      | UeFieldRow
  ): void {
    // [Step2A][CandidateRisSync][UeSync] Try registry lookup first
    let target = this.getOwnerNodeByFieldRowId(row.id);
    if (!target) {
      // Fallback to legacy lookup
      target = this.getSceneTargetByFieldRow(row);
    }

    if (!target) return;
    if (this.isActivelyDraggingNode(target)) return;

    this.applyStoredYaw(target, (row as { angle?: number }).angle, (angle) => {
      if (row.category === 'ue') this.fieldDomainStore.updateUe(row.id, { angle });
      else if (row.category === 'candidateRis') this.fieldDomainStore.updateCandidateRis(row.id, { angle });
      else if (row.category === 'candidateBs') this.fieldDomainStore.updateCandidateBs(row.id, { angle });
      else if (row.category === 'intelligentPanel') this.fieldDomainStore.updateIntelligentPanel(row.id, { angle });
      else if (row.category === 'existingBs') this.fieldDomainStore.updateExistingBs(row.id, { angle });
    });
    // [RowRead] Prefer floor-local row.x/row.y, legacy fallback supported.
    const rowX = Number((row as any).x);
    const rowY = Number((row as any).y);
    const rowZ = Number((row as any).z ?? (row as any).height ?? 0);

    const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    if (this.isScenePosNearTarget(target, scenePos, 0.08)) {
      return;
    }
    target.position.copyFrom(new Vector3(scenePos.x, scenePos.y, scenePos.z));

    
      }

  /* ===== End Patch 5A ===== */

  /* ===== [Patch 6] Scene to Field Store Sync ===== */

  private bindFieldStoreSyncToGizmos(): void {
    if (!this.gizmoManager) return;

    const rotGizmo: any = this.gizmoManager.gizmos?.rotationGizmo;
    const scaleGizmo: any = this.gizmoManager.gizmos?.scaleGizmo;

    if (rotGizmo?.onDragEndObservable) {
      this.rotationDragEndObserver = rotGizmo.onDragEndObservable.add(() => {
        this.syncSelectedSceneObjectToFieldStore('rotation');
      });
    }

    if (scaleGizmo?.onDragEndObservable) {
      this.scaleDragEndObserver = scaleGizmo.onDragEndObservable.add(() => {
        this.syncSelectedSceneObjectToFieldStore('scale');
      });
    }
  }

  /** Sync ONE specific dragged owner (not the global "selected" pointer). */
  private syncDraggedOwnerToFieldStore(
    draggedOwner: AbstractMesh | TransformNode,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    if (this.isApplyingFieldStoreToScene) return;
    if (!this.scene || !draggedOwner) return;

    const owner =
      this.resolveSceneObjectOwner(draggedOwner as any) ?? draggedOwner;
    const target =
      owner instanceof AbstractMesh
        ? this.getTransformTargetMesh(owner)
        : (draggedOwner as any);
    if (!target) return;

    this.isApplyingSceneToFieldStore = true;
    try {
      this.syncSceneObjectToFieldStoreByTarget(target, reason);
    } finally {
      this.isApplyingSceneToFieldStore = false;
    }
  }

  private syncSelectedSceneObjectToFieldStore(reason: 'position' | 'rotation' | 'scale' | 'manual'): void {
    if (this.isApplyingFieldStoreToScene) return;
    if (this.isApplyingSceneToFieldStore) return;
    // Gizmo 剛附著時 Babylon 可能誤觸 dragEnd，略過瞬間回寫
    if (Date.now() - this.gizmoAttachedAtMs < 250) return;
    if (!this.scene) return;

    const selected = this.isPropertiesMode && this.propertiesLockedMesh
      ? this.propertiesLockedMesh
      : (
      this.getActiveSelectedOwner() ??
      this.selectedMesh ??
      this.phase2EditingOwner ??
      this.phase2SelectedOwner
    );
    if (!selected) return;

    const owner = this.resolveSceneObjectOwner(selected as any) ?? selected;

    // Phase 1.5: debug probe (do not change behavior)
    const probeOwner = this.resolveSceneObjectOwner(owner as any);


    const target =
      owner instanceof AbstractMesh
        ? this.getTransformTargetMesh(owner)
        : (this.selectedMesh ?? this.phase2EditingOwner ?? this.phase2SelectedOwner);
    if (!target) return;

    this.isApplyingSceneToFieldStore = true;
    try {
      this.syncSceneObjectToFieldStoreByTarget(target, reason);
    } finally {
      this.isApplyingSceneToFieldStore = false;
    }
  }

  private syncSceneObjectToFieldStoreByTarget(
    target: AbstractMesh,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    const meta = (target as any)?.metadata || {};
    const snapshot = this.fieldDomainStore.snapshot;

    // ===== [Patch 6.2] Metadata rowId lookup takes priority =====
    const metaRowId = meta?.fieldRowId;
    if (metaRowId) {
      const obstacle = snapshot.obstacles.find(r => r.id === metaRowId);
      if (obstacle) {
        this.updateObstacleRowFromScene(target, obstacle, reason);
        return;
      }

      const zone = snapshot.zones.find(r => r.id === metaRowId);
      if (zone) {
        this.updateZoneRowFromScene(target, zone, reason);
        return;
      }

      const observe = snapshot.observes.find(r => r.id === metaRowId);
      if (observe) {
        this.updateObserveRowFromScene(target, observe, reason);
        return;
      }

      const bs = snapshot.existingBs.find(r => r.id === metaRowId);
      if (bs) {
        this.updateExistingBsRowFromScene(target, bs, reason);
        return;
      }

      const ris = snapshot.intelligentPanels.find(r => r.id === metaRowId);
      if (ris) {
        this.updateIntelligentPanelRowFromScene(target, ris, reason);
        return;
      }

      const cbs = snapshot.candidateBs.find(r => r.id === metaRowId);
      if (cbs) {
        this.updateCandidateBsRowFromScene(target, cbs, reason);
        return;
      }

      const cris = snapshot.candidateRis.find(r => r.id === metaRowId);
      if (cris) {
        this.updateCandidateRisRowFromScene(target, cris, reason);
        return;
      }

      const ue = snapshot.ueList.find(r => r.id === metaRowId);
      if (ue) {
        this.updateUeRowFromScene(target, ue, reason);
        return;
      }
    }

    // 先從 metadata.type 判斷類型（fallback）
    const type = meta?.type;
    const uid = target.uniqueId;

    // obstacle / OSM building
    if (type === 'obstacle' || type === 'landscape' || type === 'building') {
      const row = snapshot.obstacles.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateObstacleRowFromScene(target, row, reason);
        return;
      }
    }

    // zone
    if (type === 'customZone' || meta?.regionKind === 'customZone') {
      const row = snapshot.zones.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateZoneRowFromScene(target, row, reason);
        return;
      }
    }

    // observe
    if (type === 'observeZone' || meta?.regionKind === 'observeZone' || type === 'observe') {
      const row = snapshot.observes.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateObserveRowFromScene(target, row, reason);
        return;
      }
    }

    // existingBs
    if (type === 'antenna' || type === 'existingBs') {
      const row = snapshot.existingBs.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateExistingBsRowFromScene(target, row, reason);
        return;
      }
    }

    // RIS
    if (type === 'ris' || type === 'intelligentPanel') {
      const row = snapshot.intelligentPanels.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateIntelligentPanelRowFromScene(target, row, reason);
        return;
      }
    }

    // candidateBs
    if (type === 'candidateBs' || meta?.itemId === 'antenna_placeable') {
      const row = snapshot.candidateBs.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateCandidateBsRowFromScene(target, row, reason);
        return;
      }
    }

    // candidateRis
    if (type === 'candidateRis' || meta?.itemId === 'ris_placeable') {
      const row = snapshot.candidateRis.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateCandidateRisRowFromScene(target, row, reason);
        return;
      }
    }

    // UE
    if (type === 'terminal' || type === 'ue') {
      const row = snapshot.ueList.find(r => r.meshId === uid || r.ownerMeshId === uid);
      if (row) {
        this.updateUeRowFromScene(target, row, reason);
        return;
      }
    }
  }

  private updateObstacleRowFromScene(
    target: any,
    row: ObstacleFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    const obstacleMesh = this.resolveBuildingObstacleMesh(target) ?? target;
    const bounds = this.getWorldBoundsInfo(obstacleMesh);
    const isLandscape = this.isLandscapeFieldRowTarget(obstacleMesh);
    const isExtrudedBuilding = this.isExtrudedPolygonBuilding(row, obstacleMesh);

    // [Patch1][ObstacleAngle] Read scene rotation and convert to degree
    const angleDeg = isExtrudedBuilding
      ? this.readBuildingObstacleAngleDeg(obstacleMesh, row)
      : this.getObstacleAngleDeg(obstacleMesh);

    const scenePos = {
      x: bounds.centerX,
      y: bounds.minY,
      z: bounds.centerZ,
    };
    const mathPos = this.toMathPositionFromSceneXYZ(scenePos.x, scenePos.y, scenePos.z);

    const floorBBWrite = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMinWrite = floorBBWrite?.minimumWorld ?? null;

    const fieldX = this.roundFieldNum(
      floorMinWrite ? scenePos.x - floorMinWrite.x : mathPos.x
    );
    const fieldY = this.roundFieldNum(
      floorMinWrite ? scenePos.z - floorMinWrite.z : mathPos.y
    );
    const fieldZ = this.roundFieldNum(scenePos.y);

    const patch: Record<string, any> = {
      x: fieldX,
      y: fieldY,
      startHeight: fieldZ,
      position: {
        x: fieldX,
        y: fieldY,
        z: fieldZ,
      },
      angle: this.roundFieldNum(angleDeg, 2),
    };

    // Only scale edits should rewrite dimensions. Use the same scaling model as
    // applyObstacleRowToScene (refBounds × scaling ratio), not world AABB extents —
    // AABB reads distort length/width under rotation or non-uniform gizmo scaling.
    let semanticDims: { length: number; width: number; height: number } | null = null;
    if (reason === 'scale' || reason === 'manual') {
      if (isExtrudedBuilding) {
        patch['height'] = this.roundFieldNum(bounds.sizeY);
        const footprintDims = this.readBuildingFootprintDimensions(obstacleMesh, angleDeg, bounds);
        patch['length'] = this.roundFieldNum(footprintDims.length);
        patch['width'] = this.roundFieldNum(footprintDims.width);
      } else {
        if (this.isCylinderObstacleOwner(obstacleMesh)) {
          this.enforceCylinderUniformDiameter(obstacleMesh);
        }
        semanticDims = this.readObstacleSemanticDimensions(obstacleMesh);
        if (this.isCylinderObstacleOwner(obstacleMesh) && semanticDims) {
          const diameter = Math.max(semanticDims.length, semanticDims.width);
          semanticDims.length = diameter;
          semanticDims.width = diameter;
        }
        patch['height'] = semanticDims.height;
        patch['length'] = semanticDims.length;
        patch['width'] = semanticDims.width;
      }
    }

    this.fieldDomainStore.updateObstacle(row.id, patch as any);

    
      }

  private updateZoneRowFromScene(
    target: AbstractMesh,
    row: ZoneFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    const bounds = this.getWorldBoundsInfo(target);
    const scenePos = {
      x: bounds.centerX,
      y: target.position.y,
      z: bounds.centerZ,
    };
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
    const angleDeg = this.degFromRad(target.rotation?.y ?? 0);
    const resizing = reason === 'scale' || reason === 'manual';
    const plan = resizing ? this.readLocalScaledPlanSize(target) : null;
    const length = plan ? this.roundFieldNum(plan.x) : row.length;
    const width = plan ? this.roundFieldNum(plan.z) : row.width;
    const x = this.roundFieldNum(local.x);
    const y = this.roundFieldNum(local.y);

    this.fieldDomainStore.updateZone(row.id, {
      x,
      y,
      length,
      width,
      angle: angleDeg,
    } as any);

    const regionalDivision = this.fieldDomainStore.snapshot.regionalDivisions.find((r) =>
      r.sceneObjectId != null && String(r.sceneObjectId) === String(target.uniqueId)
    );
    if (regionalDivision) {
      this.fieldDomainStore.updateRegionalDivision(regionalDivision.id, {
        rotateAngle: angleDeg,
        rotateCenter: [x, y],
        vertices: this.buildRectangleVertices(x, y, length, width, angleDeg),
      });
    }

      }

  private updateObserveRowFromScene(
    target: AbstractMesh,
    row: ObserveFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    const bounds = this.getWorldBoundsInfo(target);

    const scenePos = {
      x: bounds.centerX,
      y: target.position.y,
      z: bounds.centerZ,
    };
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);

    this.fieldDomainStore.updateObserve(row.id, {
      x: this.roundFieldNum(local.x),
      y: this.roundFieldNum(local.y),
      z: this.roundFieldNum(scenePos.y),
    });

    const x = this.roundFieldNum(local.x);
    const y = this.roundFieldNum(local.y);
    const angleDeg = this.degFromRad(target.rotation?.y ?? 0);
    const width = this.roundFieldNum(bounds.sizeX);
    const length = this.roundFieldNum(bounds.sizeZ);
    const subfield = this.fieldDomainStore.snapshot.subfields.find((s) =>
      s.sceneObjectId != null && String(s.sceneObjectId) === String(target.uniqueId)
    );
    if (subfield) {
      this.fieldDomainStore.updateSubfield(subfield.id, {
        rotateAngle: angleDeg,
        rotateCenter: [x, y],
        vertices: this.buildRectangleVertices(x, y, width, length, angleDeg),
      });
    }

    
      }

  private updateExistingBsRowFromScene(
    target: AbstractMesh,
    row: ExistingBsFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    // [Step2A][ExistingBsRegistry] Verify registry association
    const registeredRowId = this.getFieldRowIdFromSceneNode(target);
    if (registeredRowId && registeredRowId !== row.id) {
      console.warn('[Step2A][ExistingBsRegistry] node registered to different row', { 
        nodeRegistered: registeredRowId, 
        rowId: row.id 
      });
    }

    const scenePos = {
      x: target.position.x,
      y: target.position.y,
      z: target.position.z,
    };

    
    const mathPos = this.toMathPositionFromSceneXYZ(scenePos.x, scenePos.y, scenePos.z);

    
    // Floor-local write: row.x/y = offset from floorMin (MathCoord3D spec: left-bottom origin).
    // The old sceneToMath(center-origin) was broken when the floor is far from world origin.
    const absPos = target.getAbsolutePosition();
    const floorBBWrite = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMinWrite = floorBBWrite?.minimumWorld ?? null;
    const localX = floorMinWrite != null ? absPos.x - floorMinWrite.x : mathPos.x;
    const localY = floorMinWrite != null ? absPos.z - floorMinWrite.z : mathPos.y;
    const heightZ = absPos.y;

    this.fieldDomainStore.updateExistingBs(row.id, {
      x: localX,
      y: localY,
      z: heightZ,
      angle: this.getObstacleAngleDeg(target),
    });

    // [BS_STORE_WRITE_TRACE] — verify floor-local coord write (rowX in [0,W], rowY in [0,D])
    if (floorMinWrite != null) {
      const floorMaxWrite = floorBBWrite!.maximumWorld;
      const floorWW = floorMaxWrite.x - floorMinWrite.x;
      const floorDW = floorMaxWrite.z - floorMinWrite.z;
      const inLocalX = localX >= -1 && localX <= floorWW + 1;
      const inLocalY = localY >= -1 && localY <= floorDW + 1;
          } else {
      console.warn('[BS_STORE_WRITE_TRACE] floorMesh null — stored mathPos fallback', { rowId: row.id, mathPos });
    }

          }

  private updateIntelligentPanelRowFromScene(
    target: AbstractMesh,
    row: IntelligentPanelFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    // [Step2A][RisRegistry] Verify registry association
    const registeredRowId = this.getFieldRowIdFromSceneNode(target);
    if (registeredRowId && registeredRowId !== row.id) {
      console.warn('[Step2A][RisRegistry] node registered to different row', { 
        nodeRegistered: registeredRowId, 
        rowId: row.id 
      });
    }

    // [RowWrite] Store row.x/row.y are floor-local first.
    const absPos = target.getAbsolutePosition
      ? target.getAbsolutePosition()
      : target.position;
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);

    this.fieldDomainStore.updateIntelligentPanel(row.id, {
      x: local.x,
      y: local.y,
      z: absPos.y,
      angle: this.getObstacleAngleDeg(target),
      position: { x: local.x, y: local.y, z: absPos.y },
    });

            const updatedRow = this.fieldDomainStore.snapshot?.intelligentPanels?.find((r: any) => r.id === row.id) as any;
      }

  private updateCandidateBsRowFromScene(
    target: AbstractMesh,
    row: CandidateBsFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    // [Step2A][CandidateBsRegistry] Verify registry association
    const registeredRowId = this.getFieldRowIdFromSceneNode(target);
    if (registeredRowId && registeredRowId !== row.id) {
      console.warn('[Step2A][CandidateBsRegistry] node registered to different row', { 
        nodeRegistered: registeredRowId, 
        rowId: row.id 
      });
    }

    const absPos = target.getAbsolutePosition
      ? target.getAbsolutePosition()
      : target.position;
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);

    this.fieldDomainStore.updateCandidateBs(row.id, {
      x: local.x,
      y: local.y,
      z: absPos.y,
      angle: this.getObstacleAngleDeg(target),
    });

          }

  private updateCandidateRisRowFromScene(
    target: AbstractMesh,
    row: CandidateRisFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    // [Step2A][CandidateRisRegistry] Verify registry association
    const registeredRowId = this.getFieldRowIdFromSceneNode(target);
    if (registeredRowId && registeredRowId !== row.id) {
      console.warn('[Step2A][CandidateRisRegistry] node registered to different row', { 
        nodeRegistered: registeredRowId, 
        rowId: row.id 
      });
    }

    const absPos = target.getAbsolutePosition
      ? target.getAbsolutePosition()
      : target.position;
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);

    this.fieldDomainStore.updateCandidateRis(row.id, {
      x: local.x,
      y: local.y,
      z: absPos.y,
      angle: this.getObstacleAngleDeg(target),
    });

          }

  private updateUeRowFromScene(
    target: AbstractMesh,
    row: UeFieldRow,
    reason: 'position' | 'rotation' | 'scale' | 'manual'
  ): void {
    // [Step2A][UeRegistry] Verify registry association
    const registeredRowId = this.getFieldRowIdFromSceneNode(target);
    if (registeredRowId && registeredRowId !== row.id) {
      console.warn('[Step2A][UeRegistry] node registered to different row', { 
        nodeRegistered: registeredRowId, 
        rowId: row.id 
      });
    }

    // [RowWrite] Store row.x/row.y are floor-local first.
    const absPos = target.getAbsolutePosition
      ? target.getAbsolutePosition()
      : target.position;
    const local = this.sceneWorldToFloorLocalRow(absPos.x, absPos.z);

    this.fieldDomainStore.updateUe(row.id, {
      x: local.x,
      y: local.y,
      z: absPos.y,
      angle: this.getObstacleAngleDeg(target),
    });

          }

  /* ===== End Patch 6 ===== */

  constructor(
    private mapPreview: MapPreviewService,
    private coord: MapCoordinateService,
    private renderer: Renderer2,
    private router: Router,
    private draft: ProjectDraftService,
    // ===== [SIM_API_PHASE1] Service Injections =====
    private baseTaskPayloadBuilder: BaseTaskPayloadBuilder,
    private taskApiService: TaskApiService,
    private simulationApiService: SimulationApiService,
    private resultApiService: ResultApiService,
    private alertService: AlertService
    ) {
            
      // ===== [B1:VIEWMODE_EFFECT] =====
      effect(() => {
        const mode = this.resultService.viewMode();
        if (mode === 'edit') {
                    this.clearSignalRays();
          this.clearRayTracingPathMeshes();
          this.computeEngineMode = 'pathLoss';
          
          // ✅ 清理熱力圖相關資源
          this.isSimulationDone = false;
          
          if (this.heatmapPlane) {
            this.heatmapPlane.dispose();
            this.heatmapPlane = null;
          }
          
          if (this.heatmapTexture) {
            this.heatmapTexture.dispose();
            this.heatmapTexture = null;
          }

          this.hidePlotlyColorbarOnly();
          this.currentRenderedColorbarState = null;
          this.clearHeatmapRenderCache();
          this.disposeCoverageOverlay();
          
          this.teardownHeatmapHoverUi();
        }
      });

    }

  ngOnInit(): void {
    this.installBrowserContextMenuBlock();
        void firstValueFrom(this.obstacleMasterService.getObstacles()).catch((err) => {
      console.warn('[EditScene][ObstacleMaterial] preload failed', err);
    });
    this.ensureAntennaPreloadOnce('ngOnInit');
  }

  ngAfterViewInit(): void {
    // Subscribe to field domain store for panel→scene sync
    this.fieldSceneSyncSub = this.fieldDomainStore.state$.subscribe((state: FieldDomainState) => {
    if (this.isApplyingFieldStoreToScene) return;
    if (this.isGizmoDragging || this.isObjectDragging) return;

      this.syncFieldRowsToScene(state);
    });

    setTimeout(() => {
      this.ensureBabylonReady('ngAfterViewInit');
      this.setupEngineResizeObserver();
      this.stage = 'edit';
      this.mountBabylonHostToCurrentStage();

      // 只需要單純呼叫即可，內部的 bootstrapCommittedMapIntoStageB 
      // 已經寫好 setLoading(true) 和 setLoading(false) 了。
      void this.bootstrapCommittedMapIntoStageB();
    }, 0);

    // [Patch 1] Preload antenna list (non-blocking, guard against duplicate)
    this.ensureAntennaPreloadOnce('ngAfterViewInit');

    void this.loadAntennaToolbarIcons();

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (!this.isEditMode()) return;
      if (e.key === 'Escape') {
        // ✅ [LOCK] Do NOT close properties panel with Escape
        if (this.isPropertiesMode) {
                    return;
        }
        
        // ✅ [FIX] Close context menu first if visible
        if (this.isMenuVisible) {
          this.closeContextMenu();
          return; // Don't propagate to Phase 2 exit
        }
        
        if (this.phase2EditingOwner) {
          this.phase2ExitEditing();
        }
      }
    });

    // ===== [DEV] Attach instance to window for debugging
    if (isDevMode()) {
      (window as any).__editScene = this;
            this.setupDevHeatmapDebugControls();

      // ===== Phase 1 debug helpers (window.__es) =====
      const w = window as any;
      w.__es = w.__es ?? {};
      w.__es.debugRegistry = () => {
        const entries = Array.from(this.sceneObjectRegistry.entries()).map(([rowId, entry]) => ({
          rowId,
          category: entry.category,
          ownerName: entry.ownerNode?.name ?? null,
          rootName: entry.rootMesh?.name ?? null,
          childMeshCount: entry.childMeshIds?.length ?? 0,
        }));
                return entries;
      };
      w.__es.debugFieldStoreCounts = () => {
        const s = this.fieldDomainStore.snapshot;
        const counts = {
          obstacles: s.obstacles?.length ?? 0,
          existingBs: s.existingBs?.length ?? 0,
          intelligentPanels: s.intelligentPanels?.length ?? 0,
          ueList: s.ueList?.length ?? 0,
          observes: s.observes?.length ?? 0,
          zones: s.zones?.length ?? 0,
          candidateBs: s.candidateBs?.length ?? 0,
          candidateRis: s.candidateRis?.length ?? 0,
        };
                return counts;
      };
      w.__es.debugFieldRow = (rowId: string) => {
        const s = this.fieldDomainStore.snapshot;
        const pools = [
          ...(s.existingBs ?? []),
          ...(s.intelligentPanels ?? []),
          ...(s.ueList ?? []),
          ...(s.obstacles ?? []),
          ...(s.observes ?? []),
          ...(s.zones ?? []),
        ];
        const row = pools.find((r: any) => r.id === rowId) ?? null;
                return row;
      };
      w.__es.debugFieldRowId = (meshName: string) => {
        const mesh = this.scene?.getMeshByName?.(meshName) ?? null;
        const meta = (mesh as any)?.metadata ?? null;
        const rowId = meta?.fieldRowId ?? null;
                return rowId;
      };
    }

  }

  ngOnDestroy(): void {
    this.removeBrowserContextMenuBlock();
    this.fieldSceneSyncSub?.unsubscribe();
    this.detachMovePointerDragBehavior();

    // ===== [Patch 6] Cleanup gizmo observers =====
    const posGizmo: any = this.gizmoManager?.gizmos?.positionGizmo;
    const rotGizmo: any = this.gizmoManager?.gizmos?.rotationGizmo;
    const scaleGizmo: any = this.gizmoManager?.gizmos?.scaleGizmo;

    if (this.positionDragEndObserver && posGizmo?.onDragEndObservable) {
      posGizmo.onDragEndObservable.remove(this.positionDragEndObserver);
    }
    if (this.rotationDragEndObserver && rotGizmo?.onDragEndObservable) {
      rotGizmo.onDragEndObservable.remove(this.rotationDragEndObserver);
    }
    if (this.scaleDragObserver && scaleGizmo?.onDragObservable) {
      scaleGizmo.onDragObservable.remove(this.scaleDragObserver);
    }
    if (this.scaleDragEndObserver && scaleGizmo?.onDragEndObservable) {
      scaleGizmo.onDragEndObservable.remove(this.scaleDragEndObserver);
    }

    try {
      if (this.antennaLabelBeforeRenderObserver && this.scene) {
        this.scene.onBeforeRenderObservable.remove(this.antennaLabelBeforeRenderObserver);
        this.antennaLabelBeforeRenderObserver = null;
      }
    } catch {}

    this.antennaLabels = [];

    try {
      if (this.engine) {
        this.engine.stopRenderLoop();
      }
    } catch {}

    this.teardownEngineResizeObserver();

    this.clearOutlineHighlights();

    try {
      this.highlightLayer?.dispose();
    } catch {}
    this.highlightLayer = null;

    try {
      this.scene?.dispose();
    } catch {}

    try {
      this.engine?.dispose();
    } catch {}

    this.scene = null;
    this.engine = null;
    this.unbindStageBInput();
    this.teardownMenuDragListeners();

    // ===== [DEV] Cleanup heatmap debug controls
    if (this.devHeatmapKeydownHandler) {
      window.removeEventListener('keydown', this.devHeatmapKeydownHandler, true);
      this.devHeatmapKeydownHandler = null;
    }

    // ===== [DEV] Cleanup coordinate debug overlays
    this.dbgDisposeRoot(this.dbgGeoCornerRoot);
    this.dbgDisposeRoot(this.dbgWorldAxisRoot);
    this.dbgDisposeRoot(this.dbgHeatmapAxisRoot);
    this.dbgDisposeRoot(this.dbgFloorMinAxisRoot);
    this.dbgDisposeRoot(this.dbgHeatmapPointRoot);
    this.dbgGeoCornerRoot = null;
    this.dbgWorldAxisRoot = null;
    this.dbgHeatmapAxisRoot = null;
    this.dbgFloorMinAxisRoot = null;
    this.dbgHeatmapPointRoot = null;

    // [BS_POLLUTION_FIX][Patch2] Safety reset: clear existingBs on component destroy
    // so that if this component is re-created (e.g. route re-entry without full
    // bootstrapCommittedMapIntoStageB), the store never carries stale rows.
        this.fieldDomainStore.reset();
  }

  /**
   * [Patch 1] Ensure antenna preload runs at most once. Safe to call from ngOnInit and ngAfterViewInit.
   */
  private ensureAntennaPreloadOnce(source: string): void {
    if (this.antennaPreloadStarted) {
      return;
    }
    this.antennaPreloadStarted = true;
    this.loadAntennaState();
  }

  /**
   * [Patch 2] Returns a deep clone of defaultAntenna for BS placement.
   * Each BS gets its own copy; modifying one does not affect another.
   * If defaultAntenna not yet loaded: returns null and logs. Placement still proceeds.
   */
  private getClonedDefaultAntennaForPlacement(preferWifi = false): AntennaApiDto | null {
    const list = this.antennaList ?? [];
    const matched = preferWifi
      ? list.find((a) => isWifiAntennaName(a?.antennaName))
      : list.find((a) => a && !isWifiAntennaName(a.antennaName));
    const picked = matched ?? this.defaultAntenna ?? list[0] ?? null;
    if (!picked) {
      return null;
    }
    return typeof structuredClone === 'function'
      ? structuredClone(picked)
      : JSON.parse(JSON.stringify(picked));
  }

  private buildExistingBsAntennaFlatFields(antenna: AntennaApiDto | null | undefined) {
    return resolveAntennaDisplayFieldsFromAntenna(antenna ?? null);
  }

  /**
   * [Patch 1] Load antenna list on init.
   * Non-blocking: does not prevent EditScene from loading.
   * Sets antennaList, defaultAntenna (first or first with property==='default'), antennaLoaded, antennaLoadError.
   */
  private loadAntennaState(): void {
    const session = this.resolvePhase1SessionId();
    
    if (!session || String(session).trim() === '') {
      this.antennaList = [];
      this.defaultAntenna = null;
      this.antennaLoaded = true;
      this.antennaLoadError = 'missing session';
      console.warn('[Patch1][AntennaPreload] skip: session is empty');
      return;
    }

    this.antennaService.getAntennasAsDto(session).subscribe({
      next: (list) => {
        this.antennaList = list ?? [];
        this.antennaLoaded = true;
        this.antennaLoadError = null;

        const defaultFirst = this.antennaList.find((a) => (a?.user ?? '').toLowerCase() === 'default');
        this.defaultAntenna = defaultFirst ?? this.antennaList[0] ?? null;

                      },
      error: (err) => {
        this.antennaList = [];
        this.defaultAntenna = null;
        this.antennaLoaded = true;
        this.antennaLoadError = err?.message ?? String(err);
        console.warn('[Patch1][AntennaPreload] getAntenna failed (non-blocking):', {
          error: this.antennaLoadError,
          session,
        });
      },
    });
  }

  private setupEngineResizeObserver(): void {
    if (this.resizeObserver || this.windowResizeHandler) return;

    const hostEl = this.babylonHostRef?.nativeElement;
    if (!hostEl) return;

    const win = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
    if (!win) return;

    if (typeof win.ResizeObserver === 'function') {
      this.resizeObserver = new win.ResizeObserver(() => {
        this.scheduleEngineResize('ResizeObserver');
      });
      this.resizeObserver.observe(hostEl);
    } else {
      this.windowResizeHandler = () => this.scheduleEngineResize('window');
      win.addEventListener?.('resize', this.windowResizeHandler, { passive: true });
    }

    this.scheduleEngineResize('setup');
  }

  private teardownEngineResizeObserver(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.windowResizeHandler) {
      const win = typeof globalThis !== 'undefined' ? (globalThis as any) : null;
      win?.removeEventListener?.('resize', this.windowResizeHandler);
      this.windowResizeHandler = null;
    }

    if (this.resizeRafId != null) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
  }

  private scheduleEngineResize(reason: string): void {
    void reason;
    if (!this.engine) return;
    if (this.resizeRafId != null) return;

    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      const canvas = this.renderCanvas?.nativeElement;
      const hostEl = this.babylonHostRef?.nativeElement;
      if (!canvas || !hostEl) return;

      const w = hostEl.clientWidth || canvas.clientWidth;
      const h = hostEl.clientHeight || canvas.clientHeight;
      if (w <= 2 || h <= 2) return;
      if (w === this.lastResizeW && h === this.lastResizeH) return;

      this.lastResizeW = w;
      this.lastResizeH = h;
      try {
        this.engine?.resize();
      } catch {}
    });
  }

  private mountBabylonHostToCurrentStage(): void {
    const target = this.babylonMountStageBRef?.nativeElement;
    if (!target) return;

    const host = this.babylonHostRef?.nativeElement;
    if (!host) return;

    // 把常駐 canvas host 移到 StageB mount
    target.appendChild(host);
    this.engine?.resize();
    this.scheduleEngineResize('mount');
  }

  // -------------------- Babylon Init --------------------
  private ensureBabylonReady(tag: string): void {
    const canvas = this.renderCanvas?.nativeElement;

    if (!canvas) {
      console.warn('[CHK][BabylonReady] no canvas yet', { tag });
      return;
    }

    if (!this.engine) {
      this.engine = new Engine(canvas, true, {
        preserveDrawingBuffer: true,
        stencil: true,
      });
    }

    if (!this.scene) {
      this.scene = new Scene(this.engine);
      this.scene.clearColor = new Color4(0, 0, 0, 1);
      this.scene.onBeforeRenderObservable.add(() => {
        this.applyModelVisibilityScale();
        this.updateRayTubeWidths();
      });

      this.ensureHighlightLayer();

      this.light = new HemisphericLight('light', new Vector3(0, 1, 0), this.scene);
      this.light.intensity = 0.9;

      // [FIX][Babylon] Bootstrap camera so the render loop never starts with `No camera defined`.
      // StageA will switch to previewCamera; StageB will switch to fpsCamera.
      if (this.scene && !this.scene.activeCamera) {
        const bootstrapCamera = new ArcRotateCamera(
          'bootstrapCamera',
          Math.PI / 4 + Math.PI,
          Math.PI / 3,
          300,
          Vector3.Zero(),
          this.scene
        );

        // 這裡用同一個 canvas（#renderCanvas）
        bootstrapCamera.attachControl(canvas, true);
        this.logCameraHeight('bootstrapCamera-created', bootstrapCamera);


              }

      if (this.scene && !this.antennaLabelBeforeRenderObserver) {
        this.antennaLabelBeforeRenderObserver = this.scene.onBeforeRenderObservable.add(() => {
          if (this.stage !== 'edit') return;
          this.updateAntennaLabelScreenPositions();
        });
      }

      
      
      this.ensureHighlightLayer();

      // ===== [RIGHT_CLICK_MENU:LISTENER] =====
      // Purpose: Detect right-click on meshes and show context menu
      // Note: RIGHT-CLICK must ONLY show menu, NOT trigger Gizmo or Phase 2 editing
      // Debug Strategy: Log all pointer events to diagnose flow
      // ==========================================
      
      this.scene.onPointerObservable.add((pointerInfo) => {
        // ✅ [GLOBAL_LOCK] Block ALL pointer events when properties mode is active
        if (this.isPropertiesMode) {
                    return;
        }

        // 結果模式：不開右鍵選單、不做 hover 高亮，但點選物件要能切換常駐高光。
        // 熱力圖 hover 由另一個 observer 處理。
        if (!this.isEditMode()) {
          if (pointerInfo.type === PointerEventTypes.POINTERDOWN && pointerInfo.event.button === 0) {
            if (this.isMenuVisible) {
              this.closeContextMenu();
            }
            this.onResultModeObjectClick();
          }
          return;
        }
        
        // ✅ [DIAGNOSTICS] Log all pointer events
        if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
          const buttonName = pointerInfo.event.button === 2 ? 'RIGHT' : 'LEFT';
                  }
        
        // ✅ RIGHT-CLICK is handled on mouseup by Stage B mouse navigation.
        // This keeps a short right click opening the existing menu while a right-drag pans the camera.
        if (pointerInfo.type === PointerEventTypes.POINTERDOWN &&
          pointerInfo.event.button === 2) {
          return;
        }
        
        // ✅ LEFT-CLICK HANDLER (button === 0)
        if (pointerInfo.type === PointerEventTypes.POINTERDOWN && 
            pointerInfo.event.button === 0) {
          const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
          const probeOwner = this.resolveSceneObjectOwner(pick?.pickedMesh as any);


          // Pin/toggle：在 edit+stageB 由 Phase2 observer 處理，避免同一點擊重複 toggle
          const inEditStage = this.isEditMode() && this.stage === 'edit';
          if (!inEditStage) {
            const pickedMesh = pick?.pickedMesh as AbstractMesh | null;
            const ownerNode = this.resolveOwnerMeshForInteraction(pickedMesh);

            if (!ownerNode) {
              this.clearPinnedHighlight();
                          } else if (this.pinnedOwnerUniqueId === ownerNode.uniqueId) {
              this.clearPinnedHighlight();
                          } else {
              this.applyPinnedHighlight(ownerNode as any);
                          }

            this.recomputeActiveCardVM();
          }

          
          if (this.isMenuVisible) {
                        this.closeContextMenu();
          }

          return;
        }

        if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
          const hoverPick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
          const pickedMesh = hoverPick?.hit
            ? (hoverPick.pickedMesh as AbstractMesh | null)
            : null;
          const owner = this.resolveOwnerMeshForInteraction(pickedMesh);


          const nextUid = owner?.uniqueId ?? null;
          const nextHoveredMesh = owner instanceof AbstractMesh ? owner : null;
          const uidChanged = nextUid !== this.hoveredOwnerUniqueId;
          const meshChanged = nextHoveredMesh !== this.hoveredPickMesh;

          this.hoveredOwnerUniqueId = nextUid;
          this.hoveredAntennaOwnerUniqueId = this.isAntennaOwnerNode(owner)
            ? nextUid
            : null;

          for (const vm of this.antennaLabels) {
            vm.isHovered = vm.ownerUniqueId === this.hoveredAntennaOwnerUniqueId;
            vm.visible = vm.isHovered;
          }

          this.hoveredPickMesh = nextHoveredMesh;
          this.recomputeActiveCardVM();

          if (uidChanged || meshChanged) {
            this.ensureHighlightLayer();
            this.updateHighlight();
          }
        }
      });

      // Prevent default browser context menu
      canvas.oncontextmenu = (e: MouseEvent) => {
        e.preventDefault();
        return false;
      };
      this.installBrowserContextMenuBlock();


      // Render Loop
      this.engine.runRenderLoop(() => {
        // RenderLoop 不負責 camera owner，只在有 activeCamera 時 render
        if (!this.scene.activeCamera) {
          return;
        }
        this.scene.render();
      });
    }
      }

  private registerAntennaLabelForOwner(owner: Mesh, title: string = '基站'): void {
    if (!owner) return;

    const ownerUniqueId = owner.uniqueId;
    const exists = this.antennaLabels.some(vm => vm.ownerUniqueId === ownerUniqueId);
    if (exists) return;

    const vm: AntennaLabelVM = {
      id: this.antennaLabelSeq++,
      ownerUniqueId,
      antennaNo: this.antennaNoSeq++,
      title: title ?? '基站',
      positionText: '',
      worldOffsetY: 0,
      anchorWorldX: 0,
      anchorWorldY: 0,
      anchorWorldZ: 0,
      anchorScreenX: null,
      anchorScreenY: null,
      screenX: null,
      screenY: null,
      cardOffsetPxX: 0,
      cardOffsetPxY: 0,
      stemHeightPx: null,
      isHovered: false,
      visible: false,
    };

    this.antennaLabels.push(vm);
  }

  private getMeshTopWorldY(owner: any): number | null {
    if (!owner) return null;

    const node: any = owner;

    if (node.computeWorldMatrix) node.computeWorldMatrix(true);

    if (node.refreshBoundingInfo) node.refreshBoundingInfo(true);
    if (node.thinInstanceRefreshBoundingInfo && node.thinInstanceCount > 0) {
      node.thinInstanceRefreshBoundingInfo(true);
    }

    if (node.getHierarchyBoundingVectors) {
      const hv = node.getHierarchyBoundingVectors(true);
      return hv?.max?.y ?? null;
    }

    const bi = node.getBoundingInfo?.();
    if (!bi) return null;
    return bi.boundingBox.maximumWorld.y;
  }

  /** 標籤錨在模型包圍盒上緣中心，讓卡片貼住基站本體。 */
  private getAntennaLabelAnchor(owner: Mesh): Vector3 {
    owner.computeWorldMatrix(true);
    const hv = owner.getHierarchyBoundingVectors?.(true);
    const min = hv?.min;
    const max = hv?.max;
    if (
      min &&
      max &&
      Number.isFinite(min.x) &&
      Number.isFinite(max.x) &&
      Number.isFinite(max.y) &&
      Number.isFinite(min.z) &&
      Number.isFinite(max.z)
    ) {
      return new Vector3((min.x + max.x) * 0.5, max.y, (min.z + max.z) * 0.5);
    }
    const abs = owner.getAbsolutePosition();
    return new Vector3(abs.x, abs.y, abs.z);
  }

  /** 名稱對齊場域設定「基站N」，座標與場域面板同一套地板相對位置。 */
  private refreshAntennaHoverLabel(vm: AntennaLabelVM, owner: Mesh): void {
    const rowId =
      String((owner as any)?.metadata?.fieldRowId ?? '').trim() ||
      this.getFieldRowIdFromSceneNode(owner) ||
      this.findRegistryEntryByOwnerUniqueId(owner.uniqueId)?.rowId ||
      '';
    const row = rowId
      ? (this.fieldDomainStore.snapshot.existingBs ?? []).find((item) => item.id === rowId) ?? null
      : null;

    if (row && Number.isFinite(Number(row.seq))) {
      vm.title = `基站${row.seq}`;
    }

    const abs = owner.getAbsolutePosition?.() ?? owner.position;
    const local = this.sceneWorldToFloorLocalRow(abs.x, abs.z);
    const x = this.roundCoord(local.x, 2);
    const y = this.roundCoord(local.y, 2);
    const z = this.roundCoord(Number(abs.y) || 0, 2);
    vm.positionText = `X ${x.toFixed(2)}  Y ${y.toFixed(2)}  Z ${z.toFixed(2)} 公尺`;
  }

  private updateAntennaLabelScreenPositions(): void {
    if (!this.scene || !this.engine || !this.scene.activeCamera) return;

    const renderWidth = this.engine.getRenderWidth(true);
    const renderHeight = this.engine.getRenderHeight(true);
    const viewport = new Viewport(0, 0, renderWidth, renderHeight);
    for (const vm of this.antennaLabels) {
      if (!vm.isHovered) {
        vm.visible = false;
        vm.anchorScreenX = null;
        vm.anchorScreenY = null;
        vm.screenX = null;
        vm.screenY = null;
        vm.stemHeightPx = null;
        continue;
      }

      const owner = this.scene.getMeshByUniqueId(vm.ownerUniqueId) as Mesh | null;
      if (!owner || (owner as any).isDisposed?.()) {
        vm.isHovered = false;
        vm.visible = false;
        vm.anchorScreenX = null;
        vm.anchorScreenY = null;
        vm.screenX = null;
        vm.screenY = null;
        vm.stemHeightPx = null;
        continue;
      }

      this.refreshAntennaHoverLabel(vm, owner);

      const anchor = this.getAntennaLabelAnchor(owner);
      const anchorWorld = new Vector3(anchor.x, anchor.y + vm.worldOffsetY, anchor.z);
      vm.anchorWorldX = anchorWorld.x;
      vm.anchorWorldY = anchorWorld.y;
      vm.anchorWorldZ = anchorWorld.z;

      const anchorProj = Vector3.Project(
        anchorWorld,
        Matrix.Identity(),
        this.scene.getTransformMatrix(),
        viewport
      );

      const isValid = Number.isFinite(anchorProj.x)
        && Number.isFinite(anchorProj.y)
        && Number.isFinite(anchorProj.z)
        && anchorProj.z >= 0
        && anchorProj.x >= 0
        && anchorProj.x <= renderWidth
        && anchorProj.y >= 0
        && anchorProj.y <= renderHeight;

      if (!isValid) {
        vm.visible = false;
        vm.anchorScreenX = null;
        vm.anchorScreenY = null;
        vm.screenX = null;
        vm.screenY = null;
        vm.stemHeightPx = null;
        continue;
      }

      const x = anchorProj.x + vm.cardOffsetPxX;
      const y = anchorProj.y + vm.cardOffsetPxY;

      vm.anchorScreenX = anchorProj.x;
      vm.anchorScreenY = anchorProj.y;
      vm.screenX = x;
      vm.screenY = y;
      vm.stemHeightPx = Math.max(0, y - anchorProj.y);
      vm.visible = vm.isHovered;
    }
  }

  private async bootstrapCommittedMapIntoStageB(): Promise<void> {
    
    // [BS_POLLUTION_FIX][Patch1] Reset FieldDomainStore before new Stage B scene.
    // FieldDomainStore is a root singleton; existingBs rows from previous sessions
    // survive navigation. Reset here ensures every new committed map starts clean.
    // Safe because: (a) called once from ngAfterViewInit before any BS placement,
    // (b) retry path (retryBootstrapLoading) only fires after a failed load where
    //     no BSes could have been placed.
        this.fieldDomainStore.reset();

    const existingBsCount =
      this.fieldDomainStore.snapshot?.existingBs?.length ?? 0;
    const obstaclesCount =
      this.fieldDomainStore.snapshot?.obstacles?.length ?? 0;
    const risCount =
      this.fieldDomainStore.snapshot?.intelligentPanels?.length ?? 0;
    const ueCount = this.fieldDomainStore.snapshot?.ueList?.length ?? 0;

    
    let meta = this.draft.consumeProjectMeta?.() ?? null;
    let committed = this.draft.consumeCommittedMap?.() ?? null;
    const historyDetailRaw = this.draft.consumeHistoryDetailDraft?.() ?? null;
    const historyDetailDraft = historyDetailRaw
      ? normalizeCompleteCalcResultResponse(historyDetailRaw)
      : null;
    this.loadedHistoryDetail = historyDetailDraft;
    const historyMeta = resolveTaskOutputMetadata(historyDetailDraft);
    this.loadedHistorySessionId = String(
      historyMeta.sessionId ||
      historyDetailDraft?.input?.taskMeta?.sessionId ||
      historyDetailDraft?.input?.taskMeta?.sessionid ||
      this.auth.getSessionInfo() ||
      ''
    ).trim();
    this.historyResultAvailable =
      Number(historyMeta.result ?? historyDetailDraft?.result) === 1 &&
      !!historyDetailDraft?.output;

    if ((!meta || !committed?.bbox) && historyDetailDraft?.input) {
      const restored = this.buildDraftFromHistoryDetail(historyDetailDraft);
      if (!meta && restored.meta) {
        meta = restored.meta;
      }
      if (!committed?.bbox && restored.committed) {
        committed = restored.committed;
      }
    }

    if (this.DEBUG_STAY_IN_EDITSCENE) {
      if (!meta) {
        const debugMeta = {
          projectName: 'DEBUG_Project',
          fieldMapSource: 'gis',
          networkType: '5G',
          band: 'n78',
          fieldSize: { length: 0, width: 0, height: 3.5 },
          createdAtISO: new Date().toISOString(),
        };
        this.draft.setProjectMeta?.(debugMeta);
        meta = debugMeta;
      }

      if (!committed) {
        const debugCommitted = {
          provider: 'osm' as const,
          zoom: 17,
          committedAtISO: new Date().toISOString(),
          bbox: {
            south: 24.773470,
            west: 121.043763,
            north: 24.775722,
            east: 121.046243,
          },
        };
        this.draft.setCommittedMap?.(debugCommitted);
        committed = debugCommitted;
      }
    }

    if (!committed?.bbox) {
      console.warn('[EditScene][Phase3] no committed bbox -> redirect to /project/new');
      this.router.navigate(['/project/new']);
      return;
    }

    this.initFieldSettingsFromProjectMeta(meta);

    if (
      !this.fieldSettingsState.cutHeights ||
      this.fieldSettingsState.cutHeights.every(v => v == null || String(v).trim() === '')
    ) {
      this.fieldSettingsState.cutHeights = ['1.05', '', ''];
    }

    this.applyCommittedMapMeta(committed);

    if (
      !this.fieldSettingsState.cutHeights ||
      this.fieldSettingsState.cutHeights.every(v => v == null || String(v).trim() === '')
    ) {
      this.fieldSettingsState.cutHeights = ['1.05', '', ''];
    }

    this.sceneName = this.fieldSettingsState.projectName || this.sceneName;
    this.lastSavedTaskName = this.resolveCurrentTaskName();
    this.storedTaskId = String(
      historyMeta.taskId || historyDetailDraft?.taskId || ''
    );
    if (this.historyResultAvailable) {
      this.lastStoredResultTaskId = this.storedTaskId;
    }

    this.setLoading(true, '載入中...');

    const hasHistoryInput = !!historyDetailDraft?.input;
    const isGisField = String(this.fieldSettingsState.fieldMapSource ?? '').toLowerCase() === 'gis';
    // GIS 專案重建時仍從 OSM 生成建物，避免用 footprintPoints 重擠出造成形狀失真
    const includeBuildings = !hasHistoryInput || isGisField;

    try {
      const { south, west, north, east } = committed.bbox;
      const bounds = (L as any).latLngBounds(
        (L as any).latLng(south, west),
        (L as any).latLng(north, east)
      );

      const assets = await this.mapPreview.generate(
        this.scene!,
        bounds,
        committed.zoom ?? 17,
        { includeBuildings }
      );

      if (!assets?.ground) {
        throw new Error('地圖或建築生成失敗：缺少 ground mesh');
      }

      this.committedMapData = assets;
      this.floorMesh = assets.ground;

      try { this.coord.commitAnchor?.(committed.bbox); } catch {}
      try { this.empowerCommittedMapMeshes?.(); } catch {}

      const canvas = this.renderCanvas?.nativeElement;
      if (!canvas || !this.floorMesh) {
        throw new Error('場景初始化失敗：缺少 canvas 或 floorMesh');
      }

    await this.initEditStageRuntime(this.floorMesh, canvas);
    if (includeBuildings) {
      try {
        this.syncCommittedBuildingsToFieldStore();
      } catch (e) {
        console.warn('[EditScene] syncCommittedBuildingsToFieldStore failed', e);
      }
    }
    if (historyDetailDraft?.input) {
      await this.restoreSceneEntitiesFromHistoryInput(historyDetailDraft.input);
      try {
        this.empowerCommittedMapMeshes?.();
      } catch (e) {
        console.warn('[EditScene] empowerCommittedMapMeshes after history restore failed', e);
      }
    }
    // 延遲一幀再同步，確保 floor / mesh bounding box 已更新（避免障礙物初次載入懸空或下陷）
    requestAnimationFrame(() => {
      if (!this.isApplyingFieldStoreToScene) {
        this.syncFieldRowsToScene(this.fieldDomainStore.snapshot);
      }
    });
    this.setLoading(false);
    void this.autoStoreTaskOnEnterEdit();

    } catch (e: any) {
      console.error('[EditScene] bootstrap failed', e);

      this.loading = true;
      this.loadingError = true;
      this.loadingMessage = '載入中...';
      this.loadingErrorMessage =
        e?.message?.trim()
          ? e.message
          : '地圖載入失敗，請再試一次';
    }
  }

  retryBootstrapLoading(): void {
    this.loadingError = false;
    this.loadingErrorMessage = '';
    this.loading = false;

    queueMicrotask(() => {
      void this.bootstrapCommittedMapIntoStageB();
    });
  }

  // -------------------- Stage B Enter --------------------
  private bindStageBInput(): void {
    if (!this.scene || this.stageBInputBound) return;

    this.stageBKeyState = {};
    this.stageBInputBound = true;

    // Keyboard down/up tracking
    this.stageBKeyboardObserver = this.scene.onKeyboardObservable.add((kbInfo: any) => {
      const evt = kbInfo?.event as KeyboardEvent | undefined;
      if (!evt) return;

      const key = (evt.key || '').toLowerCase();
      if (!key) return;

      // Babylon: 1 = KEYDOWN, 2 = KEYUP (avoid importing enums to keep this incremental)
      if (kbInfo.type === 1) this.stageBKeyState[key] = true;
      if (kbInfo.type === 2) this.stageBKeyState[key] = false;
    });

    // Per-frame hook (we'll implement actual movement/rotation in later increments)
    this.stageBBeforeRenderObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (this.stage !== 'edit') return;
      if (!this.fpsCamera) return;

      const deltaMs = this.engine?.getDeltaTime?.() ?? 16.67;
      const dt = deltaMs / 16.67;

      const moveForward = this.stageBKeyState['w'] ? 1 : 0;
      const moveBackward = this.stageBKeyState['s'] ? 1 : 0;
      const moveLeft = this.stageBKeyState['a'] ? 1 : 0;
      const moveRight = this.stageBKeyState['d'] ? 1 : 0;

      const forwardInput = moveForward - moveBackward;
      const strafeInput = moveRight - moveLeft;

      if (forwardInput !== 0 || strafeInput !== 0) {
        const yaw = this.fpsCamera.rotation.y;
        const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new Vector3(forward.z, 0, -forward.x);

        const move = forward.scale(forwardInput).add(right.scale(strafeInput));
        if (move.lengthSquared() > 1e-6) {
          move.normalize();
          //水平移動速度與場景大小成正比，確保大場景也能快速移動，小場景又不會太快失控
          //參數意義：
          // - this.sceneScale: 根據場景大小自動調整速度，確保大場景能快速移動，小場景不會太快
          // - 0.001: 經過測試的調整係數，確保在常見場景大小下有良好體驗
          // - Math.max(0.1, ...): 設置最低速度為 0.1，避免極小場景移動過慢
          //參數調整方式:
          // - 如果發現大場景移動仍然過慢，可以增加係數（如 0.002）；如果小場景移動過快，可以減少係數（如 0.0005）
          const horizontalSpeed = Math.max(0.1, this.sceneScale * 0.001);
          this.fpsCamera.cameraDirection.addInPlace(move.scale(horizontalSpeed * dt));
        }
      }

      const upPressed = this.stageBKeyState[' '] || this.stageBKeyState['space'];
      const downPressed = this.stageBKeyState['shift'];
      let direction = 0;

      if (upPressed) direction += 1;
      if (downPressed) direction -= 1;

      if (direction === 0) return;

      const step = this.verticalSpeed * dt;

      this.fpsCamera.position.y += direction * step;
    });

      }

  private unbindStageBInput(): void {
    if (!this.scene || !this.stageBInputBound) return;

    if (this.stageBKeyboardObserver) {
      this.scene.onKeyboardObservable.remove(this.stageBKeyboardObserver);
      this.stageBKeyboardObserver = undefined;
    }

    if (this.stageBBeforeRenderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.stageBBeforeRenderObserver);
      this.stageBBeforeRenderObserver = undefined;
    }

    this.stageBKeyState = {};
    this.stageBInputBound = false;
    this.stageBMouseDown = false;
    this.stageBMouseButton = null;
    this.stageBMouseDragged = false;

    
    // -------------------- Remove mouse look handlers --------------------
    const canvas = this.renderCanvas?.nativeElement;
    const handlers = (this as any)._stageBMouseHandlers;
    if (canvas && handlers) {
      canvas.removeEventListener('pointerdown', handlers.onPointerDown, true);
      window.removeEventListener('pointerup', handlers.onPointerUp, true);
      window.removeEventListener('pointermove', handlers.onPointerMove, true);
      (this as any)._stageBMouseHandlers = null;
    }

    // -------------------- Remove wheel zoom handler --------------------
    const wheelHandler = (this as any)._stageBWheelHandler;
    if (canvas && wheelHandler) {
      canvas.removeEventListener('wheel', wheelHandler);
      (this as any)._stageBWheelHandler = null;
    }

    // -------------------- Remove Shift key handlers --------------------
    const shiftHandlers = (this as any)._stageBShiftHandlers;
    if (shiftHandlers) {
      window.removeEventListener('keydown', shiftHandlers.onShiftDown);
      window.removeEventListener('keyup', shiftHandlers.onShiftUp);
      (this as any)._stageBShiftHandlers = null;
    }
    this.altHeld = false;
  }

  // -------------------- Stage B Runtime Init --------------------
  private async initEditStageRuntime(groundMesh: Mesh, canvas: HTMLCanvasElement): Promise<void> {
    this.scene.activeCamera = this.fpsCamera;
    (this.scene as any).cameraToUseForPointers = this.fpsCamera;
    this.scene.activeCameras = [this.fpsCamera];

    
    if (!this.scene) return;

    // 1) floorMesh
    this.floorMesh = groundMesh;
    this.floorMesh.isPickable = true;
        // ✅ StageB DOM（*ngIf）需要一個 tick 才會出現 mount 點
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        this.mountBabylonHostToCurrentStage();
        resolve();
      }, 0);
    });


    // 2) fpsCamera
    const bi = groundMesh.getBoundingInfo();
    const bb = bi.boundingBox;
    const center = bb.centerWorld;
    const size = bb.maximumWorld.subtract(bb.minimumWorld);
    const maxDim = Math.max(size.x, size.z);

    this.sceneScale = maxDim;

    const eyeHeight = Math.max(12, maxDim * 0.5);
    const edgeInset = Math.max(1, size.z * 0.05);
    const startZ = bb.maximumWorld.z - edgeInset;
    // Mirror camera XZ through map center so initial view is from the opposite side (same target, distance, height).
    const initialEye = new Vector3(center.x, center.y + eyeHeight, startZ);
    const mirroredEye = new Vector3(
      2 * center.x - initialEye.x,
      initialEye.y,
      2 * center.z - initialEye.z
    );

    if (this.fpsCamera) {
      try { this.fpsCamera.dispose(); } catch {}
    }

    this.fpsCamera = new UniversalCamera(
      'fpsCamera',
      mirroredEye,
      this.scene
    );
    this.fpsCamera.setTarget(new Vector3(center.x, center.y, center.z));
    this.fpsCamera.attachControl(canvas, true);

    // Initialize orbit state from initial camera position and target
    this.orbitTarget = new Vector3(center.x, center.y, center.z);
    const orbitDiff = mirroredEye.subtract(this.orbitTarget);
    this.orbitRadius = orbitDiff.length();
    this.orbitBeta = Math.acos(Math.max(-1, Math.min(1, orbitDiff.y / this.orbitRadius)));
    this.orbitAlpha = Math.atan2(orbitDiff.x, orbitDiff.z);
    // Remove Babylon's built-in mouse input so custom left/right drag behavior works cleanly.
    this.fpsCamera.inputs.removeByType('FreeCameraMouseInput');
    this.logCameraHeight('fpsCamera-created', this.fpsCamera);

    this.bindStageBInput();

    // WASD handled manually in StageB key-state loop (horizontal plane only)
    this.fpsCamera.keysUp = [];
    this.fpsCamera.keysDown = [];
    this.fpsCamera.keysLeft = [];
    this.fpsCamera.keysRight = [];

    this.fpsCamera.minZ = 0.1;
    this.fpsCamera.maxZ = this.sceneScale * 200;

    this.scene.collisionsEnabled = true;
    this.fpsCamera.checkCollisions = true;
    this.fpsCamera.applyGravity = false;
    this.fpsCamera.ellipsoid = new Vector3(1, 1.8, 1);

    // -------------------- Mouse navigation --------------------
    
    if (canvas) {
      const onPointerDown = (e: PointerEvent) => {
        if (this.stage !== 'edit') return;
        if (e.button !== 0 && e.button !== 2) return; // left rotate, right pan
        e.preventDefault();
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {}
        this.stageBMouseDown = true;
        this.stageBMouseButton = e.button;
        this.stageBLastMouseX = e.clientX;
        this.stageBLastMouseY = e.clientY;
        this.stageBMouseStartX = e.clientX;
        this.stageBMouseStartY = e.clientY;
        this.stageBMouseDragged = false;

        if (e.button === 2 && this.isMenuVisible && !this.isPropertiesMode) {
          this.closeContextMenu();
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const wasRightClick =
          this.stageBMouseDown &&
          this.stageBMouseButton === 2 &&
          e.button === 2;
        const shouldOpenMenu =
          wasRightClick &&
          !this.stageBMouseDragged &&
          this.stage === 'edit' &&
          this.isEditMode() &&
          !this.isPropertiesMode;

        this.stageBMouseDown = false;
        this.stageBMouseButton = null;

        if (shouldOpenMenu) {
          e.preventDefault();
          this.openContextMenuFromScenePointer();
        }

        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {}
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!this.stageBMouseDown) return;
        if (this.stage !== 'edit') return;
        if (!this.fpsCamera) return;

        const dx = e.clientX - this.stageBLastMouseX;
        const dy = e.clientY - this.stageBLastMouseY;
        const totalDx = e.clientX - this.stageBMouseStartX;
        const totalDy = e.clientY - this.stageBMouseStartY;

        if ((totalDx * totalDx + totalDy * totalDy) > (this.stageBRightClickDragThreshold * this.stageBRightClickDragThreshold)) {
          this.stageBMouseDragged = true;
        }

        this.stageBLastMouseX = e.clientX;
        this.stageBLastMouseY = e.clientY;

        e.preventDefault();

        if (this.stageBMouseButton === 0) {
          // Left button: orbit around orbitTarget (Babylon Sandbox style)
          // Skip orbit if an object is actively being dragged/rotated by gizmo or PointerDragBehavior
          if (this.isObjectDragging || this.isGizmoDragging) return;

          // Sync orbit state from current camera position before each drag step
          const currDiff = this.fpsCamera.position.subtract(this.orbitTarget);
          const currRadius = currDiff.length();
          if (currRadius > 0.001) {
            this.orbitRadius = currRadius;
            this.orbitBeta = Math.acos(Math.max(-1, Math.min(1, currDiff.y / currRadius)));
            this.orbitAlpha = Math.atan2(currDiff.x, currDiff.z);
          }

          this.orbitAlpha += dx * this.stageBOrbitSensitivity;
          this.orbitBeta -= dy * this.stageBOrbitSensitivity;
          this.orbitBeta = Math.max(0.01, Math.min(Math.PI - 0.01, this.orbitBeta));

          const sinBeta = Math.sin(this.orbitBeta);
          const cosBeta = Math.cos(this.orbitBeta);
          const sinAlpha = Math.sin(this.orbitAlpha);
          const cosAlpha = Math.cos(this.orbitAlpha);
          this.fpsCamera.position = new Vector3(
            this.orbitTarget.x + this.orbitRadius * sinBeta * sinAlpha,
            this.orbitTarget.y + this.orbitRadius * cosBeta,
            this.orbitTarget.z + this.orbitRadius * sinBeta * cosAlpha
          );
          this.fpsCamera.setTarget(this.orbitTarget);
        } else if (this.stageBMouseButton === 2) {
          // Right button: pan parallel to the ground plane (also keep orbitTarget in sync)
          const yaw = this.fpsCamera.rotation.y;
          const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
          const right = new Vector3(forward.z, 0, -forward.x);

          const pan = right.scale(-dx * this.stageBMousePanSensitivity)
            .add(forward.scale(dy * this.stageBMousePanSensitivity));
          this.fpsCamera.position.addInPlace(pan);
          this.orbitTarget.addInPlace(pan);
        }
      };

      canvas.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointermove', onPointerMove, true);

      // 存起來，unbind 時移除
      (this as any)._stageBMouseHandlers = {
        onPointerDown,
        onPointerUp,
        onPointerMove,
      };
    }

    // -------------------- Wheel zoom (position-based, no max distance) --------------------
    const onWheel = (e: WheelEvent) => {
      if (this.stage !== 'edit') return;
      if (!this.fpsCamera) return;

      e.preventDefault();
      e.stopPropagation();

      // Sync current orbit state from camera position
      const currDiff = this.fpsCamera.position.subtract(this.orbitTarget);
      let radius = currDiff.length();
      if (radius < 0.001) radius = 0.001;
      const beta = Math.acos(Math.max(-1, Math.min(1, currDiff.y / radius)));
      const alpha = Math.atan2(currDiff.x, currDiff.z);

      // deltaY > 0: zoom out, deltaY < 0: zoom in
      const zoomDir = e.deltaY > 0 ? 1 : -1;
      // Step is 10% of current radius for natural feel; no upper limit
      const zoomStep = Math.max(0.5, radius * 0.1);
      const newRadius = Math.max(0.5, radius + zoomDir * zoomStep);

      this.orbitRadius = newRadius;
      this.orbitAlpha = alpha;
      this.orbitBeta = beta;
      this.fpsCamera.position = new Vector3(
        this.orbitTarget.x + newRadius * Math.sin(beta) * Math.sin(alpha),
        this.orbitTarget.y + newRadius * Math.cos(beta),
        this.orbitTarget.z + newRadius * Math.sin(beta) * Math.cos(alpha)
      );
      this.fpsCamera.setTarget(this.orbitTarget);
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    (this as any)._stageBWheelHandler = onWheel;

    // -------------------- Alt key: switch drag axis (XZ ↔ Y) --------------------
    const onAltDown = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || this.altHeld) return;
      e.preventDefault(); // prevent browser menu focus
      this.altHeld = true;
      // Switch to vertical drag if an object is selected in drag mode but not actively dragging
      if (this.transformControlMode === 'drag' && this.movePointerDragOwner && !this.isObjectDragging) {
        this.attachMovePointerDragBehavior(this.movePointerDragOwner, true);
      }
    };
    const onAltUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' || !this.altHeld) return;
      this.altHeld = false;
      // Switch back to XZ drag
      if (this.transformControlMode === 'drag' && this.movePointerDragOwner && !this.isObjectDragging) {
        this.attachMovePointerDragBehavior(this.movePointerDragOwner, false);
      }
    };
    window.addEventListener('keydown', onAltDown);
    window.addEventListener('keyup', onAltUp);
    (this as any)._stageBShiftHandlers = { onShiftDown: onAltDown, onShiftUp: onAltUp };

    // 3) gizmo (Phase 2 safe init)
    if (!this.gizmoManager) {
      this.gizmoManager = new GizmoManager(this.scene);
      
      // ✅ [FIX] Disable automatic pointer-based Gizmo attachment
      // We'll handle Gizmo attachment manually to avoid right-click interference
      (this.gizmoManager as any).usePointerToAttachGizmos = false;
    }

    // Gizmo: rotate + scale only (position/move uses PointerDragBehavior; Alt+click = vertical)
    this.gizmoManager.positionGizmoEnabled = false;
    this.gizmoManager.rotationGizmoEnabled = false;
    this.gizmoManager.scaleGizmoEnabled = false;
    this.gizmoManager.clearGizmoOnEmptyPointerEvent = false;
    this.gizmoManager.attachToMesh(null);

    // ===== [Patch 6] Bind field store sync to gizmos =====
    this.bindFieldStoreSyncToGizmos();

    // utility layer camera follows Stage B camera
    this.gizmoManager.utilityLayer.utilityLayerScene.activeCamera = this.fpsCamera;

    // 4) speed
    this.verticalSpeed = Math.max(1, this.sceneScale * 0.002);

    // 5) active camera (Stage B)
    this.scene.activeCameras = [this.fpsCamera];
    this.scene.activeCamera = this.fpsCamera;
    (this.scene as any).cameraToUseForPointers = this.fpsCamera;
    this.logCameraHeight('stageB-activeCamera', this.scene.activeCamera);

    
    // resize
    if (this.engine) {
      const c = this.renderCanvas?.nativeElement;
      this.engine.resize();
          }

    // pointer handlers（你後續要整理 lifecycle；但與黑屏無關）
    
    // -------------------- Phase 2: Stage B Editing (double-click to open gizmo) --------------------
    // 規則：
    // - placementMode === 'none' 時才處理 editing
    // - 單擊：只選取
    // - 雙擊同一 owner：開 gizmo
    // - editing 中單擊另一 owner：切換 gizmo
    // - 單擊地面/空白：關閉 gizmo

    // 避免重複綁定
    if ((this as any)._phase2EditObserver) {
      try {
        this.scene.onPointerObservable.remove((this as any)._phase2EditObserver);
      } catch {}
      (this as any)._phase2EditObserver = null;
    }

    (this as any)._phase2EditObserver = this.scene.onPointerObservable.add((pi) => {
      if (this.isPropertiesMode) return;
      if (!this.isEditMode()) return;

      if (pi.type !== PointerEventTypes.POINTERDOWN) return;
      if (this.stage !== 'edit') return;
      
      // ✅ [CRITICAL FIX] Only allow LEFT-CLICK for Phase 2 editing
      // RIGHT-CLICK is handled by the RIGHT_CLICK_MENU listener above and returns early
      if (pi.event.button !== 0) {
                return;
      }

      // ✅ HARD GATE: Phase 2 editing must NOT run during placement
      if (this.placementMode !== 'none') return;

      // Use priority picking: if building is top pick, check for objects inside
      const ownerNode = this.resolveInteractionOwnerAtPointer();
      const pickedMesh = ownerNode ?? (this.scene!.pick(this.scene!.pointerX, this.scene!.pointerY)?.pickedMesh ?? null);

      // owner-only selection state (picked mesh kept for debug)
      this.setSelectedSceneObject(pickedMesh as any);

      // Blank / non-interactive pick: clear drag + highlight; close gizmo on blank click
      if (!ownerNode) {
        this.detachMovePointerDragBehavior();
        if (this.gizmoManager?.attachedMesh || this.transformControlMode === 'gizmo') {
          if (this.guardEditWrite('pointer:phase2EditObserver blank close gizmo')) {
            this.phase2AttachGizmo(null);
            this.transformControlMode = null;
          }
        } else {
          this.transformControlMode = null;
        }
        this.clearPinnedHighlight();
        this.recomputeActiveCardVM();
        this.phase2LastClickAt = 0;
        this.phase2LastClickPickId = null;
        return;
      }

      if (!this.isPhase2EditableOwner(ownerNode)) {
        return;
      }

      if (this.pinnedOwnerUniqueId === ownerNode.uniqueId) {
        this.clearPinnedHighlight();
      } else {
        this.applyPinnedHighlight(ownerNode as any);
      }
      this.recomputeActiveCardVM();

      if (this.isPlaceableMarkerNode(ownerNode)) {
        if (this.transformControlMode === 'gizmo' && this.gizmoManager) {
          this.gizmoManager.attachToMesh(null);
          this.transformControlMode = null;
        }
        const verticalDrag = !!(pi.event as MouseEvent).altKey || this.altHeld;
        if (this.guardEditWrite('pointer:phase2EditObserver enterDrag')) {
          this.enterDragMode(ownerNode, verticalDrag);
        }
        this.phase2LastClickAt = 0;
        this.phase2LastClickPickId = null;
        return;
      }

      // Gizmo mode: switch target only (no drag)
      if (this.transformControlMode === 'gizmo') {
        const attachedUid = this.gizmoManager?.attachedMesh?.uniqueId ?? null;
        if (attachedUid !== ownerNode.uniqueId) {
          if (this.guardEditWrite('pointer:phase2EditObserver gizmo switch')) {
            this.phase2AttachGizmo(ownerNode);
          }
        }
        return;
      }

      // Single-click drag: XZ plane; Alt+left-click = vertical (Y) only
      const verticalDrag = !!(pi.event as MouseEvent).altKey || this.altHeld;
      if (this.guardEditWrite('pointer:phase2EditObserver enterDrag')) {
        this.enterDragMode(ownerNode, verticalDrag);
      }
      this.phase2LastClickAt = 0;
      this.phase2LastClickPickId = null;
      return;

      
      const gizmoAttached = !!this.gizmoManager?.attachedMesh;

      // (1) 點空白/地面：若 gizmo 開著就關閉，並重置 double-click 狀態
      if (!ownerNode) {
        if (this.phase2EditingOwner) {
          this.phase2ExitEditing();
        }
        // 點空白也視為中斷雙擊鏈
        this.phase2LastClickAt = 0;
        this.phase2LastClickPickId = null;
        return;
      }

      // (2) editing 中：單擊另一個 owner -> 直接切換 gizmo（UX case A）
      if (gizmoAttached) {
        const current = this.phase2EditingOwner;
        // editing 模式下不走 double-click
        this.phase2LastClickAt = 0;
        this.phase2LastClickPickId = null;
        return;
      }

      // (3) 非 editing：單擊只選取，並「立刻 return」，避免落入同次事件的雙擊判斷
      this.phase2SelectedOwner = ownerNode as any;

      // -------------------- Phase 2: single-click select ONLY --------------------
      this.phase2SelectedOwner = ownerNode as any;

      // 記錄第一次點擊，供 double-click 使用
      this.phase2LastClickAt = performance.now();
      this.phase2LastClickPickId = ownerNode.uniqueId;

      // ❗❗關鍵：單擊一定要在這裡結束
      // 絕對不允許落入後面的 attach / double-click 區段
      return;
      // -------------------- END single-click select --------------------

      const now = performance.now();
      const withinWindow = (now - this.phase2LastClickAt) <= this.PHASE2_DBLCLICK_MS;
      const sameTarget = (this.phase2LastClickPickId !== null) && (ownerNode.uniqueId === this.phase2LastClickPickId);

      if (withinWindow && sameTarget) {
        // 雙擊成立：開 gizmo
        this.phase2AttachGizmo(ownerNode as any);

        // reset double-click state
        this.phase2LastClickAt = 0;
        this.phase2LastClickPickId = null;
        return;
      }

      // 記錄「第一次點擊」
      this.phase2LastClickAt = now;
      this.phase2LastClickPickId = ownerNode.uniqueId;
      return;
    });
    // -------------------- End Phase 2: Stage B Editing --------------------

  // -------------------- Phase 4: Stage B Pointer Routing (Pick only; no spawn) --------------------
  // 本增量只做：點擊 → scene.pick → 辨識 surface(type) + pickedPoint → console log
  // 不生成模型、不改既有 placing/selection 行為（僅新增一個 guarded 的 pointer handler）。

  // 避免重複綁定：若你有重進 initEditStageRuntime 的情境，先清掉舊的 observer
  if ((this as any)._phase4PickObserver) {
    try {
      this.scene.onPointerObservable.remove((this as any)._phase4PickObserver);
    } catch {}
    (this as any)._phase4PickObserver = null;
  }

  // 使用 Babylon 的 PointerObservable：只在 Stage B + placementMode != none 時攔截記錄
  (this as any)._phase4PickObserver = this.scene.onPointerObservable.add((pi) => {
    if (this.isPropertiesMode) return;
    if (pi.type !== PointerEventTypes.POINTERDOWN) return;
    if (pi.event.button !== 0) return;
    
    // Stage gate
    if (this.stage !== 'edit') return;

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
    const mesh: any = pick?.pickedMesh;

    // 放置模式下：只 pick 到 ground/building/obstacle，避免被其他已放置物件（含 region / tree）擋住
    const surfacePick =
      this.placementMode !== 'none'
        ? this.scene.pick(
            this.scene.pointerX,
            this.scene.pointerY,
            (m: any) => {
              const t = m?.metadata?.type ?? null;
              return t === 'ground' || t === 'building' || t === 'obstacle';
            }
          )
        : pick;

    // 之後 Phase4 放置判斷都用 surfacePick / surfaceMesh
    const surfaceMesh: any = surfacePick?.pickedMesh ?? null;

  // -------------------- Phase 2.2: single-click switch editing target --------------------
  if (!this.phase4SingleShot) {
    const hitMesh = (mesh as AbstractMesh) ?? null;

    // Ignore gizmo handles
    if (this.isPhase2GizmoHandleMesh(hitMesh)) {
      return;
    }

    const owner = this.resolvePhase2EditableOwner(hitMesh);

    // Case: currently editing, and user single-clicks another editable owner
    if (this.phase2EditingOwner && owner && owner !== this.phase2EditingOwner) {
      if (!this.guardEditWrite('pointer:phase2AttachGizmo switch')) return;
      this.phase2SelectedOwner = owner;
      this.phase2EditingOwner = owner;
      this.phase2AttachGizmo(owner);

      // reset click timing to avoid double-click confusion
      this.phase2LastClickAt = 0;
      this.phase2LastClickPickId = null;
      return;
    }

    // Case: single-click editable owner (selection only, no gizmo yet)
    const gizmoAttached = !!this.gizmoManager?.attachedMesh;

    
    // Blank / ground: keep gizmo & field-card selection (no phase2ExitEditing)
    if (!owner && gizmoAttached) {
      return;
    }
  }
  // -------------------- End Phase 2.2 (single-click switch) --------------------

  // -------------------- Phase 2.1: stable double click -> gizmo attach (owner based; ignore gizmo handles) --------------------
  if (!this.phase4SingleShot && this.placementMode === 'none') {
    const now = performance.now();

    const hitMesh = (mesh as AbstractMesh) ?? null;

    // Ignore gizmo handles clicks entirely (do not affect click timing / switching)
    if (this.isPhase2GizmoHandleMesh(hitMesh)) {
      return;
    }

    // Use priority-aware pick: if top pick is building, look for higher-priority objects inside
    const priorityOwner = this.resolveInteractionOwnerAtPointer();
    const owner = (priorityOwner && this.isPhase2EditableOwner(priorityOwner))
      ? priorityOwner
      : this.resolvePhase2EditableOwner(hitMesh);

    // -------------------- Phase 2 (converged): click state machine --------------------
    // Rules:
    // - If gizmo is attached: single-click on another owner switches; click ground/empty closes.
    // - If gizmo is NOT attached: single-click selects; double-click on same owner opens.
    // - After closing, MUST return to "double-click to open".

    const gizmoAttached = !!this.gizmoManager?.attachedMesh;

    // 1) Click ground/empty: reset double-click chain only (keep gizmo / card selection)
    if (!owner) {
      this.phase2LastClickAt = 0;
      this.phase2LastClickPickId = null;
      return;
    }

    // 2) Gizmo already open: single-click switches target (Case A)
    if (gizmoAttached) {
      const cur = this.phase2EditingOwner;
      if (!cur || cur.uniqueId !== owner.uniqueId) {
        if (!this.guardEditWrite('pointer:phase2AttachGizmo switch')) return;
        this.phase2AttachGizmo(owner);
      }
      // When editing, do not keep dblclick chain
      this.phase2LastClickAt = 0;
      this.phase2LastClickPickId = null;
      return;
    }

    // 3) Drag + highlight handled by _phase2EditObserver (avoid double attach)
    if (this.transformControlMode === 'gizmo') {
      return;
    }
    this.phase2LastClickAt = 0;
    this.phase2LastClickPickId = null;
    return;
    // -------------------- End Phase 2 (converged) --------------------

  }
  // -------------------- End Phase 2.1 --------------------
    // [DBG][ExitGate] place right before Phase4 PickSurface log (stable anchor)
    const __dbgOwner = this.resolvePhase2EditableOwner((mesh as any) ?? null);
        
    // -------------------- Phase 2.2: highest priority exit editing --------------------
    if (!this.phase4SingleShot && this.phase2EditingOwner) {
      const hitMesh = (mesh as AbstractMesh) ?? null;

      // Ignore gizmo handles
      if (!this.isPhase2GizmoHandleMesh(hitMesh)) {
        const owner = this.resolvePhase2EditableOwner(hitMesh);

        // Ground / empty: keep gizmo & field-card selection
        if (!owner) {
          return;
        }
      }
    }
    // -------------------- End Phase 2.2 priority exit --------------------

  // -------------------- Phase 4: Single-shot capture (use surfacePick) --------------------
  const surfaceType: string | null = surfaceMesh?.metadata?.type ?? null;
  const allowed =
    surfacePick?.hit === true &&
    (surfaceType === 'ground' || surfaceType === 'building' || surfaceType === 'obstacle');

  const capturedMode = this.placementMode;

  // capture placement intent
  if (capturedMode !== 'none' && allowed && surfacePick?.pickedPoint) {
    if (!this.guardEditWrite('pointer:placement capture')) return;
    const pendingItemId = this.phase4PendingItemId ?? '';
    if (pendingItemId && !this.isAntennaShapeAllowedForNetwork(pendingItemId)) {
      console.warn('[Phase4][Placement] blocked: BS type not allowed for network', {
        pendingItemId,
        networkType: this.fieldSettingsState.networkType,
      });
      return;
    }
    const placedOn: 'ground' | 'building' = surfaceType === 'building' ? 'building' : 'ground';

    // ✅ 修正放置偏移：使用 surfacePick.pickedPoint 原始座標（未經偏移補償）
    // Store this click's intent so async template loading can still spawn.
    this.phase4SingleShot = {
      mode: capturedMode as any,
      itemId: this.phase4PendingItemId ?? null,
      point: this.clampPointToFloorBounds(surfacePick.pickedPoint.clone()),
      placedOn,
    };

    // Exit placement mode immediately (single-shot)
    this.placementMode = 'none';
    this.phase4PendingItemId = null;

      }

    // Spawn by the captured single-shot intent (NOT by placementMode, which is now 'none')
    const shot = this.phase4SingleShot;

    if (shot?.mode === 'antenna' && shot?.itemId === 'antenna_placeable') {
      if (!this.guardEditWrite('pointer:spawn antenna_placeable')) return;
      this.spawnBaseStationPlaceableMarkerAt(shot.point, shot.placedOn);
      this.phase4SingleShot = null;
      return;
    }

    if (shot?.mode === 'ris' && shot?.itemId === 'ris_placeable') {
      if (!this.guardEditWrite('pointer:spawn ris_placeable')) return;
      this.spawnRisPlaceableMarkerAt(shot.point, shot.placedOn);
      this.phase4SingleShot = null;
      return;
    }

    if (shot?.mode === 'antenna' && shot?.itemId === 'antenna_1') {
      if (!this.guardEditWrite('pointer:spawn antenna_1')) return;
      this.spawnStandardAntennaProceduralAt(shot.point, shot.placedOn);
      this.phase4SingleShot = null;
      return;
    }

    // Antenna (glb) - 包含標準天線與 RIS
    if (shot?.mode === 'antenna' && shot?.itemId !== 'das_antenna') {
      if (!this.guardEditWrite('pointer:spawn antenna')) return;
      this.ensureAntennaTemplateLoaded()
        .then(() => {
          if (this.stage !== 'edit') return;

          const s = this.phase4SingleShot;
          if (!s || s.mode !== 'antenna') return;

          this.spawnAntennaAt(s.point, s.placedOn);
          this.phase4SingleShot = null;
        })
        .catch((e) => console.error('[Phase4][Antenna] ensure template failed', e));
    }

    // DAS Antenna (glb) - ✅ 新增 DAS 天線生成邏輯
    if (shot?.mode === 'antenna' && shot?.itemId === 'das_antenna') {
      if (!this.guardEditWrite('pointer:spawn das_antenna')) return;
      this.ensureDasAntennaTemplateLoaded()
        .then(() => {
          if (this.stage !== 'edit') return;

          const s = this.phase4SingleShot;
          if (!s || s.mode !== 'antenna' || s.itemId !== 'das_antenna') return;

          this.spawnDasAntennaAt(s.point, s.placedOn);
          this.phase4SingleShot = null;
        })
        .catch((e) => console.error('[Phase4][DasAntenna] ensure template failed', e));
    }

    // Terminal (glb)
    if (shot?.mode === 'terminal') {
      if (!this.guardEditWrite('pointer:spawn terminal')) return;
      this.ensureTerminalTemplateLoaded()
        .then(() => {
          if (this.stage !== 'edit') return;

          const s = this.phase4SingleShot;
          if (!s || s.mode !== 'terminal') return;

          this.spawnTerminalAt(s.point, s.placedOn);
          this.phase4SingleShot = null;
        })
        .catch((e) => console.error('[Phase4][Terminal] ensure template failed', e));
    }

    // Obstacle (primitive - by itemId: box/sphere/cylinder)
    if (shot?.mode === 'obstacle') {
      if (!this.guardEditWrite('pointer:spawn obstacle')) return;
      this.spawnObstaclePrimitiveAt(shot.itemId ?? 'box', shot.point, shot.placedOn);
      this.phase4SingleShot = null;
    }

// Landscape (MVP: tree)
if (shot?.mode === 'landscape') {
  if (!this.guardEditWrite('pointer:spawn landscape')) return;

  this.spawnLandscapeAt(shot.itemId ?? 'tree', shot.point, shot.placedOn);

  // [Patch1][Landscape] Single-shot cleanup: prevent continuous placement
  this.phase4SingleShot = null;
  this.placementMode = 'none';
  this.phase4PendingItemId = null;

  return;
}

// RIS (Smart Reflective Surface Panel)
if (shot?.mode === 'ris') {
  if (!this.guardEditWrite('pointer:spawn ris')) return;
  this.spawnRISAt(shot.point, shot.placedOn);
  this.phase4SingleShot = null;
}

// Regions: observeZone / customZone (semi-transparent + x-ray + NOT obstacle)
if (shot?.mode === 'observeZone' || shot?.mode === 'customZone') {
  if (!this.guardEditWrite('pointer:spawn region')) return;
  this.spawnRegionBoxAt(shot.mode, shot.point, shot.placedOn);
  this.phase4SingleShot = null;
}

  });
  // -------------------- End Phase 4: Stage B Pointer Routing --------------------

  }

  // -------------------- Phase 2: Gizmo helpers (stable owner + ignore gizmo handles) --------------------

  /** return true if the picked mesh belongs to Gizmo utility layer (handles, planes, etc.) */
  private isPhase2GizmoHandleMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh || !this.gizmoManager) return false;
    // Gizmo meshes live in utilityLayerScene
    return mesh.getScene() === this.gizmoManager.utilityLayer.utilityLayerScene;
  }

  /**
   * Resolve "editable owner" for a picked mesh.
   * - Many GLBs (antenna/phone) have metadata on the root, while geometry is in child meshes.
   * - We climb up parents to find the first node with metadata.type in editable set.
   */
  private resolvePhase2EditableOwner(picked: AbstractMesh | null | undefined): AbstractMesh | null {
    if (!picked) return null;

    // If user clicks gizmo handles, ignore (do not treat as object pick)
    if (this.isPhase2GizmoHandleMesh(picked)) return null;

    // Include RIS / placeable markers — metadata.type for intelligent panel is 'ris', not 'intelligentPanel'.
    const editableTypes = new Set([
      'obstacle',
      'building',
      'antenna',
      'terminal',
      'landscape',
      'observeZone',
      'customZone',
      'ris',
      'intelligentPanel',
      'antenna_placeable',
      'ris_placeable',
    ]);
    const resolvedOwner = this.resolveSceneObjectOwner(picked as any);

    const t = (resolvedOwner as any)?.metadata?.type ?? null;
    if (t && editableTypes.has(t)) {
      return resolvedOwner instanceof AbstractMesh ? (resolvedOwner as AbstractMesh) : null;
    }

    return null;
  }


  private isPhase2EditableOwner(owner: AbstractMesh | null | undefined): boolean {
    if (!owner) return false;
    const t = (owner as any)?.metadata?.type ?? null;
    return (
      t === 'obstacle' ||
      t === 'building' ||
      t === 'antenna' ||
      t === 'terminal' ||
      t === 'landscape' ||
      t === 'observeZone' ||
      t === 'customZone' ||
      t === 'ris' ||
      t === 'intelligentPanel' ||
      t === 'antenna_placeable' ||
      t === 'ris_placeable'
    );
  }

  /** Attach gizmo at resolved scene owner root (same path as phase2). */
  private attachGizmoToOwner(owner: TransformNode | AbstractMesh): void {
    const root = this.resolveSceneObjectOwner(owner as any) ?? owner;
    this.phase2AttachGizmo(root as any);
  }

  private detachGizmo(): void {
    this.phase2AttachGizmo(null);
  }

  /**
   * OSM ExtrudePolygon 頂點在場景座標，mesh 原點不在建物中心；用隱形 anchor 當 gizmo 附著點。
   * 回傳的仍是 building mesh 本體（供 store 同步）；gizmo 附著在 anchor。
   */
  private getBuildingGizmoAnchorMesh(building: AbstractMesh): AbstractMesh {
    const parent: any = building.parent;
    if (parent?.metadata?.isGizmoAnchor && parent instanceof Mesh) {
      return parent as Mesh;
    }

    const meta: Record<string, any> = { ...((building as any).metadata ?? {}) };
    const existingUid = meta.__gizmoAnchorUid;
    if (existingUid != null && this.scene) {
      const existing = this.scene.getMeshByUniqueId(existingUid) as Mesh | null;
      if (existing && !(existing as any).isDisposed?.()) {
        return existing;
      }
    }

    building.computeWorldMatrix(true);
    const centerWorld = building.getBoundingInfo().boundingBox.centerWorld.clone();
    const absPos = building.absolutePosition.clone();
    const absScale = building.absoluteScaling.clone();
    const localRot = building.rotation.clone();

    const anchor = MeshBuilder.CreateBox(
      `building_gizmo_anchor_${building.uniqueId}`,
      { size: 0.01 },
      this.scene!
    );
    anchor.isVisible = false;
    anchor.isPickable = false;
    anchor.position.copyFrom(centerWorld);

    building.setParent(anchor);
    building.setAbsolutePosition(absPos);
    building.rotation.copyFrom(localRot);
    building.scaling.copyFrom(absScale);

    meta.__gizmoAnchorUid = anchor.uniqueId;
    building.metadata = meta;
    anchor.metadata = {
      type: 'building',
      isGizmoAnchor: true,
      __buildingMeshUid: building.uniqueId,
      fieldRowId: meta.fieldRowId,
      osmId: meta.osmId ?? meta.osm_id,
      ownerMeshUniqueId: building.uniqueId,
      isSceneObjectOwner: true,
    };

    
    return anchor;
  }

  private resolveGizmoAttachMesh(owner: AbstractMesh): AbstractMesh {
    const meta = (owner as any).metadata ?? {};
    const isBuilding =
      meta.type === 'building' ||
      meta.osmId != null ||
      meta.osm_id != null ||
      meta.isBuildingObstacle === true;
    if (isBuilding) {
      return this.getBuildingGizmoAnchorMesh(owner);
    }
    return owner;
  }

  private isPlaceableMarkerNode(node: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!node) return false;
    const meta = (node as any).metadata ?? {};
    const type = String(meta.type ?? '');
    const category = String(meta.category ?? '');
    return (
      type === 'antenna_placeable' ||
      type === 'ris_placeable' ||
      category === 'candidateBs' ||
      category === 'candidateRis'
    );
  }

  private phase2AttachGizmo(
    target: AbstractMesh | TransformNode | null
  ): void {
    if (!this.guardEditWrite('phase2AttachGizmo')) return;
    if (!this.gizmoManager) return;

    if (target && this.isPlaceableMarkerNode(target)) {
      this.gizmoManager.attachToMesh(null);
      this.gizmoManager.rotationGizmoEnabled = false;
      this.gizmoManager.scaleGizmoEnabled = false;
      this.transformControlMode = null;
      return;
    }

    if (!target) {
      this.detachMovePointerDragBehavior();
      this.transformControlMode = null;
      this.gizmoManager.attachToMesh(null);
      this.phase2EditingMesh = null;
      this.phase2EditingOwner = null;
      this.selectedOwner = null;
      this.selectedFieldCard = null;
      this.selectedContextRowId = null;
            return;
    }

    const resolvedOwner = this.resolveSceneObjectOwner(target as any) ?? target;
    const owner = resolvedOwner instanceof AbstractMesh ? resolvedOwner : null;
    if (!owner) {
      this.detachMovePointerDragBehavior();
      this.transformControlMode = null;
      this.gizmoManager.attachToMesh(null);
      this.phase2EditingMesh = null;
      this.phase2EditingOwner = null;
      this.selectedOwner = null;
      this.selectedFieldCard = null;
      this.selectedContextRowId = null;
            return;
    }

    // Ensure drag is fully detached before gizmo takes control
    this.detachMovePointerDragBehavior();

    // Position gizmo OFF — 平面/垂直移動用拖曳；Alt+左鍵垂直
    this.gizmoManager.positionGizmoEnabled = false;
    this.gizmoManager.rotationGizmoEnabled = true;
    this.gizmoManager.scaleGizmoEnabled = true;

    const gizmoAttachMesh = this.resolveGizmoAttachMesh(owner);
    this.gizmoAttachedAtMs = Date.now();
    this.gizmoManager.attachToMesh(gizmoAttachMesh);
    this.configureGizmoAxesForOwner(owner);

    const t = (owner as any)?.metadata?.type ?? null;
    
    // Re-bind rotation drag observers on the new gizmo instance created by rotationGizmoEnabled = true.
    // The instance from init-time bindFieldStoreSyncToGizmos() was disposed when rotationGizmoEnabled = false ran during init.
    const rotGizmoNew: any = this.gizmoManager.gizmos?.rotationGizmo;
    if (rotGizmoNew) {
      this.configureRotationGizmoForScaledMesh(rotGizmoNew, owner);
      if (this.rotationDragEndObserver && rotGizmoNew.onDragEndObservable) {
        rotGizmoNew.onDragEndObservable.remove(this.rotationDragEndObserver);
      }
      if (rotGizmoNew.onDragStartObservable) {
        rotGizmoNew.onDragStartObservable.add(() => {
          this.isGizmoDragging = true;
          this.detachActiveCameraControlForGizmo();
        });
      }
      if (rotGizmoNew.onDragEndObservable) {
        this.rotationDragEndObserver = rotGizmoNew.onDragEndObservable.add(() => {
          this.isGizmoDragging = false;
          this.attachActiveCameraControlAfterGizmo();
          this.syncSelectedSceneObjectToFieldStore('rotation');
        });
      }
    }

    // Re-bind scale drag observers (same reason: new instance after scaleGizmoEnabled toggle).
    // Also track isGizmoDragging to prevent orbit from firing during scale drag.
    const scaleGizmoNew: any = this.gizmoManager.gizmos?.scaleGizmo;
    if (scaleGizmoNew) {
      if (this.scaleDragObserver && scaleGizmoNew.onDragObservable) {
        scaleGizmoNew.onDragObservable.remove(this.scaleDragObserver);
      }
      if (this.scaleDragEndObserver && scaleGizmoNew.onDragEndObservable) {
        scaleGizmoNew.onDragEndObservable.remove(this.scaleDragEndObserver);
      }
      if (scaleGizmoNew.onDragStartObservable) {
        scaleGizmoNew.onDragStartObservable.add(() => {
          this.isGizmoDragging = true;
          this.detachActiveCameraControlForGizmo();
          this.beginGizmoScaleBottomPreservation(owner, gizmoAttachMesh);
        });
      }
      if (scaleGizmoNew.onDragObservable) {
        this.scaleDragObserver = scaleGizmoNew.onDragObservable.add(() => {
          if (this.isCylinderObstacleOwner(owner)) {
            owner.scaling.z = owner.scaling.x;
          }
          this.enforceUniformScaleOwner(owner);
          this.preserveGizmoScaleBottomY();
        });
      }
      if (scaleGizmoNew.onDragEndObservable) {
        this.scaleDragEndObserver = scaleGizmoNew.onDragEndObservable.add(() => {
          this.preserveGizmoScaleBottomY();
          this.endGizmoScaleBottomPreservation();
          this.isGizmoDragging = false;
          this.attachActiveCameraControlAfterGizmo();
          this.enforceCylinderUniformDiameter(owner);
          this.enforceUniformScaleOwner(owner);
          this.syncSelectedSceneObjectToFieldStore('scale');
        });
      }
      // Increase scale gizmo sensitivity for more responsive scaling
      const scaleSensitivity = 2;
      try {
        if (scaleGizmoNew.xGizmo) scaleGizmoNew.xGizmo.sensitivity = scaleSensitivity;
        if (scaleGizmoNew.yGizmo) scaleGizmoNew.yGizmo.sensitivity = scaleSensitivity;
        if (scaleGizmoNew.zGizmo) scaleGizmoNew.zGizmo.sensitivity = scaleSensitivity;
        if (scaleGizmoNew.uniformScaleGizmo) scaleGizmoNew.uniformScaleGizmo.sensitivity = scaleSensitivity;
      } catch { /* sensitivity property may not exist in all Babylon versions */ }
    }

    this.phase2EditingOwner = owner;
    this.phase2EditingMesh = owner;
    this.selectedOwner = owner;
    // NOTE: intentionally no attachMovePointerDragBehavior here — gizmo mode is exclusive

    
    
  
  
  }

  /**
   * Babylon RotationGizmo defaults to matching attached-mesh rotation via matrix decompose.
   * That path aborts when scaling is non-uniform (typical after per-axis ScaleGizmo drags).
   */
  private configureRotationGizmoForScaledMesh(
    rotGizmo: any,
    _owner: AbstractMesh
  ): void {
    if (!rotGizmo) return;
    rotGizmo.updateGizmoRotationToMatchAttachedMesh = false;
  }

  private detachActiveCameraControlForGizmo(): void {
    const camera = this.scene?.activeCamera as any;
    if (camera && typeof camera.detachControl === 'function') {
      camera.detachControl();
    }
  }

  private attachActiveCameraControlAfterGizmo(): void {
    const camera = this.scene?.activeCamera as any;
    const canvas = this.renderCanvas?.nativeElement;
    if (camera && canvas && typeof camera.attachControl === 'function') {
      camera.attachControl(canvas, true);
    }
  }


  // -------------------- End Phase 2 --------------------

  // -------------------- PointerDragBehavior helpers (XZ mesh-body drag) --------------------

  /**
   * Remove PointerDragBehavior from a duplicated root and all descendant meshes.
   * Babylon's clone() deep-copies behaviors; those instances are not the component's
   * `movePointerDragBehavior` and can drag the wrong transform or interfere with the original.
   */
  private stripClonedPointerDragBehaviors(root: TransformNode | AbstractMesh | null | undefined): void {
    if (!root) return;

    const nodes: Array<TransformNode | AbstractMesh> = [root];
    // false → return ALL descendants recursively, so deeply nested behaviors are stripped too.
    const childTransformNodes = root.getChildTransformNodes?.(false) ?? [];
    const childMeshes = root.getChildMeshes?.(false) ?? [];

    for (const node of childTransformNodes) {
      if (!nodes.includes(node)) {
        nodes.push(node);
      }
    }
    for (const mesh of childMeshes) {
      if (!nodes.includes(mesh)) {
        nodes.push(mesh);
      }
    }

    for (const node of nodes) {
      const behaviors = [...(node.behaviors ?? [])];
      for (const behavior of behaviors) {
        if (behavior instanceof PointerDragBehavior) {
          try {
            node.removeBehavior(behavior);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  private detachMovePointerDragBehavior(): void {
    if (this.movePointerDragBehavior) {
      try {
        // Use tracked owner instead of private Babylon _attachedNode for reliability
        const host = this.movePointerDragOwner;
        if (host && typeof host.removeBehavior === 'function') {
          host.removeBehavior(this.movePointerDragBehavior);
        }
      } catch { /* ignore disposal errors */ }
            this.movePointerDragBehavior = null;
      this.movePointerDragOwner = null;
      this.isObjectDragging = false;
    }
  }

  private attachMovePointerDragBehavior(owner: AbstractMesh, verticalMode = false): void {
    this.detachMovePointerDragBehavior();

    // verticalMode (Alt held): drag along Y axis only; default: drag on XZ ground plane
    const drag = verticalMode
      ? new PointerDragBehavior({ dragAxis: new Vector3(0, 1, 0) })
      : new PointerDragBehavior({ dragPlaneNormal: new Vector3(0, 1, 0) });
    drag.detachCameraControls = true;
    drag.dragDeltaRatio = 1;
    // Owners may have a non-trivial local rotation (e.g. terminals/antennas with
    // DEFAULT_*_ROT). Without this, Babylon rotates the drag plane/axis by the
    // owner orientation and the drag direction becomes off-plane.
    drag.useObjectOrientationForDragging = false;

    // 硬牆：在套用 absolutePosition 前夾住目標，游標出界時物件停在邊緣（不會先超出再彈回）
    drag.validateDrag = (targetAbsolute: Vector3) => {
      if (!verticalMode) {
        this.clampAbsolutePositionToFloorBounds(owner, targetAbsolute);
      }
      return true;
    };

    drag.onDragStartObservable.add(() => { this.isObjectDragging = true; });
    drag.onDragObservable.add(() => {
      if (!verticalMode) {
        this.clampOwnerPositionToFloorBounds(owner);
      }
    });
    drag.onDragEndObservable.add(() => {
      if (!verticalMode) {
        this.clampOwnerPositionToFloorBounds(owner);
      }
      this.isObjectDragging = false;
      // Sync the EXACT node that was dragged, not whatever the global selection
      // helpers think is "active". Otherwise dragging a clone could write to the
      // original's row (or vice versa) when both share state.
      this.syncDraggedOwnerToFieldStore(owner, 'position');
    });

    owner.addBehavior(drag);
    this.movePointerDragBehavior = drag;
    this.movePointerDragOwner = owner;
      }

  // -------------------- Transform control mode (mutual exclusion) --------------------

  /** Single-click: select + XZ drag only. No gizmo. */
  private enterDragMode(owner: AbstractMesh, verticalMode = false): void {
    if (this.transformControlMode === 'gizmo') {
            return;
    }
    const vertical = verticalMode || this.altHeld;
        this.transformControlMode = 'drag';
    this.detachMovePointerDragBehavior();
    if (this.gizmoManager) {
      this.gizmoManager.attachToMesh(null);
    }
    this.phase2EditingOwner = owner;
    this.phase2EditingMesh = owner;
    this.selectedOwner = owner;
    this.attachMovePointerDragBehavior(owner, vertical);
      }

  /** Right-click menu: open gizmo (rotate+scale only), detach drag. Delegates to phase2AttachGizmo for gizmo policy. */
  private enterGizmoMode(owner: AbstractMesh): void {
    if (this.isPlaceableMarkerNode(owner)) return;
        this.transformControlMode = 'gizmo';
    this.detachMovePointerDragBehavior();
    this.phase2AttachGizmo(owner);
      }

  // -------------------- End Transform control mode --------------------

  // -------------------- End PointerDragBehavior helpers --------------------

  // -------------------- Phase 2.2: exit editing --------------------
  private phase2ExitEditing(): void {
    if (!this.guardEditWrite('phase2ExitEditing')) return;
    const exitingOwnerUid = this.phase2EditingOwner?.uniqueId ?? null;

    this.phase2EditingOwner = null;
    this.phase2SelectedOwner = null;
    this.selectedOwner = null;
    this.phase2AttachGizmo(null);

    // Keep selectedOwner/selectedMesh consistent with phase2 exit
    if (exitingOwnerUid != null && this.selectedMesh) {
      const selOwner = this.resolveSceneObjectOwner(this.selectedMesh as any);
      if (selOwner?.uniqueId === exitingOwnerUid) {
        this.selectedMesh = null;
      }
    }

    this.phase2LastClickAt = 0;
    this.phase2LastClickPickId = null;

      }
  // -------------------- End Phase 2.2 --------------------

// -------------------- Phase 4: Antenna spawn helpers --------------------
private async ensureAntennaTemplateLoaded(): Promise<void> {
  if (!this.guardEditWrite('ensureAntennaTemplateLoaded')) return;
  if (this.antennaTemplateRoot) return;
  if (this.isLoadingAntennaTemplate) return;

  this.isLoadingAntennaTemplate = true;

  try {
    // 注意：assets 路徑要與你專案一致。這裡依你需求使用 src/assets/models/antenna.glb
    const result = await SceneLoader.ImportMeshAsync(
      '',
      'assets/models/',
      'antenna.glb',
      this.scene
    );

    // 把載入的 meshes 收到一個 root，方便之後 clone
    const root = new TransformNode('antenna_template_root', this.scene);
    for (const mesh of result.meshes) {
      // 避免把 scene 本身 root mesh 也掛進來（通常 meshes[0] 可能是 __root__）
      if (!mesh) continue;
      if (mesh === this.scene.meshes[0]) continue;

      // 將模板藏起來，不要干擾使用者視覺與 pick
      mesh.setEnabled(false);
      mesh.isPickable = false;
      mesh.parent = root;
    }

    this.antennaTemplateRoot = root;

      } catch (e) {
    console.error('[Phase4][Antenna] template load failed', e);
    this.antennaTemplateRoot = null;
  } finally {
    this.isLoadingAntennaTemplate = false;
  }
}

  // ================== DAS Antenna Template Loader ==================
  private async ensureDasAntennaTemplateLoaded(): Promise<void> {
    if (!this.guardEditWrite('ensureDasAntennaTemplateLoaded')) return;
    if (this.dasAntennaAssetContainer) return;
    if (this.isLoadingDasAntennaTemplate) return;

    this.isLoadingDasAntennaTemplate = true;

    try {
      // WiFi 基站模型：assets/models/antenna/basestation.glb
      // 使用 AssetContainer，放置時 instantiate + cloneMaterials，避免 TransformNode.clone 遺失貼圖變白
      this.dasAntennaAssetContainer = await SceneLoader.LoadAssetContainerAsync(
        'assets/models/antenna/',
        'basestation.glb',
        this.scene
      );
    } catch (e) {
      console.error('[Phase4][DasAntenna] 模板載入失敗', e);
      this.dasAntennaAssetContainer = null;
    } finally {
      this.isLoadingDasAntennaTemplate = false;
    }
  }

  private spawnAntennaAt(point: any, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnAntennaAt')) return;
    if (!this.antennaTemplateRoot) {
      console.warn('[Phase4][Antenna] spawn aborted: template not loaded');
      return;
    }

    const instanceRoot = this.antennaTemplateRoot.clone('antenna_instance_root');
    if (!instanceRoot) {
      console.warn('[Phase4][Antenna] clone failed');
      return;
    }

    instanceRoot.setEnabled(true);

    const owner = MeshBuilder.CreateBox('antenna_owner', { size: 0.01 }, this.scene);
    owner.isVisible = false;
    owner.isPickable = false;
    owner.position = point.clone ? point.clone() : point;
    const getAntennaChildRotations = () =>
      ((instanceRoot as any)?.getChildMeshes?.() ?? []).map((m: any) => ({
        name: m?.name ?? null,
        uid: m?.uniqueId ?? null,
        rotation: m?.rotation
          ? { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z }
          : null,
      }));
        owner.rotation = this.DEFAULT_ANTENNA_ROT.clone();
    
    (instanceRoot as any).parent = owner;
    instanceRoot.position = Vector3.Zero();

    const childMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes() : [];
    for (const m of childMeshes) {
      m.setEnabled(true);
      m.isPickable = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'antenna',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }
    this.attachMeshesToOwner(instanceRoot as any, childMeshes);
    this.reparentLooseChildrenToOwner(owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    this.attachMeshesToOwner(instanceRoot as any, childMeshes);
    this.reparentLooseChildrenToOwner(owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    this.attachMeshesToOwner(instanceRoot as any, childMeshes);
    this.reparentLooseChildrenToOwner(owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });

    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      type: 'antenna',
      itemId: 'antenna',
      placedOn,
    };

    this.registerAntennaLabelForOwner(owner);

    let minY = Infinity;
    let maxY = -Infinity;

    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }

    const height = Math.max(0.001, maxY - minY);
    const s = this.DEFAULT_ANTENNA_HEIGHT_M / height;
    owner.scaling = new Vector3(s, s, s);

    minY = Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
    }
    owner.position.y += ((point.y ?? owner.position.y) - minY);
    this.clampOwnerPositionToFloorBounds(owner);

    // ===== Store Integration =====
        
    const scenePos = {
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
    };

    
    const mathPos = this.toMathPositionFromSceneXYZ(scenePos.x, scenePos.y, scenePos.z);
    const floorBB = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMin = floorBB?.minimumWorld ?? null;

    // BS store always uses floor-local coords (row.x/row.y = world - floorMin).
    // Keep mathPos as fallback for legacy format.
    const bsRowX = floorMin ? owner.position.x - floorMin.x : mathPos.x;
    const bsRowY = floorMin ? owner.position.z - floorMin.z : mathPos.y;
    const bsRowZ = owner.position.y;
    const antennaForBs = this.getClonedDefaultAntennaForPlacement(false);
    const antennaFlat = this.buildExistingBsAntennaFlatFields(antennaForBs);
    const defaults = getExistingBsFieldDefaults(
      antennaForBs,
      this.fieldSettingsState.band
    );
    const existingBsRow = this.fieldDomainStore.addExistingBs({
      x: bsRowX,
      y: bsRowY,
      z: bsRowZ,
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
      antenna: antennaForBs,
      ...defaults,
      ...antennaFlat,
      antennaName: antennaFlat.antennaName || 'antenna',
      objectName: 'antenna',
    });

    
    
    // [Step2A][ExistingBsRegistry] Register scene object for row tracking
    this.attachFieldRowMetadata(owner, existingBsRow.id);
    if (childMeshes.length > 0) {
      for (const m of childMeshes) {
        this.attachFieldRowMetadata(m, existingBsRow.id);
      }
    }
        this.registerSceneObjectForFieldRow(
      existingBsRow.id,
      'existingBs',
      owner,
      childMeshes[0] ?? null,
      'antenna',
      'antenna'
    );
    this.finalizeOwnerHierarchy(
      owner,
      existingBsRow.id,
      'existingBs',
      'antenna',
      'spawnAntennaAt'
    );
    this.debugOwnerTransform(owner, 'spawnAntennaAt:final');

        this.debugFieldStore('ExistingBs-Antenna');
  }

  /**
   * @param keepPointHeight true：point.y 已是機體高度（歷史還原）；
   *   false：point 是點到的地面／屋頂，機體放在桿頂。
   */
  private spawnStandardAntennaProceduralAt(
    point: Vector3,
    placedOn: 'ground' | 'building',
    keepPointHeight = false
  ): void {
    if (!this.guardEditWrite('spawnStandardAntennaProceduralAt')) return;
    if (!this.scene) return;

    const owner = MeshBuilder.CreateBox('antenna_std_owner', { width: 0.25, height: 0.25, depth: 0.25 }, this.scene);
    owner.isVisible = false;
    owner.isPickable = true;
    owner.position.copyFrom(point);
    const yaw = this.DEFAULT_ANTENNA_ROT?.y ?? 0;
    const getStdAntennaChildRotations = () =>
      ((owner as any)?.getChildMeshes?.() ?? []).map((m: any) => ({
        name: m?.name ?? null,
        uid: m?.uniqueId ?? null,
        rotation: m?.rotation
          ? { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z }
          : null,
      }));
        owner.rotation = new Vector3(0, yaw, 0);
    
    owner.metadata = owner.metadata ?? {};
    owner.metadata.type = 'antenna';
    owner.metadata.itemId = 'antenna_1';
    this.registerAntennaLabelForOwner(owner);

    const root = new TransformNode('antenna_std_root', this.scene);
    root.parent = owner;

    this.buildOutdoorStandardAntennaModel(root, owner.uniqueId);
    const meshes = root.getChildMeshes(false);
    const poleMeshes = meshes.filter((m) => (m as any)?.metadata?.role === 'pole');
    const topMeshes = meshes.filter((m) => (m as any)?.metadata?.role !== 'pole');
    
    let poleTopY = -Infinity;
    for (const m of poleMeshes) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      poleTopY = Math.max(poleTopY, b.maximumWorld.y);
    }

    let topMinY = Infinity;
    for (const m of topMeshes) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      topMinY = Math.min(topMinY, b.minimumWorld.y);
    }

    if (Number.isFinite(poleTopY) && Number.isFinite(topMinY)) {
      const deltaY = poleTopY - topMinY;
      const topNode = root
        .getChildTransformNodes(false)
        .find((n) => n.name === 'antenna_std_top');
      if (topNode) {
        topNode.position.y += deltaY;
      } else {
        // Fallback: shift all non-pole meshes if top transform cannot be found.
        for (const m of topMeshes) {
          m.position.y += deltaY;
        }
      }
      let alignedTopMinY = Infinity;
      for (const m of topMeshes) {
        m.computeWorldMatrix(true);
        const b = m.getBoundingInfo().boundingBox;
        alignedTopMinY = Math.min(alignedTopMinY, b.minimumWorld.y);
      }
          } else {
      console.warn('[ALIGN] invalid bounds', {
        poleTopY,
        topMinY,
        poleCount: poleMeshes.length,
        topCount: topMeshes.length,
      });
    }

        owner.rotation.x = 0;
    owner.rotation.z = 0;
    
    const childMeshes = root.getChildMeshes ? root.getChildMeshes() : [];
    for (const m of childMeshes) {
      m.isPickable = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'antenna_1',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }
    this.attachMeshesToOwner(root, childMeshes);
    this.reparentLooseChildrenToOwner(owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });

    // Re-align after hierarchy normalization, because parent changes may alter local transforms.
    const poleMeshesAfter = childMeshes.filter((m) => (m as any)?.metadata?.role === 'pole');
    const topMeshesAfter = childMeshes.filter((m) => (m as any)?.metadata?.role !== 'pole');
    let poleTopYAfter = -Infinity;
    for (const m of poleMeshesAfter) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      poleTopYAfter = Math.max(poleTopYAfter, b.maximumWorld.y);
    }
    let topMinYAfterHierarchy = Infinity;
    for (const m of topMeshesAfter) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      topMinYAfterHierarchy = Math.min(topMinYAfterHierarchy, b.minimumWorld.y);
    }
    if (Number.isFinite(poleTopYAfter) && Number.isFinite(topMinYAfterHierarchy)) {
      const deltaYAfterHierarchy = poleTopYAfter - topMinYAfterHierarchy;
      if (Math.abs(deltaYAfterHierarchy) > 1e-6) {
        for (const m of topMeshesAfter) {
          m.position.y += deltaYAfterHierarchy;
        }
      }
          }

    let poleBottomY = Infinity;
    let bodyBottomY = Infinity;
    let bodyTopY = -Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      const role = (cm as any)?.metadata?.role;
      poleBottomY = Math.min(poleBottomY, bb.minimumWorld.y);
      if (role === 'pole') continue;
      bodyBottomY = Math.min(bodyBottomY, bb.minimumWorld.y);
      if (role !== 'rod') bodyTopY = Math.max(bodyTopY, bb.maximumWorld.y);
    }

    // 原點移到灰色機體底部：row.z 即機體高度，設 0 時機體貼地、桿子沉到地面下。
    let poleLength = 0;
    let scale = 1;
    if (Number.isFinite(poleBottomY) && Number.isFinite(bodyBottomY) && Number.isFinite(bodyTopY)) {
      const originShift = owner.position.y - bodyBottomY;
      for (const child of owner.getChildren()) {
        if (child instanceof TransformNode) child.position.y += originShift;
      }
      poleLength = bodyBottomY - poleBottomY;
      const bodyHeight = bodyTopY - poleBottomY;
      if (bodyHeight > 1e-6) scale = this.STANDARD_ANTENNA_TARGET_HEIGHT_M / bodyHeight;
    }
    owner.scaling = new Vector3(scale, scale, scale);
    owner.metadata.visualBaseScale = scale;
    owner.position.y = (point.y ?? 0) + (keepPointHeight ? 0 : poleLength * scale);
    this.clampOwnerPositionToFloorBounds(owner);

    // ===== Store Integration =====
    
    const scenePos = {
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
    };

    
    const mathPos = this.toMathPositionFromSceneXYZ(
      scenePos.x,
      scenePos.y,
      scenePos.z
    );

    
    const floorBB = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMin = floorBB?.minimumWorld ?? null;

    // BS store always uses floor-local coords (row.x/row.y = world - floorMin).
    // Keep mathPos as fallback for legacy format.
    const bsRowX = floorMin ? owner.position.x - floorMin.x : mathPos.x;
    const bsRowY = floorMin ? owner.position.z - floorMin.z : mathPos.y;
    const bsRowZ = owner.position.y;

    const antennaForBs = this.getClonedDefaultAntennaForPlacement(false);
    const antennaFlat = this.buildExistingBsAntennaFlatFields(antennaForBs);
    const defaults = getExistingBsFieldDefaults(
      antennaForBs,
      this.fieldSettingsState.band
    );

    const existingBsRow = this.fieldDomainStore.addExistingBs({
      x: bsRowX,
      y: bsRowY,
      z: bsRowZ,
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
      antenna: antennaForBs,
      ...defaults,
      ...antennaFlat,
      antennaName: antennaFlat.antennaName || 'antenna',
      objectName: 'antenna',
    });

    

        
    // [Step2A][ExistingBsRegistry] Attach metadata and register
    this.attachFieldRowMetadata(owner, existingBsRow.id);
    if (childMeshes.length > 0) {
      for (const m of childMeshes) {
        this.attachFieldRowMetadata(m, existingBsRow.id);
      }
    }
        this.registerSceneObjectForFieldRow(
      existingBsRow.id,
      'existingBs',
      owner,
      root,
      'antenna',
      'antenna_1'
    );
    this.finalizeOwnerHierarchy(
      owner,
      existingBsRow.id,
      'existingBs',
      'antenna',
      'spawnStandardAntennaProceduralAt'
    );
    this.debugOwnerTransform(owner, 'spawnStandardAntennaProceduralAt:final');

        this.debugFieldStore('ExistingBs-StandardAntenna');

      }

  private spawnBaseStationPlaceableMarkerAt(point: Vector3, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnBaseStationPlaceableMarkerAt')) return;
    this.spawnPlaceablePinMarkerAt('antenna_placeable', new Color3(1, 0, 0), point, placedOn);
  }

  private spawnRisPlaceableMarkerAt(point: Vector3, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnRisPlaceableMarkerAt')) return;
    // Blue
    this.spawnPlaceablePinMarkerAt('ris_placeable', new Color3(0.12, 0.53, 0.95), point, placedOn);
  }

  /** 讓 owner 原點落在模型底部：row.z 即模型底部高度，放大時往上長、不會陷進地面。 */
  private moveOwnerOriginToModelBottom(owner: TransformNode, meshes: AbstractMesh[]): void {
    owner.computeWorldMatrix(true);
    let minY = Infinity;
    for (const mesh of meshes) {
      if (mesh === owner) continue;
      mesh.computeWorldMatrix(true);
      minY = Math.min(minY, mesh.getBoundingInfo().boundingBox.minimumWorld.y);
    }
    if (!Number.isFinite(minY)) return;
    const delta = owner.getAbsolutePosition().y - minY;
    if (Math.abs(delta) < 1e-6) return;
    for (const child of owner.getChildren()) {
      if (!(child instanceof TransformNode)) continue;
      child.computeWorldMatrix(true);
      child.setAbsolutePosition(child.getAbsolutePosition().add(new Vector3(0, delta, 0)));
    }
  }

  private applyModelVisibilityScale(): void {
    const scene = this.scene;
    const camera = scene?.activeCamera;
    if (!scene || !camera || !this.engine) return;
    const fov = Number((camera as any).fov) || 0.8;
    const screenH = Math.max(1, this.engine.getRenderHeight());
    const tanHalf = Math.tan(fov / 2);
    const camPos = camera.globalPosition;

    for (const entry of this.sceneObjectRegistry.values()) {
      if (!this.MODEL_VISIBLE_CATEGORIES.has(entry.category)) continue;
      const owner = entry.ownerNode as TransformNode;
      if (!owner || owner.isDisposed()) continue;
      const meta = (owner.metadata ??= {});
      if (entry.category === 'candidateBs' || entry.category === 'candidateRis') {
        const legacyBase = Number(meta.visualBaseScale);
        const previousScale = 0.65;
        const previousPatched = previousScale * (1.27 / 2.8);
        const largeGeomScale = this.PLACEABLE_MARKER_VISUAL_SCALE * (1.27 / 2.8);
        if (Math.abs(legacyBase - previousScale) < 0.04) {
          meta.visualBaseScale = this.PLACEABLE_MARKER_VISUAL_SCALE;
        } else if (
          Math.abs(legacyBase - previousPatched) < 0.04 ||
          legacyBase > this.PLACEABLE_MARKER_VISUAL_SCALE + 0.05
        ) {
          meta.visualBaseScale = largeGeomScale;
        }
      }
      const base = Number(meta.visualBaseScale);
      if (!Number.isFinite(base) || base <= 0) continue;

      const dist = Math.max(0.01, Vector3.Distance(camPos, owner.getAbsolutePosition()));
      const refPx = (this.MODEL_VISIBLE_REF_M * screenH) / (2 * dist * tanHalf);
      const factor = Math.min(
        this.MODEL_VISIBLE_MAX_FACTOR,
        Math.max(1, this.MODEL_VISIBLE_MIN_PX / refPx)
      );
      const target = base * factor;
      if (Math.abs(owner.scaling.x - target) > target * 1e-3) {
        owner.scaling.setAll(target);
      }
    }
  }

  private buildOutdoorStandardAntennaModel(parent: TransformNode, ownerUniqueId: number): void {
    if (!this.guardEditWrite('buildOutdoorStandardAntennaModel')) return;
    if (!this.scene) return;
    buildOutdoorStandardAntennaMesh(this.scene, parent, ownerUniqueId);
  }

  /** 從實際 3D 模型擷取工具列縮圖（與放置到場景的模型一致） */
  private async loadAntennaToolbarIcons(): Promise<void> {
    const [fiveGIcon, wifiIcon] = await Promise.all([
      this.modelToolIconService.get5gOutdoorAntennaThumbnail(),
      this.modelToolIconService.getGlbThumbnail('assets/models/antenna/', 'basestation.glb', {
        rotation: this.DEFAULT_ANTENNA_ROT,
      }),
    ]);

    if (fiveGIcon) {
      this.setAntennaShapeIcon('antenna_1', fiveGIcon);
    }
    if (wifiIcon) {
      this.setAntennaShapeIcon('das_antenna', wifiIcon);
    }
    this.cdr.detectChanges();
  }

  private setAntennaShapeIcon(shapeId: string, iconUrl: string): void {
    const shape = this.antennaShapes.find((s) => s.id === shapeId);
    if (shape) {
      shape.icon = iconUrl;
    }
  }
  // -------------------- End Phase 4: Antenna spawn helpers --------------------

  // ================== WiFi 基站（basestation.glb）Spawn Helper ==================
  private spawnDasAntennaAt(point: any, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnDasAntennaAt')) return;
    if (!this.dasAntennaAssetContainer || !this.scene) {
      console.warn('[Phase4][WiFiBs] 生成中止：模板未載入');
      return;
    }

    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
    const entries = this.dasAntennaAssetContainer.instantiateModelsToScene(
      (name) => `${name}_das_${stamp}`,
      true
    );

    const instanceRoot = new TransformNode(`das_antenna_instance_root_${stamp}`, this.scene);
    for (const node of entries.rootNodes ?? []) {
      if (!node) continue;
      node.parent = instanceRoot;
      node.setEnabled(true);
    }

    const owner = MeshBuilder.CreateBox('das_antenna_owner', { size: 0.01 }, this.scene);
    owner.isVisible = false;
    owner.isPickable = true;
    owner.position = point.clone ? point.clone() : point;
    // AssetContainer 實例會保留 glTF __root__ 的座標系轉換；
    // 再套 DEFAULT_ANTENNA_ROT（-90°）會變成橫躺，故這裡維持 identity。
    owner.rotation = Vector3.Zero();

    instanceRoot.parent = owner;
    instanceRoot.position = Vector3.Zero();
    instanceRoot.rotation = Vector3.Zero();
    instanceRoot.scaling = Vector3.One();

    const childMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes(false) : [];
    for (const m of childMeshes) {
      m.setEnabled(true);
      m.isPickable = true;
      m.isVisible = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'das_antenna',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }

    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      type: 'antenna',
      itemId: 'das_antenna',
      placedOn,
    };

    this.registerAntennaLabelForOwner(owner, 'WiFi AP');

    let minY = Infinity;
    let maxY = -Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }

    const height = Math.max(0.001, maxY - minY);
    const s = this.WIFI_AP_HEIGHT_M / height;
    owner.scaling = new Vector3(s, s, s);
    (owner as any).metadata.visualBaseScale = s;

    this.moveOwnerOriginToModelBottom(owner, childMeshes);
    owner.position.y = point.y ?? owner.position.y;
    this.clampOwnerPositionToFloorBounds(owner);

    const scenePos = {
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
    };
    const mathPos = this.toMathPositionFromSceneXYZ(scenePos.x, scenePos.y, scenePos.z);
    const floorBB = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
    const floorMin = floorBB?.minimumWorld ?? null;
    const bsRowX = floorMin ? owner.position.x - floorMin.x : mathPos.x;
    const bsRowY = floorMin ? owner.position.z - floorMin.z : mathPos.y;
    const bsRowZ = owner.position.y;

    const antennaForBs = this.getClonedDefaultAntennaForPlacement(true);
    const antennaFlat = this.buildExistingBsAntennaFlatFields(antennaForBs);
    const defaults = getWifiExistingBsFieldDefaults(
      antennaForBs,
      this.fieldSettingsState.wifiBand
    );
    const existingBsRow = this.fieldDomainStore.addExistingBs({
      x: bsRowX,
      y: bsRowY,
      z: bsRowZ,
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
      antenna: antennaForBs,
      ...defaults,
      ...antennaFlat,
      antennaName: antennaFlat.antennaName || 'WiFi AP',
      objectName: 'das_antenna',
    });

    this.attachFieldRowMetadata(owner, existingBsRow.id);
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, existingBsRow.id);
    }
    this.registerSceneObjectForFieldRow(
      existingBsRow.id,
      'existingBs',
      owner,
      childMeshes[0] ?? null,
      'antenna',
      'das_antenna'
    );
    this.finalizeOwnerHierarchy(
      owner,
      existingBsRow.id,
      'existingBs',
      'antenna',
      'spawnDasAntennaAt'
    );
    this.debugOwnerTransform(owner, 'spawnDasAntennaAt:final');
    this.debugFieldStore('ExistingBs-WiFi');
  }
  // ================== End WiFi 基站 Spawn ==================

  // -------------------- Phase 4: Terminal(Phone) spawn helpers --------------------
  private async ensureTerminalTemplateLoaded(): Promise<void> {
    if (!this.guardEditWrite('ensureTerminalTemplateLoaded')) return;
    if (this.terminalTemplateRoot) return;
    if (this.isLoadingTerminalTemplate) return;

    this.isLoadingTerminalTemplate = true;

    try {
      const result = await SceneLoader.ImportMeshAsync(
        '',
        'assets/models/',
        'phone.glb',
        this.scene
      );

      const root = new TransformNode('terminal_template_root', this.scene);
      for (const mesh of result.meshes) {
        if (!mesh) continue;
        if (mesh === this.scene.meshes[0]) continue;

        mesh.setEnabled(false);
        mesh.isPickable = false;
        mesh.parent = root;
      }

      this.terminalTemplateRoot = root;

          } catch (e) {
      console.error('[Phase4][Terminal] template load failed', e);
      this.terminalTemplateRoot = null;
    } finally {
      this.isLoadingTerminalTemplate = false;
    }
  }

  /**
   * Load jungle_tree.glb once and keep a disabled template root for cloning.
   * Path: assets/models/jungle_tree.glb
   */
  private ensureMapleTreeTemplateLoaded(): Promise<void> {
    if (!this.guardEditWrite('ensureMapleTreeTemplateLoaded')) return Promise.resolve();
    // Already loaded
    if (this.mapleTreeTemplateRoot) return Promise.resolve();

    // Loading in progress
    if (this.mapleTreeTemplatePromise) return this.mapleTreeTemplatePromise;

    this.mapleTreeTemplatePromise = SceneLoader.ImportMeshAsync(
      '',
      'assets/models/',
      'jungle_tree.glb',
      this.scene
    )
      .then((res) => {
        const root = new TransformNode('maple_tree_template_root', this.scene);

        // Attach all loaded meshes under root and disable them (template)
        for (const m of res.meshes) {
          // ImportMeshAsync 常會回傳一個 __root__ 的 TransformNode 或 mesh，統一掛到 root 下
          (m as any).parent = root;

          // Template should not be pickable / visible in scene
          if ((m as any).isEnabled) (m as any).setEnabled(false);
          if ((m as any).isPickable !== undefined) (m as any).isPickable = false;
        }

        // Keep root disabled as template
        root.setEnabled(false);

        this.mapleTreeTemplateRoot = root;

              })
      .finally(() => {
        // allow retries only if failed and root still null
        if (!this.mapleTreeTemplateRoot) {
          this.mapleTreeTemplatePromise = null;
        }
      });

    return this.mapleTreeTemplatePromise;
  }

  private spawnTerminalAt(point: any, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnTerminalAt')) return;
    if (!this.terminalTemplateRoot) {
      console.warn('[Phase4][Terminal] spawn aborted: template not loaded');
      return;
    }

    const instanceRoot = this.terminalTemplateRoot.clone('terminal_instance_root');
    if (!instanceRoot) {
      console.warn('[Phase4][Terminal] clone failed');
      return;
    }

    instanceRoot.setEnabled(true);
    // Phase 2.1.1: create an invisible owner proxy mesh so gizmo moves the whole GLB together
    const owner = MeshBuilder.CreateBox('terminal_owner', { size: 0.01 }, this.scene);
    owner.isVisible = false;
    owner.isPickable = false; // user picks child meshes; we resolve back to owner via metadata.ownerMeshUniqueId
    owner.position = point.clone ? point.clone() : point;
    owner.rotation = this.DEFAULT_TERMINAL_ROT.clone();

    // Parent the GLB instance under owner; reset local position
    (instanceRoot as any).parent = owner;
    instanceRoot.position = Vector3.Zero();

    const childMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes() : [];
    for (const m of childMeshes) {
      m.setEnabled(true);
      m.isPickable = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'terminal',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }

    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      type: 'terminal',
      placedOn,
    };

    // Phase 5 (hardcode first): default scale by target height + ground alignment
    const meshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes() : [];
    let minY = Infinity;
    let maxY = -Infinity;

    for (const cm of meshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }

    const height = Math.max(0.001, maxY - minY);
    const s = this.DEFAULT_TERMINAL_HEIGHT_M / height;
    owner.scaling = new Vector3(s, s, s);
    (owner as any).metadata.visualBaseScale = s;

    this.moveOwnerOriginToModelBottom(owner, meshes);
    owner.position.y = point.y ?? owner.position.y;
    this.clampOwnerPositionToFloorBounds(owner);

    // ===== Store Integration =====
    const scenePos = {
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
    };
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
    const ueRow = this.fieldDomainStore.addUe({
      x: local.x,
      y: local.y,
      z: scenePos.y,
      type: 'terminal',
      objectName: 'phone',
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
    });
    
            // [Step2A][UeRegistry] Attach metadata and register
    this.attachFieldRowMetadata(owner, ueRow.id);
    const ueChildMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes(false) : [];
    for (const m of ueChildMeshes) {
      this.attachFieldRowMetadata(m, ueRow.id);
    }
        this.registerSceneObjectForFieldRow(
      ueRow.id,
      'ue',
      owner,
      ueChildMeshes[0] ?? null,
      'terminal',
      'terminal'
    );
    this.finalizeOwnerHierarchy(
      owner,
      ueRow.id,
      'ue',
      'terminal',
      'spawnTerminalAt'
    );
    this.debugFieldStore('UE-Terminal');

      }
  // -------------------- End Phase 4: Terminal(Phone) spawn helpers --------------------

  /* ================== Field Domain Store Helpers ================== */

  private toFieldXY(position: Vector3 | { x: number; y: number; z?: number }) {
    return {
      x: Number(position?.x ?? 0),
      y: Number((position as any)?.z ?? 0),
    };
  }

  private toFieldZ(position: Vector3 | { x: number; y: number; z?: number }): number {
    return Number(position?.y ?? 0);
  }

  private getFieldDimensionsForCoordinateTransform(): { width: number; height: number } {
    // Use one consistent field-plane dimension source for coordinate conversion only.
    // - util.sceneToMath shifts scene.x by `width/2`
    // - util.sceneToMath shifts scene.z by `height/2`
    return {
      width: Number(this.fieldSettingsState.length),
      height: Number(this.fieldSettingsState.width),
    };
  }

  private toMathPositionFromSceneXYZ(
    sceneX: number,
    sceneY: number,
    sceneZ: number
  ) {
    const { width, height } = this.getFieldDimensionsForCoordinateTransform();
    return sceneToMath({ x: sceneX, y: sceneY, z: sceneZ }, width, height);
  }

  private toScenePositionFromMath(mathPos: { x: number; y: number; z: number }) {
    const { width, height } = this.getFieldDimensionsForCoordinateTransform();
    return mathToScene(mathPos, width, height);
  }

  private toSceneVector3FromMath(mathPos: { x: number; y: number; z: number }): Vector3 {
    const scenePos = this.toScenePositionFromMath(mathPos);
    return new Vector3(scenePos.x, scenePos.y, scenePos.z);
  }

  private getFloorBoundsForFieldRows(): {
    floorMin: Vector3;
    floorMax: Vector3;
    floorW: number;
    floorD: number;
  } | null {
    if (this.floorMesh) {
      this.refreshMeshWorldBounds(this.floorMesh);
    }
    const floorBB = this.floorMesh?.getBoundingInfo()?.boundingBox ?? null;
    if (!floorBB) return null;

    const floorMin = floorBB.minimumWorld;
    const floorMax = floorBB.maximumWorld;

    return {
      floorMin,
      floorMax,
      floorW: floorMax.x - floorMin.x,
      floorD: floorMax.z - floorMin.z,
    };
  }

  /** 放置點夾在地板 XZ 範圍內（隱形牆） */
  private clampPointToFloorBounds(point: Vector3): Vector3 {
    const bounds = this.getFloorBoundsForFieldRows();
    if (!bounds || !point) return point;
    const x = Math.min(Math.max(point.x, bounds.floorMin.x), bounds.floorMax.x);
    const z = Math.min(Math.max(point.z, bounds.floorMin.z), bounds.floorMax.z);
    if (x === point.x && z === point.z) return point;
    return new Vector3(x, point.y, z);
  }

  /**
   * 這些物件的縮放是遠距可視倍率，不是實體碰撞尺寸。
   * 拖曳夾限要夾錨點，不能夾放大後的包圍盒。
   */
  private isVisualScaledActor(
    owner: AbstractMesh | TransformNode | null | undefined
  ): boolean {
    if (!owner) return false;
    const meta = (owner as any).metadata ?? {};
    const category = String(meta.category ?? '') as RegistryCategory;
    if (this.MODEL_VISIBLE_CATEGORIES.has(category)) return true;
    const type = String(meta.type ?? '');
    return (
      type === 'antenna' ||
      type === 'terminal' ||
      type === 'ris' ||
      type === 'intelligentPanel' ||
      type === 'antenna_placeable' ||
      type === 'ris_placeable'
    );
  }

  /**
   * 以 absolutePosition 目標做硬牆夾限（PointerDragBehavior.validateDrag 用）。
   * 直接改寫 target，讓物件在邊界停住，不會先超出再彈回。
   */
  private clampAbsolutePositionToFloorBounds(
    owner: AbstractMesh,
    absoluteTarget: Vector3
  ): void {
    if (!owner || !absoluteTarget) return;
    const floor = this.getFloorBoundsForFieldRows();
    if (!floor) return;

    this.refreshMeshWorldBounds(owner);
    const abs = owner.getAbsolutePosition();
    // 基站／RIS／手機／可放置標記的縮放是給遠看用的，包圍盒會比地圖還大。
    // 若拿這個視覺尺寸去夾限，半寬超過地板時會被吸到地圖中心，拖曳就會亂跑。
    const visualOnly = this.isVisualScaledActor(owner);
    const world = visualOnly ? null : this.getWorldBoundsInfo(owner);
    const offsetX = world ? world.centerX - abs.x : 0;
    const offsetZ = world ? world.centerZ - abs.z : 0;
    const halfX = world ? Math.max(0, world.sizeX * 0.5) : 0;
    const halfZ = world ? Math.max(0, world.sizeZ * 0.5) : 0;

    const floorW = floor.floorMax.x - floor.floorMin.x;
    const floorD = floor.floorMax.z - floor.floorMin.z;
    const insetX = halfX * 2 <= floorW ? halfX : 0;
    const insetZ = halfZ * 2 <= floorD ? halfZ : 0;
    const minCenterX = floor.floorMin.x + insetX;
    const maxCenterX = floor.floorMax.x - insetX;
    const minCenterZ = floor.floorMin.z + insetZ;
    const maxCenterZ = floor.floorMax.z - insetZ;

    const proposedCenterX = absoluteTarget.x + offsetX;
    const proposedCenterZ = absoluteTarget.z + offsetZ;

    const clampCenterX = Math.min(Math.max(proposedCenterX, minCenterX), maxCenterX);
    const clampCenterZ = Math.min(Math.max(proposedCenterZ, minCenterZ), maxCenterZ);

    absoluteTarget.x += clampCenterX - proposedCenterX;
    absoluteTarget.z += clampCenterZ - proposedCenterZ;
  }

  /** 拖曳中／結束時將物件水平包圍盒夾在地板範圍內（備援，validateDrag 為主） */
  private clampOwnerPositionToFloorBounds(owner: AbstractMesh): void {
    if (!owner) return;
    const floor = this.getFloorBoundsForFieldRows();
    if (!floor) return;

    const abs = owner.getAbsolutePosition().clone();
    this.clampAbsolutePositionToFloorBounds(owner, abs);
    owner.setAbsolutePosition(abs);
    owner.computeWorldMatrix(true);
  }

  private sceneWorldToFloorLocalRow(
    worldX: number,
    worldZ: number
  ): { x: number; y: number; path: 'floor-local' | 'legacy-fallback' } {
    const bounds = this.getFloorBoundsForFieldRows();

    if (bounds) {
      return {
        x: worldX - bounds.floorMin.x,
        y: worldZ - bounds.floorMin.z,
        path: 'floor-local',
      };
    }

    const fallback = this.toMathPositionFromSceneXYZ(worldX, 0, worldZ);
    return {
      x: fallback.x,
      y: fallback.y,
      path: 'legacy-fallback',
    };
  }

  private roundFootprintCoord(value: number): number {
    return Math.round(value * 10000) / 10000;
  }

  /** 場景世界 XZ → API footprintPoints（場域座標：左下角為 0,0；API 水平第二軸為 z） */
  private sceneXZToFieldFootprintPoint(worldX: number, worldZ: number): { x: number; z: number } {
    const local = this.sceneWorldToFloorLocalRow(worldX, worldZ);
    return {
      x: this.roundFootprintCoord(local.x),
      z: this.roundFootprintCoord(local.y),
    };
  }

  /** @deprecated 請改用 resolveFootprintSceneVertices（整體判斷場域/場景座標） */
  private fieldFootprintPointToSceneXZ(fieldX: number, fieldZ: number): { x: number; z: number } {
    const world = this.floorRowToSceneWorld(fieldX, fieldZ, 0);
    return { x: world.x, z: world.z };
  }

  private resolveObstacleMeshFromRow(row: any): AbstractMesh | null {
    if (!this.scene || !row) return null;
    const meshUid = Number(row.meshId ?? row.ownerMeshId ?? 0);
    if (!Number.isFinite(meshUid) || meshUid <= 0) return null;
    return (
      this.scene.getMeshByUniqueId(meshUid) ??
      (this.scene.meshes ?? []).find((m) => m.uniqueId === meshUid) ??
      null
    );
  }

  private promoteBuildingFootprintToSceneWorld(
    mesh: AbstractMesh
  ): Array<{ x: number; z: number }> | null {
    const meta = (mesh as any).metadata ?? {};
    const raw = Array.isArray(meta.footprintVertices) ? meta.footprintVertices : [];
    if (raw.length < 3) return null;

    if (meta.footprintSpace === 'scene-world') {
      return raw
        .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
        .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
    }

    mesh.computeWorldMatrix(true);
    const wm = mesh.getWorldMatrix();
    const worldVerts = raw
      .map((v: any) => {
        const lx = Number(v?.x);
        const lz = Number(v?.z);
        if (!Number.isFinite(lx) || !Number.isFinite(lz)) return null;
        const w = Vector3.TransformCoordinates(new Vector3(lx, 0, lz), wm);
        return {
          x: this.roundFootprintCoord(w.x),
          z: this.roundFootprintCoord(w.z),
        };
      })
      .filter((p): p is { x: number; z: number } => p != null);

    return worldVerts.length >= 3 ? worldVerts : null;
  }

  private assignBuildingSceneWorldFootprint(mesh: AbstractMesh): void {
    const worldVerts = this.promoteBuildingFootprintToSceneWorld(mesh);
    if (!worldVerts || worldVerts.length < 3) return;
    if (!mesh.metadata) {
      mesh.metadata = {};
    }
    mesh.metadata.footprintVertices = worldVerts;
    mesh.metadata.footprintSpace = 'scene-world';
  }

  private footprintVerticesToFieldFootprintPoints(
    vertices: Array<{ x?: number; z?: number }>,
    mesh?: AbstractMesh | null
  ): Array<{ x: number; z: number }> {
    if (!Array.isArray(vertices) || vertices.length < 3) return [];

    if (mesh) {
      const meta = (mesh as any).metadata ?? {};
      if (meta.footprintSpace === 'scene-world') {
        return vertices
          .map((v) => {
            const wx = Number(v?.x ?? NaN);
            const wz = Number(v?.z ?? NaN);
            if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
            return this.sceneXZToFieldFootprintPoint(wx, wz);
          })
          .filter((p): p is { x: number; z: number } => p != null);
      }

      const worldVerts = this.promoteBuildingFootprintToSceneWorld(mesh);
      if (worldVerts && worldVerts.length >= 3) {
        return worldVerts.map((p) => this.sceneXZToFieldFootprintPoint(p.x, p.z));
      }
    }

    if (mesh) {
      mesh.computeWorldMatrix(true);
      const wm = mesh.getWorldMatrix();
      return vertices
        .map((v) => {
          const lx = Number(v?.x ?? NaN);
          const lz = Number(v?.z ?? NaN);
          if (!Number.isFinite(lx) || !Number.isFinite(lz)) return null;
          const world = Vector3.TransformCoordinates(new Vector3(lx, 0, lz), wm);
          return this.sceneXZToFieldFootprintPoint(world.x, world.z);
        })
        .filter((p): p is { x: number; z: number } => p != null);
    }

    return vertices
      .map((v) => {
        const wx = Number(v?.x ?? NaN);
        const wz = Number(v?.z ?? NaN);
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
        return this.sceneXZToFieldFootprintPoint(wx, wz);
      })
      .filter((p): p is { x: number; z: number } => p != null);
  }

  /** 障礙物 position → 場域座標（左下角 0,0）供 storeTask / simulation */
  private resolveObstacleFieldPositionForApi(row: any): [number, number, number] {
    const startHeight = Number(row?.startHeight ?? row?.position?.z ?? 0);
    const mesh = this.resolveObstacleMeshFromRow(row);
    if (mesh) {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
      const cw = mesh.getBoundingInfo()?.boundingBox?.centerWorld;
      if (cw) {
        const local = this.sceneWorldToFloorLocalRow(cw.x, cw.z);
        return [
          this.roundFieldNum(local.x),
          this.roundFieldNum(local.y),
          this.roundFieldNum(startHeight),
        ];
      }
    }

    const rawX = Number(row?.x ?? row?.position?.x ?? 0);
    const rawY = Number(row?.y ?? row?.position?.y ?? 0);
    const bounds = this.getFloorBoundsForFieldRows();
    if (bounds) {
      const inField =
        rawX >= -1 &&
        rawY >= -1 &&
        rawX <= bounds.floorW + 1 &&
        rawY <= bounds.floorD + 1;
      if (!inField) {
        const local = this.sceneWorldToFloorLocalRow(rawX, rawY);
        return [
          this.roundFieldNum(local.x),
          this.roundFieldNum(local.y),
          this.roundFieldNum(startHeight),
        ];
      }
    }

    return [this.roundFieldNum(rawX), this.roundFieldNum(rawY), this.roundFieldNum(startHeight)];
  }

  setCoordInputMode(mode: CoordInputMode): void {
    this.coordInputMode = mode === 'gps' ? 'gps' : 'relative';
    try {
      sessionStorage.setItem(this.coordInputModeStorageKey(), this.coordInputMode);
    } catch {
      // sessionStorage 不可用時，本次停留在元件狀態即可。
    }
  }

  private coordInputModeStorageKey(): string {
    const name = String(this.fieldSettingsState.projectName || this.sceneName || '').trim();
    return name ? `planner-coord-mode:${name}` : 'planner-coord-mode';
  }

  private restoreCoordInputMode(): void {
    try {
      const raw = sessionStorage.getItem(this.coordInputModeStorageKey());
      if (raw === 'gps' || raw === 'relative') {
        this.coordInputMode = raw;
      }
    } catch {
      // ignore
    }
  }

  /** 結果頁 hover：標示目前是經緯度還是相對座標。 */
  heatmapTooltipCoordLabel(): string {
    return this.coordInputMode === 'gps' && this.currentGpsAnchor()
      ? '經緯度:'
      : '相對座標:';
  }

  /** 左側既有元件清單的「基站位置」。清單本身只有編號時，改對現場域裡的基站座標。 */
  bsPerformancePositionText(row: unknown, index: number): string {
    const anchor = this.currentGpsAnchor();
    const direct = formatSiteCoordinate(row, this.coordInputMode, anchor);
    if (direct !== '—') return direct;
    const domain = [
      ...(this.fieldDomainStore.snapshot?.existingBs ?? []),
      ...(this.fieldDomainStore.snapshot?.candidateBs ?? []),
    ];
    const placed = domain[index];
    return placed ? formatSiteCoordinate(placed, this.coordInputMode, anchor) : '—';
  }

  heatmapTooltipCoordText(): string {
    const tip = this.heatmapTooltip();
    const height = Number.isFinite(tip.positionY) ? `${tip.positionY.toFixed(2)} 公尺` : '—';
    const anchor = this.coordInputMode === 'gps' ? this.currentGpsAnchor() : null;
    if (anchor) {
      const gps = relativeToGps(
        { x: tip.positionX, y: tip.positionZ, z: 0 },
        anchor
      );
      return `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}, 高度 ${height}`;
    }
    const fmt = (value: number) => (Number.isFinite(value) ? value.toFixed(1) : '—');
    return `${fmt(tip.positionX)}, ${fmt(tip.positionZ)}, ${fmt(tip.positionY)} 公尺`;
  }

  /** Tooltip 顯示：x,y = 場域列座標（左下角為 0,0）；positionY = 高度。 */
  private heatmapTooltipCoordsFromWorld(
    worldX: number,
    worldZ: number,
    heightY: number
  ): { positionX: number; positionY: number; positionZ: number } {
    const local = this.sceneWorldToFloorLocalRow(worldX, worldZ);
    return {
      positionX: Math.round(local.x * 100) / 100,
      positionZ: Math.round(local.y * 100) / 100,
      positionY: Math.round(heightY * 100) / 100,
    };
  }

  /** 場域列→場景同步時，若世界座標已一致則跳過，避免重複套用造成跳動/變形 */
  private isScenePosNearTarget(
    target: TransformNode | AbstractMesh,
    scenePos: { x: number; y: number; z: number },
    epsilon = 0.08
  ): boolean {
    if (!target?.getAbsolutePosition) {
      return false;
    }
    target.computeWorldMatrix?.(true);
    const abs = target.getAbsolutePosition();
    return (
      Math.abs(abs.x - scenePos.x) <= epsilon &&
      Math.abs(abs.y - scenePos.y) <= epsilon &&
      Math.abs(abs.z - scenePos.z) <= epsilon
    );
  }

  private floorRowToSceneWorld(
    rowX: number,
    rowY: number,
    rowZ = 0
  ): {
    x: number;
    y: number;
    z: number;
    path: 'floor-local' | 'legacy-mathToScene';
    inBounds: boolean;
  } {
    const bounds = this.getFloorBoundsForFieldRows();
    const tol = 50;

    if (bounds) {
      const x = bounds.floorMin.x + rowX;
      const z = bounds.floorMin.z + rowY;

      return {
        x,
        y: rowZ,
        z,
        path: 'floor-local',
        inBounds:
          x >= bounds.floorMin.x - tol &&
          x <= bounds.floorMax.x + tol &&
          z >= bounds.floorMin.z - tol &&
          z <= bounds.floorMax.z + tol,
      };
    }

    const legacy = this.toScenePositionFromMath({
      x: rowX,
      y: rowY,
      z: rowZ,
    });

    return {
      x: legacy.x,
      y: legacy.y,
      z: legacy.z,
      path: 'legacy-mathToScene',
      inBounds: false,
    };
  }

  // ========== [Step2A][PositionHelper] Position conversion helpers ==========

  /**
   * Convert field row position (x, y, z) to scene world position (Vector3)
   * Field: x/y in horizontal plane, z is height (Y in world)
   * Scene: x/z in horizontal plane, y is height (Y in world)
   */
  private rowPositionToSceneVector(rowX: number, rowY: number, rowZ: number): Vector3 {
    return new Vector3(rowX, rowZ, rowY);
  }

  /**
   * Convert scene world position (Vector3) to field row position (x, y, z)
   * Inverse of rowPositionToSceneVector
   */
  private sceneVectorToRowPosition(scenePos: Vector3 | { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    return {
      x: this.roundFieldNum(scenePos.x),
      y: this.roundFieldNum(scenePos.z),
      z: this.roundFieldNum(scenePos.y),
    };
  }

  private degFromRad(rad: number | undefined | null): number {
    return Number((((rad ?? 0) * 180) / Math.PI).toFixed(2));
  }

  private buildRectangleVertices(cx: number, cy: number, width: number, length: number, angleDeg: number): [number, number][] {
    const hw = width / 2;
    const hl = length / 2;
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localCorners: [number, number][] = [
      [-hw, -hl],
      [hw, -hl],
      [hw, hl],
      [-hw, hl],
    ];
    return localCorners.map(([lx, ly]) => [
      Number((cx + lx * cos - ly * sin).toFixed(4)),
      Number((cy + lx * sin + ly * cos).toFixed(4)),
    ]);
  }

  private debugFieldStore(tag: string): void {
    const snapshot = this.fieldDomainStore.snapshot;
          }

  public debugExistingBsStore(): void {
    const snapshot = this.fieldDomainStore.snapshot;
      }

  public debugExistingBsRich(): void {
    const rows = this.fieldDomainStore.snapshot?.existingBs ?? [];

      }

  private getWorldBoundsInfo(target: AbstractMesh | null | undefined) {
    if (!target) {
      return {
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        minZ: 0,
        maxZ: 0,
        sizeX: 0,
        sizeY: 0,
        sizeZ: 0,
        centerX: 0,
        centerY: 0,
        centerZ: 0,
      };
    }

    const meshes: AbstractMesh[] =
      typeof (target as any).getChildMeshes === 'function'
        ? [target, ...(target as any).getChildMeshes(false)]
        : [target];

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (const mesh of meshes) {
      if (!mesh || typeof mesh.getBoundingInfo !== 'function') continue;

      const info = mesh.getBoundingInfo();
      const bb = info?.boundingBox;
      if (!bb) continue;

      const min = bb.minimumWorld;
      const max = bb.maximumWorld;

      minX = Math.min(minX, min.x);
      minY = Math.min(minY, min.y);
      minZ = Math.min(minZ, min.z);
      maxX = Math.max(maxX, max.x);
      maxY = Math.max(maxY, max.y);
      maxZ = Math.max(maxZ, max.z);
    }

    if (!isFinite(minX) || !isFinite(maxX)) {
      const pos = target.position ?? Vector3.Zero();
      return {
        minX: pos.x,
        maxX: pos.x,
        minY: pos.y,
        maxY: pos.y,
        minZ: pos.z,
        maxZ: pos.z,
        sizeX: 0,
        sizeY: 0,
        sizeZ: 0,
        centerX: pos.x,
        centerY: pos.y,
        centerZ: pos.z,
      };
    }

    return {
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      sizeX: Number((maxX - minX).toFixed(4)),
      sizeY: Number((maxY - minY).toFixed(4)),
      sizeZ: Number((maxZ - minZ).toFixed(4)),
      centerX: Number(((minX + maxX) / 2).toFixed(4)),
      centerY: Number(((minY + maxY) / 2).toFixed(4)),
      centerZ: Number(((minZ + maxZ) / 2).toFixed(4)),
    };
  }

  /** 本地軸向的實際長寬（不含旋轉後的世界 AABB），給分區縮放同步用。 */
  private readLocalScaledPlanSize(target: AbstractMesh): { x: number; z: number } {
    const bb = target.getBoundingInfo()?.boundingBox;
    if (!bb) {
      return { x: 0, z: 0 };
    }
    const localX = Math.abs(bb.maximum.x - bb.minimum.x);
    const localZ = Math.abs(bb.maximum.z - bb.minimum.z);
    return {
      x: localX * Math.abs(target.scaling?.x || 1),
      z: localZ * Math.abs(target.scaling?.z || 1),
    };
  }

  /**
   * Inverse of applyObstacleRowToScene scale sync: derive row length/width/height from
   * fieldSyncRefBounds and current mesh scaling (local axes), not world AABB.
   */
  private readObstacleSemanticDimensions(target: AbstractMesh): {
    length: number;
    width: number;
    height: number;
  } {
    if (this.isLandscapeFieldRowTarget(target)) {
      const bounds = this.getWorldBoundsInfo(target);
      return {
        length: this.roundFieldNum(bounds.sizeX),
        width: this.roundFieldNum(bounds.sizeZ),
        height: this.roundFieldNum(bounds.sizeY),
      };
    }

    if (!target.metadata) {
      target.metadata = {};
    }

    const base = target.metadata.fieldSyncBaseScale ?? {
      x: target.scaling?.x ?? 1,
      y: target.scaling?.y ?? 1,
      z: target.scaling?.z ?? 1,
    };
    if (!target.metadata.fieldSyncBaseScale) {
      target.metadata.fieldSyncBaseScale = { ...base };
    }

    let ref = target.metadata.fieldSyncRefBounds as
      | { sizeX: number; sizeY: number; sizeZ: number }
      | undefined;
    if (!ref?.sizeX || !ref?.sizeY || !ref?.sizeZ) {
      const savedRotY = target.rotation?.y ?? 0;
      if (target.rotation) {
        target.rotation.y = 0;
        target.computeWorldMatrix?.(true);
      }
      const bounds = this.getWorldBoundsInfo(target);
      const sx = target.scaling?.x || 1;
      const sy = target.scaling?.y || 1;
      const sz = target.scaling?.z || 1;
      const bx = base.x || 1;
      const by = base.y || 1;
      const bz = base.z || 1;
      ref = {
        sizeX: (bounds.sizeX || 1) / (sx / bx),
        sizeY: (bounds.sizeY || 1) / (sy / by),
        sizeZ: (bounds.sizeZ || 1) / (sz / bz),
      };
      target.metadata.fieldSyncRefBounds = ref;
      if (target.rotation) {
        target.rotation.y = savedRotY;
        target.computeWorldMatrix?.(true);
      }
    }

    const bx = base.x || 1;
    const by = base.y || 1;
    const bz = base.z || 1;
    const sx = target.scaling?.x ?? 1;
    const sy = target.scaling?.y ?? 1;
    const sz = target.scaling?.z ?? 1;

    return {
      length: this.roundFieldNum(ref.sizeX * (sx / bx)),
      width: this.roundFieldNum(ref.sizeZ * (sz / bz)),
      height: this.roundFieldNum(ref.sizeY * (sy / by)),
    };
  }

  private roundFieldNum(value: number, digits = 4): number {
    return Number((value ?? 0).toFixed(digits));
  }

  private clearBuildingReprojectDebug(): void {
        for (const m of this.buildingReprojectDebugMeshes) {
      try { m.dispose(); } catch { /* ignore if already disposed */ }
    }
    this.buildingReprojectDebugMeshes = [];
  }

  private renderBuildingReprojectDebug(args: {
    bboxCenterWorldX: number;
    bboxCenterWorldZ: number;
    floorMinWorldX: number;
    floorMinWorldZ: number;
    finalX: number;
    finalZ: number;
    worldY: number;
    meshName: string;
    osmId: string;
  }): void {
        if (!this.scene) return;
    const { bboxCenterWorldX, bboxCenterWorldZ, floorMinWorldX, floorMinWorldZ,
            finalX, finalZ, worldY, meshName, osmId } = args;

    const reprojectedSceneX = floorMinWorldX + finalX;
    const reprojectedSceneZ = floorMinWorldZ + finalZ;
    const markerY = 20;

    // Green sphere: actual bbox centerWorld position
    const greenSphere = MeshBuilder.CreateSphere(
      `__dbg_bldg_green_${meshName}`, { diameter: 4.0 }, this.scene
    );
    greenSphere.position = new Vector3(bboxCenterWorldX, markerY, bboxCenterWorldZ);
    const greenMat = new StandardMaterial(`__dbg_bldg_gmat_${meshName}`, this.scene);
    greenMat.emissiveColor = new Color3(0, 1, 0);
    greenMat.disableLighting = true;
    greenSphere.material = greenMat;
    this.buildingReprojectDebugMeshes.push(greenSphere);

    // Red sphere: payload x/y reprojected back to scene space
    const redSphere = MeshBuilder.CreateSphere(
      `__dbg_bldg_red_${meshName}`, { diameter: 4.0 }, this.scene
    );
    redSphere.position = new Vector3(reprojectedSceneX, markerY + 0.5, reprojectedSceneZ);
    const redMat = new StandardMaterial(`__dbg_bldg_rmat_${meshName}`, this.scene);
    redMat.emissiveColor = new Color3(1, 0, 0);
    redMat.disableLighting = true;
    redSphere.material = redMat;
    this.buildingReprojectDebugMeshes.push(redSphere);

    
      }

  private getDefaultObstacleMaterial(kind: 'primitive' | 'landscape'): string {
    return kind === 'landscape' ? 'Wood' : '304牆壁_殼';
  }

  // [Step2A][ClearPipeline] Build active row-id set for registry-managed categories
  private getActiveRegistryRowIds(state: FieldDomainState): Set<string> {
    const activeRowIds = new Set<string>();

    for (const row of state.existingBs) activeRowIds.add(row.id);
    for (const row of state.intelligentPanels) activeRowIds.add(row.id);
    for (const row of state.candidateBs) activeRowIds.add(row.id);
    for (const row of state.candidateRis) activeRowIds.add(row.id);
    for (const row of state.ueList) activeRowIds.add(row.id);
    for (const row of state.observes) activeRowIds.add(row.id);
    for (const row of state.zones) activeRowIds.add(row.id);
    for (const row of state.obstacles) activeRowIds.add(row.id);

    return activeRowIds;
  }

  // [Step2A][ObstacleClear] Build active obstacle row-id set
  private getActiveObstacleRowIds(state: FieldDomainState): Set<string> {
    const activeObstacleRowIds = new Set<string>();
    for (const row of state.obstacles) activeObstacleRowIds.add(row.id);
    for (const row of state.observes) activeObstacleRowIds.add(row.id);
    for (const row of state.zones) activeObstacleRowIds.add(row.id);
    return activeObstacleRowIds;
  }

  // [Step2A][ObstacleClear] Detect removed obstacle rows and dispose linked scene objects by metadata rowId
  /** obstacle / observe / zone 等非 registry 列（含 tree_001、observe_001 與舊版 obs_ 格式） */
  private isNonRegistryFieldRowRef(
    rowId: string | null | undefined,
    rowCategory: string | null | undefined
  ): boolean {
    if (rowCategory === 'obstacle' || rowCategory === 'observe' || rowCategory === 'zone' || rowCategory === 'landscape') {
      return true;
    }
    if (typeof rowId !== 'string' || !rowId) {
      return false;
    }
    if (isLegacyCategoryFieldRowId(rowId, 'obs') || isLegacyCategoryFieldRowId(rowId, 'obv')) {
      return true;
    }
    if (isNameBasedFieldRowId(rowId)) {
      const base = rowId.replace(/_\d{3}$/i, '');
      const registryNames = new Set(['antenna', 'das_antenna', 'antenna_placeable', 'ris', 'ris_panel', 'ris_placeable', 'phone', 'ue']);
      return !registryNames.has(base);
    }
    return (
      rowId.startsWith('obstacle_') ||
      rowId.startsWith('observe_') ||
      rowId.startsWith('zone_')
    );
  }

  private reconcileRemovedObstacleSceneObjects(state: FieldDomainState): void {
    if (!this.scene) return;

    const activeObstacleRowIds = this.getActiveObstacleRowIds(state);
    const removedObstacleRowIds = new Set<string>();

    for (const mesh of this.scene.meshes) {
      const rowId = mesh?.metadata?.fieldRowId;
      const rowCategory = mesh?.metadata?.category;
      const isNonRegistryFieldRow = this.isNonRegistryFieldRowRef(rowId, rowCategory);

      if (isNonRegistryFieldRow && !activeObstacleRowIds.has(rowId)) {
        removedObstacleRowIds.add(rowId);
      }
    }

    for (const node of this.scene.transformNodes) {
      const rowId = node?.metadata?.fieldRowId;
      const rowCategory = node?.metadata?.category;
      const isNonRegistryFieldRow = this.isNonRegistryFieldRowRef(rowId, rowCategory);

      if (isNonRegistryFieldRow && !activeObstacleRowIds.has(rowId)) {
        removedObstacleRowIds.add(rowId);
      }
    }

    for (const rowId of removedObstacleRowIds) {
      this.disposeSceneObjectByFieldRowId(rowId);
    }
  }

  // [Step2A][ObstacleClear] Dispose obstacle/landscape scene hierarchy by rowId metadata lookup
  private disposeObstacleSceneObjectByRowId(rowId: string): void {
    if (!this.scene || !rowId) return;

    const target = this.findSceneNodeByFieldRowId(rowId) as any;
    if (!target) return;

    const ownerMeshUniqueId = target?.metadata?.ownerMeshUniqueId;
    let owner: any = target;

    if (ownerMeshUniqueId != null) {
      const ownerMesh = (this.scene as any)?.getMeshByUniqueId?.(ownerMeshUniqueId);
      const ownerNode = (this.scene as any)?.getTransformNodeByUniqueId?.(ownerMeshUniqueId);
      owner = ownerMesh ?? ownerNode ?? target;
    }

    const selectedUid = (this.selectedMesh as any)?.uniqueId;
    const ownerUid = owner?.uniqueId;
    const targetUid = target?.uniqueId;
    if (selectedUid != null && (selectedUid === ownerUid || selectedUid === targetUid)) {
      this.phase2AttachGizmo(null);
      this.selectedMesh = null;
    }

    const childMeshes = owner?.getChildMeshes?.(false) ?? [];
    const childTransformNodes = owner?.getChildTransformNodes?.(false) ?? [];

    for (const mesh of childMeshes) {
      if (mesh && mesh !== owner && !mesh.isDisposed?.()) {
        mesh.dispose(false, true);
      }
    }

    for (const node of childTransformNodes) {
      if (node && node !== owner && !node.isDisposed?.()) {
        node.dispose(false);
      }
    }

    if (owner && !owner.isDisposed?.()) {
      if (owner instanceof AbstractMesh) {
        owner.dispose(false, true);
      } else {
        owner.dispose(false);
      }
    }

      }

  // [Step2A][ClearPipeline] Dispose obstacle/observe/zone (non-registry categories)
  private disposeNonRegistrySceneObjectByFieldRowId(rowId: string): void {
    
    try {
      const target = this.findSceneNodeByFieldRowId(rowId) as any;
      const rowCategory = target?.metadata?.category;

      // Keep obstacle disposal semantics/logs centralized.
      if (
        rowCategory === 'obstacle' ||
        rowCategory === 'landscape' ||
        rowId?.startsWith('obs_') ||
        rowId?.startsWith('obstacle_') ||
        (isNameBasedFieldRowId(rowId) &&
          fieldRowIdHasObjectPrefix(rowId, [
            'tree',
            'box',
            'sphere',
            'obstacle',
            'landscape',
            'building',
          ]))
      ) {
        this.disposeObstacleSceneObjectByRowId(rowId);
        return;
      }

      if (!target) return;
      if (!target) return;

      const ownerMeshUniqueId = target?.metadata?.ownerMeshUniqueId;
      let owner: any = target;
      if (ownerMeshUniqueId != null) {
        const ownerMesh = (this.scene as any)?.getMeshByUniqueId?.(ownerMeshUniqueId);
        const ownerNode = (this.scene as any)?.getTransformNodeByUniqueId?.(ownerMeshUniqueId);
        owner = ownerMesh ?? ownerNode ?? target;
      }

      const selectedUid = (this.selectedMesh as any)?.uniqueId;
      const ownerUid = owner?.uniqueId;
      const targetUid = target?.uniqueId;
      if (selectedUid != null && (selectedUid === ownerUid || selectedUid === targetUid)) {
        this.phase2AttachGizmo(null);
        this.selectedMesh = null;
      }

      const childMeshes = owner?.getChildMeshes?.(false) ?? [];
      const childTransformNodes = owner?.getChildTransformNodes?.(false) ?? [];

      for (const mesh of childMeshes) {
        if (mesh && mesh !== owner && !mesh.isDisposed?.()) {
          mesh.dispose(false, true);
        }
      }

      for (const node of childTransformNodes) {
        if (node && node !== owner && !node.isDisposed?.()) {
          node.dispose(false);
        }
      }

      if (owner && !owner.isDisposed?.()) {
        if (owner instanceof AbstractMesh) {
          owner.dispose(false, true);
        } else {
          owner.dispose(false);
        }
      }
    } finally {
          }
  }

  // [Step2A][ClearPipeline] Unified dispose entry (registry vs non-registry)
  private disposeSceneObjectByFieldRowId(rowId: string): void {
    if (this.sceneObjectRegistry?.has(rowId)) {
      this.disposeRegisteredSceneObject(rowId);
      return;
    }
    this.disposeNonRegistrySceneObjectByFieldRowId(rowId);
  }

  // [Step2A][ClearPipeline] Detect removed rows and dispose linked scene objects via registry
  private reconcileRemovedRegisteredSceneObjects(state: FieldDomainState): void {
    if (!this.sceneObjectRegistry?.size) return;

    
    const activeRowIds = this.getActiveRegistryRowIds(state);
    const removedRowIds: string[] = [];

    for (const [rowId] of this.sceneObjectRegistry) {
      if (!activeRowIds.has(rowId)) {
        removedRowIds.push(rowId);
      }
    }

    for (const rowId of removedRowIds) {
      this.disposeSceneObjectByFieldRowId(rowId);
    }
  }

  // [Step2A][ClearPipeline] Dispose owner/root/children and unregister row registry mapping
  private disposeRegisteredSceneObject(rowId: string): void {
    
    const entry = this.getRegistryEntryByRowId(rowId);
    if (!entry) return;

    const ownerNode = entry.ownerNode as any;
    const rootMesh = entry.rootMesh as any;
    const fallback = this.findSceneNodeByFieldRowId(rowId);

    
    const selectedUid = (this.selectedMesh as any)?.uniqueId;
    const ownerUid = ownerNode?.uniqueId;
    const rootUid = rootMesh?.uniqueId;

    if (selectedUid != null && (selectedUid === ownerUid || selectedUid === rootUid)) {
      this.phase2AttachGizmo(null);
      this.selectedMesh = null;
    }

    const childMeshes =
      ownerNode?.getChildMeshes?.(false) ??
      rootMesh?.getChildMeshes?.(false) ??
      [];

    const childTransformNodes =
      ownerNode?.getChildTransformNodes?.(false) ??
      [];

    for (const mesh of childMeshes) {
      if (mesh && !mesh.isDisposed?.()) {
        mesh.dispose(false, true);
      }
    }

    for (const node of childTransformNodes) {
      if (node && node !== ownerNode && !node.isDisposed?.()) {
        node.dispose(false);
      }
    }

    if (rootMesh && rootMesh !== ownerNode && !rootMesh.isDisposed?.()) {
      rootMesh.dispose(false, true);
    }

    if (ownerNode && !ownerNode.isDisposed?.()) {
      if (ownerNode instanceof AbstractMesh) {
        ownerNode.dispose(false, true);
      } else {
        ownerNode.dispose(false);
      }
    }

    this.unregisterSceneObjectForFieldRow(rowId);
    
      }

  private applyStoredYaw(
    target: { rotation?: Vector3 | null },
    angle: unknown,
    persist?: (angle: number) => void
  ): void {
    const deg = Number(angle);
    if (!Number.isFinite(deg)) {
      if (persist && target?.rotation) persist(this.getObstacleAngleDeg(target));
      return;
    }
    if (!target?.rotation) return;
    const rad = (deg * Math.PI) / 180;
    if (Math.abs(target.rotation.y - rad) < 1e-4) return;
    target.rotation.y = rad;
  }

  // [Patch1][ObstacleAngle] Convert Babylon rotation (radian) to field storage (degree)
  private getObstacleAngleDeg(target: { rotation?: Vector3 | null } | null | undefined): number {
    return this.roundFieldNum(((target?.rotation?.y ?? 0) * 180) / Math.PI, 2);
  }

  private isLandscapeFieldRowTarget(target: any): boolean {
    const meta = target?.metadata || {};
    return meta?.type === 'landscape' || meta?.itemId === 'tree' || meta?.itemId?.includes?.('tree');
  }

  // ========== [Step2A][Registry] Scene Object Registry Helpers ==========

  // [Step2A][Registry] Register scene object hierarchy for field row
  private registerSceneObjectForFieldRow(
    rowId: string,
    category: RegistryCategory,
    ownerNode: TransformNode | AbstractMesh,
    rootMesh: AbstractMesh | TransformNode | null,
    metadataType?: string | null,
    itemId?: string | number | null
  ): void {
    if (!rowId) return;

    const actualRootMesh = (rootMesh instanceof AbstractMesh ? rootMesh : null) as AbstractMesh | null;

    const childMeshesFromOwner =
      (ownerNode as any)?.getChildMeshes?.(false) ??
      actualRootMesh?.getChildMeshes?.(false) ??
      [];

    const childMeshIds = childMeshesFromOwner.map((m: AbstractMesh) => m.uniqueId);

    const entry: SceneObjectRegistryEntry = {
      rowId,
      category,
      ownerNode,
      rootMesh: actualRootMesh,
      childMeshIds,
      metadataType,
      itemId,
    };

    this.sceneObjectRegistry.set(rowId, entry);

    
      }

  /**
   * Unregister a scene object from the registry
   */
  private unregisterSceneObjectForFieldRow(rowId: string): void {
    if (!rowId) return;

    const entry = this.sceneObjectRegistry.get(rowId);
    if (entry) {
      this.sceneObjectRegistry.delete(rowId);
          }
  }

  /**
   * Get registry entry by row ID
   */
  private getRegistryEntryByRowId(rowId: string): SceneObjectRegistryEntry | undefined {
    return this.sceneObjectRegistry.get(rowId);
  }

  /**
   * Get owner node by field row ID
   */
  private getOwnerNodeByFieldRowId(rowId: string): TransformNode | AbstractMesh | null {
    const entry = this.sceneObjectRegistry.get(rowId);
    return entry?.ownerNode ?? null;
  }

  /**
   * Get root mesh by field row ID
   */
  private getRootMeshByFieldRowId(rowId: string): AbstractMesh | null {
    const entry = this.sceneObjectRegistry.get(rowId);
    return entry?.rootMesh ?? null;
  }

  /**
   * Get field row ID from a scene node by searching registry
   */
  private getFieldRowIdFromSceneNode(node: TransformNode | AbstractMesh | null | undefined): string | null {
    if (!node) return null;

    for (const [rowId, entry] of this.sceneObjectRegistry) {
      if (entry.ownerNode === node || entry.rootMesh === node) {
        return rowId;
      }
      if (entry.childMeshIds.includes(node.uniqueId)) {
        return rowId;
      }
    }

    return null;
  }

  // ================= Phase 1.5: Owner-based parsing core =================
  private findRegistryEntryByOwnerUniqueId(
    ownerUniqueId: number
  ): SceneObjectRegistryEntry | null {
    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry?.ownerNode?.uniqueId === ownerUniqueId) {
        return entry;
      }
    }
    return null;
  }

  private findRegistryEntryByTarget(
    target: TransformNode | AbstractMesh | null | undefined
  ): SceneObjectRegistryEntry | null {
    if (!target) return null;

    const meta = (target as any).metadata ?? {};
    const rowId = meta.fieldRowId;
    if (rowId && this.sceneObjectRegistry.has(rowId)) {
      return this.sceneObjectRegistry.get(rowId) ?? null;
    }

    const ownerUid = meta.ownerMeshUniqueId;
    if (typeof ownerUid === 'number') {
      return this.findRegistryEntryByOwnerUniqueId(ownerUid);
    }

    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry?.ownerNode?.uniqueId === target.uniqueId) return entry;
      if (entry?.rootMesh?.uniqueId === target.uniqueId) return entry;
      if (entry?.childMeshIds?.includes?.(target.uniqueId)) return entry;
    }

    return null;
  }

  private resolveSceneObjectOwner(
    target: TransformNode | AbstractMesh | null | undefined
  ): TransformNode | AbstractMesh | null {
    if (!target || !this.scene) return null;

    let cur: any = target;
    let depth = 0;

    while (cur && depth < 20) {
      const meta = cur.metadata ?? {};

      // A. self is owner
      if (meta.isSceneObjectOwner === true) {

        return cur as any;
      }

      // B. child has ownerMeshUniqueId
      if (typeof meta.ownerMeshUniqueId === 'number') {
        const sceneAny = this.scene as any;
        const ownerByUid =
          sceneAny?.getMeshByUniqueId?.(meta.ownerMeshUniqueId) ??
          sceneAny?.getTransformNodeByUniqueId?.(meta.ownerMeshUniqueId) ??
          null;

        if (ownerByUid) {

          return ownerByUid as any;
        }
      }

      // C. fieldRowId -> registry owner
      if (meta.fieldRowId) {
        const entry = this.sceneObjectRegistry.get(meta.fieldRowId);
        if (entry?.ownerNode) {

          return entry.ownerNode;
        }
      }

      // D. registry target lookup
      const entry = this.findRegistryEntryByTarget(cur);
      if (entry?.ownerNode) {

        return entry.ownerNode;
      }

      cur = cur.parent ?? null;
      depth += 1;
    }

    // E. fallback

    return target as any;
  }

  private resolveSceneObjectOwnerOrSelf(
    target: TransformNode | AbstractMesh | null | undefined
  ): TransformNode | AbstractMesh | null {
    return this.resolveSceneObjectOwner(target) ?? target ?? null;
  }

  private debugResolvedOwner(
    target: TransformNode | AbstractMesh | null | undefined,
    tag: string = 'debugResolvedOwner'
  ): void {
    const owner = this.resolveSceneObjectOwner(target);

  }

  private applySimpleFieldPosition(
    target: any,
    row: { x?: number; y?: number; startHeight?: number }
  ): void {
    if (!target?.position) return;

    if (typeof row.x === 'number' && typeof row.y === 'number') {
      const rowX = Number(row.x);
      const rowY = Number(row.y);
      const rowZ = typeof row.startHeight === 'number' ? row.startHeight : 0;

      const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);

      // 列上存的是包圍盒中心。原點不在中心時，若直接寫 position 會每次同步都再偏一段，物件就越拖越遠。
      if (typeof target.getAbsolutePosition === 'function' && typeof target.setAbsolutePosition === 'function') {
        this.refreshMeshWorldBounds(target);
        const bounds = this.getWorldBoundsInfo(target);
        const dx = scenePos.x - bounds.centerX;
        const dz = scenePos.z - bounds.centerZ;
        if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) {
          return;
        }
        const abs = target.getAbsolutePosition();
        target.setAbsolutePosition(new Vector3(abs.x + dx, abs.y, abs.z + dz));
        return;
      }

      target.position.x = scenePos.x;
      target.position.z = scenePos.z;

          } else {
      if (typeof row.x === 'number') {
        target.position.x = row.x;
      }
      if (typeof row.y === 'number') {
        target.position.z = row.y;
      }
    }
  }

  private applySimplePosition(
    target: any,
    row: { x?: number; y?: number; height?: number }
  ): void {
    if (!target?.position) return;

    if (typeof row.x === 'number') {
      target.position.x = row.x;
    }

    if (typeof row.y === 'number') {
      target.position.z = row.y;
    }

    if (typeof row.height === 'number') {
      target.position.y = row.height;
    }
  }

// -------------------- Phase 4: Obstacle (primitive) spawn helpers --------------------
private spawnObstacleBoxAt(point: any, placedOn: 'ground' | 'building'): void {
  if (!this.guardEditWrite('spawnObstacleBoxAt')) return;
  // backward-compatible wrapper
  this.spawnObstaclePrimitiveAt('box', point, placedOn);
}

/**
 * Spawn an obstacle primitive by kind.
 * - kind: 'box' | 'sphere' | 'cylinder'
 * Obstacles will be treated as blockers (metadata.type='obstacle').
 */
private spawnObstaclePrimitiveAt(kind: string, point: any, placedOn: 'ground' | 'building'): void {
  if (!this.guardEditWrite('spawnObstaclePrimitiveAt')) return;
  const k = (kind || 'box').toLowerCase();

  // Default initial size: 10x scale-up from original (2 → 20)
  const size = 20;
  const height = 20;

  let mesh: Mesh;

  if (k === 'sphere') {
    mesh = MeshBuilder.CreateSphere(`obstacle_sphere_${Date.now()}`, { diameter: size }, this.scene);
    mesh.position = point.clone ? point.clone() : point;
    mesh.position.y += size / 2;
  } else if (k === 'cylinder') {
    mesh = MeshBuilder.CreateCylinder(`obstacle_cylinder_${Date.now()}`, { height, diameter: size }, this.scene);
    mesh.position = point.clone ? point.clone() : point;
    mesh.position.y += height / 2;
  } else {
    mesh = MeshBuilder.CreateBox(`obstacle_box_${Date.now()}`, { size }, this.scene);
    mesh.position = point.clone ? point.clone() : point;
    mesh.position.y += size / 2;
  }

  mesh.isPickable = true;
  mesh.metadata = {
    ...(mesh.metadata ?? {}),
    type: 'obstacle',
    obstacleKind: k,
    placedOn,
  };

  // ===== Store Integration =====
  mesh.computeWorldMatrix(true);
  const bounds = this.getWorldBoundsInfo(mesh);
  mesh.metadata.fieldSyncRefBounds = {
    sizeX: bounds.sizeX || 1,
    sizeY: bounds.sizeY || 1,
    sizeZ: bounds.sizeZ || 1,
  };
  mesh.metadata.fieldSyncBaseScale = {
    x: mesh.scaling.x,
    y: mesh.scaling.y,
    z: mesh.scaling.z,
  };
  const spawnScenePos = {
    x: bounds.centerX,
    y: bounds.minY,
    z: bounds.centerZ,
  };
  const spawnMathPos = this.toMathPositionFromSceneXYZ(
    spawnScenePos.x,
    spawnScenePos.y,
    spawnScenePos.z
  );

  const floorBB = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
  const floorMin = floorBB?.minimumWorld ?? null;

  const fieldX = this.roundFieldNum(
    floorMin ? spawnScenePos.x - floorMin.x : spawnMathPos.x
  );
  const fieldY = this.roundFieldNum(
    floorMin ? spawnScenePos.z - floorMin.z : spawnMathPos.y
  );
  const startHeight = this.roundFieldNum(spawnScenePos.y);
  const obstacleHeight = this.roundFieldNum(bounds.sizeY);
  const obstacleLength = this.roundFieldNum(bounds.sizeX);
  const obstacleWidth = this.roundFieldNum(bounds.sizeZ);
  const angleDeg = this.getObstacleAngleDeg(mesh);
  const defaultMaterialName = this.getDefaultObstacleMaterial('primitive');
  const materialFields = resolveObstacleMaterialFields(
    { material: defaultMaterialName, materialName: defaultMaterialName },
    { fallbackId: this.BUILDING_DEFAULT_MATERIAL_ID }
  );
  const color = '#73805c';
  
  const obstacleRow = this.fieldDomainStore.addObstacle({
    x: fieldX,
    y: fieldY,
    startHeight,
    height: obstacleHeight,
    length: obstacleLength,
    width: obstacleWidth,
    angle: angleDeg,
    material: materialFields.material,
    materialId: materialFields.materialId,
    materialName: materialFields.materialName,
    shape: k,
    color,
    position: { x: fieldX, y: fieldY, z: startHeight },
    meshId: mesh.uniqueId,
    objectName: k,
  });
  this.attachFieldRowMetadata(mesh, obstacleRow.id);
  this.registerSceneObjectForFieldRow(obstacleRow.id, 'obstacle', mesh, mesh, k);
  this.applyObstacleColorToScene(mesh, color);
        this.debugFieldStore('Obstacle');

  }

/**
 * Spawn a landscape object (tree).
 * Implementation: clone jungle_tree.glb template and parent under an invisible owner proxy.
 */
private spawnLandscapeAt(itemId: string, point: any, placedOn: 'ground' | 'building'): void {
  if (!this.guardEditWrite('spawnLandscapeAt')) return;
  // Ensure template loaded then spawn
  this.ensureMapleTreeTemplateLoaded()
    .then(() => {
      if (!this.mapleTreeTemplateRoot) {
        console.warn('[Landscape] spawn aborted: no mapleTreeTemplateRoot');
        return;
      }

      const id = (itemId || 'tree').toLowerCase();
      const name = `landscape_${id}_${Date.now()}`;
      // Unity baseline for measuring raw model height (no pre-shrink); final scale is applied to `owner` below.
      const TREE_BASE_SCALE = 1;
      const TREE_TARGET_HEIGHT_M = 14.5;

      // Owner proxy for stable selection / gizmo (we attach clone under owner)
      const owner = MeshBuilder.CreateBox(`${name}_owner`, { size: 0.1 }, this.scene);
      owner.isVisible = false;
      owner.isPickable = true;

      owner.position = point.clone ? point.clone() : point;
      owner.scaling = new Vector3(TREE_BASE_SCALE, TREE_BASE_SCALE, TREE_BASE_SCALE);

      owner.metadata = {
        ...(owner.metadata ?? {}),
        type: 'landscape',
        itemId: id,
        placedOn,
        blocksSignal: false, // 預設不當遮蔽物；未來若要算遮蔽再調整
      };

      // Clone template root
      const instanceRoot = this.mapleTreeTemplateRoot!.clone(`${name}_root`, null) as TransformNode;
      instanceRoot.setEnabled(true);
      instanceRoot.parent = owner;
      instanceRoot.scaling = new Vector3(TREE_BASE_SCALE, TREE_BASE_SCALE, TREE_BASE_SCALE);

      owner.computeWorldMatrix(true);
      instanceRoot.computeWorldMatrix(true);
      const childMeshes = instanceRoot.getChildMeshes?.(false) ?? [];
      for (const m of childMeshes) {
        m.computeWorldMatrix(true);
      }

      // Make child meshes pickable and link back to owner
      for (const m of childMeshes) {
        m.setEnabled(true);
        m.isPickable = true;
        m.metadata = {
          ...(m.metadata ?? {}),
          type: 'landscape',
          itemId: id,
          ownerMeshUniqueId: owner.uniqueId,
          placedOn,
          blocksSignal: false,
        };
      }
      this.attachMeshesToOwner(instanceRoot, childMeshes);
      this.reparentLooseChildrenToOwner(owner, (mesh) => {
        const meta = (mesh as any)?.metadata ?? {};
        return meta.ownerMeshUniqueId === owner.uniqueId;
      });

      // Scale must apply to `owner`: reparentLooseChildrenToOwner moves meshes with ownerMeshUniqueId
      // directly under `owner`, so `instanceRoot.scaling` no longer affects visible tree geometry.
      const meshesForBounds = owner.getChildMeshes?.(true) ?? [];
      let rawMinY = Infinity;
      let rawMaxY = -Infinity;
      for (const m of meshesForBounds) {
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        rawMinY = Math.min(rawMinY, bb.minimumWorld.y);
        rawMaxY = Math.max(rawMaxY, bb.maximumWorld.y);
      }
      const rawHeight = Math.max(0.001, rawMaxY - rawMinY);
      const finalUniformScale = TREE_TARGET_HEIGHT_M / rawHeight;
      owner.scaling = new Vector3(finalUniformScale, finalUniformScale, finalUniformScale);
      owner.computeWorldMatrix(true);
      for (const m of meshesForBounds) {
        m.computeWorldMatrix(true);
      }

      // 對齊到點擊位置：水平中心落在 click XZ、底部落在 click Y（修正 GLB pivot 偏移）
      const clickPoint = point?.clone?.() ? point.clone() : point;
      const alignedBounds = this.getWorldBoundsInfo(owner);
      owner.position.x += clickPoint.x - alignedBounds.centerX;
      owner.position.y += clickPoint.y - alignedBounds.minY;
      owner.position.z += clickPoint.z - alignedBounds.centerZ;
      owner.computeWorldMatrix(true);
      for (const m of meshesForBounds) {
        m.computeWorldMatrix(true);
      }
      this.clampOwnerPositionToFloorBounds(owner);

      
      // ===== compute world bounds for landscape =====
      const bounds = this.getWorldBoundsInfo(owner);

      
            
      // ===== Landscape → FieldStore integration =====
      const spawnScenePos = {
        x: owner.position.x,
        y: bounds.minY,
        z: owner.position.z,
      };
      const spawnMathPos = this.toMathPositionFromSceneXYZ(
        spawnScenePos.x,
        spawnScenePos.y,
        spawnScenePos.z
      );
      const fieldX = this.roundFieldNum(spawnMathPos.x);
      const fieldY = this.roundFieldNum(spawnMathPos.y);
      const startHeight = this.roundFieldNum(spawnMathPos.z);
      const obstacleHeight = this.roundFieldNum(bounds.sizeY);
      const obstacleLength = this.roundFieldNum(bounds.sizeX);
      const obstacleWidth = this.roundFieldNum(bounds.sizeZ);
      const angleDeg = this.getObstacleAngleDeg(owner);
      const landscapeMaterialFields = resolveObstacleMaterialFields(
        { material: 'Wood', materialName: 'Wood' },
        { fallbackId: OBSTACLE_MATERIAL_DEFAULT_ID_LANDSCAPE }
      );
      const shape = id || 'landscape';
      const color = '#73805c';
      
      const obstacleRow = this.fieldDomainStore.addObstacle({
        x: fieldX,
        y: fieldY,
        startHeight,
        height: obstacleHeight,
        length: obstacleLength,
        width: obstacleWidth,
        angle: angleDeg,
        material: landscapeMaterialFields.material,
        materialId: landscapeMaterialFields.materialId,
        materialName: landscapeMaterialFields.materialName,
        shape,
        color,
        position: { x: fieldX, y: fieldY, z: startHeight },
        ownerMeshId: owner.uniqueId,
      });
      this.attachFieldRowMetadata(owner, obstacleRow.id);
      this.attachFieldRowMetadata(instanceRoot, obstacleRow.id);
      const meshesAfterScale = owner.getChildMeshes?.(true) ?? [];
      for (const m of meshesAfterScale) {
        this.attachFieldRowMetadata(m, obstacleRow.id);
      }
      this.finalizeOwnerHierarchy(
        owner,
        obstacleRow.id,
        'obstacle',
        'landscape',
        'spawnLandscapeAt'
      );
      this.registerSceneObjectForFieldRow(obstacleRow.id, 'obstacle', owner, owner, shape);

                            })
    .catch((err) => {
      console.error('[Landscape] maple_tree spawn failed', err);
    });
}

/**
 * Spawn a region selection box.
 * Requirements:
 * - semi-transparent
 * - x-ray (always visible through buildings)
 * - NOT treated as obstacle
 */
//自訂分區與觀測區域大小調整
private spawnRegionBoxAt(regionType: 'observeZone' | 'customZone', point: any, placedOn: 'ground' | 'building'): void {
    if (!this.guardEditWrite('spawnRegionBoxAt')) return;
  const name = `${regionType}_${Date.now()}`;
  let rowId: string | null = null;
  let rowCategory: string = regionType;

  // Default initial size: 5x scale-up from original (10→50, 3→15)
  const box = MeshBuilder.CreateBox(name, { width: 50, depth: 50, height: 15 }, this.scene);
  box.position = point.clone ? point.clone() : point;
  box.position.y += 15 / 2;

  // semi-transparent material — observeZone gets its own orange mat; customZone stays default grey
  const mat = new StandardMaterial(`${name}_mat`, this.scene);
  if (regionType === 'observeZone') {
    mat.diffuseColor = new Color3(1, 0.6, 0.2);   // translucent light-orange for observation area
    mat.alpha = 0.25;
  } else {
    mat.alpha = 0.3;  // customZone: keep original grey appearance
  }
  mat.backFaceCulling = false;
  box.material = mat;

  // x-ray rendering: render last + force depth test ALWAYS for this mesh only
  box.renderingGroupId = 3;

  const eng = this.engine as any;
  box.onBeforeRenderObservable.add(() => {
    eng?.setDepthFunctionToAlways?.();
  });
  box.onAfterRenderObservable.add(() => {
    eng?.setDepthFunctionToLessOrEqual?.();
  });

  box.isPickable = true;
  box.metadata = {
    ...(box.metadata ?? {}),
    type: regionType,       // NOTE: NOT 'obstacle'
    regionKind: regionType,
    placedOn,
    blocksSignal: false,
  };

  // ===== Store Integration =====
  const scenePos = { x: box.position.x, y: box.position.y, z: box.position.z };
  const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
  
  if (regionType === 'customZone') {
    const zoneRow = this.fieldDomainStore.addZone({
      x: this.roundFieldNum(local.x),
      y: this.roundFieldNum(local.y),
      length: 50,  // 5x from original 10
      width: 50,   // 5x from original 10
      angle: this.degFromRad(box.rotation?.y ?? 0),
      meshId: box.uniqueId,
      objectName: 'zone',
    });
    this.attachFieldRowMetadata(box, zoneRow.id);
    rowId = zoneRow.id;
    rowCategory = 'zone';
    
  } else if (regionType === 'observeZone') {
        const observeRow = this.fieldDomainStore.addObserve({
      x: this.roundFieldNum(local.x),
      y: this.roundFieldNum(local.y),
      z: this.roundFieldNum(scenePos.y),
      meshId: box.uniqueId,
      objectName: 'observe',
    });
        
    // Compute real rectangle geometry from mesh bounding box
    box.computeWorldMatrix(true);
    const _obsBbox = box.getBoundingInfo()?.boundingBox ?? null;
    const obsWidth = _obsBbox ? (_obsBbox.maximumWorld.x - _obsBbox.minimumWorld.x) : 50;
    const obsLength = _obsBbox ? (_obsBbox.maximumWorld.z - _obsBbox.minimumWorld.z) : 50;
    const obsAngleDeg = this.degFromRad(box.rotation?.y ?? 0);
    const obsCx = observeRow.x;
    const obsCy = observeRow.y;
    const obsVertices = this.buildRectangleVertices(obsCx, obsCy, obsWidth, obsLength, obsAngleDeg);

    const subfieldRow = this.fieldDomainStore.addSubfield({
      name: `觀測區域 ${observeRow.seq}`,
      shapeType: 'rectangle',
      radius: 0,
      rotateAngle: obsAngleDeg,
      rotateCenter: [Number(obsCx.toFixed(4)), Number(obsCy.toFixed(4))],
      vertices: obsVertices,
      visible: true,
      sceneObjectId: String(observeRow.meshId ?? box?.uniqueId ?? ''),
    });
            this.attachFieldRowMetadata(box, observeRow.id);
    rowId = observeRow.id;
    rowCategory = 'observe';
              }
  if (rowId) {
    this.registerSceneObjectForFieldRow(
      rowId,
      rowCategory as RegistryCategory,
      box,
      box,
      regionType
    );
    this.finalizeOwnerHierarchy(
      box,
      rowId,
      rowCategory,
      regionType,
      'spawnRegionBoxAt'
    );
  }

  this.debugFieldStore(`Region-${regionType}`);

  }

  // -------------------- Phase 4: RIS (Smart Reflective Surface) spawn helpers --------------------
  /**
   * ===== [RIS:HELPER] =====
   * Purpose: Create a realistic RIS mesh with PBR glass material, grid texture, and support structure.
   * Spec:
   * - Main panel: 6 (length) × 4 (height) × 0.5 (thickness) 公尺，Y軸直立
   * - Material: PBRMaterial with yellow glass effect (alpha ~0.5, metallic 0.1, roughness 0.3)
   * - Grid texture: Green micro-unit grid on front face (模擬 RIS 反射單元)
   * - Border: Dark gray/silver frame around edges
   * - Support: Cylindrical base stand
   * - Emissive: Green glow lines on front face (運作中效果)
   * =========================
   */
  private createRISMesh(name: string): TransformNode {
    if (!this.guardEditWrite('createRISMesh')) {
      return new TransformNode(`${name}_disabled`, this.scene);
    }
    const ris = new TransformNode(name, this.scene);
    
    // ===== [RIS:PANEL] Main panel body =====
    // Dimension: 6 (X) × 4 (Y) × 0.5 (Z) - reduced thickness by another 1/2, adjusted aspect ratio to 6:4
    const panel = MeshBuilder.CreateBox(`${name}_panel`, 
      { width: 6, height: 4, depth: 0.5 }, 
      this.scene
    );
    panel.parent = ris;
    
    // ===== [RIS:MATERIAL] PBR Glass Material =====
    const pbr = new PBRMaterial(`${name}_pbr`, this.scene);
    
    // Glass effect parameters with yellow base
    pbr.albedoColor = new Color3(1.0, 1.0, 0.0);  // Bright yellow
    pbr.alpha = 0.5;                                 // Transparency
    pbr.transparencyMode = 2;                        // MATERIAL_ALPHABLEND
    
    // PBR metallic & roughness for glass-like reflection
    pbr.metallic = 0.1;
    pbr.roughness = 0.3;
    
    // Refractive effect (simulating glass refraction)
    pbr.directIntensity = 1.2;  // Increase edge highlight for depth perception
    pbr.environmentIntensity = 0.8;
    
    // Emissive: subtle glow to simulate operational state
    pbr.emissiveColor = new Color3(0.0, 1.0, 0.0);  // Green glow
    pbr.emissiveIntensity = 0.15;
    
    panel.material = pbr;
    panel.isPickable = true;
    panel.metadata = {
      ...(panel.metadata ?? {}),
      type: 'ris',
      risComponent: 'main_panel',
    };
    
    // ===== [RIS:GRID_TEXTURE] Grid detail on front face =====
    // We'll use a simple approach: create a thin plane with grid-like lines
    const gridPlane = MeshBuilder.CreatePlane(`${name}_grid`, 
      { width: 6, height: 4 }, 
      this.scene
    );
    gridPlane.parent = panel;
    gridPlane.position.z = 0.3;  // Slightly offset in front of main panel (thickness/2 + 0.05)
    gridPlane.isPickable = false;
    
    // Grid-like material using StandardMaterial with custom emissive
    const gridMat = new StandardMaterial(`${name}_grid_mat`, this.scene);
    gridMat.emissiveColor = new Color3(0.0, 1.0, 0.0);  // Green lines
    gridMat.backFaceCulling = false;
    gridMat.alpha = 0.4;                 // Semi-transparent grid overlay
    
    gridPlane.material = gridMat;
    
    // Create visual grid lines using thin cylinders to simulate micro-unit grid
    const gridCellSize = 2;  // 2m x 2m grid cells
    const gridColor = new Color3(0.0, 1.0, 0.0);  // Green
    
    // Vertical lines (X-axis division)
    for (let x = -3; x <= 3; x += gridCellSize) {
      const vLine = MeshBuilder.CreateTube(`${name}_vline_${x}`, 
        {
          path: [
            new Vector3(x, -2, 0.3),
            new Vector3(x, 2, 0.3)
          ],
          radius: 0.06,
          updatable: false,
        },
        this.scene
      );
      vLine.parent = panel;
      vLine.isPickable = false;
      
      const lineMat = new StandardMaterial(`${name}_vline_mat_${x}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.6;
      vLine.material = lineMat;
    }
    
    // Horizontal lines (Y-axis division)
    for (let y = -2; y <= 2; y += 1) {
      const hLine = MeshBuilder.CreateTube(`${name}_hline_${y}`, 
        {
          path: [
            new Vector3(-3, y, 0.3),
            new Vector3(3, y, 0.3)
          ],
          radius: 0.06,
          updatable: false,
        },
        this.scene
      );
      hLine.parent = panel;
      hLine.isPickable = false;
      
      const lineMat = new StandardMaterial(`${name}_hline_mat_${y}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.6;
      hLine.material = lineMat;
    }
    
    // ===== [RIS:EMISSIVE_LINES] Emissive glow lines on front =====
    // Create subtle horizontal lines to simulate operational state
    for (let i = 0; i < 5; i++) {
      const yOffset = -2 + (i * 1);  // Distribute 5 lines vertically
      const line = MeshBuilder.CreateTube(`${name}_emissive_line_${i}`, 
        {
          path: [
            new Vector3(-3, yOffset, 0.3),
            new Vector3(3, yOffset, 0.3)
          ],
          radius: 0.08,
          updatable: false,
        },
        this.scene
      );
      line.parent = panel;
      line.isPickable = false;
      
      // Emissive line material (glowing green)
      const emissiveMat = new StandardMaterial(`${name}_emissive_line_mat_${i}`, this.scene);
      emissiveMat.emissiveColor = new Color3(0.0, 1.0, 0.0);  // Bright green
      emissiveMat.alpha = 0.7;
      line.material = emissiveMat;
    }
    
    // ===== [RIS:FRAME] Dark border/frame around edges =====
    // Top frame
    const frameTop = MeshBuilder.CreateBox(`${name}_frame_top`, 
      { width: 6.5, height: 0.2, depth: 0.65 }, 
      this.scene
    );
    frameTop.parent = panel;
    frameTop.position.y = 2.1;
    frameTop.isPickable = false;
    
    // Bottom frame
    const frameBottom = MeshBuilder.CreateBox(`${name}_frame_bottom`, 
      { width: 6.5, height: 0.2, depth: 0.65 }, 
      this.scene
    );
    frameBottom.parent = panel;
    frameBottom.position.y = -2.1;
    frameBottom.isPickable = false;
    
    // Frame material: dark gray/silver
    const frameMat = new StandardMaterial(`${name}_frame_mat`, this.scene);
    frameMat.emissiveColor = new Color3(0.3, 0.3, 0.35);   // Dark gray
    frameMat.specularColor = new Color3(0.6, 0.6, 0.6);  // Silver specular
    frameTop.material = frameMat;
    frameBottom.material = frameMat.clone(`${name}_frame_mat_bottom`);
    
    // ===== [RIS:SUPPORT] Base stand (cylindrical support) =====
    const support = MeshBuilder.CreateCylinder(`${name}_support`, 
      { height: 0.5, diameter: 1.2 }, 
      this.scene
    );
    support.parent = ris;
    support.position.y = -2.25;  // Below the panel
    support.isPickable = false;
    
    // Support material: metallic gray
    const supportMat = new StandardMaterial(`${name}_support_mat`, this.scene);
    supportMat.emissiveColor = new Color3(0.4, 0.4, 0.4);
    supportMat.specularColor = new Color3(0.8, 0.8, 0.8);
    supportMat.specularPower = 32;
    support.material = supportMat;
    
    // Small base footprint
    const basePlate = MeshBuilder.CreateCylinder(`${name}_base_plate`, 
      { height: 0.1, diameter: 1.5 }, 
      this.scene
    );
    basePlate.parent = ris;
    basePlate.position.y = -2.55;
    basePlate.isPickable = false;
    basePlate.material = supportMat.clone(`${name}_base_mat`);
    
    // ===== [RIS:METADATA] =====
    ris.metadata = {
      type: 'ris',
      risType: 'panel_assembly',
      blocksSignal: true,  // RIS acts as potential blocker depending on configuration
    };
    
        
    return ris;
  }

  /**
   * ===== [RIS:SPAWN] =====
   * Purpose: Spawn a RIS panel at a specific point on the ground or building.
   * Steps:
   * 1. Create RIS mesh via createRISMesh()
   * 2. Position at picked point
   * 3. Create invisible owner proxy for gizmo manipulation
   * 4. Register metadata for signal ray computation
   */
  private async spawnRISAt(point: any, placedOn: 'ground' | 'building'): Promise<void> {
    if (!this.guardEditWrite('spawnRISAt')) return;
    if (!this.scene) {
      console.warn('[RIS][Spawn] aborted: no scene');
      return;
    }

    const timestamp = Date.now();
    const risMesh = this.createRISMesh(`ris_panel_${timestamp}`);
    
    // Owner proxy for stable gizmo control
    const owner = MeshBuilder.CreateBox(`ris_owner_${timestamp}`, { size: 0.01 }, this.scene);
    owner.isVisible = false;
    owner.isPickable = true;
    owner.position = point.clone ? point.clone() : point;
    
    // Parent RIS under owner
    risMesh.parent = owner;
    risMesh.position = Vector3.Zero();
    
    // Owner metadata (for selection/gizmo)
    owner.metadata = {
      type: 'ris',
      risId: timestamp,
      placedOn,
      blocksSignal: true,
    };
    
    // Align bottom of RIS panel to ground/building surface
    const childMeshes = risMesh.getChildMeshes ? risMesh.getChildMeshes() : [];
    this.attachMeshesToOwner(risMesh, childMeshes);
    this.reparentLooseChildrenToOwner(owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      const meshName = (mesh?.name ?? '').toLowerCase();
      return (
        meta.ownerMeshUniqueId === owner.uniqueId ||
        meshName.includes(`ris_panel_${timestamp}`.toLowerCase())
      );
    });
    const risScale = this.RIS_PANEL_WIDTH_M / this.RIS_PANEL_MODEL_WIDTH;
    owner.scaling.setAll(risScale);
    owner.metadata.visualBaseScale = risScale;
    this.moveOwnerOriginToModelBottom(owner, owner.getChildMeshes(false));
    owner.position.y = point.y ?? owner.position.y;

    // ===== Store Integration =====
    const scenePos = {
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
    };
    const local = this.sceneWorldToFloorLocalRow(scenePos.x, scenePos.z);
    const defaultRisInit = await this.resolveDefaultRisInitForSpawn();
    const risRow = this.fieldDomainStore.addIntelligentPanel({
      x: local.x,
      y: local.y,
      z: scenePos.y,
      position: { x: local.x, y: local.y, z: scenePos.y },
      objectName: 'ris_panel',
      risID: defaultRisInit.risID,
      risId: defaultRisInit.risID,
      profileID: defaultRisInit.profileID,
      profileId: defaultRisInit.profileID,
      insHorizontal: 0,
      installHorizontalAngle: 0,
      insVertical: 0,
      installVerticalAngle: 0,
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
    });
        
        
    // [Step2A][RisRegistry] Attach metadata and register
    this.attachFieldRowMetadata(owner, risRow.id);
    for (const m of childMeshes) {
      this.attachFieldRowMetadata(m, risRow.id);
    }
        this.registerSceneObjectForFieldRow(
      risRow.id,
      'intelligentPanel',
      owner,
      risMesh as any,  // risMesh is TransformNode, cast to work with helper
      'ris',
      'ris_panel'
    );

    
    this.finalizeOwnerHierarchy(
      owner,
      risRow.id,
      'intelligentPanel',
      'ris',
      'spawnRISAt'
    );

    this.debugFieldStore('IntelligentPanel-RIS');
    
      }

  private async resolveDefaultRisInitForSpawn(): Promise<{
    risID: number | null;
    profileID: number | null;
  }> {
    return this.resolveDefaultRisLibraryIds();
  }

  // -------------------- End Phase 4: RIS spawn helpers --------------------


  // -------------------- Phase 4.3: Mesh Empowerment (Pick + Minimal Metadata) --------------------
  private empowerCommittedMapMeshes(): void {
    if (!this.committedMapData) {
      console.warn('[Phase4.3] empower aborted: no committedMapData');
      return;
    }

    // 1) Ground
    const ground = this.committedMapData.ground as any;
    if (ground) {
      ground.isPickable = true;
      ground.metadata = {
        ...(ground.metadata ?? {}),
        type: 'ground',
        stageBase: 'committed',
      };
    }

    // 2) Buildings
    const buildingsRoot = this.committedMapData.buildingsRoot as any;
    if (!buildingsRoot) {
      console.warn('[Phase4.3] empower: no buildingsRoot in committedMapData');
      return;
    }

    // Traverse children meshes under buildingsRoot
    const children = buildingsRoot.getChildMeshes ? buildingsRoot.getChildMeshes() : [];
    for (const m of children) {
      // 不在 Phase 4 改材質/渲染，只開 pick 與 metadata
      m.isPickable = true;

    // -------------------- Phase 4 Mesh Empowerment (Buildings) --------------------
    // 1) Ensure material renders both sides for later ray exit detection (Phase 5)
    const mat: any = (m as any).material;
    if (mat) {
      // MultiMaterial case (array-like) or single material
      if (Array.isArray(mat)) {
        for (const subMat of mat) {
          if (subMat && typeof subMat.backFaceCulling === 'boolean') {
            subMat.backFaceCulling = false;
          }
        }
      } else {
        if (typeof mat.backFaceCulling === 'boolean') {
          mat.backFaceCulling = false;
        }
      }
    }

    // 2) Preserve existing metadata; only default missing fields
    const existingMeta: any = (m as any).metadata ?? {};

    // Try to keep any existing height key that generator already provided
    const heightCandidate =
      existingMeta.height ??
      existingMeta.osmHeight ??
      existingMeta.buildingHeight ??
      existingMeta.h ??
      null;

    // Default attenuationDB to 0 only if not set
    const attenuation =
      typeof existingMeta.attenuationDB === 'number' ? existingMeta.attenuationDB : 0;

    // Preserve original type for debugging / tracing
    const originalType = existingMeta.type ?? null;

    // Normalize to Phase 4 spec: building meshes must use type='building'
    (m as any).metadata = {
      ...existingMeta,
      originalType,              // 新增：保留來源 type（例如 'osm_building'）
      type: 'building',          // 修改：強制規格化
      height: heightCandidate,
      attenuationDB: attenuation,
      stageBase: existingMeta.stageBase ?? 'committed',
    };
    
    }

    const mapBbox = this.committedMapData?.bbox ?? null;
    let groundBbox: Record<string, unknown> | null = null;
    if (ground) {
      try {
        ground.computeWorldMatrix(true);
        const gbb = ground.getBoundingInfo().boundingBox;
        groundBbox = {
          minX: Number((gbb.minimumWorld?.x ?? 0).toFixed(4)),
          maxX: Number((gbb.maximumWorld?.x ?? 0).toFixed(4)),
          minZ: Number((gbb.minimumWorld?.z ?? 0).toFixed(4)),
          maxZ: Number((gbb.maximumWorld?.z ?? 0).toFixed(4)),
          width: Number(((gbb.maximumWorld?.x ?? 0) - (gbb.minimumWorld?.x ?? 0)).toFixed(4)),
          length: Number(((gbb.maximumWorld?.z ?? 0) - (gbb.minimumWorld?.z ?? 0)).toFixed(4)),
        };
      } catch {
        groundBbox = null;
      }
    }

    const buildingFootprints = children.map((m) => {
      const meta = (m as any).metadata ?? {};
      const footprintVertices = Array.isArray(meta.footprintVertices) ? meta.footprintVertices : [];
      return {
        osmId: meta.osmId ?? m.name,
        meshName: m.name,
        baseHeightM: meta.baseHeightM ?? meta.height ?? null,
        footprint: footprintVertices,
      };
    });

    const footprintSummary = {
      mapBbox,
      groundBbox,
      buildingCount: buildingFootprints.length,
      buildings: buildingFootprints,
    };
        
      }

  /**
   * Register OSM / committed map buildings as editable obstacle rows (material id 2).
   * Called after Stage B runtime is ready so highlight, gizmo, drag, and history restore align.
   */
  private syncCommittedBuildingsToFieldStore(): void {
    const buildingsRoot = this.committedMapData?.buildingsRoot as any;
    if (!buildingsRoot || !this.scene) {
      return;
    }

    const children: AbstractMesh[] = buildingsRoot.getChildMeshes?.(false) ?? [];
    let registered = 0;
    let skipped = 0;

    this.isApplyingFieldStoreToScene = true;
    try {
    for (const mesh of children) {
      if ((mesh as any).isDisposed?.()) {
        skipped++;
        continue;
      }

      const existingMeta: Record<string, any> = { ...((mesh as any).metadata ?? {}) };
      if (existingMeta.fieldRowId) {
        skipped++;
        continue;
      }

      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);

      const osmId = String(existingMeta.osmId ?? existingMeta.osm_id ?? mesh.name ?? mesh.uniqueId);
      const tuple = normalizeBuildingObstacle({
        source: 'mesh',
        key: osmId,
        mesh: mesh as any,
      });
      if (!tuple) {
        skipped++;
        continue;
      }

      const [, , baseHeight, width, length, height, angle, , , color] = tuple;
      const bounds = this.getWorldBoundsInfo(mesh as any);
      const floorCenter = this.sceneWorldToFloorLocalRow(bounds.centerX, bounds.centerZ);

      this.assignBuildingSceneWorldFootprint(mesh as AbstractMesh);
      const promotedFootprint = Array.isArray((mesh as any).metadata?.footprintVertices)
        ? (mesh as any).metadata.footprintVertices
        : existingMeta.footprintVertices;
      const sceneFootprint = Array.isArray(promotedFootprint)
        ? promotedFootprint
            .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
            .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z))
        : [];

      const angleDeg =
        Number.isFinite(angle) && Math.abs(angle) > 1e-6
          ? this.roundFieldNum(angle)
          : sceneFootprint.length >= 3
            ? this.roundFieldNum(this.estimateFootprintAngleDegFromSceneVerts(sceneFootprint))
            : 0;

      let resolvedLength = this.roundFieldNum(length);
      let resolvedWidth = this.roundFieldNum(width);
      if (sceneFootprint.length >= 3) {
        const fpCenter = this.footprintCentroidXZ(sceneFootprint);
        let localVerts = sceneFootprint.map((v) => ({
          x: v.x - fpCenter.x,
          z: v.z - fpCenter.z,
        }));
        if (Math.abs(angleDeg) > 1e-6) {
          localVerts = this.rotateFootprintVertsXZ(localVerts, -angleDeg);
        }
        const fpExtents = this.footprintAxisExtentsXZ(localVerts);
        resolvedLength = this.roundFieldNum(fpExtents.sizeX);
        resolvedWidth = this.roundFieldNum(fpExtents.sizeZ);
      }
      if (!(resolvedLength > 0) || !(resolvedWidth > 0)) {
        const dims = this.readBuildingFootprintDimensions(mesh as AbstractMesh, angleDeg, bounds);
        if (!(resolvedLength > 0)) resolvedLength = this.roundFieldNum(dims.length);
        if (!(resolvedWidth > 0)) resolvedWidth = this.roundFieldNum(dims.width);
      }

      const footprintField = this.footprintVerticesToFieldFootprintPoints(
        sceneFootprint.length >= 3 ? sceneFootprint : (Array.isArray(existingMeta.footprintVertices) ? existingMeta.footprintVertices : []),
        mesh
      );
      const obstacleRow = this.fieldDomainStore.addObstacle({
        x: this.roundFieldNum(floorCenter.x),
        y: this.roundFieldNum(floorCenter.y),
        startHeight: this.roundFieldNum(baseHeight),
        height: this.roundFieldNum(height),
        length: resolvedLength,
        width: resolvedWidth,
        angle: angleDeg,
        material: this.BUILDING_DEFAULT_MATERIAL_NAME,
        materialId: this.BUILDING_DEFAULT_MATERIAL_ID,
        materialName: this.BUILDING_DEFAULT_MATERIAL_NAME,
        shape: 'building',
        color: this.OSM_BUILDING_COLOR_HEX,
        isBuildingObstacle: true,
        position: { x: floorCenter.x, y: floorCenter.y, z: baseHeight },
        meshId: mesh.uniqueId,
        ownerMeshId: mesh.uniqueId,
        metadata: {
          osmId,
          footprintVertices: footprintField.length >= 3 ? footprintField : existingMeta.footprintVertices,
          ...existingMeta,
        },
        objectName: 'building',
      } as any);

      (mesh as any).metadata = {
        ...existingMeta,
        isSceneObjectOwner: true,
        ownerMeshUniqueId: mesh.uniqueId,
        type: 'building',
        category: 'building',
        isBuildingObstacle: true,
        fieldRowId: obstacleRow.id,
        materialId: this.BUILDING_DEFAULT_MATERIAL_ID,
        material: this.BUILDING_DEFAULT_MATERIAL_NAME,
        stageBase: existingMeta.stageBase ?? 'committed',
        ...(sceneFootprint.length >= 3
          ? {
              footprintVertices: sceneFootprint.map((v) => ({
                x: this.roundFootprintCoord(v.x),
                z: this.roundFootprintCoord(v.z),
              })),
            }
          : {}),
      };
      this.attachFieldRowMetadata(mesh, obstacleRow.id);
      this.registerSceneObjectForFieldRow(
        obstacleRow.id,
        'obstacle',
        mesh,
        mesh,
        'building',
        osmId
      );
      registered++;
    }
    } finally {
      this.isApplyingFieldStoreToScene = false;
    }

      }

  /** Building rows already matched to a history obstacle (so one row is not reused twice). */
  private matchedBuildingRowIds = new Set<string>();

  private resetBuildingHistoryMatch(): void {
    this.matchedBuildingRowIds.clear();
  }

  private findBuildingObstacleRowIdFromHistory(obstacle: any): string | null {
    const rel = readRelativeMeters(obstacle?.position, this.currentGpsAnchor());
    const px = Number(rel?.x ?? NaN);
    const py = Number(rel?.y ?? NaN);
    if (!Number.isFinite(px) || !Number.isFinite(py)) {
      return null;
    }

    const length = Number(obstacle?.obstLength ?? 0);
    const width = Number(obstacle?.obstWidth ?? 0);
    // Generous tolerance: buildings are reconstructed from the committed map and may have
    // been edited (moved) before the task was saved, so allow a larger search radius and
    // pick the NEAREST unmatched building rather than the first within a tight box.
    const sizeTol = Math.max(width || 0, length || 0) * 0.5;
    const tol = Math.max(5, sizeTol);

    let bestId: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const row of this.fieldDomainStore.snapshot?.obstacles ?? []) {
      const isBuilding =
        (row as any)?.isBuildingObstacle === true ||
        String(row.shape ?? '').toLowerCase() === 'building' ||
        (row as any)?.metadata?.osmId != null;
      if (!isBuilding) {
        continue;
      }
      if (this.matchedBuildingRowIds.has(row.id)) {
        continue;
      }

      const dx = Number(row.x) - px;
      const dy = Number(row.y) - py;
      const dist = Math.hypot(dx, dy);
      if (dist <= tol && dist < bestDist) {
        bestDist = dist;
        bestId = row.id;
      }
    }

    if (bestId) {
      this.matchedBuildingRowIds.add(bestId);
    }
    return bestId;
  }

  private resolveHistoryObstacleMaterialName(materialId: unknown): string {
    const id = Number(materialId);
    if (id === this.BUILDING_DEFAULT_MATERIAL_ID) {
      return this.BUILDING_DEFAULT_MATERIAL_NAME;
    }
    if (Number.isFinite(id)) {
      return String(id);
    }
    return this.BUILDING_DEFAULT_MATERIAL_NAME;
  }

onModelButtonClick(shape: any): void {
  // Phase 2.2: entering placement closes editing
  if (this.phase2EditingOwner) {
    this.phase2ExitEditing();
  }

  // Single-shot safety: changing mode cancels any pending click intent
  this.phase4SingleShot = null;

  if (this.stage !== 'edit') {
        return;
  }

  // -------------------- Phase 4: Identify model key --------------------
  const key =
    typeof shape === 'string'
      ? shape
      : (
          shape?.id ??
          shape?.type ??
          shape?.key ??
          shape?.name ??
          shape?.value ??
          shape?.modelId ??
          shape?.modelKey ??
          shape?.kind ??
          shape?.code ??
          ''
        );

  const resolvedKey = (key ?? '').toString().trim();
  const normalizedKey = resolvedKey.toLowerCase();

  if ((normalizedKey === 'ris_panel' || normalizedKey === 'ris_placeable' || normalizedKey.startsWith('ris')) && !this.auth.canUseRis()) {
    this.placementMode = 'none';
    this.phase4PendingItemId = null;
    this.phase4SingleShot = null;
    console.warn('[RIS][License] model placement blocked by enable_ris=0');
    return;
  }

  if (!this.isAntennaShapeAllowedForNetwork(resolvedKey)) {
    this.placementMode = 'none';
    this.phase4PendingItemId = null;
    this.phase4SingleShot = null;
    console.warn('[Phase4][PlacementMode][Model] blocked by network type', {
      resolvedKey,
      networkType: this.fieldSettingsState.networkType,
    });
    return;
  }
  
  if (
    this.goalMode === 'simulation' &&
    (resolvedKey === 'antenna_placeable' || resolvedKey === 'ris_placeable')
  ) {
    console.warn('[Phase4][PlacementMode][Model] blocked in simulation', {
      resolvedKey,
      goalMode: this.goalMode,
    });
    return;
  }

  // Toggle: clicking the active button again cancels placement mode
  if (this.phase4PendingItemId === resolvedKey && this.placementMode !== 'none') {
    this.placementMode = 'none';
    this.phase4PendingItemId = null;
    this.phase4SingleShot = null;
    return;
  }

  // 記住 pending item id（景觀物件會用到；其他也留作 debug）
  this.phase4PendingItemId = resolvedKey;

  // 規則：
  // - das_antenna  → antenna（優先級高）
  // - antenna_*  → antenna
  // - terminal_* / phone_* → terminal
  // - tree / landscape_* → landscape
  // - ris_* → ris
  if (resolvedKey === 'das_antenna' || resolvedKey.startsWith('das_antenna')) {
    this.placementMode = 'antenna';
    this.phase4PendingItemId = 'das_antenna';
  } else if (resolvedKey.startsWith('antenna')) {
    this.placementMode = 'antenna';
  } else if (resolvedKey.startsWith('terminal') || resolvedKey.startsWith('phone')) {
    this.placementMode = 'terminal';
  } else if (resolvedKey === 'tree' || resolvedKey.startsWith('landscape')) {
    this.placementMode = 'landscape';
  } else if (resolvedKey.startsWith('ris')) {
    // RIS panel and placeable markers all use 'ris' mode
    this.placementMode = 'ris';
  } else if (normalizedKey === 'box' || normalizedKey === 'cylinder') {
    this.placementMode = 'obstacle';
  } else {
    // unknown：仍保留完整 log，方便未來擴充
    try {
      console.warn('[Phase4][PlacementMode][Model] unknown model key', {
        resolvedKey,
        rawShapeType: typeof shape,
        rawShape: shape,
        rawShapeJSON: JSON.stringify(shape),
      });
    } catch {
      console.warn('[Phase4][PlacementMode][Model] unknown model key (json failed)', {
        resolvedKey,
        rawShapeType: typeof shape,
        rawShape: shape,
      });
    }
    this.phase4PendingItemId = null;
    return;
  }

  
  // Entering placement mode should cancel Phase 2 click-chain
  this.phase2LastClickAt = 0;
  this.phase2LastClickPickId = null;
  this.phase2SelectedOwner = null;

  // -------------------- End Phase 4: Placement Mode mapping --------------------
}

  onFieldNetworkTypeChange(network: ProjectNetworkType): void {
    const next = normalizeProjectNetworkType(network);
    const incompatible = this.collectExistingBsNotAllowedForNetwork(next);

    const commitAndContinue = () => {
      this.syncCommittedNetworkSettingsFromState();
      this.applyFieldNetworkTypeSideEffects(next);
    };

    if (incompatible.length === 0) {
      commitAndContinue();
      return;
    }

    const label =
      next === 'WiFi' ? 'Wi-Fi' : next === '5G+WiFi' ? '5G + Wi-Fi' : '5G';
    this.alertService
      .question(
        `切換為「${label}」後，將清除場上 ${incompatible.length} 座不相符的基站／AP，是否繼續？`
      )
      .subscribe((ok) => {
        if (!ok) {
          this.revertNetworkTypeSettingsToCommitted();
          return;
        }
        this.removeExistingBsNotAllowedForNetwork(incompatible);
        commitAndContinue();
      });
  }
  
  public onPlanningModeCommitted(evt: PlanningModeCommittedEvent): void {
    this.goalMode = evt.toGoalMode;
  
    if (this.goalMode === 'simulation') {
      if (this.phase2EditingOwner) {
        this.phase2ExitEditing();
      }
  
      this.placementMode = 'none';
      this.phase4PendingItemId = null;
      this.phase4SingleShot = null;
      this.clearPlaceableInstallLocations('goal-mode-switch');
    }
  }
  
  private clearPlaceableInstallLocations(reason: string): void {
    if (!this.scene) return;
    const meshes = this.scene.meshes.slice();
    let disposed = 0;
  
    for (const mesh of meshes) {
      const meshType = (mesh as any)?.metadata?.type;
      const name = mesh?.name ?? '';
      const isPlaceableType = meshType === 'antenna_placeable' || meshType === 'ris_placeable';
      const isPlaceableName =
        name.startsWith('antenna_placeable') || name.startsWith('ris_placeable');
  
      if (isPlaceableType || isPlaceableName) {
        try {
          mesh.dispose(false, true);
        } catch {
          try {
            mesh.dispose();
          } catch {}
        }
        disposed += 1;
      }
    }
  
      }

// ===== [PHASE4][STEP4-2A][BS-PERF-HELPERS] =====
get bsPerfTotalUe(): number {
  const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
  return rows.reduce((sum, r) => sum + (r.servedUe ?? 0), 0);
}

get bsPerfAvgDl(): number | null {
  const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
  if (!rows.length) return null;

  const sum = rows.reduce((acc, r) => acc + (r.avgThroughputMbps ?? 0), 0);
  return sum / rows.length;
}

// ===== [PHASE4][STEP4-2B][BS-PERF-TOTALS] =====

// Estimated total DL = sum(servedUe * avgThroughputMbps)
get bsPerfTotalDlMbps(): number | null {
  const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
  if (!rows.length) return null;

  const total = rows.reduce((sum, r) => {
    const ue = r.servedUe ?? 0;
    const avg = r.avgThroughputMbps ?? 0;
    return sum + ue * avg;
  }, 0);

  return total;
}

// Weighted avg DL by servedUe = sum(ue * avg) / sum(ue)
get bsPerfWeightedAvgDlMbps(): number | null {
  const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
  if (!rows.length) return null;

  const totalUe = rows.reduce((sum, r) => sum + (r.servedUe ?? 0), 0);
  if (!totalUe) return null;

  const totalDl = rows.reduce((sum, r) => {
    const ue = r.servedUe ?? 0;
    const avg = r.avgThroughputMbps ?? 0;
    return sum + ue * avg;
  }, 0);

  return totalDl / totalUe;
}

  // ===== [BANNER_TOOLBAR] 熱力圖控制工具列事件處理 =====
  // 目的：接收 Banner 組件的工具列事件並更新 3D 場景
  // =====================================================

  // ===== [RESULT->EDIT] Back to edit mode (UI + scene cleanup) =====
  public onBackToEditMode(): void {
    
    // 先卸載 hover 監聽與 tooltip，避免 reset 後版面變動觸發 POINTERMOVE 又顯示
    this.teardownHeatmapHoverUi();
    this.clearSuggestedInstallMarkers();

    // ★ 正確方式：呼叫 service 提供的 reset
    this.resultService.resetToEdit();

    // 關閉左右 panel（你需求說要關）
    this.leftToolType = null;
    this.rightPanelType = null;
    this.isMenuVisible = false;
    this.isPropertiesMode = false;
    this.clearPropertiesLock();

    // editor state reset
    this.editorMode = 'view';
    this.isPlacingObject = false;
    this.isGizmoDragging = false;

    // 解除 gizmo attach
    try {
      this.gizmoManager?.attachToMesh(null as any);
    } catch {}

      }


  private parseSliceHeightOptionsFromCompleteCalcResult(result: any): number[] {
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

  onSliceHeightChange(nextHeight: number): void {
    this.sliceHeight = Number(nextHeight);
    this.heatmapSliceHeight = this.sliceHeight;
    
    if (!this.completeCalcResult) {
      console.warn('[Heatmap][SliceHeight] completeCalcResult not ready');
      return;
    }

    this.rerenderHeatmapByCurrentControls();
  }


  onHeatmapModeChange(mode: string): void {
    const normalizedMode: DistributionMode =
      mode === 'rsrp' ||
      mode === 'sinr' ||
      mode === 'ul_rate' ||
      mode === 'dl_rate' ||
      mode === 'coverage'
        ? mode
        : 'rsrp';

    // 訊號品質／訊號強度：使用固定預設範圍（0~28.9 / -140~-40）
    this.allowHeatmapExtractedRangeSync = false;

    this.distMode = normalizedMode;
    this.heatmapMode = normalizedMode;
    this.heatmapCurrentMode = normalizedMode;
    // 立即隱藏舊 tooltip
    this.hideHeatmapTooltip();
    this.clearHeatmapRenderCache();
    // 清除舊模式的 hover 數據，以便新模式渲染時重新填充
    this.plotlyHoverZ = null;
    this.plotlyHoverMeta = null;
    this.resetCommittedRangesToDefaults();
    this.syncBannerDynamicRangeFromMode(normalizedMode);

    if (this.distMode === 'coverage') {
      this.showPlotlyHeatmapPlaneAndColorbar();
      this.hidePlotlyColorbarOnly();
      this.rerenderHeatmapByCurrentControls();
      return;
    }

    this.showPlotlyHeatmapPlaneAndColorbar();
    this.showPlotlyColorbarHost();
    this.disposeCoverageOverlay();
    this.rerenderHeatmapByCurrentControls();
  }

  onViewFiltersChange(filters: any): void {
        this.viewFilters = { ...this.viewFilters, ...filters };
    this.applyViewFiltersToScene();
  }

  private applyViewFiltersToScene(): void {
        this.setUeVisible(this.viewFilters.showTerminals);
    this.setObstaclesVisible(this.viewFilters.showObstacles);
    this.setExistingBsVisible(this.viewFilters.showAntennas);
    this.setObserveZonesVisible(this.viewFilters.showObserveZones);
    this.setCustomRegionsVisible(this.viewFilters.showCustomRegions);
    this.setSuggestedInstallsVisible('bs', this.viewFilters.showSuggestedBsInstalls !== false);
    this.setSuggestedInstallsVisible('ris', this.viewFilters.showSuggestedRisInstalls !== false);
  }

  /**
   * 規劃模式進入結果頁時，從可放置基站／RIS 標記裡隨機抽幾處當成選定位置。
   * 選定的標記加上光柱、地面脈衝圈與編號標籤；沒選到的淡化。
   */
  private refreshSuggestedInstallMarkers(): void {
    this.clearSuggestedInstallMarkers();
    if (this.goalMode !== 'planning' || !this.scene) return;

    const entriesOf = (category: RegistryCategory) =>
      [...this.sceneObjectRegistry.values()].filter(
        (entry) => entry.category === category && entry.ownerNode
      );
    const bsEntries = entriesOf('candidateBs');
    const risEntries = entriesOf('candidateRis');
    const pickedBs = new Set(this.pickRandomSubset(bsEntries).map((entry) => entry.rowId));
    const pickedRis = new Set(this.pickRandomSubset(risEntries).map((entry) => entry.rowId));
    const picks: SuggestedInstallPick[] = [];

    let bsSeq = 0;
    for (const entry of bsEntries) {
      if (!pickedBs.has(entry.rowId)) {
        this.dimUnselectedPlaceable(entry.ownerNode);
        continue;
      }
      bsSeq += 1;
      const pick: SuggestedInstallPick = {
        kind: 'bs',
        fieldRowId: entry.rowId,
        seq: bsSeq,
        txPowerDbm: this.randomSuggestedTxPowerDbm(),
      };
      picks.push(pick);
      this.decorateSuggestedMarker(entry.ownerNode, pick);
    }

    let risSeq = 0;
    for (const entry of risEntries) {
      if (!pickedRis.has(entry.rowId)) {
        this.dimUnselectedPlaceable(entry.ownerNode);
        continue;
      }
      risSeq += 1;
      const pick: SuggestedInstallPick = {
        kind: 'ris',
        fieldRowId: entry.rowId,
        seq: risSeq,
        txPowerDbm: null,
        ...this.buildMockRisSuggestion(entry.rowId, risSeq),
      };
      picks.push(pick);
      this.decorateSuggestedMarker(entry.ownerNode, pick);
    }

    this.suggestedInstalls.set(picks);
    this.ensureSuggestedBeaconAnimation();
    this.setSuggestedInstallsVisible('bs', this.viewFilters.showSuggestedBsInstalls !== false);
    this.setSuggestedInstallsVisible('ris', this.viewFilters.showSuggestedRisInstalls !== false);
  }

  private clearSuggestedInstallMarkers(): void {
    for (const [mat, colors] of this.suggestedMarkerMaterialBaseline) {
      mat.diffuseColor = colors.diffuse;
      mat.emissiveColor = colors.emissive;
    }
    this.suggestedMarkerMaterialBaseline.clear();

    for (const node of this.suggestedBeaconNodes) {
      try {
        node.dispose(false, true);
      } catch {}
    }
    this.suggestedBeaconNodes = [];
    this.suggestedBeaconRings = [];
    this.suggestedBeaconLabels = [];
    if (this.suggestedBeaconObserver && this.scene) {
      this.scene.onBeforeRenderObservable.remove(this.suggestedBeaconObserver);
    }
    this.suggestedBeaconObserver = null;

    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry.category !== 'candidateBs' && entry.category !== 'candidateRis') continue;
      if (!entry.ownerNode) continue;
      this.stampSuggestedInstallMeta(entry.ownerNode, null);
      entry.ownerNode.setEnabled?.(true);
      for (const mesh of entry.ownerNode.getChildMeshes?.(false) ?? []) {
        if ((mesh.metadata as any)?.suggestDimmed) {
          mesh.visibility = 1;
          mesh.metadata = { ...(mesh.metadata ?? {}), suggestDimmed: false };
        }
      }
    }
    this.suggestedInstalls.set([]);
  }

  private setSuggestedInstallsVisible(kind: 'bs' | 'ris', visible: boolean): void {
    const category: RegistryCategory = kind === 'bs' ? 'candidateBs' : 'candidateRis';
    const selected = new Set(
      this.suggestedInstalls().filter((pick) => pick.kind === kind).map((pick) => pick.fieldRowId)
    );
    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry.category !== category || !selected.has(entry.rowId)) continue;
      entry.ownerNode?.setEnabled?.(visible);
    }
  }

  private dimUnselectedPlaceable(owner: TransformNode | AbstractMesh): void {
    for (const mesh of owner.getChildMeshes?.(false) ?? []) {
      mesh.visibility = 0.3;
      mesh.metadata = { ...(mesh.metadata ?? {}), suggestDimmed: true };
    }
  }

  private buildMockRisSuggestion(
    rowId: string,
    seq: number
  ): Pick<SuggestedInstallPick, 'risName' | 'profileName' | 'insHorizontal' | 'insVertical'> {
    const row = this.fieldDomainStore.snapshot.candidateRis?.find((r) => r.id === rowId) as any;
    const catalog = this.risCatalogService.risApiCatalog as readonly any[];
    const rowRisId = Number(row?.risId ?? row?.risID);
    const model =
      catalog.find((item) => Number(item?.risID ?? item?.risId) === rowRisId) ??
      (catalog.length ? catalog[Math.floor(Math.random() * catalog.length)] : null);
    const angles = [0, 90, 180, 270];
    const horizontal = Number(row?.insHorizontal ?? row?.installHorizontalAngle);
    const vertical = Number(row?.insVertical ?? row?.installVerticalAngle);
    return {
      risName: String(model?.risName ?? model?.name ?? '').trim() || 'YTTEK_v1',
      profileName: `P00100${seq}`,
      insHorizontal: Number.isFinite(horizontal)
        ? horizontal
        : angles[Math.floor(Math.random() * angles.length)],
      insVertical: Number.isFinite(vertical) ? vertical : 0,
    };
  }

  private decorateSuggestedMarker(
    owner: TransformNode | AbstractMesh,
    pick: SuggestedInstallPick
  ): void {
    const scene = this.scene;
    if (!scene) return;

    const isBs = pick.kind === 'bs';
    const color = isBs ? Color3.FromHexString('#FFB020') : Color3.FromHexString('#E040FB');
    const tag = `${pick.kind}_${pick.seq}`;

    this.forEachPlaceableMaterial(owner, (mat) => {
      if (!this.suggestedMarkerMaterialBaseline.has(mat)) {
        this.suggestedMarkerMaterialBaseline.set(mat, {
          diffuse: mat.diffuseColor.clone(),
          emissive: mat.emissiveColor.clone(),
        });
      }
      mat.diffuseColor = color.clone();
      mat.emissiveColor = color.scale(0.7);
    });
    this.stampSuggestedInstallMeta(owner, pick);

    const root = new TransformNode(`suggest_beacon_${tag}`, scene);
    root.parent = owner;

    const beamMat = new StandardMaterial(`suggest_beam_mat_${tag}`, scene);
    beamMat.diffuseColor = Color3.Black();
    beamMat.specularColor = Color3.Black();
    beamMat.emissiveColor = color;
    beamMat.alpha = 0.32;
    beamMat.disableLighting = true;
    beamMat.backFaceCulling = false;

    const beamHeight = 6;
    const beam = MeshBuilder.CreateCylinder(
      `suggest_beam_${tag}`,
      { height: beamHeight, diameterTop: 0.08, diameterBottom: 0.45, tessellation: 24 },
      scene
    );
    beam.parent = root;
    beam.position.y = beamHeight / 2;
    beam.material = beamMat;
    beam.isPickable = false;

    const ringMat = new StandardMaterial(`suggest_ring_mat_${tag}`, scene);
    ringMat.diffuseColor = Color3.Black();
    ringMat.specularColor = Color3.Black();
    ringMat.emissiveColor = color;
    ringMat.disableLighting = true;
    ringMat.alpha = 0.9;

    const pinBaseDiameter = this.PLACEABLE_MARKER_BASE_RADIUS_M * 2;
    const ring = MeshBuilder.CreateTorus(
      `suggest_ring_${tag}`,
      { diameter: pinBaseDiameter * 1.15, thickness: 0.018, tessellation: 48 },
      scene
    );
    ring.parent = root;
    ring.position.y = 0.03;
    ring.material = ringMat;
    ring.isPickable = false;

    const label = this.createSuggestedLabel(
      tag,
      isBs ? `建議基站 ${pick.seq}` : `建議 RIS ${pick.seq}`,
      isBs ? '#FFB020' : '#E040FB',
      isBs ? '#1a1200' : '#ffffff'
    );
    label.parent = root;
    const labelBaseY = this.PLACEABLE_MARKER_STEM_HEIGHT_M + 0.6;
    label.position.y = labelBaseY + this.SUGGEST_LABEL_HEIGHT_M / 2;

    this.suggestedBeaconNodes.push(root);
    this.suggestedBeaconRings.push({ ring, mat: ringMat, phase: Math.random() * Math.PI * 2 });
    this.suggestedBeaconLabels.push({ plane: label, baseY: labelBaseY });
  }

  /** 字牌在畫面上的高度。貼圖字約佔高度的 59%，18px 時字體大約 11px。 */
  private readonly SUGGEST_LABEL_HEIGHT_M = 0.28;
  private readonly SUGGEST_LABEL_PX = 18;
  private suggestedBeaconLabels: { plane: Mesh; baseY: number }[] = [];

  private updateSuggestedLabelScale(): void {
    const camera = this.scene?.activeCamera;
    if (!camera || !this.engine) return;
    const fov = (camera as any).fov ?? 0.8;
    const renderH = Math.max(1, this.engine.getRenderHeight());
    for (const item of this.suggestedBeaconLabels) {
      const plane = item.plane;
      if (plane.isDisposed() || !plane.isEnabled()) continue;
      const parentScale = (plane.parent as TransformNode | null)?.absoluteScaling?.y || 1;
      const dist = Vector3.Distance(camera.globalPosition, plane.getAbsolutePosition());
      const worldPerPx = (2 * dist * Math.tan(fov / 2)) / renderH;
      const worldH = this.SUGGEST_LABEL_PX * worldPerPx;
      const s = worldH / (this.SUGGEST_LABEL_HEIGHT_M * parentScale);
      plane.scaling.set(s, s, s);
      plane.position.y = item.baseY + (this.SUGGEST_LABEL_HEIGHT_M * s) / 2;
    }
  }

  private createSuggestedLabel(tag: string, text: string, bg: string, fg: string): Mesh {
    const scene = this.scene!;
    const w = 1024;
    const h = 320;
    const tex = new DynamicTexture(`suggest_label_tex_${tag}`, { width: w, height: h }, scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, h);
    const r = 90;
    ctx.beginPath();
    ctx.moveTo(r, 8);
    ctx.lineTo(w - r, 8);
    ctx.arcTo(w - 8, 8, w - 8, r, r - 8);
    ctx.lineTo(w - 8, h - r);
    ctx.arcTo(w - 8, h - 8, w - r, h - 8, r - 8);
    ctx.lineTo(r, h - 8);
    ctx.arcTo(8, h - 8, 8, h - r, r - 8);
    ctx.lineTo(8, r);
    ctx.arcTo(8, 8, r, 8, r - 8);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.stroke();
    ctx.font = 'bold 190px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxTextW = w - 120;
    const measured = ctx.measureText(text).width;
    if (measured > maxTextW) {
      const size = Math.floor(190 * (maxTextW / measured));
      ctx.font = `bold ${size}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
    }
    ctx.lineWidth = 10;
    ctx.strokeStyle = fg === '#ffffff' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.35)';
    ctx.strokeText(text, w / 2, h / 2 + 8);
    ctx.fillStyle = fg;
    ctx.fillText(text, w / 2, h / 2 + 8);
    tex.update();

    const mat = new StandardMaterial(`suggest_label_mat_${tag}`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.disableLighting = true;
    mat.backFaceCulling = false;

    const labelH = this.SUGGEST_LABEL_HEIGHT_M;
    const plane = MeshBuilder.CreatePlane(
      `suggest_label_${tag}`,
      { width: labelH * (w / h), height: labelH },
      scene
    );
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    plane.renderingGroupId = 2;
    return plane;
  }

  private ensureSuggestedBeaconAnimation(): void {
    if (!this.scene || this.suggestedBeaconObserver || !this.suggestedBeaconRings.length) return;
    this.suggestedBeaconObserver = this.scene.onBeforeRenderObservable.add(() => {
      const t = performance.now() / 1000;
      for (const item of this.suggestedBeaconRings) {
        const p = ((t * 0.8 + item.phase) % 1 + 1) % 1;
        const s = 1 + p * 0.15;
        item.ring.scaling.set(s, 1, s);
        item.mat.alpha = 0.95 * (1 - p);
      }
      this.updateSuggestedLabelScale();
    });
  }

  private pickRandomSubset<T>(rows: T[]): T[] {
    if (rows.length <= 1) return rows.slice();
    const count = Math.max(1, Math.min(rows.length - 1, Math.ceil(rows.length / 2)));
    const copy = rows.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const swap = copy[i];
      copy[i] = copy[j];
      copy[j] = swap;
    }
    return copy.slice(0, count);
  }

  private randomSuggestedTxPowerDbm(): number {
    const snapshot = this.planningGoalSnapshot;
    const radio = snapshot?.duplexMode === 'FDD' ? snapshot?.fddConfig : snapshot?.tddConfig;
    const input = this.completeCalcResult?.input ?? this.lastCompleteCalcResult?.input;
    const range = input?.bsSetting?.txPowerRange;
    const toDbm = (v: unknown) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return NaN;
      return radio?.txPowerUnit === 'mW' ? (n > 0 ? 10 * Math.log10(n) : NaN) : n;
    };
    let min = radio ? toDbm(radio.txPowerMin) : NaN;
    let max = radio ? toDbm(radio.txPowerMax) : NaN;
    if (!Number.isFinite(min)) min = Array.isArray(range) ? Number(range[0]) : Number(input?.powerMinRange);
    if (!Number.isFinite(max)) max = Array.isArray(range) ? Number(range[1]) : Number(input?.powerMaxRange);
    if (!Number.isFinite(min)) min = 0;
    if (!Number.isFinite(max)) max = 10;
    if (max < min) {
      const swap = min;
      min = max;
      max = swap;
    }
    const value = min + Math.random() * (max - min);
    return Math.round(value * 10) / 10;
  }

  private forEachPlaceableMaterial(
    owner: TransformNode | AbstractMesh,
    visit: (mat: StandardMaterial) => void
  ): void {
    const meshes: AbstractMesh[] = [];
    if ((owner as AbstractMesh).material) meshes.push(owner as AbstractMesh);
    for (const child of owner.getChildMeshes?.(true) ?? []) meshes.push(child);
    for (const mesh of meshes) {
      if (mesh.material instanceof StandardMaterial) visit(mesh.material);
    }
  }

  private stampSuggestedInstallMeta(
    owner: TransformNode | AbstractMesh,
    pick: SuggestedInstallPick | null
  ): void {
    const patch = {
      suggestedInstall: !!pick,
      suggestedTxPower: pick?.txPowerDbm ?? null,
      suggestedPick: pick ?? null,
    };
    owner.metadata = { ...(owner.metadata ?? {}), ...patch };
    for (const mesh of owner.getChildMeshes?.(false) ?? []) {
      mesh.metadata = { ...(mesh.metadata ?? {}), ...patch };
    }
  }

  private setRegistryCategoryVisible(category: RegistryCategory, visible: boolean): void {
    let matchedCount = 0;
    for (const entry of this.sceneObjectRegistry.values()) {
      if (entry?.category !== category) continue;
      matchedCount += 1;
      try {
        entry.ownerNode?.setEnabled?.(visible);
      } catch {}
    }
      }

  private setUeVisible(visible: boolean): void {
    this.setRegistryCategoryVisible('ue', visible);
  }

  private setExistingBsVisible(visible: boolean): void {
    this.setRegistryCategoryVisible('existingBs', visible);
  }

  private setObserveZonesVisible(visible: boolean): void {
    this.setRegistryCategoryVisible('observe', visible);
  }

  private setCustomRegionsVisible(visible: boolean): void {
    this.setRegistryCategoryVisible('zone', visible);
  }

  private setObstaclesVisible(visible: boolean): void {
    this.setRegistryCategoryVisible('obstacle', visible);
  }

  onCoverageThresholdChange(threshold: string): void {
        const normalizedThreshold: CoverageFilter =
      threshold === 'rsrp_minus_120' || threshold === 'rsrp_minus_90' || threshold === 'sinr_15'
        ? threshold
        : 'rsrp_minus_120';

    this.coverageThreshold = normalizedThreshold;

    if (this.distMode !== 'coverage') {
      return;
    }

    this.rerenderHeatmapByCurrentControls();
  }

  private ensureCoverageOverlayRoot(): TransformNode {
    if (!this.coverageOverlayRoot) {
      this.coverageOverlayRoot = new TransformNode('coverage_overlay_root', this.scene);
    }
    return this.coverageOverlayRoot;
  }

  private disposeCoverageOverlay(): void {
    for (const entry of this.coverageOverlayMap.values()) {
      entry.mesh.dispose(false, true);
    }
    this.coverageOverlayMap.clear();

    if (this.coverageOverlayRoot) {
      this.coverageOverlayRoot.dispose(false, true);
      this.coverageOverlayRoot = null;
    }
  }

  private rebuildCoverageOverlay(): void {
    if (!this.scene) {
      return;
    }

    this.disposeCoverageOverlay();
    const root = this.ensureCoverageOverlayRoot();

    const antennas = this.scene.meshes.filter(mesh => mesh.metadata?.type === 'antenna');
    if (antennas.length === 0) {
      console.warn('[Coverage] no antennas for overlay');
      return;
    }

    const palette = ['#ff5f5f', '#5fd1ff', '#7bff7b', '#ffd45f', '#b48bff', '#ff8bd1'];

    const noiseAt = (seed: number): number => {
      const value = Math.sin(seed * 12.9898) * 43758.5453;
      const frac = value - Math.floor(value);
      return (frac - 0.5) * 2.0;
    };

    antennas.forEach((antenna, idx) => {
      
      const antennaPos = antenna.getAbsolutePosition();
      const disc = MeshBuilder.CreateDisc(
        `coverage_overlay_${antenna.uniqueId}`,
        { radius: 1, tessellation: 48 },
        this.scene
      );

      
      disc.parent = root;
      // 不要設定 rotation，CreateDisc 預設就是 XZ 平面
      disc.rotation.set(0, 0, 0);

      disc.position.set(antennaPos.x, (this.floorMesh?.getAbsolutePosition().y ?? 0) + 0.08, antennaPos.z);
      disc.isPickable = false;
      disc.renderingGroupId = 2;
      disc.alwaysSelectAsActiveMesh = true;

      
      disc.metadata = { ...(disc.metadata ?? {}), type: 'coverage_overlay' };

      const material = new StandardMaterial(`coverage_overlay_mat_${antenna.uniqueId}`, this.scene);
      material.disableLighting = true;
      material.alpha = 0.28;
      material.backFaceCulling = false;
      material.diffuseColor = Color3.FromHexString(palette[idx % palette.length]);
      material.emissiveColor = Color3.FromHexString(palette[idx % palette.length]);
      material.transparencyMode = Material.MATERIAL_ALPHABLEND;
      material.zOffset = -2;
      material.transparencyMode = Material.MATERIAL_ALPHABLEND;
      material.zOffset = -4;                 // 更強的「浮到前面」
      material.forceDepthWrite = false;      // 不要寫 depth（避免把自己或別人吃掉）


      disc.material = material;
      disc.renderingGroupId = 2;             // 確保比地面晚畫
      disc.alwaysSelectAsActiveMesh = true;  // 避免被 cull

      const floorY = this.floorMesh?.getAbsolutePosition().y ?? 0;
      disc.position.y = floorY + 0.15;  // 0.08 -> 0.15 (更保險)

      
      const noiseSeed = antenna.uniqueId || idx + 1;
      const rsrpRep = -80 - idx * 12 + noiseAt(noiseSeed) * 1.5;
      const sinrRep = 22 - idx * 4 + noiseAt(noiseSeed + 31) * 0.8;

      this.coverageOverlayMap.set(String(antenna.uniqueId), { mesh: disc, rsrpRep, sinrRep });
    });
  }

  private applyCoverageThreshold(): void {
    const threshold = this.coverageThreshold;
    let radius = 350;

    if (threshold === 'rsrp_minus_90') {
      radius = 220;
    }

    if (threshold === 'sinr_15') {
      radius = 140;
    }

    for (const entry of this.coverageOverlayMap.values()) {
      const meetsRsrp120 = entry.rsrpRep >= -120;
      const meetsRsrp90 = entry.rsrpRep >= -90;
      const meetsSinr15 = entry.sinrRep >= 15;

      let visible = meetsRsrp120;
      if (threshold === 'rsrp_minus_90') {
        visible = meetsRsrp90;
      }
      if (threshold === 'sinr_15') {
        visible = meetsSinr15;
      }

      entry.mesh.scaling.x = radius;
      entry.mesh.scaling.z = radius;
      entry.mesh.setEnabled(visible);
    }

    
    this.coverageOverlayMap.forEach((entry, key) => {
          });

  }

  onDynamicRangeChange(range: any): void {
        if (this.distMode === 'coverage') {
      return;
    }

    // 使用者手動確認範圍：不要被 backend 抽取範圍蓋回
    this.allowHeatmapExtractedRangeSync = false;

    const min = Number(range?.min);
    const max = Number(range?.max);

    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      console.warn('[Banner] 動態範圍參數無效:', range);
      return;
    }

    this.committedRangeByMode[this.distMode] = { min, max };
    this.bannerDynamicRange = { min, max };
    this.hideHeatmapTooltip();
    this.clearHeatmapRenderCache();
    this.rerenderHeatmapByCurrentControls();
  }

  private rerenderHeatmapByCurrentControls(): void {
    if (!this.completeCalcResult) return;

    
    void this.requestHeatmapRerender('mode');
  }

  private async requestHeatmapRerender(reason: 'mode' | 'confirm' | 'coverage-threshold'): Promise<void> {
    void reason;
    this.showPlotlyHeatmapPlaneAndColorbar();
    if (this.distMode === 'coverage') {
      this.hidePlotlyColorbarOnly();
    }

    if (this.distMode === 'coverage') {
      this.heatmapMinValue = 0;
      this.heatmapMaxValue = 1;
    } else {
      const range = this.committedRangeByMode[this.distMode] ?? this.committedRangeByMode.rsrp;
      this.heatmapMinValue = range.min;
      this.heatmapMaxValue = range.max;
    }

    await this.runPlotlyHeatmapFlow();
    // Colorbar updates only from commitColorbarSnapshotForMode after heatmap/cache success
  }

  // ===== [HEATMAP:PLANE_CREATION] =====
  // 目的：建立與管理熱力圖平面 Mesh
  // 邏輯：
  //   1. 建立平面大小與 floorMesh 一致
  //   2. 設定 metadata.type = 'heatmap' 以供識別
  //   3. 設定 isPickable = false 防止干擾滑鼠點擊
  //   4. 位置設定在 sliceHeight 高度
  //   5. 建立半透明材質（alpha = 0.7）
  // =====================================================
  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private ensureHeatmapPlane(): void {
    const scene = this.scene;
    if (!scene || !this.floorMesh) {
      console.warn('[HeatmapPlane] abort: scene or floorMesh missing');
      return;
    }

    // ✅ 取得 floorMesh 的 world space 邊界資訊，以確定平面大小
    const bb = this.floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    
    const sizeX = Math.abs(max.x - min.x);
    const sizeZ = Math.abs(max.z - min.z);

    // ✅ 若平面不存在，才建立一次；存在則只更新位置和尺寸
    if (!this.heatmapPlane) {
      this.heatmapPlane = MeshBuilder.CreateGround(
        'heatmap_plane',
        { width: sizeX, height: sizeZ, subdivisions: 10 },
        scene
      );

      // ✅ 安全設定 2：設定 metadata，以供後續識別
      (this.heatmapPlane as any).metadata = {
        type: 'heatmap',
        purpose: 'signal_visualization',
        isPickable: false
      };

      // ✅ 安全設定 3：防止平面干擾滑鼠點擊（關鍵！）
      this.heatmapPlane.isPickable = false;

      // ✅ 避免深度遮擋：提高渲染順序
      this.heatmapPlane.renderingGroupId = 2;

      // ✅ 建立材質並設定為純發射光模式（避免白色過曝和網格線）
      const heatmapMaterial = new StandardMaterial('heatmap_material', scene);
      
      // 設定顏色為純黑（由紋理完全控制）
      heatmapMaterial.diffuseColor = Color3.Black();
      heatmapMaterial.emissiveColor = Color3.Black();
      heatmapMaterial.specularColor = Color3.Black();  // 禁用鏡面反射
      heatmapMaterial.ambientColor = Color3.Black();   // 禁用環境光反射
      
      // 禁用照明，避免環境光干擾
      heatmapMaterial.disableLighting = true;
      
      // 移除網格線
      heatmapMaterial.wireframe = false;
      
      // 雙面渲染
      heatmapMaterial.backFaceCulling = false;
      
      // 半透明
      heatmapMaterial.alpha = 0.85;
      
      // ✅ 禁用深度寫入以確保可見性
      (heatmapMaterial as any).disableDepthWrite = true;
      
      // ✅ 確保只用一張 DynamicTexture（首次建立）
      if (!this.heatmapDynTexture) {
        this.heatmapDynTexture = new DynamicTexture(`heatmap_dyn_tex`, this.heatmapTexW, scene);
      }
      heatmapMaterial.emissiveTexture = this.heatmapDynTexture;
      
      this.heatmapPlane.material = heatmapMaterial;
    } else {
      // ✅ 平面已存在，只更新位置和尺寸（重用模式）
      this.heatmapPlane.scaling.x = sizeX / 1; // normalize to 1
      this.heatmapPlane.scaling.z = sizeZ / 1;
    }

    // ✅ 安全設定 1：設定中心位置與地面一致（每次都更新，確保跟隨切面高度）
    this.heatmapPlane.position.x = (min.x + max.x) / 2;
    this.heatmapPlane.position.z = (min.z + max.z) / 2;
    this.heatmapPlane.position.y = this.heatmapSliceHeight;

      }

  private hidePlotlyHeatmapPlaneAndColorbar(): void {
    if (!this.heatmapPlane && this.scene) {
      const existing = this.scene.getMeshByName('plotly_heatmap_plane');
      if (existing) {
        this.heatmapPlane = existing as Mesh;
      }
    }

    if (this.heatmapPlane) {
      this.heatmapPlane.setEnabled(false);
    }

    const host = this.plotlyColorbarHostRef?.nativeElement;
    if (host) {
      host.style.display = 'none';
    }
  }

  private hidePlotlyColorbarOnly(): void {
        const host = this.plotlyColorbarHostRef?.nativeElement as HTMLElement | undefined;
    if (!host) return;
    host.style.display = 'none';
    host.innerHTML = '';
  }

  private showHeatmapPlaneOnly(): void {
    if (!this.heatmapPlane && this.scene) {
      const existing = this.scene.getMeshByName('plotly_heatmap_plane');
      if (existing) {
        this.heatmapPlane = existing as Mesh;
      }
    }

    if (this.heatmapPlane) {
      this.heatmapPlane.setEnabled(true);
    }
  }

  private showPlotlyHeatmapPlaneAndColorbar(): void {
    this.showHeatmapPlaneOnly();
    const host = this.plotlyColorbarHostRef?.nativeElement;
    if (host) {
            host.style.display = 'block';
    }
  }

  private showPlotlyColorbarHost(): void {
        const host = this.plotlyColorbarHostRef?.nativeElement as HTMLElement | undefined;
    if (!host) return;
    host.style.display = 'block';
  }

  private renderPlotlyColorbar(): void {
        const host = this.plotlyColorbarHostRef?.nativeElement;
    if (!host) {
      return;
    }

    if (this.distMode === 'coverage') {
            host.style.display = 'none';
      return;
    }

    this.showPlotlyColorbarHost();

    let min: number;
    let max: number;
    let title: string;
    let colorscale: any;

    if (this.currentRenderedColorbarState) {
      const s = this.currentRenderedColorbarState;
      min = s.min;
      max = s.max;
      title = s.title;
      colorscale =
        s.colorscale ??
        this.DIST_MODE_META[s.mode as keyof typeof this.DIST_MODE_META]?.colorscale;
          } else {
      const meta = this.DIST_MODE_META[this.distMode];
      const range = this.committedRangeByMode[this.distMode];
      if (!meta || !range) {
        console.warn('[HEATMAP][COLORBAR] fallback aborted: missing meta/range', {
          distMode: this.distMode,
        });
        return;
      }
      min = range.min;
      max = range.max;
      title =
        this.distMode === 'sinr' && this.resultProtocol === 'Wi-Fi' ? 'SNR (dB)' : meta.title;
      colorscale = meta.colorscale;
          }

    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      if (this.DEBUG_HEATMAP) {
        console.warn('[HEATMAP][COLORBAR] skip render: invalid range', { min, max, distMode: this.distMode });
      }
      return;
    }

    const trace: any = {
      type: 'scatter',
      mode: 'markers',
      x: [0],
      y: [0],
      marker: {
        size: 0.001,
        color: [min],
        cmin: min,
        cmax: max,
        colorscale,
        showscale: true,
        colorbar: {
          thickness: 18, // 色條本體寬度（px），調大會更粗
          len: 0.6, // 色條佔容器高度比例（0~1）
          x: 0.55, // 色條在容器內的水平位置（0=最左，1=最右）
          xanchor: 'center', // x 的對齊基準：left | center | right
          y: 0.5, // 垂直置中（0=最下，1=最上）
          yanchor: 'middle',
          outlinewidth: 0, // 色條外框（0=不顯示外框）
          title: {
            text: title,
            font: { size: 10, color: '#ffffff' },
            side: 'right',
          },
          tickfont: { size: 8, color: '#ffffff' }, // 刻度文字大小（px）// 刻度文字顏色（白色，適合深色背景）
        }
      },
      hoverinfo: 'skip',
    };

    const layout: any = {
      margin: { l: 8, r: 8, t: 8, b: 8 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      xaxis: { visible: false, fixedrange: true },
      yaxis: { visible: false, fixedrange: true },
      showlegend: false,
    };

    const config: any = {
      staticPlot: true,
      displayModeBar: false,
      responsive: true,
    };

    const plotly = Plotly as any;
    if (!plotly?.newPlot) {
      return;
    }

    host.style.display = 'block';
    if (this.DEBUG_HEATMAP) {
                }

    if (typeof plotly.purge === 'function') {
      plotly.purge(host);
    }
    host.innerHTML = '';

    
    const plotResult = plotly.newPlot(host, [trace], layout, config);

    const scheduleResize = (): void => {
      requestAnimationFrame(() => {
        if (plotly.Plots?.resize) {
          plotly.Plots.resize(host);
        }
      });
    };

    if (plotResult && typeof plotResult.then === 'function') {
      void plotResult.then(scheduleResize);
    } else {
      scheduleResize();
    }
  }

  private refreshColorbarFromHeatmapState(): void {
    if (!this.isSimulationDone) return;
    this.renderPlotlyColorbar();
  }

  // ===== [HEATMAP:TEXTURE_RENDERING] =====
  // 目的：更新熱力圖紋理，將 gridDataBuffer 數值轉換為顏色
  // 邏輯：
  //   1. 建立黑色背景動態紋理
  //   2. 遍歷 gridDataBuffer 取得 SINR/RSRP 值
  //   3. 使用精確座標對齊：(point - floorMin) / floorSize
  //   4. 使用 context.fillRect 繪製像素
  //   5. 套用紋理到發射貼圖（禁用照明）
  // =====================================================
  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private updateHeatmapTexture(): void {
    if (!this.heatmapPlane || !this.gridDataBuffer || !this.simulationGrid.length) {
      console.warn('[HeatmapTexture] abort: missing plane, buffer, or grid');
      return;
    }

    const scene = this.scene;
    if (!scene) return;

    // ✅ 確保 DynamicTexture 已建立
    if (!this.heatmapDynTexture) {
      this.ensureHeatmapPlane();
    }

    if (!this.heatmapDynTexture) {
      console.error('[HeatmapTexture] abort: cannot ensure heatmapDynTexture');
      return;
    }

    const dyn = this.heatmapDynTexture;
    const texW = this.heatmapTexW;
    const texH = this.heatmapTexH;
    const ctx = dyn.getContext();

    // ✅ 每次更新都先清空 canvas
    ctx.clearRect(0, 0, texW, texH);

    // 步驟 1：計算本次 values 的 min/max
    let minVal = Number.POSITIVE_INFINITY;
    let maxVal = Number.NEGATIVE_INFINITY;

    for (const val of this.gridDataBuffer) {
      if (val > -Infinity && !isNaN(val)) {
        minVal = Math.min(minVal, val);
        maxVal = Math.max(maxVal, val);
      }
    }

    // ✅ 動態值域映射，加 clamp 以避免極端值
    const clampMin = -140;
    const clampMax = -30;

    minVal = Math.max(minVal, clampMin);
    maxVal = Math.min(maxVal, clampMax);

    // 若 maxVal - minVal 太小，fallback 到預設範圍
    if (maxVal - minVal < 1e-6) {
      minVal = clampMin;
      maxVal = clampMax;
    }

    
    // 步驟 2：取得地板邊界，確保座標對齐
    // ✅ 使用 world space bounding box 確保座標一致
    const bb = this.floorMesh!.getBoundingInfo().boundingBox;
    const floorMinX = bb.minimumWorld.x;
    const floorMinZ = bb.minimumWorld.z;
    const floorMaxX = bb.maximumWorld.x;
    const floorMaxZ = bb.maximumWorld.z;
    
    const sizeX = floorMaxX - floorMinX;
    const sizeZ = floorMaxZ - floorMinZ;

    
    // 步驟 4：遍歷 gridDataBuffer 並繪製顏色
    let coloredPixels = 0;
    let firstGridPoint: { index: number; worldCoord: Vector3; texCoord: { x: number; y: number }; color: string } | null = null;

    // --- DBG-HM: strongest point tracking ---
    let dbgStrongestValue = Number.NEGATIVE_INFINITY;
    let dbgStrongestPoint: Vector3 | null = null;
    // --- end DBG ---

    for (let i = 0; i < this.gridDataBuffer.length; i++) {
      const point = this.simulationGrid[i];
      const value = this.gridDataBuffer[i];

      // 跳過無效值
      if (value <= -Infinity || isNaN(value)) {
        continue;
      }

      // --- DBG-HM: track strongest point ---
      if (value > dbgStrongestValue) {
        dbgStrongestValue = value;
        dbgStrongestPoint = point.clone();
      }
      // --- end DBG ---

      // 正規化到 [0, 1]
      let normalized = (value - minVal) / (maxVal - minVal);
      normalized = Math.max(0, Math.min(1, normalized)); // 夾限到 [0, 1]

      // 取得顏色（藍→紅 漸層）
      const color = this.getHeatmapColor(normalized);

      // ✅ 驗證顏色格式
      if (!/^#[0-9A-F]{6}$/i.test(color)) {
        console.warn('[HeatmapTexture] 無效顏色代碼:', color, '在格點', i);
        continue;
      }

      // ✅ 精確座標對齊：使用 (point - floorMin) / floorSize
      // 這確保世界座標與紋理像素精確對應
      const normX = (point.x - floorMinX) / sizeX;
      const normZ = (point.z - floorMinZ) / sizeZ;

      // 轉換為紋理像素座標
      const texX = Math.round(normX * (texW - 1));
      const texY = Math.round(normZ * (texH - 1));

      // 邊界檢查
      if (texX < 0 || texX >= texW || texY < 0 || texY >= texH) {
        continue;
      }

      // ✅ 記錄第一個格點以供調試
      if (!firstGridPoint) {
        firstGridPoint = {
          index: i,
          worldCoord: point.clone(),
          texCoord: { x: texX, y: texY },
          color: color
        };
      }

      // ✅ 繪製像素：使用 5x5 區域以完全填滿格點間隙，呈現平滑漸層
      // 注意：fillRect(x, y, w, h) 中 x,y 為左上角，w,h 為寬度和高度
      // 為了在座標附近繪製，我們偏移 -2 使點成為中心
      ctx.fillStyle = color;
      ctx.fillRect(texX - 2, texY - 2, 5, 5);
      coloredPixels++;
    }

    // ✅ 輸出第一個格點的調試信息
    
    
    // --- DBG-HM: 繪製最強點標記 (ENHANCED VISIBILITY) ---
    try {
      if (dbgStrongestPoint && this.floorMesh) {
        const bb = this.floorMesh.getBoundingInfo().boundingBox;
        const min = bb.minimumWorld;
        const max = bb.maximumWorld;

        const sizeX = Math.max(1e-6, max.x - min.x);
        const sizeZ = Math.max(1e-6, max.z - min.z);

        const nx = (dbgStrongestPoint.x - min.x) / sizeX;
        const nz = (dbgStrongestPoint.z - min.z) / sizeZ;

        const tx = Math.round(nx * (texW - 1));
        const ty = Math.round(nz * (texH - 1));

        // 先繪製黑色十字（底層，更寬更長以確保可見）
        ctx.fillStyle = 'rgba(0, 0, 0, 1.0)';
        ctx.fillRect(tx - 13, ty - 2, 25, 5);  // 水平線：長 25px，寬 5px
        ctx.fillRect(tx - 2, ty - 13, 5, 25);  // 垂直線：長 25px，寬 5px

        // 再繪製紫色十字（頂層，相同位置覆蓋，但顏色明亮）
        ctx.fillStyle = 'rgba(180, 0, 255, 1.0)';
        ctx.fillRect(tx - 13, ty - 2, 25, 5);
        ctx.fillRect(tx - 2, ty - 13, 5, 25);

              }
    } catch (e) {
      console.warn('[DBG-HM] 最強點標記繪製失敗', e);
    }
    // --- end DBG ---

    // --- DBG-HM: mark antenna projection on heatmap texture (temporary) ---
    try {
      const scene = this.scene;
      if (scene) {
        const nodes = this.p2_collectSignalNodes(scene);
        const antenna = nodes?.antennas?.[0] ?? null;

        if (antenna && this.floorMesh) {
          const bb = this.floorMesh.getBoundingInfo().boundingBox;
          const min = bb.minimumWorld;
          const max = bb.maximumWorld;

          const sizeX = Math.max(1e-6, max.x - min.x);
          const sizeZ = Math.max(1e-6, max.z - min.z);

          const ap = antenna.getAbsolutePosition?.() ?? antenna.position;

          const nx = (ap.x - min.x) / sizeX;
          const nz = (ap.z - min.z) / sizeZ;

          const tx = Math.round(nx * (texW - 1));
          const ty = Math.round(nz * (texH - 1));

          // draw white cross
          ctx.fillStyle = 'rgba(255,255,255,1.0)';
          ctx.fillRect(tx - 6, ty - 1, 13, 3);
          ctx.fillRect(tx - 1, ty - 6, 3, 13);

                  }
      }
    } catch (e) {
      console.warn('[DBG-HM] antenna mark failed', e);
    }
    // --- end DBG-HM ---

    // ✅ 步驟 4.5：明確刷新紋理（force = true 強制更新）
    this.heatmapDynTexture.update(true);

    // 步驟 5：套用紋理到平面材質（發射光模式）
    const heatmapMaterial = this.heatmapPlane.material as StandardMaterial;
    if (heatmapMaterial) {
      // ✅ 確保顏色完全由紋理控制（不受光線影響）
      heatmapMaterial.emissiveTexture = this.heatmapDynTexture;
      heatmapMaterial.emissiveColor = Color3.Black();
      heatmapMaterial.diffuseColor = Color3.Black();
      heatmapMaterial.specularColor = Color3.Black();
      heatmapMaterial.ambientColor = Color3.Black();
      heatmapMaterial.disableLighting = true;
      heatmapMaterial.wireframe = false;
      heatmapMaterial.alpha = 0.85;
      
          }

      }

  // ===== [HEATMAP:COLOR_MAPPING] =====
  // 目的：根據正規化值或 RSRP 取得顏色（藍→紅 漸層）
  // =====================================================
  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private getHeatmapColor(rsrp: number, minVal: number, maxVal: number): { r: number; g: number; b: number };
  private getHeatmapColor(normalized: number): string;
  private getHeatmapColor(valueOrNormalized: number, minVal?: number, maxVal?: number): { r: number; g: number; b: number } | string {
    // 若傳入 3 個參數，進行重載：計算 normalized 後轉換為 RGB
    if (minVal !== undefined && maxVal !== undefined) {
      const normalized = (valueOrNormalized - minVal) / (maxVal - minVal);
      const clamped = Math.max(0, Math.min(1, normalized));

      // 藍 → 綠 → 紅 漸層
      let r = 0, g = 0, b = 0;
      if (clamped < 0.5) {
        // 藍 → 綠
        b = 255 * (1 - clamped * 2);
        g = 255 * (clamped * 2);
      } else {
        // 綠 → 紅
        g = 255 * (1 - (clamped - 0.5) * 2);
        r = 255 * ((clamped - 0.5) * 2);
      }

      return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
    }

    // 單參數：原有邏輯，返回 hex 字符串
    const normalized = valueOrNormalized;
    // 藍 → 綠 → 紅 漸層
    // 0.0: 藍色 (#0000FF)
    // 0.5: 綠色 (#00FF00)  
    // 1.0: 紅色 (#FF0000)
    
    let r = 0;
    let g = 0;
    let b = 0;

    if (normalized < 0.5) {
      // 藍 → 綠
      const t = normalized * 2; // 0-1
      r = 0;
      g = Math.round(t * 255);
      b = Math.round((1 - t) * 255);
    } else {
      // 綠 → 紅
      const t = (normalized - 0.5) * 2; // 0-1
      r = Math.round(t * 255);
      g = Math.round((1 - t) * 255);
      b = 0;
    }

    // 轉換為十六進制顏色字串
    const toHex = (val: number) => val.toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  // ===== [HEATMAP:POINTER_TRACKING] =====
  // 目的：處理滑鼠移動時的 Tooltip 更新，並支援 2 秒 Hover 延遲
  // 邏輯：
  //   1. 監聽 scene.onPointerObservable 的 POINTERMOVE
  //   2. 計算滑鼠在世界座標中的射線
  //   3. 投影到 simulationGrid，找出最近的格點
  //   4. 若滑鼠位置變化 < 0.5m，啟動 2 秒延遲計時器
  //   5. 延遲後才顯示 Tooltip，移動則立即隱藏
  // =====================================================
  private removeHeatmapPointerTracking(): void {
    const scene = this.scene;
    if (!scene) return;

    if ((this as any).__heatmapPointerObserver) {
      scene.onPointerObservable.remove((this as any).__heatmapPointerObserver);
      (this as any).__heatmapPointerObserver = null;
    }
  }

  private removePlotlyHeatmapPointerTracking(): void {
    const scene = this.scene;
    if (!scene) return;

    if ((this as any).__plotlyHeatmapPointerObserver) {
      scene.onPointerObservable.remove((this as any).__plotlyHeatmapPointerObserver);
      (this as any).__plotlyHeatmapPointerObserver = null;
    }

    const leaveHandler = (this as any).__plotlyHeatmapCanvasLeaveHandler as
      | ((ev: Event) => void)
      | null
      | undefined;
    const canvas = scene.getEngine()?.getRenderingCanvas?.() ?? null;
    if (leaveHandler && canvas) {
      canvas.removeEventListener('mouseleave', leaveHandler);
    }
    (this as any).__plotlyHeatmapCanvasLeaveHandler = null;
  }

  /** 離開結果模式時：隱藏 tooltip 並卸載 hover 狀態與指標監聽 */
  private teardownHeatmapHoverUi(): void {
    this.hideHeatmapTooltip();
    this.clearHoverTimer();
    this.removePlotlyHeatmapPointerTracking();
    this.removeHeatmapPointerTracking();
    this.plotlyHoverMeta = null;
    this.plotlyHoverZ = null;
    this.plotlyLastHoverGridIndex = -1;
    this.lastHoverPoint = null;
    this.lastHoverGridIndex = -1;
    this.tooltipVisible = false;
  }

  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private setupHeatmapPointerTracking(): void {
    const scene = this.scene;
    if (!scene) {
      console.warn('[HeatmapPointer] abort: scene missing');
      return;
    }

    // 移除舊的觀察者（若存在）
    if ((this as any).__heatmapPointerObserver) {
      scene.onPointerObservable.remove((this as any).__heatmapPointerObserver);
    }

    // 新增 POINTERMOVE 觀察者
    (this as any).__heatmapPointerObserver = scene.onPointerObservable.add((pointerInfo) => {
      if (pointerInfo.type !== PointerEventTypes.POINTERMOVE) return;
      // Plotly heatmap uses a dedicated observer; avoid fighting over tooltip state.
      if ((this as any).__plotlyHeatmapPointerObserver) return;

      const ev = pointerInfo.event as PointerEvent;
      this.lastMouseClient = { x: ev.clientX, y: ev.clientY };

      const camera = scene.activeCamera;
      if (!camera) return;

      const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, Matrix.Identity(), camera);

      const t = (this.heatmapSliceHeight - ray.origin.y) / ray.direction.y;
      if (t < 0) {
        // 交點在射線反向，隱藏 Tooltip
        this.clearHoverTimer();
        this.tooltipVisible = false;
        return;
      }

      const intersectionPoint = ray.origin.add(ray.direction.scale(t));

      // 尋找最近的格點
      let closestIndex = -1;
      let closestDistance = Infinity;

      for (let i = 0; i < this.simulationGrid.length; i++) {
        const gridPoint = this.simulationGrid[i];
        // 只比較 X-Z 平面距離（忽略 Y）
        const dx = gridPoint.x - intersectionPoint.x;
        const dz = gridPoint.z - intersectionPoint.z;
        const distance = Math.sqrt(dx * dx + dz * dz);

        if (distance < closestDistance) {
          closestDistance = distance;
          closestIndex = i;
        }
      }

      // 若找到格點且距離合理（1m 內）
      if (closestIndex >= 0 && closestDistance < 1.0) {
        const gridPoint = this.simulationGrid[closestIndex];

        // ✅ 檢查滑鼠是否移動超過門檻（0.2m）
        if (this.lastHoverPoint && this.lastHoverGridIndex === closestIndex) {
          const hoverDistance = Vector3.Distance(this.lastHoverPoint, intersectionPoint);
          
          if (hoverDistance > this.HOVER_DISTANCE_THRESHOLD) {
            // 移動超過門檻，清空計時器並重設位置
            this.clearHoverTimer();
            this.lastHoverPoint = intersectionPoint.clone();
            this.lastHoverGridIndex = closestIndex;
            this.tooltipVisible = false;
            
            // 啟動新的計時器
            this.startHoverTimer(closestIndex, intersectionPoint);
          }
          // 否則繼續等待計時器完成
        } else if (this.lastHoverGridIndex !== closestIndex) {
          // 懸停的格點改變了，重設計時器
          this.clearHoverTimer();
          this.lastHoverPoint = intersectionPoint.clone();
          this.lastHoverGridIndex = closestIndex;
          this.tooltipVisible = false;
          
          // 啟動新的計時器
          this.startHoverTimer(closestIndex, intersectionPoint);
        } else {
          // 首次進入該位置，記錄位置並啟動計時器
          this.lastHoverPoint = intersectionPoint.clone();
          this.lastHoverGridIndex = closestIndex;
          this.startHoverTimer(closestIndex, intersectionPoint);
        }

        const maxX = window.innerWidth - 260;
        const maxY = window.innerHeight - 160;

        this.tooltipPosition = {
          x: Math.min(this.lastMouseClient.x, maxX),
          y: Math.min(this.lastMouseClient.y, maxY)
        };
      } else {
        // 無有效格點，隱藏 Tooltip 並清空計時器
        this.clearHoverTimer();
        this.tooltipVisible = false;
        this.lastHoverPoint = null;
        this.lastHoverGridIndex = -1;
      }
    });

      }

  /** Ray–plane intersection at heatmap slice height → continuous world X/Z (no mesh-pick snapping). */
  private intersectHeatmapPlaneXZ(scene: Scene): { x: number; z: number } | null {
    const meta = this.plotlyHoverMeta;
    const camera = scene.activeCamera;
    if (!meta || !camera) return null;

    const ray = scene.createPickingRay(
      scene.pointerX,
      scene.pointerY,
      Matrix.Identity(),
      camera
    );

    const sliceY = meta.sliceY ?? this.plotlyHeatmapSliceHeight ?? this.heatmapSliceHeight;
    const dy = ray.direction.y;
    if (Math.abs(dy) < 1e-8) return null;

    const t = (sliceY - ray.origin.y) / dy;
    if (!Number.isFinite(t) || t < 0) return null;

    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;

    if (x < meta.min.x || x > meta.max.x || z < meta.min.z || z > meta.max.z) {
      return null;
    }

    return { x, z };
  }

  private buildHeatmapTooltipScreenPos(clientX: number, clientY: number): { x: number; y: number } {
    const offset = 12;
    const reserve = this.coordInputMode === 'gps' ? 420 : 260;
    return {
      x: Math.min(clientX + offset, Math.max(8, window.innerWidth - reserve)),
      y: Math.min(clientY + offset, window.innerHeight - 160),
    };
  }

  private pushHeatmapTooltip(patch: {
    visible: boolean;
    screenX?: number;
    screenY?: number;
    tooltipKind?: 'heatmap' | 'bs' | 'antenna' | 'ue' | 'ris';
    ueContentKind?: 'quality' | 'coverage' | 'strength' | 'rate' | null;
    positionX?: number;
    positionY?: number;
    positionZ?: number;
    value?: number;
    unit?: string;
    valueLabel?: string;
    connectionTarget?: string;
    objectName?: string;
    txPower?: number | null;
    txPowerUnit?: string;
    signalQuality?: number | null;
    latency?: number | null;
    risName?: string;
    profileName?: string;
    insHorizontal?: number | null;
    insVertical?: number | null;
  }): void {
    this.ngZone.run(() => {
      const prev = this.heatmapTooltip();
      const next = {
        visible: patch.visible,
        screenX: patch.screenX ?? prev.screenX,
        screenY: patch.screenY ?? prev.screenY,
        tooltipKind: patch.tooltipKind ?? prev.tooltipKind,
        ueContentKind:
          patch.ueContentKind !== undefined ? patch.ueContentKind : prev.ueContentKind,
        positionX: patch.positionX ?? prev.positionX,
        positionY: patch.positionY ?? prev.positionY,
        positionZ: patch.positionZ ?? prev.positionZ,
        value: patch.value ?? prev.value,
        unit: patch.unit ?? prev.unit,
        valueLabel: patch.valueLabel ?? prev.valueLabel,
        connectionTarget: patch.connectionTarget ?? prev.connectionTarget,
        objectName: patch.objectName ?? prev.objectName,
        txPower: patch.txPower !== undefined ? patch.txPower : prev.txPower,
        txPowerUnit: patch.txPowerUnit ?? prev.txPowerUnit,
        signalQuality:
          patch.signalQuality !== undefined ? patch.signalQuality : prev.signalQuality,
        latency: patch.latency !== undefined ? patch.latency : prev.latency,
        risName: patch.risName ?? prev.risName,
        profileName: patch.profileName ?? prev.profileName,
        insHorizontal: patch.insHorizontal !== undefined ? patch.insHorizontal : prev.insHorizontal,
        insVertical: patch.insVertical !== undefined ? patch.insVertical : prev.insVertical,
      };
      this.heatmapTooltip.set(next);
      this.cdr.detectChanges();
      this.tooltipVisible = next.visible;
      this.tooltipPosition = { x: next.screenX, y: next.screenY };
      this.tooltipData = {
        positionX: next.positionX,
        positionZ: next.positionZ,
        value: next.value,
        unit: next.unit,
        valueLabel: next.valueLabel,
        connectionTarget: next.connectionTarget,
      };
    });
  }

  private hideHeatmapTooltip(): void {
    this.pushHeatmapTooltip({ visible: false });
  }

  /** 滑鼠移入側邊展開面板時關閉 hover，避免擋到面板內容。 */
  onOverlayPanelPointerEnter(): void {
    this.hideHeatmapTooltip();
  }

  /** Ground-plane mesh UV (0–1) from world XZ — matches plotly_heatmap_plane UV layout. */
  private worldXZToHeatmapMeshUv(
    meta: NonNullable<typeof this.plotlyHoverMeta>,
    worldX: number,
    worldZ: number
  ): { u: number; v: number } | null {
    const extentX = meta.max.x - meta.min.x;
    const extentZ = meta.max.z - meta.min.z;
    if (!Number.isFinite(extentX) || !Number.isFinite(extentZ) || extentX <= 0 || extentZ <= 0) {
      return null;
    }
    const u = (worldX - meta.min.x) / extentX;
    const v = (worldZ - meta.min.z) / extentZ;
    if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
      return null;
    }
    return { u, v };
  }

  /**
   * Map baked-texture mesh UV → z[j][i] continuous indices (inverse of Plotly PNG + flipV chain).
   *
   *   meshV  --vScale/vOffset-->  texV (PNG sample coord)
   *     flipV=true  : texV = 1 - meshV
   *     flipV=false : texV = meshV
   *
   *   texV  --Plotly layout-->  matrix row j
   *     reverseY=true  : z[0] at PNG top    → j_norm = texV
   *     reverseY=false : z[0] at PNG bottom → j_norm = 1 - texV
   */
  private heatmapMeshUvToMatrixFrac(
    meshU: number,
    meshV: number,
    meta?: NonNullable<typeof this.plotlyHoverMeta> | null
  ): { colFrac: number; rowFrac: number } {
    const flipV =
      meta?.textureFlipV ?? (window as any).__hmFlipV ?? false;
    const reverseY =
      meta?.plotlyReverseY ?? (window as any).__hmPlotlyReverseY ?? true;
    const texV = flipV ? 1 - meshV : meshV;
    const rowFrac = reverseY ? texV : 1 - texV;
    return { colFrac: meshU, rowFrac };
  }

  /** Ray-pick heatmap plane for mesh UV (preferred over analytic ray–plane for hover). */
  private intersectHeatmapPlaneUv(
    scene: Scene
  ): { u: number; v: number; x: number; z: number } | null {
    const pick = scene.pick(scene.pointerX, scene.pointerY, (mesh) =>
      this.isHeatmapPlaneMesh(mesh as AbstractMesh)
    );
    if (!pick?.hit || !pick.pickedPoint) return null;
    const uv = pick.getTextureCoordinates?.();
    if (!uv) return null;
    return { u: uv.x, v: uv.y, x: pick.pickedPoint.x, z: pick.pickedPoint.z };
  }

  /** Sample the same z matrix sent to Plotly at mesh UV. Coverage BS ids use nearest cell. */
  private sampleHeatmapValueAtUv(
    meta: NonNullable<typeof this.plotlyHoverMeta>,
    zmat: number[][],
    meshU: number,
    meshV: number,
    method: 'bilinear' | 'nearest' = 'bilinear'
  ): { i: number; j: number; value: number; linearIndex: number } | null {
    const colCount = Math.max(1, zmat[0]?.length ?? meta.nx);
    const rowCount = Math.max(1, zmat.length || meta.nz);
    const colMax = colCount - 1;
    const rowMax = rowCount - 1;

    const { colFrac, rowFrac } = this.heatmapMeshUvToMatrixFrac(meshU, meshV, meta);
    const colCont = colFrac * colMax;
    const rowCont = rowFrac * rowMax;

    if (method === 'nearest') {
      const i = Math.max(0, Math.min(colMax, Math.round(colCont)));
      const j = Math.max(0, Math.min(rowMax, Math.round(rowCont)));
      const v = zmat[j]?.[i];
      if (typeof v !== 'number' || Number.isNaN(v)) return null;
      return { i, j, value: v, linearIndex: j * colCount + i };
    }

    const rawI = Math.floor(colCont);
    const rawJ = Math.floor(rowCont);

    const readCell = (ii: number, jj: number): number | null => {
      const i = Math.max(0, Math.min(colMax, ii));
      const j = Math.max(0, Math.min(rowMax, jj));
      const v = zmat[j]?.[i];
      return typeof v === 'number' && !Number.isNaN(v) ? v : null;
    };

    const v00 = readCell(rawI, rawJ);
    if (v00 === null) return null;

    const fx = Math.max(0, Math.min(1, colCont - rawI));
    const fz = Math.max(0, Math.min(1, rowCont - rawJ));

    const v10 = readCell(rawI + 1, rawJ) ?? v00;
    const v01 = readCell(rawI, rawJ + 1) ?? v00;
    const v11 = readCell(rawI + 1, rawJ + 1) ?? v00;

    const value =
      (1 - fx) * (1 - fz) * v00 +
      fx * (1 - fz) * v10 +
      (1 - fx) * fz * v01 +
      fx * fz * v11;

    const i = Math.max(0, Math.min(colMax, rawI));
    const j = Math.max(0, Math.min(rowMax, rawJ));

    return {
      i,
      j,
      value,
      linearIndex: j * colCount + i,
    };
  }

  /** Sample heatmap matrix at world XZ (converts to mesh UV, then same path as baked PNG). */
  private sampleHeatmapValueAtWorld(
    meta: NonNullable<typeof this.plotlyHoverMeta>,
    zmat: number[][],
    worldX: number,
    worldZ: number,
    method: 'bilinear' | 'nearest' = 'bilinear'
  ): { i: number; j: number; value: number; linearIndex: number } | null {
    const uv = this.worldXZToHeatmapMeshUv(meta, worldX, worldZ);
    if (!uv) return null;
    return this.sampleHeatmapValueAtUv(meta, zmat, uv.u, uv.v, method);
  }

  private isHeatmapPlaneMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return false;
    const meshName = String(mesh.name ?? '');
    if (meshName === 'plotly_heatmap_plane' || meshName.includes('plotly_heatmap_plane')) {
      return true;
    }
    return (mesh as any)?.metadata?.type === 'heatmap';
  }

  private pickSceneObjectForHeatmapTooltip(scene: Scene): {
    kind: 'bs' | 'antenna' | 'ue' | 'ris';
    owner: TransformNode | AbstractMesh;
    pickedMesh: AbstractMesh;
  } | null {
    const pick = scene.pick(scene.pointerX, scene.pointerY, (mesh) => {
      if (!mesh?.isPickable || !mesh.isEnabled()) return false;
      if (this.isHeatmapPlaneMesh(mesh)) return false;
      const meta = (mesh as any)?.metadata ?? {};
      const t = meta.type;
      const suggested =
        (t === 'antenna_placeable' || t === 'ris_placeable') && meta.suggestedInstall === true;
      return t === 'antenna' || t === 'terminal' || suggested;
    });

    const pickedMesh = pick?.pickedMesh as AbstractMesh | undefined;
    if (!pickedMesh) return null;

    const owner =
      this.resolveSceneObjectOwner(pickedMesh as any) ??
      this.findContextOwnerViaParentWalk(pickedMesh, 6);
    if (!owner) return null;

    const meta = (pickedMesh as any)?.metadata ?? {};
    const type = meta.type;
    if (type === 'terminal') {
      return { kind: 'ue', owner, pickedMesh };
    }
    if (type === 'ris_placeable') {
      return { kind: 'ris', owner, pickedMesh };
    }
    if (type === 'antenna' || type === 'antenna_placeable') {
      const isChildAntenna =
        type === 'antenna' &&
        owner !== pickedMesh &&
        pickedMesh !== owner &&
        (owner as any)?.metadata?.type === 'antenna';
      return { kind: isChildAntenna ? 'antenna' : 'bs', owner, pickedMesh };
    }
    return null;
  }

  private resolveUeIndexFromSceneOwner(owner: TransformNode | AbstractMesh): number {
    const fieldRowId = (owner as any)?.metadata?.fieldRowId;
    const input = this.completeCalcResult?.input ?? this.lastCompleteCalcResult?.input;
    const ueList = Array.isArray(input?.ueList) ? input.ueList : [];
    if (!ueList.length) return -1;

    if (fieldRowId) {
      const storeRow = this.fieldDomainStore.snapshot.ueList?.find((r) => r.id === fieldRowId);
      const apiId = storeRow ? Number((storeRow as any)?.seq ?? (storeRow as any)?.apiId) : NaN;
      if (Number.isFinite(apiId)) {
        const idx = ueList.findIndex((u: any) => Number(u?.id ?? u?.ID) === apiId);
        if (idx >= 0) return idx;
      }
    }

    const pos = owner.getAbsolutePosition?.() ?? (owner as any).position;
    if (!pos) return -1;
    let bestIdx = -1;
    let bestDist = Infinity;
    ueList.forEach((ue: any, idx: number) => {
      const world = this.historyPositionToFloorRow(ue?.position).world;
      const dx = world.x - pos.x;
      const dz = world.z - pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestDist <= 2 ? bestIdx : -1;
  }

  private readHeatmapUeMetric(
    ueData: Record<string, unknown> | null,
    key: 'sinr' | 'rsrp' | 'snr' | 'rssi' | 'latency',
    index: number
  ): number | null {
    if (!ueData || index < 0) return null;
    const arr = ueData[key];
    if (!Array.isArray(arr) || index >= arr.length) return null;
    const v = arr[index];
    if (v == null || !Number.isFinite(Number(v))) return null;
    const num = Number(v);
    if ((key === 'sinr' || key === 'snr') && Math.abs(num + 1.889) < 0.01) return null;
    if ((key === 'rsrp' || key === 'rssi') && Math.abs(num + 140) < 0.01) return null;
    return num;
  }

  /** Wi-Fi: snr→sinr；5G: sinr→snr。 */
  private readUeSignalQuality(
    ueData: Record<string, unknown> | null,
    index: number
  ): number | null {
    const isWifi = this.resultProtocol === 'Wi-Fi';
    return isWifi
      ? this.readHeatmapUeMetric(ueData, 'snr', index) ??
          this.readHeatmapUeMetric(ueData, 'sinr', index)
      : this.readHeatmapUeMetric(ueData, 'sinr', index) ??
          this.readHeatmapUeMetric(ueData, 'snr', index);
  }

  /** Wi-Fi: rssi→rsrp；5G: rsrp→rssi。 */
  private readUeSignalStrength(
    ueData: Record<string, unknown> | null,
    index: number
  ): number | null {
    const isWifi = this.resultProtocol === 'Wi-Fi';
    return isWifi
      ? this.readHeatmapUeMetric(ueData, 'rssi', index) ??
          this.readHeatmapUeMetric(ueData, 'rsrp', index)
      : this.readHeatmapUeMetric(ueData, 'rsrp', index) ??
          this.readHeatmapUeMetric(ueData, 'rssi', index);
  }

  private resolveUeConnectionLabel(ueIdx: number): string {
    const isWifi = this.resultProtocol === 'Wi-Fi';
    const out = this.getActiveProtocolOutput();
    let arr: unknown = null;

    const ueConnection =
      out?.ueConnection && typeof out.ueConnection === 'object' ? out.ueConnection : null;
    if (ueConnection) {
      arr = isWifi
        ? (ueConnection.connectedApPerUe ?? ueConnection.connectedBsPerUe)
        : (ueConnection.connectedBsPerUe ?? ueConnection.connectedApPerUe);
    }
    if (!Array.isArray(arr) && out?.ueCon && typeof out.ueCon === 'object') {
      arr = out.ueCon.connectedBsPerUe;
    }
    if (!Array.isArray(arr)) {
      const ueData = this.getActiveProtocolHeatmapUe();
      arr = isWifi
        ? (ueData?.['connectedAp'] ?? ueData?.['connectedBs'])
        : (ueData?.['connectedBs'] ?? ueData?.['connectedAp']);
    }

    if (!Array.isArray(arr) || ueIdx < 0 || ueIdx >= arr.length) {
      return '未連線';
    }
    const raw = arr[ueIdx];
    if (raw == null || !Number.isFinite(Number(raw))) {
      return '未連線';
    }
    const id = Number(raw);
    return isWifi ? `AP ${id}` : `基站 ${id}`;
  }

  private resolveUeThroughputMbps(ueIdx: number, direction: 'dl' | 'ul'): number | null {
    if (ueIdx < 0) return null;
    const out = this.getActiveProtocolOutput();
    const perUe =
      out?.ueThroughput?.perUe && typeof out.ueThroughput.perUe === 'object'
        ? out.ueThroughput.perUe
        : null;
    const arr = perUe?.[direction];
    if (!Array.isArray(arr) || ueIdx >= arr.length) return null;
    const v = arr[ueIdx];
    if (v == null || !Number.isFinite(Number(v))) return null;
    return Number(v);
  }

  private resolveBsTxPowerFromOwner(owner: TransformNode | AbstractMesh): number | null {
    const suggested = Number((owner as any)?.metadata?.suggestedTxPower);
    if (Number.isFinite(suggested)) return suggested;

    const fieldRowId = (owner as any)?.metadata?.fieldRowId;
    if (fieldRowId) {
      const row =
        this.fieldDomainStore.snapshot.existingBs?.find((r) => r.id === fieldRowId) ??
        this.fieldDomainStore.snapshot.candidateBs?.find((r) => r.id === fieldRowId);
      if (row) {
        const p =
          (row as any)?.txPower ??
          (row as any)?.radioConfig?.txPower ??
          (row as any)?.params?.txPower;
        const n = Number(p);
        if (Number.isFinite(n)) return n;
      }
    }

    const pos = owner.getAbsolutePosition?.() ?? (owner as any).position;
    const input = this.completeCalcResult?.input ?? this.lastCompleteCalcResult?.input;
    if (!pos || !input) return null;

    const lists = [
      ...(Array.isArray(input?.bsList?.defaultBs) ? input.bsList.defaultBs : []),
      ...(Array.isArray(input?.apList?.defaultAp) ? input.apList.defaultAp : []),
    ];
    let best: number | null = null;
    let bestDist = Infinity;
    for (const bs of lists) {
      const world = this.historyPositionToFloorRow(bs?.position).world;
      const dx = world.x - pos.x;
      const dz = world.z - pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < bestDist) {
        bestDist = d;
        const p = Number(bs?.params?.txPower ?? bs?.txPower);
        best = Number.isFinite(p) ? p : null;
      }
    }
    return bestDist <= 2 ? best : null;
  }

  private buildObjectHeatmapTooltip(
    hit: { kind: 'bs' | 'antenna' | 'ue' | 'ris'; owner: TransformNode | AbstractMesh; pickedMesh: AbstractMesh },
    screen: { x: number; y: number }
  ): void {
    const abs =
      hit.owner.getAbsolutePosition?.() ??
      (hit.pickedMesh.getAbsolutePosition?.() ?? (hit.owner as any).position);
    const coords = this.heatmapTooltipCoordsFromWorld(
      abs?.x ?? 0,
      abs?.z ?? 0,
      abs?.y ?? 0
    );

    if (hit.kind === 'ue') {
      const ueIdx = this.resolveUeIndexFromSceneOwner(hit.owner);
      const ueData = this.getActiveProtocolHeatmapUe();
      const isWifi = this.resultProtocol === 'Wi-Fi';
      const mode = this.distMode;
      const latencyMs = this.readHeatmapUeMetric(ueData, 'latency', ueIdx);

      let ueContentKind: 'quality' | 'coverage' | 'strength' | 'rate' = 'quality';
      let valueLabel = isWifi ? '訊號品質(SNR)' : '訊號品質(SINR)';
      let unit = 'dB';
      let metric: number | null = this.readUeSignalQuality(ueData, ueIdx);
      let connectionTarget = '';

      if (mode === 'coverage') {
        ueContentKind = 'coverage';
        valueLabel = '連線對象';
        unit = '';
        metric = null;
        connectionTarget = this.resolveUeConnectionLabel(ueIdx);
      } else if (mode === 'rsrp') {
        ueContentKind = 'strength';
        valueLabel = isWifi ? '訊號強度(RSSI)' : '訊號強度(RSRP)';
        unit = 'dBm';
        metric = this.readUeSignalStrength(ueData, ueIdx);
      } else if (mode === 'ul_rate') {
        ueContentKind = 'rate';
        valueLabel = '上行傳輸速率';
        unit = 'Mbps';
        metric = this.resolveUeThroughputMbps(ueIdx, 'ul');
      } else if (mode === 'dl_rate') {
        ueContentKind = 'rate';
        valueLabel = '下行傳輸速率';
        unit = 'Mbps';
        metric = this.resolveUeThroughputMbps(ueIdx, 'dl');
      } else {
        // sinr（訊號品質）— 維持現有顯示
        ueContentKind = 'quality';
        valueLabel = isWifi ? '訊號品質(SNR)' : '訊號品質(SINR)';
        unit = 'dB';
        metric = this.readUeSignalQuality(ueData, ueIdx);
      }

      this.pushHeatmapTooltip({
        visible: true,
        screenX: screen.x,
        screenY: screen.y,
        tooltipKind: 'ue',
        ueContentKind,
        objectName: `終端 ${ueIdx >= 0 ? ueIdx + 1 : ''}`.trim(),
        ...coords,
        signalQuality: metric,
        latency: latencyMs,
        unit,
        valueLabel,
        value: metric ?? 0,
        connectionTarget,
        txPower: null,
      });
      return;
    }

    const suggestedPick = (hit.owner as any)?.metadata?.suggestedPick as SuggestedInstallPick | null;
    if (hit.kind === 'ris') {
      this.pushHeatmapTooltip({
        visible: true,
        screenX: screen.x,
        screenY: screen.y,
        tooltipKind: 'ris',
        ueContentKind: null,
        objectName: `建議 RIS 安裝位置 ${suggestedPick?.seq ?? ''}`.trim(),
        ...coords,
        risName: suggestedPick?.risName ?? '—',
        profileName: suggestedPick?.profileName ?? '—',
        insHorizontal: suggestedPick?.insHorizontal ?? null,
        insVertical: suggestedPick?.insVertical ?? null,
        txPower: null,
        unit: '',
        valueLabel: '',
        value: 0,
        connectionTarget: '',
        signalQuality: null,
        latency: null,
      });
      return;
    }

    const txPower = this.resolveBsTxPowerFromOwner(hit.owner);
    const suggested = (hit.owner as any)?.metadata?.suggestedInstall === true;
    this.pushHeatmapTooltip({
      visible: true,
      screenX: screen.x,
      screenY: screen.y,
      tooltipKind: hit.kind,
      ueContentKind: null,
      objectName: suggested
        ? `建議基站安裝位置 ${suggestedPick?.seq ?? ''}`.trim()
        : (hit.kind === 'antenna' ? '天線' : '基站'),
      ...coords,
      txPower,
      txPowerUnit: 'dBm',
      unit: '',
      valueLabel: '',
      value: 0,
      connectionTarget: '',
      signalQuality: null,
      latency: null,
    });
  }

  // ===== [PLOTLY_HEATMAP:POINTER_TRACKING] =====
  // Purpose: Hover tooltip on baked PNG heatmap plane (world -> grid -> z[][])
  private setupPlotlyHeatmapPointerTracking(): void {
    const scene = this.scene;
    if (!scene) return;

    this.removeHeatmapPointerTracking();
    this.removePlotlyHeatmapPointerTracking();

    const canvas = scene.getEngine()?.getRenderingCanvas?.() ?? null;
    if (canvas) {
      const onCanvasLeave = () => this.hideHeatmapTooltip();
      (this as any).__plotlyHeatmapCanvasLeaveHandler = onCanvasLeave;
      canvas.addEventListener('mouseleave', onCanvasLeave);
    }

    (this as any).__plotlyHeatmapPointerObserver = scene.onPointerObservable.add((pointerInfo) => {
      if (pointerInfo.type !== PointerEventTypes.POINTERMOVE) return;

      if (!this.isSimulationDone || this.isEditMode()) {
        this.hideHeatmapTooltip();
        return;
      }

      const ev = pointerInfo.event as PointerEvent;
      const screen = this.buildHeatmapTooltipScreenPos(ev.clientX, ev.clientY);

      const objectHit = this.pickSceneObjectForHeatmapTooltip(scene);
      if (objectHit) {
        this.buildObjectHeatmapTooltip(objectHit, screen);
        return;
      }

      const meta = this.plotlyHoverMeta;
      const zmat = this.plotlyHoverZ;
      if (!meta || !zmat) {
        this.hideHeatmapTooltip();
        return;
      }

      const planeUv = this.intersectHeatmapPlaneUv(scene);
      const world =
        planeUv ??
        this.intersectHeatmapPlaneXZ(scene);
      if (!world) {
        this.hideHeatmapTooltip();
        this.plotlyLastHoverGridIndex = -1;
        return;
      }

      const sampleMethod: 'bilinear' | 'nearest' =
        this.distMode === 'coverage' && this.coverageHoverUsesBsId ? 'nearest' : 'bilinear';
      const sample = planeUv
        ? this.sampleHeatmapValueAtUv(meta, zmat, planeUv.u, planeUv.v, sampleMethod)
        : this.sampleHeatmapValueAtWorld(meta, zmat, world.x, world.z, sampleMethod);
      if (!sample) {
        if (this.distMode === 'coverage') {
          this.clearHoverTimer();
        }
        this.hideHeatmapTooltip();
        this.plotlyLastHoverGridIndex = -1;
        return;
      }

      const { value } = sample;
      this.plotlyLastHoverGridIndex = sample.linearIndex;

      let valueLabel = this.getTooltipValueLabelByMode(this.distMode);

      let connectionTarget = '';
      if (this.distMode === 'coverage' && this.coverageHoverUsesBsId) {
        const bsId = Math.round(value);
        valueLabel = '';
        const prefix = this.resultProtocol === 'Wi-Fi' ? 'AP' : '基站';
        connectionTarget = bsId >= 1 ? `${prefix}${bsId}` : '未連線';
      } else if (this.distMode === 'coverage') {
        const th = this.coverageThreshold;
        connectionTarget =
          value >= 1
            ? `已覆蓋 (${th})`
            : value <= 0
              ? `未覆蓋 (${th})`
              : '';
      }

      this.pushHeatmapTooltip({
        visible: true,
        screenX: screen.x,
        screenY: screen.y,
        tooltipKind: 'heatmap',
        ueContentKind: null,
        ...this.heatmapTooltipCoordsFromWorld(
          world.x,
          world.z,
          meta.sliceY ?? this.plotlyHeatmapSliceHeight
        ),
        value,
        unit: this.plotlyHoverUnit,
        valueLabel,
        connectionTarget,
        objectName: '',
        txPower: null,
        signalQuality: null,
        latency: null,
      });
    });

      }

  private getCoverageWinnerOwnerAt(i: number, j: number): { name: string; uniqueId: number } | null {
    const grid = this.coverageHoverWinnerIdxAll;
    if (!grid) return null;
    if (j < 0 || j >= grid.length) return null;
    const row = grid[j];
    if (!row || i < 0 || i >= row.length) return null;

    const idx = row[i];
    if (!Number.isFinite(idx) || idx < 0) return null;

    const owners = this.coverageHoverOwners ?? [];
    if (idx >= owners.length) return null;
    return owners[idx] ?? null;
  }

  private getTooltipValueLabelByMode(mode: string): string {
    if (mode === 'sinr') {
      return this.resultProtocol === 'Wi-Fi' ? '訊號品質(SNR)' : '訊號品質(SINR)';
    }
    if (mode === 'coverage') return '覆蓋狀態';
    if (mode === 'ul_rate' || mode === 'dl_rate') return '傳輸速率';
    if (mode === 'rsrp') {
      return this.resultProtocol === 'Wi-Fi' ? '訊號強度(RSSI)' : '訊號強度(RSRP)';
    }
    return '訊號強度';
  }

  private debugLogHoverVsTooltip(pointerInfo: any, scene: Scene, tag: string): void {
    const ev = pointerInfo?.event as PointerEvent | undefined;
    const canvas = scene.getEngine().getRenderingCanvas();
    const rect = canvas?.getBoundingClientRect();

    const clientX = ev?.clientX ?? -1;
    const clientY = ev?.clientY ?? -1;

    const pointerX = scene.pointerX ?? -1; // canvas-relative
    const pointerY = scene.pointerY ?? -1;

    const tooltipX = this.tooltipPosition?.x ?? -1;
    const tooltipY = this.tooltipPosition?.y ?? -1;

    const dx = (tooltipX >= 0 && clientX >= 0) ? (tooltipX - clientX) : NaN;
    const dy = (tooltipY >= 0 && clientY >= 0) ? (tooltipY - clientY) : NaN;

      }

  private showPlotlyHoverTooltipAtCell(worldPos: Vector3, value: number, ev: PointerEvent): void {
    const coords = this.heatmapTooltipCoordsFromWorld(worldPos.x, worldPos.z, worldPos.y);
    this.tooltipData = {
      ...(this.tooltipData as any),
      ...coords,
      value: Math.round(value * 10) / 10,
      unit: this.plotlyHoverUnit,
      valueLabel: this.getTooltipValueLabelByMode(this.distMode),
      connectionTarget: '',
    };

    this.tooltipPosition = {
      x: Math.min(ev.clientX + 12, window.innerWidth - 240),
      y: Math.min(ev.clientY + 12, window.innerHeight - 140),
    };

    this.debugLogHoverVsTooltip({ event: ev }, this.scene as Scene, 'after-set');

    this.tooltipVisible = true;
  }

  private startPlotlyHoverTimer(worldPos: Vector3, value: number, camera: Camera): void {
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    this.hoverTimer = setTimeout(() => {
      const coords = this.heatmapTooltipCoordsFromWorld(
        worldPos.x,
        worldPos.z,
        worldPos.y
      );
      // Update tooltip data after 0.5s delay
      this.tooltipData = {
        ...(this.tooltipData as any),
        ...coords,
        value: Math.round(value * 10) / 10,
        unit: this.plotlyHoverUnit,
        valueLabel: this.getTooltipValueLabelByMode(this.distMode),
        connectionTarget: '',
      };

      // Tooltip position: computed once per “generated cell”, not following mouse
      const screen = Vector3.Project(
        worldPos,
        Matrix.Identity(),
        camera.getProjectionMatrix(true),
        new Viewport(0, 0, window.innerWidth, window.innerHeight)
      );

      // Small offset so it doesn't overlap the point; tweak if needed
      const tooltipX = Math.round(screen.x) + 10;
      const tooltipY = Math.round(screen.y) + 10;

      this.tooltipPosition = {
        x: Math.min(tooltipX, window.innerWidth - 240),
        y: Math.min(tooltipY, window.innerHeight - 140),
      };

      this.tooltipVisible = true;
      this.hoverTimer = null;
    }, 500);
  }

  // ===== [HEATMAP:HOVER_TIMER_MANAGEMENT] =====
  // 目的：管理 Tooltip 顯示延遲計時器，並使用精準座標轉換
  // =====================================================
  private startHoverTimer(gridIndex: number, hoverPoint: Vector3): void {
    // 若計時器已存在，先清除
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
    }

    // 啟動新計時器（延遲 1.5 秒後顯示）
    this.hoverTimer = setTimeout(() => {
      if (gridIndex >= 0 && gridIndex < this.simulationGrid.length && this.gridDataBuffer) {
        const gridPoint = this.simulationGrid[gridIndex];
        const value = this.gridDataBuffer[gridIndex];

        const maxX = window.innerWidth - 260;
        const maxY = window.innerHeight - 160;

        this.pushHeatmapTooltip({
          visible: true,
          screenX: Math.min(this.lastMouseClient.x, maxX),
          screenY: Math.min(this.lastMouseClient.y, maxY),
          ...this.heatmapTooltipCoordsFromWorld(
            gridPoint.x,
            gridPoint.z,
            gridPoint.y
          ),
          value: Math.round(value * 10) / 10,
          unit: this.plotlyHoverUnit,
          valueLabel: this.getTooltipValueLabelByMode(this.distMode),
          connectionTarget: '',
        });

              }
      
      this.hoverTimer = null;
    }, this.HOVER_DELAY_MS);
  }

  private clearHoverTimer(): void {
    if (this.hoverTimer) {
      clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
  }

  // ===== [SIMULATION:GRID_GENERATION] =====
  // 目的：生成空間格點，用於熱力圖運算
  // 邏輯：
  //   1. 讀取 floorMesh 的 BoundingBox
  //   2. 根據解析度（默認 1m）切割網格
  //   3. 限制總格點數 ≤ 50,000
  //   4. 自動降採樣若超出限制
  // ⚠️ 重點：此方法僅作為運算參考，產生的 Vector3[] 不得渲染成實體 Mesh
  // ✅ 安全性保證：不修改 floorMesh 的 scaling、position、rotation
  // =====================================================
  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private generateSimulationGrid(floorMesh: Mesh, resolution: number = 1.0): Vector3[] {
    // ✅ 禁止動動地表：只讀取邊界，不修改任何屬性
    // ✅ 使用 world space bounding box 確保座標一致
    const bb = floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    
    const sizeX = max.x - min.x;
    const sizeZ = max.z - min.z;
    
    let gridX = Math.ceil(sizeX / resolution);
    let gridZ = Math.ceil(sizeZ / resolution);
    let totalPoints = gridX * gridZ;
    
    // 性能防守：若超過限制，自動降採樣
    if (totalPoints > this.GRID_MAX_POINTS) {
      const scale = Math.sqrt(this.GRID_MAX_POINTS / totalPoints);
      resolution /= scale;
      gridX = Math.ceil(sizeX / resolution);
      gridZ = Math.ceil(sizeZ / resolution);
      totalPoints = gridX * gridZ;
      
          }
    
    const grid: Vector3[] = [];
    
    for (let zi = 0; zi < gridZ; zi++) {
      for (let xi = 0; xi < gridX; xi++) {
        const x = min.x + xi * resolution;
        const z = min.z + zi * resolution;
        const y = this.heatmapSliceHeight; // ✅ 使用既有的 slice 高度變數（world space）

        grid.push(new Vector3(x, y, z));
      }
    }
    
        
    return grid;
  }

  // ===== [SIMULATION:SINR_COMPUTATION] =====
  // 目的：計算單一格點的 SINR 值
  // 邏輯：
  //   1. 找出最強訊號基站（含 DAS）
  //   2. 計算路徑損耗
  //   3. 使用射線檢查遮蔽，套用衰減
  //   4. ✅ 簡化為僅回傳 maxRsrp（RSRP 模式專用）
  // =====================================================
  private computeSignalAtPoint(
    point: Vector3,
    antennas: AbstractMesh[],
    blockers: AbstractMesh[],
    scene: Scene
  ): number {
    // --- DBG-HM: blockers sanity check ---
    try {
      if (blockers?.length) {
        const hasFloor = this.floorMesh
          ? blockers.includes(this.floorMesh as any)
          : false;

        const hasHeatmapPlane = this.heatmapPlane
          ? blockers.includes(this.heatmapPlane as any)
          : false;

        if (hasFloor || hasHeatmapPlane) {
          console.warn('[DBG-HM] blockers include forbidden mesh', {
            hasFloor,
            hasHeatmapPlane
          });
        }
      }
    } catch {}
    // --- end DBG-HM ---

    // ✅ TX 功率與頻率參數（固定）
    const TX_DBM = 43;
    const FREQ_MHZ = 3500;
    
    let maxRsrp = -Infinity;
    
    for (const antenna of antennas) {
      const antennaPos = antenna.getAbsolutePosition?.() ?? antenna.position;
      const distanceM = Vector3.Distance(point, antennaPos);
      const distanceKm = distanceM / 1000;
      
      // ✅ FSPL 模型（Free Space Path Loss）
      // FSPL(dB) = 32.44 + 20*log10(freq_MHz) + 20*log10(distance_km)
      const fspl_db = 32.44 + 20 * Math.log10(FREQ_MHZ) + 20 * Math.log10(Math.max(distanceKm, 0.001));
      
      // ✅ 計算 RSRP（dBm）
      let rsrp = TX_DBM - fspl_db;
      
      // ✅ 檢查遮蔽（使用 dedupe 邏輯，同一建築只計算一次）
      const hitBuildingsSet = new Set<AbstractMesh>();
      
      const direction = point.subtract(antennaPos).normalize();
      const rayLength = distanceM;
      const ray = new Ray(antennaPos, direction, rayLength);
      
      for (const blocker of blockers) {
        // 遮蔽邏輯安全性：排除地板本身
        if (this.phase4SingleShot && blocker === this.floorMesh) {
          continue;
        }
        
        const hit = ray.intersectsMesh(blocker, false);
        if (hit && hit.hit) {
          // ✅ 同一建築只記錄一次，避免重複累加
          if (!hitBuildingsSet.has(blocker)) {
            hitBuildingsSet.add(blocker);
          }
        }
      }
      
      // ✅ 計算衰減：優先使用 metadata.penaltyDb，否則使用預設值
      let totalAttenuation = 0;
      for (const building of hitBuildingsSet) {
        const penalty = (building as any)?.metadata?.penaltyDb ?? 15;
        totalAttenuation += penalty;
      }
      
      rsrp -= totalAttenuation;
      
      // ✅ 追蹤最強訊號
      if (rsrp > maxRsrp) {
        maxRsrp = rsrp;
      }
    }
    
    // 無基站覆蓋時回傳最弱值
    if (maxRsrp === -Infinity) return -120;
    
    return maxRsrp;
  }

  // ===== [SIMULATION:HEATMAP_MAIN] =====
  // 目的：執行完整的熱力圖模擬
  // 邏輯：
  //   1. 生成空間格點
  //   2. 對每個格點計算 SINR
  //   3. 儲存結果到 gridDataBuffer
  // =====================================================
  // @deprecated Legacy heatmap pipeline (DynamicTexture-based)
  // Do not use in Plotly-based heatmap flow.
  private runHeatmapSimulation(scene: Scene, antennas: AbstractMesh[], blockers: AbstractMesh[]): void {
        
    // 步驟 1：生成格點
    if (!this.floorMesh) {
      console.error('[Simulation] floorMesh 未找到');
      return;
    }
    
    const gridMeters = this.parseGrid(this.fieldSettingsState?.heatmapGrid ?? '1x1');
    this.simulationGrid = this.generateSimulationGrid(this.floorMesh, gridMeters > 0 ? gridMeters : 1);
    
    if (this.simulationGrid.length === 0) {
      console.error('[Simulation] 格點生成失敗');
      return;
    }
    
    // 初始化結果緩衝區
    this.gridDataBuffer = new Float32Array(this.simulationGrid.length);
    
    
    // --- DBG-HM: sample near vs far signal values ---
    try {
      const nodes = this.p2_collectSignalNodes(scene);
      const antenna = nodes?.antennas?.[0] ?? null;

      if (antenna && this.simulationGrid.length) {
        const ap = antenna.getAbsolutePosition?.() ?? antenna.position;

        const near1 = new Vector3(ap.x + 1, this.heatmapSliceHeight, ap.z);
        const near2 = new Vector3(ap.x, this.heatmapSliceHeight, ap.z + 1);
        const far = this.simulationGrid[this.simulationGrid.length - 1];

        const v1 = this.computeSignalAtPoint(near1, antennas, blockers, scene);
        const v2 = this.computeSignalAtPoint(near2, antennas, blockers, scene);
        const vf = this.computeSignalAtPoint(far, antennas, blockers, scene);

              }
    } catch (e) {
      console.warn('[DBG-HM] signal sample failed', e);
    }
    // --- end DBG-HM ---

    // --- DBG-HM: global min/max (temporary) ---
    let dbgMin = Number.POSITIVE_INFINITY;
    let dbgMax = Number.NEGATIVE_INFINITY;
    // --- end DBG ---
    
    // 步驟 2：對每個格點計算 SINR
    for (let i = 0; i < this.simulationGrid.length; i++) {
      const point = this.simulationGrid[i];
      const sinr = this.computeSignalAtPoint(point, antennas, blockers, scene);
      this.gridDataBuffer[i] = sinr;

      // --- DBG-HM: update global min/max ---
      dbgMin = Math.min(dbgMin, sinr);
      dbgMax = Math.max(dbgMax, sinr);
      // --- end DBG ---
      
      // 每 1000 個點打印一次進度
          }

    // --- DBG-HM: log global min/max ---
        // --- end DBG ---
    
    // 統計結果
    const minVal = Math.min(...this.gridDataBuffer);
    const maxVal = Math.max(...this.gridDataBuffer);
    const avgVal = this.gridDataBuffer.reduce((a, b) => a + b, 0) / this.gridDataBuffer.length;
    
    
    // ✅ 步驟 3：渲染熱力圖
        this.ensureHeatmapPlane();      // 建立或更新平面
    this.updateHeatmapTexture();    // 更新紋理顏色映射
    this.setupHeatmapPointerTracking(); // 啟用 Tooltip 互動

      }

  // ===== [HEATMAP_PHASE3:DEBUG_SOLVER] =====
  // Purpose: Debug RSRP computation at antenna cell
  // ====================================
  private debugComputeRsrpAtAntennaCell(
    meta: any,
    cellSize: number,
    antennaMesh: AbstractMesh,
    blockers: AbstractMesh[]
  ): void {
    const antennaPos = antennaMesh.getAbsolutePosition();

    // Calculate antenna grid indices
    let antennaI = Math.floor((antennaPos.x - meta.min.x) / cellSize);
    let antennaJ = Math.floor((antennaPos.z - meta.min.z) / cellSize);

    // Clamp to valid range
    antennaI = Math.max(0, Math.min(antennaI, meta.nx - 1));
    antennaJ = Math.max(0, Math.min(antennaJ, meta.nz - 1));

    // Get sample point at antenna cell
    const samplePos = this.getHeatmapSamplePoint(meta.min, antennaI, antennaJ, cellSize, this.plotlyHeatmapSliceHeight);

    // Compute distance
    const d = Vector3.Distance(antennaPos, samplePos);

    // Phase 5.4B: Dev-only antenna cell marker
    const dbg = (window as any).__hmDbgMarker ?? true;
    if (dbg) {
      this.upsertHeatmapAntennaCellMarker(samplePos);

      const dx = antennaPos.x - samplePos.x;
      const dz = antennaPos.z - samplePos.z;
      const d2 = Math.sqrt(dx * dx + dz * dz);
          }

      }

  // ===== [PLOTLY_HEATMAP:FLOW] =====
  // Purpose: Dedicated Plotly heatmap compute flow (Phase 1.3 grid verification only)
  // ====================================
  private async runPlotlyHeatmapFlow(): Promise<void> {
    
    // Clean up legacy heatmap assets if method exists
    this.disposeLegacyHeatmapAssets?.();

    // Check if floor mesh exists
    if (!this.floorMesh) {
      console.warn('[Heatmap][Grid] abort: no floorMesh');
      return;
    }

    // ===== [SIM_API_PHASE4–7][BACKEND_HEATMAP] sinr / rsrp / dl / ul / coverage =====
    if (this.lastCompleteCalcResult) {
      if (
        this.distMode === 'sinr' ||
        this.distMode === 'rsrp' ||
        this.distMode === 'dl_rate' ||
        this.distMode === 'ul_rate' ||
        this.distMode === 'coverage'
      ) {
        const rendered = await this.renderBackendHeatmapFromCompleteCalcResult(
          this.distMode
        );
        if (rendered) return;
      }
    }

    // Get cellSize from resolution mode
    const cellSize = this.resolveHeatmapCellSize();
    
    // Build grid metadata
    const meta = this.buildHeatmapGridMeta(this.floorMesh, cellSize);

    // ===== [HEATMAP_RESOLUTION:PHASE0.4] =====
    // Safeguard: Abort if grid is too large to avoid UI freeze
    // ====================================
    const total = meta.nx * meta.nz;
    if (total > 200_000) {
      console.warn('[Heatmap][Res] grid too large, abort', { total, nx: meta.nx, nz: meta.nz, cellSize });
      return;
    }

    // Phase 7: coverage 改由 renderBackendHeatmapFromCompleteCalcResult('coverage') 處理（見 buildCoverageHeatmapMatrix）。
    // 舊 demo：owners / fake rsrp 網格已自 runPlotlyHeatmapFlow 移除（disc overlay 仍保留於檔案底層、未再接回主路徑）。

    if (this.distMode === 'coverage') {
      console.warn(
        '[Heatmap][Plotly] coverage: no backend matrix (need lastCompleteCalcResult + rsrp/sinr maps)'
      );
      return;
    }

    // ===== [PHASE2] Scan antennas and blockers for heatmap
    this.debugScanAntennaAndBlockersForHeatmap();

    // Sample three points: (0,0), (nx/2, nz/2), (nx-1, nz-1)
    const p1 = this.getHeatmapSamplePoint(meta.min, 0, 0, cellSize, this.plotlyHeatmapSliceHeight);
    const p2 = this.getHeatmapSamplePoint(meta.min, Math.floor(meta.nx / 2), Math.floor(meta.nz / 2), cellSize, this.plotlyHeatmapSliceHeight);
    const p3 = this.getHeatmapSamplePoint(meta.min, meta.nx - 1, meta.nz - 1, cellSize, this.plotlyHeatmapSliceHeight);

    
    // [DBG] Heatmap axis sanity (no rendering)
    
    
    // ===== [PHASE3] RSRP Solver
    // Collect antenna (deduped) and blockers
    const allAntennaMeshes: AbstractMesh[] = [];
    const blockers: AbstractMesh[] = [];

    if (this.scene) {
      for (const mesh of this.scene.meshes) {
        // Collect antenna
        if (mesh.metadata?.type === 'antenna') {
          allAntennaMeshes.push(mesh);
        }

        // Collect blockers
        const isBlockerByMeta = mesh.metadata?.attenuationDB != null || mesh.metadata?.type === 'building' || mesh.metadata?.type === 'blocker';
        const isBlockerByName = /building|osm|extrude/i.test(mesh.name);
        if (isBlockerByMeta || isBlockerByName) {
          blockers.push(mesh);
        }
      }
    }

    // Antenna deduplication
    let antennaMesh: AbstractMesh | null = null;
    if (allAntennaMeshes.length > 0) {
      antennaMesh = allAntennaMeshes.find(a => a.name === 'antenna_owner')
        ?? allAntennaMeshes.find(a => a.name.includes('__root__'))
        ?? allAntennaMeshes[0];
    }

    if (!antennaMesh) {
      console.warn('[RSRP] abort: no antenna');
      return;
    }

    // Invoke RSRP solver
    this.debugComputeRsrpAtAntennaCell(meta, cellSize, antennaMesh, blockers);

    // ===== [DBG] Before/After building comparison
    if (blockers.length > 0) {
      const antennaPos = antennaMesh.getAbsolutePosition();
      const building = blockers[0];
      const bb = building.getBoundingInfo().boundingBox;
      const buildingCenter = bb.centerWorld;
      const dir = buildingCenter.subtract(antennaPos);
      const dirLen = dir.length();
      
      if (dirLen > 1e-3) {
        const dirN = dir.scale(1 / dirLen);
        const extent = bb.extendSizeWorld.length();
        const margin = 2;
        
        const beforePos = buildingCenter.subtract(dirN.scale(extent + margin));
        const afterPos = buildingCenter.add(dirN.scale(extent + margin));

        const baseBefore = this.computeRSRP_NoBlocker(antennaPos, beforePos);
        const attBefore = this.computeAttenuationMultiRay(antennaPos, beforePos, blockers);
        const finalBefore = baseBefore - attBefore.att;

        const baseAfter = this.computeRSRP_NoBlocker(antennaPos, afterPos);
        const attAfter = this.computeAttenuationMultiRay(antennaPos, afterPos, blockers);
        const finalAfter = baseAfter - attAfter.att;

        const fmtVec3 = (v: Vector3) => v.toString?.() ?? v;
              }
    }

    // ===== [PHASE4.3] Build RSRP z-matrix
    const heatmapAntennaPos = antennaMesh?.getAbsolutePosition?.() ?? null;

    const dbgNodes = this.p2_collectSignalNodes?.(this.scene);
    const dbgBs = dbgNodes?.antennas?.[0] ?? null;
    const dbgBsPos =
      dbgBs?.getAbsolutePosition?.()?.clone?.() ??
      dbgBs?.position?.clone?.() ??
      null;

    if (this.DEBUG_HEATMAP) {
                }

    const zMatrixResult = this.buildRsrpMatrixForHeatmap(
      {
        nx: meta.nx,
        nz: meta.nz,
        min: meta.min,
        cellSize,
        sliceY: this.plotlyHeatmapSliceHeight,
      },
      antennaMesh.getAbsolutePosition(),
      blockers
    );

    const zRsrp = zMatrixResult.z;
    const modeMeta = this.DIST_MODE_META[this.distMode] ?? this.DIST_MODE_META.rsrp;

    
    // ===== [PLOTLY_HEATMAP:HOVER_CACHE] =====
    // Cache meta + z for Babylon hover tooltip (Plotly DOM is not interactive after toImage)
    // Always rebuild from current floorMesh meta — never reuse stale plotlyHoverMeta min/max/cellSize
    this.plotlyHoverMeta = {
      min: meta.min.clone(),
      max: meta.max.clone(),
      nx: meta.nx,
      nz: meta.nz,
      cellSize,
      cellSizeX: cellSize,
      cellSizeZ: cellSize,
      sliceY: this.plotlyHeatmapSliceHeight,
    };
    this.plotlyHoverZ = zRsrp;
    this.plotlyHoverUnit = modeMeta.unit;

    // Ensure Banner (tooltip host) is visible in plotly mode
    this.isSimulationDone = true;

    // Phase 5.4A: Dev-only strongest marker
    const dbg = (window as any).__hmDbgMarker ?? true;
    if (dbg && zMatrixResult.strongest?.pos) {
      this.upsertHeatmapStrongestMarker(zMatrixResult.strongest.pos);
    }

    // ===== [HEATMAP_DBG] Optional z-matrix override (no-op unless enabled) =====
    const DBG_FLAGS = (window as any).__hmDbgFlags === true;
    
    const dbgPattern = (window as any).__hmDbgPattern as ('corners' | 'gradJ' | 'gradI' | 'singleHot' | undefined);
    const zBase = dbgPattern
      ? this.hmDbgBuildPatternZ(meta.nx, meta.nz, dbgPattern)
      : zRsrp;

    const zFinal = this.transformRsrpToModeZ(zBase, this.distMode);
    // zFinal layout: zFinal[j][i]  (outer=j/Z-axis, inner=i/X-axis)
    // Plotly expects z[row][col] = z[j][i], so NO transpose needed.
    // Previous code read zFinal[i][j] which swapped X/Z axes on the heatmap.
    const zForPlotly = Array.from({ length: meta.nz }, (_, j) =>
      Array.from({ length: meta.nx }, (_, i) => zFinal[j][i])
    );

    
    if (dbgPattern) {
      console.warn('[Heatmap][DBG] using debug z-pattern (override RSRP)', { dbgPattern });
    }

    // ===== [PHASE4.4] Render Plotly heatmap
    const range = this.committedRangeByMode[this.distMode] ?? this.committedRangeByMode.rsrp;
    const actualSourceName = `scene RSRP matrix -> transformRsrpToModeZ(${this.distMode})`;
    this.logHeatmapModeSourceAndRange(this.distMode, range.min, range.max, actualSourceName);

    if (this.distMode === 'sinr') {
      this.debugHeatmapMatrix('legacy-sinr-before-plotly', zFinal as any);
          }

    await this.renderPlotlyHeatmap(
      zForPlotly,
      meta.nx,
      meta.nz,
      cellSize,
      { zmin: range.min, zmax: range.max, zsmooth: 'best' }
    );

    this.plotlyHoverZ = zForPlotly as any;
    this.plotlyHoverUnit = modeMeta.unit;
    this.dbgCompareZMatrixWithWorld();

    // ===== [PHASE4.5] Export to PNG dataURL
    const pngUrl = await this.exportPlotlyToPngDataUrl();

    // ===== [PHASE5.1] Apply to Babylon overlay plane
    if (pngUrl && this.floorMesh) {
      this.ensureHeatmapPlaneForPlotly(this.floorMesh, this.plotlyHeatmapSliceHeight);
      this.applyPngDataUrlToHeatmap(pngUrl);

      
      // Enable hover tooltip for plotly baked heatmap
      this.setupPlotlyHeatmapPointerTracking();

      this.commitColorbarSnapshotForMode(this.distMode);
    }

      }

  private buildDiscreteColorscale(colors: string[]): any[] {
    if (!colors || colors.length === 0) return [];

    const scale: any[] = [];
    const k = colors.length;
    for (let i = 0; i < k; i++) {
      const a = i / k;
      const b = (i + 1) / k;
      scale.push([a, colors[i]]);
      scale.push([Math.max(a, b - 1e-6), colors[i]]);
    }
    return scale;
  }

  private fakeSinrFromRsrp(rsrp: number, seed: number): number {
    const base = (rsrp + 120) * 0.5;
    const raw = Math.sin((seed || 1) * 12.9898) * 43758.5453;
    const frac = raw - Math.floor(raw);
    const bias = frac * 2 - 1;
    const value = base + bias * 1.0;
    return Math.max(-5, Math.min(35, value));
  }

  private demoCoverageNoise(seed: number, a: number, b: number): number {
    const s = Math.sin(seed * 12.9898 + a * 0.01 + b * 0.02) * 43758.5453;
    const frac = s - Math.floor(s);
    return (frac - 0.5) * 2;
  }

  private demoCoverageRsrp(bsPos: Vector3, samplePos: Vector3, seed: number): number {
    const dx = samplePos.x - bsPos.x;
    const dz = samplePos.z - bsPos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const base = -75 - 0.11 * d;
    const n = this.demoCoverageNoise(seed, samplePos.x, samplePos.z) * 2.0;
    return base + n;
  }

  private demoCoverageSinrFromRsrp(rsrp: number, seed: number): number {
    const raw = (rsrp + 120) * 0.5;
    const n = this.demoCoverageNoise(seed + 31, rsrp, seed) * 1.0;
    return raw + n;
  }

  // ===== [HEATMAP_PHASE2:DEBUG_SCAN] =====
  // Purpose: Scan antennas and blockers for heatmap (debug only, no state changes)
  // ====================================
  private debugScanAntennaAndBlockersForHeatmap(): void {
    const allAntennaMeshes: AbstractMesh[] = [];
    const blockers: AbstractMesh[] = [];

    if (!this.scene) return;

    // First pass: collect all antenna and blocker candidates
    for (const mesh of this.scene.meshes) {
      // Collect all antenna meshes
      if (mesh.metadata?.type === 'antenna') {
        allAntennaMeshes.push(mesh);
      }

      // Collect blockers with flexible criteria
      const isBlockerByMeta = mesh.metadata?.attenuationDB != null || mesh.metadata?.type === 'building' || mesh.metadata?.type === 'blocker';
      const isBlockerByName = /building|osm|extrude/i.test(mesh.name);
      
      if (isBlockerByMeta || isBlockerByName) {
        blockers.push(mesh);
      }
    }

    // Antenna deduplication: select single owner antenna
    let antennas: AbstractMesh[] = [];
    
    if (allAntennaMeshes.length > 0) {
      // Priority 1: find antenna_owner
      let ownerAntenna = allAntennaMeshes.find(a => a.name === 'antenna_owner');
      
      // Priority 2: find __root__ antenna
      if (!ownerAntenna) {
        ownerAntenna = allAntennaMeshes.find(a => a.name.includes('__root__'));
      }
      
      // Priority 3: fallback to first antenna
      if (!ownerAntenna) {
        ownerAntenna = allAntennaMeshes[0];
      }
      
      if (ownerAntenna) {
        antennas.push(ownerAntenna);
      }
    }

    // Log antennas (deduped)
    
    // Log blockers summary with fallback
      }

  // ===== [HEATMAP_PHASE3.1:RSRP_NO_BLOCKER] =====
  // Purpose: Compute single-point RSRP without ray/blocker (distance attenuation only)
  // ====================================
  private computeRSRP_NoBlocker(
    antennaPos: Vector3,
    samplePos: Vector3
  ): number {
    const d = Vector3.Distance(antennaPos, samplePos);
    
    // Avoid log(0)
    if (d < 0.01) {
      return -70; // Near antenna
    }

    const txPower = 43; // dBm
    const freqMHz = 3500; // 3.5 GHz
    
    // FSPL: PL = 32.44 + 20*log10(d_km) + 20*log10(f_MHz)
    // Convert d (meters) to km: d_km = d / 1000
    const d_km = d / 1000;
    const fspl = 32.44 + 20 * Math.log10(d_km) + 20 * Math.log10(freqMHz);
    const rsrp = txPower - fspl;

    return rsrp;
  }

  // ===== [HEATMAP_PHASE4.3:Z_MATRIX_BUILD] =====
  // Purpose: Build RSRP z-matrix for Plotly heatmap
  // ====================================
  private buildRsrpMatrixForHeatmap(
    meta: { nx: number; nz: number; min: Vector3; cellSize: number; sliceY: number },
    antennaPos: Vector3,
    blockers: AbstractMesh[]
  ): { z: number[][]; min: number; max: number; strongest: { i: number; j: number; value: number; pos: Vector3 } } {
    const z: number[][] = [];
    let globalMin = Infinity;
    let globalMax = -Infinity;
    let strongest = { i: 0, j: 0, value: -Infinity, pos: new Vector3(0, 0, 0) };

    for (let j = 0; j < meta.nz; j++) {
      z[j] = [];
      for (let i = 0; i < meta.nx; i++) {
        const samplePos = new Vector3(
          meta.min.x + (i + 0.5) * meta.cellSize,
          meta.sliceY,
          meta.min.z + (j + 0.5) * meta.cellSize
        );

        const baseRsrp = this.computeRSRP_NoBlocker(antennaPos, samplePos);
        const attInfo = this.computeAttenuationMultiRay(antennaPos, samplePos, blockers);
        const finalRsrp = baseRsrp - attInfo.att;

        z[j][i] = finalRsrp;

        if (finalRsrp < globalMin) globalMin = finalRsrp;
        if (finalRsrp > globalMax) globalMax = finalRsrp;

        if (finalRsrp > strongest.value) {
          strongest = { i, j, value: finalRsrp, pos: samplePos };
        }
      }
    }

    return {
      z,
      min: globalMin,
      max: globalMax,
      strongest,
    };
  }

  private transformRsrpToModeZ(zRsrp: number[][], mode: DistributionMode): number[][] {
  // Safety: keep shape
  const nz = zRsrp.length;
  const nx = nz > 0 ? zRsrp[0].length : 0;
  if (nx <= 0 || nz <= 0) return zRsrp;

  // RSRP: do not alter at all (must stay truthful to your current solver)
  if (mode === 'rsrp') return zRsrp;

  // Deterministic hash-based pseudo random in [0, 1)
  const prand01 = (i: number, j: number, seed = 1337): number => {
    // A tiny integer hash → float
    let x = (i * 374761393 + j * 668265263 + seed * 1442695040888963407) | 0;
    x ^= x >>> 13;
    x = Math.imul(x, 1274126177);
    x ^= x >>> 16;
    // Convert to [0,1)
    return ((x >>> 0) % 1000000) / 1000000;
  };

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  // --- Demo mapping knobs (tune if you want more/less difference) ---
  // Base mapping: RSRP(-120..-60) -> p(0..1)
  // Using a fixed "truth" range keeps SINR/UL/DL stable across dynamic range changes.
  // (Dynamic range still affects Plotly zmin/zmax and colorbar; the underlying field stays consistent.)
  const RSRP_LO = -120;
  const RSRP_HI = -60;

  // SINR target range (demo)
  const SINR_LO = -10;
  const SINR_HI = 30;

  // Interference field strength (bigger => more distortion vs RSRP)
  const INTERF_DB = 18; // 12~22 is reasonable for demo

  // Local ripple strength (adds "texture" so contours don't look identical)
  const RIPPLE_DB = 6;  // 3~8

  // Small deterministic noise (+/-) to break symmetry but not flicker
  const NOISE_DB = 1.2; // 0.5~2

  // UL/DL caps (demo)
  const UL_MAX = 200;
  const DL_MAX = 1000;

  // Build an "interference field" in [-1, 1] that depends on (i,j) only
  // This is what makes SINR not look like a simple rescale of RSRP.
  const interferenceField = (i: number, j: number): number => {
    // Normalize indices to roughly -1..1
    const u = (i / Math.max(1, nx - 1)) * 2 - 1;
    const v = (j / Math.max(1, nz - 1)) * 2 - 1;

    // Two large-scale waves + a diagonal gradient: looks like multi-source interference
    const w1 = Math.sin(u * 3.2 + v * 1.6);
    const w2 = Math.cos(u * 1.7 - v * 2.9);
    const grad = (u * 0.6 + v * 0.4);

    // Combine then clamp to [-1,1]
    const mix = 0.55 * w1 + 0.35 * w2 + 0.25 * grad;
    return clamp(mix, -1, 1);
  };

  // Add small-scale ripples (also deterministic)
  const rippleField = (i: number, j: number): number => {
    const u = i / Math.max(1, nx - 1);
    const v = j / Math.max(1, nz - 1);
    const r = Math.sin(u * 18.0) * Math.cos(v * 14.0); // [-1,1]
    return r;
  };

  // deterministic noise in [-1,1]
  const noiseSigned = (i: number, j: number): number => (prand01(i, j, 99173) * 2 - 1);

  // Prepare output
  const out: number[][] = new Array(nz);
  for (let j = 0; j < nz; j++) {
    const rowOut = new Array(nx);
    for (let i = 0; i < nx; i++) {
      const rsrp = zRsrp[j][i];

      // 1) Base normalized strength p in [0,1]
      const p = clamp((rsrp - RSRP_LO) / (RSRP_HI - RSRP_LO), 0, 1);

      // 2) Base SINR from p (monotonic)
      let sinrBase = lerp(SINR_LO, SINR_HI, p);

      // 3) Subtract interference (makes shape different from RSRP)
      const interf = interferenceField(i, j); // [-1,1]
      sinrBase -= interf * INTERF_DB;

      // 4) Add ripples + tiny noise
      const rip = rippleField(i, j);          // [-1,1]
      const n = noiseSigned(i, j);            // [-1,1]
      let sinr = sinrBase + rip * RIPPLE_DB + n * NOISE_DB;

      // Clamp SINR to demo bounds to avoid ridiculous spikes
      sinr = clamp(sinr, SINR_LO - 8, SINR_HI + 8);

      // Output per mode
      if (mode === 'sinr') {
        rowOut[i] = sinr;
        continue;
      }

      // UL/DL: non-linear mapping from SINR to Mbps (demo)
      // Use max(sinr,0) for throughput and log curve; add tiny deterministic wiggle.
      const sinrPos = Math.max(0, sinr);
      const spectral = Math.log2(1 + sinrPos); // grows slowly with SINR
      const wiggle = 1 + 0.04 * noiseSigned(i, j); // +/-4%

      if (mode === 'ul_rate') {
        // UL is smaller
        const ul = clamp(spectral * 55 * wiggle, 0, UL_MAX);
        rowOut[i] = ul;
        continue;
      }

      if (mode === 'dl_rate') {
        // DL is larger
        const dl = clamp(spectral * 260 * wiggle, 0, DL_MAX);
        rowOut[i] = dl;
        continue;
      }

      // coverage should not go through plotly flow, but keep safe fallback
      rowOut[i] = rsrp;
    }
    out[j] = rowOut;
  }

  return out;
}

  // ===== [HEATMAP_PHASE4.4:PLOTLY_RENDER] =====
  // Purpose: Render RSRP z-matrix as Plotly heatmap in hidden div
  // ====================================
  private async renderPlotlyHeatmap(
    z: Array<Array<number | null>>,
    nx: number,
    nz: number,
    cellSize: number,
    range: { zmin: number; zmax: number; colorscale?: any; showscale?: boolean; zsmooth?: any },
    traceId?: number,
    /** When set, layout/toImage pixel size follows raw raster aspect (world extent); z may still be display-sized. */
    plotWorldRaster?: {
      rawNx: number;
      rawNz: number;
      worldWidth: number;
      worldDepth: number;
    }
  ): Promise<void> {
    if (!this.plotlyHostRef?.nativeElement) {
      console.warn('[Heatmap][Plotly] renderPlotlyHeatmap: no host element');
      return;
    }

    // z[j][i]: Plotly row=j (world Z), col=i (world X). Do not transpose — transpose
    // swaps X/Z on the ground texture and desyncs hover from plotlyHoverZ.
    const host = this.plotlyHostRef.nativeElement;

    const DBG_PLOTLY_REVERSE_Y = (window as any).__hmPlotlyReverseY ?? true;
    const plotlyYReversed = DBG_PLOTLY_REVERSE_Y === true;
    const meta = this.DIST_MODE_META[this.distMode] ?? this.DIST_MODE_META.rsrp;

    
    // Use world dimensions (meters) for pixel aspect ratio so the PNG matches the Babylon floor plane.
    // When resolution > 1m, rawNx/rawNz (cell count) differs from worldWidth/worldDepth (meters),
    // causing non-uniform texture stretch and BS-heatmap misalignment. World dims are always correct.
    const extentNx = (plotWorldRaster?.worldWidth != null && plotWorldRaster.worldWidth > 0)
      ? plotWorldRaster.worldWidth
      : (plotWorldRaster?.rawNx ?? nx);
    const extentNz = (plotWorldRaster?.worldDepth != null && plotWorldRaster.worldDepth > 0)
      ? plotWorldRaster.worldDepth
      : (plotWorldRaster?.rawNz ?? nz);
    const minPx = 256;
    let pxW: number;
    let pxH: number;
    if (extentNx <= 0 || extentNz <= 0) {
      pxW = minPx;
      pxH = minPx;
    } else if (extentNx >= minPx && extentNz >= minPx) {
      pxW = extentNx;
      pxH = extentNz;
    } else {
      const s = Math.max(minPx / extentNx, minPx / extentNz);
      pxW = Math.max(minPx, Math.round(extentNx * s));
      pxH = Math.max(minPx, Math.round(extentNz * s));
    }

    if (this.DEBUG_HEATMAP) {
                }

    
    const heatTrace = {
      type: 'heatmap',
      z,
      zmin: range.zmin,
      zmax: range.zmax,
      colorscale: range.colorscale ?? meta.colorscale,
      reversescale: false,
      showscale: range.showscale ?? false,
      hoverinfo: 'skip',
      zsmooth: range.zsmooth ?? 'best',
    } as any;

    const layout: any = {
      margin: { l: 0, r: 0, t: 0, b: 0 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      showlegend: false,
      autosize: false,
      width: pxW,
      height: pxH,
      xaxis: { visible: false, showgrid: false, zeroline: false, showticklabels: false },
      yaxis: {
        visible: false,
        showgrid: false,
        zeroline: false,
        showticklabels: false,
        autorange: plotlyYReversed ? 'reversed' : true,
      },
    };

    const config: any = {
      staticPlot: true,
      displayModeBar: false,
      responsive: false,
    };

    
    try {
                        const plotlyRows = Array.isArray(z) ? z.length : 0;
      const plotlyCols = Array.isArray(z) && z[0] ? z[0].length : 0;
      if (this.DEBUG_HEATMAP) {
                      }
      await (Plotly as any).newPlot(host, [heatTrace], layout, config);
      if (this.plotlyHoverMeta) {
        this.plotlyHoverMeta.plotlyReverseY = plotlyYReversed;
      }
      if (this.DEBUG_HEATMAP) {
                      }
      if (traceId != null && this.DEBUG_HEATMAP) {
                      }

      (host as any).__hmNx = extentNx;
      (host as any).__hmNz = extentNz;
      (host as any).__hmPxW = pxW;
      (host as any).__hmPxH = pxH;

      if (this.DEBUG_HEATMAP) {
                      }
    } catch (err) {
      console.error('[HEATMAP][PLOTLY] render failed', err);
            console.error('[Heatmap][Plotly] render failed', err);
    }
  }

  // ===== [HEATMAP_PHASE4.5:PLOTLY_TO_IMAGE] =====
  // Purpose: Export Plotly heatmap to PNG dataURL
  // ====================================
  private async exportPlotlyToPngDataUrl(traceId?: number): Promise<string | null> {
    if (!this.plotlyHostRef?.nativeElement) {
      console.warn('[Heatmap][Plotly] exportPlotlyToPngDataUrl: no host element');
      return null;
    }

    try {
                  const host = this.plotlyHostRef.nativeElement;
      const pxW = (host as any).__hmPxW ?? 800;
      const pxH = (host as any).__hmPxH ?? 600;

      
      const url = await (Plotly as any).toImage(host, {
        format: 'png',
        width: pxW,
        height: pxH,
        scale: 2,
      });
                              return url;
    } catch (err) {
      console.error('[HEATMAP][PNG] failed', err);
            console.error('[Heatmap][Plotly] toImage failed', err);
      return null;
    }
  }

  // ===== [HEATMAP_PHASE5.1:ENSURE_PLANE] =====
  // Purpose: Create or update heatmap overlay plane
  // ====================================
  private ensureHeatmapPlaneForPlotly(floorMesh: AbstractMesh, sliceY: number): Mesh {
    const bb = floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;

    const width = max.x - min.x;
    const depth = max.z - min.z;

    const centerX = (min.x + max.x) * 0.5;
    const centerZ = (min.z + max.z) * 0.5;

    const name = 'plotly_heatmap_plane';

    if (!this.heatmapPlane || (this.heatmapPlane && this.heatmapPlane.isDisposed())) {
      this.heatmapPlane = MeshBuilder.CreateGround(
        name,
        { width, height: depth, subdivisions: 1 },
        this.scene
      );
      this.heatmapPlane.isPickable = true;

      this.heatmapMat = new StandardMaterial('plotly_heatmap_mat', this.scene);
      this.heatmapMat.backFaceCulling = false;
      this.heatmapMat.disableLighting = true;
      this.heatmapPlane.material = this.heatmapMat;
      this.hmDbgLogGroundUv(this.heatmapPlane, 'plotly_heatmap_plane');
    } else {
      // 若尺寸變動：重建（最簡單、最穩）
      const old = this.heatmapPlane;
      old.dispose(false, true);
      this.heatmapPlane = undefined;
      return this.ensureHeatmapPlaneForPlotly(floorMesh, sliceY);
    }

    this.heatmapPlane.position.x = centerX;
    this.heatmapPlane.position.z = centerZ;
    this.heatmapPlane.position.y = sliceY + 0.03;
    this.heatmapPlane.isPickable = true;

    // Phase 5.4: Render with ground layer (renderingGroupId=0) so buildings/antennas overlay properly
    this.heatmapPlane.renderingGroupId = 0;
    if (this.heatmapMat) {
      this.heatmapMat.zOffset = 1;
      this.heatmapMat.disableDepthWrite = true;
    }

    // [HEATMAP_PLANE_META] — verify plane bounding box aligns with floor bounding box
    this.heatmapPlane.computeWorldMatrix(true);
    const planeBB = this.heatmapPlane.getBoundingInfo().boundingBox;
    const planeBMin = planeBB.minimumWorld;
    const planeBMax = planeBB.maximumWorld;
    const planeWorldWidth = planeBMax.x - planeBMin.x;
    const planeWorldDepth = planeBMax.z - planeBMin.z;
    const absPos = this.heatmapPlane.getAbsolutePosition();
    
    return this.heatmapPlane;
  }

  // ===== [HEATMAP_PHASE5.1:APPLY_TEXTURE] =====
  // Purpose: Apply PNG dataURL texture to heatmap material
  // ====================================
  private applyPngDataUrlToHeatmap(pngDataUrl: string, traceId?: number): void {
    if (!this.heatmapMat) return;
        
    const tex = new Texture(pngDataUrl, this.scene, true, false);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;

    
    // tex.uScale = -1;
    // tex.uOffset = 1;
    // tex.vScale = -1;
    // tex.vOffset = 1;

    tex.onLoadObservable.add(() => {
      const s = tex.getSize();
          });

    // Phase 5.2: Use emissive to ensure visibility regardless of lighting
    this.heatmapMat.disableLighting = true;
    this.heatmapMat.emissiveTexture = tex;
    this.heatmapMat.opacityTexture = tex;

    // Phase 5.2: Enable transparency mode explicitly
    this.heatmapMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    this.heatmapMat.separateCullingPass = true;
    this.heatmapMat.useAlphaFromDiffuseTexture = true;

    // Phase 5.4: Semi-transparent overlay (default 0.45) to avoid occluding buildings/antennas
    this.heatmapMat.alpha = 0.45;

    // Phase 5.3: Dev-only flipV control for orientation testing.
    // Default is FALSE so texV = meshV — keeps z[0] (field Y=0) aligned with world minZ
    // (= floor-local Y=0, the "lower-left origin" the hover tooltip already reports).
    const DBG_TEX_FLIP_V = (window as any).__hmFlipV ?? false;
    if (this.plotlyHoverMeta) {
      this.plotlyHoverMeta.textureFlipV = DBG_TEX_FLIP_V;
      if (this.plotlyHoverMeta.plotlyReverseY == null) {
        this.plotlyHoverMeta.plotlyReverseY = (window as any).__hmPlotlyReverseY ?? true;
      }
    }
    if (DBG_TEX_FLIP_V) {
      tex.vScale = -1;
      tex.vOffset = 1;
    } else {
      tex.vScale = 1;
      tex.vOffset = 0;
    }
    
    // Phase 5.4: Dev-only alpha control for dynamic transparency testing
    const DBG_ALPHA = (window as any).__hmAlpha;
    if (typeof DBG_ALPHA === 'number') {
      this.heatmapMat.alpha = Math.max(0, Math.min(1, DBG_ALPHA));
    }
    if (this.DEBUG_HEATMAP) {
                }
      }

  // ===== [HEATMAP_PHASE3.3:RAY_BLOCKER_ATTENUATION] =====
  // Purpose: Compute total blocker attenuation via multi-height ray casting
  // ====================================
  private computeBlockerAttenuation(
    antennaPos: Vector3,
    samplePos: Vector3,
    blockers: AbstractMesh[]
  ): number {
    if (!this.scene || blockers.length === 0) {
      return 0;
    }

    // Multi-height ray band for accurate building intersection
    const rayHeights = [1.05, 5, 10];
    const hitBlockerSet = new Set<AbstractMesh>();

    for (const h of rayHeights) {
      const origin = antennaPos.clone();
      const target = samplePos.clone();
      origin.y = h;
      target.y = h;

      const dir = target.subtract(origin);
      const len = dir.length();
      if (len <= 0.001) continue;

      const ray = new Ray(origin, dir.normalize(), len);

      // No predicate - get all hits
      const hits = this.scene.multiPickWithRay(ray) ?? [];

      for (const hit of hits) {
        const picked = hit?.pickedMesh as AbstractMesh | null;
        if (!picked) continue;

        // Walk up parent chain to find a registered blocker mesh
        let cur: any = picked;
        while (cur) {
          if (blockers.includes(cur as AbstractMesh)) {
            hitBlockerSet.add(cur as AbstractMesh);
            break;
          }
          cur = cur.parent ?? null;
        }
      }
    }

    // Accumulate attenuation from unique hit blockers
    let totalAttenuation = 0;
    const hitArr = Array.from(hitBlockerSet);
    for (const mesh of hitArr) {
      const raw = (mesh as any)?.metadata?.attenuationDB;
      const n = Number(raw);
      const att = (Number.isFinite(n) && n > 0) ? n : 15;
      totalAttenuation += att;
    }

    // Debug: inspect first hit mesh
    const m0 = hitArr[0] ?? null;
    
    
    return totalAttenuation;
  }

  private computeAttenuationMultiRay(
    antennaPos: Vector3,
    samplePos: Vector3,
    blockers: AbstractMesh[]
  ): { att: number; hitCount: number; hitNames: string[] } {
    if (!this.scene || blockers.length === 0) {
      return { att: 0, hitCount: 0, hitNames: [] };
    }

    const rayHeights = [1.05, 5, 10];
    const hitBlockerSet = new Set<AbstractMesh>();

    for (const h of rayHeights) {
      const origin = antennaPos.clone();
      const target = samplePos.clone();
      origin.y = h;
      target.y = h;

      const dir = target.subtract(origin);
      const len = dir.length();
      if (len <= 0.001) continue;

      const ray = new Ray(origin, dir.normalize(), len);
      const hits = this.scene.multiPickWithRay(ray) ?? [];

      for (const hit of hits) {
        const picked = hit?.pickedMesh as AbstractMesh | null;
        if (!picked) continue;

        let cur: any = picked;
        while (cur) {
          if (blockers.includes(cur as AbstractMesh)) {
            hitBlockerSet.add(cur as AbstractMesh);
            break;
          }
          cur = cur.parent ?? null;
        }
      }
    }

    let totalAttenuation = 0;
    const hitArr = Array.from(hitBlockerSet);
    for (const mesh of hitArr) {
      const raw = (mesh as any)?.metadata?.attenuationDB ?? (mesh as any)?.metadata?.attenuation;
      const n = Number(raw);
      const att = (Number.isFinite(n) && n > 0) ? n : 15;
      totalAttenuation += att;
    }

    const hitNames = hitArr.slice(0, 3).map(m => m.name);
    return { att: totalAttenuation, hitCount: hitArr.length, hitNames };
  }

  // ===== [HEATMAP_PHASE3.2:GRID_RSRP_BATCH] =====
  // Purpose: Compute RSRP for all grid points (with blocker attenuation)
  // ====================================
  private computeRSRPMatrixForGrid(
    antennaPos: Vector3,
    meta: any,
    cellSize: number,
    blockers: AbstractMesh[]
  ): Map<string, number> {
    // [Heatmap][RSRP] temp ensure pickable for blockers (dev/validation)
    for (const b of blockers) {
      b.isPickable = true;
    }

    const rsrpMap = new Map<string, number>();

    // Find antenna cell index for debug logging
    const antennaI = Math.floor((antennaPos.x - meta.min.x) / cellSize);
    const antennaJ = Math.floor((antennaPos.z - meta.min.z) / cellSize);

    for (let iz = 0; iz < meta.nz; iz++) {
      for (let ix = 0; ix < meta.nx; ix++) {
        const samplePos = this.getHeatmapSamplePoint(meta.min, ix, iz, cellSize, this.plotlyHeatmapSliceHeight);
        
        // Compute base RSRP (no blocker)
        const baseRSRP = this.computeRSRP_NoBlocker(antennaPos, samplePos);
        
        // Apply blocker attenuation
        const blockerAtt = this.computeBlockerAttenuation(antennaPos, samplePos, blockers);
        const finalRSRP = baseRSRP - blockerAtt;
        
        
        const key = `${ix},${iz}`;
        rsrpMap.set(key, finalRSRP);

        // ===== [DBG] Log antenna cell for verification
        if (ix === antennaI && iz === antennaJ) {
          const d = Vector3.Distance(antennaPos, samplePos);
          const d_km = d / 1000;
          const freqMHz = 3500;
          const fspl = 32.44 + 20 * Math.log10(d_km) + 20 * Math.log10(freqMHz);
          
          // Get blocker hits for this cell
          const direction = samplePos.subtract(antennaPos);
          const length = direction.length();
          const dirNorm = direction.length() > 0.01 ? direction.normalize() : new Vector3(1, 0, 0);
          const ray = new Ray(antennaPos, dirNorm, length);
          
          let hitNames: string[] = [];
          if (this.scene) {
            const hits = this.scene.multiPickWithRay(
              ray,
              (mesh: Mesh) => blockers.includes(mesh as AbstractMesh)
            );
            if (hits) {
              hitNames = hits.slice(0, 5).map(h => h.pickedMesh?.name ?? '(null)');
            }
          }
          
                  }
      }
    }

    return rsrpMap;
  }

  // ===== [HEATMAP_PHASE5.4A:DBG_STRONGEST_MARKER] =====
  // Purpose: Dev-only marker for strongest RSRP point
  // ====================================
  private upsertHeatmapStrongestMarker(pos: Vector3): void {
    if (!this.guardEditWrite('upsertHeatmapStrongestMarker')) return;
    if (!this.scene) return;

    const name = 'heatmap_dbg_strongest';
    if (!this.heatmapDbgStrongestMarker || this.heatmapDbgStrongestMarker.isDisposed()) {
      const m = MeshBuilder.CreateSphere(name, { diameter: 1.0 }, this.scene);
      m.isPickable = false;
      m.renderingGroupId = 3;

      const mat = new StandardMaterial('heatmap_dbg_strongest_mat', this.scene);
      mat.disableLighting = true;
      mat.emissiveColor = new Color3(1, 0, 1); // 紫色
      m.material = mat;

      this.heatmapDbgStrongestMarker = m;
    }

    this.heatmapDbgStrongestMarker.position.copyFrom(pos);
    this.heatmapDbgStrongestMarker.position.y += 0.25;
      }

  private upsertHeatmapAltStrongestMarker(pos: Vector3): void {
    if (!this.scene) return;

    const name = 'heatmap_dbg_strongest_alt';
    if (!this.dbgAltStrongestMarker || this.dbgAltStrongestMarker.isDisposed()) {
      const m = MeshBuilder.CreateSphere(name, { diameter: 0.8 }, this.scene);
      m.isPickable = false;
      m.renderingGroupId = 3;

      const mat = new StandardMaterial('heatmap_dbg_strongest_alt_mat', this.scene);
      mat.disableLighting = true;
      mat.emissiveColor = new Color3(0, 1, 1); // 青色
      m.material = mat;

      this.dbgAltStrongestMarker = m;
    }

    this.dbgAltStrongestMarker.position.copyFrom(pos);
    this.dbgAltStrongestMarker.position.y += 0.35;
  }

  // ===== [HEATMAP_PHASE5.4B:DBG_ANTENNA_CELL_MARKER] =====
  // Purpose: Dev-only marker for antenna cell center
  // ====================================
  private upsertHeatmapAntennaCellMarker(pos: Vector3): void {
    if (!this.guardEditWrite('upsertHeatmapAntennaCellMarker')) return;
    if (!this.scene) return;

    const name = 'heatmap_dbg_antenna_cell';
    if (!this.heatmapDbgAntennaCellMarker || this.heatmapDbgAntennaCellMarker.isDisposed()) {
      const m = MeshBuilder.CreateSphere(name, { diameter: 1.0 }, this.scene);
      m.isPickable = false;
      m.renderingGroupId = 3;

      const mat = new StandardMaterial('heatmap_dbg_antenna_cell_mat', this.scene);
      mat.disableLighting = true;
      mat.emissiveColor = new Color3(1, 0.4, 0); // 橘色
      m.material = mat;

      this.heatmapDbgAntennaCellMarker = m;
    }

    this.heatmapDbgAntennaCellMarker.position.copyFrom(pos);
    this.heatmapDbgAntennaCellMarker.position.y += 0.25;
  }

  // ===== [HEATMAP_RESOLUTION:PHASE0.2] =====
  // Purpose: Map resolution mode to cell size in meters
  // ====================================
  private resolveHeatmapCellSize(): number {
    let cellSize: number;

    switch (this.heatmapResolutionMode) {
      case 'preview':
        cellSize = 10;
        break;
      case 'standard':
        cellSize = 5;
        break;
      case 'detail':
        cellSize = 3;
        break;
      default:
        cellSize = 10; // Fallback to preview
    }

        return cellSize;
  }

  // ===== [DEV:HEATMAP_DEBUG] =====
  // Purpose: Setup keyboard shortcuts for resolution mode (dev-only)
  // ====================================
  private setupDevHeatmapDebugControls(): void {
    if (!isDevMode()) return;

    this.devHeatmapKeydownHandler = (e: KeyboardEvent) => {
      if (!this.isEditMode()) return;
      // Don't intercept if in input field
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.contentEditable === 'true') {
        return;
      }

      if (e.key === '1') {
        this.heatmapResolutionMode = 'preview';
                e.stopPropagation();
      } else if (e.key === '2') {
        this.heatmapResolutionMode = 'standard';
                e.stopPropagation();
      } else if (e.key === '3') {
        this.heatmapResolutionMode = 'detail';
                e.stopPropagation();
      }
    };

    window.addEventListener('keydown', this.devHeatmapKeydownHandler, { capture: true });
      }

  // ===== [GRIDBUILDER:PHASE1.1] =====
  // Purpose: Build grid metadata using world bounding box
  // ====================================
  private buildHeatmapGridMeta(floorMesh: AbstractMesh, cellSize: number): { min: Vector3; max: Vector3; width: number; depth: number; nx: number; nz: number; } {
    const bb = floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;

    const width = max.x - min.x;
    const depth = max.z - min.z;

    const nx = Math.ceil(width / cellSize);
    const nz = Math.ceil(depth / cellSize);

    
    return { min, max, width, depth, nx, nz };
  }

  // ===== [GRIDBUILDER:PHASE1.2] =====
  // Purpose: Get world coordinate of grid cell center
  // ====================================
  private getHeatmapSamplePoint(min: Vector3, i: number, j: number, cellSize: number, sliceHeight: number): Vector3 {
    return new Vector3(
      min.x + (i + 0.5) * cellSize,
      sliceHeight,
      min.z + (j + 0.5) * cellSize
    );
  }

  // ===== [HEATMAP_DBG:WORLD_TO_INDEX] =====
  // Helper: map a world (x,z) back to heatmap grid index (i,j)
  private hmDbgWorldToGridIndex(
    min: Vector3,
    cellSize: number,
    nx: number,
    nz: number,
    x: number,
    z: number
  ): { i: number; j: number } {
    const fi = (x - min.x) / cellSize - 0.5;
    const fj = (z - min.z) / cellSize - 0.5;
    let i = Math.floor(fi);
    let j = Math.floor(fj);
    i = Math.max(0, Math.min(nx - 1, i));
    j = Math.max(0, Math.min(nz - 1, j));
    return { i, j };
  }

  // ===== [DBG:COORDINATE_OVERLAYS] =====
  private dbgGeoCornerRoot: TransformNode | null = null;
  private dbgWorldAxisRoot: TransformNode | null = null;
  private dbgHeatmapAxisRoot: TransformNode | null = null;
  private dbgFloorMinAxisRoot: TransformNode | null = null;
  private dbgHeatmapPointRoot: TransformNode | null = null;

  private dbgDisposeRoot(root: TransformNode | null): void {
    try {
      root?.dispose(false, true);
    } catch {
      // ignore
    }
  }

  private dbgCreateMarkerSphere(
    root: TransformNode,
    name: string,
    pos: Vector3,
    color: Color3,
    diameter: number = 1.0
  ): Mesh {
    const sphere = MeshBuilder.CreateSphere(name, { diameter }, this.scene!);
    sphere.position.copyFrom(pos);

    const mat = new StandardMaterial(`${name}_mat`, this.scene!);
    mat.disableLighting = true;
    mat.emissiveColor = color;
    mat.diffuseColor = color;

    sphere.material = mat;
    sphere.isPickable = false;
    sphere.setParent(root);

    return sphere;
  }

  private dbgStrongestIndexToWorldCenter(
    min: Vector3,
    cellSize: number,
    i: number,
    j: number
  ): Vector3 {
    return this.getHeatmapSamplePoint(min, i, j, cellSize, this.heatmapSliceHeight);
  }

  private dbgGetCellCenter(min: Vector3, cellSize: number, i: number, j: number): Vector3 {
    return new Vector3(
      min.x + (i + 0.5) * cellSize,
      this.heatmapSliceHeight,
      min.z + (j + 0.5) * cellSize
    );
  }

  private dbgCompareZMatrixWithWorld(): void {
    const enable = (window as any).__dbgCheckZMapping === true;
    if (!enable) return;

    if (!this.plotlyHoverZ || !this.plotlyHoverMeta || !this.scene) {
      console.warn('[DBG][Z_MAPPING] missing data');
      return;
    }

    const z = this.plotlyHoverZ;
    const meta = this.plotlyHoverMeta;

    const min = meta.min;
    const cellSize = meta.cellSize;

    const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));

    const samples = [
      { name: 'origin', i: 0, j: 0 },
      { name: 'center', i: clamp(Math.floor(meta.nx / 2), meta.nx), j: clamp(Math.floor(meta.nz / 2), meta.nz) },

      { name: 'offdiag_A', i: clamp(50, meta.nx), j: clamp(200, meta.nz) },
      { name: 'offdiag_B', i: clamp(200, meta.nx), j: clamp(50, meta.nz) },
      { name: 'offdiag_C', i: clamp(120, meta.nx), j: clamp(240, meta.nz) },
      { name: 'offdiag_D', i: clamp(240, meta.nx), j: clamp(120, meta.nz) },

      { name: 'maxCorner', i: meta.nx - 1, j: meta.nz - 1 },
    ];

    
    for (const s of samples) {
      const vA = z[s.i]?.[s.j];
      const vB = z[s.j]?.[s.i];

      const worldA = this.dbgGetCellCenter(min, cellSize, s.i, s.j);
      const worldB = this.dbgGetCellCenter(min, cellSize, s.j, s.i);

          }
  }

  private dbgRefreshGeoCorners(): void {
    this.dbgDisposeRoot(this.dbgGeoCornerRoot);
    this.dbgGeoCornerRoot = null;

    const enable = (window as any).__dbgShowGeoCorners === true;
    if (!enable || !this.floorMesh || !this.scene) return;

    const bb = this.floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;

    const sw = new Vector3(min.x, min.y, min.z);
    const nw = new Vector3(min.x, max.y, max.z);
    const ne = new Vector3(max.x, max.y, max.z);
    const se = new Vector3(max.x, min.y, min.z);

    const root = new TransformNode('[DBG-GEO-CORNER-ROOT]', this.scene);
    this.dbgGeoCornerRoot = root;

    const mk = (pos: Vector3, name: string, color: Color3) => {
      const sphere = MeshBuilder.CreateSphere(name, { diameter: 0.8 }, this.scene!);
      sphere.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      sphere.material = mat;
      sphere.setParent(root);
    };

    mk(sw, '[DBG-GEO-CORNER] SW', new Color3(0, 1, 0)); // green
    mk(nw, '[DBG-GEO-CORNER] NW', new Color3(0, 0, 1)); // blue
    mk(ne, '[DBG-GEO-CORNER] NE', new Color3(1, 0, 0)); // red
    mk(se, '[DBG-GEO-CORNER] SE', new Color3(1, 1, 0)); // yellow

      }

  private dbgRefreshWorldAxes(): void {
    this.dbgDisposeRoot(this.dbgWorldAxisRoot);
    this.dbgWorldAxisRoot = null;

    const enable = (window as any).__dbgShowWorldAxes === true;
    if (!enable || !this.scene) return;

    const root = new TransformNode('[DBG-WORLD-AXIS-ROOT]', this.scene);
    this.dbgWorldAxisRoot = root;

    const origin = new Vector3(0, 0.1, 0);
    const len = 20;
    const plusX = new Vector3(len, 0.1, 0);
    const plusZ = new Vector3(0, 0.1, len);

    const mkSphere = (pos: Vector3, name: string, color: Color3) => {
      const s = MeshBuilder.CreateSphere(name, { diameter: 0.6 }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      s.material = mat;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.setParent(root);
    };

    mkSphere(origin, '[DBG-WORLD-AXIS] O', new Color3(1, 1, 1)); // white
    mkSphere(plusX, '[DBG-WORLD-AXIS] +X', new Color3(1, 0, 0)); // red
    mkSphere(plusZ, '[DBG-WORLD-AXIS] +Z', new Color3(0, 0, 1)); // blue

    mkAxis(origin, plusX, '[DBG-WORLD-AXIS-LINE] +X', new Color3(1, 0, 0));
    mkAxis(origin, plusZ, '[DBG-WORLD-AXIS-LINE] +Z', new Color3(0, 0, 1));

      }

  private dbgRefreshHeatmapAxes(): void {
    this.dbgDisposeRoot(this.dbgHeatmapAxisRoot);
    this.dbgHeatmapAxisRoot = null;

    const enable = (window as any).__dbgShowHeatmapAxes === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const meta = this.buildHeatmapGridMeta(this.floorMesh, this.plotlyHeatmapCellSize);
    const hm00 = this.getHeatmapSamplePoint(meta.min, 0, 0, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight);
    const hm10 = meta.nx > 1
      ? this.getHeatmapSamplePoint(meta.min, 1, 0, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight)
      : hm00;
    const hm01 = meta.nz > 1
      ? this.getHeatmapSamplePoint(meta.min, 0, 1, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight)
      : hm00;

    const root = new TransformNode('[DBG-HM-AXIS-ROOT]', this.scene);
    this.dbgHeatmapAxisRoot = root;

    const mkSphere = (pos: Vector3, name: string, color: Color3) => {
      const s = MeshBuilder.CreateSphere(name, { diameter: 0.5 }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      s.material = mat;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.setParent(root);
    };

    mkSphere(hm00, '[DBG-HM-AXIS] HM(0,0)', new Color3(1, 1, 1)); // white
    mkSphere(hm10, '[DBG-HM-AXIS] HM(1,0)', new Color3(1, 0, 1)); // magenta
    mkSphere(hm01, '[DBG-HM-AXIS] HM(0,1)', new Color3(0, 1, 1)); // cyan

    mkAxis(hm00, hm10, '[DBG-HM-AXIS-LINE] I', new Color3(1, 0, 1));
    mkAxis(hm00, hm01, '[DBG-HM-AXIS-LINE] J', new Color3(0, 1, 1));

      }

  private dbgRefreshFloorMinAxes(): void {
    this.dbgDisposeRoot(this.dbgFloorMinAxisRoot);
    this.dbgFloorMinAxisRoot = null;

    const enable = (window as any).__dbgShowFloorMinAxes === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const bb = this.floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const len = 12;

    const origin = new Vector3(min.x, 0.15, min.z);
    const plusX = new Vector3(min.x + len, 0.15, min.z);
    const plusZ = new Vector3(min.x, 0.15, min.z + len);

    const root = new TransformNode('[DBG-FLOOR-MIN-AXIS-ROOT]', this.scene);
    this.dbgFloorMinAxisRoot = root;

    const mkSphere = (pos: Vector3, name: string, color: Color3, diameter: number) => {
      const s = MeshBuilder.CreateSphere(name, { diameter }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      mat.disableLighting = true;
      s.material = mat;
      s.isPickable = false;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.isPickable = false;
      line.setParent(root);
    };

    mkSphere(origin, '[DBG-FLOOR-MIN-AXIS] O', new Color3(1, 1, 1), 1.2);
    mkSphere(plusX, '[DBG-FLOOR-MIN-AXIS] +X', new Color3(1, 0, 0), 0.6);
    mkSphere(plusZ, '[DBG-FLOOR-MIN-AXIS] +Z', new Color3(0, 0, 1), 0.6);
    mkAxis(origin, plusX, '[DBG-FLOOR-MIN-AXIS-LINE] +X', new Color3(1, 0, 0));
    mkAxis(origin, plusZ, '[DBG-FLOOR-MIN-AXIS-LINE] +Z', new Color3(0, 0, 1));

      }

  private dbgCompareBBoxSouthWestWithFloorMin(): void {
    try {
      const enable = (window as any).__dbgCompareSW === true;
      if (!enable) return;

      const mapCoordinateService = this.coord as any;
      if (!this.scene || !this.floorMesh || !mapCoordinateService) return;

      const bbox =
        (this as any).committedMapMeta?.bbox ??
        mapCoordinateService.committedBBox ??
        mapCoordinateService.lastBBox;

      if (!bbox || bbox.south == null || bbox.west == null) {
        console.warn('[DBG][SW_COMPARE] bbox not available', bbox);
        return;
      }

      const bb = this.floorMesh.getBoundingInfo().boundingBox;
      const floorMin = bb.minimumWorld;

      const swFromBBox = mapCoordinateService.convertToVector3(
        bbox.south,
        bbox.west
      );

      const dx = swFromBBox.x - floorMin.x;
      const dz = swFromBBox.z - floorMin.z;

          } catch (e) {
      console.error('[DBG][SW_COMPARE][ERROR]', e);
    }
  }

  private dbgRefreshHeatmapPointMarkers(): void {
    this.dbgDisposeRoot(this.dbgHeatmapPointRoot);
    this.dbgHeatmapPointRoot = null;

    const enable = (window as any).__dbgShowHeatmapPoints === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const { antennas } = this.p2_collectSignalNodes(this.scene);
    const bs = antennas?.[0] ?? null;

    if (!bs || !this.plotlyHoverMeta || !this.plotlyHoverZ) {
      console.warn('[DBG][HEATMAP_POINTS] missing required data', {
        hasBs: !!bs,
        hasMeta: !!this.plotlyHoverMeta,
        hasZ: !!this.plotlyHoverZ,
      });
      return;
    }

    const root = new TransformNode('[DBG-HEATMAP-POINT-ROOT]', this.scene);
    this.dbgHeatmapPointRoot = root;

    // Use resolveBsWorldPosition to avoid double-offset when row.x/y are already world coords
    const bsRows = this.fieldDomainStore.snapshot?.existingBs ?? [];
    const bsRow0 = bsRows[0] ?? null;
    const floorBBForDbg = this.floorMesh.getBoundingInfo().boundingBox;
    const floorMinForDbg = floorBBForDbg.minimumWorld;
    const floorMaxForDbg = floorBBForDbg.maximumWorld;
    const bsResolvedDbg = bsRow0 != null
      ? this.resolveBsWorldPosition(
          bsRow0.x, bsRow0.y,
          { x: floorMinForDbg.x, z: floorMinForDbg.z },
          { x: floorMaxForDbg.x, z: floorMaxForDbg.z }
        )
      : null;
    const bsWorld = bsResolvedDbg != null
      ? new Vector3(bsResolvedDbg.worldX, this.heatmapSliceHeight, bsResolvedDbg.worldZ)
      : null;
    if (!bsWorld) return;

    const bsMarkerPos = new Vector3(bsWorld.x, this.heatmapSliceHeight + 0.6, bsWorld.z);
    this.dbgCreateMarkerSphere(
      root,
      '[DBG-HEATMAP-POINT] BS_WORLD',
      bsMarkerPos,
      new Color3(1, 0, 0),
      1.2
    );

    const meta = this.plotlyHoverMeta;
    const cellSizeX = (meta as any).cellSizeX ?? meta.cellSize;
    const cellSizeZ = (meta as any).cellSizeZ ?? meta.cellSize;

    const rawFi = (bsWorld.x - meta.min.x) / cellSizeX - 0.5;
    const rawFj = (bsWorld.z - meta.min.z) / cellSizeZ - 0.5;

    const idx = {
      i: Math.max(0, Math.min(meta.nx - 1, Math.floor(rawFi))),
      j: Math.max(0, Math.min(meta.nz - 1, Math.floor(rawFj))),
    };

    const bsCellCenter = new Vector3(
      meta.min.x + (idx.i + 0.5) * cellSizeX,
      this.heatmapSliceHeight,
      meta.min.z + (idx.j + 0.5) * cellSizeZ
    );
    this.dbgCreateMarkerSphere(
      root,
      '[DBG-HEATMAP-POINT] BS_CELL_CENTER',
      new Vector3(bsCellCenter.x, this.heatmapSliceHeight + 0.9, bsCellCenter.z),
      new Color3(1, 0.5, 0),
      1.0
    );

    let bestValue = Number.NEGATIVE_INFINITY;
    let bestI = -1;  // X-axis index
    let bestJ = -1;  // Z-axis index
    // plotlyHoverZ layout: [j][i]  (outer=j/Z-axis, inner=i/X-axis)
    for (let j = 0; j < this.plotlyHoverZ.length; j++) {
      const row = this.plotlyHoverZ[j] ?? [];
      for (let i = 0; i < row.length; i++) {
        const v = row[i];
        if (!Number.isFinite(v)) continue;
        if (v > bestValue) {
          bestValue = v;
          bestI = i;  // X-axis
          bestJ = j;  // Z-axis
        }
      }
    }

    const strongestCenter =
      new Vector3(
        meta.min.x + (bestI + 0.5) * cellSizeX,
        this.heatmapSliceHeight,
        meta.min.z + (bestJ + 0.5) * cellSizeZ
      );

    
    if (!strongestCenter) {
      if (this.DEBUG_HEATMAP) { console.warn('[DBG][HEATMAP_POINTS] strongest cell not found'); }
      return;
    }

        this.dbgCreateMarkerSphere(
      root,
      '[DBG-HEATMAP-POINT] STRONGEST_CELL_FINAL',
      new Vector3(strongestCenter.x, this.heatmapSliceHeight + 1.2, strongestCenter.z),
      new Color3(0.6, 0, 1),
      1.0
    );

      }

  refreshDebugCoordinateOverlays(): void {
    this.dbgRefreshGeoCorners();
    this.dbgRefreshWorldAxes();
    this.dbgRefreshHeatmapAxes();
    this.dbgRefreshFloorMinAxes();
    this.dbgCompareBBoxSouthWestWithFloorMin();
    this.dbgRefreshHeatmapPointMarkers();
  }

  // ===== [HEATMAP_DBG:Z_PATTERN] =====
  // Enabled only when window.__hmDbgPattern is set ('corners'|'gradJ'|'gradI'|'singleHot')
  private hmDbgBuildPatternZ(nx: number, nz: number, mode: 'corners' | 'gradJ' | 'gradI' | 'singleHot'): number[][] {
    const z: number[][] = Array.from({ length: nz }, () => Array.from({ length: nx }, () => 0));

    if (mode === 'corners') {
      z[0][0] = 100;                  // top-left
      z[0][nx - 1] = 200;             // top-right
      z[nz - 1][0] = 300;             // bottom-left
      z[nz - 1][nx - 1] = 400;        // bottom-right
      return z;
    }

    if (mode === 'gradJ') {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) z[j][i] = j;
      return z;
    }

    if (mode === 'singleHot') {
      const ci = Math.floor(nx / 2);
      const cj = Math.floor(nz / 2);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          z[j][i] = i === ci && j === cj ? 100 : 0;
        }
      }
      return z;
    }

    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) z[j][i] = i;
    return z;
  }

  // ===== [HEATMAP_DBG:UV_LOG] =====
  // Enabled only when window.__hmDbgUV === true
  private hmDbgLogGroundUv(mesh: Mesh, tag: string): void {
    try {
      if ((window as any).__hmDbgUV !== true) return;

      const uv = mesh.getVerticesData(VertexBuffer.UVKind);
      if (!uv || uv.length < 8) {
        console.warn(`[Heatmap][UVDBG] ${tag} uv missing/too-short`, { len: uv?.length ?? 0 });
        return;
      }

      const head = uv.slice(0, 8);
      let uMin = Number.POSITIVE_INFINITY, uMax = Number.NEGATIVE_INFINITY;
      let vMin = Number.POSITIVE_INFINITY, vMax = Number.NEGATIVE_INFINITY;
      for (let k = 0; k < uv.length; k += 2) {
        const u = uv[k], v = uv[k + 1];
        uMin = Math.min(uMin, u); uMax = Math.max(uMax, u);
        vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
      }
          } catch (e) {
      console.warn('[Heatmap][UVDBG] exception', e);
    }
  }

  // ===== [SIM_API_PHASE4][SINR_HEATMAP_EXTRACTOR] =====
  private parseBackendZValue(raw: any): number | null {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;

    if (Array.isArray(raw)) {
      for (const value of raw) {
        const parsed = typeof value === 'number' ? value : Number(value);
        if (Number.isFinite(parsed)) return parsed;
      }
      return null;
    }

    if (typeof raw === 'string') {
      try {
        return this.parseBackendZValue(JSON.parse(raw));
      } catch {
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : null;
      }
    }

    return null;
  }

  private readBackendCellValue(cell: any): number | null {
    if (typeof cell === 'number') {
      return Number.isFinite(cell) ? cell : null;
    }

    if (Array.isArray(cell)) {
      for (const value of cell) {
        const parsed = typeof value === 'number' ? value : Number(value);
        if (Number.isFinite(parsed)) return parsed;
      }
      return null;
    }

    if (cell === null || cell === undefined) return null;

    const parsed = Number(cell);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Legacy sinr/snr raw grid resolution — always via getHeatmap protocol block first.
  private pickLegacySinrRawMapFromResult(result: any): any[][] | null {
    const mapKey = heatmapMapKeyForDistributionMode('sinr', this.resultProtocol);
    return mapKey ? resolveProtocolHeatmapLegacyRawMap(result, this.resultProtocol, mapKey) : null;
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
        if (this.DEBUG_HEATMAP) { console.warn('[HEATMAP][Z_LEVELS] failed to parse zValue', raw, err); }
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

  // Backend raw 2D grid → canonical heatmap matrix z[j][i] (mode-agnostic).
  // skipOrient: ray-tracing radioMap.values[slice] is already raw[x][y], bottom-left (0,0).
  private extractBackendHeatmapMatrix(
    rawMap: any,
    result: any,
    skipOrient = false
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

    const resolutionNum =
      Number(inputMeta?.resolution) ||
      Number(result?.input?.resolution) ||
      1;
    const cellSizeForOrient =
      Number.isFinite(resolutionNum) && resolutionNum > 0 ? resolutionNum : 1;

    const widthMetaForOrient = Number(inputMeta?.width);
    const heightMetaForOrient = Number(inputMeta?.height);
    // skipOrient=true means the caller already guarantees raw[fieldX][fieldY] with bottom-left
    // origin (ray tracing backend always sends this layout — no per-slice guessing needed).
    const orientedRawMap = skipOrient
      ? (rawMap as any[][])
      : orientHeatmapRawToFieldAxes(
          rawMap as any[][],
          widthMetaForOrient,
          heightMetaForOrient,
          cellSizeForOrient
        );

    // Step 1: dimensions (iterative). Backend layout: raw[i][j] where i = X-axis, j = Z-axis.
    const nx_raw = orientedRawMap.length;
    let nz_raw = 0;
    for (let i = 0; i < nx_raw; i++) {
      const row = orientedRawMap[i];
      const len = Array.isArray(row) ? row.length : 0;
      if (len > nz_raw) nz_raw = len;
    }

    const totalCells = nx_raw * nz_raw;
    
    if (nx_raw <= 0 || nz_raw <= 0) {
            return null;
    }

    // Step 1.5: z-level — ray tracing passes a pre-sliced 2D grid; pathloss may still be 3D per cell.
    const zLevels = this.parseBackendZValues(result?.input?.zValue);
    const zIndex = skipOrient
      ? -1
      : this.resolveHeatmapZIndex(zLevels, this.heatmapSliceHeight);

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
            const num = Number(picked);
            outRow[j] = Number.isFinite(num) ? num : null;
          } else {
            const num = Number(cell);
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
        : (Number(this.plotlyHeatmapSliceHeight) || 1.5);

    
    const widthMeta = Number(inputMeta?.width);
    const heightMeta = Number(inputMeta?.height);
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

  // ====================================
  // Unified world-meta resolver for backend heatmap (resolution-first).
  // Prioritizes backend input.resolution as cell size; warns + falls back to backendWidth/colCount
  // when they disagree, and warns when floor mesh extent differs from backend expected size.
  // ====================================
  private resolveBackendHeatmapWorldMeta(
    backend: { nx: number; nz: number; cellSize: number; width: number; height: number },
    floorMesh: AbstractMesh | null | undefined
  ): {
    resolution: number;
    floorMinX: number;
    floorMinZ: number;
    floorWorldWidth: number;
    floorWorldDepth: number;
    backendWidth: number;
    backendHeight: number;
    colCount: number;
    rowCount: number;
    cellSizeX: number;
    cellSizeZ: number;
  } {
    const bb = floorMesh?.getBoundingInfo().boundingBox;
    const floorMinVec = bb?.minimumWorld ?? new Vector3(0, 0, 0);
    const floorMaxVec = bb?.maximumWorld ?? new Vector3(backend.width || backend.nx, 0, backend.height || backend.nz);
    const floorWorldWidth = floorMaxVec.x - floorMinVec.x;
    const floorWorldDepth = floorMaxVec.z - floorMinVec.z;

    const resolution = backend.cellSize > 0 ? backend.cellSize : 1;
    const backendWidth = backend.width > 0 ? backend.width : backend.nx * resolution;
    const backendHeight = backend.height > 0 ? backend.height : backend.nz * resolution;
    const colCount = backend.nx;
    const rowCount = backend.nz;

    // Primary: use resolution as cell size
    let cellSizeX = resolution;
    let cellSizeZ = resolution;

    // Fallback: if backendWidth/colCount disagrees with resolution, use that instead + warn
    if (colCount > 0 && backendWidth > 0) {
      const bwPerCell = backendWidth / colCount;
      if (Math.abs(bwPerCell - resolution) > 0.1) {
        console.warn('[HEATMAP_WORLD_META] cellSizeX: backendWidth/colCount differs from resolution — using backendWidth/colCount', {
          resolution, backendWidthPerCell: +bwPerCell.toFixed(4), colCount, backendWidth,
        });
        cellSizeX = bwPerCell;
      }
    }
    if (rowCount > 0 && backendHeight > 0) {
      const bhPerCell = backendHeight / rowCount;
      if (Math.abs(bhPerCell - resolution) > 0.1) {
        console.warn('[HEATMAP_WORLD_META] cellSizeZ: backendHeight/rowCount differs from resolution — using backendHeight/rowCount', {
          resolution, backendHeightPerCell: +bhPerCell.toFixed(4), rowCount, backendHeight,
        });
        cellSizeZ = bhPerCell;
      }
    }

    // Warn if floor mesh extent differs from backend expected extent (silent misalignment guard)
    const expectedWidth = colCount * cellSizeX;
    const expectedDepth = rowCount * cellSizeZ;
    if (Math.abs(floorWorldWidth - expectedWidth) > 1) {
      console.warn('[HEATMAP_WORLD_META] floorWorldWidth vs backend expectedWidth mismatch', {
        floorWorldWidth: +floorWorldWidth.toFixed(2), expectedWidth: +expectedWidth.toFixed(2),
        colCount, cellSizeX,
      });
    }
    if (Math.abs(floorWorldDepth - expectedDepth) > 1) {
      console.warn('[HEATMAP_WORLD_META] floorWorldDepth vs backend expectedDepth mismatch', {
        floorWorldDepth: +floorWorldDepth.toFixed(2), expectedDepth: +expectedDepth.toFixed(2),
        rowCount, cellSizeZ,
      });
    }

    
    return {
      resolution,
      floorMinX: floorMinVec.x,
      floorMinZ: floorMinVec.z,
      floorWorldWidth,
      floorWorldDepth,
      backendWidth,
      backendHeight,
      colCount,
      rowCount,
      cellSizeX,
      cellSizeZ,
    };
  }

  // ====================================
  // Unified cell-index → world-coordinate conversion.
  // i = X/column index, j = Z/row index.
  // worldX = floorMinX + (i + 0.5) * cellSizeX
  // worldZ = floorMinZ + (j + 0.5) * cellSizeZ
  // ====================================
  private heatmapCellToWorld(
    i: number,
    j: number,
    meta: { floorMinX: number; floorMinZ: number; cellSizeX: number; cellSizeZ: number }
  ): { worldX: number; worldZ: number } {
    return {
      worldX: meta.floorMinX + (i + 0.5) * meta.cellSizeX,
      worldZ: meta.floorMinZ + (j + 0.5) * meta.cellSizeZ,
    };
  }

  // ====================================
  // Detect whether a store existingBs row's x/y values are already Babylon world coords
  // or local/math offsets from floorMin (SW corner). Avoids double-offset bug.
  //
  // World test:  row.x in [floorMin.x - tol, floorMax.x + tol]
  //              row.y in [floorMin.z - tol, floorMax.z + tol]
  // Local test:  row.x in [-tol, floorWorldWidth  + tol]
  //              row.y in [-tol, floorWorldDepth + tol]
  // ====================================
  private resolveBsWorldPosition(
    rowX: number,
    rowY: number,
    floorMin: { x: number; z: number },
    floorMax: { x: number; z: number }
  ): { worldX: number; worldZ: number; detectedCoordSpace: 'world' | 'local' | 'unknown' } {
    const floorW = floorMax.x - floorMin.x;
    const floorD = floorMax.z - floorMin.z;
    const tol = 50; // metres — large enough for BS placed near edge, small enough to disambiguate

    const inWorldX = rowX >= floorMin.x - tol && rowX <= floorMax.x + tol;
    const inWorldZ = rowY >= floorMin.z - tol && rowY <= floorMax.z + tol;
    if (inWorldX && inWorldZ) {
      return { worldX: rowX, worldZ: rowY, detectedCoordSpace: 'world' };
    }

    const inLocalX = rowX >= -tol && rowX <= floorW + tol;
    const inLocalZ = rowY >= -tol && rowY <= floorD + tol;
    if (inLocalX && inLocalZ) {
      return { worldX: floorMin.x + rowX, worldZ: floorMin.z + rowY, detectedCoordSpace: 'local' };
    }

    console.warn('[BS_COORD_SOURCE][OUT_OF_RANGE]', {
      rowX, rowY,
      floorMin, floorMax,
      floorW: +floorW.toFixed(2), floorD: +floorD.toFixed(2),
      note: 'row.x/y fits neither world range nor local/math range',
    });
    return { worldX: rowX, worldZ: rowY, detectedCoordSpace: 'unknown' };
  }

  // Compatibility: legacy sinr resolution + extractBackendHeatmapMatrix.
  private extractBackendSinrHeatmap(result: any): {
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
        
    const rawMap = this.pickLegacySinrRawMapFromResult(result);
    if (!rawMap) {
      return null;
    }
    const extracted = this.extractBackendHeatmapMatrix(rawMap, result);
        return extracted;
  }

  private buildRayTracingCoverageHeatmapMatrix(
    result: any,
    threshold: string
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

  /**
   * Discrete Plotly colorscale for coverageMap.
   * z is in [-0.5, maxId + 0.5]; integer k is one solid color (0 = no signal).
   */
  private buildDiscreteCoverageBsColorscale(
    maxId: number,
    uniqueIds: number[]
  ): Array<[number, string]> {
    const count = Math.max(1, Math.round(maxId) + 1);
    if (count <= 1) {
      return [
        [0, this.HM_COVERAGE_UNCOVERED_COLOR],
        [1, this.HM_COVERAGE_UNCOVERED_COLOR],
      ];
    }

    const palette = this.HM_COVERAGE_BS_PALETTE;
    const bands: { id: number; color: string }[] = [
      { id: 0, color: this.HM_COVERAGE_UNCOVERED_COLOR },
    ];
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

  /** Positive base-station ids present in a coverageMap matrix. */
  private collectCoverageBsIds(
    z: (number | null)[][]
  ): { maxId: number; uniqueIds: number[] } | null {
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

  /**
   * Coverage heatmap from backend `coverageMap` (BS ID per cell; null/≤0 = no signal).
   * Cell values stay as the base-station number so each station can use its own color.
   */
  private buildCoverageHeatmapFromCoverageMap(result: any): {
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

  /**
   * Coverage heatmap: prefer backend `coverageMap`; fallback to threshold on RF metric maps.
   */
  private buildCoverageHeatmapMatrix(
    result: any,
    threshold: string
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

    
    let metricExtracted: ReturnType<
      EditSceneComponent['extractBackendHeatmapMatrix']
    > | null = null;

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

  // Backend 2D map for `mode` from completeCalcResult (Phase 2: selection only).
  private getBackendHeatmapSourceByMode(
    result: any,
    mode: DistributionMode,
    protocol: ResultProtocolKey = this.resultProtocol
  ): any[][] | null {
    const mapKey = heatmapMapKeyForDistributionMode(
      mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate' | 'coverage',
      protocol
    );
    if (!mapKey) {
            return null;
    }

    const raw = resolveProtocolHeatmapLegacyRawMap(result, protocol, mapKey);
    const hasSource = Array.isArray(raw) && raw.length > 0;
        return hasSource ? raw : null;
  }

  private getActiveProtocolHeatmapUe(): Record<string, unknown> | null {
    const result = this.lastCompleteCalcResult ?? this.completeCalcResult;
    if (!result) return null;
    return getProtocolHeatmapUe(result, this.resultProtocol);
  }

  private hasPerHeightValuesInCellArray(source: any): boolean {
    if (!Array.isArray(source) || source.length === 0) return false;
    const firstRow = source.find((row: any) => Array.isArray(row) && row.length > 0);
    if (!firstRow) return false;
    const firstCell = firstRow.find((cell: any) => cell != null);
    return Array.isArray(firstCell);
  }

  private resolveHeatmapMatrixByModeAndHeight(
    result: any,
    mode: string,
    sliceHeight: number
  ): any[] | null {
    
    // Coverage derives its matrix internally from rsrp/sinr — no raw source at this layer.
    if (mode === 'coverage') {
      return [];
    }

    const source = this.getBackendHeatmapSourceByMode(result, mode as DistributionMode);

    if (!source) {
      console.warn('[Heatmap][Render] matrix not found', { mode, sliceHeight });
      return null;
    }

    const hasPerHeightCellArray = this.hasPerHeightValuesInCellArray(source);

    
    if (!hasPerHeightCellArray) {
      console.warn('[Heatmap][SliceHeight] source has no per-height cell array', { mode, sliceHeight });
    }

    return source;
  }

  // ===== [Phase 8] Heatmap render cache (per key: mode + range/threshold + slice) =====
  private clearHeatmapRenderCache(): void {
    const n = this.heatmapRenderCache.size;
    this.heatmapRenderCache.clear();
    this.currentRenderedColorbarState = null;
    // 清除 hover 數據，避免使用舊協議/模式的數據
    this.plotlyHoverZ = null;
    this.plotlyHoverMeta = null;
      }

  private buildColorbarStateForMode(mode: DistributionMode): {
    mode: DistributionMode;
    min: number;
    max: number;
    title: string;
    unit: string;
    colorscale?: any;
  } | null {
    if (mode === 'coverage') {
      return null;
    }
    const meta = this.DIST_MODE_META[mode as keyof typeof this.DIST_MODE_META];
    const range = this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate'];
    if (!meta || !range) {
      return null;
    }
    const title =
      mode === 'sinr' && this.resultProtocol === 'Wi-Fi'
        ? 'SNR (dB)'
        : mode === 'rsrp' && this.resultProtocol === 'Wi-Fi'
          ? 'RSSI (dBm)'
          : meta.title;
    return {
      mode,
      min: range.min,
      max: range.max,
      title,
      unit: meta.unit,
      colorscale: meta.colorscale,
    };
  }

  /** Call only after heatmap PNG + hover state successfully applied (fresh or cache). */
  private commitColorbarSnapshotForMode(mode: DistributionMode): void {
    if (mode === 'coverage') {
      this.renderPlotlyColorbar();
      return;
    }

    const snap = this.buildColorbarStateForMode(mode);
    if (!snap || snap.min >= snap.max) {
      return;
    }
    this.currentRenderedColorbarState = snap;
    this.heatmapMinValue = snap.min;
    this.heatmapMaxValue = snap.max;
    this.bannerDynamicRange = { min: snap.min, max: snap.max };
        this.renderPlotlyColorbar();
    this.cdr.detectChanges();
  }

  private buildHeatmapCacheKey(mode: DistributionMode): string {
    const slice = Number(this.heatmapSliceHeight);
    const proto = this.resultProtocol;
    const engine = this.computeEngineMode;
    if (mode === 'coverage') {
      return `v7|${proto}|${engine}|${mode}|th:${this.coverageThreshold}|slice:${slice}`;
    }
    const r =
      mode === 'sinr'
        ? this.committedRangeByMode.sinr
        : mode === 'rsrp'
          ? this.committedRangeByMode.rsrp
          : mode === 'dl_rate'
            ? this.committedRangeByMode.dl_rate
            : this.committedRangeByMode.ul_rate;
    const rm = r ?? { min: 0, max: 0 };
    return `v6|${proto}|${engine}|${mode}|r:${rm.min}:${rm.max}|slice:${slice}`;
  }

  private cloneHeatmapZForCache(z: (number | null)[][]): (number | null)[][] {
    return z.map((row) => row.slice());
  }

  private snapshotPlotlyHoverMetaForCache(): any {
    const m = this.plotlyHoverMeta as any;
    if (!m?.min || !m?.max) {
      return m ? { ...m } : null;
    }
    return {
      ...m,
      min: m.min.clone(),
      max: m.max.clone(),
    };
  }

  private async restoreHeatmapFromCache(entry: CachedHeatmapRender): Promise<boolean> {
    if (!this.floorMesh) {
      console.warn('[HEATMAP][CACHE] restore skipped: no floorMesh');
      return false;
    }

    this.plotlyHoverZ = entry.hoverZ.map((row) => row.slice());
    const hm = entry.hoverMeta;
    if (hm?.min?.clone && hm?.max?.clone) {
      this.plotlyHoverMeta = {
        ...hm,
        min: hm.min.clone(),
        max: hm.max.clone(),
      };
    } else {
      this.plotlyHoverMeta = hm;
    }

    this.plotlyHoverUnit = entry.unit as typeof this.plotlyHoverUnit;
    this.coverageHoverUsesBsId = entry.mode === 'coverage' && !!entry.coverageUsesBsId;
    this.plotlyHeatmapCellSize = entry.cellSize;
    this.plotlyHeatmapSliceHeight = entry.sliceY;

    if (entry.dynamicRange) {
      this.heatmapMinValue = entry.dynamicRange.min;
      this.heatmapMaxValue = entry.dynamicRange.max;
      if (entry.mode !== 'coverage') {
        const rangeMode = entry.mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate';
        this.committedRangeByMode[rangeMode] = {
          min: entry.dynamicRange.min,
          max: entry.dynamicRange.max,
        };
        this.bannerDynamicRange = {
          min: entry.dynamicRange.min,
          max: entry.dynamicRange.max,
        };
      }
    }

    this.ensureHeatmapPlaneForPlotly(this.floorMesh, entry.sliceY);
    this.applyPngDataUrlToHeatmap(entry.imageBase64);
    this.setupPlotlyHeatmapPointerTracking();
    this.isSimulationDone = true;

    this.commitColorbarSnapshotForMode(entry.mode);

    return true;
  }

  /**
   * Phase 2: build a display-only matrix for Plotly (does not mutate input).
   * Layout matches backend z[j][i]: outer = nz (rows), inner = nx (cols).
   * If within maxCells, returns the same matrix reference (identical to no-downsample path).
   */
  private downsampleHeatmapMatrixForDisplay(
    matrix: (number | null)[][],
    maxCells: number
  ): {
    displayMatrix: (number | null)[][];
    displayNx: number;
    displayNz: number;
    rowStep: number;
    colStep: number;
    applied: boolean;
  } {
    const rawNz = matrix.length;
    const rawNx = rawNz > 0 ? matrix[0]?.length ?? 0 : 0;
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

  /**
   * Debug-only: compare geodetic north/south vs world Z vs heatmap row/texture conventions (no behavior change).
   */
  private dbgLogNorthSouthInversionProbe(params: {
    rawNx: number;
    rawNz: number;
    displayNx: number;
    displayNz: number;
    cellSize: number;
    backendWorldWidth: number;
    backendWorldDepth: number;
  }): void {
    const w = window as any;

    const bbox =
      (this as any).committedMapMeta?.bbox ??
      this.coord.committedBBox ??
      this.coord.lastBBox;

    const midLon =
      bbox && Number.isFinite(bbox.east) && Number.isFinite(bbox.west)
        ? (bbox.east + bbox.west) / 2
        : null;

    const midLat =
      bbox && Number.isFinite(bbox.north) && Number.isFinite(bbox.south)
        ? (bbox.north + bbox.south) / 2
        : null;

    let plusZIncreasesNorth: boolean | null = null;
    let plusXIncreasesEast: boolean | null = null;
    if (bbox && midLon != null) {
      const zn = this.coord.convertToVector3(bbox.north, midLon).z;
      const zs = this.coord.convertToVector3(bbox.south, midLon).z;
      plusZIncreasesNorth = zn !== zs ? zn > zs : null;
    }
    if (bbox && midLat != null) {
      const xe = this.coord.convertToVector3(midLat, bbox.east).x;
      const xw = this.coord.convertToVector3(midLat, bbox.west).x;
      plusXIncreasesEast = xe !== xw ? xe > xw : null;
    }

    const zLowEndCardinal =
      plusZIncreasesNorth === true
        ? 'south'
        : plusZIncreasesNorth === false
          ? 'north'
          : 'unknown_Z';
    const zHighEndCardinal =
      plusZIncreasesNorth === true
        ? 'north'
        : plusZIncreasesNorth === false
          ? 'south'
          : 'unknown_Z';
    const xLowEndCardinal =
      plusXIncreasesEast === true
        ? 'west'
        : plusXIncreasesEast === false
          ? 'east'
          : 'unknown_X';
    const xHighEndCardinal =
      plusXIncreasesEast === true
        ? 'east'
        : plusXIncreasesEast === false
          ? 'west'
          : 'unknown_X';

    
    if (bbox && midLon != null) {
      const vNorth = this.coord.convertToVector3(bbox.north, midLon);
      const vSouth = this.coord.convertToVector3(bbox.south, midLon);
          }

    type BSample = { name: string; cz: number; minZ: number; maxZ: number; osmId?: string };
    const buildingSamples: BSample[] = [];
    if (this.scene) {
      for (const m of this.scene.meshes) {
        const meta = (m as any).metadata;
        const t = meta?.type;
        if (t !== 'building' && t !== 'osm_building') continue;
        try {
          m.computeWorldMatrix(true);
          const bbw = m.getBoundingInfo().boundingBox;
          const c = bbw.centerWorld;
          buildingSamples.push({
            name: m.name,
            cz: c.z,
            minZ: bbw.minimumWorld.z,
            maxZ: bbw.maximumWorld.z,
            osmId: meta?.osmId,
          });
        } catch {
          /* skip */
        }
      }
    }
    buildingSamples.sort((a, b) => b.cz - a.cz);
    const top3 = buildingSamples.slice(0, 3);
    const bottom3 = buildingSamples.slice(Math.max(0, buildingSamples.length - 3));
    const allMinZ = buildingSamples.length
      ? Math.min(...buildingSamples.map((s) => s.minZ))
      : null;
    const allMaxZ = buildingSamples.length
      ? Math.max(...buildingSamples.map((s) => s.maxZ))
      : null;
    
                    if (this.floorMesh) {
      const bb = this.floorMesh.getBoundingInfo().boundingBox;
      const mn = bb.minimumWorld;
      const mx = bb.maximumWorld;
          } else {
          }

    const vNz =
      bbox && midLon != null ? this.coord.convertToVector3(bbox.north, midLon).z : null;
    const vSz =
      bbox && midLon != null ? this.coord.convertToVector3(bbox.south, midLon).z : null;
    
    if (this.DEBUG_HEATMAP) {
      
      
          }
  }

  // ===== [SIM_API_PHASE4–7][BACKEND_HEATMAP_RENDER] sinr / rsrp / dl / ul / coverage =====
  private async renderBackendHeatmapFromCompleteCalcResult(
    mode: DistributionMode
  ): Promise<boolean> {

    const staleLocalStrongest = this.scene?.getMeshByName('heatmap_dbg_strongest');
    if (staleLocalStrongest) {
            try {
        staleLocalStrongest.dispose();
      } catch {}
    }

    if ((this as any).heatmapDbgStrongestMarker) {
      try {
        (this as any).heatmapDbgStrongestMarker.dispose();
      } catch {}
      (this as any).heatmapDbgStrongestMarker = null;
    }

    const traceId = Date.now();
    if (this.DEBUG_HEATMAP) {
                      }

    if (
      mode !== 'sinr' &&
      mode !== 'rsrp' &&
      mode !== 'dl_rate' &&
      mode !== 'ul_rate' &&
      mode !== 'coverage'
    ) {
      console.warn(
        '[HEATMAP][RENDER] unsupported mode for backend heatmap render',
        { mode }
      );
      return false;
    }

    // Dispose local-sim strongest marker so it doesn't duplicate with backend heatmap marker
    if (this.heatmapDbgStrongestMarker && !this.heatmapDbgStrongestMarker.isDisposed()) {
            this.heatmapDbgStrongestMarker.dispose();
      (this as any).heatmapDbgStrongestMarker = undefined;
    }

    const result = this.lastCompleteCalcResult;
    if (!result) {
      console.warn('[HEATMAP][RENDER] no lastCompleteCalcResult');
      return false;
    }
    
    const cacheKey = this.buildHeatmapCacheKey(mode);
    const cached = this.heatmapRenderCache.get(cacheKey);
    if (cached && cached.mode === mode) {
      const rNonCov =
        mode !== 'coverage' ? this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate'] : undefined;
            return await this.restoreHeatmapFromCache(cached);
    }

    const rNonCovMiss =
      mode !== 'coverage'
        ? this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate']
        : undefined;
    
    let plotlyHeatmapExtra: {
      colorscale?: any;
      zsmooth?: false | 'best';
    } = {};

    try {
      let backend: {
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
      };
      let actualSourceLabel: string;
      let committedRange: { min: number; max: number };

      if (mode === 'coverage') {
        if (this.computeEngineMode === 'rayTracing') {
          const cov = this.buildRayTracingCoverageHeatmapMatrix(result, this.coverageThreshold);
          if (!cov) {
                        return false;
          }
          backend = cov;
          actualSourceLabel = 'getHeatmap.rayTracing.radioMap (coverage derived)';
        } else {
                const cov = this.buildCoverageHeatmapMatrix(result, this.coverageThreshold);
        if (!cov) {
                    return false;
        }
        backend = cov;
                actualSourceLabel =
          'backend coverageMap (renderBackendHeatmapFromCompleteCalcResult)';
        }
        const bsCoverage =
          backend.coverageBsIds === true ? this.collectCoverageBsIds(backend.z) : null;
        if (bsCoverage) {
          committedRange = { min: -0.5, max: bsCoverage.maxId + 0.5 };
          plotlyHeatmapExtra = {
            colorscale: this.buildDiscreteCoverageBsColorscale(
              bsCoverage.maxId,
              bsCoverage.uniqueIds
            ),
            zsmooth: false,
          };
          this.coverageHoverUsesBsId = true;
        } else {
          committedRange = { min: 0, max: 1 };
          plotlyHeatmapExtra = {
            colorscale: this.HM_COLORSCALE_COVERAGE_BINARY,
            zsmooth: false,
          };
          this.coverageHoverUsesBsId = backend.coverageBsIds === true;
        }
        this.applyHeatmapExtractedRange('coverage', 0, 1);
        this.logHeatmapModeSourceAndRange(
          'coverage',
          committedRange.min,
          committedRange.max,
          actualSourceLabel
        );
        const completeCalcResult = this.lastCompleteCalcResult;
        this.debugHeatmapMatrix('backend-coverage-before-plotly', backend.z as any);
              } else {
        this.coverageHoverUsesBsId = false;
        let rawForMatrix: any[][] | null = null;
        let raySectionMeta: { min: number; max: number; title: string; unit: string } | null = null;

        if (this.computeEngineMode === 'rayTracing') {
          const zIndex = resolveRayTracingSliceIndex(result, this.heatmapSliceHeight);
          const rtSection = resolveRayTracingHeatmapLegacyRaw(
            result,
            mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate' | 'coverage',
            zIndex
          );
          rawForMatrix = rtSection?.raw ?? null;
          raySectionMeta = rtSection;
          actualSourceLabel = 'getHeatmap.rayTracing.radioMap';
        } else {
        const rawMap = this.getBackendHeatmapSourceByMode(result, mode);

        rawForMatrix =
          mode === 'sinr'
            ? rawMap != null && Array.isArray(rawMap) && rawMap.length > 0
              ? rawMap
              : this.pickLegacySinrRawMapFromResult(result)
            : rawMap;
        actualSourceLabel =
          mode === 'sinr'
            ? `backend ${this.resultProtocol} ${heatmapMapKeyForDistributionMode('sinr', this.resultProtocol)}`
            : mode === 'rsrp'
              ? `backend ${this.resultProtocol} ${heatmapMapKeyForDistributionMode('rsrp', this.resultProtocol)}`
              : mode === 'dl_rate'
                ? 'backend dlThroughputMap (renderBackendHeatmapFromCompleteCalcResult)'
                : 'backend ulThroughputMap (renderBackendHeatmapFromCompleteCalcResult)';
        }

        const mapDebugTag =
          mode === 'sinr'
            ? '[SINR_DEBUG][sinrMap]'
            : mode === 'rsrp'
              ? '[RSRP_DEBUG][rsrpMap]'
              : mode === 'dl_rate'
                ? '[DL_RATE_DEBUG][throughputMap]'
                : '[UL_RATE_DEBUG][ulThroughputMap]';

        
        if (
          !rawForMatrix ||
          !Array.isArray(rawForMatrix) ||
          rawForMatrix.length === 0
        ) {
          console.warn('[HEATMAP][RENDER] no backend map rows for mode', { mode });
                    return false;
        }

                // Ray tracing: backend always sends raw[fieldX][fieldY], bottom-left origin → skipOrient.
        const skipOrient = this.computeEngineMode === 'rayTracing';
        const extracted = this.extractBackendHeatmapMatrix(rawForMatrix, result, skipOrient);
        if (!extracted) {
                    return false;
        }
        backend = extracted;
        
        if (
          raySectionMeta &&
          Number.isFinite(raySectionMeta.min) &&
          Number.isFinite(raySectionMeta.max) &&
          raySectionMeta.min < raySectionMeta.max
        ) {
          backend = {
            ...backend,
            min: raySectionMeta.min,
            max: raySectionMeta.max,
          };
        }

        
        if (this.computeEngineMode !== 'rayTracing') {
          this.applyHeatmapExtractedRange(mode, backend.min, backend.max);
        }
        // Use the committed range (respects user-adjusted range when allowHeatmapExtractedRangeSync=false)
        committedRange =
          this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate'] ??
          { min: backend.min, max: backend.max };

        this.logHeatmapModeSourceAndRange(
          mode,
          committedRange.min,
          committedRange.max,
          actualSourceLabel
        );

        const completeCalcResult = this.lastCompleteCalcResult;
        const zMatrix = backend.z as any;
        this.debugHeatmapMatrix(`backend-${mode}-before-plotly`, zMatrix);
              }

      if (this.DEBUG_HEATMAP) {
                      }

      const { z, nx, nz, cellSize, sliceY, min, max, width, height } = backend;

      // --- Unified display extent: always use floorMesh world bounds as single source of truth ---
      const floorBBDisplay = this.floorMesh?.getBoundingInfo().boundingBox;
      const floorMin = floorBBDisplay?.minimumWorld?.clone() ?? new Vector3(0, 0, 0);
      const floorMax = floorBBDisplay?.maximumWorld?.clone() ?? new Vector3(width, 0, height);
      const floorWidth = floorMax.x - floorMin.x;
      const floorDepth = floorMax.z - floorMin.z;

      
      
      const displayDs = this.downsampleHeatmapMatrixForDisplay(
        z,
        this.MAX_PLOTLY_HEATMAP_CELLS
      );
      const displayMatrix = displayDs.displayMatrix;
      const displayNx = displayDs.displayNx;
      const displayNz = displayDs.displayNz;

      if (this.DEBUG_HEATMAP) {
                                                      }

      this.dbgLogNorthSouthInversionProbe({
        rawNx: nx,
        rawNz: nz,
        displayNx,
        displayNz,
        cellSize,
        backendWorldWidth: width,
        backendWorldDepth: height,
      });

      const currentMode = mode;
      const selectedMap = z;
      if (this.DEBUG_HEATMAP) {
                        if (!Array.isArray(selectedMap)) {
          console.error('[HEATMAP][ERROR] map is not array', selectedMap);
        } else {
          const rows = selectedMap.length;
          const cols = selectedMap[0]?.length ?? 0;
                    const MAX_SAFE_CELLS = 200_000;
          if (rows * cols > MAX_SAFE_CELLS) {
            console.warn('[HEATMAP][WARNING] matrix too large', { rows, cols, total: rows * cols });
          }
          if (rows > 0 && cols > 0) {
            let validCount = 0;
            let invalidCount = 0;
            let minVal: number | null = null;
            let maxVal: number | null = null;
            for (let r = 0; r < rows; r++) {
              const row = selectedMap[r];
              for (let c = 0; c < cols; c++) {
                const v = row[c];
                if (typeof v === 'number' && !isNaN(v)) {
                  validCount++;
                  if (minVal === null) {
                    minVal = v;
                    maxVal = v;
                  } else {
                    if (v < minVal) minVal = v;
                    if (maxVal !== null && v > maxVal) maxVal = v;
                  }
                } else {
                  invalidCount++;
                }
              }
            }
            const totalCells = rows * cols;
                      }
        }
      }

      // Hover must sample the same matrix/dimensions Plotly baked into the PNG (display grid, not raw).
      this.plotlyHoverZ = displayMatrix as any;
      this.plotlyHeatmapCellSize = cellSize;
      this.plotlyHeatmapSliceHeight = sliceY;
      this.plotlyHoverUnit =
        mode === 'coverage'
          ? ''
          : (this.DIST_MODE_META[mode] ?? this.DIST_MODE_META.rsrp).unit;

      // Always derive hover meta from floorMesh world extent + backend resolution — never reuse stale values.
      // Resolution (cellSize) is the primary cell size; floorWidth/nx is only a fallback when they disagree.
      const worldMeta = this.resolveBackendHeatmapWorldMeta(
        { nx, nz, cellSize, width, height },
        this.floorMesh
      );
      const displayCellSizeX = worldMeta.cellSizeX;
      const displayCellSizeZ = worldMeta.cellSizeZ;

      this.plotlyHoverMeta = {
        min: floorMin.clone(),
        max: floorMax.clone(),
        nx: displayNx,
        nz: displayNz,
        cellSize,
        cellSizeX: displayCellSizeX,
        cellSizeZ: displayCellSizeZ,
        sliceY,
      } as any;

      if (this.DEBUG_HEATMAP) {
                      }

      // ===== [ORIGIN_DEBUG] 確認後端 heatmap origin 和場景座標的對應（sinr / rsrp / dl / ul 共用） =====
      if (this.floorMesh && mode !== 'coverage') {
        const floorBB = this.floorMesh.getBoundingInfo().boundingBox;
        const floorMin = floorBB.minimumWorld;  // 場景西南角

        // 後端 BS 位置（math 座標系）
        const p2Result = this.p2_collectSignalNodes(this.scene);
        const bsMesh = p2Result.antennas[0] ?? null;
        const bsScenePos = bsMesh?.getAbsolutePosition?.() ?? null;
        const bsMathPos = bsScenePos
          ? this.toMathPositionFromSceneXYZ(bsScenePos.x, bsScenePos.y, bsScenePos.z)
          : null;

        // ===== [BACKEND_INPUT_DEBUG] Compare frontend math BS vs backend input =====
        const backendInput: any = (this.lastCompleteCalcResult as any)?.input ?? null;
        const backendBsPos =
          backendInput?.bsPosition ??
          backendInput?.bs ??
          backendInput?.bsList?.defaultBs?.[0]?.position ??
          null;

                // ===== END [BACKEND_INPUT_DEBUG] =====

        // backend map 的尺寸和 cellSize（z[j][i]）
        const rows = z.length;
        const cols = z[0]?.length ?? 0;

        // 如果後端 origin = 場域左下角，BS 在 map 的 index 應該是：
        const expectedRowIfOriginBottomLeft = bsMathPos
          ? Math.floor(bsMathPos.y / backend.cellSize)
          : null;
        const expectedColIfOriginBottomLeft = bsMathPos
          ? Math.floor(bsMathPos.x / backend.cellSize)
          : null;

        // 找 map 裡最大值的 index（應該在 BS 附近；RSRP 同樣取 max）
        let maxVal = -Infinity, maxRow = -1, maxCol = -1;
        z.forEach((row, ri) => row.forEach((v, ci) => {
          if (v != null && v > maxVal) { maxVal = v; maxRow = ri; maxCol = ci; }
        }));

        // ===== [ORIGIN_DEBUG_V2] Compare backend row/col hypotheses =====
        if (bsMathPos) {
          const x = Math.floor(bsMathPos.x / backend.cellSize);
          const y = Math.floor(bsMathPos.y / backend.cellSize);

          const hypotheses = {
            row_y_col_x_bottomLeft: {
              row: y,
              col: x,
            },

            row_x_col_y_bottomLeft: {
              row: x,
              col: y,
            },

            row_revY_col_x_topLeft: {
              row: rows - 1 - y,
              col: x,
            },

            row_revX_col_y_rightOrigin: {
              row: rows - 1 - x,
              col: y,
            },
          };

          const deltas = Object.fromEntries(
            Object.entries(hypotheses).map(([key, idx]) => [
              key,
              {
                dRow: maxRow - idx.row,
                dCol: maxCol - idx.col,
                absRow: Math.abs(maxRow - idx.row),
                absCol: Math.abs(maxCol - idx.col),
                manhattan: Math.abs(maxRow - idx.row) + Math.abs(maxCol - idx.col),
              },
            ])
          );

                  }
        // ===== END ORIGIN_DEBUG_V2 =====

              }
      // ===== END ORIGIN_DEBUG =====

      // [STRONGEST_COMPARE] — summary for verifying BS vs heatmap max alignment
      if (this.floorMesh) {
        const floorBBForStrongest = this.floorMesh.getBoundingInfo().boundingBox;
        const floorMinForStrongest = floorBBForStrongest.minimumWorld;
        const floorMaxForStrongest = floorBBForStrongest.maximumWorld;
        const floorWidthForStrongest = floorMaxForStrongest.x - floorMinForStrongest.x;
        const floorDepthForStrongest = floorMaxForStrongest.z - floorMinForStrongest.z;
        const strongestSource = this.plotlyHoverZ ?? [];
        // Use resolveBackendHeatmapWorldMeta for consistent resolution-first cell sizing
        const wmStrongest = this.resolveBackendHeatmapWorldMeta(
          { nx: backend.nx, nz: backend.nz, cellSize: backend.cellSize, width: backend.width, height: backend.height },
          this.floorMesh
        );
        const displayCellSizeX = wmStrongest.cellSizeX;
        const displayCellSizeZ = wmStrongest.cellSizeZ;

        // [BS_STORE_SNAPSHOT_TRACE] — snapshot all store rows at render time with coord-space detection
        {
          const snapRows = this.fieldDomainStore.snapshot?.existingBs ?? [];
                  }

        // [BS_COORD_SOURCE] Resolve BS position using coord-space detection
        const bsRows = this.fieldDomainStore.snapshot?.existingBs ?? [];
        const bsRow0 = bsRows[0] ?? null;
        const bsFloorMinForRes = { x: floorMinForStrongest.x, z: floorMinForStrongest.z };
        const bsFloorMaxForRes = { x: floorMaxForStrongest.x, z: floorMaxForStrongest.z };
        const bsResolved = bsRow0 != null
          ? this.resolveBsWorldPosition(bsRow0.x, bsRow0.y, bsFloorMinForRes, bsFloorMaxForRes)
          : null;
        const bsRawWorldX = bsResolved?.worldX ?? null;
        const bsRawWorldZ = bsResolved?.worldZ ?? null;

        const bsCellCol = bsRawWorldX != null ? Math.floor((bsRawWorldX - floorMinForStrongest.x) / displayCellSizeX) : -1;
        const bsCellRow = bsRawWorldZ != null ? Math.floor((bsRawWorldZ - floorMinForStrongest.z) / displayCellSizeZ) : -1;
        // Only use bsCell for tie-breaking if it falls inside the matrix
        const bsCellInBounds = bsCellRow >= 0 && bsCellRow < wmStrongest.rowCount
          && bsCellCol >= 0 && bsCellCol < wmStrongest.colCount;
        const hasBsCell = bsCellInBounds;

        // [BS_MESH_STORE_COMPARE] — compare each BS mesh world position with its matched store row
        {
          const p2ForCmp = this.p2_collectSignalNodes(this.scene);
          const bsMeshes: AbstractMesh[] = p2ForCmp.antennas ?? [];
          const storeRowsForCmp = this.fieldDomainStore.snapshot?.existingBs ?? [];
          const cmpFloorMin = { x: floorMinForStrongest.x, z: floorMinForStrongest.z };
          const cmpFloorMax = { x: floorMaxForStrongest.x, z: floorMaxForStrongest.z };
          const comparisons = bsMeshes.map((mesh: AbstractMesh) => {
            const absPos = mesh.getAbsolutePosition();
            const metaRowId = (mesh.metadata as any)?.rowId ?? (mesh.metadata as any)?.ownerId ?? null;
            const matchedRow = metaRowId != null
              ? storeRowsForCmp.find((r: any) => r.id === metaRowId)
              : storeRowsForCmp.find((r: any) => r.ownerMeshId === mesh.uniqueId || r.meshId === mesh.uniqueId);
            const rowRes = matchedRow != null
              ? this.resolveBsWorldPosition(matchedRow.x, matchedRow.y, cmpFloorMin, cmpFloorMax)
              : null;
            const dist = rowRes != null
              ? Math.sqrt((absPos.x - rowRes.worldX) ** 2 + (absPos.z - rowRes.worldZ) ** 2)
              : null;
            return {
              meshName: mesh.name,
              meshUniqueId: mesh.uniqueId,
              meshAbsPos: { x: absPos.x, y: absPos.y, z: absPos.z },
              metaRowId,
              matchedRowId: matchedRow?.id ?? null,
              matchedRowXY: matchedRow ? { x: matchedRow.x, y: matchedRow.y } : null,
              resolvedWorld: rowRes ? { x: rowRes.worldX, z: rowRes.worldZ } : null,
              coordSpace: rowRes?.detectedCoordSpace ?? null,
              distMeshToRow_m: dist,
            };
          });
                  }

        // Phase 1: find global maxVal
        let scMaxVal = -Infinity;
        for (let ri = 0; ri < strongestSource.length; ri++) {
          const row = strongestSource[ri] ?? [];
          for (let ci = 0; ci < row.length; ci++) {
            const v = row[ci];
            if (v == null || !Number.isFinite(v)) continue;
            if ((v as number) > scMaxVal) scMaxVal = v as number;
          }
        }

        // Phase 2: among all maxVal cells, pick the one closest to bsCell (tie-break)
        let scMaxRow = -1;
        let scMaxCol = -1;
        let scBestDist2 = Infinity;
        let scCandidateCount = 0;
        const scTieCandidates: { ri: number; ci: number; dist2: number }[] = [];
        for (let ri = 0; ri < strongestSource.length; ri++) {
          const row = strongestSource[ri] ?? [];
          for (let ci = 0; ci < row.length; ci++) {
            const v = row[ci];
            if (v == null || !Number.isFinite(v)) continue;
            if (Math.abs((v as number) - scMaxVal) > 1e-9) continue;
            scCandidateCount++;
            const dist2 = hasBsCell
              ? (ri - bsCellRow) ** 2 + (ci - bsCellCol) ** 2
              : (scMaxRow < 0 ? 0 : Infinity);
            if (scTieCandidates.length < 10) scTieCandidates.push({ ri, ci, dist2 });
            if (scMaxRow < 0 || dist2 < scBestDist2) {
              scBestDist2 = dist2;
              scMaxRow = ri;
              scMaxCol = ci;
            }
          }
        }

        // Use heatmapCellToWorld helper for consistent coordinate conversion
        const wmForCell = {
          floorMinX: floorMinForStrongest.x,
          floorMinZ: floorMinForStrongest.z,
          cellSizeX: displayCellSizeX,
          cellSizeZ: displayCellSizeZ,
        };
        const strongestWorld = this.heatmapCellToWorld(scMaxCol, scMaxRow, wmForCell);
        const strongestWorldX = strongestWorld.worldX;
        const strongestWorldZ = strongestWorld.worldZ;
        const strongestWorldZReversed = floorMinForStrongest.z + ((backend.nz - 1 - scMaxRow) + 0.5) * displayCellSizeZ;

        const strongestCellCenterX = strongestWorldX;
        const strongestCellCenterZ = strongestWorldZ;

        // [HEATMAP_CELL_TO_WORLD_CHECK]
        
        // Place strongest marker using floor-unified world coordinates
        const _markerSkipped = scMaxRow < 0 || scMaxCol < 0;
        const _markerSkipReason = _markerSkipped
          ? (strongestSource.length === 0 ? 'empty-source-matrix' : 'all-values-non-finite')
          : null;
        if (!_markerSkipped) {
          const dbgMarker = (window as any).__hmDbgMarker ?? true;
          if (dbgMarker) {
            this.upsertHeatmapStrongestMarker(new Vector3(strongestWorldX, sliceY, strongestWorldZ));
          }
        }

        // [HEATMAP_STRONGEST_DEBUG]
        const _srcRows = strongestSource.length;
        const _srcCols = ((strongestSource as any[])[0] ?? []).length;
        const _allVals = (strongestSource as any[][]).flat().filter((v: any) => v != null && Number.isFinite(v));
        const _uniqueVals = new Set(_allVals.map((v: number) => v.toFixed(6)));
        
        const bsCellCenterX =
          floorMinForStrongest.x + (bsCellCol + 0.5) * displayCellSizeX;
        const bsCellCenterZ =
          floorMinForStrongest.z + (bsCellRow + 0.5) * displayCellSizeZ;

        const bsConvertedX = bsCellCenterX;
        const bsConvertedZ = bsCellCenterZ;

                
                
        
        
        // ===== [INVESTIGATION] BS vs Strongest value comparison =====
        const bsValue = bsCellRow >= 0 && bsCellCol >= 0
          ? ((strongestSource[bsCellRow] ?? [])[bsCellCol] ?? null)
          : null;
        
        // ===== [INVESTIGATION] BS 5x5 neighbor values =====
        const bsNeighbor: string[] = [];
        for (let dr = -2; dr <= 2; dr++) {
          const rowParts: string[] = [];
          for (let dc = -2; dc <= 2; dc++) {
            const nr = bsCellRow + dr;
            const nc = bsCellCol + dc;
            const v = nr >= 0 && nc >= 0 ? ((strongestSource[nr] ?? [])[nc] ?? null) : null;
            const marker = dr === 0 && dc === 0 ? '*' : ' ';
            rowParts.push(`${marker}[${nr},${nc}]=${v != null ? (v as number).toFixed(1) : 'null'}`);
          }
          bsNeighbor.push(rowParts.join(' '));
        }
        
        // ===== [INVESTIGATION] Strongest source matrix info =====
        const srcRows = strongestSource.length;
        const srcCols = ((strongestSource as any[])[0] ?? []).length;
        const _calcInput: any = (this.lastCompleteCalcResult as any)?.input ?? null;
        const bsListDefaultBsCount = (_calcInput?.bsList?.defaultBs ?? []).length;
        const availableNewBsNum = _calcInput?.availableNewBsNumber ?? 'unknown';
                // ===== END INVESTIGATION =====
      }

            await this.renderPlotlyHeatmap(
        displayMatrix,
        displayNx,
        displayNz,
        cellSize,
        {
          zmin: committedRange.min,
          zmax: committedRange.max,
          ...plotlyHeatmapExtra,
        },
        traceId,
        {
          rawNx: nx,
          rawNz: nz,
          worldWidth: floorWidth,
          worldDepth: floorDepth,
        }
      );
      
            const pngUrl = await this.exportPlotlyToPngDataUrl(traceId);
            if (pngUrl && this.floorMesh) {
                this.ensureHeatmapPlaneForPlotly(this.floorMesh, sliceY);
                this.applyPngDataUrlToHeatmap(pngUrl, traceId);
                this.setupPlotlyHeatmapPointerTracking();
        
        const dynamicRangeForCache =
          mode === 'coverage'
            ? { min: 0, max: 1 }
            : {
                min: committedRange.min,
                max: committedRange.max,
              };

        const cacheEntry: CachedHeatmapRender = {
          imageBase64: pngUrl,
          hoverZ: this.cloneHeatmapZForCache(
            (this.plotlyHoverZ ?? displayMatrix) as (number | null)[][]
          ),
          hoverMeta: this.snapshotPlotlyHoverMetaForCache(),
          unit: this.plotlyHoverUnit,
          mode,
          cellSize,
          sliceY,
          coverageThreshold: mode === 'coverage' ? this.coverageThreshold : undefined,
          dynamicRange: dynamicRangeForCache,
          coverageUsesBsId: mode === 'coverage' && this.coverageHoverUsesBsId,
        };
        this.heatmapRenderCache.set(cacheKey, cacheEntry);

        const rLog =
          mode !== 'coverage'
            ? this.committedRangeByMode[mode as 'sinr' | 'rsrp' | 'dl_rate' | 'ul_rate']
            : undefined;
        
        this.commitColorbarSnapshotForMode(mode);
      }

      this.isSimulationDone = true;

      if (this.DEBUG_HEATMAP) {
                      }
      return true;
    } catch (err) {
      console.error('[SIM_API_PHASE4][BACKEND_HEATMAP_RENDER] failed', { mode, err });
            return false;
    }
  }

  // Compatibility wrapper for existing call sites.
  private async runBackendSinrHeatmapFromCompleteCalcResult(): Promise<boolean> {
    return this.renderBackendHeatmapFromCompleteCalcResult('sinr');
  }

  // ===== [SIM_API_PHASE1] Helper Methods =====

  /**
   * Build phase 1 task ID
   */
  private buildPhase1TaskId(): string {
    // TODO: Replace with stable UUID generator when available
    const username = this.auth.getUserId() || 'user';
    const timestamp = Date.now();
    const randomStr = Math.random().toString(36).substring(2, 8);
    return `task_${username}_${timestamp}_${randomStr}`;
  }

  /**
   * Resolve phase 1 session ID
   */
  private resolvePhase1SessionId(): string {
    const isValidSession = (v: unknown): v is string =>
      typeof v === 'string' && v.trim().length > 0;

    const authSession = this.auth.getSessionInfo();
    if (isValidSession(authSession)) {
      return authSession.trim();
    }

    const componentSessionCandidates = [
      (this as any).sessionId,
      (this as any).session,
      (this as any).sonSession,
    ];
    for (const candidate of componentSessionCandidates) {
      if (isValidSession(candidate)) {
                return candidate.trim();
      }
    }

    const windowSession = (window as any).__sonSession;
    if (isValidSession(windowSession)) {
            return windowSession.trim();
    }

    try {
      const localStorageKeys = ['son_session', 'sessionId', 'session', '__sonSession'];
      for (const key of localStorageKeys) {
        const value = localStorage.getItem(key);
        if (isValidSession(value)) {
                    return value.trim();
        }
      }
    } catch (err) {
      console.warn('[SIM_API_PHASE3][session] localStorage unavailable', err);
    }

    console.warn('[SIM_API_PHASE3][session] missing session from login API');
    return '';
  }

  /**
   * Collect execution inputs from component state
   */
  private getPlanningSnapshotFromTaskPanel(): any | null {
    if (!this.latestPlanningSnapshot) {
      console.warn('[SIM_API_PHASE3][planning] latestPlanningSnapshot unavailable');
      return null;
    }

        return this.latestPlanningSnapshot;
  }

  private lonToMercX(lonDeg: number): number {
    return this.R_EARTH_META * (lonDeg * Math.PI / 180);
  }

  private latToMercY(latDeg: number): number {
    const maxLat = 85.05112878;
    const lat = Math.max(Math.min(latDeg, maxLat), -maxLat);
    const latRad = lat * Math.PI / 180;
    return this.R_EARTH_META * Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  }

  private measureBBoxMeters(bbox: { south: number; west: number; north: number; east: number }): { widthM: number; heightM: number } {
    const widthM = Math.abs(this.lonToMercX(bbox.east) - this.lonToMercX(bbox.west));
    const heightM = Math.abs(this.latToMercY(bbox.north) - this.latToMercY(bbox.south));
    return { widthM, heightM };
  }

  /** heatmapGrid e.g. '4x4' → 4；不符 /^(\d+)x(\d+)$/ 時為 1 */
  private parseGrid(raw: string): number {
    const match = String(raw ?? '').trim().match(/^(\d+)x(\d+)$/);
    return match ? Number(match[1]) : 1;
  }

  private roundTo2(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 100) / 100;
  }

  /** New Project meta → fieldSettingsState 初始值（不含 bbox 長寬；GIS 長寬由 commit 覆寫） */
  initFieldSettingsFromProjectMeta(meta: any | null): void {
    if (!meta) return;

    this.fieldSettingsState.projectName = String(meta.projectName ?? '');
    this.sceneName = this.fieldSettingsState.projectName || this.sceneName;
    this.restoreCoordInputMode();
    const network = normalizeProjectNetworkType(meta.networkType);
    this.fieldSettingsState.networkType = network;
    this.fieldSettingsState.defaultPathLossModel = buildDefaultPathLossModelForNetwork(network);
    this.fieldSettingsState.band = this.normalizeFiveGBandForNetwork(meta.band, network);
    this.fieldSettingsState.wifiBand = this.normalizeWifiBandForNetwork(meta.wifiBand ?? meta.band, network);
    this.fieldSettingsState.fieldMapSource = meta.fieldMapSource === 'glb' ? 'glb' : 'gis';
    this.syncCommittedNetworkSettingsFromState();

    const sz = meta.fieldSize ?? {};
    const len = Number(sz.length);
    const wid = Number(sz.width);
    const hgt = Number(sz.height);

    if (this.fieldSettingsState.fieldMapSource !== 'gis') {
      this.fieldSettingsState.length = this.roundTo2(len);
      this.fieldSettingsState.width = this.roundTo2(wid);
      this.fieldSettingsState.height = this.roundTo2(hgt);
    } else {
      this.fieldSettingsState.height = this.roundTo2(Number.isFinite(hgt) && hgt > 0 ? hgt : 3.5);
    }

    const heatmapGrid = String(meta.heatmapGrid ?? '').trim();
    if (/^\d+x\d+$/i.test(heatmapGrid)) {
      this.fieldSettingsState.heatmapGrid = heatmapGrid;
    }

    const cutHeightsRaw = Array.isArray(meta.cutHeights) ? meta.cutHeights : [];
    const cutHeights = cutHeightsRaw
      .map((v: any) => String(v ?? '').trim())
      .filter((v: string) => !!v)
      .slice(0, 3);
    if (cutHeights.length > 0) {
      this.fieldSettingsState.cutHeights = [cutHeights[0] ?? '', cutHeights[1] ?? '', cutHeights[2] ?? ''];
    }

    this.fieldSettingsState.solverConfig = normalizePublicSolverConfig(meta.solverConfig);

    const rsrp = Number(meta.rsrpThreshold);
    if (Number.isFinite(rsrp)) {
      this.fieldSettingsState.rsrpThreshold = rsrp;
    }
    const sinr = Number(meta.sinrThreshold);
    if (Number.isFinite(sinr)) {
      this.fieldSettingsState.sinrThreshold = sinr;
    }
  }

  private normalizeFiveGBandForNetwork(raw: unknown, network: ProjectNetworkType): string {
    if (network === 'WiFi') return '';
    const allowed = network === '5G+WiFi'
      ? ['n78', 'n79']
      : ['n78', 'n79', 'n257', 'n258'];
    const value = String(raw ?? '').trim();
    return allowed.includes(value) ? value : 'n78';
  }

  private normalizeWifiBandForNetwork(raw: unknown, network: ProjectNetworkType): string {
    if (network === '5G') return '';
    const allowed = ['2.4GHz', '5GHz', '6GHz', '900MHz'];
    const value = String(raw ?? '').trim();
    return allowed.includes(value) ? value : '2.4GHz';
  }

  /** GIS MapPicker commit：更新 committedMapMeta；僅覆寫 length/width，不動 height */
  applyCommittedMapMeta(data: CommittedMapData): void {
    const bbox = data.bbox;
    const { widthM, heightM } = this.measureBBoxMeters(bbox);
    const roundedWidthM = this.roundTo2(widthM);
    const roundedHeightM = this.roundTo2(heightM);
    const roundedAltitudeM = this.roundTo2(this.fieldSettingsState.height);
    const centerLatitude = (bbox.south + bbox.north) / 2;
    const centerLongitude = (bbox.west + bbox.east) / 2;

    this.committedMapMeta = {
      bbox: { ...bbox },
      widthMeters: roundedWidthM,
      heightMeters: roundedHeightM,
      altitudeMeters: roundedAltitudeM,
      centerLatitude,
      centerLongitude,
    };

    if (this.fieldSettingsState.fieldMapSource === 'gis') {
      this.fieldSettingsState.length = roundedWidthM;
      this.fieldSettingsState.width = roundedHeightM;
    }

    this.syncGpsOriginFromCommittedMap();
  }

  onGpsOriginLatLonEdited(): void {
    this.gpsOriginCustomized = true;
  }

  /** 地圖場域：相對座標原點對齊框選範圍西南角。手動改過緯經度後保留使用者的值。 */
  private syncGpsOriginFromCommittedMap(): void {
    if (this.gpsOriginCustomized) return;
    const meta = this.committedMapMeta;
    if (!meta) return;
    const anchor = anchorFromFieldCenter({
      centerLat: meta.centerLatitude,
      centerLon: meta.centerLongitude,
      lengthMeters: meta.widthMeters,
      widthMeters: meta.heightMeters,
      originAlt: this.fieldSettingsState.gpsOriginAlt,
    });
    this.fieldSettingsState.gpsOriginLat = this.roundCoord(anchor.originLat, 7);
    this.fieldSettingsState.gpsOriginLon = this.roundCoord(anchor.originLon, 7);
  }

  private roundCoord(value: number, digits: number): number {
    if (!Number.isFinite(value)) return 0;
    const scale = 10 ** digits;
    return Math.round(value * scale) / scale;
  }

  private buildDraftFromHistoryDetail(detail: any): { meta: any | null; committed: CommittedMapData | null } {
    const input = detail?.input ?? {};
    const map = input?.map ?? {};
    const mapKind = readHistoryMapKind(map);
    const geoBBox = readHistoryGeoBBox(map);
    const boundsSize = fieldSizeFromGpsBounds(map?.gpsBounds);

    const floorInfo0 = Array.isArray(map?.floorInfo) ? map.floorInfo[0] : null;
    const floorHeight = Number(floorInfo0?.floorHeight);
    const protocol = String(map?.protocol ?? '');
    const lowerProtocol = protocol.toLowerCase();
    const networkType =
      lowerProtocol.includes('5g') && (lowerProtocol.includes('wi-fi') || lowerProtocol.includes('wifi'))
        ? '5G+WiFi'
        : (lowerProtocol.includes('wi-fi') || lowerProtocol.includes('wifi'))
          ? 'WiFi'
          : '5G';

    const resolution = Number(map?.resolution);
    const cutHeightsRaw = Array.isArray(map?.height?.[0]?.sliceHeight) ? map.height[0].sliceHeight : [1.05];
    const cutHeights = cutHeightsRaw
      .map((v: any) => Number(v))
      .filter((v: number) => Number.isFinite(v) && v > 0)
      .slice(0, 3)
      .map((v: number) => String(v));

    const projectName =
      String(
        resolveTaskOutputMetadata(detail).taskName || detail?.taskName || ''
      ).trim() || '未命名專案';
    const band = String(input?.bsList?.defaultBs?.[0]?.params?.band ?? '').trim() || 'n78';

    const meta = {
      projectName,
      fieldMapSource: mapKind === 'glb' ? 'glb' : 'gis',
      networkType,
      band,
      fieldSize: {
        length: Number(map?.length ?? boundsSize?.length ?? 0) || 0,
        width: Number(map?.width ?? boundsSize?.width ?? 0) || 0,
        height: Number.isFinite(floorHeight) && floorHeight > 0 ? floorHeight : 3.5,
      },
      heatmapGrid: Number.isFinite(resolution) && resolution > 0 ? `${resolution}x${resolution}` : '1x1',
      cutHeights: cutHeights.length > 0 ? cutHeights : ['1.05'],
      solverConfig: input?.solverConfig ?? null,
      rsrpThreshold: Number(input?.field?.threshold?.rsrp),
      sinrThreshold: Number(input?.field?.threshold?.sinr),
    };

    const committed = geoBBox
      ? {
          provider: 'osm',
          zoom: 17,
          committedAtISO: new Date().toISOString(),
          bbox: geoBBox,
        } as CommittedMapData
      : null;

    return { meta, committed };
  }

  private toHistoryScenePoint(rawPosition: any): Vector3 {
    const rel = readRelativeMeters(rawPosition, this.currentGpsAnchor());
    const rowX = rel?.x ?? 0;
    const rowY = rel?.y ?? 0;
    const rowZ = rel?.z ?? 0;
    const world = this.floorRowToSceneWorld(rowX, rowY, rowZ);
    return new Vector3(world.x, world.y, world.z);
  }

  /** 歷史 task position → 場景世界座標 + 場域列 floor-local（與放置時 store 寫入一致） */
  private historyPositionToFloorRow(rawPosition: any): {
    x: number;
    y: number;
    z: number;
    world: Vector3;
  } {
    const world = this.toHistoryScenePoint(rawPosition);
    const local = this.sceneWorldToFloorLocalRow(world.x, world.z);
    return {
      x: local.x,
      y: local.y,
      z: world.y,
      world,
    };
  }

  /** 依歷史 protocol 還原正確基站模型（5G 程序化 / WiFi GLB） */
  private async spawnExistingBsFromHistory(
    bs: any,
    placedOn: 'ground' | 'building'
  ): Promise<void> {
    const point = this.historyPositionToFloorRow(bs?.position).world;
    const protocol = String(bs?.protocol ?? '');

    if (isWifiExistingBsProtocol(protocol)) {
      await this.ensureDasAntennaTemplateLoaded();
      this.spawnDasAntennaAt(point, placedOn);
      return;
    }

    this.spawnStandardAntennaProceduralAt(point, placedOn, true);
  }

  private pickAddedRowId<T extends { id: string }>(beforeIds: Set<string>, rows: T[]): string | null {
    for (const row of rows) {
      if (!beforeIds.has(row.id)) {
        return row.id;
      }
    }
    return null;
  }

  private normalizeApiRegionVertices(shape: any): [number, number][] {
    const vertices = Array.isArray(shape?.vertices) ? shape.vertices : [];
    const anchor = this.currentGpsAnchor();
    return vertices
      .map((point: unknown) => readRelativePoint2D(point, anchor))
      .filter((point): point is { x: number; y: number } => !!point)
      .map((point) => [point.x, point.y] as [number, number]);
  }

  private centerFromApiRegion(shape: any, vertices: [number, number][]): [number, number] {
    const center = readRelativePoint2D(shape?.rotateCenter, this.currentGpsAnchor());
    if (center) {
      return [center.x, center.y];
    }
    if (!vertices.length) return [0, 0];
    const xs = vertices.map((p) => p[0]);
    const ys = vertices.map((p) => p[1]);
    return [
      (Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...ys) + Math.max(...ys)) / 2,
    ];
  }

  private apiRegionDimensions(
    vertices: [number, number][],
    center: [number, number],
    angleDeg: number,
  ): { width: number; depth: number } {
    if (!vertices.length) return { width: 50, depth: 50 };
    const rad = (-angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const local = vertices.map(([x, y]) => {
      const dx = x - center[0];
      const dy = y - center[1];
      return [dx * cos - dy * sin, dx * sin + dy * cos] as [number, number];
    });
    const xs = local.map((p) => p[0]);
    const ys = local.map((p) => p[1]);
    const width = Math.max(...xs) - Math.min(...xs);
    const depth = Math.max(...ys) - Math.min(...ys);
    return {
      width: Number.isFinite(width) && width > 0 ? width : 50,
      depth: Number.isFinite(depth) && depth > 0 ? depth : 50,
    };
  }

  private normalizeObstacleColorHex(color: unknown, fallback = '#73805c'): string {
    let raw = String(color ?? '').trim().replace(/^['"]+|['"]+$/g, '');
    if (!raw) return fallback;
    if (!raw.startsWith('#')) raw = `#${raw}`;
    const short = raw.match(/^#([0-9a-fA-F]{3})$/);
    if (short) {
      const [r, g, b] = short[1].split('');
      raw = `#${r}${r}${g}${g}${b}${b}`;
    }
    const long = raw.match(/^#([0-9a-fA-F]{6})/);
    return long ? `#${long[1].toLowerCase()}` : fallback;
  }

  private color3FromRegionColor(color: unknown, fallback = '#8c8c8c'): Color3 {
    const hex = this.normalizeObstacleColorHex(color, fallback);
    try {
      return Color3.FromHexString(hex);
    } catch {
      return Color3.FromHexString(this.normalizeObstacleColorHex(fallback, '#8c8c8c'));
    }
  }

  private isMaterialShared(mesh: AbstractMesh, material: Material): boolean {
    if (!this.scene) return false;
    for (const other of this.scene.meshes) {
      if (other !== mesh && other.material === material) return true;
    }
    return false;
  }

  private ensurePaintableStandardMaterial(mesh: AbstractMesh): StandardMaterial | null {
    if (!this.scene) return null;
    const current = mesh.material;
    if (current instanceof StandardMaterial && current !== this.scene.defaultMaterial) {
      if (!this.isMaterialShared(mesh, current)) return current;
      const cloned = current.clone(`obstacle_color_${mesh.uniqueId}`);
      if (cloned) {
        mesh.material = cloned;
        return cloned;
      }
      return null;
    }
    // GLB / PBR / MultiMaterial 維持原材質，避免把景觀模型塗成純色。
    if (current && current !== this.scene.defaultMaterial) return null;

    const created = new StandardMaterial(`obstacle_color_${mesh.uniqueId}`, this.scene);
    created.specularColor = Color3.Black();
    created.backFaceCulling = false;
    mesh.material = created;
    return created;
  }

  private paintMeshObstacleColor(mesh: AbstractMesh, nextColor: Color3): void {
    const mat = this.ensurePaintableStandardMaterial(mesh);
    if (!mat) return;
    mat.diffuseColor = nextColor.clone();
    mat.emissiveColor = nextColor.scale(0.18);
    mat.specularColor = Color3.Black();
  }

  private applyObstacleColorToScene(target: any, color: unknown): void {
    if (!this.scene) return;
    const nextColor = this.color3FromRegionColor(color, '#73805c');

    const applyToMesh = (mesh: AbstractMesh | null | undefined) => {
      if (!mesh || (mesh as any).isDisposed?.() || !mesh.isVisible) return;
      this.paintMeshObstacleColor(mesh, nextColor);
    };

    if (target instanceof AbstractMesh) {
      applyToMesh(target);
    }

    const children = target?.getChildMeshes ? target.getChildMeshes(false) : [];
    for (const child of children) {
      applyToMesh(child as AbstractMesh);
    }
  }

  private createRestoredRegionBox(
    regionType: 'customZone' | 'observeZone',
    shape: any,
    color?: string | null,
  ): Mesh | null {
    if (!this.scene) return null;
    const vertices = this.normalizeApiRegionVertices(shape);
    const center = this.centerFromApiRegion(shape, vertices);
    const angleDeg = Number(shape?.rotateAngle ?? 0) || 0;
    const { width, depth } = this.apiRegionDimensions(vertices, center, angleDeg);
    const height = 15;
    const world = this.floorRowToSceneWorld(center[0], center[1], height / 2);
    const name = `${regionType}_restored_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const box = MeshBuilder.CreateBox(name, { width, depth, height }, this.scene);
    box.position = new Vector3(world.x, world.y, world.z);
    box.rotation.y = (angleDeg * Math.PI) / 180;

    const mat = new StandardMaterial(`${name}_mat`, this.scene);
    if (regionType === 'observeZone') {
      mat.diffuseColor = new Color3(1, 0.6, 0.2);
      mat.alpha = 0.25;
    } else {
      mat.diffuseColor = this.color3FromRegionColor(color);
      mat.alpha = 0.3;
    }
    mat.backFaceCulling = false;
    box.material = mat;
    box.renderingGroupId = 3;
    const eng = this.engine as any;
    box.onBeforeRenderObservable.add(() => {
      eng?.setDepthFunctionToAlways?.();
    });
    box.onAfterRenderObservable.add(() => {
      eng?.setDepthFunctionToLessOrEqual?.();
    });
    box.isPickable = true;
    box.metadata = {
      ...(box.metadata ?? {}),
      type: regionType,
      regionKind: regionType,
      placedOn: 'ground',
      blocksSignal: false,
      restoredFromApi: true,
    };
    return box;
  }

  private restoreRegionalDivisionsFromTaskInput(input: any): void {
    const list = Array.isArray(input?.field?.regionalDivision)
      ? input.field.regionalDivision
      : [];
    for (const item of list) {
      const shape = item?.shape ?? {};
      const vertices = this.normalizeApiRegionVertices(shape);
      const center = this.centerFromApiRegion(shape, vertices);
      const angleDeg = Number(shape?.rotateAngle ?? 0) || 0;
      const { width, depth } = this.apiRegionDimensions(vertices, center, angleDeg);
      const box = this.createRestoredRegionBox('customZone', shape, item?.color);
      if (!box) continue;

      const modelId = Number(item?.pathLossModel?.id ?? item?.pathLossModel?.ID ?? 0);
      const regionId = Number(item?.regionId ?? item?.regionID ?? 0) || 0;
      const zoneRow = this.fieldDomainStore.addZone({
        x: this.roundFieldNum(center[0]),
        y: this.roundFieldNum(center[1]),
        length: this.roundFieldNum(width),
        width: this.roundFieldNum(depth),
        angle: angleDeg,
        pathLossModelId: Number.isFinite(modelId) && modelId > 0 ? modelId : null,
        meshId: box.uniqueId,
        objectName: 'zone',
      });
      this.fieldDomainStore.restoreRegionalDivision({
        id: `rdiv_${regionId || zoneRow.seq}`,
        regionID: regionId || zoneRow.seq,
        name: `自訂分區 ${regionId || zoneRow.seq}`,
        color: String(item?.color ?? '#8c8c8c'),
        shapeType: 'rectangle',
        vertices,
        rotateAngle: angleDeg,
        rotateCenter: center,
        radius: Number(shape?.radius ?? 0) || 0,
        pathLossModelId: Number.isFinite(modelId) && modelId > 0 ? modelId : null,
        attenuation: null,
        visible: true,
        sceneObjectId: String(box.uniqueId),
      } as RegionalDivisionFieldRow);
      this.attachFieldRowMetadata(box, zoneRow.id);
      this.registerSceneObjectForFieldRow(zoneRow.id, 'zone', box, box, 'customZone');
      this.finalizeOwnerHierarchy(box, zoneRow.id, 'zone', 'customZone', 'restoreRegionalDivision');
    }
  }

  private restoreSubfieldsFromTaskInput(input: any): void {
    const list = Array.isArray(input?.field?.subfieldList)
      ? input.field.subfieldList
      : [];
    for (const item of list) {
      const shape = item?.shape ?? {};
      const vertices = this.normalizeApiRegionVertices(shape);
      const center = this.centerFromApiRegion(shape, vertices);
      const angleDeg = Number(shape?.rotateAngle ?? 0) || 0;
      const box = this.createRestoredRegionBox('observeZone', shape, null);
      if (!box) continue;

      const subfieldId = Number(item?.subfieldId ?? item?.subfieldID ?? 0) || 0;
      const observeRow = this.fieldDomainStore.addObserve({
        x: this.roundFieldNum(center[0]),
        y: this.roundFieldNum(center[1]),
        z: this.roundFieldNum(box.position.y),
        meshId: box.uniqueId,
        objectName: 'observe',
      });
      this.fieldDomainStore.restoreSubfield({
        id: `subf_${subfieldId || observeRow.seq}`,
        subfieldID: subfieldId || observeRow.seq,
        name: `觀測區域 ${subfieldId || observeRow.seq}`,
        shapeType: 'rectangle',
        vertices,
        rotateAngle: angleDeg,
        rotateCenter: center,
        radius: Number(shape?.radius ?? 0) || 0,
        visible: true,
        sceneObjectId: String(box.uniqueId),
      } as SubfieldRow);
      this.attachFieldRowMetadata(box, observeRow.id);
      this.registerSceneObjectForFieldRow(observeRow.id, 'observe', box, box, 'observeZone');
      this.finalizeOwnerHierarchy(box, observeRow.id, 'observe', 'observeZone', 'restoreSubfield');
    }
  }

  private async restoreSceneEntitiesFromHistoryInput(input: any): Promise<void> {
    const ueList = Array.isArray(input?.ueList) ? input.ueList : [];
    const obstacleList = Array.isArray(input?.obstacleList) ? input.obstacleList : [];
    const defaultBs = Array.isArray(input?.bsList?.defaultBs) ? input.bsList.defaultBs : [];
    const defaultAp = Array.isArray(input?.apList?.defaultAp) ? input.apList.defaultAp : [];
    const defaultRis = Array.isArray(input?.risList?.defaultRis) ? input.risList.defaultRis : [];
    const regionalDivisionList = Array.isArray(input?.field?.regionalDivision) ? input.field.regionalDivision : [];
    const subfieldList = Array.isArray(input?.field?.subfieldList) ? input.field.subfieldList : [];

    if (
      ueList.length === 0 &&
      obstacleList.length === 0 &&
      defaultBs.length === 0 &&
      defaultAp.length === 0 &&
      defaultRis.length === 0 &&
      regionalDivisionList.length === 0 &&
      subfieldList.length === 0
    ) {
      return;
    }

    // Reset building<->history match bookkeeping for this restore pass.
    this.resetBuildingHistoryMatch();

    try {
      if (defaultAp.length > 0) {
        await this.ensureDasAntennaTemplateLoaded();
      }
      if (ueList.length > 0) {
        await this.ensureTerminalTemplateLoaded();
      }
    } catch (e) {
      console.warn('[EditScene][HistoryRestore] template load failed', e);
    }

    // 還原期間暫停 store→scene 同步，避免每筆 update 把模型推到錯誤座標
    this.isApplyingFieldStoreToScene = true;
    try {
    this.restoreRegionalDivisionsFromTaskInput(input);
    this.restoreSubfieldsFromTaskInput(input);

    for (const ue of ueList) {
      const before = new Set((this.fieldDomainStore.snapshot?.ueList ?? []).map((r: any) => r.id));
      const fieldPos = this.historyPositionToFloorRow(ue?.position);
      this.spawnTerminalAt(fieldPos.world, 'ground');
      const addedId = this.pickAddedRowId(before, this.fieldDomainStore.snapshot?.ueList ?? []);
      if (addedId) {
        this.fieldDomainStore.updateUe(addedId, {
          x: fieldPos.x,
          y: fieldPos.y,
          z: fieldPos.z,
          rxGain: Number(ue?.rxGain ?? 0) || 0,
          type: 'terminal',
        } as any);
      }
    }

    for (const bs of defaultBs) {
      const before = new Set((this.fieldDomainStore.snapshot?.existingBs ?? []).map((r: any) => r.id));
      await this.spawnExistingBsFromHistory(bs, 'ground');
      const addedId = this.pickAddedRowId(before, this.fieldDomainStore.snapshot?.existingBs ?? []);
      if (addedId) {
        const fieldPos = this.historyPositionToFloorRow(bs?.position);
        const params = (bs?.params ?? {}) as Record<string, unknown>;
        this.fieldDomainStore.updateExistingBs(addedId, {
          x: fieldPos.x,
          y: fieldPos.y,
          z: fieldPos.z,
          rxGain: 0,
          protocol: String(bs?.protocol ?? ''),
          ...mapBsParamsToExistingBsRow(params, bs as Record<string, unknown>),
        } as any);
      }
    }

    for (const ap of defaultAp) {
      const before = new Set((this.fieldDomainStore.snapshot?.existingBs ?? []).map((r: any) => r.id));
      await this.spawnExistingBsFromHistory(
        { ...ap, protocol: ap?.protocol ?? 'Wi-Fi' },
        'ground'
      );
      const addedId = this.pickAddedRowId(before, this.fieldDomainStore.snapshot?.existingBs ?? []);
      if (addedId) {
        const fieldPos = this.historyPositionToFloorRow(ap?.position);
        const params = (ap?.params ?? {}) as Record<string, unknown>;
        const wifiDefaults = getWifiExistingBsFieldDefaults(
          undefined,
          this.fieldSettingsState.wifiBand
        );
        this.fieldDomainStore.updateExistingBs(addedId, {
          ...wifiDefaults,
          x: fieldPos.x,
          y: fieldPos.y,
          z: fieldPos.z,
          rxGain: 0,
          protocol: String(ap?.protocol ?? wifiDefaults.protocol ?? 'Wi-Fi'),
          antennaName: 'WiFi AP',
          ...mapApParamsToExistingBsRow(params, ap as Record<string, unknown>),
        } as any);
      }
    }

    for (const ris of defaultRis) {
      const before = new Set((this.fieldDomainStore.snapshot?.intelligentPanels ?? []).map((r: any) => r.id));
      const fieldPos = this.historyPositionToFloorRow(ris?.position);
      await this.spawnRISAt(fieldPos.world, 'ground');
      const addedId = this.pickAddedRowId(before, this.fieldDomainStore.snapshot?.intelligentPanels ?? []);
      if (addedId) {
        const risId = Number(ris?.modelId ?? ris?.risId ?? ris?.risID ?? 0) || 0;
        const profileId = Number(ris?.profileId ?? ris?.profileID ?? 0) || 0;
        this.fieldDomainStore.updateIntelligentPanel(addedId, {
          x: fieldPos.x,
          y: fieldPos.y,
          z: fieldPos.z,
          position: { x: fieldPos.x, y: fieldPos.y, z: fieldPos.z },
          risId,
          risID: risId,
          profileId,
          profileID: profileId,
          insHorizontal: Number(ris?.insHorizontal ?? 0) || 0,
          insVertical: Number(ris?.insVertical ?? 0) || 0,
          installHorizontalAngle: Number(ris?.insHorizontal ?? 0) || 0,
          installVerticalAngle: Number(ris?.insVertical ?? 0) || 0,
        } as any);
      }
    }

    for (const obstacle of obstacleList) {
      const fieldPos = this.historyPositionToFloorRow(obstacle?.position);
      const materialId = Number(obstacle?.materialId ?? this.BUILDING_DEFAULT_MATERIAL_ID);
      const materialName = this.resolveHistoryObstacleMaterialName(materialId);
      const apiName = String(obstacle?.name ?? '').trim();
      const shapeNum = Number(obstacle?.shape ?? 0);
      const footprintPoints = this.fieldFootprintFromApiPoints(
        Array.isArray(obstacle?.footprintPoints) ? obstacle.footprintPoints : []
      );
      const patch = {
        x: fieldPos.x,
        y: fieldPos.y,
        startHeight: fieldPos.z,
        length: Number(obstacle?.obstWidth ?? 0) || 0,
        width: Number(obstacle?.obstLength ?? 0) || 0,
        height: Number(obstacle?.obstHeight ?? 0) || 0,
        angle: Number(obstacle?.angle ?? 0) || 0,
        materialId,
        material: materialName,
        materialName,
        color: this.normalizeObstacleColorHex(obstacle?.color),
      } as any;

      const existingRowId = this.resolveHistoryObstacleRowId(obstacle);
      if (existingRowId) {
        const existingMesh = this.resolveObstacleMeshFromRow({ id: existingRowId });
        if (shapeNum === 4 || footprintPoints.length >= 3) {
          patch.shape = 'building';
          patch.isBuildingObstacle = true;
          const existingRow = (this.fieldDomainStore.snapshot?.obstacles ?? []).find(
            (r) => r.id === existingRowId
          ) as any;
          const worldFootprint =
            existingMesh instanceof AbstractMesh
              ? this.promoteBuildingFootprintToSceneWorld(existingMesh)
              : null;
          patch.metadata = {
            ...(existingRow?.metadata ?? {}),
            ...(worldFootprint && worldFootprint.length >= 3
              ? {
                  footprintVertices: worldFootprint,
                  footprintSpace: 'scene-world',
                }
              : footprintPoints.length >= 3
                ? { footprintVertices: footprintPoints }
                : {}),
          };
          if (existingMesh instanceof AbstractMesh && worldFootprint && worldFootprint.length >= 3) {
            existingMesh.metadata = {
              ...(existingMesh.metadata ?? {}),
              footprintVertices: worldFootprint,
              footprintSpace: 'scene-world',
            };
          }
        }
        this.fieldDomainStore.updateObstacle(existingRowId, patch);
        continue;
      }

      const shapeMap: Record<string, string> = {
        '0': 'box',
        '1': 'sphere',
        '2': 'cylinder',
        '4': 'building',
      };
      const shapeKey = String(obstacle?.shape ?? '0');
      const spawnKind = shapeMap[shapeKey] ?? 'box';
      const before = new Set((this.fieldDomainStore.snapshot?.obstacles ?? []).map((r: any) => r.id));

      const isPolygonBuilding =
        footprintPoints.length >= 3 &&
        (shapeNum === 4 || apiName.startsWith('building_') || spawnKind === 'building');

      if (isPolygonBuilding) {
        this.spawnPolygonObstacleFromHistory(footprintPoints, patch, apiName);
        continue;
      }

      if (spawnKind === 'building') {
        continue;
      }

      this.spawnObstaclePrimitiveAt(spawnKind, fieldPos.world, 'ground');
      const addedId = this.pickAddedRowId(before, this.fieldDomainStore.snapshot?.obstacles ?? []);
      if (addedId) {
        this.fieldDomainStore.updateObstacle(addedId, {
          ...patch,
          shape: spawnKind,
        });
        if (apiName && apiName !== addedId) {
          const currentRow = (this.fieldDomainStore.snapshot?.obstacles ?? []).find(
            (r) => r.id === addedId
          );
          if (currentRow) {
            this.fieldDomainStore.restoreObstacle({ ...currentRow, id: apiName }, addedId);
          }
        }
      }
    }
    } finally {
      this.isApplyingFieldStoreToScene = false;
    }

    this.syncFieldRowsToScene(this.fieldDomainStore.snapshot);
      }

  private collectExecutionInputs(): BaseTaskPayloadBuilderInput {
    const snapshot = this.fieldDomainStore.snapshot;
        const fs = this.fieldSettingsState;
    // Phase-0 trace: payload builder input must come from row/store, not scene-only drafts.
    const sceneBuildingCount = (this.scene?.meshes ?? []).filter((m: any) => m?.metadata?.type === 'building').length;
    
    // Task metadata（已儲存過則用 storedTaskId；新建專案首次 create 前為空字串）
    const taskId = this.storedTaskId ?? '';
    const sessionId = this.resolvePhase1SessionId();
    const now = new Date();
    const createTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const safeNumberOr = (value: unknown, fallback: number): number => {
      const parsed = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };

    const meta = this.committedMapMeta;

    // cutHeights：空字串要視為未填（不能因 Number('') => 0 而送出 0）
    const cutHeights = fs.cutHeights
      .map((v) => {
        const s = String(v ?? '').trim();
        if (!s) return NaN;
        return Number(s);
      })
      .filter((v) => Number.isFinite(v));
    const finalCutHeights = cutHeights.length > 0 ? cutHeights : [1.05];

    const heatmapGridMeters = this.parseGrid(fs.heatmapGrid);
    const objectiveIndex = safeNumberOr((snapshot as any)?.objectiveIndex, SIMULATION_SEED_FALLBACK.objectiveIndex);

    const ueSource = Array.isArray((snapshot as any)?.ueList)
      ? (snapshot as any).ueList
      : (Array.isArray((snapshot as any)?.ue) ? (snapshot as any).ue : []);

    const ueListNormalized = (ueSource as any[]).map((ue: any) => ({
      x: safeNumberOr(ue?.x ?? ue?.position?.x, 0),
      y: safeNumberOr(ue?.y ?? ue?.position?.y, 0),
      z: safeNumberOr(ue?.z ?? ue?.position?.z, 1.5),
      rxGain: safeNumberOr(ue?.rxGain, 0),
    }));

    const ueCoordinate = ueListNormalized
      .map((ue) => `[${ue.x},${ue.y},${ue.z}]`)
      .join('|');
    const ueRxGain = JSON.stringify(ueListNormalized.map((ue) => ue.rxGain));
    const useUeCoordinate = safeNumberOr(
      (snapshot as any)?.useUeCoordinate,
      SIMULATION_SEED_FALLBACK.useUeCoordinate
    );

    const observeList = Array.isArray(snapshot.observes) ? snapshot.observes : [];
    const zoneList = Array.isArray(snapshot.zones) ? snapshot.zones : [];
    const regionalDivisionRows = Array.isArray(snapshot.regionalDivisions)
      ? snapshot.regionalDivisions
      : [];
    const subfieldRows = Array.isArray(snapshot.subfields) ? snapshot.subfields : [];

    const risSource = snapshot.intelligentPanels ?? [];
    
    const networkType = normalizeProjectNetworkType(fs.networkType);
    const defaultPathLossModel = normalizeDefaultPathLossModel(
      fs.defaultPathLossModel,
      networkType
    );
    const pathLossModelId = primaryPathLossModelId(defaultPathLossModel);

    // Legacy zone rows fallback only. New API source is snapshot.regionalDivisions.
    const legacyZoneRegionalDivision = zoneList.map((zone: any, idx: number) => {
      const x = safeNumberOr(zone?.x, 0);
      const y = safeNumberOr(zone?.y, 0);
      const length = safeNumberOr(zone?.length, 0);
      const width = safeNumberOr(zone?.width, 0);
      const rotateAngle = safeNumberOr(zone?.angle, 0);

      const halfL = length / 2;
      const halfW = width / 2;

      const zoneColor = zone?.color ?? 'hsl(110, 98%, 21%)';

      const zonePathLossModelIdRaw = zone?.pathLossModelId;
      const zonePathLossModelId =
        zonePathLossModelIdRaw == null ? null : Number(zonePathLossModelIdRaw);
      const zonePathLossModelIdValid =
        zonePathLossModelId != null && Number.isFinite(zonePathLossModelId) ? zonePathLossModelId : null;

      const baseModelId = zonePathLossModelIdValid ?? pathLossModelId;

      return {
        color: zoneColor,
        pathLossModel: {
          id: baseModelId,
        },
        regionId: zone?.seq ?? idx + 1,
        floorId: 1,
        shape: {
          id: 2,
          radius: 0,
          rotateAngle,
          rotateCenter: [x, y],
          vertices: [
            [x - halfL, y - halfW],
            [x + halfL, y - halfW],
            [x + halfL, y + halfW],
            [x - halfL, y + halfW],
          ],
        },
      };
    });
    const fieldRegionalDivision =
      regionalDivisionRows.length > 0
        ? serializeRegionalDivisionPayloadRows(regionalDivisionRows, {
            fallbackPathLossModelId: pathLossModelId,
          })
        : legacyZoneRegionalDivision;
    const fieldSubfieldList = serializeSubfieldPayloadRows(subfieldRows);

    const evaluationFunc = normalizeEvaluationFuncForApi({
      field: {
        coverage: { activate: true, ratio: SIMULATION_SEED_FALLBACK.coverageRatio },
        rsrp: { activate: true, ratio: [fs.rsrpThreshold] },
        sinr: { activate: true, ratio: [fs.sinrThreshold] },
        throughput: { activate: true, ratio: [100, 20] },
        subfield: [],
      },
      ue: {
        coverage: { activate: true, ratio: SIMULATION_SEED_FALLBACK.ueCoverageRatio },
        sinr: { activate: true, ratio: [fs.sinrThreshold] },
        throughput: { activate: true, ratio: [100, 20] },
        throughputByDistance: { activate: false, ratio: [SIMULATION_SEED_FALLBACK.ueTpByDistanceRatio] },
        throughputByRsrp: { activate: false, ratio: [SIMULATION_SEED_FALLBACK.ueTpByRsrpRatio] },
      },
      subfield: [],
    });

    if ((window as any).__dbgBuildingReproject === true) {
      this.clearBuildingReprojectDebug();
    }

    const sceneBuildingMeshes = (this.scene?.meshes ?? [])
      .filter((m: any) => m?.metadata?.type === 'building')
      .map((m: any, meshIdx: number) => {
        // [BuildingCoordPatch] Use floorMesh world bbox min corner as origin so building
        // obstacle x/y is expressed as offset from the scene's (0,0) left-bottom corner.
        // finalLocalForMesh.x = centerWorld.x - floorMinX
        // finalLocalForMesh.z = centerWorld.z - floorMinZ
        // matches helper pickBuildingObstaclePlaneXY: tuple[0]=flm.x, tuple[1]=flm.z.
        const floorBb = this.floorMesh?.getBoundingInfo().boundingBox ?? null;
        const floorMinWorldX = floorBb?.minimumWorld?.x ?? 0;
        const floorMinWorldZ = floorBb?.minimumWorld?.z ?? 0;
        const mBb = m.getBoundingInfo?.()?.boundingBox ?? null;
        const bboxCenterWorldX = mBb?.centerWorld?.x ?? (m.position?.x ?? 0);
        const bboxCenterWorldZ = mBb?.centerWorld?.z ?? (m.position?.z ?? 0);
        const bboxMinWorldY   = mBb?.minimumWorld?.y ?? (m.position?.y ?? 0);
        const finalX = bboxCenterWorldX - floorMinWorldX;
        const finalZ = bboxCenterWorldZ - floorMinWorldZ;
        
        
        const fieldWidth  = Number(this.fieldSettingsState?.length ?? 0);
        const fieldLength = Number(this.fieldSettingsState?.width  ?? 0);
        if (fieldWidth > 0 && fieldLength > 0) {
          const outOfRange = finalX < 0 || finalZ < 0 || finalX > fieldWidth || finalZ > fieldLength;
          if (outOfRange) {
            console.warn('[Building][RangeCheck][OUT]', {
              meshName: m?.name ?? '',
              osmId: String(m?.metadata?.osmId ?? m?.metadata?.osm_id ?? ''),
              x: finalX,
              y: finalZ,
              fieldWidth,
              fieldLength,
              floorMinWorld: { x: floorMinWorldX, z: floorMinWorldZ },
              bboxCenterWorld: { x: bboxCenterWorldX, z: bboxCenterWorldZ },
            });
          }
        }

        const dbgLimit: number =
          typeof (window as any).__dbgBuildingReprojectLimit === 'number'
            ? (window as any).__dbgBuildingReprojectLimit
            : 5;
        if ((window as any).__dbgBuildingReproject === true && meshIdx < dbgLimit) {
          this.renderBuildingReprojectDebug({
            bboxCenterWorldX,
            bboxCenterWorldZ,
            floorMinWorldX,
            floorMinWorldZ,
            finalX,
            finalZ,
            worldY: bboxMinWorldY,
            meshName: m?.name ?? '',
            osmId: String(m?.metadata?.osmId ?? m?.metadata?.osm_id ?? ''),
          });
        }

        return {
          name: m.name,
          metadata: {
            ...(m.metadata ?? {}),
            finalLocalForMesh: { x: finalX, z: finalZ },
          },
          getBoundingInfo: typeof m.getBoundingInfo === 'function' ? (m.getBoundingInfo as Function).bind(m) : undefined,
          getAbsolutePosition: typeof m.getAbsolutePosition === 'function' ? (m.getAbsolutePosition as Function).bind(m) : undefined,
          position: m.position,
        };
      });
    const sampleBuildingMesh: any = sceneBuildingMeshes[0] ?? null;
    if (sampleBuildingMesh) {
      const bb = sampleBuildingMesh.getBoundingInfo?.()?.boundingBox;
      const absPos = sampleBuildingMesh.getAbsolutePosition?.();
          } else {
      console.warn('[Building][SourceAudit][single] no building mesh found in scene');
    }

    const userPlacedObstacles = (snapshot.obstacles || []).filter((row: any) =>
      this.isUserPlacedObstacleRow(row)
    );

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
      projectName: fs.projectName || this.sceneName || 'Untitled Project',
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
      ueList: ueListNormalized.map(ue => ({
        x: ue.x,
        y: ue.y,
        z: ue.z,
        rxGain: ue.rxGain
      })),
      // OSM buildings → buildingMeshes + mapSource bbox (not in obstacleList / basicRows).
      buildingRows: [],
      buildingMeshes:
        fs.fieldMapSource === 'gis' ? sceneBuildingMeshes : [],
    };

    const mapContext = {
      width_m: fs.length,
      height_m: fs.width,
      altitudeMeters: fs.height,
      center_latitude: meta?.centerLatitude ?? 0,
      center_longitude: meta?.centerLongitude ?? 0,
      bbox: meta?.bbox ?? null,
    };

    const taskPanelPlanningSnapshot = this.getPlanningSnapshotFromTaskPanel();

    // Planning input
    const planningSeed: any = {
      planning_type: 'coverage' as const,
      objective_function: 'maximize_coverage',
      constraints: [],
      coverageRatio: SIMULATION_SEED_FALLBACK.coverageRatio,
      ueCoverageRatio: SIMULATION_SEED_FALLBACK.ueCoverageRatio,
      sinrRatio: SIMULATION_SEED_FALLBACK.sinrRatio,
      throughputRatio: SIMULATION_SEED_FALLBACK.throughputRatio,
      ueAvgSinrRatio: SIMULATION_SEED_FALLBACK.ueAvgSinrRatio,
      ueAvgThroughputRatio: SIMULATION_SEED_FALLBACK.ueAvgThroughputRatio,
      ueTpByDistanceRatio: SIMULATION_SEED_FALLBACK.ueTpByDistanceRatio,
      ueTpByRsrpRatio: SIMULATION_SEED_FALLBACK.ueTpByRsrpRatio,
      maxConnectionNum: SIMULATION_SEED_FALLBACK.maxConnectionNum,
    };
    const planning: any = {
      ...planningSeed,
      ...(taskPanelPlanningSnapshot ?? {}),
    };

    // Radio input
    const radio: any = {
      frequency_ghz: 4.85,
      bandwidth_mhz: 100,
      tx_power_dbm: 24,
      pathloss_model: 'COST231',
      duplex: SIMULATION_SEED_FALLBACK.duplex,
      lteBand: SIMULATION_SEED_FALLBACK.lteBand,
      pathLossModelId,
      powerMinRange: SIMULATION_SEED_FALLBACK.powerMinRange,
      powerMaxRange: SIMULATION_SEED_FALLBACK.powerMaxRange,
      tddFrameRatio: SIMULATION_SEED_FALLBACK.tddFrameRatio,
      scs: 30,
      bandwidth: 100,
      frequency: 4850,
      txPower: 24,
      mimo: SIMULATION_SEED_FALLBACK.mctsMimo,
      mcs: '256QAM-table',
      dlMcsTable: '256QAM-table',
      ulMcsTable: '64QAM-table',
    };

    const resolvedMockDefaults = {
      ...(TASK_PAYLOAD_MOCK_DEFAULTS as any),
      objectiveIndex,
      createTime,
      evaluationFunc,
      pathLossModelId,
      lteBand: fs.band || SIMULATION_SEED_FALLBACK.lteBand,
      wifiBand: fs.wifiBand,
      duplex: SIMULATION_SEED_FALLBACK.duplex,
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
      rssiThreshold: SIMULATION_SEED_FALLBACK.rssiThreshold,
      snrThreshold: SIMULATION_SEED_FALLBACK.snrThreshold,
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
      mctsC: SIMULATION_SEED_FALLBACK.mctsC,
      mctsMimo: SIMULATION_SEED_FALLBACK.mctsMimo,
      mctsTemperature: SIMULATION_SEED_FALLBACK.mctsTemperature,
      mctsTestTime: SIMULATION_SEED_FALLBACK.mctsTestTime,
      mctsTime: SIMULATION_SEED_FALLBACK.mctsTime,
      mctsTotalTime: SIMULATION_SEED_FALLBACK.mctsTotalTime,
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
      // Remove fallback to mock for UE fields; will be finalized below
      ueCoordinate: '',
      ueRxGain: '[]',
      useUeCoordinate: 0,
      zValue: finalCutHeights,
      subfieldList: fieldSubfieldList,
      field: {
        ...((TASK_PAYLOAD_MOCK_DEFAULTS as any)?.field || {}),
        defaultPathLossModel,
        regionalDivision: fieldRegionalDivision,
        subfieldList: fieldSubfieldList,
      },
      regionalDivision: fieldRegionalDivision,
    };

    // Build input
    const input: BaseTaskPayloadBuilderInput = {
      taskMeta: {
        task_name: fs.projectName || this.sceneName || 'Untitled Task',
        task_id: taskId,
        project_name: fs.projectName || this.sceneName || 'Untitled Project',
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
      mockDefaults: resolvedMockDefaults,
    };

    // ===== [MAP_META_DEBUG] =====
    
    // Log summary
    
    const inputSummary = {
      taskId: taskId,
      sessionId: sessionId,
      objectiveIndex,
      obstacleCount: fieldData.obstacles.length,
      buildingRowCount: (fieldData as any).buildingRows?.length ?? 0,
      buildingMeshCount: (fieldData as any).buildingMeshes?.length ?? 0,
      existingBsCount: fieldData.existingBs.length,
      candidateBsCount: fieldData.candidateBs.length,
      ueCount: fieldData.ue.length,
      useUeCoordinate,
      zValue: finalCutHeights,
      regionalDivisionCount: fieldRegionalDivision.length,
      subfieldCount: fieldSubfieldList.length,
      widthMeters: fs.length,
      heightMeters: fs.width,
      altitudeMeters: fs.height
    };
    
    // [BS_POLLUTION] Log A: existingBs snapshot at collectExecutionInputs exit
    
    return input;
  }

  /**
   * Trim a legacy bracket-array string to targetCount elements.
   * E.g. "[4850,4850]" -> "[4850]", "[256QAM-table,256QAM-table]" -> "[256QAM-table]".
   * Does not use eval. Returns raw unchanged if not a valid bracket string.
   */
  private trimLegacyArrayString(raw: unknown, targetCount: number): string {
    if (typeof raw !== 'string') return String(raw ?? '');
    if (targetCount <= 0) return raw;
    const s = raw.trim();
    if (!s.startsWith('[') || !s.endsWith(']')) return raw;
    const inner = s.slice(1, -1).trim();
    if (!inner) return '[]';
    const parts = inner.split(',').map((p) => p.trim());
    if (parts.length <= targetCount) return raw;
    const trimmed = parts.slice(0, targetCount);
    return '[' + trimmed.join(',') + ']';
  }

  private normalizeZValueToApiString(raw: any): string {
    let values: unknown[] = [];

    if (Array.isArray(raw)) {
      values = raw;
    } else if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return JSON.stringify([1.05]);

      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        // raw 可能是 JSON 字串陣列，例如: "[1.05,4]"
        try {
          const parsed = JSON.parse(trimmed);
          values = Array.isArray(parsed) ? parsed : [];
        } catch {
          values = [];
        }
      } else {
        const n = Number(trimmed);
        values = Number.isFinite(n) ? [n] : [];
      }
    } else if (raw !== null && raw !== undefined) {
      const n = Number(raw);
      values = Number.isFinite(n) ? [n] : [];
    }

    const nums = values
      // 移除空值，避免 Number('') => 0
      .filter((v) => v !== '' && v !== null && v !== undefined)
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v))
      // 切面高度不允許 0
      .filter((v) => v !== 0);

    const finalValues = nums.length > 0 ? nums : [1.05];
    return JSON.stringify(finalValues);
  }

  // ===== [LEGACY_FLAGS_SYNC][MINIMAL] =====
  // 只同步 3 個 legacy flags：isCoverage / isAverageSinr / isUeCoverage
  // 來源為 evaluationFunc.field/ue.*.activate + ratio
  private syncLegacyFlagsFromEvaluationFunc(payload: any): void {
    const ef = payload?.evaluationFunc;
    if (!ef) return;

    const fieldCoverageActive = !!ef?.field?.coverage?.activate;
    const fieldSinrActive = !!ef?.field?.sinr?.activate;
    const ueCoverageActive = !!ef?.ue?.coverage?.activate;

    payload.isCoverage = fieldCoverageActive;
    payload.isAverageSinr = fieldSinrActive;
    payload.isUeCoverage = ueCoverageActive;

    if (fieldCoverageActive && Number.isFinite(Number(ef?.field?.coverage?.ratio))) {
      payload.coverageRatio = Number(ef.field.coverage.ratio);
    }

    if (fieldSinrActive && Number.isFinite(Number(ef?.field?.sinr?.ratio))) {
      payload.sinrRatio = Number(ef.field.sinr.ratio);
    }

    if (ueCoverageActive && Number.isFinite(Number(ef?.ue?.coverage?.ratio))) {
      payload.ueCoverageRatio = Number(ef.ue.coverage.ratio);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  private isLegacyProgressMalformedError(err: any): boolean {
    const t =
      err?.error?.text ??
      (typeof err?.error === 'string' ? err.error : '') ??
      err?.message ??
      '';
    const s = String(t);
    return (
      s.includes('"progress":,"index":-1') ||
      s.includes('\\"progress\\":,\\"index\\":-1')
    );
  }

  private extractProgressValue(res: any): number | null {
    const dual = this.extractDualProgressValues(res);
    if (dual.pathLoss != null && dual.rayTracing != null) {
      return Math.min(dual.pathLoss, dual.rayTracing);
    }
    if (dual.pathLoss != null) return dual.pathLoss;
    if (dual.rayTracing != null) return dual.rayTracing;

    const n = Number(
      res?.progress ??
      res?.data?.progress ??
      res?.result?.progress
    );
    return Number.isFinite(n) ? n : null;
  }

  private extractDualProgressValues(res: any): {
    pathLoss: number | null;
    rayTracing: number | null;
  } {
    if (res?.pathLoss && typeof res.pathLoss === 'object') {
      const pathLoss = Number(res.pathLoss.progress);
      const rayTracing =
        res.rayTracing == null ? null : Number(res.rayTracing?.progress);
      return {
        pathLoss: Number.isFinite(pathLoss) ? pathLoss : null,
        rayTracing:
          rayTracing == null || !Number.isFinite(rayTracing) ? null : rayTracing,
      };
    }
    const legacy = Number(res?.progress);
    return {
      pathLoss: Number.isFinite(legacy) ? legacy : null,
      rayTracing: null,
    };
  }

  private isProgressLegComplete(progress: number | null): boolean {
    return progress === 100 || progress === -1;
  }

  private isDualSimulationProgressComplete(res: any): boolean {
    const { pathLoss, rayTracing } = this.extractDualProgressValues(res);
    const pathLossDone = this.isProgressLegComplete(pathLoss);
    const rayTracingDone =
      rayTracing === null || this.isProgressLegComplete(rayTracing);
    return pathLossDone && rayTracingDone;
  }

private analyzeCompleteCalcResult(completeRes: any): {
    protocolKey: string;
    unAchieved: boolean;
    unAchievedObj: Record<string, boolean>;
    unusedRis: any[];
  } {
    const protocolKey =
      completeRes?.['5GOutput'] != null
        ? '5GOutput'
        : completeRes?.['4GOutput'] != null
          ? '4GOutput'
          : '5GOutput';
    const block = completeRes?.[protocolKey];
    const ue = block?.ue;
    const unAchievedObj: Record<string, boolean> = {
      sinr: block?.sinr === 'unachieved',
      rsrp: block?.rsrp === 'unachieved',
      throughput: block?.throughput === 'unachieved',
      coverage: block?.coverage === 'unachieved',
      'ue.throughputByRsrp': ue?.throughputByRsrp === 'unachieved',
      'ue.coverage': ue?.coverage === 'unachieved',
    };
    const unAchieved = Object.values(unAchievedObj).some(Boolean);
    const unusedRis = completeRes?.[protocolKey]?.unusedRis ?? [];
    return { protocolKey, unAchieved, unAchievedObj, unusedRis };
  }

  private isSimulationProgressComplete(progress: number | null): boolean {
    return progress === 100 || progress === 1;
  }

  private async pollSimulationProgress(
    taskId: string,
    sessionId: string
  ): Promise<'completed' | 'fallback_result'> {
    const maxAttempts = 200;
    const intervalMs = 3000;
    const requestTimeoutMs = 10000;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        
        const res = await firstValueFrom(
          this.resultApiService
            .getProgress(taskId, sessionId)
            .pipe(timeout(requestTimeoutMs))
        );

        
        const p = this.extractProgressValue(res);
        const dual = this.extractDualProgressValues(res);

        if (dual.pathLoss === -1 || dual.rayTracing === -1) {
          throw new Error('Simulation progress reported error (progress: -1)');
        }

        if (this.isDualSimulationProgressComplete(res)) {
                    this.computeProgressPercent = 100;
          return 'completed';
        }

        const progressCompleted = this.isSimulationProgressComplete(p);
        if (progressCompleted) {
                    this.computeProgressPercent = 100;
          return 'completed';
        }

        if (p != null && p >= 0) {
          this.computeProgressPercent = Math.min(95, Math.max(0, Math.round(p)));
        }

        
        await this.sleep(intervalMs);
      } catch (err: any) {
        console.error('[SIM_API_PHASE3][progress] error', {
          taskId,
          sessionId,
          attempt,
          err,
        });

        if (err instanceof TimeoutError || err?.name === 'TimeoutError') {
          console.warn('[SIM_API_PHASE3][progress] request timeout', {
            taskId,
            sessionId,
            attempt,
          });

          await this.sleep(intervalMs);
          continue;
        }

        if (Number(err?.status) === 504) {
          console.warn('[SIM_API_PHASE3][progress] gateway timeout 504', {
            taskId,
            sessionId,
            attempt,
            status: err?.status,
          });

          throw err;
        }

        if (this.isLegacyProgressMalformedError(err)) {
          console.warn(
            '[SIM_API_PHASE3][progress] legacy malformed progress response, fallback to result',
            err
          );
          return 'fallback_result';
        }

        throw err;
      }
    }

    throw new Error('Simulation progress polling timeout');
  }

  private async fetchSimulationResults(taskId: string, sessionId: string): Promise<any> {
    
    const [completeRaw, heatmapRaw] = await Promise.all([
      firstValueFrom(this.resultApiService.getCompleteCalcResult(taskId, sessionId)),
      firstValueFrom(this.resultApiService.getHeatmap(taskId, sessionId)),
    ]);

    const normalized = normalizeCompleteCalcResultResponse(completeRaw);
    const merged = mergeHeatmapIntoCompleteCalcResult(normalized, heatmapRaw);
    this.resultProtocolOptions = resolveAvailableResultProtocols(merged);
    this.resultProtocol = this.pickResultProtocolForProject(this.resultProtocolOptions);
    this.distMode = 'sinr';
    this.heatmapMode = 'sinr';
    this.heatmapCurrentMode = 'sinr';
    this.allowHeatmapExtractedRangeSync = false;
    this.resetCommittedRangesToDefaults();
    this.syncBannerDynamicRangeFromMode('sinr');

    
    return merged;
  }

  private async enterResultModeFromCompleteResult(completeRes: any): Promise<void> {
    if (!completeRes) {
      throw new Error('運算結果資料為空');
    }

    this.resultProtocolOptions = resolveAvailableResultProtocols(completeRes);
    this.resultProtocol = this.pickResultProtocolForProject(this.resultProtocolOptions);
    this.distMode = 'sinr';
    this.heatmapMode = 'sinr';
    this.heatmapCurrentMode = 'sinr';
    this.allowHeatmapExtractedRangeSync = false;
    this.resetCommittedRangesToDefaults();
    this.syncBannerDynamicRangeFromMode('sinr');
    this.clearHeatmapRenderCache();
    this.computeEngineMode = 'pathLoss';
    this.clearRayTracingPathMeshes();

    this.completeCalcResult = completeRes;
    this.lastCompleteCalcResult = completeRes;
    this.resultService.setResultData(completeRes as ResultApiResponse);

    this.sliceHeightOptions = this.parseSliceHeightOptionsFromCompleteCalcResult(completeRes);
    if (this.sliceHeightOptions.length > 0) {
      const hasCurrent = this.sliceHeightOptions.includes(this.sliceHeight);
      this.sliceHeight = hasCurrent ? this.sliceHeight : this.sliceHeightOptions[0];
    }

    const rendered = await this.renderBackendHeatmapFromCompleteCalcResult('sinr');
    if (!rendered) {
      console.warn('[HistoryResult] heatmap render failed; result panels still available');
      this.isSimulationDone = true;
    }

    this.resultService.setResultMvp(RESULT_MVP_MOCK);
    this.rightPanelType = null;
    this.refreshSuggestedInstallMarkers();
  }

  /**
   * Run simulation API flow
   */
  private async runSimulationApiFlow(): Promise<void> {
    // ===== [SIM_API_PHASE5][COMPUTE_LOADING_START] =====
    this.computeLoading = true;

    try {
      
      if (this.storedTaskId) {
                try {
          await this.executeStoreTask('storeAsCopy');
        } catch (storeAsCopyErr) {
          console.warn('[SIM_API_PHASE3] storeAsCopy failed, continuing simulation flow', {
            message:
              storeAsCopyErr instanceof Error ? storeAsCopyErr.message : String(storeAsCopyErr),
            err: storeAsCopyErr,
          });
        }
      } else {
        console.warn('[SIM_API_PHASE3] skip storeAsCopy: no storedTaskId yet');
      }

      // [BS_POLLUTION] Log snapshot: raw store state before any collection
      
      // Step 1: Collect inputs
            let input: any;
      try {
        input = this.collectExecutionInputs();
              } catch (collectErr) {
        console.error('[SIM_FLOW_COLLECT_FAIL]', {
          message: collectErr instanceof Error ? collectErr.message : String(collectErr),
          stack: collectErr instanceof Error ? collectErr.stack : null,
          raw: collectErr,
        });
        throw collectErr;
      }
      
      // Debug: snapshot existing BS rows before building payload
      const existingBsRowsForPayload =
        this.fieldDomainStore.snapshot?.existingBs ?? [];
      
      // Step 2: Build payload
      let builtPayload: any;
            try {
        const payload = this.baseTaskPayloadBuilder.build(input);
        builtPayload = payload as any;
        // [UE_BUILDER_RUNTIME]
                      } catch (builderErr) {
        console.error('[BUILDER_BUILD_FAILED]', {
          err: builderErr,
          message: builderErr instanceof Error ? builderErr.message : String(builderErr),
          stack: builderErr instanceof Error ? builderErr.stack : null,
          inputUeList: input?.basicField?.ueList,
          inputExistingBs: input?.basicField?.existingBs?.length,
        });
        throw builderErr;
      }
                  const demoPayload: any = JSON.parse(JSON.stringify(TASK_PAYLOAD_MOCK_DEFAULTS));
            // [UE_MOCK_DEFAULT_RUNTIME]
            // 規劃目標：「進行現有場域訊號模擬」=> selectedPlanningMode === 'current'
      // 最終保底：確保 /api/simulation 的 simulation payload 一定是 isSimulation=true

      const bfSim = input.basicField;
      const gridMetersSim =
        bfSim.heatmapGridMeters ?? this.parseGrid(bfSim.heatmapGrid ?? '1x1');
      demoPayload.width = bfSim.length ?? 0;
      demoPayload.height = bfSim.width ?? 0;
      demoPayload.altitude = bfSim.height ?? 0;
      demoPayload.resolution = gridMetersSim;
            demoPayload.mapProtocol = toStoreTaskMapProtocol(
        bfSim.networkType ?? demoPayload.mapProtocol
      );
      const simulationNetworkType = normalizeProjectNetworkType(bfSim.networkType);
      demoPayload.lteBand =
        simulationNetworkType === 'WiFi'
          ? ''
          : (bfSim.band || demoPayload.lteBand || SIMULATION_SEED_FALLBACK.lteBand);
      demoPayload.wifiBand =
        simulationNetworkType === '5G'
          ? ''
          : ((bfSim as any).wifiBand || demoPayload.wifiBand || '2.4GHz');
      demoPayload.taskName =
        input.taskMeta.task_name || bfSim.projectName || demoPayload.taskName;
      demoPayload.zValue = JSON.stringify(
        Array.isArray(bfSim.cutHeights) ? bfSim.cutHeights : []
      );
      demoPayload.geographicalNorth = 0;
      const mapSource = this.buildMapSourcePayload();
      if (mapSource) {
        demoPayload.mapSource = mapSource;
      }
      this.attachApiCoordinateContext(demoPayload);
      if (typeof bfSim.rsrpThreshold === 'number') {
        demoPayload.rsrpThreshold = bfSim.rsrpThreshold;
      }
      if (typeof bfSim.sinrThreshold === 'number') {
        demoPayload.sinrThreshold = bfSim.sinrThreshold;
      }
      const DBG_ONLY_REAL_BS_POSITION = (window as any).__simOnlyRealBsPosition ?? true;

      if (!DBG_ONLY_REAL_BS_POSITION) {
        // ==============================
        // Patch 4：Inject Planning Payload（安全局部覆蓋）
        // ==============================

        try {
        const planning: any = input?.planning ?? null;

        if (planning) {
          const mode = planning?.selectedPlanningMode;

          const whole = planning?.wholeObjectives;
          const ue = planning?.ueObjectives;
          const area = planning?.areaObjectives;

          const isWholeLike = mode === 'whole' || mode === 'area';
          const isUeMode = mode === 'ue';

          const fieldSrc =
            mode === 'whole' ? whole :
            mode === 'area' ? area :
            null;

          const ueSrc = isUeMode ? ue : null;

          // ==============================
          // Flow semantic: this API path is simulation flow
          // ==============================
          demoPayload.isSimulation = true;

          // ==============================
          // Field flags：only for whole / area
          // ==============================
          demoPayload.isCoverage = isWholeLike ? !!fieldSrc?.coverage?.enabled : false;
          demoPayload.coverageRatio = isWholeLike ? (fieldSrc?.coverage?.ratio ?? 0) : 0;

          demoPayload.isAverageSinr = isWholeLike ? !!fieldSrc?.sinr?.enabled : false;
          demoPayload.sinrRatio = isWholeLike ? (fieldSrc?.sinr?.ratio ?? 0) : 0;

          demoPayload.isAverageRsrp = isWholeLike ? !!fieldSrc?.rsrp?.enabled : false;
          demoPayload.rsrpRatio = isWholeLike ? (fieldSrc?.rsrp?.ratio ?? 0) : 0;
          demoPayload.rsrpThreshold = isWholeLike ? (fieldSrc?.rsrp?.threshold ?? -90) : -90;

          demoPayload.isAvgThroughput = isWholeLike ? !!fieldSrc?.throughput?.enabled : false;
          demoPayload.throughputRatio = isWholeLike ? (fieldSrc?.throughput?.ratio ?? 0) : 0;

          // ==============================
          // UE flags：only for ue mode
          // ==============================
          demoPayload.isUeCoverage = isUeMode ? !!ueSrc?.coverage?.enabled : false;
          demoPayload.ueCoverageRatio = isUeMode ? (ueSrc?.coverage?.ratio ?? 0) : 0;

          demoPayload.isUeAvgSinr = isUeMode ? !!ueSrc?.sinr?.enabled : false;
          demoPayload.ueAvgSinrRatio = isUeMode ? (ueSrc?.sinr?.ratio ?? 0) : 0;

          demoPayload.isUeAvgThroughput = isUeMode ? !!ueSrc?.throughput?.enabled : false;
          demoPayload.ueAvgThroughputRatio = isUeMode ? (ueSrc?.throughput?.ratio ?? 0) : 0;

                  }
      } catch (err) {
        console.warn('[PATCH4.1][PlanningInject][FAILED]', err);
      }

      // ==============================
      // Patch 5：Inject counts + radio config（安全局部覆蓋）
      // ==============================
      try {
        const planning: any = input?.planning ?? null;

        if (planning) {
          const duplexMode = String(planning?.duplexMode ?? planning?.tddConfig?.duplexMode ?? 'TDD').toUpperCase();
          const isTdd = duplexMode === 'TDD';

          const tdd = planning?.tddConfig ?? {};
          const fdd = planning?.fddConfig ?? {};
          const sharedRadio = tdd;
          const fddOnly = {
            ulCenterFreqMHz: fdd?.ulCenterFreqMHz,
            dlCenterFreqMHz: fdd?.dlCenterFreqMHz,
            ulScsKHz: fdd?.ulScsKHz,
            dlScsKHz: fdd?.dlScsKHz,
            ulBandwidthMHz: fdd?.ulBandwidthMHz,
            dlBandwidthMHz: fdd?.dlBandwidthMHz,
          };

          // ---------- counts ----------
          demoPayload.maxConnectionNum = Number(planning?.maxUePerTx ?? demoPayload.maxConnectionNum ?? 75);

          const isPlanningMode =
          String(planning?.mode ?? planning?.planningMode ?? '').toLowerCase() === 'planning';

          demoPayload.availableNewBsNumber =
            isPlanningMode && planning?.txCountMode === 'manual'
              ? Number(planning?.txCountManual ?? 0)
              : 0;

          demoPayload.availableNewRisNumber =
            planning?.risCountMode === 'manual'
              ? Number(planning?.risCountManual ?? 0)
              : Number(demoPayload.availableNewRisNumber ?? 0);

          // ---------- duplex ----------
          demoPayload.duplex = isTdd ? 'tdd' : 'fdd';

          // ---------- tx power ----------
          const txMin = Number(sharedRadio?.txPowerMin ?? demoPayload.powerMinRange ?? 10);
          const txMax = Number(sharedRadio?.txPowerMax ?? demoPayload.powerMaxRange ?? 24);

          demoPayload.powerMinRange = txMin;
          demoPayload.powerMaxRange = txMax;

          // 目前 payload 血統仍偏 legacy：txPower 通常送 "[max,max]"
          demoPayload.txPower = `[${txMax},${txMax}]`;

          // ---------- bs noise / gain / setting ----------
          const noiseFigure = Number(sharedRadio?.noiseFigure ?? 0);
          const txGain = Number(sharedRadio?.txGain ?? 0);
          const avgPowerW = Number(sharedRadio?.avgPowerW ?? 0);
          const bsCost = Number(sharedRadio?.bsCost ?? 0);
          const antenna = String(sharedRadio?.antenna ?? '');
          const powerUnitRaw = String(sharedRadio?.txPowerUnit ?? 'dBm');
          const powerUnit = powerUnitRaw.toLowerCase();

          // 依目前 bs 數量補成與 defaultBs 長度一致；不足時至少補 1
          const bsCount =
            Array.isArray(demoPayload?.bsList?.defaultBs) && demoPayload.bsList.defaultBs.length > 0
              ? demoPayload.bsList.defaultBs.length
              : 1;

          demoPayload.bsNoiseFigure = `[${Array.from({ length: bsCount }, () => noiseFigure).join(',')}]`;

          demoPayload.bsSetting = {
            ...(demoPayload.bsSetting ?? {}),
            isDAS: !!sharedRadio?.bsTypeDistributed,
            txPowerRange: [txMin, txMax],
            powerUnit,
            txGain,
            bsEnergy: avgPowerW,
            bsCost,
            antenna,
          };

          // ---------- radio ----------
          if (isTdd) {
            const centerFreqMHz = Number(tdd?.centerFreqMHz ?? 3600);
            const bandwidthMHz = Number(tdd?.bandwidthMHz ?? 100);
            const scsKHz = Number(tdd?.scsKHz ?? 30);
            const ulLayers = Number(sharedRadio?.ulLayers ?? 1);
            const dlLayers = Number(sharedRadio?.dlLayers ?? 1);
            const ulMcs = String(sharedRadio?.ulMcsTable ?? '64QAM-table');
            const dlMcs = String(sharedRadio?.dlMcsTable ?? '256QAM-table');

            demoPayload.frequency = `[${centerFreqMHz},${centerFreqMHz}]`;
            demoPayload.frequencyList = `[${centerFreqMHz},${centerFreqMHz}]`;

            demoPayload.bandwidth = `[${bandwidthMHz},${bandwidthMHz}]`;
            demoPayload.bandwidthList = `[${bandwidthMHz},${bandwidthMHz}]`;

            demoPayload.scs = `[${scsKHz},${scsKHz}]`;

            demoPayload.ulMcsTable = `[${ulMcs},${ulMcs}]`;
            demoPayload.dlMcsTable = `[${dlMcs},${dlMcs}]`;

            demoPayload.ulMimoLayer = `[${ulLayers},${ulLayers}]`;
            demoPayload.dlMimoLayer = `[${dlLayers},${dlLayers}]`;

            // TDD 沿用舊 payload：FDD 專屬欄位保持空陣列字串
            demoPayload.ulFrequency = '[]';
            demoPayload.dlFrequency = '[]';
            demoPayload.ulBandwidth = '[]';
            demoPayload.dlBandwidth = '[]';
            demoPayload.ulScs = '[]';
            demoPayload.dlScs = '[]';

            // 上下行配比：先保留舊映射 7:3 -> 70，6:4 -> 60
            const ratio = String(tdd?.ulDlRatio ?? 'D:U=7:3');
            demoPayload.tddFrameRatio = ratio.includes('6:4') ? 60 : 70;
          } else {
            const ulCenterFreqMHz = Number(fdd?.ulCenterFreqMHz ?? 3500);
            const dlCenterFreqMHz = Number(fdd?.dlCenterFreqMHz ?? 3700);
            const ulBandwidthMHz = Number(fdd?.ulBandwidthMHz ?? 100);
            const dlBandwidthMHz = Number(fdd?.dlBandwidthMHz ?? 100);
            const ulScsKHz = Number(fdd?.ulScsKHz ?? 30);
            const dlScsKHz = Number(fdd?.dlScsKHz ?? 30);
            const ulLayers = Number(sharedRadio?.ulLayers ?? 1);
            const dlLayers = Number(sharedRadio?.dlLayers ?? 1);
            const ulMcs = String(sharedRadio?.ulMcsTable ?? '64QAM-table');
            const dlMcs = String(sharedRadio?.dlMcsTable ?? '256QAM-table');

            // 舊 payload：先保留一組代表值（頻率/頻寬/scs）
            demoPayload.frequency = `[${ulCenterFreqMHz},${dlCenterFreqMHz}]`;
            demoPayload.frequencyList = `[${ulCenterFreqMHz},${dlCenterFreqMHz}]`;

            demoPayload.bandwidth = `[${ulBandwidthMHz},${dlBandwidthMHz}]`;
            demoPayload.bandwidthList = `[${ulBandwidthMHz},${dlBandwidthMHz}]`;

            demoPayload.scs = `[${ulScsKHz},${dlScsKHz}]`;

            demoPayload.ulFrequency = `[${ulCenterFreqMHz}]`;
            demoPayload.dlFrequency = `[${dlCenterFreqMHz}]`;
            demoPayload.ulBandwidth = `[${ulBandwidthMHz}]`;
            demoPayload.dlBandwidth = `[${dlBandwidthMHz}]`;
            demoPayload.ulScs = `[${ulScsKHz}]`;
            demoPayload.dlScs = `[${dlScsKHz}]`;

            demoPayload.ulMcsTable = `[${ulMcs},${ulMcs}]`;
            demoPayload.dlMcsTable = `[${dlMcs},${dlMcs}]`;

            demoPayload.ulMimoLayer = `[${ulLayers},${ulLayers}]`;
            demoPayload.dlMimoLayer = `[${dlLayers},${dlLayers}]`;
          }

                  }
      } catch (err) {
        console.warn('[PATCH5.1][RadioCountsInjected][FAILED]', err);
      }
      }

      // ==============================
      // Patch 6 / Patch 3：Inject real BS positions + antenna from scene/store
      // Uses bs-legacy-serializer for consistent legacy format
      // ==============================
      try {
        const existingBsRows = Array.isArray(input?.basicField?.existingBs)
          ? input.basicField.existingBs
          : [];

        // [BS_POLLUTION] Log B: existingBsRows after retrieval from input.basicField
        
                
        // [DEBUG][VERIFY] 組 payload 前：確認來源為 input.basicField.existingBs
                
        const { cellularRows, wifiRows } = partitionExistingBsRowsByProtocol(existingBsRows);
        const sourceRows = toBsSourceRows(cellularRows);

        
        if (existingBsRows.length > 0) {
          if (sourceRows.length > 0) {
            demoPayload.defaultBs = serializeBsPositionsToLegacy(sourceRows);
            demoPayload.defaultBsAnt = serializeBsAntennaToLegacy(sourceRows);
                      }

          // [BS_POLLUTION] Log C: before bs/ap list partition
          demoPayload.bsList = normalizeStoreTaskBsList(
            buildStoreTaskBsListV2(cellularRows, {
              planningMode: false,
              wifiBand: this.fieldSettingsState.wifiBand,
              fiveGBand: this.fieldSettingsState.band,
            }),
            { planningMode: false }
          );
          demoPayload.apList = normalizeStoreTaskApList(
            buildStoreTaskApListV2(wifiRows, {
              planningMode: false,
              wifiBand: this.fieldSettingsState.wifiBand,
              fiveGBand: this.fieldSettingsState.band,
            }),
            { planningMode: false }
          );
          const simObstacles = this.resolveAllObstaclesForStoreTask();
          demoPayload.obstacleList = this.buildStoreTaskObstacleListFromRows(simObstacles);
          // [BS_POLLUTION] Log C: after bs/ap list partition
          
          
                                      } else {
                  }

        // [DEBUG][VERIFY] payload 組好後：確認 defaultBs / defaultBsAnt / bsList.defaultBs
        
        
                      } catch (err) {
        console.warn('[PATCH6][ExistingBsPositionInjected][FAILED]', err);
      }

      // ==============================
      // [P3][ExistingBsLegacyFields] Sync legacy BS radio fields from ExistingBsFieldRow
      // ==============================
      const rows = existingBsRowsForPayload ?? [];
      const toLegacyArrayString = (values: Array<string | number>) =>
        `[${values.join(',')}]`;

      (demoPayload as any).txPower = toLegacyArrayString(
        rows.map((row: any) => Number(row.txPower ?? 24))
      );
      (demoPayload as any).frequency = toLegacyArrayString(
        rows.map((row: any) => Number(row.centerFrequency ?? 4850))
      );
      (demoPayload as any).frequencyList = (demoPayload as any).frequency;

      (demoPayload as any).scs = toLegacyArrayString(
        rows.map((row: any) => Number(row.subcarrierSpacing ?? 30))
      );
      (demoPayload as any).bandwidth = toLegacyArrayString(
        rows.map((row: any) => Number(row.bandwidth ?? 100))
      );
      (demoPayload as any).bandwidthList = (demoPayload as any).bandwidth;

      (demoPayload as any).ulMimoLayer = toLegacyArrayString(
        rows.map((row: any) => Number(row.ulLayers ?? 1))
      );
      (demoPayload as any).dlMimoLayer = toLegacyArrayString(
        rows.map((row: any) => Number(row.dlLayers ?? 1))
      );

      (demoPayload as any).ulMcsTable = `[${rows
        .map((row: any) => row.ulModulation ?? '64QAM-table')
        .join(',')}]`;
      (demoPayload as any).dlMcsTable = `[${rows
        .map((row: any) => row.dlModulation ?? '256QAM-table')
        .join(',')}]`;

      (demoPayload as any).bsNoiseFigure = toLegacyArrayString(
        rows.map((row: any) => Number(row.noiseFigure ?? 0))
      );

      
      // [P3][ExistingBsLegacyDefaultBs]
      // Disabled: defaultBs is already written correctly by serializeBsPositionsToLegacy(sourceRows).
      // Do not overwrite it here, because this block uses firstRow only and may use stale / wrong coordinates.
      // if (rows.length > 0) {
      //   const firstRow: any = rows[0];
      //   const firstPos = [
      //     Number(firstRow.x ?? 0),
      //     Number(firstRow.y ?? 0),
      //     Number(firstRow.z ?? 0),
      //   ];
      //
      //   (demoPayload as any).defaultBs = JSON.stringify(firstPos);
      // }

      
      // ==============================
      // [Experiment][BSArrayAlign] Trim top-level legacy radio array strings to match existingBs count
      // ==============================
      const existingBsCount = input?.basicField?.existingBs?.length ?? 0;
      const BS_COUNT_SENSITIVE_LEGACY_FIELDS = [
        'frequency',
        'frequencyList',
        'bandwidth',
        'bandwidthList',
        'txPower',
        'bsNoiseFigure',
        'scs',
        'dlMcsTable',
        'ulMcsTable',
        'dlMimoLayer',
        'ulMimoLayer',
      ] as const;

      if (existingBsCount > 0) {
        for (const field of BS_COUNT_SENSITIVE_LEGACY_FIELDS) {
          (demoPayload as any)[field] = this.trimLegacyArrayString((demoPayload as any)[field], existingBsCount);
        }
      }

      // 只保留每次都必須變動的欄位
      demoPayload.taskid = (builtPayload as any).taskid || '';
      demoPayload.sessionid =
        (builtPayload as any).sessionid ||
        (builtPayload as any).task_meta?.sessionid ||
        this.resolvePhase1SessionId?.() ||
        demoPayload.sessionid;

      // 如果 builder 會把 task_meta 一起送，保持一致
      if (!demoPayload.task_meta) {
        demoPayload.task_meta = {};
      }
      demoPayload.task_meta.taskid = demoPayload.taskid;
      demoPayload.task_meta.sessionid = demoPayload.sessionid;

      // Obstacle bridge: keep builder obstacleInfo in final request payload.
      demoPayload.obstacleInfo = String((builtPayload as any)?.obstacleInfo ?? demoPayload?.obstacleInfo ?? '');
      
      // RIS bridge: keep builder risList/defaultRis in final request payload.
      demoPayload.risList =
        (builtPayload as any).risList ?? { defaultRis: [], candidateRis: [] };
            const builderDefaultRis = Array.isArray(demoPayload.risList?.defaultRis)
        ? demoPayload.risList.defaultRis
        : [];
      demoPayload.ris = builderDefaultRis;
      demoPayload.candidateRisList = Array.isArray((builtPayload as any)?.candidateRisList)
        ? (builtPayload as any).candidateRisList
        : [];
      
      const zValueRaw = demoPayload.zValue;
      demoPayload.zValue = this.normalizeZValueToApiString(demoPayload.zValue);

      
      
      const originalTaskId = demoPayload.task_meta.taskid || demoPayload.task_meta.task_id || '';

      
      // ===== [PHASE8][FINAL_REQUEST_DEBUG] =====
      // Final gate before /api/storeTask: inspect obstacle/RIS consistency from modal(rows) -> builder -> final request.
      const normalizeRisFromModalRows = (rows: any[] = []) =>
        (rows || []).map((row: any) => ({
          risID: Number(row?.risID ?? row?.risId),
          profileID: Number(row?.profileID ?? row?.profileId),
          insHorizontal: Number(row?.insHorizontal ?? row?.installHorizontalAngle),
          insVertical: Number(row?.insVertical ?? row?.installVerticalAngle),
          location: {
            x: Number(row?.position?.x ?? row?.x),
            y: Number(row?.position?.y ?? row?.y),
            z: Number(row?.position?.z ?? row?.z),
          },
        }));

      const parseObstacleInfoPipe = (value: any): any[] => {
        if (typeof value !== 'string' || !value.trim()) return [];
        return value
          .split('|')
          .map((part) => part.trim())
          .filter((part) => part.length > 0)
          .map((part) => {
            try {
              const tuple = JSON.parse(part);
              return Array.isArray(tuple) ? tuple : null;
            } catch {
              return null;
            }
          })
          .filter((item) => Array.isArray(item));
      };

      const obstacleTupleSummary = (tuples: any[] = []) =>
        tuples.slice(0, 3).map((tuple: any[]) => ({
          width: tuple?.[3],
          length: tuple?.[4],
          height: tuple?.[5],
          angle: tuple?.[6],
          material: tuple?.[7],
          shape: tuple?.[8],
          color: tuple?.[9],
        }));

      const modalObstacleSummary = (rows: any[] = []) =>
        (rows || []).slice(0, 3).map((row: any) => ({
          width: row?.width,
          length: row?.length,
          height: row?.height,
          angle: row?.angle,
          material: row?.material,
          shape: row?.shape,
          color: row?.color,
        }));

      const modalRisNorm = normalizeRisFromModalRows(input?.basicField?.intelligentPanels ?? []);
      const builderRis = Array.isArray((builtPayload as any)?.risList?.defaultRis)
        ? (builtPayload as any).risList.defaultRis
        : [];
      const finalRis = Array.isArray(demoPayload?.risList?.defaultRis)
        ? demoPayload.risList.defaultRis
        : [];

      const builderObstacleRaw = (builtPayload as any)?.obstacleInfo;
      const finalObstacleRaw = demoPayload?.obstacleInfo;
      const builderObstacleTuples = parseObstacleInfoPipe(builderObstacleRaw);
      const finalObstacleTuples = parseObstacleInfoPipe(finalObstacleRaw);
      const classifyObstacleTuple = (tuple: any[]): 'building' | 'landscape' | 'basic' => {
        const shape = String(tuple?.[8] ?? '').toLowerCase();
        if (shape === 'building') return 'building';
        if (shape === 'landscape') return 'landscape';
        return 'basic';
      };
      const finalObstacleClassified = finalObstacleTuples.reduce(
        (acc, tuple) => {
          const kind = classifyObstacleTuple(tuple);
          acc[kind] += 1;
          return acc;
        },
        { basic: 0, landscape: 0, building: 0 }
      );
      const finalBuildingTuplePreview = finalObstacleTuples
        .filter((tuple) => classifyObstacleTuple(tuple) === 'building')
        .slice(0, 3);
      const buildingInputTotal =
        ((input?.basicField as any)?.buildingRows?.length ?? 0) +
        ((input?.basicField as any)?.buildingMeshes?.length ?? 0);
      const buildingSuccessCount = finalObstacleClassified.building;
      const buildingSkipCount = Math.max(0, buildingInputTotal - buildingSuccessCount);
      if (buildingInputTotal > 0 && buildingSuccessCount === 0) {
        console.warn('[Obstacle][Final][BuildingAllSkipped]', {
          buildingInputTotal,
          buildingSkipCount,
          buildingSkipReasons: this.baseTaskPayloadBuilder.lastObstacleBuildingSkips,
        });
      }

      const obstacleBuilderVsFinalConsistent =
        String(builderObstacleRaw ?? '') === String(finalObstacleRaw ?? '');
      const risBuilderVsFinalConsistent =
        JSON.stringify(builderRis) === JSON.stringify(finalRis);

            
      
      
      if (
        ((typeof builderObstacleRaw === 'string' && builderObstacleRaw.length > 0) ||
          builderRis.length > 0) &&
        ((typeof finalObstacleRaw !== 'string' || finalObstacleRaw.length === 0) ||
          finalRis.length === 0)
      ) {
        console.warn('[PHASE8][MISMATCH][builder-has-value-but-final-request-empty]', {
          builder: {
            obstacleInfoLength: typeof builderObstacleRaw === 'string' ? builderObstacleRaw.length : 0,
            risDefaultCount: builderRis.length,
          },
          finalRequest: {
            obstacleInfoLength: typeof finalObstacleRaw === 'string' ? finalObstacleRaw.length : 0,
            risDefaultCount: finalRis.length,
          },
          suspectedOverwriteStage:
            'between builder output (payload) and final request assembly (demoPayload) in runSimulationApiFlow',
        });
      }

      // ===== [LEGACY_FLAGS_INJECT][FINAL] =====
      // 將 evaluationFunc 映射到 /api/simulation 會吃的 legacy flags
      // 目標：避免 Patch 4 被 DBG gate 擋住導致 legacy flags 與 evaluationFunc 脫鉤
      try {
        const finalPayload: any = demoPayload;
        const evaluationFuncForFlags =
          (builtPayload as any)?.evaluationFunc ?? finalPayload?.evaluationFunc ?? null;

        const toFiniteNumber = (v: any): number | null => {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        };

        const extractRatioNumber = (rawRatio: any): number | null => {
          if (rawRatio == null) return null;

          // If ratio is array, use first element.
          if (Array.isArray(rawRatio)) {
            if (rawRatio.length === 0) return null;
            return extractRatioNumber(rawRatio[0]);
          }

          if (typeof rawRatio === 'number') {
            return Number.isFinite(rawRatio) ? rawRatio : null;
          }

          if (typeof rawRatio === 'string') {
            return toFiniteNumber(rawRatio);
          }

          if (typeof rawRatio === 'object') {
            const byValue = toFiniteNumber((rawRatio as any)?.value);
            if (byValue != null) return byValue;

            const byRatio = toFiniteNumber((rawRatio as any)?.ratio);
            if (byRatio != null) return byRatio;

            const byDl = toFiniteNumber((rawRatio as any)?.DLValue);
            if (byDl != null) return byDl;

            const byUl = toFiniteNumber((rawRatio as any)?.ULValue);
            if (byUl != null) return byUl;
          }

          return toFiniteNumber(rawRatio);
        };

        const fieldEval = evaluationFuncForFlags?.field ?? null;
        const ueEval = evaluationFuncForFlags?.ue ?? null;

        // Field -> legacy flags
        if (fieldEval?.coverage) {
          if (typeof fieldEval.coverage.activate === 'boolean') {
            finalPayload.isCoverage = fieldEval.coverage.activate;
          }
          const rn = extractRatioNumber(fieldEval.coverage.ratio);
          if (rn != null) finalPayload.coverageRatio = rn;
        }

        if (fieldEval?.sinr) {
          if (typeof fieldEval.sinr.activate === 'boolean') {
            finalPayload.isAverageSinr = fieldEval.sinr.activate;
          }
          const rn = extractRatioNumber(fieldEval.sinr.ratio);
          if (rn != null) finalPayload.sinrRatio = rn;
        }

        if (fieldEval?.throughput) {
          if (typeof fieldEval.throughput.activate === 'boolean') {
            finalPayload.isAvgThroughput = fieldEval.throughput.activate;
          }
          const rn = extractRatioNumber(fieldEval.throughput.ratio);
          if (rn != null) finalPayload.throughputRatio = rn;
        }

        // UE -> legacy flags
        if (ueEval?.coverage) {
          if (typeof ueEval.coverage.activate === 'boolean') {
            finalPayload.isUeCoverage = ueEval.coverage.activate;
          }
          const rn = extractRatioNumber(ueEval.coverage.ratio);
          if (rn != null) finalPayload.ueCoverageRatio = rn;
        }

        if (ueEval?.sinr) {
          if (typeof ueEval.sinr.activate === 'boolean') {
            finalPayload.isUeAvgSinr = ueEval.sinr.activate;
          }
          const rn = extractRatioNumber(ueEval.sinr.ratio);
          if (rn != null) finalPayload.ueAvgSinrRatio = rn;
        }

        if (ueEval?.throughput) {
          if (typeof ueEval.throughput.activate === 'boolean') {
            finalPayload.isUeAvgThroughput = ueEval.throughput.activate;
          }
          const rn = extractRatioNumber(ueEval.throughput.ratio);
          if (rn != null) finalPayload.ueAvgThroughputRatio = rn;
        }

              } catch (e) {
        console.warn('[LEGACY_FLAGS_INJECT][FINAL] failed', e);
      }

      // ===== [LEGACY_FLAGS_SYNC][MINIMAL] =====
            try {
        this.syncLegacyFlagsFromEvaluationFunc(demoPayload);
              } catch (err) {
        console.error('[SIM_FLOW_HELPER_FAIL]', {
          helper: 'syncLegacyFlagsFromEvaluationFunc',
          err,
          message: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? err.stack : null,
        });
        throw err;
      }
            

      // ===== [UE_FINALIZE][STRICT] =====
      // Only use builder output for UE fields; never fallback to mock
      demoPayload.ueCoordinate = typeof builtPayload?.ueCoordinate === 'string' && builtPayload.ueCoordinate.length > 0
        ? builtPayload.ueCoordinate
        : '';
      demoPayload.ueRxGain = typeof builtPayload?.ueRxGain === 'string' && builtPayload.ueRxGain.length > 0
        ? builtPayload.ueRxGain
        : '[]';
      demoPayload.useUeCoordinate = typeof builtPayload?.useUeCoordinate === 'number' && builtPayload.useUeCoordinate > 0
        ? builtPayload.useUeCoordinate
        : 0;

      // Debug log for strict UE source
      
      // ===== [PAYLOAD_FINAL_BRIDGE] Phase 2: bridge builtPayload real fields to demoPayload =====
      // subfieldList: builder computes from observeList + zoneList; mock has a hardcoded shape entry
      demoPayload.subfieldList = (builtPayload as any).subfieldList ?? [];
      // field: carries regionalDivision computed from zoneList; mock has a hardcoded region
      demoPayload.field = (builtPayload as any).field ?? demoPayload.field;
      // evaluationFunc: builder computes from store thresholds; mock has DEFAULT_EVALUATION_FUNC
      demoPayload.evaluationFunc = (builtPayload as any).evaluationFunc ?? demoPayload.evaluationFunc;
      // UE fields: already handled by [UE_FINALIZE][STRICT] above; confirm with ?? form
      demoPayload.ueCoordinate = (builtPayload as any).ueCoordinate ?? '';
      demoPayload.ueRxGain = (builtPayload as any).ueRxGain ?? '[]';
      demoPayload.useUeCoordinate = (builtPayload as any).useUeCoordinate ?? 0;
      // risList / ris: already bridged in [RIS bridge] above; re-affirm here for consistency
      demoPayload.risList = (builtPayload as any).risList ?? { defaultRis: [], candidateRis: [] };
      demoPayload.ris = (builtPayload as any).risList?.defaultRis ?? [];

            // ===== [/PAYLOAD_FINAL_BRIDGE] =====

      // ===== [FIELD_REGION_PAYLOAD_FINAL] Final v2 field regions from store rows =====
      // regionalDivision is for pathloss; subfieldList is only for observation/statistics.
      const finalRegionalDivision = serializeRegionalDivisionPayloadRows(
        this.fieldDomainStore.snapshot?.regionalDivisions ?? [],
        { fallbackPathLossModelId: Number(demoPayload.pathLossModelId ?? 1) }
      );
      const finalSubfieldList = serializeSubfieldPayloadRows(
        this.fieldDomainStore.snapshot?.subfields ?? []
      );
      demoPayload.subfieldList = finalSubfieldList;
      demoPayload.field = {
        ...(demoPayload.field && typeof demoPayload.field === 'object' ? demoPayload.field : {}),
        regionalDivision: finalRegionalDivision,
        subfieldList: finalSubfieldList,
      };
            // ===== [/FIELD_REGION_PAYLOAD_FINAL] =====

      // Step 3: 使用 storeAsCopy 回傳的 taskId（不再額外 POST storeTask，避免 action=create）
      // 最終保底：selectedPlanningMode=current 的「現有場域訊號模擬」一定要是 isSimulation=true
      demoPayload.isSimulation = true;
      demoPayload.solverConfig = normalizePublicSolverConfig(this.fieldSettingsState.solverConfig);
            
      // [Patch 3] Final payload debug: source BS, serialized legacy, final request
      const sourceBsForLog = toBsSourceRows(input?.basicField?.existingBs ?? []);
      
      // [STORETASK_FINAL_RUNTIME]
            
      // ===== [PAYLOAD_SOURCE_AUDIT] builtPayload vs demoPayload before simulation =====
            // ===== [/PAYLOAD_SOURCE_AUDIT] =====

      // [BS_POLLUTION] Log D: final payload immediately before POST /api/simulation
      
      
      const finalTaskId = String(this.storedTaskId || originalTaskId || '').trim();
      
      demoPayload.taskid = finalTaskId;
      if (demoPayload.task_meta) {
        demoPayload.task_meta.taskid = finalTaskId;
      }

      // Phase 5 — last gate before /api/simulation: obstacleInfo must match builder + tuple-kind breakdown.
      const simFinalObstacleRaw = demoPayload?.obstacleInfo;
      const simFinalTuples = parseObstacleInfoPipe(simFinalObstacleRaw);
      const simFinalClassified = simFinalTuples.reduce(
        (acc, tuple) => {
          const kind = classifyObstacleTuple(tuple);
          acc[kind] += 1;
          return acc;
        },
        { basic: 0, landscape: 0, building: 0 }
      );
      const simFinalBuildingPreview = simFinalTuples
        .filter((tuple) => classifyObstacleTuple(tuple) === 'building')
        .slice(0, 3)
        .map((tuple) => JSON.stringify(tuple));
      const simBuildingInputTotal =
        ((input?.basicField as any)?.buildingRows?.length ?? 0) +
        ((input?.basicField as any)?.buildingMeshes?.length ?? 0);
      const simBuildingSuccess = simFinalClassified.building;
      const simBuildingSkipped = Math.max(0, simBuildingInputTotal - simBuildingSuccess);

            if (simBuildingInputTotal > 0 && simBuildingSuccess === 0) {
        console.error('[Obstacle][SimFinal][BuildingAllSkipped]', {
          buildingSkipReasons: this.baseTaskPayloadBuilder.lastObstacleBuildingSkips,
        });
      }

      // Step 4: POST simulation
            const finalSessionId =
        demoPayload.sessionid ||
        demoPayload.task_meta?.sessionid ||
        input.taskMeta.sessionId ||
        '';

            const simulationResp = await firstValueFrom(
        this.simulationApiService.postSimulation(demoPayload, {
          taskId: finalTaskId,
          sessionId: finalSessionId,
          taskName: String(demoPayload.taskName ?? input.taskMeta.task_name ?? ''),
        })
      );

      const simulationTaskId =
        this.parseTaskIdFromStoreResponse(simulationResp) || finalTaskId;
      this.rememberStoredTaskId(simulationTaskId);

      await this.pollSimulationProgress(simulationTaskId, finalSessionId);

      const completeRes = await this.fetchSimulationResults(simulationTaskId, finalSessionId);
      this.rememberStoredTaskId(this.extractTaskId(completeRes) || simulationTaskId);

                  const resp = completeRes;
      const output = resp?.['5GOutput'];
      if (this.DEBUG_HEATMAP) {
                      }
      const sinrMap = output?.sinrMap;
      const rsrpMap = output?.rsrpMap;
      const dlMap = output?.dlThroughputMap;
      const ulMap = output?.ulThroughputMap;
      
      if (!completeRes) {
        console.warn('[SIM_API_PHASE3] completeCalcResult is empty -> show failure');
        // 顯示「運算失敗」視窗（目前以 computeLoading overlay 顯示文案）
        this.rightPanelType = null;
        try {
          this.resultService.resetToEdit();
        } catch {}
        return;
      }

      const resultAnalysis = this.analyzeCompleteCalcResult(completeRes);
      
      // ===== 核心：存進 state =====
      this.clearHeatmapRenderCache();
      this.completeCalcResult = completeRes;
      this.lastCompleteCalcResult = completeRes;
      this.resultService.setResultData(completeRes as ResultApiResponse);

      this.sliceHeightOptions = this.parseSliceHeightOptionsFromCompleteCalcResult(completeRes);
            if (this.sliceHeightOptions.length > 0) {
        const hasCurrent = this.sliceHeightOptions.includes(this.sliceHeight);
        this.sliceHeight = hasCurrent ? this.sliceHeight : this.sliceHeightOptions[0];
      }

      
      // ===== [SIM_API_PHASE4–7][BACKEND_HEATMAP_AFTER_COMPLETE] sinr / rsrp / dl / ul / coverage =====
      this.computeEngineMode = 'pathLoss';
      this.clearRayTracingPathMeshes();

      const distributionMode = (this as any).distributionMode ?? this.distMode;
      if (
        distributionMode === 'sinr' ||
        distributionMode === 'rsrp' ||
        distributionMode === 'dl_rate' ||
        distributionMode === 'ul_rate' ||
        distributionMode === 'coverage'
      ) {
        const rendered =
          await this.renderBackendHeatmapFromCompleteCalcResult(distributionMode);
              }

      // 即使熱力圖渲染失敗，仍進入結果模式並顯示上方工具列。
      this.isSimulationDone = true;
      this.resultService.setResultMvp(RESULT_MVP_MOCK);
      this.rightPanelType = null;
      this.refreshSuggestedInstallMarkers();
      
          } catch (err) {
      console.error('[SIM_API_PHASE3][flow failed]', err);
      console.error('[SIM_API_PHASE3][flow failed][detail]', {
        err,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : null,
      });
      console.error('[SIM_FLOW_ERROR]', {
        err,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : null,
      });

      // Important:
      // Re-throw so onStartCompute() can show the compute failure overlay.
      throw err;
    } finally {
      // ===== [SIM_API_PHASE5][COMPUTE_LOADING_END] =====
      await new Promise((resolve) => setTimeout(resolve, 180));

      // Do not close the overlay if it is already showing an error.
      if (!this.computeLoadingError) {
        this.computeLoading = false;
      }
    }
  }

}
