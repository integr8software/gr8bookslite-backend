import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class SalesInvoiceNumberRegisterQueryDto {
  @ApiProperty({ description: 'Branch whose SI series is listed.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;
}

export class SalesInvoiceNumberRegisterRowDto {
  @ApiProperty() id!: string;
  @ApiProperty() transactionNo!: string;
  @ApiProperty() invoiceDate!: string;
  @ApiProperty() customerName!: string;
  @ApiProperty({ enum: ['Issued', 'Voided'] }) status!: 'Issued' | 'Voided';
  @ApiProperty({ description: 'Sales Invoice document status.' }) documentStatus!: string;
  @ApiProperty() issuedAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) voidedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) voidedBy!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) voidReason!: string | null;
}

export class SalesInvoiceNumberRegisterResponseDto {
  @ApiProperty() branchUnitId!: number;
  @ApiProperty({ type: () => SalesInvoiceNumberRegisterRowDto, isArray: true }) rows!: SalesInvoiceNumberRegisterRowDto[];
  @ApiProperty({ type: String, isArray: true, description: 'Numbers missing between the lowest and highest issued SI No.' }) gaps!: string[];
}
