import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { CollectionTypeLookupService } from './collection-type-lookup.service';

describe('CollectionTypeLookupService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;

  it('returns collection options with backend-owned revenue account details', async () => {
    const prisma = createPrismaMock();
    prisma.defaultAccount.findMany.mockResolvedValue([
      {
        id: 9n,
        type: DefaultAccountTemplateType.COLLECTION,
        name: 'Tuition',
        description: 'School fees',
        status: ChartAccountStatus.ACTIVE,
        expenseCoa: null,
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

    expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          type: DefaultAccountTemplateType.COLLECTION,
          status: ChartAccountStatus.ACTIVE,
          OR: expect.arrayContaining([{ name: { contains: 'tuition', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result.options).toEqual([
      {
        id: '9',
        type: DefaultAccountTemplateType.COLLECTION,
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

  it('includes sales services and disbursement accounts only for receipt lookups', async () => {
    const prisma = createPrismaMock();
    const account = {
      id: 101n,
      accountCode: '1010103004',
      accountTitle: 'Advances to Employees',
      accountType: ChartAccountType.ASSET,
      accountNature: AccountNature.DEBIT,
    };
    prisma.defaultAccount.findMany.mockResolvedValue([
      { id: 9n, type: DefaultAccountTemplateType.EXPENSE, name: 'Employee Advance', status: ChartAccountStatus.ACTIVE, expenseCoa: account, revenueCoa: null },
      { id: 10n, type: DefaultAccountTemplateType.COLLECTION, name: 'Collection', status: ChartAccountStatus.ACTIVE, expenseCoa: null, revenueCoa: account },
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
    expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          type: { in: [DefaultAccountTemplateType.EXPENSE, DefaultAccountTemplateType.COLLECTION] },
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
    expect(result.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'EXPENSE', defaultAccountName: 'Employee Advance', accountCode: '1010103004', accountTitle: 'Advances to Employees' }),
        expect.objectContaining({ type: 'COLLECTION', defaultAccountName: 'Collection' }),
        expect.objectContaining({
          id: 'service:9',
          type: 'SERVICE',
          defaultAccountName: 'Consulting',
          chartAccountId: '102',
          accountCode: '4100',
          accountTitle: 'Service Revenue',
        }),
      ]),
    );
  });

  it('keeps service queries out of ordinary collection selectors', async () => {
    const prisma = createPrismaMock();
    prisma.defaultAccount.findMany.mockResolvedValue([]);
    const service = new CollectionTypeLookupService(...booksPersistence(prisma));
    await service.findCollectionOptionsForCompanyUser(user, { includeReceiptTypes: false });
    expect(prisma.serviceMaintenance.findMany).not.toHaveBeenCalled();
    expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ type: DefaultAccountTemplateType.COLLECTION }) }),
    );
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
    defaultAccount: {
      findMany: jest.fn(),
    },
    chartAccount: {
      findMany: jest.fn(),
    },
  };
}
