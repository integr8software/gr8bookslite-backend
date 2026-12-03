import { ApiProperty } from '@nestjs/swagger';
import { BillingRefundReason, BillingRefundStatus, BillingReturnRequestStatus, BillingReturnTargetType } from '#gr8neo/prisma/core';

export class WorkspaceReturnTargetResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  label!: string;
}

export class WorkspaceReturnableItemResponseDto {
  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  companyName!: string;

  @ApiProperty()
  paymentAttemptId!: number;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty({ type: String, description: 'ISO date-time' })
  paidAt!: string;

  @ApiProperty()
  amountInCents!: number;

  @ApiProperty()
  refundableInCents!: number;

  @ApiProperty()
  suggestedAmountInCents!: number;

  @ApiProperty({ enum: BillingReturnTargetType })
  targetType!: BillingReturnTargetType;

  @ApiProperty({ type: () => [WorkspaceReturnTargetResponseDto] })
  targets!: WorkspaceReturnTargetResponseDto[];
}

export class WorkspaceReturnRequestItemResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  companyName!: string;

  @ApiProperty({ enum: BillingReturnTargetType })
  targetType!: BillingReturnTargetType;

  @ApiProperty()
  targetLabel!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty({ enum: BillingRefundReason })
  reason!: BillingRefundReason;

  @ApiProperty({ nullable: true, type: String })
  notes!: string | null;

  @ApiProperty()
  suggestedAmountInCents!: number;

  @ApiProperty({ nullable: true, type: Number })
  approvedAmountInCents!: number | null;

  @ApiProperty({ enum: BillingReturnRequestStatus })
  status!: BillingReturnRequestStatus;

  @ApiProperty({ nullable: true, type: String })
  reviewNotes!: string | null;

  @ApiProperty({ enum: BillingRefundStatus, nullable: true })
  refundStatus!: BillingRefundStatus | null;

  @ApiProperty({ type: String, description: 'ISO date-time' })
  createdAt!: string;

  @ApiProperty({ nullable: true, type: String, description: 'ISO date-time' })
  reviewedAt!: string | null;
}

export class WorkspaceReturnAndRefundResponseDto {
  @ApiProperty({ type: () => [WorkspaceReturnRequestItemResponseDto] })
  requests!: WorkspaceReturnRequestItemResponseDto[];

  @ApiProperty({ type: () => [WorkspaceReturnableItemResponseDto] })
  returnableItems!: WorkspaceReturnableItemResponseDto[];
}
