import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';

describe('AuthService browser persistence', () => {
  it('removes the legacy account credential collection and restores the existing session', () => {
    const sessionKey = 'ten-shipments-auth-user';
    const legacyKey = 'customer-api-credentials-by-account';
    const session = { role: 'customer', accountNumber: 'ACCOUNT1', apiUserId: 'user' };
    try {
      localStorage.setItem(legacyKey, '{"ACCOUNT1":{"userId":"user","userPwd":"mock-password"}}');
      sessionStorage.setItem(sessionKey, JSON.stringify(session));

      const auth = TestBed.inject(AuthService);
      expect(auth.currentUser()).toEqual(session);
      expect(localStorage.getItem(legacyKey)).toBeNull();

      auth.loginCustomer({ accountNumber: 'ACCOUNT1', apiUserId: 'user', apiUserPassword: 'mock-password' }, false);
      expect(localStorage.getItem(legacyKey)).toBeNull();
      expect(sessionStorage.getItem(sessionKey)).toContain('ACCOUNT1');
      auth.logout();
      expect(sessionStorage.getItem(sessionKey)).toBeNull();
      expect(auth.currentUser()).toBeNull();
    } finally {
      localStorage.removeItem(legacyKey);
      sessionStorage.removeItem(sessionKey);
    }
  });
});
