import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, fromEvent, takeUntil, timeout } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from './auth.service';
import { unwrapApiListResponse } from '../builders/ris-serializer.builder';
import { firstResourceId } from '../utils/resource-catalog.util';

@Injectable({ providedIn: 'root' })
export class ResourceCatalogService {
  constructor(private http: HttpClient, private auth: AuthService) {}

  private async list(path: string, signal?: AbortSignal): Promise<unknown[]> {
    signal?.throwIfAborted();
    const session = this.auth.getSessionInfo();
    if (!session) return [];
    const request = this.http.get<unknown>(`${environment.apiUrl}/api/${path}/${session}`).pipe(timeout(15000));
    const response = await firstValueFrom(signal ? request.pipe(takeUntil(fromEvent(signal, 'abort'))) : request);
    signal?.throwIfAborted();
    // A response belonging to a signed-out/replaced account cannot become a new default.
    if (session !== this.auth.getSessionInfo()) throw new Error('登入狀態已變更，請重新操作');
    return unwrapApiListResponse(response);
  }

  async defaultRis(signal?: AbortSignal): Promise<{ risID: number | null; profileID: number | null }> {
    const risID = firstResourceId(await this.list('getRis', signal), 'risID', 'risId');
    return { risID, profileID: risID === null ? null : await this.firstProfile(risID, signal) };
  }

  async firstProfile(risID: number, signal?: AbortSignal): Promise<number | null> {
    return firstResourceId(await this.list(`getRisProfiles/${risID}`, signal), 'profileID', 'profileId');
  }
}
