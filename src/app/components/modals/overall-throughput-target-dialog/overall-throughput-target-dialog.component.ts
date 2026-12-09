import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FormArray, FormControl, FormGroup } from '@angular/forms';

type Op = '>=' | '<=';
type UlDl = 'UL' | 'DL';

export interface OverallThroughputRow {
  areaPct: number;   // 目標面積比 (%)
  ulDl: UlDl;        // UL / DL
  op: Op;            // 條件
  mbps: number;      // 速率 (Mbps)
}

export interface OverallThroughputDialogData {
  title?: string;
  countLabel?: string;
  defaultUlMbps?: number;
  defaultDlMbps?: number;
  rows?: OverallThroughputRow[];
}

@Component({
  selector: 'app-overall-throughput-target-dialog',
  templateUrl: './overall-throughput-target-dialog.component.html',
  styleUrls: ['./overall-throughput-target-dialog.component.scss'],
})
export class OverallThroughputTargetDialogComponent {
  private dialogRef = inject<MatDialogRef<OverallThroughputTargetDialogComponent>>(MatDialogRef);
  public data = inject<OverallThroughputDialogData>(MAT_DIALOG_DATA);

  title = '整體場域訊號傳輸速率目標函數設定';
  countLabel = '目標面積比(%)';
  private defaultUlMbps = 250;
  private defaultDlMbps = 350;
  opOptions: Op[] = ['>=', '<='];
  ulDlOptions: UlDl[] = ['UL', 'DL'];

  rows = new FormArray<ReturnType<OverallThroughputTargetDialogComponent['createRow']>>([]);

  constructor() {
    if (this.data?.title) {
      this.title = this.data.title;
    }
    if (this.data?.countLabel) {
      this.countLabel = this.data.countLabel;
    }
    if (this.data?.defaultUlMbps != null) {
      this.defaultUlMbps = this.data.defaultUlMbps;
    }
    if (this.data?.defaultDlMbps != null) {
      this.defaultDlMbps = this.data.defaultDlMbps;
    }

  const initRows =
    this.data?.rows?.length
      ? this.data.rows
      : [
          { areaPct: 95, ulDl: 'UL' as const, op: '>=' as const, mbps: this.defaultUlMbps },
          { areaPct: 95, ulDl: 'DL' as const, op: '>=' as const, mbps: this.defaultDlMbps },
        ];

  // ✅ 保證至少有 UL + DL 各一列（即使 data 傳進來缺一種）
  const hasUL = initRows.some(r => r.ulDl === 'UL');
  const hasDL = initRows.some(r => r.ulDl === 'DL');

  if (!hasUL) initRows.unshift({ areaPct: 95, ulDl: 'UL' as const, op: '>=' as const, mbps: this.defaultUlMbps });
  if (!hasDL) initRows.push({ areaPct: 95, ulDl: 'DL' as const, op: '>=' as const, mbps: this.defaultDlMbps });

  initRows.forEach(r => this.rows.push(this.createRow(r)));

  }

  private createRow(r?: Partial<OverallThroughputRow>) {
    return new FormGroup({
      areaPct: new FormControl<number>(r?.areaPct ?? 95, { nonNullable: true }),
      ulDl: new FormControl<UlDl>((r?.ulDl ?? 'UL' as const), { nonNullable: true }),
      op: new FormControl<Op>(r?.op === '<=' ? '<=' : '>=', { nonNullable: true }),
      mbps: new FormControl<number>(r?.mbps ?? this.defaultUlMbps, { nonNullable: true }),
    });
  }

  onAdd(): void {
    this.rows.push(this.createRow());
      }

  onRemove(i: number): void {
    const fg: any = this.rows.at(i);
    const type = fg.controls.ulDl.value as 'UL' | 'DL';

    // 防呆：不允許刪除最後一列 UL 或 DL
    if (this.countByUlDl(type) <= 1) {
            return;
    }

    this.rows.removeAt(i);
    
    // 刪除後若某一種缺了，補回一列（確保固定 UL/DL 兩列存在）
    if (this.countByUlDl('UL') === 0) {
      this.rows.insert(0, this.createRow({ areaPct: 95, ulDl: 'UL', op: '>=', mbps: this.defaultUlMbps }));
          }
    if (this.countByUlDl('DL') === 0) {
      this.rows.push(this.createRow({ areaPct: 95, ulDl: 'DL', op: '>=', mbps: this.defaultDlMbps }));
          }
  }

  onCancel(): void {
        this.dialogRef.close(null);
  }

  onConfirm(): void {
    const payload = this.rows.getRawValue() as OverallThroughputRow[];
        this.dialogRef.close(payload);
  }

  private countByUlDl(type: 'UL' | 'DL'): number {
  return this.rows.controls.filter((fg: any) => fg.controls.ulDl.value === type).length;
}

isRemoveDisabled(i: number): boolean {
  const fg: any = this.rows.at(i);
  const type = fg.controls.ulDl.value as 'UL' | 'DL';

  // 固定 UL/DL 兩列：不允許刪除該 type 的最後一列
  return this.countByUlDl(type) <= 1;
}

}
