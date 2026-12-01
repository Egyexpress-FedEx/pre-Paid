import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthUser } from '../../../core/auth/auth.types';
import { CustomerPickupService } from './customer-pickup.service';
import { CustomerShipmentReferenceService } from './customer-shipment-reference.service';

describe('Customer reference request cache', () => {
  it('shares city requests across shipment and pickup, retries failures, and isolates a new sign-in', () => {
    const credential = { userId: 'user', password: 'mock-password' };
    const customer: AuthUser = {
      role: 'customer',
      accountNumber: 'ACCOUNT1',
      apiUserId: credential.userId,
      apiUserPassword: credential.password,
    };
    const currentUser = signal<AuthUser | null>(customer);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    const pickup = TestBed.inject(CustomerPickupService);
    const reference = TestBed.inject(CustomerShipmentReferenceService);
    const http = TestBed.inject(HttpTestingController);
    const expectCities = () => http.expectOne((request) => request.url.endsWith('/GetCityListFilterWise'));
    const cityResponse = { Code: '101', Response: [{ cl_CodeID: 'CAI', cl_CodeName: 'Cairo' }] };
    const first = vi.fn();
    const second = vi.fn();

    reference.getCities(credential.userId, credential.password).subscribe(first);
    expectCities().flush({ Code: '-1', Description: 'Try again' });
    reference.getCities(credential.userId, credential.password).subscribe(first);
    pickup.cityOptions(pickup.session()!).subscribe(second);
    expectCities().flush(cityResponse);
    expect(first).toHaveBeenLastCalledWith(cityResponse);
    expect(second).toHaveBeenCalledExactlyOnceWith(cityResponse.Response);

    reference.getCities(credential.userId, credential.password).subscribe(first);
    http.verify();
    currentUser.set({ ...customer });
    reference.getCities(credential.userId, credential.password).subscribe(first);
    expectCities().flush(cityResponse);
    http.verify();
  });
});
