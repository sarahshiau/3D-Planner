import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from 'src/environments/environment';

@Injectable({ providedIn: 'root' })
export class LogoutApiService {
  constructor(private http: HttpClient, private auth: AuthService) {}

  /**
   * Stub logout:
   * - 先用假的 endpoint（之後再換成真正後端）
   * - 不處理 token、不清狀態，只「嘗試呼叫」並 log
   */
  logout(): Observable<any> {
    const url = `${environment.apiUrl}/son/logout`;
    const headers = new HttpHeaders({
      'Content-Type': 'text/plain;charset=UTF-8'
    });

    return this.http.post(url, JSON.stringify({ session: this.auth.getSessionInfo() }), { headers });
  }
}
