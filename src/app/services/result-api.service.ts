/**
 * Result API Service
 *
 * Handles result retrieval API calls.
 * Transport layer only - does not parse or adapt results.
 */

import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import type { TaskOutputPayload } from '../models/store-task-v2.model';

export type SimulationProgressResponse = {
  pathLoss?: { progress?: number };
  rayTracing?: { progress?: number } | null;
  /** @deprecated legacy flat progress */
  progress?: number;
};

@Injectable({
  providedIn: 'root',
})
export class ResultApiService {
  constructor(private http: HttpClient) {}

  /**
   * GET /api/progress/{taskId}/{sessionId}
   */
  getProgress(taskId: string, sessionId: string): Observable<SimulationProgressResponse> {
    const url = this.buildProgressUrl(taskId, sessionId);
        return this.http.get<SimulationProgressResponse>(url).pipe(
      tap((resp) => {
              })
    );
  }

  /**
   * GET /api/completeCalcResult/{taskId}/{sessionId}
   */
  getCompleteCalcResult(taskId: string, sessionId: string): Observable<TaskOutputPayload> {
    const url = this.buildCompleteCalcResultUrl(taskId, sessionId);

    
    return this.http.get<TaskOutputPayload>(url).pipe(
      tap((resp: TaskOutputPayload) => {
              })
    );
  }

  /**
   * GET /api/getHeatmap/{taskId}/{sessionId}
   */
  getHeatmap(taskId: string, sessionId: string): Observable<any> {
    const url = this.buildHeatmapUrl(taskId, sessionId);

    
    return this.http.get<any>(url).pipe(
      tap((resp: any) => {
              })
    );
  }

  private buildProgressUrl(taskId: string, sessionId: string): string {
    return `${environment.apiUrl}/api/progress/${taskId}/${sessionId}`;
  }

  private buildCompleteCalcResultUrl(taskId: string, sessionId: string): string {
    return `${environment.apiUrl}/api/completeCalcResult/${taskId}/${sessionId}`;
  }

  private buildHeatmapUrl(taskId: string, sessionId: string): string {
    return `${environment.apiUrl}/api/getHeatmap/${taskId}/${sessionId}`;
  }
}
