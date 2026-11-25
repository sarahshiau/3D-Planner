import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { FormArray, FormControl, FormGroup } from '@angular/forms';

@Component({
  selector: 'app-overall-area-planning-dialog',
  templateUrl: './overall-area-planning-dialog.component.html',
  styleUrls: ['./overall-area-planning-dialog.component.scss'],
})
export class OverallAreaPlanningDialogComponent {
  private dialogRef = inject<MatDialogRef<OverallAreaPlanningDialogComponent>>(MatDialogRef);
  public data = inject<{ coveragePct?: number; title?: string }>(MAT_DIALOG_DATA);

  title = '整體場域訊號覆蓋目標函數設定';
  coveragePct: number = 95;

  constructor() {
    if (this.data?.title) {
      this.title = this.data.title;
    }
    if (typeof this.data?.coveragePct === 'number') {
      this.coveragePct = this.data.coveragePct;
    }
  }

  onCancel(): void {
        this.dialogRef.close(null);
  }

  onConfirm(): void {
    const payload = { coveragePct: this.coveragePct };
        this.dialogRef.close(payload);
  }
}
