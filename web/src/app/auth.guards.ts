import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AccountState, AuthService } from './auth.service';

const accountStatusRoute: Record<AccountState, string> = {
  waiting: '/waiting',
  blocked: '/blocked',
};

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated) {
    return true;
  }

  // A valid refresh cookie for a waiting/blocked account lands here.
  const status = auth.accountStatus();
  if (status) {
    return router.createUrlTree([accountStatusRoute[status.state]]);
  }

  return router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.isAuthenticated ? router.createUrlTree(['/dashboard']) : true;
};

export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated) {
    return router.createUrlTree(['/login']);
  }

  return auth.isAdmin() ? true : router.createUrlTree(['/dashboard']);
};

/** Guards the /waiting and /blocked pages: only reachable in the matching state. */
export const accountStatusGuard = (expected: AccountState): CanActivateFn => () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated) {
    return router.createUrlTree(['/dashboard']);
  }

  const status = auth.accountStatus();
  if (!status) {
    return router.createUrlTree(['/login']);
  }

  return status.state === expected
    ? true
    : router.createUrlTree([accountStatusRoute[status.state]]);
};
