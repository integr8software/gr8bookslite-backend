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

  @ApiPropertyOptional({ example: '421', description: 'Cash Voucher ID. Required when moduleCode is CV.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashVoucherId?: string;

  @ApiPropertyOptional({ example: '422', description: 'Cash Advance ID. Required when moduleCode is CA.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cashAdvanceId?: string;

  @ApiPropertyOptional({ example: '419', description: 'Petty Cash Voucher ID. Required when moduleCode is PCV.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  pettyCashVoucherId?: string;

  @ApiPropertyOptional({ example: '420', description: 'Petty Cash Replenishment ID. Required when moduleCode is PCR.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  pettyCashReplenishmentId?: string;

  @ApiPropertyOptional({ example: '423', description: 'Revolving Fund ID. Required when moduleCode is RF.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  revolvingFundId?: string;

  @ApiPropertyOptional({ example: '424', description: 'Revolving Fund Replenishment ID. Required when moduleCode is RFR.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  revolvingFundReplenishmentId?: string;

  @ApiPropertyOptional({ example: '425', description: 'Request For Payment ID. Required when moduleCode is RFP.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  requestForPaymentId?: string;

  @ApiPropertyOptional({ example: '426', description: 'Advances To Suppliers ID. Required when moduleCode is ATS.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  advancesToSuppliersId?: string;

  @ApiPropertyOptional({ example: '427', description: 'PCF/RF Count Sheet ID. Required when moduleCode is PCCS (petty cash) or RFCS (revolving fund).' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  pcfRfCountSheetId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  branchUnitId?: number;
}
