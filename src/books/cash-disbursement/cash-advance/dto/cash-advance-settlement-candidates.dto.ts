import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export class GetCashAdvanceSettlementCandidatesQueryDto {
  @ApiProperty({ enum: ['REFUND', 'REIMBURSEMENT'] })
  @IsIn(['REFUND', 'REIMBURSEMENT'])
  purpose: 'REFUND' | 'REIMBURSEMENT';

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

  @ApiProperty({ enum: ['REFUND', 'REIMBURSEMENT'] })
  purpose!: 'REFUND' | 'REIMBURSEMENT';
}

export class CashAdvanceSettlementCandidatesResponseDto {
  @ApiProperty({ type: () => CashAdvanceSettlementCandidateDto, isArray: true })
  records!: CashAdvanceSettlementCandidateDto[];
}
