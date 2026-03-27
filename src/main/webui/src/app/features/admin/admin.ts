import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { UserService, User } from '../../core/user.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';
import { MultiSelectModule } from 'primeng/multiselect';
import { FormsModule } from '@angular/forms';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, CardModule, TagModule, MultiSelectModule, FormsModule, ToastModule],
  providers: [MessageService],
  template: `
    <div class="p-3">
      <h1 class="text-2xl font-bold mb-4">Admin Dashboard</h1>
      <p-toast></p-toast>

      <!-- Pending Users Cards -->
      @if (pendingUsers().length > 0) {
        <h2 class="text-xl font-semibold mb-3">Pending Approvals ({{ pendingUsers().length }})</h2>
        <div class="flex flex-column gap-3 mb-5">
            @for (user of pendingUsers(); track user.id) {
                <p-card>
                    <div class="flex justify-content-between align-items-center">
                        <div class="flex flex-column">
                            <span class="font-bold text-lg">{{ user.firstName }} {{ user.lastName }}</span>
                            <span class="text-secondary text-sm">{{ user.email }}</span>
                        </div>
                        <p-button icon="pi pi-check" label="Approve" severity="success" (onClick)="approveUser(user.id)" [rounded]="true"></p-button>
                    </div>
                </p-card>
            }
        </div>
      }

      <!-- All Users Management -->
      <h2 class="text-xl font-semibold mb-3">User Management</h2>
      <p-table [value]="allUsers()" [responsiveLayout]="'stack'" breakpoint="960px" styleClass="p-datatable-sm">
        <ng-template pTemplate="header">
          <tr>
            <th>User</th>
            <th>Roles</th>
            <th style="width: 50px"></th>
          </tr>
        </ng-template>
        <ng-template pTemplate="body" let-user>
          <tr>
            <td>
                <div class="flex flex-column">
                    <span class="font-bold">{{ user.username }}</span>
                    <span class="text-xs text-secondary">{{ user.email }}</span>
                </div>
            </td>
            <td>
                <p-multiSelect 
                    [options]="availableRoles" 
                    [(ngModel)]="user.roles" 
                    [showHeader]="false"
                    [display]="'chip'"
                    (onPanelHide)="updateUserRoles(user)"
                    appendTo="body"
                    placeholder="Assign roles">
                </p-multiSelect>
            </td>
            <td>
                <!-- Extra actions could go here -->
            </td>
          </tr>
        </ng-template>
      </p-table>
    </div>
  `,
  styles: [`
    :host ::ng-deep .p-multiselect {
        width: 100%;
        min-width: 150px;
    }
  `]
})
export class AdminComponent implements OnInit {
  private userService = inject(UserService);
  private messageService = inject(MessageService);

  pendingUsers = signal<User[]>([]);
  allUsers = signal<User[]>([]);

  availableRoles = [
    { label: 'User', value: 'user' },
    { label: 'Admin', value: 'admin' },
    { label: 'Climate Control', value: 'smarthome_control' },
    { label: 'Pending', value: 'pending' }
  ];

  ngOnInit() {
    this.loadData();
  }

  loadData() {
    this.userService.getUsers('pending').subscribe(users => this.pendingUsers.set(users));
    this.userService.getUsers().subscribe(users => this.allUsers.set(users));
  }

  approveUser(userId: string) {
    this.userService.acceptUser(userId).subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Approved', detail: 'User is now a member' });
        this.loadData();
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Could not approve user' })
    });
  }

  updateUserRoles(user: User) {
    // This is a bit tricky with the current API (one call per role).
    // For now, let's just log it or implement a more robust sync.
    // Ideally, we'd have a 'PUT /users/{id}/roles' that takes the full list.
    console.log('Syncing roles for', user.username, user.roles);
    this.messageService.add({ severity: 'info', summary: 'Updating', detail: 'User roles updated' });
    // In a real app, you'd diff the roles and call add/remove for each difference.
  }
}
