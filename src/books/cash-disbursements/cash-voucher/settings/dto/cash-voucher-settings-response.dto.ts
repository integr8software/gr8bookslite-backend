import { ApiProperty } from '@nestjs/swagger';

export class CashVoucherSettingsAccountDto {
  @ApiProperty()
  accountId!: string;

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;
}

export class CashVoucherSettingsResponseDto {
  @ApiProperty({ type: CashVoucherSettingsAccountDto, nullable: true })
  defaultCashAccount!: CashVoucherSettingsAccountDto | null;
}

export class SaveCashVoucherSettingsResponseDto extends CashVoucherSettingsResponseDto {
  @ApiProperty()
  message!: string;
}
