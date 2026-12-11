import { ApiProperty } from '@nestjs/swagger';
import { FundAccountingMethod, FundClassification, FundStatus } from '#gr8neo/prisma/books';

export class FundMaintenanceCodeNameResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class FundMaintenanceAccountResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() title!: string;
}

/** Fund fields shared by selectors and the full record. */
export class FundMaintenanceReferenceResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() fundCode!: string;
  @ApiProperty() fundName!: string;
  @ApiProperty({ enum: FundClassification }) classification!: FundClassification;
  @ApiProperty({ enum: FundAccountingMethod }) accountingMethod!: FundAccountingMethod;
  @ApiProperty({ enum: FundStatus }) status!: FundStatus;
  @ApiProperty() currencyCode!: string;
  @ApiProperty({ nullable: true, type: Number }) branchUnitId!: number | null;
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto }) custodian!: FundMaintenanceCodeNameResponseDto;
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto }) responsibilityCenter!: FundMaintenanceCodeNameResponseDto;
  @ApiProperty({ type: FundMaintenanceAccountResponseDto, description: 'Posting account debited by fund establishment and increase payments' })
  fundAccount!: FundMaintenanceAccountResponseDto;
  @ApiProperty({ type: FundMaintenanceAccountResponseDto, nullable: true, description: 'Credited when a count sheet overage is recognized' })
  cashOverAccount!: FundMaintenanceAccountResponseDto | null;
  @ApiProperty({ type: FundMaintenanceAccountResponseDto, nullable: true, description: 'Expense account debited for shortage write-offs' })
  cashShortAccount!: FundMaintenanceAccountResponseDto | null;
  @ApiProperty({ type: FundMaintenanceAccountResponseDto, nullable: true, deprecated: true, description: 'Legacy alias for cashOverAccount' })
  cashOverShortAccount!: FundMaintenanceAccountResponseDto | null;
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto, nullable: true, description: 'Copied to documents that pick the fund' })
  project!: FundMaintenanceCodeNameResponseDto | null;
}

/** Fund balance as of a cutoff. Only received funding, released vouchers and received replenishment move cash. */
export class FundBalanceResponseDto {
  @ApiProperty() fundId!: string;
  @ApiProperty({ description: 'Cutoff the balance is computed at (ISO date-time)' }) asOf!: string;
  @ApiProperty({ description: 'Received establishment and increase payments' }) authorizedAmount!: number;
  @ApiProperty({ description: 'Funding payments not yet received' }) pendingFundingAmount!: number;
  @ApiProperty({ description: 'Authorized + received replenishment - released vouchers' }) expectedCashAmount!: number;
  @ApiProperty({ description: 'Approved vouchers whose cash is not released yet' }) reservedAmount!: number;
  @ApiProperty({ description: 'Expected cash less reservations, excess pending disposition and unencashed checks' }) availableAmount!: number;
  @ApiProperty({ description: 'Recognized count sheet overage neither returned nor retained (not spendable)' }) excessCashAmount!: number;
  @ApiProperty({ description: 'Released funding or replenishment checks not yet encashed (held, not spendable)' }) unencashedCheckAmount!: number;
  @ApiProperty({ description: 'Released vouchers not yet covered by received replenishment' }) outstandingPaidAmount!: number;
  @ApiProperty({ description: 'Open replenishments not yet received (part of the outstanding paid amount)' }) pendingReplenishmentAmount!: number;
  @ApiProperty({ description: 'Fund return receipts not yet posted' }) pendingReturnAmount!: number;
}

export class FundClosureDocumentResponseDto {
  @ApiProperty({ description: 'OR, CR, AR or JV' }) type!: string;
  @ApiProperty() id!: string;
  @ApiProperty() documentNo!: string;
}

export class FundClosureWriteOffResponseDto extends FundClosureDocumentResponseDto {
  @ApiProperty() countSheetNo!: string;
  @ApiProperty({ description: 'Effect on the fund account (debit - credit)' }) amount!: number;
}

export class FundClosureCountSheetResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() sheetNo!: string;
}

/** Documents that closed the fund (decision 2026-12-01). */
export class FundClosureLinksResponseDto {
  @ApiProperty({ type: FundClosureCountSheetResponseDto, nullable: true }) countSheet!: FundClosureCountSheetResponseDto | null;
  @ApiProperty({ type: [FundClosureDocumentResponseDto] }) returnReceipts!: FundClosureDocumentResponseDto[];
  @ApiProperty({ type: [FundClosureWriteOffResponseDto] }) writeOffs!: FundClosureWriteOffResponseDto[];
}

export class FundMaintenanceResponseDto extends FundMaintenanceReferenceResponseDto {
  @ApiProperty() remarks!: string;
  @ApiProperty({ nullable: true, type: Date }) activatedAt!: Date | null;
  @ApiProperty({ nullable: true, type: Date }) closedAt!: Date | null;
  @ApiProperty({ nullable: true, type: Date, description: 'When the current closure was initiated' }) closureInitiatedAt!: Date | null;
  @ApiProperty({ type: () => FundClosureLinksResponseDto, nullable: true, required: false, description: 'Closed fund only (detail view)' })
  closure?: FundClosureLinksResponseDto | null;
  @ApiProperty({ description: 'Balance snapshot: received allocation' }) authorizedAmount!: number;
  @ApiProperty({ description: 'Balance snapshot: expected cash on hand' }) expectedCashAmount!: number;
  @ApiProperty({ description: 'Balance snapshot: approved, unreleased vouchers' }) reservedAmount!: number;
  @ApiProperty({ description: 'Balance snapshot: available for disbursement' }) availableAmount!: number;
  @ApiProperty({ description: 'Balance snapshot: released vouchers awaiting replenishment' }) outstandingPaidAmount!: number;
  @ApiProperty({ description: 'Balance snapshot: open replenishment not yet received' }) pendingReplenishmentAmount!: number;
  @ApiProperty({ nullable: true, type: Date, description: 'When the balance snapshot was last refreshed' }) balanceRefreshedAt!: Date | null;
  @ApiProperty({ nullable: true, type: String }) createdBy!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty({ nullable: true, type: Date }) updatedAt!: Date | null;
}

export class FundMaintenanceStatisticsResponseDto {
  @ApiProperty() totalFunds!: number;
  @ApiProperty() activeFunds!: number;
  @ApiProperty() pendingFundingFunds!: number;
  @ApiProperty() suspendedFunds!: number;
  @ApiProperty() forClosureFunds!: number;
  @ApiProperty() closedFunds!: number;
}

export class FundMaintenancePermissionsResponseDto {
  @ApiProperty() canView!: boolean;
  @ApiProperty() canCreate!: boolean;
  @ApiProperty() canUpdate!: boolean;
  @ApiProperty() canExport!: boolean;
}

export class FundMaintenancePaginationResponseDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class FundMaintenanceListResponseDto {
  @ApiProperty({ type: [FundMaintenanceResponseDto] }) funds!: FundMaintenanceResponseDto[];
  @ApiProperty({ type: FundMaintenanceStatisticsResponseDto }) statistics!: FundMaintenanceStatisticsResponseDto;
  @ApiProperty({ type: FundMaintenancePaginationResponseDto }) pagination!: FundMaintenancePaginationResponseDto;
  @ApiProperty({ type: FundMaintenancePermissionsResponseDto }) permissions!: FundMaintenancePermissionsResponseDto;
}

export class FundMaintenanceOptionsResponseDto {
  @ApiProperty({ type: [FundMaintenanceReferenceResponseDto] }) funds!: FundMaintenanceReferenceResponseDto[];
}

export class FundMaintenanceContainerResponseDto {
  @ApiProperty({ type: FundMaintenanceResponseDto }) fund!: FundMaintenanceResponseDto;
  @ApiProperty({ type: FundMaintenancePermissionsResponseDto }) permissions!: FundMaintenancePermissionsResponseDto;
}

export class SaveFundMaintenanceResponseDto {
  @ApiProperty() message!: string;
  @ApiProperty({ type: FundMaintenanceResponseDto }) fund!: FundMaintenanceResponseDto;
}

/** One cash movement of a fund. Pending documents are not movements. */
export class FundCashMovementResponseDto {
  @ApiProperty({ enum: ['FUNDING', 'SPEND', 'REPLENISHMENT', 'RETURN', 'ADJUSTMENT'] }) type!: 'FUNDING' | 'SPEND' | 'REPLENISHMENT' | 'RETURN' | 'ADJUSTMENT';
  @ApiProperty({ description: 'When the cash moved (ISO date-time)' }) at!: string;
  @ApiProperty() cashIn!: number;
  @ApiProperty() cashOut!: number;
  @ApiProperty({ description: 'Expected cash after this movement' }) runningBalance!: number;
  @ApiProperty({ nullable: true, type: String }) module!: string | null;
  @ApiProperty({ nullable: true, type: String }) documentId!: string | null;
  @ApiProperty({ nullable: true, type: String }) documentNo!: string | null;
  @ApiProperty({ nullable: true, type: String }) documentStatus!: string | null;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
}

export class FundCustodianAssignmentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() custodianPartyId!: string;
  @ApiProperty() custodianCode!: string;
  @ApiProperty() custodianName!: string;
  @ApiProperty() effectiveFrom!: string;
  @ApiProperty({ nullable: true, type: String }) effectiveTo!: string | null;
  @ApiProperty({ nullable: true, type: String }) turnoverCountSheetId!: string | null;
  @ApiProperty({ nullable: true, type: String }) turnoverCountSheetNo!: string | null;
}

export class FundCountSheetSummaryResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() sheetNo!: string;
  @ApiProperty({ nullable: true, type: String }) countedAt!: string | null;
  @ApiProperty({ enum: ['REGULAR', 'SURPRISE', 'TURNOVER', 'CLOSURE'] }) countPurpose!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ nullable: true, enum: ['BALANCED', 'SHORTAGE', 'OVERAGE'] }) countResult!: string | null;
  @ApiProperty() overShortAmount!: number;
  @ApiProperty() totalCashOnHand!: number;
}

/** Fund lifecycle history (decision 2026-11-28, round 2): cash movements with a running balance, custodians and counts. */
export class FundHistoryResponseDto {
  @ApiProperty() fundId!: string;
  @ApiProperty() openingBalance!: number;
  @ApiProperty({ type: FundMaintenancePaginationResponseDto }) pagination!: FundMaintenancePaginationResponseDto;
  @ApiProperty({ type: () => FundHistoryEventResponseDto, isArray: true }) events!: FundHistoryEventResponseDto[];
  @ApiProperty({ type: FundCashMovementResponseDto, isArray: true }) movements!: FundCashMovementResponseDto[];
  @ApiProperty({ type: FundCustodianAssignmentResponseDto, isArray: true }) custodianAssignments!: FundCustodianAssignmentResponseDto[];
  @ApiProperty({ type: FundCountSheetSummaryResponseDto, isArray: true }) countSheets!: FundCountSheetSummaryResponseDto[];
}

export class FundHistoryEventResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() action!: string;
  @ApiProperty() actorName!: string;
  @ApiProperty() description!: string;
  @ApiProperty() createdAt!: string;
}
