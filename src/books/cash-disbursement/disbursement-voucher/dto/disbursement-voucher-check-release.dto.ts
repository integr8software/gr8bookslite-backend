import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  DisbursementVoucherCheckStatuses as DisbursementVoucherCheckReleaseStatuses,
  type DisbursementVoucherCheckStatus as DisbursementVoucherCheckReleaseStatus,
} from '../utils/disbursement-voucher-check-status.util';

export { DisbursementVoucherCheckReleaseStatuses };
export type { DisbursementVoucherCheckReleaseStatus };

export class SetDisbursementVoucherCheckReleaseDto {
  @ApiProperty({ description: 'Check number on this Disbursement Voucher.', example: '000123' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  checkNo!: string;

  @ApiProperty({
    enum: DisbursementVoucherCheckReleaseStatuses,
    description:
      'RELEASED records a release; CLEARED marks a released check as encashed; CANCELLED voids the check; UNRELEASED undoes a release (correction). CLEARED and CANCELLED are final.',
  })
  @IsIn(DisbursementVoucherCheckReleaseStatuses)
  status!: DisbursementVoucherCheckReleaseStatus;

  @ApiPropertyOptional({
    description: 'Release date and time (ISO; without an offset it is Manila time, a date alone means 00:00). Required when status is RELEASED.',
    example: '2026-11-22T14:00:00+08:00',
  })
  @IsOptional()
  @IsDateString()
  releasedAt?: string;

  @ApiPropertyOptional({
    description: 'Date and time the check cleared at the bank (same format). Required when status is CLEARED.',
    example: '2026-11-25T09:00:00+08:00',
  })
  @IsOptional()
  @IsDateString()
  clearedAt?: string;

  @ApiPropertyOptional({ description: 'Person the check was released to. Required when status is RELEASED.', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  releasedTo?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({
    description: 'Required when undoing or cancelling a check that is already released, and when cancelling any check.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  correctionReason?: string;
}

export class DisbursementVoucherCheckReleaseDto {
  @ApiProperty() checkNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) checkDate!: string | null;
  @ApiProperty() bankName!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ enum: DisbursementVoucherCheckReleaseStatuses }) releaseStatus!: DisbursementVoucherCheckReleaseStatus;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedTo!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedBy!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) clearedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) clearedBy!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) cancelledAt!: string | null;
  @ApiProperty({ enum: DisbursementVoucherCheckReleaseStatuses, isArray: true, description: 'Statuses this check can change to.' })
  allowedStatuses!: DisbursementVoucherCheckReleaseStatus[];
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) lastCorrectionReason!: string | null;
}

export class DisbursementVoucherCheckReleaseListDto {
  @ApiProperty() dvId!: string;
  @ApiProperty() dvNo!: string;
  @ApiProperty({ description: 'True when the DV status allows recording releases (POSTED or CLOSED) and the user has Disbursement Voucher Update permission.' })
  canRelease!: boolean;
  @ApiProperty({ type: () => DisbursementVoucherCheckReleaseDto, isArray: true }) checks!: DisbursementVoucherCheckReleaseDto[];
}
