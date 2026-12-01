import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AccountUserStatusService } from '../../../../Admin/shared/services/account-user-status.service';
import { AdminDataService } from '../../../../Admin/shared/services/admin-data.service';
import { Login } from './login';

describe('Login', () => {
  let component: Login;
  let fixture: ComponentFixture<Login>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Login);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens the customer portal and raises an alert if a depleted account was reactivated elsewhere', () => {
    const data = TestBed.inject(AdminDataService);
    const http = TestBed.inject(HttpTestingController);
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    try {
      data.customers.set([{ id: 1, accountNumber: 'D77777', isActive: true, createdAt: '2026-11-01' }]);
      data.packages.set([
        { id: 1, customerId: 1, shipmentLimit: 2, usedShipments: 2, isActive: true, createdAt: '2026-11-01T09:00:00' },
      ]);
      const loginPage: HTMLElement = fixture.nativeElement;
      const fields = [
        { id: 'account-number', value: 'customer-user' },
        { id: 'password', value: 'customer-password' },
      ];
      for (const field of fields) {
        const input = loginPage.querySelector<HTMLInputElement>('#' + field.id)!;
        input.value = field.value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      loginPage.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      http.expectOne((request) => request.url.endsWith('/GetIConnectLogin')).flush({
        Description: 'SUCCESS',
        UserCredentials: { CoCode: 'D77777', UserName: 'Customer' },
      });
      expect(navigate).toHaveBeenCalledWith('/customer');
      const check = http.expectOne((request) => request.url.endsWith('/SearchQuery'));
      expect(check.request.body.SqlString).toMatch(/^SELECT Accno,Active .+ WHERE Accno IN \('D77777'\)$/);
      check.flush({
        Code: '1',
        Description: 'SUCCESS',
        JasonString: JSON.stringify([{ Accno: 'D77777', Active: 1 }, { Accno: 'D77777', Active: 0 }]),
      });
      expect(TestBed.inject(AccountUserStatusService).alerts()).toEqual([
        expect.objectContaining({ accountNumber: 'D77777', requestedStatus: 'inactive', activeUserCount: 1, totalUserCount: 2 }),
      ]);
      http.verify();
    } finally {
      navigate.mockRestore();
      storageWrite.mockRestore();
    }
  });
});
