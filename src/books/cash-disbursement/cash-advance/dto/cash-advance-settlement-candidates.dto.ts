import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min, Matches } from 'class-validator';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export const CashAdvanceSourceResponseSchema = {
  type: 'object' as const,
  nullable: true,
  required: ['id', 'no'],
  properties: {
    id: { type: 'string' as const, description: 'Cash Advance ID.' },
    no: { type: 'string' as const, description: 'Cash Advance transaction number.' },
  },
};

export class GetCashAdvanceReceiptSourceQueryDto {
  @ApiProperty({ enum: ['AR', 'CR', 'OR'] })
  @IsIn(['AR', 'CR', 'OR'])
  documentType: 'AR' | 'CR' | 'OR';

  @ApiProperty()
  @Matches(/^[1-9]\d*$/)
  documentId: string;
}

export class GetCashAdvanceVoucherSourceQueryDto {
  @ApiProperty({ enum: ['CV', 'DV', 'JV'] })
  @IsIn(['CV', 'DV', 'JV'])
  documentType: 'CV' | 'DV' | 'JV';

  @ApiProperty()
  @Matches(/^[1-9]\d*$/)
  documentId: string;
}

export class GetCashAdvanceProcessSourcesQueryDto {
  @ApiProperty({ enum: ['CV', 'DV', 'JV', 'AR', 'CR', 'OR'] })
  @IsIn(['CV', 'DV', 'JV', 'AR', 'CR', 'OR'])
  documentType!: 'CV' | 'DV' | 'JV' | 'AR' | 'CR' | 'OR';

  @ApiProperty()
  @Matches(/^[1-9]\d*$/)
  documentId!: string;
}

export class CashAdvanceProcessSourceDto {
  @ApiProperty() id!: string;
  @ApiProperty() no!: string;
  @ApiProperty({ enum: ['ADVANCE_RELEASE', 'LIQUIDATION', 'REFUND', 'REIMBURSEMENT'] })
  role!: 'ADVANCE_RELEASE' | 'LIQUIDATION' | 'REFUND' | 'REIMBURSEMENT';
}

export class CashAdvanceProcessSourcesResponseDto {
  @ApiProperty({ type: [CashAdvanceProcessSourceDto] })
  sources!: CashAdvanceProcessSourceDto[];
}

export class GetCashAdvanceSettlementCandidatesQueryDto {
  @ApiProperty({ enum: ['REFUND', 'REIMBURSEMENT'] })
  @IsIn(['REFUND', 'REIMBURSEMENT'])
  purpose: 'REFUND' | 'REIMBURSEMENT';

  @ApiPropertyOptional({ enum: ['AR', 'CR', 'OR', 'CV', 'DV'], description: 'Target module for settlement Copy From.' })
  @IsOptional()
  @IsIn(['AR', 'CR', 'OR', 'CV', 'DV'])
  documentType?: 'AR' | 'CR' | 'OR' | 'CV' | 'DV';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  branchUnitId?: number;
}

export class CashAdvanceSettlementCandidateDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  transactionNo!: string;

  @ApiProperty()
  documentDate!: string;

  @ApiProperty({ nullable: true, type: Number })
  branchUnitId!: number | null;

  @ApiProperty({ nullable: true, type: String })
  partyId!: string | null;

  @ApiProperty()
  partyCode!: string;

  @ApiProperty()
  partyName!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  exchangeRate!: number;

  @ApiProperty()
  availableAmount!: number;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiPropertyOptional()
  journalVoucherNo?: string;

  @ApiPropertyOptional()
  journalVoucherId?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  remarks?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Project of the liquidation JV, else of the Cash Advance.' })
  projectId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  projectCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  projectName?: string | null;

  @ApiPropertyOptional()
  employeePayableAmount?: number;

  @ApiPropertyOptional()
  disbursementTypeId?: string;

  @ApiPropertyOptional()
  disbursementTypeName?: string;

  @ApiPropertyOptional({ description: 'Refund candidates: Cash Advance Type name, used as the receipt Collection Type.' })
  cashAdvanceTypeName?: string;

  @ApiProperty({ enum: ['REFUND', 'REIMBURSEMENT'] })
  purpose!: 'REFUND' | 'REIMBURSEMENT';
}

export class CashAdvanceSettlementCandidatesResponseDto {
  @ApiProperty({ type: () => CashAdvanceSettlementCandidateDto, isArray: true })
  records!: CashAdvanceSettlementCandidateDto[];
}
