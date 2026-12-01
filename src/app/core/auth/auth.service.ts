import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { AuthUser } from './auth.types';

const SESSION_KEY = 'ten-shipments-auth-user';
const LEGACY_CREDENTIALS_KEY = 'customer-api-credentials-by-account';
const ADMIN_EMAIL = 'developer.sami@egyxpress.eg';
const ADMIN_PASSWORD = 'dev12345';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  readonly currentUser = signal<AuthUser | null>(this.readSession());

  constructor() {
    this.clearLegacyCredentials();
  }

  loginAdmin(email: string, password: string, rememberMe: boolean): boolean {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) return false;

    this.saveSession({ email: normalizedEmail, role: 'admin' }, rememberMe);
    return true;
  }

  loginCustomer(
    customer: Omit<AuthUser, 'role'>,
    rememberMe: boolean,
  ): void {
    this.saveSession({ ...customer, role: 'customer' }, rememberMe);
  }

  loginVisitor(displayName: string, apiUserId: string, apiUserPassword: string, rememberMe: boolean): void {
    this.saveSession({
      role: 'visitor',
      displayName: displayName.trim() || 'Visitor',
      apiUserId,
      apiUserPassword,
    }, rememberMe);
  }

  logout(): void {
    this.currentUser.set(null);
    if (isPlatformBrowser(this.platformId)) {
      this.removeStoredSession();
      this.clearLegacyCredentials();
    }
  }

  hasRole(role: AuthUser['role']): boolean {
    return this.currentUser()?.role === role;
  }

  private readSession(): AuthUser | null {
    if (!isPlatformBrowser(this.platformId)) return null;

    for (const storage of ['localStorage', 'sessionStorage'] as const) {
      try {
        const rawUser = this.document.defaultView?.[storage].getItem(SESSION_KEY);
        if (!rawUser) continue;
        const user = JSON.parse(rawUser) as AuthUser | null;
        if (user?.role === 'admin' || user?.role === 'customer' || user?.role === 'visitor') return user;
      } catch {
        // Storage can be blocked by browser settings. A new sign-in still works in memory.
      }
    }
    return null;
  }

  private saveSession(user: AuthUser, rememberMe: boolean): void {
    if (isPlatformBrowser(this.platformId)) {
      this.removeStoredSession();
      try {
        const storage = rememberMe ? 'localStorage' : 'sessionStorage';
        this.document.defaultView?.[storage].setItem(SESSION_KEY, JSON.stringify(user));
      } catch {
        // Keep the current tab usable when persistence is unavailable.
      }
    }
    this.currentUser.set(user);
  }

  private removeStoredSession(): void {
    for (const storage of ['localStorage', 'sessionStorage'] as const) {
      try {
        this.document.defaultView?.[storage].removeItem(SESSION_KEY);
      } catch {
        // The in-memory session is cleared independently.
      }
    }
  }

  private clearLegacyCredentials(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      this.document.defaultView?.localStorage.removeItem(LEGACY_CREDENTIALS_KEY);
    } catch {
      // Browser privacy settings can disable persistent storage.
    }
  }
}
