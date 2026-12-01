import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PackageBillsDialog } from '../../../shared/components/package-bills-dialog/package-bills-dialog';
import { AdminDataService } from '../../shared/services/admin-data.service';
import { ShipmentAuditService } from '../../shared/services/shipment-audit.service';

@Component({
  imports: [FormsModule, RouterLink, PackageBillsDialog],
  selector: 'app-dashboard',
  styleUrl: './dashboard.css',
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  protected readonly data = inject(AdminDataService);
  protected readonly shipmentAudit = inject(ShipmentAuditService);
  protected readonly searchTerm = signal('');
  protected readonly selectedCustomerId = signal<number | null>(null);
  protected readonly shipmentLimit = signal(10);
  protected readonly packageError = signal('');
  protected readonly canAddPackage = computed(() =>
    this.selectedCustomerId() !== null && Number.isSafeInteger(this.shipmentLimit()) && this.shipmentLimit() > 0,
  );
  protected readonly selectedPackage = signal<{ id: number; title: string } | null>(null);
  protected readonly shipmentBills = computed(() => {
    const selected = this.selectedPackage();
    return selected ? this.data.getPackageBills(selected.id) : [];
  });

  protected readonly recentPackages = computed(() => this.data.packages()
    .slice()
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt) || second.id - first.id)
    .map((customerPackage) => ({
      ...customerPackage,
      accountNumber: this.data.customers().find((customer) => customer.id === customerPackage.customerId)?.accountNumber ?? 'Unknown account',
    })));

  protected readonly filteredPackages = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    return this.recentPackages()
      .filter((entry) => !term || entry.accountNumber.toLowerCase().includes(term))
      .slice(0, 20);
  });

  protected readonly totalCustomers = computed(() => this.data.customers().length);
  protected readonly activePackages = computed(() => this.data.packages().filter((entry) =>
    entry.isActive && !entry.archived && entry.usedShipments < entry.shipmentLimit,
  ).length);
  protected readonly inactiveCustomers = computed(() => this.data.customers().filter((customer) => !customer.isActive).length);
  protected readonly totalPackages = computed(() => this.data.packages().length);

  protected progress(shipmentLimit: number, usedShipments: number): number {
    return Math.min(100, Math.round((usedShipments / shipmentLimit) * 100));
  }

  protected isCompleted(shipmentLimit: number, usedShipments: number): boolean {
    return usedShipments >= shipmentLimit;
  }

  protected openPackageBills(packageId: number, accountNumber: string): void {
    this.selectedPackage.set({ id: packageId, title: 'Package for ' + accountNumber });
  }

  protected closePackageBills(): void {
    this.selectedPackage.set(null);
  }

  protected addPackage(dialog: HTMLDialogElement): void {
    const customerId = this.selectedCustomerId();
    const limit = Number(this.shipmentLimit());
    if (!customerId || !this.canAddPackage()) return;
    if (!this.data.addPackage(customerId, limit)) {
      this.packageError.set('The allowance could not be added. Check the account and shipment limit.');
      return;
    }
    this.packageError.set('');
    this.selectedCustomerId.set(null);
    this.shipmentLimit.set(10);
    dialog.close();
  }

  protected formatDate(date: string): string {
    const datePart = date.slice(0, 10);
    const parsed = new Date(`${datePart}T00:00:00`);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed)
      : '—';
  }

}
