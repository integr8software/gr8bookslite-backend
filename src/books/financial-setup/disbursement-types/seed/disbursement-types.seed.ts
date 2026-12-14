import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccountStatus, DefaultAccountTemplateType, Prisma } from '#gr8neo/prisma/books';

import { StandardDisbursementTypeTemplates } from './disbursement-type-defaults.seed';

type ChartAccountReference = {
  id: bigint;
  status: ChartAccountStatus;
};

export async function seedCompanyDisbursementTypes(tx: BooksSeedTransaction, companyId: number, skip: ReadonlySet<string> = new Set()) {
  const copiedChartAccountByCode = new Map<string, ChartAccountReference>();
  const accountCodes = StandardDisbursementTypeTemplates.map((template) => template.expenseAccountCode);
  const chartAccountFindManyArgs1 = {
    where: {
      companyId,
      accountCode: { in: accountCodes },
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

  for (const template of StandardDisbursementTypeTemplates) {
    if (skip.has(template.name)) continue;
    const expenseAccount = getCopiedTemplateAccount(copiedChartAccountByCode, template.expenseAccountCode, template.name);
    const templateStatus = expenseAccount.status === ChartAccountStatus.ACTIVE ? ChartAccountStatus.ACTIVE : ChartAccountStatus.INACTIVE;
    const templateDeletedAt = templateStatus === ChartAccountStatus.INACTIVE ? new Date() : null;

    const defaultAccountUpsertArgs2 = {
      where: {
        companyId_type_name: {
          companyId,
          type: DefaultAccountTemplateType.EXPENSE,
          name: template.name,
        },
      },
      update: {
        description: template.name,
        status: templateStatus,
        expenseCoaId: expenseAccount.id,
        revenueCoaId: null,
        deletedAt: templateDeletedAt,
      },
      create: {
        companyId,
        type: DefaultAccountTemplateType.EXPENSE,
        name: template.name,
        description: template.name,
        status: templateStatus,
        expenseCoaId: expenseAccount.id,
        revenueCoaId: null,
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
    throw new Error(`Disbursement type ${templateName} references an account that was not copied: ${accountCode}.`);
  }

  return account;
}
