import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthUser } from '../../../core/auth/auth.types';
import { PickupBooking } from '../interface/pickup-list';
import { PickupBookings } from './pickup-bookings.store';

describe('Pickup Requested account cache', () => {
  it('shares booking requests and keeps account results isolated during status searches and logout', async () => {
    const currentUser = signal<AuthUser | null>({
      role: 'customer',
      accountNumber: 'ACC01',
      apiUserId: 'pickup-user',
      apiUserPassword: 'pickup-password',
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    const store = TestBed.inject(PickupBookings);
    const http = TestBed.inject(HttpTestingController);
    const booking: PickupBooking = {
      BookingRefNo: 'S60090',
      CustCode: 'ACC01',
      Status: 'Pickup Scheduled',
      ShipBookingDate: 'Nov 30 2026',
      BookingTime: '10:00',
      PickupDate: 'Dec 1 2026',
      PickupReadyTime: '09:00',
      PickupBeforeTime: '11:00',
      Origin: 'CAI',
      ServiceType: 'PRY',
    };
    const manifest = { code: '1', Description: 'SUCCESS', JasonString: JSON.stringify([booking]) };

    expect(store.loading()).toBe(false);
    const first = store.loadAll();
    expect(store.loading()).toBe(true);
    expect(store.loadAll()).toBe(first);
    http
      .expectOne((request) => request.url.endsWith('/GetAccountDetails'))
      .flush({ Code: '101', CustomerDetails: { cl_CustCode: 'ACC01' } });
    await Promise.resolve();
    const list = http.expectOne((request) => request.url.endsWith('/BookingQuery'));
    expect(list.request.body).toEqual({
      AccessCode: 'pickup-user',
      ActiveDataBase: 'integraontrack',
      FilterCondition: " and CustCode = 'ACC01'",
    });
    list.flush(manifest);
    await first;
    expect(store.loading()).toBe(false);
    expect(store.bookings()).toEqual([booking]);

    const statusSearch = store.searchBookings(
      { from: '2026-11-01', to: '2026-11-02', address: '', number: '', status: 'Collected' },
      'CAI',
    );
    await Promise.resolve();
    const statusRequest = http.expectOne((request) => request.url.endsWith('/BookingQuery'));
    expect(statusRequest.request.body.FilterCondition).toContain("Origin = 'CAI'");
    expect(statusRequest.request.body.FilterCondition).toContain('PickupDone=1');
    expect(statusRequest.request.body.FilterCondition).not.toContain('BookingDate');
    statusRequest.flush({ ...manifest, JasonString: '[]' });
    await statusSearch;
    expect(store.filteredBookings()).toEqual([]);
    expect(store.bookings()).toEqual([booking]);

    const reload = store.loadAll(true);
    await Promise.resolve();
    const late = http.expectOne((request) => request.url.endsWith('/BookingQuery'));
    currentUser.set(null);
    expect(store.bookings()).toEqual([]);
    late.flush(manifest);
    await reload;
    expect(store.bookings()).toEqual([]);
    http.verify();
  });
});
