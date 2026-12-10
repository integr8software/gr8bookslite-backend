import { ApiProperty } from '@nestjs/swagger';
import { CashAdvanceSettlementDocumentPurpose } from '#gr8neo/prisma/books';
import { IsEnum, IsIn, IsString, Matches } from 'class-validator';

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
