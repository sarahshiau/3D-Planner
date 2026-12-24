import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, Output, OnInit, OnDestroy } from '@angular/core';
import { Subject, take, finalize, switchMap, firstValueFrom } from 'rxjs';
import { RisApi, RisListRow, RisMaterialOption, UpdateRisPayload } from '../../../models/ris.model';
import { RisService } from '../../../services/ris.service';
import { AlertService } from 'src/app/services/alert.service';
import { RisAddSubmitPayload } from '../ris-add-modal/ris-add-modal.component';

type PresetType = 'system' | 'custom';
type RisManageRow = RisListRow & {
  __uiKey?: string;
  __uiStatus?: 'ready' | 'uploading' | 'error' | 'deleting';
};


@Component({
  selector: 'app-ris-manage-modal',
  templateUrl: './ris-manage-modal.component.html',
  styleUrls: ['./ris-manage-modal.component.scss'],
})
export class RisManageModalComponent implements OnInit, OnDestroy {
  private readonly language = inject(TranslationService);
  @Input() zIndexBase = 3000;
  @Output() close = new EventEmitter<void>();

  preset: PresetType = 'system';
  rows: RisManageRow[] = [];
  page = 1;
  pageSize = 8;
  loadingList = false;
  loadingMaterials = false;
  materialLoadError: string | null = null;
  materialOptions: RisMaterialOption[] = [];
  errorMsg: string | null = null;

  // ===== [RIS][ADD][UI_STATE] =====
  adding = false;
  deleting = false;
  private __pendingKeySeq = 0;

  private destroy$ = new Subject<void>();

    // Add/Edit modal
  addOpen = false;
  editOpen = false;
  editTarget: RisManageRow | null = null;
  editingRow: any = null;

  openAdd(): void {
    if (!this.isCustom) return;
    this.ensureMaterialsLoaded(() => {
            this.addOpen = true;
    });
  }

  closeAdd(): void {
        this.addOpen = false;
  }

  openEdit(row: RisListRow): void {
    if (!this.isCustom) return;
    this.ensureMaterialsLoaded(() => {
      const sourceRow = this.resolveEditSourceRow(row);
            this.editTarget = row;
      this.editingRow = sourceRow;
      this.editOpen = true;
    });
  }

  /** 編輯表單需 API 原始欄位；列表列為格式化後的 RisListRow。 */
  private resolveEditSourceRow(row: RisListRow): RisListRow | RisApi {
    const id = Number(row?.id ?? 0);
    if (Number.isFinite(id) && id > 0) {
      const apiRow = this.risService.risApiCatalog.find(api => api.risID === id);
      if (apiRow) {
        return apiRow;
      }
    }
    return row;
  }

  closeEdit(): void {
        this.editOpen = false;
    this.editTarget = null;
    this.editingRow = null;
  }

  // ===== [RIS][ADD][PENDING_ROW] =====
  private buildPendingRowFromDraft(draft: any): RisManageRow {
    const key = `__pending_ris_${Date.now()}_${++this.__pendingKeySeq}`;
    const frequency = Array.isArray(draft?.frequency) ? draft.frequency : [0, 0];
    const elementNumber = Array.isArray(draft?.elementNumber) ? draft.elementNumber : [0, 0];
    const elementSize = Array.isArray(draft?.elementSize) ? draft.elementSize : [0, 0];

    return {
      __uiKey: key,
      __uiStatus: 'uploading',
      id: -1,
      name: draft?.risName ?? '(pending)',
      type: draft?.type ?? '',
      freqMHz: `${frequency[0] ?? 0} ~ ${frequency[1] ?? 0}`,
      vendor: draft?.manufacturer ?? '',
      materialId: Number(draft?.materialId) || 0,
      material: this.resolveMaterialLabel(draft?.materialId) ?? '',
      elementCount: Number(elementNumber[0] ?? 0) * Number(elementNumber[1] ?? 0),
      elementSizeMm: `${elementSize[0] ?? 0} x ${elementSize[1] ?? 0}`,
      avgPower: Number(draft?.risEnergy ?? 0),
      price: Number(draft?.risCost ?? 0),
      property: 'customized',
    };
  }

  private removePendingRow(key: string): void {
    this.rows = (this.rows ?? []).filter((r) => r?.__uiKey !== key);
  }

  // Add confirm：先 addRis 再 addProfile，成功後 refresh
  async onAddConfirm(payload: RisAddSubmitPayload): Promise<void> {
    this.closeAdd();

    if (this.adding) return;

    
    const risPayload = payload?.ris;
    const profilePayload = payload?.profile;

    if (!risPayload) {
      this.alertService.error('新增失敗：RIS 資料缺失');
      return;
    }
    if (!profilePayload?.file) {
      this.alertService.error('新增失敗：Profile 檔案缺失');
      return;
    }

    const pending = this.buildPendingRowFromDraft(risPayload);
    const pendingKey = pending.__uiKey || '';
    this.rows = [pending, ...(this.rows ?? [])];
    this.page = 1;

    this.adding = true;
    let pendingRemoved = false;
    let risID: number | null = null;

    try {
      const addResult = await firstValueFrom(this.risService.add(risPayload));
      risID = Number(addResult?.risID);

      if (!Number.isFinite(risID) || risID <= 0) {
        throw new Error('[RisManageModal] invalid risID from add response');
      }

      await firstValueFrom(this.risService.addRisProfile(risID, profilePayload));

      this.alertService.success('新增成功');

      this.removePendingRow(pendingKey);
      pendingRemoved = true;
      this.refreshList();
    } catch (err: any) {
      const status = err?.status;
      const message = err?.message || '';

      if (risID == null) {
        console.error('[RisManageModal] add RIS failed', { status });
        this.alertService.error('新增失敗：建立 RIS 未成功，請檢查欄位（尤其材質/頻段）或後端狀態。');
      } else {
        console.error('[RisManageModal] add profile failed', { risID, status });
        this.alertService.error(this.language.instant('反射面板 {{id}} 已建立，配置上傳失敗。請稍後到清單重新上傳。', { id: risID }));
      }
    } finally {
      if (!pendingRemoved) {
        this.removePendingRow(pendingKey);
      }
      this.adding = false;
    }
  }

  // Edit confirm：呼叫 service 更新，成功後 refresh
  onEditConfirm(payload: any): void {
    const id = this.editTarget?.id;
    if (id == null || !Number.isSafeInteger(id) || id <= 0) {
      this.alertService.error('反射面板編號無效，請重新整理清單。');
      return;
    }
    const transformedPayload: UpdateRisPayload = {
      id,
      risName: payload.name || '',
      type: payload.type === '主動' ? 'Active' : 'Passive',
      frequency: [
        Number(payload.freqStartMHz) || 0,
        Number(payload.freqEndMHz) || 0,
      ],
      materialId: Number(payload.materialId) || 0,
      manufacturer: payload.vendor || '',
      elementNumber: [
        Number(payload.elemCountX) || 0,
        Number(payload.elemCountY) || 0,
      ],
      elementSize: [
        Number(payload.elemSizeX) || 0,
        Number(payload.elemSizeY) || 0,
      ],
      property: 'customized' as const,
      risEnergy: Number(payload.avgPower) || 0,
      risCost: Number(payload.price) || 0,
    };

    this.risService
      .updateRisOnApi(transformedPayload)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.alertService.success('更新成功');
          this.closeEdit();
          this.refreshList(); // this will GET /api/getRis/{session}
        },
        error: (err) => {
          this.errorMsg = '更新反射面板失敗，請稍後再試。';
          console.error('[RisManageModal] update error:');
          this.alertService.error('更新失敗，請檢查欄位（尤其材質/頻段）或後端狀態。');
        },
      });
  }


  // ===== [RIS][VIEW_PROFILES][STATE] =====
  viewProfilesOpen = false;
  viewProfilesTarget: any = null;
  profilesRows: any[] = [];
  profilesLoading = false;

  // 第二層：配置管理
  configManageOpen = false;
  configTarget: { elementNumber: [number, number]; risID: number; risName: string; isCustom: boolean } | null = null;

  get isCustom(): boolean {
    return this.preset === 'custom';
  }

  get currentRows(): RisManageRow[] {
    const start = (this.page - 1) * this.pageSize;
    return this.rows.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil((this.rows ?? []).length / this.pageSize));
  }

  // ===== [RIS][Derived] existing names for Add/Edit validation =====
  get existingRisNames(): string[] {
    // rows 是 RisListRow[]，name 已經是 UI 顯示用名稱
    return (this.rows ?? [])
      .map(r => (r?.name ?? '').trim())
      .filter(n => !!n);
  }

  constructor(private readonly risService: RisService, private readonly alertService: AlertService) {}

  ngOnInit(): void {
    this.refreshList();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /**
   * Refresh the list from service based on current preset.
   * Now calls backend API first, then filters by preset.
   */
  refreshList(): void {
    // ===== [API-TPL v1.1][List Guard] =====
    if (this.loadingList) return;

    this.loadingList = true;
    this.errorMsg = null;

    this.risService
      .loadRisListFromApi()
      .pipe(
        // 後端 list sync 到 service rows$ 後，再取出對應 preset rows
        switchMap(() => this.risService.getRisRows(this.preset)),
        take(1),
        finalize(() => {
          // ===== [API-TPL v1.1][List Finally] =====
          this.loadingList = false;
        })
      )
      .subscribe({
        next: (rows) => {
          this.rows = rows;
          this.clampPage();
                  },
        error: (err) => {
          // ===== [API-TPL v1.1][Alert Spec] =====
          this.rows = [];
          this.errorMsg = '載入反射面板失敗，請稍後再試。';
          console.error('[RisManageModal] refreshList error:');
        },
      });
  }

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onPresetChange(next: PresetType): void {
    this.preset = next;
    this.page = 1;
    if (this.isCustom) {
      this.loadMaterialOptions();
    }
    if (this.loadingList || this.errorMsg) return;
    this.risService.getRisRows(this.preset).pipe(take(1)).subscribe(rows => {
      this.rows = rows;
      this.clampPage();
    });
  }

  private resolveMaterialLabel(materialId: number | string | undefined): string {
    const id = Number(materialId);
    if (!Number.isFinite(id) || id <= 0) return '';
    return this.materialOptions.find((m) => m.id === id)?.label ?? '';
  }

  private syncMaterialOptionsFromService(): void {
    this.materialOptions = this.risService.getMaterialOptionsSnapshot();
  }

  loadMaterialOptions(): void {
    if (this.loadingMaterials) return;

    this.loadingMaterials = true;
    this.materialLoadError = null;

    this.risService
      .loadRisMaterialFromApi()
      .pipe(take(1), finalize(() => { this.loadingMaterials = false; }))
      .subscribe({
        next: () => {
          this.syncMaterialOptionsFromService();
                  },
        error: (err) => {
          this.materialLoadError = '材質清單載入失敗，請稍後再試。';
          this.materialOptions = [];
          console.error('[RisManageModal] loadMaterialOptions error:');
        },
      });
  }

  private ensureMaterialsLoaded(onReady: () => void): void {
    if (this.materialOptions.length > 0) {
      onReady();
      return;
    }
    if (this.loadingMaterials) {
      this.alertService.info('材質清單載入中，請稍候');
      return;
    }

    this.loadingMaterials = true;
    this.materialLoadError = null;

    this.risService
      .loadRisMaterialFromApi()
      .pipe(take(1), finalize(() => { this.loadingMaterials = false; }))
      .subscribe({
        next: () => {
          this.syncMaterialOptionsFromService();
          if (this.materialOptions.length > 0) {
            onReady();
          } else {
            this.alertService.error('材質清單為空，無法開啟表單');
          }
        },
        error: (err) => {
          this.materialLoadError = '材質清單載入失敗，請稍後再試。';
          this.alertService.error(this.materialLoadError);
          console.error('[RisManageModal] ensureMaterialsLoaded error:');
        },
      });
  }

  prevPage(): void {
    if (this.page <= 1) return;
    this.page--;
  }

  nextPage(): void {
    if (this.page >= this.totalPages) return;
    this.page++;
  }

  private clampPage(): void {
    if (this.page > this.totalPages) this.page = this.totalPages;
    if (this.page < 1) this.page = 1;
  }

  // 查看：開「配置管理」
  onView(row: RisListRow): void {
    
    const model = this.resolveEditSourceRow(row);
    this.configTarget = {
      elementNumber: 'elementNumber' in model ? model.elementNumber : [0, 0],
      risID: row.id,
      risName: row.name,
      isCustom: this.isCustom, // 很重要：配置管理是否允許新增編輯刪除
    };
    this.configManageOpen = true;

      }

  closeConfigManage(): void {
        this.configManageOpen = false;
    this.configTarget = null;
  }

  onAdd(): void {
    this.openAdd();
  }

  onEdit(row: RisListRow): void {
    this.openEdit(row);
  }

  openProfiles(row: any): void {
    const risID = Number(row?.risID);
    if (!Number.isFinite(risID) || risID <= 0) {
      this.alertService.error('查看失敗：找不到 risID');
      return;
    }

    this.viewProfilesTarget = row;
    this.viewProfilesOpen = true;

    this.profilesRows = [];
    this.profilesLoading = true;

    this.risService.getRisProfilesOnApi(risID)
      .pipe(take(1))
      .subscribe({
        next: (rows) => { this.profilesRows = Array.isArray(rows) ? rows : []; },
        error: (err) => {
          console.error('[RisManageModal] getRisProfiles failed');
          this.alertService.error('讀取 Profile 失敗，請稍後再試。');
          this.profilesRows = [];
          this.profilesLoading = false;
        },
        complete: () => { this.profilesLoading = false; }
      });
  }

  closeProfiles(): void {
    this.viewProfilesOpen = false;
    this.viewProfilesTarget = null;
    this.profilesRows = [];
    this.profilesLoading = false;
  }

  onDeleteClick(row: any): void {
    const risID = Number(row?.risID ?? row?.id);
    const name = row?.risName ?? row?.name ?? '';

    if (!Number.isFinite(risID) || risID <= 0) {
      this.alertService.error('刪除失敗：找不到 risID');
      return;
    }

    this.alertService.question(this.language.instant('確定要刪除 RIS「{{name}}」嗎？此操作無法復原。', { name: name || risID })).subscribe(ok => {
      if (!ok) return;

      if (this.deleting) return;
    this.deleting = true;

    // Optional: mark row as deleting to disable buttons
    row.__uiStatus = 'deleting';

    this.risService
      .deleteRisOnApi(risID)
      .pipe(take(1), finalize(() => { this.deleting = false; }))
      .subscribe({
        next: () => {
          this.alertService.success('刪除成功');
          this.refreshList(); // triggers GET /api/getRis/{session}
        },
        error: (err) => {
          console.error('[RisManageModal] delete error');
          this.alertService.error('刪除失敗，請稍後再試或確認後端狀態。');
          // rollback UI state
          row.__uiStatus = undefined;
        },
      });
    });
  }

  onDelete(row: RisListRow): void {
    if (!this.isCustom) return;
    this.onDeleteClick(row);
  }
}
