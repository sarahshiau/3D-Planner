import { Injectable } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Observable, finalize, map, of } from 'rxjs';
import { ConfirmDialogComponent } from '../components/confirm-dialog/confirm-dialog.component';
import {
  SaveProjectDialogComponent,
  SaveProjectDialogResult,
} from '../components/save-project-dialog/save-project-dialog.component';

@Injectable({
  providedIn: 'root'
})
export class AlertService {
  constructor(private readonly dialog: MatDialog) {}

  /** 共用確認對話框，回傳 Observable<boolean>（確定=true，取消=false） */
  /** 檔案面板儲存：詢問是否更改專案名稱 */
  saveProjectWithRename(
    currentName: string,
    existingTaskNames: string[] = [],
    signal?: AbortSignal,
    canRename = false,
  ): Observable<SaveProjectDialogResult | undefined> {
    if (signal?.aborted) return of(undefined);
    const dialogRef = this.dialog.open(SaveProjectDialogComponent, {
      width: '420px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: { currentName, existingTaskNames, canRename },
    });
    return this.afterClosed(dialogRef, signal);
  }

  question(message: string, signal?: AbortSignal): Observable<boolean> {
    if (signal?.aborted) return of(false);
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: '系統確認',
        message,
        confirmText: '確定',
        cancelText: '取消',
        type: 'question',
      },
    });

    return this.afterClosed(dialogRef, signal).pipe(map((ok) => !!ok));
  }

  private afterClosed<T, R>(dialogRef: MatDialogRef<T, R>, signal?: AbortSignal): Observable<R | undefined> {
    const closed = dialogRef.afterClosed();
    if (!signal) return closed;
    const abort = () => dialogRef.close();
    signal.addEventListener('abort', abort, { once: true });
    return closed.pipe(finalize(() => signal.removeEventListener('abort', abort)));
  }

  success(message: string): void {
    this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: '操作成功',
        message,
        confirmText: '確定',
        type: 'success',
      },
    });
  }

  error(message: string): void {
    this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: '發生錯誤',
        message,
        confirmText: '確定',
        type: 'error',
      },
    });
  }

  info(message: string): void {
    this.dialog.open(ConfirmDialogComponent, {
      width: '360px',
      disableClose: true,
      panelClass: 'planner-confirm-dialog',
      data: {
        title: '系統提示',
        message,
        confirmText: '確定',
        type: 'info',
      },
    });
  }
}
