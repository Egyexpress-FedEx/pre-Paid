import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { PackageBillsDialog } from '../../../../../shared/components/package-bills-dialog/package-bills-dialog';
import { CustomerState } from '../../../../../shared/state/customer.state';
import { AdminDataService } from '../../../../../Admin/shared/services/admin-data.service';

@Component({
  imports: [PackageBillsDialog],
  selector: 'app-customer-dashboard',
  styleUrl: './customer-dashboard.css',
  templateUrl: './customer-dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerDashboard {
  protected readonly customerState = inject(CustomerState);
  private readonly data = inject(AdminDataService);
  protected readonly selectedPackage = signal<{ id: number; title: string } | null>(null);
  protected readonly shipmentBills = computed(() => {
    const selected = this.selectedPackage();
    return selected ? this.data.getPackageBills(selected.id) : [];
  });

  protected openPackage(packageId: number, title: string): void {
    this.selectedPackage.set({ id: packageId, title });
  }

  protected closePackage(): void {
    this.selectedPackage.set(null);
  }

  protected formatDate(date: string): string {
    const datePart = date.slice(0, 10);
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(datePart + 'T00:00:00'));
  }
}
