import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { DisbursementTypesService } from './disbursement-types.service';

const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;
const context = {
  moduleCode: 'DTM',
  type: DefaultAccountTemplateType.EXPENSE,
  label: 'disbursement types',
};

describe('DisbursementTypesService account setup', () => {
  it('needs COA:create to add an expense sub-account', async () => {
    const prisma = { ...createPrismaMock(), membership: { findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) } };
    const service = new DisbursementTypesService(...booksPersistence(prisma), new DisbursementTypeLookupService(...booksPersistence(prisma)));
    const dtmUser = { id: 7, companyId: 11, role: AppRole.USER, membershipStatus: 'ACTIVE', permissions: ['DTM:create'] } as never;

    await expect(service.createExpenseSubAccount(dtmUser, { parentAccountId: '88', accountTitle: 'Fuel', accountLevel: 4 } as never, context)).rejects.toThrow(
      'You do not have permission to add chart accounts.',
    );
  });

  it('rejects existing account setup without an account', async () => {
    const prisma = createPrismaMock();
    const service = new DisbursementTypesService(...booksPersistence(prisma), new DisbursementTypeLookupService(...booksPersistence(prisma)));

    await expect(
      service.create(
        user,
        {
          type: DefaultAccountTemplateType.EXPENSE,
          defaultAccountName: 'Office Supplies',
          accountSetupMode: ServiceAccountSetupMode.EXISTING,
        },
        context,
      ),
    ).rejects.toThrow('Account is required when selecting an existing account.');
    expect(prisma.defaultAccount.findFirst).not.toHaveBeenCalled();
  });

  it('creates a disbursement type with a selected existing expense account', async () => {
    const prisma = createPrismaMock();
    const selectedExpenseAccount = { id: 101n };
    const savedTemplate = createDisbursementType({
      accountSetupMode: ServiceAccountSetupMode.EXISTING,
      expenseCoaId: selectedExpenseAccount.id,
      expenseCoa: {
        id: selectedExpenseAccount.id,
        accountCode: '5100-001',
        accountTitle: 'Office Supplies Expense',
        accountType: ChartAccountType.EXPENSE,
        accountNature: AccountNature.DEBIT,
        parentAccountId: 88n,
        status: ChartAccountStatus.ACTIVE,
      },
    });
    const tx = createTransactionMock({
      chartAccount: {
        findFirst: jest.fn().mockResolvedValue(selectedExpenseAccount),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      defaultAccount: {
        create: jest.fn().mockResolvedValue(savedTemplate),
      },
    });
    prisma.defaultAccount.findFirst.mockResolvedValue(null);
    prisma.$transaction.mockImplementation((callback: (client: typeof tx) => unknown) => Promise.resolve(callback(tx)));

    const result = await new DisbursementTypesService(...booksPersistence(prisma), new DisbursementTypeLookupService(...booksPersistence(prisma))).create(
      user,
      {
        type: DefaultAccountTemplateType.EXPENSE,
        defaultAccountName: 'Office Supplies',
        description: 'Consumables',
        status: ChartAccountStatus.ACTIVE,
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        expenseCoaId: '101',
      },
      context,
    );

    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 101n,
          companyId: 11,
          status: ChartAccountStatus.ACTIVE,
          deletedAt: null,
          isPostingAccount: true,
        }),
      }),
    );
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
    expect(tx.defaultAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          accountSetupMode: ServiceAccountSetupMode.EXISTING,
          expenseCoaId: 101n,
        }),
      }),
    );
    expect(result.defaultAccount.accountSetupMode).toBe(ServiceAccountSetupMode.EXISTING);
  });
});

function createPrismaMock() {
  return {
    defaultAccount: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([{ id: 7, name: 'Ada User' }]),
    },
    $transaction: jest.fn(),
  };
}

function createTransactionMock(overrides: { chartAccount: Record<string, jest.Mock>; defaultAccount: Record<string, jest.Mock> }) {
  return {
    chartAccount: overrides.chartAccount,
    defaultAccount: overrides.defaultAccount,
  };
}

function createDisbursementType(overrides: Record<string, unknown> = {}) {
  return {
    id: 9n,
    companyId: 11,
    type: DefaultAccountTemplateType.EXPENSE,
    name: 'Office Supplies',
    description: 'Consumables',
    status: ChartAccountStatus.ACTIVE,
    accountSetupMode: ServiceAccountSetupMode.AUTO,
    expenseCoaId: 102n,
    revenueCoaId: null,
    assetCoaId: null,
    accumulatedDepreciationCoaId: null,
    expenseCoa: null,
    revenueCoa: null,
    assetCoa: null,
    accumulatedDepreciationCoa: null,
    createdByUserId: 7,
    updatedByUserId: null,
    createdAt: new Date('2026-09-10T00:00:00Z'),
    updatedAt: null,
    deletedAt: null,
    ...overrides,
  };
}
