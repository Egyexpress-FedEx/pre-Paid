import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import {
  ComplaintAccountRequest, ComplaintAccountResponse, ComplaintMasterRequest, ComplaintMasterResponse,
  ComplaintNumberRequest, ComplaintNumberResponse, ComplaintQueryRequest, ComplaintQueryResponse,
  CreateComplaintRequest, CreateComplaintResponse,
} from '../interface/complaint';

@Injectable({ providedIn: 'root' })
export class CustomerComplaintService {
  private readonly http = inject(HttpClient);
  private readonly base = customerUrlWorks.custUrl;

  getCategories(request: ComplaintMasterRequest): Observable<ComplaintMasterResponse> {
    return this.http.post<ComplaintMasterResponse>(this.base + 'MasterList', request, { timeout: 20_000 });
  }

  getNumber(request: ComplaintNumberRequest): Observable<ComplaintNumberResponse> {
    return this.http.post<ComplaintNumberResponse>(this.base + 'GetNewComplaintNo', request);
  }

  getAccount(request: ComplaintAccountRequest): Observable<ComplaintAccountResponse> {
    return this.http.post<ComplaintAccountResponse>(this.base + 'GetAccountDetails', request, { timeout: 20_000 });
  }

  create(request: CreateComplaintRequest): Observable<CreateComplaintResponse> {
    return this.http.post<CreateComplaintResponse>(this.base + 'CreateComplaint', request);
  }

  query(request: ComplaintQueryRequest): Observable<ComplaintQueryResponse> {
    return this.http.post<ComplaintQueryResponse>(this.base + 'SearchQuery', request, { timeout: 20_000 });
  }
}
