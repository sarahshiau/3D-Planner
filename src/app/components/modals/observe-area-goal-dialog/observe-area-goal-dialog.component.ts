import { TranslationService } from '../../../services/translation.service';
import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export type ObserveGoalKind = 'quality' | 'strength' | 'coverage' | 'throughput' | 'ulThroughput';
export type ObserveGoalOp = '>=' | '<=';

export interface ObserveAreaGoalRow {
  goal: ObserveGoalKind;
  op: ObserveGoalOp;
  value: number;
}

export interface ObserveAreaGoalDialogData {
  seq: number;
  rows?: ObserveAreaGoalRow[];
}

@Component({
  selector: 'app-observe-area-goal-dialog',
  templateUrl: './observe-area-goal-dialog.component.html',
  styleUrls: ['./observe-area-goal-dialog.component.scss'],
})
export class ObserveAreaGoalDialogComponent {
  private readonly language = inject(TranslationService);
  private dialogRef = inject<MatDialogRef<ObserveAreaGoalDialogComponent>>(MatDialogRef);
  public data = inject<ObserveAreaGoalDialogData>(MAT_DIALOG_DATA);

  goalOptions: { value: ObserveGoalKind; label: string; unit: string; defaultValue: number }[] = [
    { value: 'quality', label: '訊號品質', unit: 'dB', defaultValue: 15 },
    { value: 'strength', label: '訊號強度', unit: 'dBm', defaultValue: -90 },
    { value: 'coverage', label: '訊號覆蓋', unit: '%', defaultValue: 95 },
    { value: 'throughput', label: '下行傳輸速率', unit: 'Mbps', defaultValue: 5 },
    { value: 'ulThroughput', label: '上行傳輸速率', unit: 'Mbps', defaultValue: 5 },
  ];

  readonly opOptions: ObserveGoalOp[] = ['>='];
  readonly thresholdOps: ObserveGoalOp[] = ['>=', '<='];
  rows: ObserveAreaGoalRow[] = [];

  constructor() {
    const source = this.data?.rows?.length ? this.data.rows : [this.createRow()];
    this.rows = source.map((row) => ({
      goal: row.goal,
      op: row.goal !== 'coverage' && row.op === '<=' ? '<=' : '>=',
      value: Number(row.value),
    }));
  }

  get title(): string {
    return this.language.instant('觀測區域【No.{{id}}】規劃目標設定', { id: this.data?.seq ?? 1 });
  }

  unitOf(goal: ObserveGoalKind): string {
    return this.goalOptions.find((item) => item.value === goal)?.unit ?? '';
  }

  onGoalChange(row: ObserveAreaGoalRow, goal: ObserveGoalKind): void {
    row.goal = goal;
    if (goal === 'coverage') row.op = '>=';
    const option = this.goalOptions.find((item) => item.value === goal);
    if (option) {
      row.value = option.defaultValue;
    }
  }

  onAdd(): void {
    this.rows = [...this.rows, this.createRow()];
  }

  onRemove(index: number): void {
    if (this.rows.length <= 1) return;
    this.rows = this.rows.filter((_, i) => i !== index);
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }

  onConfirm(): void {
    this.dialogRef.close(this.rows.map((row) => ({ ...row })));
  }

  private createRow(): ObserveAreaGoalRow {
    return { goal: 'quality', op: '>=', value: 15 };
  }
}
