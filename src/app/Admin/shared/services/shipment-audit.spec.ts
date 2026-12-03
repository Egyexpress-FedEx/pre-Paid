import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { AccountUserStatusService } from './account-user-status.service';
import { AdminDataService } from './admin-data.service';
import { ShipmentAuditService } from './shipment-audit.service';

describe('Shipment audit package windows', () => {
  const session = signal({ role: 'admin' });
  let data: AdminDataService;
  let audit: ShipmentAuditService;
  let http: HttpTestingController;

  beforeEach(() => {
    session.set({ role: 'admin' });
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: {
          currentUser: session,
          hasRole: (role: string) => session().role === role,
        } },
        { provide: AccountUserStatusService, useValue: { syncAccount: vi.fn() } },
      ],
    });
    data = TestBed.inject(AdminDataService);
    audit = TestBed.inject(ShipmentAuditService);
    http = TestBed.inject(HttpTestingController);
    data.customers.set([
      { id: 1, accountNumber: 'ACCOUNT1', isActive: true, createdAt: '2024-01-01' },
      { id: 2, accountNumber: 'ACCOUNT2', isActive: true, createdAt: '2024-01-01' },
    ]);
    data.packages.set([
      { id: 1, customerId: 1, shipmentLimit: 1, usedShipments: 1, isActive: true, createdAt: '2024-01-01T08:00:00' },
      { id: 2, customerId: 1, shipmentLimit: 3, usedShipments: 0, isActive: true, createdAt: '2024-01-20T10:00:00.500' },
      { id: 3, customerId: 1, shipmentLimit: 2, usedShipments: 0, isActive: true, createdAt: '2024-01-21T10:00:00' },
      { id: 4, customerId: 2, shipmentLimit: 3, usedShipments: 0, isActive: true, createdAt: '2024-01-10T08:00:00' },
    ]);
    data.shipmentBills.set({ 1: [{ awbNumber: 'SAVED', createdAt: '2024-01-01T09:00:00' }] });
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('queries each account from its current package window and ignores older manifest rows and old unassigned alerts', () => {
    audit.notifications.set([{
      id: 'ACCOUNT1:api-awb-not-in-package:OLD',
      accountNumber: 'ACCOUNT1', issue: 'api-awb-not-in-package', awbNumber: 'OLD',
      awbDate: '20/01/2024', shipmentCreatedAt: '2024-01-20 10:00:00.499',
      senderName: '', origin: '', pieces: 0, weight: 0, shipperReference: '',
      detectedAt: '2024-01-21T12:00:00', status: 'pending',
    }]);
    expect(audit.visibleNotifications()).toEqual([]);

    audit.checkNow();
    const request = http.expectOne((entry) => entry.url.endsWith('/SearchQuery'));
    const statement: string = request.request.body.SqlString;
    expect(statement).toContain("AccountNo = 'ACCOUNT1' AND CrDt >= '2024-01-20 10:00:00.500'");
    expect(statement).toContain("AccountNo = 'ACCOUNT2' AND CrDt >= '2024-01-10 08:00:00.000'");
    request.flush({
      Code: '1',
      Description: 'SUCCESS',
      JasonString: JSON.stringify([
        { BookingRefNo: 'OLD', CustCode: 'ACCOUNT1', CrDt: '2024-01-20 10:00:00.499' },
        { BookingRefNo: 'ON-START', CustCode: 'ACCOUNT1', CrDt: '2024-01-20 10:00:00.500' },
        { BookingRefNo: 'LATER', CustCode: 'ACCOUNT1', CrDt: '2024-01-21 10:00:00.700' },
      ]),
    });

    expect(audit.visibleNotifications()).toEqual([]);
    expect(audit.pendingNotifications()).toEqual([]);
    expect(audit.actions().map((entry) => [entry.awbNumber, entry.packageId]))
      .toEqual([['LATER', 2], ['ON-START', 2]]);
    expect(data.getPackageBills(1).map((bill) => bill.awbNumber)).toEqual(['SAVED']);
    expect(data.getPackageBills(2).map((bill) => bill.awbNumber)).toEqual(['ON-START', 'LATER']);
    expect(data.getPackageBills(3)).toEqual([]);
  });

  it('ignores a reconciliation result after the admin session has changed', () => {
    audit.checkNow();
    const request = http.expectOne((entry) => entry.url.endsWith('/SearchQuery'));
    session.set({ role: 'admin' });
    request.flush({
      Code: '1',
      Description: 'SUCCESS',
      JasonString: JSON.stringify([
        { BookingRefNo: 'LATE-RESULT', CustCode: 'ACCOUNT1', CrDt: '2024-01-21 11:00:00.000' },
      ]),
    });

    expect(audit.isChecking()).toBe(false);
    expect(audit.actions()).toEqual([]);
    expect(data.getPackageBills(2)).toEqual([]);
  });
});
