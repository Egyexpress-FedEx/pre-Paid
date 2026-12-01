import { HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom, map } from 'rxjs';
import { CustomerPickupService, PickupSession } from './customer-pickup.service';
import {
  PickupBooking,
  PickupFilters,
  PickupListRequest,
  parsePickupResponse,
  pickupFilterCondition,
} from '../interface/pickup-list';

@Injectable({ providedIn: 'root' })
export class PickupBookings {
  private readonly api = inject(CustomerPickupService);
  private readonly owner = signal<PickupSession | null>(null);
  private generation = 0;
  private searchGeneration = 0;
  private allRequest?: Promise<void>;
  private readonly allState = signal<{
    owner: PickupSession | null;
    rows: PickupBooking[];
    loaded: boolean;
  }>({ owner: null, rows: [], loaded: false });
  private readonly searchState = signal<{ owner: PickupSession | null; rows: PickupBooking[] }>({
    owner: null,
    rows: [],
  });
  private readonly allBusy = signal(false);
  private readonly searchBusy = signal(false);
  private readonly allFailure = signal('');
  private readonly searchFailure = signal('');
  readonly bookings = computed(() =>
    this.allState().owner === this.api.session() ? this.allState().rows : [],
  );
  readonly filteredBookings = computed(() =>
    this.searchState().owner === this.api.session() ? this.searchState().rows : [],
  );
  readonly loaded = computed(
    () => this.allState().owner === this.api.session() && this.allState().loaded,
  );
  readonly loading = computed(() => this.owner() === this.api.session() && this.allBusy());
  readonly searchLoading = computed(() => this.owner() === this.api.session() && this.searchBusy());
  readonly error = computed(() => (this.owner() === this.api.session() ? this.allFailure() : ''));
  readonly searchError = computed(() =>
    this.owner() === this.api.session() ? this.searchFailure() : '',
  );

  constructor() {
    effect(() => {
      const account = this.api.session();
      untracked(() => {
        if (account !== this.owner()) this.reset(account);
      });
    });
  }
  private reset(account: PickupSession | null): void {
    this.owner.set(account);
    this.generation++;
    this.searchGeneration++;
    this.allRequest = undefined;
    this.allState.set({ owner: account, rows: [], loaded: false });
    this.searchState.set({ owner: account, rows: [] });
    this.allBusy.set(false);
    this.searchBusy.set(false);
    this.allFailure.set('');
    this.searchFailure.set('');
  }
  private ensureOwner(): PickupSession | null {
    const account = this.api.session();
    if (account !== this.owner()) this.reset(account);
    return account;
  }
  private isCurrent(account: PickupSession, generation: number): boolean {
    return this.api.session() === account && this.generation === generation;
  }
  private resolveCustomerCode(account: PickupSession) {
    return this.api
      .accountDetails(account)
      .pipe(
        map(
          (details) =>
            details.cl_CustCode?.trim() || account.apiAccountNumber || account.accountNumber,
        ),
      );
  }

  private request(
    account: PickupSession,
    customerCode: string,
    filters?: PickupFilters,
    origin = '',
  ): PickupListRequest {
    return {
      AccessCode: account.apiUserId,
      ActiveDataBase: account.activeDataBase || 'integraontrack',
      FilterCondition: pickupFilterCondition(customerCode, filters, origin),
    };
  }
  loadAll(force = false): Promise<void> {
    const account = this.ensureOwner();
    if (!account) {
      this.allFailure.set('Please sign in to view your pickups.');
      return Promise.resolve();
    }
    if (this.allRequest) return this.allRequest;
    if (this.loaded() && !force) {
      this.allFailure.set('');
      return Promise.resolve();
    }
    const generation = this.generation;
    this.allBusy.set(true);
    this.allFailure.set('');
    this.allRequest = (async () => {
      try {
        const customerCode = await firstValueFrom(this.resolveCustomerCode(account));
        if (!this.isCurrent(account, generation)) return;
        const response = await firstValueFrom(this.api.list(this.request(account, customerCode)));
        if (!this.isCurrent(account, generation)) return;
        const rows = parsePickupResponse(response, customerCode);
        this.allState.set({ owner: account, rows, loaded: true });
      } catch (error) {
        if (this.isCurrent(account, generation)) this.allFailure.set(this.errorMessage(error));
      } finally {
        if (this.isCurrent(account, generation)) {
          this.allBusy.set(false);
          this.allRequest = undefined;
        }
      }
    })();
    return this.allRequest;
  }
  clearSearch(): void {
    this.searchGeneration++;
    this.searchBusy.set(false);
    this.searchState.set({ owner: this.owner(), rows: [] });
    this.searchFailure.set('');
  }
  async searchBookings(filters: PickupFilters, origin: string): Promise<void> {
    const account = this.ensureOwner();
    this.clearSearch();
    if (!account) return;
    const sequence = this.searchGeneration;
    const generation = this.generation;
    const isCurrentSearch = () =>
      this.isCurrent(account, generation) && sequence === this.searchGeneration;
    this.searchBusy.set(true);
    try {
      const customerCode = await firstValueFrom(this.resolveCustomerCode(account));
      if (!isCurrentSearch()) return;
      const response = await firstValueFrom(
        this.api.list(this.request(account, customerCode, filters, origin)),
      );
      if (!isCurrentSearch()) return;
      this.searchState.set({
        owner: account,
        rows: parsePickupResponse(response, customerCode),
      });
    } catch (error) {
      if (isCurrentSearch()) this.searchFailure.set(this.errorMessage(error));
    } finally {
      if (isCurrentSearch()) this.searchBusy.set(false);
    }
  }
  invalidate(): void {
    const account = this.ensureOwner();
    this.reset(account);
  }
  private errorMessage(error: unknown): string {
    const fallback = 'Unable to load pickups. Please try again.';
    if (error instanceof HttpErrorResponse) return error.error?.Description || fallback;
    return error instanceof Error && error.message ? error.message : fallback;
  }
}
