import { BadRequestException } from '@nestjs/common';
import { PartyType } from '#gr8neo/prisma/books';
import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';
import { ItemCategorySeedRecords, seedCompanyItemCategoryDefaults } from '../../item-management/item-category/seed/item-category.seed';
import { findPartyAccountingAccountOptions } from '../../parties/utils/party-accounting-account.util';
import { CashAdvanceTypeSeedNames, seedCompanyCashAdvanceTypeDefaults } from '../../financial-setup/cash-advance-types/seed/cash-advance-type.seed';
import { seedCompanyChartAccountDefaults } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { StandardCollectionTypeTemplates } from '../../financial-setup/collection-types/seed/collection-type-defaults.seed';
import { seedCompanyCollectionTypes } from '../../financial-setup/collection-types/seed/collection-types.seed';
import { StandardDisbursementTypeTemplates } from '../../financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';
import { seedCompanyDisbursementTypes } from '../../financial-setup/disbursement-types/seed/disbursement-types.seed';
import { DiscountsSeedRecords, seedCompanyDiscountsDefaults } from '../../financial-setup/discounts/seed/discounts.seed';
import {
  CreditDebitTypesDefaults,
  creditDebitTypeLabel,
  seedCompanyCreditDebitTypesDefaults,
} from '../../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { ServicesSeedRecords, seedCompanyServicesDefaults } from '../../financial-setup/services/seed/services.seed';

/** Default record groups the standard chart can seed; the user picks their records in the setup's steps. Listed in seeding order. */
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

/** Default record names the user unticked on the review step, by group. */
export type StandardRecordExclusions = Partial<Record<StandardRecordGroup, ReadonlySet<string>>>;

/** The disbursement type whose account Cash Advance Types use. */
export const AdvancesToEmployeesDisbursementType = 'Advances To Employees';

const StandardRecordGroupSeeders: Record<StandardRecordGroup, (db: BooksSeedTransaction, companyId: number, skip?: ReadonlySet<string>) => Promise<unknown>> = {
  SERVICES: seedCompanyServicesDefaults,
  // Disbursement Types before Cash Advance Types: cash advances take their account from "Advances To Employees".
  DISBURSEMENT_TYPES: seedCompanyDisbursementTypes,
  CASH_ADVANCE_TYPES: seedCompanyCashAdvanceTypeDefaults,
  COLLECTION_TYPES: seedCompanyCollectionTypes,
  ITEM_CATEGORIES: seedCompanyItemCategoryDefaults,
  DISCOUNTS: seedCompanyDiscountsDefaults,
  CREDIT_DEBIT_TYPES: seedCompanyCreditDebitTypesDefaults,
};

/** Names each standard record group would create, for the review step. Item categories list their top level only. */
export function getStandardRecordGroupNames(): Array<{ group: StandardRecordGroup; names: string[] }> {
  const names: Record<StandardRecordGroup, readonly string[]> = {
    SERVICES: ServicesSeedRecords.map((record) => record.serviceName),
    DISBURSEMENT_TYPES: StandardDisbursementTypeTemplates.map((template) => template.name),
    CASH_ADVANCE_TYPES: CashAdvanceTypeSeedNames,
    COLLECTION_TYPES: StandardCollectionTypeTemplates.map((template) => template.name),
    ITEM_CATEGORIES: ItemCategorySeedRecords.map((record) => record.name),
    DISCOUNTS: DiscountsSeedRecords.map((record) => record.name),
    CREDIT_DEBIT_TYPES: CreditDebitTypesDefaults.map(creditDebitTypeLabel),
  };
  return StandardRecordGroups.map((group) => ({ group, names: [...names[group]] }));
}

/** Groups the unticked names by group; a name the group does not seed is refused, so a typo never passes as "left out". */
export function toStandardRecordExclusions(records: ReadonlyArray<{ group: StandardRecordGroup; name: string }>): StandardRecordExclusions {
  const known = new Map(getStandardRecordGroupNames().map(({ group, names }) => [group, new Set(names)]));
  const excluded: Partial<Record<StandardRecordGroup, Set<string>>> = {};
  for (const { group, name } of records) {
    if (!known.get(group)?.has(name)) throw new BadRequestException(`${name} is not a default record of ${group}.`);
    (excluded[group] ??= new Set()).add(name);
  }
  return excluded;
}

/** "Use the standard Chart of Accounts": the standard chart with every Default Accounts mapping, tax accounts included. */
export async function seedCompanyStandardChart(db: BooksSeedTransaction, companyId: number) {
  await seedCompanyChartAccountDefaults(db, companyId);
}

/** Seeds the default records of the chosen groups on the standard chart, in seeding order, leaving out the excluded names. */
export async function seedStandardRecordGroups(
  db: BooksSeedTransaction,
  companyId: number,
  groups: readonly StandardRecordGroup[],
  excluded: StandardRecordExclusions = {},
) {
  for (const group of StandardRecordGroups) {
    if (groups.includes(group)) await StandardRecordGroupSeeders[group](db, companyId, excluded[group]);
  }
  await assignDefaultEmployeePayable(db, companyId);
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
