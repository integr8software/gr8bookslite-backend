import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { PcfRfCountSheetDenominationItemDto } from './pcf-rf-count-sheet-detail.dto';

export const PcfRfCountSheetFundTypes = ['PETTY_CASH', 'REVOLVING_FUND'] as const;
export type PcfRfCountSheetFundType = (typeof PcfRfCountSheetFundTypes)[number];
/** A save either keeps the sheet as a Draft or submits it. Submitting becomes FOR_APPROVAL, or APPROVED when PRCS has no active approval rule. */
export const PcfRfCountSheetSaveStatuses = ['DRAFT', 'FOR_APPROVAL'] as const;
export type PcfRfCountSheetSaveStatus = (typeof PcfRfCountSheetSaveStatuses)[number];
/** 24-hour HH:mm, as sent by the time picker. */
export const CountTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Why a count is made (decision 2026-11-28, round 2). */
export const PcfRfCountPurposes = ['REGULAR', 'SURPRISE', 'TURNOVER', 'CLOSURE'] as const;
export type PcfRfCountPurpose = (typeof PcfRfCountPurposes)[number];

/**
 * Unreleased checks and outstanding vouchers are not sent: the server pulls them for the custodian on every editable save
 * and freezes them on submit. The sheet number comes from the PCCS (petty cash) or RFCS (revolving fund) sequence.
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

  @ApiPropertyOptional({ description: 'Sheet number. Drafts use a temporary number; submission assigns the final number.', example: 'PCCSTMP-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sheetNo?: string;

  @ApiProperty({ description: 'Date of Count (when the physical cash count took place)', example: '2026-09-22' })
  @IsDateString()
  countDate!: string;

  @ApiProperty({ description: 'Time of Count, 24-hour HH:mm. New sheets default to 08:00.', example: '08:00' })
  @IsString()
  @Matches(CountTimePattern, { message: 'Enter the Time of Count as HH:mm.' })
  countTime!: string;

  @ApiProperty({ description: 'Fund counted. Its custodian, responsibility center and currency are used (decision 2026-11-28).', example: '1' })
  @IsString()
  @Matches(/^[1-9]\d*$/, { message: 'Select the fund to count.' })
  fundId!: string;

  @ApiPropertyOptional({
    enum: PcfRfCountPurposes,
    default: 'REGULAR',
    description:
      'Why the count is made. TURNOVER hands the fund to the incoming custodian once approved and settled; CLOSURE is the final count of a fund being closed.',
  })
  @IsOptional()
  @IsIn(PcfRfCountPurposes)
  countPurpose?: PcfRfCountPurpose;

  @ApiPropertyOptional({ description: 'TURNOVER only: the employee party who takes over the fund.', example: '15', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  incomingCustodianPartyId?: string | null;

  @ApiPropertyOptional({ description: 'Ignored: the custodian comes from the fund.', example: '12' })
  @IsOptional()
  @IsString()
  custodianPartyId?: string;

  @ApiPropertyOptional({
    description: 'Released checks found on hand, as `dvId:checkNo` keys from the sources endpoint. They count toward the fund.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  onHandCheckKeys?: string[];

  @ApiPropertyOptional({ description: 'The preparer confirms the checks marked on hand are physically held. Required to submit with checks on hand.' })
  @IsOptional()
  @IsBoolean()
  onHandChecksConfirmed?: boolean;

  @ApiPropertyOptional({ description: 'Ignored: the responsibility center comes from the fund.', example: '3' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ description: 'Ignored: the authorized amount is the funding received as of the count cutoff.', example: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Enter the Authorized Fund Amount with up to two decimal places.' })
  @Min(0, { message: 'The Authorized Fund Amount cannot be negative.' })
  authorizedFundAmount?: number;

  @ApiPropertyOptional({ description: 'Remarks / Findings', example: 'For replenishment' })
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({ description: 'Attachment metadata (OCR scan-and-store)', type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  attachments?: Record<string, unknown>[] | null;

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

/** Query for the fund sources of a count at its cutoff. */
export class GetPcfRfCountSheetSourcesQueryDto {
  @ApiProperty({ description: 'Fund counted', example: '1' })
  @IsString()
  @Matches(/^[1-9]\d*$/, { message: 'Select the fund to count.' })
  fundId!: string;

  @ApiProperty({ description: 'Date of Count', example: '2026-11-27' })
  @IsDateString()
  countDate!: string;

  @ApiProperty({ description: 'Time of Count, 24-hour HH:mm (Manila time)', example: '10:00' })
  @IsString()
  @Matches(CountTimePattern, { message: 'Enter the Time of Count as HH:mm.' })
  countTime!: string;
}
