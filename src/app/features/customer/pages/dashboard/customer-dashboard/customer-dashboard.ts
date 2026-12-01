import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PackageBillsDialog } from '../../../../../shared/components/package-bills-dialog/package-bills-dialog';
import { CustomerPackageView, CustomerState } from '../../../../../shared/state/customer.state';
import { AdminDataService } from '../../../../../Admin/shared/services/admin-data.service';

type PackageFilter = 'All' | CustomerPackageView['status'];

const packageDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
});

@Component({
  imports: [PackageBillsDialog, RouterLink],
  selector: 'app-customer-dashboard',
  styleUrl: './customer-dashboard.css',
  templateUrl: './customer-dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerDashboard {
  protected readonly customerState = inject(CustomerState);
  private readonly data = inject(AdminDataService);
  private readonly pageSize = 10;
  private readonly page = signal(1);
  protected readonly packageFilter = signal<PackageFilter>('All');
  protected readonly selectedPackage = signal<CustomerPackageView | null>(null);

  protected readonly packageCounts = computed(() => {
    const packages = this.customerState.customerPackages();
    const counts: Record<PackageFilter, number> = { All: packages.length, Active: 0, Closed: 0, Inactive: 0 };
    for (const entry of packages) counts[entry.status] += 1;
    return counts;
  });
  protected readonly statusFilters: readonly PackageFilter[] = ['All', 'Active', 'Closed', 'Inactive'];
  private readonly newestPackages = computed(() => this.customerState.customerPackages().slice().reverse());
  protected readonly filteredPackages = computed(() => {
    const packages = this.newestPackages();
    const status = this.packageFilter();
    return status === 'All' ? packages : packages.filter((entry) => entry.status === status);
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredPackages().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly firstIndex = computed(() => (this.currentPage() - 1) * this.pageSize);
  protected readonly pagePackages = computed(() =>
    this.filteredPackages().slice(this.firstIndex(), this.firstIndex() + this.pageSize)
      .map((entry) => ({ ...entry, displayDate: this.formatDate(entry.createdAt) })),
  );

  protected readonly shipmentBills = computed(() => {
    const selected = this.selectedPackage();
    return selected ? this.data.getPackageBills(selected.id)
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt)) : [];
  });

  protected setFilter(status: PackageFilter): void {
    this.packageFilter.set(status);
    this.page.set(1);
  }

  protected goToPage(page: number): void {
    if (page >= 1 && page <= this.pageCount()) this.page.set(page);
  }

  protected openPackage(customerPackage: CustomerPackageView, row: HTMLTableRowElement): void {
    row.querySelector('button')?.focus({ preventScroll: true });
    this.selectedPackage.set(customerPackage);
  }

  protected closePackage(): void {
    this.selectedPackage.set(null);
  }

  private formatDate(date: string): string {
    const value = new Date(date.slice(0, 10) + 'T00:00:00Z');
    return Number.isFinite(value.getTime()) ? packageDateFormat.format(value) : '—';
  }
}
