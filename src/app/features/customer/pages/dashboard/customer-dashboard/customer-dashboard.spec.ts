import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminDataService } from '../../../../../Admin/shared/services/admin-data.service';
import { AuthService } from '../../../../../core/auth/auth.service';
import { CustomerDashboard } from './customer-dashboard';

describe('CustomerDashboard', () => {
  let component: CustomerDashboard;
  let fixture: ComponentFixture<CustomerDashboard>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CustomerDashboard],
      providers: [provideRouter([]), provideHttpClient()],
    }).compileComponents();

    fixture = TestBed.createComponent(CustomerDashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps shipment history and printing available when shipment creation is locked', () => {
    const dashboard: HTMLElement = fixture.nativeElement;
    expect(dashboard.querySelector('a[href="/customer/my-shipments"]')).not.toBeNull();
    expect(dashboard.querySelector('a[href="/customer/print-awb"]')).not.toBeNull();
    expect(dashboard.querySelector<HTMLButtonElement>('button[aria-describedby="allowance-message"]')?.disabled).toBe(true);
  });

  it('shows the newest package first while keeping its existing number', async () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    try {
      const data = TestBed.inject(AdminDataService);
      data.customers.set([{ id: 1, accountNumber: 'ACCOUNT1', isActive: true, createdAt: '2026-11-01' }]);
      data.packages.set([
        { id: 1, customerId: 1, shipmentLimit: 1, usedShipments: 0, isActive: true, createdAt: '2026-11-01' },
        { id: 2, customerId: 1, shipmentLimit: 1, usedShipments: 0, isActive: true, createdAt: '2026-11-02' },
      ]);
      TestBed.inject(AuthService).currentUser.set({ role: 'customer', accountNumber: 'ACCOUNT1' });
      await fixture.whenStable();

      const dashboard: HTMLElement = fixture.nativeElement;
      const labels = Array.from(dashboard.querySelectorAll('.package-name strong'), (label) => label.textContent);
      expect(labels).toEqual(['Package 2', 'Package 1']);
    } finally {
      storageWrite.mockRestore();
    }
  });
});
