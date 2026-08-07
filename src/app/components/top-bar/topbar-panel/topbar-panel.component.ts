import { Component, EventEmitter, Output } from '@angular/core';
import { AuthService } from 'src/app/services/auth.service';

@Component({
  selector: 'app-topbar-panel',
  templateUrl: './topbar-panel.component.html',
  styleUrls: ['./topbar-panel.component.scss']
})
export class TopbarPanelComponent {
  @Output() close = new EventEmitter<void>();
  @Output() openAntennaManage = new EventEmitter<void>();
  @Output() openPathlossManage = new EventEmitter<void>();
  @Output() materialManage = new EventEmitter<void>();
  @Output() openRisManage = new EventEmitter<void>();
  
  onClickAntennaManage(): void {
        this.openAntennaManage.emit();
  }

  onOpenPathlossManage(): void {
            this.openPathlossManage.emit();
    }

  onMaterialManageClick(): void {
        this.materialManage.emit();
  }
  
  onOpenRisManage(): void {
    this.openRisManage.emit();
}

  ngOnInit(): void {
      }

  onClose(): void {
        this.close.emit();
  }

  constructor(public auth: AuthService) {
    }

}
