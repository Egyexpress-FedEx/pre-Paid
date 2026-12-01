import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, inject, OnInit, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { auditTime, EMPTY, exhaustMap, filter, fromEvent, merge, of } from 'rxjs';
import { AdminDataService } from '../../Admin/shared/services/admin-data.service';
import { ShipmentAuditService } from '../../Admin/shared/services/shipment-audit.service';
import { AuthService } from '../../core/auth/auth.service';
import { Headerbar } from '../header/headerbar/headerbar';
import { Sidebarworks } from '../sidbar/sidebarworks/sidebarworks';

@Component({
  imports: [Headerbar, Sidebarworks, RouterOutlet],
  selector: 'app-customer-layout',
  styleUrl: './customer-layout.css',
  templateUrl: './customer-layout.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerLayout implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly adminData = inject(AdminDataService);
  private readonly shipmentAudit = inject(ShipmentAuditService);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly sidebarOpen = signal(false);

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const browser = this.document.defaultView;
    if (!browser || !this.auth.hasRole('customer')) return;

    const tabVisible = fromEvent(this.document, 'visibilitychange').pipe(
      filter(() => this.document.visibilityState === 'visible'),
    );
    merge(of(null), tabVisible, fromEvent(browser, 'focus')).pipe(
      auditTime(150),
      exhaustMap(() => {
        const user = this.auth.currentUser();
        const accountNumber = user?.accountNumber;
        return user?.role === 'customer' && accountNumber && this.adminData.hasAvailablePackage(accountNumber)
          ? this.shipmentAudit.checkAccountNow(accountNumber)
          : EMPTY;
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
  }

  protected toggleSidebar(): void {
    this.sidebarOpen.update((isOpen) => !isOpen);
  }

  protected closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  protected closeSidebarOnEscape(): void {
    this.closeSidebar();
  }
}
