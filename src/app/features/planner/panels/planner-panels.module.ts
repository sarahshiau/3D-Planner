import { TranslateModule } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { NgxEchartsModule } from 'ngx-echarts';
import { EditorLayoutStylesComponent } from './editor-layout-styles.component';
import { LeftSidebarComponent } from './left-sidebar/left-sidebar.component';
import { BannerComponent } from './banner/banner.component';
import { EditFilePanelComponent } from './edit-file-panel/edit-file-panel.component';
import { EditTaskPanelComponent } from './edit-task-panel/edit-task-panel.component';
import { PlanningGoalDialogComponent } from './planning-goal-dialog/planning-goal-dialog.component';
import { ObjectSettingsStylesComponent } from './object-settings/object-settings-styles.component';
import { EditFieldPanelComponent } from './edit-field-panel/edit-field-panel.component';
import { AntennaSettingsModalComponent } from '../../../components/modals/antenna-settings-modal/antenna-settings-modal.component';
import { ExistingBsSettingsModalComponent } from '../../../components/modals/existing-bs-settings-modal/existing-bs-settings-modal.component';
import { IntelligentPanelSettingsModalComponent } from '../../../components/modals/intelligent-panel-settings-modal/intelligent-panel-settings-modal.component';
import { UeSettingsModalComponent } from '../../../components/modals/ue-settings-modal/ue-settings-modal.component';
import { ZonePathlossSettingsModalComponent } from '../../../components/modals/zone-pathloss-settings-modal/zone-pathloss-settings-modal.component';
import { ObjectSettingsModalComponent } from '../../../components/modals/object-settings-modal/object-settings-modal.component';
import { OverallAreaPlanningDialogComponent } from '../../../components/modals/overall-area-planning-dialog/overall-area-planning-dialog.component';
import { OverallQualityTargetDialogComponent } from '../../../components/modals/overall-quality-target-dialog/overall-quality-target-dialog.component';
import { OverallStrengthTargetDialogComponent } from '../../../components/modals/overall-strength-target-dialog/overall-strength-target-dialog.component';
import { OverallThroughputTargetDialogComponent } from '../../../components/modals/overall-throughput-target-dialog/overall-throughput-target-dialog.component';
import { AreaPlanningGoalListDialogComponent } from '../../../components/modals/area-planning-goal-list-dialog/area-planning-goal-list-dialog.component';
import { ObserveAreaGoalDialogComponent } from '../../../components/modals/observe-area-goal-dialog/observe-area-goal-dialog.component';
import { UeDelayTargetDialogComponent } from '../../../components/modals/ue-delay-target-dialog/ue-delay-target-dialog.component';
import { RightSidebarComponent } from './right-sidebar/right-sidebar.component';
import { CoordInputComponent } from '../../../components/coord-input/coord-input.component';

@NgModule({
  declarations: [
    LeftSidebarComponent,
    BannerComponent,
    EditFilePanelComponent,
    EditTaskPanelComponent,
    PlanningGoalDialogComponent,
    EditFieldPanelComponent,
    AntennaSettingsModalComponent,
    ExistingBsSettingsModalComponent,
    IntelligentPanelSettingsModalComponent,
    UeSettingsModalComponent,
    ZonePathlossSettingsModalComponent,
    ObjectSettingsModalComponent,
    OverallAreaPlanningDialogComponent,
    OverallQualityTargetDialogComponent,
    OverallStrengthTargetDialogComponent,
    OverallThroughputTargetDialogComponent,
    AreaPlanningGoalListDialogComponent,
    ObserveAreaGoalDialogComponent,
    UeDelayTargetDialogComponent,
  ],
  imports: [
    TranslateModule,
    EditorLayoutStylesComponent,
    ObjectSettingsStylesComponent,
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    CoordInputComponent,
    RightSidebarComponent,
    NgxEchartsModule.forRoot({ echarts: () => import('echarts') }),
  ],
  exports: [
    EditorLayoutStylesComponent,
    ObjectSettingsStylesComponent,
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    NgxEchartsModule,
    RightSidebarComponent,
    LeftSidebarComponent,
    BannerComponent,
    EditFilePanelComponent,
    EditTaskPanelComponent,
    EditFieldPanelComponent,
    AntennaSettingsModalComponent,
    ExistingBsSettingsModalComponent,
    IntelligentPanelSettingsModalComponent,
    ObjectSettingsModalComponent,
    ZonePathlossSettingsModalComponent,
  ],
})
export class PlannerPanelsModule {}
