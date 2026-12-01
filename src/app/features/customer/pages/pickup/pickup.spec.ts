import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { AuthUser } from '../../../../core/auth/auth.types';
import { Pickup } from './pickup';
import { closingTime, nextWorkingDate } from './pickup-schedule';

describe('Pickup booking', () => {
  it('preserves city cutoffs and skips Friday and Saturday', () => {
    expect(['BNS', 'ALX', 'CAI', 'GIZ'].map(closingTime)).toEqual([
      '15:00',
      '16:00',
      '17:30',
      '15:00',
    ]);
    expect(nextWorkingDate('2026-12-04')).toBe('2026-12-06');
    expect(nextWorkingDate('2026-12-05')).toBe('2026-12-06');
  });

  it('prefills the saved address, submits the booking once and displays the API reference', async () => {
    const currentUser = signal<AuthUser>({
      role: 'customer',
      accountNumber: 'ACC01',
      apiUserId: 'pickup-user',
      apiUserPassword: 'pickup-password',
      shipmentType: 'I',
    });
    TestBed.configureTestingModule({
      imports: [Pickup],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    const fixture = TestBed.createComponent(Pickup);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http
      .expectOne((request) => request.url.endsWith('/GetAccountDetails'))
      .flush({
        Code: '101',
        CustomerDetails: {
          cl_CustCode: 'ACC01',
          cl_CustName: 'Company',
          cl_CPerson: 'Contact',
          cl_CustAddress: 'Collection Street',
          cl_CustCity: 'Cairo',
          cl_CustPhone: '01234567890',
        },
      });
    http
      .expectOne((request) => request.url.endsWith('/GetCityListFilterWise'))
      .flush({
        Code: '101',
        Response: [{ cl_CodeID: 'CAI', cl_CodeName: 'Cairo' }],
      });
    const component = fixture.componentInstance;
    component.setPickupDate(nextWorkingDate('2030-01-01'));
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;
    const form = page.querySelector('form')!;
    const serviceSelect = form.querySelector<HTMLSelectElement>('[name="service"]')!;
    serviceSelect.dispatchEvent(new Event('focus'));
    const services = http.expectOne((request) => request.url.endsWith('/MasterListFilter'));
    expect(services.request.body.Filter).toBe(" and Category<>'I'");
    services.flush({ Code: '101', Response: [{ cl_CodeID: 'PRY', cl_CodeName: 'Priority' }] });
    await fixture.whenStable();

    expect(form.querySelector<HTMLInputElement>('[name="address"]')?.value).toBe(
      'Collection Street',
    );
    expect(form.querySelector<HTMLSelectElement>('[name="city"]')?.value).toBe('CAI');
    const values = {
      packages: '2',
      shipments: '1',
      weight: '0.50',
      instructions: 'Call first',
      service: 'PRY',
      product: 'Documents',
      vehicle: 'VAN',
      length: '30',
      width: '20',
      height: '10',
    };
    for (const [name, value] of Object.entries(values)) {
      const field = form.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        `[name="${name}"]`,
      )!;
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await fixture.whenStable();
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    const successDialog = page.querySelector<HTMLDialogElement>(
      'dialog[aria-labelledby="pickup-success-title"]',
    )!;
    Object.defineProperty(successDialog, 'showModal', {
      value: () => {
        successDialog.open = true;
      },
    });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
    const booking = http.expectOne((request) => request.url.endsWith('/CreateBooking'));
    expect(booking.request.body).toMatchObject({
      UserID: 'pickup-user',
      BookingData: {
        cl_CustCode: 'ACC01',
        cl_Origin: 'CAI',
        cl_ServiceType: 'PRY',
        cl_SendersCity: 'Cairo',
        cl_NoofPieces: '2',
        cl_NoofShipments: '1',
        cl_ShipmentWeight: '0.50',
        cl_PickupReadyTime: '09:00',
        cl_PickupBeforeTime: '11:00',
        cl_PRemarks: 'Documents; Dimensions (cm): 30 x 20 x 10',
      },
    });
    booking.flush({ Code: '101', BookingNo: 'S60090', Description: 'SUCCESS' });
    await fixture.whenStable();
    expect(successDialog.open).toBe(true);
    expect(successDialog.textContent).toContain('S60090');
    http.verify();
  });
});
