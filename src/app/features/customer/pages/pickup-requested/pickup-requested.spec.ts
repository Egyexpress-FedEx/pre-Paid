import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { AuthUser } from '../../../../core/auth/auth.types';
import { PickupRequested } from './pickup-requested';

describe('Pickup Requested date filters', () => {
  it('sends the selected day to BookingQuery and displays new results from that day', async () => {
    const currentUser = signal<AuthUser>({
      role: 'customer',
      accountNumber: 'ACC01',
      apiUserId: 'pickup-user',
      apiUserPassword: 'pickup-password',
    });
    TestBed.configureTestingModule({
      imports: [PickupRequested],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    const fixture = TestBed.createComponent(PickupRequested);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http
      .expectOne((request) => request.url.endsWith('/GetCityListFilterWise'))
      .flush({ Code: '101', Response: [] });
    http
      .expectOne((request) => request.url.endsWith('/MasterListFilter'))
      .flush({ Code: '101', Response: [] });
    http
      .expectOne((request) => request.url.endsWith('/GetAccountDetails'))
      .flush({ Code: '101', CustomerDetails: { cl_CustCode: 'ACC01' } });
    await Promise.resolve();
    http
      .expectOne((request) => request.url.endsWith('/BookingQuery'))
      .flush({ code: '1', Description: 'SUCCESS', JasonString: '[]' });
    await fixture.whenStable();

    const page: HTMLElement = fixture.nativeElement;
    const form = page.querySelector('.pickup-filter-drawer form')!;
    for (const name of ['from', 'to']) {
      const field = form.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      field.value = '2026-11-30';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();

    const search = http.expectOne((request) => request.url.endsWith('/BookingQuery'));
    expect(search.request.body.FilterCondition).toBe(
      " and CustCode = 'ACC01' And BookingDate >= '2026-11-30' And BookingDate < '2026-12-01'",
    );
    search.flush({
      code: '1',
      Description: 'SUCCESS',
      JasonString: JSON.stringify([
        {
          BookingRefNo: 'S60091',
          CustCode: 'ACC01',
          Status: 'Pickup Scheduled',
          ShipBookingDate: 'Nov 30 2026 3:15PM',
          BookingTime: '15:15',
          PickupDate: 'Dec 1 2026',
          PickupReadyTime: '09:00',
          PickupBeforeTime: '11:00',
          Origin: 'CAI',
          ServiceType: 'PRY',
        },
      ]),
    });
    await fixture.whenStable();
    const row = page.querySelector('.pickup-booking-row');
    expect(row?.textContent).toContain('S60091');
    expect(row?.querySelector('.pickup-created')?.textContent).toContain('30 Nov 2026');
    http.verify();
  });
});
