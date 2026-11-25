import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../../../common/dto/pagination-meta.dto';

export class CollectionReceiptCopyFromCandidateDetailDto {
  @ApiProperty({ example: '101' })
  id: string;

  @ApiProperty({ example: 1 })
  lineNumber: number;

  @ApiProperty({ example: 'Consulting services' })
  description: string;

  @ApiPropertyOptional({ example: 'Monthly service fee' })
  particulars?: string | null;

  @ApiProperty({ example: 5000 })
  amount: number;

  @ApiProperty({ example: 5000 })
  grossAmount: number;

  @ApiProperty({ example: 4464.29 })
  netAmount: number;

  @ApiProperty({ example: 535.71 })
  vatAmount: number;

  @ApiProperty({ example: 0 })
  ewtAmount: number;

  @ApiPropertyOptional({ example: 'Sales' })
  responsibilityCenter?: string | null;
}

export class CollectionReceiptSourceReferenceDto {
  @ApiProperty({ enum: ['SQ', 'SO', 'DR', 'SQS'], example: 'SO' })
  moduleCode: string;

  @ApiProperty({ example: 'SO-00001' })
  moduleRefNo: string;

  @ApiProperty({ enum: ['Sales Quotation', 'Sales Order', 'Delivery Receipt', 'Service Quotation'], example: 'Sales Order' })
  sourceModule: string;

  @ApiPropertyOptional({ example: '123' })
  sourceRecordId?: string;

  @ApiPropertyOptional({ example: '2026-10-12' })
  referenceDate?: string;
}

export class CollectionReceiptCopyFromCandidateDto {
  @ApiProperty({ example: '125' })
  id: string;

  @ApiProperty({ enum: ['Billing', 'Billing Invoice', 'Billing Statement', 'Sales Invoice', 'Service Invoice'], example: 'Billing' })
  source: string;

  @ApiProperty({ example: 'B-00001' })
  sourceNo: string;

  @ApiProperty({ example: 'B-00001' })
  transactionNo: string;

  @ApiPropertyOptional({ example: 'INV-00001' })
  invoiceNo?: string | null;

  @ApiProperty({ example: '2026-09-23' })
  documentDate: string;

  @ApiProperty({ example: 1 })
  branchUnitId: number;

  @ApiPropertyOptional({ example: '1' })
  partyId?: string | null;

  @ApiProperty({ example: 'CUST-001' })
  partyCode: string;

  @ApiProperty({ example: 'Contoso Ltd.' })
  partyName: string;

  @ApiProperty({ example: 'PHP' })
  currency: string;

  @ApiPropertyOptional({ example: 'FIELD-SALES', nullable: true })
  responsibilityCenter?: string | null;

  @ApiProperty({ example: 1 })
  exchangeRate: number;

  @ApiProperty({ example: 10000 })
  amount: number;

  @ApiProperty({ example: 10000 })
  grossAmount: number;

  @ApiPropertyOptional({ example: '1010201000' })
  accountCode?: string;

  @ApiPropertyOptional({ example: 'Accounts Receivable - Trade' })
  accountTitle?: string;

  @ApiPropertyOptional({ example: 'Payment for September services' })
  remarks?: string | null;

  @ApiPropertyOptional({ type: () => [CollectionReceiptSourceReferenceDto] })
  sourceReferences?: CollectionReceiptSourceReferenceDto[];

  @ApiPropertyOptional({ description: 'CWT already deducted on the Sales Invoice (Sales Invoice source only).' })
  invoiceCwtAmount?: number;

  @ApiProperty({ type: () => [CollectionReceiptCopyFromCandidateDetailDto] })
  details: CollectionReceiptCopyFromCandidateDetailDto[];
}

export class CollectionReceiptCopyFromCandidatesResponseDto {
  @ApiProperty({ type: () => [CollectionReceiptCopyFromCandidateDto] })
  records: CollectionReceiptCopyFromCandidateDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  pagination: PaginationMetaDto;
}
