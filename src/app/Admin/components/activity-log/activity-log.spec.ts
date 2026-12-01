import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ShipmentAuditAction, ShipmentAuditNotification } from '../../shared/models/search-query.model';
import { AdminDataService } from '../../shared/services/admin-data.service';
import { ShipmentAuditService } from '../../shared/services/shipment-audit.service';
import { ActivityLog } from './activity-log';

describe('Activity log review history', () => {
  it('updates the same open case and keeps its review and actions together', async () => {
    const review: ShipmentAuditNotification = {
      id: 'ACCOUNT1:api-awb-not-in-package:AWB1',
      accountNumber: 'ACCOUNT1',
      issue: 'api-awb-not-in-package',
      awbNumber: 'AWB1',
      awbDate: '20/11/2026',
      shipmentCreatedAt: '2026-11-20 09:00:00.000',
      senderName: 'Customer',
      origin: 'CAI',
      pieces: 1,
      weight: 2,
      shipperReference: '',
      detectedAt: '2026-11-20T10:00:00',
      status: 'pending',
    };
    const notifications = signal([review]);
    const actions = signal<ShipmentAuditAction[]>([]);
    const packages = signal([
      { id: 1, customerId: 1, shipmentLimit: 5, usedShipments: 1, isActive: true, createdAt: '2026-11-19T10:00:00' },
    ]);
    TestBed.configureTestingModule({
      imports: [ActivityLog],
      providers: [
        { provide: AdminDataService, useValue: { packages, getPackagesForAccount: packages } },
        {
          provide: ShipmentAuditService,
          useValue: {
            notifications, visibleNotifications: notifications, actions,
            isChecking: signal(false), lastCheckedAt: signal(''), checkErrors: signal([]),
            pendingCount: computed(() => notifications().filter((entry) => entry.status === 'pending').length),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(ActivityLog);
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;
    const row = page.querySelector<HTMLTableRowElement>('.activity-row')!;
    const dialog = page.querySelector('dialog')!;
    Object.defineProperty(dialog, 'showModal', { value: () => { dialog.open = true; } });
    expect(row.textContent).toContain('Needs review');
    row.click();
    await fixture.whenStable();
    expect(dialog.textContent).toContain('Review opened');

    const action: ShipmentAuditAction = {
      id: 'action-1', notificationId: review.id, accountNumber: review.accountNumber,
      awbNumber: review.awbNumber, action: 'added-to-package', packageId: 1, usageChange: 1,
      note: 'Confirmed with dispatch', actedAt: '2026-11-20T11:30:00',
    };
    actions.set([action, {
      ...action, id: 'action-2', notificationId: 'ACCOUNT2:api-awb-not-in-package:AWB1',
      accountNumber: 'ACCOUNT2', action: 'external-awb-auto-assigned',
    }]);
    notifications.set([{ ...review, status: 'added-to-package', packageId: 1, resolvedAt: action.actedAt }]);
    await fixture.whenStable();

    const rows = [...page.querySelectorAll('.activity-row')];
    expect(rows).toHaveLength(2);
    expect(rows.find((entry) => entry.textContent.includes('ACCOUNT1'))).toBe(row);
    expect(row.textContent).toContain('Added to package');
    expect(dialog.open).toBe(true);
    const steps = [...dialog.querySelectorAll('.review-timeline__heading strong')].map((step) => step.textContent.trim());
    expect(steps).toEqual(['Review opened', 'Shipment added to package']);
    expect(dialog.textContent).toContain('Confirmed with dispatch');
    expect(dialog.textContent).toContain('+1 shipment used');
  });
});
