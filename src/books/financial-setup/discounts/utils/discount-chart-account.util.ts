import { BadRequestException } from '@nestjs/common';
import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DiscountType, Prisma } from '#gr8neo/prisma/books';

import { readChartCodeSettings } from '../../chart-of-accounts/settings/chart-code-settings';
import { generateNextAccountCodeFromSiblings } from '../../chart-of-accounts/utils/chart-account-code.util';
import { findSystemAccountGroupOrThrow, mergeAccountGroupTags, SystemAccountGroups } from '../../chart-of-accounts/utils/system-account-groups.util';

type DiscountChartAccountWriteClient = BooksSeedTransaction;

export async function resolveDiscountChartAccount(
  tx: DiscountChartAccountWriteClient,
  input: {
    companyId: number;
    type: DiscountType;
    accountTitle: string;
    createdByUserId: number | null;
  },
) {
  const parent = await findSystemAccountGroupOrThrow(
    tx,
    input.companyId,
    input.type === DiscountType.PURCHASES
      ? SystemAccountGroups.discountManagement.purchaseDiscountParent
      : SystemAccountGroups.discountManagement.salesDiscountParent,
  );
  const chartAccountFindFirstArgs1 = {
    where: {
      companyId: input.companyId,
      parentAccountId: parent.id,
      accountTitle: {
        equals: input.accountTitle,
        mode: 'insensitive',
      },
      deletedAt: null,
      status: ChartAccountStatus.ACTIVE,
    },
  } satisfies Prisma.ChartAccountFindFirstArgs;
  const findFirstChartAccount1 = tx.chartAccount.findFirst<typeof chartAccountFindFirstArgs1>;
  const existing = await findFirstChartAccount1(chartAccountFindFirstArgs1);

  if (existing) {
    return existing;
  }

  const chartAccountFindManyArgs2 = {
    where: {
      companyId: input.companyId,
      parentAccountId: parent.id,
      accountLevel: ChartAccountLevel.SPECIFIC,
    },
    select: {
      accountCode: true,
    },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount2 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs2>;
  const siblingCodes = await findManyChartAccount2(chartAccountFindManyArgs2);
  const accountCode = generateNextAccountCodeFromSiblings({
    parentCode: parent.accountCode,
    accountLevel: ChartAccountLevel.SPECIFIC,
    siblingCodes: siblingCodes.map((account) => account.accountCode),
    settings: await readChartCodeSettings(tx, input.companyId),
  });

  const chartAccountCreateArgs3 = {
    data: {
      companyId: input.companyId,
      parentAccountId: parent.id,
      accountCode,
      accountTitle: input.accountTitle,
      accountLevel: ChartAccountLevel.SPECIFIC,
      accountType: input.type === DiscountType.PURCHASES ? ChartAccountType.EXPENSE : ChartAccountType.REVENUE,
      accountNature: input.type === DiscountType.PURCHASES ? AccountNature.CREDIT : AccountNature.DEBIT,
      accountGroup: mergeAccountGroupTags(parent.accountGroup),
      statementSection: parent.statementSection,
      reportAlias: input.accountTitle,
      description: `Generated from Discounts for ${input.accountTitle}.`,
      isPostingAccount: true,
      withSubsidiary: false,
      contraAccount: true,
      showTotal: false,
      status: ChartAccountStatus.ACTIVE,
      currencyCode: parent.currencyCode,
      whoCreated: input.createdByUserId === null ? null : String(input.createdByUserId),
    },
  } satisfies Prisma.ChartAccountCreateArgs;
  const createChartAccount3 = tx.chartAccount.create<typeof chartAccountCreateArgs3>;
  return createChartAccount3(chartAccountCreateArgs3);
}

export function getGeneratedDiscountAccountTitle(type: DiscountType, name: string) {
  return `${type === DiscountType.PURCHASES ? 'Purchase' : 'Sales'} Discount - ${name.trim()}`;
}

/**
 * An account the user picked for a discount instead of the generated one (Accounting Setup, decision 2026-12-16): an active posting
 * account of the company with the account type of the discount's group (Sales Discount Group: revenue, Purchase Discount Group: expense).
 */
export async function findPickedDiscountChartAccount(
  tx: Pick<DiscountChartAccountWriteClient, 'chartAccount'>,
  input: { companyId: number; type: DiscountType; chartAccountId: bigint },
) {
  const group =
    input.type === DiscountType.PURCHASES
      ? SystemAccountGroups.discountManagement.purchaseDiscountParent
      : SystemAccountGroups.discountManagement.salesDiscountParent;
  const account = await tx.chartAccount.findFirst({
    where: {
      id: input.chartAccountId,
      companyId: input.companyId,
      accountType: group.accountType ?? undefined,
      isPostingAccount: true,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
    },
  });
  if (!account) {
    throw new BadRequestException(
      `Choose an active ${(group.accountType ?? 'matching').toLowerCase()} posting account for a ${input.type === DiscountType.PURCHASES ? 'purchase' : 'sales'} discount.`,
    );
  }
  return account;
}
