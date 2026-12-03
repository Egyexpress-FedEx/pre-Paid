import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, effect, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, catchError, defer, exhaustMap, filter, finalize, map, of, tap, throwError, timeout } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { AdminDataService } from './admin-data.service';
import { SearchQueryService } from './search-query.service';
import { CustomerPackageRecord } from '../models/package.model';
import {
  SearchQueryAwb,
  SearchQueryResponse,
  ShipmentAuditAction,
  ShipmentAuditIssue,
  ShipmentAuditNotification,
} from '../models/search-query.model';

const NOTIFICATIONS_KEY = 'admin-shipment-audit-notifications';
const ACTIONS_KEY = 'admin-shipment-audit-actions';
const LOCAL_BILL_GRACE_MS = 24 * 60 * 60 * 1000;
const MANIFEST_MATCH_WINDOW_MS = 5 * 60 * 1000;

type ShipmentAllowanceCheck =
  | { success: true; externalShipmentsCounted: number }
  | { success: false };

type AccountScanResult = {
  accountNumber: string;
  notifications: ShipmentAuditNotification[];
} & (
  | { success: true; externalShipmentsCounted: number }
  | { success: false; error: string }
);

@Injectable({ providedIn: 'root' })
export class ShipmentAuditService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly adminData = inject(AdminDataService);
  private readonly auth = inject(AuthService);
  private readonly searchQuery = inject(SearchQueryService);
  private readonly checkRequests = new Subject<void>();

  readonly notifications = signal<ShipmentAuditNotification[]>(this.readStorage(NOTIFICATIONS_KEY, []));
  readonly actions = signal<ShipmentAuditAction[]>(this.readStorage(ACTIONS_KEY, []));
  readonly visibleNotifications = computed(() => {
    const startsByAccount = new Map<string, number>();
    return this.notifications().filter((notification) => {
      if (notification.issue !== 'api-awb-not-in-package'
        || (notification.status !== 'pending' && notification.status !== 'resolved')) return true;
      const accountKey = this.normalizeAccount(notification.accountNumber);
      let start = startsByAccount.get(accountKey);
      if (start === undefined) {
        start = this.getAuditStart(this.adminData.getPackagesForAccount(notification.accountNumber));
        startsByAccount.set(accountKey, start);
      }
      return !Number.isFinite(start) || this.parseTimestamp(notification.shipmentCreatedAt) >= start;
    });
  });
  readonly pendingNotifications = computed(() => this.visibleNotifications()
    .filter((notification) => notification.status === 'pending')
    .sort((first, second) => second.detectedAt.localeCompare(first.detectedAt)));
  readonly pendingCount = computed(() => this.pendingNotifications().length);
  readonly isChecking = signal(false);
  readonly lastCheckedAt = signal('');
  readonly checkErrors = signal<string[]>([]);

  constructor() {
    effect(() => this.writeStorage(NOTIFICATIONS_KEY, this.notifications()));
    effect(() => this.writeStorage(ACTIONS_KEY, this.actions()));

    this.checkRequests.pipe(
      exhaustMap(() => this.runAudit()),
      takeUntilDestroyed(),
    ).subscribe();
  }

  checkNow(): void {
    if (!isPlatformBrowser(this.platformId) || !this.auth.hasRole('admin')) return;
    this.checkRequests.next();
  }

  checkAccountNow(accountNumber: string): Observable<ShipmentAllowanceCheck> {
    return defer(() => {
      const user = this.auth.currentUser();
      const sessionAccount = user?.accountNumber?.trim();
      if (!isPlatformBrowser(this.platformId) || user?.role !== 'customer'
        || !sessionAccount || this.normalizeAccount(sessionAccount) !== this.normalizeAccount(accountNumber)
        || !user.apiUserId || !user.apiUserPassword) return of({ success: false } as const);

      return this.scanAccount(sessionAccount, user.apiUserId, user.apiUserPassword).pipe(
        map((response): ShipmentAllowanceCheck => {
          if (this.auth.currentUser() !== user) return { success: false };
          const accountKey = this.normalizeAccount(sessionAccount);
          const shipments = this.readManifestRows(response).filter((shipment) =>
            this.normalizeAccount(shipment.CustCode) === accountKey,
          );
          const result = this.buildAccountScan(sessionAccount, shipments);
          this.applyScanResults([result]);
          return { success: true, externalShipmentsCounted: result.externalShipmentsCounted };
        }),
        catchError(() => of({ success: false } as const)),
      );
    });
  }

  getPackagesForAccount(accountNumber: string) {
    return this.adminData.getPackagesForAccount(accountNumber);
  }

  addAwbToPackage(notificationId: string, packageId: number, note = ''): boolean {
    if (!this.auth.hasRole('admin')) return false;
    const notification = this.findPending(notificationId, 'api-awb-not-in-package');
    if (!notification) return false;
    const usageBefore = this.packageUsage(packageId);

    const added = this.adminData.assignAuditedShipmentToPackage(
      notification.accountNumber,
      packageId,
      notification.awbNumber,
      this.billTimestamp(notification.shipmentCreatedAt || notification.awbDate),
    );
    if (!added) return false;

    this.resolveNotification(notification, 'added-to-package', packageId, note, this.packageUsage(packageId) - usageBefore);
    return true;
  }

  removeAwbFromPackage(notificationId: string, note = ''): boolean {
    if (!this.auth.hasRole('admin')) return false;
    const notification = this.findPending(notificationId, 'package-awb-not-in-api');
    if (!notification?.sourcePackageId) return false;
    const usageBefore = this.packageUsage(notification.sourcePackageId);

    const removed = this.adminData.removeAuditedShipmentFromPackage(
      notification.accountNumber,
      notification.sourcePackageId,
      notification.awbNumber,
    );
    if (!removed) return false;

    this.resolveNotification(notification, 'removed-from-package', notification.sourcePackageId, note,
      this.packageUsage(notification.sourcePackageId) - usageBefore);
    return true;
  }

  ignoreNotification(notificationId: string, note = ''): void {
    if (!this.auth.hasRole('admin')) return;
    const notification = this.notifications().find((entry) => entry.id === notificationId && entry.status === 'pending');
    if (notification) this.resolveNotification(notification, 'ignored', undefined, note);
  }

  private packageUsage(packageId: number): number {
    return this.adminData.packages().find((entry) => entry.id === packageId)?.usedShipments ?? 0;
  }

  private runAudit() {
    const session = this.auth.currentUser();
    this.isChecking.set(true);
    this.checkErrors.set([]);
    const accounts = this.adminData.customers().filter((customer) =>
      this.adminData.getPackagesForAccount(customer.accountNumber).length > 0,
    );

    if (accounts.length === 0) {
      this.isChecking.set(false);
      this.lastCheckedAt.set(this.localTimestamp());
      return EMPTY;
    }

    const windows = accounts.flatMap(({ accountNumber }) => {
      const start = this.getAuditStart(this.adminData.getPackagesForAccount(accountNumber));
      return Number.isFinite(start) ? [{ accountNumber, dateFrom: this.sqlTimestamp(new Date(start)) }] : [];
    });
    if (!windows.length) {
      this.isChecking.set(false);
      this.lastCheckedAt.set(this.localTimestamp());
      this.checkErrors.set(['Could not determine when the account packages started.']);
      return EMPTY;
    }

    const to = new Date();
    const dateToExclusive = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    return this.searchQuery.searchAllAccountShipments(
      windows,
      this.sqlTimestamp(dateToExclusive),
    ).pipe(
      timeout(20_000),
      filter(() => this.auth.currentUser() === session),
      map((response) => this.buildAccountScans(accounts.map((customer) => customer.accountNumber), response)),
      catchError((error: unknown) => of(accounts.map<AccountScanResult>((customer) => ({
        accountNumber: customer.accountNumber,
        success: false,
        notifications: [],
        error: this.errorMessage(error),
      })))),
      filter(() => this.auth.currentUser() === session),
      tap((results) => this.applyScanResults(results)),
      finalize(() => this.isChecking.set(false)),
    );
  }

  private scanAccount(accountNumber: string, userId: string, userPwd: string): Observable<SearchQueryResponse> {
    const packageStart = this.getAuditStart(this.adminData.getPackagesForAccount(accountNumber));
    if (!Number.isFinite(packageStart)) return throwError(() => new Error('Could not determine when the account package started.'));

    const from = new Date(packageStart);
    const to = new Date();
    const dateToExclusive = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    return this.searchQuery.searchAccountShipments(
      userId,
      userPwd,
      accountNumber,
      this.sqlTimestamp(from),
      this.sqlTimestamp(dateToExclusive),
    ).pipe(
      timeout(20_000),
    );
  }

  private getAuditStart(packages: readonly CustomerPackageRecord[]): number {
    let oldestOpenStart = Infinity;
    let latestStart = -Infinity;
    for (const entry of packages) {
      if (entry.archived) continue;
      const start = this.parseTimestamp(entry.createdAt);
      if (!Number.isFinite(start)) continue;
      latestStart = Math.max(latestStart, start);
      if (entry.isActive && entry.usedShipments < entry.shipmentLimit) {
        oldestOpenStart = Math.min(oldestOpenStart, start);
      }
    }
    return Number.isFinite(oldestOpenStart) ? oldestOpenStart : latestStart;
  }

  private buildAccountScan(accountNumber: string, apiShipments: SearchQueryAwb[]): Extract<AccountScanResult, { success: true }> {
    const customerPackages = this.adminData.getPackagesForAccount(accountNumber);
    const start = this.getAuditStart(customerPackages);
    if (!Number.isFinite(start)) throw new Error('Could not determine when the account package started.');

    const chronologicalShipments = apiShipments.map((shipment) => {
      const createdAt = this.parseTimestamp(shipment.ShipmentCreatedAt);
      if (!Number.isFinite(createdAt)) throw new Error('Shipment creation time is missing or invalid.');
      return { shipment, createdAt };
    }).filter(({ createdAt }) => createdAt >= start)
      .sort((first, second) => first.createdAt - second.createdAt);

    const storedPackageBills = customerPackages.flatMap((customerPackage) =>
      this.adminData.getPackageBillRecords(customerPackage.id)
        .flatMap((bill, billIndex) => bill && typeof bill === 'object'
          ? [{ bill, billIndex, packageId: customerPackage.id, packageStart: this.parseTimestamp(customerPackage.createdAt) }]
          : []),
    );
    this.fillUnambiguousManifestMatches(accountNumber, chronologicalShipments.map(({ shipment }) => shipment), storedPackageBills, start);

    const packageBills = customerPackages.flatMap((customerPackage) =>
      this.adminData.getPackageBills(customerPackage.id).map((bill) => ({
        bill,
        packageId: customerPackage.id,
      })),
    );
    const localAwbs = new Set(packageBills.map(({ bill }) => this.normalizeAwb(bill.awbNumber)));
    const apiAwbs = new Set(chronologicalShipments.map(({ shipment }) => this.normalizeAwb(shipment.BookingRefNo)));
    const detectedAt = this.localTimestamp();
    const notifications: ShipmentAuditNotification[] = [];
    let externalShipmentsCounted = 0;

    for (const { shipment } of chronologicalShipments) {
      const awbNumber = String(shipment.BookingRefNo ?? '').trim();
      if (!awbNumber || localAwbs.has(this.normalizeAwb(awbNumber))) continue;
      if (this.hasExplicitAuditDecision(accountNumber, awbNumber)) continue;

      const assignment = this.adminData.assignExternalShipmentToEligiblePackage(
        accountNumber,
        awbNumber,
        this.billTimestamp(shipment.ShipmentCreatedAt ?? ''),
      );
      if (assignment) {
        localAwbs.add(this.normalizeAwb(awbNumber));
        externalShipmentsCounted += assignment.usageChange;
        this.recordExternalAutoAssignment(accountNumber, awbNumber, assignment.packageId, shipment, assignment.usageChange);
        continue;
      }

      notifications.push({
        id: this.notificationId(accountNumber, 'api-awb-not-in-package', awbNumber),
        accountNumber,
        issue: 'api-awb-not-in-package',
        awbNumber,
        awbDate: shipment.PickupReadyDate ?? '',
        shipmentCreatedAt: shipment.ShipmentCreatedAt ?? '',
        senderName: shipment.SendersName ?? '',
        origin: shipment.Origin ?? '',
        pieces: Number(shipment.NoofPieces) || 0,
        weight: Number(shipment.ShipmentWeight) || 0,
        shipperReference: shipment.ShipperRef ?? '',
        detectedAt,
        status: 'pending',
      });
    }

    const staleLocalCutoff = Date.now() - LOCAL_BILL_GRACE_MS;
    for (const { bill, packageId } of packageBills) {
      const awbNumber = bill.awbNumber.trim();
      if (!awbNumber || apiAwbs.has(this.normalizeAwb(awbNumber))) continue;
      const timestamp = this.parseTimestamp(bill.createdAt);
      if (!Number.isFinite(timestamp) || timestamp < start || timestamp > staleLocalCutoff) continue;

      notifications.push({
        id: this.notificationId(accountNumber, 'package-awb-not-in-api', awbNumber),
        accountNumber,
        issue: 'package-awb-not-in-api',
        awbNumber,
        awbDate: this.dateForDisplay(bill.createdAt),
        senderName: '',
        origin: '',
        pieces: 0,
        weight: 0,
        shipperReference: '',
        sourcePackageId: packageId,
        detectedAt,
        status: 'pending',
      });
    }

    return { accountNumber, success: true, notifications, externalShipmentsCounted };
  }

  private buildAccountScans(accountNumbers: string[], response: SearchQueryResponse): AccountScanResult[] {
    const shipmentsByAccount = new Map<string, SearchQueryAwb[]>();
    for (const shipment of this.readManifestRows(response)) {
      const key = this.normalizeAccount(shipment.CustCode);
      const accountShipments = shipmentsByAccount.get(key) ?? [];
      accountShipments.push(shipment);
      shipmentsByAccount.set(key, accountShipments);
    }

    return accountNumbers.map((accountNumber) => {
      try {
        return this.buildAccountScan(accountNumber, shipmentsByAccount.get(this.normalizeAccount(accountNumber)) ?? []);
      } catch (error) {
        return {
          accountNumber,
          success: false,
          notifications: [],
          error: this.errorMessage(error),
        };
      }
    });
  }

  private readManifestRows(response: SearchQueryResponse): SearchQueryAwb[] {
    const description = response.Description?.trim() ?? '';
    if (/^(?:records not found|no records(?: found)?|no data(?: found)?)\.?$/i.test(description)) return [];
    if (String(response.Code).trim() !== '1' || description.toUpperCase() !== 'SUCCESS') {
      throw new Error('Could not read the shipment list.');
    }

    if (typeof response.JasonString !== 'string') throw new Error('Could not read the shipment list.');
    const rows: unknown = JSON.parse(response.JasonString.trim() || '[]');
    if (!Array.isArray(rows)) throw new Error('Could not read the shipment list.');
    return rows.map((row: unknown) => {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) throw new Error('Shipment details are incomplete.');
      const shipment = this.normalizeManifestShipment(row as Record<string, unknown>);
      if (!shipment.BookingRefNo || !shipment.CustCode) throw new Error('Shipment details are incomplete.');
      return shipment;
    });
  }

  private fillUnambiguousManifestMatches(
    accountNumber: string,
    apiShipments: SearchQueryAwb[],
    storedPackageBills: Array<{
      bill: { awbNumber: string; createdAt: string }; billIndex: number; packageId: number; packageStart: number;
    }>,
    auditStart: number,
  ): void {
    const recordedAwbs = new Set(storedPackageBills
      .map(({ bill }) => this.normalizeAwb(bill.awbNumber))
      .filter(Boolean));
    const unmatchedShipments = apiShipments.filter((shipment) =>
      !recordedAwbs.has(this.normalizeAwb(shipment.BookingRefNo)),
    );
    const blankSlots = storedPackageBills.filter(({ bill }) => !this.normalizeAwb(bill.awbNumber));
    const slotCandidates = blankSlots.map((slot) => {
      const localCreatedAt = this.parseTimestamp(slot.bill.createdAt);
      const shipments = localCreatedAt >= auditStart
        ? unmatchedShipments.filter((shipment) => {
          const manifestCreatedAt = this.parseTimestamp(shipment.ShipmentCreatedAt ?? '');
          return manifestCreatedAt >= slot.packageStart
            && Math.abs(manifestCreatedAt - localCreatedAt) <= MANIFEST_MATCH_WINDOW_MS;
        })
        : [];
      return { slot, shipments };
    });

    for (const candidate of slotCandidates) {
      if (candidate.shipments.length !== 1) continue;
      const [shipment] = candidate.shipments;
      const matchingSlots = slotCandidates.filter((other) =>
        other.shipments.some((match) => this.normalizeAwb(match.BookingRefNo) === this.normalizeAwb(shipment.BookingRefNo)),
      );
      if (matchingSlots.length !== 1) continue;

      const awbNumber = shipment.BookingRefNo.trim();
      const matched = this.adminData.fillBlankAuditedShipmentToPackage(
        accountNumber,
        candidate.slot.packageId,
        awbNumber,
        this.billTimestamp(shipment.ShipmentCreatedAt ?? shipment.PickupReadyDate ?? ''),
        candidate.slot.billIndex,
      );
      if (matched) this.recordManifestMatch(accountNumber, awbNumber, candidate.slot.packageId, shipment);
    }
  }

  private recordManifestMatch(
    accountNumber: string,
    awbNumber: string,
    packageId: number,
    shipment: SearchQueryAwb,
  ): void {
    const actedAt = this.localTimestamp();
    const notificationId = this.notificationId(accountNumber, 'api-awb-not-in-package', awbNumber);
    this.actions.update((actions) => [{
      id: `${notificationId}:matched:${actedAt}`,
      notificationId,
      accountNumber,
      awbNumber,
      action: 'matched-from-manifest',
      issue: 'api-awb-not-in-package',
      packageId,
      awbDate: shipment.PickupReadyDate,
      shipmentCreatedAt: shipment.ShipmentCreatedAt,
      senderName: shipment.SendersName,
      origin: shipment.Origin,
      pieces: Number(shipment.NoofPieces) || 0,
      weight: Number(shipment.ShipmentWeight) || 0,
      shipperReference: shipment.ShipperRef,
      note: 'This shipment was matched with its saved package entry using the shipment creation time.',
      actedAt,
    }, ...actions]);
  }

  private recordExternalAutoAssignment(
    accountNumber: string,
    awbNumber: string,
    packageId: number,
    shipment: SearchQueryAwb,
    usageChange: number,
  ): void {
    const actedAt = this.localTimestamp();
    const notificationId = this.notificationId(accountNumber, 'api-awb-not-in-package', awbNumber);
    if (this.actions().some((action) => action.notificationId === notificationId
      && action.action === 'external-awb-auto-assigned')) return;

    this.actions.update((actions) => [{
      id: `${notificationId}:external-auto:${actedAt}`,
      notificationId,
      accountNumber,
      awbNumber,
      action: 'external-awb-auto-assigned',
      issue: 'api-awb-not-in-package',
      packageId,
      usageChange,
      awbDate: shipment.PickupReadyDate,
      shipmentCreatedAt: shipment.ShipmentCreatedAt,
      senderName: shipment.SendersName,
      origin: shipment.Origin,
      pieces: Number(shipment.NoofPieces) || 0,
      weight: Number(shipment.ShipmentWeight) || 0,
      shipperReference: shipment.ShipperRef,
      note: 'This shipment was created outside the portal after the package started, so it was added to the oldest active package with shipments available.',
      actedAt,
    }, ...actions]);
  }

  private hasExplicitAuditDecision(accountNumber: string, awbNumber: string): boolean {
    const normalizedAccount = this.normalizeAccount(accountNumber);
    const normalizedAwb = this.normalizeAwb(awbNumber);
    const latestAction = this.actions()
      .filter((action) => this.normalizeAccount(action.accountNumber) === normalizedAccount
        && this.normalizeAwb(action.awbNumber) === normalizedAwb)
      .sort((first, second) => second.actedAt.localeCompare(first.actedAt))[0];
    return latestAction?.action === 'removed-from-package' || latestAction?.action === 'ignored';
  }

  private normalizeManifestShipment(shipment: Record<string, unknown>): SearchQueryAwb {
    const field = (...names: string[]): string => {
      const wantedNames = new Set(names.map((name) => name.toLowerCase()));
      const value = Object.entries(shipment).find(([name]) => wantedNames.has(name.trim().toLowerCase()))?.[1];
      return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    };

    return {
      BookingRefNo: field('BookingRefNo', 'AWBNo', 'AwbNo', 'AWBNO'),
      PickupReadyDate: field('PickupReadyDate', 'BillDate'),
      ShipmentCreatedAt: field('ShipmentCreatedAt', 'CrDt', 'CreatedAt'),
      SendersName: field('SendersName', 'Consignee'),
      CustCode: field('CustCode', 'AccountNo'),
      Origin: field('Origin', 'Destination'),
      NoofPieces: field('NoofPieces'),
      ShipmentWeight: field('ShipmentWeight', 'Weight'),
      ShipperRef: field('ShipperRef'),
    };
  }

  private applyScanResults(results: AccountScanResult[]): void {
    const successfulAccounts = new Set(results.filter((result) => result.success)
      .map((result) => this.normalizeAccount(result.accountNumber)));
    const byId = new Map(this.notifications().map((notification) => [notification.id, notification]));
    const currentIds = new Set<string>();

    for (const result of results) {
      if (!result.success) continue;
      for (const notification of result.notifications) {
        currentIds.add(notification.id);
        const previous = byId.get(notification.id);
        if (!previous || previous.status === 'resolved') byId.set(notification.id, notification);
      }
    }

    const now = this.localTimestamp();
    const reconciled = Array.from(byId.values()).map((notification) => {
      if (notification.status !== 'pending'
        || !successfulAccounts.has(this.normalizeAccount(notification.accountNumber))
        || currentIds.has(notification.id)) return notification;
      return { ...notification, status: 'resolved' as const, resolvedAt: now };
    });

    this.notifications.set(reconciled);
    this.checkErrors.set(results.filter((result) => !result.success)
      .map((result) => `${result.accountNumber}: ${result.error || 'Could not check this account.'}`));
    this.lastCheckedAt.set(now);
  }

  private findPending(notificationId: string, issue: ShipmentAuditIssue): ShipmentAuditNotification | null {
    return this.notifications().find((notification) =>
      notification.id === notificationId && notification.status === 'pending' && notification.issue === issue,
    ) ?? null;
  }

  private resolveNotification(
    notification: ShipmentAuditNotification,
    action: Exclude<ShipmentAuditAction['action'], 'matched-from-manifest' | 'external-awb-auto-assigned'>,
    packageId?: number,
    note = '',
    usageChange?: number,
  ): void {
    const actedAt = this.localTimestamp();
    this.notifications.update((notifications) => notifications.map((entry) => entry.id === notification.id
      ? { ...entry, status: action, resolvedAt: actedAt, packageId: packageId ?? entry.packageId }
      : entry));
    this.actions.update((actions) => [{
      id: `${notification.id}:${actedAt}`,
      notificationId: notification.id,
      accountNumber: notification.accountNumber,
      awbNumber: notification.awbNumber,
      action,
      issue: notification.issue,
      packageId,
      sourcePackageId: notification.sourcePackageId,
      usageChange,
      awbDate: notification.awbDate,
      shipmentCreatedAt: notification.shipmentCreatedAt,
      senderName: notification.senderName,
      origin: notification.origin,
      pieces: notification.pieces,
      weight: notification.weight,
      shipperReference: notification.shipperReference,
      note: note.trim(),
      actedAt,
    }, ...actions]);
  }

  private normalizeAwb(awbNumber: string | number | null | undefined): string {
    return String(awbNumber ?? '').trim().toUpperCase();
  }

  private normalizeAccount(accountNumber: string): string {
    return accountNumber.trim().toUpperCase();
  }

  private notificationId(accountNumber: string, issue: ShipmentAuditIssue, awbNumber: string): string {
    return `${this.normalizeAccount(accountNumber)}:${issue}:${this.normalizeAwb(awbNumber)}`;
  }

  private billTimestamp(value: string): string {
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (match) return `${match[3]}-${match[2]}-${match[1]}T00:00:00`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00`;
    const date = new Date(value.replace(' ', 'T'));
    return Number.isFinite(date.getTime()) ? this.formatLocalTimestamp(date) : this.localTimestamp();
  }

  private dateForDisplay(value: string): string {
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : value.slice(0, 10);
  }

  private parseTimestamp(value: string | null | undefined): number {
    if (typeof value !== 'string' || !value.trim()) return Number.NaN;
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const normalized = match
      ? `${match[3]}-${match[2]}-${match[1]}T00:00:00`
      : /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value.replace(' ', 'T');
    return new Date(normalized).getTime();
  }

  private sqlTimestamp(date: Date): string {
    return this.formatLocalTimestamp(date).replace('T', ' ');
  }

  private localTimestamp(): string {
    return this.formatLocalTimestamp(new Date());
  }

  private formatLocalTimestamp(date: Date): string {
    const datePart = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    const timePart = [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');
    return `${datePart}T${timePart}.${String(date.getMilliseconds()).padStart(3, '0')}`;
  }

  private errorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401 || error.status === 403) return 'The shipment service did not allow access.';
      return 'The shipment service is temporarily unavailable.';
    }
    return 'The shipment list could not be verified.';
  }

  private readStorage<T>(key: string, fallback: T): T {
    if (!isPlatformBrowser(this.platformId)) return fallback;
    const rawValue = this.document.defaultView?.localStorage.getItem(key);
    if (!rawValue) return fallback;
    try {
      return JSON.parse(rawValue) as T;
    } catch {
      return fallback;
    }
  }

  private writeStorage<T>(key: string, value: T): void {
    if (isPlatformBrowser(this.platformId)) {
      this.document.defaultView?.localStorage.setItem(key, JSON.stringify(value));
    }
  }
}
