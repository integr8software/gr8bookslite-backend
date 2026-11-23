import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { CreatePcfRfCountSheetDto, PcfRfCountSheetFundTypes, type PcfRfCountSheetFundType } from './create-pcf-rf-count-sheet.dto';

/** The fund type is fixed when the count sheet is created. Only Draft and Disapproved sheets can be edited. */
export class UpdatePcfRfCountSheetDto extends PartialType(OmitType(CreatePcfRfCountSheetDto, ['fundType'] as const)) {}

/** Status actions outside approval. Approve and disapprove go through Approval Management; submitting is a save with status FOR_APPROVAL. */
export const PcfRfCountSheetStatusActions = ['DRAFT', 'CANCELLED', 'SAVED'] as const;
export type PcfRfCountSheetStatusAction = (typeof PcfRfCountSheetStatusActions)[number];

export class UpdatePcfRfCountSheetStatusDto {
  @ApiProperty({
    enum: PcfRfCountSheetStatusActions,
    description: 'DRAFT recalls a For Approval or Disapproved sheet (or reopens a Saved one when approval is off). CANCELLED cancels. SAVED uncancels.',
  })
  @IsIn(PcfRfCountSheetStatusActions)
  status!: PcfRfCountSheetStatusAction;
}

/** Submitted sheets of the same fund type, custodian and count date. */
export class GetPcfRfCountSheetDuplicatesQueryDto {
  @ApiProperty({ enum: PcfRfCountSheetFundTypes })
  @IsIn(PcfRfCountSheetFundTypes)
  fundType!: PcfRfCountSheetFundType;

  @ApiProperty({ description: 'Custodian employee party ID' })
  @IsString()
  @IsNotEmpty()
  custodianPartyId!: string;

  @ApiProperty({ example: '2026-11-23' })
  @IsDateString()
  countDate!: string;

  @ApiPropertyOptional({ description: 'The sheet being edited, left out of the result' })
  @IsOptional()
  @IsString()
  excludeId?: string;
}
