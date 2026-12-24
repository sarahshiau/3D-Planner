import { resourceDeleteError } from '../../../utils/resource-delete-error';
import { TranslationService } from '../../../services/translation.service';
import { HttpErrorResponse } from '@angular/common/http';
import { inject, Component, EventEmitter, Input, Output, OnInit } from '@angular/core';
import { PathLossModelService } from '../../../services/pathloss-model.service';
import { AlertService } from 'src/app/services/alert.service';
import { AuthService } from 'src/app/services/auth.service';
import {
  PathLossModelRow,
} from '../../../models/pathloss-model.model';
import { sha256HexFromArrayBuffer } from '../../../utils/sha256.util';
import type { PathlossEditPayload } from '../pathloss-model-edit-modal/pathloss-model-edit-modal.component';
import type {
  PathlossManualPayload,
  PathlossImportPayload,
} from '../pathloss-model-add-modal/pathloss-model-add-modal.component';

type PresetType = 'system' | 'custom';

export type PathlossRow = PathLossModelRow & {
  __uiKey?: string;
  __uiStatus?: 'idle' | 'uploading' | 'error';
};

@Component({
  selector: 'app-pathloss-model-manage-modal',
  templateUrl: './pathloss-model-manage-modal.component.html',
  styleUrls: ['./pathloss-model-manage-modal.component.scss'],
})
export class PathlossModelManageModalComponent implements OnInit {
  private readonly language = inject(TranslationService);
  @Input() zIndexBase = 3000;
  @Output() close = new EventEmitter<void>();

  preset: PresetType = 'system';

  systemRows: PathlossRow[] = [];
  customRows: PathlossRow[] = [];
  loadingList = false;
  uploading = false;
  updating = false;
  deleting = false;

  addOpen = false;

  editOpen = false;
  editTarget: PathlossRow | null = null;


  // ✅ system 分頁：第一頁 8 筆、第二頁 2 筆
  pageSizeSystem = 8;
  pageSizeCustom = 8;
  systemPage = 1;
  customPage = 1;

  constructor(
    private pathlossService: PathLossModelService,
    private alertService: AlertService,
    private auth: AuthService
  ) {}

  get isCustom(): boolean {
    return this.preset === 'custom';
  }

  get systemTotalPages(): number {
    return Math.max(1, Math.ceil(this.systemRows.length / this.pageSizeSystem));
  }

  get customTotalPages(): number {
    return Math.max(1, Math.ceil(this.customRows.length / this.pageSizeCustom));
  }

  get currentPage(): number {
    return this.isCustom ? this.customPage : this.systemPage;
  }

  get currentTotalPages(): number {
    return this.isCustom ? this.customTotalPages : this.systemTotalPages;
  }

  get currentRows(): PathlossRow[] {
    const page = this.isCustom ? this.customPage : this.systemPage;
    const pageSize = this.isCustom ? this.pageSizeCustom : this.pageSizeSystem;
    const rows = this.isCustom ? this.customRows : this.systemRows;
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }

  trackByRow = (_: number, row: PathlossRow): string | number => {
    return row.__uiKey ?? row.id;
  };

  ngOnInit(): void {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.loadingList) return;
    try {
      await this.loadRows(this.auth.getSessionInfo());
    } catch (error) {
      console.error('[PathlossManageModal] refresh failed');
      this.alertService.error('載入衰減模型清單失敗，請稍後再試。');
    }
  }

  private async loadRows(session: string): Promise<PathlossRow[]> {
    this.loadingList = true;
    try {
      const rows = await this.pathlossService.getPathLossModelList(session);
      this.systemRows = rows.filter(r => r.property === 'default');
      this.customRows = rows.filter(r => r.property === 'customized');
      this.systemPage = Math.min(this.systemPage, this.systemTotalPages);
      this.customPage = Math.min(this.customPage, this.customTotalPages);
      return rows;
    } finally {
      this.loadingList = false;
    }
  }

  // A successful calculation is already committed. A read failure must not prompt a second upload.
  private async readCalculatedModel(session: string, id: number, originalId?: number): Promise<PathlossRow | undefined> {
    try {
      const rows = await this.loadRows(session);
      if (originalId !== undefined && id !== originalId) {
        this.alertService.info('回傳的模型編號與原模型不符，請重新整理清單並確認後端版本。');
        return;
      }
      const model = rows.find(row => row.id === id);
      if (model && Number.isSafeInteger(id) && id > 0) return model;
    } catch (error) {
      console.error('[PathlossManageModal] failed to read saved model');
    }
    this.alertService.info('衰減模型已儲存，暫時無法讀取新係數。請重新整理清單。');
    return;
  }

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onPresetChange(next: PresetType): void {
    this.preset = next;
    if (this.preset === 'system') this.systemPage = 1;
    if (this.preset === 'custom') this.customPage = 1;
  }

  prevPage(): void {
    if (this.isCustom) {
      if (this.customPage <= 1) return;
      this.customPage--;
      return;
    }

    if (this.systemPage <= 1) return;
    this.systemPage--;
  }

  nextPage(): void {
    if (this.isCustom) {
      if (this.customPage >= this.customTotalPages) return;
      this.customPage++;
      return;
    }

    if (this.systemPage >= this.systemTotalPages) return;
    this.systemPage++;
  }

  onAdd(): void {
    if (!this.isCustom) return;
    this.addOpen = true;
  }

  onEdit(row: PathlossRow): void {
    if (!this.isCustom) return;
    this.editTarget = row;
    this.editOpen = true;
  }

  closeEdit(): void {
    this.editOpen = false;
    this.editTarget = null;
  }

  private fileErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof RangeError) return '衰減模型編號必須是正整數，請重新整理清單。';
    if (!(error instanceof HttpErrorResponse)) return fallback;
    const body = error.error;
    const message = typeof body?.msg === 'string' ? body.msg.trim() : '';
    switch (error.status) {
      case 400: return '衰減模型編號必須是正整數，請重新整理清單。';
      case 403: return '您沒有權限修改這個衰減模型。';
      case 404: return '這個衰減模型已不存在，請重新整理清單。';
      case 409: return '此帳號的其他衰減模型已使用這個名稱，請更換名稱。';
      case 415: return '不支援這個檔案的副檔名，請選擇 .xls 或 .xlsx 檔案。';
      case 422: {
        const code = String(body?.statusCode ?? '');
        const reasons: Record<string, string> = {
          '400_007': '有效量測點不足 20 個。',
          '400_008': 'SHA-256 驗證不一致，請重新選擇檔案。',
          '400_009': '無法計算迴歸係數，請檢查量測距離與基站頻率。',
        };
        const reason = message || this.language.instant(reasons[code] ?? fallback);
        return code ? `[${code}] ${reason}` : reason;
      }
      default: return message || fallback;
    }
  }

  async onEditConfirm(payload: PathlossEditPayload): Promise<void> {
    if (this.updating) return;
    this.updating = true;

    try {
      if (payload.file) {
        const session = this.auth.getSessionInfo();
        const { id } = await this.pathlossService.calculateFromFile(session, {
          id: payload.id,
          file: payload.file,
          name: payload.name,
          sha256sum: await sha256HexFromArrayBuffer(await payload.file.arrayBuffer()),
          property: 'customized',
        });
        await this.readCalculatedModel(session, id, payload.id);
      } else {
        await this.pathlossService.updatePathLossModel({
          id: payload.id,
          name: payload.name,
          distancePowerLoss: payload.distancePowerLoss,
          floorPenetrationLoss: payload.floorPenetrationLoss,
          property: payload.property === 'default' ? 'default' : 'customized',
        });
        await this.refresh();
      }
      this.closeEdit();
    } catch (error) {
      console.error('[PathlossManageModal] update failed');
      const fallback = '更新衰減模型失敗，請稍後再試。';
      this.alertService.error(payload.file ? this.fileErrorMessage(error, fallback) : fallback);
    } finally {
      this.updating = false;
    }
  }

  async onDelete(row: PathlossRow): Promise<void> {
    if (!this.isCustom) return;
    this.alertService.question(this.language.instant('確定要刪除路損模型「{{name}}」？', { name: row.name })).subscribe(async ok => {
      if (!ok) return;
      if (this.deleting) return;

      this.deleting = true;
      try {
        await this.pathlossService.deletePathLossModel({
          id: row.id,
          name: row.name,
        });
        await this.refresh();
      } catch (error) {
        console.error('[PathlossManageModal] delete failed');
        this.alertService.error(resourceDeleteError(error, '刪除衰減模型失敗，請稍後再試。'));
      } finally {
        this.deleting = false;
      }
    });
  }

  closeAdd(): void {
    this.addOpen = false;
  }

  private removePendingRow(uiKey: string): void {
    this.customRows = this.customRows.filter(row => row.__uiKey !== uiKey);
  }

  async onAddConfirm(payload: PathlossManualPayload | PathlossImportPayload): Promise<void> {
    if (this.uploading) return;

    this.addOpen = false;
    this.uploading = true;

    const pendingKey = `pending_${Date.now()}_${Math.random().toString(16).slice(2)}`;

    try {
      if (payload.mode === 'manual') {
        // Manual mode: direct add
        const manualPayload = payload as PathlossManualPayload;
        const pendingRow: PathlossRow = {
          id: -1,
          name: manualPayload.draft.name,
          distancePowerLoss: manualPayload.draft.distancePowerLoss,
          floorPenetrationLoss: manualPayload.draft.floorPenetrationLoss,
          property: 'customized',
          formula: `Ltotal = 20 log10 f + ${manualPayload.draft.distancePowerLoss} log10 d + ${manualPayload.draft.floorPenetrationLoss} - 28`,
          __uiKey: pendingKey,
          __uiStatus: 'uploading',
        };

        this.customRows = [pendingRow, ...this.customRows];
        this.customPage = 1;

        const session = this.auth.getSessionInfo();
        await this.pathlossService.addPathLossModel(manualPayload.draft, session);

        this.removePendingRow(pendingKey);
        await this.refresh();

        this.alertService.success('新增成功');
      } else if (payload.mode === 'import') {
        const pendingRow: PathlossRow = {
          id: -1,
          name: payload.name,
          distancePowerLoss: 0,
          floorPenetrationLoss: 0,
          property: 'customized',
          formula: '—',
          __uiKey: pendingKey,
          __uiStatus: 'uploading',
        };

        this.customRows = [pendingRow, ...this.customRows];
        this.customPage = 1;

        const session = this.auth.getSessionInfo();
        const { id } = await this.pathlossService.calculateFromFile(session, {
          file: payload.file,
          name: payload.name,
          sha256sum: payload.sha256sum,
          property: 'customized',
        });

        this.removePendingRow(pendingKey);
        const model = await this.readCalculatedModel(session, id);
        if (model) {
          this.alertService.success(this.language.instant(
            '無線訊號衰減模型新增成功!系統計算結果如下:\n\nLtotal = 20 log10 f + {{coefficient}} log10 d + {{loss}} - 28',
            { coefficient: model.distancePowerLoss, loss: model.floorPenetrationLoss }
          ));
        }
      }
    } catch (error) {
      this.removePendingRow(pendingKey);
      console.error('[PathlossManageModal] add failed');
      const fallback = '新增衰減模型失敗，請確認資料後再試。';
      this.alertService.error(payload.mode === 'import' ? this.fileErrorMessage(error, fallback) : fallback);
    } finally {
      this.uploading = false;
    }
  }
}
