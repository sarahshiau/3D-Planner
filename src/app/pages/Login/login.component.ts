import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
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
    private auth: AuthService,
    private router: Router
  ) {}

  onSubmit(): void {
    const id = this.userId.trim();
    const key = this.key.trim();

    if (!id || !key) {
      this.errorMessage = '請輸入帳號與密碼';
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    this.auth.login({ id, key }).pipe(
      finalize(() => {
        this.loading = false;
      })
    ).subscribe({
      next: () => this.router.navigate(['/project/new']),
      error: (err) => {
        console.error('[Login] failed', err);
        this.errorMessage = err?.status === 401
          ? '帳號或密碼錯誤'
          : '登入失敗，請稍後再試';
      },
    });
  }
}
