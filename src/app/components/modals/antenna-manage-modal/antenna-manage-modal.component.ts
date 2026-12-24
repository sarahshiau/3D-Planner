import { resourceDeleteError } from '../../../utils/resource-delete-error';
import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Output, Input, OnInit } from '@angular/core';
import { firstValueFrom, finalize } from 'rxjs';
import type { AntennaListRow } from '../../../models/antenna/antenna.ui.model';
import { resolveAntennaTypeLabel } from '../../../models/existing-bs-settings.helper';
import type { AntennaUpsertDraft, AntennaEditConfirmPayload } from '../../../models/antenna/antenna.draft';
import type { AntennaAddConfirmPayload } from '../antenna-add-modal/antenna-add-modal.component';
import { AlertService } from 'src/app/services/alert.service';
import { AuthService } from 'src/app/services/auth.service';
import { AntennaService, AntennaUploadDomainError } from '../../../services/antenna.service';

type PresetType = 'system' | 'custom' ;

@Component({
  selector: 'app-antenna-manage-modal',
  templateUrl: './antenna-manage-modal.component.html',
  styleUrls: ['./antenna-manage-modal.component.scss'],
})
export class AntennaManageModalComponent implements OnInit {
  private readonly language = inject(TranslationService);
  @Input() zIndexBase = 3000;
  @Output() close = new EventEmitter<void>();

  preset: 'system'| 'custom' = 'system';

  systemRows: AntennaListRow[] = [];
  customRows: AntennaListRow[] = [];
  page = 1;
  pageSize = 8;

  patternOpen = false;
  patternAntenna: AntennaListRow | null = null;
  patternModalKey = 0;

  // 編輯 modal 狀態
  editOpen = false;
  editTarget: AntennaListRow | null = null;
  editTargetPatternFileName = '';
  
  addOpen = false;
  uploading = false;
  loadingList = false;
  listFailed = false;


  get isCustom(): boolean {
  return this.preset === 'custom';
  }

  get currentRowsAll(): AntennaListRow[] {
    return this.isCustom ? this.customRows : this.systemRows;
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.currentRowsAll.length / this.pageSize));
  }

  get currentRows(): AntennaListRow[] {
    const start = (this.page - 1) * this.pageSize;
    return this.currentRowsAll.slice(start, start + this.pageSize);
  }

  
  constructor(
    private antennaService: AntennaService,
    private alertService: AlertService,
    private auth: AuthService
  ) {}

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.loadingList = true;
    this.listFailed = false;

    this.antennaService.getAntennas().pipe(finalize(() => { this.loadingList = false; })).subscribe({
      next: (list) => {
        const rows = (list ?? []).map((item: any) => {
          const row: AntennaListRow = {
            id: item.id,
            name: item.name,
            type: item.type,
            freqMHz: item.freqMHz,
            network: item.network,
            count: item.count,
            model: item.model,
            vendor: item.vendor,
            property: item.property
          };
          return row;
        });

        this.systemRows = rows.filter(r => r.property === 'default');
        this.customRows = rows.filter(r => r.property === 'customized');
        this.clampPage();
      },
      error: () => {
        this.systemRows = [];
        this.customRows = [];
        this.listFailed = true;
      }
    });
  }

  private buildPendingRowFromDraft(draft: any): AntennaListRow {
    const freqStart = draft.freqStartMHz ?? 0;
    const freqEnd = draft.freqEndMHz ?? 0;
    const freqMHz = freqStart && freqEnd ? `${freqStart} ~ ${freqEnd}` : '-';

    return {
      name: draft.antennaName ?? draft.name ?? '-',
      type: resolveAntennaTypeLabel(draft.antennaType ?? draft.type) || '-',
      network: draft.protocol ?? draft.network ?? '5G',
      freqMHz,
      count: Number(draft.ports ?? draft.port ?? 0),
      vendor: draft.manufacturer ?? draft.vendor ?? '-',
      model: draft.model ?? '-',
      property: 'customized',
      __uiStatus: 'uploading',
      __uiKey: 'pending_' + Date.now() + '_' + Math.random().toString(16).slice(2),
    };
  }

  private removePendingRow(uiKey: string): void {
    this.customRows = this.customRows.filter(r => r.__uiKey !== uiKey);
  }

  private isAntennaUploadDomainError(err: any): err is AntennaUploadDomainError {
    return !!err && typeof err === 'object' && typeof err.kind === 'string';
  }

  private applyUploadDomainErrorFix(draft: AntennaUpsertDraft, err: AntennaUploadDomainError): void {
    if (err.kind === 'band_invalid' || err.kind === 'band_and_port_invalid') {
      draft.freqStartMHz = 0;
      draft.freqEndMHz = 0;
    }

    if (err.kind === 'port_invalid' || err.kind === 'band_and_port_invalid') {
      draft.ports = 1;
    }
  }

  onBackdropClick(): void {
    // 依你的需求：不能點窗外任何東西（包含關閉）
  }

  onClose(): void {
    this.close.emit();
  }

  onPresetChange(next: PresetType): void {
    this.preset = next;
    this.page = 1;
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

  onView(row: AntennaListRow): void {
    const resolved = this.resolveDisplayedRow(row);
    
    this.patternOpen = false;
    this.patternAntenna = null;

    queueMicrotask(() => {
      this.patternAntenna = { ...resolved };
      this.patternModalKey += 1;
      this.patternOpen = true;
          });
  }

  closePattern(): void {
        this.patternOpen = false;
    this.patternAntenna = null;
  }

  private resolveDisplayedRow(row: AntennaListRow): AntennaListRow {
    const rowId = row.id == null ? null : Number(row.id);
    if (rowId != null && Number.isFinite(rowId)) {
      const matched = this.currentRowsAll.find(item => Number(item.id) === rowId);
      if (matched) return matched;
    }

    return row;
  }

  closeAdd(): void {
        this.addOpen = false;
  }

  async onAddConfirm(payload: AntennaAddConfirmPayload): Promise<void> {
    // [A] Close modal immediately for responsive UX
    this.addOpen = false;

    // [B] Guard against double-click during upload
    if (this.uploading) return;

    const session = this.auth.getSessionInfo();
    const { draft, file, sha256sum } = payload;

    // [C] Build and insert pending row for optimistic UI
    const pending = this.buildPendingRowFromDraft(draft as any);
    const pendingKey = pending.__uiKey!;
    this.customRows = [pending, ...this.customRows];
    this.page = 1;

    // [D] Set uploading flag
    this.uploading = true;

    // [E] Force customized property and upload
    const next: AntennaUpsertDraft = { ...draft, property: 'customized' };

    let pendingRemoved = false;

    try {
      await firstValueFrom(this.antennaService.uploadAntenna(session, next, file, sha256sum));
      
      this.alertService.success('新增成功');

      this.removePendingRow(pendingKey);
      pendingRemoved = true;
      this.refresh();
    } catch (err) {
      if (this.isAntennaUploadDomainError(err)) {
        this.applyUploadDomainErrorFix(next, err);

        if (err.kind === 'band_invalid') {
          this.alertService.error('上傳失敗：頻段資料無效，已清空頻段，請重新選擇後再試。');
        } else if (err.kind === 'port_invalid') {
          this.alertService.error('上傳失敗：埠數無效，已重設為 1，請確認後再試。');
        } else if (err.kind === 'band_and_port_invalid') {
          this.alertService.error('上傳失敗：頻段與埠數無效，已清空頻段並重設埠數為 1。');
        } else {
          this.alertService.error('上傳失敗，請檢查欄位與檔案格式。');
        }
      } else {
        console.error('[AntennaManageModal] upload failed', {
          status: (err as any)?.status,
          error: (err as any)?.error,
          message: (err as any)?.message
        });
        this.alertService.error('上傳失敗，請檢查欄位與檔案格式。');
      }
    } finally {
      if (!pendingRemoved) {
        this.removePendingRow(pendingKey);
      }
      this.uploading = false;
    }
  }

  onAdd(): void {
    if (!this.isCustom) return;
    if (this.uploading) return;

        this.addOpen = true;
  }

  onEdit(row: AntennaListRow): void {
    if (!this.isCustom) return;

    
    this.editTarget = row;
    this.editTargetPatternFileName = (row as any).patternFileName || '';
    this.editOpen = true;
  }

  // ===== [Antenna][Delete][Flow] =====
  onDelete(row: AntennaListRow): void {
    this.alertService.question(this.language.instant('確定要刪除天線「{{name}}」？', { name: row.name })).subscribe(ok => {
      if (!ok) return;

      
      this.antennaService.deleteAntenna(row.id!).subscribe({
      next: () => {
                this.refresh();
      },
      error: (err) => {
        console.error('[Antenna][Delete] failed');
        this.alertService.error(resourceDeleteError(err, '刪除失敗，請稍後再試'));
      }
    });
    });
  }

closeEditModal(): void {
    this.editOpen = false;
  this.editTarget = null;
  this.editTargetPatternFileName = '';
}

  onEditConfirm(payload: AntennaEditConfirmPayload): void {
    const { draft, file, sha256sum } = payload;

    
    if (draft?.antennaID == null) {
      console.error('[AntennaManageModal] edit failed: missing antennaID', draft);
      return;
    }

    const next: AntennaUpsertDraft = {
      ...draft,
      property: draft.property ?? 'customized',
    };

    this.onConfirmEdit(next, file, sha256sum);
    this.closeEditModal();
  }

  onConfirmEdit(draft: AntennaUpsertDraft, file?: File, sha256sum?: string): void {
    this.antennaService.updateAntenna(draft, file, sha256sum).subscribe({
      next: () => this.refresh(),
      error: (error) => {
        console.error('[AntennaManageModal] edit failed');
        this.alertService.error('編輯失敗，請檢查欄位與檔案格式。');
      },
    });
  }

  onConfirmDelete(antennaID: number): void {
    this.antennaService.deleteAntenna(antennaID).subscribe({
      next: () => this.refresh(),
      error: (error) => {
        console.error('[AntennaManageModal] delete failed');
        this.alertService.error(resourceDeleteError(error, '刪除失敗，請稍後再試。'));
      }
    });
  }

  trackByRow = (_: number, r: AntennaListRow) => r.__uiKey ?? r.id ?? r.name;

}
