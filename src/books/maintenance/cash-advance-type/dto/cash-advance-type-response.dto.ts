import { ApiProperty } from '@nestjs/swagger';

export class CashAdvanceTypeResponseDto {
  @ApiProperty({ nullable: true, type: String }) advanceDisbursementTypeId!: string | null;
  @ApiProperty({ nullable: true, type: String }) advanceDisbursementTypeName!: string | null;
  @ApiProperty({ nullable: true, type: String }) advanceAccountCode!: string | null;
  @ApiProperty({ nullable: true, type: String }) advanceAccountTitle!: string | null;

  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ nullable: true, type: String }) liquidationTermId!: string | null;
  @ApiProperty({ nullable: true, type: String }) liquidationTermName!: string | null;
  @ApiProperty({ nullable: true, type: Number }) limit!: number | null;
  @ApiProperty({ nullable: true, enum: ['CASH_RELEASE', 'ACTUAL_ARRIVAL'] }) dueDateBasis!: 'CASH_RELEASE' | 'ACTUAL_ARRIVAL' | null;
  @ApiProperty({ nullable: true, type: String }) defaultPaymentTypeId!: string | null;
  @ApiProperty({ nullable: true, type: String, description: "Default Disbursement Method name; 'Cash' when defaultDisbursementMethod is CASH." })
  defaultPaymentTypeName!: string | null;
  @ApiProperty({ nullable: true, enum: ['CASH'] }) defaultDisbursementMethod!: 'CASH' | null;
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] }) status!: 'ACTIVE' | 'INACTIVE';
  @ApiProperty({ nullable: true, type: Number }) term!: number | null;
  @ApiProperty({ nullable: true, type: String }) termUnit!: string | null;
  @ApiProperty({ nullable: true, type: Number }) createdByUserId!: number | null;
  @ApiProperty({ nullable: true, type: Number }) updatedByUserId!: number | null;
  @ApiProperty({ nullable: true, type: String }) createdBy!: string | null;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}

export class CashAdvanceTypeListResponseDto {
  @ApiProperty({ type: () => CashAdvanceTypeResponseDto, isArray: true }) records!: CashAdvanceTypeResponseDto[];
}

export class SaveCashAdvanceTypeResponseDto {
  @ApiProperty({ type: () => CashAdvanceTypeResponseDto }) record!: CashAdvanceTypeResponseDto;
}

export class CashAdvanceTypeAccountOptionDto {
  @ApiProperty() disbursementTypeId!: string;
  @ApiProperty() disbursementTypeName!: string;
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountTitle!: string;
}
export class CashAdvanceTypeAccountOptionsDto {
  @ApiProperty({ type: [CashAdvanceTypeAccountOptionDto] }) options!: CashAdvanceTypeAccountOptionDto[];
}
