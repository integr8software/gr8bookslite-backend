import {
  PaymentVoucherLineSourceResponseDto,
  PaymentVoucherSourceModules,
  type PaymentVoucherSourceModule,
} from '../../cash-voucher/utils/payment-voucher-source';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DisbursementVoucherStatus } from '#gr8neo/prisma/books';

export class DisbursementVoucherDetailResponseDto extends PaymentVoucherLineSourceResponseDto {
  @ApiProperty({ description: 'Detail Primary Key ID', example: '1' })
  id: string;

  @ApiProperty({ description: 'Line Number', example: 1 })
  lineNumber: number;

  @ApiPropertyOptional({ description: 'Account ID', example: '1' })
  accountId?: string | null;

  @ApiProperty({ description: 'Account Code', example: '6001010000' })
  accountCode: string;

  @ApiProperty({ description: 'Account Title', example: 'Office Supplies Expense' })
  accountTitle: string;

  @ApiPropertyOptional({ description: 'Kind of generated line (input-vat, ewt, credit, payment-credit); null for user rows', example: null })
  generatedKind?: string | null;

  @ApiPropertyOptional({ description: 'Particulars', example: 'Office supplies for HQ' })
  particulars?: string | null;

  @ApiPropertyOptional({ description: 'Remarks', example: 'Monthly supplies replenishment' })
  remarks?: string | null;

  @ApiProperty({ description: 'Debit Amount', example: 5000.0 })
  debit: number;

  @ApiProperty({ description: 'Credit Amount', example: 0.0 })
  credit: number;

  @ApiProperty({ description: 'Gross Amount', example: 5000.0 })
  grossAmount: number;

  @ApiProperty({ description: 'Net of VAT Amount', example: 4464.29 })
  netOfVatAmount: number;

  @ApiPropertyOptional({ description: 'Input VAT Tax ID' })
  vatTypeId?: number | null;

  @ApiPropertyOptional({ description: 'ATC Tax ID' })
  atcId?: number | null;

  @ApiProperty({ enum: ['Inclusive', 'Gross Up', 'None'] })
  atcTreatment: string;

  @ApiPropertyOptional({ description: 'VAT Type / Label', example: 'VAT Inclusive' })
  vatType?: string | null;

  @ApiPropertyOptional({ description: 'VAT Code', example: 'VAT-IN' })
  vatCode?: string | null;

  @ApiProperty({ description: 'VAT Percent', example: 12.0 })
  vatPercent: number;

  @ApiProperty({ description: 'VAT Amount', example: 535.71 })
  vatAmount: number;

  @ApiPropertyOptional({ description: 'ATC Code', example: 'WI158' })
  atcCode?: string | null;

  @ApiProperty({ description: 'ATC Rate', example: 1.0 })
  atcRate: number;

  @ApiProperty({ description: 'ATC Amount', example: 44.64 })
  atcAmount: number;

  @ApiProperty({ description: 'Net Payable Amount', example: 4955.36 })
  netPayableAmount: number;

  @ApiPropertyOptional({ description: 'Party ID', example: '1' })
  partyId?: string | null;

  @ApiPropertyOptional({ description: 'Party Code', example: 'SUP-001' })
  partyCode?: string | null;

  @ApiPropertyOptional({ description: 'Party Name', example: 'National Bookstore' })
  partyName?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center ID', example: '1' })
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center Name / Snapshot', example: 'Admin Dept' })
  responsibilityCenter?: string | null;

  @ApiPropertyOptional({ description: 'Check Date (YYYY-MM-DD)', example: '2026-06-11' })
  checkDate?: string | null;

  @ApiPropertyOptional({ description: 'Check Number', example: 'CHK-123456' })
  checkNo?: string | null;

  @ApiPropertyOptional({ description: 'Check Status', example: 'Cleared' })
  checkStatus?: string | null;

  @ApiPropertyOptional({ description: 'Payment Schedule row of the copied Request for Payment this line pays', type: String, nullable: true })
  requestForPaymentScheduleId?: string | null;
}

export class DisbursementVoucherRecordResponseDto {
  @ApiProperty({ description: 'Disbursement Voucher ID', example: '1' })
  id: string;

  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  branchUnitId?: number | null;

  @ApiProperty({ description: 'Voucher Sequence Number', example: 'DV-2026-000001' })
  voucherNo: string;

  @ApiPropertyOptional({ description: 'Temporary identifier used until approval', type: String, nullable: true })
  temporaryTransactionNo?: string | null;

  @ApiProperty({ description: 'Document Date (YYYY-MM-DD)', example: '2026-06-11' })
  documentDate: string;

  @ApiPropertyOptional({ description: 'Payment Due Date (YYYY-MM-DD)', example: '2026-06-11' })
  paymentDueDate?: string | null;

  @ApiPropertyOptional({ description: 'Reference No Snapshot', example: 'REF-001' })
  referenceNo?: string | null;

  @ApiPropertyOptional({
    description: 'Copy From module, derived from the line source links (not stored)',
    enum: PaymentVoucherSourceModules,
    nullable: true,
  })
  sourceModule?: PaymentVoucherSourceModule | null;

  @ApiPropertyOptional({ description: 'Cash Advance this voucher reimburses', type: String, nullable: true })
  cashAdvanceReimbursementId?: string | null;

  @ApiPropertyOptional({ description: 'Fund this voucher establishes or increases', type: String, nullable: true })
  fundId?: string | null;

  @ApiPropertyOptional({ description: 'Purpose of the fund payment', enum: ['ESTABLISHMENT', 'INCREASE'], nullable: true })
  fundSourcePurpose?: 'ESTABLISHMENT' | 'INCREASE' | null;

  @ApiPropertyOptional({ description: 'Voucher Reference No', example: 'APV-2026-0001' })
  voucherReferenceNo?: string | null;

  @ApiPropertyOptional({ description: 'Invoice Reference No', example: 'INV-2026-0001' })
  invoiceReferenceNo?: string | null;

  @ApiProperty({ description: 'Payment Method', example: 'Check' })
  paymentMethod: string;

  @ApiPropertyOptional({ description: 'Payment Type ID', example: '1' })
  paymentTypeId?: string | null;

  @ApiPropertyOptional({ description: 'Payment-specific bank, check, transfer, or payee fields', type: 'object', additionalProperties: true })
  paymentDetails?: Record<string, unknown> | null;

  @ApiPropertyOptional({ description: 'Voucher attachment metadata', type: 'array', items: { type: 'object' } })
  attachments?: Record<string, unknown>[] | null;

  @ApiPropertyOptional({ description: 'Party Primary Key ID', example: '1' })
  partyId?: string | null;

  @ApiProperty({ description: 'Party Code', example: 'SUP-001' })
  partyCode: string;

  @ApiProperty({ description: 'Party Name', example: 'National Bookstore' })
  partyName: string;

  @ApiPropertyOptional({ description: 'Credit Chart Account ID', example: '1' })
  creditAccountId?: string | null;

  @ApiPropertyOptional({ description: 'Project ID', example: '1' })
  projectId?: string | null;

  @ApiPropertyOptional({ description: 'Project Code Snapshot', example: 'PRJ-01' })
  projectCodeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Project Name Snapshot', example: 'Main Office Expansion' })
  projectNameSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Cost Center / Project Code', example: 'CC-01' })
  costCenter?: string | null;

  @ApiPropertyOptional({ description: 'Project Code', example: 'PRJ-01' })
  projectCode?: string | null;

  @ApiPropertyOptional({ description: 'Project Name', example: 'Main Office Expansion' })
  projectName?: string | null;

  @ApiPropertyOptional({ description: 'Prepared By Name', example: 'John Doe' })
  preparedBy?: string | null;

  @ApiProperty({ description: 'Currency Code', example: 'PHP' })
  currency: string;

  @ApiProperty({ description: 'Exchange Rate', example: 1.0 })
  exchangeRate: number;

  @ApiProperty({ description: 'Total Voucher Amount (Disbursed)', example: 4900.0 })
  amount: number;

  @ApiPropertyOptional({ description: 'Disbursed Amount', example: 4900.0 })
  netPayableAmount?: number;

  @ApiPropertyOptional({ description: 'Gross Amount', example: 5000.0 })
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Remarks', example: 'Disbursement for supplies' })
  remarks?: string | null;

  @ApiProperty({ description: 'Status', enum: DisbursementVoucherStatus, example: DisbursementVoucherStatus.DRAFT })
  status: DisbursementVoucherStatus;

  @ApiPropertyOptional({ description: 'Journal entry number created for this voucher', example: '123' })
  journalEntryNo?: string | null;

  @ApiProperty({ description: 'Details / Line items', type: () => [DisbursementVoucherDetailResponseDto] })
  details: DisbursementVoucherDetailResponseDto[];

  @ApiPropertyOptional({ description: 'Created By User Name', example: 'System Administrator' })
  createdBy?: string | null;

  @ApiProperty({ description: 'Created Timestamp', example: '2026-06-11T08:30:00.000Z' })
  createdAt: string;

  @ApiPropertyOptional({ description: 'Updated By User Name', example: 'System Administrator' })
  updatedBy?: string | null;

  @ApiPropertyOptional({ description: 'Updated Timestamp', example: '2026-06-11T08:30:00.000Z' })
  updatedAt?: string | null;
}

export class DisbursementVoucherStatisticsDto {
  @ApiProperty({ description: 'Total Vouchers Count', example: 10 })
  totalVouchers: number;

  @ApiProperty({ description: 'Draft Vouchers Count', example: 2 })
  draftVouchers: number;

  @ApiProperty({ description: 'For Approval Vouchers Count', example: 3 })
  forApprovalVouchers: number;

  @ApiProperty({ description: 'Posted Vouchers Count', example: 4 })
  postedVouchers: number;

  @ApiProperty({ description: 'Disapproved Vouchers Count', example: 0 })
  disapprovedVouchers: number;

  @ApiProperty({ description: 'Cancelled Vouchers Count', example: 1 })
  cancelledVouchers: number;
}

export class DisbursementVoucherPaginationMetaDto {
  @ApiProperty({ description: 'Current Page', example: 1 })
  page: number;

  @ApiProperty({ description: 'Items per Page', example: 20 })
  limit: number;

  @ApiProperty({ description: 'Total Records Count', example: 50 })
  total: number;

  @ApiProperty({ description: 'Total Pages Count', example: 3 })
  totalPages: number;
}

export class DisbursementVoucherListResponseDto {
  @ApiProperty({ description: 'List of Disbursement Vouchers', type: () => [DisbursementVoucherRecordResponseDto] })
  data: DisbursementVoucherRecordResponseDto[];

  @ApiProperty({ description: 'Pagination Metadata', type: () => DisbursementVoucherPaginationMetaDto })
  meta: DisbursementVoucherPaginationMetaDto;

  @ApiPropertyOptional({ description: 'Voucher Status Statistics', type: () => DisbursementVoucherStatisticsDto })
  statistics?: DisbursementVoucherStatisticsDto;
}

export class DisbursementVoucherSingleResponseDto {
  @ApiProperty({ description: 'Disbursement Voucher Record', type: () => DisbursementVoucherRecordResponseDto })
  data: DisbursementVoucherRecordResponseDto;
}
