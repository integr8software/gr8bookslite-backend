import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { SystemAccountGroupTags } from '../../chart-of-accounts/utils/system-account-groups.util';
import { DisbursementTypeLookupService } from './disbursement-type-lookup.service';

describe('DisbursementTypeLookupService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;

  it('returns expense options with backend-owned chart account details', async () => {
    const prisma = createPrismaMock();
    prisma.defaultAccount.findMany.mockResolvedValue([
      {
        id: 9n,
        type: DefaultAccountTemplateType.EXPENSE,
        name: 'Office Supplies',
        description: 'Default office expense',
        status: ChartAccountStatus.ACTIVE,
        expenseCoa: {
          id: 101n,
          accountCode: '5100-001',
          accountTitle: 'Office Supplies Expense',
          accountType: ChartAccountType.EXPENSE,
          accountNature: AccountNature.DEBIT,
        },
        revenueCoa: null,
      },
    ]);

    const result = await new DisbursementTypeLookupService(...booksPersistence(prisma)).findExpenseOptionsForCompanyUser(user, { search: ' office ' });

    expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          type: DefaultAccountTemplateType.EXPENSE,
          status: ChartAccountStatus.ACTIVE,
          OR: expect.arrayContaining([{ name: { contains: 'office', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result.options).toEqual([
      {
        id: '9',
        type: DefaultAccountTemplateType.EXPENSE,
        defaultAccountName: 'Office Supplies',
        description: 'Default office expense',
        status: ChartAccountStatus.ACTIVE,
        chartAccountId: '101',
        accountCode: '5100-001',
        accountTitle: 'Office Supplies Expense',
        accountType: ChartAccountType.EXPENSE,
        accountNature: AccountNature.DEBIT,
      },
    ]);
  });

  it('returns expense parent options scoped under the configured system parent', async () => {
    const prisma = createPrismaMock();
    prisma.chartAccount.findMany
      .mockResolvedValueOnce([
        {
          id: 50n,
          accountCode: '5100000000',
          accountGroup: [SystemAccountGroupTags.defaultAccountExpenseParent],
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 88n,
          accountCode: '5110000000',
          accountTitle: 'Office',
          accountLevel: ChartAccountLevel.SUB1,
          parentAccountId: 50n,
        },
      ]);

    const result = await new DisbursementTypeLookupService(...booksPersistence(prisma)).findExpenseParentOptionsForCompanyUser(user, {
      moduleCode: 'DTM',
      label: 'disbursement types',
    });

    expect(result.options).toEqual([
      {
        id: '88',
        accountCode: '5110000000',
        accountTitle: 'Office',
        accountLevel: ChartAccountLevel.SUB1,
        parentAccountId: '50',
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
