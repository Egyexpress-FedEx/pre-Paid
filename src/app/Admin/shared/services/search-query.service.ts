import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, map, throwError } from 'rxjs';
import { customerUrlWorks } from '../../../bases/baseurl-customer';
import { SearchQueryAwb, SearchQueryRequest, SearchQueryResponse, SearchQuerySqlRequest } from '../models/search-query.model';

const sqlTimestampFormat = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/;

@Injectable({ providedIn: 'root' })
export class SearchQueryService {
  private readonly http = inject(HttpClient);
  private readonly sharedAuditCredentials = { userId: 'test', userPwd: 'test' };

  searchAccountShipmentsByBillDate(
    userId: string,
    userPwd: string,
    accountNumber: string,
    dateFrom: string,
    dateTo: string,
  ): Observable<SearchQueryAwb[]> {
    const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateFormat.test(dateFrom) || !dateFormat.test(dateTo) || dateFrom > dateTo) {
      return throwError(() => new Error('Enter a valid shipment date range.'));
    }

    const safeAccountNumber = accountNumber.trim().replace(/'/g, "''");
    const request: SearchQueryRequest = {
      DataBase: null,
      DateFrom: '',
      DateTo: '',
      SqlString: `SELECT AWBNo AS BookingRefNo, CONVERT(varchar, BillDate, 103) AS PickupReadyDate,
        Consignee AS SendersName, AccountNo AS CustCode, Destination AS Origin, NoofPieces,
        Weight AS ShipmentWeight, ShipperRef
        FROM PreAlertAWB
        WHERE BillDate >= CONVERT(date, '${dateFrom}', 23)
          AND BillDate < DATEADD(day, 1, CONVERT(date, '${dateTo}', 23))
          AND ISNULL(AccountNo, '') <> ''
          AND AccountNo = '${safeAccountNumber}'
        ORDER BY BillDate DESC, AWBNo DESC`,
      UserID: userId,
      UserPwd: userPwd,
    };

    return this.http.post<SearchQueryResponse>(customerUrlWorks.custUrl + 'SearchQuery', request).pipe(
      map((response) => this.readAccountShipments(response, accountNumber)),
    );
  }

  private readAccountShipments(response: SearchQueryResponse, accountNumber: string): SearchQueryAwb[] {
    const description = response.Description?.trim() ?? '';
    if (/^(?:no records(?: found)?|records not found|no data(?: found)?)\.?$/i.test(description)) return [];
    if (String(response.Code).trim() !== '1' || description.toUpperCase() !== 'SUCCESS') {
      throw new Error('The shipment search could not be completed.');
    }

    const rows: unknown = JSON.parse(response.JasonString?.trim() || '[]');
    if (!Array.isArray(rows)) throw new Error('The shipment search returned an unexpected response.');

    const accountKey = accountNumber.trim().toUpperCase();
    const shipments: SearchQueryAwb[] = [];
    for (const row of rows as unknown[]) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;

      const fields = new Map(Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]));
      const read = (key: string): string => {
        const value: unknown = fields.get(key.toLowerCase());
        return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
      };
      const awb = read('BookingRefNo');
      const account = read('CustCode');
      if (!awb || account.toUpperCase() !== accountKey) continue;

      shipments.push({
        BookingRefNo: awb,
        CustCode: account,
        PickupReadyDate: read('PickupReadyDate'),
        SendersName: read('SendersName'),
        Origin: read('Origin'),
        NoofPieces: read('NoofPieces'),
        ShipmentWeight: read('ShipmentWeight'),
        ShipperRef: read('ShipperRef'),
      });
    }
    return shipments;
  }

  searchAccountShipments(
    userId: string,
    userPwd: string,
    accountNumber: string,
    dateFrom: string,
    dateToExclusive: string,
  ): Observable<SearchQueryResponse> {
    if (!sqlTimestampFormat.test(dateFrom) || !sqlTimestampFormat.test(dateToExclusive) || dateFrom >= dateToExclusive) {
      return throwError(() => new Error('Enter a valid shipment date range.'));
    }
    const safeAccountNumber = accountNumber.replace(/'/g, "''");
    const request: SearchQueryRequest = {
      DataBase: null,
      DateFrom: '',
      DateTo: '',
      SqlString: `Select AWBNo as BookingRefNo, Convert(varchar,BillDate,103) PickupReadyDate, Convert(varchar(23),CrDt,121) as ShipmentCreatedAt, Consignee AS SendersName, AccountNo as CustCode, Destination as Origin, NoofPieces, Weight AS ShipmentWeight, ShipperRef from PreAlertAWB where 1=1 and CrDt >= '${dateFrom}' and CrDt < '${dateToExclusive}' and IsNull(AccountNo, '') <> '' and AccountNo = '${safeAccountNumber}' order by CrDt, Awbno`,
      UserID: userId,
      UserPwd: userPwd,
    };

    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      request,
    );
  }

  searchAllAccountShipments(
    windows: Array<{ accountNumber: string; dateFrom: string }>,
    dateToExclusive: string,
  ): Observable<SearchQueryResponse> {
    if (!windows.length || !sqlTimestampFormat.test(dateToExclusive)
      || windows.some(({ dateFrom }) => !sqlTimestampFormat.test(dateFrom) || dateFrom >= dateToExclusive)) {
      return throwError(() => new Error('Enter a valid shipment date range.'));
    }
    const accountFilter = windows.map(({ accountNumber, dateFrom }) => {
      const safeAccountNumber = accountNumber.trim().replace(/'/g, "''");
      return `(AccountNo = '${safeAccountNumber}' AND CrDt >= '${dateFrom}')`;
    }).join(' OR ');

    const request: SearchQueryRequest = {
      DataBase: null,
      DateFrom: '',
      DateTo: '',
      SqlString: `Select AWBNo as BookingRefNo, Convert(varchar,BillDate,103) PickupReadyDate, Convert(varchar(23),CrDt,121) as ShipmentCreatedAt, Consignee AS SendersName, AccountNo as CustCode, Destination as Origin, NoofPieces, Weight AS ShipmentWeight, ShipperRef from PreAlertAWB where CrDt < '${dateToExclusive}' and IsNull(AccountNo, '') <> '' and (${accountFilter}) order by CrDt, Awbno`,
      UserID: this.sharedAuditCredentials.userId,
      UserPwd: this.sharedAuditCredentials.userPwd,
    };

    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      request,
    );
  }

  setAccountUsersActive(accountNumber: string, isActive: boolean): Observable<SearchQueryResponse> {
    const safeAccountNumber = accountNumber.trim().replace(/'/g, "''");
    const request = this.userMasterRequest(
      `UPDATE [IntegraOnTrack].[dbo].[OnlineUserMaster] SET [Active] = ${isActive ? 1 : 0} WHERE Accno = '${safeAccountNumber}'`,
    );

    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      request,
    );
  }

  setAccountUsersActiveBulk(updates: Array<{ accountNumber: string; isActive: boolean }>): Observable<SearchQueryResponse> {
    const updatesByAccount = new Map<string, { accountNumber: string; isActive: boolean }>();
    for (const entry of updates) {
      const accountNumber = entry.accountNumber.trim();
      const accountKey = accountNumber.toUpperCase();
      if (accountKey) updatesByAccount.set(accountKey, { accountNumber, isActive: entry.isActive });
    }
    const normalizedUpdates = Array.from(updatesByAccount.values());
    if (normalizedUpdates.length === 0) throw new Error('At least one account is required.');

    const accountFilter = normalizedUpdates
      .map(({ accountNumber }) => `'${accountNumber.replace(/'/g, "''")}'`)
      .join(',');
    const statusCases = normalizedUpdates
      .map(({ accountNumber, isActive }) => `WHEN Accno = '${accountNumber.replace(/'/g, "''")}' THEN ${isActive ? 1 : 0}`)
      .join(' ');
    const request = this.userMasterRequest(
      `UPDATE [IntegraOnTrack].[dbo].[OnlineUserMaster] SET [Active] = CASE ${statusCases} ELSE [Active] END WHERE Accno IN (${accountFilter})`,
    );

    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      request,
    );
  }

  getAccountUsersActive(accountNumber: string): Observable<SearchQueryResponse> {
    const safeAccountNumber = accountNumber.trim().replace(/'/g, "''");
    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      this.userMasterRequest(`SELECT Accno,Active FROM [IntegraOnTrack].[dbo].[OnlineUserMaster] WHERE Accno = '${safeAccountNumber}'`),
    );
  }

  getAccountsUsersActive(accountNumbers: string[]): Observable<SearchQueryResponse> {
    const accounts = [...new Set(accountNumbers.map((account) => account.trim()).filter(Boolean))];
    if (accounts.length === 0) throw new Error('At least one account is required.');
    const accountFilter = accounts.map((account) => `'${account.replace(/'/g, "''")}'`).join(',');
    return this.http.post<SearchQueryResponse>(
      customerUrlWorks.custUrl + 'SearchQuery',
      this.userMasterRequest(`SELECT Accno,Active FROM [IntegraOnTrack].[dbo].[OnlineUserMaster] WHERE Accno IN (${accountFilter})`),
    );
  }

  private userMasterRequest(SqlString: string): SearchQuerySqlRequest {
    return {
      UserID: this.sharedAuditCredentials.userId,
      UserPwd: this.sharedAuditCredentials.userPwd,
      SqlString,
      DataBase: 'IntegraOnTrack',
    };
  }

}
