import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, fromEvent, merge, timer } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { ShipmentAuditNotifications } from '../shipment-audit-notifications/shipment-audit-notifications';
import { AccountUserStatusService } from '../../services/account-user-status.service';
import { AdminDataService } from '../../services/admin-data.service';
import { ShipmentAuditService } from '../../services/shipment-audit.service';

@Component({
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ShipmentAuditNotifications],
  templateUrl: './admin-layout.html',
  styleUrl: './admin-layout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly audit = inject(ShipmentAuditService);
  private readonly data = inject(AdminDataService);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly accountUserStatus = inject(AccountUserStatusService);
  protected readonly menuOpen = signal(false);

  protected readonly links = [
    { label: 'Overview', icon: 'fa-gauge-high', path: '/adminDashboard' },
    { label: 'Customers', icon: 'fa-users', path: '/admCustomer' },
    { label: 'Packages', icon: 'fa-box-open', path: '/admpackages' },
    { label: 'Activity log', icon: 'fa-clock-rotate-left', path: '/adminActivity' },
    { label: 'Alerts', icon: 'fa-bell', path: '/adminAlerts' },
  ];

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.data.syncAllAccountUserStatuses();
    this.audit.checkNow();

    const tabVisible = fromEvent(this.document, 'visibilitychange').pipe(
      filter(() => this.document.visibilityState === 'visible'),
    );
    merge(timer(60_000, 60_000), tabVisible).pipe(
      filter(() => this.auth.hasRole('admin')),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => this.audit.checkNow());
  }

  protected logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
