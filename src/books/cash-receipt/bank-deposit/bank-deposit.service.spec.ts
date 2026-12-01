import { BadRequestException } from '@nestjs/common';
import { BankDepositStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BankDepositService } from './bank-deposit.service';

describe('BankDepositService state transitions', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;
  const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) };

  beforeEach(() => jest.clearAllMocks());

  it('rejects the same source receipt twice before starting a transaction', async () => {
    const transaction = jest.fn();
    const service = new BankDepositService({ persistence: { $transaction: transaction } } as never, core as never);

    await expect(
      service.create(user, {
        branchUnitId: 4,
        depositDate: '2026-12-01',
        bankAccountId: '9',
        sources: [
          { sourceType: 'OR', sourceId: '12' },
          { sourceType: 'OR', sourceId: '12' },
        ],
      }),
    ).rejects.toThrow(new BadRequestException('A receipt can only appear once in a deposit.'));
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects posting a non-draft deposit before creating a journal', async () => {
    const tx = {
      bankDeposit: { findFirst: jest.fn().mockResolvedValue({ status: BankDepositStatus.POSTED }) },
      journalEntryHeader: { create: jest.fn() },
    };
    const transaction = jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    const service = new BankDepositService({ persistence: { $transaction: transaction } } as never, core as never);

    await expect(service.post(user, '1')).rejects.toThrow(new BadRequestException('Only a draft bank deposit can be posted.'));
    expect(tx.journalEntryHeader.create).not.toHaveBeenCalled();
  });

  it('cancels a draft and releases only its still-reserved source receipts in one transaction', async () => {
    const row = {
      id: 1n,
      depositNo: 'BD-000001',
      depositDate: new Date('2026-12-01'),
      bankAccountId: 9n,
      bankAccount: { bankName: 'Bank', accountNumber: '123', coa: { accountCode: '101', accountTitle: 'Cash in Bank' } },
      depositSlipNo: null,
      currencyCode: 'PHP',
      totalAmount: 500,
      remarks: null,
      status: BankDepositStatus.CANCELLED,
      branchUnitId: 4,
      createdAt: new Date('2026-12-01'),
      items: [],
    };
    const tx = {
      bankDeposit: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(row),
      },
      bankDepositItem: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const transaction = jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    const service = new BankDepositService({ persistence: { $transaction: transaction } } as never, core as never);

    await expect(service.cancel(user, '1')).resolves.toMatchObject({ id: '1', status: BankDepositStatus.CANCELLED });
    expect(tx.bankDeposit.updateMany).toHaveBeenCalledWith({
      where: { id: 1n, companyId: 3, status: BankDepositStatus.DRAFT },
      data: { status: BankDepositStatus.CANCELLED, cancelledAt: expect.any(Date), cancelledByUserId: 7 },
    });
    expect(tx.bankDepositItem.updateMany).toHaveBeenCalledWith({
      where: { bankDepositId: 1n, companyId: 3, releasedAt: null },
      data: { releasedAt: expect.any(Date) },
    });
  });
});
