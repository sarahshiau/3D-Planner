import { TranslateModule } from '@ngx-translate/core';
import { PlannerDialogFrameComponent } from '../confirm-dialog/planner-dialog-frame.component';
import { NgIf } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { isDuplicateTaskName } from 'src/app/utils/task-name.util';

export type SaveProjectDialogData = {
  currentName: string;
  existingTaskNames?: string[];
  canRename?: boolean;
};

export type SaveProjectDialogResult = {
  confirmed: boolean;
  rename: boolean;
  taskName: string;
};

@Component({
  selector: 'app-save-project-dialog',
  standalone: true,
  host: { class: 'planner-dialog-host' },
  imports: [TranslateModule, PlannerDialogFrameComponent, NgIf, FormsModule],
  templateUrl: './save-project-dialog.component.html',
  styleUrls: ['./save-project-dialog.component.scss'],
})
export class SaveProjectDialogComponent {
  private readonly dialogRef = inject(MatDialogRef<SaveProjectDialogComponent, SaveProjectDialogResult | undefined>);
  readonly data = inject<SaveProjectDialogData>(MAT_DIALOG_DATA);

  saveCopy = false;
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
    if (!this.canSave) {
      return;
    }
    this.dialogRef.close({ confirmed: true, taskName: trimmed, rename: !!this.data.canRename && this.isNameChanged && !this.saveCopy });
  }
}
