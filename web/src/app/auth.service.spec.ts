import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';

describe('AuthService account status', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('flags a login by a user who is still waiting', () => {
    auth.login({ mail: 'a@b.c', password: 'x' }).subscribe({ error: () => {} });
    http.expectOne('/api/auth/login').flush(
      { message: 'User not accepted yet' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.accountStatus()).toEqual({ state: 'waiting', mail: 'a@b.c' });
    expect(auth.isAuthenticated).toBe(false);
  });

  it('flags a blocked user', () => {
    auth.login({ mail: 'a@b.c', password: 'x' }).subscribe({ error: () => {} });
    http.expectOne('/api/auth/login').flush(
      { message: 'User is blocked' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.accountStatus()?.state).toBe('blocked');
  });

  it('does not flag a wrong password', () => {
    auth.login({ mail: 'a@b.c', password: 'x' }).subscribe({ error: () => {} });
    http.expectOne('/api/auth/login').flush(
      { message: 'Wrong password' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.accountStatus()).toBeNull();
  });

  it('detects a waiting account from the refresh cookie on startup', () => {
    auth.initialize().subscribe();
    http.expectOne('/api/auth/get_jwt').flush(
      { message: 'User not accepted yet' },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(auth.accountStatus()).toEqual({ state: 'waiting', mail: null });
    expect(auth.initialized()).toBe(true);
  });

  it('checkAccount approves once the user is active and exposes admin level', () => {
    let result: string | undefined;
    auth.checkAccount().subscribe((r) => (result = r));
    http.expectOne('/api/auth/get_jwt').flush({
      access_token: 't',
      user: { id: '1', mail: 'a@b.c', name: 'A', admin_level: true, status: 'active' },
    });

    expect(result).toBe('approved');
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.isAdmin()).toBe(true);
    expect(auth.accountStatus()).toBeNull();
  });

  it('checkAccount reports unknown when there is no refresh cookie', () => {
    let result: string | undefined;
    auth.checkAccount().subscribe((r) => (result = r));
    http.expectOne('/api/auth/get_jwt').flush(
      { message: 'Missing refresh token' },
      { status: 404, statusText: 'Not Found' },
    );

    expect(result).toBe('unknown');
  });
});
