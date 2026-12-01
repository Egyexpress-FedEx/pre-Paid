import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import { CustomerReferenceCache } from './customer-reference-cache';
import {
  ProductTypeRequest,
  ProductTypeResponse,
  ServiceTypeRequest,
  ServiceTypeResponse,
} from '../interface/servicetype&proudType';

@Injectable({ providedIn: 'root' })
export class CustomerMasterListService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(CustomerReferenceCache);

  getProductTypes(userId: string, userPwd: string): Observable<ProductTypeResponse> {
    const request: ProductTypeRequest = {
      UserId: userId,
      UserPwd: userPwd,
      MasterType: 'PROD',
    };

    return this.cache.read(userId, userPwd, 'products', () =>
      this.http.post<ProductTypeResponse>(customerUrlWorks.custUrl + 'MasterList', request),
    );
  }

  getServiceTypes(userId: string, userPwd: string): Observable<ServiceTypeResponse> {
    return this.getServices(userId, userPwd, " and Category<>'I' and codeid not in ('RTS')");
  }

  getPickupServiceTypes(userId: string, userPwd: string): Observable<ServiceTypeResponse> {
    return this.getServices(userId, userPwd, " and Category<>'I'");
  }

  private getServices(userId: string, userPwd: string, filter: string): Observable<ServiceTypeResponse> {
    const request: ServiceTypeRequest = {
      UserId: userId,
      UserPwd: userPwd,
      Filter: filter,
      MasterType: 'SERV',
    };

    return this.cache.read(userId, userPwd, `services:${filter}`, () =>
      this.http.post<ServiceTypeResponse>(customerUrlWorks.custUrl + 'MasterListFilter', request),
    );
  }
}
