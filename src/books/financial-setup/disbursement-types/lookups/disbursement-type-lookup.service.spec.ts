import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { DisbursementTypeLookupService } from './disbursement-type-lookup.service';

describe('DisbursementTypeLookupService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;

  it('returns expense options with backend-owned chart account details', async () => {
    const prisma = createPrismaMock();
    prisma.disbursementType.findMany.mockResolvedValue([
      {
        id: 9n,
        type: 'EXPENSE' as const,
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
      },
    ]);

    const result = await new DisbursementTypeLookupService(...booksPersistence(prisma)).findExpenseOptionsForCompanyUser(user, { search: ' office ' });

    expect(prisma.disbursementType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: expect.arrayContaining([{ name: { contains: 'office', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result.options).toEqual([
      {
        id: '9',
        type: 'EXPENSE' as const,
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
});

function createPrismaMock() {
  return {
    disbursementType: {
      findMany: jest.fn(),
    },
    chartAccount: {
      findMany: jest.fn(),
    },
    companyAccountMapping: {
      findUnique: jest.fn(),
    },
  };
}
