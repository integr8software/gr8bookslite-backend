import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType } from '#gr8neo/prisma/books';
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
    defaultAccount: {
      findMany: jest.fn(),
    },
    chartAccount: {
      findMany: jest.fn(),
    },
  };
}
