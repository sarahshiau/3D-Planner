import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  AbstractMesh,
  ArcRotateCamera,
  Color3,
  Color4,
  Engine,
  GizmoManager,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointerDragBehavior,
  PointerEventTypes,
  Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';
import '@babylonjs/loaders/glTF';
import { GLTF2Export } from '@babylonjs/serializers/glTF';
import '@babylonjs/serializers/glTF/2.0/Extensions';

import { LeftToolType, RightPanelType } from '../EditScene/EditScene.component';
import { PlanningModeCommittedEvent } from '../EditScene/components/panels/edit-task-panel/edit-task-panel.component';
import { FieldCardSelectPayload } from '../EditScene/components/panels/edit-field-panel/edit-field-panel.component';
import { GlbTestService } from 'src/app/services/glb-test.service';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { FieldSizeMeters } from 'src/app/services/glb-bounds.service';
import { ResultDataService, ResultMvpData } from 'src/app/services/result-data.service';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import { AlertService } from 'src/app/services/alert.service';
import { AuthService } from 'src/app/services/auth.service';
import {
  ExistingBsFieldRow,
  FieldDomainState,
  IntelligentPanelFieldRow,
  ObstacleFieldRow,
  ZoneFieldRow,
} from 'src/app/models/field-domain.model';
import { buildExistingBsSettingsPatch } from 'src/app/models/existing-bs-settings.helper';
import { TASK_PAYLOAD_MOCK_DEFAULTS } from 'src/app/mocks/task-payload.mock';
import { prepareSceneMaterialsForGlbExport } from 'src/app/utils/glb-export-material.util';
import {
  normalizeProjectNetworkType,
  ProjectNetworkType,
} from 'src/app/utils/default-path-loss-model.util';

type GoalMode = 'planning' | 'simulation';

const SIMULATION_SEED_FALLBACK = {
  pathLossModelId: 12,
};

const MOVABLE_PREFIXES = ['chair_', 'table_', 'refrigerator', 'washer_dryer', 'storage_cabinet_'];
const STRUCTURAL_PREFIXES = ['wall_', 'floor_', 'door_', 'window_', 'joint_'];
const isMovableMesh = (name: string) => MOVABLE_PREFIXES.some((p) => name.startsWith(p));
const isStructuralMesh = (name: string) => STRUCTURAL_PREFIXES.some((p) => name.startsWith(p));
const isVerticalStructuralMesh = (name: string) =>
  name.startsWith('wall_') || name.startsWith('door_') || name.startsWith('window_');

type PlacementMode =
  | 'none'
  | 'landscape'
  | 'antenna'
  | 'terminal'
  | 'observeZone'
  | 'customZone'
  | 'obstacle'
  | 'ris'
  | 'model';

type EditableKind =
  | 'obstacle'
  | 'landscape'
  | 'antenna'
  | 'terminal'
  | 'observe'
  | 'zone'
  | 'model';

type GlbContextMenuKind =
  | 'obstacle'
  | 'existingBs'
  | 'ris'
  | 'ue'
  | 'observe'
  | 'zone';

type GlbContextMenuItem = {
  id: string;
  label: string;
};

type ModelAssetConfig = {
  fileName: string;
  label: string;
  kind: EditableKind;
  fieldCategory?: string;
  targetHeightM: number;
  rotation?: Vector3;
  rootUrl?: string;
};

@Component({
  selector: 'app-glbmap',
  templateUrl: './glbmap.component.html',
  styleUrls: ['./glbmap.component.scss'],
})
export class GLBmapComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('renderCanvas', { static: true }) renderCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('babylonHost', { static: true }) babylonHostRef!: ElementRef<HTMLDivElement>;

  private readonly RIS_PANEL_WIDTH_M = 0.3;
  private readonly RIS_PANEL_HEIGHT_M = 0.2;
  private readonly RIS_PANEL_DEPTH_M = 0.025;

  public glbFileName = '';
  public loading = true;
  public loadingError = '';
  public leftToolType: LeftToolType | null = null;
  public rightPanelType: RightPanelType = null;
  public executionMode: 'planning' | 'simulation' = 'planning';
  public goalMode: GoalMode = 'simulation';
  public computeLoading = false;
  public computeLoadingError = false;
  public computeLoadingErrorMessage = '';
  public loadingMessage = '';
  public sliceHeight = 1.5;
  public sliceHeightOptions: number[] = [0.5, 1.5, 3];
  public isSimulationDone = false;
  public zonePathLossOpen = false;
  public zonePathLossRows: ZoneFieldRow[] = [];
  public zonePathLossDefaultModelId: number | null = null;
  public existingBsSettingsOpen = false;
  public existingBsSettingsTarget: ExistingBsFieldRow | null = null;
  public risSettingsOpen = false;
  public risSettingsTarget: IntelligentPanelFieldRow | null = null;
  public antennaSettingsOpen = false;
  public antennaSettingsTarget: ExistingBsFieldRow | null = null;
  public objectSettingsOpen = false;
  public objectSettingsTarget: ObstacleFieldRow | null = null;
  public chartOptModHist: any = null;
  public chartOptModCdf: any = null;
  public chartOptStrengthHist: any = null;
  public chartOptStrengthCdf: any = null;
  public isGlbLoaded = false;
  public lastExtraGlbName = '';
  public placementMode: PlacementMode = 'none';
  public phase4PendingItemId: string | null = null;
  public selectedMesh: AbstractMesh | null = null;
  public isMenuVisible = false;
  public isPropertiesMode = false;
  public activeTransformHint = '';
  public menuPosition = { x: 0, y: 0 };
  public selectedContextRowId: string | null = null;
  public pendingSettingsOpenAction: 'ris' | 'ue' | null = null;
  public fieldSettingsState = {
    projectName: 'GLB 匯入場域',
    length: 0,
    width: 0,
    height: 0,
    networkType: '5G' as ProjectNetworkType,
    band: 'n79',
    wifiBand: '2.4GHz',
    fieldMapSource: 'glb' as 'gis' | 'glb',
    cutHeights: ['0.5', '1.5', '3'] as [string, string, string],
    heatmapGrid: '1x1',
    rsrpThreshold: -90,
    sinrThreshold: 15,
  };
  public defaultFieldSize: FieldSizeMeters | null = null;

  public primitiveShapes = [
    { id: 'box', label: '立方體', icon: 'assets/icons/square3Dbtn.png' },
    { id: 'cylinder', label: '圓柱體', icon: 'assets/icons/cylinder3Dbtn.png' },
  ];

  public landscapeShapes = [
    { id: 'tree', label: '樹木', icon: 'assets/icons/tree3Dbtn.png' },
  ];

  public antennaShapes = [
    { id: 'antenna_1', label: '基站', icon: 'assets/icons/basestation3Dbtn.png' },
    { id: 'ris_panel', label: '智慧反射面板', icon: 'assets/icons/ris3Dbtn.png' },
    { id: 'antenna_placeable', label: '可放置基站位置', icon: 'assets/icons/candidateBs3Dbtn.png' },
    { id: 'ris_placeable', label: '可放置RIS位置', icon: 'assets/icons/candidateRis3Dbtn.png' },
  ];

  public terminalShapes = [{ id: 'phone', label: '行動終端', icon: 'assets/icons/phone3Dbtn.png' }];
  public observeShapes = [{ id: 'observe_rect', label: '觀測區', icon: 'assets/icons/observe.svg' }];
  public zoneShapes = [{ id: 'zone_rect', label: '自訂分區', icon: 'assets/icons/area.svg' }];

  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private gizmoManager: GizmoManager | null = null;
  private moveDragBehavior: PointerDragBehavior | null = null;
  private moveDragOwner: Mesh | null = null;
  private highlightLayer: HighlightLayer | null = null;
  private pinnedOwnerUniqueId: number | null = null;
  private gizmoAttachedOwner: Mesh | null = null;
  private isObjectDragging = false;
  private fieldSceneSyncSub?: Subscription;
  private isApplyingFieldStoreToScene = false;
  private isApplyingSceneToFieldStore = false;
  private altHeld = false;
  private readonly HL_COLOR_PINNED = new Color3(1.0, 1.0, 0.45);
  private pendingExtraModelFile: File | null = null;
  private placementCounter = 1;
  private baseModelRoot: TransformNode | null = null;
  private groundPicker: Mesh | null = null;
  /** GLB 模型原始包圍盒尺寸（不縮放 baseModel） */
  private glbNativeFieldSize: FieldSizeMeters | null = null;
  /** 新建專案帶入的場域尺寸（編輯頁修改僅影響運算／匯出） */
  private fieldSizeLoadedFromProjectMeta = false;
  /**
   * 新建專案場域尺寸 / GLB 原始尺寸；僅用於縮放「後續放置」的物件與元件，不縮放 GLB 場域模型。
   * 載入時計算後凍結，編輯頁場域設定變更不再更新此係數。
   */
  private componentPlacementScale = new Vector3(1, 1, 1);
  private objectUrlPool: string[] = [];
  private menuDragState: { dx: number; dy: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private windowResizeHandler: (() => void) | null = null;
  private resizeRafId: number | null = null;
  private lastResizeW = 0;
  private lastResizeH = 0;
  private menuMoveHandler = (event: PointerEvent) => this.onWindowMenuPointerMove(event);
  private menuUpHandler = () => this.onWindowMenuPointerUp();
  private altKeyDownHandler = (event: KeyboardEvent) => this.onAltKeyDown(event);
  private altKeyUpHandler = (event: KeyboardEvent) => this.onAltKeyUp(event);
  private contextMenuBlockHandler = (event: Event) => {
    if (this.isEditMode()) {
      event.preventDefault();
    }
  };
  private _echartsInstances: any[] = [];
  private initialTransform: { position: Vector3; rotation: Vector3; scaling: Vector3 } | null = null;
  private readonly contextMenuItemsByKind: Record<GlbContextMenuKind, GlbContextMenuItem[]> = {
    obstacle: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'material', label: '材質設定' },
    ],
    existingBs: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'bsParams', label: '基站參數' },
    ],
    ris: [
      { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
      { id: 'delete', label: '刪除物件' },
      { id: 'duplicate', label: '複製物件' },
      { id: 'properties', label: '物件大小/位置設定' },
      { id: 'risParams', label: 'RIS參數' },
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
  private readonly defaultAntennaRotation = new Vector3(-Math.PI / 2, 0, 0);
  private readonly defaultTerminalRotation = new Vector3(-Math.PI / 2, 0, 0);
  private readonly modelAssets: Record<string, ModelAssetConfig> = {
    antenna: {
      fileName: 'das_antenna.glb',
      label: '基站',
      kind: 'antenna',
      fieldCategory: 'existingBs',
      targetHeightM: 1.8,
      rotation: this.defaultAntennaRotation,
    },
    terminal: {
      fileName: 'phone.glb',
      label: '行動終端',
      kind: 'terminal',
      fieldCategory: 'ue',
      targetHeightM: 0.15,
      rotation: this.defaultTerminalRotation,
    },
    tree: {
      fileName: 'jungle_tree.glb',
      label: '樹木',
      kind: 'landscape',
      fieldCategory: 'obstacle',
      targetHeightM: 4.2,
    },
  };

  constructor(
    public router: Router,
    private glbTestService: GlbTestService,
    private projectDraft: ProjectDraftService,
    public resultService: ResultDataService,
    public fieldDomainStore: FieldDomainStoreService,
    private alertService: AlertService,
    private auth: AuthService
  ) {}

  public get analysisSubfields() {
    return this.fieldDomainStore.snapshot.subfields;
  }

  public get showCustomZoneAnalysisTab(): boolean {
    return (this.fieldDomainStore.snapshot.zones?.length ?? 0) > 0;
  }

  public get showObserveAnalysisTab(): boolean {
    return (this.fieldDomainStore.snapshot.observes?.length ?? 0) > 0;
  }

  public get visibleAntennaShapes() {
    const allowedByLicense = this.antennaShapes.filter((shape) => {
      const id = String(shape.id ?? '').toLowerCase();
      return this.auth.canUseRis() || (id !== 'ris_panel' && id !== 'ris_placeable');
    });

    if (this.goalMode === 'planning') {
      return allowedByLicense;
    }

    return allowedByLicense.filter(
      (shape) => shape.id !== 'antenna_placeable' && shape.id !== 'ris_placeable'
    );
  }

  public get bsPerfTotalUe(): number {
    const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
    return rows.reduce((sum, r) => sum + (r.servedUe ?? 0), 0);
  }

  public get bsPerfTotalDlMbps(): number | null {
    const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
    if (!rows.length) {
      return null;
    }
    return rows.reduce((sum, r) => sum + (r.servedUe ?? 0) * (r.avgThroughputMbps ?? 0), 0);
  }

  public get bsPerfWeightedAvgDlMbps(): number | null {
    const rows = this.resultService.resultMvp()?.analysis?.bsPerformance ?? [];
    if (!rows.length) {
      return null;
    }
    const totalUe = rows.reduce((sum, r) => sum + (r.servedUe ?? 0), 0);
    if (!totalUe) {
      return null;
    }
    const totalDl = rows.reduce((sum, r) => sum + (r.servedUe ?? 0) * (r.avgThroughputMbps ?? 0), 0);
    return totalDl / totalUe;
  }

  ngOnInit(): void {
    this.resultService.resetToEdit();
    this.fieldDomainStore.reset();
    const meta = this.projectDraft.consumeProjectMeta();
    if (meta) {
      this.initFieldSettingsFromProjectMeta(meta);
    }
    window.addEventListener('contextmenu', this.contextMenuBlockHandler, true);
  }

  ngAfterViewInit(): void {
    const file = this.glbTestService.getFile();

    if (!file) {
      console.warn('[GLBmap] No GLB file found in service. Redirecting to /project/new');
      this.router.navigate(['/project/new']);
      return;
    }

    this.glbFileName = file.name;
    if (!this.fieldSettingsState.projectName?.trim()) {
      this.fieldSettingsState.projectName = file.name.replace(/\.glb$/i, '') || 'GLB 匯入場域';
    }
    setTimeout(() => {
      this.initializeBabylonScene(file);
      this.setupEngineResizeObserver();
    }, 0);
  }

  /** 新建專案（GLB）表單 meta → 場域設定（元件比例於 GLB 載入後另算）。 */
  private initFieldSettingsFromProjectMeta(meta: any): void {
    const name = String(meta?.projectName ?? '').trim();
    if (name) {
      this.fieldSettingsState.projectName = name;
    }

    this.fieldSettingsState.networkType = normalizeProjectNetworkType(meta?.networkType);

    const band = String(meta?.band ?? '').trim();
    if (band) {
      this.fieldSettingsState.band = band;
    }

    const wifiBand = String(meta?.wifiBand ?? '').trim();
    if (wifiBand) {
      this.fieldSettingsState.wifiBand = wifiBand;
    }

    this.fieldSettingsState.fieldMapSource = 'glb';

    const sz = meta?.fieldSize ?? {};
    if (this.applyFieldSizeToSettings(sz)) {
      this.fieldSizeLoadedFromProjectMeta = true;
    }
  }

  private applyFieldSizeToSettings(sz: Partial<FieldSizeMeters>): boolean {
    const length = Number(sz.length);
    const width = Number(sz.width);
    const height = Number(sz.height);
    let applied = false;

    if (Number.isFinite(length) && length > 0) {
      this.fieldSettingsState.length = this.roundFieldDim(length);
      applied = true;
    }
    if (Number.isFinite(width) && width > 0) {
      this.fieldSettingsState.width = this.roundFieldDim(width);
      applied = true;
    }
    if (Number.isFinite(height) && height > 0) {
      this.fieldSettingsState.height = this.roundFieldDim(height);
      applied = true;
    }

    return applied;
  }

  private roundFieldDim(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private resolveDefaultFieldDim(value: number, fallback: number): number {
    if (Number.isFinite(value) && value > 0) {
      return this.roundFieldDim(value);
    }
    return this.roundFieldDim(fallback);
  }

  private captureDefaultFieldSize(fallback: FieldSizeMeters): void {
    this.defaultFieldSize = {
      length: this.resolveDefaultFieldDim(this.fieldSettingsState.length, fallback.length),
      width: this.resolveDefaultFieldDim(this.fieldSettingsState.width, fallback.width),
      height: this.resolveDefaultFieldDim(this.fieldSettingsState.height, fallback.height),
    };
  }

  private scaleRatio(target: number, native: number): number {
    if (!Number.isFinite(native) || native <= 0 || !Number.isFinite(target) || target <= 0) {
      return 1;
    }
    return target / native;
  }

  /**
   * 單軸等比係數 = GLB 原生 ÷ 宣告場域（使 4.2m 樹等元件符合宣告場域比例）。
   * 例：原生高 5m、宣告 3m → 5/3 放大；原生 3m、宣告 6m → 1/2 縮小。
   */
  private uniformPlacementRatioForAxis(declared: number, native: number): number {
    return this.scaleRatio(native, declared);
  }

  /**
   * 元件放置等比縮放：在長／高／寬中取偏離 1 最大的一軸之 native÷宣告，三軸共用。
   */
  private recomputeComponentPlacementScale(): void {
    const native = this.glbNativeFieldSize;
    if (!native || !this.fieldSizeLoadedFromProjectMeta) {
      this.componentPlacementScale.set(1, 1, 1);
      return;
    }

    const axisRatios = [
      this.uniformPlacementRatioForAxis(this.fieldSettingsState.length, native.length),
      this.uniformPlacementRatioForAxis(this.fieldSettingsState.height, native.height),
      this.uniformPlacementRatioForAxis(this.fieldSettingsState.width, native.width),
    ];
    const uniform = axisRatios.reduce((best, r) =>
      Math.abs(r - 1) > Math.abs(best - 1) ? r : best
    );
    this.componentPlacementScale.set(uniform, uniform, uniform);
  }

  private getComponentPlacementUniformScale(): number {
    return this.componentPlacementScale.x;
  }

  private scalePlacementVector(v: Vector3): Vector3 {
    const u = this.getComponentPlacementUniformScale();
    return v.scale(u);
  }

  private scalePlacementLength(value: number, _axis: 'x' | 'y' | 'z'): number {
    return value * this.getComponentPlacementUniformScale();
  }

  /** 將新建專案等比比例套到已建立好的可編輯 owner（不作用於 baseModel）。 */
  private applyComponentPlacementScaleToOwner(owner: Mesh): void {
    const u = this.getComponentPlacementUniformScale();
    if (Math.abs(u - 1) < 1e-6) {
      return;
    }

    owner.scaling.set(owner.scaling.x * u, owner.scaling.y * u, owner.scaling.z * u);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  public isEditMode(): boolean {
    return this.resultService.viewMode() === 'edit';
  }

  public handleLeftToolChange(tool: LeftToolType | null): void {
    this.leftToolType = tool;
    if (tool === 'charts') {
      this.buildStatsChartsFromMvp();
    }
  }

  public handleRightPanelChange(panel: RightPanelType): void {
    this.rightPanelType = panel;
  }

  public onShapeButtonClick(shapeId: string): void {
    this.onModelButtonClick(shapeId);
  }

  public onModelButtonClick(shape: string | { id?: string }): void {
    if (!this.isEditMode()) {
      return;
    }

    const resolvedKey = (typeof shape === 'string' ? shape : shape?.id ?? '').toString().trim();
    const normalizedKey = resolvedKey.toLowerCase();

    if (
      (normalizedKey === 'ris_panel' || normalizedKey === 'ris_placeable' || normalizedKey.startsWith('ris')) &&
      !this.auth.canUseRis()
    ) {
      this.clearPlacementMode();
      return;
    }

    if (
      this.goalMode === 'simulation' &&
      (resolvedKey === 'antenna_placeable' || resolvedKey === 'ris_placeable')
    ) {
      return;
    }

    if (this.phase4PendingItemId === resolvedKey && this.placementMode !== 'none') {
      this.clearPlacementMode();
      return;
    }

    this.phase4PendingItemId = resolvedKey;

    if (resolvedKey === 'box' || resolvedKey === 'cylinder') {
      this.placementMode = 'obstacle';
      return;
    }

    if (resolvedKey === 'tree' || resolvedKey.startsWith('landscape')) {
      this.placementMode = 'landscape';
      return;
    }

    if (resolvedKey.startsWith('terminal') || resolvedKey.startsWith('phone')) {
      this.placementMode = 'terminal';
      return;
    }

    if (resolvedKey === 'observe_rect') {
      this.placementMode = 'observeZone';
      return;
    }

    if (resolvedKey === 'zone_rect') {
      this.placementMode = 'customZone';
      return;
    }

    if (resolvedKey.startsWith('ris')) {
      this.placementMode = 'ris';
      return;
    }

    if (resolvedKey === 'das_antenna' || resolvedKey.startsWith('das_antenna') || resolvedKey.startsWith('antenna')) {
      this.placementMode = 'antenna';
      return;
    }

    this.clearPlacementMode();
  }

  public toggleResultMode(): void {
    if (this.isEditMode()) {
      void this.onStartCompute();
      return;
    }
    this.onBackToEditMode();
  }

  public onBackToEditMode(): void {
    this.closeContextMenu();
    this.exitGizmoMode();
    this.clearSelectionHighlight();
    this.isSimulationDone = false;
    this.resultService.resetToEdit();
  }

  public onBackToNewProject(): void {
    this.router.navigate(['/project/new']);
  }

  public get toolbarProjectName(): string {
    const projectName = this.fieldSettingsState.projectName?.trim();
    if (projectName) {
      return projectName;
    }
    return this.glbFileName || '未命名專案';
  }

  public hasBaseStationForCompute(): boolean {
    const state = this.fieldDomainStore.snapshot;
    return state.existingBs.length > 0 || state.candidateBs.length > 0;
  }

  public canStartCompute(): boolean {
    if (!this.isEditMode() || this.computeLoading || !this.scene) {
      return false;
    }
    return this.hasBaseStationForCompute();
  }

  public async onStartCompute(): Promise<void> {
    if (!this.isEditMode() || this.computeLoading || !this.scene) {
      return;
    }
    if (!this.hasBaseStationForCompute()) {
      this.alertService.info('請先放置至少 1 個基站');
      return;
    }

    this.openComputeLoading();
    try {
      await new Promise((resolve) => setTimeout(resolve, 600));
      this.resultService.setResultMvp(this.buildGlbResultMvp());
      this.isSimulationDone = true;
      this.buildStatsChartsFromMvp();
      this.closeComputeLoading();
    } catch (error) {
      console.error('[GLBmap] compute failed', error);
      this.showComputeFailure('運算失敗，請稍後再試');
    }
  }

  public retryStartCompute(): void {
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
    this.computeLoading = false;
    queueMicrotask(() => void this.onStartCompute());
  }

  public openSaveConfirm(source: 'banner' | 'edit-file'): void {
    const message = source === 'banner' ? '是否要儲存目前規劃內容？' : '是否要儲存目前編輯檔案？';
    this.alertService.question(message).subscribe((confirmed) => {
      if (confirmed) {
        this.onSaveProject();
        this.alertService.success('儲存成功！');
      }
    });
  }

  public onSaveProject(): void {
    console.log('[GLBmap] save project requested', this.fieldDomainStore.exportState());
  }

  public onRightSidebarSaveProject(): void {
    this.onSaveProject();
  }

  public async onRightSidebarExportProject(): Promise<void> {
    await this.exportSceneAsGlb();
  }

  public isExportingGlb = false;
  public lastExportedGlbFileName: string | null = null;

  public async exportSceneAsGlb(): Promise<void> {
    if (this.isExportingGlb) return;

    const scene = this.scene;
    if (!scene) {
      console.warn('[GLBmap][Export] abort: scene is null');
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
      console.log('[GLBmap][Export] GLBAsync start', { baseName });
      const glb = await GLTF2Export.GLBAsync(scene, baseName, {
        shouldExportNode: (node: any) => this.shouldExportNode(node),
      });

      const glbBlob = glb.glTFFiles[fileName] as Blob | undefined;
      if (!glbBlob) {
        throw new Error(`GLB blob missing for ${fileName}`);
      }

      this.downloadBlob(glbBlob, fileName);
      this.lastExportedGlbFileName = fileName;
      console.log('[GLBmap][Export] GLB download ready', { file: fileName });
      this.alertService.success('GLB 匯出成功');
    } catch (err) {
      console.error('[GLBmap][Export] GLB failed', err);
      this.alertService.error('GLB 匯出失敗，請稍後再試');
    } finally {
      restoreMaterials?.();
      this.isExportingGlb = false;
    }
  }

  /** @deprecated 保留給除錯；一般請使用 exportSceneAsGlb */
  public async onExportProject(): Promise<void> {
    await this.exportSceneAsGlb();
  }

  private resolveExportBaseName(): string {
    const raw = this.fieldSettingsState?.projectName || this.glbFileName || 'glb-project';
    return String(raw).replace(/\.glb$/i, '').replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '_').trim() || 'glb-project';
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  private shouldExportNode(node: any): boolean {
    const name = String(node?.name ?? '');

    if (name.includes('signal_heat_ray')) return false;
    if (name.toLowerCase().includes('gizmo')) return false;
    if (name === 'glbmap_ground_picker') return false;
    if (name.startsWith('glbmap_hl_')) return false;

    return true;
  }

  public onExtraGlbPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) {
      return;
    }

    if (!file.name.toLowerCase().endsWith('.glb')) {
      alert('請選擇 .glb 檔案');
      input.value = '';
      return;
    }

    this.pendingExtraModelFile = file;
    this.lastExtraGlbName = file.name;
    this.phase4PendingItemId = 'extra_glb';
    this.placementMode = 'model';
    input.value = '';
  }

  public resetCamera(): void {
    if (!this.camera) {
      return;
    }
    const bounds = this.getSceneBounds();
    this.camera.alpha = Math.PI / 4;
    this.camera.beta = Math.PI / 3;
    this.camera.radius = Math.max(8, bounds.size.length() * 0.9);
    this.camera.target = bounds.center;
  }

  public cancelPlacement(): void {
    this.pendingExtraModelFile = null;
    this.clearPlacementMode();
  }

  /** 物件參數調整選單副標題：顯示場域 store 的 row.id（如 tree_001），非 Babylon mesh 名稱。 */
  public getContextMenuDisplayId(): string {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    if (!owner) {
      return '未選取物件';
    }
    const rowId = owner.metadata?.rowId ?? this.selectedContextRowId;
    if (typeof rowId === 'string' && rowId) {
      return rowId;
    }
    return owner.name ?? '未識別物件';
  }

  public getContextMenuItems(): GlbContextMenuItem[] {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    const kind = this.resolveContextMenuKind(owner);
    if (!kind) {
      return [
        { id: 'enterScaleEdit', label: '進入縮放/編輯（Gizmo）' },
        { id: 'delete', label: '刪除物件' },
        { id: 'duplicate', label: '複製物件' },
        { id: 'properties', label: '物件大小/位置設定' },
      ];
    }
    return this.contextMenuItemsByKind[kind] ?? [];
  }

  public onMenuAction(actionId: string): void {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    if (!owner) {
      this.closeContextMenu();
      return;
    }

    switch (actionId) {
      case 'enterScaleEdit':
        this.enterGizmoMode(owner);
        this.closeContextMenu();
        break;
      case 'properties':
        this.isPropertiesMode = true;
        this.isMenuVisible = true;
        this.initialTransform = {
          position: owner.position.clone(),
          rotation: owner.rotation.clone(),
          scaling: owner.scaling.clone(),
        };
        this.detachMoveDragBehavior();
        this.detachGizmo();
        this.menuPosition.y = Math.max(24, window.innerHeight / 2 - 150);
        return;
      case 'material': {
        const row = this.resolveObstacleRowForOwner(owner);
        if (!row) {
          console.warn('[GLBmap] material settings: row not found');
          break;
        }
        this.openObjectSettings(row);
        this.closeContextMenu();
        break;
      }
      case 'bsParams': {
        const row = this.resolveExistingBsRowForOwner(owner);
        if (!row) {
          console.warn('[GLBmap] bsParams: row not found');
          break;
        }
        this.openExistingBsSettings(row);
        this.closeContextMenu();
        break;
      }
      case 'risParams': {
        const row = this.resolveRisRowForOwner(owner);
        if (!row) {
          console.warn('[GLBmap] risParams: row not found');
          break;
        }
        this.openRisSettings(row);
        this.closeContextMenu();
        break;
      }
      case 'rxPower':
        this.rightPanelType = 'field';
        this.selectedContextRowId = owner.metadata?.rowId ?? null;
        this.pendingSettingsOpenAction = 'ue';
        this.closeContextMenu();
        break;
      case 'zonePathLossModel':
        this.selectedContextRowId = owner.metadata?.rowId ?? null;
        this.openZonePathLoss(owner.metadata?.rowId ?? undefined);
        this.closeContextMenu();
        break;
      case 'duplicate':
        this.duplicateOwner(owner);
        this.closeContextMenu();
        break;
      case 'delete':
        this.alertService.question(`確定要刪除「${owner.metadata?.label ?? owner.name}」嗎？`).subscribe((ok) => {
          if (ok) {
            this.deleteOwner(owner);
          }
        });
        this.closeContextMenu();
        break;
    }
  }

  public onMenuHeaderMouseDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.menuDragState = {
      dx: event.clientX - this.menuPosition.x,
      dy: event.clientY - this.menuPosition.y,
    };
    window.addEventListener('pointermove', this.menuMoveHandler);
    window.addEventListener('pointerup', this.menuUpHandler, { once: true });
  }

  public onMenuHeaderClose(event: MouseEvent): void {
    event.stopPropagation();
    this.closeContextMenu();
  }

  public toNum(value: unknown): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  public getCurrentScale(axis: 'x' | 'y' | 'z'): number {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    return owner?.scaling?.[axis] ?? 1;
  }

  public getCurrentRotationDegrees(axis: 'x' | 'y' | 'z'): number {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    const radians = owner?.rotation?.[axis] ?? 0;
    return Math.round((radians * 180) / Math.PI);
  }

  public updateMeshTransform(kind: string, value: number): void {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    if (!owner) {
      return;
    }

    switch (kind) {
      case 'scale':
        owner.scaling.setAll(Math.max(0.05, value));
        break;
      case 'scaleX':
        owner.scaling.x = Math.max(0.05, value);
        break;
      case 'scaleY':
        owner.scaling.y = Math.max(0.05, value);
        break;
      case 'scaleZ':
        owner.scaling.z = Math.max(0.05, value);
        break;
      case 'height':
        owner.position.y = value;
        break;
      case 'rotationX':
        owner.rotation.x = (value * Math.PI) / 180;
        break;
      case 'rotationY':
        owner.rotation.y = (value * Math.PI) / 180;
        break;
      case 'rotationZ':
        owner.rotation.z = (value * Math.PI) / 180;
        break;
    }

    this.syncFieldRowFromOwner(owner);
  }

  public confirmChanges(): void {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    if (owner) {
      this.syncFieldRowFromOwner(owner);
    }
    this.closeContextMenu();
  }

  public cancelChanges(): void {
    const owner = this.resolveEditableOwner(this.selectedMesh);
    if (owner && this.initialTransform) {
      owner.position.copyFrom(this.initialTransform.position);
      owner.rotation.copyFrom(this.initialTransform.rotation);
      owner.scaling.copyFrom(this.initialTransform.scaling);
      this.syncFieldRowFromOwner(owner);
    }
    this.initialTransform = null;
    this.closeContextMenu();
  }

  public onPlanningModeCommitted(event: PlanningModeCommittedEvent): void {
    this.executionMode = event.toGoalMode;
    this.goalMode = event.toGoalMode;
    if (this.goalMode === 'simulation') {
      this.clearPlacementMode();
    }
  }

  public onFieldPanelSettingsActionConsumed(): void {
    this.pendingSettingsOpenAction = null;
  }

  public openZonePathLoss(rowId?: string): void {
    const zones = this.fieldDomainStore.snapshot.zones ?? [];
    this.zonePathLossDefaultModelId = this.resolveDefaultPathLossModelId();
    const effectiveRowId = rowId ?? this.selectedContextRowId ?? null;
    const selectedRow = effectiveRowId ? zones.find((row) => row.id === effectiveRowId) ?? null : null;
    this.zonePathLossRows = selectedRow ? [selectedRow] : [...zones];
    this.zonePathLossOpen = true;
  }

  public closeZonePathLoss(): void {
    this.zonePathLossOpen = false;
  }

  public onConfirmZonePathLoss(payload: any[]): void {
    (payload || []).forEach((item) => {
      this.fieldDomainStore.updateZone(item.rowId, {
        pathLossModelId: item.pathLossModelId,
      } as any);
    });
    this.closeZonePathLoss();
  }

  public onZonePathLossClick(rowId: string): void {
    this.selectedContextRowId = rowId;
    this.openZonePathLoss(rowId);
  }

  public openExistingBsSettings(row: ExistingBsFieldRow): void {
    this.existingBsSettingsTarget = row;
    this.existingBsSettingsOpen = true;
  }

  public closeExistingBsSettings(): void {
    this.existingBsSettingsOpen = false;
    this.existingBsSettingsTarget = null;
  }

  public onConfirmExistingBsSettings(payload: any): void {
    const beforeRow =
      this.fieldDomainStore.snapshot.existingBs.find((item) => item.id === payload.rowId) ?? null;

    this.fieldDomainStore.updateExistingBs(
      payload.rowId,
      buildExistingBsSettingsPatch(payload, beforeRow)
    );
    this.closeExistingBsSettings();
  }

  public openAntennaSettings(row: ExistingBsFieldRow): void {
    this.antennaSettingsTarget = row;
    this.antennaSettingsOpen = true;
  }

  public closeAntennaSettings(): void {
    this.antennaSettingsOpen = false;
    this.antennaSettingsTarget = null;
  }

  public onConfirmAntennaSettings(payload: any): void {
    const beforeRow =
      this.fieldDomainStore.snapshot.existingBs.find((item) => item.id === payload.rowId) ?? null;
    const installationMap: Record<string, string> = {
      custom: 'Customized',
      ceiling: 'Ceiling',
      wall: 'Hanging',
    };

    this.fieldDomainStore.updateExistingBs(payload.rowId, {
      placementConfig: {
        installation:
          installationMap[payload.installation] ??
          beforeRow?.placementConfig?.installation ??
          'Customized',
        angle: {
          theta: Number(payload.theta),
          phi: Number(payload.phi),
          fixed: beforeRow?.placementConfig?.angle?.fixed ?? false,
        },
      },
      antennaRuntime: {
        ...(beforeRow?.antennaRuntime ?? {
          selectedFrequency: null,
          selectedFrequencyId: null,
          selectedPortId: null,
          selectedPortName: '',
          selectedPortGain: 0,
        }),
        selectedPortGain: Number(payload.gain),
      },
    } as any);
    this.closeAntennaSettings();
  }

  public openRisSettings(row: IntelligentPanelFieldRow): void {
    this.risSettingsTarget = row;
    this.risSettingsOpen = true;
  }

  public closeRisSettings(): void {
    this.risSettingsOpen = false;
    this.risSettingsTarget = null;
  }

  public onConfirmRisSettings(payload: any): void {
    const risID = payload?.risId == null ? null : Number(payload.risId);
    const profileID = payload?.profileId == null ? null : Number(payload.profileId);
    this.fieldDomainStore.updateIntelligentPanel(payload.rowId, {
      risID,
      risId: risID,
      profileID,
      profileId: profileID,
      insHorizontal: Number(payload?.installHorizontalAngle ?? 0),
      installHorizontalAngle: Number(payload?.installHorizontalAngle ?? 0),
      insVertical: Number(payload?.installVerticalAngle ?? 0),
      installVerticalAngle: Number(payload?.installVerticalAngle ?? 0),
    } as any);
    this.closeRisSettings();
  }

  public openObjectSettings(row: ObstacleFieldRow): void {
    this.objectSettingsTarget = row;
    this.objectSettingsOpen = true;
  }

  public closeObjectSettings(): void {
    this.objectSettingsOpen = false;
    this.objectSettingsTarget = null;
  }

  public onConfirmObjectSettings(payload: any): void {
    if (!payload?.rowId) {
      this.closeObjectSettings();
      return;
    }
    this.fieldDomainStore.updateObstacle(payload.rowId, {
      material: payload.material,
      height: payload.height,
      length: payload.length,
      width: payload.width,
      startHeight: payload.startHeight,
    } as any);
    this.closeObjectSettings();
  }

  public onFieldCardSelect(event: FieldCardSelectPayload): void {
    this.selectedContextRowId = event.rowId;
    const owner = this.findSceneOwnerByRowId(event.rowId);
    if (owner) {
      this.selectedMesh = owner;
      this.focusMesh(owner);
    }
  }

  public onSectionCollapsed(sectionId: string): void {
    if (sectionId) {
      this.selectedContextRowId = null;
    }
  }

  public handleOpenAnalysis(tabId: string): void {
    const toolMap: Record<string, LeftToolType> = {
      field: 'coverage',
      bs: 'bsPerf',
      ue: 'uePerf',
      stats: 'charts',
      object: 'existing',
    };
    this.leftToolType = toolMap[tabId] ?? 'coverage';
    if (this.isEditMode()) {
      void this.onStartCompute();
    } else if (this.leftToolType === 'charts') {
      this.buildStatsChartsFromMvp();
    }
  }

  public onObjectCardSelect(payload: any): void {
    this.leftToolType = 'existing';
    const owner = this.findSceneOwnerByObjectCardPayload(payload);
    if (owner) {
      this.selectedMesh = owner;
      this.focusMesh(owner);
    }
  }

  public onSliceHeightChange(nextHeight: number): void {
    this.sliceHeight = Number(nextHeight);
  }

  public onHeatmapModeChange(mode: string): void {
    console.log('[GLBmap] heatmap mode change (preview only)', mode);
  }

  public onViewFiltersChange(filters: unknown): void {
    console.log('[GLBmap] view filters change (preview only)', filters);
  }

  public onCoverageThresholdChange(threshold: unknown): void {
    console.log('[GLBmap] coverage threshold change (preview only)', threshold);
  }

  public onDynamicRangeChange(range: unknown): void {
    console.log('[GLBmap] dynamic range change (preview only)', range);
  }

  public onChartInit(ec: any): void {
    this._echartsInstances.push(ec);
    setTimeout(() => {
      try {
        ec.resize();
      } catch {
        /* ignore */
      }
    }, 0);
  }

  public retryBootstrapLoading(): void {
    this.loadingError = '';
    this.loading = true;
    const file = this.glbTestService.getFile();
    if (!file) {
      this.router.navigate(['/project/new']);
      return;
    }
    this.scene?.dispose();
    this.engine?.dispose();
    this.scene = null;
    this.engine = null;
    this.isGlbLoaded = false;
    setTimeout(() => {
      this.initializeBabylonScene(file);
      this.setupEngineResizeObserver();
    }, 0);
  }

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
    this.computeLoading = true;
    this.computeLoadingError = true;
    this.computeLoadingErrorMessage = message;
  }

  private resolveDefaultPathLossModelId(): number | null {
    const snapshotModelId = Number((this.fieldDomainStore.snapshot as any)?.pathLossModelId);
    if (Number.isFinite(snapshotModelId)) {
      return snapshotModelId;
    }
    const fieldDefault5g = Number((TASK_PAYLOAD_MOCK_DEFAULTS as any)?.field?.defaultPathLossModel?.['5g']);
    if (Number.isFinite(fieldDefault5g)) {
      return fieldDefault5g;
    }
    return SIMULATION_SEED_FALLBACK.pathLossModelId;
  }

  private resolveObstacleRowForOwner(owner: Mesh): ObstacleFieldRow | null {
    const rowId = owner.metadata?.rowId;
    if (!rowId) {
      return null;
    }
    return this.fieldDomainStore.snapshot.obstacles.find((row) => row.id === rowId) ?? null;
  }

  private resolveExistingBsRowForOwner(owner: Mesh): ExistingBsFieldRow | null {
    const rowId = owner.metadata?.rowId;
    const snapshot = this.fieldDomainStore.snapshot;
    if (!rowId) {
      return null;
    }
    return (
      snapshot.existingBs.find((row) => row.id === rowId) ??
      (snapshot.candidateBs as unknown as ExistingBsFieldRow[]).find((row) => row.id === rowId) ??
      null
    );
  }

  private resolveRisRowForOwner(owner: Mesh): IntelligentPanelFieldRow | null {
    const rowId = owner.metadata?.rowId;
    const snapshot = this.fieldDomainStore.snapshot;
    if (!rowId) {
      return null;
    }
    return (
      snapshot.intelligentPanels.find((row) => row.id === rowId) ??
      (snapshot.candidateRis as unknown as IntelligentPanelFieldRow[]).find((row) => row.id === rowId) ??
      null
    );
  }

  private findSceneOwnerByRowId(rowId: string): Mesh | null {
    if (!this.scene) {
      return null;
    }
    for (const mesh of this.scene.meshes) {
      const owner = this.resolveEditableOwner(mesh);
      if (!owner || owner.isDisposed()) {
        continue;
      }
      const ownerRowId = owner.metadata?.rowId ?? mesh.metadata?.rowId;
      if (ownerRowId === rowId) {
        return owner;
      }
    }
    return null;
  }

  /** 收集場域連結的可編輯 owner（去重）。 */
  private collectFieldLinkedOwners(): Mesh[] {
    if (!this.scene) {
      return [];
    }

    const owners: Mesh[] = [];
    const seenOwnerIds = new Set<number>();
    for (const mesh of this.scene.meshes) {
      const owner = this.resolveEditableOwner(mesh);
      if (!owner || owner.isDisposed() || owner.metadata?.glbmapBase) {
        continue;
      }
      if (seenOwnerIds.has(owner.uniqueId)) {
        continue;
      }
      seenOwnerIds.add(owner.uniqueId);
      owners.push(owner);
    }
    return owners;
  }

  private bindFieldStoreToSceneSync(): void {
    this.fieldSceneSyncSub?.unsubscribe();
    this.fieldSceneSyncSub = this.fieldDomainStore.state$.subscribe((state) => {
      if (!this.scene || !this.isEditMode()) {
        return;
      }
      this.syncFieldStoreToScene(state);
    });
  }

  private syncFieldStoreToScene(state: FieldDomainState): void {
    this.isApplyingFieldStoreToScene = true;
    try {
      this.reconcileRemovedSceneObjects(state);
    } finally {
      this.isApplyingFieldStoreToScene = false;
    }
  }

  private getActiveRowIdsFromState(state: FieldDomainState): Set<string> {
    const activeRowIds = new Set<string>();
    state.obstacles.forEach((row) => activeRowIds.add(row.id));
    state.existingBs.forEach((row) => activeRowIds.add(row.id));
    state.intelligentPanels.forEach((row) => activeRowIds.add(row.id));
    state.candidateBs.forEach((row) => activeRowIds.add(row.id));
    state.candidateRis.forEach((row) => activeRowIds.add(row.id));
    state.ueList.forEach((row) => activeRowIds.add(row.id));
    state.zones.forEach((row) => activeRowIds.add(row.id));
    state.observes.forEach((row) => activeRowIds.add(row.id));
    return activeRowIds;
  }

  /** 場域設定表單刪除列時，移除畫面上對應的 3D 物件。 */
  private reconcileRemovedSceneObjects(state: FieldDomainState): void {
    if (!this.scene) {
      return;
    }

    const activeRowIds = this.getActiveRowIdsFromState(state);
    for (const owner of this.collectFieldLinkedOwners()) {
      const rowId = owner.metadata?.rowId;
      if (!rowId || activeRowIds.has(rowId)) {
        continue;
      }
      this.disposeSceneObjectOwner(owner);
    }
  }

  private disposeSceneObjectByRowId(rowId: string): void {
    const owner = this.findSceneOwnerByRowId(rowId);
    if (!owner) {
      return;
    }
    this.disposeSceneObjectOwner(owner);
  }

  private disposeSceneObjectOwner(owner: Mesh): void {
    if (!owner || owner.isDisposed() || owner.metadata?.glbmapBase) {
      return;
    }

    const rowId = owner.metadata?.rowId ?? null;
    const isSelected =
      this.selectedMesh === owner ||
      (rowId != null &&
        (this.selectedContextRowId === rowId || this.pinnedOwnerUniqueId === owner.uniqueId));

    if (isSelected) {
      this.closeContextMenu();
      this.exitGizmoMode();
      this.clearSelectionHighlight();
    } else if (rowId && this.selectedContextRowId === rowId) {
      this.selectedContextRowId = null;
    }

    owner.getChildMeshes(true).forEach((child) => {
      if (!child.isDisposed()) {
        child.dispose(false, true);
      }
    });

    if (!owner.isDisposed()) {
      owner.dispose(false, true);
    }
  }

  private findSceneOwnerByObjectCardPayload(payload: any): Mesh | null {
    const rowId = payload?.rowId ?? payload?.id ?? null;
    if (rowId) {
      return this.findSceneOwnerByRowId(String(rowId));
    }
    return null;
  }

  private getMvpChart(id: string): { title: string; unit: string; data: { label: string; value: number }[] } | null {
    const charts = this.resultService.resultMvp()?.analysis?.charts ?? [];
    const found = charts.find((chart: any) => chart.id === id);
    return found ? { title: found.title, unit: found.unit, data: found.data } : null;
  }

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

  private buildStatsChartsFromMvp(): void {
    const modHist = this.getMvpChart('modulation_hist');
    const modCdf = this.getMvpChart('modulation_cdf');
    const stHist = this.getMvpChart('strength_hist');
    const stCdf = this.getMvpChart('strength_cdf');

    if (!modHist || !modCdf || !stHist || !stCdf) {
      this.chartOptModHist = null;
      this.chartOptModCdf = null;
      this.chartOptStrengthHist = null;
      this.chartOptStrengthCdf = null;
      return;
    }

    this.chartOptModHist = this.buildBarOption(modHist.title, modHist.data.map((d) => d.label), modHist.data.map((d) => d.value));
    this.chartOptModCdf = this.buildLineOption(modCdf.title, modCdf.data.map((d) => d.label), modCdf.data.map((d) => d.value));
    this.chartOptStrengthHist = this.buildBarOption(stHist.title, stHist.data.map((d) => d.label), stHist.data.map((d) => d.value));
    this.chartOptStrengthCdf = this.buildLineOption(stCdf.title, stCdf.data.map((d) => d.label), stCdf.data.map((d) => d.value));
  }

  private setupEngineResizeObserver(): void {
    if (this.resizeObserver || this.windowResizeHandler) {
      this.scheduleEngineResize('rebind');
      return;
    }

    const hostEl = this.babylonHostRef?.nativeElement;
    if (!hostEl) {
      return;
    }

    const win = typeof globalThis !== 'undefined' ? (globalThis as typeof globalThis & { ResizeObserver?: typeof ResizeObserver }) : null;
    if (!win) {
      return;
    }

    if (typeof win.ResizeObserver === 'function') {
      this.resizeObserver = new win.ResizeObserver(() => {
        this.scheduleEngineResize('ResizeObserver');
      });
      this.resizeObserver.observe(hostEl);
    } else {
      this.windowResizeHandler = () => this.scheduleEngineResize('window');
      win.addEventListener('resize', this.windowResizeHandler, { passive: true });
    }

    this.scheduleEngineResize('setup');
  }

  private teardownEngineResizeObserver(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.windowResizeHandler) {
      const win = typeof globalThis !== 'undefined' ? (globalThis as typeof globalThis) : null;
      win?.removeEventListener('resize', this.windowResizeHandler);
      this.windowResizeHandler = null;
    }

    if (this.resizeRafId != null) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
  }

  private scheduleEngineResize(_reason: string): void {
    if (!this.engine) {
      return;
    }
    if (this.resizeRafId != null) {
      return;
    }

    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      const canvas = this.renderCanvasRef?.nativeElement;
      const hostEl = this.babylonHostRef?.nativeElement;
      if (!canvas || !hostEl) {
        return;
      }

      const w = hostEl.clientWidth || canvas.clientWidth;
      const h = hostEl.clientHeight || canvas.clientHeight;
      if (w <= 2 || h <= 2) {
        return;
      }
      if (w === this.lastResizeW && h === this.lastResizeH) {
        return;
      }

      this.lastResizeW = w;
      this.lastResizeH = h;
      try {
        this.engine?.resize();
      } catch {
        /* ignore */
      }

      for (const ec of this._echartsInstances) {
        try {
          ec?.resize?.();
        } catch {
          /* ignore */
        }
      }
    });
  }

  private initializeBabylonScene(file: File): void {
    const canvas = this.renderCanvasRef.nativeElement;
    const host = this.babylonHostRef?.nativeElement;
    canvas.addEventListener('contextmenu', this.contextMenuBlockHandler);
    host?.addEventListener('contextmenu', this.contextMenuBlockHandler);

    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }, true);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.06, 0.08, 0.13, 1);

    this.camera = new ArcRotateCamera('main-camera', Math.PI / 4, Math.PI / 3, 14, Vector3.Zero(), this.scene);
    this.camera.minZ = 0.05;
    this.camera.wheelDeltaPercentage = 0.02;
    this.camera.panningSensibility = 100;
    this.camera.lowerRadiusLimit = 0.6;
    this.camera.upperRadiusLimit = 1000;
    this.camera.attachControl(canvas, true);
    (this.camera as any).panningMouseButton = 2;
    this.camera.useAutoRotationBehavior = false;

    const light = new HemisphericLight('hemi-light', new Vector3(0, 1, 0), this.scene);
    light.intensity = 1.2;

    this.setupPointerRouting();
    this.initializeGizmoManager();
    this.ensureHighlightLayer();
    this.bindFieldStoreToSceneSync();

    this.loadMainGlbFile(file)
      .then(() => {
        this.isGlbLoaded = true;
        this.rebuildGroundPicker();
        this.applyInitialFieldDimensionsAfterGlbLoad();
        this.resetCamera();
        this.syncFieldStoreToScene(this.fieldDomainStore.snapshot);
        this.loading = false;
        this.scheduleEngineResize('glb-loaded');
      })
      .catch((error) => {
        console.error('[GLBmap] Failed to load GLB file:', error);
        this.loading = false;
        this.loadingError = '無法載入 GLB 檔案，請重新檢查檔案';
      });

    this.engine.runRenderLoop(() => {
      this.scene?.render();
    });

    window.addEventListener('keydown', this.altKeyDownHandler);
    window.addEventListener('keyup', this.altKeyUpHandler);
  }

  private async loadMainGlbFile(file: File): Promise<void> {
    const result = await this.importGlbMeshes(file, 'base');
    this.baseModelRoot = new TransformNode('glbmap_base_model_root', this.scene!);
    const movableFurnitureMeshes: { mesh: AbstractMesh; classifiedName: string }[] = [];
    result.meshes.forEach((mesh) => {
      if (mesh !== this.baseModelRoot) {
        mesh.parent = this.baseModelRoot;
        this.makeMeshMaterialDoubleSided(mesh);

        const importedName = String(mesh.name ?? '').trim();
        const classifiedName = importedName.startsWith('base_')
          ? importedName.slice('base_'.length)
          : importedName;

        if (classifiedName && isMovableMesh(classifiedName)) {
          mesh.isPickable = true;
          mesh.metadata = {
            ...(mesh.metadata ?? {}),
            glbmapBase: true,
            movable: true,
          };
          movableFurnitureMeshes.push({ mesh, classifiedName });
        } else if (classifiedName && isStructuralMesh(classifiedName)) {
          // 結構件需可被 raycast 命中，放置時才能取得正確地板/牆面高度
          mesh.isPickable = true;
          mesh.metadata = {
            ...(mesh.metadata ?? {}),
            glbmapBase: true,
            movable: false,
          };
        } else {
          mesh.isPickable = true;
          mesh.metadata = {
            ...(mesh.metadata ?? {}),
            glbmapBase: true,
          };
        }
      }
    });
    this.baseModelRoot.scaling.x = -1;
    this.baseModelRoot.computeWorldMatrix(true);
    movableFurnitureMeshes.forEach(({ mesh, classifiedName }) => {
      this.registerBaseFurnitureObstacle(mesh, classifiedName);
    });
  }

  private registerBaseFurnitureObstacle(mesh: AbstractMesh, classifiedName: string): void {
    if (!this.scene || mesh.isDisposed()) {
      return;
    }

    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo(false, false);
    const box = mesh.getBoundingInfo().boundingBox;
    const size = box.maximumWorld.subtract(box.minimumWorld);
    const ownerPosition = new Vector3(
      box.minimumWorld.x + size.x * 0.5,
      box.minimumWorld.y,
      box.minimumWorld.z + size.z * 0.5
    );
    const objectName = this.resolveBaseFurnitureObjectName(classifiedName);
    const owner = this.createEditableOwner(
      'obstacle',
      this.resolveBaseFurnitureLabel(classifiedName),
      ownerPosition,
      size
    );

    mesh.setParent(owner, true);
    mesh.isPickable = true;
    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      glbmapBase: false,
      movable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: 'obstacle',
    };

    this.alignPlacedOwnerBottom(owner, ownerPosition.y);
    const bounds = this.getOwnerWorldBounds(owner);
    const row = this.fieldDomainStore.addObstacle({
      x: owner.position.x,
      y: owner.position.z,
      startHeight: bounds.minimum.y,
      height: bounds.size.y,
      length: bounds.size.x,
      width: bounds.size.z,
      angle: owner.rotation.y,
      material: this.getDefaultObstacleMaterial('primitive'),
      position: { x: owner.position.x, y: bounds.minimum.y, z: owner.position.z },
      shape: objectName,
      objectName,
      meshId: mesh.uniqueId,
      ownerMeshId: owner.uniqueId,
    });

    owner.metadata = {
      ...(owner.metadata ?? {}),
      rowId: row.id,
      label: this.resolveBaseFurnitureLabel(classifiedName),
      fieldCategory: 'obstacle',
      glbmapKind: 'obstacle',
      sourceName: classifiedName,
      sourceType: 'baseFurniture',
    };
  }

  private resolveBaseFurnitureObjectName(classifiedName: string): string {
    if (classifiedName.startsWith('chair_')) {
      return 'chair';
    }
    if (classifiedName.startsWith('table_')) {
      return 'table';
    }
    if (classifiedName.startsWith('refrigerator')) {
      return 'refrigerator';
    }
    if (classifiedName.startsWith('washer_dryer')) {
      return 'washer_dryer';
    }
    if (classifiedName.startsWith('storage_cabinet_')) {
      return 'storage_cabinet';
    }
    return 'furniture';
  }

  private resolveBaseFurnitureLabel(classifiedName: string): string {
    const objectName = this.resolveBaseFurnitureObjectName(classifiedName);
    switch (objectName) {
      case 'chair':
        return '椅子';
      case 'table':
        return '桌子';
      case 'refrigerator':
        return '冰箱';
      case 'washer_dryer':
        return '洗烘衣機';
      case 'storage_cabinet':
        return '收納櫃';
      default:
        return classifiedName || '家具';
    }
  }

  private async importExtraModelFile(file: File, position: Vector3): Promise<void> {
    const result = await this.importGlbMeshes(file, `extra_${Date.now()}`);
    const owner = this.createEditableOwner('model', file.name, position, this.scalePlacementVector(new Vector3(1, 1, 1)));
    owner.metadata = {
      ...owner.metadata,
      fileName: file.name,
    };

    result.meshes.forEach((mesh) => {
      if (mesh instanceof Mesh && mesh.name !== owner.name) {
        mesh.parent = owner;
        this.markChildEditable(mesh, owner, 'model');
      }
    });

    this.applyComponentPlacementScaleToOwner(owner);
    this.alignPlacedOwnerBottom(owner, position.y);
    this.lastExtraGlbName = file.name;
    this.focusMesh(owner);
  }

  private async importGlbMeshes(file: File, rootName: string): Promise<{ meshes: AbstractMesh[] }> {
    if (!this.scene) {
      throw new Error('Scene has not been initialized');
    }

    const url = URL.createObjectURL(file);
    this.objectUrlPool.push(url);
    try {
      const result = await SceneLoader.ImportMeshAsync('', url, '', this.scene, undefined, '.glb');
      result.meshes.forEach((mesh) => {
        mesh.name = `${rootName}_${mesh.name || mesh.id}`;
      });
      return { meshes: result.meshes };
    } finally {
      URL.revokeObjectURL(url);
      this.objectUrlPool = this.objectUrlPool.filter((item) => item !== url);
    }
  }

  private setupPointerRouting(): void {
    if (!this.scene) {
      return;
    }

    this.scene.onPointerObservable.add((pointerInfo) => {
      const event = pointerInfo.event as PointerEvent;
      if (!this.isEditMode()) {
        return;
      }

      if (pointerInfo.type !== PointerEventTypes.POINTERDOWN) {
        return;
      }

      if (event.button === 2) {
        event.preventDefault();
        event.stopPropagation();
        const picked = pointerInfo.pickInfo?.pickedMesh ?? null;
        const owner = this.resolveEditableOwner(picked);
        if (owner) {
          this.openContextMenu(owner, event.clientX, event.clientY);
        }
        return;
      }

      if (event.button !== 0) {
        return;
      }

      // 與 EditScene 一致：左鍵點場景（含空白）關閉右鍵選單；屬性編輯中需按確定/取消
      if (this.isMenuVisible && !this.isPropertiesMode) {
        this.closeContextMenu();
      }

      if (this.placementMode !== 'none') {
        const position = this.getPointerPlacementPosition();
        event.preventDefault();
        event.stopPropagation();
        this.placePendingItem(position).catch((error) => {
          console.error('[GLBmap] place item failed:', error);
          alert('物件放置失敗，請稍後再試');
          this.clearPlacementMode();
        });
        return;
      }

      if (this.handleGizmoToggleLeftClick(pointerInfo, event)) {
        return;
      }

      const owner = this.pickEditableOwnerAtPointer();
      if (owner) {
        this.selectedContextRowId = owner.metadata?.rowId ?? null;
        event.preventDefault();
        event.stopPropagation();
        this.selectOwnerForTransform(owner);
        return;
      }

      if (this.placementMode === 'none') {
        this.clearSelectionHighlight();
      }
    });
  }

  /** Gizmo 模式中：再次左鍵點同一物件退出；點其他可編輯物件則切換目標。 */
  private handleGizmoToggleLeftClick(pointerInfo: any, event: PointerEvent): boolean {
    if (!this.gizmoManager?.attachedMesh) {
      return false;
    }

    const pickedMesh = (pointerInfo.pickInfo?.pickedMesh ?? null) as AbstractMesh | null;
    if (this.isGizmoHandleMesh(pickedMesh)) {
      return true;
    }

    event.preventDefault();
    event.stopPropagation();

    const attached = this.gizmoAttachedOwner ?? (this.gizmoManager.attachedMesh as Mesh);
    const owner = this.pickEditableOwnerAtPointer();

    if (owner && attached && owner.uniqueId === attached.uniqueId) {
      this.exitGizmoMode();
      return true;
    }

    if (owner && attached && owner.uniqueId !== attached.uniqueId) {
      this.enterGizmoMode(owner);
      this.selectedContextRowId = owner.metadata?.rowId ?? null;
      return true;
    }

    this.exitGizmoMode();
    return true;
  }

  private resolveGizmoOwnerMesh(node: Mesh | AbstractMesh | null | undefined): Mesh | null {
    if (!node || node.isDisposed()) {
      return null;
    }
    if (node instanceof Mesh && node.metadata?.glbmapEditable) {
      return node;
    }
    return this.resolveEditableOwner(node);
  }

  private isGizmoHandleMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh || !this.gizmoManager) {
      return false;
    }
    return mesh.getScene() === this.gizmoManager.utilityLayer.utilityLayerScene;
  }

  private initializeGizmoManager(): void {
    if (!this.scene) {
      return;
    }

    this.gizmoManager = new GizmoManager(this.scene);
    (this.gizmoManager as any).usePointerToAttachGizmos = false;
    this.gizmoManager.positionGizmoEnabled = false;
    this.gizmoManager.rotationGizmoEnabled = false;
    this.gizmoManager.scaleGizmoEnabled = false;
    this.gizmoManager.clearGizmoOnEmptyPointerEvent = false;
  }

  private async placePendingItem(position: Vector3): Promise<void> {
    const shapeId = this.phase4PendingItemId;
    const placementPosition = this.resolvePlacementPosition(position);

    if (this.placementMode === 'model' && this.pendingExtraModelFile) {
      const file = this.pendingExtraModelFile;
      this.pendingExtraModelFile = null;
      await this.importExtraModelFile(file, placementPosition);
      this.clearPlacementMode();
      return;
    }

    if (shapeId === 'box' || shapeId === 'cylinder') {
      this.placePrimitive(shapeId, placementPosition);
    } else if (shapeId === 'tree') {
      await this.placeLandscape(placementPosition);
    } else if (shapeId === 'phone') {
      await this.placeTerminal(placementPosition);
    } else if (shapeId === 'observe_rect') {
      this.placeObserveZone(placementPosition);
    } else if (shapeId === 'zone_rect') {
      this.placeZone(placementPosition);
    } else if (
      this.placementMode === 'ris' ||
      shapeId === 'ris_panel' ||
      shapeId === 'ris_placeable'
    ) {
      this.placeRis(placementPosition);
    } else if (shapeId === 'antenna_placeable') {
      this.placeCandidateAntenna(placementPosition);
    } else if (shapeId === 'ris_placeable') {
      this.placeCandidateRis(placementPosition);
    } else {
      await this.placeAntenna(placementPosition);
    }

    this.clearPlacementMode();
  }

  private placePrimitive(type: 'box' | 'cylinder', position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const sizeVec = this.scalePlacementVector(new Vector3(2.4, 2.4, 2.4));
    const size = sizeVec.x;
    const owner = this.createEditableOwner('obstacle', type === 'box' ? '立方體' : '圓柱體', position, sizeVec);
    const mesh = type === 'box'
      ? MeshBuilder.CreateBox(`box_${Date.now()}`, { size }, this.scene)
      : MeshBuilder.CreateCylinder(`cylinder_${Date.now()}`, { height: sizeVec.y, diameter: size }, this.scene);

    mesh.parent = owner;
    mesh.position.y = sizeVec.y * 0.5;
    mesh.material = this.createStandardMaterial(`mat_${Date.now()}`, new Color3(1, 1, 1));
    this.markChildEditable(mesh, owner, 'obstacle');
    this.alignPlacedOwnerBottom(owner, position.y);
    const bounds = this.getOwnerWorldBounds(owner);
    const startHeight = bounds.minimum.y;
    const row = this.fieldDomainStore.addObstacle({
      x: owner.position.x,
      y: owner.position.z,
      startHeight,
      height: sizeVec.y,
      length: sizeVec.x,
      width: sizeVec.z,
      angle: 0,
      material: this.getDefaultObstacleMaterial('primitive'),
      position: { x: owner.position.x, y: startHeight, z: owner.position.z },
      shape: type,
      meshId: mesh.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  private async placeAntenna(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.antenna, position);
    const row = this.fieldDomainStore.addExistingBs({
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
      txPower: 24,
      txPowerUnit: 'dBm',
      centerFrequency: 4850,
      subcarrierSpacing: 15,
      bandwidth: 100,
      antennaName: 'antenna',
      meshId: owner.getChildMeshes(false)[0]?.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  private placeRis(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const risSize = this.scalePlacementVector(
      new Vector3(this.RIS_PANEL_WIDTH_M, this.RIS_PANEL_HEIGHT_M, this.RIS_PANEL_DEPTH_M)
    );
    const owner = this.createEditableOwner('antenna', '智慧反射面板', position, risSize);
    owner.metadata.fieldCategory = 'intelligentPanel';
    owner.metadata.glbmapKind = 'antenna';

    const panel = this.buildRisPanelMesh(`ris_panel_${Date.now()}`, owner, risSize);
    this.markChildEditable(panel, owner, 'antenna');
    panel.metadata = {
      ...(panel.metadata ?? {}),
      type: 'ris',
      risComponent: 'main_panel',
    };

    this.alignPlacedOwnerBottom(owner, position.y);

    const bounds = this.getOwnerWorldBounds(owner);
    const row = this.fieldDomainStore.addIntelligentPanel({
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
      position: { x: owner.position.x, y: owner.position.y, z: owner.position.z },
      objectName: 'ris_panel',
      installHorizontalAngle: 0,
      installVerticalAngle: 0,
      meshId: panel.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  /** 與 EditScene 相同風格：綠色 PBR 板 + 格線，預設寬 30cm。 */
  private buildRisPanelMesh(
    name: string,
    owner: Mesh,
    panelSize: Vector3 = new Vector3(this.RIS_PANEL_WIDTH_M, this.RIS_PANEL_HEIGHT_M, this.RIS_PANEL_DEPTH_M)
  ): Mesh {
    if (!this.scene) {
      throw new Error('Scene has not been initialized');
    }

    const panelW = panelSize.x;
    const panelH = panelSize.y;
    const panelD = panelSize.z;
    const halfW = panelW * 0.5;
    const halfH = panelH * 0.5;
    const faceZ = panelD * 0.5 + 0.002;

    const panel = MeshBuilder.CreateBox(`${name}_panel`, { width: panelW, height: panelH, depth: panelD }, this.scene);
    panel.parent = owner;
    panel.position.y = halfH;

    const pbr = new PBRMaterial(`${name}_pbr`, this.scene);
    pbr.albedoColor = new Color3(1.0, 1.0, 0.0);
    pbr.alpha = 0.5;
    pbr.transparencyMode = 2;
    pbr.metallic = 0.1;
    pbr.roughness = 0.3;
    pbr.directIntensity = 1.2;
    pbr.environmentIntensity = 0.8;
    pbr.emissiveColor = new Color3(0.0, 1.0, 0.0);
    pbr.emissiveIntensity = 0.15;
    panel.material = pbr;
    panel.isPickable = true;

    const gridColor = new Color3(0.0, 1.0, 0.0);
    const gridCellSize = 0.05;
    const lineRadius = 0.0015;

    for (let x = -halfW; x <= halfW + 1e-6; x += gridCellSize) {
      const vLine = MeshBuilder.CreateTube(
        `${name}_vline_${Math.round(x * 1000)}`,
        {
          path: [new Vector3(x, -halfH, faceZ), new Vector3(x, halfH, faceZ)],
          radius: lineRadius,
          updatable: false,
        },
        this.scene
      );
      vLine.parent = panel;
      vLine.isPickable = false;
      const lineMat = new StandardMaterial(`${name}_vline_mat_${Math.round(x * 1000)}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.65;
      lineMat.backFaceCulling = false;
      vLine.material = lineMat;
    }

    for (let y = -halfH; y <= halfH + 1e-6; y += gridCellSize) {
      const hLine = MeshBuilder.CreateTube(
        `${name}_hline_${Math.round(y * 1000)}`,
        {
          path: [new Vector3(-halfW, y, faceZ), new Vector3(halfW, y, faceZ)],
          radius: lineRadius,
          updatable: false,
        },
        this.scene
      );
      hLine.parent = panel;
      hLine.isPickable = false;
      const lineMat = new StandardMaterial(`${name}_hline_mat_${Math.round(y * 1000)}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.65;
      lineMat.backFaceCulling = false;
      hLine.material = lineMat;
    }

    const frameMat = new StandardMaterial(`${name}_frame_mat`, this.scene);
    frameMat.emissiveColor = new Color3(0.3, 0.3, 0.35);
    frameMat.specularColor = new Color3(0.6, 0.6, 0.6);

    const frameTop = MeshBuilder.CreateBox(
      `${name}_frame_top`,
      { width: panelW + 0.02, height: 0.01, depth: panelD + 0.01 },
      this.scene
    );
    frameTop.parent = panel;
    frameTop.position.y = halfH + 0.005;
    frameTop.isPickable = false;
    frameTop.material = frameMat;

    const frameBottom = MeshBuilder.CreateBox(
      `${name}_frame_bottom`,
      { width: panelW + 0.02, height: 0.01, depth: panelD + 0.01 },
      this.scene
    );
    frameBottom.parent = panel;
    frameBottom.position.y = -halfH - 0.005;
    frameBottom.isPickable = false;
    frameBottom.material = frameMat.clone(`${name}_frame_mat_bottom`);

    return panel;
  }

  private placeCandidateAntenna(position: Vector3): void {
    const owner = this.createMarker('antenna', '可放置基站位置', position, new Color3(0.35, 0.55, 1));
    const row = this.fieldDomainStore.addCandidateBs({
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
      objectName: 'antenna_placeable',
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    owner.metadata.fieldCategory = 'candidateBs';
  }

  private placeCandidateRis(position: Vector3): void {
    const owner = this.createMarker('antenna', '可放置RIS位置', position, new Color3(0.55, 0.95, 1));
    const row = this.fieldDomainStore.addCandidateRis({
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
      objectName: 'ris_placeable',
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    owner.metadata.fieldCategory = 'candidateRis';
  }

  private async placeTerminal(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.terminal, position);
    const row = this.fieldDomainStore.addUe({
      x: owner.position.x,
      y: owner.position.y,
      z: owner.position.z,
      type: 'phone',
      objectName: 'phone',
      meshId: owner.getChildMeshes(false)[0]?.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  private placeObserveZone(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const zoneSize = this.scalePlacementVector(new Vector3(3, 0.9, 3));
    const owner = this.createEditableOwner('observe', '觀測區', position, zoneSize);
    const box = this.createRegionBoxMesh(
      `observe_zone_${Date.now()}`,
      owner,
      zoneSize,
      'observe'
    );
    this.alignPlacedOwnerBottom(owner, position.y);
    const bounds = this.getOwnerWorldBounds(owner);
    const row = this.fieldDomainStore.addObserve({
      x: owner.position.x,
      y: owner.position.z,
      z: bounds.minimum.y,
      objectName: 'observe',
      meshId: box.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  private placeZone(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const zoneSize = this.scalePlacementVector(new Vector3(2.4, 0.72, 2.4));
    const owner = this.createEditableOwner('zone', '自訂分區', position, zoneSize);
    const box = this.createRegionBoxMesh(
      `zone_${Date.now()}`,
      owner,
      zoneSize,
      'zone'
    );
    this.alignPlacedOwnerBottom(owner, position.y);
    const row = this.fieldDomainStore.addZone({
      x: owner.position.x,
      y: owner.position.z,
      length: zoneSize.x,
      width: zoneSize.z,
      angle: 0,
      objectName: 'zone',
      meshId: box.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    this.focusMesh(owner);
  }

  private async placeLandscape(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.tree, position);
    const bounds = this.getOwnerWorldBounds(owner);
    const startHeight = bounds.minimum.y;
    const row = this.fieldDomainStore.addObstacle({
      x: owner.position.x,
      y: owner.position.z,
      startHeight,
      height: bounds.size.y,
      length: bounds.size.x,
      width: bounds.size.z,
      angle: 0,
      material: this.getDefaultObstacleMaterial('landscape'),
      position: { x: owner.position.x, y: startHeight, z: owner.position.z },
      shape: 'tree',
      meshId: owner.getChildMeshes(false)[0]?.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
    owner.metadata.rowId = row.id;
    owner.metadata.fieldCategory = 'obstacle';
    this.focusMesh(owner);
  }

  private createMarker(kind: EditableKind, label: string, position: Vector3, color: Color3): Mesh {
    const owner = this.createEditableOwner(
      kind,
      label,
      position,
      this.scalePlacementVector(new Vector3(0.8, 1.3, 0.8))
    );
    const headRadius = this.scalePlacementLength(0.18, 'x');
    const stemHeight = this.scalePlacementLength(0.9, 'y');
    const stemRadius = this.scalePlacementLength(0.035, 'x');
    const baseRadius = this.scalePlacementLength(0.36, 'x');
    const material = this.createStandardMaterial(`markerMat_${Date.now()}`, color, 0.95);
    material.emissiveColor = color.scale(0.15);

    const head = MeshBuilder.CreateSphere(`marker_head_${Date.now()}`, { diameter: headRadius * 2, segments: 48 }, this.scene!);
    head.parent = owner;
    head.position.y = stemHeight + headRadius * 0.55;
    head.material = material;
    this.markChildEditable(head, owner, kind);

    const stem = MeshBuilder.CreateCylinder(`marker_stem_${Date.now()}`, { height: stemHeight, diameter: stemRadius * 2, tessellation: 24 }, this.scene!);
    stem.parent = owner;
    stem.position.y = stemHeight * 0.5;
    stem.material = material;
    this.markChildEditable(stem, owner, kind);

    const base = MeshBuilder.CreateDisc(`marker_base_${Date.now()}`, { radius: baseRadius, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, this.scene!);
    base.parent = owner;
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.01;
    base.material = this.createStandardMaterial(`markerBaseMat_${Date.now()}`, color.scale(0.35), 0.85);
    this.markChildEditable(base, owner, kind);

    this.alignPlacedOwnerBottom(owner, position.y);
    this.focusMesh(owner);
    return owner;
  }

  private resolvePlacementPosition(position: Vector3): Vector3 {
    const resolved = position.clone();
    resolved.y = this.resolvePlacementSurfaceY(position.y);
    return resolved;
  }

  private resolvePlacementSurfaceY(fallbackY: number): number {
    if (!this.scene) {
      return fallbackY;
    }

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      return this.isSurfacePickTarget(mesh);
    });

    if (!pick?.hit || !pick.pickedPoint) {
      return fallbackY;
    }

    return this.resolvePlacementSurfaceYFromPick(pick, fallbackY);
  }

  private resolvePlacementSurfaceYFromPick(
    pick: { pickedMesh?: AbstractMesh | null; pickedPoint?: Vector3 | null; getNormal?: (useWorldCoordinates?: boolean) => Vector3 | null } | null | undefined,
    fallbackY: number
  ): number {
    if (!pick?.pickedPoint) {
      return fallbackY;
    }

    const pickedMesh = pick.pickedMesh ?? null;
    if (pickedMesh === this.groundPicker) {
      return this.groundPicker?.position.y ?? fallbackY;
    }

    const editableOwner = pickedMesh ? this.resolveEditableOwner(pickedMesh) : null;
    if (editableOwner) {
      return this.getOwnerWorldBounds(editableOwner).maximum.y;
    }

    if (pickedMesh) {
      pickedMesh.computeWorldMatrix(true);
      pickedMesh.refreshBoundingInfo(false, false);
      const bounds = pickedMesh.getBoundingInfo()?.boundingBox ?? null;
      if (bounds) {
        const normal = pick.getNormal?.(true);
        const isUpwardSurface = !!normal && normal.y > 0.35;
        const pickedNameRaw = String(pickedMesh.name ?? '').trim().toLowerCase();
        const pickedName = pickedNameRaw.startsWith('base_')
          ? pickedNameRaw.slice('base_'.length)
          : pickedNameRaw;

        // 牆面/門窗：維持點擊高度，不跳到 mesh 最高點（智慧反射面板貼牆用）
        if (isVerticalStructuralMesh(pickedName)) {
          return pick.pickedPoint.y;
        }

        if (
          isUpwardSurface ||
          pickedMesh.metadata?.movable === true ||
          isMovableMesh(pickedName) ||
          pickedName.startsWith('floor_')
        ) {
          return bounds.maximumWorld.y;
        }

        return pick.pickedPoint.y;
      }
    }

    return pick.pickedPoint.y;
  }

  private async createOwnerFromModelAsset(config: ModelAssetConfig, position: Vector3): Promise<Mesh> {
    if (!this.scene) {
      throw new Error('Scene has not been initialized');
    }

    const owner = this.createEditableOwner(config.kind, config.label, Vector3.Zero(), Vector3.One());
    owner.metadata.fieldCategory = config.fieldCategory ?? config.kind;
    if (config.rotation) {
      owner.rotation.copyFrom(config.rotation);
    }

    const result = await SceneLoader.ImportMeshAsync(
      '',
      config.rootUrl ?? 'assets/models/',
      config.fileName,
      this.scene
    );

    const childMeshes = result.meshes.filter((mesh): mesh is AbstractMesh => !!mesh && mesh !== owner);
    childMeshes.forEach((mesh) => {
      mesh.parent = owner;
      mesh.setEnabled(true);
      mesh.isPickable = true;
      this.makeMeshMaterialDoubleSided(mesh);
      this.markChildEditable(mesh, owner, config.kind);
    });

    this.scaleOwnerToTargetHeight(owner, config.targetHeightM);
    this.applyComponentPlacementScaleToOwner(owner);
    owner.position.copyFrom(position);
    this.alignPlacedOwnerBottom(owner, position.y);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
    return owner;
  }

  private scaleOwnerToTargetHeight(owner: Mesh, targetHeightM: number): void {
    const bounds = this.getOwnerWorldBounds(owner);
    const currentHeight = Math.max(0.001, bounds.size.y);
    const scale = targetHeightM / currentHeight;
    owner.scaling.set(scale, scale, scale);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  private alignOwnerBottomToLocalY(owner: Mesh, targetLocalY: number): void {
    const bounds = this.getOwnerWorldBounds(owner);
    owner.position.y += targetLocalY - bounds.minimum.y;
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  private alignOwnerBottomToWorldY(owner: Mesh, targetWorldY: number): void {
    const bounds = this.getOwnerWorldBounds(owner);
    owner.position.y += targetWorldY - bounds.minimum.y;
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  private alignPlacedOwnerBottom(owner: Mesh, surfaceY: number): void {
    owner.getChildMeshes(true).forEach((mesh) => {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
    });
    owner.computeWorldMatrix(true);
    owner.refreshBoundingInfo(false, false);
    this.alignOwnerBottomToWorldY(owner, surfaceY);
  }

  private getOwnerWorldBounds(owner: AbstractMesh | TransformNode): { minimum: Vector3; maximum: Vector3; size: Vector3; center: Vector3 } {
    const meshes = owner.getChildMeshes?.(true).filter((mesh) => mesh.isEnabled() && mesh.getTotalVertices() > 0) ?? [];
    if (!meshes.length && owner instanceof AbstractMesh) {
      owner.computeWorldMatrix(true);
      owner.refreshBoundingInfo(false, false);
      const box = owner.getBoundingInfo().boundingBox;
      const size = box.maximumWorld.subtract(box.minimumWorld);
      return {
        minimum: box.minimumWorld.clone(),
        maximum: box.maximumWorld.clone(),
        size,
        center: box.minimumWorld.add(box.maximumWorld).scale(0.5),
      };
    }

    const min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    const max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);
    meshes.forEach((mesh) => {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    });

    const size = max.subtract(min);
    return {
      minimum: min,
      maximum: max,
      size,
      center: min.add(max).scale(0.5),
    };
  }

  private createEditableOwner(kind: EditableKind, label: string, position: Vector3, size: Vector3): Mesh {
    const owner = MeshBuilder.CreateBox(`glbmap_owner_${this.placementCounter++}_${kind}`, {
      width: Math.max(size.x, 0.2),
      height: Math.max(size.y, 0.2),
      depth: Math.max(size.z, 0.2),
    }, this.scene!);
    owner.position.copyFrom(position);
    owner.visibility = 0;
    owner.isPickable = false;
    owner.metadata = {
      glbmapEditable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: kind,
      label,
      fieldCategory: kind,
      rowId: null,
    };
    return owner;
  }

  private markChildEditable(mesh: AbstractMesh, owner: Mesh, kind: EditableKind): void {
    mesh.isPickable = true;
    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      glbmapEditable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: kind,
    };
  }

  private makeMeshMaterialDoubleSided(mesh: AbstractMesh): void {
    const material: any = mesh.material;
    if (!material) {
      return;
    }
    if (Array.isArray(material)) {
      material.forEach((item) => {
        if (item && typeof item.backFaceCulling === 'boolean') {
          item.backFaceCulling = false;
        }
      });
      return;
    }
    if (material.subMaterials && Array.isArray(material.subMaterials)) {
      material.subMaterials.forEach((item: any) => {
        if (item && typeof item.backFaceCulling === 'boolean') {
          item.backFaceCulling = false;
        }
      });
    }
    if (typeof material.backFaceCulling === 'boolean') {
      material.backFaceCulling = false;
    }
  }

  private getDefaultObstacleMaterial(kind: 'primitive' | 'landscape'): string {
    return kind === 'landscape' ? 'Wood' : '304牆壁_殼';
  }

  private createRegionBoxMesh(
    name: string,
    owner: Mesh,
    size: Vector3,
    regionType: 'observe' | 'zone'
  ): Mesh {
    const box = MeshBuilder.CreateBox(name, {
      width: Math.max(size.x, 0.2),
      height: Math.max(size.y, 0.2),
      depth: Math.max(size.z, 0.2),
    }, this.scene!);
    box.parent = owner;
    box.position.y = size.y * 0.5;

    const material = new StandardMaterial(`${name}_mat`, this.scene!);
    if (regionType === 'observe') {
      material.diffuseColor = new Color3(1, 0.6, 0.2);
      material.alpha = 0.25;
    } else {
      material.diffuseColor = new Color3(1, 1, 1);
      material.alpha = 0.3;
    }
    material.backFaceCulling = false;

    box.material = material;
    box.renderingGroupId = 3;
    box.onBeforeRenderObservable.add(() => {
      (this.engine as any)?.setDepthFunctionToAlways?.();
    });
    box.onAfterRenderObservable.add(() => {
      (this.engine as any)?.setDepthFunctionToLessOrEqual?.();
    });
    box.metadata = {
      ...(box.metadata ?? {}),
      regionKind: regionType === 'observe' ? 'observeZone' : 'customZone',
      blocksSignal: false,
    };
    this.markChildEditable(box, owner, regionType);
    return box;
  }

  private createStandardMaterial(name: string, color: Color3, alpha = 1): StandardMaterial {
    const material = new StandardMaterial(name, this.scene!);
    material.diffuseColor = color;
    material.alpha = alpha;
    material.specularColor = new Color3(0.5, 0.5, 0.5);
    material.ambientColor = color.scale(0.4);
    if (alpha < 1) {
      material.backFaceCulling = false;
    }
    return material;
  }

  private getPointerPlacementPosition(): Vector3 {
    if (!this.scene || !this.camera) {
      return Vector3.Zero();
    }

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      return this.isSurfacePickTarget(mesh);
    });

    if (pick?.hit && pick.pickedPoint) {
      const resolved = pick.pickedPoint.clone();
      resolved.y = this.resolvePlacementSurfaceYFromPick(pick, resolved.y);
      return resolved;
    }

    const planeY = this.getSceneGroundY();
    const planePoint = this.pickPointOnHorizontalPlane(planeY);
    if (planePoint) {
      return planePoint;
    }

    return this.camera.target.clone();
  }

  private pickEditableOwnerAtPointer(): Mesh | null {
    if (!this.scene || !this.scene.activeCamera) {
      return null;
    }

    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      null,
      this.scene.activeCamera
    );
    const hits = (this.scene.multiPickWithRay(ray, (mesh) => !!this.resolveEditableOwner(mesh)) ?? [])
      .slice()
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

    for (const hit of hits) {
      const owner = this.resolveEditableOwner(hit.pickedMesh);
      if (owner) {
        return owner;
      }
    }

    return null;
  }

  private isSurfacePickTarget(mesh: AbstractMesh): boolean {
    if (!mesh.isVisible || !mesh.isPickable) {
      return false;
    }
    if (mesh === this.groundPicker) {
      return true;
    }
    if (this.resolveEditableOwner(mesh)) {
      return true;
    }
    if (mesh.metadata?.glbmapBase) {
      return true;
    }
    if (this.baseModelRoot && mesh.parent === this.baseModelRoot) {
      return true;
    }
    let parent = mesh.parent;
    while (parent) {
      if (parent === this.baseModelRoot) {
        return true;
      }
      parent = parent.parent;
    }
    return false;
  }

  private getSceneGroundY(): number {
    return this.getPlacementFallbackSurfaceY();
  }

  private getPlacementFallbackSurfaceY(): number {
    if (!this.scene) {
      return 0;
    }

    return this.resolveGroundPickerSurfaceY(this.getBaseModelBounds().minimum.y);
  }

  private pickPointOnHorizontalPlane(planeY: number): Vector3 | null {
    if (!this.scene || !this.camera) {
      return null;
    }

    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      null,
      this.camera
    );
    const dy = ray.direction.y;
    if (Math.abs(dy) < 1e-6) {
      return null;
    }

    const t = (planeY - ray.origin.y) / dy;
    if (t < 0) {
      return null;
    }

    return ray.origin.add(ray.direction.scale(t));
  }

  private selectOwnerForTransform(owner: Mesh): void {
    if (this.isPropertiesMode || this.placementMode !== 'none') {
      return;
    }

    this.closeContextMenu();
    this.exitGizmoMode();
    this.setPinnedOwner(owner);
    this.attachMovePointerDragBehavior(owner, this.altHeld);
  }

  private setPinnedOwner(owner: Mesh | null): void {
    this.selectedMesh = owner;
    this.pinnedOwnerUniqueId = owner?.uniqueId ?? null;
    this.updateHighlight();
  }

  private clearSelectionHighlight(): void {
    this.detachGizmo();
    this.gizmoAttachedOwner = null;
    this.setPinnedOwner(null);
    this.selectedContextRowId = null;
    this.detachMoveDragBehavior();
    this.activeTransformHint = '';
  }

  private ensureHighlightLayer(): void {
    if (!this.scene || this.highlightLayer) {
      return;
    }

    this.highlightLayer = new HighlightLayer('glbmap_hl_main', this.scene);
    this.highlightLayer.outerGlow = true;
    this.highlightLayer.innerGlow = true;
    this.highlightLayer.blurHorizontalSize = 1.2;
    this.highlightLayer.blurVerticalSize = 1.2;
  }

  private isHighlightDisabledMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) {
      return true;
    }
    if (mesh === this.groundPicker) {
      return true;
    }
    if (mesh.metadata?.glbmapBase) {
      return true;
    }
    if (mesh.visibility <= 0.01) {
      return true;
    }
    return false;
  }

  private updateHighlight(): void {
    if (!this.scene) {
      return;
    }

    this.ensureHighlightLayer();
    if (!this.highlightLayer) {
      return;
    }

    this.highlightLayer.removeAllMeshes();

    if (this.pinnedOwnerUniqueId == null) {
      return;
    }

    const owner = this.scene.meshes.find(
      (mesh) => mesh instanceof Mesh && mesh.uniqueId === this.pinnedOwnerUniqueId
    ) as Mesh | undefined;

    if (!owner) {
      return;
    }

    const addMesh = (mesh: AbstractMesh) => {
      if (!mesh || this.isHighlightDisabledMesh(mesh)) {
        return;
      }
      this.highlightLayer?.addMesh(mesh as Mesh, this.HL_COLOR_PINNED);
    };

    addMesh(owner);
    owner.getChildMeshes(true).forEach((child) => addMesh(child));
  }

  private attachMovePointerDragBehavior(owner: Mesh, verticalMode = false): void {
    this.detachMoveDragBehavior();

    const drag = verticalMode
      ? new PointerDragBehavior({ dragAxis: new Vector3(0, 1, 0) })
      : new PointerDragBehavior({ dragPlaneNormal: new Vector3(0, 1, 0) });

    drag.moveAttached = true;
    drag.detachCameraControls = true;
    drag.useObjectOrientationForDragging = false;

    drag.onDragStartObservable.add(() => {
      this.isObjectDragging = true;
      this.camera?.detachControl();
      this.activeTransformHint = verticalMode
        ? '垂直移動中（放開 Alt 恢復平面移動）'
        : '平面移動中（按住 Alt 改為垂直移動）';
    });

    drag.onDragEndObservable.add(() => {
      this.isObjectDragging = false;
      this.camera?.attachControl(this.renderCanvasRef.nativeElement, true);
      if (!this.altHeld) {
        this.activeTransformHint = '已選取：可拖曳移動，按住 Alt 垂直移動';
      }
      this.syncFieldRowFromOwner(owner);
      this.updateHighlight();
    });

    owner.addBehavior(drag);
    this.moveDragBehavior = drag;
    this.moveDragOwner = owner;
  }

  private onAltKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Alt' || this.altHeld) {
      return;
    }
    event.preventDefault();
    this.altHeld = true;
    if (this.moveDragOwner && !this.isObjectDragging) {
      this.attachMovePointerDragBehavior(this.moveDragOwner, true);
    } else if (this.selectedMesh) {
      this.activeTransformHint = 'Alt 已啟用：拖曳時為垂直移動';
    }
  }

  private onAltKeyUp(event: KeyboardEvent): void {
    if (event.key !== 'Alt' || !this.altHeld) {
      return;
    }
    this.altHeld = false;
    if (this.moveDragOwner && !this.isObjectDragging) {
      this.attachMovePointerDragBehavior(this.moveDragOwner, false);
    } else if (!this.isObjectDragging && this.selectedMesh) {
      this.activeTransformHint = '已選取：可拖曳移動，按住 Alt 垂直移動';
    }
  }

  private resolveEditableOwner(mesh: AbstractMesh | TransformNode | null | undefined): Mesh | null {
    if (!mesh || !this.scene) {
      return null;
    }

    if (mesh instanceof Mesh && mesh.metadata?.glbmapEditable && mesh.metadata?.glbmapOwnerId === mesh.uniqueId) {
      return mesh;
    }

    const ownerId = mesh.metadata?.glbmapOwnerId;
    if (ownerId != null) {
      const owner = this.scene.meshes.find((candidate) => {
        return candidate instanceof Mesh && candidate.uniqueId === ownerId && candidate.metadata?.glbmapEditable;
      });
      return owner instanceof Mesh ? owner : null;
    }

    let parent = mesh.parent;
    while (parent) {
      if (parent instanceof Mesh && parent.metadata?.glbmapEditable) {
        return parent;
      }
      parent = parent.parent;
    }

    return null;
  }

  private openContextMenu(owner: Mesh, x: number, y: number): void {
    this.setPinnedOwner(owner);
    this.selectedContextRowId = owner.metadata?.rowId ?? null;
    this.isPropertiesMode = false;
    this.isMenuVisible = true;
    this.menuPosition = {
      x: Math.min(Math.max(12, x), window.innerWidth - 330),
      y: Math.min(Math.max(12, y), window.innerHeight - 420),
    };
  }

  private closeContextMenu(): void {
    this.isMenuVisible = false;
    this.isPropertiesMode = false;
    this.menuDragState = null;
    window.removeEventListener('pointermove', this.menuMoveHandler);
  }

  private onWindowMenuPointerMove(event: PointerEvent): void {
    if (!this.menuDragState) {
      return;
    }
    this.menuPosition = {
      x: Math.max(0, event.clientX - this.menuDragState.dx),
      y: Math.max(0, event.clientY - this.menuDragState.dy),
    };
  }

  private onWindowMenuPointerUp(): void {
    this.menuDragState = null;
    window.removeEventListener('pointermove', this.menuMoveHandler);
  }

  private resolveContextMenuKind(owner: Mesh | null): GlbContextMenuKind | null {
    const category = owner?.metadata?.fieldCategory ?? owner?.metadata?.glbmapKind ?? null;
    switch (category) {
      case 'obstacle':
      case 'landscape':
        return 'obstacle';
      case 'existingBs':
      case 'candidateBs':
      case 'antenna':
        return 'existingBs';
      case 'intelligentPanel':
      case 'candidateRis':
      case 'ris':
        return 'ris';
      case 'ue':
      case 'terminal':
        return 'ue';
      case 'observe':
        return 'observe';
      case 'zone':
        return 'zone';
      default:
        return null;
    }
  }

  private enterGizmoMode(owner: Mesh): void {
    this.detachMoveDragBehavior();
    this.closeContextMenu();
    this.gizmoAttachedOwner = owner;
    this.setPinnedOwner(owner);
    this.attachGizmo(owner);
    this.activeTransformHint = 'Gizmo 編輯中：再次左鍵點同一物件或空白處可退出';
  }

  private exitGizmoMode(): void {
    const owner = this.resolveGizmoOwnerMesh(
      this.gizmoAttachedOwner ??
        ((this.gizmoManager?.attachedMesh as Mesh | null) ?? (this.selectedMesh as Mesh | null))
    );

    this.detachGizmo();
    this.gizmoAttachedOwner = null;
    this.camera?.attachControl(this.renderCanvasRef.nativeElement, true);

    if (owner) {
      this.setPinnedOwner(owner);
      this.attachMovePointerDragBehavior(owner, this.altHeld);
      this.activeTransformHint = '已選取：可拖曳移動，按住 Alt 垂直移動';
    } else {
      this.activeTransformHint = '';
    }
  }

  private detachMoveDragBehavior(): void {
    if (this.moveDragBehavior && this.moveDragOwner) {
      this.moveDragOwner.removeBehavior(this.moveDragBehavior);
    }
    this.moveDragBehavior = null;
    this.moveDragOwner = null;
  }

  private attachGizmo(owner: Mesh): void {
    if (!this.gizmoManager) {
      return;
    }

    this.detachMoveDragBehavior();
    this.gizmoManager.positionGizmoEnabled = false;
    this.gizmoManager.rotationGizmoEnabled = true;
    this.gizmoManager.scaleGizmoEnabled = this.canScaleWithGizmo(owner);
    this.gizmoManager.attachToMesh(owner);

    const rotationGizmo = this.gizmoManager.gizmos.rotationGizmo;
    const scaleGizmo = this.gizmoManager.gizmos.scaleGizmo;
    if (rotationGizmo) {
      rotationGizmo.xGizmo.isEnabled = false;
      rotationGizmo.yGizmo.isEnabled = true;
      rotationGizmo.zGizmo.isEnabled = false;
    }
    const isCylinder = this.isCylinderObstacleOwner(owner);
    if (scaleGizmo) {
      if (isCylinder) {
        scaleGizmo.xGizmo.isEnabled = true;
        scaleGizmo.yGizmo.isEnabled = true;
        scaleGizmo.zGizmo.isEnabled = false;
        scaleGizmo.uniformScaleGizmo.isEnabled = false;
      } else {
        scaleGizmo.xGizmo.isEnabled = true;
        scaleGizmo.yGizmo.isEnabled = true;
        scaleGizmo.zGizmo.isEnabled = true;
        scaleGizmo.uniformScaleGizmo.isEnabled = true;
      }
    }
    rotationGizmo?.onDragStartObservable.add(() => this.camera?.detachControl());
    rotationGizmo?.onDragEndObservable.add(() => {
      this.camera?.attachControl(this.renderCanvasRef.nativeElement, true);
      this.syncFieldRowFromOwner(owner);
    });
    scaleGizmo?.onDragStartObservable.add(() => this.camera?.detachControl());
    if (isCylinder) {
      scaleGizmo?.onDragObservable.add(() => {
        owner.scaling.z = owner.scaling.x;
      });
    }
    scaleGizmo?.onDragEndObservable.add(() => {
      if (isCylinder) {
        owner.scaling.z = owner.scaling.x;
      }
      this.camera?.attachControl(this.renderCanvasRef.nativeElement, true);
      this.syncFieldRowFromOwner(owner);
    });
  }

  private isCylinderObstacleOwner(owner: Mesh | null | undefined): boolean {
    if (!owner) return false;
    const kind = String(owner.metadata?.shape ?? owner.metadata?.glbmapKind ?? '').toLowerCase();
    if (kind === 'cylinder') return true;
    return String(owner.name ?? '').toLowerCase().includes('cylinder');
  }

  private detachGizmo(): void {
    if (!this.gizmoManager) {
      return;
    }
    this.gizmoManager.attachToMesh(null);
    this.gizmoManager.positionGizmoEnabled = false;
    this.gizmoManager.rotationGizmoEnabled = false;
    this.gizmoManager.scaleGizmoEnabled = false;
    this.gizmoAttachedOwner = null;
  }

  private canScaleWithGizmo(owner: Mesh): boolean {
    const kind = owner.metadata?.glbmapKind ?? owner.metadata?.fieldCategory ?? null;
    return kind !== 'antenna' && kind !== 'terminal' && kind !== 'existingBs' && kind !== 'ue';
  }

  private duplicateOwner(owner: Mesh): void {
    const clonedOwner = owner.clone(`${owner.name}_copy`, null, true) as Mesh | null;
    if (!clonedOwner) {
      return;
    }

    clonedOwner.position = owner.position.add(new Vector3(1, 0, 1));
    clonedOwner.metadata = {
      ...(owner.metadata ?? {}),
      rowId: null,
      glbmapOwnerId: clonedOwner.uniqueId,
      label: `${owner.metadata?.label ?? '物件'} 複製`,
    };

    owner.getChildMeshes(false).forEach((child) => {
      const clonedChild = child.clone(`${child.name}_copy`, clonedOwner);
      if (clonedChild) {
        this.markChildEditable(clonedChild, clonedOwner, owner.metadata?.glbmapKind ?? 'model');
      }
    });

    this.selectedMesh = clonedOwner;
    this.duplicateFieldRowForOwner(owner, clonedOwner);
    this.focusMesh(clonedOwner);
  }

  private duplicateFieldRowForOwner(source: Mesh, clone: Mesh): void {
    const rowId = source.metadata?.rowId;
    const category = source.metadata?.fieldCategory;
    const firstChildId = clone.getChildMeshes(false)[0]?.uniqueId;
    if (!rowId || !category) {
      return;
    }

    const copyPayload = <T extends Record<string, any>>(row: T): any => {
      const payload = JSON.parse(JSON.stringify(row));
      delete payload.id;
      delete payload.seq;
      delete payload.category;
      payload.ownerMeshId = clone.uniqueId;
      if (firstChildId != null) {
        payload.meshId = firstChildId;
      } else {
        delete payload.meshId;
      }
      if ('x' in payload) payload.x = clone.position.x;
      if ('y' in payload) payload.y = category === 'obstacle' || category === 'zone' || category === 'observe'
        ? clone.position.z
        : clone.position.y;
      if ('z' in payload) payload.z = category === 'observe' ? clone.position.y : clone.position.z;
      if ('startHeight' in payload) payload.startHeight = clone.position.y;
      if ('position' in payload) payload.position = { x: clone.position.x, y: clone.position.y, z: clone.position.z };
      return payload;
    };

    const snapshot = this.fieldDomainStore.snapshot;
    let newRow: any = null;
    switch (category) {
      case 'obstacle': {
        const row = snapshot.obstacles.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addObstacle(copyPayload(row));
        break;
      }
      case 'existingBs': {
        const row = snapshot.existingBs.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addExistingBs(copyPayload(row));
        break;
      }
      case 'intelligentPanel': {
        const row = snapshot.intelligentPanels.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addIntelligentPanel(copyPayload(row));
        break;
      }
      case 'candidateBs': {
        const row = snapshot.candidateBs.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addCandidateBs(copyPayload(row));
        break;
      }
      case 'candidateRis': {
        const row = snapshot.candidateRis.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addCandidateRis(copyPayload(row));
        break;
      }
      case 'ue': {
        const row = snapshot.ueList.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addUe(copyPayload(row));
        break;
      }
      case 'zone': {
        const row = snapshot.zones.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addZone(copyPayload(row));
        break;
      }
      case 'observe': {
        const row = snapshot.observes.find((item) => item.id === rowId);
        if (row) newRow = this.fieldDomainStore.addObserve(copyPayload(row));
        break;
      }
    }

    if (newRow?.id) {
      clone.metadata = { ...(clone.metadata ?? {}), rowId: newRow.id };
      clone.getChildMeshes(false).forEach((child) => {
        child.metadata = { ...(child.metadata ?? {}), glbmapOwnerId: clone.uniqueId, rowId: newRow.id };
      });
    }
  }

  private deleteOwner(owner: Mesh): void {
    const category = owner.metadata?.fieldCategory;
    const rowId = owner.metadata?.rowId;
    if (rowId) {
      this.isApplyingSceneToFieldStore = true;
      try {
        this.removeFieldRow(category, rowId);
      } finally {
        this.isApplyingSceneToFieldStore = false;
      }
      return;
    }
    this.disposeSceneObjectOwner(owner);
  }

  private removeFieldRow(category: string | null | undefined, rowId: string): void {
    switch (category) {
      case 'obstacle':
      case 'landscape':
        this.fieldDomainStore.removeObstacle(rowId);
        break;
      case 'antenna':
      case 'existingBs':
        this.fieldDomainStore.removeExistingBs(rowId);
        break;
      case 'intelligentPanel':
        this.fieldDomainStore.removeIntelligentPanel(rowId);
        break;
      case 'candidateBs':
        this.fieldDomainStore.removeCandidateBs(rowId);
        break;
      case 'candidateRis':
        this.fieldDomainStore.removeCandidateRis(rowId);
        break;
      case 'terminal':
      case 'ue':
        this.fieldDomainStore.removeUe(rowId);
        break;
      case 'zone':
        this.fieldDomainStore.removeZone(rowId);
        break;
      case 'observe':
        this.fieldDomainStore.removeObserve(rowId);
        break;
    }
  }

  private syncFieldRowFromOwner(owner: Mesh): void {
    if (this.isApplyingFieldStoreToScene) {
      return;
    }

    const category = owner.metadata?.fieldCategory;
    const rowId = owner.metadata?.rowId;
    if (!rowId) {
      return;
    }

    this.isApplyingSceneToFieldStore = true;
    try {
      this.syncFieldRowFromOwnerInner(owner, category, rowId);
    } finally {
      this.isApplyingSceneToFieldStore = false;
    }
  }

  private syncFieldRowFromOwnerInner(owner: Mesh, category: string | null | undefined, rowId: string): void {
    const angle = owner.rotation.y;
    switch (category) {
      case 'obstacle':
      case 'landscape':
        this.fieldDomainStore.updateObstacle(rowId, {
          x: owner.position.x,
          y: owner.position.z,
          startHeight: owner.position.y,
          angle,
          position: { x: owner.position.x, y: owner.position.y, z: owner.position.z },
          sizeX: owner.scaling.x,
          sizeY: owner.scaling.y,
          sizeZ: owner.scaling.z,
          rotationX: owner.rotation.x,
          rotationY: owner.rotation.y,
          rotationZ: owner.rotation.z,
        });
        break;
      case 'antenna':
      case 'existingBs':
        this.fieldDomainStore.updateExistingBs(rowId, {
          x: owner.position.x,
          y: owner.position.y,
          z: owner.position.z,
        });
        break;
      case 'intelligentPanel':
        this.fieldDomainStore.updateIntelligentPanel(rowId, {
          x: owner.position.x,
          y: owner.position.y,
          z: owner.position.z,
          position: { x: owner.position.x, y: owner.position.y, z: owner.position.z },
          installHorizontalAngle: owner.rotation.y,
          installVerticalAngle: owner.rotation.x,
        });
        break;
      case 'candidateBs':
        this.fieldDomainStore.updateCandidateBs(rowId, { x: owner.position.x, y: owner.position.y, z: owner.position.z });
        break;
      case 'candidateRis':
        this.fieldDomainStore.updateCandidateRis(rowId, { x: owner.position.x, y: owner.position.y, z: owner.position.z });
        break;
      case 'terminal':
      case 'ue':
        this.fieldDomainStore.updateUe(rowId, { x: owner.position.x, y: owner.position.y, z: owner.position.z });
        break;
      case 'zone':
        this.fieldDomainStore.updateZone(rowId, { x: owner.position.x, y: owner.position.z, angle });
        break;
      case 'observe':
        this.fieldDomainStore.updateObserve(rowId, { x: owner.position.x, y: owner.position.z, z: owner.position.y });
        break;
    }
  }

  private rebuildGroundPicker(): void {
    if (!this.scene) {
      return;
    }

    this.groundPicker?.dispose();
    const bounds = this.getBaseModelBounds();
    const width = Math.max(20, bounds.size.x * 2.5);
    const height = Math.max(20, bounds.size.z * 2.5);
    const surfaceY = this.resolveGroundPickerSurfaceY(bounds.minimum.y);
    this.groundPicker = MeshBuilder.CreateGround('glbmap_ground_picker', { width, height }, this.scene);
    this.groundPicker.position = new Vector3(bounds.center.x, surfaceY, bounds.center.z);
    this.groundPicker.isVisible = false;
    this.groundPicker.isPickable = true;
  }

  private resolveGroundPickerSurfaceY(fallbackY: number): number {
    if (!this.scene) {
      return fallbackY;
    }

    const floorTopYs = this.scene.meshes
      .filter((mesh) => {
        if (!mesh || mesh === this.groundPicker || mesh.getTotalVertices() <= 0) {
          return false;
        }

        const rawName = String(mesh.name ?? '').trim().toLowerCase();
        const meshName = rawName.startsWith('base_') ? rawName.slice('base_'.length) : rawName;
        return meshName.startsWith('floor_');
      })
      .map((mesh) => mesh.getBoundingInfo().boundingBox.maximumWorld.y)
      .filter((value) => Number.isFinite(value));

    if (!floorTopYs.length) {
      return fallbackY;
    }

    return floorTopYs.reduce((bestY, currentY) => {
      return Math.abs(currentY - fallbackY) < Math.abs(bestY - fallbackY) ? currentY : bestY;
    }, floorTopYs[0]);
  }

  private isBaseModelMesh(mesh: AbstractMesh): boolean {
    if (!this.baseModelRoot) {
      return !!mesh.metadata?.glbmapBase;
    }

    let parent: typeof mesh.parent = mesh;
    while (parent) {
      if (parent === this.baseModelRoot) {
        return true;
      }
      parent = parent.parent;
    }

    return false;
  }

  private getBaseModelBounds(): { minimum: Vector3; maximum: Vector3; center: Vector3; size: Vector3 } {
    if (!this.scene) {
      return { minimum: Vector3.Zero(), maximum: Vector3.Zero(), center: Vector3.Zero(), size: Vector3.One() };
    }

    const meshes = this.scene.meshes.filter((mesh) => {
      return (
        mesh.isVisible &&
        !mesh.isAnInstance &&
        mesh !== this.groundPicker &&
        mesh.getTotalVertices() > 0 &&
        this.isBaseModelMesh(mesh)
      );
    });

    if (!meshes.length) {
      return this.getSceneBounds();
    }

    const min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    const max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);

    meshes.forEach((mesh) => {
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    });

    const center = min.add(max).scale(0.5);
    const size = max.subtract(min);
    return { minimum: min, maximum: max, center, size };
  }

  private fieldSizeFromBounds(bounds: { size: Vector3 }): FieldSizeMeters {
    return {
      length: this.roundFieldDim(Math.max(0.01, bounds.size.x)),
      width: this.roundFieldDim(Math.max(0.01, bounds.size.z)),
      height: this.roundFieldDim(Math.max(0.01, bounds.size.y)),
    };
  }

  /**
   * GLB 載入後記錄模型原始尺寸；若新建專案未帶入尺寸則以 GLB 為預設場域設定值。
   * 不縮放 baseModel；新建專案若有自訂場域尺寸則凍結元件放置比例係數。
   */
  private applyInitialFieldDimensionsAfterGlbLoad(): void {
    const native = this.fieldSizeFromBounds(this.getBaseModelBounds());
    this.glbNativeFieldSize = native;

    if (!this.fieldSizeLoadedFromProjectMeta) {
      this.applyFieldSizeToSettings(native);
    }

    this.captureDefaultFieldSize(native);
    this.recomputeComponentPlacementScale();
  }

  private getSceneBounds(): { minimum: Vector3; maximum: Vector3; center: Vector3; size: Vector3 } {
    if (!this.scene) {
      return { minimum: Vector3.Zero(), maximum: Vector3.Zero(), center: Vector3.Zero(), size: Vector3.One() };
    }

    const meshes = this.scene.meshes.filter((mesh) => {
      return mesh.isVisible && !mesh.isAnInstance && mesh !== this.groundPicker && mesh.getTotalVertices() > 0;
    });

    if (!meshes.length) {
      return { minimum: Vector3.Zero(), maximum: Vector3.Zero(), center: Vector3.Zero(), size: Vector3.One() };
    }

    const min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    const max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);

    meshes.forEach((mesh) => {
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    });

    const center = min.add(max).scale(0.5);
    const size = max.subtract(min);
    return { minimum: min, maximum: max, center, size };
  }

  private focusMesh(mesh: AbstractMesh): void {
    if (!this.camera) {
      return;
    }
    mesh.computeWorldMatrix(true);
    this.camera.target = mesh.getBoundingInfo().boundingBox.centerWorld.clone();
    if (mesh instanceof Mesh) {
      this.setPinnedOwner(mesh);
      if (this.isEditMode() && !this.gizmoManager?.attachedMesh) {
        this.attachMovePointerDragBehavior(mesh, this.altHeld);
      } else if (this.isEditMode() && this.gizmoManager?.attachedMesh) {
        this.gizmoAttachedOwner = mesh;
      }
    }
  }

  private clearPlacementMode(): void {
    this.placementMode = 'none';
    this.phase4PendingItemId = null;
  }

  private buildGlbResultMvp(): ResultMvpData {
    const state = this.fieldDomainStore.snapshot;
    const totalUe = state.ueList.length;
    const coveredUe = totalUe > 0 ? Math.max(1, Math.round(totalUe * 0.945)) : 0;
    const bsRows = [...state.existingBs, ...state.candidateBs].map((row, index) => ({
      bsId: `BS-${index + 1}`,
      bsName: row.category === 'candidateBs' ? '候選基站' : '既有基站',
      servedUe: totalUe,
      avgThroughputMbps: 44.3,
      ulAvgRateMbps: 12.89,
      ulTotalRateMbps: 180.5,
      txPowerDbm: 'txPower' in row ? row.txPower : undefined,
      centerFreqMhz: 'centerFrequency' in row ? row.centerFrequency : undefined,
      scsKhz: 'subcarrierSpacing' in row ? row.subcarrierSpacing : undefined,
      bandwidthMhz: 'bandwidth' in row ? row.bandwidth : undefined,
    }));

    return {
      meta: {
        projectName: this.fieldSettingsState.projectName,
        createdAt: new Date().toISOString(),
        siteSizeM: {
          length: this.fieldSettingsState.length,
          width: this.fieldSettingsState.width,
          height: this.fieldSettingsState.height,
        },
        sliceHeightM: this.sliceHeight,
        maxUePerTx: 75,
        gridM: { x: 1, y: 1 },
        pathLoss: { name: 'GLB 場域預設模型', formula: 'Imported GLB geometry' },
        goal: {
          title: 'GLB 匯入場域結果預覽',
          thresholdCoveragePct: 95,
          resultCoveragePct: totalUe > 0 ? 94.5 : 0,
          passed: totalUe > 0,
        },
      },
      bsSubmission: {
        networkType: this.fieldSettingsState.networkType,
        band: this.fieldSettingsState.band,
        wifiBand: this.fieldSettingsState.wifiBand,
        duplex: 'TDD',
        installableCount: state.candidateBs.length,
        existingCount: state.existingBs.length,
        powerRangeDbm: { min: 10, max: 24 },
      },
      risSubmission: {
        existingCount: state.intelligentPanels.length,
      },
      existingComponents: {
        bs: state.existingBs.map((row) => ({ id: row.id, name: `基站 ${row.seq}` })),
        ris: state.intelligentPanels.map((row) => ({ id: row.id, name: `RIS ${row.seq}` })),
      },
      analysis: {
        overallCoverage: {
          coveragePct: totalUe > 0 ? 94.5 : 0,
          avgRsrpDbm: -82,
          avgSinrDb: 16,
          coverageRsrp90Pct: 1.36,
          coverageSinr15Pct: 100,
        },
        bsPerformance: bsRows,
        ueAnalysis: {
          totalUe,
          coveredUe,
          coveragePct: totalUe > 0 ? 94.5 : 0,
          avgThroughputMbps: 95.4,
        },
        charts: [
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
          {
            id: 'objects',
            title: '物件數量',
            type: 'bar',
            unit: '',
            data: [
              { label: '基站', value: state.existingBs.length + state.candidateBs.length },
              { label: 'RIS', value: state.intelligentPanels.length + state.candidateRis.length },
              { label: '終端', value: state.ueList.length },
              { label: '障礙物', value: state.obstacles.length },
              { label: '區域', value: state.zones.length + state.observes.length },
            ],
          },
        ],
      },
    };
  }

  ngOnDestroy(): void {
    this.teardownEngineResizeObserver();
    this.fieldSceneSyncSub?.unsubscribe();
    this.fieldSceneSyncSub = undefined;
    window.removeEventListener('contextmenu', this.contextMenuBlockHandler, true);
    const canvas = this.renderCanvasRef?.nativeElement;
    const host = this.babylonHostRef?.nativeElement;
    canvas?.removeEventListener('contextmenu', this.contextMenuBlockHandler);
    host?.removeEventListener('contextmenu', this.contextMenuBlockHandler);
    window.removeEventListener('pointermove', this.menuMoveHandler);
    window.removeEventListener('pointerup', this.menuUpHandler);
    window.removeEventListener('keydown', this.altKeyDownHandler);
    window.removeEventListener('keyup', this.altKeyUpHandler);
    this.objectUrlPool.forEach((url) => URL.revokeObjectURL(url));
    this.highlightLayer?.dispose();
    this.highlightLayer = null;
    this.scene?.dispose();
    this.engine?.dispose();
    this.glbTestService.clearFile();
  }
}
