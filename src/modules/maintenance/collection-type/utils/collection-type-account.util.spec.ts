/* eslint-disable @typescript-eslint/no-unsafe-assignment -- Jest asymmetric matchers are typed as any. */
import { BadRequestException } from '@nestjs/common';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType } from '@prisma/client';
import {
  createGeneratedAccounts,
  findSelectableRevenueAccountOrThrow,
  generateNextAccountCode,
  getDefaultAccountParentDefinition,
  updateChartAccountTitle,
  updateLinkedChartAccountStatus,
} from './collection-type-account.util';
import { SystemAccountGroups, SystemAccountGroupTags } from '../../chart-of-accounts/utils/system-account-groups.util';

describe('collection-type-account.util', () => {
  function createTx() {
    return {
      chartAccount: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
  }

  it('resolves the collection revenue parent definition', () => {
    expect(getDefaultAccountParentDefinition('REVENUE_PARENT')).toBe(SystemAccountGroups.defaultAccount.revenueParent);
  });

  it('throws when selected revenue account is not active posting account', async () => {
    const tx = createTx();
    tx.chartAccount.findFirst.mockResolvedValue(null);

    await expect(findSelectableRevenueAccountOrThrow(11, 101n, tx as never)).rejects.toThrow(new BadRequestException('Select an active posting account.'));
  });

  it('returns selected revenue account when valid', async () => {
    const tx = createTx();
    const account = { id: 101n };
    tx.chartAccount.findFirst.mockResolvedValue(account);

    await expect(findSelectableRevenueAccountOrThrow(11, 101n, tx as never)).resolves.toBe(account);
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith({
      where: {
        id: 101n,
        companyId: 11,
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
        isPostingAccount: true,
      },
      select: { id: true },
    });
  });

  it('generates the next account code from sibling accounts', async () => {
    const tx = createTx();
    tx.chartAccount.findMany.mockResolvedValue([{ accountCode: '4010101001' }]);

    await expect(generateNextAccountCode(11, 88n, '4010101000', ChartAccountLevel.SPECIFIC, tx as never)).resolves.toBe('4010101002');
  });

  it('creates generated collection revenue account', async () => {
    const tx = createTx();
    const parent = { id: 88n, accountCode: '4010101000', accountGroup: [SystemAccountGroupTags.defaultAccountRevenueParent] };
    const account = { id: 101n };
    tx.chartAccount.findMany.mockResolvedValueOnce([parent]).mockResolvedValueOnce([]);
    tx.chartAccount.create.mockResolvedValue(account);

    await expect(
      createGeneratedAccounts({
        companyId: 11,
        description: 'Tuition',
        type: DefaultAccountTemplateType.COLLECTION,
        status: ChartAccountStatus.ACTIVE,
        tx: tx as never,
        userId: 7,
      }),
    ).resolves.toEqual({ expenseCoaId: undefined, revenueCoaId: 101n });
    expect(tx.chartAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          accountTitle: 'Tuition',
          accountType: ChartAccountType.REVENUE,
          accountNature: AccountNature.CREDIT,
          isPostingAccount: true,
        }),
      }),
    );
  });

  it('rejects unsupported generated collection account type', async () => {
    await expect(
      createGeneratedAccounts({
        companyId: 11,
        description: 'Supplies',
        type: DefaultAccountTemplateType.EXPENSE,
        status: ChartAccountStatus.ACTIVE,
        tx: createTx() as never,
        userId: 7,
      }),
    ).rejects.toThrow(new BadRequestException('Collection type must be Collection.'));
  });

  it('skips and applies linked chart account updates', async () => {
    const tx = createTx();

    await updateChartAccountTitle(null, 'Tuition', tx as never, 7);
    expect(tx.chartAccount.update).not.toHaveBeenCalled();

    await updateLinkedChartAccountStatus({ companyId: 11, expenseCoaId: null, revenueCoaId: null }, ChartAccountStatus.INACTIVE, tx as never, 7);
    expect(tx.chartAccount.updateMany).not.toHaveBeenCalled();

    await updateLinkedChartAccountStatus({ companyId: 11, expenseCoaId: null, revenueCoaId: 101n }, ChartAccountStatus.INACTIVE, tx as never, 7);
    expect(tx.chartAccount.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [101n] }, companyId: 11 },
      data: {
        status: ChartAccountStatus.INACTIVE,
        deletedAt: expect.any(Date),
        whoModified: '7',
      },
    });
  });
});
