import { BadRequestException, Injectable } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../../common/currency/company-currency.service';
import { cleanCurrencyCode } from '../../../../common/utils/string-normalization.util';

type ChartAccountForSync = {
  id: bigint;
  companyId: number;
  accountCode: string | null;
  accountTitle: string | null;
  isPostingAccount: boolean;
  status: ChartAccountStatus;
  currencyCode: string | null;
};

type BankAccountForSync = {
  id: bigint;
  companyId: number;
  coaId: bigint;
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  accountType: string | null;
  branch: string | null;
  currencyCode: string | null;
  currencyExchangeRate: Prisma.Decimal | number | string | null;
};

@Injectable()
export class ChartAccountBankSyncService {
  constructor(private readonly companyCurrencyService: CompanyCurrencyService) {}

  async validateLinkedPairOrThrow({
    companyId,
    bankAccount,
    chartAccount,
  }: {
    companyId: number;
    bankAccount: BankAccountForSync | null | undefined;
    chartAccount: ChartAccountForSync | null | undefined;
    tx?: Prisma.TransactionClient;
  }) {
    if (!bankAccount || !chartAccount || bankAccount.coaId !== chartAccount.id) {
      throw new BadRequestException('Cannot activate bank account. Bank Accounts and Chart of Accounts are not linked.');
    }

    const baseCurrencyCode = await this.companyCurrencyService.getBaseCurrencyCode(companyId);

    this.validateBankAccountsOrThrow(bankAccount, baseCurrencyCode);
    this.validateChartAccountOrThrow(companyId, chartAccount);
    this.validateCurrencyMatchOrThrow(bankAccount, chartAccount);
  }

  private validateBankAccountsOrThrow(bankAccount: BankAccountForSync, baseCurrencyCode: string) {
    const bankCurrencyCode = cleanCurrencyCode(bankAccount.currencyCode);

    if (
      !cleanText(bankAccount.bankName) ||
      !cleanText(bankAccount.accountName) ||
      !cleanText(bankAccount.accountNumber) ||
      !cleanText(bankAccount.accountType) ||
      !bankCurrencyCode
    ) {
      throw new BadRequestException('Cannot activate bank account. Bank Accounts information is incomplete.');
    }

    if (bankCurrencyCode !== baseCurrencyCode && (!bankAccount.currencyExchangeRate || Number(bankAccount.currencyExchangeRate) <= 0)) {
      throw new BadRequestException('Cannot activate bank account. Bank Accounts information is incomplete.');
    }
  }

  // Any active posting account may back a bank; it no longer has to sit under Cash in Banks.
  private validateChartAccountOrThrow(companyId: number, chartAccount: ChartAccountForSync) {
    if (
      chartAccount.companyId !== companyId ||
      !cleanText(chartAccount.accountCode) ||
      !cleanText(chartAccount.accountTitle) ||
      chartAccount.isPostingAccount !== true ||
      chartAccount.status !== ChartAccountStatus.ACTIVE
    ) {
      throw new BadRequestException('Cannot activate bank account. The linked Chart of Accounts account must be an active posting account.');
    }
  }

  private validateCurrencyMatchOrThrow(bankAccount: BankAccountForSync, chartAccount: ChartAccountForSync) {
    const bankCurrencyCode = cleanCurrencyCode(bankAccount.currencyCode);
    const chartCurrencyCode = cleanCurrencyCode(chartAccount.currencyCode);

    if (chartCurrencyCode && bankCurrencyCode !== chartCurrencyCode) {
      throw new BadRequestException('Cannot activate bank account. The linked Chart of Accounts posting account is incomplete.');
    }
  }
}

function cleanText(value: string | null | undefined) {
  return value?.trim() ?? '';
}
