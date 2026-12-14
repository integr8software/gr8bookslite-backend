import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccountStatus, DefaultAccountTemplateType, Prisma } from '#gr8neo/prisma/books';

import { StandardCollectionTypeTemplates } from './collection-type-defaults.seed';

type ChartAccountReference = {
  id: bigint;
  status: ChartAccountStatus;
};

export async function seedCompanyCollectionTypes(tx: BooksSeedTransaction, companyId: number, skip: ReadonlySet<string> = new Set()) {
  const copiedChartAccountByCode = new Map<string, ChartAccountReference>();
  const chartAccountFindManyArgs1 = {
    where: {
      companyId,
      accountCode: { in: StandardCollectionTypeTemplates.map((template) => template.revenueAccountCode) },
    },
    select: {
      id: true,
      accountCode: true,
      status: true,
    },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount1 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs1>;
  const chartAccounts = await findManyChartAccount1(chartAccountFindManyArgs1);

  for (const account of chartAccounts) {
    copiedChartAccountByCode.set(account.accountCode, {
      id: account.id,
      status: account.status,
    });
  }

  for (const template of StandardCollectionTypeTemplates) {
    if (skip.has(template.name)) continue;
    const revenueAccount = getCopiedTemplateAccount(copiedChartAccountByCode, template.revenueAccountCode, template.name);
    const templateStatus = revenueAccount.status === ChartAccountStatus.ACTIVE ? ChartAccountStatus.ACTIVE : ChartAccountStatus.INACTIVE;
    const templateDeletedAt = templateStatus === ChartAccountStatus.INACTIVE ? new Date() : null;

    const defaultAccountUpsertArgs2 = {
      where: {
        companyId_type_name: {
          companyId,
          type: DefaultAccountTemplateType.COLLECTION,
          name: template.name,
        },
      },
      update: {
        description: template.name,
        status: templateStatus,
        expenseCoaId: null,
        revenueCoaId: revenueAccount.id,
        deletedAt: templateDeletedAt,
      },
      create: {
        companyId,
        type: DefaultAccountTemplateType.COLLECTION,
        name: template.name,
        description: template.name,
        status: templateStatus,
        expenseCoaId: null,
        revenueCoaId: revenueAccount.id,
        deletedAt: templateDeletedAt,
      },
    } satisfies Prisma.DefaultAccountUpsertArgs;
    const upsertDefaultAccount2 = tx.defaultAccount.upsert<typeof defaultAccountUpsertArgs2>;
    await upsertDefaultAccount2(defaultAccountUpsertArgs2);
  }
}

function getCopiedTemplateAccount(copiedChartAccountByCode: Map<string, ChartAccountReference>, accountCode: string, templateName: string) {
  const account = copiedChartAccountByCode.get(accountCode);

  if (!account) {
    throw new Error(`Collection type ${templateName} references an account that was not copied: ${accountCode}.`);
  }

  return account;
}
