/**
 * Simulation API Service
 *
 * Handles simulation execution API calls.
 * Transport layer only - does not build payloads.
 */

import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { BaseTaskPayload } from '../models/task-payload.model';
import {
  buildSimulationV2Payload,
  SimulationRequestOptions,
} from '../builders/store-task-v2.serializer';
import { environment } from 'src/environments/environment';

export type { SimulationRequestOptions };

@Injectable({
  providedIn: 'root',
})
export class SimulationApiService {
  constructor(private http: HttpClient) {}

  /**
   * POST /api/simulation — body is v2 TaskInputPayload (application/json).
   */
  postSimulation(
    payload: BaseTaskPayload,
    options?: SimulationRequestOptions
  ): Observable<HttpResponse<string>> {
    const url = `${environment.apiUrl}/api/simulation`;
    const normalizedPayload = buildSimulationV2Payload(payload, options);
    const body = JSON.stringify(normalizedPayload);
    const headers = this.buildHeaders();

    
    return this.http
      .post(url, body, {
        headers,
        observe: 'response',
        responseType: 'text',
      })
      .pipe(
        tap((resp: HttpResponse<string>) => {
                  })
      );
  }

  private buildHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
    });
  }
}
