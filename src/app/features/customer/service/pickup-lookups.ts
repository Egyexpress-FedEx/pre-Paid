import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, Observable } from 'rxjs';
import { CustomerPickupService, PickupOption } from './customer-pickup.service';

function lookupState() {
  return {
    options: signal<PickupOption[]>([]),
    loading: signal(false),
    error: signal(''),
    loaded: false,
  };
}

@Injectable()
export class PickupLookups {
  private readonly api = inject(CustomerPickupService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cityLookup = lookupState();
  private readonly serviceLookup = lookupState();
  readonly cities = this.cityLookup.options.asReadonly();
  readonly citiesLoading = this.cityLookup.loading.asReadonly();
  readonly citiesError = this.cityLookup.error.asReadonly();
  readonly services = this.serviceLookup.options.asReadonly();
  readonly servicesLoading = this.serviceLookup.loading.asReadonly();
  readonly servicesError = this.serviceLookup.error.asReadonly();

  loadCities(): void {
    const session = this.api.session();
    if (session)
      this.load(this.cityLookup, () => this.api.cityOptions(session), 'Unable to load cities.');
  }

  loadServices(): void {
    const session = this.api.session();
    if (session)
      this.load(
        this.serviceLookup,
        () => this.api.serviceOptions(session),
        'Unable to load services.',
      );
  }

  private load(
    state: ReturnType<typeof lookupState>,
    request: () => Observable<PickupOption[]>,
    fallback: string,
  ): void {
    if (state.loading() || state.loaded) return;
    state.loading.set(true);
    state.error.set('');
    request()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => state.loading.set(false)),
      )
      .subscribe({
        next: (options) => {
          state.options.set(options);
          state.loaded = true;
        },
        error: (error: unknown) => {
          state.error.set(
            error instanceof HttpErrorResponse
              ? error.error?.Description || fallback
              : error instanceof Error
                ? error.message || fallback
                : fallback,
          );
        },
      });
  }
}
import { HttpErrorResponse } from '@angular/common/http';
