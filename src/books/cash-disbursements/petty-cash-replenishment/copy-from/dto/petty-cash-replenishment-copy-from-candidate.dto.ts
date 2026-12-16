import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../../../common/dto/pagination-meta.dto';

export class PettyCashReplenishmentCopyFromCandidateDetailDto {
  @ApiProperty({ description: 'Petty Cash Replenishment detail line ID', example: '1' })
  id: string;

  @ApiProperty({ description: 'Source line number', example: 1 })
  lineNumber: number;

  @ApiPropertyOptional({ description: 'Petty cash source date', example: '2026-09-07' })
  pettyCashDate?: string | null;

  @ApiPropertyOptional({ description: 'Petty cash source number', example: 'PCV:PCV-2026-000001' })
  pettyCashNo?: string | null;

  @ApiPropertyOptional({ description: 'Supplier code snapshot', example: 'SUP-001' })
  supplierCode?: string | null;

  @ApiPropertyOptional({ description: 'Custodian Party ID', example: '1' })
  custodianPartyId?: string | null;

  @ApiPropertyOptional({ description: 'Supplier Party ID', example: '2' })
  supplierPartyId?: string | null;

  @ApiPropertyOptional({ description: 'Supplier name snapshot', example: 'Anna Supplies' })
  supplierName?: string | null;

  @ApiProperty({ description: 'Gross amount', example: 5000 })
  amount: number;

  @ApiProperty({ description: 'Net amount', example: 4400 })
  netOfVatAmount: number;

  @ApiPropertyOptional({ description: 'VAT type/code', example: 'Input VAT' })
  vatType?: string | null;

  @ApiProperty({ description: 'VAT percent', example: 12 })
  vatPercent: number;

  @ApiProperty({ description: 'VAT amount', example: 600 })
  vatAmount: number;

  @ApiPropertyOptional({ description: 'EWT code', example: 'WC100' })
  atcCode?: string | null;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'] })
  atcTreatment?: string;

  @ApiPropertyOptional({ description: 'ATC tax ID', example: 4 })
  atcId?: number | null;

  @ApiProperty({ description: 'EWT percent', example: 2 })
  atcRate: number;

  @ApiProperty({ description: 'EWT amount', example: 100 })
  atcAmount: number;

  @ApiProperty({ description: 'Net payable amount for this line', example: 4900 })
  netPayableAmount: number;

  @ApiPropertyOptional({ description: 'Expense/disbursement type', example: 'Office Supplies Expense' })
  disbursementType?: string | null;

  @ApiPropertyOptional({ description: 'Disbursement Type ID', example: '1' })
  disbursementTypeId?: string | null;
  @ApiPropertyOptional({ description: 'Disbursement Type Snapshot' })
  disbursementTypeSnapshot?: string | null;
  @ApiPropertyOptional({ description: 'Disbursement Account ID', example: '2' })
  disbursementAccountId?: string | null;
  @ApiPropertyOptional({ description: 'Account Code Snapshot' })
  accountCodeSnapshot?: string | null;
  @ApiPropertyOptional({ description: 'Account Title Snapshot' })
  accountTitleSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Detail particulars', example: 'Office supplies' })
  particulars?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility center ID', example: '1' })
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility center snapshot', example: 'Admin Dept' })
  responsibilityCenter?: string | null;
}

export class PettyCashReplenishmentCopyFromCandidateDto {
  @ApiProperty({ description: 'Petty Cash Replenishment ID', example: '1' })
  id: string;

  @ApiProperty({ description: 'Petty Cash Replenishment transaction number', example: 'PCR-2026-000001' })
  transactionNo: string;

  @ApiProperty({ description: 'Document date in YYYY-MM-DD format', example: '2026-09-07' })
  documentDate: string;

  @ApiPropertyOptional({ description: 'Party primary key ID', example: '1' })
  partyId?: string | null;

  @ApiProperty({ description: 'Party code snapshot', example: 'EMP-001' })
  partyCode: string;

  @ApiProperty({ description: 'Party name snapshot', example: 'John Doe' })
  partyName: string;

  @ApiProperty({ description: 'Currency code', example: 'PHP' })
  currency: string;

  @ApiProperty({ description: 'Exchange rate', example: 1 })
  exchangeRate: number;

  @ApiProperty({ description: 'Original gross amount', example: 5000 })
  amount: number;

  @ApiProperty({ description: 'Disburse amount already copied to active Cash/Disbursement Vouchers', example: 2910 })
  consumedAmount: number;

  @ApiProperty({ description: 'Remaining disburse amount available to copy', example: 1940 })
  availableAmount: number;

  @ApiProperty({ description: 'Gross amount already copied to active Cash/Disbursement Vouchers', example: 3000 })
  consumedGrossAmount: number;

  @ApiProperty({ description: 'Remaining gross amount available to copy', example: 2000 })
  availableGrossAmount: number;

  @ApiPropertyOptional({ description: 'Fund account ID, used when the PCR has no detail lines', example: '21' })
  fundAccountId?: string | null;

  @ApiPropertyOptional({ description: 'Fund account code', example: '1010104000' })
  fundAccountCode?: string | null;

  @ApiPropertyOptional({ description: 'Fund account title', example: 'Petty Cash Fund' })
  fundAccountTitle?: string | null;

  @ApiPropertyOptional({ description: 'Project ID', example: '1' })
  projectId?: string | null;

  @ApiPropertyOptional({ description: 'Project code', example: 'PRJ-01' })
  projectCode?: string | null;

  @ApiPropertyOptional({ description: 'Project name', example: 'Main Office Expansion' })
  projectName?: string | null;

  @ApiPropertyOptional({ description: 'Remarks', example: 'Replenishment payment' })
  remarks?: string | null;

  @ApiProperty({ description: 'PCR detail lines to copy into the target voucher', type: () => [PettyCashReplenishmentCopyFromCandidateDetailDto] })
  details: PettyCashReplenishmentCopyFromCandidateDetailDto[];

  @ApiProperty({ description: 'Source module display name', example: 'Petty Cash Replenishment' })
  source: string;

  @ApiProperty({ description: 'Source transaction number', example: 'PCR-2026-000001' })
  sourceNo: string;
}

export class PettyCashReplenishmentCopyFromCandidatesResponseDto {
  @ApiProperty({ description: 'Available PCR records', type: () => [PettyCashReplenishmentCopyFromCandidateDto] })
  records: PettyCashReplenishmentCopyFromCandidateDto[];

  @ApiProperty({ type: () => PaginationMetaDto, description: 'Pagination metadata' })
  pagination: PaginationMetaDto;
}
