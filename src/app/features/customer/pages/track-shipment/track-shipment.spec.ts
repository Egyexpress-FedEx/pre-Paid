import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../../core/auth/auth.service';
import { AuthUser } from '../../../../core/auth/auth.types';
import { TrackShipment } from './track-shipment';

describe('Track Shipment', () => {
  function createPage(user: AuthUser) {
    const currentUser = signal<AuthUser | null>(user);
    TestBed.configureTestingModule({
      imports: [TrackShipment],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    return {
      fixture: TestBed.createComponent(TrackShipment),
      http: TestBed.inject(HttpTestingController),
      currentUser,
    };
  }

  it('requests tracking with session details and shows the API result newest first', async () => {
    const { fixture, http, currentUser } = createPage({
      role: 'customer',
      accountNumber: 'ACCOUNT1',
      apiUserPassword: 'mock-password',
    });
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;
    const form = page.querySelector('form')!;
    const input = form.querySelector<HTMLInputElement>('#tracking-number')!;
    const submit = () =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    submit();
    await fixture.whenStable();
    expect(page.textContent).toContain('Enter an airway bill number.');
    http.expectNone((request) => request.url.endsWith('/TrackDetails'));

    input.value = ' AWB-123 ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    submit();
    const request = http.expectOne((entry) => entry.url.endsWith('/TrackDetails'));
    expect(request.request.body).toEqual({
      TrackingNo: 'AWB-123',
      AccountNo: 'ACCOUNT1',
      ActiveDataBase: 'integraontrack',
      AccountPWD: 'mock-password',
    });
    request.flush({
      code: '101',
      description: 'SUCCESS',
      TrackInfo: [
        {
          ShipmentInformation: {
            AWBNo: 'AWB-123',
            AccountNo: 'SHIPPER-ACCOUNT',
            Origin: 'Cairo',
            Destination: 'Tanta',
            ShipperDetails: 'Sender Company,First Street,Cairo',
            ConsigneeDetails:
              'Recipient,شارع المثال,شارع المثال,Tanta,201123456789201123456789,01123456789',
            Receiver: 'Recipient',
            AgentAWB: 'AGENT-123',
            GoodsDesc: 'Detailed contents '.repeat(100),
            Pcs: 1,
            Weight: 2,
          },
          trackList: [
            { Status: 'OFD', Transdate: '19/09/2026', TransTime: '12:52', Location: 'Tanta' },
            {
              Status: 'POD',
              Transdate: '19/09/2026',
              TransTime: '1:07 PM',
              DeliveredTo: 'Delivered To :Recipient ID:10000000000000',
              Remarks: 'Delivered To :Recipient ID:10000000000000',
            },
            {
              Status: '03',
              Transdate: '16/09/2026',
              TransTime: '10:56',
              Remarks: 'Incorrect contact details',
            },
          ],
        },
      ],
    });
    await fixture.whenStable();

    expect(page.querySelector('.tracking-overview h2')?.textContent).toBe('AWB-123');
    expect(page.textContent).not.toContain('Agent AWB');
    expect(page.textContent).not.toContain('AGENT-123');
    expect(page.textContent).not.toContain('Goods description');
    expect(page.textContent).not.toContain('Detailed contents');
    expect(page.querySelector('.tracking-overview__heading')?.getAttribute('data-tone')).toBe(
      'success',
    );
    expect(page.querySelector('.tracking-parties')?.textContent).toContain('Sender Company');
    expect(page.querySelector('.tracking-party__mobile dd')?.textContent?.trim()).toBe(
      '+201123456789',
    );
    expect(page.querySelector('.tracking-parties')?.textContent?.match(/1123456789/g)).toHaveLength(
      1,
    );
    expect(
      page.querySelector('.tracking-parties')?.textContent?.match(/شارع المثال/g),
    ).toHaveLength(1);
    const rows = [...page.querySelectorAll('.tracking-events > .tracking-event')];
    expect(rows.map((row) => row.querySelector('h4')?.textContent)).toEqual([
      'Delivered',
      'Out for delivery',
      'Address or contact issue',
    ]);
    expect(
      rows.map((row) =>
        row.querySelector('.tracking-event__timestamp time')?.getAttribute('datetime'),
      ),
    ).toEqual(['2026-09-19T13:07:00', '2026-09-19T12:52:00', '2026-09-16T10:56:00']);
    expect(
      rows.map((row) =>
        row.querySelector('.tracking-event__timestamp strong')?.textContent?.trim().slice(0, 2),
      ),
    ).toEqual(['19', '19', '16']);
    expect(page.querySelectorAll('.tracking-event--latest')).toHaveLength(1);
    expect(
      [...page.querySelectorAll('.tracking-event__code')].map((badge) => badge.textContent?.trim()),
    ).toEqual(['Scan code POD', 'Scan code OFD', 'Scan code 03']);
    expect(page.querySelector('.tracking-event time')?.textContent).toContain('13:07');
    expect(page.textContent).toContain('Incorrect contact details');
    const proof = page.querySelector('.tracking-event .tracking-proof');
    expect(proof?.textContent).toContain('Recipient ID');
    expect(proof?.querySelector('.tracking-proof__id')?.textContent?.trim()).toBe('10000000000000');
    expect(page.textContent?.match(/10000000000000/g)).toHaveLength(1);

    currentUser.set({ role: 'visitor' });
    await fixture.whenStable();
    expect(page.querySelector('.tracking-result')).toBeNull();
    http.verify();
  });

  it('keeps the tracking route usable for a visitor without making an account request', async () => {
    const { fixture, http } = createPage({ role: 'visitor', apiUserPassword: 'mock-password' });
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.textContent).toContain('Customer account required');
    expect(page.querySelector('#tracking-number')).toBeNull();
    http.verify();
  });
});
