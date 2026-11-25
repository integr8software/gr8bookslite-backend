import { ApiProperty } from '@nestjs/swagger';

export class SalesInvoiceSettingsResponseDto {
  @ApiProperty({ default: false, description: 'Users may change the payment terms defaulted from the linked Delivery Receipt or customer.' })
  allowTermsOverride!: boolean;

  @ApiProperty({ default: true, description: 'Company is VAT-registered. When false, Sales Invoices carry no output VAT.' })
  vatRegistered!: boolean;

  @ApiProperty({ default: false, description: 'Selling prices are VAT inclusive unless the customer tax treatment says otherwise.' })
  pricesVatInclusive!: boolean;

  @ApiProperty({ default: false, description: 'Allow typing line discounts; when off, discounts come from Discount Maintenance only.' })
  allowManualDiscounts!: boolean;

  @ApiProperty({ default: 0, description: 'Highest line discount as a percent of the line gross; 0 means no limit.' })
  maxLineDiscountPercent!: number;
}

export class SaveSalesInvoiceSettingsResponseDto {
  @ApiProperty({ type: () => SalesInvoiceSettingsResponseDto })
  salesInvoice!: SalesInvoiceSettingsResponseDto;
}
