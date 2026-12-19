import type { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/auth.guard';
import { AccountComponent } from './features/account/account';
import { AdminComponent } from './features/admin/admin';
import { BillingComponent } from './features/billing/billing';
import { DashboardComponent } from './features/dashboard/dashboard';
import { DrinksComponent } from './features/drinks/drinks';
import { HistoryComponent } from './features/history/history';
import { KioskComponent } from './features/kiosk/kiosk';
import { AuthCallbackComponent } from './features/login/auth-callback';
import { LoginComponent } from './features/login/login';
import { PendingComponent } from './features/pending/pending';

export const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'login', component: LoginComponent, canActivate: [guestGuard] },
  { path: 'auth/callback', component: AuthCallbackComponent },
  { path: 'pending', component: PendingComponent, canActivate: [authGuard] },
  {
    path: 'dashboard',
    component: DashboardComponent,
    canActivate: [authGuard, roleGuard('member', 'smarthome', 'treasurer', 'admin')],
  },
  {
    path: 'history',
    component: HistoryComponent,
    canActivate: [authGuard, roleGuard('member', 'smarthome', 'treasurer', 'admin')],
  },
  {
    path: 'drinks',
    component: DrinksComponent,
    canActivate: [authGuard, roleGuard('member', 'treasurer', 'admin')],
  },
  {
    path: 'kiosk',
    component: KioskComponent,
    canActivate: [authGuard, roleGuard('member', 'kiosk', 'admin')],
  },
  {
    path: 'account',
    component: AccountComponent,
    canActivate: [authGuard, roleGuard('member', 'treasurer', 'admin')],
  },
  {
    path: 'billing',
    component: BillingComponent,
    canActivate: [authGuard, roleGuard('treasurer', 'admin')],
  },
  {
    path: 'admin',
    component: AdminComponent,
    canActivate: [authGuard, roleGuard('admin')],
  },
  { path: '**', redirectTo: 'dashboard' },
];
