import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import type { BootstrapTransaction } from './company-bootstrap.types';
import { EntitlementService } from '../../src/common/access/entitlements/entitlement.service';
import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { StandardDefaultChartAccounts } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts-defaults.seed';
import { seedCompanyCollectionTypes } from '../../src/books/financial-setup/collection-types/seed/collection-types.seed';
import { StandardCollectionTypeTemplates } from '../../src/books/financial-setup/collection-types/seed/collection-type-defaults.seed';
import { seedCompanyDisbursementTypes } from '../../src/books/financial-setup/disbursement-types/seed/disbursement-types.seed';
import { StandardDisbursementTypeTemplates } from '../../src/books/financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';
import { PaymentMethodsSeedRecords, seedCompanyPaymentMethodsDefaults } from '../../src/books/financial-setup/payment-methods/seed/payment-methods.seed';
import { DiscountsSeedRecords, seedCompanyDiscountsDefaults } from '../../src/books/financial-setup/discounts/seed/discounts.seed';
import { ServicesSeedRecords, seedCompanyServicesDefaults } from '../../src/books/financial-setup/services/seed/services.seed';
import {
  ResponsibilityCenterSeedRecords,
  seedCompanyResponsibilityCenterDefaults,
} from '../../src/books/financial-setup/responsibility-centers/seed/responsibility-center.seed';
import { ItemVariationSeedRecords, seedCompanyItemVariationDefaults } from '../../src/books/item-management/item-variations/seed/item-variations.seed';
import {
  ItemCategorySeedRecords,
  createItemCategorySeedPathName,
  flattenItemCategorySeedRecords,
  flattenItemCategorySeedPaths,
  seedCompanyItemCategoryDefaults,
} from '../../src/books/item-management/item-category/seed/item-category.seed';
import { PaymentTermsSeedRecords, seedCompanyPaymentTermsDefaults } from '../../src/books/financial-setup/payment-terms/seed/payment-terms.seed';
import {
  WarehouseMaintenanceSeedRecords,
  seedCompanyWarehouseMaintenanceDefaults,
} from '../../src/books/warehouse-management/warehouses/seed/warehouse-maintenance.seed';
import {
  UnitOfMeasurementSeedRecords,
  seedCompanyUnitOfMeasurementDefaults,
} from '../../src/books/item-management/unit-of-measurement/seed/unit-of-measurement.seed';
import type { CompanyBootstrapBackup, CompanyBootstrapHandler, CompanyBootstrapInspection } from './company-bootstrap.types';
import {
  CreditDebitTypesDefaults,
  creditDebitTypeNameKey,
  seedCompanyCreditDebitTypesDefaults,
} from '../../src/books/financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { applyDefaultRoleToCompany } from '../../src/core/master/default-roles/seed/master-default-roles.seed';

const UsableSubscriptionStatuses = EntitlementService.usableCompanySubscriptionStatuses();

type RuntimeCountRow = {
  module_count: bigint;
  sidebar_template_count: bigint;
};

function ok(summary: string, details?: Record<string, unknown>): CompanyBootstrapInspection {
  return { status: 'ok', summary, actions: [], details };
}

function missing(summary: string, actions: string[], details?: Record<string, unknown>): CompanyBootstrapInspection {
  return { status: 'missing', summary, actions, details };
}

function warning(summary: string, details?: Record<string, unknown>): CompanyBootstrapInspection {
  return { status: 'warning', summary, actions: [], details };
}

async function getLatestUsableSubscription(companyId: number, tx: BootstrapTransaction) {
  return tx.companySubscription.findFirst({
    where: {
      companyId,
      status: { in: UsableSubscriptionStatuses },
    },
    include: { plan: true },
    orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
  });
}

async function getPlanRuntimeCounts(subscriptionPlanId: number, tx: BootstrapTransaction) {
  const rows = await tx.$queryRaw<RuntimeCountRow[]>`
    SELECT
      COUNT(DISTINCT msm.module_id) AS module_count,
      COUNT(DISTINCT msi.id) AS sidebar_template_count
    FROM subscription_plans sp
    LEFT JOIN subscription_plan_systems sps
      ON sps.subscription_plan_id = sp.id
     AND sps.is_enabled = true
    LEFT JOIN module_systems ms
      ON ms.id = sps.system_id
     AND ms.is_active = true
    LEFT JOIN module_system_modules msm
      ON msm.system_id = ms.id
     AND msm.is_active = true
    LEFT JOIN modules m
      ON m.id = msm.module_id
     AND m.is_active = true
    LEFT JOIN module_system_sidebar msi
      ON msi.system_id = ms.id
     AND msi.is_visible = true
    WHERE sp.id = ${subscriptionPlanId}
      AND sp.is_active = true
  `;

  return {
    moduleCount: Number(rows[0]?.module_count ?? 0n),
    sidebarTemplateCount: Number(rows[0]?.sidebar_template_count ?? 0n),
  };
}

async function getHeadOffice(companyId: number, tx: BootstrapTransaction) {
  return tx.companyUnit.findFirst({
    where: {
      companyId,
      type: CompanyUnitType.HEAD_OFFICE,
      isActive: true,
    },
    orderBy: { id: 'asc' },
  });
}

async function backupCounts(key: string, companyId: number, tx: BootstrapTransaction): Promise<CompanyBootstrapBackup> {
  const branchUnits = await tx.companyUnit.findMany({
    where: { companyId },
    select: { id: true },
  });
  const branchUnitIds = branchUnits.map((u) => u.id);

  const [
    chartAccounts,
    disbursementTypes,
    collectionTypes,
    terms,
    itemVariations,
    itemCategories,
    paymentTypes,
    discounts,
    services,
    responsibilityCenters,
    bankAccounts,
    warehouses,
    transactionNumberSequences,
    formSignatorySetups,
  ] = await Promise.all([
    countForBackup('chart_accounts', tx.chartAccount.count({ where: { companyId } })),
    countForBackup('disbursement_types', tx.disbursementType.count({ where: { companyId } })),
    countForBackup('collection_types', tx.collectionType.count({ where: { companyId } })),
    countForBackup('terms', tx.term.count({ where: { companyId } })),
    countForBackup('item_attributes', tx.itemAttribute.count({ where: { companyId } })),
    countForBackup('item_categories', tx.itemCategory.count({ where: { companyId } })),
    countForBackup('payment_types', tx.paymentType.count({ where: { companyId } })),
    countForBackup('discounts', tx.discount.count({ where: { companyId } })),
    countForBackup('services_maintenance', tx.serviceMaintenance.count({ where: { companyId } })),
    countForBackup('responsibility_centers', tx.responsibilityCenter.count({ where: { companyId } })),
    countForBackup('bank_accounts', tx.bankAccount.count({ where: { companyId } })),
    countForBackup('warehouses', tx.warehouse.count({ where: { companyId } })),
    countForBackup(
      'transaction_number_sequences',
      tx.transactionNumberSequence.count({
        where: { branchUnitId: { in: branchUnitIds } },
      }),
    ),
    countForBackup('form_signatory_setups', tx.formSignatorySetup.count({ where: { companyId } })),
  ]);

  return {
    key,
    data: {
      chartAccounts,
      disbursementTypes,
      collectionTypes,
      terms,
      itemVariations,
      itemCategories,
      paymentTypes,
      discounts,
      services,
      responsibilityCenters,
      bankAccounts,
      warehouses,
      transactionNumberSequences,
      formSignatorySetups,
    },
  };
}

async function countForBackup(tableName: string, count: Promise<number>) {
  try {
    return await count;
  } catch (error: unknown) {
    return {
      unavailable: true,
      tableName,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function createExistingItemCategoryPathNames(categories: Array<{ id: bigint; name: string; parentId: bigint | null }>) {
  const categoryById = new Map(categories.map((category) => [category.id.toString(), category]));
  const pathById = new Map<string, string>();

  function resolvePath(category: { id: bigint; name: string; parentId: bigint | null }, visited = new Set<string>()): string {
    const id = category.id.toString();
    const cachedPath = pathById.get(id);

    if (cachedPath) {
      return cachedPath;
    }

    if (visited.has(id)) {
      return createItemCategorySeedPathName([category.name]);
    }

    const parent = category.parentId ? categoryById.get(category.parentId.toString()) : null;
    const path = parent ? `${resolvePath(parent, new Set([...visited, id]))}/${category.name}` : createItemCategorySeedPathName([category.name]);

    pathById.set(id, path);
    return path;
  }

  return new Set(categories.map((category) => resolvePath(category)));
}

export const CompanyBootstrapHandlers: CompanyBootstrapHandler[] = [
  {
    key: 'subscription-plan',
    label: 'Subscription plan validity audit',
    async inspect(companyId, tx) {
      const subscription = await getLatestUsableSubscription(companyId, tx);

      if (!subscription) {
        return missing('No usable company subscription found.', ['Assign the company to a valid subscription plan.']);
      }

      const counts = await getPlanRuntimeCounts(subscription.subscriptionPlanId, tx);
      if (counts.moduleCount === 0 || counts.sidebarTemplateCount === 0) {
        return missing(`Subscription plan ${subscription.plan.code} is missing runtime metadata.`, ['Repair the subscription plan/module system mapping.'], {
          subscriptionId: subscription.id,
          planId: subscription.subscriptionPlanId,
          planCode: subscription.plan.code,
          ...counts,
        });
      }

      return ok(`Plan ${subscription.plan.code} is runtime-ready.`, {
        subscriptionId: subscription.id,
        planId: subscription.subscriptionPlanId,
        planCode: subscription.plan.code,
        ...counts,
      });
    },
  },
  {
    key: 'head-office',
    label: 'Head office/unit bootstrap',
    async inspect(companyId, tx) {
      const headOffice = await getHeadOffice(companyId, tx);
      return headOffice
        ? ok('Active head office exists.', { unitId: headOffice.id })
        : missing('Active head office is missing.', ['Create HEAD-OFFICE company unit from company profile.']);
    },
    async backup(companyId, tx) {
      const units = await tx.companyUnit.findMany({
        where: { companyId },
        select: { id: true, code: true, name: true, type: true, isActive: true },
        orderBy: { id: 'asc' },
      });
      return { key: 'head-office', data: { units } };
    },
    async apply(companyId, tx) {
      const headOffice = await getHeadOffice(companyId, tx);
      if (headOffice) {
        return;
      }

      const company = await tx.company.findUniqueOrThrow({
        where: { id: companyId },
      });

      await tx.companyUnit.upsert({
        where: {
          companyId_code: {
            companyId,
            code: 'HEAD-OFFICE',
          },
        },
        update: { isActive: true },
        create: {
          companyId,
          type: CompanyUnitType.HEAD_OFFICE,
          code: 'HEAD-OFFICE',
          name: 'Head Office',
          tin: company.tin,
          address: company.address,
          contactNumber: company.contactNumber,
          email: company.email,
          isActive: true,
          inheritsCompanyProfile: true,
          canTransactSales: true,
          canHoldInventory: true,
        },
      });
    },
  },
  {
    key: 'admin-access',
    label: 'Admin membership and branch access audit',
    async inspect(companyId, tx) {
      const headOffice = await getHeadOffice(companyId, tx);
      const adminMemberships = await tx.membership.findMany({
        where: {
          companyId,
          role: MembershipRole.ADMIN,
          status: MembershipStatus.ACTIVE,
        },
        select: {
          userId: true,
          unitAccess: { select: { unitId: true } },
        },
      });
      const adminsWithoutUnitAccess = adminMemberships.filter((membership) => membership.unitAccess.length === 0);

      if (!headOffice) {
        return warning('Cannot verify admin branch access without head office.');
      }

      if (adminMemberships.length === 0) {
        return warning('No active admin memberships found.');
      }

      if (adminsWithoutUnitAccess.length > 0) {
        return warning('Some active admins have no unit access.', {
          adminUserIdsWithoutUnitAccess: adminsWithoutUnitAccess.map((membership) => membership.userId),
        });
      }

      return ok('Active admin memberships have unit access.', {
        adminCount: adminMemberships.length,
      });
    },
  },
  {
    key: 'default-roles',
    label: 'Master default roles (applicability ALL) on every company unit',
    async inspect(companyId, tx) {
      const roles = await tx.masterDefaultRole.findMany({ where: { isActive: true, applicability: 'ALL' }, select: { code: true } });
      const units = await tx.companyUnit.findMany({ where: { companyId }, select: { id: true } });
      // applyDefaultRoleToCompany keeps the role at company level (unitId null) when there are no units yet.
      const unitIds: Array<number | null> = units.length > 0 ? units.map((unit) => unit.id) : [null];
      const existing = await tx.companyRole.findMany({
        where: { companyId, code: { in: roles.map((role) => role.code) } },
        select: { unitId: true, code: true },
      });
      const present = new Set(existing.map((role) => `${role.unitId}:${role.code}`));
      const missingRoles = roles.flatMap((role) =>
        unitIds.filter((unitId) => !present.has(`${unitId}:${role.code}`)).map((unitId) => `${role.code}@${unitId ?? 'company'}`),
      );

      return missingRoles.length > 0
        ? missing(`${missingRoles.length} default role assignment(s) missing.`, ['Apply active master default roles to every company unit.'], { missingRoles })
        : ok(`All ${roles.length} active default roles exist on every unit.`, { roleCount: roles.length, unitCount: units.length });
    },
    async apply(companyId, tx) {
      const roles = await tx.masterDefaultRole.findMany({ where: { isActive: true, applicability: 'ALL' }, orderBy: { id: 'asc' } });
      for (const role of roles) {
        await applyDefaultRoleToCompany(tx, role, companyId);
      }
    },
  },
  {
    key: 'warehouses',
    label: 'Warehouse defaults bootstrap',
    async inspect(companyId, tx) {
      const headOffice = await getHeadOffice(companyId, tx);
      if (!headOffice) {
        return warning('Cannot verify warehouse defaults without an active head office.');
      }

      const existingWarehouses = await tx.warehouse.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: [
            {
              code: {
                in: WarehouseMaintenanceSeedRecords.map((warehouse) => warehouse.code),
              },
            },
            {
              name: {
                in: WarehouseMaintenanceSeedRecords.map((warehouse) => warehouse.name),
              },
            },
          ],
        },
        select: {
          code: true,
          name: true,
          branches: {
            where: { unitId: headOffice.id },
            select: { unitId: true },
          },
        },
      });
      const existingCodes = new Set(existingWarehouses.map((warehouse) => warehouse.code));
      const existingNames = new Set(existingWarehouses.map((warehouse) => warehouse.name));
      const missingWarehouses = WarehouseMaintenanceSeedRecords.filter((warehouse) => !existingCodes.has(warehouse.code) && !existingNames.has(warehouse.name));
      const hasHeadOfficeLink = existingWarehouses.some((warehouse) => warehouse.branches.length > 0);

      if (missingWarehouses.length === 0 && hasHeadOfficeLink) {
        return ok('Warehouse defaults exist.', {
          count: existingWarehouses.length,
        });
      }

      return missing(
        'Warehouse defaults are incomplete.',
        [missingWarehouses.length > 0 ? `Seed ${missingWarehouses.length} missing warehouse records.` : 'Link Main Warehouse to the active head office.'],
        {
          count: existingWarehouses.length,
          expectedCount: WarehouseMaintenanceSeedRecords.length,
          missingCodes: missingWarehouses.map((warehouse) => warehouse.code),
          hasHeadOfficeLink,
        },
      );
    },
    backup: (companyId, tx) => backupCounts('warehouses', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyWarehouseMaintenanceDefaults(tx, companyId);
    },
  },
  {
    key: 'coa',
    label: 'Chart of Accounts bootstrap',
    async inspect(companyId, tx) {
      const existingAccounts = await tx.chartAccount.findMany({
        where: {
          companyId,
          accountCode: {
            in: StandardDefaultChartAccounts.map((account) => account.accountCode),
          },
        },
        select: { accountCode: true },
      });
      const existingAccountCodes = new Set(existingAccounts.map((account) => account.accountCode));
      const missingAccountCodes = StandardDefaultChartAccounts.filter((account) => !existingAccountCodes.has(account.accountCode)).map(
        (account) => account.accountCode,
      );

      return missingAccountCodes.length === 0
        ? ok('Company COA defaults exist.', {
            chartAccountCount: existingAccounts.length,
          })
        : missing('Company COA defaults are incomplete.', [`Seed ${missingAccountCodes.length} missing standard COA rows.`], {
            chartAccountCount: existingAccounts.length,
            expectedCount: StandardDefaultChartAccounts.length,
            missingAccountCodes,
          });
    },
    backup: (companyId, tx) => backupCounts('coa', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyChartAccountDefaults(tx, companyId);
    },
  },
  {
    key: 'disbursement-types',
    label: 'Disbursement Types defaults bootstrap',
    async inspect(companyId, tx) {
      const existingDisbursementTypes = await tx.disbursementType.findMany({
        where: {
          companyId,
          name: {
            in: StandardDisbursementTypeTemplates.map((template) => template.name),
          },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingDisbursementTypes.map((account) => account.name));
      const missingDisbursementTypes = StandardDisbursementTypeTemplates.filter((template) => !existingNames.has(template.name));

      return missingDisbursementTypes.length === 0
        ? ok('Disbursement type records exist.', {
            count: existingDisbursementTypes.length,
          })
        : missing('Disbursement type records are incomplete.', [`Seed ${missingDisbursementTypes.length} missing disbursement type records.`], {
            count: existingDisbursementTypes.length,
            expectedCount: StandardDisbursementTypeTemplates.length,
            missingNames: missingDisbursementTypes.map((template) => template.name),
          });
    },
    backup: (companyId, tx) => backupCounts('disbursement-types', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyDisbursementTypes(tx, companyId);
    },
  },
  {
    key: 'collection-types',
    label: 'Collection Types defaults bootstrap',
    async inspect(companyId, tx) {
      const existingCollectionTypes = await tx.collectionType.findMany({
        where: {
          companyId,
          name: {
            in: StandardCollectionTypeTemplates.map((template) => template.name),
          },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingCollectionTypes.map((account) => account.name));
      const missingCollectionTypes = StandardCollectionTypeTemplates.filter((template) => !existingNames.has(template.name));

      return missingCollectionTypes.length === 0
        ? ok('Collection type records exist.', {
            count: existingCollectionTypes.length,
          })
        : missing('Collection type records are incomplete.', [`Seed ${missingCollectionTypes.length} missing collection type records.`], {
            count: existingCollectionTypes.length,
            expectedCount: StandardCollectionTypeTemplates.length,
            missingNames: missingCollectionTypes.map((template) => template.name),
          });
    },
    backup: (companyId, tx) => backupCounts('collection-types', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyCollectionTypes(tx, companyId);
    },
  },
  {
    key: 'services',
    label: 'Services defaults bootstrap',
    async inspect(companyId, tx) {
      const existingServices = await tx.serviceMaintenance.findMany({
        where: {
          companyId,
          serviceName: {
            in: ServicesSeedRecords.map((service) => service.serviceName),
          },
          deletedAt: null,
        },
        select: {
          serviceName: true,
          revenueCoa: {
            select: {
              accountCode: true,
            },
          },
        },
      });
      const existingServiceNames = new Set(existingServices.map((service) => service.serviceName));
      const missingServices = ServicesSeedRecords.filter((service) => !existingServiceNames.has(service.serviceName));
      const servicesWithWrongAccount = existingServices.filter((service) => {
        const seedRecord = ServicesSeedRecords.find((record) => record.serviceName === service.serviceName);

        // A seeded service without a revenue account is a wrong link too; it is repaired like one.
        return seedRecord && service.revenueCoa?.accountCode !== seedRecord.revenueAccountCode;
      });

      return missingServices.length === 0 && servicesWithWrongAccount.length === 0
        ? ok('Services defaults exist.', {
            count: existingServices.length,
          })
        : missing(
            'Services defaults are incomplete.',
            [
              missingServices.length > 0
                ? `Seed ${missingServices.length} missing service records.`
                : `Repair ${servicesWithWrongAccount.length} service revenue account links.`,
            ],
            {
              count: existingServices.length,
              expectedCount: ServicesSeedRecords.length,
              missingNames: missingServices.map((service) => service.serviceName),
              wrongAccountNames: servicesWithWrongAccount.map((service) => service.serviceName),
            },
          );
    },
    backup: (companyId, tx) => backupCounts('services', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyServicesDefaults(tx, companyId);
    },
  },
  {
    key: 'credit-debit-types',
    label: 'Credit & Debit Types defaults bootstrap',
    async inspect(companyId, tx) {
      const records = await tx.creditDebitType.findMany({ where: { companyId }, select: { memoKind: true, name: true } });
      const existingKeys = new Set(records.map(creditDebitTypeNameKey));
      const missingDefaults = CreditDebitTypesDefaults.filter((row) => !existingKeys.has(creditDebitTypeNameKey(row)));
      return missingDefaults.length === 0
        ? ok('Credit and debit memo defaults exist.', { count: records.length })
        : missing('Credit and debit memo defaults are incomplete.', [`Seed ${missingDefaults.length} missing memo types.`], {
            missingNames: missingDefaults.map((row) => row.name),
          });
    },
    async backup(companyId, tx) {
      return { key: 'credit-debit-types', data: { count: await tx.creditDebitType.count({ where: { companyId } }) } };
    },
    async apply(companyId, tx) {
      await seedCompanyCreditDebitTypesDefaults(tx, companyId);
    },
  },
  {
    key: 'terms',
    label: 'Terms bootstrap',
    async inspect(companyId, tx) {
      const existingTerms = await tx.term.findMany({
        where: {
          companyId,
          name: { in: PaymentTermsSeedRecords.map((term) => term.name) },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingTerms.map((term) => term.name));
      const missingTerms = PaymentTermsSeedRecords.filter((term) => !existingNames.has(term.name));

      return missingTerms.length === 0
        ? ok('Terms exist.', { count: existingTerms.length })
        : missing('Default terms are incomplete.', [`Seed ${missingTerms.length} missing default term records.`], {
            count: existingTerms.length,
            expectedCount: PaymentTermsSeedRecords.length,
            missingNames: missingTerms.map((term) => term.name),
          });
    },
    backup: (companyId, tx) => backupCounts('terms', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyPaymentTermsDefaults(tx, companyId);
    },
  },
  {
    key: 'item-variations',
    label: 'Item variation defaults bootstrap',
    async inspect(companyId, tx) {
      const existingAttributes = await tx.itemAttribute.findMany({
        where: {
          companyId,
          deletedAt: null,
          name: {
            in: ItemVariationSeedRecords.map((attribute) => attribute.name),
          },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingAttributes.map((attribute) => attribute.name));
      const missingAttributes = ItemVariationSeedRecords.filter((attribute) => !existingNames.has(attribute.name));

      return missingAttributes.length === 0
        ? ok('Item variation defaults exist.', { count: existingAttributes.length })
        : missing('Default item variations are incomplete.', [`Seed ${missingAttributes.length} missing default item variation records.`], {
            count: existingAttributes.length,
            expectedCount: ItemVariationSeedRecords.length,
            missingNames: missingAttributes.map((attribute) => attribute.name),
          });
    },
    backup: (companyId, tx) => backupCounts('item-variations', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyItemVariationDefaults(tx, companyId);
    },
  },
  {
    key: 'item-categories',
    label: 'Item category defaults bootstrap',
    async inspect(companyId, tx) {
      const seedRecords = flattenItemCategorySeedRecords();
      const seedPaths = flattenItemCategorySeedPaths();
      const existingCategories = await tx.itemCategory.findMany({
        where: {
          companyId,
          deletedAt: null,
        },
        select: { id: true, name: true, parentId: true },
      });
      const existingPathNames = createExistingItemCategoryPathNames(existingCategories);
      const missingCategories = seedPaths.filter((category) => !existingPathNames.has(category.pathName));

      return missingCategories.length === 0
        ? ok('Item category defaults exist.', { count: existingCategories.length })
        : missing(
            'Default item categories are incomplete.',
            [`Seed ${missingCategories.length} missing default item category records with item COA accounts.`],
            {
              count: existingCategories.length,
              rootCount: ItemCategorySeedRecords.length,
              expectedCount: seedRecords.length,
              missingNames: missingCategories.map((category) => category.name),
              missingPaths: missingCategories.map((category) => category.pathName),
            },
          );
    },
    backup: (companyId, tx) => backupCounts('item-categories', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyItemCategoryDefaults(tx, companyId);
    },
  },
  {
    key: 'unit-of-measurements',
    label: 'Unit of measurement defaults bootstrap',
    async inspect(companyId, tx) {
      const existingUnits = await tx.unitOfMeasurement.findMany({
        where: {
          companyId,
          symbol: {
            in: UnitOfMeasurementSeedRecords.map((unit) => unit.symbol),
          },
        },
        select: { symbol: true },
      });
      const existingSymbols = new Set(existingUnits.map((unit) => unit.symbol));
      const missingUnits = UnitOfMeasurementSeedRecords.filter((unit) => !existingSymbols.has(unit.symbol));

      return missingUnits.length === 0
        ? ok('Unit of measurement defaults exist.', {
            count: existingUnits.length,
          })
        : missing('Default units of measurement are incomplete.', [`Seed ${missingUnits.length} missing default unit of measurement records.`], {
            count: existingUnits.length,
            expectedCount: UnitOfMeasurementSeedRecords.length,
            missingSymbols: missingUnits.map((unit) => unit.symbol),
          });
    },
    backup: (companyId, tx) => backupCounts('unit-of-measurements', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyUnitOfMeasurementDefaults(tx, companyId);
    },
  },
  {
    key: 'payment-types',
    label: 'Payment types bootstrap',
    async inspect(companyId, tx) {
      const existingPaymentTypes = await tx.paymentType.findMany({
        where: {
          companyId,
          name: {
            in: PaymentMethodsSeedRecords.map((paymentType) => paymentType.name),
          },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingPaymentTypes.map((paymentType) => paymentType.name));
      const missingPaymentTypes = PaymentMethodsSeedRecords.filter((paymentType) => !existingNames.has(paymentType.name));

      return missingPaymentTypes.length === 0
        ? ok('Payment types exist.', { count: existingPaymentTypes.length })
        : missing('Default payment types are incomplete.', [`Seed ${missingPaymentTypes.length} missing default payment type records.`], {
            count: existingPaymentTypes.length,
            expectedCount: PaymentMethodsSeedRecords.length,
            missingNames: missingPaymentTypes.map((paymentType) => paymentType.name),
          });
    },
    backup: (companyId, tx) => backupCounts('payment-types', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyPaymentMethodsDefaults(tx, companyId);
    },
  },
  {
    key: 'discounts',
    label: 'Discount defaults bootstrap',
    async inspect(companyId, tx) {
      const existingDiscounts = await tx.discount.findMany({
        where: {
          companyId,
          name: {
            in: DiscountsSeedRecords.map((discount) => discount.name),
          },
        },
        select: { name: true },
      });
      const existingNames = new Set(existingDiscounts.map((discount) => discount.name));
      const missingDiscounts = DiscountsSeedRecords.filter((discount) => !existingNames.has(discount.name));

      return missingDiscounts.length === 0
        ? ok('Discount defaults exist.', { count: existingDiscounts.length })
        : missing('Default discounts are incomplete.', [`Seed ${missingDiscounts.length} missing default discount records using system COA groups.`], {
            count: existingDiscounts.length,
            expectedCount: DiscountsSeedRecords.length,
            missingNames: missingDiscounts.map((discount) => discount.name),
          });
    },
    backup: (companyId, tx) => backupCounts('discounts', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyDiscountsDefaults(tx, companyId);
    },
  },
  {
    key: 'responsibility-centers',
    label: 'Responsibility center defaults bootstrap',
    async inspect(companyId, tx) {
      const existingCenters = await tx.responsibilityCenter.findMany({
        where: {
          companyId,
          code: {
            in: ResponsibilityCenterSeedRecords.map((center) => center.code),
          },
        },
        select: { code: true },
      });
      const existingCodes = new Set(existingCenters.map((center) => center.code));
      const missingCenters = ResponsibilityCenterSeedRecords.filter((center) => !existingCodes.has(center.code));

      return missingCenters.length === 0
        ? ok('Responsibility center defaults exist.', {
            count: existingCenters.length,
          })
        : missing('Default responsibility centers are incomplete.', [`Seed ${missingCenters.length} missing responsibility center records.`], {
            count: existingCenters.length,
            expectedCount: ResponsibilityCenterSeedRecords.length,
            missingCodes: missingCenters.map((center) => center.code),
          });
    },
    backup: (companyId, tx) => backupCounts('responsibility-centers', companyId, tx),
    async apply(companyId, tx) {
      await seedCompanyResponsibilityCenterDefaults(tx, companyId);
    },
  },
  {
    key: 'transaction-number-sequences',
    label: 'Transaction number sequences audit',
    async inspect(companyId, tx) {
      const branchUnits = await tx.companyUnit.findMany({
        where: {
          companyId,
          isActive: true,
          type: {
            in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE],
          },
        },
        select: { id: true },
      });
      const branchUnitIds = branchUnits.map((u) => u.id);
      const sequenceCount = await tx.transactionNumberSequence.count({
        where: { branchUnitId: { in: branchUnitIds } },
      });
      const branchCount = branchUnits.length;

      if (sequenceCount === 0 && branchCount > 0) {
        return warning('No transaction number sequences found. No safe default helper exists yet.', { sequenceCount, branchCount });
      }

      return ok('Transaction number sequence audit completed.', {
        sequenceCount,
        branchCount,
      });
    },
  },
  {
    key: 'form-signatories',
    label: 'Form signatory defaults audit',
    async inspect(companyId, tx) {
      const setupCount = await tx.formSignatorySetup.count({
        where: { companyId },
      });

      return setupCount > 0
        ? ok('Form signatory setups exist.', { setupCount })
        : warning('No form signatory setups found. No safe default helper exists yet.', { setupCount });
    },
  },
  {
    key: 'sidebar-runtime',
    label: 'Runtime sidebar readiness audit',
    async inspect(companyId, tx) {
      const subscription = await getLatestUsableSubscription(companyId, tx);
      if (!subscription) {
        return missing('Cannot build sidebar without usable subscription.', ['Assign the company to a valid subscription plan.']);
      }

      const counts = await getPlanRuntimeCounts(subscription.subscriptionPlanId, tx);
      if (counts.moduleCount === 0 || counts.sidebarTemplateCount === 0) {
        return missing('Runtime sidebar metadata is incomplete.', ['Repair plan/module-system/sidebar template metadata.'], {
          planCode: subscription.plan.code,
          ...counts,
        });
      }

      return ok('Runtime sidebar can be derived from plan metadata.', {
        planCode: subscription.plan.code,
        ...counts,
      });
    },
  },
];

export function getCompanyBootstrapHandlers(params: { only?: string[]; skip?: string[] }): CompanyBootstrapHandler[] {
  const only = new Set(params.only ?? []);
  const skip = new Set(params.skip ?? []);

  return CompanyBootstrapHandlers.filter((handler) => {
    if (only.size > 0 && !only.has(handler.key)) {
      return false;
    }

    return !skip.has(handler.key);
  });
}

export function getCompanyBootstrapHandlerKeys() {
  return CompanyBootstrapHandlers.map((handler) => handler.key);
}
