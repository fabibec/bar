import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, switchMap } from 'rxjs'; // <-- Import switchMap

export interface User {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
}

export interface AppRole {
  label: string;
  value: string;
}

@Injectable({ providedIn: 'root' })
export class UserService {
  private http = inject(HttpClient);
  private apiUrl = '/api/users';

  // 1. Fetch the dynamic roles file!
  getAvailableRoles(): Observable<AppRole[]> {
    return this.http.get<AppRole[]>('/roles.json');
  }

  getUsers(role?: string): Observable<User[]> {
    const url = role ? `${this.apiUrl}?role=${role}` : this.apiUrl;
    return this.http.get<User[]>(url);
  }

  assignRole(userId: string, roleName: string): Observable<void> {
    // Look how much cleaner this is! No JSON body required.
    return this.http.post<void>(`${this.apiUrl}/${userId}/roles/${roleName}`, null);
  }

  removeRole(userId: string, roleName: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${userId}/roles/${roleName}`);
  }

  acceptUser(userId: string): Observable<void> {
    // 3. The professional "Angular Way" to chain HTTP requests
    return this.assignRole(userId, 'base').pipe(
      switchMap(() => this.removeRole(userId, 'pending'))
    );
  }
}
