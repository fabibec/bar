import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AppRole,
  ApproveUserRequest,
  DirectoryUserDto,
  UpdateRolesRequest,
  UpdateUserRequest,
  UserDto,
} from './api.models';

@Injectable({
  providedIn: 'root',
})
export class UserService {
  private readonly http = inject(HttpClient);

  listDirectory(): Observable<DirectoryUserDto[]> {
    return this.http.get<DirectoryUserDto[]>('/api/users/directory');
  }

  listUsers(role?: AppRole): Observable<UserDto[]> {
    const params = role ? new HttpParams().set('role', role) : undefined;
    return this.http.get<UserDto[]>('/api/users', { params });
  }

  approveUser(userId: number, extraRoles: AppRole[] = []): Observable<UserDto> {
    const body: ApproveUserRequest = extraRoles.length > 0 ? { roles: extraRoles } : {};
    return this.http.post<UserDto>(`/api/users/${userId}/approve`, body);
  }

  updateRoles(userId: number, roles: AppRole[]): Observable<UserDto> {
    const body: UpdateRolesRequest = { roles };
    return this.http.put<UserDto>(`/api/users/${userId}/roles`, body);
  }

  updateUser(userId: number, patch: UpdateUserRequest): Observable<UserDto> {
    return this.http.patch<UserDto>(`/api/users/${userId}`, patch);
  }
}
