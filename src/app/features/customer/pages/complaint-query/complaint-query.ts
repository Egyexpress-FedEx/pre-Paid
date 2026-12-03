import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { complaintPath } from '../../../../core/routing/complaint-paths';
import { ExcelExportService } from '../../../../shared/services/excel-export.service';
import { ComplaintRecord } from '../../interface/complaint';
import { CustomerComplaintService } from '../../service/customer-complaint.service';

const cairoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
const normalize = (value: unknown) => String(value ?? '').trim().toUpperCase();

@Component({
  selector: 'app-complaint-query',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './complaint-query.html',
  styleUrls: ['../complaint-shared.css', './complaint-query.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComplaintQueryPage {
  private readonly auth = inject(AuthService);
  private readonly api = inject(CustomerComplaintService);
  private readonly excelExport = inject(ExcelExportService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly defaultDates = this.recentDates();
  protected readonly newComplaintPath = complaintPath;
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    ...this.defaultDates, awb: '', booking: '', reference: '',
  });
  private readonly complaints = signal<ComplaintRecord[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly filterError = signal('');
  protected readonly selected = signal<ComplaintRecord | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSize = 10;
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.complaints().length / this.pageSize)));
  protected readonly count = computed(() => this.complaints().length);
  protected readonly canExport = computed(() => !this.loading() && !this.error() && this.count() > 0);
  protected readonly rows = computed(() => {
    const offset = (this.page() - 1) * this.pageSize;
    return this.complaints().slice(offset, offset + this.pageSize);
  });

  constructor() {
    afterNextRender(() => this.load());
  }

  protected load(): void {
    const { from, to, awb, booking, reference } = this.filters.getRawValue();
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if (!datePattern.test(from) || !datePattern.test(to) || from > to) {
      this.filterError.set('Enter a valid date range. The start date must be on or before the end date.');
      return;
    }
    this.filterError.set('');
    const user = this.auth.currentUser();
    const account = user?.accountNumber?.trim();
    if (!user?.apiUserId || !user.apiUserPassword || !account) {
      this.error.set('Sign in with a customer account to see your complaint history.');
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.error.set('');
    this.page.set(1);
    const clientCode = account.replace(/'/g, "''");
    const query = `SELECT CoReg, CONVERT(varchar, Codate, 103) AS ComplaintDate,
      Complaint, AWBNO AS AirwayBillNo, EnqRefNo AS BookingNumber, Remarks, rootname AS RootCause,
      StatusDescription AS Status, Status AS StatusCode
      FROM ComplaintRegView
      WHERE ClientCode = '${clientCode}'
        AND Codate >= CONVERT(date, '${from}', 23)
        AND Codate < DATEADD(day, 1, CONVERT(date, '${to}', 23))
      ORDER BY Codate DESC, CoReg DESC`;

    this.api.query({
      DataBase: 'integraontrack', DateFrom: '', DateTo: '', SqlString: query,
      UserID: user.apiUserId, UserPwd: user.apiUserPassword,
      AWBno: '', InternalStatusCode: '', LifecycleStatus: '', RegSequenceFrom: '', RegSequenceTo: '',
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: (response) => {
        try {
          const noRecords = /^(?:no (?:matching )?(?:records?|data)(?: found)?|records? not found)\.?$/i
            .test(response.Description?.trim() ?? '');
          if (noRecords) {
            this.complaints.set([]);
            return;
          }
          if (String(response.Code) !== '1') throw new Error('Complaint query failed');
          const data: ComplaintRecord[] = JSON.parse(response.JasonString || '[]');
          if (!Array.isArray(data)) throw new Error('Invalid complaint results');
          const matches = data.filter((row) =>
            row && normalize(row.CoReg) &&
            normalize(row.AirwayBillNo).includes(normalize(awb)) &&
            normalize(row.BookingNumber).includes(normalize(booking)) &&
            normalize(row.CoReg).includes(normalize(reference)),
          );
          this.complaints.set(matches.map((row) => ({
            ...row,
            AirwayBillNo: String(row.AirwayBillNo ?? '').trim(),
            BookingNumber: String(row.BookingNumber ?? '').trim(),
          })));
        } catch {
          this.handleLoadError();
        }
      },
      error: () => this.handleLoadError(),
    });
  }

  protected reset(): void {
    this.filters.reset({ ...this.defaultDates, awb: '', booking: '', reference: '' });
    this.load();
  }

  protected exportComplaints(): void {
    if (!this.canExport()) return;

    this.excelExport.download({
      name: 'Complaints',
      formatHeader: true,
      columns: [
        { label: 'Complaint no.', width: 20 },
        { label: 'AWB number', width: 22 },
        { label: 'Booking no.', width: 22 },
        { label: 'Submitted', width: 18 },
        { label: 'Status', width: 14 },
        { label: 'Category', width: 28 },
        { label: 'Description', width: 55 },
        { label: 'Remarks', width: 42 },
      ],
      rows: this.complaints().map((item) => [
        item.CoReg,
        item.AirwayBillNo,
        item.BookingNumber,
        item.ComplaintDate,
        this.isClosed(item) ? 'Closed' : 'Open',
        item.RootCause,
        item.Complaint,
        item.Remarks,
      ].map((value) => String(value ?? ''))),
    }, `complaint-history-${cairoDate.format(new Date())}.xlsx`);
  }

  protected isClosed(item: ComplaintRecord): boolean {
    return normalize(item.StatusCode) === 'CC' || ['CLOSED', 'CASE CLOSED'].includes(normalize(item.Status));
  }

  protected openDetails(dialog: HTMLDialogElement, item: ComplaintRecord): void {
    this.selected.set(item);
    dialog.showModal();
  }

  private recentDates(): { from: string; to: string } {
    const to = cairoDate.format(new Date());
    const start = new Date(to + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: start.toISOString().slice(0, 10), to };
  }

  private handleLoadError(): void {
    this.complaints.set([]);
    this.error.set('The complaint history is temporarily unavailable. Please try again.');
  }
}
