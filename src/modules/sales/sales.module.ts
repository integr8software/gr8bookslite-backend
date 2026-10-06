import { Module } from '@nestjs/common';
import { BillingModule } from './billing/billing.module';
import { BillingStatementModule } from './billing-statement/billing-statement.module';
import { ServiceInvoiceModule } from './service-invoice/service-invoice.module';
import { BillingInvoiceModule } from './billing-invoice/billing-invoice.module';
import { SalesInvoiceModule } from './sales-invoice/sales-invoice.module';

@Module({
  imports: [ServiceInvoiceModule, BillingInvoiceModule, BillingStatementModule, BillingModule, SalesInvoiceModule],
})
export class SalesModule {}
