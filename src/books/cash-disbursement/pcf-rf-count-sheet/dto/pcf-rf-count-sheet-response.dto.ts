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

/** A check of a DV that funds the fund or pays its replenishment, as of the count cutoff. */
export class PcfRfFundCheckDto {
  @ApiProperty({ description: 'dvId:checkNo, sent back in onHandCheckKeys to mark a released check as on hand' }) key!: string;
  @ApiProperty() dvId!: string;
  @ApiProperty() dvNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) date!: string | null;
  @ApiProperty() bankName!: string;
  @ApiProperty() checkNo!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ enum: ['UNRELEASED', 'RELEASED'], description: 'UNRELEASED is shown only; a RELEASED check counts when it is on hand' })
  status!: 'UNRELEASED' | 'RELEASED';
  @ApiPropertyOptional({ nullable: true, type: String, description: 'When the check was released to the custodian' }) releasedAt!: string | null;
  @ApiProperty({ description: 'Earlier approved counts of this fund that reported this check on hand' }) priorOnHandCount!: number;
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

/** Everything a count reconciles for one fund at the count cutoff (decision 2026-11-28). */
export class PcfRfCountSheetSourcesResponseDto {
  @ApiProperty({ description: 'Funding received by the custodian as of the cutoff' }) authorizedAmount!: number;
  @ApiProperty({ description: 'Net posted fund settlements at the count cutoff' }) settlementAdjustmentAmount!: number;
  @ApiProperty() currencyCode!: string;
  @ApiProperty({ description: 'Count cutoff (ISO date-time)' }) countedAt!: string;
  @ApiProperty({ type: () => PcfRfFundCheckDto, isArray: true }) checks!: PcfRfFundCheckDto[];
  @ApiProperty({ type: () => PcfRfOutstandingVoucherDto, isArray: true }) vouchers!: PcfRfOutstandingVoucherDto[];
  @ApiProperty() unreleasedCheckTotal!: number;
  @ApiProperty() outstandingVoucherTotal!: number;
}

/** A live OR/CR/AR/JV that settles a count sheet shortage or overage. Amount = debit - credit on the fund account. */
export class PcfRfCountSheetSettlementDocumentDto {
  @ApiProperty({ enum: ['OR', 'CR', 'AR', 'JV'] }) type!: 'OR' | 'CR' | 'AR' | 'JV';
  @ApiProperty() module!: string;
  @ApiProperty() id!: string;
  @ApiProperty() documentNo!: string;
  @ApiProperty() status!: string;
  @ApiProperty() amount!: number;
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
  @ApiProperty({ description: 'Net posted settlements before the count cutoff, snapshotted for reconciliation' }) settlementAdjustmentAmount!: number;
  @ApiProperty() overShortAmount!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) fundId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) fundCode!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) fundName!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    enum: ['IMPREST', 'FLUCTUATING'],
    description: 'Fund accounting method; the method is locked once the fund is funded, so it matches the count',
  })
  fundAccountingMethod!: 'IMPREST' | 'FLUCTUATING' | null;
  @ApiPropertyOptional({ nullable: true, type: String }) currencyCode!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Count cutoff (date and time of count, Manila time)' }) countedAt!: string | null;
  @ApiProperty({ description: 'Released checks found on hand' }) totalEligibleItems!: number;
  @ApiProperty({ description: 'Cash on hand + outstanding vouchers + checks on hand' }) totalFundAccountedFor!: number;
  @ApiPropertyOptional({ nullable: true, enum: ['BALANCED', 'SHORTAGE', 'OVERAGE'] }) countResult!: 'BALANCED' | 'SHORTAGE' | 'OVERAGE' | null;
  @ApiProperty({ enum: ['REGULAR', 'SURPRISE', 'TURNOVER', 'CLOSURE'] }) countPurpose!: 'REGULAR' | 'SURPRISE' | 'TURNOVER' | 'CLOSURE';
  @ApiPropertyOptional({ nullable: true, type: String, description: 'TURNOVER only: the incoming custodian' }) incomingCustodianPartyId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) incomingCustodianCode!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) incomingCustodianName!: string | null;
  @ApiProperty({
    enum: ['NOT_REQUIRED', 'UNSETTLED', 'PARTIAL', 'SETTLED'],
    description: 'Derived from the posted documents linked to this sheet (never stored); the count result itself never changes.',
  })
  settlementStatus!: 'NOT_REQUIRED' | 'UNSETTLED' | 'PARTIAL' | 'SETTLED';
  @ApiProperty({ description: 'Posted write-off (shortage) or recognition (overage) on the fund account' }) settledAmount!: number;
  @ApiProperty({ type: () => PcfRfCountSheetSettlementDocumentDto, isArray: true }) settlementDocuments!: PcfRfCountSheetSettlementDocumentDto[];
  @ApiProperty({ description: 'Posted documents in the opposite direction: shortage recovered into the fund or overage excess returned' })
  restoredAmount!: number;
  @ApiProperty({ description: 'Recognized overage kept in the fund by an authorized funding adjustment' }) retainedAmount!: number;
  @ApiProperty({ description: 'Recognized overage neither returned nor retained (excess pending disposition)' }) remainingExcessAmount!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) retainedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) retainedBy!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) retentionRemarks!: string | null;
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
