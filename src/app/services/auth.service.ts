import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { environment } from 'src/environments/environment';

export type LicenseFlags = {
  enable_add_delete: number;
  enable_ris: number;
  enable_5G: number;
  enable_WiFi: number;
  enable_5GandWiFi: number;
  enable_opt?: number;
  enable_weak_map?: number;
  enable_networkslice?: number;
};

export type LoginRequest = {
  id: string;
  key: string;
};

export type LoginResponse = {
  session: string;
  license?: Partial<LicenseFlags>;
};

export type AuthState = {
  userId: string;
  session: string;
  license: LicenseFlags;
};

const EMPTY_LICENSE: LicenseFlags = {
  enable_add_delete: 0,
  enable_ris: 0,
  enable_5G: 0,
  enable_WiFi: 0,
  enable_5GandWiFi: 0,
};

const STORAGE_KEY = 'son_auth_state';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly stateSubject = new BehaviorSubject<AuthState | null>(this.readStoredState());
  readonly state$ = this.stateSubject.asObservable();

  constructor(private http: HttpClient) {}

  login(payload: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${environment.apiUrl}/son/login`,
      JSON.stringify(payload),
      { headers: this.textPlainJsonHeaders() }
    ).pipe(
      tap((response) => {
        const state: AuthState = {
          userId: payload.id,
          session: String(response?.session ?? ''),
          license: this.normalizeLicense(response?.license),
        };
        this.setState(state);
      })
    );
  }

  logout(): Observable<unknown> {
    const session = this.getSessionInfo();
    return this.http.post(
      `${environment.apiUrl}/son/logout`,
      JSON.stringify({ session }),
      { headers: this.textPlainJsonHeaders() }
    ).pipe(
      tap(() => this.clearState())
    );
  }

  clearState(): void {
    this.stateSubject.next(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('son_session');
    localStorage.removeItem('sessionId');
    localStorage.removeItem('session');
    localStorage.removeItem('__sonSession');
    delete (window as any).__sonSession;
  }

  getSessionInfo(): string {
    return this.stateSubject.value?.session ?? '';
  }

  getUserId(): string {
    return this.stateSubject.value?.userId ?? '';
  }

  getLicense(): LicenseFlags {
    return this.stateSubject.value?.license ?? { ...EMPTY_LICENSE };
  }

  isAuthenticated(): boolean {
    return !!this.getSessionInfo();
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
    if (type === '5G') return this.hasLicense('enable_5G');
    if (type === 'WiFi') return this.hasLicense('enable_WiFi');
    return this.hasLicense('enable_5GandWiFi');
  }

  private setState(state: AuthState): void {
    this.stateSubject.next(state);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem('son_session', state.session);
    localStorage.setItem('sessionId', state.session);
    (window as any).__sonSession = state.session;
  }

  private readStoredState(): AuthState | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.session) return null;
      return {
        userId: String(parsed.userId ?? ''),
        session: String(parsed.session ?? ''),
        license: this.normalizeLicense(parsed.license),
      };
    } catch {
      return null;
    }
  }

  private normalizeLicense(input?: Partial<LicenseFlags>): LicenseFlags {
    return {
      ...EMPTY_LICENSE,
      ...Object.fromEntries(
        Object.entries(input ?? {}).map(([key, value]) => [key, Number(value) === 1 ? 1 : 0])
      ),
    };
  }

  private textPlainJsonHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Content-Type': 'text/plain;charset=UTF-8',
    });
  }
}
