import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { take } from 'rxjs/operators';
import { FieldDomainStoreService } from 'src/app/services/field-domain-store.service';
import { FieldSizeMeters } from 'src/app/services/glb-bounds.service';
import { MaterialService } from 'src/app/services/material.service';
import { ObstacleMasterService } from 'src/app/services/obstacle-master.service';
import { PathLossModelService, PathlossRow } from 'src/app/services/pathloss-model.service';
import { AuthService } from 'src/app/services/auth.service';
import {
  buildDefaultPathLossModelForNetwork,
  DefaultPathLossModel,
  formatPathLossModelOptionLabel,
  is5gPathLossEnabled,
  isWifiPathLossEnabled,
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  ProjectNetworkType,
} from 'src/app/utils/default-path-loss-model.util';
import { ExistingBsSettingsConfirmPayload } from 'src/app/components/modals/existing-bs-settings-modal/existing-bs-settings-modal.component';
import { buildExistingBsSettingsPatch } from 'src/app/models/existing-bs-settings.helper';
import { IntelligentPanelSettingsConfirmPayload } from 'src/app/components/modals/intelligent-panel-settings-modal/intelligent-panel-settings-modal.component';
import { MaterialRow } from 'src/app/models/material.model';
import { resolveObstacleMaterialFields } from 'src/app/utils/obstacle-material.util';
import {
  FieldDomainState,
  ObstacleFieldRow,
  ExistingBsFieldRow,
  IntelligentPanelFieldRow,
  CandidateBsFieldRow,
  CandidateRisFieldRow,
  UeFieldRow,
  ZoneFieldRow,
  ObserveFieldRow,
} from 'src/app/models/field-domain.model';
import {
  createDefaultPublicSolverConfig,
  clampSolverMaxDepth,
  normalizePublicSolverConfig,
  PublicSolverConfig,
} from 'src/app/utils/solver-config.util';
import { RelativeMeters } from 'src/app/utils/gps-coordinate.util';
import { CoordInputMode } from 'src/app/components/coord-input/coord-input.component';

/** 與 EditScene.fieldSettingsState 對齊；場域尺寸只讀，由父層 bbox / meta 寫入 */
export type EditFieldPanelFieldSettingsState = {
  projectName: string;
  length: number;
  width: number;
  height: number;
  networkType: ProjectNetworkType;
  defaultPathLossModel: DefaultPathLossModel;
  band: string;
  wifiBand: string;
  fieldMapSource: 'gis' | 'glb';
  rsrpThreshold: number;
  sinrThreshold: number;
  cutHeights: [string, string, string];
  heatmapGrid: string;
  solverConfig: PublicSolverConfig;
  /** 相對座標 0,0,0 對應的 GPS。未設定時物件無法改用 GPS 輸入。 */
  gpsOriginLat: number | null;
  gpsOriginLon: number | null;
  gpsOriginAlt: number;
};

export type FieldCardSelectPayload = {
  kind:
    | 'obstacle'
    | 'existingBs'
    | 'candidateBs'
    | 'intelligentPanel'
    | 'candidateRis'
    | 'ue'
    | 'zone'
    | 'observe';
  rowId: string;
  sectionId: string;
};

@Component({
  selector: 'app-edit-field-panel',
  templateUrl: './edit-field-panel.component.html',
  styleUrls: ['./edit-field-panel.component.scss'],
})
export class EditFieldPanelComponent implements OnInit, OnChanges, OnDestroy {
  @Input() fieldSettingsState!: EditFieldPanelFieldSettingsState;
  @Input() defaultFieldSize: FieldSizeMeters | null = null;
  /** 由右鍵選單導向時帶入的 field row id（EditScene.selectedContextRowId） */
  @Input() selectedContextRowId: string | null = null;
  /** 右鍵要求開 RIS / UE 設定時由 EditScene 傳入（消費後應請父層清 null） */
  @Input() pendingSettingsOpenAction: 'ris' | 'ue' | null = null;
  /** 與物件參數、結果頁 hover 共用的座標顯示方式。 */
  @Input() coordInputMode: CoordInputMode = 'relative';
  @Input() goalMode: 'simulation' | 'planning' = 'simulation';

  /** 已成功依 pending 開啟對應 modal 後通知父層將 pendingSettingsOpenAction 清為 null */
  @Output() settingsActionConsumed = new EventEmitter<void>();
  @Output() zonePathLossClick = new EventEmitter<string>();
  @Output() fieldCardSelect = new EventEmitter<FieldCardSelectPayload>();
  @Output() sectionCollapsed = new EventEmitter<string>();
  @Output() networkTypeChange = new EventEmitter<ProjectNetworkType>();
  /** 使用者於面板修改幾何欄位（位置/尺寸/角度/高度）時通知父層套用至場景 */
  @Output() obstacleGeometryEdit = new EventEmitter<string>();
  /** 使用者改過座標原點緯經度後，父層不再用地圖框選覆寫。 */
  @Output() gpsOriginLatLonEdit = new EventEmitter<void>();
  @Output() coordInputModeChange = new EventEmitter<CoordInputMode>();

  onCoordInputModeChange(mode: CoordInputMode): void {
    this.coordInputMode = mode;
    this.coordInputModeChange.emit(mode);
  }

  emitFieldCardSelect(kind: FieldCardSelectPayload['kind'], rowId: string, sectionId: string): void {
    if (!rowId) return;
    this.fieldCardSelect.emit({ kind, rowId, sectionId });
  }

  stopCardClickPropagation(event: Event): void {
    event.stopPropagation();
  }

  /**
   * *ngFor trackBy：以 row.id 追蹤，避免 store 不可變更新（每次產生新 row 物件）
   * 造成整個 DOM 節點被重建，導致輸入框打一個字就失焦。
   */
  trackByRowId(_index: number, row: { id: string }): string {
    return row.id;
  }

  /** 避免同一組 (action, rowId) 在輸入反覆變更時重複 auto-open；pending 清空時會重設 */
  lastAutoOpenedRowId: string | null = null;
  lastAutoOpenedAction: 'ris' | 'ue' | null = null;

  /* -------------------- 場域設定 Accordion 區塊 -------------------- */

  fieldSettingSections = [
    { id: 'basic', title: '場域基本資訊', count: 0, opened: false },
    { id: 'obstacle', title: '場域障礙物資訊', count: 0, opened: false },
    { id: 'existingBs', title: '場域內既有基站與天線位置', count: 0, opened: false },
    { id: 'availableBs', title: '場域內可安裝無線基站位置', count: 0, opened: false },
    { id: 'intelligentPanel', title: '場域內既有智慧反射面板位置', count: 0, opened: false },
    { id: 'availablePanel', title: '場域內可安裝智慧反射面板位置', count: 0, opened: false },
    { id: 'ueDistribution', title: '場域內行動終端分佈資訊', count: 0, opened: false },
    { id: 'zone', title: '場域內自訂分區位置', count: 0, opened: false },
    { id: 'observe', title: '場域內觀測區域位置', count: 0, opened: false },
    { id: 'pathloss', title: '場域內無線訊號衰減模型', count: 0, opened: false, mode: 'dialog' as 'accordion' | 'dialog' },
  ];

  private static readonly PLANNING_ONLY_SECTION_IDS = new Set(['availableBs', 'availablePanel']);

  get visibleFieldSettingSections() {
    if (this.goalMode === 'planning') return this.fieldSettingSections;
    return this.fieldSettingSections.filter(
      (s) => !EditFieldPanelComponent.PLANNING_ONLY_SECTION_IDS.has(s.id),
    );
  }

  toggleFieldSettingSection(section: any) {
    if (section.mode === 'dialog') {
      this.openPathlossDialog();
      return;
    }

    const willClose = section.opened === true;

    section.opened = !section.opened;

    if (willClose) {
      this.onSectionCollapsed(section.id);
    }
  }

  onSectionCollapsed(sectionId: string): void {
    this.sectionCollapsed.emit(sectionId);
  }

  format2(value: number): string {
    return Number.isFinite(value) ? value.toFixed(2) : '0.00';
  }

  showSectionCount(section: { id?: string }): boolean {
    const id = section?.id ?? '';
    return id !== 'basic' && id !== 'pathloss';
  }

  get basicFieldSizeText(): string {
    return `長 ${this.format2(this.fieldSettingsState.length)} × 寬 ${this.format2(this.fieldSettingsState.width)} × 高 ${this.format2(this.fieldSettingsState.height)}`;
  }

  get isGlbFieldMapSource(): boolean {
    return this.fieldSettingsState?.fieldMapSource === 'glb';
  }

  onMaxReflectionDepthChange(value: unknown, inputEl?: HTMLInputElement): void {
    this.ensureSolverConfig();
    const next = clampSolverMaxDepth(value);
    this.fieldSettingsState.solverConfig.maxDepth = next;
    if (inputEl && inputEl.value !== String(next)) {
      inputEl.value = String(next);
    }
  }

  get showResetFieldSizeButton(): boolean {
    return this.isGlbFieldMapSource && this.defaultFieldSize !== null;
  }

  get isFieldSizeAtDefault(): boolean {
    if (!this.defaultFieldSize) {
      return true;
    }

    return (
      this.normalizeFieldSizeValue(this.fieldSettingsState.length) ===
        this.normalizeFieldSizeValue(this.defaultFieldSize.length) &&
      this.normalizeFieldSizeValue(this.fieldSettingsState.width) ===
        this.normalizeFieldSizeValue(this.defaultFieldSize.width) &&
      this.normalizeFieldSizeValue(this.fieldSettingsState.height) ===
        this.normalizeFieldSizeValue(this.defaultFieldSize.height)
    );
  }

  resetFieldSizeToDefault(): void {
    if (!this.defaultFieldSize) {
      return;
    }

    this.fieldSettingsState.length = this.normalizeFieldSizeValue(this.defaultFieldSize.length);
    this.fieldSettingsState.width = this.normalizeFieldSizeValue(this.defaultFieldSize.width);
    this.fieldSettingsState.height = this.normalizeFieldSizeValue(this.defaultFieldSize.height);
  }

  private normalizeFieldSizeValue(value: number): number {
    const nextValue = Number(value);
    if (!Number.isFinite(nextValue) || nextValue <= 0) {
      return 0;
    }
    return Math.round(nextValue * 100) / 100;
  }

  networkTypeOptions: Array<{ value: ProjectNetworkType; label: string }> = [];

  private refreshNetworkOptions(): void {
    const all: Array<{ value: ProjectNetworkType; label: string }> = [
      { value: '5G', label: '5G' },
      { value: 'WiFi', label: 'Wi-Fi' },
      { value: '5G+WiFi', label: '5G + Wi-Fi' },
    ];
    this.networkTypeOptions = all.filter((option) => this.auth.canUseNetwork(option.value));
    if (!this.fieldSettingsState) return;
    const current = normalizeProjectNetworkType(this.fieldSettingsState?.networkType);
    if (!this.networkTypeOptions.some((o) => o.value === current)) {
      this.fieldSettingsState.networkType = this.networkTypeOptions[0]?.value ?? '5G';
      this.fieldSettingsState.defaultPathLossModel = buildDefaultPathLossModelForNetwork(
        this.fieldSettingsState.networkType
      );
    }
  }

  onNetworkTypeChange(raw: ProjectNetworkType): void {
    const network = normalizeProjectNetworkType(raw);
    this.fieldSettingsState.networkType = network;
    this.fieldSettingsState.defaultPathLossModel = buildDefaultPathLossModelForNetwork(network);
    this.ensureValidBandsForNetwork();
    this.networkTypeChange.emit(network);
  }

  fiveGBandOptions = [
    { value: 'n78', label: 'n78' },
    { value: 'n79', label: 'n79' },
    { value: 'n257', label: 'n257' },
    { value: 'n258', label: 'n258' },
  ];

  mixedFiveGBandOptions = [
    { value: 'n78', label: 'n78' },
    { value: 'n79', label: 'n79' },
  ];

  wifiBandOptions = [
    { value: '2.4GHz', label: '2.4GHz' },
    { value: '5GHz', label: '5GHz' },
    { value: '6GHz', label: '6GHz' },
    { value: '900MHz', label: '900MHz' },
  ];

  get showFiveGBandField(): boolean {
    return this.fieldSettingsState?.networkType === '5G' || this.fieldSettingsState?.networkType === '5G+WiFi';
  }

  get showWifiBandField(): boolean {
    return this.fieldSettingsState?.networkType === 'WiFi' || this.fieldSettingsState?.networkType === '5G+WiFi';
  }

  get currentFiveGBandOptions(): Array<{ value: string; label: string }> {
    return this.fieldSettingsState?.networkType === '5G+WiFi'
      ? this.mixedFiveGBandOptions
      : this.fiveGBandOptions;
  }

  private ensureValidBandsForNetwork(): void {
    if (!this.fieldSettingsState) return;

    if (this.showFiveGBandField) {
      const options = this.currentFiveGBandOptions;
      if (!options.some((option) => option.value === this.fieldSettingsState.band)) {
        this.fieldSettingsState.band = options[0]?.value ?? 'n78';
      }
    } else {
      this.fieldSettingsState.band = '';
    }

    if (this.showWifiBandField) {
      if (!this.wifiBandOptions.some((option) => option.value === this.fieldSettingsState.wifiBand)) {
        this.fieldSettingsState.wifiBand = this.wifiBandOptions[0]?.value ?? '2.4GHz';
      }
    } else {
      this.fieldSettingsState.wifiBand = '';
    }
  }

  heatmapGridOptions = [
    { value: '1x1', label: '1 x 1 (公尺)' },
    { value: '2x2', label: '2 x 2 (公尺)' },
    { value: '4x4', label: '4 x 4 (公尺)' },
  ];

  /* -------------------- 障礙物資訊 -------------------- */

  /** 材質下拉：value = obstacle row 的 material（後端 name key），label = 顯示名 */
  obstacleMaterialOptions: Array<{ value: string; label: string; id: number; decay: number }> = [];

  private obstacleMaterialOptionsReady = false;

  /* -------------------- 其它列表（基站 / RIS / UE / 分區 / 觀測） -------------------- */

  obstacles: ObstacleFieldRow[] = [];
  existingBsList: ExistingBsFieldRow[] = [];
  availableBsList: CandidateBsFieldRow[] = [];
  intelligentPanelList: IntelligentPanelFieldRow[] = [];
  availablePanelList: CandidateRisFieldRow[] = [];
  ueDistributionList: UeFieldRow[] = [];
  zoneList: ZoneFieldRow[] = [];
  observeList: ObserveFieldRow[] = [];

  private stateSub?: Subscription;

  constructor(
    private readonly fieldDomainStore: FieldDomainStoreService,
    private readonly materialService: MaterialService,
    private readonly obstacleMasterService: ObstacleMasterService,
    private readonly pathLossModelService: PathLossModelService,
    public readonly auth: AuthService
  ) {}

  ngOnInit(): void {
    this.refreshNetworkOptions();
    this.ensureValidBandsForNetwork();
    this.ensureSolverConfig();
    // Load obstacle material options from existing material service
    this.materialService.getMaterials().pipe(take(1)).subscribe({
      next: (rows: MaterialRow[]) => {
        this.obstacleMaterialOptions = (rows ?? []).map((row) => ({
          value: row.name,
          label: row.name.trim(),
          id: row.id,
          decay: row.decay,
        }));

        if (this.obstacleMaterialOptions.length === 0) {
          this.obstacleMaterialOptions = [
            { value: 'Wall', label: '牆壁', id: 0, decay: 0 },
            { value: 'Wood', label: '木頭', id: 1, decay: 3 },
          ];
          console.warn('[EditFieldPanel][ObstacleMaterial] empty options, using fallback');
        }

        this.obstacleMaterialOptionsReady = true;
        this.syncObstacleMaterialDefaultsFromStore();
      },
      error: (error) => {
        console.error('[EditFieldPanel][ObstacleMaterial] failed to load', error);
        this.obstacleMasterService.getObstacles().pipe(take(1)).subscribe({
          next: (rows) => {
            this.obstacleMaterialOptions = (rows ?? []).map((row) => ({
              value: row.name,
              label: row.name.trim(),
              id: row.id,
              decay: row.decayCoefficient,
            }));
            this.obstacleMaterialOptionsReady = true;
            this.syncObstacleMaterialDefaultsFromStore();
          },
          error: () => {
            this.obstacleMaterialOptions = [
              { value: 'Wall', label: '牆壁', id: 0, decay: 0 },
              { value: 'Wood', label: '木頭', id: 1, decay: 3 },
            ];
            this.obstacleMaterialOptionsReady = true;
            this.syncObstacleMaterialDefaultsFromStore();
          },
        });
      },
    });

    // Subscribe to store state
    this.stateSub = this.fieldDomainStore.state$.subscribe((state: FieldDomainState) => {
      this.obstacles = [...state.obstacles].sort((a, b) => a.seq - b.seq);
      this.existingBsList = [...state.existingBs].sort((a, b) => a.seq - b.seq);
      this.availableBsList = [...state.candidateBs].sort((a, b) => a.seq - b.seq);
      this.intelligentPanelList = [...state.intelligentPanels].sort((a, b) => a.seq - b.seq);
      this.availablePanelList = [...state.candidateRis].sort((a, b) => a.seq - b.seq);
      this.ueDistributionList = [...state.ueList].sort((a, b) => a.seq - b.seq);
      this.zoneList = [...state.zones].sort((a, b) => a.seq - b.seq);
      this.observeList = [...state.observes].sort((a, b) => a.seq - b.seq);

      this.syncFieldSettingCounts(state);
      this.syncObstacleMaterialDefaultsFromStore();
      // Inputs 可能早於列表載入；列表更新後再嘗試一次（dedup 避免重複開 modal）
      this.tryConsumePendingSettingsOpen();
    });
  }

  /**
   * 材質清單載入後或 obstacle 列表變更時：若 row.material 空白或不在選項內，改為第一筆（與 UI 預設一致）。
   * 只寫入 ObstacleFieldRow.material，與 applyObstacleRowToScene / payload 使用的欄位對齊。
   */
  private syncObstacleMaterialDefaultsFromStore(): void {
    if (!this.obstacleMaterialOptionsReady || this.obstacleMaterialOptions.length === 0) {
      return;
    }

    const valid = new Set(this.obstacleMaterialOptions.map((o) => o.value));
    const defaultOption = this.obstacleMaterialOptions[0];
    const rows = this.fieldDomainStore.snapshot.obstacles;

    for (const obs of rows) {
      const m = obs.material;
      if (m != null && m !== '' && valid.has(m)) {
        const matched = this.obstacleMaterialOptions.find((o) => o.value === m);
        if (matched && obs.materialId !== matched.id) {
          this.fieldDomainStore.updateObstacle(obs.id, {
            materialId: matched.id,
            materialName: matched.value,
          });
        }
        continue;
      }

      const resolved = resolveObstacleMaterialFields(
        {
          material: defaultOption.value,
          materialName: defaultOption.value,
          materialId: defaultOption.id > 0 ? defaultOption.id : null,
          materialDecay: defaultOption.decay,
        },
        { fallbackId: defaultOption.id > 0 ? defaultOption.id : undefined }
      );
      this.fieldDomainStore.updateObstacle(obs.id, {
        material: resolved.material,
        materialId: resolved.materialId,
        materialName: resolved.materialName,
      });
          }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['fieldSettingsState']) {
      this.refreshNetworkOptions();
      this.ensureValidBandsForNetwork();
      this.ensureSolverConfig();
    }

    if (
      changes['pendingSettingsOpenAction'] ||
      changes['selectedContextRowId']
    ) {
      this.tryConsumePendingSettingsOpen();
    }
  }

  /**
   * 父層右鍵帶入 pendingSettingsOpenAction + selectedContextRowId 時自動開啟對應 modal。
   * 與 lastAutoOpened* 搭配，避免同一組 (action, rowId) 重複開啟；pending 為 null 時重設。
   */
  private tryConsumePendingSettingsOpen(): void {
    const pending = this.pendingSettingsOpenAction;
    const rowId = this.selectedContextRowId;

    if (pending === null) {
      this.lastAutoOpenedAction = null;
      this.lastAutoOpenedRowId = null;
      return;
    }

    if (!rowId) {
      return;
    }

    if (
      pending === this.lastAutoOpenedAction &&
      rowId === this.lastAutoOpenedRowId
    ) {
      return;
    }

    if (pending === 'ris') {
      const row = this.intelligentPanelList.find((r) => r.id === rowId);
      if (row) {
        this.onOpenIntelligentPanelSettings(row);
        this.lastAutoOpenedAction = 'ris';
        this.lastAutoOpenedRowId = rowId;
        this.settingsActionConsumed.emit();
      }
      return;
    }

    if (pending === 'ue') {
      const row = this.ueDistributionList.find((r) => r.id === rowId);
      if (row) {
        this.onOpenUeSettings(row);
        this.lastAutoOpenedAction = 'ue';
        this.lastAutoOpenedRowId = rowId;
        this.settingsActionConsumed.emit();
      }
    }
  }

  ngOnDestroy(): void {
    this.stateSub?.unsubscribe();
  }

  private syncFieldSettingCounts(state: FieldDomainState): void {
    const counts = this.fieldDomainStore.getCounts();

    for (const section of this.fieldSettingSections) {
      switch (section.id) {
        case 'obstacle':
          section.count = counts.obstacle;
          break;
        case 'existingBs':
          section.count = counts.existingBs;
          break;
        case 'availableBs':
          section.count = counts.candidateBs;
          break;
        case 'intelligentPanel':
          section.count = counts.intelligentPanel;
          break;
        case 'availablePanel':
          section.count = counts.candidateRis;
          break;
        case 'ueDistribution':
          section.count = counts.ue;
          break;
        case 'zone':
          section.count = counts.zone;
          break;
        case 'observe':
          section.count = counts.observe;
          break;
        default:
          break;
      }
    }
  }

  /* -------------------- Row Action Wrapper Methods -------------------- */

  // Obstacle
  onClearObstacle(item: ObstacleFieldRow): void {
    this.fieldDomainStore.removeObstacle(item.id);
  }

  getObstacleDisplayTitle(row: ObstacleFieldRow): string {
    const rowId = String(row?.id ?? '').trim();
    return rowId || '未識別障礙物';
  }

  /** 場域障礙物表單套用（與 ObstacleFieldRow / scene sync 一致） */
  private logObstacleFormApplied(row: ObstacleFieldRow): void {
      }

  onObstaclePositionChange(row: ObstacleFieldRow, pos: RelativeMeters): void {
    this.obstacleGeometryEdit.emit(row.id);
    this.fieldDomainStore.updateObstacle(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
      startHeight: Number(pos.z),
    });
    this.logObstacleFormApplied({
      ...row,
      x: Number(pos.x),
      y: Number(pos.y),
      startHeight: Number(pos.z),
    });
  }

  onObstacleFieldChange(
    row: ObstacleFieldRow,
    key: keyof Pick<ObstacleFieldRow, 'x' | 'y' | 'startHeight' | 'height' | 'length' | 'width' | 'angle'>,
    value: number
  ): void {
    const rawNum = Number(value);
    const nextNum =
      key === 'angle' && Number.isFinite(rawNum)
        ? Math.round(rawNum * 100) / 100
        : rawNum;

    this.obstacleGeometryEdit.emit(row.id);
    this.fieldDomainStore.updateObstacle(row.id, {
      [key]: nextNum,
    } as Partial<ObstacleFieldRow>);

    this.logObstacleFormApplied({ ...row, [key]: nextNum } as ObstacleFieldRow);
  }

  isCylinderObstacle(row: ObstacleFieldRow): boolean {
    return String(row.shape ?? '').toLowerCase() === 'cylinder';
  }

  onObstacleDimensionChange(
    row: ObstacleFieldRow,
    key: 'length' | 'width',
    value: number
  ): void {
    const nextNum = Number(value);

    this.obstacleGeometryEdit.emit(row.id);
    if (this.isCylinderObstacle(row)) {
      this.fieldDomainStore.updateObstacle(row.id, {
        length: nextNum,
        width: nextNum,
      } as Partial<ObstacleFieldRow>);
      this.logObstacleFormApplied({ ...row, length: nextNum, width: nextNum } as ObstacleFieldRow);
      return;
    }
    this.onObstacleFieldChange(row, key, nextNum);
  }

  /** 寫入 row.material 與對應 materialId，供儲存 payload 使用 */
  onObstacleMaterialChange(row: ObstacleFieldRow, materialKey: string): void {
    const nextMaterial = (materialKey ?? '').trim();
    const matched = this.obstacleMaterialOptions.find((o) => o.value === nextMaterial);
    const resolved = resolveObstacleMaterialFields(
      {
        material: nextMaterial,
        materialName: nextMaterial,
        materialId: matched?.id ?? row.materialId ?? null,
        materialDecay: matched?.decay ?? null,
      },
      { fallbackId: matched?.id }
    );

    this.fieldDomainStore.updateObstacle(row.id, {
      material: resolved.material,
      materialId: resolved.materialId,
      materialName: resolved.materialName,
    });

    this.logObstacleFormApplied({
      ...row,
      material: resolved.material,
      materialId: resolved.materialId,
      materialName: resolved.materialName,
    } as ObstacleFieldRow);
  }

  // Existing BS
  onClearExistingBs(item: ExistingBsFieldRow): void {
    this.fieldDomainStore.removeExistingBs(item.id);
  }

  // [Step3][ExistingBsSettingsConfirm] Modal-based settings
  existingBsSettingsOpen = false;
  existingBsSettingsTarget: ExistingBsFieldRow | null = null;

  antennaSettingsOpen = false;
  antennaSettingsTarget: ExistingBsFieldRow | null = null;

  intelligentPanelSettingsOpen = false;
  intelligentPanelSettingsTarget: IntelligentPanelFieldRow | null = null;

  ueSettingsOpen = false;
  ueSettingsTarget: UeFieldRow | null = null;

  onOpenExistingBsSettings(item: ExistingBsFieldRow): void {
    this.existingBsSettingsTarget = item;
    this.existingBsSettingsOpen = true;
  }

  closeExistingBsSettings(): void {
    this.existingBsSettingsOpen = false;
    this.existingBsSettingsTarget = null;
  }

  closeIntelligentPanelSettings(): void {
    this.intelligentPanelSettingsOpen = false;
    this.intelligentPanelSettingsTarget = null;
  }

  closeUeSettings(): void {
    this.ueSettingsOpen = false;
    this.ueSettingsTarget = null;
  }

  onConfirmExistingBsSettings(payload: ExistingBsSettingsConfirmPayload): void {
    const beforeRow =
      this.fieldDomainStore.snapshot.existingBs.find((item) => item.id === payload.rowId) ?? null;

    this.fieldDomainStore.updateExistingBs(
      payload.rowId,
      buildExistingBsSettingsPatch(payload, beforeRow)
    );

    this.closeExistingBsSettings();
  }

  onOpenAntennaSettings(item: ExistingBsFieldRow): void {
    this.antennaSettingsTarget = item;
    this.antennaSettingsOpen = true;
  }

  closeAntennaSettings(): void {
    this.antennaSettingsOpen = false;
    this.antennaSettingsTarget = null;
  }

  onConfirmAntennaSettings(payload: {
    rowId: string;
    installation: 'custom' | 'ceiling' | 'wall';
    theta: number;
    phi: number;
    gain: number;
  }): void {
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
    });

    this.closeAntennaSettings();
  }

  onConfirmIntelligentPanelSettings(payload: IntelligentPanelSettingsConfirmPayload): void {
    
    const beforeRow = this.fieldDomainStore.snapshot.intelligentPanels.find((item) => item.id === payload.rowId) ?? null;
        
    const risID = payload?.risId == null ? null : Number(payload.risId);
    const profileID = payload?.profileId == null ? null : Number(payload.profileId);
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
    } as Partial<IntelligentPanelFieldRow>);

    const afterRow = this.fieldDomainStore.snapshot.intelligentPanels.find((item) => item.id === payload.rowId) ?? null;
        
    this.closeIntelligentPanelSettings();
  }

  onConfirmUeSettings(payload: { rowId: string; rxGain: number | null }): void {
    
    if (payload.rxGain !== null) {
      this.fieldDomainStore.updateUe(payload.rowId, {
        rxGain: payload.rxGain,
      } as Partial<UeFieldRow>);
    }

    this.closeUeSettings();
  }

  onActorYawChange(
    kind: 'existingBs' | 'candidateBs' | 'intelligentPanel' | 'candidateRis' | 'ue',
    rowId: string,
    value: number
  ): void {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return;
    const angle = Math.round(raw * 100) / 100;
    switch (kind) {
      case 'existingBs':
        this.fieldDomainStore.updateExistingBs(rowId, { angle });
        break;
      case 'candidateBs':
        this.fieldDomainStore.updateCandidateBs(rowId, { angle });
        break;
      case 'intelligentPanel':
        this.fieldDomainStore.updateIntelligentPanel(rowId, { angle });
        break;
      case 'candidateRis':
        this.fieldDomainStore.updateCandidateRis(rowId, { angle });
        break;
      case 'ue':
        this.fieldDomainStore.updateUe(rowId, { angle });
        break;
    }
  }

  onExistingBsPositionChange(row: ExistingBsFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateExistingBs(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
      z: Number(pos.z),
    });
  }

  onExistingBsFieldChange(
    row: ExistingBsFieldRow,
    key: 'x' | 'y' | 'z',
    value: number
  ): void {
    this.fieldDomainStore.updateExistingBs(row.id, {
      [key]: Number(value)
    } as Partial<ExistingBsFieldRow>);
  }

  // Available BS
  onClearAvailableBs(item: CandidateBsFieldRow): void {
    this.fieldDomainStore.removeCandidateBs(item.id);
  }

  onCandidateBsPositionChange(row: CandidateBsFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateCandidateBs(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
      z: Number(pos.z),
    });
  }

  onCandidateBsFieldChange(
    row: CandidateBsFieldRow,
    key: 'x' | 'y' | 'z',
    value: number
  ): void {
    this.fieldDomainStore.updateCandidateBs(row.id, {
      [key]: Number(value)
    } as Partial<CandidateBsFieldRow>);
  }

  // Intelligent Panel
  onClearIntelligentPanel(item: IntelligentPanelFieldRow): void {
    this.fieldDomainStore.removeIntelligentPanel(item.id);
  }

  onOpenIntelligentPanelSettings(item: IntelligentPanelFieldRow): void {
        this.intelligentPanelSettingsTarget = item;
    this.intelligentPanelSettingsOpen = true;
  }

  onRisPositionChange(row: IntelligentPanelFieldRow, pos: RelativeMeters): void {
    const x = Number(pos.x);
    const y = Number(pos.y);
    const z = Number(pos.z);
    this.fieldDomainStore.updateIntelligentPanel(row.id, {
      x,
      y,
      z,
      position: { x, y, z },
    });
  }

  onRisFieldChange(
    row: IntelligentPanelFieldRow,
    key: 'x' | 'y' | 'z',
    value: number
  ): void {
    this.fieldDomainStore.updateIntelligentPanel(row.id, {
      [key]: Number(value)
    } as Partial<IntelligentPanelFieldRow>);
  }

  // Available Panel
  onClearAvailablePanel(item: CandidateRisFieldRow): void {
    this.fieldDomainStore.removeCandidateRis(item.id);
  }

  onCandidateRisPositionChange(row: CandidateRisFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateCandidateRis(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
      z: Number(pos.z),
    });
  }

  onCandidateRisFieldChange(
    row: CandidateRisFieldRow,
    key: 'x' | 'y' | 'z',
    value: number
  ): void {
    this.fieldDomainStore.updateCandidateRis(row.id, {
      [key]: Number(value)
    } as Partial<CandidateRisFieldRow>);
  }

  // UE Distribution
  onClearUe(item: UeFieldRow): void {
    this.fieldDomainStore.removeUe(item.id);
  }

  onOpenUeSettings(item: UeFieldRow): void {
    this.ueSettingsTarget = item;
    this.ueSettingsOpen = true;
  }

  onUePositionChange(row: UeFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateUe(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
      z: Number(pos.z),
    });
  }

  onUeFieldChange(
    row: UeFieldRow,
    key: 'x' | 'y' | 'z',
    value: number
  ): void {
    this.fieldDomainStore.updateUe(row.id, {
      [key]: Number(value)
    } as Partial<UeFieldRow>);
  }

  // Zone
  onClearZone(item: ZoneFieldRow): void {
    this.fieldDomainStore.removeZone(item.id);
  }

  onZonePositionChange(row: ZoneFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateZone(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
    });
  }

  onZoneFieldChange(
    row: ZoneFieldRow,
    key: keyof Pick<ZoneFieldRow, 'x' | 'y' | 'length' | 'width' | 'angle'>,
    value: number
  ): void {
    this.fieldDomainStore.updateZone(row.id, {
      [key]: Number(value),
    } as Partial<ZoneFieldRow>);
  }

  openZonePathLossDialog(rowId: string): void {
    this.zonePathLossClick.emit(rowId);
  }

  // Observe
  onClearObserve(item: ObserveFieldRow): void {
    this.fieldDomainStore.removeObserve(item.id);
  }

  onObservePositionChange(row: ObserveFieldRow, pos: RelativeMeters): void {
    this.fieldDomainStore.updateObserve(row.id, {
      x: Number(pos.x),
      y: Number(pos.y),
    });
  }

  onObserveFieldChange(
    row: ObserveFieldRow,
    key: keyof Pick<ObserveFieldRow, 'x' | 'y'>,
    value: number
  ): void {
    this.fieldDomainStore.updateObserve(row.id, {
      [key]: Number(value),
    } as Partial<ObserveFieldRow>);
  }

  /* -------------------- Pathloss Modal -------------------- */

  pathlossDialogOpen = false;
  pathlossModels: PathlossRow[] = [];
  pathlossModelsLoading = false;
  pathlossDraft5gId = 1;
  pathlossDraftWifiId = -1;

  get show5gPathLossRow(): boolean {
    return is5gPathLossEnabled(normalizeProjectNetworkType(this.fieldSettingsState?.networkType));
  }

  get showWifiPathLossRow(): boolean {
    return isWifiPathLossEnabled(normalizeProjectNetworkType(this.fieldSettingsState?.networkType));
  }

  get selectedPathloss5gModel(): PathlossRow | null {
    return this.findPathlossModelById(this.pathlossDraft5gId);
  }

  get selectedPathlossWifiModel(): PathlossRow | null {
    return this.findPathlossModelById(this.pathlossDraftWifiId);
  }

  pathlossOptionLabel(model: PathlossRow): string {
    return formatPathLossModelOptionLabel(model.name, model.property === 'default');
  }

  openPathlossDialog(): void {
    const network = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    const current = normalizeDefaultPathLossModel(
      this.fieldSettingsState.defaultPathLossModel,
      network
    );
    this.pathlossDraft5gId = current['5g'] > 0 ? current['5g'] : 1;
    this.pathlossDraftWifiId = current.wifi > 0 ? current.wifi : 1;
    this.pathlossDialogOpen = true;
    void this.loadPathlossModels();
  }

  closePathlossDialog(): void {
    this.pathlossDialogOpen = false;
  }

  savePathlossModel(): void {
    const network = normalizeProjectNetworkType(this.fieldSettingsState.networkType);
    const next: DefaultPathLossModel = {
      '5g': this.show5gPathLossRow ? Number(this.pathlossDraft5gId) : -1,
      wifi: this.showWifiPathLossRow ? Number(this.pathlossDraftWifiId) : -1,
    };
    this.fieldSettingsState.defaultPathLossModel = normalizeDefaultPathLossModel(next, network);
    this.closePathlossDialog();
  }

  private async loadPathlossModels(): Promise<void> {
    this.pathlossModelsLoading = true;
    try {
      const list = await this.pathLossModelService.getPathLossModelList();
      this.pathlossModels = list;
      this.ensureDraftIdsInList();
    } catch (err) {
      console.error('[Pathloss] getPathLossModel failed', err);
      this.pathlossModels = [];
    } finally {
      this.pathlossModelsLoading = false;
    }
  }

  private ensureDraftIdsInList(): void {
    if (!this.pathlossModels.length) return;
    const firstId = this.pathlossModels[0].id;
    const defaultRow = this.pathlossModels.find((m) => m.property === 'default');
    const fallbackId = defaultRow?.id ?? firstId;

    if (this.show5gPathLossRow && !this.findPathlossModelById(this.pathlossDraft5gId)) {
      this.pathlossDraft5gId = fallbackId;
    }
    if (this.showWifiPathLossRow && !this.findPathlossModelById(this.pathlossDraftWifiId)) {
      this.pathlossDraftWifiId = fallbackId;
    }
  }

  private findPathlossModelById(id: number): PathlossRow | null {
    const parsed = Number(id);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return this.pathlossModels.find((m) => m.id === parsed) ?? null;
  }

  private ensureSolverConfig(): void {
    if (!this.fieldSettingsState) return;
    this.fieldSettingsState.solverConfig = this.fieldSettingsState.solverConfig
      ? normalizePublicSolverConfig(this.fieldSettingsState.solverConfig)
      : createDefaultPublicSolverConfig();
  }
}
