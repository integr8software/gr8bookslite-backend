import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { CreatePcfRfCountSheetDto, PcfRfCountSheetFundTypes, type PcfRfCountSheetFundType } from './create-pcf-rf-count-sheet.dto';

/** The fund type is fixed when the count sheet is created. Only Draft and Disapproved sheets can be edited. */
export class UpdatePcfRfCountSheetDto extends PartialType(OmitType(CreatePcfRfCountSheetDto, ['fundType'] as const)) {}

/** Status actions outside approval. Approve and disapprove go through Approval Management; submitting is a save with status FOR_APPROVAL. */
export const PcfRfCountSheetStatusActions = ['DRAFT', 'CANCELLED'] as const;
export type PcfRfCountSheetStatusAction = (typeof PcfRfCountSheetStatusActions)[number];

export class UpdatePcfRfCountSheetStatusDto {
  @ApiProperty({
    enum: PcfRfCountSheetStatusActions,
    description: 'DRAFT recalls a For Approval or Disapproved sheet, or uncancels a Cancelled one (back to Draft for re-approval). CANCELLED cancels.',
  })
  @IsIn(PcfRfCountSheetStatusActions)
  status!: PcfRfCountSheetStatusAction;
}

/**
 * Authorized funding adjustment (decision 2026-12-02): keeps recognized overage in the fund by raising its allocation.
 * The amount is the sheet's total retained excess; 0 reverses the retention.
 */
export class RetainPcfRfCountSheetExcessDto {
  @ApiProperty({ example: 500, description: 'Total recognized excess kept in the fund (0 reverses the retention)' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  @ApiPropertyOptional({ description: 'Authorization reference or reason' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

/** Submitted sheets of the same fund type, fund and count date. */
export class GetPcfRfCountSheetDuplicatesQueryDto {
  @ApiProperty({ enum: PcfRfCountSheetFundTypes })
  @IsIn(PcfRfCountSheetFundTypes)
  fundType!: PcfRfCountSheetFundType;

  // One custodian can hold several funds, so a repeat count is matched per fund.
  @ApiProperty({ description: 'Fund ID' })
  @IsString()
  @IsNotEmpty()
  fundId!: string;

  @ApiProperty({ example: '2026-11-23' })
  @IsDateString()
  countDate!: string;

  @ApiPropertyOptional({ description: 'The sheet being edited, left out of the result' })
  @IsOptional()
  @IsString()
  excludeId?: string;
}
