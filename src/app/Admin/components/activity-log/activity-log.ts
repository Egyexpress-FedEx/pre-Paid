import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerPackageRecord } from '../../shared/models/package.model';
import { ShipmentAuditAction, ShipmentAuditNotification } from '../../shared/models/search-query.model';
import { AdminDataService } from '../../shared/services/admin-data.service';
import { ShipmentAuditService } from '../../shared/services/shipment-audit.service';

type ActivityTone = 'warning' | 'success' | 'neutral';

interface ActivityRow {
  id: string;
  accountNumber: string;
  awbNumber: string;
  eventAt: string;
  title: string;
  source: string;
  status: string;
  tone: ActivityTone;
  packageId?: number;
  sourcePackageId?: number;
  issue?: string;
  awbDate?: string;
  shipmentCreatedAt?: string;
  senderName?: string;
  origin?: string;
  pieces?: number;
  weight?: number;
  shipperReference?: string;
}

interface ActivityRecord {
  notification?: ShipmentAuditNotification;
  actions: ShipmentAuditAction[];
}

interface ActivityStep {
  id: string;
  at: string;
  title: string;
  source: string;
  summary?: string;
  packageLabel?: string;
  usageChange?: string;
  note?: string;
}

interface ActivityDetail {
  label: string;
  value: string;
}

interface ActivitySection {
  title: string;
  details: ActivityDetail[];
}

@Component({
  selector: 'app-activity-log',
  imports: [FormsModule],
  templateUrl: './activity-log.html',
  styleUrl: './activity-log.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivityLog {
  protected readonly audit = inject(ShipmentAuditService);
  private readonly adminData = inject(AdminDataService);
  protected readonly searchTerm = signal('');
  private readonly selectedId = signal<string | null>(null);
  private readonly detailsDialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailsDialog');

  private readonly notificationsById = computed(() =>
    new Map(this.audit.notifications().map((notification) => [notification.id, notification])),
  );

  private readonly recordsById = computed(() => {
    const records = new Map<string, ActivityRecord>();
    for (const notification of this.audit.visibleNotifications()) {
      records.set(notification.id, { notification, actions: [] });
    }
    for (const action of this.audit.actions()) {
      const id = action.notificationId || action.id;
      const record = records.get(id);
      if (record) record.actions.push(action);
      else records.set(id, { actions: [action] });
    }
    for (const record of records.values()) {
      record.actions.sort((first, second) => second.actedAt.localeCompare(first.actedAt));
    }
    return records;
  });

  protected readonly activityRows = computed<ActivityRow[]>(() => {
    return Array.from(this.recordsById(), ([id, record]) => this.activityRow(id, record))
      .sort((first, second) => second.eventAt.localeCompare(first.eventAt));
  });

  protected readonly selectedRow = computed(() =>
    this.activityRows().find((entry) => entry.id === this.selectedId()) ?? null,
  );

  protected readonly filteredRows = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return this.activityRows();
    return this.activityRows().filter((entry) =>
      entry.accountNumber.toLowerCase().includes(term)
      || entry.awbNumber.toLowerCase().includes(term)
      || entry.title.toLowerCase().includes(term)
      || entry.status.toLowerCase().includes(term),
    );
  });

  protected readonly automaticAssignmentCount = computed(() => this.audit.actions()
    .filter((action) => action.action === 'external-awb-auto-assigned').length);

  protected readonly selectedSummary = computed(() => {
    const entry = this.selectedRow();
    if (!entry || !this.recordsById().get(entry.id)?.notification || !entry.issue) return '';
    return this.issueLabel(entry.issue);
  });

  protected readonly selectedTimeline = computed<ActivityStep[]>(() => {
    const id = this.selectedId();
    const record = id === null ? undefined : this.recordsById().get(id);
    if (!record) return [];
    const { notification, actions } = record;
    const steps: ActivityStep[] = actions.slice().reverse().map((action) => {
      const details = this.actionDetails(action.action);
      return {
        id: action.id,
        at: action.actedAt,
        title: details.title,
        source: details.source,
        summary: this.actionSummary(action, this.notificationsById().get(action.notificationId)),
        packageLabel: this.packageLabel(action.accountNumber, action.packageId),
        usageChange: this.usageChangeLabel(action.usageChange),
        note: details.source === 'Administrator update' ? action.note : undefined,
      };
    });

    if (notification) {
      steps.unshift({
        id: 'opened',
        at: notification.detectedAt,
        title: actions.some((action) => action.actedAt < notification.detectedAt) ? 'Review reopened' : 'Review opened',
        source: 'Account shipment check',
      });
      if (notification.status !== 'pending' && (!actions[0] || actions[0].actedAt < notification.detectedAt)) {
        steps.push({
          id: 'closed',
          at: notification.resolvedAt ?? notification.detectedAt,
          title: this.notificationStatus(notification.status),
          source: notification.status === 'resolved' ? 'Account shipment check' : 'Administrator update',
        });
      }
    }
    return steps.sort((first, second) => first.at.localeCompare(second.at));
  });

  protected readonly selectedDetails = computed<ActivitySection[]>(() => {
    const entry = this.selectedRow();
    if (!entry) return [];

    const packageRecord = entry.packageId
      ? this.adminData.packages().find((customerPackage) => customerPackage.id === entry.packageId)
      : undefined;
    const sections: ActivitySection[] = [
      { title: 'Shipment', details: [
        { label: 'Recipient', value: entry.senderName ?? '' },
        { label: 'Destination', value: entry.origin ?? '' },
        { label: 'Pieces', value: entry.pieces ? String(entry.pieces) : '' },
        { label: 'Weight (kg)', value: entry.weight ? String(entry.weight) : '' },
        { label: 'Shipper reference', value: entry.shipperReference ?? '' },
        { label: 'Shipment created', value: entry.shipmentCreatedAt ? this.formatShipmentTimestamp(entry.shipmentCreatedAt) : '' },
        { label: 'Shipment date', value: entry.awbDate ? this.formatBusinessDate(entry.awbDate) : '' },
      ] },
      { title: 'Package', details: [
        { label: 'Previous package', value: entry.packageId !== entry.sourcePackageId
          ? this.packageLabel(entry.accountNumber, entry.sourcePackageId) : '' },
        ...(packageRecord ? this.packageDetails(packageRecord) : []),
      ] },
    ];

    return sections
      .map((section) => ({ ...section, details: section.details.filter(({ value }) => value.trim()) }))
      .filter((section) => section.details.length > 0);
  });

  protected runAudit(): void {
    this.audit.checkNow();
  }

  protected openDetails(entry: ActivityRow, row: HTMLTableRowElement): void {
    row.querySelector('button')?.focus({ preventScroll: true });
    this.selectedId.set(entry.id);
    this.detailsDialog().nativeElement.showModal();
  }

  protected closeDetails(): void {
    this.selectedId.set(null);
  }

  protected packageLabel(accountNumber: string, packageId?: number): string {
    if (packageId === undefined) return '';
    const index = this.adminData.getPackagesForAccount(accountNumber).findIndex((entry) => entry.id === packageId);
    return index < 0 ? 'Package no longer available' : 'Package ' + (index + 1);
  }

  protected formatTimestamp(value: string): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return value || 'Time unavailable';
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(date);
  }

  protected formatShipmentTimestamp(value: string): string {
    const date = new Date(value.replace(' ', 'T'));
    if (!Number.isFinite(date.getTime())) return value;
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).format(date);
  }

  private formatBusinessDate(value: string): string {
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const date = match
      ? new Date(match[3] + '-' + match[2] + '-' + match[1] + 'T00:00:00')
      : new Date(value);
    if (!Number.isFinite(date.getTime())) return value;
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    }).format(date);
  }

  private activityRow(id: string, { notification, actions }: ActivityRecord): ActivityRow {
    const latest = actions[0];
    if (latest && (!notification || (notification.status !== 'pending' && latest.actedAt >= notification.detectedAt))) {
      const notificationTitle = notification ? this.notificationTitle(notification.issue) : undefined;
      return this.actionRow(id, latest, notificationTitle);
    }
    if (notification) return this.notificationRow(notification);
    throw new Error('Expected a shipment review or action.');
  }

  private notificationTitle(issue: ShipmentAuditNotification['issue']): string {
    return issue === 'api-awb-not-in-package'
      ? 'Shipment found outside the portal'
      : 'Package shipment missing from account records';
  }

  private notificationRow(notification: ShipmentAuditNotification): ActivityRow {
    const needsReview = notification.status === 'pending';
    return {
      id: notification.id,
      accountNumber: notification.accountNumber,
      awbNumber: notification.awbNumber,
      eventAt: notification.resolvedAt ?? notification.detectedAt,
      title: this.notificationTitle(notification.issue),
      source: 'Account shipment check',
      status: this.notificationStatus(notification.status),
      tone: needsReview ? 'warning' : notification.status === 'ignored' ? 'neutral' : 'success',
      packageId: notification.packageId ?? notification.sourcePackageId,
      sourcePackageId: notification.sourcePackageId,
      issue: notification.issue,
      awbDate: notification.awbDate,
      shipmentCreatedAt: notification.shipmentCreatedAt,
      senderName: notification.senderName,
      origin: notification.origin,
      pieces: notification.pieces,
      weight: notification.weight,
      shipperReference: notification.shipperReference,
    };
  }

  private actionRow(id: string, action: ShipmentAuditAction, notificationTitle?: string): ActivityRow {
    const details = this.actionDetails(action.action);
    const relatedNotification = this.notificationsById().get(action.notificationId);
    return {
      id,
      accountNumber: action.accountNumber,
      awbNumber: action.awbNumber,
      eventAt: action.actedAt,
      title: notificationTitle ?? details.title,
      source: details.source,
      status: details.status,
      tone: details.tone,
      packageId: action.packageId ?? relatedNotification?.packageId ?? relatedNotification?.sourcePackageId,
      sourcePackageId: action.sourcePackageId ?? relatedNotification?.sourcePackageId,
      issue: action.issue ?? relatedNotification?.issue,
      awbDate: action.awbDate ?? relatedNotification?.awbDate,
      shipmentCreatedAt: action.shipmentCreatedAt ?? relatedNotification?.shipmentCreatedAt,
      senderName: action.senderName ?? relatedNotification?.senderName,
      origin: action.origin ?? relatedNotification?.origin,
      pieces: action.pieces ?? relatedNotification?.pieces,
      weight: action.weight ?? relatedNotification?.weight,
      shipperReference: action.shipperReference ?? relatedNotification?.shipperReference,
    };
  }

  private usageChangeLabel(change?: number): string {
    if (change === undefined) return '';
    if (change === 0) return 'No change in shipments used';
    const amount = Math.abs(change);
    return `${change > 0 ? '+' : '−'}${amount} ${amount === 1 ? 'shipment' : 'shipments'} used`;
  }

  private packageDetails(customerPackage: CustomerPackageRecord): ActivityDetail[] {
    const packageState = customerPackage.archived
      ? 'Renewed'
      : !customerPackage.isActive
        ? 'Inactive'
        : customerPackage.usedShipments >= customerPackage.shipmentLimit ? 'Closed' : 'Active';
    return [
      { label: 'Package started on', value: this.formatShipmentTimestamp(customerPackage.createdAt) },
      { label: 'Package shipment limit', value: String(customerPackage.shipmentLimit) },
      { label: 'Shipments used so far', value: customerPackage.usedShipments + ' of ' + customerPackage.shipmentLimit },
      { label: 'Package status', value: packageState },
    ];
  }

  private issueLabel(issue: string): string {
    return issue === 'api-awb-not-in-package'
      ? 'This shipment appeared on the account but was missing from its package here.'
      : issue === 'package-awb-not-in-api'
        ? 'This shipment was listed in a package but was missing from the account shipment list.'
        : 'A shipment review was opened for this account.';
  }

  private actionSummary(
    action: ShipmentAuditAction,
    relatedNotification?: ShipmentAuditNotification,
  ): string {
    const shipmentCreatedAt = action.shipmentCreatedAt ?? relatedNotification?.shipmentCreatedAt;
    const packageRecord = action.packageId
      ? this.adminData.packages().find((customerPackage) => customerPackage.id === action.packageId)
      : undefined;
    const packageReference = this.packageLabel(action.accountNumber, action.packageId) || 'the package';

    switch (action.action) {
      case 'external-awb-auto-assigned': {
        if (action.usageChange === 0) {
          return 'The AWB number was filled in automatically in ' + packageReference + '. Package usage stayed the same.';
        }
        const createdAt = shipmentCreatedAt
          ? this.formatShipmentTimestamp(shipmentCreatedAt)
          : this.extractLegacyCreationTime(action.note) || 'the recorded shipment time';
        const packageStart = packageRecord ? this.formatShipmentTimestamp(packageRecord.createdAt) : '';
        return 'One shipment was counted in ' + packageReference + ' automatically. The shipment was created on ' + createdAt
          + (packageStart ? ', after the package opened on ' + packageStart : '') + '.';
      }
      case 'matched-from-manifest':
        return 'The shipment number was added to a blank shipment entry already saved in this package. The creation time was used to confirm the match.';
      case 'added-to-package':
        return 'The administrator added the shipment to ' + packageReference + '.';
      case 'removed-from-package':
        return 'The administrator removed the shipment from ' + packageReference + '.';
      case 'ignored':
        return 'The administrator reviewed this item and chose to leave the package shipment count unchanged.';
    }
  }

  private extractLegacyCreationTime(note?: string): string {
    const match = note?.match(/CrDt\s+([\d-]+\s+[\d:.]+)/i);
    return match ? this.formatShipmentTimestamp(match[1]) : '';
  }

  private notificationStatus(status: ShipmentAuditNotification['status']): string {
    switch (status) {
      case 'pending': return 'Needs review';
      case 'added-to-package': return 'Added to package';
      case 'removed-from-package': return 'Removed from package';
      case 'ignored': return 'Ignored';
      case 'resolved': return 'Resolved after account check';
    }
  }

  private actionDetails(action: ShipmentAuditAction['action']): {
    title: string;
    source: string;
    status: string;
    tone: ActivityTone;
  } {
    switch (action) {
      case 'external-awb-auto-assigned':
        return { title: 'Shipment counted automatically', source: 'Automatic account check', status: 'Counted in package', tone: 'success' };
      case 'matched-from-manifest':
        return { title: 'Shipment number added to saved entry', source: 'Automatic account check', status: 'Matched to package', tone: 'success' };
      case 'added-to-package':
        return { title: 'Shipment added to package', source: 'Administrator update', status: 'Added to package', tone: 'success' };
      case 'removed-from-package':
        return { title: 'Shipment removed from package', source: 'Administrator update', status: 'Removed from package', tone: 'success' };
      case 'ignored':
        return { title: 'Review closed without changes', source: 'Administrator update', status: 'Closed without changes', tone: 'neutral' };
    }
  }
}
