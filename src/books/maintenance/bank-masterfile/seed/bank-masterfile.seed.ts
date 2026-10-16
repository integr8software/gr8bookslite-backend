import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { BankAccountType, ChartAccountLevel, ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';

import { findSystemAccountGroupOrThrow, SystemAccountGroups } from '../../chart-of-accounts/utils/system-account-groups.util';

const CashInBankSpecificPrefix = 'Cash in Bank - ';

export async function seedCompanyBankAccountDefaults(tx: BooksSeedTransaction, companyId: number) {
  const cashInBankParent = await findSystemAccountGroupOrThrow(tx, companyId, SystemAccountGroups.bankMasterfile.cashInBankParent);

  const chartAccountFindManyArgs1 = {
    where: {
      companyId,
      parentAccountId: cashInBankParent.id,
      accountLevel: ChartAccountLevel.SPECIFIC,
      accountTitle: {
        startsWith: CashInBankSpecificPrefix,
        mode: 'insensitive',
      },
    },
    orderBy: { accountCode: 'asc' },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount1 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs1>;
  const cashInBankAccounts = await findManyChartAccount1(chartAccountFindManyArgs1);

  let createdCount = 0;

  for (const account of cashInBankAccounts) {
    const bankAccountFindFirstArgs2 = {
      where: {
        companyId,
        coaId: account.id,
      },
      select: {
        id: true,
        accountName: true,
        accountNumber: true,
        status: true,
      },
    } satisfies Prisma.BankAccountFindFirstArgs;
    const findFirstBankAccount2 = tx.bankAccount.findFirst<typeof bankAccountFindFirstArgs2>;
    const existingBank = await findFirstBankAccount2(bankAccountFindFirstArgs2);

    if (existingBank) {
      if (
        existingBank.status === ChartAccountStatus.INACTIVE ||
        !existingBank.accountNumber ||
        !existingBank.accountName ||
        (existingBank.accountNumber === account.accountCode && existingBank.accountName === account.accountTitle)
      ) {
        const chartAccountUpdateArgs3 = {
          where: { id: account.id },
          data: { status: ChartAccountStatus.INACTIVE, deletedAt: new Date() },
        } satisfies Prisma.ChartAccountUpdateArgs;
        const updateChartAccount3 = tx.chartAccount.update<typeof chartAccountUpdateArgs3>;
        await updateChartAccount3(chartAccountUpdateArgs3);
        const bankAccountUpdateArgs4 = {
          where: { id: existingBank.id },
          data: {
            accountName: '',
            accountNumber: '',
            status: ChartAccountStatus.INACTIVE,
          },
        } satisfies Prisma.BankAccountUpdateArgs;
        const updateBankAccount4 = tx.bankAccount.update<typeof bankAccountUpdateArgs4>;
        await updateBankAccount4(bankAccountUpdateArgs4);
      }

      continue;
    }

    const bankName = account.accountTitle.slice(CashInBankSpecificPrefix.length).trim();

    if (!bankName) {
      continue;
    }

    const chartAccountUpdateArgs5 = {
      where: { id: account.id },
      data: { status: ChartAccountStatus.INACTIVE, deletedAt: new Date() },
    } satisfies Prisma.ChartAccountUpdateArgs;
    const updateChartAccount5 = tx.chartAccount.update<typeof chartAccountUpdateArgs5>;
    await updateChartAccount5(chartAccountUpdateArgs5);

    const bankAccountCreateArgs6 = {
      data: {
        companyId,
        coaId: account.id,
        bankName,
        accountNumber: '',
        accountName: '',
        accountType: BankAccountType.CHECKING,
        currencyCode: account.currencyCode,
        isDefault: false,
        status: ChartAccountStatus.INACTIVE,
      },
    } satisfies Prisma.BankAccountCreateArgs;
    const createBankAccount6 = tx.bankAccount.create<typeof bankAccountCreateArgs6>;
    await createBankAccount6(bankAccountCreateArgs6);
    createdCount += 1;
  }

  return createdCount;
}
