import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { TopBarComponent } from './top-bar.component';
import { CatalogListStylesComponent } from './catalog-list-styles.component';
import { TopbarPanelComponent } from './topbar-panel/topbar-panel.component';
import { AntennaManageModalComponent } from '../modals/antenna-manage-modal/antenna-manage-modal.component';
import { AntennaPatternModalComponent } from '../modals/antenna-pattern-modal/antenna-pattern-modal.component';
import { AntennaAddModalComponent } from '../modals/antenna-add-modal/antenna-add-modal.component';
import { AntennaEditModalComponent } from '../modals/antenna-edit-modal/antenna-edit-modal.component';
import { PathlossModelManageModalComponent } from '../modals/pathloss-model-manage-modal/pathloss-model-manage-modal.component';
import { PathlossModelAddModalComponent } from '../modals/pathloss-model-add-modal/pathloss-model-add-modal.component';
import { PathlossModelEditModalComponent } from '../modals/pathloss-model-edit-modal/pathloss-model-edit-modal.component';
import { MaterialManageModalComponent } from '../modals/material-manage-modal/material-manage-modal.component';
import { MaterialAddModalComponent } from '../modals/material-add-modal/material-add-modal.component';
import { MaterialEditModalComponent } from '../modals/material-edit-modal/material-edit-modal.component';
import { RisManageModalComponent } from '../modals/ris-manage-modal/ris-manage-modal.component';
import { RisConfigManageModalComponent } from '../modals/ris-config-manage-modal/ris-config-manage-modal.component';
import { RisConfigPatternModalComponent } from '../modals/ris-config-pattern-modal/ris-config-pattern-modal.component';
import { RisAddModalComponent } from '../modals/ris-add-modal/ris-add-modal.component';
import { RisEditModalComponent } from '../modals/ris-edit-modal/ris-edit-modal.component';
import { RisConfigAddModalComponent } from '../modals/ris-config-add-modal/ris-config-add-modal.component';
import { RisConfigEditModalComponent } from '../modals/ris-config-edit-modal/ris-config-edit-modal.component';
import { RisAngleHelpModalComponent } from '../modals/ris-angle-help-modal/ris-angle-help-modal.component';

@NgModule({
  declarations: [
    TopBarComponent,
    TopbarPanelComponent,
    AntennaManageModalComponent,
    AntennaPatternModalComponent,
    AntennaAddModalComponent,
    AntennaEditModalComponent,
    PathlossModelManageModalComponent,
    PathlossModelAddModalComponent,
    PathlossModelEditModalComponent,
    MaterialManageModalComponent,
    MaterialAddModalComponent,
    MaterialEditModalComponent,
    RisManageModalComponent,
    RisConfigManageModalComponent,
    RisConfigPatternModalComponent,
    RisAddModalComponent,
    RisEditModalComponent,
    RisConfigAddModalComponent,
    RisConfigEditModalComponent,
    RisAngleHelpModalComponent,
  ],
  imports: [CatalogListStylesComponent, CommonModule, FormsModule, ReactiveFormsModule, MatButtonModule, MatDialogModule, MatIconModule, TranslateModule],
  exports: [TopBarComponent],
})
export class TopBarModule {}
