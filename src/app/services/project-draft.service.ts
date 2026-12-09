import { Injectable } from '@angular/core';
import { CommittedMapData } from '../models/committed-map-data.model';

@Injectable({ providedIn: 'root' })
export class ProjectDraftService {
  private committedMap: CommittedMapData | null = null;
  private projectMeta: any | null = null;
  private historyDetailDraft: any | null = null;
  private projectName: string = '工業技術研究院 中興院區';

  setCommittedMap(data: CommittedMapData): void {
    this.committedMap = data;
  }

  consumeCommittedMap(): CommittedMapData | null {
    const data = this.committedMap;
    this.committedMap = null;
    return data;
  }

  hasCommittedMap(): boolean {
    return !!this.committedMap;
  }

  setProjectMeta(meta: any): void {
    this.projectMeta = meta;
    // 同步儲存專案名稱
    if (meta?.projectName) {
      this.projectName = meta.projectName;
    }
  }

  consumeProjectMeta(): any | null {
    const meta = this.projectMeta;
    this.projectMeta = null;
    return meta;
  }

  setHistoryDetailDraft(data: any): void {
    this.historyDetailDraft = data;
  }

  consumeHistoryDetailDraft(): any | null {
    const data = this.historyDetailDraft;
    this.historyDetailDraft = null;
    return data;
  }

  consumeGisLaunch(): { meta: any; committed: CommittedMapData | null; history: any } {
    const launch = { meta: this.projectMeta, committed: this.committedMap, history: this.historyDetailDraft };
    this.clearPendingLaunch();
    return launch;
  }

  /**
   * 取得專案名稱
   * @returns 專案名稱，若未設定則返回預設值
   */
  getProjectName(): string {
    return this.projectName;
  }

  /**
   * 設定專案名稱
   * @param name 專案名稱
   */
  setProjectName(name: string): void {
    if (name && name.trim()) {
      this.projectName = name;
    }
  }

  clearPendingLaunch(): void {
    this.committedMap = null;
    this.historyDetailDraft = null;
    this.projectMeta = null;
  }

  clear(): void {
    this.clearPendingLaunch();
    this.projectName = '工業技術研究院 中興院區';
  }
}
