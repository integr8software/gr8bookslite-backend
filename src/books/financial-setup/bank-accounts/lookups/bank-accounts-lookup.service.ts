import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { cleanCurrencyCode } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { GetBankAccountListQueryDto } from '../dto/get-bank-account-list-query.dto';
import { GetBankUsedCheckNumbersQueryDto } from '../dto/get-bank-used-check-numbers-query.dto';
import { findUsedBankCheckNumbers } from '../bank-accounts.service';

import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
@Injectable()
export class BankAccountsLookupService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findOptionsForCompanyUser(user: AuthUser, query: Pick<GetBankAccountListQueryDto, 'search' | 'currencyCode' | 'includeInactive'>) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      banks: await this.findOptions({
        companyId,
        search: query.search,
        currencyCode: query.currencyCode,
        includeInactive: query.includeInactive,
      }),
    };
  }

  // Company access only: Disbursement Voucher and receipt users need the numbers without Bank Accounts rights.
  async findUsedCheckNumbersForCompanyUser(user: AuthUser, query: GetBankUsedCheckNumbersQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return { banks: await findUsedBankCheckNumbers(this.prisma, { companyId, side: query.side }) };
  }

  async findOptions({
    companyId,
    search,
    currencyCode,
    includeInactive = false,
  }: {
    companyId: number;
    search?: string;
    currencyCode?: string;
    includeInactive?: boolean;
  }) {
    const normalizedSearch = search?.trim();
    const normalizedCurrencyCode = currencyCode ? cleanCurrencyCode(currencyCode) : undefined;
    const banks = await this.prisma.bankAccount.findMany({
      where: {
        companyId,
        ...(includeInactive ? {} : { status: ChartAccountStatus.ACTIVE }),
        ...(normalizedCurrencyCode ? { currencyCode: { equals: normalizedCurrencyCode, mode: 'insensitive' } } : {}),
        ...(normalizedSearch
          ? {
              OR: [
                { bankName: { contains: normalizedSearch, mode: 'insensitive' } },
                { branch: { contains: normalizedSearch, mode: 'insensitive' } },
                { accountName: { contains: normalizedSearch, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        bankName: true,
        accountName: true,
        accountNumber: true,
        currencyCode: true,
        status: true,
      },
      orderBy: [{ bankName: 'asc' }, { accountName: 'asc' }, { id: 'asc' }],
    });

    return banks.map((bank) => ({
      id: bank.id.toString(),
      bankName: bank.bankName,
      accountName: bank.accountName,
      maskedAccountNumber: this.maskAccountNumber(bank.accountNumber),
      currencyCode: bank.currencyCode,
      status: bank.status,
    }));
  }

  private maskAccountNumber(accountNumber: string) {
    const trimmed = accountNumber.trim();
    if (trimmed.length <= 4) {
      return trimmed ? '*'.repeat(trimmed.length) : '';
    }

    return `${'*'.repeat(Math.max(0, trimmed.length - 4))}${trimmed.slice(-4)}`;
  }
}
