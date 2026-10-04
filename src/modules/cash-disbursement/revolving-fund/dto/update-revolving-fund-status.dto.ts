import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { RevolvingFundStatus } from '@prisma/client';

export class UpdateRevolvingFundStatusDto {
  @ApiProperty({ description: 'Target Revolving Fund status', enum: RevolvingFundStatus, example: RevolvingFundStatus.POSTED })
  @IsEnum(RevolvingFundStatus)
  status: RevolvingFundStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
