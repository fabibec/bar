import { Routes } from '@angular/router';
import { PendingComponent } from './features/pending/pending';
import { AdminComponent } from './features/admin/admin';
import { authGuard, roleGuard } from './core/auth.guard';
import { DashboardComponent } from './features/dashboard/dashboard';
import { StrichlisteComponent } from './features/strichliste/strichliste';

export const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', component: DashboardComponent, canActivate: [authGuard] },
  { path: 'strichliste', component: StrichlisteComponent, canActivate: [authGuard] },
  { path: 'pending', component: PendingComponent, canActivate: [authGuard] },
  { path: 'admin', component: AdminComponent, canActivate: [authGuard, roleGuard('admin')] },
];
