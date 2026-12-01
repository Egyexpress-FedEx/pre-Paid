import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { ShipmentBillRecord } from '../../../Admin/shared/models/package.model';

const billDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
});

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-package-bills-dialog',
  styleUrl: './package-bills-dialog.css',
  templateUrl: './package-bills-dialog.html',
})
export class PackageBillsDialog {
  readonly isOpen = input(false);
  readonly packageTitle = input('Package');
  readonly bills = input<ShipmentBillRecord[]>([]);
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly pageSize = 10;
  private readonly page = signal(1);
  protected readonly search = signal('');
  protected readonly matchingBills = computed(() => {
    const query = this.search().trim().toUpperCase();
    return query ? this.bills().filter((bill) => bill.awbNumber.toUpperCase().includes(query)) : this.bills();
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.matchingBills().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly pageBills = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize;
    return this.matchingBills().slice(start, start + this.pageSize);
  });

  constructor() {
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.isOpen() && !dialog.open) dialog.showModal();
      if (!this.isOpen() && dialog.open) dialog.close();
    });
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.page.set(1);
  }

  protected goToPage(page: number): void {
    if (page >= 1 && page <= this.pageCount()) this.page.set(page);
  }

  protected formatDate(date: string): string {
    const parsedDate = new Date(date.slice(0, 10) + 'T00:00:00Z');
    return Number.isFinite(parsedDate.getTime()) ? billDateFormat.format(parsedDate) : '—';
  }
}
