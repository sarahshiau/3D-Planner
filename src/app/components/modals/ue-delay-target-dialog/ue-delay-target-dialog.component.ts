import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

export interface UeDelayTargetDialogData {
  countPct?: number;
  delayMs?: number;
}

export interface UeDelayTargetResult {
  countPct: number;
  delayMs: number;
}

@Component({
  selector: 'app-ue-delay-target-dialog',
  templateUrl: './ue-delay-target-dialog.component.html',
  styleUrls: ['./ue-delay-target-dialog.component.scss'],
})
export class UeDelayTargetDialogComponent {
  private dialogRef = inject<MatDialogRef<UeDelayTargetDialogComponent>>(MatDialogRef);
  public data = inject<UeDelayTargetDialogData>(MAT_DIALOG_DATA);

  countPct = 95;
  delayMs = 5;

  constructor() {
    if (typeof this.data?.countPct === 'number') {
      this.countPct = this.data.countPct;
    }
    if (typeof this.data?.delayMs === 'number') {
      this.delayMs = this.data.delayMs;
    }
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }

  onConfirm(): void {
    this.dialogRef.close({
      countPct: this.countPct,
      delayMs: this.delayMs,
    } satisfies UeDelayTargetResult);
  }
}
