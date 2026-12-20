import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { API_BASE } from './config/api';
import { Observable, of, catchError, map, tap } from 'rxjs';

export interface UserInfo {
  id: string;
  mail: string;
  name: string;
  admin_level: boolean;
  status: string;
}

export interface AuthResponse {
  access_token: string;
  user: UserInfo;
}

export interface MessageResponse {
  message: string;
}

export interface LoginRequest {
  mail: string;
  password: string;
}

export interface RegisterRequest {
  mail: string;
  name: string;
  password: string;
}

/** Why an existing account can't get in. */
export type AccountState = 'waiting' | 'blocked';

export interface AccountStatus {
  state: AccountState;
  /** Known after a login attempt; unknown when detected from the refresh cookie. */
  mail: string | null;
}

export type AccountCheck = 'approved' | AccountState | 'unknown';

// The backend answers 401 with these messages (see api/auth.rs).
const WAITING_MESSAGE = 'User not accepted yet';
const BLOCKED_MESSAGE = 'User is blocked';

function accountStateFromError(error: unknown): AccountState | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
    return null;
  }

  switch (error.error?.message) {
    case WAITING_MESSAGE:
      return 'waiting';
    case BLOCKED_MESSAGE:
      return 'blocked';
    default:
      return null;
  }
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);

  private readonly _token = signal<string | null>(null);
  private readonly _user = signal<UserInfo | null>(null);
  private readonly _initialized = signal(false);
  private readonly _accountStatus = signal<AccountStatus | null>(null);

  readonly token = this._token.asReadonly();
  readonly user = this._user.asReadonly();
  readonly initialized = this._initialized.asReadonly();
  readonly accountStatus = this._accountStatus.asReadonly();
  readonly isAdmin = computed(() => this._user()?.admin_level === true);

  get isAuthenticated(): boolean {
    return this._token() !== null;
  }

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(
        `${API_BASE}/auth/login`,
        request,
        { withCredentials: true },
      )
      .pipe(
        tap({
          next: ({ access_token, user }) => {
            this._token.set(access_token);
            this._user.set(user);
            this._accountStatus.set(null);
          },
          error: (error) => {
            const state = accountStateFromError(error);
            this._accountStatus.set(state ? { state, mail: request.mail } : null);
          },
        }),
      );
  }

  register(request: RegisterRequest): Observable<MessageResponse> {
    return this.http.post<MessageResponse>(`${API_BASE}/auth/register`, request);
  }

  verify(token: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(
        `${API_BASE}/auth/verify`,
        { token },
        { withCredentials: true },
      )
      .pipe(
        tap(({ access_token, user }) => {
          this._token.set(access_token);
          this._user.set(user);
        }),
      );
  }

  disconnect(): Observable<MessageResponse> {
    return this.http
      .post<MessageResponse>(
      `${API_BASE}/auth/disconnect`,
      {},
    )
    .pipe(
        tap(({}) => {
          this._token.set(null);
          this._user.set(null);
        }),
    );
  }

  deleteAccount(): Observable<MessageResponse> {
    return this.http
      .post<MessageResponse>(
      `${API_BASE}/user/delete`,
      {},
    )
    .pipe(
        tap(({}) => {
          this._token.set(null);
          this._user.set(null);
        }),
    );
  }

  initialize(): Observable<AuthResponse | null> {
    return this.requestSession()
      .pipe(
        catchError((error) => {
          this._token.set(null);
          this._user.set(null);

          const state = accountStateFromError(error);
          this._accountStatus.set(state ? { state, mail: null } : null);

          return of(null);
        }),
        tap(() => {
          this._initialized.set(true);
        }),
      );
  }

  /**
   * Re-checks the account from the refresh cookie, used by the "waiting"
   * page. Without a cookie (e.g. the user came from the login form) the
   * answer is 'unknown' and the user has to log in again.
   */
  checkAccount(): Observable<AccountCheck> {
    return this.requestSession().pipe(
      map((): AccountCheck => 'approved'),
      catchError((error) => {
        const state = accountStateFromError(error);

        if (state) {
          this._accountStatus.update((current) => ({
            state,
            mail: current?.mail ?? null,
          }));
          return of<AccountCheck>(state);
        }

        return of<AccountCheck>('unknown');
      }),
    );
  }

  private requestSession(): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(
        `${API_BASE}/auth/get_jwt`,
        {},
        { withCredentials: true },
      )
      .pipe(
        tap(({ access_token, user }) => {
          this._token.set(access_token);
          this._user.set(user);
          this._accountStatus.set(null);
        }),
      );
  }

  logout(): void {
    this._token.set(null);
    this._user.set(null);
  }
}
