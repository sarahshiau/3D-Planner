import { TranslateModule } from '@ngx-translate/core';
import { PlannerDialogFrameComponent } from './planner-dialog-frame.component';
import { NgClass, NgIf } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

export type ConfirmDialogData = {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  type?: 'success' | 'error' | 'info' | 'question';
};

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  host: { class: 'planner-dialog-host' },
  imports: [TranslateModule, PlannerDialogFrameComponent, NgClass, NgIf, MatIconModule],
  templateUrl: './confirm-dialog.component.html',
  styleUrls: ['./confirm-dialog.component.scss'],
})
export class ConfirmDialogComponent {
  private dialogRef = inject(MatDialogRef<ConfirmDialogComponent>);
  data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);

  get mode(): 'success' | 'error' | 'info' | 'question' {
    return this.data?.type ?? 'question';
  }

  get isQuestionMode(): boolean {
    return this.mode === 'question';
  }

  close(result: boolean): void {
    this.dialogRef.close(result);
  }
}
