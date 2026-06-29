/**
 * Task API Service
 * 
 * Handles task storage API calls.
 * Transport layer only - does not build payloads.
 */

import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { BaseTaskPayload } from '../models/task-payload.model';
import {
  buildStoreTaskV2Payload,
  StoreTaskAction,
  StoreTaskRequestOptions,
} from '../builders/store-task-v2.serializer';
import { environment } from 'src/environments/environment';

export type { StoreTaskAction, StoreTaskRequestOptions };

export type DeleteTaskResponse = {
  msg: string;
};

export type DeleteTaskGroupResponse = {
  msg: string;
  deletedCount?: number;
};

export type HistoryDetailResponse = {
  metadata?: {
    taskId?: string;
    sessionId?: string;
    taskName?: string;
    result?: number;
    userId?: string;
    groupId?: number | null;
    createTime?: string;
    finishTime?: string | null;
  };
  taskId?: string;
  sessionId?: string;
  taskName?: string;
  result?: number;
  input?: any;
  output?: any;
};

export type StoreResultRequest = {
  userId: string;
  sessionId: string;
  taskId: string;
  taskName: string;
};

export type StoreResultResponse = {
  msg: string;
};

export type TaskNameGroupItem = {
  taskName: string;
  groupId: number;
};

export type TaskNameGroupListResponse = {
  taskNameGroupList: TaskNameGroupItem[];
};

@Injectable({
  providedIn: 'root'
})
export class TaskApiService {

  constructor(private http: HttpClient) { }

  /**
   * DELETE /api/deleteTask/{taskId}/{sessionId}
   */
  deleteTask(taskId: string, sessionId?: string): Observable<DeleteTaskResponse> {
    const trimmedTaskId = String(taskId ?? '').trim();
    const url = `${environment.apiUrl}/api/deleteTask/${trimmedTaskId}/${sessionId ?? ''}`;
    return this.http.delete<DeleteTaskResponse>(url);
  }

  /**
   * DELETE /api/deleteTaskGroup/{groupId}/{sessionId}
   */
  deleteTaskGroup(groupId: number, sessionId?: string): Observable<DeleteTaskGroupResponse> {
    const url = `${environment.apiUrl}/api/deleteTaskGroup/${groupId}/${sessionId ?? ''}`;
    return this.http.delete<DeleteTaskGroupResponse>(url);
  }

  /**
   * GET /api/taskNameGroupList/{id}/{sessionId}
   */
  getTaskNameGroupList(id: string, sessionId: string): Observable<TaskNameGroupListResponse> {
    const trimmedId = String(id ?? '').trim();
    const trimmedSessionId = String(sessionId ?? '').trim();
    const url = `${environment.apiUrl}/api/taskNameGroupList/${trimmedId}/${trimmedSessionId}`;
    return this.http.get<TaskNameGroupListResponse>(url);
  }

  /**
   * GET /api/historyDetail/{id}/{taskId}/{sessionId}
   */
  getHistoryDetail(id: string, sessionId: string, taskId: string): Observable<HistoryDetailResponse> {
    const trimmedId = String(id ?? '').trim();
    const trimmedSessionId = String(sessionId ?? '').trim();
    const trimmedTaskId = String(taskId ?? '').trim();
    const url = `${environment.apiUrl}/api/historyDetail/${trimmedId}/${trimmedTaskId}/${trimmedSessionId}`;
    return this.http.get<HistoryDetailResponse>(url);
  }

  /**
   * POST /api/storeResult — persist completed computation output.
   */
  postStoreResult(payload: StoreResultRequest): Observable<StoreResultResponse> {
    const url = `${environment.apiUrl}/api/storeResult`;
    const body: StoreResultRequest = {
      userId: String(payload.userId ?? '').trim(),
      sessionId: String(payload.sessionId ?? '').trim(),
      taskId: String(payload.taskId ?? '').trim(),
      taskName: String(payload.taskName ?? '').trim(),
    };

    return this.http.post<StoreResultResponse>(url, body, {
      headers: this.buildHeaders(),
    });
  }

  /**
   * POST /api/storeTask — body is v2 TaskInputPayload (application/json).
   */
  postStoreTask(
    payload: BaseTaskPayload,
    options?: StoreTaskRequestOptions
  ): Observable<HttpResponse<string>> {
    const url = `${environment.apiUrl}/api/storeTask`;
    const normalizedPayload = buildStoreTaskV2Payload(payload as any, options);
    const body = JSON.stringify(normalizedPayload);
    const headers = this.buildHeaders();

    console.log('[SIM_API_PHASE2][storeTask][request]', {
      url,
      action: normalizedPayload.action,
      taskId: normalizedPayload.taskId,
      sessionId: normalizedPayload.sessionId,
      regionalDivisionCount: normalizedPayload.field?.regionalDivision?.length ?? 0,
      subfieldListCount: normalizedPayload.field?.subfieldList?.length ?? 0,
      bodyIsString: typeof body === 'string'
    });

    console.log('[BS_POLLUTION][TASK_API_SERVICE_POST_STORE_TASK_ARG]', {
      taskId: normalizedPayload.taskId,
      sessionId: normalizedPayload.sessionId,
      createTime: normalizedPayload.createTime,
      bsListDefaultBsCount: (normalizedPayload.bsList as any)?.defaultBs?.length,
      bsListDefaultBsPositions: (normalizedPayload.bsList as any)?.defaultBs?.map((b: any) => b?.position),
    });
    
    return this.http.post(url, body, {
      headers: headers,
      observe: 'response',
      responseType: 'text'
    }).pipe(
      tap((resp: HttpResponse<string>) => {
        console.log('[SIM_API_PHASE2][storeTask][response]', {
          status: resp.status,
          ok: resp.ok
        });
      })
    );
  }

  /**
   * Build HTTP headers for API requests
   */
  private buildHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*'
    });
  }
}
