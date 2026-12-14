import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../../common/currency/company-currency.service';
import { cleanCurrencyCode } from '../../../../common/utils/string-normalization.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CreateBankAccountDto } from '../dto/create-bank-account.dto';
import { UpdateBankAccountDto } from '../dto/update-bank-account.dto';
import { BankAccountInclude } from '../prisma/bank-account.include';
import type { BankAccountsPrismaClient } from '../types/bank-account.type';
import { getBankAccountIdentityKey } from '../utils/bank-account-data.util';

@Injectable()
export class BankAccountsSupportService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly companyCurrency: CompanyCurrencyService,
  ) {}

  /** Base currency saves 1; a foreign currency needs a rate above 0 (decision 2026-12-10). One rate per bank, in order. */
  async resolveExchangeRates(companyId: number, banks: { currencyCode?: string; currencyExchangeRate?: number }[]) {
    const baseCurrencyCode = await this.companyCurrency.getBaseCurrencyCode(companyId);
    return banks.map(({ currencyCode, currencyExchangeRate }) => {
      if (cleanCurrencyCode(currencyCode) === baseCurrencyCode) return new Prisma.Decimal(1);
      if (!currencyExchangeRate || currencyExchangeRate <= 0) {
        throw new BadRequestException('Exchange rate is required for a foreign currency bank account.');
      }
      return new Prisma.Decimal(currencyExchangeRate);
    });
  }

  async getStatistics(companyId: number) {
    const [groups, defaultBanks] = await Promise.all([
      this.prisma.bankAccount.groupBy({
        by: ['status'],
        where: { companyId },
        _count: { _all: true },
      }),
      this.prisma.bankAccount.count({ where: { companyId, isDefault: true } }),
    ]);

    return {
      totalBanks: groups.reduce((total, group) => total + group._count._all, 0),
      activeBanks: groups.find((group) => group.status === ChartAccountStatus.ACTIVE)?._count._all ?? 0,
      inactiveBanks: groups.find((group) => group.status === ChartAccountStatus.INACTIVE)?._count._all ?? 0,
      defaultBanks,
    };
  }

  // Any active posting account may back a bank, and several banks may share one.
  /** allowInactive: an imported inactive bank may keep its inactive chart account (records brought over from another system). */
  async findLinkableChartAccountOrThrow(
    companyId: number,
    dto: { coaId?: string; accountCode?: string },
    tx: BankAccountsPrismaClient = this.prisma,
    options: { allowInactive?: boolean } = {},
  ) {
    const accountCode = dto.accountCode?.trim();

    if (!dto.coaId && !accountCode) {
      throw new BadRequestException('Select an account title.');
    }

    const chartAccount = await tx.chartAccount.findFirst({
      where: {
        companyId,
        ...(dto.coaId ? { id: parsePositiveBigIntId(dto.coaId) } : { accountCode }),
        isPostingAccount: true,
        ...(options.allowInactive ? {} : { status: ChartAccountStatus.ACTIVE }),
        deletedAt: null,
      },
    });

    if (!chartAccount) {
      if (options.allowInactive) throw new BadRequestException(`No posting account has account code ${accountCode ?? dto.coaId}.`);
      throw new BadRequestException(dto.coaId ? 'Select an active posting account.' : `No active posting account has account code ${accountCode}.`);
    }

    return chartAccount;
  }

  async ensureBankAccountAvailable(companyId: number, dto: CreateBankAccountDto | UpdateBankAccountDto, excludedBankAccountId?: bigint) {
    if (!dto.bankName || !dto.accountNumber) {
      return;
    }

    const existingBankAccount = await this.prisma.bankAccount.findFirst({
      where: {
        companyId,
        id: excludedBankAccountId ? { not: excludedBankAccountId } : undefined,
        bankName: { equals: dto.bankName.trim(), mode: 'insensitive' },
        accountNumber: {
          equals: dto.accountNumber.trim(),
          mode: 'insensitive',
        },
        ...(cleanOptional(dto.branch) === null ? { branch: null } : { branch: { equals: dto.branch?.trim(), mode: 'insensitive' } }),
      },
      select: { id: true },
    });

    if (existingBankAccount) {
      throw new ConflictException('A bank account with the same bank, branch, and account number already exists.');
    }
  }

  async ensureImportedBankAccountsAvailable(companyId: number, banks: CreateBankAccountDto[]) {
    const importKeys = new Set(banks.map(getBankAccountIdentityKey));
    const existingBankAccounts = await this.prisma.bankAccount.findMany({
      where: { companyId },
      select: {
        bankName: true,
        branch: true,
        accountNumber: true,
      },
    });
    const existingBankAccount = existingBankAccounts.find((bank) => importKeys.has(getBankAccountIdentityKey(bank)));

    if (existingBankAccount) {
      throw new ConflictException(`Bank account already exists: ${existingBankAccount.bankName} ${existingBankAccount.accountNumber}.`);
    }
  }

  findBankAccountOrThrow(companyId: number, id: string | bigint) {
    const bankAccountId = typeof id === 'bigint' ? id : parsePositiveBigIntId(id);

    return this.prisma.bankAccount
      .findFirst({
        where: { id: bankAccountId, companyId },
        include: BankAccountInclude,
      })
      .then((bankAccount) => {
        if (!bankAccount) {
          throw new NotFoundException('Bank account not found.');
        }

        return bankAccount;
      });
  }
}
