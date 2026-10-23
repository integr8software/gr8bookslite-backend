import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BillingCycle,
  BillingMode,
  BillingProvider,
  CompanyStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  SubscriptionStatus,
  SystemRole,
  TaxpayerType,
  UserStatus,
} from '#gr8neo/prisma/core';
import {
  PartyClassification,
  PartyStatus,
  PartyType,
  Prisma as BooksPrisma,
  WarehouseAccessLevel,
  WarehouseAccessPermission,
  WarehouseAccessStatus,
} from '#gr8neo/prisma/books';
import * as bcrypt from 'bcrypt';
import { seedCompanyBankAccountDefaults } from '../../src/books/maintenance/bank-masterfile/seed/bank-masterfile.seed';
import { seedCompanyChartAccountDefaults } from '../../src/books/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../../src/books/maintenance/collection-type/seed/collection-types.seed';
import { seedCompanyDisbursementTypes } from '../../src/books/maintenance/disbursement-type/seed/disbursement-types.seed';
import { seedCompanyDiscountMaintenanceDefaults } from '../../src/books/maintenance/discount-maintenance/seed/discount-maintenance.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/books/maintenance/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../../src/books/maintenance/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentTypeMaintenanceDefaults } from '../../src/books/maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../../src/books/maintenance/responsibility-center/seed/responsibility-center.seed';
import { seedCompanyServicesMaintenanceDefaults } from '../../src/books/maintenance/services-maintenance/seed/services-maintenance.seed';
import { seedCompanyCreditDebitMaintenanceDefaults } from '../../src/books/maintenance/credit-debit-maintenance/seed/credit-debit-maintenance.seed';
import { seedCompanyTermsMaintenanceDefaults } from '../../src/books/maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../../src/books/maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/books/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import { assertLocalDatabase } from './assertLocalDatabase';
import { runSeedTask } from './runSeedTask';
import { seedModules } from '../core/seeds/seedModules';
import { seedModuleSystems } from '../core/seeds/seedModuleSystems';
import { seedSubscriptionPlans } from '../core/seeds/seedSubscriptionPlans';
import { corePrisma, booksPrisma } from '../seeds/prismaClient';

const DEFAULT_ADMIN_EMAIL = 'admin@gr8books.local';
const DEFAULT_ADMIN_PASSWORD = 'Admin123!';
const DEFAULT_ADMIN_NAME = 'Accounting Inventory Admin';
const DEFAULT_COMPANY_NAME = 'Accounting Inventory Demo Company';
const DEFAULT_PLAN_CODE = 'ACCOUNT_AND_INVENTORY_TRIAL';
const DEFAULT_BILLING_CYCLE = BillingCycle.MONTHLY;

type SeedResult = {
  userId: number;
  email: string;
  password: string;
  companyId: number;
  companyName: string;
  companySlug: string;
  subscriptionId: number;
  planCode: string;
  billingCycle: BillingCycle;
  outputPath: string;
};

function getEnvValue(key: string, fallback: string) {
  return process.env[key]?.trim() || fallback;
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function slugify(value: string) {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug || 'accounting-inventory-company';
}

function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

async function seedCompanyDefaults(tx: BooksPrisma.TransactionClient, companyId: number, coreHeadOfficeId?: number | null) {
  await seedCompanyTermsMaintenanceDefaults(tx, companyId);
  await seedCompanyItemVariationDefaults(tx, companyId);
  await seedCompanyUnitOfMeasurementDefaults(tx, companyId);
  await seedCompanyPaymentTypeMaintenanceDefaults(tx, companyId);
  await seedCompanyChartAccountDefaults(tx, companyId);
  await seedCompanyServicesMaintenanceDefaults(tx, companyId);
  await seedCompanyCreditDebitMaintenanceDefaults(tx, companyId);
  await seedCompanyDisbursementTypes(tx, companyId);
  await seedCompanyCollectionTypes(tx, companyId);
  await seedCompanyItemCategoryDefaults(tx, companyId);
  await seedCompanyDiscountMaintenanceDefaults(tx, companyId);
  await seedCompanyResponsibilityCenterDefaults(tx, companyId);
  await seedCompanyBankAccountDefaults(tx, companyId);
  await seedCompanyWarehouseMaintenanceDefaults(tx, companyId, coreHeadOfficeId);
}

async function seedCompanyParties(tx: BooksPrisma.TransactionClient, companyId: number) {
  const parties = [
    {
      code: 'EMP-0001',
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.EMPLOYEE],
      firstName: 'Juan',
      middleName: 'Santos',
      lastName: 'Dela Cruz',
      honorific: 'Mr.',
      gender: 'Male',
      civilStatus: 'Married',
      nationality: 'Filipino',
      cashAdvanceLimit: new BooksPrisma.Decimal('25000.00'),
      tin: '123-456-789-000',
      contactNo: '09171234567',
      email: 'juan.delacruz@example.com',
    },
    {
      code: 'EMP-0002',
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.EMPLOYEE],
      firstName: 'Maria',
      middleName: 'Reyes',
      lastName: 'Santos',
      honorific: 'Ms.',
      gender: 'Female',
      civilStatus: 'Single',
      nationality: 'Filipino',
      cashAdvanceLimit: new BooksPrisma.Decimal('15000.00'),
      tin: '234-567-890-000',
      contactNo: '09181234567',
      email: 'maria.santos@example.com',
    },
    {
      code: 'EMP-0003',
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.EMPLOYEE],
      firstName: 'Carlo',
      middleName: 'Miguel',
      lastName: 'Garcia',
      honorific: 'Mr.',
      gender: 'Male',
      civilStatus: 'Single',
      nationality: 'Filipino',
      cashAdvanceLimit: null,
      tin: '345-678-901-000',
      contactNo: '09191234567',
      email: 'carlo.garcia@example.com',
    },
    {
      code: 'VEN-0001',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Northstar Office Supplies Inc.',
      tin: '456-789-012-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0002',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0001',
      contactPerson: 'Andrea Lim',
      contactNo: '09170010001',
      email: 'sales@northstar.example.com',
    },
    {
      code: 'VEN-0002',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Harborline Trading Corporation',
      tin: '567-890-123-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0018',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0007',
      contactPerson: 'Roberto Cruz',
      contactNo: '09170010002',
      email: 'accounts@harborline.example.com',
    },
    {
      code: 'VEN-0003',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Summit Industrial Equipment',
      tin: '678-901-234-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0021',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0022',
      contactPerson: 'Paolo Mendoza',
      contactNo: '09170010003',
      email: 'billing@summitindustrial.example.com',
    },
    {
      code: 'VEN-0004',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Brightpath IT Solutions',
      tin: '789-012-345-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0002',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0019',
      contactPerson: 'Leah Tan',
      contactNo: '09170010004',
      email: 'finance@brightpath.example.com',
    },
    {
      code: 'VEN-0005',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Greenfield Food Services',
      tin: '890-123-456-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0029',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0031',
      contactPerson: 'Nina Flores',
      contactNo: '09170010005',
      email: 'hello@greenfield.example.com',
    },
    {
      code: 'VEN-0006',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Metroline Logistics',
      tin: '901-234-567-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0002',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0001',
      contactPerson: 'Edwin Ramos',
      contactNo: '09170010006',
      email: 'accounts@metroline.example.com',
    },
    {
      code: 'VEN-0007',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Cedar & Stone Construction',
      tin: '012-345-678-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0004',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0007',
      contactPerson: 'Victor Aquino',
      contactNo: '09170010007',
      email: 'billing@cedarstone.example.com',
    },
    {
      code: 'VEN-0008',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.VENDOR],
      partyName: 'Islandwide Utilities Cooperative',
      tin: '123-890-456-000',
      defaultPurchaseInputVatTaxSourceKey: 'PH-TAX-0029',
      defaultPurchaseEwtTaxSourceKey: 'PH-TAX-0019',
      contactPerson: 'Grace Villanueva',
      contactNo: '09170010008',
      email: 'finance@islandwide.example.com',
    },
    {
      code: 'CUS-0001',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.CUSTOMER],
      partyName: 'Apex Retail Group',
      tin: '234-890-567-000',
      defaultSalesOutputVatTaxSourceKey: 'PH-TAX-0012',
      defaultSalesCwtTaxSourceKey: 'PH-TAX-0022',
      contactPerson: 'Mia Navarro',
      contactNo: '09170020001',
      email: 'purchasing@apexretail.example.com',
    },
    {
      code: 'CUS-0002',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.CUSTOMER],
      partyName: 'Lakeside Hospitality Group',
      tin: '345-890-678-000',
      defaultSalesOutputVatTaxSourceKey: 'PH-TAX-0012',
      defaultSalesCwtTaxSourceKey: 'PH-TAX-0028',
      contactPerson: 'Oscar Bautista',
      contactNo: '09170020002',
      email: 'finance@lakeside.example.com',
    },
    {
      code: 'CUS-0003',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.CUSTOMER],
      partyName: 'Public Works District Office',
      tin: '456-890-789-000',
      defaultSalesOutputVatTaxSourceKey: 'PH-TAX-0013',
      defaultSalesWvatTaxSourceKey: 'PH-TAX-0024',
      contactPerson: 'Ramon Castillo',
      contactNo: '09170020003',
      email: 'procurement@publicworks.example.com',
    },
    {
      code: 'CUS-0004',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.CUSTOMER],
      partyName: 'Sunrise Community Pharmacy',
      tin: '567-890-890-000',
      defaultSalesOutputVatTaxSourceKey: 'PH-TAX-0012',
      contactPerson: 'Elaine Mercado',
      contactNo: '09170020004',
      email: 'admin@sunrisepharmacy.example.com',
    },
    {
      code: 'MEM-0001',
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.MEMBER],
      firstName: 'Teresa',
      middleName: 'Lopez',
      lastName: 'Valdez',
      honorific: 'Ms.',
      gender: 'Female',
      civilStatus: 'Married',
      nationality: 'Filipino',
      memberRegistrationDate: new Date('2025-01-15T00:00:00.000Z'),
      tin: '678-890-901-000',
      contactNo: '09170030001',
      email: 'teresa.valdez@example.com',
    },
    {
      code: 'MEM-0002',
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.MEMBER],
      firstName: 'Benjamin',
      middleName: 'Tan',
      lastName: 'Ong',
      honorific: 'Mr.',
      gender: 'Male',
      civilStatus: 'Single',
      nationality: 'Filipino',
      memberRegistrationDate: new Date('2025-02-20T00:00:00.000Z'),
      tin: '789-890-012-000',
      contactNo: '09170030002',
      email: 'benjamin.ong@example.com',
    },
  ];

  for (const party of parties) {
    const { code, ...data } = party;
    await tx.party.upsert({
      where: {
        companyId_partyCodeNo: {
          companyId,
          partyCodeNo: code,
        },
      },
      update: {
        ...data,
        status: PartyStatus.ACTIVE,
      },
      create: {
        companyId,
        partyCodeNo: code,
        status: PartyStatus.ACTIVE,
        ...data,
      },
    });
  }
}

async function seedAccountingInventoryAdmin(): Promise<SeedResult> {
  const email = normalizeEmail(getEnvValue('ACCOUNTING_INVENTORY_ADMIN_EMAIL', DEFAULT_ADMIN_EMAIL));
  const password = getEnvValue('ACCOUNTING_INVENTORY_ADMIN_PASSWORD', DEFAULT_ADMIN_PASSWORD);
  const name = getEnvValue('ACCOUNTING_INVENTORY_ADMIN_NAME', DEFAULT_ADMIN_NAME);
  const companyName = getEnvValue('ACCOUNTING_INVENTORY_COMPANY_NAME', DEFAULT_COMPANY_NAME);
  const planCode = getEnvValue('ACCOUNTING_INVENTORY_PLAN_CODE', DEFAULT_PLAN_CODE).toUpperCase();
  const billingCycle = getEnvValue('ACCOUNTING_INVENTORY_BILLING_CYCLE', DEFAULT_BILLING_CYCLE).toUpperCase() as BillingCycle;
  const now = new Date();

  if (!Object.values(BillingCycle).includes(billingCycle)) {
    throw new Error(`ACCOUNTING_INVENTORY_BILLING_CYCLE must be one of: ${Object.values(BillingCycle).join(', ')}.`);
  }

  await seedModules();
  await seedModuleSystems();
  await seedSubscriptionPlans();

  const coreResult = await corePrisma.$transaction(
    async (coreTx) => {
      const plan = await coreTx.subscriptionPlan.findUnique({
        where: { code: planCode },
        include: {
          prices: {
            where: { isActive: true },
          },
          systems: {
            where: { isEnabled: true },
            include: {
              system: true,
            },
          },
        },
      });

      if (!plan || !plan.isActive) {
        throw new Error(`Active subscription plan ${planCode} was not found.`);
      }

      const hasAccountingInventorySystem = plan.systems.some(
        (planSystem) => planSystem.system.code === 'ACCOUNTING_AND_INVENTORY' && planSystem.system.isActive,
      );

      if (!hasAccountingInventorySystem) {
        throw new Error(`Subscription plan ${planCode} is not linked to ACCOUNTING_AND_INVENTORY.`);
      }

      const planPrice = plan.prices.find((price) => price.billingCycle === billingCycle);

      if (!planPrice) {
        throw new Error(`Subscription plan ${planCode} has no active ${billingCycle} price.`);
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = await coreTx.user.upsert({
        where: { email },
        update: {
          name,
          passwordHash,
          systemRole: SystemRole.STANDARD,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
        create: {
          email,
          name,
          passwordHash,
          systemRole: SystemRole.STANDARD,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      });

      const company = await coreTx.company.upsert({
        where: { slug: slugify(companyName) },
        update: {
          name: companyName,
          legalName: companyName,
          taxpayerType: TaxpayerType.NON_INDIVIDUAL,
          email,
          contactNumber: '09170000000',
          address: 'Local seed address',
          tin: '000-000-000-000',
          countryCode: 'PH',
          baseCurrencyCode: 'PHP',
          reportStartDate: new Date(`${now.getUTCFullYear()}-01-01T00:00:00.000Z`),
          reportEndDate: new Date(`${now.getUTCFullYear()}-12-31T00:00:00.000Z`),
          createdByUserId: user.id,
          isActive: true,
          status: CompanyStatus.ACTIVE,
        },
        create: {
          name: companyName,
          slug: slugify(companyName),
          legalName: companyName,
          taxpayerType: TaxpayerType.NON_INDIVIDUAL,
          email,
          contactNumber: '09170000000',
          address: 'Local seed address',
          tin: '000-000-000-000',
          countryCode: 'PH',
          baseCurrencyCode: 'PHP',
          reportStartDate: new Date(`${now.getUTCFullYear()}-01-01T00:00:00.000Z`),
          reportEndDate: new Date(`${now.getUTCFullYear()}-12-31T00:00:00.000Z`),
          createdByUserId: user.id,
          isActive: true,
          status: CompanyStatus.ACTIVE,
        },
      });

      const headOffice = await coreTx.companyUnit.upsert({
        where: {
          companyId_code: {
            companyId: company.id,
            code: 'HEAD-OFFICE',
          },
        },
        update: {
          name: 'Head Office',
          type: CompanyUnitType.HEAD_OFFICE,
          tin: company.tin,
          address: company.address,
          contactNumber: company.contactNumber,
          email: company.email,
          isActive: true,
          inheritsCompanyProfile: true,
          canTransactSales: true,
          canHoldInventory: true,
        },
        create: {
          companyId: company.id,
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

      await coreTx.membership.upsert({
        where: {
          userId_companyId: {
            userId: user.id,
            companyId: company.id,
          },
        },
        update: {
          role: MembershipRole.ADMIN,
          status: MembershipStatus.ACTIVE,
          joinedAt: now,
        },
        create: {
          userId: user.id,
          companyId: company.id,
          role: MembershipRole.ADMIN,
          status: MembershipStatus.ACTIVE,
          joinedAt: now,
        },
      });

      await coreTx.membershipUnitAccess.upsert({
        where: {
          userId_companyId_unitId: {
            userId: user.id,
            companyId: company.id,
            unitId: headOffice.id,
          },
        },
        update: {},
        create: {
          userId: user.id,
          companyId: company.id,
          unitId: headOffice.id,
        },
      });

      const existingSubscription = await coreTx.companySubscription.findFirst({
        where: {
          companyId: company.id,
          subscriptionPlanId: plan.id,
          billingCycle,
          status: SubscriptionStatus.TRIALING,
        },
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      });

      const subscription = existingSubscription
        ? await coreTx.companySubscription.update({
            where: { id: existingSubscription.id },
            data: {
              subscriptionPlanPriceId: planPrice.id,
              billingMode: BillingMode.MANUAL,
              autoRenew: false,
              billingProvider: BillingProvider.PAYMONGO,
              trialEndsAt: addDays(now, plan.trialDays),
              startsAt: now,
            },
          })
        : await coreTx.companySubscription.create({
            data: {
              companyId: company.id,
              subscriptionPlanId: plan.id,
              subscriptionPlanPriceId: planPrice.id,
              billingCycle,
              billingMode: BillingMode.MANUAL,
              autoRenew: false,
              billingProvider: BillingProvider.PAYMONGO,
              status: SubscriptionStatus.TRIALING,
              startsAt: now,
              trialEndsAt: addDays(now, plan.trialDays),
            },
          });

      return {
        user,
        company,
        headOffice,
        subscription,
      };
    },
    {
      timeout: 120_000,
    },
  );

  await booksPrisma.$transaction(
    async (booksTx) => {
      await seedCompanyDefaults(booksTx, coreResult.company.id, coreResult.headOffice.id);
      await seedCompanyParties(booksTx, coreResult.company.id);

      const warehouses = await booksTx.warehouse.findMany({
        where: {
          companyId: coreResult.company.id,
          deletedAt: null,
        },
        select: { id: true },
      });

      for (const warehouse of warehouses) {
        await booksTx.warehouseAccess.upsert({
          where: {
            companyId_warehouseId_userId: {
              companyId: coreResult.company.id,
              warehouseId: warehouse.id,
              userId: coreResult.user.id,
            },
          },
          update: {
            accessLevel: WarehouseAccessLevel.MANAGER,
            permissions: Object.values(WarehouseAccessPermission),
            status: WarehouseAccessStatus.ACTIVE,
            updatedByUserId: coreResult.user.id,
            updatedAt: now,
          },
          create: {
            companyId: coreResult.company.id,
            warehouseId: warehouse.id,
            userId: coreResult.user.id,
            accessLevel: WarehouseAccessLevel.MANAGER,
            permissions: Object.values(WarehouseAccessPermission),
            status: WarehouseAccessStatus.ACTIVE,
            createdByUserId: coreResult.user.id,
          },
        });
      }
    },
    {
      timeout: 120_000,
    },
  );

  const outputPath = path.resolve('tmp/seeds/accounting-inventory-admin-seed.json');
  await mkdir(path.dirname(outputPath), { recursive: true });

  const seedResult: SeedResult = {
    userId: coreResult.user.id,
    email,
    password,
    companyId: coreResult.company.id,
    companyName: coreResult.company.name,
    companySlug: coreResult.company.slug,
    subscriptionId: coreResult.subscription.id,
    planCode,
    billingCycle,
    outputPath,
  };

  await writeFile(
    outputPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        admin: {
          id: seedResult.userId,
          email: seedResult.email,
          password: seedResult.password,
          name,
        },
        company: {
          id: seedResult.companyId,
          name: seedResult.companyName,
          slug: seedResult.companySlug,
        },
        subscription: {
          id: seedResult.subscriptionId,
          planCode: seedResult.planCode,
          billingCycle: seedResult.billingCycle,
        },
      },
      null,
      2,
    ),
  );

  return seedResult;
}

void runSeedTask('Accounting and Inventory admin seed', async () => {
  assertLocalDatabase();
  const result = await seedAccountingInventoryAdmin();

  console.log(`Seeded ${result.email} as admin for ${result.companyName} using ${result.planCode}.`);
  console.log(`Seed output written to ${result.outputPath}`);
});
