import { Routes } from '@angular/router';
import { guestGuard, authGuard, adminGuard, accountStatusGuard } from './auth.guards';
import { Home } from './home/home';
import { Auth, AuthMode } from './auth/auth';
import { Dashboard } from './dashboard/dashboard/dashboard';
import { Demo } from './dashboard/demo/demo';
import { Profile } from './profile/profile';
import { AccountStatus } from './account-status/account-status';

export const routes: Routes = [
  {
    path: '',
    component: Home,
    pathMatch: 'full',
    canActivate: [guestGuard],
  },
  {
    path: 'login',
    component: Auth,
    data: { mode: AuthMode.Login },
    canActivate: [guestGuard],
  },
  {
    path: 'register',
    component: Auth,
    data: { mode: AuthMode.Register },
    canActivate: [guestGuard],
  },
  {
    path: 'demo',
    component: Demo,
  },
  {
    path: 'dashboard',
    component: Dashboard,
    canActivate: [authGuard],
  },
  {
    path: 'profile',
    component: Profile,
    canActivate: [authGuard],
  },
  {
    path: 'admin',
    loadComponent: () => import('./admin/admin').then((m) => m.Admin),
    canActivate: [adminGuard],
  },
  {
    path: 'waiting',
    component: AccountStatus,
    data: { state: 'waiting' },
    canActivate: [accountStatusGuard('waiting')],
  },
  {
    path: 'blocked',
    component: AccountStatus,
    data: { state: 'blocked' },
    canActivate: [accountStatusGuard('blocked')],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
