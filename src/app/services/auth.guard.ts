import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.getSessionInfo()) return router.createUrlTree(['/login']);
  if (auth.isAuthenticated()) return true;

  // The project list already waits for its own authenticated history request.
  if (auth.getUserId() && route.routeConfig?.path === 'project/new') return true;

  return auth.checkSession().pipe(
    // A 401 already triggered a redirect in the interceptor.
    map(valid => valid || (auth.sessionExpired ? false : router.createUrlTree(['/login'])))
  );
};
