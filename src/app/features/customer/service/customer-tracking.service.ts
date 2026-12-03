import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, timeout } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import { TrackingRecord, TrackingRequest, TrackingResponse } from '../interface/shipment-tracking';

@Injectable({ providedIn: 'root' })
export class CustomerTrackingService {
  private readonly http = inject(HttpClient);

  track(request: TrackingRequest): Observable<TrackingRecord[]> {
    return this.http
      .post<TrackingResponse>(customerUrlWorks.custUrl + 'TrackDetails', request, {
        transferCache: false,
      })
      .pipe(
        timeout(20_000),
        map((response) => {
          if (String(response?.code) === '101')
            return Array.isArray(response.TrackInfo) ? response.TrackInfo : [];
          const description = response?.description?.trim() ?? '';
          if (
            /^(?:no (?:matching )?(?:records?|shipments?)(?: found)?|(?:records?|shipment|tracking number|awb) not found)\.?$/i.test(
              description,
            )
          ) {
            return [];
          }
          throw new Error('Tracking is temporarily unavailable. Please try again.');
        }),
      );
  }
}
