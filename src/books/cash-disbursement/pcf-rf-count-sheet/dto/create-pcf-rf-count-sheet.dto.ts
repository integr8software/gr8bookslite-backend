import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { PcfRfCountSheetDenominationItemDto } from './pcf-rf-count-sheet-detail.dto';

export const PcfRfCountSheetFundTypes = ['PETTY_CASH', 'REVOLVING_FUND'] as const;
export type PcfRfCountSheetFundType = (typeof PcfRfCountSheetFundTypes)[number];
/** A save either keeps the sheet as a Draft or submits it. Submitting becomes FOR_APPROVAL, or SAVED when PRCS has no active approval rule. */
export const PcfRfCountSheetSaveStatuses = ['DRAFT', 'FOR_APPROVAL'] as const;
export type PcfRfCountSheetSaveStatus = (typeof PcfRfCountSheetSaveStatuses)[number];
/** 24-hour HH:mm, as sent by the time picker. */
export const CountTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Unreleased checks and outstanding vouchers are not sent: the server pulls them for the custodian on every editable save
 * and freezes them on submit. Fund code, name and authorized amount come from the selected PCF/RF fund.
 */
export class CreatePcfRfCountSheetDto {
  @ApiProperty({ enum: PcfRfCountSheetFundTypes, description: 'Chosen from the New PCF/RF Count Sheet menu.' })
  @IsIn(PcfRfCountSheetFundTypes)
  fundType!: PcfRfCountSheetFundType;

  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Sheet number. Drafts use a temporary number; submission assigns the final number.', example: 'PRCSTMP-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sheetNo?: string;

  @ApiProperty({ description: 'Count Date', example: '2026-09-22' })
  @IsDateString()
  countDate!: string;

  @ApiProperty({ description: 'Count Time, 24-hour HH:mm', example: '14:00' })
  @IsString()
  @Matches(CountTimePattern, { message: 'Enter the Count Time as HH:mm.' })
  countTime!: string;

  @ApiProperty({ description: 'PCF/RF fund ID. Its fund type must match the sheet.', example: '1' })
  @IsString()
  @IsNotEmpty({ message: 'Select a Fund.' })
  fundId!: string;

  @ApiPropertyOptional({ description: "Custodian employee party ID. Defaults to the fund's custodian.", example: '12' })
  @IsOptional()
  @IsString()
  custodianPartyId?: string;

  @ApiProperty({ description: 'Counted By', example: 'Accounting Department' })
  @IsString()
  @MaxLength(150)
  countedBy!: string;

  @ApiPropertyOptional({ description: "Where the count took place. Defaults to the fund's location.", example: 'Head Office' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  location?: string;

  @ApiPropertyOptional({ description: 'Remarks / Findings', example: 'For replenishment' })
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({ enum: PcfRfCountSheetSaveStatuses, default: 'DRAFT' })
  @IsOptional()
  @IsIn(PcfRfCountSheetSaveStatuses)
  status?: PcfRfCountSheetSaveStatus;

  @ApiProperty({ type: [PcfRfCountSheetDenominationItemDto], description: 'Denominations counted' })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PcfRfCountSheetDenominationItemDto)
  denominations!: PcfRfCountSheetDenominationItemDto[];
}
