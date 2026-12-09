import { Component, EventEmitter, Input, Output, ViewEncapsulation } from '@angular/core';

@Component({
  selector: 'app-planning-goal-dialog',
  templateUrl: './planning-goal-dialog.component.html',
  styleUrls: ['./planning-goal-dialog.component.scss'],
  host: { class: 'dt-modal-card' },
  // The CDK pane is outside the editor, and the fields are projected by each dialog.
  encapsulation: ViewEncapsulation.None,
})
export class PlanningGoalDialogComponent {
  @Input({ required: true }) dialogTitle!: string;
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly confirmed = new EventEmitter<void>();
}
