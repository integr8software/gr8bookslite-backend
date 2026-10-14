import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CountCheckItemDto, CountDenominationItemDto, CountVoucherItemDto } from './count-sheet-detail.dto';

export class CountSheetSuggestionResponseDto {
  @ApiProperty() sheetNo: string;
  @ApiProperty() temporarySheetNo: string;
  @ApiProperty() branchUnitId: number;
  @ApiProperty({ enum: ['AUTO', 'MANUAL'] }) inputMode: string;
}

export class CountSheetDefaultBankResponseDto {
  @ApiProperty({ nullable: true }) defaultBank: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) bankAccount?: Record<string, unknown>;
}

export class CountSheetVoucherCandidateDto {
  @ApiPropertyOptional() pcvId?: string;
  @ApiProperty() pcvNo: string;
  @ApiPropertyOptional({ nullable: true }) pcvDate?: string | null;
  @ApiProperty() payeeParticulars: string;
  @ApiProperty() amount: number;
}

export class CountSheetVoucherCandidatesResponseDto {
  @ApiProperty({ type: [CountSheetVoucherCandidateDto] }) records: CountSheetVoucherCandidateDto[];
}

export class CountSheetResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() sheetNo: string;
  @ApiPropertyOptional({ nullable: true }) temporarySheetNo?: string | null;
  @ApiProperty() countDate: string;
  @ApiProperty() countTime: string;
  @ApiProperty({ enum: ['PETTY_CASH', 'REVOLVING_FUND'] }) fundType: 'PETTY_CASH' | 'REVOLVING_FUND';
  @ApiPropertyOptional({ nullable: true }) pettyCashFundId?: string | null;
  @ApiProperty() pettyCashFundName: string;
  @ApiProperty() fundCode: string;
  @ApiProperty() custodianName: string;
  @ApiProperty() countedBy: string;
  @ApiProperty() location: string;
  @ApiProperty() remarks: string;
  @ApiProperty() totalCashOnHand: number;
  @ApiProperty() totalChecksOnHand: number;
  @ApiProperty() totalCashAndChecks: number;
  @ApiProperty() totalOutstandingPcvs: number;
  @ApiProperty() actualPettyCashOnHand: number;
  @ApiProperty() authorizedFundAmount: number;
  @ApiProperty() overShortAmount: number;
  @ApiProperty() status: string;
  @ApiPropertyOptional({ nullable: true }) createdByUserId?: number | null;
  @ApiPropertyOptional({ nullable: true }) updatedByUserId?: number | null;
  @ApiPropertyOptional({ nullable: true }) createdBy?: string | null;
  @ApiPropertyOptional({ nullable: true }) updatedBy?: string | null;
  @ApiPropertyOptional() preparedByName?: string;
  @ApiPropertyOptional() preparedByTitle?: string;
  @ApiPropertyOptional({ nullable: true }) preparedAt?: string | null;
  @ApiPropertyOptional() witnessedByName?: string;
  @ApiPropertyOptional() witnessedByTitle?: string;
  @ApiPropertyOptional({ nullable: true }) witnessedAt?: string | null;
  @ApiPropertyOptional() approvedByName?: string;
  @ApiPropertyOptional() approvedByTitle?: string;
  @ApiPropertyOptional({ nullable: true }) approvedAt?: string | null;
  @ApiProperty({ type: [CountDenominationItemDto] }) denominations: CountDenominationItemDto[];
  @ApiProperty({ type: [CountCheckItemDto] }) checks: CountCheckItemDto[];
  @ApiProperty({ type: [CountVoucherItemDto] }) vouchers: CountVoucherItemDto[];
  @ApiProperty() createdAt: string;
  @ApiPropertyOptional({ nullable: true }) updatedAt?: string | null;
}

export class CountSheetPaginationDto {
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() total: number;
  @ApiProperty() totalPages: number;
}

export class CountSheetListResponseDto {
  @ApiProperty({ type: [CountSheetResponseDto] }) records: CountSheetResponseDto[];
  @ApiProperty({ type: CountSheetPaginationDto }) pagination: CountSheetPaginationDto;
}

export class CountSheetDeleteResponseDto {
  @ApiProperty() message: string;
}
