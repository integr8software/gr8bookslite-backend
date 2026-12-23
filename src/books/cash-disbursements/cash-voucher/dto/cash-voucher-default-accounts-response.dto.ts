import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CashAccountSelectionModes, type CashAccountSelectionMode } from '../../../financial-setup/account-defaults/dto/cash-account-selection.dto';

export class CashVoucherDefaultAccountDto {
  @ApiProperty({ description: 'Chart Account ID', example: '10' })
  accountId: string;

  @ApiProperty({ description: 'Account Code', example: '1010101001' })
  accountCode: string;

  @ApiProperty({ description: 'Account Title', example: 'Cash On Hand' })
  accountTitle: string;
}

export class CashVoucherDefaultAccountsResponseDto {
  @ApiProperty({ type: () => CashVoucherDefaultAccountDto, description: 'Default Cash on Hand Account for Cash Voucher' })
  defaultCashAccount: CashVoucherDefaultAccountDto;

  @ApiPropertyOptional({ type: () => CashVoucherDefaultAccountDto, description: 'Default settlement credit account (synonym for defaultCashAccount in CV)' })
  creditAccount?: CashVoucherDefaultAccountDto;

  @ApiProperty({
    enum: CashAccountSelectionModes,
    description: 'single: the voucher credits the Cash on Hand account. multiple: the voucher picks one of cashAccounts.',
  })
  cashAccountSelection: CashAccountSelectionMode;

  @ApiProperty({ type: () => [CashVoucherDefaultAccountDto], description: 'Active posting accounts under the Cash on Hand Group (multiple mode only).' })
  cashAccounts: CashVoucherDefaultAccountDto[];
}
