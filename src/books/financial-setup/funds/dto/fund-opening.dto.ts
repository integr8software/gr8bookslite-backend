import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { FundOpeningItemSource, FundOpeningStatus } from '#gr8neo/prisma/books';

/** One outstanding historical voucher at the opening cutoff (an eligible app voucher, or an external voucher already booked). */
export class FundOpeningItemDto {
  @ApiProperty({ enum: FundOpeningItemSource }) @IsEnum(FundOpeningItemSource) sourceType!: FundOpeningItemSource;
  @ApiPropertyOptional({ description: 'APP_VOUCHER: the PCV (petty cash) or RF (revolving fund) id to adopt' })
  @IsOptional()
  @IsString()
  voucherId?: string;
  @ApiPropertyOptional({ maxLength: 80, description: 'EXTERNAL: the historical voucher number' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  externalReferenceNo?: string;
  @ApiPropertyOptional({ description: 'EXTERNAL: voucher date (YYYY-MM-DD)' }) @IsOptional() @IsDateString() voucherDate?: string;
  @ApiPropertyOptional({ maxLength: 255, description: 'EXTERNAL: supplier / payee of the historical expense' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiPropertyOptional({ description: 'EXTERNAL: historical gross amount (evidence only)' }) @IsOptional() @IsNumber() @Min(0) grossAmount?: number;
  @ApiPropertyOptional({ description: 'EXTERNAL: historical VAT (evidence only, never posted again)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  vatAmount?: number;
  @ApiPropertyOptional({ description: 'EXTERNAL: historical withholding (evidence only, never posted again)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  atcAmount?: number;
  @ApiPropertyOptional({ description: 'EXTERNAL: historical net paid amount' }) @IsOptional() @IsNumber() @Min(0) netPayableAmount?: number;
  @ApiProperty({ description: 'Cash still to be replenished at the cutoff' }) @IsNumber() @Min(0) remainingAmount!: number;
  @ApiPropertyOptional({ type: 'array', items: { type: 'object' }, description: 'Evidence (required for an external voucher)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  attachments?: Record<string, unknown>[] | null;
}

export class SaveFundOpeningDto {
  @ApiProperty({ description: 'Opening cutoff; a date-time without offset is Asia/Manila', example: '2026-12-01T08:00' })
  @IsString()
  @IsNotEmpty()
  openingCutoffAt!: string;
  @ApiProperty({ description: 'Authorized allocation' }) @IsNumber() @Min(0) authorizedAmount!: number;
  @ApiProperty({ description: 'Actual cash on hand at the cutoff' }) @IsNumber() @Min(0) cashAmount!: number;
  @ApiProperty({ type: [FundOpeningItemDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => FundOpeningItemDto)
  items!: FundOpeningItemDto[];
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @ApiPropertyOptional({ type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  attachments?: Record<string, unknown>[] | null;
  @ApiPropertyOptional({ description: 'Submit for approval after saving' }) @IsOptional() @IsBoolean() submit?: boolean;
}

export const FundOpeningStatusActions = ['SUBMIT', 'RECALL', 'CANCEL'] as const;
export type FundOpeningStatusAction = (typeof FundOpeningStatusActions)[number];

export class UpdateFundOpeningStatusDto {
  @ApiProperty({ enum: FundOpeningStatusActions }) @IsIn(FundOpeningStatusActions) action!: FundOpeningStatusAction;
  @ApiPropertyOptional({ maxLength: 500, description: 'Required to cancel an approved opening' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class FundOpeningItemResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() lineNumber!: number;
  @ApiProperty({ enum: FundOpeningItemSource }) sourceType!: FundOpeningItemSource;
  @ApiPropertyOptional({ nullable: true, type: String }) voucherId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) voucherNo!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) externalReferenceNo!: string | null;
  @ApiProperty() voucherDate!: string;
  @ApiProperty() supplierName!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description!: string | null;
  @ApiProperty() grossAmount!: number;
  @ApiProperty() vatAmount!: number;
  @ApiProperty() atcAmount!: number;
  @ApiProperty() netPayableAmount!: number;
  @ApiProperty() remainingAmount!: number;
  @ApiProperty({ type: 'array', items: { type: 'object' } }) attachments!: Record<string, unknown>[];
}

export class FundOpeningResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() fundId!: string;
  @ApiProperty() transactionNo!: string;
  @ApiProperty({ enum: FundOpeningStatus }) status!: FundOpeningStatus;
  @ApiProperty() openingCutoffAt!: string;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() authorizedAmount!: number;
  @ApiProperty() cashAmount!: number;
  @ApiProperty() outstandingAmount!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
  @ApiProperty({ type: 'array', items: { type: 'object' } }) attachments!: Record<string, unknown>[];
  @ApiPropertyOptional({ nullable: true, type: String }) submittedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) approvedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) disapprovedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) cancelledAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) cancelReason!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: [FundOpeningItemResponseDto] }) items!: FundOpeningItemResponseDto[];
}

export class FundOpeningContainerResponseDto {
  @ApiPropertyOptional({ type: FundOpeningResponseDto, nullable: true, description: 'The live opening, else the latest one' })
  opening!: FundOpeningResponseDto | null;
  @ApiProperty({ type: [FundOpeningResponseDto], description: 'Every opening of the fund, newest first (audit history)' })
  history!: FundOpeningResponseDto[];
  @ApiProperty({ description: 'A new opening can be prepared (Pending fund, no live opening or establishment payment)' })
  canPrepare!: boolean;
}

export class SaveFundOpeningResponseDto {
  @ApiProperty() message!: string;
  @ApiProperty({ type: FundOpeningResponseDto }) opening!: FundOpeningResponseDto;
}

export class FundOpeningCandidateResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() voucherNo!: string;
  @ApiProperty() documentDate!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedAt!: string | null;
  @ApiProperty() partyName!: string;
  @ApiProperty({ description: 'Full voucher amount (no replenishment line covers it yet)' }) amount!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
}

export class FundOpeningCandidatesResponseDto {
  @ApiProperty({ type: [FundOpeningCandidateResponseDto] }) candidates!: FundOpeningCandidateResponseDto[];
}
