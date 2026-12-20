import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Admin } from './admin';
import { AdminUser } from './admin.service';

function makeUsers(n: number, status: AdminUser['status'] = 'active'): AdminUser[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `id-${i}`,
    admin_level: false,
    status,
    mail: `user${i}@example.com`,
    name: `User ${i}`,
    created_at: '2026-01-01T00:00:00Z',
  }));
}

describe('Admin panel', () => {
  let http: HttpTestingController;

  function setup() {
    TestBed.configureTestingModule({
      imports: [Admin],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Admin);
    return { fixture, cmp: fixture.componentInstance as any };
  }

  /** Answers the initial tab counts and the first page. */
  function flushInitial(total: number, pageUsers: AdminUser[]) {
    http.match((r) => r.url === '/api/admin/users/count' && r.params.has('status')).forEach((r) => r.flush({ value: 1 }));

    const counts = http.match((r) => r.url === '/api/admin/users/count' && !r.params.has('status'));
    expect(counts.length).toBe(2); // tab count + page total
    counts.forEach((r) => r.flush({ value: total }));

    http.expectOne('/api/admin/users/list').flush(pageUsers);
  }

  afterEach(() => http.verify());

  it('loads the first page with begin/end offsets', () => {
    const { cmp } = setup();

    const list = http.expectOne('/api/admin/users/list');
    expect(list.request.body).toEqual({ begin: 0, end: 10, status: null });
    list.flush(makeUsers(10));
    http.match((r) => r.url === '/api/admin/users/count').forEach((r) => r.flush({ value: 42 }));

    expect(cmp.users().length).toBe(10);
    expect(cmp.total()).toBe(42);
    expect(cmp.totalPages()).toBe(5);
    expect(cmp.rangeStart()).toBe(1);
    expect(cmp.rangeEnd()).toBe(10);
  });

  it('requests the next page and the waiting filter', () => {
    const { cmp } = setup();
    flushInitial(42, makeUsers(10));

    cmp.goTo(2);
    let list = http.expectOne('/api/admin/users/list');
    expect(list.request.body).toEqual({ begin: 10, end: 20, status: null });
    list.flush(makeUsers(10));
    http.expectOne((r) => r.url === '/api/admin/users/count' && !r.params.has('status')).flush({ value: 42 });

    cmp.setFilter('waiting');
    list = http.expectOne('/api/admin/users/list');
    expect(list.request.body).toEqual({ begin: 0, end: 10, status: 'waiting' });
    expect(cmp.page()).toBe(1);
    list.flush(makeUsers(3, 'waiting'));
    http.expectOne((r) => r.url === '/api/admin/users/count' && r.params.get('status') === 'waiting').flush({ value: 3 });

    expect(cmp.total()).toBe(3);
  });

  it('builds a compact page list with ellipses', () => {
    const { cmp } = setup();
    flushInitial(300, makeUsers(10)); // 30 pages

    cmp.page.set(15);
    expect(cmp.pageNumbers()).toEqual([1, '…', 14, 15, 16, '…', 30]);
    cmp.page.set(1);
    expect(cmp.pageNumbers()).toEqual([1, 2, '…', 30]);
  });

  it('approves a waiting user then reloads', () => {
    const { cmp } = setup();
    flushInitial(1, makeUsers(1, 'waiting'));

    cmp.approve(cmp.users()[0]);
    const patch = http.expectOne('/api/admin/modify_status/id-0/active');
    expect(patch.request.method).toBe('PATCH');
    patch.flush({ message: 'ok' });

    expect(cmp.notice()).toContain('approved');
    // counts + list + page total are refetched
    http.match((r) => r.url === '/api/admin/users/count').forEach((r) => r.flush({ value: 0 }));
    http.expectOne('/api/admin/users/list').flush([]);
  });

  it('surfaces a backend error', () => {
    const { cmp } = setup();
    http.match((r) => r.url === '/api/admin/users/count').forEach((r) => r.flush({ value: 0 }));
    http.expectOne('/api/admin/users/list').flush(
      { message: 'You are not an admin' },
      { status: 403, statusText: 'Forbidden' },
    );

    expect(cmp.error()).toBe('You are not an admin');
    expect(cmp.loading()).toBe(false);
  });
});
