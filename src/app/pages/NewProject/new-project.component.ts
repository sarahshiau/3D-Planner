import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { ProjectDraftService } from 'src/app/services/project-draft.service';
import { GlbTestService } from 'src/app/services/glb-test.service';
import { CommittedMapData } from 'src/app/models/committed-map-data.model';
import { AlertService } from 'src/app/services/alert.service';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ResultDataService } from 'src/app/services/result-data.service';
import { AuthService } from 'src/app/services/auth.service';
import { FieldSizeMeters, GlbBoundsService } from 'src/app/services/glb-bounds.service';
import { environment } from 'src/environments/environment';

type ProjectSourceType = 'gis' | 'glb';
type HistoryTaskItem = {
  groupId: number;
  taskName: string;
  protocol: string;
  createTime: string;
};
type HistoryGroupItem = {
  groupId: number;
  taskName: string;
  protocol: string;
  createTime: string;
  groupTask: HistoryTaskItem[];
};
type NetworkOption = { value: '5G' | 'WiFi' | '5G+WiFi'; label: string };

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

  showCreateModal = false;   // 視窗1
  showGisPicker = false;     // 視窗2（MapPicker）

  draftForm: any = {
    projectName: '',
    fieldMapSource: 'gis', // 預設 GIS
    fieldSize: { length: 10, width: 10, height: 3 },
    networkType: '5G',
    band: 'n78',
  };

  sourceType: ProjectSourceType = 'gis';

  selectedGisFile: File | null = null;
  selectedGlbFile: File | null = null;
  glbFieldSizeLoading = false;
  glbFieldSizeAuto = false;
  glbDefaultFieldSize: FieldSizeMeters | null = null;

  projectName = '未命名專案';

  // -------------------- GIS Map Picker Modal (Phase 1 skeleton) --------------------
  constructor(
    private router: Router,
    private draft: ProjectDraftService,
    private glbTestService: GlbTestService,
    private alertService: AlertService,
    private http: HttpClient,
    private resultData: ResultDataService,
    public auth: AuthService,
    private glbBounds: GlbBoundsService
  ) {}

  ngOnInit(): void {
    this.ensureAllowedNetworkType();
    void this.loadHistoryProjects();
  }

  trackByNetworkOption(_index: number, option: NetworkOption): string {
    return option.value;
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
      const url = `${environment.apiUrl}/son/history/${encodeURIComponent(auth.id)}/${encodeURIComponent(auth.session)}`;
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
    const groupTask = childrenRaw.map((task: any, childIndex: number) =>
      this.mapHistoryTaskItem(task, normalizedGroupId, childIndex)
    );

    return {
      groupId: normalizedGroupId,
      taskName: String(raw?.taskName ?? ''),
      protocol: String(raw?.protocol ?? ''),
      createTime: String(raw?.createTime ?? ''),
      groupTask,
    };
  }

  private mapHistoryTaskItem(raw: any, parentGroupId: number, fallbackIndex: number): HistoryTaskItem {
    const normalizedGroupId = this.normalizeGroupId(raw?.groupId, parentGroupId * 1000 + fallbackIndex);
    return {
      groupId: normalizedGroupId,
      taskName: String(raw?.taskName ?? ''),
      protocol: String(raw?.protocol ?? ''),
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

  onOpenCreateModal(): void {
    if (!this.auth.canAddDelete()) {
      return;
    }
    this.ensureAllowedNetworkType();
    this.showCreateModal = true;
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
    if (!this.draftForm.networkType) {
      this.alertService.info('目前帳號沒有可新增的網路種類權限');
      return;
    }

    // 這裡是視窗1按下「確認」
    const meta = {
      ...this.draftForm,
      createdAtISO: new Date().toISOString(),
    };

    // 保存專案名稱到 Service
    const projectName = meta.projectName || '工業技術研究院 中興院區';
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
  }

}
