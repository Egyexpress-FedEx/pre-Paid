import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { complaintHistoryPath } from '../../../../core/routing/complaint-paths';
import { ComplaintAccountDetails, ComplaintMasterItem } from '../../interface/complaint';
import { CustomerComplaintService } from '../../service/customer-complaint.service';

@Component({
  selector: 'app-complaint',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './complaint.html',
  styleUrls: ['../complaint-shared.css', './complaint.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComplaintPage {
  private readonly auth = inject(AuthService);
  private readonly api = inject(CustomerComplaintService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private reference = '';
  protected readonly user = this.auth.currentUser;
  protected readonly historyPath = complaintHistoryPath;
  protected readonly categories = signal<ComplaintMasterItem[]>([]);
  protected readonly account = signal<ComplaintAccountDetails | null>(null);
  protected readonly loading = signal(true);
  protected readonly submitting = signal(false);
  protected readonly setupError = signal('');
  protected readonly submitError = signal('');
  protected readonly receipt = signal<{ reference: string; awb: string; booking: string } | null>(null);
  protected readonly accountNumber = computed(() => this.user()?.accountNumber?.trim() ?? '');
  protected readonly form = this.fb.nonNullable.group({
    awb: [''],
    booking: [''],
    category: ['', Validators.required],
    description: ['', (control: AbstractControl) => control.value.trim().length >= 10 ? null : { tooShort: true }],
  }, {
    validators: (group) => group.value.awb?.trim() || group.value.booking?.trim()
      ? null : { shipmentReferenceRequired: true },
  });

  constructor() {
    afterNextRender(() => this.prepare());
  }

  protected prepare(): void {
    const user = this.user();
    const accountNumber = this.accountNumber();
    if (!user?.apiUserId || !user.apiUserPassword || !accountNumber) {
      this.loading.set(false);
      return;
    }

    this.setupError.set('');
    this.loading.set(true);
    forkJoin({
      categories: this.api.getCategories({
        MasterType: 'CMPL', UserId: user.apiUserId, UserPwd: user.apiUserPassword,
      }),
      account: this.api.getAccount({
        AccountNo: accountNumber, UserID: user.apiUserId, UserPwd: user.apiUserPassword,
      }),
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: ({ categories, account }) => {
        const options = (Array.isArray(categories.Response) ? categories.Response : []).filter(
          (item) => item?.cl_CodeID?.trim() && item?.cl_CodeName?.trim(),
        );
        this.categories.set(options);
        this.account.set(account.CustomerDetails ?? null);
        if (!options.length || !account.CustomerDetails) {
          this.setupError.set('Complaint categories or account details are unavailable.');
        }
      },
      error: () => this.setupError.set('We couldn’t prepare the complaint form.'),
    });
  }

  protected invalid(control: AbstractControl): boolean {
    return control.invalid && control.touched;
  }

  protected submit(): void {
    const user = this.user();
    const account = this.account();
    if (this.loading() || this.submitting() || this.setupError() || this.receipt()
      || !user?.apiUserId || !user.apiUserPassword || !account || !this.accountNumber()) return;

    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const { awb, booking, category, description } = this.form.getRawValue();
    const credentials = { UserID: user.apiUserId, UserPwd: user.apiUserPassword };
    const accountNumber = this.accountNumber();
    const registration = this.reference ? of(this.reference) : this.api.getNumber({
      ...credentials, AccountNo: accountNumber, CustomerCode: accountNumber,
    }).pipe(map((response) => String(response.BookingNo ?? '').trim()));

    this.submitting.set(true);
    this.submitError.set('');
    registration.pipe(
      switchMap((reference) => {
        if (!reference) throw new Error('Complaint number unavailable');
        this.reference = reference;
        return this.api.create({
          ...credentials,
          ComplaintData: {
            cl_COREG: reference,
            cl_CoDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()),
            cl_AWBNO: awb.trim(),
            cl_EnqRefNo: booking.trim(),
            cl_ClientCode: account.cl_AccCode?.trim() || accountNumber,
            cl_CustName: account.cl_CustName ?? '',
            cl_cPerson: account.cl_CPerson ?? '',
            cl_email: account.cl_CustEMail ?? '',
            cl_tel: account.cl_CustPhone || account.cl_CustMobile || '',
            cl_Root: category,
            cl_complaint: description.trim(),
            cl_empcode1: '', cl_empcode: '', cl_Act: '', cl_AssignTo: '', cl_Car: '', cl_CarNo: '',
            cl_Lev: '', cl_Remarks: '', cl_Status: '', cl_sri: '',
          },
        });
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.submitting.set(false)),
    ).subscribe({
      next: (response) => {
        if (response.Description?.trim().toUpperCase() === 'SUCCESS' || String(response.Code) === '1') {
          this.receipt.set({
            reference: response.BookingNo || this.reference, awb: awb.trim(), booking: booking.trim(),
          });
        } else {
          this.submitError.set(response.Description || 'The complaint could not be submitted. Please try again.');
        }
      },
      error: () => this.submitError.set('The complaint could not be submitted. Please try again.'),
    });
  }

  protected startAnother(): void {
    this.reference = '';
    this.form.reset();
    this.receipt.set(null);
  }
}
