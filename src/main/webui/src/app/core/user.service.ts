import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface User {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
}

@Injectable({ providedIn: 'root' })
export class UserService {
  private http = inject(HttpClient);
  private apiUrl = '/api/users';

  getUsers(role?: string): Observable<User[]> {
    const url = role ? `${this.apiUrl}?role=${role}` : this.apiUrl;
    return this.http.get<User[]>(url);
  }

  assignRole(userId: string, roleName: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${userId}/roles`, roleName);
  }

  removeRole(userId: string, roleName: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${userId}/roles/${roleName}`);
  }

  acceptUser(userId: string): Observable<void> {
    // 1. Assign 'user' role
    // 2. Remove 'pending' role
    // For simplicity, we can do these sequentially or have a special endpoint.
    // Let's do them here.
    return new Observable<void>(subscriber => {
      this.assignRole(userId, 'user').subscribe({
        next: () => {
          this.removeRole(userId, 'pending').subscribe({
            next: () => {
              subscriber.next();
              subscriber.complete();
            },
            error: err => subscriber.error(err)
          });
        },
        error: err => subscriber.error(err)
      });
    });
  }
}
