import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerPackageRecord } from '../../shared/models/package.model';
import { AdminDataService } from '../../shared/services/admin-data.service';

type PackageStatus = 'Active' | 'Inactive' | 'Closed' | 'Renewed';

@Component({
  imports: [FormsModule],
  selector: 'app-packeges',
  styleUrl: '../../shared/styles/admin-register.css',
  templateUrl: './packeges.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Packeges {
  protected readonly data = inject(AdminDataService);
  protected readonly searchTerm = signal('');
  protected readonly selectedCustomerId = signal<number | null>(null);
  protected readonly shipmentLimit = signal(10);
  protected readonly statusFilter = signal<PackageStatus | 'All'>('All');
  protected readonly formError = signal('');

  private readonly packageRows = computed(() => {
    const accounts = new Map(this.data.customers().map((customer) => [customer.id, customer.accountNumber]));
    const numbers = new Map<number, number>();
    return [...this.data.packages()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
      .map((record) => {
        const number = (numbers.get(record.customerId) ?? 0) + 1;
        numbers.set(record.customerId, number);
        return {
          ...record,
          label: 'Package ' + number,
          accountNumber: accounts.get(record.customerId) ?? '',
          status: this.packageStatus(record),
        };
      }).reverse();
  });

  protected readonly statusOptions = computed(() => {
    const counts: Record<PackageStatus, number> = { Active: 0, Inactive: 0, Closed: 0, Renewed: 0 };
    for (const row of this.packageRows()) counts[row.status] += 1;
    return [
      { label: 'All', count: this.packageRows().length },
      { label: 'Active', count: counts.Active },
      { label: 'Inactive', count: counts.Inactive },
      { label: 'Closed', count: counts.Closed },
      { label: 'Renewed', count: counts.Renewed },
    ] as const;
  });

  protected readonly filteredPackages = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    return this.packageRows().filter((row) =>
      (!term || row.accountNumber.toLowerCase().includes(term))
      && (status === 'All' || row.status === status),
    );
  });

  protected clearFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('All');
  }

  protected openAddPackage(dialog: HTMLDialogElement): void {
    this.formError.set('');
    this.selectedCustomerId.set(null);
    this.shipmentLimit.set(10);
    dialog.showModal();
  }

  protected addPackage(dialog: HTMLDialogElement): void {
    const customerId = this.selectedCustomerId();
    const limit = Number(this.shipmentLimit());
    if (!customerId || !Number.isSafeInteger(limit) || limit < 1) {
      this.formError.set('Select an account and enter a whole shipment limit above zero.');
      return;
    }
    if (!this.data.addPackage(customerId, limit)) {
      this.formError.set('Could not add the allowance. Check the selected account and shipment limit.');
      return;
    }
    this.formError.set('');
    this.selectedCustomerId.set(null);
    this.shipmentLimit.set(10);
    dialog.close();
  }

  protected progress(shipmentLimit: number, usedShipments: number): number {
    return shipmentLimit > 0 ? Math.max(0, Math.min(100, Math.round((usedShipments / shipmentLimit) * 100))) : 0;
  }

  protected remaining(shipmentLimit: number, usedShipments: number): number {
    return Math.max(0, shipmentLimit - usedShipments);
  }

  protected isCompleted(shipmentLimit: number, usedShipments: number): boolean {
    return usedShipments >= shipmentLimit;
  }

  protected formatDate(date: string): string {
    const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed)
      : '—';
  }

  private packageStatus(record: CustomerPackageRecord): PackageStatus {
    if (record.archived) return 'Renewed';
    if (this.isCompleted(record.shipmentLimit, record.usedShipments)) return 'Closed';
    return record.isActive ? 'Active' : 'Inactive';
  }
}
