import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { IsEnum, IsOptional, IsString } from 'class-validator';

export class UpdateRequestForPaymentStatusDto {
  @ApiProperty({ enum: RequestForPaymentStatus, example: RequestForPaymentStatus.APPROVED })
  @IsEnum(RequestForPaymentStatus)
  status: RequestForPaymentStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
