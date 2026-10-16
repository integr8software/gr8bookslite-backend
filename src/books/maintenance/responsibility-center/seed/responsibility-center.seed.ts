import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { Prisma, ResponsibilityCenterCategory, ResponsibilityCenterFinancialType, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';

import {
  getClassificationDefaultByFinancialType,
  ResponsibilityCenterClassificationDefaults,
  ResponsibilityCenterTypeNameByCategory,
  ResponsibilityCenterTypePrefixByCategory,
} from '../utils/responsibility-center-defaults.util';

type ResponsibilityCenterWriteClient = BooksSeedTransaction;

export const ResponsibilityCenterSeedRecords = [
  {
    code: 'CORP',
    name: 'Corporate Office',
    category: ResponsibilityCenterCategory.CORPORATE,
    financialType: ResponsibilityCenterFinancialType.INVESTMENT_CENTER,
    manager: 'Company Administrator',
    parentCode: null,
    description: 'Top-level company accountability and statutory reporting.',
  },
  {
    code: 'FIN',
    name: 'Finance and Administration',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'Finance Manager',
    parentCode: 'CORP',
    description: 'Accounting, treasury, payroll, and administrative overhead.',
  },
  {
    code: 'OPS',
    name: 'Operations',
    category: ResponsibilityCenterCategory.DIVISION,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'Operations Manager',
    parentCode: 'CORP',
    description: 'Core operating teams and service delivery cost rollups.',
  },
  {
    code: 'SALES',
    name: 'Sales and Customer Growth',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.PROFIT_CENTER,
    manager: 'Sales Manager',
    parentCode: 'CORP',
    description: 'Revenue, gross margin, discounts, and sales campaign ownership.',
  },
  {
    code: 'MAIN-BR',
    name: 'Main Branch',
    category: ResponsibilityCenterCategory.BRANCH,
    financialType: ResponsibilityCenterFinancialType.PROFIT_CENTER,
    manager: 'Branch Manager',
    parentCode: 'CORP',
    description: 'Primary branch for sales, cash collection, and local expenses.',
  },
  {
    code: 'MAIN-WHSE',
    name: 'Main Warehouse',
    category: ResponsibilityCenterCategory.WAREHOUSE,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'Warehouse Supervisor',
    parentCode: 'OPS',
    description: 'Receiving, storage, inventory handling, and warehouse expenses.',
  },
  {
    code: 'PROC',
    name: 'Procurement',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'Procurement Lead',
    parentCode: 'OPS',
    description: 'Supplier sourcing, purchase processing, and landed cost support.',
  },
  {
    code: 'ONLINE',
    name: 'Online Sales',
    category: ResponsibilityCenterCategory.BUSINESS_UNIT,
    financialType: ResponsibilityCenterFinancialType.PROFIT_CENTER,
    manager: 'Ecommerce Lead',
    parentCode: 'SALES',
    description: 'Marketplace, web store, and digital sales contribution.',
  },
  {
    code: 'FIELD-SALES',
    name: 'Field Sales',
    category: ResponsibilityCenterCategory.SALES_TERRITORY,
    financialType: ResponsibilityCenterFinancialType.REVENUE_CENTER,
    manager: 'Field Sales Lead',
    parentCode: 'SALES',
    description: 'Territory sales, route coverage, and customer acquisition.',
  },
  {
    code: 'IMPL-PROJ',
    name: 'Implementation Projects',
    category: ResponsibilityCenterCategory.PROJECT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'Project Coordinator',
    parentCode: 'OPS',
    description: 'Customer onboarding, branch setup, and one-time project costs.',
  },
  {
    code: 'HR',
    name: 'Human Resources',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'HR Officer',
    parentCode: 'FIN',
    description: 'Recruitment, employee services, training, and HR overhead.',
  },
  {
    code: 'IT',
    name: 'Information Technology',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: 'IT Administrator',
    parentCode: 'FIN',
    description: 'Systems, subscriptions, equipment, and support costs.',
  },
] as const;

export async function seedCompanyResponsibilityCenterDefaults(tx: ResponsibilityCenterWriteClient, companyId: number) {
  const typeIdByRecordKey = await seedResponsibilityCenterTypes(tx);
  const responsibilityCenterFindManyArgs1 = {
    where: {
      companyId,
      deletedAt: null,
      code: {
        in: ResponsibilityCenterSeedRecords.map((record) => record.code),
      },
    },
    select: { id: true, code: true },
  } satisfies Prisma.ResponsibilityCenterFindManyArgs;
  const findManyResponsibilityCenter1 = tx.responsibilityCenter.findMany<typeof responsibilityCenterFindManyArgs1>;
  const existingCenters = await findManyResponsibilityCenter1(responsibilityCenterFindManyArgs1);
  const centerIdByCode = new Map<string, bigint>(existingCenters.map((center) => [center.code, center.id]));

  if (centerIdByCode.size === ResponsibilityCenterSeedRecords.length) {
    return 0;
  }

  let createdCount = 0;

  for (const record of ResponsibilityCenterSeedRecords) {
    if (centerIdByCode.has(record.code)) {
      continue;
    }

    const parentId: bigint | null = record.parentCode ? (centerIdByCode.get(record.parentCode) ?? null) : null;
    const typeId = typeIdByRecordKey.get(createTypeRecordKey(record));

    if (!typeId) {
      continue;
    }

    const responsibilityCenterCreateArgs2 = {
      data: {
        companyId,
        typeId,
        code: record.code,
        name: record.name,
        category: record.category,
        financialType: record.financialType,
        manager: record.manager,
        parentId,
        status: ResponsibilityCenterStatus.ACTIVE,
        description: record.description,
        createdByUserId: null,
      },
      select: { id: true },
    } satisfies Prisma.ResponsibilityCenterCreateArgs;
    const createResponsibilityCenter2 = tx.responsibilityCenter.create<typeof responsibilityCenterCreateArgs2>;
    const center = await createResponsibilityCenter2(responsibilityCenterCreateArgs2);

    centerIdByCode.set(record.code, center.id);
    createdCount += 1;
  }

  return createdCount;
}

async function seedResponsibilityCenterTypes(tx: ResponsibilityCenterWriteClient) {
  const classificationIdByFinancialType = new Map<ResponsibilityCenterFinancialType, bigint>();

  for (const classification of ResponsibilityCenterClassificationDefaults) {
    const responsibilityCenterClassificationUpsertArgs3 = {
      where: { code: classification.code },
      update: {
        name: classification.name,
        trackingBehavior: classification.trackingBehavior,
        isSystem: true,
        status: ResponsibilityCenterStatus.ACTIVE,
      },
      create: {
        code: classification.code,
        name: classification.name,
        trackingBehavior: classification.trackingBehavior,
        isSystem: true,
        status: ResponsibilityCenterStatus.ACTIVE,
      },
      select: { id: true },
    } satisfies Prisma.ResponsibilityCenterClassificationUpsertArgs;
    const upsertResponsibilityCenterClassification3 = tx.responsibilityCenterClassification.upsert<typeof responsibilityCenterClassificationUpsertArgs3>;
    const savedClassification = await upsertResponsibilityCenterClassification3(responsibilityCenterClassificationUpsertArgs3);

    classificationIdByFinancialType.set(classification.financialType, savedClassification.id);
  }

  const typeIdByRecordKey = new Map<string, bigint>();
  const seedTypeKeys = new Set(ResponsibilityCenterSeedRecords.map((record) => createTypeRecordKey(record)));

  for (const record of ResponsibilityCenterSeedRecords) {
    const key = createTypeRecordKey(record);
    if (!seedTypeKeys.has(key)) continue;
    seedTypeKeys.delete(key);

    const classificationDefault = getClassificationDefaultByFinancialType(record.financialType);
    const classificationId = classificationIdByFinancialType.get(record.financialType);

    if (!classificationDefault || !classificationId) {
      continue;
    }

    const typeName = ResponsibilityCenterTypeNameByCategory[record.category];
    const codePrefix = ResponsibilityCenterTypePrefixByCategory[record.category];
    const responsibilityCenterTypeUpsertArgs4 = {
      where: {
        classificationId_name: {
          classificationId,
          name: typeName,
        },
      },
      update: {
        codePrefix,
        description: `${typeName} responsibility center type.`,
        status: ResponsibilityCenterStatus.ACTIVE,
      },
      create: {
        classificationId,
        name: typeName,
        codePrefix,
        description: `${typeName} responsibility center type.`,
        sortOrder: 100,
        isRequired: false,
        status: ResponsibilityCenterStatus.ACTIVE,
      },
      select: { id: true },
    } satisfies Prisma.ResponsibilityCenterTypeUpsertArgs;
    const upsertResponsibilityCenterType4 = tx.responsibilityCenterType.upsert<typeof responsibilityCenterTypeUpsertArgs4>;
    const type = await upsertResponsibilityCenterType4(responsibilityCenterTypeUpsertArgs4);

    typeIdByRecordKey.set(key, type.id);
  }

  return typeIdByRecordKey;
}

function createTypeRecordKey(record: { category: ResponsibilityCenterCategory; financialType: ResponsibilityCenterFinancialType }) {
  return `${record.financialType}:${record.category}`;
}
