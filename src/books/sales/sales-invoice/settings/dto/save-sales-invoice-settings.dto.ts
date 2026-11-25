import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class SaveSalesInvoiceSettingsDto {
  @ApiPropertyOptional({ description: 'Branch override; omit for the company default.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Allow changing the payment terms defaulted from the linked Delivery Receipt or the customer on a Sales Invoice.',
  })
  @IsOptional()
  @IsBoolean()
  allowTermsOverride?: boolean;

  @ApiPropertyOptional({ default: true, description: 'Company is VAT-registered. When false, Sales Invoices carry no output VAT.' })
  @IsOptional()
  @IsBoolean()
  vatRegistered?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Selling prices are VAT inclusive unless the customer tax treatment says otherwise.' })
  @IsOptional()
  @IsBoolean()
  pricesVatInclusive?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Allow typing line discounts; when off, discounts come from Discount Maintenance only.' })
  @IsOptional()
  @IsBoolean()
  allowManualDiscounts?: boolean;

  @ApiPropertyOptional({ default: 0, minimum: 0, maximum: 100, description: 'Highest line discount as a percent of the line gross; 0 means no limit.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  maxLineDiscountPercent?: number;
}
