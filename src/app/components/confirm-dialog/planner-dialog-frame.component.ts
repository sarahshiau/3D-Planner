import { Component, ViewEncapsulation } from '@angular/core';

@Component({
  selector: '[appPlannerDialogFrame]',
  standalone: true,
  template: '<ng-content />',
  styleUrl: './planner-dialog-frame.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class PlannerDialogFrameComponent {}
