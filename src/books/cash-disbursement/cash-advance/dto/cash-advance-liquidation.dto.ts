import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CashAdvanceLiquidationStatus, CashAdvanceSettlementDocumentPurpose } from '#gr8neo/prisma/books';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';

export class CashAdvanceLiquidationLineDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  accountId: string;

  @ApiProperty({ example: '8000.00' })
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  amount: string;

  @ApiPropertyOptional({ enum: ['DEBIT', 'CREDIT'], default: 'DEBIT' })
  @IsOptional()
  @IsIn(['DEBIT', 'CREDIT'])
  entrySide?: 'DEBIT' | 'CREDIT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  evidenceRef?: string;
}

export class CreateCashAdvanceLiquidationDto {
  @ApiProperty()
  @IsBoolean()
  isFinal: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiProperty({ type: [CashAdvanceLiquidationLineDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CashAdvanceLiquidationLineDto)
  lines: CashAdvanceLiquidationLineDto[];
}

export class CashAdvanceLiquidationTransitionDto {
  @ApiProperty({ enum: CashAdvanceLiquidationStatus })
  @IsEnum(CashAdvanceLiquidationStatus)
  status: CashAdvanceLiquidationStatus;
}

export class LinkCashAdvanceDocumentDto {
  @ApiProperty({ enum: ['CV', 'DV', 'AR', 'CR', 'OR'] })
  @IsIn(['CV', 'DV', 'AR', 'CR', 'OR'])
  documentType: 'CV' | 'DV' | 'AR' | 'CR' | 'OR';

  @ApiProperty()
  @IsString()
  documentId: string;

  @ApiProperty({ enum: CashAdvanceSettlementDocumentPurpose })
  @IsEnum(CashAdvanceSettlementDocumentPurpose)
  purpose: CashAdvanceSettlementDocumentPurpose;
}

export class CancelCashAdvanceReleaseDto {
  @ApiProperty({ example: '2000.00' })
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  amount: string;
}
