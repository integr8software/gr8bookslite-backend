import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccount, ChartAccountLevel, ChartAccountStatus, DefaultAccountUsageType, Prisma } from '#gr8neo/prisma/books';
import { BadRequestException } from '@nestjs/common';

import { AccountRoleDefinition, getAccountRoleDefinition } from '../seed/chart-of-accounts-system-groups.seed';

export const SystemAccountGroupTags = {
  cashInBank: 'Cash in Bank',
  expenses: 'Expenses',
  defaultAccountExpenseParent: 'Default Account Expense Parent',
  revenue: 'Revenue',
  serviceRevenues: 'Service Revenues',
  servicesRevenueParent: 'Services Revenue Parent',
  defaultAccountRevenueParent: 'Default Account Revenue Parent',
  salesDiscount: 'Sales Discount',
  discountManagementSalesParent: 'Discounts Sales Parent',
  purchaseDiscount: 'Purchase Discount',
  discountManagementPurchaseParent: 'Discounts Purchase Parent',
  itemCategoryInventoryParent: 'Item Category Inventory Parent',
  itemCategorySalesParent: 'Item Category Sales Parent',
  itemCategoryCostOfSalesParent: 'Item Category Cost of Sales Parent',
  itemCategoryExpenseParent: 'Item Category Expense Parent',
  partyAccountsReceivableGroup: 'Parties Accounts Receivable Group',
  partyAccountsPayableGroup: 'Parties Accounts Payable Group',
  partyOtherCurrentLiabilitiesGroup: 'Parties Other Current Liabilities Group',
  partyDefaultReceivableAccount: 'Parties Default Receivable Account',
  partyCustomerAdvanceAccount: 'Parties Default Customer Advance Account',
  partyDefaultPayableAccount: 'Parties Default Payable Account',
  partyVendorAdvanceAccount: 'Parties Default Vendor Advance Account',
  partyEmployeeAdvanceAccount: 'Parties Default Employee Advance Account',
  partyEmployeePayableAccount: 'Parties Default Employee Payable Account',
  taxMaintenanceInputTaxAccount: 'Tax Input Tax Account',
  taxMaintenanceOutputVatAccount: 'Tax Output VAT Account',
  taxMaintenanceDeferredVatAccount: 'Tax Deferred VAT Account',
  taxMaintenanceExpandedWithholdingTaxAccount: 'Tax Expanded Withholding Tax Account',
  taxMaintenanceCreditableWithholdingTaxAccount: 'Tax Creditable Withholding Tax Account',
  taxMaintenanceWithholdingVatableTaxAccount: 'Tax Withholding Vatable Tax Account',
  taxMaintenanceFinalWithholdingTaxAccount: 'Tax Final Withholding Tax Account',
} as const;

export const SystemAccountGroups = {
  discountManagement: {
    salesDiscountParent: getAccountRoleDefinition('DSM', 'SALES_DISCOUNT_PARENT'),
    purchaseDiscountParent: getAccountRoleDefinition('DSM', 'PURCHASE_DISCOUNT_PARENT'),
  },
  itemCategory: {
    inventoryParent: getAccountRoleDefinition('IC', 'INVENTORY_PARENT'),
    salesParent: getAccountRoleDefinition('IC', 'SALES_PARENT'),
    costOfSalesParent: getAccountRoleDefinition('IC', 'COST_OF_SALES_PARENT'),
    expenseParent: getAccountRoleDefinition('IC', 'EXPENSE_PARENT'),
  },
} as const;

type PrismaClientLike = BooksSeedTransaction;

type RoleAccount = Pick<ChartAccount, 'status' | 'deletedAt' | 'accountType' | 'isPostingAccount' | 'accountLevel'>;

/** Why an account cannot fill a role, or null when it can. */
export function getAccountRoleIssue(definition: AccountRoleDefinition, account: RoleAccount) {
  if (account.status !== ChartAccountStatus.ACTIVE || account.deletedAt) {
    return 'must be an active account';
  }

  if (definition.accountType && account.accountType !== definition.accountType) {
    const type = definition.accountType.toLowerCase();
    return `must be ${/^[aeiou]/.test(type) ? 'an' : 'a'} ${type} account`;
  }

  const needsPosting = definition.usageType === DefaultAccountUsageType.POSTING;

  if (needsPosting && !account.isPostingAccount) {
    return 'must be a posting account';
  }

  if (!needsPosting && account.isPostingAccount) {
    return 'must be a group account (not a posting account)';
  }

  // Posting accounts are created under a parent role's group, and a posting account cannot sit directly under a Major account
  // (QA 2026-12-17: an uploaded chart's "Revenues" Major as Sales Group got item category accounts right under it).
  if (definition.usageType === DefaultAccountUsageType.PARENT && account.accountLevel === ChartAccountLevel.MAJOR) {
    return 'must be a group below a Major account';
  }

  return null;
}

/** The company's mapped account for a role, or null when the role is unmapped or the account no longer fits. */
export async function findMappedAccount(tx: PrismaClientLike, companyId: number, definition: AccountRoleDefinition) {
  const mapping = await tx.companyAccountMapping.findUnique({
    where: {
      companyId_moduleCode_accountRole: {
        companyId,
        moduleCode: definition.moduleCode,
        accountRole: definition.accountRole,
      },
    },
    select: { chartAccount: true },
  });

  return mapping && !getAccountRoleIssue(definition, mapping.chartAccount) ? mapping.chartAccount : null;
}

export async function findSystemAccountGroupOrThrow(tx: PrismaClientLike, companyId: number, definition: AccountRoleDefinition) {
  const account = await findMappedAccount(tx, companyId, definition);

  if (!account) {
    throw new BadRequestException(`Set a valid ${definition.label} account in Default Accounts.`);
  }

  return account;
}

export function normalizeAccountGroupTags(value: Prisma.JsonValue | string | string[] | null | undefined) {
  if (value === undefined || value === null) {
    return [];
  }

  if (Array.isArray(value)) {
    return [...new Set(value.flatMap((item) => (typeof item === 'string' ? [item.trim()] : [])).filter(Boolean))];
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? [trimmed] : [];
  }

  return [];
}

export function toAccountGroupJson(value: Prisma.JsonValue | string | string[] | null | undefined) {
  const tags = normalizeAccountGroupTags(value);
  return tags.length > 0 ? tags : undefined;
}

export function accountGroupHasTag(value: Prisma.JsonValue | string[] | string | null | undefined, tag: string) {
  return normalizeAccountGroupTags(value).some((item) => item.toLowerCase() === tag.trim().toLowerCase());
}

export function mergeAccountGroupTags(...values: Array<Prisma.JsonValue | string | string[] | null | undefined>) {
  const tags = values.flatMap((value) => normalizeAccountGroupTags(value));
  return tags.length > 0 ? [...new Set(tags)] : undefined;
}
