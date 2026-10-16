import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PurchaseRequestStatus } from '#gr8neo/prisma/books';

export class UpdatePurchaseRequestStatusDto {
  @ApiProperty({ enum: PurchaseRequestStatus })
  @IsEnum(PurchaseRequestStatus)
  status!: PurchaseRequestStatus;
}
