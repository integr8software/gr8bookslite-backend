import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentTypeClassification, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { NavigablePaginationMetaDto } from '../../../../common/dto/pagination-meta.dto';
import { RequestForPaymentDetailResponseDto } from './request-for-payment-detail-response.dto';
import { RequestForPaymentNextScheduleDto } from './request-for-payment-next-schedule-response.dto';
import { RequestForPaymentScheduleDto } from './request-for-payment-schedule.dto';

export class RequestForPaymentVoucherReferenceDto {
  @ApiProperty({ description: 'Voucher type', enum: ['CV', 'DV', 'PCV'], example: 'DV' })
  type: 'CV' | 'DV' | 'PCV';

  @ApiProperty({ description: 'Voucher ID', example: '1' })
  id: string;

  @ApiProperty({ description: 'Voucher transaction number', example: 'DV000001' })
  transactionNo: string;

  @ApiProperty({ description: 'Voucher status', example: 'POSTED' })
  status: string;

  @ApiProperty({ description: 'Voucher document date (YYYY-MM-DD)', example: '2026-11-30' })
  documentDate: string;

  @ApiProperty({ description: 'Net payable amount of the voucher lines copied from this request', example: 12500 })
  amount: number;

  @ApiProperty({ description: 'Posted Disbursement Voucher whose checks are not all released yet', example: false })
  awaitingCheckRelease: boolean;
}

export class RequestForPaymentResponseDto {
  @ApiProperty({ description: 'ID', example: '1' })
  id: string;

  @ApiProperty({ description: 'Company ID', example: 1 })
  companyId: number;

  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  branchUnitId?: number | null;

  @ApiProperty({ description: 'Transaction Number', example: 'RFP-2026-000001' })
  transactionNo: string;

  @ApiPropertyOptional({ description: 'Temporary Transaction Number' })
  temporaryTransactionNo?: string | null;

  @ApiProperty({ description: 'Document Date', example: '2026-09-14' })
  documentDate: string;

  @ApiProperty({ description: 'Date Needed (ISO date and time)', example: '2026-09-21T09:00:00.000Z' })
  dateNeeded: string;

  @ApiPropertyOptional({ description: 'Party ID', example: '1' })
  partyId?: string | null;

  @ApiProperty({ description: 'Party Code Snapshot', example: 'SUP-001' })
  partyCode: string;

  @ApiProperty({ description: 'Party Name Snapshot', example: 'Acme Supplies' })
  partyName: string;

  @ApiPropertyOptional({ description: 'Terms ID', example: '1' })
  termId?: string | null;

  @ApiPropertyOptional({ description: 'Terms Name Snapshot', example: 'Net 30' })
  termName?: string | null;

  @ApiPropertyOptional({ description: 'Payment Type ID', example: '1' })
  paymentTypeId?: string | null;

  @ApiPropertyOptional({ description: 'Payment Type Name Snapshot', example: 'Check Payment' })
  paymentTypeName?: string | null;

  @ApiPropertyOptional({ description: 'Classification of the Payment Type (CASH routes to a Cash Voucher)', enum: PaymentTypeClassification })
  paymentTypeClassification?: PaymentTypeClassification | null;

  @ApiProperty({ description: 'Scheduled checks', type: () => [RequestForPaymentScheduleDto] })
  paymentSchedules: RequestForPaymentScheduleDto[];

  @ApiPropertyOptional({ description: 'Scheduled check the next Disbursement Voucher pays', type: () => RequestForPaymentNextScheduleDto, nullable: true })
  nextPaymentSchedule?: RequestForPaymentNextScheduleDto | null;

  @ApiProperty({ description: 'Vouchers that may pay the request', type: [String], enum: ['CV', 'DV'], example: ['DV'] })
  allowedVoucherTypes: Array<'CV' | 'DV'>;

  @ApiProperty({ description: 'Amount taken by vouchers that are not cancelled (Draft and For Approval included)', example: 0 })
  reservedAmount: number;

  @ApiProperty({ description: 'Amount paid by posted vouchers', example: 0 })
  paidAmount: number;

  @ApiProperty({ description: 'Amount still available to pay', example: 12500 })
  balanceAmount: number;

  @ApiPropertyOptional({ description: 'Vouchers that reserve or pay the request (single-record responses only)', type: [RequestForPaymentVoucherReferenceDto] })
  vouchers?: RequestForPaymentVoucherReferenceDto[];

  @ApiPropertyOptional({ description: 'Bank ID', example: '1' })
  bankId?: string | null;

  @ApiPropertyOptional({ description: 'Bank Account Number Snapshot', example: '001150002717' })
  bankAccountNo?: string | null;

  @ApiPropertyOptional({ description: 'Bank Name Snapshot', example: 'BDO' })
  bankName?: string | null;

  @ApiPropertyOptional({ description: 'Transfer Destination Bank Snapshot', example: 'BPI' })
  toBank?: string | null;

  @ApiPropertyOptional({ description: 'Transfer Destination Account Number Snapshot', example: '2390119283' })
  toAccountNo?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center ID', example: '1' })
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center Code Snapshot', example: 'RC-OPS' })
  responsibilityCenterCode?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center Snapshot', example: 'Operations' })
  responsibilityCenter?: string | null;

  @ApiPropertyOptional({ description: 'Project Code', example: 'PRJ-001' })
  projectCode?: string | null;

  @ApiPropertyOptional({ description: 'Project Name', example: 'Branch Expansion' })
  projectName?: string | null;

  @ApiProperty({ description: 'Currency Code', example: 'PHP' })
  currencyCode: string;

  @ApiProperty({ description: 'Exchange Rate', example: 1.0 })
  exchangeRate: number;

  @ApiProperty({ description: 'Total Amount', example: 12500.0 })
  amount: number;

  @ApiPropertyOptional({ description: 'Remarks', example: 'Urgent payment request' })
  remarks?: string | null;

  @ApiProperty({ description: 'Status', enum: RequestForPaymentStatus, example: RequestForPaymentStatus.DRAFT })
  status: RequestForPaymentStatus;

  @ApiProperty({ description: 'Created At', example: '2026-09-14T08:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ description: 'Updated At', example: '2026-09-14T08:00:00.000Z' })
  updatedAt: string;

  @ApiPropertyOptional({ description: 'Request Details', type: () => [RequestForPaymentDetailResponseDto] })
  details?: RequestForPaymentDetailResponseDto[];
}

export class RequestForPaymentListResponseDto {
  @ApiProperty({ type: () => [RequestForPaymentResponseDto] })
  items: RequestForPaymentResponseDto[];

  @ApiProperty({ type: () => NavigablePaginationMetaDto })
  meta: NavigablePaginationMetaDto;
}
