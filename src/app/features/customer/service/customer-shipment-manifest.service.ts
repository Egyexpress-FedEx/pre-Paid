import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import { PrintAwbRequest } from '../interface/printAwb';
import { ShipmentManifestRequest, ShipmentManifestResponse } from '../interface/shipment-manifest';
import { decodeReportPdf } from '../../../shared/utils/report-pdf';
import { CustomerPrintAwbService } from './customer-print-awb.service';

@Injectable({ providedIn: 'root' })
export class CustomerShipmentManifestService {
  private readonly http = inject(HttpClient);
  private readonly printService = inject(CustomerPrintAwbService);

  createManifest(userId: string, accountNumber: string, awbs: readonly string[]): Observable<string> {
    const request: ShipmentManifestRequest = {
      AccessCode: userId,
      Sys_Dtls: userId,
      ActiveDataBase: null,
      Ref_Dtls: accountNumber,
      Veh_Numb: '',
      Crtd_Date: '',
      Trn_Type: 'SAVE',
      MNF_DT: JSON.stringify(awbs.map((awb) => ({ BookRefNo: awb, Pass: null }))),
    };

    return this.http.post<ShipmentManifestResponse>(customerUrlWorks.custUrl + 'ShipmentManifest', request).pipe(
      map((response) => {
        const manifestNumber = response.PickupSheetNo?.trim();
        if (String(response.code) !== '1' || response.Description?.trim().toUpperCase() !== 'SUCCESS' || !manifestNumber) {
          throw new Error('The shipment manifest could not be created.');
        }
        return manifestNumber;
      }),
    );
  }

  printManifest(userId: string, password: string, accountNumber: string, manifestNumber: string): Observable<Blob> {
    const request: PrintAwbRequest = {
      UserID: userId,
      UserPwd: password,
      UsrDtls: accountNumber,
      SysDtls: accountNumber,
      Batch_Numbr: manifestNumber,
      ActiveDataBase: 'IntegraOntRack',
      ReportSelectionFormula: '',
      PrintOption: 'PDF',
      ReportPath: 'OPS',
      COMPANY: '',
      ADDRESS: '',
      LOGIN: userId,
      Title: 'AWB',
      ReportFile: 'ShipmentManifest.rpt',
    };

    return this.printService.printAwb(request).pipe(
      map((response) => {
        if (String(response.Code) !== '1' || response.Description?.trim().toUpperCase() !== 'SUCCESS' || !response.ReportDoc) {
          throw new Error('The manifest PDF was not returned.');
        }
        return new Blob([decodeReportPdf(response.ReportDoc)], { type: 'application/pdf' });
      }),
    );
  }
}
