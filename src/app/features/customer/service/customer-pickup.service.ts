import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { map, Observable, shareReplay, timeout } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthUser } from '../../../core/auth/auth.types';
import { PickupBookingRequest, PickupBookingResponse } from '../interface/pickup-booking';
import { PickupListRequest, PickupListResponse } from '../interface/pickup-list';
import { CustomerDetails } from '../interface/shiperAccountDetials';
import { CustomerMasterListService } from './customer-master-list.service';
import { CustomerShipmentReferenceService } from './customer-shipment-reference.service';

export interface PickupSession extends AuthUser {
  accountNumber: string;
  apiUserId: string;
  apiUserPassword: string;
}

export interface PickupOption {
  cl_CodeID: string;
  cl_CodeName: string;
}

@Injectable({ providedIn: 'root' })
export class CustomerPickupService {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly reference = inject(CustomerShipmentReferenceService);
  private readonly master = inject(CustomerMasterListService);
  private readonly accounts = new WeakMap<PickupSession, Observable<CustomerDetails>>();
  private readonly cities = new WeakMap<PickupSession, Observable<PickupOption[]>>();
  private readonly services = new WeakMap<PickupSession, Observable<PickupOption[]>>();

  readonly session = computed<PickupSession | null>(() => {
    const user = this.auth.currentUser();
    const accountNumber = user?.accountNumber?.trim();
    const apiUserId = user?.apiUserId?.trim();
    if (user?.role !== 'customer' || !accountNumber || !apiUserId || !user.apiUserPassword)
      return null;
    return { ...user, accountNumber, apiUserId, apiUserPassword: user.apiUserPassword };
  });

  accountDetails(session: PickupSession): Observable<CustomerDetails> {
    return this.cached(this.accounts, session, () =>
      this.reference
        .getAccountDetails(
          session.apiUserId,
          session.apiUserPassword,
          session.apiAccountNumber || session.accountNumber,
        )
        .pipe(
          map((response) => {
            if (String(response.Code) !== '101' || !response.CustomerDetails) {
              throw new Error(response.Description || 'Unable to load your account.');
            }
            return response.CustomerDetails;
          }),
        ),
    );
  }

  cityOptions(session: PickupSession): Observable<PickupOption[]> {
    return this.cached(this.cities, session, () =>
      this.reference
        .getCities(session.apiUserId, session.apiUserPassword)
        .pipe(map((response) => this.options(response, 'cities'))),
    );
  }

  serviceOptions(session: PickupSession): Observable<PickupOption[]> {
    return this.cached(this.services, session, () =>
      this.master
        .getPickupServiceTypes(session.apiUserId, session.apiUserPassword)
        .pipe(map((response) => this.options(response, 'services'))),
    );
  }

  list(request: PickupListRequest): Observable<PickupListResponse> {
    return this.http
      .post<PickupListResponse>(customerUrlWorks.custUrl + 'BookingQuery', request)
      .pipe(timeout(20_000));
  }

  create(request: PickupBookingRequest): Observable<PickupBookingResponse> {
    return this.http
      .post<PickupBookingResponse>(customerUrlWorks.custUrl + 'CreateBooking', request)
      .pipe(timeout(30_000));
  }

  private cached<T>(
    cache: WeakMap<PickupSession, Observable<T>>,
    session: PickupSession,
    load: () => Observable<T>,
  ): Observable<T> {
    const existing = cache.get(session);
    if (existing) return existing;
    const request = load().pipe(timeout(20_000), shareReplay({ bufferSize: 1, refCount: false }));
    cache.set(session, request);
    return request;
  }

  private options(
    response: { Code: string; Description: string; Response: PickupOption[] | null },
    name: string,
  ): PickupOption[] {
    if (String(response.Code) !== '101')
      throw new Error(response.Description || 'Unable to load ' + name + '.');
    return (response.Response ?? []).filter((item) => item.cl_CodeID && item.cl_CodeName);
  }
}
