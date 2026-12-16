import { ApiProperty } from '@nestjs/swagger';
import { AccountNature, BankAccountType, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';

export class ChartAccountBankAccountResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  coaId!: number;

  @ApiProperty()
  bankName!: string;

  @ApiProperty({ nullable: true })
  branch!: string | null;

  @ApiProperty()
  accountNumber!: string;

  @ApiProperty()
  accountName!: string;

  @ApiProperty({ enum: BankAccountType, nullable: true })
  accountType!: BankAccountType | null;

  @ApiProperty({ nullable: true })
  currencyCode!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  currencyExchangeRate!: number | null;

  @ApiProperty()
  isDefault!: boolean;

  @ApiProperty({ enum: ChartAccountStatus })
  status!: ChartAccountStatus;
}

export class ChartAccountResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  companyId!: number;

  @ApiProperty({ nullable: true })
  parentAccountId!: number | null;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiProperty({ enum: ChartAccountLevel })
  accountLevel!: ChartAccountLevel;

  @ApiProperty({ enum: ChartAccountType, nullable: true })
  accountType!: ChartAccountType | null;

  @ApiProperty({ enum: AccountNature, nullable: true })
  accountNature!: AccountNature | null;

  @ApiProperty({ nullable: true })
  accountGroup!: string[] | null;

  @ApiProperty({ nullable: true })
  statementSection!: string | null;

  @ApiProperty({ nullable: true })
  reportAlias!: string | null;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty()
  isPostingAccount!: boolean;

  @ApiProperty()
  withSubsidiary!: boolean;

  @ApiProperty()
  contraAccount!: boolean;

  @ApiProperty()
  showTotal!: boolean;

  @ApiProperty({ nullable: true })
  orderNo!: number | null;

  @ApiProperty({ enum: ChartAccountStatus })
  status!: ChartAccountStatus;

  @ApiProperty({ nullable: true })
  currencyCode!: string | null;

  @ApiProperty()
  isSystemDefault!: boolean;

  @ApiProperty()
  isUserCreated!: boolean;

  @ApiProperty()
  isBankLinked!: boolean;

  @ApiProperty({ nullable: true })
  deletedAt!: string | null;

  @ApiProperty({ nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ nullable: true })
  updatedAt!: string | null;

  @ApiProperty({ type: [ChartAccountBankAccountResponseDto] })
  bankAccounts!: ChartAccountBankAccountResponseDto[];
}

export class ChartAccountTreeNodeResponseDto extends ChartAccountResponseDto {
  @ApiProperty({ type: () => [ChartAccountTreeNodeResponseDto] })
  children!: ChartAccountTreeNodeResponseDto[];
}

export class ChartAccountListResponseDto {
  @ApiProperty({ type: [ChartAccountResponseDto] })
  accounts!: ChartAccountResponseDto[];
}

export class ChartAccountOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;

  @ApiProperty({ enum: ChartAccountType, nullable: true })
  accountType!: ChartAccountType | null;

  @ApiProperty({ enum: AccountNature, nullable: true })
  accountNature!: AccountNature | null;

  @ApiProperty()
  isPostingAccount!: boolean;

  @ApiProperty({ enum: ChartAccountStatus })
  status!: ChartAccountStatus;
}

export class ChartAccountOptionsResponseDto {
  @ApiProperty({ type: [ChartAccountOptionResponseDto] })
  accounts!: ChartAccountOptionResponseDto[];
}

export class ChartAccountTreeResponseDto {
  @ApiProperty({ type: [ChartAccountTreeNodeResponseDto] })
  accounts!: ChartAccountTreeNodeResponseDto[];
}

export class ChartAccountContainerResponseDto {
  @ApiProperty({ type: ChartAccountResponseDto })
  account!: ChartAccountResponseDto;
}

export class ChartAccountSaveResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: ChartAccountResponseDto })
  account!: ChartAccountResponseDto;
}

export class ChartAccountNextCodeResponseDto {
  @ApiProperty({ description: 'Empty when the user types the code (CUSTOM) or a Major Account has no type yet.' })
  accountCode!: string;

  @ApiProperty({ description: 'True when the user may edit the code (CUSTOM codes, or override allowed in Module Settings).' })
  editable!: boolean;
}

export class ChartAccountDeleteResponseDto {
  @ApiProperty()
  message!: string;
}
