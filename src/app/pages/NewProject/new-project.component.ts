import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { GlbTestService } from 'src/app/services/glb-test.service';
import { CommittedMapData } from 'src/app/models/committed-map-data.model';
import { AlertService } from 'src/app/services/alert.service';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { take } from 'rxjs/operators';
import { ResultDataService } from 'src/app/services/result-data.service';
import { AuthService } from 'src/app/services/auth.service';
import { TaskApiService } from 'src/app/services/task-api.service';
import { FieldSizeMeters, GlbBoundsService } from 'src/app/services/glb-bounds.service';
import { environment } from 'src/environments/environment';
import { isDuplicateTaskName } from 'src/app/utils/task-name.util';
import { normalizeCompleteCalcResultResponse, resolveTaskOutputMetadata } from 'src/app/utils/result-payload.util';

type ProjectSourceType = 'gis' | 'glb';
type HistoryTaskItem = {
  taskId: string;
  taskName: string;
  protocol: string;
  createTime: string;
};
type HistoryGroupItem = {
  groupId: number;
  taskId: string;
  taskName: string;
  protocol: string;
  createTime: string;
  groupTask: HistoryTaskItem[];
};
type NetworkOption = { value: '5G' | 'WiFi' | '5G+WiFi'; label: string };
type BandOption = { value: string; label: string };

@Component({
  selector: 'app-new-project',
  templateUrl: './new-project.component.html',
  styleUrls: ['./new-project.component.scss'],
})
export class NewProjectComponent implements OnInit {
  /** 勿用 getter 在模板 *ngFor：每輪 CD 新陣列／新物件會導致 radio 被整批銷毀重建，嚴重時主執行緒卡死。 */
  networkOptions: NetworkOption[] = [];

  projects: HistoryGroupItem[] = [];
  expandedGroupIds = new Set<number>();
  deleting = false;

  showCreateModal = false;   // 視窗1
  showGisPicker = false;     // 視窗2（MapPicker）

  draftForm: any = {
    projectName: '',
    fieldMapSource: 'gis', // 預設 GIS
    fieldSize: { length: 10, width: 10, height: 3 },
    networkType: '5G',
    band: 'n78',
    wifiBand: '2.4GHz',
  };

  sourceType: ProjectSourceType = 'gis';

  selectedGisFile: File | null = null;
  selectedGlbFile: File | null = null;
  glbFieldSizeLoading = false;
  glbFieldSizeAuto = false;
  glbDefaultFieldSize: FieldSizeMeters | null = null;

  projectName = '未命名專案';
  existingTaskNames: string[] = [];

  // -------------------- GIS Map Picker Modal (Phase 1 skeleton) --------------------
  constructor(
    private router: Router,
    private draft: ProjectDraftService,
    private glbTestService: GlbTestService,
    private alertService: AlertService,
    private http: HttpClient,
    private resultData: ResultDataService,
    public auth: AuthService,
    private glbBounds: GlbBoundsService,
    private taskApi: TaskApiService
  ) {}

  ngOnInit(): void {
    this.ensureAllowedNetworkType();
    void this.loadHistoryProjects();
  }

  trackByNetworkOption(_index: number, option: NetworkOption): string {
    return option.value;
  }

  trackByBandOption(_index: number, option: BandOption): string {
    return option.value;
  }

  fiveGBandOptions: BandOption[] = [
    { value: 'n78', label: 'n78' },
    { value: 'n79', label: 'n79' },
    { value: 'n257', label: 'n257' },
    { value: 'n258', label: 'n258' },
  ];

  mixedFiveGBandOptions: BandOption[] = [
    { value: 'n78', label: 'n78' },
    { value: 'n79', label: 'n79' },
  ];

  wifiBandOptions: BandOption[] = [
    { value: '2.4GHz', label: '2.4GHz' },
    { value: '5GHz', label: '5GHz' },
    { value: '6GHz', label: '6GHz' },
    { value: '900MHz', label: '900MHz' },
  ];

  get showFiveGBandField(): boolean {
    return this.draftForm.networkType === '5G' || this.draftForm.networkType === '5G+WiFi';
  }

  get showWifiBandField(): boolean {
    return this.draftForm.networkType === 'WiFi' || this.draftForm.networkType === '5G+WiFi';
  }

  get currentFiveGBandOptions(): BandOption[] {
    return this.draftForm.networkType === '5G+WiFi'
      ? this.mixedFiveGBandOptions
      : this.fiveGBandOptions;
  }

  get isProjectNameEmpty(): boolean {
    return !String(this.draftForm.projectName ?? '').trim();
  }

  get isProjectNameDuplicate(): boolean {
    if (this.isProjectNameEmpty) {
      return false;
    }
    return isDuplicateTaskName(this.draftForm.projectName, this.existingTaskNames);
  }

  get canConfirmCreate(): boolean {
    return !this.isProjectNameEmpty && !this.isProjectNameDuplicate;
  }

  onNetworkTypeChange(networkType: NetworkOption['value']): void {
    this.draftForm.networkType = networkType;
    this.ensureValidBandsForNetwork();
  }

  private refreshNetworkOptions(): void {
    const all: NetworkOption[] = [
      { value: '5G', label: '5G' },
      { value: 'WiFi', label: 'Wi-Fi' },
      { value: '5G+WiFi', label: '5G + Wi-Fi' },
    ];
    this.networkOptions = all.filter((option) => this.auth.canUseNetwork(option.value));
  }

  private async loadHistoryProjects(): Promise<void> {
    const auth = this.resolveHistoryAuth();

    try {
      const url = `${environment.apiUrl}/api/history/${auth.id}/${auth.session}`;
      console.log('[NewProject] load history', { url, id: auth.id, session: auth.session });
      const res = await firstValueFrom(this.http.get<any>(url));
      const rawHistory = Array.isArray(res?.history) ? res.history : [];

      this.projects = rawHistory.map((row: any, index: number) => this.mapHistoryGroupItem(row, index));
    } catch (err) {
      console.error('[NewProject] load history failed', err);
      this.projects = [];
    }
  }

  private resolveHistoryAuth(): { id: string; session: string } {
    const id = this.auth.getUserId();
    const session = this.auth.getSessionInfo();

    return { id, session };
  }

  private pickFirstLocalStorageValue(keys: string[]): string {
    for (const key of keys) {
      try {
        const val = localStorage.getItem(key);
        if (typeof val === 'string' && val.trim()) return val.trim();
      } catch {}
    }
    return '';
  }

  private mapHistoryGroupItem(raw: any, fallbackIndex: number): HistoryGroupItem {
    const normalizedGroupId = this.normalizeGroupId(raw?.groupId, fallbackIndex);
    const childrenRaw = Array.isArray(raw?.groupTask) ? raw.groupTask : [];
    const parentProtocol = String(raw?.protocol ?? '');
    const groupTask = childrenRaw.map((task: any) =>
      this.mapHistoryTaskItem(task, parentProtocol)
    );

    return {
      groupId: normalizedGroupId,
      taskId: String(raw?.taskId ?? ''),
      taskName: String(raw?.taskName ?? ''),
      protocol: parentProtocol,
      createTime: String(raw?.createTime ?? ''),
      groupTask,
    };
  }

  private mapHistoryTaskItem(raw: any, parentProtocol: string): HistoryTaskItem {
    return {
      taskId: String(raw?.taskId ?? ''),
      taskName: String(raw?.taskName ?? ''),
      protocol: String(raw?.protocol ?? parentProtocol ?? ''),
      createTime: String(raw?.createTime ?? ''),
    };
  }

  private normalizeGroupId(value: unknown, fallback: number): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  toggleGroup(groupId: number): void {
    if (this.expandedGroupIds.has(groupId)) {
      this.expandedGroupIds.delete(groupId);
    } else {
      this.expandedGroupIds.add(groupId);
    }
  }

  isExpanded(groupId: number): boolean {
    return this.expandedGroupIds.has(groupId);
  }

  hasChildren(row: HistoryGroupItem): boolean {
    return Array.isArray(row.groupTask) && row.groupTask.length > 0;
  }

  onEditHistoryTask(row: Pick<HistoryTaskItem, 'taskId' | 'taskName'>): void {
    const taskId = String(row?.taskId ?? '').trim();
    if (!taskId) {
      this.alertService.error('編輯失敗：找不到 taskId');
      return;
    }

    const id = this.auth.getUserId();
    const sessionId = this.auth.getSessionInfo();

    this.taskApi
      .getHistoryDetail(id, sessionId, taskId)
      .pipe(take(1))
      .subscribe({
        next: (detail) => {
          const normalizedDetail = normalizeCompleteCalcResultResponse(detail);
          const detailMeta = resolveTaskOutputMetadata(normalizedDetail);
          const input = normalizedDetail?.input ?? {};
          const map = input?.map ?? {};
          const mapSource = map?.mapSource ?? {};
          const bbox = mapSource?.gis?.bbox ?? {};
          const minLat = Number(bbox?.minLat);
          const minLon = Number(bbox?.minLon);
          const maxLat = Number(bbox?.maxLat);
          const maxLon = Number(bbox?.maxLon);
          const hasValidBbox =
            Number.isFinite(minLat) &&
            Number.isFinite(minLon) &&
            Number.isFinite(maxLat) &&
            Number.isFinite(maxLon);

          if (!hasValidBbox) {
            this.alertService.error('編輯失敗：此專案缺少 GIS 範圍資料，無法重建場域。');
            return;
          }

          const floorInfo0 = Array.isArray(map?.floorInfo) ? map.floorInfo[0] : null;
          const floorHeight = Number(floorInfo0?.floorHeight);
          const height = Number.isFinite(floorHeight) && floorHeight > 0 ? floorHeight : 3.5;
          const protocol = String(map?.protocol ?? row?.taskName ?? '');
          const networkType = this.normalizeHistoryNetworkType(protocol);
          const resolution = Number(map?.resolution);
          const cutHeights = Array.isArray(map?.height?.[0]?.sliceHeight) ? map.height[0].sliceHeight : [1.05];
          const safeCutHeights = cutHeights
            .map((v: any) => Number(v))
            .filter((v: number) => Number.isFinite(v) && v > 0)
            .slice(0, 3);

          const projectName = String(
            detailMeta.taskName || normalizedDetail?.taskName || row?.taskName || '未命名專案'
          );
          this.draft.setProjectName(projectName);
          this.draft.setProjectMeta({
            projectName,
            fieldMapSource: mapSource?.type === 'glb' ? 'glb' : 'gis',
            networkType,
            band: this.resolveHistoryBand(input, networkType),
            wifiBand: this.resolveHistoryWifiBand(input, networkType),
            fieldSize: {
              length: Number(map?.length ?? 0) || 0,
              width: Number(map?.width ?? 0) || 0,
              height,
            },
            heatmapGrid: Number.isFinite(resolution) && resolution > 0 ? `${resolution}x${resolution}` : '1x1',
            cutHeights: safeCutHeights.map((v: number) => String(v)),
          });

          this.draft.setHistoryDetailDraft({
            ...normalizedDetail,
            taskId: detailMeta.taskId || taskId,
          });
          this.draft.setCommittedMap({
            provider: 'osm',
            zoom: 17,
            committedAtISO: new Date().toISOString(),
            bbox: {
              south: minLat,
              west: minLon,
              north: maxLat,
              east: maxLon,
            },
          });

          this.resultData.resetToEdit();
          this.router.navigate(['/editscene']);
        },
        error: (err) => {
          console.error('[NewProject] getHistoryDetail failed', err);
          const msg = String(err?.error?.msg ?? err?.message ?? '').trim();
          this.alertService.error(msg ? `編輯失敗：${msg}` : '編輯失敗，請稍後再試。');
        },
      });
  }

  private normalizeHistoryNetworkType(protocol: string): '5G' | 'WiFi' | '5G+WiFi' {
    const text = String(protocol ?? '').toLowerCase();
    const has5g = text.includes('5g');
    const hasWifi = text.includes('wi-fi') || text.includes('wifi');
    if (has5g && hasWifi) return '5G+WiFi';
    if (hasWifi) return 'WiFi';
    return '5G';
  }

  private resolveHistoryBand(input: any, networkType: '5G' | 'WiFi' | '5G+WiFi'): string {
    if (networkType === 'WiFi') return '';
    const defaultBs0 = input?.bsList?.defaultBs?.[0];
    const band = String(defaultBs0?.params?.band ?? '').trim();
    return band || 'n78';
  }

  private resolveHistoryWifiBand(input: any, networkType: '5G' | 'WiFi' | '5G+WiFi'): string {
    if (networkType === '5G') return '';
    const defaultAp0 = input?.apList?.defaultAp?.[0];
    const wifiBand = String(defaultAp0?.params?.band ?? input?.wifiBand ?? '').trim();
    return wifiBand || '2.4GHz';
  }

  onDeleteGroupClick(row: HistoryGroupItem): void {
    if (!this.auth.canAddDelete() || this.deleting) {
      return;
    }

    const groupId = row.groupId;
    const label = row.taskName || `群組 ${groupId}`;
    const message = this.hasChildren(row)
      ? `確定要刪除專案「${label}」及其所有版本嗎？此操作無法復原。`
      : `確定要刪除專案「${label}」嗎？此操作無法復原。`;

    this.alertService.question(message).subscribe((ok) => {
      if (!ok) return;

      this.deleting = true;
      const sessionId = this.auth.getSessionInfo();
      this.taskApi
        .deleteTaskGroup(groupId, sessionId)
        .pipe(take(1))
        .subscribe({
          next: (res) => {
            const count = res?.deletedCount;
            const suffix =
              typeof count === 'number' && count > 0 ? `（共 ${count} 筆）` : '';
            this.alertService.success(`刪除成功${suffix}`);
            this.expandedGroupIds.delete(groupId);
            void this.loadHistoryProjects();
          },
          error: (err) => {
            console.error('[NewProject] deleteTaskGroup failed', err);
            this.alertService.error(this.resolveDeleteErrorMessage(err));
          },
          complete: () => {
            this.deleting = false;
          },
        });
    });
  }

  onDeleteTaskClick(row: HistoryTaskItem): void {
    if (!this.auth.canAddDelete() || this.deleting) {
      return;
    }

    const taskId = String(row.taskId ?? '').trim();
    if (!taskId) {
      this.alertService.error('刪除失敗：找不到 taskId');
      return;
    }

    const label = row.taskName || taskId;
    this.alertService
      .question(`確定要刪除版本「${label}」嗎？此操作無法復原。`)
      .subscribe((ok) => {
        if (!ok) return;

        this.deleting = true;
        const sessionId = this.auth.getSessionInfo();
        this.taskApi
          .deleteTask(taskId, sessionId)
          .pipe(take(1))
          .subscribe({
            next: () => {
              this.alertService.success('刪除成功');
              void this.loadHistoryProjects();
            },
            error: (err) => {
              console.error('[NewProject] deleteTask failed', err);
              this.alertService.error(this.resolveDeleteErrorMessage(err));
            },
            complete: () => {
              this.deleting = false;
            },
          });
      });
  }

  private resolveDeleteErrorMessage(err: any): string {
    const status = Number(err?.status);
    const msg = String(err?.error?.msg ?? err?.message ?? '').trim();

    if (status === 401) return '刪除失敗：尚未登入或 session 已失效，請重新登入。';
    if (status === 404) return msg || '刪除失敗：找不到指定的專案或版本。';
    if (status === 400) return msg || '刪除失敗：參數格式不正確。';
    if (msg) return `刪除失敗：${msg}`;
    return '刪除失敗，請稍後再試。';
  }

  onOpenCreateModal(): void {
    if (!this.auth.canAddDelete()) {
      return;
    }
    this.ensureAllowedNetworkType();
    this.showCreateModal = true;
    void this.loadExistingTaskNames();
  }

  onCloseCreateModal(): void {
    this.showCreateModal = false;
  }

  get isFieldSizeAtDefault(): boolean {
    if (!this.glbDefaultFieldSize) {
      return true;
    }

    return (
      this.normalizeFieldSizeValue(this.draftForm.fieldSize.length) ===
        this.normalizeFieldSizeValue(this.glbDefaultFieldSize.length) &&
      this.normalizeFieldSizeValue(this.draftForm.fieldSize.width) ===
        this.normalizeFieldSizeValue(this.glbDefaultFieldSize.width) &&
      this.normalizeFieldSizeValue(this.draftForm.fieldSize.height) ===
        this.normalizeFieldSizeValue(this.glbDefaultFieldSize.height)
    );
  }

  resetFieldSizeToDefault(): void {
    if (!this.glbDefaultFieldSize) {
      return;
    }

    this.draftForm.fieldSize = {
      length: this.normalizeFieldSizeValue(this.glbDefaultFieldSize.length),
      width: this.normalizeFieldSizeValue(this.glbDefaultFieldSize.width),
      height: this.normalizeFieldSizeValue(this.glbDefaultFieldSize.height),
    };
  }

  onCreateConfirm(): void {
    this.ensureAllowedNetworkType();
    this.ensureValidBandsForNetwork();
    if (!this.draftForm.networkType) {
      this.alertService.info('目前帳號沒有可新增的網路種類權限');
      return;
    }
    if (!this.canConfirmCreate) {
      return;
    }

    // 這裡是視窗1按下「確認」
    const projectName = String(this.draftForm.projectName ?? '').trim();
    const meta = {
      ...this.draftForm,
      projectName,
      band: this.showFiveGBandField ? this.draftForm.band : '',
      wifiBand: this.showWifiBandField ? this.draftForm.wifiBand : '',
      createdAtISO: new Date().toISOString(),
    };

    // 保存專案名稱到 Service
    this.draft.setProjectName(projectName);

    // ✅ GLB 測試分支：直接跳轉到 GLBmap
    if (meta.fieldMapSource === 'glb') {
      // 檢查是否有選擇檔案
      if (!this.selectedGlbFile) {
        this.alertService.info('請先選擇 GLB 檔案');
        return;
      }

      // 儲存檔案與專案 meta（含場域尺寸）供 GLBmap 使用
      this.glbTestService.setFile(this.selectedGlbFile);
      this.glbTestService.isGlbMode = true;
      this.draft.setProjectMeta(meta);

      console.log('[NewProject] confirm form with GLB -> navigate to GLBmap', {
        fileName: this.selectedGlbFile.name,
        fileSize: this.glbTestService.getFileSize(),
      });

      // 關閉彈窗並跳轉
      this.showCreateModal = false;
      this.router.navigate(['/GLBmap']);
      return;
    }

    // ✅ GIS 分支：開啟 MapPicker 第二步
    if (meta.fieldMapSource === 'gis') {
      console.log('[NewProject] confirm form -> open MapPicker', meta);
      this.draft.setProjectMeta(meta);
      this.showCreateModal = false;
      this.showGisPicker = true;
      return;
    }
  }

  onPickFile(evt: Event, type: ProjectSourceType): void {
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    // GLB 檔案驗證
    if (type === 'glb' && file) {
      // 檢查副檔名
      if (!file.name.toLowerCase().endsWith('.glb')) {
        this.alertService.info('請只選擇 .glb 檔案');
        input.value = ''; // 清空輸入
        this.selectedGlbFile = null;
        this.glbDefaultFieldSize = null;
        return;
      }

      // 檢查 MIME type（可選但建議）
      if (file.type && !file.type.includes('gltf') && !file.type.includes('octet-stream')) {
        console.warn('[NewProject] Unusual MIME type for GLB file:', file.type);
      }

      this.selectedGlbFile = file;
      this.glbFieldSizeAuto = false;
      void this.applyGlbDefaultFieldSize(file);
    }

    if (type === 'gis') this.selectedGisFile = file;

    console.log('[NewProject] file picked', { type, fileName: file?.name });
  }

  onCancelGisPicker(): void {
    this.showGisPicker = false;
    this.showCreateModal = true;
    console.log('[NewProject] MapPicker back -> return to Create Modal (keep draft)');
  }

  onCommittedFromPicker(committed: CommittedMapData): void {
    console.log('[NewProject] committed from MapPicker -> create & go EditScene', committed);
    this.draft.setCommittedMap(committed);
    this.showGisPicker = false;
    // ResultDataService 為 root 單例：先前若已在 EditScene 進入過結果模式，viewMode 會維持 result；
    // 新建專案進場時必須回到編輯模式，否則會沿用舊的結果模式 UI。
    this.resultData.resetToEdit();
    this.router.navigate(['/editscene']);
  }

  private async applyGlbDefaultFieldSize(file: File): Promise<void> {
    this.glbFieldSizeLoading = true;
    try {
      const size = await this.glbBounds.measureFieldSizeMeters(file);
      this.glbDefaultFieldSize = { ...size };
      this.draftForm.fieldSize = { ...size };
      this.glbFieldSizeAuto = true;
    } catch (err) {
      console.warn('[NewProject] GLB field size measure failed', err);
      this.alertService.info('無法自動讀取 GLB 尺寸，請手動輸入場域尺寸');
      this.glbDefaultFieldSize = null;
      this.glbFieldSizeAuto = false;
    } finally {
      this.glbFieldSizeLoading = false;
    }
  }

  private normalizeFieldSizeValue(value: number): number {
    const nextValue = Number(value);
    if (!Number.isFinite(nextValue) || nextValue <= 0) {
      return 0;
    }
    return Math.round(nextValue * 100) / 100;
  }

  private ensureAllowedNetworkType(): void {
    this.refreshNetworkOptions();
    const options = this.networkOptions;
    const currentAllowed = options.some((option) => option.value === this.draftForm.networkType);
    if (!currentAllowed) {
      this.draftForm.networkType = options[0]?.value ?? '';
    }
    this.ensureValidBandsForNetwork();
  }

  private async loadExistingTaskNames(): Promise<void> {
    const auth = this.resolveHistoryAuth();
    try {
      const res = await firstValueFrom(
        this.taskApi.getTaskNameGroupList(auth.id, auth.session)
      );
      this.existingTaskNames = (res?.taskNameGroupList ?? [])
        .map((item) => String(item.taskName ?? '').trim())
        .filter(Boolean);
    } catch (err) {
      console.error('[NewProject] load taskNameGroupList failed', err);
      this.existingTaskNames = [];
    }
  }

  private ensureValidBandsForNetwork(): void {
    const fiveGOptions = this.currentFiveGBandOptions;
    if (this.showFiveGBandField && !fiveGOptions.some((option) => option.value === this.draftForm.band)) {
      this.draftForm.band = fiveGOptions[0]?.value ?? 'n78';
    }

    if (this.showWifiBandField && !this.wifiBandOptions.some((option) => option.value === this.draftForm.wifiBand)) {
      this.draftForm.wifiBand = this.wifiBandOptions[0]?.value ?? '2.4GHz';
    }
  }

}
