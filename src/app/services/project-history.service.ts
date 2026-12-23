import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { EMPTY, catchError, map, of, timeout } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class ProjectHistoryService {
  constructor(private http: HttpClient, private auth: AuthService) {}

  load() {
    const user = this.auth.getUserId();
    const session = this.auth.getSessionInfo();
    if (!user || !session) return of([]);

    const url = `${environment.apiUrl}/api/history/${encodeURIComponent(user)}/${encodeURIComponent(session)}`;
    return this.http.get<{ history: unknown[] }>(url).pipe(
      timeout(15000),
      map(response => Array.isArray(response?.history) ? response.history : []),
      // On 401 the interceptor navigates to login. Never activate an empty project page.
      catchError(error => error.status === 401 ? EMPTY : of(null))
    );
  }
}
