import { ApiProperty } from '@nestjs/swagger';
import { RequestForPaymentStatus } from '@prisma/client';
import { IsEnum } from 'class-validator';

export class UpdateRequestForPaymentStatusDto {
  @ApiProperty({ enum: RequestForPaymentStatus, example: RequestForPaymentStatus.APPROVED })
  @IsEnum(RequestForPaymentStatus)
  status: RequestForPaymentStatus;
}
