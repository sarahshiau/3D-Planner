import { TranslationService } from '../../services/translation.service';
import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MapPickerComponent } from 'src/app/components/map-picker/map-picker.component';
import { Component, DestroyRef, Injector, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { GlbTestService } from 'src/app/services/glb-test.service';
import { CommittedMapData } from 'src/app/models/committed-map-data.model';
import { AlertService } from 'src/app/services/alert.service';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { take } from 'rxjs/operators';
import { AuthService } from 'src/app/services/auth.service';
import { TaskApiService } from 'src/app/services/task-api.service';
import type { FieldSizeMeters } from 'src/app/services/glb-bounds.service';
import { environment } from 'src/environments/environment';
import { isDuplicateTaskName } from 'src/app/utils/task-name.util';
import { readGisHistoryListLaunch } from 'src/app/features/planner/project/gis-project-history';

type ProjectSourceType = 'gis' | 'glb';
type HistoryTaskItem = {
  taskId: string;
  taskName: string;
  protocol: string;
  createTime: string;
};
type HistoryGroupItem = {
  groupId: number | null;
  expanded: boolean;
  taskId: string;
  taskName: string;
  protocol: string;
  createTime: string;
  groupTask: HistoryTaskItem[];
};
type NetworkOption = { value: '5G' | 'WiFi' | '5G+WiFi'; label: string };
type BandOption = { value: string; label: string };

@Component({
  standalone: true,
  imports: [TranslateModule, CommonModule, FormsModule, MapPickerComponent],
  selector: 'app-new-project',
  templateUrl: './new-project.component.html',
  styleUrls: ['./new-project.component.scss'],
})
export class NewProjectComponent implements OnInit {
  private readonly language = inject(TranslationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private launchRequestVersion = 0;
  /** 勿用 getter 在模板 *ngFor：每輪 CD 新陣列／新物件會導致 radio 被整批銷毀重建，嚴重時主執行緒卡死。 */
  networkOptions: NetworkOption[] = [];

  projects: HistoryGroupItem[] = [];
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
    public auth: AuthService,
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
    { value: 'n1', label: 'n1' },
    { value: 'n41', label: 'n41' },
    { value: 'n257', label: 'n257' },
    { value: 'n258', label: 'n258' },
  ];

  mixedFiveGBandOptions: BandOption[] = [
    { value: 'n78', label: 'n78' },
    { value: 'n79', label: 'n79' },
    { value: 'n1', label: 'n1' },
    { value: 'n41', label: 'n41' },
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
    const fileReady = this.draftForm.fieldMapSource !== 'glb' ||
      (!!this.selectedGlbFile && !this.glbFieldSizeLoading);
    return fileReady && !this.isProjectNameEmpty && !this.isProjectNameDuplicate;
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
            const res = await firstValueFrom(this.http.get<any>(url));
      const rawHistory = Array.isArray(res?.history) ? res.history : [];

      const expandedIds = new Set(this.projects.filter(row => row.expanded).map(row => row.groupId));
      this.projects = rawHistory.map((row: any) => this.mapHistoryGroupItem(row, expandedIds));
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

  private mapHistoryGroupItem(raw: any, expandedIds: ReadonlySet<number | null>): HistoryGroupItem {
    const groupId = this.normalizeGroupId(raw?.groupId);
    const childrenRaw = Array.isArray(raw?.groupTask) ? raw.groupTask : [];
    const parentProtocol = String(raw?.protocol ?? '');
    const groupTask = childrenRaw.map((task: any) =>
      this.mapHistoryTaskItem(task, parentProtocol)
    );

    return {
      groupId,
      expanded: groupId !== null && expandedIds.has(groupId),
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

  private normalizeGroupId(value: unknown): number | null {
    if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) value = Number(value);
    return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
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

    const requestVersion = ++this.launchRequestVersion;
    this.taskApi
      .getHistoryDetail(id, sessionId, taskId)
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          if (requestVersion !== this.launchRequestVersion) return;
          const launch = readGisHistoryListLaunch(detail, { taskId, taskName: row.taskName });
          if (!launch.committed) {
            this.alertService.error('編輯失敗：此專案缺少 GIS 範圍資料，無法重建場域。');
            return;
          }
          this.draft.clearPendingLaunch();
          this.draft.setProjectName(launch.meta.projectName);
          this.draft.setProjectMeta(launch.meta);
          this.draft.setHistoryDetailDraft(launch.history);
          this.draft.setCommittedMap(launch.committed);
          this.router.navigate(['/editscene']);
        },
        error: (err) => {
          if (requestVersion !== this.launchRequestVersion) return;
          console.error('[NewProject] getHistoryDetail failed', err);
          const msg = String(err?.error?.msg ?? err?.message ?? '').trim();
          this.alertService.error(msg ? this.language.instant('編輯失敗：{{message}}', { message: msg }) : '編輯失敗，請稍後再試。');
        },
      });
  }

  onDeleteGroupClick(row: HistoryGroupItem): void {
    if (!this.auth.canAddDelete() || this.deleting || row.groupId === null) {
      return;
    }

    const groupId = row.groupId;
    const label = row.taskName || this.language.instant('群組 {{id}}', { id: groupId });
    const message = this.hasChildren(row)
      ? this.language.instant('確定要刪除專案「{{name}}」及其所有版本嗎？此操作無法復原。', { name: label })
      : this.language.instant('確定要刪除專案「{{name}}」嗎？此操作無法復原。', { name: label });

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
              typeof count === 'number' && count > 0 ? this.language.instant('（共 {{count}} 筆）', { count }) : '';
            this.alertService.success(this.language.instant('刪除成功{{summary}}', { summary: suffix }));
            row.expanded = false;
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
      .question(this.language.instant('確定要刪除版本「{{name}}」嗎？此操作無法復原。', { name: label }))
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
    if (msg) return this.language.instant('刪除失敗：{{message}}', { message: msg });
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

    ++this.launchRequestVersion;
    this.draft.clearPendingLaunch();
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

      
      // 關閉彈窗並跳轉
      this.showCreateModal = false;
      this.router.navigate(['/GLBmap']);
      return;
    }

    // ✅ GIS 分支：開啟 MapPicker 第二步
    if (meta.fieldMapSource === 'gis') {
            this.draft.setProjectMeta(meta);
      this.showCreateModal = false;
      this.showGisPicker = true;
      return;
    }
  }

  onPickFile(evt: Event, type: ProjectSourceType): void {
    const input = evt.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    if (type === 'gis') {
      this.selectedGisFile = file;
      return;
    }
    this.selectedGlbFile = null;
    this.glbFieldSizeLoading = false;
    this.glbFieldSizeAuto = false;
    this.glbDefaultFieldSize = null;
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      this.alertService.info('請只選擇 .glb 檔案');
      input.value = '';
      return;
    }
    if (file.type && !file.type.includes('gltf') && !file.type.includes('octet-stream')) {
      console.warn('[NewProject] Unusual MIME type for GLB file:', file.type);
    }
    this.selectedGlbFile = file;
    void this.applyGlbDefaultFieldSize(file);
  }

  onCancelGisPicker(): void {
    this.showGisPicker = false;
    this.showCreateModal = true;
      }

  onCommittedFromPicker(committed: CommittedMapData): void {
        this.draft.setCommittedMap(committed);
    this.showGisPicker = false;
    this.router.navigate(['/editscene']);
  }

  private async applyGlbDefaultFieldSize(file: File): Promise<void> {
    this.glbFieldSizeLoading = true;
    try {
      const { GlbBoundsService } = await import('src/app/services/glb-bounds.service');
      if (this.selectedGlbFile !== file) return;
      const size = await this.injector.get(GlbBoundsService).measureFieldSizeMeters(file);
      if (this.selectedGlbFile !== file) return;
      this.glbDefaultFieldSize = { ...size };
      this.draftForm.fieldSize = { ...size };
      this.glbFieldSizeAuto = true;
    } catch (err) {
      if (this.selectedGlbFile !== file) return;
      console.warn('[NewProject] GLB field size measure failed', err);
      this.alertService.info('無法自動讀取 GLB 尺寸，請手動輸入場域尺寸');
      this.glbDefaultFieldSize = null;
      this.glbFieldSizeAuto = false;
    } finally {
      if (this.selectedGlbFile === file) this.glbFieldSizeLoading = false;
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
