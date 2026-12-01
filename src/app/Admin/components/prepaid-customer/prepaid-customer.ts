import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminDataService } from '../../shared/services/admin-data.service';
import { CustomerExcelExportService } from '../../shared/services/customer-excel-export.service';

type CustomerStatusFilter = 'All' | 'Active' | 'Inactive';

@Component({
  imports: [FormsModule],
  selector: 'app-prepaid-customer',
  styleUrl: '../../shared/styles/admin-register.css',
  templateUrl: './prepaid-customer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrepaidCustomer {
  protected readonly data = inject(AdminDataService);
  protected readonly searchTerm = signal('');
  protected readonly accountNumber = signal('');
  protected readonly formError = signal('');
  protected readonly statusFilter = signal<CustomerStatusFilter>('All');
  protected readonly pendingDelete = signal<{ id: number; accountNumber: string } | null>(null);
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');
  protected readonly isDateRangeInvalid = computed(() =>
    !!this.dateFrom() && !!this.dateTo() && this.dateFrom() > this.dateTo(),
  );
  private readonly customerExcelExport = inject(CustomerExcelExportService);

  protected readonly statusOptions = computed(() => {
    const customers = this.data.customers();
    const active = this.data.activeCustomers();
    return [
      { label: 'All', count: customers.length },
      { label: 'Active', count: active },
      { label: 'Inactive', count: customers.length - active },
    ] as const;
  });

  protected readonly hasFilters = computed(() =>
    Boolean(this.searchTerm() || this.dateFrom() || this.dateTo() || this.statusFilter() !== 'All'),
  );

  protected readonly filteredCustomers = computed(() => {
    if (this.isDateRangeInvalid()) return [];
    const term = this.searchTerm().trim().toLowerCase();
    const from = this.dateFrom();
    const to = this.dateTo();
    const status = this.statusFilter();
    return this.data.customers().filter((customer) =>
      (!term || customer.accountNumber.toLowerCase().includes(term))
      && (!from || customer.createdAt.slice(0, 10) >= from)
      && (!to || customer.createdAt.slice(0, 10) <= to)
      && (status === 'All' || customer.isActive === (status === 'Active')),
    );
  });

  protected clearFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('All');
    this.dateFrom.set('');
    this.dateTo.set('');
  }

  protected exportCustomers(): void {
    if (this.isDateRangeInvalid()) return;
    this.customerExcelExport.download(this.filteredCustomers(), this.dateFrom(), this.dateTo());
  }

  protected openAddCustomer(dialog: HTMLDialogElement): void {
    this.accountNumber.set('');
    this.formError.set('');
    dialog.showModal();
  }

  protected addCustomer(dialog: HTMLDialogElement): void {
    const accountNumber = this.accountNumber().trim();
    if (!accountNumber) {
      this.formError.set('Enter an account number.');
      return;
    }
    if (this.data.findCustomerByAccountNumber(accountNumber)) {
      this.formError.set('This account is already registered.');
      return;
    }
    if (!this.data.addCustomer(accountNumber)) {
      this.formError.set('Could not add the customer account.');
      return;
    }
    this.formError.set('');
    this.accountNumber.set('');
    dialog.close();
  }

  protected requestDelete(customerId: number, accountNumber: string, dialog: HTMLDialogElement): void {
    this.pendingDelete.set({ id: customerId, accountNumber });
    dialog.showModal();
  }

  protected confirmDelete(dialog: HTMLDialogElement): void {
    const account = this.pendingDelete();
    if (!account) return;
    this.data.deleteCustomer(account.id);
    dialog.close();
  }

  protected formatDate(date: string): string {
    const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed)
      : '—';
  }
}
