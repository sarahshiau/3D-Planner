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

@Injectable({
  providedIn: 'root',
})
export class ResultApiService {
  constructor(private http: HttpClient) {}

  /**
   * GET /api/progress/{taskId}/{sessionId}
   */
  getProgress(taskId: string, sessionId: string): Observable<{ progress?: number }> {
    const url = this.buildProgressUrl(taskId, sessionId);
    console.log('[SIM_API_PHASE2][progress][request]', { taskId, sessionId, url });
    return this.http.get<{ progress?: number }>(url).pipe(
      tap((resp) => {
        console.log('[SIM_API_PHASE2][progress][response]', {
          taskId,
          progress: resp?.progress,
        });
      })
    );
  }

  /**
   * GET /api/completeCalcResult/{taskId}/{sessionId}
   */
  getCompleteCalcResult(taskId: string, sessionId: string): Observable<TaskOutputPayload> {
    const url = this.buildCompleteCalcResultUrl(taskId, sessionId);

    console.log('[SIM_API_PHASE2][completeCalcResult][request]', {
      taskId,
      sessionId,
      url,
    });

    return this.http.get<TaskOutputPayload>(url).pipe(
      tap((resp: TaskOutputPayload) => {
        console.log('[SIM_API_PHASE2][completeCalcResult][response]', {
          taskId,
          hasResult: !!resp,
          regionalDivisionCount: Array.isArray(resp?.input?.field?.regionalDivision)
            ? resp.input.field.regionalDivision.length
            : 0,
          subfieldListCount: Array.isArray(resp?.input?.field?.subfieldList)
            ? resp.input.field.subfieldList.length
            : 0,
        });
      })
    );
  }

  /**
   * GET /api/getHeatmap/{taskId}/{sessionId}
   */
  getHeatmap(taskId: string, sessionId: string): Observable<any> {
    const url = this.buildHeatmapUrl(taskId, sessionId);

    console.log('[SIM_API_PHASE2][getHeatmap][request]', {
      taskId,
      sessionId,
      url,
    });

    return this.http.get<any>(url).pipe(
      tap((resp: any) => {
        console.log('[SIM_API_PHASE2][getHeatmap][response]', {
          taskId,
          has5G: !!resp?.['5G'],
          hasWifi: !!resp?.['Wi-Fi'],
        });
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
