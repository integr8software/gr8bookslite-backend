import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentTypeClassification } from '#gr8neo/prisma/books';
import { RequestForPaymentNextScheduleDto } from '../../dto/request-for-payment-next-schedule-response.dto';

export class RequestForPaymentVoucherCandidateLineDto {
  @ApiProperty({ example: '34' })
  id: string;

  @ApiProperty({ example: 1 })
  lineNumber: number;

  @ApiPropertyOptional()
  date?: string | null;

  @ApiPropertyOptional()
  particulars?: string | null;

  @ApiPropertyOptional()
  partyId?: string | null;

  @ApiPropertyOptional()
  supplierCode?: string | null;

  @ApiPropertyOptional()
  supplierName?: string | null;

  @ApiPropertyOptional()
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional()
  responsibilityCenterCode?: string | null;

  @ApiPropertyOptional()
  responsibilityCenter?: string | null;

  @ApiPropertyOptional()
  disbursementTypeId?: string | null;

  @ApiPropertyOptional()
  disbursementType?: string | null;

  @ApiPropertyOptional()
  accountId?: string | null;

  @ApiPropertyOptional()
  accountCode?: string | null;

  @ApiPropertyOptional()
  accountTitle?: string | null;

  @ApiPropertyOptional()
  vatTypeId?: number | null;

  @ApiPropertyOptional()
  vatType?: string | null;

  @ApiProperty()
  vatPercent: number;

  @ApiProperty()
  vatAmount: number;

  @ApiProperty()
  netOfVatAmount: number;

  @ApiPropertyOptional()
  atcId?: number | null;

  @ApiPropertyOptional()
  atcCode?: string | null;

  @ApiProperty({ enum: ['Inclusive', 'Gross Up', 'None'] })
  atcTreatment: string;

  @ApiProperty()
  atcRate: number;

  @ApiProperty()
  atcAmount: number;

  @ApiProperty({ description: 'Entered amount' })
  amount: number;

  @ApiProperty()
  grossAmount: number;

  @ApiProperty()
  netPayableAmount: number;

  @ApiProperty({ description: 'Net payable amount not yet taken by other vouchers' })
  availableAmount: number;
}

export class RequestForPaymentVoucherCandidateDto {
  @ApiProperty({ example: '12' })
  id: string;

  @ApiProperty({ example: 'Request for Payment' })
  source: string;

  @ApiProperty({ example: 'RFP-2026-000012' })
  sourceNo: string;

  @ApiProperty({ example: 'RFP-2026-000012' })
  transactionNo: string;

  @ApiProperty({ example: '2026-11-25' })
  documentDate: string;

  @ApiProperty({ description: 'Date Needed (ISO date and time)', example: '2026-11-30T09:00:00.000Z' })
  dateNeeded: string;

  @ApiPropertyOptional()
  branchUnitId?: number | null;

  @ApiPropertyOptional()
  partyId?: string | null;

  @ApiProperty()
  partyCode: string;

  @ApiProperty()
  partyName: string;

  @ApiPropertyOptional()
  paymentTypeId?: string | null;

  @ApiPropertyOptional()
  paymentTypeName?: string | null;

  @ApiPropertyOptional({ enum: PaymentTypeClassification })
  paymentTypeClassification?: PaymentTypeClassification | null;

  @ApiProperty({ type: [String], enum: ['CV', 'DV'] })
  allowedVoucherTypes: Array<'CV' | 'DV'>;

  @ApiPropertyOptional()
  bankId?: string | null;

  @ApiPropertyOptional()
  bankName?: string | null;

  @ApiPropertyOptional()
  bankAccountNo?: string | null;

  @ApiPropertyOptional()
  toBank?: string | null;

  @ApiPropertyOptional()
  toAccountNo?: string | null;

  @ApiPropertyOptional()
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional()
  responsibilityCenter?: string | null;

  @ApiPropertyOptional()
  projectId?: string | null;

  @ApiPropertyOptional()
  projectCode?: string | null;

  @ApiPropertyOptional()
  projectName?: string | null;

  @ApiProperty({ example: 'PHP' })
  currency: string;

  @ApiProperty({ example: 1 })
  exchangeRate: number;

  @ApiPropertyOptional()
  remarks?: string | null;

  @ApiProperty({ description: 'Net payable total of the request' })
  amount: number;

  @ApiProperty({ description: 'Taken by vouchers that are not cancelled' })
  reservedAmount: number;

  @ApiProperty({ description: 'Paid by posted vouchers' })
  paidAmount: number;

  @ApiProperty({ description: 'Still available to pay' })
  availableAmount: number;

  @ApiPropertyOptional({ description: 'Scheduled check the next Disbursement Voucher pays', type: () => RequestForPaymentNextScheduleDto, nullable: true })
  nextPaymentSchedule?: RequestForPaymentNextScheduleDto | null;

  @ApiProperty({ type: () => [RequestForPaymentVoucherCandidateLineDto] })
  details: RequestForPaymentVoucherCandidateLineDto[];
}

export class RequestForPaymentVoucherCandidatesResponseDto {
  @ApiProperty({ type: () => [RequestForPaymentVoucherCandidateDto] })
  records: RequestForPaymentVoucherCandidateDto[];

  @ApiProperty({ example: { page: 1, limit: 50, total: 1, totalPages: 1 } })
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
