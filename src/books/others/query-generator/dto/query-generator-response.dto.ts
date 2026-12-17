import { ApiProperty } from '@nestjs/swagger';

export class QueryGeneratorAccountOptionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiProperty({ nullable: true })
  accountType!: string | null;

  @ApiProperty({ nullable: true, description: 'Maintained Chart of Accounts group data (JSON).' })
  accountGroup!: unknown;
}

export class QueryGeneratorCenterOptionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

export class QueryGeneratorOptionsResponseDto {
  @ApiProperty({ type: [QueryGeneratorAccountOptionDto] })
  accounts!: QueryGeneratorAccountOptionDto[];

  @ApiProperty({ type: [QueryGeneratorCenterOptionDto] })
  centers!: QueryGeneratorCenterOptionDto[];

  @ApiProperty({ type: [String] })
  books!: string[];
}

export class QueryGeneratorRowDto {
  @ApiProperty()
  date!: string;

  @ApiProperty()
  referenceType!: string;

  @ApiProperty()
  referenceNo!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiProperty({ nullable: true })
  accountType!: string | null;

  @ApiProperty()
  particulars!: string;

  @ApiProperty()
  costCenter!: string;

  @ApiProperty()
  debit!: number;

  @ApiProperty()
  credit!: number;
}

export class QueryGeneratorResultResponseDto {
  @ApiProperty({ type: [QueryGeneratorRowDto] })
  rows!: QueryGeneratorRowDto[];

  @ApiProperty()
  lineCount!: number;

  @ApiProperty()
  totalDebit!: number;

  @ApiProperty()
  totalCredit!: number;
}
