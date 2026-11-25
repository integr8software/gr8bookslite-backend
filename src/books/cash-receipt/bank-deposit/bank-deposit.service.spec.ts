import { ConflictException } from '@nestjs/common';
import { BankDepositSourceType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { BankDepositService } from './bank-deposit.service';

const user = { id: 1, companyId: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

function setup(payment: { name: string } | null, checkNo: string | null, reserved = false) {
  const officialReceipt = {
    findMany: jest.fn().mockResolvedValue([
      {
        id: 2n,
        transactionNo: 'OR000002',
        documentDate: new Date('2026-07-08'),
        partyNameSnapshot: 'Test customer',
        currencyCode: 'PHP',
        payment,
        details: [{ id: 2n, checkNo, totalReceived: 3000, grossAmount: 3000 }],
      },
    ]),
  };
  const prisma = {
    officialReceipt,
    collectionReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    provisionalReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    bankDepositDetail: { findMany: jest.fn().mockResolvedValue(reserved ? [{ sourceType: BankDepositSourceType.OFFICIAL_RECEIPT, sourceDetailId: 2n }] : []) },
  };
  const core = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 1 }),
  } as unknown as CoreLookupService;
  return { prisma, service: new BankDepositService({ persistence: prisma } as unknown as BooksPrismaService, core) };
}

describe('Bank Deposit check source availability', () => {
  it('explains why a posted check with no check number cannot be selected', async () => {
    const { service } = setup({ name: 'Check' }, null);
    const result = await service.findEligibleSources(user, 1);
    expect(result.sources).toEqual([]);
    expect(result).toMatchObject({
      warnings: [
        { sourceType: 'OFFICIAL_RECEIPT', sourceDetailId: '2', sourceTransactionId: '2', sourceTransactionNo: 'OR000002', reason: 'MISSING_CHECK_NUMBER' },
      ],
    });
  });

  it('includes checks with a number and keeps the query scoped to posted branch receipts', async () => {
    const { service, prisma } = setup({ name: 'Check' }, ' CHK-123 ');
    const result = await service.findEligibleSources(user, 1);
    expect(result.sources).toMatchObject([{ checkNo: 'CHK-123', amount: 3000, paymentMethod: 'Check' }]);
    expect(result).toMatchObject({ warnings: [] });
    expect(prisma.officialReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 1, branchUnitId: 1, status: 'POSTED', deletedAt: null } }),
    );
  });

  it('keeps cash with no linked payment type eligible', async () => {
    const { service } = setup(null, null);
    const result = await service.findEligibleSources(user, 1);
    expect(result.sources).toMatchObject([{ paymentMethod: 'Cash', checkNo: null, amount: 3000 }]);
  });

  it('excludes a receipt line already reserved by another active deposit', async () => {
    const { service } = setup({ name: 'Check' }, 'CHK-123', true);
    const result = await service.findEligibleSources(user, 1);
    expect(result.sources).toEqual([]);
  });

  it('keeps unrelated payment methods out of the eligible cash/check list', async () => {
    const { service } = setup({ name: 'Bank Transfer' }, null);
    const result = await service.findEligibleSources(user, 1);
    expect(result.sources).toEqual([]);
  });

  it('still rejects saving a check line without a check number', async () => {
    const { service } = setup({ name: 'Check' }, null);
    await expect(service['resolveAndValidateSources'](1, 1, [{ sourceType: 'OFFICIAL_RECEIPT', sourceDetailId: '2' }])).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
