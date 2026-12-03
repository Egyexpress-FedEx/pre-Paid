import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { AccountUserStatusService } from './account-user-status.service';
import { AdminDataService } from './admin-data.service';
import { ShipmentAuditService } from './shipment-audit.service';

const account = 'ACCOUNT1';

describe('Prepaid account shipping access', () => {
  let data: AdminDataService;
  let status: AccountUserStatusService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: {
          currentUser: signal({ role: 'admin' }),
          hasRole: (role: string) => role === 'admin',
        } },
      ],
    });
    data = TestBed.inject(AdminDataService);
    status = TestBed.inject(AccountUserStatusService);
    http = TestBed.inject(HttpTestingController);
    data.customers.set([{ id: 1, accountNumber: account, isActive: true, createdAt: '2026-11-01' }]);
    data.packages.set([
      { id: 1, customerId: 1, shipmentLimit: 1, usedShipments: 0, isActive: true, createdAt: '2026-11-01 09:00:00' },
      { id: 2, customerId: 1, shipmentLimit: 1, usedShipments: 0, isActive: true, createdAt: '2026-11-02 09:00:00' },
      { id: 3, customerId: 1, shipmentLimit: 5, usedShipments: 0, isActive: false, createdAt: '2026-11-03 09:00:00' },
    ]);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function expectUpdate(active: 0 | 1): void {
    const update = http.expectOne((request) => request.url.endsWith('/SearchQuery'));
    expect(update.request.method).toBe('POST');
    expect(update.request.body.SqlString).toBe(
      `UPDATE [IntegraOnTrack].[dbo].[OnlineUserMaster] SET [Active] = ${active} WHERE Accno = '${account}'`,
    );
    update.flush({ Code: '1', Description: 'SUCCESS', JasonString: '[]' });
  }

  function verifyUsers(...activeValues: Array<0 | 1>): void {
    const select = http.expectOne((request) => request.url.endsWith('/SearchQuery'));
    expect(select.request.body.SqlString).toBe(
      `SELECT Accno,Active FROM [IntegraOnTrack].[dbo].[OnlineUserMaster] WHERE Accno = '${account}'`,
    );
    select.flush({
      Code: '1',
      Description: 'SUCCESS',
      JasonString: JSON.stringify(activeValues.map((Active) => ({ Accno: account, Active }))),
    });
  }

  it('keeps shipping enabled until the last open package runs out and reactivates after adding a package', () => {
    expect(data.recordShipmentForAccount(account, 'AWB1')).toBe(true);
    expect(data.hasAvailablePackage(account)).toBe(true);
    expectUpdate(1);
    verifyUsers(1, 1);

    expect(data.recordShipmentForAccount(account, 'AWB2')).toBe(true);
    expect(data.hasAvailablePackage(account)).toBe(false);
    expectUpdate(0);
    verifyUsers(0, 0);
    expect(status.alerts()).toEqual([]);

    expect(data.addPackage(1, 3)).toBe(true);
    expect(data.hasAvailablePackage(account)).toBe(true);
    expect(data.getCustomerPackageSummary(1)).toEqual({ shipmentLimit: 3, usedShipments: 0, remainingShipments: 3 });
    expectUpdate(1);
    verifyUsers(1, 1);
    expect(status.alerts()).toEqual([]);
  });

  it('uses the latest balance when an external shipment exhausts it and a package is renewed during verification', () => {
    expect(data.recordShipmentForAccount(account, 'AWB1')).toBe(true);
    expectUpdate(1);
    verifyUsers(1, 1);

    expect(data.assignExternalShipmentToEligiblePackage(account, 'AWB2', '2026-11-04 09:00:00'))
      .toEqual({ packageId: 2, usageChange: 1 });
    expectUpdate(0);

    data.renewPackage(2);
    verifyUsers(0, 0);
    expect(data.hasAvailablePackage(account)).toBe(true);
    expectUpdate(1);
    verifyUsers(1, 1);
    expect(status.alerts()).toEqual([]);
  });

  it('checks every account user again on a top-up and alerts the administrator if one is still inactive', () => {
    data.syncAccountUserStatus(account);
    expectUpdate(1);
    verifyUsers(1, 1);

    expect(data.addPackage(1, 4)).toBe(true);
    expectUpdate(1);
    verifyUsers(1, 0);
    expect(status.alerts()).toEqual([
      expect.objectContaining({ accountNumber: account, requestedStatus: 'active', activeUserCount: 1, totalUserCount: 2 }),
    ]);
  });

  it('adds an independent package and uses the oldest active package before the new one', () => {
    const originalPackage = {
      id: 1, customerId: 1, shipmentLimit: 3, usedShipments: 0, isActive: true, createdAt: '2026-11-01T09:00:00',
    };
    data.packages.set([originalPackage]);

    expect(data.addPackage(1, 2)).toBe(true);
    const [oldest, newest] = data.getCustomerPackages(1);
    expect(oldest).toEqual(originalPackage);
    expect(newest).toMatchObject({ shipmentLimit: 2, usedShipments: 0, isActive: true });
    expect(newest.id).not.toBe(oldest.id);
    expect(data.getCustomerPackageSummary(1)).toEqual({ shipmentLimit: 5, usedShipments: 0, remainingShipments: 5 });
    expectUpdate(1);
    verifyUsers(1, 1);

    for (const awb of ['AWB1', 'AWB2', 'AWB3']) {
      expect(data.recordShipmentForAccount(account, awb)).toBe(true);
    }
    expect(data.getCustomerPackageSummary(1)).toEqual({ shipmentLimit: 2, usedShipments: 0, remainingShipments: 2 });
    expect(data.getCustomerPackages(1)[0].usedShipments).toBe(3);
    expect(data.getPackageBills(oldest.id).map((bill) => bill.awbNumber)).toEqual(['AWB1', 'AWB2', 'AWB3']);
    expect(data.getPackageBills(newest.id)).toEqual([]);

    expect(data.recordShipmentForAccount(account, 'AWB4')).toBe(true);
    expect(data.getPackageBills(newest.id).map((bill) => bill.awbNumber)).toEqual(['AWB4']);
    expect(data.getCustomerPackageSummary(1).remainingShipments).toBe(1);
  });

  it('reports unexpected activation on admin entry and updates the account only on retry', () => {
    data.packages.update((packages) => packages.map((entry) => ({ ...entry, usedShipments: entry.shipmentLimit })));
    const response = (Active: 0 | 1) => ({
      Code: '1', Description: 'SUCCESS', JasonString: JSON.stringify([{ Accno: account, Active }]),
    });
    const expectBulkRead = () => {
      const request = http.expectOne((entry) => entry.url.endsWith('/SearchQuery'));
      expect(request.request.body.SqlString).toMatch(/^SELECT Accno,Active /);
      return request;
    };

    data.syncAllAccountUserStatuses();
    expectBulkRead().flush(response(1));
    expect(status.alerts()).toEqual([
      expect.objectContaining({ accountNumber: account, requestedStatus: 'inactive', activeUserCount: 1 }),
    ]);
    http.verify();

    status.retryAlert(account);
    expectBulkRead().flush(response(1));
    const update = http.expectOne((request) => request.url.endsWith('/SearchQuery'));
    expect(update.request.body.SqlString).toContain(`WHEN Accno = '${account}' THEN 0`);
    update.flush(response(0));
    expectBulkRead().flush(response(0));
    expect(status.alerts()).toEqual([]);
  });

  it('disables shipping for every account user when the admin audit finds the last shipment in another portal', () => {
    data.packages.set([
      { id: 1, customerId: 1, shipmentLimit: 1, usedShipments: 0, isActive: true, createdAt: '2024-01-01T09:00:00' },
    ]);
    const audit = TestBed.inject(ShipmentAuditService);
    const rows = [
      { BookingRefNo: 'EXTERNAL1', CustCode: account, CrDt: '2024-01-02 10:00:00.250' },
      { BookingRefNo: 'EXTERNAL2', CustCode: account, CrDt: '2024-01-02 10:01:00.500' },
    ];

    audit.checkNow();
    const manifest = http.expectOne((request) => request.url.endsWith('/SearchQuery'));
    expect(manifest.request.body.SqlString).toContain("AccountNo = 'ACCOUNT1' AND CrDt >=");
    manifest.flush({ Code: '1', Description: 'SUCCESS', JasonString: JSON.stringify(rows) });

    expectUpdate(0);
    verifyUsers(0, 0);
    expect(data.hasAvailablePackage(account)).toBe(false);
    expect(data.getPackageBills(1).map((bill) => bill.awbNumber)).toEqual(['EXTERNAL1']);
    expect(audit.pendingNotifications().map((notification) => notification.awbNumber)).toEqual(['EXTERNAL2']);
    expect(status.alerts()).toEqual([]);
  });
});
