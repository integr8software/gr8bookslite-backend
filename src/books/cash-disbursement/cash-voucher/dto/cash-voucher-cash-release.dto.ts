import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CashVoucherCashStatuses, type CashVoucherCashStatus } from '../utils/cash-voucher-cash-release.util';

export class SetCashVoucherCashReleaseDto {
  @ApiProperty({
    enum: CashVoucherCashStatuses,
    description: 'RELEASED records or corrects the cash release; UNRELEASED undoes it (correction, needs a reason).',
  })
  @IsIn(CashVoucherCashStatuses)
  status!: CashVoucherCashStatus;

  @ApiPropertyOptional({
    description: 'Release date and time (ISO; without an offset it is Manila time, a date alone means 00:00). Required when status is RELEASED.',
    example: '2026-12-02T14:00:00+08:00',
  })
  @IsOptional()
  @IsDateString()
  releasedAt?: string;

  @ApiPropertyOptional({ description: 'Person the cash was released to. Required when status is RELEASED.', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  releasedTo?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ description: 'Required when changing or undoing a cash release.', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  correctionReason?: string;
}

export class CashVoucherCashReleaseDto {
  @ApiProperty() cvId!: string;
  @ApiProperty() cvNo!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ description: 'True when the CV is Posted or Closed and the user has Cash Voucher Update permission.' }) canRelease!: boolean;
  @ApiProperty({ enum: CashVoucherCashStatuses }) releaseStatus!: CashVoucherCashStatus;
  @ApiProperty({ enum: CashVoucherCashStatuses, isArray: true, description: 'Statuses the cash can change to.' }) allowedStatuses!: CashVoucherCashStatus[];
  @ApiPropertyOptional({ nullable: true, type: String }) releasedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedTo!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedBy!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) lastCorrectionReason!: string | null;
}
