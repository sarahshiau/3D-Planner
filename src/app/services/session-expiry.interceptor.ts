import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from './auth.service';

export const sessionExpiryInterceptor: HttpInterceptorFn = (request, next) => {
  const prefix = `${environment.apiUrl}/api/`;
  if (!request.url.startsWith(prefix)) return next(request);

  const path = request.url.slice(prefix.length).split('?')[0];
  if (['login', 'logout', 'interpreter'].includes(path)) return next(request);
  const auth = inject(AuthService);
  const session = auth.getSessionInfo();
  if (!session) return next(request);

  // Planner APIs carry the session in the final path segment or in a task POST.
  // A stored result may explicitly refer to an older session.
  if (path.includes('/') && !path.endsWith('/' + encodeURIComponent(session)) && !path.endsWith('/' + session)) {
    return next(request);
  }

  const router = inject(Router);
  return next(request).pipe(
    tap({
      next: event => {
        if (event instanceof HttpResponse) auth.confirmSession(session);
      },
      error: (error: HttpErrorResponse) => {
        // A late response from an earlier login must not sign out the new user.
        if (error.status !== 401 || session !== auth.getSessionInfo()) return;
        auth.clearState('expired');
        void router.navigate(['/login'], { replaceUrl: true });
      },
    })
  );
};
