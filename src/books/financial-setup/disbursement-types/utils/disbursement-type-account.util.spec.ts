import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { findSelectableExpenseAccountOrThrow } from './disbursement-type-account.util';

describe('disbursement-type-account.util', () => {
  it('accepts only an active posting account of the company', async () => {
    const tx = { chartAccount: { findFirst: jest.fn().mockResolvedValueOnce({ id: 101n }).mockResolvedValueOnce(null) } };

    await expect(findSelectableExpenseAccountOrThrow(11, 101n, tx as never)).resolves.toEqual({ id: 101n });
    await expect(findSelectableExpenseAccountOrThrow(11, 102n, tx as never)).rejects.toThrow(new BadRequestException('Select an active posting account.'));
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith({
      where: { id: 101n, companyId: 11, status: ChartAccountStatus.ACTIVE, deletedAt: null, isPostingAccount: true },
      select: { id: true },
    });
  });
});
