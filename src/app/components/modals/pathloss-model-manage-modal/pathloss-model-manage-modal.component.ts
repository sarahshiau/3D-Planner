import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, Output, OnInit } from '@angular/core';
import {
  PathLossModelService,
  PathlossApiDto,
} from '../../../services/pathloss-model.service';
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
    this.loadingList = true;

    try {
      const session = this.auth.getSessionInfo();
      const list = await this.pathlossService.getList(session);
      const rows = list.map(dto => this.pathlossService.mapDtoToRow(dto));

      this.systemRows = rows.filter(r => r.property === 'default');
      this.customRows = rows.filter(r => r.property === 'customized');

      if (this.systemPage > this.systemTotalPages) {
        this.systemPage = this.systemTotalPages;
      }
      if (this.customPage > this.customTotalPages) {
        this.customPage = this.customTotalPages;
      }
    } catch (error) {
      console.error('[PathlossManageModal] refresh failed', error);
      this.alertService.error('載入衰減模型清單失敗，請稍後再試。');
    } finally {
      this.loadingList = false;
    }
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

  async onEditConfirm(payload: PathlossEditPayload): Promise<void> {
    if (this.updating) return;
    this.updating = true;

    try {
      let coefficients: Pick<PathlossApiDto, 'distancePowerLoss' | 'floorPenetrationLoss'> = payload;
      if (payload.file) {
        const session = this.auth.getSessionInfo();
        const { id } = await this.pathlossService.calculateFromFile(session, {
          file: payload.file,
          name: payload.name,
          sha256sum: await sha256HexFromArrayBuffer(await payload.file.arrayBuffer()),
          property: 'customized',
        });
        if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid calculation ID');

        // Calculation runs in the background. Keep the original model ID for the update.
        let result: PathlossApiDto | null = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          result = await this.pathlossService.getCalculatedModelAfterDelay(session, id);
          if (result && result.distancePowerLoss > 0 && Number.isFinite(result.floorPenetrationLoss)) break;
          result = null;
        }
        if (!result) {
          this.alertService.error('尚未取得計算結果，請稍後重新整理清單。');
          return;
        }
        coefficients = result;
      }
      await this.pathlossService.updatePathLossModel({
        id: payload.id,
        name: payload.name,
        distancePowerLoss: coefficients.distancePowerLoss,
        floorPenetrationLoss: coefficients.floorPenetrationLoss,
        property: payload.property === 'default' ? 'default' : 'customized',
      });
      await this.refresh();
      this.closeEdit();
    } catch (error) {
      console.error('[PathlossManageModal] update failed', error);
      this.alertService.error('更新衰減模型失敗，請稍後再試。');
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
        console.error('[PathlossManageModal] delete failed', error);
        this.alertService.error('刪除衰減模型失敗，請稍後再試。');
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
        // Import mode: file upload + polling
        const importPayload = payload as PathlossImportPayload;
        const pendingRow: PathlossRow = {
          id: -1,
          name: importPayload.name,
          distancePowerLoss: 0,
          floorPenetrationLoss: 0,
          property: 'customized',
          formula: 'Ltotal = (importing...)',
          __uiKey: pendingKey,
          __uiStatus: 'uploading',
        };

        this.customRows = [pendingRow, ...this.customRows];
        this.customPage = 1;

        const session = this.auth.getSessionInfo();
        const calculateRes = await this.pathlossService.calculateFromFile(session, {
          file: importPayload.file,
          name: importPayload.name,
          sha256sum: importPayload.sha256sum,
          property: 'customized',
        });

        // Wait 2s then GET list to fetch calculated N/Lf
        let calculatedModel: PathlossApiDto | null = null;
        try {
          calculatedModel = await this.pathlossService.getCalculatedModelAfterDelay(
            session,
            calculateRes.id
          );
        } catch (fetchErr) {
          this.removePendingRow(pendingKey);
          console.error('[Pathloss] Failed to fetch calculated model', fetchErr);
          this.alertService.error('取得計算結果失敗，請稍後重新整理清單。');
          return;
        }

        this.removePendingRow(pendingKey);
        await this.refresh();

        if (calculatedModel) {
          const N = calculatedModel.distancePowerLoss;
          const Lf = calculatedModel.floorPenetrationLoss;
          this.alertService.success(
            this.language.instant('無線訊號衰減模型新增成功!系統計算結果如下:\n\nLtotal = 20 log10 f + {{coefficient}} log10 d + {{loss}} - 28', { coefficient: N, loss: Lf })
          );
        } else {
          const created =
            this.customRows.find(row => row.id === calculateRes.id) ||
            this.customRows.find(
              row => row.name === importPayload.name && row.property === 'customized'
            );

          if (created) {
            const N = created.distancePowerLoss;
            const Lf = created.floorPenetrationLoss;
            this.alertService.success(
              this.language.instant('無線訊號衰減模型新增成功!系統計算結果如下:\n\nLtotal = 20 log10 f + {{coefficient}} log10 d + {{loss}} - 28', { coefficient: N, loss: Lf })
            );
          } else {
            this.alertService.success('已上傳並開始計算，但尚未完成，請稍後刷新列表');
          }
        }
      }
    } catch (error) {
      this.removePendingRow(pendingKey);
      console.error('[PathlossManageModal] add failed', error);
      this.alertService.error('新增衰減模型失敗，請確認資料後再試。');
    } finally {
      this.uploading = false;
    }
  }
}
