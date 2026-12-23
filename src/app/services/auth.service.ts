import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, defer, filter, map, of, tap, timeout } from 'rxjs';
import { normalizeLicense, persistAuthState, readAuthState } from '../utils/auth-storage.util';
import { environment } from 'src/environments/environment';

export type LicenseFlags = {
  enable_add_delete: number;
  enable_ris: number;
  enable_cellular: number;
  enable_wifi: number;
  enable_multi: number;
  enable_opt?: number;
  enable_weak_map?: number;
  enable_networkslice?: number;
  enable_ray_tracing?: number;
};

export type LoginRequest = {
  id: string;
  key: string;
};

export type LoginResponse = {
  sessionId: string;
  license?: Partial<LicenseFlags>;
};

export type AuthState = {
  userId: string;
  sessionId: string;
  license: LicenseFlags;
};

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly stateSubject = new BehaviorSubject<AuthState | null>(readAuthState(localStorage, (window as any).__sonSession));
  readonly state$ = this.stateSubject.asObservable();
  private sessionStatus: 'unverified' | 'active' | 'expired' = 'unverified';

  private authVersion = 0;
  constructor(private http: HttpClient) {
    const state = this.stateSubject.value;
    if (state) this.setState(state);
  }

  login(payload: LoginRequest): Observable<LoginResponse> {
    return defer(() => {
      if (this.getSessionInfo()) this.clearState();
      this.sessionStatus = 'unverified';
      const version = ++this.authVersion;
      return this.http.post<LoginResponse>(
        `${environment.apiUrl}/api/login`, JSON.stringify(payload), { headers: this.jsonHeaders() }
      ).pipe(
        filter(() => version === this.authVersion),
        tap(response => {
          if (typeof response?.sessionId !== 'string' || !response.sessionId.trim()) throw new Error('登入回應缺少 sessionId');
          this.sessionStatus = 'active';
          this.setState({ userId: payload.id, sessionId: response.sessionId.trim(), license: normalizeLicense(response.license) });
        })
      );
    });
  }

  logout(): Observable<unknown> {
    return defer(() => {
      const sessionId = this.getSessionInfo();
      this.clearState();
      return this.http.post(
        `${environment.apiUrl}/api/logout`, JSON.stringify({ sessionId }), { headers: this.jsonHeaders() }
      );
    });
  }

  get sessionExpired(): boolean {
    return this.sessionStatus === 'expired';
  }

  checkSession(): Observable<boolean> {
    const session = this.getSessionInfo();
    if (!session) return of(false);

    // There is no session endpoint. The task list checks both user and session.
    // Legacy sessions lack a user ID, so use a read that requires only the session.
    const user = this.getUserId();
    const path = user ? `taskList/${encodeURIComponent(user)}` : 'getPathLossModel';
    return this.http.get(`${environment.apiUrl}/api/${path}/${encodeURIComponent(session)}`).pipe(
      timeout(15000),
      map(() => session === this.getSessionInfo()),
      // Only a 401, handled by the interceptor, should end an existing session.
      catchError(() => of(false))
    );
  }

  confirmSession(session: string): void {
    if (session && this.getSessionInfo() === session) this.sessionStatus = 'active';
  }

  clearState(reason: 'logout' | 'expired' = 'logout'): void {
    this.authVersion++;
    this.sessionStatus = reason === 'expired' ? 'expired' : 'unverified';
    // Another tab may already have signed in with a different session.
    const saved = readAuthState(localStorage);
    if (!saved || saved.sessionId === this.getSessionInfo()) persistAuthState(localStorage, null);
    delete (window as any).__sonSession;
    this.stateSubject.next(null);
  }

  getSessionInfo(): string {
    return this.stateSubject.value?.sessionId ?? '';
  }

  getUserId(): string {
    return this.stateSubject.value?.userId ?? '';
  }

  getLicense(): LicenseFlags {
    return this.stateSubject.value?.license ?? normalizeLicense();
  }

  isAuthenticated(): boolean {
    return this.sessionStatus === 'active';
  }

  hasLicense(flag: keyof LicenseFlags): boolean {
    return Number(this.getLicense()[flag] ?? 0) === 1;
  }

  canAddDelete(): boolean {
    return this.hasLicense('enable_add_delete');
  }

  canUseRis(): boolean {
    return this.hasLicense('enable_ris');
  }

  canUseNetwork(type: '5G' | 'WiFi' | '5G+WiFi'): boolean {
    if (type === '5G') return this.hasLicense('enable_cellular');
    if (type === 'WiFi') return this.hasLicense('enable_wifi');
    return this.hasLicense('enable_multi');
  }

  canUseRayTracing(): boolean {
    return this.hasLicense('enable_ray_tracing');
  }

  private setState(state: AuthState): void {
    persistAuthState(localStorage, state);
    (window as any).__sonSession = state.sessionId;
    this.stateSubject.next(state);
  }

  private jsonHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'application/json',
    });
  }
}
