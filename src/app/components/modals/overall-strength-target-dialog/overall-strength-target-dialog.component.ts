import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FormArray, FormControl, FormGroup } from '@angular/forms';

type Op = '>=' | '<=';

export interface OverallStrengthRow {
  areaPct: number;        // 目標面積比 (%)
  op: Op;                 // 條件
  strengthDbm: number;    // 訊號強度 (dBm)
}

export interface OverallStrengthDialogData {
  title?: string;
  rows?: OverallStrengthRow[];
}

@Component({
  selector: 'app-overall-strength-target-dialog',
  templateUrl: './overall-strength-target-dialog.component.html',
  styleUrls: ['./overall-strength-target-dialog.component.scss'],
})
export class OverallStrengthTargetDialogComponent {
  private dialogRef = inject<MatDialogRef<OverallStrengthTargetDialogComponent>>(MatDialogRef);
  public data = inject<OverallStrengthDialogData>(MAT_DIALOG_DATA);

  title = '整體場域訊號強度目標函數設定';
  opOptions: Op[] = ['>=', '<='];

  rows = new FormArray<ReturnType<OverallStrengthTargetDialogComponent['createRow']>>([]);

  constructor() {
    if (this.data?.title) {
      this.title = this.data.title;
    }

    const initRows: OverallStrengthRow[] =
      this.data?.rows?.length
        ? this.data.rows
        : [{ areaPct: 95, op: '>=' as const, strengthDbm: -110 }];

    initRows.forEach(r => this.rows.push(this.createRow(r)));
  }

  private createRow(r?: Partial<OverallStrengthRow>) {
    return new FormGroup({
      areaPct: new FormControl<number>(r?.areaPct ?? 95, { nonNullable: true }),
      op: new FormControl<Op>(r?.op === '<=' ? '<=' : '>=', { nonNullable: true }),
      strengthDbm: new FormControl<number>(r?.strengthDbm ?? -110, { nonNullable: true }),
    });
  }

  onAdd(): void {
    this.rows.push(this.createRow());
      }

  onRemove(i: number): void {
    this.rows.removeAt(i);
      }

  onCancel(): void {
        this.dialogRef.close(null);
  }

  onConfirm(): void {
    const payload = this.rows.getRawValue() as OverallStrengthRow[];
        this.dialogRef.close(payload);
  }
}
