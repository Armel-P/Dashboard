import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AccountState, AuthService } from '../auth.service';

@Component({
  selector: 'app-account-status',
  imports: [RouterLink],
  templateUrl: './account-status.html',
  styleUrl: './account-status.css',
})
export class AccountStatus {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  readonly state: AccountState = this.route.snapshot.data['state'] ?? 'waiting';

  protected readonly checking = signal(false);
  protected readonly feedback = signal('');

  protected checkAgain(): void {
    this.checking.set(true);
    this.feedback.set('');

    this.auth.checkAccount().subscribe((result) => {
      this.checking.set(false);

      switch (result) {
        case 'approved':
          this.router.navigate(['/dashboard']);
          break;
        case 'blocked':
          this.router.navigate(['/blocked']);
          break;
        case 'waiting':
          this.feedback.set('Still waiting for approval. Please check back later.');
          break;
        default:
          this.feedback.set('Log in again to check the status of your account.');
      }
    });
  }
}
