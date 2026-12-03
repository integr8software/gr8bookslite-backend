import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AcknowledgementReceiptStatus } from '#gr8neo/prisma/books';

export class AcknowledgementReceiptDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  lineNumber!: number;

  @ApiPropertyOptional({ nullable: true })
  checkNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  checkDate!: string | null;

  @ApiProperty()
  description!: string;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Account (Chart of Accounts ID) saved on the line.' })
  accountId!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  accountCode!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  accountTitle!: string | null;

  @ApiPropertyOptional({ nullable: true })
  partyCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  partyName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  particulars!: string | null;

  @ApiPropertyOptional({ nullable: true })
  referenceNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenterId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenter!: string | null;

  @ApiPropertyOptional({ nullable: true })
  vatType!: string | null;

  @ApiProperty()
  vatPercent!: number;

  @ApiPropertyOptional({ nullable: true })
  cwtCode!: string | null;

  @ApiProperty()
  cwtPercent!: number;

  @ApiProperty()
  netAmount!: number;

  @ApiProperty()
  vatAmount!: number;

  @ApiProperty()
  ewtAmount!: number;

  @ApiProperty()
  grossAmount!: number;

  @ApiProperty()
  totalReceived!: number;
}

export class AcknowledgementReceiptJournalEntryResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  referenceType!: string;

  @ApiProperty()
  referenceId!: string;

  @ApiProperty()
  lineNumber!: number;

  @ApiProperty()
  accountId!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiProperty()
  currencyCode!: string;

  @ApiProperty()
  exchangeRate!: number;

  @ApiPropertyOptional({ nullable: true })
  particulars!: string | null;

  @ApiProperty()
  debit!: number;

  @ApiProperty()
  credit!: number;

  @ApiPropertyOptional({ nullable: true })
  vatType!: string | null;

  @ApiPropertyOptional({ nullable: true })
  atcCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  partyCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  partyName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenterId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenter!: string | null;

  @ApiPropertyOptional({ nullable: true })
  refNo!: string | null;
}

export class AcknowledgementReceiptResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  transactionNo!: string;

  @ApiPropertyOptional({ nullable: true })
  temporaryId!: string | null;

  @ApiProperty()
  documentDate!: string;

  @ApiProperty()
  dueDate!: string;

  @ApiPropertyOptional({ nullable: true })
  receiptNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  referenceNo!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Fund returned through this receipt (Copy From Fund)' })
  fundId!: string | null;

  @ApiPropertyOptional({ nullable: true, enum: ['DECREASE', 'CLOSURE'], enumName: 'FundReturnPurpose' })
  fundReturnPurpose!: 'DECREASE' | 'CLOSURE' | null;

  @ApiPropertyOptional({ nullable: true, description: 'PCF/RF Count Sheet whose shortage or overage this receipt settles' })
  pcfRfCountSheetId!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Service Invoice this receipt was copied from' })
  serviceInvoiceId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  partyId!: string | null;

  @ApiProperty()
  customerCode!: string;

  @ApiProperty()
  customerName!: string;

  @ApiPropertyOptional({ nullable: true })
  billToName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paymentId!: string | null;

  @ApiProperty()
  isMultiCheckNumber!: boolean;

  @ApiPropertyOptional({ nullable: true })
  bankName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  fromBank!: string | null;

  @ApiPropertyOptional({ nullable: true })
  fromAccountNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  toBank!: string | null;

  @ApiPropertyOptional({ nullable: true })
  toAccountNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  paymentType!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['CASH', 'BANK_TRANSFER', 'CHECK', 'DIGITAL_WALLET', 'DEBIT_MEMO'],
    description: 'Payment Type classification; CASH settles to Cash on Hand.',
  })
  paymentClassification!: string | null;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  exchangeRate!: number;

  @ApiProperty()
  netAmount!: number;

  @ApiProperty()
  vatAmount!: number;

  @ApiProperty()
  wvatAmount!: number;

  @ApiProperty()
  ewtAmount!: number;

  @ApiProperty()
  discountAmount!: number;

  @ApiProperty()
  grossAmount!: number;

  @ApiProperty()
  receivableAccountId!: string;

  @ApiProperty()
  receivableAccountCode!: string;

  @ApiProperty()
  receivableAccountTitle!: string;

  @ApiPropertyOptional({ nullable: true })
  remarks!: string | null;

  @ApiProperty({ enum: AcknowledgementReceiptStatus })
  status!: AcknowledgementReceiptStatus;

  @ApiProperty({ type: [AcknowledgementReceiptDetailResponseDto] })
  details!: AcknowledgementReceiptDetailResponseDto[];

  @ApiProperty({ type: [AcknowledgementReceiptJournalEntryResponseDto] })
  journalEntries!: AcknowledgementReceiptJournalEntryResponseDto[];

  @ApiPropertyOptional({ nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true })
  updatedBy!: string | null;

  @ApiProperty()
  updatedAt!: string;
}

export class AcknowledgementReceiptStatisticsResponseDto {
  @ApiProperty()
  cancelledReceipts!: number;

  @ApiProperty()
  disapprovedReceipts!: number;

  @ApiProperty()
  draftReceipts!: number;

  @ApiProperty()
  forApprovalReceipts!: number;

  @ApiProperty()
  postedReceipts!: number;

  @ApiProperty()
  totalReceipts!: number;
}

export class AcknowledgementReceiptPermissionsResponseDto {
  @ApiProperty()
  canApprove!: boolean;

  @ApiProperty()
  canCancel!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canDisapprove!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiProperty()
  canPost!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canView!: boolean;
}

export class AcknowledgementReceiptPaginationResponseDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class AcknowledgementReceiptListResponseDto {
  @ApiProperty({ type: [AcknowledgementReceiptResponseDto] })
  receipts!: AcknowledgementReceiptResponseDto[];

  @ApiProperty({ type: AcknowledgementReceiptStatisticsResponseDto })
  statistics!: AcknowledgementReceiptStatisticsResponseDto;

  @ApiProperty({ type: AcknowledgementReceiptPaginationResponseDto })
  pagination!: AcknowledgementReceiptPaginationResponseDto;

  @ApiProperty({ type: AcknowledgementReceiptPermissionsResponseDto })
  permissions!: AcknowledgementReceiptPermissionsResponseDto;
}

export class AcknowledgementReceiptContainerResponseDto {
  @ApiProperty({ type: AcknowledgementReceiptResponseDto })
  receipt!: AcknowledgementReceiptResponseDto;

  @ApiProperty({ type: AcknowledgementReceiptPermissionsResponseDto })
  permissions!: AcknowledgementReceiptPermissionsResponseDto;
}

export class SaveAcknowledgementReceiptResponseDto extends AcknowledgementReceiptContainerResponseDto {
  @ApiProperty()
  message!: string;
}
