import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ServiceInvoiceDetailDto } from './service-invoice-detail.dto';
import { ServiceInvoiceJournalEntryDto } from './service-invoice-journal-entry.dto';

export class CreateServiceInvoiceDto {
  @ApiPropertyOptional({
    description: 'Save and submit: the invoice becomes FOR_APPROVAL when an active SVI approval rule matches its amount. Omitted or false keeps it DRAFT.',
  })
  @IsOptional()
  @IsBoolean()
  submitForApproval?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string | null;

  @IsDateString()
  documentDate!: string;

  @IsDateString()
  dueDate!: string;

  @ApiPropertyOptional({ description: 'Start of the service period covered by the invoice.', nullable: true })
  @IsOptional()
  @IsDateString()
  dateFrom?: string | null;

  @ApiPropertyOptional({ description: 'End of the service period covered by the invoice.', nullable: true })
  @IsOptional()
  @IsDateString()
  dateTo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  invoiceNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNo?: string | null;

  @ApiPropertyOptional({ description: "The customer's own purchase order number.", nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  customerPoNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string | null;

  @IsString()
  @MaxLength(80)
  customerCode!: string;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  billToName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactPerson?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  contactNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  businessStyle?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  projectCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  projectName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  projectRef?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  salesAssociate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  teamAssigned?: string | null;

  @IsString()
  @MaxLength(10)
  currency!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  vatAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  wvatAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  ewtAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  discountAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  grossAmount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  termId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  terms?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  receivableAccountId?: string | null;

  @IsString()
  @MaxLength(20)
  receivableAccountCode!: string;

  @IsString()
  @MaxLength(250)
  receivableAccountTitle!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true } })
  attachments?: Record<string, unknown>[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceInvoiceDetailDto)
  details!: ServiceInvoiceDetailDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceInvoiceJournalEntryDto)
  journalEntries!: ServiceInvoiceJournalEntryDto[];
}
