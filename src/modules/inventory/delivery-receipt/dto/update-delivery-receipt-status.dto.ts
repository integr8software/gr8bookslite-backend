import { IsIn, IsString } from 'class-validator';

export const DeliveryReceiptStatuses = ['Cancelled', 'Disapproved', 'Draft', 'For Approval', 'Posted'] as const;

export class UpdateDeliveryReceiptStatusDto {
  @IsString()
  @IsIn(DeliveryReceiptStatuses)
  status!: (typeof DeliveryReceiptStatuses)[number];
}
