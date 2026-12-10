import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

export const PcfRfDenominationKinds = ['BILL', 'COIN'] as const;
export type PcfRfDenominationKind = (typeof PcfRfDenominationKinds)[number];

/** One counted denomination. The server computes the amount. */
export class PcfRfCountSheetDenominationItemDto {
  @ApiProperty({ description: 'Denomination value', example: 1000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  denomination!: number;

  @ApiPropertyOptional({ enum: PcfRfDenominationKinds, description: 'Bill or coin (the same value can exist as both).' })
  @IsOptional()
  @IsIn(PcfRfDenominationKinds)
  kind?: PcfRfDenominationKind;

  @ApiProperty({ description: 'Whole-number quantity counted', example: 3 })
  @Type(() => Number)
  @IsInt({ message: 'Denomination quantity must be a whole number.' })
  @Min(0)
  @Max(1_000_000)
  quantity!: number;
}

export class PcfRfCountSheetDenominationDto {
  @ApiProperty() id!: string;
  @ApiProperty() denomination!: number;
  @ApiPropertyOptional({ enum: PcfRfDenominationKinds, nullable: true }) kind!: PcfRfDenominationKind | null;
  @ApiProperty() quantity!: number;
  @ApiProperty() amount!: number;
  @ApiProperty() sortOrder!: number;
}

/** Unreleased check row (Date, DV No., Bank, Check No., Payee, Amount). */
export class PcfRfCountSheetCheckDto {
  @ApiPropertyOptional({ nullable: true, type: String }) id?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) dvId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) dvNo!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) checkDate!: string | null;
  @ApiProperty() bankName!: string;
  @ApiProperty() checkNo!: string;
  @ApiProperty() payee!: string;
  @ApiProperty({ description: 'Combined Bank / Payee text kept for rows saved before the DV pull.' }) bankPayee!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ description: 'Released check found on hand (counts toward the fund)' }) isOnHand!: boolean;
  @ApiPropertyOptional({ nullable: true, enum: ['UNRELEASED', 'RELEASED'] }) checkStatus!: string | null;
}

/** Outstanding PCV (petty cash) or RF (revolving fund) row. */
export class PcfRfCountSheetVoucherDto {
  @ApiPropertyOptional({ nullable: true, type: String }) id?: string | null;
  @ApiProperty({ enum: ['PCV', 'RF'] }) sourceModule!: 'PCV' | 'RF';
  @ApiPropertyOptional({ nullable: true, type: String }) sourceId!: string | null;
  @ApiProperty() voucherNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) date!: string | null;
  @ApiProperty() payee!: string;
  @ApiProperty() particulars!: string;
  @ApiProperty() amount!: number;
}
