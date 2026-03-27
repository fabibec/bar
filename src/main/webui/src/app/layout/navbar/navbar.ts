import { Component, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MenubarModule } from 'primeng/menubar';
import { AvatarModule } from 'primeng/avatar';
import { RouterModule } from '@angular/router';
import { ThemeService } from '../../core/theme.service';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-navbar',
  imports: [MenubarModule, ButtonModule, AvatarModule, CommonModule, RouterModule],
  templateUrl: './navbar.html',
  styleUrl: './navbar.css',
})
export class NavbarComponent {
  // Inject our new service
  themeService = inject(ThemeService);
  authService = inject(AuthService);

  // Define your modular routing menu
  items = computed(() => {
    // Check for "fully approved" roles first
    const isAdmin = this.authService.hasRole('admin');
    const isUser = this.authService.hasRole('user');
    const isPending = this.authService.hasRole('pending');

    const menuItems: MenuItem[] = [
      { label: 'Home', icon: 'pi pi-home', routerLink: '/dashboard' },
      { label: 'Strichliste', icon: 'pi pi-list', routerLink: '/strichliste' }
    ];

    if (isAdmin) {
      menuItems.push({ label: 'Admin', icon: 'pi pi-users', routerLink: '/admin' });
    }

    if (isPending && !isAdmin && !isUser) {
      menuItems.push({ label: 'Pending', icon: 'pi pi-clock', routerLink: '/pending' });
    }

    return menuItems;
  });
}
