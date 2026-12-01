import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ExcelExportService } from '../../../../shared/services/excel-export.service';
import { CustomerPickupService } from '../../service/customer-pickup.service';
import { PickupLookups } from '../../service/pickup-lookups';
import { cairoClock } from '../pickup/pickup-schedule';
import { PickupBookings } from '../../service/pickup-bookings.store';
import { PickupFilters, PickupSearchStatus } from '../../interface/pickup-list';
import { pickupRows } from './pickup-rows';
type Filters = PickupFilters;

@Component({
  imports: [DatePipe, RouterLink],
  providers: [PickupLookups],
  selector: 'app-pickup-requested',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../pickup-shared.css', './pickup-requested.css'],
  templateUrl: './pickup-requested.html',
})
export class PickupRequested {
  readonly dropdowns = inject(PickupLookups);
  readonly bookings = inject(PickupBookings);
  private readonly api = inject(CustomerPickupService);
  private readonly excelExport = inject(ExcelExportService);
  readonly hasAccount = computed(() => !!this.api.session());
  readonly clientReady = signal(false);
  private readonly destroyRef = inject(DestroyRef);
  readonly copyToast = signal<{ success: boolean; message: string } | null>(null);
  private copyToastTimer?: ReturnType<typeof setTimeout>;
  private readonly route = inject(ActivatedRoute);
  private readonly usesBookingQuery = computed(() => {
    const { from, to, status } = this.filters();
    return !!(from || to || status);
  });
  readonly busy = computed(() =>
    this.usesBookingQuery() ? this.bookings.searchLoading() : this.bookings.loading(),
  );
  readonly loadError = computed(() =>
    this.usesBookingQuery() ? this.bookings.searchError() : this.bookings.error(),
  );
  readonly noticeTitle = signal('');
  readonly noticeText = signal('');
  private readonly noticeDialog = viewChild<ElementRef<HTMLDialogElement>>('noticeDialog');
  private readonly searchAttempt = signal(0);
  private shownNotice = '';
  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.copyToastTimer);
      this.bookings.clearSearch();
    });
    const number = this.route.snapshot.queryParamMap.get('bookingNo');
    if (number) {
      this.bookingSearch.set(number);
      this.filters.set({ from: '', to: '', address: '', number, status: '' });
    }
    afterNextRender(() => {
      this.clientReady.set(true);
      if (!this.hasAccount()) return;
      this.bookings.clearSearch();
      this.dropdowns.loadCities();
      this.dropdowns.loadServices();
      void this.bookings.loadAll();
    });
    effect(() => {
      const dialog = this.noticeDialog()?.nativeElement;
      if (!dialog || this.busy()) return;
      const error = this.loadError();
      if (!error || !this.hasAccount()) {
        this.shownNotice = '';
        return;
      }
      const description = error;
      const key = this.searchAttempt() + ':' + description;
      if (key === this.shownNotice) return;
      this.shownNotice = key;
      this.noticeTitle.set('Unable to load pickups');
      this.noticeText.set(description);
      if (!dialog.open) dialog.showModal?.();
    });
  }
  readonly today = cairoClock().date;
  readonly initialFilters: Filters = {
    from: '',
    to: '',
    address: '',
    number: '',
    status: '',
  };
  readonly filters = signal<Filters>({ ...this.initialFilters });
  readonly draft = signal<Filters>({
    ...this.initialFilters,
    from: this.today,
    to: this.today,
  });
  readonly origin = signal('');
  readonly bookingSearch = signal('');
  readonly page = signal(1);
  readonly pageSize = 20;
  readonly message = signal('');
  readonly exporting = signal(false);
  readonly filterError = signal('');
  readonly filterDialog = viewChild<ElementRef<HTMLDialogElement>>('filterDialog');
  readonly rows = computed(() =>
    pickupRows(this.bookings.bookings(), this.dropdowns.cities(), this.dropdowns.services()),
  );
  private readonly searchedRows = computed(() =>
    pickupRows(
      this.bookings.filteredBookings(),
      this.dropdowns.cities(),
      this.dropdowns.services(),
    ),
  );
  readonly filteredRows = computed(() => {
    if (this.busy() || this.loadError()) return [];
    const f = this.filters();
    const number = f.number.trim().toLowerCase();
    if (this.usesBookingQuery()) {
      return this.searchedRows().filter(
        (row) => !number || row.number.toLowerCase().includes(number),
      );
    }
    const address = f.address.trim().toLowerCase();
    return this.rows().filter(
      (row) =>
        (!number || row.number.toLowerCase().includes(number)) &&
        (!this.origin() || row.cityCode === this.origin()) &&
        (!address || row.receiverNames.some((value) => value.includes(address))),
    );
  });
  readonly visibleRows = computed(() =>
    this.filteredRows().slice((this.page() - 1) * this.pageSize, this.page() * this.pageSize),
  );
  readonly pageCount = computed(() => Math.ceil(this.filteredRows().length / this.pageSize));
  readonly pages = computed(() => {
    const last = this.pageCount();
    const start = Math.max(1, Math.min(this.page() - 2, last - 4));
    return Array.from({ length: Math.min(5, last) }, (_, index) => start + index);
  });
  readonly firstRow = computed(() =>
    this.filteredRows().length ? (this.page() - 1) * this.pageSize + 1 : 0,
  );
  readonly lastRow = computed(() =>
    Math.min(this.page() * this.pageSize, this.filteredRows().length),
  );
  readonly isDefaultView = computed(
    () => JSON.stringify(this.filters()) === JSON.stringify(this.initialFilters) && !this.origin(),
  );

  private hasDetailSearch(filters: Filters): boolean {
    return !!(this.origin() || filters.number.trim() || filters.address.trim() || filters.status);
  }
  readonly draftSearchesAllDates = computed(() => this.hasDetailSearch(this.draft()));

  openFilters(): void {
    const filters = this.filters();
    const today = cairoClock().date;
    this.draft.set(
      !this.hasDetailSearch(filters) && !filters.from && !filters.to
        ? { ...filters, from: today, to: today }
        : { ...filters },
    );
    this.filterError.set('');
    this.filterDialog()?.nativeElement.showModal();
  }
  closeFilters(): void {
    this.filterDialog()?.nativeElement.close?.();
  }
  setDraft(field: keyof Filters, value: string): void {
    if (field === 'status' && !['', 'Collected', 'Pending', 'Verification Pending'].includes(value))
      return;
    this.draft.update((draft) => {
      const next: Filters = { ...draft, [field]: value as PickupSearchStatus };
      return this.hasDetailSearch(next) ? { ...next, from: '', to: '' } : next;
    });
    this.filterError.set('');
  }
  clearDraft(): void {
    const today = cairoClock().date;
    this.draft.set({
      ...this.initialFilters,
      from: this.origin() ? '' : today,
      to: this.origin() ? '' : today,
    });
    this.filterError.set('');
  }
  applyFilters(): void {
    const values = this.draft();
    const draft = this.hasDetailSearch(values) ? { ...values, from: '', to: '' } : values;
    if (!this.hasDetailSearch(draft) && draft.from && draft.to && draft.from > draft.to) {
      this.filterError.set('Date to must be on or after Date from.');
      return;
    }
    this.filters.set({ ...draft });
    this.bookingSearch.set(draft.number);
    this.page.set(1);
    this.message.set('');
    this.closeFilters();
    this.runSearch();
  }
  updateBookingSearch(value: string): void {
    this.bookingSearch.set(value);
    const number = value.trim();
    this.filters.update((filters) => ({
      ...filters,
      number,
      from: '',
      to: '',
    }));
    this.page.set(1);
    this.message.set('');
  }
  searchBooking(): void {
    this.updateBookingSearch(this.bookingSearch());
    this.searchAttempt.update((value) => value + 1);
  }
  clearBookingSearch(): void {
    this.updateBookingSearch('');
  }
  changeOrigin(city: string): void {
    this.origin.set(city);
    if (city) this.filters.update((filters) => ({ ...filters, from: '', to: '' }));
    this.page.set(1);
    this.message.set('');
    this.runSearch();
  }
  viewAll(): void {
    this.bookingSearch.set('');
    this.filters.set({ from: '', to: '', address: '', number: '', status: '' });
    this.origin.set('');
    this.page.set(1);
    this.message.set('');
    this.runSearch();
  }
  private runSearch(): void {
    this.searchAttempt.update((value) => value + 1);
    if (this.usesBookingQuery())
      void this.bookings.searchBookings({ ...this.filters(), number: '' }, this.origin());
    else {
      this.bookings.clearSearch();
      void this.bookings.loadAll();
    }
  }
  async refresh(): Promise<void> {
    this.page.set(1);
    if (this.usesBookingQuery()) {
      this.runSearch();
      return;
    }
    await this.bookings.loadAll(true);
  }
  closeNotice(): void {
    this.noticeDialog()?.nativeElement.close?.();
  }
  goToPage(page: number): void {
    if (page >= 1 && page <= this.pageCount()) this.page.set(page);
  }
  async copyNumber(number: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(number);
      this.showCopyToast(true, number + ' copied to clipboard.');
    } catch {
      this.showCopyToast(false, 'Select the booking number and copy it manually.');
    }
  }
  dismissCopyToast(): void {
    clearTimeout(this.copyToastTimer);
    this.copyToast.set(null);
  }
  private showCopyToast(success: boolean, message: string): void {
    clearTimeout(this.copyToastTimer);
    this.copyToast.set({ success, message });
    this.copyToastTimer = setTimeout(() => this.copyToast.set(null), 3000);
  }
  exportPreview(): void {
    const rows = this.filteredRows();
    if (!rows.length || this.busy() || this.exporting()) return;
    this.exporting.set(true);
    this.message.set('');
    try {
      const dateCell = (date: string): Date | string =>
        date ? new Date(date + 'T00:00:00Z') : '—';
      const headings = [
        'Created date',
        'Pickup date',
        'Pickup time',
        'Pickup number',
        'Customer',
        'Pickup address',
        'Origin city',
        'Status',
        'Service',
      ];
      const widths = [18, 18, 26, 20, 24, 32, 20, 24, 24];
      this.excelExport.download(
        {
          name: 'Pickups',
          formatHeader: true,
          columns: headings.map((label, index) => ({ label, width: widths[index] })),
          rows: rows.map((row) => [
            dateCell(row.created),
            dateCell(row.date),
            row.time,
            row.number,
            row.name,
            row.address,
            row.city,
            row.status,
            row.service,
          ]),
        },
        'EGXpress-pickups-' + cairoClock().date + '.xlsx',
      );
      this.message.set(rows.length + ' bookings exported.');
    } catch {
      this.message.set('Unable to export bookings. Please try again.');
    } finally {
      this.exporting.set(false);
    }
  }
}
