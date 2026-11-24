import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';

export class CashAdvanceRowApprovalDto {
  @ApiProperty({ description: 'Cash Advance detail ID.' })
  @IsString()
  @Matches(/^\d+$/)
  detailId!: string;

  @ApiProperty({ description: 'Amount authorized for this employee row.', example: '5000.00' })
  @IsString()
  @Matches(/^\d{1,16}(\.\d{1,2})?$/)
  approvedAmount!: string;
}

export class ApprovalTransactionActionDto {
  @ApiPropertyOptional({ description: 'Use cashAdvanceRows to authorize each Cash Advance employee row.', deprecated: true })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,16}(\.\d{1,2})?$/)
  approvedAmount?: string;

  @ApiPropertyOptional({ type: [CashAdvanceRowApprovalDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CashAdvanceRowApprovalDto)
  cashAdvanceRows?: CashAdvanceRowApprovalDto[];

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @ApiPropertyOptional({
    description: 'Approver confirms the Cash Advance limit exception. Required to approve a Cash Advance submitted above a limit.',
  })
  @IsOptional()
  @IsBoolean()
  limitExceptionAcknowledged?: boolean;
}

export class ReturnApprovalTransactionDto {
  @ApiProperty({ maxLength: 500, description: 'Required reason explaining what the requester must revise.' })
  @IsString()
  @MaxLength(500)
  remarks!: string;
}
