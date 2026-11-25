import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import {
  ObserveAreaGoalDialogComponent,
  ObserveAreaGoalRow,
} from '../observe-area-goal-dialog/observe-area-goal-dialog.component';

export interface ObservePlanningArea {
  id: string;
  seq: number;
  name: string;
}

export interface AreaPlanningGoalListDialogData {
  areas?: ObservePlanningArea[];
  plans?: Record<string, ObserveAreaGoalRow[]>;
}

export interface AreaPlanningGoalListResult {
  removedIds: string[];
  plans: { id: string; goals: ObserveAreaGoalRow[] }[];
}

interface AreaGoalListItem extends ObservePlanningArea {
  goals: ObserveAreaGoalRow[];
}

@Component({
  selector: 'app-area-planning-goal-list-dialog',
  templateUrl: './area-planning-goal-list-dialog.component.html',
  styleUrls: ['./area-planning-goal-list-dialog.component.scss'],
})
export class AreaPlanningGoalListDialogComponent {
  private dialogRef = inject<MatDialogRef<AreaPlanningGoalListDialogComponent>>(MatDialogRef);
  private dialog = inject(MatDialog);
  public data = inject<AreaPlanningGoalListDialogData>(MAT_DIALOG_DATA);

  areas: AreaGoalListItem[] = [];
  private removedIds: string[] = [];

  constructor() {
    const plans = this.data?.plans ?? {};
    this.areas = (this.data?.areas ?? [])
      .map((area) => ({
        ...area,
        goals: (plans[area.id] ?? []).map((row) => ({ ...row })),
      }))
      .sort((a, b) => a.seq - b.seq);
  }

  onEdit(area: AreaGoalListItem): void {
    const ref = this.dialog.open(ObserveAreaGoalDialogComponent, {
      width: '720px',
      maxWidth: '96vw',
      disableClose: true,
      autoFocus: false,
      panelClass: 'dt-mat-dialog-panel',
      data: {
        seq: area.seq,
        rows: JSON.parse(JSON.stringify(area.goals)),
      },
    });

    ref.afterClosed().subscribe((result: ObserveAreaGoalRow[] | null) => {
      if (!result) return;
      area.goals = result;
    });
  }

  onRemove(area: AreaGoalListItem): void {
    this.removedIds = [...this.removedIds, area.id];
    this.areas = this.areas.filter((item) => item.id !== area.id);
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }

  onConfirm(): void {
    const result: AreaPlanningGoalListResult = {
      removedIds: this.removedIds,
      plans: this.areas.map((area) => ({
        id: area.id,
        goals: area.goals.map((row) => ({ ...row })),
      })),
    };
    this.dialogRef.close(result);
  }
}
