import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from '@angular/core';

@Component({
  selector: 'app-visitor-dashboard',
  templateUrl: './visitor-dashboard.html',
  styleUrl: './visitor-dashboard.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VisitorDashboard {
  private readonly plans = viewChild.required<ElementRef<HTMLElement>>('plans');
  private readonly inquiryDialog = viewChild.required<ElementRef<HTMLDialogElement>>('inquiryDialog');
  private readonly inquiryForm = viewChild.required<ElementRef<HTMLFormElement>>('inquiryForm');

  protected readonly selectedPackage = signal<string | null>(null);
  protected readonly packages = [
    { name: '10 shipments', description: 'For occasional shipments.' },
    { name: '20 shipments', description: 'For regular dispatches.' },
    { name: 'Custom shipment limit', description: 'Agree on a shipment allowance for your business.' },
  ];

  protected explorePackages(): void {
    const plans = this.plans().nativeElement;
    plans.focus({ preventScroll: true });
    plans.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  protected openInquiry(packageName: string | null = null): void {
    this.selectedPackage.set(packageName);
    this.inquiryForm().nativeElement.reset();
    this.inquiryDialog().nativeElement.showModal();
  }
}
