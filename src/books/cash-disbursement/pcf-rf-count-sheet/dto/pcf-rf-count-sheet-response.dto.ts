import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PcfRfCountSheetCheckDto, PcfRfCountSheetDenominationDto, PcfRfCountSheetVoucherDto } from './pcf-rf-count-sheet-detail.dto';

export class PcfRfCountSheetSuggestionResponseDto {
  @ApiProperty() sheetNo!: string;
  @ApiProperty() temporarySheetNo!: string;
  @ApiProperty() branchUnitId!: number;
  @ApiProperty({ enum: ['AUTO', 'MANUAL'] }) inputMode!: string;
}

export class PcfRfCountSheetCustodianDefaultResponseDto {
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Employee party linked to the logged-in user, if any.' }) partyId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) partyCode!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) partyName!: string | null;
}

export class PcfRfUnreleasedCheckDto {
  @ApiProperty() dvId!: string;
  @ApiProperty() dvNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) date!: string | null;
  @ApiProperty() bankName!: string;
  @ApiProperty() checkNo!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() amount!: number;
}

export class PcfRfUnreleasedChecksResponseDto {
  @ApiProperty({ type: () => PcfRfUnreleasedCheckDto, isArray: true }) records!: PcfRfUnreleasedCheckDto[];
  @ApiProperty() total!: number;
}

export class PcfRfOutstandingVoucherDto {
  @ApiProperty({ enum: ['PCV', 'RF'] }) sourceModule!: 'PCV' | 'RF';
  @ApiProperty() id!: string;
  @ApiProperty() voucherNo!: string;
  @ApiProperty() date!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() particulars!: string;
  @ApiProperty() amount!: number;
}

export class PcfRfOutstandingVouchersResponseDto {
  @ApiProperty({ type: () => PcfRfOutstandingVoucherDto, isArray: true }) records!: PcfRfOutstandingVoucherDto[];
  @ApiProperty() total!: number;
}

export class PcfRfCountSheetResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() sheetNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) temporarySheetNo?: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) branchUnitId?: number | null;
  @ApiProperty() countDate!: string;
  @ApiProperty() countTime!: string;
  @ApiProperty({ enum: ['PETTY_CASH', 'REVOLVING_FUND'] }) fundType!: 'PETTY_CASH' | 'REVOLVING_FUND';
  @ApiPropertyOptional({ nullable: true, type: String }) custodianPartyId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Custodian party code at the time of the last save' }) custodianCodeSnapshot!:
    | string
    | null;
  @ApiProperty({ description: 'Custodian name at the time of the last save' }) custodianNameSnapshot!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) responsibilityCenterId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) responsibilityCenterCode!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) responsibilityCenterName!: string | null;
  @ApiProperty({ type: 'array', items: { type: 'object' } }) attachments!: Record<string, unknown>[];
  @ApiProperty() remarks!: string;
  @ApiProperty() totalCashOnHand!: number;
  @ApiProperty() totalUnreleasedChecks!: number;
  @ApiProperty() totalCashAndChecks!: number;
  @ApiProperty() totalOutstandingPcvs!: number;
  @ApiProperty() actualPettyCashOnHand!: number;
  @ApiProperty() authorizedFundAmount!: number;
  @ApiProperty() overShortAmount!: number;
  @ApiProperty({ enum: ['DRAFT', 'FOR_APPROVAL', 'APPROVED', 'DISAPPROVED', 'CANCELLED'] }) status!: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) createdByUserId?: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) updatedByUserId?: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) createdBy?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) updatedBy?: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) approvedByUserId?: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) approvedBy?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) approvedAt?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) disapprovedAt?: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) cancelledAt?: string | null;
  @ApiProperty({ type: () => PcfRfCountSheetDenominationDto, isArray: true }) denominations!: PcfRfCountSheetDenominationDto[];
  @ApiProperty({ type: () => PcfRfCountSheetCheckDto, isArray: true }) checks!: PcfRfCountSheetCheckDto[];
  @ApiProperty({ type: () => PcfRfCountSheetVoucherDto, isArray: true }) vouchers!: PcfRfCountSheetVoucherDto[];
  @ApiProperty() createdAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) updatedAt?: string | null;
}

export class PcfRfCountSheetPaginationDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class PcfRfCountSheetListResponseDto {
  @ApiProperty({ type: () => PcfRfCountSheetResponseDto, isArray: true }) records!: PcfRfCountSheetResponseDto[];
  @ApiProperty({ type: () => PcfRfCountSheetPaginationDto }) pagination!: PcfRfCountSheetPaginationDto;
}

export class PcfRfCountSheetDuplicateDto {
  @ApiProperty() id!: string;
  @ApiProperty() sheetNo!: string;
  @ApiProperty() countTime!: string;
  @ApiProperty({ enum: ['FOR_APPROVAL', 'APPROVED'] }) status!: string;
}

export class PcfRfCountSheetDuplicatesResponseDto {
  @ApiProperty({ type: () => PcfRfCountSheetDuplicateDto, isArray: true, description: 'Submitted sheets for the same fund type, custodian and date' })
  records!: PcfRfCountSheetDuplicateDto[];
}

export class PcfRfCountSheetDeleteResponseDto {
  @ApiProperty() message!: string;
}
