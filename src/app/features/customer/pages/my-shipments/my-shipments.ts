import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { concatMap, finalize, map, of, tap } from 'rxjs';
import { SearchQueryAwb } from '../../../../Admin/shared/models/search-query.model';
import { SearchQueryService } from '../../../../Admin/shared/services/search-query.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { ExcelExportService } from '../../../../shared/services/excel-export.service';
import { CustomerState } from '../../../../shared/state/customer.state';
import { CustomerShipmentManifestService } from '../../service/customer-shipment-manifest.service';

const OUT_SOURCE_LABEL = 'Out source';

interface ManifestPreview {
  number: string;
  shipmentCount: number;
  url: string;
  previewUrl: SafeResourceUrl;
  fileName: string;
}

@Component({
  selector: 'app-my-shipments',
  imports: [ReactiveFormsModule],
  templateUrl: './my-shipments.html',
  styleUrl: './my-shipments.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyShipments {
  private readonly formBuilder = inject(FormBuilder).nonNullable;
  private readonly customerState = inject(CustomerState);
  private readonly auth = inject(AuthService);
  private readonly searchQuery = inject(SearchQueryService);
  private readonly excelExport = inject(ExcelExportService);
  private readonly manifestService = inject(CustomerShipmentManifestService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly manifestDialog = viewChild.required<ElementRef<HTMLDialogElement>>('manifestDialog');
  private readonly defaultFilters = this.getDefaultFilters();
  private readonly shipments = signal<SearchQueryAwb[]>([]);
  private readonly pageSize = 10;
  private savedManifest?: { key: string; number: string };

  protected readonly filters = this.formBuilder.group(this.defaultFilters);
  protected readonly filterValues = toSignal(
    this.filters.valueChanges.pipe(map(() => this.filters.getRawValue())),
    { initialValue: this.filters.getRawValue() },
  );
  private readonly appliedFilters = signal<typeof this.defaultFilters | null>(null);
  protected readonly loading = signal(false);
  protected readonly searchError = signal('');
  protected readonly hasSearched = computed(() => this.appliedFilters() !== null);
  protected readonly currentPage = signal(1);
  protected readonly selectedAwbs = signal<ReadonlySet<string>>(new Set());
  protected readonly outSourceLabel = OUT_SOURCE_LABEL;
  protected readonly printingManifest = signal(false);
  protected readonly manifestError = signal('');
  protected readonly manifestPreview = signal<ManifestPreview | null>(null);

  protected readonly canResetFilters = computed(() =>
    [this.filterValues(), this.appliedFilters()].some((filters) =>
      filters !== null && (Boolean(filters.awb) || filters.from !== this.defaultFilters.from
        || filters.to !== this.defaultFilters.to),
    ),
  );

  protected readonly dateRangeError = computed(() => {
    const { from, to } = this.filterValues();
    if (!from || !to) return 'Enter both shipment dates.';
    return from > to ? 'To date must be on or after From date.' : '';
  });

  protected readonly visibleShipments = computed(() => {
    const query = this.appliedFilters()?.awb.trim().toUpperCase() ?? '';
    const packageLabels = this.customerState.packageLabelByAwb();

    return this.shipments()
      .filter((shipment) => shipment.BookingRefNo.trim().toUpperCase().includes(query))
      .map((shipment) => ({
        ...shipment,
        packageLabel: packageLabels.get(shipment.BookingRefNo.trim().toUpperCase()),
      }));
  });

  protected readonly pageCount = computed(() =>
    Math.ceil(this.visibleShipments().length / this.pageSize),
  );
  protected readonly pageStart = computed(() => (this.currentPage() - 1) * this.pageSize);
  protected readonly pageEnd = computed(() =>
    Math.min(this.pageStart() + this.pageSize, this.visibleShipments().length),
  );
  protected readonly pageShipments = computed(() =>
    this.visibleShipments().slice(this.pageStart(), this.pageEnd()),
  );
  protected readonly allShipmentsSelected = computed(() => {
    const shipments = this.visibleShipments();
    const selected = this.selectedAwbs();
    return shipments.length > 0 && shipments.every((shipment) => selected.has(shipment.BookingRefNo));
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.releaseManifestPreview());
  }

  protected goToPage(page: number): void {
    if (page < 1 || page > this.pageCount()) return;
    this.currentPage.set(page);
  }

  protected selectShipment(awb: string, selected: boolean): void {
    if (this.printingManifest()) return;
    this.manifestError.set('');
    this.selectedAwbs.update((current) => {
      const next = new Set(current);
      if (selected) next.add(awb);
      else next.delete(awb);
      return next;
    });
  }

  protected selectAllShipments(selected: boolean): void {
    if (this.printingManifest()) return;
    this.manifestError.set('');
    const awbs = selected ? this.visibleShipments().map((shipment) => shipment.BookingRefNo) : [];
    this.selectedAwbs.set(new Set(awbs));
  }

  protected printManifest(): void {
    const awbs = [...this.selectedAwbs()];
    if (!awbs.length || this.loading() || this.printingManifest()) return;

    const user = this.auth.currentUser();
    const account = user?.accountNumber?.trim();
    const userId = user?.apiUserId;
    const password = user?.apiUserPassword;
    if (!account || !userId || !password) {
      this.manifestError.set('Sign in with a customer account to print your manifest.');
      return;
    }

    const key = JSON.stringify([account, userId, [...awbs].sort()]);
    let manifestNumber = this.savedManifest?.key === key ? this.savedManifest.number : '';
    const manifestNumber$ = manifestNumber
      ? of(manifestNumber)
      : this.manifestService.createManifest(userId, account, awbs).pipe(
          tap((number) => {
            manifestNumber = number;
            this.savedManifest = { key, number };
          }),
        );

    this.manifestError.set('');
    this.printingManifest.set(true);
    manifestNumber$.pipe(
      concatMap((number) => this.manifestService.printManifest(userId, password, account, number)),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.printingManifest.set(false)),
    ).subscribe({
      next: (pdf) => this.openManifestPreview(pdf, manifestNumber, awbs.length),
      error: () => this.manifestError.set(manifestNumber
        ? `Manifest ${manifestNumber} was created. Select Print Manifest again to retry the PDF.`
        : 'Could not create the manifest. Please try again.'),
    });
  }

  protected releaseManifestPreview(): void {
    const preview = this.manifestPreview();
    if (preview) URL.revokeObjectURL(preview.url);
    this.manifestPreview.set(null);
  }

  protected exportShipments(): void {
    const filters = this.appliedFilters();
    const rows = this.visibleShipments();
    if (!filters || this.loading() || rows.length === 0) return;

    this.excelExport.download({
      name: 'Shipments',
      formatHeader: true,
      columns: [
        { label: 'AWB number', width: 20 },
        { label: 'Recipient', width: 36 },
        { label: 'Destination', width: 24 },
        { label: 'Shipment date', width: 20 },
        { label: 'Pieces', width: 12 },
        { label: 'Weight (kg)', width: 16 },
        { label: 'Shipper reference', width: 26 },
        { label: 'Source', width: 18 },
      ],
      rows: rows.map((shipment) => [
        shipment.BookingRefNo,
        shipment.SendersName,
        shipment.Origin,
        shipment.PickupReadyDate,
        this.toExcelNumber(shipment.NoofPieces),
        this.toExcelNumber(shipment.ShipmentWeight),
        shipment.ShipperRef,
        shipment.packageLabel ?? OUT_SOURCE_LABEL,
      ]),
    }, `my-shipments-${filters.from}-to-${filters.to}.xlsx`);
  }

  protected searchShipments(): void {
    if (this.dateRangeError() || this.loading() || this.printingManifest()) return;

    this.searchError.set('');
    this.manifestError.set('');
    this.currentPage.set(1);
    this.selectedAwbs.set(new Set());
    this.shipments.set([]);
    const user = this.auth.currentUser();
    const accountNumber = user?.accountNumber?.trim();

    if (!accountNumber || !user?.apiUserId || !user.apiUserPassword) {
      this.searchError.set('Sign in with a customer account to search for shipments.');
      return;
    }

    const filters = this.filters.getRawValue();
    this.appliedFilters.set(filters);
    this.loading.set(true);
    this.searchQuery.searchAccountShipmentsByBillDate(
      user.apiUserId,
      user.apiUserPassword,
      accountNumber,
      filters.from,
      filters.to,
    ).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: (shipments) => this.shipments.set(shipments),
      error: () => this.searchError.set('Could not load shipments. Please try again.'),
    });
  }

  protected resetFilters(): void {
    this.filters.reset(this.defaultFilters);
    this.searchShipments();
  }

  private openManifestPreview(pdf: Blob, number: string, shipmentCount: number): void {
    this.releaseManifestPreview();
    const url = URL.createObjectURL(pdf);
    this.manifestPreview.set({
      number,
      shipmentCount,
      url,
      previewUrl: this.sanitizer.bypassSecurityTrustResourceUrl(url),
      fileName: `Manifest-${number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
    });
    this.manifestDialog().nativeElement.showModal();
  }

  private toExcelNumber(value: string | number): string | number {
    const number = Number(value);
    return String(value).trim() && Number.isFinite(number) ? number : value;
  }

  private getDefaultFilters() {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const datePart = (type: string) => parts.find((part) => part.type === type)?.value;
    const today = [datePart('year'), datePart('month'), datePart('day')].join('-');

    return { awb: '', from: today, to: today };
  }
}
