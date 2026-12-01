import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  cairoClock,
  closingTime,
  displayTime,
  minutes,
  nextWorkingDate,
  timeFromMinutes,
} from './pickup-schedule';
import { PickupLookups } from '../../service/pickup-lookups';
import { PickupBookings } from '../../service/pickup-bookings.store';
import { CustomerPickupService, PickupSession } from '../../service/customer-pickup.service';
import { Router, RouterLink } from '@angular/router';
import { finalize, fromEvent, merge, timer } from 'rxjs';
import { BookingData, PickupBookingRequest } from '../../interface/pickup-booking';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  providers: [PickupLookups],
  selector: 'app-pickup',
  styleUrls: ['../pickup-shared.css', './pickup.css'],
  templateUrl: './pickup.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Pickup {
  readonly dropdowns = inject(PickupLookups);
  private readonly pickupApi = inject(CustomerPickupService);
  private readonly pickupBookings = inject(PickupBookings);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly customerCode = signal('');
  private addressWasCleared = false;
  readonly submitting = signal(false);
  readonly bookingNumber = signal('');
  readonly copyStatus = signal('');
  readonly clientReady = signal(false);
  private readonly bookingDialog = viewChild<ElementRef<HTMLDialogElement>>('bookingDialog');
  private readonly errorDialog = viewChild<ElementRef<HTMLDialogElement>>('errorDialog');
  readonly hasAccount = computed(() => !!this.pickupApi.session());
  private readonly international = computed(
    () => this.pickupApi.session()?.shipmentType?.trim().toUpperCase() === 'I',
  );
  readonly minimumWeight = computed(() => (this.international() ? 0.5 : 1));
  readonly validationMessage = computed(
    () =>
      `Complete the required fields. Packages and shipments must be whole numbers. Minimum weight is ${this.minimumWeight()} kg.`,
  );
  private readonly destroyRef = inject(DestroyRef);
  readonly addressLoading = signal(false);
  readonly addressError = signal('');
  readonly submissionError = signal('');
  readonly requiredFieldsValid = signal(false);
  readonly canSubmit = computed(
    () =>
      this.hasAccount() &&
      this.requiredFieldsValid() &&
      !this.scheduleError() &&
      !this.addressLoading() &&
      !this.submitting() &&
      !this.bookingNumber(),
  );

  validatePickup(form: HTMLFormElement): void {
    this.requiredFieldsValid.set(form.checkValidity());
    this.submissionError.set('');
  }

  resetPickup(form: HTMLFormElement): void {
    if (this.submitting()) return;
    this.addressWasCleared = true;
    this.address.reset();
    this.scheduleActivated.set(false);
    this.returnTodayMessage.set('');
    this.dismissedCutoff.set('');
    this.dismissedLatestLimit.set('');
    this.clock.set(cairoClock());
    this.setPickupDate(this.clock().date);
    this.submissionError.set('');
    this.requiredFieldsValid.set(false);
    // The remaining fields use native controls rather than Angular FormControls.
    for (const field of Array.from(form.elements)) {
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement
      ) {
        field.value = '';
      }
    }
    (form.elements.namedItem('date') as HTMLInputElement).value = this.pickupDate();
    (form.elements.namedItem('from') as HTMLInputElement).value = this.earliestTime();
    (form.elements.namedItem('until') as HTMLInputElement).value = this.latestTime();
  }

  submitPickup(form: HTMLFormElement): void {
    if (this.submitting() || this.bookingNumber() || this.addressLoading()) return;
    this.refreshEarliestTime();
    this.submissionError.set('');
    this.activateSchedule();
    if (this.scheduleError()) {
      this.submissionError.set(this.scheduleError());
      this.scrollToSchedule();
      return;
    }
    if (!form.reportValidity()) {
      this.submissionError.set('Please complete all required fields with valid values.');
      return;
    }
    const session = this.pickupApi.session();
    if (!session) {
      this.showBookingError('Please sign in again before booking your pickup.');
      return;
    }
    this.submitting.set(true);
    this.pickupApi
      .create(this.buildBookingRequest(form, session))
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.submitting.set(false)),
      )
      .subscribe({
        next: (response) => {
          if (this.pickupApi.session() !== session) return;
          const bookingNumber = String(response.BookingNo ?? '').trim();
          if (String(response.Code) !== '101' || !bookingNumber) {
            this.showBookingError(
              response.Description || 'Unable to create your pickup. Please try again.',
            );
            return;
          }
          this.pickupBookings.invalidate();
          this.bookingNumber.set(bookingNumber);
          this.copyStatus.set('');
          this.bookingDialog()?.nativeElement.showModal?.();
        },
        error: (error) => {
          if (this.pickupApi.session() !== session) return;
          this.showBookingError(
            error.error?.Description ||
              'Unable to confirm your booking. Check Pickup Requested before trying again.',
          );
        },
      });
  }

  private buildBookingRequest(form: HTMLFormElement, session: PickupSession): PickupBookingRequest {
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? '').trim();
    const address = this.address.getRawValue();
    const now = cairoClock();
    const booking: BookingData = {
      cl_BookingRefNo: null,
      cl_BookingPrefix: '',
      cl_BookingDate: '',
      cl_BookingTime: '',
      cl_Origin: '',
      cl_Destination: '',
      cl_ProductType: null,
      cl_ServiceType: '',
      cl_VehicleType: '',
      cl_RefNo: null,
      cl_NoofPieces: '',
      cl_NoofShipments: '',
      cl_ShipmentWeight: '',
      cl_CashOnPickup: null,
      cl_ShipmentCash: null,
      cl_ShipmentValue: null,
      cl_ShipmentValueCurrency: null,
      cl_PickupReadyDate: '',
      cl_PickupReadyTime: '',
      cl_PickupBeforeTime: '',
      cl_PickupInstruction: '',
      cl_CustCode: '',
      cl_CustName: '',
      cl_BookingContactPerson: '',
      cl_BookingPhone1: '',
      cl_BookingPhone2: '',
      cl_BookingMobile: '',
      cl_BookingEmail: '',
      cl_BookingAddress1: '',
      cl_BookingAddress2: '',
      cl_BookingCity: '',
      cl_BookingCountry: '',
      cl_SendersName: '',
      cl_SendersContactPerson: '',
      cl_SendersPhone1: '',
      cl_SendersPhone2: '',
      cl_SendersMobile: '',
      cl_SendersEmail: '',
      cl_SendersAddress1: '',
      cl_SendersAddress2: '',
      cl_SendersPinCode: '',
      cl_SendersCity: '',
      cl_SendersCountry: '',
      cl_SendersMakaniNo: '',
      cl_ReceiversName: '',
      cl_ReceiversContactPerson: '',
      cl_ReceiversPhone1: '',
      cl_ReceiversPhone2: '',
      cl_ReceiversMobile: '',
      cl_ReceiversEmail: '',
      cl_ReceiversAddress1: '',
      cl_ReceiversAddress2: '',
      cl_ReceiversPinCode: '',
      cl_ReceiversCity: '',
      cl_ReceiversCountry: '',
      cl_ReceiversMakaniNo: '',
      cl_PickupLandMark: '',
      cl_PickupBranch: null,
      cl_ThirdPartyPickup: null,
      cl_ThirdPartyCode: null,
      cl_InsShipment: null,
      cl_InsProvider: null,
      cl_InsAmount: null,
      cl_Prioirty: null,
      cl_PickupDone: null,
      cl_PickupAllocated: null,
      cl_Route: null,
      cl_Courier: null,
      cl_PSNo: null,
      cl_SMSBooker: null,
      cl_SMSShipper: null,
      cl_SMSConsignee: null,
      cl_SMSCourier: null,
      cl_EmailBooker: null,
      cl_EmailShipper: null,
      cl_EmailConsignee: null,
      cl_CreatedTime: null,
      cl_CreatedBy: null,
      cl_Cancelled: null,
      cl_CancelledBy: null,
      cl_CancelType: null,
      cl_CancelReason: null,
      cl_PRemarks: '',
    };
    Object.assign(booking, {
      cl_BookingPrefix: 'S',
      cl_BookingDate: now.date,
      cl_BookingTime: now.time,
      cl_Origin: address.city,
      cl_ServiceType: value('service'),
      cl_VehicleType: value('vehicle'),
      cl_NoofPieces: value('packages'),
      cl_NoofShipments: value('shipments'),
      cl_ShipmentWeight: value('weight'),
      cl_PickupReadyDate: this.pickupDate(),
      cl_PickupReadyTime: this.earliestTime(),
      cl_PickupBeforeTime: this.latestTime(),
      cl_PickupInstruction: value('instructions'),
      cl_CustCode: this.customerCode() || session.apiAccountNumber || session.accountNumber,
      cl_CustName: address.company,
      cl_BookingContactPerson: address.contact,
      cl_BookingPhone1: address.telephone,
      cl_BookingMobile: address.mobile,
      cl_BookingEmail: address.email,
      cl_BookingAddress1: address.address,
      cl_BookingAddress2: address.area,
      cl_BookingCity: address.city,
      cl_BookingCountry: 'EG',
      cl_SendersName: address.company,
      cl_SendersContactPerson: address.contact,
      cl_SendersPhone1: address.telephone,
      cl_SendersMobile: address.mobile,
      cl_SendersEmail: address.email,
      cl_SendersAddress1: address.address,
      cl_SendersAddress2: address.area,
      cl_SendersCity:
        this.dropdowns.cities().find((city) => city.cl_CodeID === address.city)?.cl_CodeName ||
        address.city,
      cl_SendersCountry: 'EG',
      cl_ReceiversCountry: 'EG',
      cl_PRemarks:
        value('product') +
        '; Dimensions (cm): ' +
        value('length') +
        ' x ' +
        value('width') +
        ' x ' +
        value('height'),
    });
    return { UserID: session.apiUserId, UserPwd: session.apiUserPassword, BookingData: booking };
  }

  private showBookingError(message: string): void {
    this.submissionError.set(message);
    this.errorDialog()?.nativeElement.showModal?.();
  }
  closeBookingError(): void {
    this.errorDialog()?.nativeElement.close?.();
  }
  async copyBookingNumber(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.bookingNumber());
      this.copyStatus.set('Booking number copied.');
    } catch {
      this.copyStatus.set('Select the booking number and copy it manually.');
    }
  }
  createAnotherPickup(form: HTMLFormElement): void {
    this.bookingDialog()?.nativeElement.close?.();
    this.bookingNumber.set('');
    this.copyStatus.set('');
    this.validatePickup(form);
  }
  managePickup(): void {
    this.bookingDialog()?.nativeElement.close?.();
    void this.router.navigate(['/customer/pickup-requested'], {
      queryParams: { bookingNo: this.bookingNumber() },
    });
  }

  readonly address = new FormGroup({
    company: new FormControl('', { nonNullable: true }),
    contact: new FormControl('', { nonNullable: true }),
    address: new FormControl('', { nonNullable: true }),
    area: new FormControl('', { nonNullable: true }),
    city: new FormControl('', { nonNullable: true }),
    telephone: new FormControl('', { nonNullable: true }),
    mobile: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true }),
  });
  private readonly selectedCity = toSignal(this.address.controls.city.valueChanges, {
    initialValue: '',
  });
  readonly clock = signal(cairoClock());
  readonly pickupDate = signal(this.clock().date);
  readonly earliestTime = signal(this.clock().time < '09:00' ? '09:00' : this.clock().time);
  private readonly editedLatest = signal<string | null>(null);
  readonly latestTime = computed(
    () =>
      this.editedLatest() ??
      (this.earliestTime() && (!this.closing() || this.earliestTime() <= this.closing())
        ? timeFromMinutes(minutes(this.earliestTime()) + 120)
        : ''),
  );
  readonly minimumEnd = computed(() =>
    this.earliestTime() ? timeFromMinutes(Math.min(1439, minutes(this.earliestTime()) + 60)) : '',
  );
  readonly maximumEnd = computed(() =>
    this.closing() ? timeFromMinutes(minutes(this.closing()) + 120) : '',
  );
  readonly latestLimitExceeded = computed(
    () => !!this.maximumEnd() && !!this.latestTime() && this.latestTime() > this.maximumEnd(),
  );
  readonly latestLimitMessage = computed(() =>
    this.closing()
      ? `Your city stops accepting pickup requests at ${displayTime(this.closing())}. Latest Possible Time cannot be later than ${displayTime(this.maximumEnd())}, two hours after closing. Please choose an earlier time.`
      : '',
  );
  readonly dateNotice = signal('');
  private readonly cutoffTransfer = signal<{
    sourceDate: string;
    sourceCity: string;
    targetDate: string;
  } | null>(null);
  readonly closing = computed(() => (this.selectedCity() ? closingTime(this.selectedCity()) : ''));
  readonly minimumStart = computed(() =>
    this.pickupDate() === this.clock().date && this.clock().time > '09:00'
      ? this.clock().time
      : '09:00',
  );
  readonly maximumStart = computed(() => this.closing());
  readonly workdayEnded = computed(
    () =>
      this.pickupDate() === this.clock().date &&
      !!this.closing() &&
      this.clock().time > this.closing(),
  );
  readonly hoursDescription = computed(() =>
    this.closing()
      ? `Pickup requests can start from 9:00 AM to ${displayTime(this.closing())} (Egypt time). Your courier will collect within two hours of the start time.`
      : 'Select your collection city to see its booking hours.',
  );
  readonly scheduleError = computed(() => {
    if (!this.pickupDate()) return 'Please select a pickup date.';
    if (this.pickupDate() < this.clock().date)
      return 'Please select today or a future working day.';
    if (this.workdayEnded())
      return `Today's booking hours ended at ${displayTime(this.closing())}. Please move your pickup to the next working day.`;
    if (!this.earliestTime()) return 'Please select the earliest possible time.';
    if (this.closing() && this.earliestTime() > this.closing())
      return `Pickup requests cannot start after ${displayTime(this.closing())} for your city. Choose an earlier time or the next working day.`;
    if (this.earliestTime() < this.minimumStart())
      return `Earliest Possible Time must be ${displayTime(this.minimumStart())} or later.`;
    if (!this.latestTime()) return 'Please select the latest possible time.';
    if (this.latestLimitExceeded()) return this.latestLimitMessage();
    if (minutes(this.latestTime()) - minutes(this.earliestTime()) < 60)
      return 'Latest Possible Time must be at least one hour after Earliest Possible Time.';
    return '';
  });
  private readonly afterHoursDialog = viewChild<ElementRef<HTMLDialogElement>>('afterHoursDialog');
  private readonly returnTodayDialog =
    viewChild<ElementRef<HTMLDialogElement>>('returnTodayDialog');
  readonly returnTodayMessage = signal('');
  private readonly weekendDialog = viewChild<ElementRef<HTMLDialogElement>>('weekendDialog');
  private readonly latestLimitDialog =
    viewChild<ElementRef<HTMLDialogElement>>('latestLimitDialog');
  private readonly dismissedLatestLimit = signal('');
  private readonly latestLimitKey = computed(
    () => `${this.pickupDate()}:${this.selectedCity()}:${this.latestTime()}`,
  );
  private readonly scheduleSection = viewChild<ElementRef<HTMLElement>>('scheduleSection');
  private readonly scheduleActivated = signal(false);
  readonly weekendMessage = signal('');

  activateSchedule(): void {
    this.scheduleActivated.set(true);
  }

  closeWeekendNotice(): void {
    if (this.weekendMessage()) this.earliestTime.set(this.minimumStart());
    this.weekendMessage.set('');
    this.weekendDialog()?.nativeElement.close?.();
    this.scrollToSchedule();
  }

  private scrollToSchedule(): void {
    const section = this.scheduleSection()?.nativeElement;
    const reducedMotion = section?.ownerDocument.defaultView?.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    section?.scrollIntoView?.({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  }

  closeReturnToday(): void {
    this.returnTodayMessage.set('');
    this.returnTodayDialog()?.nativeElement.close?.();
    this.scrollToSchedule();
  }
  private readonly dismissedCutoff = signal('');
  private readonly cutoffKey = computed(
    () => `${this.pickupDate()}:${this.selectedCity()}:${this.closing()}`,
  );
  readonly proposedDate = computed(() => {
    const date = new Date(
      `${this.pickupDate() >= this.clock().date ? this.pickupDate() : this.clock().date}T12:00:00Z`,
    );
    date.setUTCDate(date.getUTCDate() + 1);
    return nextWorkingDate(date.toISOString().slice(0, 10));
  });
  readonly cutoffDescription = computed(() =>
    this.closing()
      ? `Pickup requests cannot start after ${displayTime(this.closing())} for your city. Would you like to move your pickup to ${this.proposedDate()}, the next working day? You can then choose your time between 9:00 AM and ${displayTime(this.closing())}.`
      : '',
  );

  setEarliestTime(time: string): void {
    if (this.workdayEnded()) return;
    this.dismissedCutoff.set('');
    this.earliestTime.set(time);
    if (time && !this.scheduleError()) this.dateNotice.set('');
  }

  setLatestTime(time: string): void {
    if (this.workdayEnded()) return;
    this.dismissedLatestLimit.set('');
    this.editedLatest.set(time);
    if (time && !this.scheduleError()) this.dateNotice.set('');
  }

  closeLatestLimit(): void {
    this.dismissedLatestLimit.set(this.latestLimitKey());
    this.latestLimitDialog()?.nativeElement.close?.();
  }

  declineNextDay(): void {
    this.dismissedCutoff.set(this.cutoffKey());
    this.afterHoursDialog()?.nativeElement.close?.();
  }

  requestNextWorkingDay(): void {
    this.activateSchedule();
    this.dismissedCutoff.set('');
  }

  acceptNextDay(): void {
    const transfer = {
      sourceDate: this.pickupDate(),
      sourceCity: this.selectedCity(),
      targetDate: this.proposedDate(),
    };
    this.setPickupDate(transfer.targetDate);
    this.cutoffTransfer.set(transfer);
    this.earliestTime.set('09:00');
    this.dateNotice.set(
      'Your pickup has been moved to the next working day, starting at 9:00 AM. You can change your preferred start time. Your courier will collect within two hours.',
    );
    this.afterHoursDialog()?.nativeElement.close?.();
    this.scrollToSchedule();
  }

  setPickupDate(date: string): void {
    this.editedLatest.set(null);
    this.cutoffTransfer.set(null);
    const workingDate = nextWorkingDate(date);
    this.pickupDate.set(workingDate);
    const nextDay =
      workingDate !== date
        ? new Intl.DateTimeFormat('en-GB', {
            timeZone: 'UTC',
            weekday: 'long',
            day: '2-digit',
            month: 'long',
            year: 'numeric',
          }).format(new Date(`${workingDate}T12:00:00Z`))
        : '';
    const message = nextDay
      ? `Friday and Saturday are non-working days. Your pickup has been moved to ${nextDay}, the next working day.`
      : '';
    this.dateNotice.set(message);
    this.weekendMessage.set(message);
    this.earliestTime.set(this.minimumStart());
  }

  constructor() {
    effect(() => {
      const cities = this.dropdowns.cities();
      const city = this.selectedCity().trim().toLowerCase();
      if (!city || this.address.controls.city.dirty) return;
      const option = cities.find(
        ({ cl_CodeID, cl_CodeName }) =>
          cl_CodeID.toLowerCase() === city || cl_CodeName.trim().toLowerCase() === city,
      );
      if (option && option.cl_CodeID !== this.selectedCity()) {
        this.address.controls.city.setValue(option.cl_CodeID);
      }
    });
    effect(() => {
      const dialog = this.latestLimitDialog()?.nativeElement;
      if (
        this.scheduleActivated() &&
        this.latestLimitExceeded() &&
        !this.workdayEnded() &&
        this.dismissedLatestLimit() !== this.latestLimitKey()
      ) {
        if (dialog && !dialog.open) dialog.showModal?.();
      } else if (dialog?.open) dialog.close?.();
    });
    effect(() => {
      const dialog = this.weekendDialog()?.nativeElement;
      if (this.scheduleActivated() && this.weekendMessage() && dialog && !dialog.open)
        dialog.showModal?.();
      else if (!this.weekendMessage() && dialog?.open) dialog.close?.();
    });
    effect(() => {
      const transfer = this.cutoffTransfer();
      const city = this.selectedCity();
      const today = this.clock().date;
      if (
        !transfer ||
        !city ||
        city === transfer.sourceCity ||
        transfer.sourceDate !== today ||
        this.pickupDate() !== transfer.targetDate ||
        nextWorkingDate(today) !== today ||
        this.clock().time > this.closing()
      )
        return;
      const cityName =
        this.dropdowns.cities().find((item) => item.cl_CodeID === city)?.cl_CodeName || city;
      this.setPickupDate(today);
      this.dismissedCutoff.set('');
      const message = `Pickup is still available today in ${cityName} until ${displayTime(this.closing())}. Your pickup date has been changed back to today.`;
      this.dateNotice.set(message);
      this.returnTodayMessage.set(message);
    });
    effect(() => {
      const dialog = this.returnTodayDialog()?.nativeElement;
      if (this.returnTodayMessage() && dialog && !dialog.open) dialog.showModal?.();
    });
    effect(() => {
      const dialog = this.afterHoursDialog()?.nativeElement;
      const afterHours =
        this.workdayEnded() ||
        (this.closing() &&
          this.earliestTime() > this.closing() &&
          this.pickupDate() >= this.clock().date);
      if (this.scheduleActivated() && afterHours && this.dismissedCutoff() !== this.cutoffKey()) {
        if (dialog && !dialog.open) dialog.showModal?.();
      } else if (dialog?.open) dialog.close?.();
    });
    this.setPickupDate(this.pickupDate());
    afterNextRender(() => {
      this.clientReady.set(true);
      const session = this.pickupApi.session();
      if (!session) return;
      this.refreshEarliestTime();
      merge(
        timer(60_000 - (Date.now() % 60_000), 60_000),
        fromEvent(this.document, 'visibilitychange'),
      )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.refreshEarliestTime());
      this.loadAddress(session);
    });
  }

  private loadAddress(session: PickupSession): void {
    this.dropdowns.loadCities();
    this.addressLoading.set(true);
    this.pickupApi
      .accountDetails(session)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (customer) => {
          this.addressLoading.set(false);
          if (this.pickupApi.session() !== session) return;
          this.customerCode.set(customer.cl_CustCode?.trim() || customer.cl_AccCode?.trim() || '');
          // Keep any details already edited while the account request was loading.
          const defaults = {
            company: customer.cl_CustName,
            contact: customer.cl_CPerson,
            address: customer.cl_CustAddress || customer.cl_CustAddress1,
            area: customer.cl_CustAddress ? customer.cl_CustAddress1 : customer.cl_CustAddress2,
            city: customer.cl_CustCity?.trim(),
            telephone: customer.cl_CustPhone,
            mobile: customer.cl_CustMobile,
            email: customer.cl_CustEMail,
          };
          for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
            if (!this.addressWasCleared && !this.address.controls[key].dirty)
              this.address.controls[key].setValue(defaults[key] ?? '');
          }
        },
        error: () => {
          this.addressLoading.set(false);
          this.addressError.set('Unable to load your collection address. You can enter it below.');
        },
      });
  }
  private refreshEarliestTime(): void {
    const now = cairoClock();
    if (now.date === this.clock().date && now.time === this.clock().time) return;
    this.clock.set(now);
    if (
      this.pickupDate() === now.date &&
      this.earliestTime() &&
      this.earliestTime() < this.minimumStart()
    ) {
      this.earliestTime.set(this.minimumStart());
    }
  }
}
