import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PettyCashVoucherStatus } from '@prisma/client';

export class UpdatePettyCashVoucherStatusDto {
  @ApiProperty({ description: 'Target Petty Cash Voucher status', enum: PettyCashVoucherStatus, example: PettyCashVoucherStatus.SAVED })
  @IsEnum(PettyCashVoucherStatus)
  status: PettyCashVoucherStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
