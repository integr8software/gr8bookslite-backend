import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BankDepositStatus, ChartAccountStatus } from '#gr8neo/prisma/books';
import { AccessScopeLevel, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BankDepositService } from './bank-deposit.service';
import * as numbering from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

describe('BankDepositService state transitions', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;
  const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }), createAuditLog: jest.fn() };

  beforeEach(() => jest.clearAllMocks());

  it('includes the destination GL account in bank choices', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 9n,
        bankName: 'Bank',
        accountNumber: '123',
        currencyCode: 'PHP',
        coa: { accountCode: '1010201000', accountTitle: 'Cash in Bank' },
      },
    ]);
    const service = new BankDepositService({ persistence: { bankAccount: { findMany } } } as never, core as never);

    await expect(service.banks(user)).resolves.toEqual([
      {
        id: '9',
        bankName: 'Bank',
        accountNumber: '123',
        currencyCode: 'PHP',
        accountCode: '1010201000',
        accountTitle: 'Cash in Bank',
      },
    ]);
  });

  it('returns the source receipt party name for saved deposit accounting entries', async () => {
    const row = {
      id: 1n,
      companyId: 3,
      branchUnitId: 4,
      depositNo: 'BD000001',
      depositDate: new Date('2026-12-01'),
      bankAccountId: 9n,
      bankAccount: { bankName: 'Bank', accountNumber: '123', coa: { accountCode: '101', accountTitle: 'Cash in Bank' } },
      depositSlipNo: null,
      currencyCode: 'PHP',
      totalAmount: 500,
      remarks: null,
      attachments: [],
      status: BankDepositStatus.DRAFT,
      createdAt: new Date('2026-12-01'),
      items: [
        {
          sourceType: 'OR',
          sourceId: 12n,
          sourceNo: 'OR000012',
          sourceAccountId: 11n,
          sourceAccount: { accountCode: '102', accountTitle: 'Cash on Hand' },
          amount: 500,
        },
      ],
    };
    const officialFindMany = jest.fn().mockResolvedValue([{ id: 12n, partyNameSnapshot: 'PC-Express' }]);
    const service = new BankDepositService(
      {
        persistence: {
          bankDeposit: { findFirst: jest.fn().mockResolvedValue(row) },
          officialReceipt: { findMany: officialFindMany },
        },
      } as never,
      core as never,
    );

    await expect(service.one(user, '1')).resolves.toMatchObject({ items: [{ partyName: 'PC-Express' }] });
    expect(officialFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 3, id: { in: [12n] } }) }));
  });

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

  it('saves the BD setup number with the draft in the same transaction', async () => {
    const resolveNumber = jest.spyOn(numbering, 'resolveTransactionNumberForCompanyBranch').mockResolvedValue('BD000042');
    const created = {
      id: 42n,
      companyId: 3,
      branchUnitId: 4,
      depositNo: 'BD000042',
      depositDate: new Date('2026-12-01'),
      bankAccountId: 9n,
      bankAccount: { bankName: 'Bank', accountNumber: '123', coa: { accountCode: '101', accountTitle: 'Cash in Bank' } },
      depositSlipNo: null,
      currencyCode: 'PHP',
      totalAmount: 500,
      remarks: null,
      attachments: [],
      status: BankDepositStatus.DRAFT,
      createdAt: new Date('2026-12-01'),
      items: [],
    };
    const tx = {
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ id: 9n, coaId: 10n, currencyCode: 'PHP' }) },
      bankDeposit: { create: jest.fn().mockResolvedValue(created) },
    };
    const transaction = jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    const service = new BankDepositService({ persistence: { $transaction: transaction } } as never, { ...core, numberingReferences: jest.fn() } as never);
    jest.spyOn(service as never, 'findCandidates').mockResolvedValue([
      {
        sourceType: 'OR',
        sourceId: '12',
        sourceNo: 'OR-12',
        date: '2026-12-01',
        party: 'Customer',
        currencyCode: 'PHP',
        exchangeRate: 1,
        amount: 500,
        sourceAccountId: '11',
        sourceAccountCode: '102',
        sourceAccountTitle: 'Cash on Hand',
      },
    ] as never);

    await expect(
      service.create(user, {
        branchUnitId: 4,
        depositDate: '2026-12-01',
        bankAccountId: '9',
        depositNo: '',
        sources: [{ sourceType: 'OR', sourceId: '12' }],
      }),
    ).resolves.toMatchObject({ depositNo: 'BD000042' });
    expect(resolveNumber).toHaveBeenCalledWith(tx, expect.objectContaining({ companyId: 3, branchUnitId: 4, moduleCode: 'BD' }), undefined);
    expect(tx.bankDeposit.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ depositNo: 'BD000042' }) }));
    resolveNumber.mockRestore();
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

  it.each([
    { approvers: [], expectedStatus: BankDepositStatus.POSTED, journalStatus: 'Posted' },
    { approvers: [{ sequence: 1, userId: 8 }], expectedStatus: BankDepositStatus.FOR_APPROVAL, journalStatus: 'For Approval' },
  ])('submits a draft as $expectedStatus according to the approval setup', async ({ approvers, expectedStatus, journalStatus }) => {
    const row = {
      id: 1n,
      companyId: 3,
      branchUnitId: 4,
      depositNo: 'BD-000001',
      depositDate: new Date('2026-12-01'),
      bankAccountId: 9n,
      bankAccount: { coaId: 10n, coa: { accountCode: '101', accountTitle: 'Cash in Bank' } },
      currencyCode: 'PHP',
      exchangeRate: 1,
      totalAmount: 500,
      remarks: null,
      depositSlipNo: null,
      status: BankDepositStatus.DRAFT,
      items: [{ sourceNo: 'OR-1', sourceAccountId: 11n, sourceAccount: { accountCode: '102', accountTitle: 'Cash on Hand' }, amount: 500 }],
    };
    const tx = {
      bankDeposit: {
        findFirst: jest.fn().mockResolvedValue(row),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ ...row, status: expectedStatus, createdAt: new Date('2026-12-01'), items: [] }),
      },
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(approvers.length ? { approvers, type: 'Level-based' } : null) },
      journalEntryHeader: {
        findFirst: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({ _max: { jeno: 2n } }),
        create: jest.fn(),
      },
      $executeRaw: jest.fn(),
    };
    const transaction = jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    const service = new BankDepositService({ persistence: { $transaction: transaction } } as never, { ...core, createAuditLog: jest.fn() } as never);
    jest.spyOn(service as unknown as { assertDepositReady: () => Promise<void> }, 'assertDepositReady').mockResolvedValue(undefined);

    await expect(service.post(user, '1')).resolves.toMatchObject({ status: expectedStatus });
    expect(tx.bankDeposit.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: expectedStatus }) }));
    expect(tx.journalEntryHeader.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: journalStatus }) }));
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
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 4 }),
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

  it('does not change attachments after a deposit leaves Draft', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const service = new BankDepositService(
      {
        persistence: {
          bankDeposit: { findFirst: jest.fn().mockResolvedValue({ branchUnitId: 4, depositNo: 'BD-000001' }), updateMany },
        },
      } as never,
      core as never,
    );

    await expect(service.updateAttachments(user, '1', [])).rejects.toThrow('Only draft bank deposit attachments can be changed.');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 1n, companyId: 3, status: BankDepositStatus.DRAFT },
      data: { attachments: [], updatedByUserId: 7 },
    });
    expect(core.createAuditLog).not.toHaveBeenCalled();
  });

  it('blocks a branch-scoped user from another branch in list, fetch, create, post, cancel, and receipt lookup', async () => {
    const branchUser = {
      id: 8,
      companyId: 3,
      role: AppRole.USER,
      membershipStatus: MembershipStatus.ACTIVE,
      accessScope: AccessScopeLevel.BRANCH,
      permissions: ['BD:VIEW', 'BD:CREATE', 'BD:UPDATE', 'BD:CANCEL'],
      userModules: { byBranch: [{ branchUnitId: 4 }] },
    } as unknown as AuthUser;
    const db = {
      bankDeposit: { findMany: jest.fn(), findFirst: jest.fn().mockResolvedValue({ branchUnitId: 5 }) },
      $transaction: jest.fn(),
    };
    db.$transaction.mockImplementation(async (callback: (client: typeof db) => Promise<unknown>) => callback(db));
    const service = new BankDepositService(
      { persistence: db } as never,
      {
        ...core,
        findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 5 }),
      } as never,
    );

    const create = { branchUnitId: 5, depositDate: '2026-12-01', bankAccountId: '9', sources: [{ sourceType: 'OR' as const, sourceId: '12' }] };
    await expect(service.list(branchUser, 5)).rejects.toThrow(ForbiddenException);
    await expect(service.availableReceipts(branchUser, 5)).rejects.toThrow(ForbiddenException);
    await expect(service.create(branchUser, create)).rejects.toThrow(ForbiddenException);
    await expect(service.one(branchUser, '1')).rejects.toThrow(ForbiddenException);
    await expect(service.post(branchUser, '1')).rejects.toThrow(ForbiddenException);
    await expect(service.cancel(branchUser, '1')).rejects.toThrow(ForbiddenException);
    expect(db.bankDeposit.findMany).not.toHaveBeenCalled();
  });

  it('includes an eligible older receipt after the first 1,000 posted journals', async () => {
    const recent = Array.from({ length: 1000 }, (_, index) => ({
      id: BigInt(2000 - index),
      referenceType: 'OR',
      referenceId: BigInt(1000 - index),
      exchangeRate: 1,
      details: [],
    }));
    const older = { id: 1n, referenceType: 'OR', referenceId: 2001n, exchangeRate: 1, details: [{ accountId: 11n, debit: 500, credit: 0 }] };
    const findMany = jest.fn().mockResolvedValueOnce(recent).mockResolvedValueOnce([older]);
    const db = {
      companyAccountMapping: { findUnique: jest.fn().mockResolvedValue({ chartAccountId: 10n }) },
      chartAccount: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 10n, parentAccountId: null, isPostingAccount: false, status: ChartAccountStatus.ACTIVE },
            { id: 11n, parentAccountId: 10n, isPostingAccount: true, status: ChartAccountStatus.ACTIVE },
          ])
          .mockResolvedValueOnce([{ id: 11n, accountCode: '1010101001', accountTitle: 'Cash on Hand' }]),
      },
      journalEntryHeader: { findMany },
      bankDepositItem: { findMany: jest.fn().mockResolvedValue([]) },
      officialReceipt: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 2001n, transactionNo: 'OR-2001', documentDate: new Date('2026-01-01'), partyNameSnapshot: 'Customer', currencyCode: 'PHP' },
          ]),
      },
      collectionReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new BankDepositService({ persistence: db } as never, core as never);

    await expect(service.availableReceipts(user, 4)).resolves.toEqual([
      {
        sourceType: 'OR',
        sourceId: '2001',
        sourceNo: 'OR-2001',
        date: '2026-01-01',
        party: 'Customer',
        currencyCode: 'PHP',
        exchangeRate: 1,
        amount: 500,
        sourceAccountId: '11',
        sourceAccountCode: '1010101001',
        sourceAccountTitle: 'Cash on Hand',
      },
    ]);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: 1001n }, skip: 1 });
  });
});
