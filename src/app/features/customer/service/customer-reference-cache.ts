import { inject, Injectable } from '@angular/core';
import { defer, Observable, shareReplay, tap, timeout } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthUser } from '../../../core/auth/auth.types';

@Injectable({ providedIn: 'root' })
export class CustomerReferenceCache {
  private readonly auth = inject(AuthService);
  private readonly sessions = new WeakMap<AuthUser, Map<string, Observable<unknown>>>();

  read<T extends { Code: string }>(
    userId: string,
    password: string,
    key: string,
    load: () => Observable<T>,
    isComplete: (response: T) => boolean = () => true,
  ): Observable<T> {
    const session = this.auth.currentUser();
    const request = defer(load).pipe(timeout(20_000));
    if (!session || session.apiUserId !== userId || session.apiUserPassword !== password) return request;

    let entries = this.sessions.get(session);
    if (!entries) {
      entries = new Map();
      this.sessions.set(session, entries);
    }
    const cached = entries.get(key);
    if (cached) return cached as Observable<T>;

    const pending = request.pipe(
      tap((response) => {
        if ((String(response.Code) !== '101' || !isComplete(response)) && entries.get(key) === pending) {
          entries.delete(key);
        }
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    entries.set(key, pending);
    return pending;
  }
}
