import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { RevolvingFundStatus } from '#gr8neo/prisma/books';

export class UpdateRevolvingFundStatusDto {
  @ApiProperty({ description: 'Target Revolving Fund status', enum: RevolvingFundStatus, example: RevolvingFundStatus.APPROVED })
  @IsEnum(RevolvingFundStatus)
  status: RevolvingFundStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
