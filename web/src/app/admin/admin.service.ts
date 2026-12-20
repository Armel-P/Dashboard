import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { API_BASE } from '../config/api';
import { MessageResponse } from '../auth.service';

export type UserStatus = 'waiting' | 'active' | 'blocked';

export interface AdminUser {
  id: string;
  admin_level: boolean;
  status: UserStatus;
  mail: string;
  name: string;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

  count(status?: UserStatus): Observable<number> {
    const params = status ? new HttpParams().set('status', status) : undefined;

    return this.http
      .get<{ value: number }>(`${API_BASE}/admin/users/count`, { params })
      .pipe(map((response) => response.value));
  }

  /** `begin` is inclusive, `end` exclusive (the backend takes an offset range). */
  list(begin: number, end: number, status?: UserStatus): Observable<AdminUser[]> {
    return this.http.post<AdminUser[]>(`${API_BASE}/admin/users/list`, {
      begin,
      end,
      status: status ?? null,
    });
  }

  search(search: string, limit: number): Observable<AdminUser[]> {
    return this.http.post<AdminUser[]>(`${API_BASE}/admin/users/search`, {
      search,
      limit,
    });
  }

  setStatus(id: string, status: Exclude<UserStatus, 'waiting'>): Observable<MessageResponse> {
    return this.http.patch<MessageResponse>(
      `${API_BASE}/admin/modify_status/${id}/${status}`,
      {},
    );
  }
}
