import { Component, inject, computed, OnInit, signal } from '@angular/core';
import { CommonModule, NgOptimizedImage } from '@angular/common';
import { MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { PopoverModule } from 'primeng/popover';
import { AvatarModule } from 'primeng/avatar';
import { RouterModule } from '@angular/router';
import { ThemeService } from '../../core/theme.service';
import { AuthService } from '../../core/auth.service';
import { TagModule } from 'primeng/tag';
import { UserService, AppRole } from '../../core/user.service';

@Component({
  selector: 'app-navbar',
  imports: [ButtonModule, AvatarModule, PopoverModule, CommonModule, RouterModule, NgOptimizedImage, TagModule],
  templateUrl: './navbar.html',
  styleUrl: './navbar.css',
})
export class NavbarComponent implements OnInit {
  themeService = inject(ThemeService);
  authService = inject(AuthService);
  userService = inject(UserService);

  availableRoles = signal<AppRole[]>([]);

  ngOnInit() {
    this.userService.getAvailableRoles().subscribe(roles => {
      this.availableRoles.set(roles);
    });
  }

  // Helper to filter and map user roles based on roles.json
  getUserDisplayRoles() {
    let roles = this.authService.roles();
    
    // Hide 'pending' from the UI if the user has any other roles assigned
    const hasNonPendingRole = roles.some(r => r !== 'pending' && r !== 'default-roles-bar'); // ignoring default roles if any
    if (hasNonPendingRole && roles.includes('pending')) {
      roles = roles.filter(r => r !== 'pending');
    }

    const available = this.availableRoles();
    return available.filter(r => roles.includes(r.value));
  }

  items = computed(() => {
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
