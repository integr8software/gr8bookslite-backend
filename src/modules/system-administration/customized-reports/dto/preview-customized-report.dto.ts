import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsObject, IsOptional, IsPositive, IsString } from 'class-validator';

export class PreviewCustomizedReportDto {
  @ApiPropertyOptional({ description: 'Mapped browser-local Sales Quotation report data. Required when moduleCode is SQ.' })
  @IsOptional()
  @IsObject()
  salesQuotationData?: Record<string, unknown>;

  @ApiPropertyOptional({ example: '123', description: 'Disbursement Voucher ID. Required when moduleCode is DV.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  disbursementVoucherId?: string;

  @ApiPropertyOptional({ example: '294', description: 'Purchase Request ID. Required when moduleCode is PR.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  purchaseRequestId?: string;

  @ApiPropertyOptional({ example: '315', description: 'Purchase Order ID. Required when moduleCode is PO.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  purchaseOrderId?: string;

  @ApiPropertyOptional({ example: '418', description: 'Accounts Payable Voucher ID. Required when moduleCode is APV.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountsPayableVoucherId?: string;

  @ApiPropertyOptional({ description: 'Petty Cash Replenishment ID. Required when moduleCode is PCR.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  pettyCashReplenishmentId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  branchUnitId?: number;
}
