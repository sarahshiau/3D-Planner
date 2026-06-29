import { Component, ChangeDetectorRef } from '@angular/core';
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

  // ✅ 新增：天線場型圖 modal 狀態
  isAntennaPatternOpen = false;
  isPathlossManageOpen = false;
  isMaterialManageOpen = false;
  isRisManageOpen = false;
  
  patternAntennaName: string | null = null;
  
  constructor(
    public translation: TranslationService,
    private cdr: ChangeDetectorRef,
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
    console.log('[TopBar] logout clicked');

    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: this.translation.currentLang === 'zh' ? '確認登出' : 'Confirm Logout',
        message: this.translation.currentLang === 'zh'
          ? '你確定要登出嗎？'
          : 'Are you sure you want to logout?',
        confirmText: this.translation.currentLang === 'zh' ? '登出' : 'Logout',
        cancelText: this.translation.currentLang === 'zh' ? '取消' : 'Cancel',
      }
    });

    dialogRef.afterClosed().subscribe((confirmed: boolean) => {
      console.log('[TopBar] logout dialog result =', confirmed);

      if (!confirmed) return;

      this.auth.logout().subscribe({
        next: (res) => {
          console.log('[TopBar] logout response =', res);
          this.router.navigate(['/login']);
        },
        error: (err) => {
          console.warn('[TopBar] logout failed, clear local auth anyway', err);
          this.auth.clearState();
          this.router.navigate(['/login']);
        }
      });
    });
  }

  openAntennaPattern(antennaName: string): void {
    this.patternAntennaName = antennaName;
    this.isAntennaPatternOpen = true;
  }

  closeAntennaPattern(): void {
    this.isAntennaPatternOpen = false;
    this.patternAntennaName = null;
  }

  switchLang(lang: 'zh' | 'en') {
    this.translation.switchLang(lang);
    this.cdr.detectChanges();
  }

  goToProjectList(): void {
    this.router.navigate(['/project/new']);
  }

}
