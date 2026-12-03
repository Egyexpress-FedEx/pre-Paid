import { isPlatformBrowser } from '@angular/common';
import { inject, PLATFORM_ID } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { complaintReturnPath } from '../routing/complaint-paths';
import { AuthService } from './auth.service';

export const customerGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);

  if (!isPlatformBrowser(platformId)) return true;
  if (authService.hasRole('customer')) return true;
  if (authService.hasRole('visitor')) return router.parseUrl('/visitor');

  const returnUrl = complaintReturnPath(state.url);
  return router.createUrlTree(['/login'], { queryParams: returnUrl ? { returnUrl } : undefined });
};
