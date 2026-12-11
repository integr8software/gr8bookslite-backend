import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString, MaxLength, MinLength } from 'class-validator';

export const CashAdvanceDuplicateReleaseErrorCode = 'CA_DUPLICATE_RELEASE';

/**
 * Explicit acknowledgement that another fund release for the same approved Cash Advance is an
 * intentional installment rather than a duplicate. Required whenever the Cash Advance already has
 * a draft, for-approval, or posted release CV/DV.
 */
export class CashAdvanceReleaseConfirmationDto {
  @ApiProperty({ minLength: 10, maxLength: 500, description: 'Why this additional release is intentional (installment reason).' })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @ApiProperty({
    type: [String],
    example: ['CV:120', 'DV:44'],
    description: 'Existing release documents the user reviewed, as TYPE:ID. Must match the current set or the user is asked again.',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  acknowledgedDocumentIds!: string[];
}

export type CashAdvanceExistingRelease = {
  type: 'CV' | 'DV';
  documentId: string;
  key: string;
  transactionNo: string;
  status: string;
  amount: number;
  documentDate: string;
  createdAt: string;
};

export type CashAdvanceDuplicateReleaseConflict = {
  cashAdvanceId: string;
  transactionNo: string;
  requestedAmount: number;
  likelyDuplicate: boolean;
  existing: CashAdvanceExistingRelease[];
};

export type PendingCashAdvanceReleaseConfirmation = {
  companyId: number;
  cashAdvanceId: bigint;
  transactionNo: string;
  reason: string;
  existing: CashAdvanceExistingRelease[];
};
