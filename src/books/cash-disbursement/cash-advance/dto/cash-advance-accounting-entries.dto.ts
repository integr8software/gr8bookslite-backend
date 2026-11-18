import { ApiProperty } from '@nestjs/swagger';

export class CashAdvanceJournalRowDto {
  @ApiProperty() id!: string;
  @ApiProperty() lineNumber!: number;
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountTitle!: string;
  @ApiProperty() particulars!: string;
  @ApiProperty({ description: 'Amount in journal currency, as a decimal string.' }) debit!: string;
  @ApiProperty() credit!: string;
}

export class CashAdvancePostedJournalDto {
  @ApiProperty() currencyCode!: string;
  @ApiProperty({ type: [CashAdvanceJournalRowDto] }) rows!: CashAdvanceJournalRowDto[];
  @ApiProperty() totalDebit!: string;
  @ApiProperty() totalCredit!: string;
  @ApiProperty() variance!: string;
}

export class CashAdvanceAccountingDocumentDto {
  @ApiProperty() key!: string;
  @ApiProperty({ enum: ['CV', 'DV', 'JV', 'AR', 'CR', 'OR'] }) type!: 'CV' | 'DV' | 'JV' | 'AR' | 'CR' | 'OR';
  @ApiProperty() documentId!: string;
  @ApiProperty({ type: String, nullable: true }) number!: string | null;
  @ApiProperty({ type: String, nullable: true }) documentDate!: string | null;
  @ApiProperty({ enum: ['ADVANCE_RELEASE', 'LIQUIDATION', 'REIMBURSEMENT', 'REFUND'] })
  purpose!: 'ADVANCE_RELEASE' | 'LIQUIDATION' | 'REIMBURSEMENT' | 'REFUND';
  @ApiProperty() status!: string;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() sharedVoucher!: boolean;
  @ApiProperty({ enum: ['AVAILABLE', 'UNPOSTED', 'MISSING_JOURNAL', 'MISSING_DOCUMENT', 'FORBIDDEN'] })
  availability!: 'AVAILABLE' | 'UNPOSTED' | 'MISSING_JOURNAL' | 'MISSING_DOCUMENT' | 'FORBIDDEN';
  @ApiProperty({ type: CashAdvancePostedJournalDto, nullable: true }) journal!: CashAdvancePostedJournalDto | null;
}

export class CashAdvanceAccountingEntriesResponseDto {
  @ApiProperty({ type: [CashAdvanceAccountingDocumentDto] }) documents!: CashAdvanceAccountingDocumentDto[];
}
