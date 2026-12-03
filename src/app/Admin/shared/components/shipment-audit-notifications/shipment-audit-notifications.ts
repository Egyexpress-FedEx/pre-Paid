import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerPackageRecord } from '../../models/package.model';
import { ShipmentAuditNotification } from '../../models/search-query.model';
import { ShipmentAuditService } from '../../services/shipment-audit.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  selector: 'app-shipment-audit-notifications',
  styleUrl: './shipment-audit-notifications.css',
  templateUrl: './shipment-audit-notifications.html',
})
export class ShipmentAuditNotifications {
  protected readonly audit = inject(ShipmentAuditService);
  protected readonly isOpen = signal(false);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  protected readonly selectedPackageIds = signal<Record<string, number | null>>({});
  protected readonly actionNotes = signal<Record<string, string>>({});
  protected readonly actionError = signal('');

  protected togglePanel(): void {
    this.isOpen.update((open) => !open);
  }

  protected packagesFor(notification: ShipmentAuditNotification): readonly CustomerPackageRecord[] {
    return this.audit.getPackagesForAccount(notification.accountNumber);
  }

  protected selectedPackage(notificationId: string): number | null {
    return this.selectedPackageIds()[notificationId] ?? null;
  }

  protected selectPackage(notificationId: string, value: unknown): void {
    this.actionError.set('');
    const packageId = Number(value);
    this.selectedPackageIds.update((selected) => ({
      ...selected,
      [notificationId]: Number.isInteger(packageId) && packageId > 0 ? packageId : null,
    }));
  }

  protected setNote(notificationId: string, value: string): void {
    this.actionNotes.update((notes) => ({ ...notes, [notificationId]: value }));
  }

  protected addToPackage(notification: ShipmentAuditNotification): void {
    const packageId = this.selectedPackage(notification.id);
    if (packageId === null) return;
    if (this.audit.addAwbToPackage(notification.id, packageId, this.actionNotes()[notification.id] ?? '')) {
      this.clearActionFields(notification.id);
      this.actionError.set('');
    } else {
      this.actionError.set('Could not assign the shipment. Check that the package has room and the shipment has not already been counted.');
    }
  }

  protected removeFromPackage(notification: ShipmentAuditNotification): void {
    if (this.audit.removeAwbFromPackage(notification.id, this.actionNotes()[notification.id] ?? '')) {
      this.clearActionFields(notification.id);
      this.actionError.set('');
    } else {
      this.actionError.set('The shipment could not be removed. Check the account again for the latest details.');
    }
  }

  protected ignore(notification: ShipmentAuditNotification): void {
    this.audit.ignoreNotification(notification.id, this.actionNotes()[notification.id] ?? '');
    this.clearActionFields(notification.id);
    this.actionError.set('');
  }

  protected statusLabel(notification: ShipmentAuditNotification): string {
    return notification.issue === 'api-awb-not-in-package'
      ? 'Shipment not counted in a package'
      : 'Shipment missing from the carrier list';
  }

  protected sourcePackageLabel(notification: ShipmentAuditNotification): string {
    const index = this.packagesFor(notification).findIndex((entry) => entry.id === notification.sourcePackageId);
    return index >= 0 ? 'Package ' + (index + 1) : '';
  }

  protected packageLabel(customerPackage: CustomerPackageRecord, index: number): string {
    const current = Math.min(customerPackage.usedShipments, customerPackage.shipmentLimit);
    const state = customerPackage.archived
      ? 'Renewed'
      : customerPackage.isActive
        ? customerPackage.usedShipments >= customerPackage.shipmentLimit ? 'Full' : 'Active'
        : 'Inactive';
    return `Package ${index + 1} · ${current}/${customerPackage.shipmentLimit} · ${state}`;
  }

  protected formatDate(value: string): string {
    if (!value) return 'Date unavailable';
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const normalized = match ? `${match[3]}-${match[2]}-${match[1]}` : value.slice(0, 10);
    const date = new Date(`${normalized}T00:00:00`);
    if (!Number.isFinite(date.getTime())) return value;
    return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
  }

  protected formatTimestamp(value: string): string {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return this.formatDate(value);
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(date);
  }

  @HostListener('document:keydown.escape')
  protected closePanel(): void {
    if (!this.isOpen()) return;
    this.isOpen.set(false);
    this.trigger()?.nativeElement.focus();
  }

  private clearActionFields(notificationId: string): void {
    this.actionNotes.update((notes) => this.withoutKey(notes, notificationId));
    this.selectedPackageIds.update((selected) => this.withoutKey(selected, notificationId));
  }

  private withoutKey<T>(source: Record<string, T>, key: string): Record<string, T> {
    const copy = { ...source };
    delete copy[key];
    return copy;
  }
}
