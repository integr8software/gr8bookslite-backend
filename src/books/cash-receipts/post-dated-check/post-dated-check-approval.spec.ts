import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import * as numberingHelper from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';

jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  resolveTransactionNumberForCompanyBranch: jest.fn().mockResolvedValue('PDCW000009'),
}));

type Approver = { userId: number; sequence: number; status: string; approvedAt: Date | null; remarks: string | null };
const approver = (userId: number, status = 'Pending'): Approver => ({ userId, sequence: userId, status, approvedAt: null, remarks: null });

function makeUser(branchUnitIds: number[], overrides: Partial<AuthUser> = {}) {
  return {
    id: 1,
    companyId: 1,
    role: 'USER',
    membershipRole: 'MEMBER',
    membershipStatus: 'ACTIVE',
    accessScope: 'BRANCH',
    permissions: ['AM:view', 'PDCW:view'],
    userModules: { items: [], byBranch: branchUnitIds.map((branchUnitId) => ({ branchUnitId })) },
    ...overrides,
  } as unknown as AuthUser;
}
const user = makeUser([10]);
const otherBranchUser = makeUser([11]);

function setup(approvers: Approver[]) {
  const amount = new Prisma.Decimal('100.10');
  const rule = {
    id: 'rule',
    ruleType: 'default',
    routeName: 'Default',
    moduleName: 'Post Dated Check',
    moduleScope: 'PDCW',
    approverSetup: { type: 'Any', approvers: approvers.map(({ userId, sequence }) => ({ userId, sequence })) },
  };
  const progress = {
    id: 'progress',
    amount,
    approvers,
    ruleId: rule.id,
    ruleName: rule.routeName,
    moduleName: rule.moduleName,
    isSequential: false,
    status: 'For Approval',
    moduleScope: 'PDCW',
    referenceNo: 'PDCW-7',
  };
  const header = {
    id: 7n,
    companyId: 1,
    branchUnitId: 10,
    registryNo: 'PDCW000001',
    registryDate: new Date('2026-12-23'),
    createdAt: new Date('2026-12-23'),
    remarks: null,
    status: 'FOR_APPROVAL',
    totalAmount: amount,
  };
  const source = { id: 101n, registry: { companyId: 1, branchUnitId: 10, partyId: 5n, type: 'LODGMENT', status: 'POSTED' } };
  const registry = {
    findMany: jest.fn(({ where }: { where: { branchUnitId?: { in: number[] } } }) =>
      Promise.resolve(!where.branchUnitId || where.branchUnitId.in.includes(header.branchUnitId) ? [header] : []),
    ),
    findFirst: jest.fn().mockResolvedValue({
      ...header,
      partyId: 5n,
      type: 'RELEASE',
      details: [{ pdcNo: '000123', activeSourceDetailId: 101n, sourceDetail: source }],
    }),
    findFirstOrThrow: jest.fn().mockResolvedValue({ branchUnitId: 10, registryNo: 'PDCWTMP-000001', temporaryId: 'PDCWTMP-000001' }),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const detail = {
    findMany: jest.fn().mockResolvedValue([{ activeSourceDetailId: 101n }]),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const approvalTransaction = {
    create: jest.fn().mockResolvedValue(progress),
    findFirst: jest.fn().mockResolvedValue(progress),
    findMany: jest.fn().mockResolvedValue([
      { ...progress, status: 'Approved' },
      { ...progress, id: 'deposit', moduleScope: 'BD', referenceNo: 'BD-3', status: 'Approved' },
    ]),
    update: jest.fn().mockResolvedValue(progress),
  };
  const progressApprover = { update: jest.fn().mockResolvedValue({}), deleteMany: jest.fn(), createMany: jest.fn() };
  const emptySource = { findMany: jest.fn().mockResolvedValue([]) };
  const db = {
    journalEntryHeader: emptySource,
    pettyCashVoucher: emptySource,
    pettyCashReplenishment: emptySource,
    revolvingFund: emptySource,
    revolvingFundReplenishment: emptySource,
    requestForPayment: emptySource,
    pcfRfCountSheet: emptySource,
    advancesToSupplier: emptySource,
    cashAdvance: emptySource,
    approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
    approvalTransaction,
    approvalTransactionApprover: progressApprover,
    postDatedCheckRegistry: registry,
    postDatedCheckDetail: detail,
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(db));
  const core = {
    createAuditLog: jest.fn().mockResolvedValue(undefined),
    countAuditLog: jest.fn().mockResolvedValue(0),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    findFirstModule: jest.fn().mockResolvedValue({ permissions: [{ code: 'PDCW' }] }),
    numberingReferences: jest.fn(),
  };
  const service = new ApprovalManagementService({ persistence: db } as never, core as never, {} as never, {} as never, { emit: jest.fn() } as never);
  const statusChanges = () =>
    (registry.updateMany.mock.calls as Array<[{ data: { status?: string } }]>).map(([args]) => args.data.status).filter((status) => status !== undefined);
  return { service, registry, detail, approvalTransaction, progressApprover, progress, core, statusChanges };
}

describe('PDCW approval decisions', () => {
  it('posts on final approval and ends custody of the released check', async () => {
    const { service, detail, statusChanges } = setup([approver(1)]);
    await service.approveTransaction(user, 'PDCW-7');
    expect(statusChanges()).toEqual(['POSTED']);
    expect(detail.updateMany).toHaveBeenCalledWith({ where: { id: { in: [101n] }, companyId: 1 }, data: { activeCheckKey: null } });
  });

  it('issues the final number on final approval only, and keeps a number that is already final', async () => {
    const postedData = (mock: jest.Mock) =>
      (mock.mock.calls as Array<[{ data: { status?: string; registryNo?: string } }]>).map(([args]) => args.data).find(({ status }) => status === 'POSTED');

    const temporary = setup([approver(1)]);
    await temporary.service.approveTransaction(user, 'PDCW-7');
    expect(postedData(temporary.registry.updateMany)?.registryNo).toBe('PDCW000009');

    const issued = setup([approver(1)]);
    issued.registry.findFirstOrThrow.mockResolvedValue({ branchUnitId: 10, registryNo: 'TYPED-1', temporaryId: 'PDCWTMP-000001' });
    await issued.service.approveTransaction(user, 'PDCW-7');
    expect(postedData(issued.registry.updateMany)?.registryNo).toBe('TYPED-1');

    (numberingHelper.resolveTransactionNumberForCompanyBranch as jest.Mock).mockClear();
    await setup([approver(1), approver(2)]).service.approveTransaction(user, 'PDCW-7');
    expect(numberingHelper.resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
  });

  it('stays pending until every approver has approved', async () => {
    const { service, detail, statusChanges } = setup([approver(1), approver(2)]);
    await service.approveTransaction(user, 'PDCW-7');
    expect(statusChanges()).toEqual([]);
    expect(detail.updateMany).not.toHaveBeenCalled();
  });

  it('completes when the other approval was committed after the request was read', async () => {
    const { service, approvalTransaction, progress, statusChanges } = setup([approver(1), approver(2)]);
    approvalTransaction.findFirst.mockImplementation(({ where }: { where: { status?: string } }) =>
      Promise.resolve(where.status ? { ...progress, approvers: [approver(1), approver(2, 'Approved')] } : progress),
    );
    await service.approveTransaction(user, 'PDCW-7');
    expect(statusChanges()).toEqual(['POSTED']);
  });

  it('frees reservations on disapproval', async () => {
    const { service, detail, statusChanges } = setup([approver(1)]);
    await service.disapproveTransaction(user, 'PDCW-7');
    expect(statusChanges()).toEqual(['DISAPPROVED']);
    expect(detail.updateMany).toHaveBeenCalledWith({ where: { registryId: 7n, companyId: 1 }, data: { activeCheckKey: null, activeSourceDetailId: null } });
  });

  it('returns to draft and keeps reservations', async () => {
    const { service, detail, statusChanges } = setup([approver(1)]);
    await service.returnForRevision(user, 'PDCW-7', { remarks: 'Fix the bank' });
    expect(statusChanges()).toEqual(['DRAFT']);
    expect(detail.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a decision that loses to a concurrent one', async () => {
    const { service, registry, statusChanges } = setup([approver(1)]);
    registry.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.approveTransaction(user, 'PDCW-7')).rejects.toThrow(ConflictException);
    expect(statusChanges()).toEqual([]);
  });

  it('rejects a user outside the approver path', async () => {
    const { service, registry } = setup([approver(2)]);
    await expect(service.approveTransaction(user, 'PDCW-7')).rejects.toThrow(BadRequestException);
    expect(registry.updateMany).not.toHaveBeenCalled();
  });

  it('restarts the approver path when a returned registry is submitted again', async () => {
    const { service, approvalTransaction, progressApprover, progress, statusChanges } = setup([approver(1)]);
    approvalTransaction.update.mockImplementation(({ data }: { data: { status: string } }) => {
      progress.status = data.status;
      return Promise.resolve(progress);
    });
    progressApprover.update.mockImplementation(({ data }: { data: { status: string } }) => {
      progress.approvers = [approver(1, data.status)];
      return Promise.resolve({});
    });
    progressApprover.createMany.mockImplementation(({ data }: { data: Array<{ userId: number; status: string }> }) => {
      progress.approvers = data.map(({ userId, status }) => approver(userId, status));
      return Promise.resolve({ count: data.length });
    });

    await service.returnForRevision(user, 'PDCW-7', { remarks: 'Fix the bank' });
    expect(progress).toMatchObject({ status: 'Draft', approvers: [{ status: 'Returned for Revision' }] });

    await service.approveTransaction(user, 'PDCW-7');
    expect(progressApprover.deleteMany).toHaveBeenCalledWith({ where: { transactionId: 'progress' } });
    expect(progressApprover.createMany).toHaveBeenCalledTimes(1);
    expect(progress.status).toBe('Approved');
    expect(statusChanges()).toEqual(['DRAFT', 'POSTED']);
  });

  it('records decisions under the catalog module name', async () => {
    const { service, core } = setup([approver(1)]);
    await service.approveTransaction(user, 'PDCW-7');
    expect(core.createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'Post Dated Check',
        metadata: expect.objectContaining({ module: 'Post Dated Check' }) as unknown,
      }) as unknown,
    });
  });
});

describe('PDCW approval branch access', () => {
  it.each(['approveTransaction', 'disapproveTransaction', 'returnForRevision'] as const)(
    'blocks %s from another branch before touching approval progress',
    async (method) => {
      const { service, registry, approvalTransaction } = setup([approver(1)]);
      await expect(service[method](otherBranchUser, 'PDCW-7', { remarks: 'No access' })).rejects.toThrow(ForbiddenException);
      expect(approvalTransaction.findFirst).not.toHaveBeenCalled();
      expect(approvalTransaction.create).not.toHaveBeenCalled();
      expect(approvalTransaction.update).not.toHaveBeenCalled();
      expect(registry.updateMany).not.toHaveBeenCalled();
    },
  );

  it.each(['findTransactionHistory', 'findTransactionAuditTrail'] as const)('blocks %s from another branch before reading logs', async (method) => {
    const { service, core } = setup([approver(1)]);
    await expect(service[method](otherBranchUser, 'pdcw', '7')).rejects.toThrow(ForbiddenException);
    expect(core.findManyAuditLogs).not.toHaveBeenCalled();
    expect(core.countAuditLog).not.toHaveBeenCalled();
    await service[method](user, 'pdcw', '7');
    expect(core.findManyAuditLogs).toHaveBeenCalledTimes(1);
  });

  it('lists pending and completed registries only for accessible branches', async () => {
    const allowed = await setup([approver(1)]).service.findTransactions(user, true);
    expect(allowed.transactions.map(({ id }) => id)).toEqual(['PDCW-7']);
    expect(allowed.historyTransactions?.map(({ id }) => id)).toEqual(['PDCW-7', 'BD-3']);

    const { service, approvalTransaction } = setup([approver(1)]);
    const blocked = await service.findTransactions(otherBranchUser, true);
    expect(blocked.transactions).toEqual([]);
    expect(blocked.historyTransactions?.map(({ id }) => id)).toEqual(['BD-3']);
    expect(approvalTransaction.findFirst).not.toHaveBeenCalled();
    expect(approvalTransaction.create).not.toHaveBeenCalled();
  });

  it.each([
    ['company scope', makeUser([], { accessScope: 'COMPANY' })],
    ['a reserved role', makeUser([], { membershipRole: 'ADMIN', permissions: [] })],
  ])('keeps company-wide access for %s', async (_label, companyUser) => {
    const { service, statusChanges } = setup([approver(1)]);
    expect((await service.findTransactions(companyUser, true)).transactions).toHaveLength(1);
    await service.approveTransaction(companyUser, 'PDCW-7');
    expect(statusChanges()).toEqual(['POSTED']);
  });
});
