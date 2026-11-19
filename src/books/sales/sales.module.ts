import { Module } from '@nestjs/common';
import { BillingModule } from './billing/billing.module';
import { BillingStatementModule } from './billing-statement/billing-statement.module';
import { ServiceInvoiceModule } from './service-invoice/service-invoice.module';
import { BillingInvoiceModule } from './billing-invoice/billing-invoice.module';
import { SalesInvoiceModule } from './sales-invoice/sales-invoice.module';
import { SalesQuotationModule } from './sales-quotation/sales-quotation.module';
import { ServiceQuotationModule } from './service-quotation/service-quotation.module';
import { SalesOrderModule } from './sales-order/sales-order.module';

@Module({
  imports: [
    ServiceInvoiceModule,
    ServiceQuotationModule,
    BillingInvoiceModule,
    BillingStatementModule,
    BillingModule,
    SalesInvoiceModule,
    SalesQuotationModule,
    SalesOrderModule,
  ],
})
export class SalesModule {}
