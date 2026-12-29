import { planningMessage } from 'src/app/builders/planning-algorithm';
import { isWifiExistingBsProtocol } from 'src/app/models/existing-bs-defaults.helper';
import { TranslationService } from '../../services/translation.service';
import { TranslateModule } from '@ngx-translate/core';
import { PlannerPanelsModule } from 'src/app/features/planner/panels/planner-panels.module';
import { TopBarModule } from 'src/app/components/top-bar/top-bar.module';
// EditScene.component.ts

import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
  OnDestroy,
  OnInit,
  effect, inject, untracked,
  isDevMode,
  NgZone,
  signal,
} from '@angular/core';

import { Router } from '@angular/router';

import { type Engine, type Scene, UniversalCamera, Vector3, AbstractMesh, TransformNode, Mesh, PointerEventTypes, type PointerInfo } from '@babylonjs/core';

import '@babylonjs/loaders/glTF';
import { GlbSceneExportService } from 'src/app/services/glb-scene-export.service';
import { GisSuggestedInstalls } from 'src/app/features/planner/scene/gis-suggested-installs';
import { GisResultRays } from 'src/app/features/planner/scene/gis-result-rays';
import { GisResultScene } from 'src/app/features/planner/scene/gis-result-scene';
import { GisSceneRuntime } from 'src/app/features/planner/scene/gis-scene-runtime';
import { GisSceneEditing, type ManualGisTransform } from 'src/app/features/planner/scene/gis-scene-editing';
import { GisSceneTaskMeasurements } from 'src/app/features/planner/scene/gis-scene-task-measurements';
import { GisObstacleScene } from 'src/app/features/planner/scene/gis-obstacle-scene';
import { GisFieldSceneSync } from 'src/app/features/planner/scene/gis-field-scene-sync';
import { readGisSceneFieldOrigin } from 'src/app/features/planner/scene/gis-scene-geometry';
import { GisPlacement, type GisPlacementSurface } from 'src/app/features/planner/scene/gis-placement';
import { GisRadioScenePlacement, DEFAULT_ANTENNA_ROT } from 'src/app/features/planner/scene/gis-radio-scene-placement';
import { GisProjectOpen } from 'src/app/features/planner/project/gis-project-open';
import { restorePlanningSettings } from 'src/app/builders/planning-history';
import { GisSceneTargets } from 'src/app/features/planner/scene/gis-scene-targets';
import { GisSceneSelection } from 'src/app/features/planner/scene/gis-scene-selection';
import { GisSceneObjects } from 'src/app/features/planner/scene/gis-scene-objects';
import '@babylonjs/serializers/glTF/2.0/Extensions';

import { GisHeatmapDiagnostics } from 'src/app/features/planner/scene/gis-heatmap-diagnostics';
import { GisHeatmapHover, initialHeatmapTooltip, isGisHeatmapPlaneMesh, type HeatmapTooltipState } from 'src/app/features/planner/scene/gis-heatmap-hover';
import { GisHeatmapPresentation } from 'src/app/features/planner/scene/gis-heatmap-presentation';

import { MapPreviewService } from '../../services/map-preview.service';
import { MapGeneratorService } from '../../services/map-generator.service';
import { MapCoordinateService } from 'src/app/services/map-coordinate.service';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { ResultDataService, ResultApiResponse } from 'src/app/services/result-data.service';
import type { LeftToolType, RightPanelType } from 'src/app/models/editor-panel.model';
import { relativeToGps, RelativeMeters } from 'src/app/utils/gps-coordinate.util';
import { plannerErrorText } from 'src/app/utils/planner-error-text';
import { TaskInputError } from 'src/app/utils/task-input-compatibility';
import { CoordInputMode } from 'src/app/components/coord-input/coord-input.component';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import { GisContextMenuComponent, type GisContextMenuView, type GisPropertyChange, type ObstacleMenuMetric } from 'src/app/features/planner/panels/gis-context-menu/gis-context-menu.component';
import { ResultPanelDataSource } from 'src/app/features/planner/result/result-panel-data-source';
import { ObstacleFieldRow, ExistingBsFieldRow, IntelligentPanelFieldRow, CandidateBsFieldRow, CandidateRisFieldRow, SuggestedInstallPick } from 'src/app/models/field-domain.model';
import { firstValueFrom } from 'rxjs';

import { BaseTaskPayloadBuilder } from 'src/app/builders/base-task-payload.builder';
import { GisProjectTasks } from 'src/app/features/planner/project/gis-project-task-snapshot';
import { GisProjectSettings } from 'src/app/features/planner/project/gis-project-settings';
import { GisProjectAutosave } from 'src/app/features/planner/project/gis-project-autosave';
import { GisResultView } from 'src/app/features/planner/result/gis-result-view';
import { exportGisProjectReport } from 'src/app/features/planner/result/gis-report-data';
import { GisAntennaLabels } from 'src/app/features/planner/scene/gis-antenna-labels';
import type { StoreTaskAction } from 'src/app/services/task-api.service';
import { GisTaskWorkflow, validatePreparedCompute, type ProjectSaveAction, type SimulationTask } from 'src/app/services/gis-task-workflow.service';
import { AlertService } from 'src/app/services/alert.service';
import type { DynamicRange, FieldCardSelectPayload, GoalMode, PlanningModeCommittedEvent, ViewFilters } from 'src/app/features/planner/editing/editor-events';
import type { ObjectCardSelectPayload } from 'src/app/features/planner/result/result-sidebar-cards';
import { AntennaService } from 'src/app/services/antenna.service';
import { ResourceCatalogService } from 'src/app/services/resource-catalog.service';
import { AuthService } from 'src/app/services/auth.service';
import { ModelToolIconService } from 'src/app/services/model-tool-icon.service';
import type { ExistingBsSettingsConfirmPayload } from 'src/app/models/existing-bs-settings.helper';
import {
  applyExistingBsSettings, applySceneRisSettings, applyZonePathLossSettings, readZonePathLossSettings, SceneAntennaSettings,
  type AntennaSettingsConfirmPayload, type IntelligentPanelSettingsConfirmPayload, type ZonePathlossConfirmPayload,
} from 'src/app/features/planner/field/device-settings';

import {
  getRayTracingOutput,
  isRayTracingOutputAvailable,
  type ComputeEngineMode,
  type ResultProtocolKey,
} from 'src/app/utils/result-payload.util';
import {
  ProjectNetworkType,
} from 'src/app/utils/default-path-loss-model.util';
import { prepareObstacleSettingsTarget, type ObstacleSettingsChange } from 'src/app/features/planner/field/obstacle-settings';
import { ObstacleMasterService } from 'src/app/services/obstacle-master.service';

import {
  HM_COVERAGE_COVERED_COLOR,
  HM_COVERAGE_UNCOVERED_COLOR,
  ResultHeatmapData,
} from 'src/app/features/planner/result/result-heatmap-data';
import { ReportExportService } from 'src/app/features/planner/result/report/report-export.service';

import type { ReportSceneCapture } from 'src/app/features/planner/scene/report-scene-capture';

@Component({
  standalone: true,
  imports: [TranslateModule, PlannerPanelsModule, TopBarModule, GisContextMenuComponent],
  selector: 'app-edit-scene',
  templateUrl: './EditScene.component.html',
  styleUrls: ['./EditScene.component.scss'],
  providers: [
    BaseTaskPayloadBuilder,
    GisTaskWorkflow,
    FieldDomainStoreService,
    ResultDataService,
    ResultPanelDataSource,
    ReportExportService,
    MapCoordinateService,
    MapPreviewService,
    MapGeneratorService,
  ],
})
export class EditSceneComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly language = inject(TranslationService);
  @ViewChild('renderCanvas', { static: false })
  renderCanvas!: ElementRef<HTMLCanvasElement>;

  @ViewChild('babylonHost', { static: false }) babylonHostRef!: ElementRef<HTMLDivElement>;
  @ViewChild('editorCanvasMount', { static: false }) editorCanvasMount!: ElementRef<HTMLDivElement>;
  @ViewChild('plotlyHost', { static: false }) private plotlyHostRef?: ElementRef<HTMLDivElement>;
  @ViewChild('plotlyColorbarHost', { static: false }) plotlyColorbarHostRef?: ElementRef<HTMLElement>;
  @ViewChild(GisContextMenuComponent, { static: true }) private contextMenu?: GisContextMenuComponent;

  /* ================== Services ================== */
  private readonly baseTaskPayloadBuilder = inject(BaseTaskPayloadBuilder);
  private readonly taskWorkflow = inject(GisTaskWorkflow);
  private readonly resourceCatalog = inject(ResourceCatalogService);
  private readonly fieldDomainStore = inject(FieldDomainStoreService);
  private readonly antennaService = inject(AntennaService);
  public readonly auth = inject(AuthService);
  private readonly modelToolIconService = inject(ModelToolIconService);
  private readonly obstacleMasterService = inject(ObstacleMasterService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  /** 目前編輯的專案版本，另存成功後切換至新 ID。 */
  get storedTaskId(): string {
    return this.taskWorkflow.projectTaskId;
  }
  initialSaveFailed = false;
  get projectOperationBusy(): boolean { return this.taskWorkflow.busy; }
  retryInitialSave(): void { void this.projectAutosave.saveIfChanged(); }
  private readonly resultView = new GisResultView();
  private get displayedResultTask() { return this.resultView.task; }
  /** 本版本已存有結果，才可從歷史紀錄開啟。 */
  get historyResultAvailable() { return this.taskWorkflow.hasStoredResult; }
  get isLoadingStoredResult() { return this.taskWorkflow.isRunning('readResult'); }
  onPlanningSnapshotChange(snapshot: Record<string, unknown>): void {
    this.planningGoalSnapshot = snapshot;
  }

  // ===== Simulation Result =====
  get sliceHeight() { return this.resultView.slice; }
  get sliceHeightOptions() { return this.resultView.slices; }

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

  // ===== [Step2A][Registry] Scene Object Registry =====
  private readonly sceneObjectRegistry = new GisSceneObjects(
    entry => entry.itemId !== 'das_antenna' || this.projectSettings.allowsPlacement('das_antenna'),
  );
  private readonly radioPlacement = new GisRadioScenePlacement(this.fieldDomainStore, this.sceneObjectRegistry);
  get planningAntennas() { return this.radioPlacement.planningAntennas; }
  private readonly obstacleScene = new GisObstacleScene(this.fieldDomainStore, this.sceneObjectRegistry, () => ({
    scene: this.scene,
    floor: this.floorMesh,
    origin: () => this.getSceneFieldOrigin(),
    buildingsRoot: this.committedMapData?.buildingsRoot as TransformNode | undefined,
    attachedMesh: this.sceneRuntime.gizmos?.attachedMesh,
    reattachBuilding: building => this.selectionVisuals.attachGizmo(building),
  }));
  private readonly sceneTaskMeasurements = new GisSceneTaskMeasurements(this.obstacleScene, this.sceneObjectRegistry, () => ({
    scene: this.scene, floor: this.floorMesh, origin: this.getSceneFieldOrigin(),
  }));
  private readonly sceneEditing = new GisSceneEditing(this.fieldDomainStore, this.sceneObjectRegistry, this.obstacleScene);
  private readonly fieldSceneSync = new GisFieldSceneSync(this.fieldDomainStore, this.sceneObjectRegistry, this.obstacleScene);

  // ===== [AntennaLabel][MVP] =====
  private readonly sceneLabels = new GisAntennaLabels(
    this.sceneObjectRegistry, this.obstacleScene, this.language.instant,
  );
  get showCustomZoneAnalysisTab(): boolean {
    const snapshot = this.fieldDomainStore.snapshot;
    return (snapshot?.zones?.length ?? 0) > 0 || (snapshot?.regionalDivisions?.length ?? 0) > 0;
  }

  get showObserveAnalysisTab(): boolean {
    const snapshot = this.fieldDomainStore.snapshot;
    return (snapshot?.observes?.length ?? 0) > 0 || (snapshot?.subfields?.length ?? 0) > 0;
  }

  get hasTerminals(): boolean { return this.sceneObjectRegistry.hasCategory('ue'); }
  get hasAntennas(): boolean { return this.sceneObjectRegistry.hasCategory('existingBs'); }
  get hasObserveZones(): boolean { return this.sceneObjectRegistry.hasCategory('observe'); }
  get hasCustomRegions(): boolean { return this.sceneObjectRegistry.hasCategory('zone'); }
  get hasObstacles(): boolean { return this.sceneObjectRegistry.hasCategory('obstacle'); }

  get analysisSubfields(): any[] {
    return this.fieldDomainStore.snapshot?.subfields ?? [];
  }
  private readonly sceneTargets = new GisSceneTargets(this.fieldDomainStore, this.sceneObjectRegistry, () => this.scene, {
    gpsAnchor: () => this.projectSettings.gpsAnchor,
    obstacles: this.obstacleScene,
  });
  private readonly selectionVisuals: GisSceneSelection = new GisSceneSelection({
    scene: () => this.scene,
    floor: () => this.floorMesh,
    heatmap: () => this.heatmapPlane,
    registeredOwner: target => this.sceneObjectRegistry.resolveOwner(this.scene, target),
    isHeatmapMesh: target => isGisHeatmapPlaneMesh(target),
  }, {
    runtime: () => this.sceneRuntime,
    canEdit: () => this.isEditMode(),
    origin: () => this.getSceneFieldOrigin(),
    objects: this.sceneObjectRegistry,
    editing: this.sceneEditing,
    obstacles: this.obstacleScene,
    fieldSync: this.fieldSceneSync,
    selectPanelRow: rowId => {
      const row = this.fieldDomainStore.snapshot.existingBs.find(item => item.id === rowId);
      this.selectedContextRowId = rowId;
      this.selectedFieldCard = row ? { kind: 'existingBs', sectionId: 'existingBs', rowId } : null;
      this.cdr.markForCheck();
    },
    clearPanelSelection: () => {
      this.selectedFieldCard = null;
      this.selectedContextRowId = null;
    },
    clearAntennaHover: () => this.sceneLabels.hover(null),
  });

  get antennaLabels() { return this.sceneLabels.labels; }

  openSaveConfirm(source: 'banner' | 'edit-file'): void {
    const scene = this.scene;
    if (!scene || this.loading) return;
    void this.taskWorkflow.runEditorOperation('save', async signal => {
      let existingTaskNames: string[];
      try {
        existingTaskNames = await this.taskWorkflow.readExistingProjectNames(this.auth.getUserId(), this.auth.getSessionInfo(), signal);
      } catch (error) {
        if (!signal.aborted && this.scene === scene) {
          console.error('[GIS tasks] load project names failed');
          this.alertService.error('無法查詢專案名稱，請稍後再試。');
        }
        return;
      }
      if (signal.aborted || this.scene !== scene) return;

      let taskName: string;
      let rename = false;
      if (source === 'edit-file') {
        const result = await firstValueFrom(this.alertService.saveProjectWithRename(this.resolveCurrentTaskName(), existingTaskNames, signal, !!this.storedTaskId && !this.historyResultAvailable));
        if (!result?.confirmed) return;
        taskName = result.taskName.trim();
        rename = result.rename;
      } else {
        const confirmed = await firstValueFrom(this.alertService.question('是否要儲存目前規劃內容？', signal));
        if (!confirmed) return;
        taskName = this.resolveCurrentTaskName();
      }
      if (signal.aborted || this.scene !== scene) return;

      const { action, duplicate } = this.taskWorkflow.planSave(taskName, existingTaskNames);
      if (duplicate) {
        this.alertService.error('專案名稱重複，請修改名稱後再儲存。');
        return;
      }
      await this.saveCurrentTask(rename && action === 'storeAsNew' ? 'rename' : action, taskName, signal);
    });
  }

  private resolveCurrentTaskName(): string {
    return this.projectTasks.taskName;
  }

  private onProjectSaved(action: StoreTaskAction, taskName: string): void {
    this.initialSaveFailed = false;
    const name = this.projectSettings.rename(taskName);
    if (name) {
      this.sceneName = name;
      this.restoreCoordInputMode();
    }
    if (action === 'storeAsNew' || action === 'storeAsCopy') this.resultView.task = null;
  }

  private async executeStoreTask(action: ProjectSaveAction, taskNameOverride?: string, signal?: AbortSignal): Promise<string> {
    const taskName = (taskNameOverride ?? this.resolveCurrentTaskName()).trim();
    const saved = await this.projectTasks.save(action, taskName, signal);
    if (!signal?.aborted && !this.taskWorkflow.signal.aborted) this.onProjectSaved(saved.action, taskName);
    return saved.taskId;
  }

  private async saveCurrentTask(action: ProjectSaveAction, taskName: string, signal: AbortSignal): Promise<void> {
    try {
      await this.executeStoreTask(action, taskName, signal);
      if (signal.aborted || !this.scene) return;
      this.alertService.success('儲存成功！');
    } catch (error) {
      if (signal.aborted || !this.scene) return;
      console.error('[SaveTask] error', { action });
      this.alertService.error(error instanceof TaskInputError ? error.message : '儲存失敗，請稍後再試。');
    }
  }

  confirmStoreResult(): void {
    void this.storeCurrentResult(true);
  }

  private confirmForCurrentProject(message: string, receive: (confirmed: boolean) => void): void {
    const scene = this.scene;
    if (!scene) return;
    const projectId = this.storedTaskId;
    const signal = this.taskWorkflow.signal;
    this.alertService.question(message, signal).subscribe(confirmed => {
      if (signal.aborted || this.scene !== scene || this.storedTaskId !== projectId) return;
      receive(confirmed);
    });
  }

  private async storeCurrentResult(confirm = false): Promise<void> {
    const scene = this.scene;
    if (!scene || this.isEditMode()) return;
    const projectId = this.storedTaskId;
    const task = this.displayedResultTask;
    await this.taskWorkflow.runEditorOperation('storeResult', async signal => {
      const isCurrent = () => !signal.aborted && this.scene === scene && this.storedTaskId === projectId &&
        this.displayedResultTask === task && !this.isEditMode();
      if (confirm && !await firstValueFrom(this.alertService.question('是否儲存運算結果？', signal))) return;
      if (!isCurrent()) return;
      if (!task) {
        this.alertService.error('儲存結果失敗：找不到已完成的運算任務');
        return;
      }
      try {
        await this.taskWorkflow.storeResult(task, this.auth.getUserId(), signal);
        if (!isCurrent()) return;
        this.alertService.success('運算結果儲存成功。');
      } catch (error) {
        if (!isCurrent()) return;
        console.error('[StoreResult] error');
        const failure = error as { status?: number; error?: unknown };
        const details = typeof failure.error === 'string' ? failure.error : JSON.stringify(failure.error ?? {});
        const partial = /ray[ _-]?tracing|射線追蹤/i.test(details) &&
          /(?:path[ _-]?loss|路徑損耗).{0,32}(?:已存|已儲存|stored|saved|succeeded)/i.test(details);
        const message = failure.status === 404 || failure.status === 422
          ? '運算結果或輸入已過期，請重新運算後再儲存。'
          : failure.status === 500 && partial
            ? '路徑損耗已儲存，射線追蹤尚未儲存。請在下次運算前重試本輪儲存。'
            : failure.status === 500 ? '儲存結果失敗，服務內部錯誤，請稍後再試。' : '儲存結果失敗，請稍後再試。';
        this.alertService.error(message);
      }
    });
  }

  private readonly glbExporter = inject(GlbSceneExportService);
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

    try {
      const file = await this.glbExporter.exportProject(scene, 'gis', this.fieldSettingsState.projectName || this.sceneName);
      if (this.scene !== scene) return;
      this.glbExporter.download(file);
      this.lastExportedGlbFileName = file.fileName;
      this.alertService.success('GLB 匯出成功');
    } catch (err) {
      console.error('[Export] GLB failed', err);
      this.alertService.error('GLB 匯出失敗，請稍後再試');
    } finally {
      this.isExportingGlb = false;
    }
  }

  private resolveContextMenuTarget() {
    return this.sceneTargets.resolve(this.selectionVisuals.activeOwner() ?? this.selectionVisuals.menuOwner, this.selectionVisuals.selectedMesh);
  }

  get isPlaceableContextMenu(): boolean {
    const kind = this.resolveContextMenuTarget().kind;
    return kind === 'candidateBs' || kind === 'candidateRis';
  }

  getContextMenuDisplayId(fallback = this.resolveContextMenuTarget().displayId): string {
    const displayId = this.sceneEditing.propertyTarget?.displayId;
    if (this.isPropertiesMode && displayId) return displayId;
    return fallback;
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

    const owner = this.sceneTargets.forFieldCard(kind, rowId);
    if (!owner) {
      console.warn('[FieldCardSelect] owner not found', payload);
      return;
    }

    this.selectedFieldCard = payload;
    this.selectedContextRowId = rowId;
    this.selectionVisuals.selectFieldOwner(owner);
  }

  /** 場域面板幾何欄位變更：標記該 row 需套用至場景（避免載入/點選時誤重建建物） */
  onObstacleGeometryEdit(rowId: string): void {
    if (!rowId) return;
    this.obstacleScene.markGeometryEdited(rowId);
  }

  readonly writeFieldObstacle = (row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void => {
    this.obstacleScene.updateFieldRow(row, patch);
  };

  clearCurrentSelection(): void {
    this.selectionVisuals.clearFieldSelection();
  }

  onObjectCardSelect(payload: ObjectCardSelectPayload): void {
    const owner = this.sceneTargets.forResultCard(payload, this.resultView.result?.input);
    if (!owner) {
      console.warn('[ObjectCardSelect] owner not found', payload);
      return;
    }
    this.selectionVisuals.togglePin(owner);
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

  onConfirmExistingBsSettings(payload: ExistingBsSettingsConfirmPayload): void {
    applyExistingBsSettings(this.fieldDomainStore, payload);
    this.closeExistingBsSettings();
  }

  openZonePathLoss(rowId?: string): void {
    const effectiveRowId = rowId ?? this.selectedContextRowId ?? null;
    const { rows, defaultModelId } = readZonePathLossSettings(this.fieldDomainStore, this.fieldSettingsState, effectiveRowId);
    this.zonePathLossDefaultModelId = defaultModelId;
    this.zonePathLossRows = rows;
    if (!rows.length) {
      const resolved = this.resolveContextMenuTarget();
      if (resolved.kind === 'zone' && resolved.row) this.zonePathLossRows = [resolved.row];
    }
    this.zonePathLossOpen = true;
    if (!this.zonePathLossRows.length) {
      console.warn('[ZonePathLoss] no zone rows available for modal', { effectiveRowId, zonesCount: rows.length });
    }
  }

  closeZonePathLoss(): void {
    this.zonePathLossOpen = false;
  }

  onConfirmZonePathLoss(payload: ZonePathlossConfirmPayload[]): void {
    applyZonePathLossSettings(this.fieldDomainStore, payload);
    this.closeZonePathLoss();
  }

  openObjectSettings(row: ObstacleFieldRow, building = false): void {
    this.objectSettingsTarget = prepareObstacleSettingsTarget(row, building);
    this.objectSettingsOpen = true;
  }

  closeObjectSettings(): void {
    this.objectSettingsOpen = false;
    this.objectSettingsTarget = null;
  }

  onConfirmObjectSettings(change: ObstacleSettingsChange): void {
    this.onLiveObjectSettingsChange(change);
    this.closeObjectSettings();
  }

  onLiveObjectSettingsChange(change: ObstacleSettingsChange): void {
    if (this.objectSettingsTarget) {
      this.objectSettingsTarget = this.obstacleScene.applySettings(this.objectSettingsTarget, change);
    }
  }

  openAntennaSettings(row: ExistingBsFieldRow | CandidateBsFieldRow, antennaNo = 0): void {
    const view = this.sceneAntennaSettings.read(row, antennaNo);
    this.antennaSettingsAntennaNo = view.number;
    this.antennaSettingsTarget = view.row;
    this.antennaSettingsVariant = view.variant;
    this.antennaSettingsOpen = true;
  }

  closeAntennaSettings(): void {
    this.antennaSettingsOpen = false;
    this.antennaSettingsTarget = null;
  }

  onConfirmAntennaSettings(payload: AntennaSettingsConfirmPayload): void {
    this.sceneAntennaSettings.apply(payload, this.antennaSettingsAntennaNo);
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

  onConfirmRisSettings(payload: IntelligentPanelSettingsConfirmPayload): void {
    applySceneRisSettings(this.fieldDomainStore, payload);
    this.closeRisSettings();
  }

  // ===== [RIGHT_CLICK_MENU:ACTIONS] =====
  // Purpose: Handle context menu actions
  // ======================================
  onMenuAction(action: string): void {
    if (!this.isEditMode()) return;
    this.contextMenu?.close();
    if (!this.selectionVisuals.selectedMesh && action !== 'delete' && action !== 'duplicate') return;

    switch (action) {
      case 'enterScaleEdit': {
        if (this.stage !== 'edit') break;
        const target = this.selectionVisuals.menuOwner ?? this.selectionVisuals.activeOwner();
        if (!target) return;
        this.selectionVisuals.startGizmo(target);
        break;
      }
      case 'delete': {
        const owner = this.selectionVisuals.actionOwner();
        if (!owner) break;
        const target = this.resolveContextMenuTarget();
        const row = target.row;
        const name = row?.category === 'existingBs'
          ? this.language.instant(isWifiExistingBsProtocol(row.protocol) ? 'AP {{id}}' : '基站 {{id}}', {id: row.seq})
          : row?.category === 'intelligentPanel' || row?.category === 'candidateRis'
            ? 'RIS ' + row.seq
            : this.sceneTargets.displayName(owner);
        this.confirmForCurrentProject(this.language.instant('確定要刪除「{{name}}」嗎？', { name }), ok => {
          if (ok) this.deleteSceneObjectByOwner(owner);
        });
        break;
      }
      case 'duplicate': {
        const owner = this.selectionVisuals.actionOwner();
        if (owner) this.duplicateSceneObjectByOwner(owner);
        break;
      }
      case 'bsParams': {
        const row = this.sceneTargets.existingStation(this.resolveContextMenuTarget().rowId);
        if (row) this.openExistingBsSettings(row);
        return;
      }
      case 'antennaParams':
      case 'addAntenna': {
        const { rowId } = this.resolveContextMenuTarget();
        const add = action === 'addAntenna';
        const row = add ? this.sceneTargets.existingStation(rowId) : this.sceneTargets.stationForAntennaSettings(rowId);
        if (row) this.openAntennaSettings(row, add ? this.sceneAntennaSettings.reserveNumber(row.id) : 0);
        return;
      }
      case 'risParams': {
        const row = this.sceneTargets.risForSettings(this.resolveContextMenuTarget().rowId);
        if (row) this.openRisSettings(row);
        return;
      }
      case 'rxPower': {
        const { rowId } = this.resolveContextMenuTarget();
        this.rightPanelType = 'field';
        this.selectedContextRowId = rowId;
        this.pendingSettingsOpenAction = 'ue';
        return;
      }
      case 'zonePathLossModel':
        this.selectedContextRowId = this.resolveContextMenuTarget().rowId;
        this.openZonePathLoss(this.selectedContextRowId ?? undefined);
        return;
      case 'material': {
        const target = this.resolveContextMenuTarget();
        const row = this.sceneTargets.obstacleForSettings(target);
        if (row) this.openObjectSettings(row, target.isBuildingObstacle);
        return;
      }
      case 'properties':
        this.openPropertiesPanel();
        return;
    }
    this.closeContextMenu();
  }

  private openPropertiesPanel(): void {
    const { row, rowId, displayId, kind } = this.resolveContextMenuTarget();
    this.selectionVisuals.beginProperties({ rowId: row?.id ?? rowId, displayId, kind });
    this.contextMenu?.openProperties();
  }

  onMenuHeaderClose(): void {
    if (this.isPropertiesMode && this.sceneEditing.propertyRow()?.category === 'intelligentPanel') {
      this.cancelChanges();
      return;
    }
    this.closeContextMenu();
  }

  private openContextMenuFromScenePointer(): void {
    if (!this.scene || !this.isEditMode() || !this.selectionVisuals.openContextTarget()) return;

    this.contextMenu?.openAtScenePointer(this.scene.pointerX, this.scene.pointerY);
  }

  // ===== [RIGHT_CLICK_MENU:STATE_CLEANUP] =====
  // Purpose: Close menu and sync Gizmo state
  // ==========================================
  closeContextMenu(): void {
    this.contextMenu?.close();
    this.selectionVisuals.closeContextSelection();
  }

  private deleteSceneObjectByOwner(target: TransformNode | null | undefined): void {
    if (!this.selectionVisuals.remove(target)) return;
    this.contextMenu?.close();
  }

  // ===== [PROPERTIES:TRANSACTION] =====
  // Purpose: Confirm or cancel property changes
  // ==========================================
  confirmChanges(): void {
    if (!this.isEditMode()) return;
    this.closeContextMenu();
  }

  cancelChanges(): void {
    if (!this.isEditMode()) return;
    this.sceneEditing.restoreTransformSnapshot();
    this.closeContextMenu();
  }

  get propertiesCoordKey(): string {
    return this.readPropertiesRelative().key;
  }

  /** 參數調整鎖定的是障礙物時，尺寸與場域障礙物資訊同一列資料。 */
  get propertiesObstacleRow(): ObstacleFieldRow | null {
    return this.isPropertiesMode ? this.sceneEditing.obstaclePropertyRow() : null;
  }

  onPropertiesYawChange(value: number): void {
    if (this.isEditMode()) this.sceneEditing.editPropertyYaw(value);
  }

  onPropertiesObstacleMetric(
    key: ObstacleMenuMetric,
    value: number
  ): void {
    if (!this.isEditMode()) return;
    const row = this.propertiesObstacleRow;
    if (row) this.obstacleScene.editPropertyMetric(row, key, Number(value));
  }

  onPropertiesCoordinateChange(position: RelativeMeters): void {
    if (!this.isEditMode()) return;
    this.selectionVisuals.editPropertyPosition(this.findPropertiesFieldRow(), position, this.isPropertiesMode);
  }

  private findPropertiesFieldRow() {
    if (this.isPropertiesMode) return this.sceneEditing.propertyRow();
    const resolved = this.resolveContextMenuTarget();
    const rowId = resolved.row?.id ?? resolved.rowId;
    return this.sceneEditing.propertyRow(typeof rowId === 'string' ? rowId : null);
  }

  private readPropertiesRelative() {
    return this.sceneEditing.readPropertyPosition(this.findPropertiesFieldRow(), this.getPropertiesEditMesh(), this.floorMesh);
  }

  private getPropertiesEditMesh(): AbstractMesh | null {
    return this.sceneEditing.propertyMesh(this.isPropertiesMode, this.selectionVisuals.selectedMesh);
  }

  updateMeshTransform(property: ManualGisTransform, value: number): void {
    try {
      this.selectionVisuals.editPropertyTransform(property, value, this.isPropertiesMode);
    } catch (error) {
      console.error('[updateMeshTransform] Error updating mesh:', error);
    }
  }

  // ===== [CANVAS_CLICK:HANDLER] =====
  // Purpose: Close menu when clicking outside (disabled in properties mode)
  // ====================================
  onCanvasClick(): void {
    if (this.isEditMode() && this.isMenuVisible && !this.isPropertiesMode) this.closeContextMenu();
  }

  onShapeButtonClick(itemId: string): void {
    if (this.stage !== 'edit' || !this.isEditMode()) return;
    if (this.selectionVisuals.editingOwner && !this.placement.isToolActive(itemId)) this.selectionVisuals.exitEditing();
    this.placement.chooseShape(itemId, this.goalMode, this.auth.canUseRis());
  }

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
    { id: 'das_antenna', label: 'Wi-Fi 無線基地台（AP）', icon: 'assets/icons/basestation3Dbtn.png' },
    { id: 'ris_panel', label: '智慧反射面板', icon: 'assets/icons/ris3Dbtn.png' },
    { id: 'antenna_placeable', label: '可放置基站位置', icon: 'assets/icons/candidateBs3Dbtn.png' },
    { id: 'ris_placeable', label: '可放置RIS位置', icon: 'assets/icons/candidateRis3Dbtn.png' }
  ];

  public goalMode: GoalMode = 'simulation';
  get resultExecutionMode(): GoalMode {
    const algorithm = this.resultView.result?.input?.algorithm;
    if (algorithm?.enabled) return algorithm.evaluationFunc ? 'planning' : 'simulation';
    return this.goalMode;
  }
  /** 規劃目標面板會被 *ngIf 卸掉，回來時用這份快照還原，避免跳回模擬模式。 */
  planningGoalSnapshot: Record<string, unknown> | null = null;

  get visibleAntennaShapes() {
    const enableRis = this.auth.canUseRis();
    return this.antennaShapes.filter(shape =>
      !this.projectSettings.placementRestriction(shape.id, 'model', this.goalMode, enableRis));
  }

  public terminalShapes = [{ id: 'phone', label: '行動終端', icon: 'assets/icons/phone3Dbtn.png' }];
  public observeShapes = [{ id: 'observe_rect', label: '觀測區', icon: 'assets/icons/observe.svg' }];
  public zoneShapes = [{ id: 'zone_rect', label: '自訂分區', icon: 'assets/icons/area.svg' }];

  // ===== [B1:RESULT_SERVICE] =====
  public readonly resultService = inject(ResultDataService);

  private isEditMode(): boolean {
    return this.resultService.viewMode() === 'edit';
  }

  // Cache GreasedLine meshes created by drawSignalRays() so we can dispose them when back to edit.

  // Purpose: Keep references to last rendered ray lines for cleanup.
  // =================================

  get isMenuVisible(): boolean { return this.contextMenu?.visible ?? false; }
  get isPropertiesMode(): boolean { return this.contextMenu?.propertiesMode ?? false; }

  readonly readContextMenuView = (): GisContextMenuView => {
    const target = this.resolveContextMenuTarget();
    const subtitle = this.isPropertiesMode || this.selectionVisuals.selectedMesh
      ? this.getContextMenuDisplayId(target.displayId)
      : null;
    if (!this.isPropertiesMode) {
      const accessPoint = target.row?.category === 'existingBs' && isWifiExistingBsProtocol(target.row.protocol);
      const apCandidate = target.row?.category === 'candidateBs' && target.row.pool === 'ap';
      return { kind: target.kind, subtitle: accessPoint ? 'AP ' + target.row?.seq : subtitle, accessPoint, apCandidate, properties: null };
    }

    const mesh = this.getPropertiesEditMesh();
    const { gpsOriginLat, gpsOriginLon, gpsOriginAlt } = this.fieldSettingsState;
    return {
      kind: target.kind,
      subtitle,
      properties: {
        obstacle: this.propertiesObstacleRow,
        omitsSize: this.sceneEditing.omitsPropertySize(),
        omitsRotation: this.sceneEditing.omitsPropertyRotation(),
        position: this.readPropertiesRelative(),
        scale: {
          x: this.sceneEditing.readPropertiesScale(mesh, 'x'),
          y: this.sceneEditing.readPropertiesScale(mesh, 'y'),
          z: this.sceneEditing.readPropertiesScale(mesh, 'z'),
        },
        rotation: {
          x: this.sceneEditing.readPropertiesRotation(mesh, 'x'),
          y: this.sceneEditing.readPropertiesRotation(mesh, 'y'),
          z: this.sceneEditing.readPropertiesRotation(mesh, 'z'),
        },
        yaw: this.sceneEditing.propertyYaw(mesh),
        originLat: gpsOriginLat,
        originLon: gpsOriginLon,
        originAlt: gpsOriginAlt,
        coordinateMode: this.coordInputMode,
      },
    };
  };

  onMenuPropertyChange(change: GisPropertyChange): void {
    switch (change.kind) {
      case 'position': this.onPropertiesCoordinateChange(change.position); break;
      case 'metric': this.onPropertiesObstacleMetric(change.metric, change.value); break;
      case 'yaw': this.onPropertiesYawChange(change.value); break;
      case 'transform': this.updateMeshTransform(change.property, change.value); break;
    }
  }

  /** Field panel card selection; cleared when gizmo detaches. */
  private selectedFieldCard: FieldCardSelectPayload | null = null;

  // ===== [SIMULATION:STATE] =====
  // Purpose: Track simulation progress and results
  // ====================================
  get emptyHeatmap(): boolean { return !this.isEditMode() && this.resultScene.emptyHeatmap; }
  get isSimulationDone(): boolean { return this.resultScene.hasResult; }

  // Purpose: Manage heatmap plane rendering and interaction
  // ============================================
  private get heatmapPlane(): Mesh | null { return this.heatmapPresentation.plane; }

  get heatmapSliceHeight() { return this.resultView.slice; }
  get heatmapCurrentMode() { return this.resultView.mode; }
  get heatmapMode() { return this.resultView.mode; }
  get coverageThreshold() { return this.resultView.threshold; }
  get showCoverageLegend() {
    return this.isSimulationDone && this.heatmapMode === 'coverage' &&
      !!this.heatmapPresentation.hoverZ && !this.heatmapPresentation.coverageUsesBsId;
  }
  get resultProtocol() { return this.resultView.protocol; }
  get resultProtocolOptions() { return this.resultView.protocols; }
  get bannerDynamicRange(): DynamicRange { return this.resultView.bannerRange; }
  get computeEngineMode() { return this.resultView.engine; }

  get showRayTracingBannerOption(): boolean {
    return this.auth.canUseRayTracing();
  }

  get rayTracingResultAvailable(): boolean {
    const result = this.resultView.result;
    return isRayTracingOutputAvailable(result);
  }

  get rayTracingDisabledHint(): string {
    return '此任務無射線追蹤結果';
  }

  get rayTracingOutputForPanel(): Record<string, unknown> | null {
    return getRayTracingOutput(this.resultView.result);
  }

  // ===== PDF report =====
  private readonly reportExport = inject(ReportExportService);
  private readonly reportPanelData = inject(ResultPanelDataSource);
  private reportSceneCapture?: ReportSceneCapture;
  private readonly resultRays = new GisResultRays();
  reportGenerating = false;
  reportProgressText = '';

  private async getReportSceneCapture(): Promise<ReportSceneCapture> {
    const { ReportSceneCapture } = await import('src/app/features/planner/scene/report-scene-capture');
    return (this.reportSceneCapture ??= new ReportSceneCapture());
  }

  async onDownloadReport(): Promise<void> {
    if (this.reportGenerating) return;
    const result = this.resultView.result;
    if (!result) {
      this.alertService.error('尚無運算結果，無法產生報告');
      return;
    }

    this.reportGenerating = true;
    try {
      await exportGisProjectReport(this.reportExport, () => this.getReportSceneCapture(), {
        result, protocols: this.resultView.protocols,
        projectName: this.resolveCurrentTaskName(),
        rayTracingAllowed: this.auth.canUseRayTracing(),
        panelDataSource: this.reportPanelData,
        selection: {
          protocol: this.resultProtocol,
          network: this.fieldSettingsState.networkType,
          executionMode: this.resultExecutionMode,
          analysisSubfields: this.analysisSubfields,
          planningSnapshot: this.planningGoalSnapshot,
          suggestedInstalls: this.suggestedInstalls(),
          coordInputMode: this.coordInputMode,
          gpsOriginLat: this.fieldSettingsState.gpsOriginLat,
          gpsOriginLon: this.fieldSettingsState.gpsOriginLon,
          gpsOriginAlt: this.fieldSettingsState.gpsOriginAlt,
          rayTracingOutput: this.rayTracingOutputForPanel,
        },
        dimensions: { length: this.fieldSettingsState.length, width: this.fieldSettingsState.width, sliceHeight: this.sliceHeight },
        obstacles: this.fieldDomainStore.snapshot.obstacles,
        measureObstacle: row => this.sceneTaskMeasurements.obstacle(row),
        gpsAnchor: this.projectSettings.gpsAnchor,
        scene: {
          scene: this.scene, floor: this.floorMesh, objects: this.sceneObjectRegistry,
          readFilters: () => this.viewFilters, liveOverlays: () => [this.heatmapPlane, ...this.resultRays.meshes],
        },
      }, ratio => this.setReportProgress(ratio));
    } catch (error) {
      console.error('[Report] generation failed');
      this.alertService.error('報告產生失敗，請稍後再試');
    } finally {
      this.reportGenerating = false;
      this.reportProgressText = '';
      if (this.scene) this.cdr.detectChanges();
    }
  }

  private setReportProgress(ratio: number): void {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    this.reportProgressText = this.language.instant('產生中 {{progress}}%', { progress: pct });
    this.cdr.detectChanges();
  }

  private readonly heatmapPresentation = new GisHeatmapPresentation();
  private readonly heatmapHover = new GisHeatmapHover(
    this.heatmapPresentation,
    () => ({
      active: this.isSimulationDone && !this.isEditMode(),
      mode: this.resultView.mode, engine: this.computeEngineMode, protocol: this.resultProtocol, coordInputMode: this.coordInputMode,
      coverageThreshold: this.resultView.threshold, displayedSlice: this.heatmapPresentation.displayedSlice,
      result: this.resultView.result,
      input: this.resultView.result?.input,
      field: this.fieldDomainStore.snapshot, origin: this.getSceneFieldOrigin(), gpsAnchor: this.projectSettings.gpsAnchor,
      selection: this.resultHeatmapData(),
    }),
    mesh => this.sceneTargets.forHeatmapHover(mesh),
    state => this.publishHeatmapTooltip(state),
    this.language.instant,
  );

  readonly coveredColor = HM_COVERAGE_COVERED_COLOR;
  readonly uncoveredColor = HM_COVERAGE_UNCOVERED_COLOR;

  private resultHeatmapData(protocol: ResultProtocolKey = this.resultProtocol): ResultHeatmapData {
    return this.resultView.selection(protocol);
  }

  onResultProtocolChange(protocol: string): void {
    this.resultScene.selectProtocol(protocol);
  }

  onComputeEngineModeChange(mode: ComputeEngineMode): void {
    this.resultScene.selectEngine(mode, this.showRayTracingBannerOption);
  }

  // Purpose: Interactive tooltip display (signal-backed for reliable CD on pointer moves)
  // ============================================
  readonly heatmapTooltip = signal(initialHeatmapTooltip());

  // Purpose: Resolution mode for Plotly heatmap pipeline (Phase 0)
  // ====================================
  private heatmapResolutionMode: 'preview' | 'standard' | 'detail' = 'preview';

  // ===== [DEV:DEBUG_CONTROLS] =====
  // Purpose: Dev-only keyboard handler for resolution mode switching
  // ====================================

  // ===== [UI][StartCompute:CAN_START] =====
  // Used by template: disable "Start Compute" when it cannot run.
  canStartCompute(): boolean {
    const availability = this.computeAvailability();
    return availability === 'ready' || availability === 'needs-terminal';
  }

  private computeAvailability() {
    return this.taskWorkflow.computeAvailability({
      editing: !!this.scene && !this.loading && this.isEditMode(),
      showingComputeDialog: this.computeLoading,
      hasStation: () => this.goalMode === 'planning' || this.sceneTaskMeasurements.hasSimulationAntenna(this.scene),
      rayTracing: this.goalMode === 'simulation' && this.auth.canUseRayTracing(),
      terminals: this.fieldDomainStore.snapshot.ueList.length,
    });
  }

  get startComputeHint(): string {
    switch (this.computeAvailability()) {
      case 'busy': return '目前有作業進行中';
      case 'no-station':
        if (this.fieldSettingsState.networkType === 'WiFi') return '請先放置至少 1 個 AP';
        if (this.fieldSettingsState.networkType === '5G+WiFi') return '請先放置至少 1 個基站或 AP';
        return '請先放置至少 1 個基站';
      case 'needs-terminal': return '射線追蹤模式請先放置至少 1 個行動終端';
      default: return '';
    }
  }

  // -------------------- 開始運算 --------------------
  async onStartCompute(): Promise<void> {
    const availability = this.computeAvailability();
    if (availability === 'needs-terminal') {
      this.alertService.info('射線追蹤模式需放置行動終端，請先放置至少 1 個行動終端');
      return;
    }
    if (availability !== 'ready') return;

    const mode = this.goalMode;
    await this.taskWorkflow.runEditorOperation('compute', async signal => {
      this.resultView.mode = 'sinr';
      try {
        const goal = this.planningGoalSnapshot;
        const noAdditions = mode === 'planning' && goal?.['selectedPlanningMode'] === 'whole' &&
          goal['txCountMode'] === 'manual' && Number(goal['txCountManual']) === 0 &&
          goal['risCountMode'] === 'manual' && Number(goal['risCountManual']) === 0;
        // Validate before asking to evaluate only the existing equipment.
        const preview = noAdditions ? await this.projectTasks.prepareForCompute(signal) : undefined;
        if (preview) {
          validatePreparedCompute(preview, true);
          const ok = await firstValueFrom(this.alertService.question('發射源與 RIS 的數量都是 0，這次只評估既有設備，不會新增設備。要繼續嗎？', signal));
          if (!ok || signal.aborted) return;
        }
        this.openComputeLoading();
        const { task, result } = await this.taskWorkflow.compute(
          this.resolveCurrentTaskName().trim(),
          async runSignal => preview ?? this.projectTasks.prepareForCompute(runSignal),
          () => this.auth.getSessionInfo(),
          signal,
          percent => this.computeProgressPercent = percent,
          mode,
        );
        await this.activateResult(result, task, signal);
        if (!signal.aborted) this.closeComputeLoading();
      } catch (error) {
        if (signal.aborted) return;
        console.error('[SIM_API] flow failed');
        const failure = this.taskWorkflow.classifyComputeFailure(error, mode === 'planning');
        if (!this.computeLoading) this.openComputeLoading();
        this.computeStatusUnknown = failure.kind === 'unknown';
        this.showComputeFailure(failure.message && mode === 'planning' ? planningMessage(failure.message, this.language.instant) : failure.message);
      }
    });
  }

// Purpose: Dispose all rendered GreasedLine rays when returning to edit mode.
// Notes:
// - Real ray meshes are stored in __sigRayLineMeshes (p4_renderSingleRay pushes into it).
// - __signalRayMeshes is legacy/extra cache; keep best-effort cleanup but prioritize __sigRayLineMeshes.
// ========================================

  // Purpose: Collect antennas/terminals/blockers from scene.meshes by metadata.type,
  //          but dedupe by top-level root mesh to avoid counting multi-mesh models.
  // =======================================

// Purpose: Compute one link budget for A0->T0 with FSPL + penetration penalties.
// Inputs: scene, antenna mesh, terminal mesh, blockers (meshes)
// Outputs: console logs (hits/fspl/rxDbm)
// Notes: v1 uses per-hit fixed penalties and may over-count if a building has multiple meshes.
// ===================================

// Purpose: Multi-antenna fanout (each antenna -> all terminals)
// Notes:
// - Clears previous rays ONCE per run
// - Reuses existing single-antenna fanout logic
// - Does NOT change ray math / rendering / cache behavior
// =============================================

// Purpose: Remove previously rendered ray line (so we don't accumulate lines).
// =================================

// Purpose: Map rx dBm to heat buckets required by spec.
// Spec: strong(red)=-1.0, mid(yellow/green)=-0.5, weak(blue)=0.0
// =================================
// Purpose: Discrete single-color buckets (no gradient).
// Strong -> Weak: Red -> Orange -> Yellow -> Green
// ======================================

// Purpose: Render one ray (A->T) as GreasedLine, colored by rxDbm.
// =================================

  // -------------------- loading overlay --------------------
  loading = false;
  loadingMessage = '';

  loadingError = false;
  loadingErrorMessage = '';
  computeLoading = false;
  computeStatusUnknown = false;
  computeLoadingError = false;
  computeLoadingErrorMessage = '';

  // [WP6][ANCHOR:T1] Compute loading state (separate from map/building loading)
  computeProgressPercent = 0;

  private openComputeLoading(): void {
    this.computeStatusUnknown = false;
    this.computeProgressPercent = 0;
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

  retryStartCompute(): void {
    this.computeLoadingError = false;
    this.computeLoadingErrorMessage = '';
    this.computeLoading = false;

    queueMicrotask(() => {
      void this.onStartCompute();
    });
  }

  cancelStartCompute(): void {
    this.taskWorkflow.cancelOperation('compute');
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
    return this.historyResultAvailable && !this.taskWorkflow.busy;
  }

  async onOpenStoredResult(): Promise<void> {
    if (!this.canOpenStoredResult()) return;
    const target = this.taskWorkflow.storedResultTarget(this.auth.getUserId(), this.auth.getSessionInfo(), this.resultView.result);
    if (!target) {
      this.alertService.error('無法載入運算結果：缺少 taskId 或 sessionId。');
      return;
    }
    const scene = this.scene;
    if (!scene) return;

    await this.taskWorkflow.runEditorOperation('readResult', async signal => {
      this.setLoading(true, '載入運算結果...');
      try {
        const result = await this.taskWorkflow.readStoredResult(target, signal);
        if (signal.aborted || this.scene !== scene) return;
        await this.activateResult(result, {
          taskId: target.taskId, sessionId: target.sessionId, taskName: this.resolveCurrentTaskName(),
        }, signal);
      } catch (error: any) {
        if (signal.aborted || this.scene !== scene) return;
        console.error('[HistoryResult] load failed');
        this.alertService.error(plannerErrorText(error?.error?.msg ?? error, '載入運算結果失敗，請稍後再試。'));
      } finally {
        if (this.scene === scene) this.setLoading(false);
      }
    });
  }

  onBackToNewProject(): void {
    this.router.navigate(['/project/new']);
  }

  // -------------------- Two-stage workflow state --------------------
  stage: 'edit' = 'edit';

  get committedMapData() { return this.projectOpen.assets; }

  sceneName: string = '工研院';
  location: string = '戶外';

  private readonly projectSettings = new GisProjectSettings();
  private readonly projectTasks = new GisProjectTasks({
    settings: this.projectSettings,
    field: this.fieldDomainStore,
    catalog: this.resourceCatalog,
    sync: this.fieldSceneSync,
    measurements: this.sceneTaskMeasurements,
    workflow: this.taskWorkflow,
    builder: this.baseTaskPayloadBuilder,
    readEditor: () => ({
      sceneName: this.sceneName,
      sessionId: this.auth.getSessionInfo(),
      goalMode: this.goalMode,
      planningSettings: this.planningGoalSnapshot,
    }),
  });
  private readonly projectAutosave = new GisProjectAutosave({
    tasks: this.projectTasks,
    workflow: this.taskWorkflow,
    readEditor: () => ({
      mounted: !!this.scene,
      loading: this.loading,
      editing: this.isEditMode(),
      dragging: !!this.selectionVisuals.gestures.activeOwner,
      networkChangePending: this.projectSettings.networkChangePending,
    }),
    readSession: () => ({ userId: this.auth.getUserId(), sessionId: this.auth.getSessionInfo() }),
    saved: (action, name) => this.onProjectSaved(action, name),
    duplicateName: () => this.alertService.error('自動儲存失敗，專案名稱重複。'),
    failed: error => {
      console.error('[Autosave] error');
      if (!this.storedTaskId) {
        this.initialSaveFailed = true;
        return;
      }
      this.alertService.error(error instanceof TaskInputError ? error.message : '自動儲存失敗，將於下次自動重試。');
    },
  });
  get committedMapMeta() { return this.projectSettings.map; }
  get fieldSettingsState() { return this.projectSettings.field; }

  /** 座標輸入與結果頁顯示共用。相對座標為 x,y,z（公尺）；經緯度另顯示高度（公尺）。 */
  coordInputMode: CoordInputMode = 'relative';

  //---------------------左右工具欄--------------------
  // 用途：接收 LeftSidebar 的 toolChange（Edit/Result 共用），並在 charts 時生成圖表 options
  handleLeftToolChange(tool: LeftToolType): void {
    this.leftToolType = tool;
  }

  handleRightPanelChange(panel: RightPanelType): void {
        this.rightPanelType = panel;
  }

  // -------------------- Babylon --------------------
  private readonly sceneRuntime = new GisSceneRuntime();
  private readonly heatmapDiagnostics = new GisHeatmapDiagnostics(() => this.coord, () => ({
    scene: this.scene, floor: this.floorMesh, mapBounds: this.committedMapMeta?.bbox,
    baseStations: this.fieldDomainStore.snapshot.existingBs,
    cellSize: this.heatmapPresentation.displayedCellSize, displaySlice: this.heatmapPresentation.displayedSlice, sliceHeight: this.heatmapSliceHeight,
    hoverMeta: this.heatmapPresentation.hoverMeta, hoverZ: this.heatmapPresentation.hoverZ,
  }));
  private readonly suggestedMarkers = new GisSuggestedInstalls(this.sceneRuntime, this.sceneObjectRegistry, picks => this.suggestedInstalls.set(picks), this.language.instant);
  private readonly resultScene = new GisResultScene(this.resultView, this.heatmapPresentation, this.heatmapHover, {
    rays: this.resultRays, suggested: this.suggestedMarkers, diagnostics: this.heatmapDiagnostics,
    objects: this.sceneObjectRegistry,
  }, {
    surface: () => ({
      scene: this.scene, floor: this.floorMesh, host: this.plotlyHostRef?.nativeElement,
      colorbar: this.plotlyColorbarHostRef?.nativeElement, editing: this.isEditMode(),
    }),
    field: () => this.fieldDomainStore.snapshot,
    localResolution: () => this.heatmapResolutionMode,
    rayLocation: () => {
      const location = this.scenePlacementContext();
      return location && {
        ...location, gpsAnchor: this.projectSettings.gpsAnchor, bbox: this.committedMapMeta?.bbox,
        originAltitude: this.fieldSettingsState.gpsOriginAlt,
      };
    },
    suggestions: () => ({
      planning: this.resultExecutionMode === 'planning',
      field: this.fieldDomainStore.snapshot, gpsAnchor: this.projectSettings.gpsAnchor,
      showBs: this.viewFilters.showSuggestedBsInstalls !== false,
      showRis: this.viewFilters.showSuggestedRisInstalls !== false,
    }),
    publishResult: result => this.resultService.setResultData(result as ResultApiResponse),
    updateView: () => this.cdr.detectChanges(),
  });
  get engine(): Engine | null { return this.sceneRuntime.engine; }
  get scene(): Scene | null { return this.sceneRuntime.scene; }
  private readonly projectOpen = new GisProjectOpen();
  private readonly pageKeydownHandler = (e: KeyboardEvent): void => {
    if (!this.isEditMode() || e.key !== 'Escape' || this.isPropertiesMode) return;
    if (this.isMenuVisible) {
      this.closeContextMenu();
      return;
    }
    if (this.selectionVisuals.editingOwner) this.selectionVisuals.exitEditing();
  };
  get fpsCamera(): UniversalCamera | null { return this.sceneRuntime.camera?.camera ?? null; }

  get placementActive(): boolean { return this.placement.isArmed; }

  isPlacementToolActive(itemId: string): boolean { return this.placement.isToolActive(itemId); }

  // -------------------- Spawn defaults (Phase 4/5) --------------------
  // 先 hardcode，之後再參數化

  /** 可放置標記近看約 1.6 m，遠看跟基站同一套放大。 */

  // 角度校正（若模型倒下，常見是 X 軸 +90°）
  // 若你調完發現反而更怪，把 X 改回 0 即可

  // -------------------- End defaults --------------------

  private readonly placement = new GisPlacement(this.projectSettings, {
    terminal: ({ point, placedOn }) => this.spawnTerminalAt(point, placedOn),
    importedAntenna: ({ point, placedOn }) => this.spawnAntennaAt(point, placedOn),
    das: ({ point, placedOn }) => this.spawnDasAntennaAt(point, placedOn),
    landscape: ({ point, placedOn }, itemId) => this.spawnLandscapeFromTemplate(itemId, point, placedOn),
    antennaMarker: ({ point, placedOn }) => this.spawnBaseStationPlaceableMarkerAt(point, placedOn),
    risMarker: ({ point, placedOn }) => this.spawnRisPlaceableMarkerAt(point, placedOn),
    antenna: ({ point, placedOn }) => this.spawnStandardAntennaProceduralAt(point, placedOn),
    ris: ({ point, placedOn }, isCurrent) => this.spawnRISAt(point, placedOn, isCurrent),
    obstacle: ({ point, placedOn }, itemId) => this.spawnObstaclePrimitiveAt(itemId, point, placedOn),
    region: ({ point, placedOn }, type) => this.spawnRegionBoxAt(type, point, placedOn),
  });

  private scenePlacementContext() {
    const scene = this.scene;
    return scene ? { scene, floor: this.floorMesh, origin: this.getSceneFieldOrigin() } : null;
  }

  private spawnPlaceablePinMarkerAt(markerType: 'antenna_placeable' | 'ris_placeable', point: Vector3, placedOn: GisPlacementSurface): void {
    const location = this.scenePlacementContext();
    if (location) this.radioPlacement.placeCandidate(location, point, placedOn, markerType);
  }

  private get stageModels() { return this.sceneRuntime.models; }
  private get antennaTemplateRoot() { return this.stageModels?.root('antenna') ?? null; }
  private get dasAntennaAssetContainer() { return this.stageModels?.container('das') ?? null; }
  private get terminalTemplateRoot() { return this.stageModels?.root('terminal') ?? null; }
  private get mapleTreeTemplateRoot() { return this.stageModels?.root('tree') ?? null; }

  // Stage B runtime
  get floorMesh(): Mesh | null { return this.projectOpen.assets?.ground ?? null; }

  /** Debug-only marker meshes for building payload reprojection check. Cleared each run. */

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
  private readonly sceneAntennaSettings = new SceneAntennaSettings(this.fieldDomainStore);
  zonePathLossOpen = false;
  zonePathLossRows: any[] = [];
  zonePathLossDefaultModelId: number | null = null;
  objectSettingsOpen = false;
  objectSettingsTarget: ObstacleFieldRow | null = null;
  leftToolType: LeftToolType = null;
  sceneScale = 100;

  // -------------------- Leaflet --------------------

  /* ===== [Patch 5A] Field Domain Store → Scene Sync ===== */

  private duplicateSceneObjectByOwner(target: TransformNode | null | undefined): void {
    if (!target || !this.scene || !this.isEditMode()) return;
    const copy = this.sceneEditing.duplicate(target, {
      scene: this.scene,
      origin: this.getSceneFieldOrigin(),
      sceneScale: this.sceneScale,
      cameraYaw: this.fpsCamera?.rotation.y ?? 0,
    });
    if (!copy) return;
    if (copy.owner instanceof Mesh && copy.antennaLabel) this.registerAntennaLabelForOwner(copy.owner, copy.antennaLabel);
  }

  constructor(
    private mapPreview: MapPreviewService,
    private coord: MapCoordinateService,
    private router: Router,
    private draft: ProjectDraftService,
    private alertService: AlertService,
    ) {

    effect(() => {
      this.language.currentLang;
      untracked(() => {
        if (!this.isEditMode() && this.resultView.result) this.resultScene.refreshSuggested();
      });
    }, { allowSignalWrites: true });
    effect(() => {
      if (this.resultService.viewMode() === 'edit') untracked(() => this.resetResultView());
    }, { allowSignalWrites: true });
  }

  private resetResultView(): void {
    this.projectAutosave.clearResultDraft();
    this.reportExport.cancel();
    this.resultScene.resetToEdit();
  }

  ngOnInit(): void {
        void firstValueFrom(this.obstacleMasterService.getObstacles()).catch((err) => {
      console.warn('[EditScene][ObstacleMaterial] preload failed');
    });
    this.radioPlacement.preloadAntennas(this.antennaService, this.auth.getSessionInfo());
  }

  ngAfterViewInit(): void {
    this.sceneRuntime.prepareEditor({
      field: this.fieldDomainStore,
      editing: this.sceneEditing,
      labels: this.sceneLabels,
      rays: this.resultRays,
      result: this.resultScene,
      selection: this.selectionVisuals,
      targets: this.sceneTargets,
      sync: this.fieldSceneSync,
      diagnostics: this.heatmapDiagnostics,
      placement: this.placement,
      radio: this.radioPlacement,
      measurements: this.sceneTaskMeasurements,
      objects: this.sceneObjectRegistry,
    });

    this.sceneRuntime.deferMount(() => this.openSceneView());

    void this.loadAntennaToolbarIcons();

    window.addEventListener('keydown', this.pageKeydownHandler);

    this.heatmapDiagnostics.bindResolutionShortcuts(
      isDevMode(), () => this.isEditMode(), resolution => { this.heatmapResolutionMode = resolution; },
    );
  }

  private readonly editorUser = this.auth.getUserId();

  ngOnDestroy(): void {
    if (this.auth.sessionExpired) {
      this.draft.rememberInterruptedTask(this.editorUser, this.storedTaskId, this.resolveCurrentTaskName());
    }
    this.projectAutosave.stop();
    this.taskWorkflow.close();
    this.reportExport.cancel();
    window.removeEventListener('keydown', this.pageKeydownHandler);
    this.sceneRuntime.close(() => this.projectOpen.cancel());
  }

  /**
   * [Patch 1] Ensure antenna preload runs at most once. Safe to call from ngOnInit and ngAfterViewInit.
   */
  private mountEditorCanvas(): void {
    const target = this.editorCanvasMount?.nativeElement;
    if (!target) return;

    const host = this.babylonHostRef?.nativeElement;
    if (!host) return;

    // 將共用畫布移到編輯區
    target.appendChild(host);
    this.sceneRuntime.resize();
  }

  // -------------------- Babylon Init --------------------
  private openSceneView(): void {
    if (!this.scene) {
      try {
        const canvas = this.renderCanvas?.nativeElement;
        const host = this.babylonHostRef?.nativeElement;
        if (!canvas || !host) throw new Error('場景初始化失敗：缺少 canvas');
        this.sceneRuntime.mount(canvas, host, info => this.onScenePointer(info), () => this.mountEditorCanvas());
      } catch (error) {
        this.showSceneLoadError(error);
        return;
      }
    }
    void this.openCommittedProject();
  }

  private showSceneLoadError(error: unknown): void {
    console.error('[EditScene] bootstrap failed');
    this.loading = true;
    this.loadingError = true;
    const invalidInput = error instanceof TaskInputError;
    this.loadingMessage = invalidInput ? '無法開啟舊專案' : '載入中...';
    this.loadingErrorMessage = invalidInput
      ? error.message + ' 原專案尚未寫入。'
      : plannerErrorText(error, '地圖載入失敗，請再試一次');
  }

  private onScenePointer(info: PointerInfo): void {
    if (!this.scene || this.isPropertiesMode) return;
    const pressed = info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0;
    if (pressed) {
      if (this.isMenuVisible) this.closeContextMenu();
      if (!this.isEditMode()) this.selectionVisuals.toggleResultPick();
      else if (this.stage !== 'edit') this.selectionVisuals.togglePointerPin();
      return;
    }
    if (info.type === PointerEventTypes.POINTERMOVE && this.isEditMode()) {
      this.sceneLabels.hoverPicked(this.selectionVisuals.hoverAtPointer());
    }
  }

  private registerAntennaLabelForOwner(owner: Mesh, title?: string): void {
    this.sceneLabels.register(owner, title);
  }

  private async openCommittedProject(): Promise<void> {
    if (!this.scene) return;
    const launch = this.projectOpen.getLaunch(() => this.draft.consumeGisLaunch(), this.auth.getSessionInfo());
    if (!launch.committed) {
      void this.router.navigate(['/project/new']);
      return;
    }
    await this.projectOpen.openEditor(launch, {
      runtime: this.sceneRuntime,
      map: this.mapPreview,
      coordinates: this.coord,
      settings: this.projectSettings,
      field: this.fieldDomainStore,
      sync: this.fieldSceneSync,
      workflow: this.taskWorkflow,
      tasks: this.projectTasks,
      history: {
        editing: this.sceneEditing,
        obstacles: this.obstacleScene,
        radio: this.radioPlacement,
        objects: this.sceneObjectRegistry,
        labels: this.sceneLabels,
        catalog: this.resourceCatalog,
      },
    }, {
      resetEditor: () => {
        this.initialSaveFailed = false;
        this.projectAutosave.stop();
        this.sceneRuntime.resetEditor();
      },
      configure: entry => {
        this.sceneName = this.fieldSettingsState.projectName || this.sceneName;
        if (entry.meta) this.restoreCoordInputMode();
      },
      mountEditor: (ground, signal) => this.mountEditorScene(ground, signal),
      loading: () => this.setLoading(true, '載入中...'),
      ready: () => {
        this.planningGoalSnapshot = restorePlanningSettings(launch.history?.input, this.fieldDomainStore.snapshot);
        this.goalMode = this.planningGoalSnapshot ? 'planning' : 'simulation';
        this.setLoading(false);
        this.projectAutosave.start(this.fieldSettingsState.fieldMapSource === 'gis');
      },
      failed: error => this.showSceneLoadError(error),
    });
  }

  retryBootstrapLoading(): void {
    if (!this.loadingError) return;
    this.loadingError = false;
    this.loadingErrorMessage = '';
    this.loading = false;

    this.sceneRuntime.deferMount(() => this.openSceneView());
  }

  private async mountEditorScene(groundMesh: Mesh, signal: AbortSignal): Promise<void> {
    const scale = await this.sceneRuntime.mountEditStage(groundMesh, signal, () => this.mountEditorCanvas(), {
      canNavigate: () => this.stage === 'edit',
      canOrbit: () => !this.selectionVisuals.gestures.activeOwner,
      onRightPress: () => {
        if (this.isMenuVisible && !this.isPropertiesMode) this.closeContextMenu();
      },
      onRightClick: event => {
        if (!this.isEditMode() || this.isPropertiesMode) return;
        event.preventDefault();
        this.openContextMenuFromScenePointer();
      },
      onAltChange: held => this.selectionVisuals.altChanged(held),
      onInteractionCancelled: () => this.selectionVisuals.gestures.cancelActive(),
      onSelectionPointer: info => this.handleSelectionPointer(info),
      onPlacementPointer: info => this.handlePlacementPointer(info),
    });
    if (scale !== null) this.sceneScale = scale;
  }

  private handleSelectionPointer(info: PointerInfo): void {
    if (this.isPropertiesMode || this.stage !== 'edit' || this.placementActive) return;
    this.selectionVisuals.handleSelectionPointer(info);
  }

  private handlePlacementPointer(info: PointerInfo): void {
    const scene = this.scene;
    if (!scene || this.isPropertiesMode || this.stage !== 'edit' || !this.isEditMode()) return;
    if (info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0 || !this.placementActive) return;
    void this.placement
      .place(scene, this.floorMesh, this.stageModels, () => this.scene === scene && this.isEditMode())
      .catch(() => console.error('[EditScene] placement failed'));
  }

  private spawnAntennaAt(point: Vector3, placedOn: GisPlacementSurface): void {
    if (!this.isEditMode()) return;
    const location = this.scenePlacementContext();
    if (!location) return;
    const owner = this.radioPlacement.placeImportedAntenna(location, point, placedOn, this.antennaTemplateRoot, this.radioPlacement.defaultAntenna(), this.fieldSettingsState.band);
    if (owner) this.registerAntennaLabelForOwner(owner);
  }

  /**
   * @param keepPointHeight true：point.y 已是機體高度（歷史還原）；
   *   false：point 是點到的地面／屋頂，機體放在桿頂。
   */
  private spawnStandardAntennaProceduralAt(point: Vector3, placedOn: GisPlacementSurface, keepPointHeight = false): void {
    if (!this.isEditMode()) return;
    const location = this.scenePlacementContext();
    if (!location) return;
    const owner = this.radioPlacement.placeStandardAntenna(location, point, placedOn, this.radioPlacement.defaultAntenna(), this.fieldSettingsState.band, keepPointHeight);
    if (owner) this.registerAntennaLabelForOwner(owner);
  }

  private spawnBaseStationPlaceableMarkerAt(point: Vector3, placedOn: 'ground' | 'building'): void {
    if (!this.isEditMode()) return;
    this.spawnPlaceablePinMarkerAt('antenna_placeable', point, placedOn);
  }

  private spawnRisPlaceableMarkerAt(point: Vector3, placedOn: 'ground' | 'building'): void {
    if (!this.isEditMode()) return;
    // Blue
    this.spawnPlaceablePinMarkerAt('ris_placeable', point, placedOn);
  }

  /** 從實際 3D 模型擷取工具列縮圖（與放置到場景的模型一致） */
  private async loadAntennaToolbarIcons(): Promise<void> {
    const [fiveGIcon, wifiIcon] = await Promise.all([
      this.modelToolIconService.get5gOutdoorAntennaThumbnail(),
      this.modelToolIconService.getGlbThumbnail('assets/models/antenna/', 'basestation.glb', {
        rotation: DEFAULT_ANTENNA_ROT,
      }),
    ]);
    if (this.taskWorkflow.signal.aborted) return;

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
  private spawnDasAntennaAt(point: Vector3, placedOn: GisPlacementSurface): void {
    if (!this.isEditMode()) return;
    const location = this.scenePlacementContext();
    if (!location) return;
    const owner = this.radioPlacement.placeWifiAccessPoint(location, point, placedOn, this.dasAntennaAssetContainer, this.radioPlacement.defaultAntenna(true), this.fieldSettingsState.wifiBand);
    if (owner) this.registerAntennaLabelForOwner(owner, 'WiFi AP');
  }

  private spawnTerminalAt(point: Vector3, surface: GisPlacementSurface): void {
    if (!this.scene || !this.isEditMode()) return;
    const template = this.terminalTemplateRoot;
    if (!template) return;
    this.sceneEditing.placeTerminal(template, {
      scene: this.scene, floor: this.floorMesh, origin: this.getSceneFieldOrigin(), point, surface,
    });
  }
  // -------------------- End Phase 4: Terminal(Phone) spawn helpers --------------------

  /* ================== Field Domain Store Helpers ================== */

  private getSceneFieldOrigin(): { x: number; z: number } {
    return readGisSceneFieldOrigin(this.floorMesh, this.projectSettings.coordinateDimensions);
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

  /** 單點、終端與 RIS 的座標。無線設備另列其運算結果中的 GPS。 */
  heatmapTooltipCoordinates(): { label: string; value: string } | null {
    const tip = this.heatmapTooltip();
    if (tip.tooltipKind === 'bs' || tip.tooltipKind === 'antenna') return null;
    const height = Number.isFinite(tip.positionY) ? this.language.instant('{{value}} 公尺', { value: tip.positionY.toFixed(2) }) : '—';
    const useGps = tip.tooltipKind === 'heatmap' && this.coordInputMode === 'gps';
    const anchor = useGps ? this.projectSettings.gpsAnchor : null;
    if (anchor) {
      const gps = relativeToGps(
        { x: tip.positionX, y: tip.positionZ, z: 0 },
        anchor
      );
      const horizontal = `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}`;
      return { label: '經緯度', value: this.language.instant('{{coordinates}}, 高度 {{height}}', { coordinates: horizontal, height }) };
    }
    const precision = tip.tooltipKind === 'heatmap' ? 2 : 1;
    const fmt = (value: number) => (Number.isFinite(value) ? value.toFixed(precision) : '—');
    return { label: '相對座標', value: this.language.instant('{{x}}, {{y}}, {{z}} 公尺', { x: fmt(tip.positionX), y: fmt(tip.positionZ), z: fmt(tip.positionY) }) };
  }

/**
 * Spawn an obstacle primitive by kind.
 * - kind: 'box' | 'sphere' | 'cylinder'
 * Obstacles will be treated as blockers (metadata.type='obstacle').
 */
  private spawnObstaclePrimitiveAt(kind: string, point: Vector3, surface: GisPlacementSurface): void {
    if (!this.scene || !this.isEditMode()) return;
    this.sceneEditing.placePrimitive(kind, { scene: this.scene, origin: this.getSceneFieldOrigin(), point, surface });
  }

  private spawnLandscapeFromTemplate(itemId: string, point: Vector3, surface: GisPlacementSurface): void {
    if (!this.scene || !this.isEditMode()) return;
    const template = this.mapleTreeTemplateRoot;
    if (!template) return;
    this.sceneEditing.placeLandscape(template, itemId, {
      scene: this.scene, floor: this.floorMesh, origin: this.getSceneFieldOrigin(), point, surface,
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
  private spawnRegionBoxAt(type: 'observeZone' | 'customZone', point: Vector3, surface: GisPlacementSurface): void {
    if (!this.scene || !this.isEditMode()) return;
    this.sceneEditing.placeRegion(type, { scene: this.scene, origin: this.getSceneFieldOrigin(), point, surface });
  }

  /**
   * ===== [RIS:SPAWN] =====
   * Purpose: Spawn a RIS panel at a specific point on the ground or building.
   * Steps:
   * 1. Create the RIS scene model
   * 2. Position at picked point
   * 3. Create invisible owner proxy for gizmo manipulation
   * 4. Register metadata for signal ray computation
   */
  private async spawnRISAt(point: Vector3, placedOn: GisPlacementSurface, isCurrent: () => boolean = () => true): Promise<void> {
    const scene = this.scene;
    if (!scene || !this.isEditMode()) return;
    await this.radioPlacement.placeCatalogRis(point, placedOn, this.resourceCatalog, () => {
      if (!isCurrent() || this.scene !== scene || !this.isEditMode()) return null;
      return this.scenePlacementContext();
    });
  }

  // -------------------- End Phase 4: RIS spawn helpers --------------------

  // -------------------- Phase 4.3: Mesh Empowerment (Pick + Minimal Metadata) --------------------

  /**
   * Register OSM / committed map buildings as editable obstacle rows (material id 2).
   * Called after Stage B runtime is ready so highlight, gizmo, drag, and history restore align.
   */

  /** Building rows already matched to a history obstacle (so one row is not reused twice). */

  onModelButtonClick(shape: unknown): void {
    if (this.selectionVisuals.editingOwner) this.selectionVisuals.exitEditing();
    if (this.stage !== 'edit') {
      this.placement.invalidateLoad();
      return;
    }
    if (this.placement.chooseModel(shape, this.goalMode, this.auth.canUseRis())) this.selectionVisuals.exitEditing();
  }

  onFieldNetworkTypeChange(network: ProjectNetworkType): void {
    const change = this.projectSettings.prepareNetworkChange(network, this.fieldDomainStore.snapshot.existingBs);
    const finish = (confirmed: boolean) => {
      if (!this.isEditMode()) return;
      if (this.projectSettings.completeNetworkChange(change, confirmed)) {
        this.sceneRuntime.applyNetworkChange(change);
        for (const entry of this.sceneObjectRegistry.values()) {
          if (entry.itemId === 'das_antenna' && !this.projectSettings.allowsPlacement('das_antenna')) {
            this.selectionVisuals.forgetRemoved(entry.ownerNode, entry.rootMesh);
          }
        }
        this.sceneObjectRegistry.setVisibility({ existingBs: this.viewFilters.showAntennas });
        this.closeContextMenu();
      }
      if (!confirmed) this.cdr.detectChanges();
    };
    if (change.stationIds.length === 0) {
      finish(true);
      return;
    }
    const label =
      change.network === 'WiFi' ? 'Wi-Fi' : change.network === '5G+WiFi' ? '5G + Wi-Fi' : '5G';
    this.confirmForCurrentProject(
      this.language.instant('切換為「{{network}}」後，將清除 {{count}} 座 5G 基站並保留 AP，是否繼續？', { network: label, count: change.stationIds.length }),
      finish,
    );
  }

  public onPlanningModeCommitted(evt: PlanningModeCommittedEvent): void {
    this.goalMode = evt.toGoalMode;
    this.sceneRuntime.applyPlanningMode(evt.toGoalMode);
  }

  // ===== [BANNER_TOOLBAR] 熱力圖控制工具列事件處理 =====
  // 目的：接收 Banner 組件的工具列事件並更新 3D 場景
  // =====================================================

  // ===== [RESULT->EDIT] Back to edit mode (UI + scene cleanup) =====
  public onBackToEditMode(): void {
    this.resultScene.leaveResultInteractions();
    this.resultService.resetToEdit();
    this.leftToolType = null;
    this.rightPanelType = null;
    this.contextMenu?.close();
    this.sceneEditing.endProperties();

    this.selectionVisuals.gestures.reset();
  }

  onSliceHeightChange(nextHeight: number): void {
    this.resultScene.selectSlice(nextHeight);
  }

  onHeatmapModeChange(mode: string): void {
    this.resultScene.selectMode(mode);
  }

  onViewFiltersChange(filters: ViewFilters): void {
    this.viewFilters = { ...this.viewFilters, ...filters };
    this.resultScene.applyVisibility(this.viewFilters);
  }

  onCoverageThresholdChange(threshold: string): void {
    this.resultScene.selectThreshold(threshold);
  }

  onDynamicRangeChange(range: DynamicRange): void {
    this.resultScene.selectRange(range);
  }

  // 目的：更新熱力圖紋理，將 gridDataBuffer 數值轉換為顏色
  // 邏輯：
  //   1. 建立黑色背景動態紋理
  //   2. 遍歷 gridDataBuffer 取得 SINR/RSRP 值
  //   3. 使用精確座標對齊：(point - floorMin) / floorSize
  //   4. 使用 context.fillRect 繪製像素
  //   5. 套用紋理到發射貼圖（禁用照明）
  // =====================================================
  // Do not use in Plotly-based heatmap flow.

  // 目的：根據正規化值或 RSRP 取得顏色（藍→紅 漸層）
  // =====================================================
  // Do not use in Plotly-based heatmap flow.

  // 目的：處理滑鼠移動時的 Tooltip 更新，並支援 2 秒 Hover 延遲
  // 邏輯：
  //   1. 監聽 scene.onPointerObservable 的 POINTERMOVE
  //   2. 計算滑鼠在世界座標中的射線
  //   3. 投影到 simulationGrid，找出最近的格點
  //   4. 若滑鼠位置變化 < 0.5m，啟動 2 秒延遲計時器
  //   5. 延遲後才顯示 Tooltip，移動則立即隱藏
  // =====================================================

  /** 離開結果模式時：隱藏 tooltip 並卸載 hover 狀態與指標監聽 */

  // Do not use in Plotly-based heatmap flow.

  /** Ray–plane intersection at heatmap slice height → continuous world X/Z (no mesh-pick snapping). */

  private publishHeatmapTooltip(state: HeatmapTooltipState): void {
    this.ngZone.run(() => {
      this.heatmapTooltip.set(state);
      this.cdr.detectChanges();
    });
  }

  /** 滑鼠移入側邊展開面板時關閉 hover，避免擋到面板內容。 */
  onOverlayPanelPointerEnter(): void {
    this.heatmapHover.hide();
  }

  onGpsOriginLatLonEdited(): void {
    this.projectSettings.markGpsOriginEdited();
  }

  private async activateResult(result: GisResultView['result'], task: SimulationTask, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    this.reportExport.cancel();
    await this.projectAutosave.captureBeforeResults(signal);
    if (await this.resultScene.activate(result, task, this.fieldSettingsState.networkType, signal)) this.rightPanelType = null;
  }

}
