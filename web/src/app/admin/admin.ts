import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  Subject, catchError, debounceTime, distinctUntilChanged, forkJoin,
  map, of, switchMap, tap,
} from 'rxjs';

import { AuthService } from '../auth.service';
import { AdminService, AdminUser, UserStatus } from './admin.service';

export type StatusFilter = 'all' | UserStatus;

interface PageResult {
  users: AdminUser[];
  total: number;
}

const SEARCH_LIMIT = 50;

@Component({
  selector: 'app-admin',
  templateUrl: './admin.html',
  styleUrl: './admin.css',
})
export class Admin {
  private readonly admin = inject(AdminService);
  protected readonly auth = inject(AuthService);

  protected readonly filters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'waiting', label: 'Waiting' },
    { value: 'active', label: 'Active' },
    { value: 'blocked', label: 'Blocked' },
  ];
  protected readonly pageSizes = [10, 25, 50];
  protected readonly searchLimit = SEARCH_LIMIT;

  protected readonly filter = signal<StatusFilter>('all');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly searchTerm = signal('');

  protected readonly users = signal<AdminUser[]>([]);
  protected readonly total = signal(0);
  protected readonly counts = signal<Record<StatusFilter, number | null>>({
    all: null, waiting: null, active: null, blocked: null,
  });

  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly busyIds = signal<ReadonlySet<string>>(new Set());

  protected readonly searching = computed(() => this.searchTerm().trim().length > 0);
  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.pageSize())),
  );
  protected readonly rangeStart = computed(() =>
    this.total() === 0 ? 0 : (this.page() - 1) * this.pageSize() + 1,
  );
  protected readonly rangeEnd = computed(() =>
    Math.min(this.page() * this.pageSize(), this.total()),
  );

  /** Page buttons with ellipses, e.g. 1 … 4 5 6 … 12 */
  protected readonly pageNumbers = computed<(number | '…')[]>(() => {
    const last = this.totalPages();
    const current = this.page();

    if (last <= 7) {
      return Array.from({ length: last }, (_, i) => i + 1);
    }

    const pages = new Set([1, last, current - 1, current, current + 1]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= last).sort((a, b) => a - b);

    const result: (number | '…')[] = [];
    sorted.forEach((p, i) => {
      if (i > 0 && p - sorted[i - 1] > 1) {
        result.push('…');
      }
      result.push(p);
    });
    return result;
  });

  private readonly reload$ = new Subject<void>();
  private readonly search$ = new Subject<string>();

  constructor() {
    this.reload$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set('');
        }),
        // switchMap drops stale responses when filters/pages change quickly
        switchMap(() =>
          this.fetchPage().pipe(
            catchError((error) => {
              this.error.set(error?.error?.message ?? 'Failed to load users.');
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        this.loading.set(false);

        if (!result) {
          return;
        }

        // e.g. the last user of the last page was just approved
        if (!this.searching() && result.users.length === 0 && result.total > 0 && this.page() > 1) {
          this.page.set(this.totalPages());
          this.reload$.next();
          return;
        }

        this.users.set(result.users);
        this.total.set(result.total);
      });

    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((term) => {
        this.searchTerm.set(term);
        this.page.set(1);
        this.reload$.next();
      });

    this.refreshCounts();
    this.reload$.next();
  }

  protected onSearch(value: string): void {
    this.search$.next(value.trim());
  }

  protected setFilter(filter: StatusFilter): void {
    if (filter === this.filter()) {
      return;
    }
    this.filter.set(filter);
    this.page.set(1);
    this.reload$.next();
  }

  protected goTo(page: number | '…'): void {
    if (page === '…' || page === this.page() || page < 1 || page > this.totalPages()) {
      return;
    }
    this.page.set(page);
    this.reload$.next();
  }

  protected setPageSize(value: string): void {
    this.pageSize.set(Number(value));
    this.page.set(1);
    this.reload$.next();
  }

  protected refresh(): void {
    this.notice.set('');
    this.refreshCounts();
    this.reload$.next();
  }

  protected formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
  }

  protected isSelf(user: AdminUser): boolean {
    return user.id === this.auth.user()?.id;
  }

  protected approve(user: AdminUser): void {
    this.changeStatus(user, 'active', `${user.name} was approved.`);
  }

  protected unblock(user: AdminUser): void {
    this.changeStatus(user, 'active', `${user.name} was unblocked.`);
  }

  protected block(user: AdminUser): void {
    const rejecting = user.status === 'waiting';
    const question = rejecting
      ? `Reject ${user.name}? They will not be able to log in.`
      : `Block ${user.name}? They will be signed out and unable to log in.`;

    if (!window.confirm(question)) {
      return;
    }

    this.changeStatus(user, 'blocked', rejecting ? `${user.name} was rejected.` : `${user.name} was blocked.`);
  }

  private changeStatus(user: AdminUser, status: 'active' | 'blocked', successMessage: string): void {
    this.setBusy(user.id, true);
    this.notice.set('');
    this.error.set('');

    this.admin.setStatus(user.id, status).subscribe({
      next: () => {
        this.setBusy(user.id, false);
        this.notice.set(successMessage);
        this.refreshCounts();
        this.reload$.next();
      },
      error: (error) => {
        this.setBusy(user.id, false);
        this.error.set(error?.error?.message ?? 'Failed to update the user.');
      },
    });
  }

  private setBusy(id: string, busy: boolean): void {
    this.busyIds.update((ids) => {
      const next = new Set(ids);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  private fetchPage() {
    const status = this.filter() === 'all' ? undefined : (this.filter() as UserStatus);
    const term = this.searchTerm().trim();

    if (term) {
      // The search endpoint has no offset/status, so it is not paginated:
      // fetch the best matches and apply the status tab client-side.
      return this.admin.search(term, SEARCH_LIMIT).pipe(
        map((users): PageResult => {
          const filtered = status ? users.filter((u) => u.status === status) : users;
          return { users: filtered, total: filtered.length };
        }),
      );
    }

    const begin = (this.page() - 1) * this.pageSize();

    return forkJoin([
      this.admin.list(begin, begin + this.pageSize(), status),
      this.admin.count(status),
    ]).pipe(map(([users, total]): PageResult => ({ users, total })));
  }

  private refreshCounts(): void {
    forkJoin([
      this.admin.count(),
      this.admin.count('waiting'),
      this.admin.count('active'),
      this.admin.count('blocked'),
    ])
      .pipe(catchError(() => of(null)))
      .subscribe((result) => {
        if (!result) {
          return;
        }
        const [all, waiting, active, blocked] = result;
        this.counts.set({ all, waiting, active, blocked });
      });
  }
}
