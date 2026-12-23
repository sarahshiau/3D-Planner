import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { finalize, switchMap } from 'rxjs';
import { AuthService } from 'src/app/services/auth.service';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent {
  userId = '';
  key = '';
  loading = false;
  errorMessage = '';

  constructor(
    public auth: AuthService,
    private router: Router
  ) {}

  onSubmit(): void {
    if (this.loading) return;
    const id = this.userId.trim();
    const key = this.key.trim();

    if (!id || !key) {
      this.errorMessage = '請輸入帳號與密碼';
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    this.auth.login({ id, key }).pipe(
      switchMap(() => this.router.navigate(['/project/new'], { replaceUrl: true })),
      finalize(() => {
        this.loading = false;
      })
    ).subscribe({
      error: (err) => {
        console.error('[Login] failed', err);
        this.errorMessage = err?.status === 401
          ? '帳號或密碼錯誤'
          : '登入失敗，請稍後再試';
      },
    });
  }
}
