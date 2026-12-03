import { Routes } from '@angular/router';
import { adminGuard } from './core/auth/admin.guard';
import { customerGuard } from './core/auth/customer.guard';
import { visitorGuard } from './core/auth/visitor.guard';
import {
  complaintHistorySegment, complaintSegment, legacyComplaintHistorySegment,
} from './core/routing/complaint-paths';

const loadMyShipments = () =>
  import('./features/customer/pages/my-shipments/my-shipments').then((component) => component.MyShipments);
const loadPickup = () =>
  import('./features/customer/pages/pickup/pickup').then((component) => component.Pickup);
const loadPickupRequested = () =>
  import('./features/customer/pages/pickup-requested/pickup-requested').then((component) => component.PickupRequested);
const loadTrackShipment = () =>
  import('./features/customer/pages/track-shipment/track-shipment').then((component) => component.TrackShipment);
const loadComplaint = () =>
  import('./features/customer/pages/complaint/complaint').then((component) => component.ComplaintPage);
const loadComplaintQuery = () =>
  import('./features/customer/pages/complaint-query/complaint-query').then((component) => component.ComplaintQueryPage);

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  {
    path: 'login',
    loadComponent: () =>
      import('./Auth/components/login/login/login').then((component) => component.Login),
  },
  {
    path: '',
    canActivateChild: [adminGuard],
    loadComponent: () =>
      import('./Admin/shared/components/admin-layout/admin-layout').then((component) => component.AdminLayout),
    children: [
      { path: 'adminDashboard', loadComponent: () =>
        import('./Admin/components/dashboard/dashboard').then((component) => component.Dashboard) },
      { path: 'admCustomer', loadComponent: () =>
        import('./Admin/components/prepaid-customer/prepaid-customer').then((component) => component.PrepaidCustomer) },
      { path: 'admpackages', loadComponent: () =>
        import('./Admin/components/packeges/packeges').then((component) => component.Packeges) },
      { path: 'adminActivity', loadComponent: () =>
        import('./Admin/components/activity-log/activity-log').then((component) => component.ActivityLog) },
      { path: 'adminAlerts', loadComponent: () =>
        import('./Admin/components/alerts/alerts').then((component) => component.Alerts) },
    ],
  },
  {
    path: 'customer',
    canActivate: [customerGuard],
    loadComponent: () =>
      import('./layouts/customer-layout/customer-layout').then((component) => component.CustomerLayout),
    children: [
      { path: 'my-shipments', loadComponent: loadMyShipments },
      { path: 'pickup', loadComponent: loadPickup },
      { path: 'pickup-requested', loadComponent: loadPickupRequested },
      { path: 'track-shipment', loadComponent: loadTrackShipment },
      { path: complaintSegment, title: 'New complaint', loadComponent: loadComplaint },
      { path: complaintHistorySegment, title: 'Complaint history', loadComponent: loadComplaintQuery },
      { path: legacyComplaintHistorySegment, pathMatch: 'full', redirectTo: complaintHistorySegment },
      {
        path: 'print-awb',
        loadComponent: () =>
          import('./features/customer/pages/printAWB/printnow/printnow')
            .then((component) => component.Printnow),
      },
      {
        path: 'create-shipment',
        loadComponent: () =>
          import('./features/customer/pages/create-shipment/create-shipment')
            .then((component) => component.CreateShipmentPage),
      },
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/customer/pages/dashboard/customer-dashboard/customer-dashboard')
            .then((component) => component.CustomerDashboard),
      },
      { path: '**', redirectTo: '/customer' },
    ],
  },
  {
    path: 'visitor',
    canActivate: [visitorGuard],
    loadComponent: () =>
      import('./layouts/customer-layout/customer-layout').then((component) => component.CustomerLayout),
    children: [
      { path: 'my-shipments', loadComponent: loadMyShipments },
      { path: 'pickup', loadComponent: loadPickup },
      { path: 'pickup-requested', loadComponent: loadPickupRequested },
      { path: 'track-shipment', loadComponent: loadTrackShipment },
      {
        path: 'print-awb',
        loadComponent: () =>
          import('./features/customer/pages/printAWB/printnow/printnow')
            .then((component) => component.Printnow),
      },
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/customer/pages/dashboard/visitor-dashboard/visitor-dashboard')
            .then((component) => component.VisitorDashboard),
      },
      { path: '**', redirectTo: '/visitor' },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
