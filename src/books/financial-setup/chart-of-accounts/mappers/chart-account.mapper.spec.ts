import { BankAccountType, Prisma } from '#gr8neo/prisma/books';
import type { ChartAccountPayload } from '../types/chart-account.type';
import { mapChartAccount } from './chart-account.mapper';

describe('mapChartAccount bank accounts', () => {
  function payload(bankAccount: Record<string, unknown>) {
    return {
      id: 501n,
      companyId: 11,
      parentAccountId: 100n,
      accountCode: '1010102001',
      accountTitle: 'BDO-CashinBank',
      accountLevel: 'SPECIFIC',
      accountType: 'ASSET',
      accountNature: 'DEBIT',
      accountGroup: [],
      statementSection: 'Balance Sheet',
      reportAlias: null,
      description: null,
      isPostingAccount: true,
      withSubsidiary: false,
      contraAccount: false,
      showTotal: true,
      orderNo: 1,
      status: 'ACTIVE',
      currencyCode: 'PHP',
      whoCreated: null,
      whoModified: null,
      deletedAt: null,
      createdAt: new Date('2026-12-01T00:00:00Z'),
      updatedAt: null,
      bankAccounts: [
        {
          id: 9n,
          companyId: 11,
          coaId: 501n,
          bankName: 'BDO',
          branch: 'Cavite',
          accountNumber: '1029301239012',
          accountName: 'BDO-CashinBank',
          currencyCode: 'PHP',
          isDefault: true,
          status: 'ACTIVE',
          ...bankAccount,
        },
      ],
    } as unknown as ChartAccountPayload;
  }

  it('returns the stored bank account type and exchange rate so the edit form is not blank', () => {
    const [bankAccount] = mapChartAccount(payload({ accountType: BankAccountType.CHECKING, currencyExchangeRate: new Prisma.Decimal('1.00') })).bankAccounts;

    expect(bankAccount).toMatchObject({ accountType: 'CHECKING', currencyExchangeRate: 1 });
  });

  it('returns null when an older bank account has no type or rate', () => {
    const [bankAccount] = mapChartAccount(payload({ accountType: null, currencyExchangeRate: null })).bankAccounts;

    expect(bankAccount).toMatchObject({ accountType: null, currencyExchangeRate: null });
  });
});
