import { TranslateModule } from '@ngx-translate/core';
import { PlannerDialogFrameComponent } from '../confirm-dialog/planner-dialog-frame.component';
import { NgIf } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { isDuplicateTaskName } from 'src/app/utils/task-name.util';

export type SaveProjectDialogData = {
  currentName: string;
  existingTaskNames?: string[];
};

export type SaveProjectDialogResult = {
  confirmed: boolean;
  taskName: string;
};

@Component({
  selector: 'app-save-project-dialog',
  standalone: true,
  host: { class: 'planner-dialog-host' },
  imports: [TranslateModule, PlannerDialogFrameComponent, NgIf, FormsModule, MatIconModule],
  templateUrl: './save-project-dialog.component.html',
  styleUrls: ['./save-project-dialog.component.scss'],
})
export class SaveProjectDialogComponent {
  private readonly dialogRef = inject(MatDialogRef<SaveProjectDialogComponent, SaveProjectDialogResult | undefined>);
  readonly data = inject<SaveProjectDialogData>(MAT_DIALOG_DATA);

  taskName = String(this.data?.currentName ?? '').trim();

  get isNameChanged(): boolean {
    return String(this.taskName ?? '').trim() !== String(this.data?.currentName ?? '').trim();
  }

  get isDuplicateName(): boolean {
    if (!this.isNameChanged) {
      return false;
    }
    return isDuplicateTaskName(this.taskName, this.data?.existingTaskNames ?? []);
  }

  get canSave(): boolean {
    return !!String(this.taskName ?? '').trim() && !this.isDuplicateName;
  }

  close(confirmed: boolean): void {
    if (!confirmed) {
      this.dialogRef.close(undefined);
      return;
    }
    const trimmed = String(this.taskName ?? '').trim();
    if (!trimmed) {
      return;
    }
    this.dialogRef.close({ confirmed: true, taskName: trimmed });
  }
}
