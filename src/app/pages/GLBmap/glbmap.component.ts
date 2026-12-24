import { TranslationService } from '../../services/translation.service';
import { TranslateModule } from '@ngx-translate/core';
import { PlannerPanelsModule } from 'src/app/features/planner/panels/planner-panels.module';
import { TopBarModule } from 'src/app/components/top-bar/top-bar.module';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
} from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PointerEventTypes, type Mesh, type PointerInfo, type Scene } from '@babylonjs/core';
import { GlbSceneExportService } from 'src/app/services/glb-scene-export.service';
import '@babylonjs/serializers/glTF/2.0/Extensions';

import type { LeftToolType, RightPanelType } from 'src/app/models/editor-panel.model';
import type { FieldCardSelectPayload, GoalMode, PlanningModeCommittedEvent } from 'src/app/features/planner/editing/editor-events';
import type { ObjectCardSelectPayload } from 'src/app/features/planner/result/result-sidebar-cards';
import type { ObstacleSettingsChange } from 'src/app/features/planner/field/obstacle-settings';
import {
  applyExistingBsSettings,
  applyExistingRisSettings,
  applyFieldAntennaSettings,
  applyZonePathLossSettings,
  type AntennaSettingsConfirmPayload,
  type IntelligentPanelSettingsConfirmPayload,
  type ZonePathlossConfirmPayload,
} from 'src/app/features/planner/field/device-settings';
import { GlbFieldSceneSync } from 'src/app/features/planner/glb/glb-field-scene-sync';
import { GlbObjectInteraction } from 'src/app/features/planner/glb/glb-object-interaction';
import { GlbPreview } from 'src/app/features/planner/glb/glb-preview';
import { buildGlbBaseStationStats, buildGlbStatsCharts } from 'src/app/features/planner/result/glb-preview-presentation';
import { GlbSceneRuntime } from 'src/app/features/planner/glb/glb-scene-runtime';
import { GlbPlacement } from 'src/app/features/planner/glb/glb-placement';
import { GlbProjectSettings } from 'src/app/features/planner/glb/glb-project-settings';
import { GlbTestService } from 'src/app/services/glb-test.service';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { ResultDataService } from 'src/app/services/result-data.service';
import { ResultPanelDataSource } from 'src/app/features/planner/result/result-panel-data-source';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import { AlertService } from 'src/app/services/alert.service';
import { AuthService } from 'src/app/services/auth.service';
import {
  ExistingBsFieldRow,
  IntelligentPanelFieldRow,
  ObstacleFieldRow,
  ZoneFieldRow,
} from 'src/app/models/field-domain.model';
import type { ExistingBsSettingsConfirmPayload } from 'src/app/models/existing-bs-settings.helper';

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

@Component({
  standalone: true,
  imports: [TranslateModule, PlannerPanelsModule, TopBarModule],
  selector: 'app-glbmap',
  templateUrl: './glbmap.component.html',
  styleUrls: ['./glbmap.component.scss'],
  providers: [FieldDomainStoreService, ResultDataService, ResultPanelDataSource],
})
export class GLBmapComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly language = inject(TranslationService);
  @ViewChild('renderCanvas', { static: true }) renderCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('babylonHost', { static: true }) babylonHostRef!: ElementRef<HTMLDivElement>;

  public glbFileName = '';
  private sourceFile: File | null = null;
  private readonly preview = new GlbPreview();
  readonly baseStationStats = computed(() => buildGlbBaseStationStats(this.resultService.resultMvp()));
  readonly statsCharts = computed(() => buildGlbStatsCharts(this.resultService.resultMvp()));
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
  public isGlbLoaded = false;
  public get fieldSettingsState() { return this.projectSettings.state; }
  public get defaultFieldSize() { return this.projectSettings.defaultFieldSize; }
  public get placementMode() { return this.placement.placementMode; }
  public get phase4PendingItemId() { return this.placement.selectedToolId; }
  public get lastExtraGlbName() { return this.placement.lastExtraGlbName; }
  public get selectedMesh(): Mesh | null { return this.interaction.selected; }
  public isMenuVisible = false;
  public isPropertiesMode = false;
  public get activeTransformHint(): string { return this.interaction.hint; }
  public menuPosition = { x: 0, y: 0 };
  public selectedContextRowId: string | null = null;
  public pendingSettingsOpenAction: 'ris' | 'ue' | null = null;

  public primitiveShapes = [
    { id: 'box', label: '立方體', icon: 'assets/icons/square3Dbtn.png' },
    { id: 'cylinder', label: '圓柱體', icon: 'assets/icons/cylinder3Dbtn.png' },
  ];

  public landscapeShapes = [
    { id: 'tree', label: '樹木', icon: 'assets/icons/tree3Dbtn.png' },
  ];

  public antennaShapes = [
    { id: 'antenna_1', label: '5G 基站', icon: 'assets/icons/basestation3Dbtn.png' },
    { id: 'ris_panel', label: '智慧反射面板', icon: 'assets/icons/ris3Dbtn.png' },
    { id: 'antenna_placeable', label: '可放置基站位置', icon: 'assets/icons/candidateBs3Dbtn.png' },
    { id: 'ris_placeable', label: '可放置RIS位置', icon: 'assets/icons/candidateRis3Dbtn.png' },
  ];

  public terminalShapes = [{ id: 'phone', label: '行動終端', icon: 'assets/icons/phone3Dbtn.png' }];
  public observeShapes = [{ id: 'observe_rect', label: '觀測區', icon: 'assets/icons/observe.svg' }];
  public zoneShapes = [{ id: 'zone_rect', label: '自訂分區', icon: 'assets/icons/area.svg' }];

  private readonly sceneRuntime = new GlbSceneRuntime();
  private readonly interaction: GlbObjectInteraction;
  private readonly fieldScene: GlbFieldSceneSync;
  private readonly projectSettings = new GlbProjectSettings();
  private readonly placement: GlbPlacement;
  private get scene() { return this.sceneRuntime.scene; }
  private get baseModelRoot() { return this.sceneRuntime.baseRoot; }
  private menuDragState: { dx: number; dy: number } | null = null;
  private menuMoveHandler = (event: PointerEvent) => this.onWindowMenuPointerMove(event);
  private menuUpHandler = () => this.onWindowMenuPointerUp();
  private contextMenuBlockHandler = (event: Event) => {
    if (this.isEditMode()) {
      event.preventDefault();
    }
  };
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
      { id: 'bsParams', label: '5G 基站參數' },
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

  constructor(
    public router: Router,
    private glbTestService: GlbTestService,
    private projectDraft: ProjectDraftService,
    public resultService: ResultDataService,
    public fieldDomainStore: FieldDomainStoreService,
    private alertService: AlertService,
    private auth: AuthService
  ) {
    this.interaction = new GlbObjectInteraction(this.sceneRuntime, {
      canvas: () => this.renderCanvasRef.nativeElement,
      commit: (owner, geometry) => this.fieldScene.commitOwner(owner, geometry),
      isCylinder: owner => {
        const row = this.fieldScene.fieldRowForOwner(owner);
        return row?.category === 'obstacle' && row.shape === 'cylinder';
      },
    });
    this.fieldScene = new GlbFieldSceneSync(this.sceneRuntime, fieldDomainStore, this.interaction, owner => {
      const rowId = owner.metadata?.rowId ?? null;
      if (this.selectedMesh === owner || (rowId != null && this.selectedContextRowId === rowId)) {
        this.closeContextMenu();
        this.selectedContextRowId = null;
      }
    });
    this.placement = new GlbPlacement(
      this.sceneRuntime,
      this.projectSettings,
      this.fieldScene.obstacles,
      this.fieldScene.radio,
      this.fieldScene.regions,
      mesh => this.interaction.resolveOwner(mesh),
      mesh => this.focusMesh(mesh),
      () => this.auth.canUseRis(),
    );
  }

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

  ngOnInit(): void {
    const meta = this.projectDraft.consumeProjectMeta();
    if (meta) {
      this.projectSettings.applyDraft(meta);
    }
    window.addEventListener('contextmenu', this.contextMenuBlockHandler, true);
  }

  ngAfterViewInit(): void {
    const file = this.glbTestService.getFile();
    this.glbTestService.clearFile();
    this.sourceFile = file;

    if (!file) {
      console.warn('[GLBmap] No GLB file found in service. Redirecting to /project/new');
      this.router.navigate(['/project/new']);
      return;
    }

    this.projectSettings.useFileNameIfUnnamed(file.name);
    this.scheduleSceneInitialization(file);
  }

  private scheduleSceneInitialization(file: File): void {
    this.cancelPreview();
    this.isSimulationDone = false;
    this.resultService.resetToEdit();
    this.glbFileName = file.name;
    this.sceneRuntime.schedule(file, this.renderCanvasRef.nativeElement, this.babylonHostRef.nativeElement, {
      mounted: () => this.fieldScene.connect(() => this.isEditMode()),
      releasing: () => this.releaseSceneBindings(),
      pointer: info => this.onScenePointer(info),
      contextMenu: this.contextMenuBlockHandler,
      altDown: event => this.interaction.setAlt(event, true),
      altUp: event => this.interaction.setAlt(event, false),
      addFurniture: furniture => this.placement.registerBaseFurnitureObstacle(furniture),
      loaded: () => {
        this.projectSettings.applyNativeSize(this.sceneRuntime.bounds(true).size);
        this.resetCamera();
        this.fieldScene.project(this.fieldDomainStore.snapshot);
        this.isGlbLoaded = true;
        this.loading = false;
      },
      failed: error => {
        console.error('[GLBmap] Failed to load GLB file:', error);
        this.loading = false;
        this.loadingError = '無法載入 GLB 檔案，請重新檢查檔案';
      },
    });
  }

  public isEditMode(): boolean {
    return this.resultService.viewMode() === 'edit';
  }

  public handleLeftToolChange(tool: LeftToolType | null): void {
    this.leftToolType = tool;
  }

  public handleRightPanelChange(panel: RightPanelType): void {
    this.rightPanelType = panel;
  }

  public onShapeButtonClick(shapeId: string): void {
    this.onModelButtonClick(shapeId);
  }

  public onModelButtonClick(shape: string | { id?: string }): void {
    if (this.isEditMode()) this.placement.selectTool(shape, this.goalMode);
  }

  public toggleResultMode(): void {
    if (this.isEditMode()) {
      void this.onStartCompute();
      return;
    }
    this.onBackToEditMode();
  }

  public onBackToEditMode(): void {
    this.cancelPreview();
    this.closeContextMenu();
    this.interaction.clear();
    this.selectedContextRowId = null;
    this.isSimulationDone = false;
    this.resultService.resetToEdit();
  }

  public onBackToNewProject(): void {
    this.cancelPreview();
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
    return this.preview.hasBaseStation(this.fieldDomainStore.snapshot);
  }

  public canStartCompute(): boolean {
    if (!this.isEditMode() || this.computeLoading || !this.isGlbLoaded) {
      return false;
    }
    return this.hasBaseStationForCompute();
  }

  public async onStartCompute(): Promise<void> {
    const scene = this.scene;
    const model = this.baseModelRoot;
    const file = this.sourceFile;
    if (!this.isEditMode() || this.computeLoading || !scene || !model || !file || !this.isGlbLoaded) return;
    if (!this.hasBaseStationForCompute()) {
      this.alertService.info('請先放置至少 1 個基站');
      return;
    }

    this.openComputeLoading();
    const isCurrent = () => this.scene === scene && this.baseModelRoot === model && this.sourceFile === file &&
      this.isGlbLoaded && !scene.isDisposed;
    try {
      await this.preview.run(
        isCurrent,
        () => ({
          state: this.fieldDomainStore.snapshot,
          settings: this.fieldSettingsState,
          sliceHeight: this.sliceHeight,
        }),
        result => {
          this.resultService.setResultMvp(result);
          this.isSimulationDone = true;
          this.closeComputeLoading();
        },
      );
    } catch (error) {
      if (!isCurrent()) return;
      console.error('[GLBmap] preview failed', error);
      this.showComputeFailure();
    }
  }

  public retryStartCompute(): void {
    this.cancelPreview();
    void this.onStartCompute();
  }

  private cancelPreview(): void {
    this.preview.cancel();
    this.closeComputeLoading();
  }

  public onSaveProject(): void {
    this.alertService.info('GLB 專案目前尚未支援儲存。');
  }

  public async onRightSidebarExportProject(): Promise<void> {
    await this.exportSceneAsGlb();
  }

  private readonly glbExporter = inject(GlbSceneExportService);
  private exportingScene: Scene | null = null;
  public get isExportingGlb(): boolean { return this.exportingScene !== null; }
  public lastExportedGlbFileName: string | null = null;

  public async exportSceneAsGlb(): Promise<void> {
    if (this.isExportingGlb) return;

    const scene = this.scene;
    if (!scene) {
      console.warn('[GLBmap][Export] abort: scene is null');
      this.alertService.info('場景尚未就緒，無法匯出 GLB');
      return;
    }

    this.exportingScene = scene;
    this.lastExportedGlbFileName = null;

    try {
      const file = await this.glbExporter.exportProject(scene, 'glb', this.fieldSettingsState.projectName || this.glbFileName);
      if (this.scene !== scene) return;
      this.glbExporter.download(file);
      this.lastExportedGlbFileName = file.fileName;
      this.alertService.success('GLB 匯出成功');
    } catch (err) {
      if (this.scene !== scene) return;
      console.error('[GLBmap][Export] GLB failed', err);
      this.alertService.error('GLB 匯出失敗，請稍後再試');
    } finally {
      if (this.exportingScene === scene) this.exportingScene = null;
    }
  }

  /** @deprecated 保留給除錯；一般請使用 exportSceneAsGlb */
  public async onExportProject(): Promise<void> {
    await this.exportSceneAsGlb();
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

    this.placement.selectExtraModel(file);
    input.value = '';
  }

  public resetCamera(): void {
    this.sceneRuntime.resetCamera();
  }

  public cancelPlacement(): void {
    this.placement.cancel();
  }

  /** 物件參數調整選單副標題：顯示場域 store 的 row.id（如 tree_001），非 Babylon mesh 名稱。 */
  public getContextMenuDisplayId(): string {
    const owner = this.interaction.resolveOwner(this.selectedMesh);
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
    const owner = this.interaction.resolveOwner(this.selectedMesh);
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
    const owner = this.interaction.resolveOwner(this.selectedMesh);
    if (!owner) {
      this.closeContextMenu();
      return;
    }

    switch (actionId) {
      case 'enterScaleEdit':
        this.interaction.enterGizmo(owner);
        this.closeContextMenu();
        break;
      case 'properties':
        this.isPropertiesMode = true;
        this.isMenuVisible = true;
        this.interaction.beginProperties(owner);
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
      case 'duplicate': {
        const copy = this.fieldScene.duplicateOwner(owner);
        if (copy) this.focusMesh(copy);
        this.closeContextMenu();
        break;
      }
      case 'delete':
        void this.interaction.confirmDelete(
          owner,
          signal => firstValueFrom(this.alertService.question(this.language.instant('確定要刪除「{{name}}」嗎？', { name: owner.metadata?.label ?? owner.name }), signal)),
          target => this.fieldScene.deleteOwner(target),
        ).catch(error => console.error('[GLBmap] delete confirmation failed', error));
        this.closeContextMenu();
        break;
    }
  }

  public onMenuHeaderMouseDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const menu = (event.currentTarget as HTMLElement).closest('.floating-menu');
    if (!menu) return;
    const bounds = menu.getBoundingClientRect();
    this.menuDragState = {
      dx: event.clientX - bounds.left,
      dy: event.clientY - bounds.top,
    };
    window.addEventListener('pointermove', this.menuMoveHandler);
    window.addEventListener('pointerup', this.menuUpHandler, { once: true });
  }

  public onMenuHeaderClose(event: MouseEvent): void {
    event.stopPropagation();
    if (this.isPropertiesMode) this.cancelChanges();
    else this.closeContextMenu();
  }

  public toNum(value: unknown): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  public getCurrentScale(axis: 'x' | 'y' | 'z'): number {
    return this.interaction.propertyTarget?.scaling[axis] ?? 1;
  }

  public getCurrentRotationDegrees(axis: 'x' | 'y' | 'z'): number {
    const radians = this.interaction.propertyTarget?.rotation[axis] ?? 0;
    return Math.round((radians * 180) / Math.PI);
  }

  public updateMeshTransform(kind: string, value: number): void {
    this.interaction.editTransform(kind, value);
  }

  public confirmChanges(): void {
    this.interaction.finishProperties(true);
    this.closeContextMenu();
  }

  public cancelChanges(): void {
    this.interaction.finishProperties(false);
    this.closeContextMenu();
  }

  public onPlanningModeCommitted(event: PlanningModeCommittedEvent): void {
    this.executionMode = event.toGoalMode;
    this.goalMode = event.toGoalMode;
    if (this.goalMode === 'simulation') {
      this.placement.clearTool();
    }
  }

  public onFieldPanelSettingsActionConsumed(): void {
    this.pendingSettingsOpenAction = null;
  }

  public openZonePathLoss(rowId?: string): void {
    const zones = this.fieldDomainStore.snapshot.zones ?? [];
    this.zonePathLossDefaultModelId = this.projectSettings.resolveDefaultPathLossModelId(this.fieldDomainStore.snapshot);
    const effectiveRowId = rowId ?? this.selectedContextRowId ?? null;
    const selectedRow = effectiveRowId ? zones.find((row) => row.id === effectiveRowId) ?? null : null;
    this.zonePathLossRows = selectedRow ? [selectedRow] : [...zones];
    this.zonePathLossOpen = true;
  }

  public closeZonePathLoss(): void {
    this.zonePathLossOpen = false;
  }

  public onConfirmZonePathLoss(payload: ZonePathlossConfirmPayload[]): void {
    applyZonePathLossSettings(this.fieldDomainStore, payload ?? []);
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

  public onConfirmExistingBsSettings(payload: ExistingBsSettingsConfirmPayload): void {
    applyExistingBsSettings(this.fieldDomainStore, payload);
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

  public onConfirmAntennaSettings(payload: AntennaSettingsConfirmPayload): void {
    applyFieldAntennaSettings(this.fieldDomainStore, payload);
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

  public onConfirmRisSettings(payload: IntelligentPanelSettingsConfirmPayload): void {
    applyExistingRisSettings(this.fieldDomainStore, payload);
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

  readonly writeFieldObstacle = (row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void =>
    this.fieldScene.updateObstacle(row, patch);

  public onConfirmObjectSettings(payload: ObstacleSettingsChange): void {
    this.fieldScene.applyObstacleSettings(payload);
    this.closeObjectSettings();
  }

  public onFieldCardSelect(event: FieldCardSelectPayload): void {
    this.selectedContextRowId = event.rowId;
    const owner = this.fieldScene.findSceneOwnerByRowId(event.rowId);
    if (owner) {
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
    }
  }

  public onObjectCardSelect(payload: ObjectCardSelectPayload & { id?: string | number | null }): void {
    this.leftToolType = 'existing';
    const rowId = payload?.rowId ?? payload?.id;
    const owner = rowId ? this.fieldScene.findSceneOwnerByRowId(String(rowId)) : null;
    if (owner) {
      this.focusMesh(owner);
    }
  }

  public onSliceHeightChange(nextHeight: number): void {
    this.sliceHeight = Number(nextHeight);
  }

  public retryBootstrapLoading(): void {
    this.cancelPreview();
    this.loadingError = '';
    this.loading = true;
    const file = this.sourceFile;
    if (!file) {
      this.router.navigate(['/project/new']);
      return;
    }
    this.sceneRuntime.close();
    this.fieldDomainStore.reset();
    this.scheduleSceneInitialization(file);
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

  private showComputeFailure(message = '預覽失敗，請稍後再試'): void {
    this.computeLoading = true;
    this.computeLoadingError = true;
    this.computeLoadingErrorMessage = message;
  }

  private resolveObstacleRowForOwner(owner: Mesh): ObstacleFieldRow | null {
    const row = this.fieldScene.fieldRowForOwner(owner);
    return row?.category === 'obstacle' ? row : null;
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

  private onScenePointer(pointerInfo: PointerInfo): void {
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
      const owner = this.interaction.resolveOwner(picked);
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
      const scene = this.scene;
      event.preventDefault();
      event.stopPropagation();
      this.placement.placeAtPointer().catch((error) => {
        if (this.scene !== scene) return;
        console.error('[GLBmap] place item failed:', error);
        alert('物件放置失敗，請稍後再試');
        this.placement.clearTool();
      });
      return;
    }

    if (this.isPropertiesMode) return;
    this.selectedContextRowId = this.interaction.click(pointerInfo)?.metadata?.rowId ?? null;
  }

  private openContextMenu(owner: Mesh, x: number, y: number): void {
    if (this.isPropertiesMode) this.cancelChanges();
    this.interaction.pin(owner);
    this.selectedContextRowId = owner.metadata?.rowId ?? null;
    this.isPropertiesMode = false;
    this.isMenuVisible = true;
    this.menuPosition = { x, y };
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

  private focusMesh(mesh: Mesh): void {
    if (this.isPropertiesMode && this.interaction.propertyTarget !== mesh) this.cancelChanges();
    this.interaction.focus(mesh, this.isEditMode());
  }

  private releaseSceneBindings(): void {
    this.isGlbLoaded = false;
    this.exportingScene = null;
    this.lastExportedGlbFileName = null;
    this.fieldScene.close();
    this.closeContextMenu();
    this.interaction.close();
    this.selectedContextRowId = null;
    this.placement.close();
    window.removeEventListener('pointerup', this.menuUpHandler);
  }

  ngOnDestroy(): void {
    this.cancelPreview();
    this.sceneRuntime.close();
    window.removeEventListener('contextmenu', this.contextMenuBlockHandler, true);
    this.sourceFile = null;
  }
}
