import { inject, Injectable } from '@angular/core';
import { ExcelExportService } from '../../../shared/services/excel-export.service';
import { Customer } from '../models/customer.model';

@Injectable({ providedIn: 'root' })
export class CustomerExcelExportService {
  private readonly excelExport = inject(ExcelExportService);

  download(customers: Customer[], dateFrom = '', dateTo = ''): void {
    const suffix = dateFrom || dateTo
      ? `${dateFrom || 'start'}-to-${dateTo || 'today'}`
      : new Date().toISOString().slice(0, 10);

    this.excelExport.download({
      name: 'Customers',
      columns: [
        { label: 'Account number', width: 26 },
        { label: 'Status', width: 16 },
        { label: 'Added date', width: 18 },
      ],
      rows: customers.map((customer) => [
        customer.accountNumber,
        customer.isActive ? 'Active' : 'Inactive',
        customer.createdAt.slice(0, 10),
      ]),
    }, `prepaid-customers-${suffix}.xlsx`);
  }
}
