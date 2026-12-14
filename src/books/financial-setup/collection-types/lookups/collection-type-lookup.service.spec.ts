import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { CollectionTypeLookupService } from './collection-type-lookup.service';

describe('CollectionTypeLookupService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;

  it('returns collection options with backend-owned revenue account details', async () => {
    const prisma = createPrismaMock();
    prisma.collectionType.findMany.mockResolvedValue([
      {
        id: 9n,
        name: 'Tuition',
        description: 'School fees',
        status: ChartAccountStatus.ACTIVE,
        revenueCoa: {
          id: 101n,
          accountCode: '4100-001',
          accountTitle: 'Tuition Revenue',
          accountType: ChartAccountType.REVENUE,
          accountNature: AccountNature.CREDIT,
        },
      },
    ]);

    const result = await new CollectionTypeLookupService(...booksPersistence(prisma)).findCollectionOptionsForCompanyUser(user, { search: ' tuition ' });

    expect(prisma.collectionType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: expect.arrayContaining([{ name: { contains: 'tuition', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result.options).toEqual([
      {
        id: '9',
        type: 'COLLECTION',
        defaultAccountName: 'Tuition',
        description: 'School fees',
        status: ChartAccountStatus.ACTIVE,
        chartAccountId: '101',
        accountCode: '4100-001',
        accountTitle: 'Tuition Revenue',
        accountType: ChartAccountType.REVENUE,
        accountNature: AccountNature.CREDIT,
      },
    ]);
  });

  it('includes sales services and disbursement types only for receipt lookups, with prefixed disbursement ids', async () => {
    const prisma = createPrismaMock();
    const account = {
      id: 101n,
      accountCode: '1010103004',
      accountTitle: 'Advances to Employees',
      accountType: ChartAccountType.ASSET,
      accountNature: AccountNature.DEBIT,
    };
    prisma.disbursementType.findMany.mockResolvedValue([
      { id: 9n, name: 'Employee Advance', description: null, status: ChartAccountStatus.ACTIVE, expenseCoa: account },
    ]);
    prisma.collectionType.findMany.mockResolvedValue([
      { id: 9n, name: 'Collection', description: null, status: ChartAccountStatus.ACTIVE, revenueCoa: account },
    ]);
    prisma.serviceMaintenance.findMany.mockResolvedValue([
      {
        id: 9n,
        serviceName: 'Consulting',
        description: 'Consulting fees',
        status: ChartAccountStatus.ACTIVE,
        revenueCoa: {
          ...account,
          id: 102n,
          accountCode: '4100',
          accountTitle: 'Service Revenue',
          accountType: ChartAccountType.REVENUE,
          accountNature: AccountNature.CREDIT,
        },
      },
    ]);
    const service = new CollectionTypeLookupService(...booksPersistence(prisma));
    const result = await service.findCollectionOptionsForCompanyUser(user, { includeReceiptTypes: true, search: ' fee ' });
    expect(prisma.disbursementType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: expect.arrayContaining([{ expenseCoa: { accountCode: { contains: 'fee', mode: 'insensitive' } } }]),
        }),
      }),
    );
    expect(prisma.serviceMaintenance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          serviceType: ServiceMaintenanceType.SALES,
          OR: expect.arrayContaining([{ serviceName: { contains: 'fee', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result.options.map((option) => [option.id, option.type, option.defaultAccountName])).toEqual([
      ['disbursement:9', 'EXPENSE', 'Employee Advance'],
      ['9', 'COLLECTION', 'Collection'],
      ['service:9', 'SERVICE', 'Consulting'],
    ]);
    expect(new Set(result.options.map((option) => option.id)).size).toBe(result.options.length);
  });

  it('keeps service and disbursement queries out of ordinary collection selectors', async () => {
    const prisma = createPrismaMock();
    prisma.collectionType.findMany.mockResolvedValue([]);
    const service = new CollectionTypeLookupService(...booksPersistence(prisma));
    await service.findCollectionOptionsForCompanyUser(user, { includeReceiptTypes: false });
    expect(prisma.serviceMaintenance.findMany).not.toHaveBeenCalled();
    expect(prisma.disbursementType.findMany).not.toHaveBeenCalled();
    expect(prisma.collectionType.findMany).toHaveBeenCalled();
  });

  it('returns selectable revenue account options', async () => {
    const prisma = createPrismaMock();
    prisma.chartAccount.findMany.mockResolvedValue([
      {
        id: 101n,
        accountCode: '4100-001',
        accountTitle: 'Tuition Revenue',
        accountType: ChartAccountType.REVENUE,
        accountNature: AccountNature.CREDIT,
        statementSection: null,
        description: null,
        status: ChartAccountStatus.ACTIVE,
      },
    ]);

    const result = await new CollectionTypeLookupService(...booksPersistence(prisma)).findAccountOptionsForCompanyUser(user, {
      moduleCode: 'CTM',
      label: 'collection types',
    });

    expect(result.accounts).toEqual([
      {
        id: '101',
        accountNumber: '4100-001',
        accountName: 'Tuition Revenue',
        accountType: ChartAccountType.REVENUE,
        statementGroup: 'Income Statement',
        statementSection: 'Revenues',
        normalBalance: 'Credit',
        accountCategory: 'Detail',
        description: 'Tuition Revenue',
        status: 'Active',
      },
    ]);
  });
});

function createPrismaMock() {
  return {
    serviceMaintenance: { findMany: jest.fn() },
    disbursementType: { findMany: jest.fn() },
    collectionType: { findMany: jest.fn() },
    chartAccount: {
      findMany: jest.fn(),
    },
  };
}
