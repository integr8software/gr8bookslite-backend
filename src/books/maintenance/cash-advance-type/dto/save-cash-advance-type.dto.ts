import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator';

export const CashAdvanceTypeDueDateBases = ['CASH_RELEASE', 'ACTUAL_ARRIVAL'] as const;
export type CashAdvanceTypeDueDateBasis = (typeof CashAdvanceTypeDueDateBases)[number];
export const CashAdvanceTypeDisbursementMethods = ['CASH'] as const;
export type CashAdvanceTypeDisbursementMethod = (typeof CashAdvanceTypeDisbursementMethods)[number];

export class SaveCashAdvanceTypeDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Advance Account (Chart of Accounts ID, active posting account). Required for active types. Omit to keep the stored value.',
  })
  @ValidateIf((_object, value) => value != null)
  @IsString()
  advanceAccountId?: string | null;

  @ApiPropertyOptional({ maxLength: 120, description: 'Required when Cash Advance Type Maintenance numbering is Manual; generated when Auto.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  code?: string;

  @ApiProperty({ maxLength: 150 })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_object, value) => value != null)
  @IsString()
  liquidationTermId?: string | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @ValidateIf((_object, value) => value != null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  limit?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: CashAdvanceTypeDueDateBases,
    description:
      'Liquidation clock start. CASH_RELEASE starts at the first posted fund release; ACTUAL_ARRIVAL starts at the recorded travel arrival. Null inherits Module Settings.',
  })
  @ValidateIf((_object, value) => value != null)
  @IsIn(CashAdvanceTypeDueDateBases)
  dueDateBasis?: CashAdvanceTypeDueDateBasis | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Default Disbursement Method (Payment Type ID) prefilled on new Cash Advances of this type. Released through a Disbursement Voucher.',
  })
  @ValidateIf((_object, value) => value != null)
  @IsString()
  defaultPaymentTypeId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: CashAdvanceTypeDisbursementMethods,
    description:
      'Built-in Default Disbursement Method. CASH (released through a Cash Voucher) clears defaultPaymentTypeId; do not send both. Omit to keep the stored value.',
  })
  @ValidateIf((_object, value) => value != null)
  @IsIn(CashAdvanceTypeDisbursementMethods)
  defaultDisbursementMethod?: CashAdvanceTypeDisbursementMethod | null;
}

export class SetCashAdvanceTypeStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsIn(['ACTIVE', 'INACTIVE'])
  status!: 'ACTIVE' | 'INACTIVE';
}
