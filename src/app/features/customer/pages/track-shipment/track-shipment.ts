import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, map, of, Subject, switchMap } from 'rxjs';
import { AuthService } from '../../../../core/auth/auth.service';
import { AuthUser } from '../../../../core/auth/auth.types';
import { CustomerTrackingService } from '../../service/customer-tracking.service';
import { trackedShipments, TrackedShipment } from './tracking-view';

interface TrackingSession {
  owner: AuthUser;
  accountNumber: string;
  password: string;
  database: string;
}

type TrackingState =
  | { kind: 'idle' | 'loading' | 'error' }
  | { kind: 'empty'; number: string }
  | { kind: 'ready'; shipments: TrackedShipment[] };

const initialState: TrackingState = { kind: 'idle' };

@Component({
  selector: 'app-track-shipment',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './track-shipment.html',
  styleUrl: './track-shipment.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrackShipment {
  private readonly auth = inject(AuthService);
  private readonly tracking = inject(CustomerTrackingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly searches = new Subject<{ session: TrackingSession; number: string }>();
  private readonly result = signal<{ owner: AuthUser; state: TrackingState } | null>(null);
  private readonly session = computed<TrackingSession | null>(() => {
    const owner = this.auth.currentUser();
    const accountNumber = owner?.accountNumber?.trim();
    if (owner?.role !== 'customer' || !accountNumber || !owner.apiUserPassword) return null;
    return {
      owner,
      accountNumber,
      password: owner.apiUserPassword,
      database: owner.activeDataBase?.trim() || 'integraontrack',
    };
  });

  protected readonly trackingNumber = new FormControl('', { nonNullable: true });
  protected readonly ready = signal(false);
  protected readonly canTrack = computed(() => this.session() !== null);
  protected readonly inputError = signal(false);
  protected readonly state = computed(() => {
    const result = this.result();
    return result?.owner === this.session()?.owner ? (result?.state ?? initialState) : initialState;
  });

  constructor() {
    afterNextRender(() => this.ready.set(true));
    this.searches
      .pipe(
        switchMap(({ session, number }) => {
          this.result.set({ owner: session.owner, state: { kind: 'loading' } });
          return this.tracking
            .track({
              TrackingNo: number,
              AccountNo: session.accountNumber,
              ActiveDataBase: session.database,
              AccountPWD: session.password,
            })
            .pipe(
              map((records): TrackingState => {
                const shipments = trackedShipments(records);
                return shipments.length > 0
                  ? { kind: 'ready', shipments }
                  : { kind: 'empty', number };
              }),
              catchError(() => of<TrackingState>({ kind: 'error' })),
              map((state) => ({ owner: session.owner, state })),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        if (result.owner === this.session()?.owner) this.result.set(result);
      });
  }

  protected search(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const session = this.session();
    if (!session || this.state().kind === 'loading') return;
    const number = this.trackingNumber.value.trim();
    this.inputError.set(!number);
    if (number) this.searches.next({ session, number });
  }
}
