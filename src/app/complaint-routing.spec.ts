import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { AdminDataService } from './Admin/shared/services/admin-data.service';
import { LoginService } from './Auth/service/loginserv.service';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { CustomerComplaintService } from './features/customer/service/customer-complaint.service';
import { ExcelExportService } from './shared/services/excel-export.service';

describe('Customer complaint routing', () => {
  const customer = {
    role: 'customer' as const,
    accountNumber: 'DEMO123',
    apiUserId: 'test-user',
    apiUserPassword: 'test-password',
  };
  const api = {
    getCategories: vi.fn(() => of({ Response: [{ cl_CodeID: 'D', cl_CodeName: 'Delay' }] })),
    getAccount: vi.fn(() => of({ CustomerDetails: { cl_AccCode: 'DEMO123' } })),
    query: vi.fn(() => of({ Code: '1', JasonString: '[]' })),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CustomerComplaintService, useValue: api },
        { provide: LoginService, useValue: {
          login: () => of({ Description: 'SUCCESS', UserCredentials: { CoCode: customer.accountNumber } }),
        } },
      ],
    });
    TestBed.inject(AuthService).logout();
  });

  afterEach(() => TestBed.inject(AuthService).logout());

  it('opens both complaint pages from the workspace and redirects legacy history links', async () => {
    TestBed.inject(AuthService).currentUser.set(customer);
    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create('/customer/complaint-query');
    expect(router.url).toBe('/customer/complaint-history');
    const portal = harness.routeNativeElement!;
    const history = portal.querySelector<HTMLAnchorElement>('nav a[href="/customer/complaint-history"]')!;
    const complaint = portal.querySelector<HTMLAnchorElement>('nav a[href="/customer/complaint"]')!;
    expect(history.getAttribute('aria-current')).toBe('page');
    expect(portal.querySelector('#complaint-history-title')).not.toBeNull();

    complaint.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/customer/complaint');
    expect(complaint.getAttribute('aria-current')).toBe('page');
    expect(history.hasAttribute('aria-current')).toBe(false);
    expect(portal.querySelector('#new-complaint-title')).not.toBeNull();

    portal.querySelector<HTMLAnchorElement>('.support-header a')!.click();
    await harness.fixture.whenStable();
    expect(router.url).toBe('/customer/complaint-history');
  });

  it('returns a signed-out customer to the linked page after login', async () => {
    const router = TestBed.inject(Router);
    const data = TestBed.inject(AdminDataService);
    data.customers.set([
      { id: 1, accountNumber: customer.accountNumber, isActive: true, createdAt: '2026-11-01' },
    ]);
    data.packages.set([]);
    const harness = await RouterTestingHarness.create('/customer/complaint-query');
    expect(router.parseUrl(router.url).queryParams['returnUrl']).toBe('/customer/complaint-history');
    expect(router.url).toMatch(/^\/login\?/);

    const login = harness.routeNativeElement!;
    for (const [id, value] of [['account-number', 'test-user'], ['password', 'test-password']]) {
      const input = login.querySelector<HTMLInputElement>('#' + id)!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    login.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await harness.fixture.whenStable();
    expect(router.url).toBe('/customer/complaint-history');
    expect(harness.routeNativeElement?.querySelector('#complaint-history-title')).not.toBeNull();
  });

  it('keeps complaint links and API calls out of the visitor workspace', async () => {
    TestBed.inject(AuthService).currentUser.set({ role: 'visitor' });
    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create('/visitor/complaint-query');
    expect(router.url).toBe('/visitor');
    expect(harness.routeNativeElement?.querySelector('nav a[href*="complaint"]')).toBeNull();

    await harness.navigateByUrl('/customer/complaint');
    expect(router.url).toBe('/visitor');
    expect(api.getCategories).not.toHaveBeenCalled();
    expect(api.query).not.toHaveBeenCalled();
  });

  it('exports all matching complaints even when the results span multiple pages', async () => {
    TestBed.inject(AuthService).currentUser.set(customer);
    const download = vi.spyOn(TestBed.inject(ExcelExportService), 'download').mockImplementation(() => {});
    const harness = await RouterTestingHarness.create('/customer/complaint-history');
    const portal = harness.routeNativeElement!;
    const exportButton = portal.querySelector<HTMLButtonElement>('.export-button')!;
    expect(exportButton.disabled).toBe(true);

    const matching = Array.from({ length: 12 }, (_, index) => ({
      CoReg: String(100 + index),
      AirwayBillNo: '000123',
      BookingNumber: 'BOOK-1',
      ComplaintDate: '01/12/2026',
      Complaint: 'Delivery delayed',
      StatusCode: 'CC',
    }));
    api.query.mockReturnValueOnce(of({
      Code: '1',
      JasonString: JSON.stringify([...matching, { CoReg: 'EXCLUDED', AirwayBillNo: '999' }]),
    }));
    const awb = portal.querySelector<HTMLInputElement>('[formControlName="awb"]')!;
    awb.value = '000123';
    awb.dispatchEvent(new Event('input', { bubbles: true }));
    awb.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await harness.fixture.whenStable();

    expect(portal.querySelectorAll('.history-table tbody tr')).toHaveLength(10);
    portal.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click();
    await harness.fixture.whenStable();
    expect(portal.querySelectorAll('.history-table tbody tr')).toHaveLength(2);
    expect(exportButton.disabled).toBe(false);
    exportButton.click();

    expect(download).toHaveBeenCalledOnce();
    const [sheet, fileName] = download.mock.calls[0];
    expect(fileName).toMatch(/^complaint-history-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(sheet.formatHeader).toBe(true);
    expect(sheet.rows.map((row) => row[0])).toEqual(matching.map((row) => row.CoReg));
    expect(sheet.rows[0]).toEqual([
      '100', '000123', 'BOOK-1', '01/12/2026', 'Closed', '', 'Delivery delayed', '',
    ]);
  });
});
