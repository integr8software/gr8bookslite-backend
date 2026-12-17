import { PartyType } from '#gr8neo/prisma/books';
import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';
import {
  findSeedRecord,
  ItemCategorySeedRecords,
  type ItemCategorySeedRecord,
  type ItemCategoryTreeNode,
} from '../../item-management/item-category/seed/item-category.seed';
import { findPartyAccountingAccountOptions } from '../../parties/utils/party-accounting-account.util';
import { CashAdvanceTypeSeedNames } from '../../financial-setup/cash-advance-types/seed/cash-advance-type.seed';
import { seedCompanyChartAccountDefaults } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { StandardCollectionTypeTemplates } from '../../financial-setup/collection-types/seed/collection-type-defaults.seed';
import { StandardDisbursementTypeTemplates } from '../../financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';
import { DiscountsSeedRecords } from '../../financial-setup/discounts/seed/discounts.seed';
import { getGeneratedDiscountAccountTitle } from '../../financial-setup/discounts/utils/discount-chart-account.util';
import { CreditDebitTypesDefaults } from '../../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { ServicesSeedRecords } from '../../financial-setup/services/seed/services.seed';

/** Default record groups setup lists; the user edits, adds and picks their records in the setup's steps. */
export const StandardRecordGroups = [
  'SERVICES',
  'DISBURSEMENT_TYPES',
  'CASH_ADVANCE_TYPES',
  'COLLECTION_TYPES',
  'ITEM_CATEGORIES',
  'DISCOUNTS',
  'CREDIT_DEBIT_TYPES',
] as const;
export type StandardRecordGroup = (typeof StandardRecordGroups)[number];

/** The disbursement type whose account Cash Advance Types use. */
export const AdvancesToEmployeesDisbursementType = 'Advances To Employees';

/** One default record as the setup lists it, with the values the user starts editing from. */
export type StandardRecordPreview = {
  name: string;
  description?: string;
  details?: string;
  accountCode?: string;
  accountTitle?: string;
  /** Discounts. */
  discountType?: string;
  valueType?: string;
  value?: number;
  /** Debit & Credit Types: CREDIT or DEBIT; name is the memo type and accountCode its default account. */
  memoKind?: string;
  /** Item Categories: the category's place in ItemCategorySeedRecords (its seed code) and its whole sub-category tree. */
  seedPath?: number[];
  children?: StandardRecordPreview[];
};

const toCategoryPreview = (record: ItemCategorySeedRecord, seedPath: number[]): StandardRecordPreview => ({
  name: record.name,
  seedPath,
  children: (record.children ?? []).map((child, index) => toCategoryPreview(child, [...seedPath, index])),
});

const AdvancesToEmployeesAccountCode = StandardDisbursementTypeTemplates.find(
  (template) => template.name === AdvancesToEmployeesDisbursementType,
)?.expenseAccountCode;

/** Chart account codes the default records post to, for looking up their titles. */
export const StandardRecordAccountCodes: readonly string[] = [
  ...ServicesSeedRecords.map((record) => record.revenueAccountCode),
  ...StandardDisbursementTypeTemplates.map((template) => template.expenseAccountCode),
  ...StandardCollectionTypeTemplates.map((template) => template.revenueAccountCode),
  ...CreditDebitTypesDefaults.map((row) => row.defaultAccountCode),
];

const countCategories = (records: readonly { children?: readonly unknown[] }[]): number =>
  records.reduce((total, record) => total + 1 + countCategories((record.children ?? []) as { children?: readonly unknown[] }[]), 0);

const sentenceCase = (value: string) => value.charAt(0) + value.slice(1).toLowerCase();

/**
 * The records each standard record group starts with, for the setup's steps. Item categories carry their whole tree.
 * accountTitleByCode holds the company's titles for StandardRecordAccountCodes (an own chart may have none of them).
 * advanceAccount is the company's Employee Advances account (PM:EMPLOYEE_ADVANCE_ACCOUNT), which Cash Advance Types start from when set.
 */
export function getStandardRecordGroupPreviews(
  accountTitleByCode: ReadonlyMap<string, string> = new Map(),
  advanceAccount?: { accountCode: string; accountTitle: string },
): Array<{ group: StandardRecordGroup; records: StandardRecordPreview[] }> {
  const account = (accountCode: string | undefined) => (accountCode ? { accountCode, accountTitle: accountTitleByCode.get(accountCode) } : {});
  const cashAdvanceAccount = advanceAccount ?? account(AdvancesToEmployeesAccountCode);
  const records: Record<StandardRecordGroup, StandardRecordPreview[]> = {
    SERVICES: ServicesSeedRecords.map((record) => ({
      name: record.serviceName,
      description: record.description,
      details: sentenceCase(record.serviceType),
      ...account(record.revenueAccountCode),
    })),
    DISBURSEMENT_TYPES: StandardDisbursementTypeTemplates.map((template) => ({ name: template.name, ...account(template.expenseAccountCode) })),
    CASH_ADVANCE_TYPES: CashAdvanceTypeSeedNames.map((name) => ({ name, ...cashAdvanceAccount })),
    COLLECTION_TYPES: StandardCollectionTypeTemplates.map((template) => ({ name: template.name, ...account(template.revenueAccountCode) })),
    ITEM_CATEGORIES: ItemCategorySeedRecords.map((record, index) => {
      const subCategories = countCategories(record.children ?? []);
      return { ...toCategoryPreview(record, [index]), details: `${subCategories} sub-categor${subCategories === 1 ? 'y' : 'ies'}` };
    }),
    // Discounts Finish creates through the Discounts module, which names their account from the discount.
    DISCOUNTS: DiscountsSeedRecords.map((record) => ({
      name: record.name,
      description: record.description,
      details: sentenceCase(record.type),
      accountTitle: getGeneratedDiscountAccountTitle(record.type, record.name),
      discountType: record.type,
      valueType: record.valueType,
      value: record.value,
    })),
    CREDIT_DEBIT_TYPES: CreditDebitTypesDefaults.map((row) => ({
      name: row.name,
      description: row.description,
      details: `${sentenceCase(row.memoKind)} memo`,
      memoKind: row.memoKind,
      ...account(row.defaultAccountCode),
    })),
  };
  return StandardRecordGroups.map((group) => ({ group, records: records[group] }));
}

/** "Use the standard Chart of Accounts": the standard chart with every Default Accounts mapping, tax accounts included. */
export async function seedCompanyStandardChart(db: BooksSeedTransaction, companyId: number) {
  await seedCompanyChartAccountDefaults(db, companyId);
}
/** Employee parties created before accounting setup (for example the company owner) get the default employee payable. */
export async function assignDefaultEmployeePayable(db: BooksSeedTransaction, companyId: number) {
  const { defaultAccounts } = await findPartyAccountingAccountOptions(db, companyId);

  if (!defaultAccounts.employeePayableAccount) {
    return;
  }

  await db.party.updateMany({
    where: { companyId, deletedAt: null, employeePayableDisbursementTypeId: null, partyTypes: { has: PartyType.EMPLOYEE } },
    data: { employeePayableDisbursementTypeId: BigInt(defaultAccounts.employeePayableAccount) },
  });
}

/** A category as the wizard sends it: the approved tree, never rebuilt from the default list (decision 2026-12-15). */
export type SetupItemCategoryNode = { name: string; seedPath?: number[]; children?: SetupItemCategoryNode[] };

/** Trims names and drops a seedPath that does not point at a default category, so it cannot take another category's seed code. */
export function toItemCategoryTree(node: SetupItemCategoryNode): ItemCategoryTreeNode {
  return {
    name: node.name.trim(),
    seedPath: node.seedPath && findSeedRecord(node.seedPath) ? node.seedPath : undefined,
    children: (node.children ?? []).map(toItemCategoryTree),
  };
}

/** Where a new top-level category of the setup is coded: after the defaults. */
export const newItemCategoryPath = (position: number) => [ItemCategorySeedRecords.length + position];

/** Categories in the tree, the root included. */
export const countTreeCategories = (node: { children?: readonly unknown[] }): number =>
  1 + (node.children ?? []).reduce<number>((total, child) => total + countTreeCategories(child as { children?: readonly unknown[] }), 0);
