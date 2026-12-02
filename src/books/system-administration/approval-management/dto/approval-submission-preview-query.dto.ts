import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Matches, Min } from 'class-validator';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export class ApprovalSubmissionPreviewQueryDto {
  @ApiProperty({ description: 'Module code, for example CA, RFP, PCV, RF, PCR, RFR or JV.' })
  @Matches(/^[A-Z]{1,10}$/)
  moduleCode: string;

  @ApiProperty({ description: 'Document amount used to match amount-based approval rules.' })
  @Matches(/^\d{1,16}(\.\d{1,4})?$/)
  amount: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  branchUnitId?: number;
}
