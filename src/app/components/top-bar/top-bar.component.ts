import { Component } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { TranslationService } from '../../services/translation.service';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-top-bar',
  templateUrl: './top-bar.component.html',
  styleUrls: ['./top-bar.component.scss']
})
export class TopBarComponent {
  get username(): string {
    return this.auth.getUserId() || 'User';
  }

  isTopbarPanelOpen = false;
  isAntennaManageOpen = false;

  isPathlossManageOpen = false;
  isMaterialManageOpen = false;
  isRisManageOpen = false;
  
  
  constructor(
    public translation: TranslationService,
    private dialog: MatDialog,
    public auth: AuthService,
    private router: Router
  ) {}

  toggleTopbarPanel(): void {
    this.isTopbarPanelOpen = !this.isTopbarPanelOpen;
  }

  closeTopbarPanel(): void {
    this.isTopbarPanelOpen = false;
  }

  openAntennaManage(): void {
    this.isAntennaManageOpen = true;
  }
  
  closeAntennaManage(): void {
    this.isAntennaManageOpen = false;
  }

  openPathlossManage(): void {
  this.isPathlossManageOpen = true;
  }

  closePathlossManage(): void {
    this.isPathlossManageOpen = false;
  }

  openMaterialManage(): void {
    this.isMaterialManageOpen = true;
  }

  closeMaterialManage(): void {
    this.isMaterialManageOpen = false;
  }

  openRisManage(): void {
    this.isRisManageOpen = true;
  }

  closeRisManage(): void {
    this.isRisManageOpen = false;
  }

    onLogoutClick(): void {
    
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: '確認登出',
        message: '你確定要登出嗎？',
        confirmText: '登出',
        cancelText: '取消',
      }
    });

    dialogRef.afterClosed().subscribe((confirmed: boolean) => {
      
      if (!confirmed) return;

      this.auth.logout().subscribe({
        next: () => {
          this.router.navigate(['/login']);
        },
        error: (err) => {
          console.warn('[TopBar] logout failed, clear local auth anyway', err);
          this.router.navigate(['/login']);
        }
      });
    });
  }

  goToProjectList(): void {
    this.router.navigate(['/project/new']);
  }

}
