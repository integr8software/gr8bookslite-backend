import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, Prisma } from '#gr8neo/prisma/books';

import { StandardDefaultChartAccounts } from './chart-of-accounts-defaults.seed';
import { StandardDefaultAccountMappings } from './chart-of-accounts-system-groups.seed';
import { mergeAccountGroupTags, normalizeAccountGroupTags, SystemAccountGroupTags } from '../utils/system-account-groups.util';

const ItemCategoryParentAccountTags = [
  SystemAccountGroupTags.itemCategoryInventoryParent,
  SystemAccountGroupTags.itemCategorySalesParent,
  SystemAccountGroupTags.itemCategoryCostOfSalesParent,
  SystemAccountGroupTags.itemCategoryExpenseParent,
] as const;

const ItemCategoryParentAccountCodeCorrections = new Map<
  string,
  {
    accountCode: string;
    parentAccountCode: string;
  }
>([
  ['1010105100', { accountCode: '1010151000', parentAccountCode: '1010100000' }],
  ['4010002000', { accountCode: '4010200000', parentAccountCode: '4010000000' }],
  ['5000001100', { accountCode: '5000011000', parentAccountCode: '5000000000' }],
  ['6000001000', { accountCode: '6040000000', parentAccountCode: '6000000000' }],
]);
const LegacyItemCategoryParentAccountCodes = [...ItemCategoryParentAccountCodeCorrections.keys()];

/** System account group tags each Default Accounts role puts on its standard chart account. */
const SystemTagsByAccountRole: Record<string, string[]> = {
  'BM:CASH_IN_BANK_PARENT': [SystemAccountGroupTags.cashInBank],
  'DSM:SALES_DISCOUNT_PARENT': [SystemAccountGroupTags.salesDiscount, SystemAccountGroupTags.discountManagementSalesParent],
  'DSM:PURCHASE_DISCOUNT_PARENT': [SystemAccountGroupTags.purchaseDiscount, SystemAccountGroupTags.discountManagementPurchaseParent],
  'IC:INVENTORY_PARENT': [SystemAccountGroupTags.itemCategoryInventoryParent],
  'IC:SALES_PARENT': [SystemAccountGroupTags.revenue, SystemAccountGroupTags.itemCategorySalesParent],
  'IC:COST_OF_SALES_PARENT': [SystemAccountGroupTags.itemCategoryCostOfSalesParent],
  'IC:EXPENSE_PARENT': [SystemAccountGroupTags.expenses, SystemAccountGroupTags.itemCategoryExpenseParent],
  'PM:ACCOUNTS_RECEIVABLE_GROUP': [SystemAccountGroupTags.partyAccountsReceivableGroup],
  'PM:ACCOUNTS_PAYABLE_GROUP': [SystemAccountGroupTags.partyAccountsPayableGroup],
  'PM:OTHER_CURRENT_LIABILITIES_GROUP': [SystemAccountGroupTags.partyOtherCurrentLiabilitiesGroup],
  'PM:DEFAULT_RECEIVABLE_ACCOUNT': [SystemAccountGroupTags.partyDefaultReceivableAccount],
  'PM:CUSTOMER_ADVANCE_ACCOUNT': [SystemAccountGroupTags.partyCustomerAdvanceAccount],
  'PM:DEFAULT_PAYABLE_ACCOUNT': [SystemAccountGroupTags.partyDefaultPayableAccount],
  'PM:VENDOR_ADVANCE_ACCOUNT': [SystemAccountGroupTags.partyVendorAdvanceAccount],
  'PM:EMPLOYEE_ADVANCE_ACCOUNT': [SystemAccountGroupTags.partyEmployeeAdvanceAccount],
  'PM:EMPLOYEE_PAYABLE_ACCOUNT': [SystemAccountGroupTags.partyEmployeePayableAccount],
  'TXM:INPUT_TAX_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceInputTaxAccount],
  'TXM:OUTPUT_VAT_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceOutputVatAccount],
  'TXM:DEFERRED_VAT_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceDeferredVatAccount],
  'TXM:EXPANDED_WITHHOLDING_TAX_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceExpandedWithholdingTaxAccount],
  'TXM:CREDITABLE_WITHHOLDING_TAX_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceCreditableWithholdingTaxAccount],
  'TXM:WITHHOLDING_VATABLE_TAX_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceWithholdingVatableTaxAccount],
  'TXM:FINAL_WITHHOLDING_TAX_ACCOUNT': [SystemAccountGroupTags.taxMaintenanceFinalWithholdingTaxAccount],
};

type StandardDefaultChartAccountSeed = {
  parentAccountCode?: string | null;
  accountCode: string;
  accountTitle: string;
  accountLevel: ChartAccountLevel;
  accountType: ChartAccountType;
  accountNature: AccountNature;
  accountGroup?: string | readonly string[] | null;
  statementSection?: string | null;
  reportAlias?: string | null;
  description?: string | null;
  isPostingAccount?: boolean;
  withSubsidiary?: boolean;
  contraAccount?: boolean;
  showTotal?: boolean;
  orderNo?: number | null;
  status?: ChartAccountStatus;
  currencyCode?: string | null;
};

const AccountGroupTagsByAccountCode = buildAccountGroupTagsByAccountCode();

/**
 * Seeds or synchronizes standard default Chart of Accounts for the given company.
 * Used during company onboarding, tenant provisioning, and maintenance seed tasks.
 */
export async function seedCompanyChartAccountDefaults(tx: BooksSeedTransaction, companyId: number) {
  const chartAccountIdByCode = new Map<string, bigint>();

  for (const defaultAccount of StandardDefaultChartAccounts as readonly StandardDefaultChartAccountSeed[]) {
    const seededAccount = getCorrectedSeedAccount(defaultAccount);
    const parentAccountId = seededAccount.parentAccountCode ? chartAccountIdByCode.get(seededAccount.parentAccountCode) : null;

    if (seededAccount.parentAccountCode && !parentAccountId) {
      throw new Error(`Default COA parent was not copied before child ${seededAccount.accountCode}.`);
    }

    const seededStatus = seededAccount.status ?? ChartAccountStatus.ACTIVE;
    const chartAccountUpsertArgs1 = {
      where: {
        companyId_accountCode: {
          companyId,
          accountCode: seededAccount.accountCode,
        },
      },
      update: {
        parentAccountId: parentAccountId ?? null,
        accountTitle: seededAccount.accountTitle,
        accountLevel: seededAccount.accountLevel,
        accountType: seededAccount.accountType,
        accountNature: seededAccount.accountNature,
        accountGroup: getSeededAccountGroupTags(seededAccount),
        statementSection: seededAccount.statementSection,
        reportAlias: seededAccount.reportAlias,
        description: seededAccount.description ?? null,
        isPostingAccount: getSeededIsPostingAccount(seededAccount),
        withSubsidiary: seededAccount.withSubsidiary ?? false,
        contraAccount: seededAccount.contraAccount ?? false,
        showTotal: seededAccount.showTotal ?? false,
        orderNo: seededAccount.orderNo,
        status: seededStatus,
        currencyCode: seededAccount.currencyCode ?? null,
        deletedAt: null,
      },
      create: {
        companyId,
        parentAccountId: parentAccountId ?? null,
        accountCode: seededAccount.accountCode,
        accountTitle: seededAccount.accountTitle,
        accountLevel: seededAccount.accountLevel,
        accountType: seededAccount.accountType,
        accountNature: seededAccount.accountNature,
        accountGroup: getSeededAccountGroupTags(seededAccount),
        statementSection: seededAccount.statementSection,
        reportAlias: seededAccount.reportAlias,
        description: seededAccount.description ?? null,
        isPostingAccount: getSeededIsPostingAccount(seededAccount),
        withSubsidiary: seededAccount.withSubsidiary ?? false,
        contraAccount: seededAccount.contraAccount ?? false,
        showTotal: seededAccount.showTotal ?? false,
        orderNo: seededAccount.orderNo,
        status: seededStatus,
        currencyCode: seededAccount.currencyCode ?? null,
        deletedAt: null,
      },
      select: { id: true },
    } satisfies Prisma.ChartAccountUpsertArgs;
    const upsertChartAccount1 = tx.chartAccount.upsert<typeof chartAccountUpsertArgs1>;
    const savedAccount = await upsertChartAccount1(chartAccountUpsertArgs1);

    chartAccountIdByCode.set(seededAccount.accountCode, savedAccount.id);
    chartAccountIdByCode.set(defaultAccount.accountCode, savedAccount.id);
  }

  for (const mapping of StandardDefaultAccountMappings) {
    const copiedAccountId = chartAccountIdByCode.get(getCorrectedSeedAccountCode(mapping.accountCode));

    if (!copiedAccountId) {
      throw new Error(`Required system account was not seeded: ${mapping.moduleCode}:${mapping.accountRole}.`);
    }
  }

  await seedCompanyAccountMappings(tx, companyId, chartAccountIdByCode);
  await clearLegacyItemCategoryParentAccountTags(tx, companyId);
}

async function seedCompanyAccountMappings(tx: BooksSeedTransaction, companyId: number, chartAccountIdByCode: ReadonlyMap<string, bigint>) {
  const mappings = StandardDefaultAccountMappings.map((mapping) => ({
    companyId,
    moduleCode: mapping.moduleCode,
    accountRole: mapping.accountRole,
    chartAccountId: chartAccountIdByCode.get(getCorrectedSeedAccountCode(mapping.accountCode))!,
  }));

  // skipDuplicates keeps a company's own Default Accounts choices when the seed is re-run.
  const companyAccountMappingCreateManyArgs2 = {
    data: mappings,
    skipDuplicates: true,
  } satisfies Prisma.CompanyAccountMappingCreateManyArgs;
  const createManyCompanyAccountMapping2 = tx.companyAccountMapping.createMany<typeof companyAccountMappingCreateManyArgs2>;
  await createManyCompanyAccountMapping2(companyAccountMappingCreateManyArgs2);
}

function getCorrectedSeedAccount(account: StandardDefaultChartAccountSeed): StandardDefaultChartAccountSeed {
  const correction = ItemCategoryParentAccountCodeCorrections.get(account.accountCode);

  if (!correction) {
    return account;
  }

  return {
    ...account,
    accountCode: correction.accountCode,
    parentAccountCode: correction.parentAccountCode,
  };
}

/** The standard chart rows as they are seeded (codes corrected). */
export function getStandardChartSeedAccounts() {
  return (StandardDefaultChartAccounts as readonly StandardDefaultChartAccountSeed[]).map(getCorrectedSeedAccount);
}

export function getCorrectedSeedAccountCode(accountCode: string) {
  return ItemCategoryParentAccountCodeCorrections.get(accountCode)?.accountCode ?? accountCode;
}

function buildAccountGroupTagsByAccountCode() {
  const tagsByAccountCode = new Map<string, string[]>();

  for (const mapping of StandardDefaultAccountMappings) {
    const accountCode = getCorrectedSeedAccountCode(mapping.accountCode);
    const currentTags = tagsByAccountCode.get(accountCode);
    const mappingTags = getSystemTagsForMapping(mapping.moduleCode, mapping.accountRole);

    tagsByAccountCode.set(accountCode, mergeAccountGroupTags(currentTags, mappingTags) ?? []);
  }

  return tagsByAccountCode;
}

function getSeededAccountGroupTags(account: StandardDefaultChartAccountSeed) {
  const mappingTags = AccountGroupTagsByAccountCode.get(account.accountCode);

  return mergeAccountGroupTags(account.accountGroup as string[] | null | undefined, mappingTags);
}

async function clearLegacyItemCategoryParentAccountTags(tx: BooksSeedTransaction, companyId: number) {
  const chartAccountFindManyArgs3 = {
    where: {
      companyId,
      accountCode: {
        in: LegacyItemCategoryParentAccountCodes,
      },
    },
    select: {
      id: true,
      accountGroup: true,
    },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount3 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs3>;
  const legacyAccounts = await findManyChartAccount3(chartAccountFindManyArgs3);

  await Promise.all(
    legacyAccounts.map((account) => {
      const tags = normalizeAccountGroupTags(account.accountGroup).filter(
        (tag) => !ItemCategoryParentAccountTags.includes(tag as (typeof ItemCategoryParentAccountTags)[number]),
      );

      if (!tags.length) {
        return tx.chartAccount.update({ where: { id: account.id }, data: { accountGroup: Prisma.JsonNull } });
      }
      const args = { where: { id: account.id }, data: { accountGroup: tags } } satisfies Prisma.ChartAccountUpdateArgs;
      const update = tx.chartAccount.update<typeof args>;
      return update(args);
    }),
  );
}

export function getSystemTagsForMapping(moduleCode: string, accountRole: string) {
  return SystemTagsByAccountRole[`${moduleCode}:${accountRole}`] ?? [];
}

function getSeededIsPostingAccount(defaultAccount: StandardDefaultChartAccountSeed) {
  return defaultAccount.accountLevel === ChartAccountLevel.SPECIFIC ? (defaultAccount.isPostingAccount ?? true) : false;
}
