import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PettyCashReplenishmentStatus } from '#gr8neo/prisma/books';

export class UpdatePettyCashReplenishmentStatusDto {
  @ApiProperty({ description: 'Target Petty Cash Replenishment status', enum: PettyCashReplenishmentStatus, example: PettyCashReplenishmentStatus.APPROVED })
  @IsEnum(PettyCashReplenishmentStatus)
  status: PettyCashReplenishmentStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
