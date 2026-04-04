import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { UserService, User, AppRole } from '../../core/user.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MultiSelectModule } from 'primeng/multiselect';
import { FormsModule } from '@angular/forms';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { TagModule } from 'primeng/tag';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, CardModule, MultiSelectModule, FormsModule, ToastModule, TagModule],
  providers: [MessageService],
  templateUrl: './admin.html',
  styleUrl: './admin.css'
})
export class AdminComponent implements OnInit {
  private userService = inject(UserService);
  private messageService = inject(MessageService);
  private pristineRoles = new Map<string, string[]>();

  pendingUsers = signal<User[]>([]);
  allUsers = signal<User[]>([]);

  // 1. Start as an empty array instead of hardcoded
  availableRoles: AppRole[] = [];

  ngOnInit() {
    // 2. Load the roles from the file FIRST
    this.userService.getAvailableRoles().subscribe(roles => {
      this.availableRoles = roles;
      this.loadData(); // 3. THEN load the users once we know what roles to look for
    });
  }

  loadData() {
    const managedRoles = this.availableRoles.map(r => r.value);

    this.userService.getUsers('pending').subscribe(users => {
      users.forEach(u => u.roles = u.roles.filter(r => managedRoles.includes(r)));
      this.pendingUsers.set(users);
    });

    this.userService.getUsers().subscribe(users => {
      users.forEach(u => {
        u.roles = u.roles.filter(r => managedRoles.includes(r));
        this.pristineRoles.set(u.id, [...u.roles]);
      });
      this.allUsers.set(users);
    });
  }

  approveUser(userId: string) {
    this.userService.acceptUser(userId).subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Approved', detail: 'User has been approved.' });
        this.loadData(); // Reload both lists so they move from Pending -> All Users
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Could not approve user.' })
    });
  }

  updateUserRoles(user: User) {
    // 1. Get the old roles (from our memory bank) and the new roles (from the dropdown)
    const previousRoles = this.pristineRoles.get(user.id) || [];
    let currentRoles = [...user.roles];

    // Auto-remove 'pending' if any other role is assigned
    const hasNonPendingRole = currentRoles.some(r => r !== 'pending');
    if (hasNonPendingRole && currentRoles.includes('pending')) {
        currentRoles = currentRoles.filter(r => r !== 'pending');
        user.roles = currentRoles; // Update UI
    }

    // 2. Figure out exactly which boxes were checked or unchecked
    const rolesToAdd = currentRoles.filter(r => !previousRoles.includes(r));
    const rolesToRemove = previousRoles.filter(r => !currentRoles.includes(r));

    // 3. Fire off the API POST requests for any new checkmarks
    rolesToAdd.forEach(role => {
      this.userService.assignRole(user.id, role).subscribe({
        error: () => this.messageService.add({severity: 'error', summary: 'Error', detail: `Failed to add ${role}`})
      });
    });

    // 4. Fire off the API DELETE requests for any removed checkmarks
    rolesToRemove.forEach(role => {
      this.userService.removeRole(user.id, role).subscribe({
        error: () => this.messageService.add({severity: 'error', summary: 'Error', detail: `Failed to remove ${role}`})
      });
    });

    // 5. Update our memory bank so the next click compares correctly
    this.pristineRoles.set(user.id, [...currentRoles]);
    this.messageService.add({ severity: 'success', summary: 'Saved', detail: `Roles updated for ${user.username}` });

    // 6. If you added or removed "pending", refresh the lists to move the user between tables!
    if (rolesToAdd.includes('pending') || rolesToRemove.includes('pending')) {
      setTimeout(() => this.loadData(), 300); // Tiny delay to let Keycloak save before fetching
    }
  }
}
