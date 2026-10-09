import { IsIn, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export const DeliveryReceiptStatuses = ['Cancelled', 'Disapproved', 'Draft', 'For Approval', 'Posted'] as const;

export class UpdateDeliveryReceiptStatusDto {
  @ApiProperty({ description: 'New delivery receipt status', enum: DeliveryReceiptStatuses, example: 'For Approval' })
  @IsString()
  @IsIn(DeliveryReceiptStatuses)
  status!: (typeof DeliveryReceiptStatuses)[number];
}
