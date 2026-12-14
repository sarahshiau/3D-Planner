import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  buildSimulationV2Payload,
  buildStoreTaskV2Payload,
  SimulationRequestOptions,
} from '../builders/store-task-v2.serializer';
import { environment } from 'src/environments/environment';
import { validateComputeRegionShapes } from '../utils/regional-division-shape.util';
import { prepareComputeMap, readTaskSlices } from '../utils/task-input-compatibility';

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
    payload: unknown,
    options?: SimulationRequestOptions
  ): Observable<HttpResponse<string>> {
    return this.post('simulation', buildSimulationV2Payload(payload, options));
  }

  postCalculation(payload: unknown, options: SimulationRequestOptions): Observable<HttpResponse<string>> {
    validateComputeRegionShapes(payload);
    const { action, ...body } = buildStoreTaskV2Payload(payload, {
      action: 'storeAsCopy', taskId: options.taskId, taskName: options.taskName,
    });
    return this.post('calculate', { ...body, map: prepareComputeMap(body.map), slice: readTaskSlices(body.slice, true) });
  }

  private post(endpoint: 'simulation' | 'calculate', body: Record<string, unknown>) {
    validateComputeRegionShapes(body);
    return this.http.post(`${environment.apiUrl}/api/${endpoint}`, JSON.stringify(body), {
      headers: this.buildHeaders(),
      observe: 'response',
      responseType: 'text',
    });
  }

  private buildHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
    });
  }
}
