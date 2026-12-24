import { resourceDeleteError } from '../../../utils/resource-delete-error';
import { TranslationService } from '../../../services/translation.service';
import { inject, Component, EventEmitter, Input, Output, OnInit, OnDestroy } from '@angular/core';
import { Subject, take, finalize } from 'rxjs';
import { RisProfileListRow } from '../../../models/ris.model';
import { RisService } from '../../../services/ris.service';
import { AlertService } from 'src/app/services/alert.service';

export interface RisConfigRow {
  name: string;
  incAzRange: string;
  incElRange: string;
  refAz: string;
  refEl: string;
  reflGainDb: number;
  patternFileName?: string;
}

export interface PatternTarget {
  risID: number;
  profileID: number;
  name: string;
}

@Component({
  selector: 'app-ris-config-manage-modal',
  templateUrl: './ris-config-manage-modal.component.html',
  styleUrls: ['./ris-config-manage-modal.component.scss'],
})
export class RisConfigManageModalComponent implements OnInit, OnDestroy {
  private readonly language = inject(TranslationService);
  @Input() zIndexBase = 3010;
  @Input() risName = '';
  @Input() elementNumber: [number, number] = [0, 0];
  @Input() risID = 0; // ✅ RIS ID for profile lookup
  @Input() isCustom = false; // ✅ 由上一層傳入決定權限

  @Output() close = new EventEmitter<void>();

  rows: RisProfileListRow[] = [];
  page = 1;
  pageSize = 8;
  isLoading = false;
  errorMsg: string | null = null;

  patternOpen = false;
  patternTarget: PatternTarget | null = null;
  configAddOpen = false;
  configEditOpen = false;
  configEditTarget: RisProfileListRow | null = null;

  private destroy$ = new Subject<void>();

  constructor(private readonly risService: RisService, private readonly alertService: AlertService) {}

  ngOnInit(): void {
    this.refreshProfiles();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil((this.rows ?? []).length / this.pageSize));
  }

  get currentRows(): RisProfileListRow[] {
    const start = (this.page - 1) * this.pageSize;
    return this.rows.slice(start, start + this.pageSize);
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

  /**
   * Refresh profile list from service.
   */
  refreshProfiles(): void {
    const risID = Number(this.risID);

    
    if (!Number.isFinite(risID) || risID <= 0) {
      this.isLoading = false;
      this.errorMsg = '找不到 RIS ID（risID 無效），請關閉後重開再試。';
      console.error('[RisConfigManageModal] invalid risID input', { risID: this.risID });
      return;
    }

    this.isLoading = true;
    this.errorMsg = null;

    this.risService
      .getRisProfilesOnApi(risID)
      .pipe(take(1), finalize(() => { this.isLoading = false; }))
      .subscribe({
        next: (profiles: any[]) => {
          
          const list = Array.isArray(profiles) ? profiles : [];
          this.rows = list.map((p: any) => ({
            profileID: Number(p.profileID ?? p.profileId ?? 0),
            name: String(p.profileName ?? ''),
            incAzRange: Array.isArray(p.incHorizontal) ? `${p.incHorizontal[0]}~${p.incHorizontal[1]}` : String(p.incHorizontal ?? ''),
            incElRange: Array.isArray(p.incVertical) ? `${p.incVertical[0]}~${p.incVertical[1]}` : String(p.incVertical ?? ''),
            refAz: String(p.refHorizontal ?? ''),
            refEl: String(p.refVertical ?? ''),
            reflGainDb: Number(p.refCoefficient ?? 0),
          })) as any;
          this.clampPage();
        },
        error: (err) => {
          this.rows = [];
          this.errorMsg = '載入配置清單失敗，請稍後再試。';
          console.error('[RisConfigManageModal] refreshProfiles error:');
        },
      });
  }

  onBackdropClick(): void {}

  onClose(): void {
    this.close.emit();
  }

  onView(row: RisProfileListRow): void {
    
    const risID = Number((this.risID || (row as any)?.risID) ?? 0);
    if (!Number.isFinite(risID) || risID <= 0) {
      this.alertService.error('查看失敗：找不到 risID');
      return;
    }

    const profileID = Number((row as any)?.profileID ?? 0);
    if (!Number.isFinite(profileID) || profileID <= 0) {
      this.alertService.error('查看失敗：找不到 profileID');
      return;
    }

    this.patternTarget = {
      risID,
      profileID,
      name: row.name,
    };

    this.patternOpen = true;
  }

  closePattern(): void {
        this.patternOpen = false;
    this.patternTarget = null;
  }

  onAdd(): void {
    this.openConfigAdd();
  }

  onEdit(row: any): void {
    if (!this.isCustom) return;
    
    this.openConfigEdit(row);
  }

  onDelete(row: RisProfileListRow): void {
    if (!this.isCustom) return;

    const rid = Number(this.risID);
    const pid = Number(row?.profileID ?? 0);

    if (!Number.isFinite(rid) || rid <= 0) {
      this.alertService.error('刪除失敗：risID 無效');
      return;
    }
    if (!Number.isFinite(pid) || pid <= 0) {
      this.alertService.error('刪除失敗：profileID 無效');
      return;
    }

    this.alertService.question(this.language.instant('確定要刪除配置「{{name}}」嗎？此操作無法復原。', { name: row?.name || pid })).subscribe(ok => {
      if (!ok) return;

      this.risService
      .deleteRisProfileOnApi(rid, pid)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.alertService.success('刪除成功');
          this.refreshProfiles();
        },
        error: (err) => {
          this.errorMsg = resourceDeleteError(err, '刪除配置失敗，請稍後再試。');
          console.error('[RisConfigManageModal] deleteRisProfileOnApi error:');
          this.alertService.error(this.errorMsg);
        },
      });
    });
  }

  openConfigAdd(): void {
    if (!this.isCustom) return;
        this.configAddOpen = true;
  }

  closeConfigAdd(): void {
        this.configAddOpen = false;
  }

  openConfigEdit(row: RisProfileListRow): void {
    if (!this.isCustom) return;

    
    this.configEditTarget = row;
    this.configEditOpen = true;

      }

  closeConfigEdit(): void {
    
    this.configEditOpen = false;
    this.configEditTarget = null;
  }

  get existingProfileNames(): string[] {
    return (this.rows ?? []).map(x => (x?.name ?? '').trim()).filter(Boolean);
  }

  onConfigAddConfirm(payload: any): void {
    
    const rid = Number(this.risID);
    if (!Number.isFinite(rid) || rid <= 0) {
      this.alertService.error('新增失敗：risID 無效');
      return;
    }

    this.risService
      .addRisProfile(rid, payload)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.alertService.success('新增成功');
          this.closeConfigAdd();
          this.refreshProfiles();
        },
        error: (err) => {
          this.errorMsg = '新增配置失敗，請稍後再試。';
          console.error('[RisConfigManageModal] addRisProfile error:');
          this.alertService.error('新增失敗，請檢查欄位或後端狀態。');
        },
      });
  }

  onConfigEditConfirm(payload: any): void {
    
    const rid = Number(this.risID);
    if (!Number.isFinite(rid) || rid <= 0) {
      this.alertService.error('更新失敗：risID 無效');
      return;
    }

    this.risService
      .updateRisProfileOnApi(rid, payload)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.alertService.success('更新成功');
          this.closeConfigEdit();
          this.refreshProfiles();
        },
        error: (err) => {
          this.errorMsg = '更新配置失敗，請稍後再試。';
          console.error('[RisConfigManageModal] updateRisProfileOnApi error:');
          this.alertService.error('更新失敗，請檢查欄位或後端狀態。');
        },
      });
  }
}
