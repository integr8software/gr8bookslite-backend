import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export const DisbursementVoucherCheckReleaseStatuses = ['RELEASED', 'UNRELEASED'] as const;
export type DisbursementVoucherCheckReleaseStatus = (typeof DisbursementVoucherCheckReleaseStatuses)[number];

export class SetDisbursementVoucherCheckReleaseDto {
  @ApiProperty({ description: 'Check number on this Disbursement Voucher.', example: '000123' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  checkNo!: string;

  @ApiProperty({ enum: DisbursementVoucherCheckReleaseStatuses, description: 'RELEASED records a release; UNRELEASED undoes one (correction).' })
  @IsIn(DisbursementVoucherCheckReleaseStatuses)
  status!: DisbursementVoucherCheckReleaseStatus;

  @ApiPropertyOptional({ description: 'Release date. Required when status is RELEASED.', example: '2026-11-22' })
  @IsOptional()
  @IsDateString()
  releasedAt?: string;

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

  @ApiPropertyOptional({ description: 'Required when changing or undoing a check that is already released (authorized correction).', maxLength: 500 })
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
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) lastCorrectionReason!: string | null;
}

export class DisbursementVoucherCheckReleaseListDto {
  @ApiProperty() dvId!: string;
  @ApiProperty() dvNo!: string;
  @ApiProperty({ description: 'True when the DV status allows recording releases (POSTED or CLOSED).' }) canRelease!: boolean;
  @ApiProperty({ type: () => DisbursementVoucherCheckReleaseDto, isArray: true }) checks!: DisbursementVoucherCheckReleaseDto[];
}
