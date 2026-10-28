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
