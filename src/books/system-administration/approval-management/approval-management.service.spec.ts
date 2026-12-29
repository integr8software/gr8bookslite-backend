import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTransactionNumberForCompanyBranch } from '../transaction-number-sequences/transaction-number-sequence.helper';
import { ApprovalRulePayload } from './mappers/approval-workflow.mapper';
import { isSequentialApprovalRule } from './utils/approval-rule-match.util';
import { ApprovalManagementService, getExistingOfficialPurchaseNumber } from './approval-management.service';
import { CashAdvanceSettingsService } from '../../cash-disbursements/cash-advance/settings/cash-advance-settings.service';
import type { RealtimeService } from '../../../core/realtime/realtime.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';

jest.mock('../transaction-number-sequences/transaction-number-sequence.helper', () => ({
  ...jest.requireActual('../transaction-number-sequences/transaction-number-sequence.helper'),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
}));

function createService(
  prisma: unknown = {},
  core: unknown = {},
  approvalAmountEnabled = true,
  settlement: unknown = { validateLinkedSettlement: jest.fn().mockResolvedValue(undefined) },
  realtime: unknown = { emit: jest.fn() },
) {
  const booksPrisma = (prisma && typeof prisma === 'object' && 'persistence' in prisma ? prisma : { persistence: prisma }) as BooksPrismaService;
  const coreLookup = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    assertUsersBelongToCompany: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(
      new Map([
        [12, 'Approver User'],
        [22, 'Mara Santos'],
        [31, 'Other User'],
      ]),
    ),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    findManyModules: jest.fn().mockResolvedValue([]),
    findFirstModule: jest.fn().mockResolvedValue({ id: 1, name: 'Module' }),
    createAuditLog: jest.fn().mockResolvedValue(undefined),
    numberingReferences: jest.fn().mockReturnValue({}),
    ...(core as object),
  } as unknown as CoreLookupService;
  return new ApprovalManagementService(
    booksPrisma,
    coreLookup,
    { getCashAdvanceSettings: jest.fn().mockResolvedValue({ approvalAmountEnabled }) } as unknown as CashAdvanceSettingsService,
    settlement as CashAdvanceSettlementService,
    realtime as RealtimeService,
  );
}

/** The rule details stored on an approval record. */
function ruleDetails(rule: ApprovalRulePayload) {
  return { ruleId: rule.id, ruleName: rule.routeName, moduleName: rule.moduleName, isSequential: isSequentialApprovalRule(rule) };
}

type ApprovalTransactionApproverCreateInput = {
  sequence: number;
  status: string;
  userId: number;
};

type ApprovalTransactionCreateArgs = {
  data: {
    amount: Prisma.Decimal;
    approvers: {
      create: ApprovalTransactionApproverCreateInput[];
    };
    moduleScope: string;
    referenceNo: string;
    ruleId: string;
    status: string;
  };
};

describe('ApprovalManagementService', () => {
  function paymentApprovalService(kind: 'DV' | 'CV' | 'RFP' | 'AR' | 'CR' | 'OR' | 'JV', status = 'FOR_APPROVAL') {
    const source = {
      id: 2n,
      companyId: 7,
      branchUnitId: 4,
      ...(kind === 'JV' ? { cvId: null, dvId: 31n } : {}),
      amount: new Prisma.Decimal(5000),
      transactionNo: `${kind}TMP-000002`,
      documentDate: new Date('2026-11-06'),
      createdAt: new Date('2026-11-06'),
      remarks: '',
      status,
    };
    const rule = createApprovalRule({
      moduleScope: kind,
      ruleType: 'default',
      approverSetup: {
        id: 'setup-payment',
        level: 1,
        levelName: 'Review',
        approverCondition: 'All approvers',
        approvers: [{ userId: 22, sequence: 1, user: { id: 22, name: 'Approver' } }],
      },
    });
    const pending = {
      id: 'payment-approval',
      amount: source.amount,
      moduleScope: kind,
      referenceNo: `${kind}-2`,
      status: 'For Approval',
      ...ruleDetails(rule),
      createdAt: source.createdAt,
      approvers: [{ userId: 22, sequence: 1, status: 'Pending', user: { id: 22, name: 'Approver' }, approvedAt: null, remarks: null }],
    };
    const sourceDelegate = {
      findFirst: jest.fn().mockResolvedValue(source),
      findMany: jest.fn().mockResolvedValue([source]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const tx = {
      $transaction: jest.fn((task: (tx: unknown) => Promise<unknown>) => task(tx)),
      disbursementVoucher: sourceDelegate,
      cashVoucher: sourceDelegate,
      requestForPayment: sourceDelegate,
      acknowledgementReceipt: sourceDelegate,
      collectionReceipt: sourceDelegate,
      officialReceipt: sourceDelegate,
      journalVoucher: sourceDelegate,
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalTransaction: { findFirst: jest.fn().mockResolvedValue(pending), update: jest.fn() },
      approvalTransactionApprover: { update: jest.fn() },
      journalEntryHeader: {
        findFirst: jest.fn().mockResolvedValue({
          ...source,
          id: 55n,
          referenceId: source.id,
          referenceType: kind,
          status: 'For Approval',
          totalDebit: source.amount,
          transactionDate: source.documentDate,
          jeno: 1n,
        }),
        update: jest.fn(),
      },
    };
    const settlement = {
      validateLinkedSettlement: jest.fn().mockResolvedValue(undefined),
      autoCloseAfterLiquidation: jest.fn().mockResolvedValue(undefined),
    };
    const service = createService(tx, {}, true, settlement);
    return { service, tx, sourceDelegate, pending, rule, settlement };
  }

  it('blocks a later level-based approver until the first stage approves', async () => {
    const { service, pending, rule } = paymentApprovalService('CV');
    rule.approverSetup.type = 'Level-based';
    rule.approverSetup.approvers.push({ userId: 33, sequence: 2, user: { id: 33, name: 'Next Approver' } });
    pending.approvers.push({ ...pending.approvers[0], userId: 33, sequence: 2, user: { id: 33, name: 'Next Approver' } });

    await expect(service.approveTransaction({ id: 33, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, '55')).rejects.toThrow(
      'Waiting for Approver to approve first.',
    );
  });

  it.each(['DV', 'CV'] as const)('approves %s with the identifier emitted by the approval list', async (kind) => {
    if (kind === 'DV') jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValueOnce('DV000002');
    const { service, tx, sourceDelegate, pending, settlement } = paymentApprovalService(kind);
    tx.approvalTransaction.findFirst
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({ ...pending, status: 'Approved', approvers: [{ ...pending.approvers[0], status: 'Approved' }] });
    const result = await service.approveTransaction(
      { id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser,
      kind === 'DV' ? 'DV-2' : '55',
    );
    expect(result.status).toBe('Approved');
    expect(result.id).toBe(kind === 'DV' ? 'DV-2' : '55');
    expect(sourceDelegate.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 7, id: 2n }, data: expect.objectContaining({ status: 'POSTED', postedByUserId: 22 }) }),
    );
    expect(tx.journalEntryHeader.update).toHaveBeenCalledWith({ where: { id: 55n }, data: { status: 'Posted' } });
    expect(settlement.validateLinkedSettlement).toHaveBeenCalledWith(tx, expect.objectContaining({ id: 22 }), kind, 2n);
    if (kind === 'DV') expect(sourceDelegate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 7, deletedAt: null, id: 2n } }));
  });

  it.each(['DV', 'CV', 'RFP'] as const)('replaces the temporary %s number with the official one on final approval', async (kind) => {
    const { service, tx, sourceDelegate, pending } = paymentApprovalService(kind);
    sourceDelegate.findFirst.mockResolvedValue({
      branchUnitId: 2,
      temporaryTransactionNo: `${kind}TMP-000002`,
      transactionNo: `${kind}TMP-000002`,
    });
    tx.approvalTransaction.findFirst
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({ ...pending, status: 'Approved', approvers: [{ ...pending.approvers[0], status: 'Approved' }] });
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockClear();
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValueOnce(`${kind}000011`);

    await service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, kind === 'CV' ? '55' : `${kind}-2`);

    expect(resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(tx, expect.objectContaining({ moduleCode: kind }), expect.anything());
    expect(sourceDelegate.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ temporaryTransactionNo: null, transactionNo: `${kind}000011` }) }),
    );
  });

  it('keeps an already issued DV number on approval instead of allocating another', async () => {
    const { service, tx, sourceDelegate, pending } = paymentApprovalService('DV');
    sourceDelegate.findFirst.mockResolvedValue({ branchUnitId: 2, temporaryTransactionNo: null, transactionNo: 'DV000010' });
    tx.approvalTransaction.findFirst
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({ ...pending, status: 'Approved', approvers: [{ ...pending.approvers[0], status: 'Approved' }] });
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockClear();

    await service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'DV-2');

    expect(resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
    expect(sourceDelegate.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ transactionNo: 'DV000010' }) }));
  });

  it('checks Auto Close after final approval posts the linked liquidation journal', async () => {
    const { service, tx, settlement } = paymentApprovalService('JV');
    await service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, '55');

    expect(settlement.autoCloseAfterLiquidation).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ id: 22 }),
      expect.objectContaining({ branchUnitId: 4, cvId: null, dvId: 31n }),
    );
    expect(tx.journalEntryHeader.update.mock.invocationCallOrder[0]).toBeLessThan(settlement.autoCloseAfterLiquidation.mock.invocationCallOrder[0]);
  });

  it.each(['CV', 'DV', 'AR', 'CR', 'OR'] as const)('rejects final %s approval when the CA settlement no longer reconciles', async (kind) => {
    const { service, settlement } = paymentApprovalService(kind);
    settlement.validateLinkedSettlement.mockRejectedValueOnce(new Error('Settlement document exceeds the remaining Cash Advance balance.'));
    await expect(
      service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, kind === 'DV' ? 'DV:2' : '55'),
    ).rejects.toThrow('exceeds the remaining Cash Advance balance');
    expect(settlement.validateLinkedSettlement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 22 }), kind, 2n);
  });

  it.each(['DV', 'CV'] as const)('disapproves %s with the identifier emitted by the approval list', async (kind) => {
    const { service, tx, sourceDelegate, pending } = paymentApprovalService(kind);
    tx.approvalTransaction.findFirst
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce({ ...pending, status: 'Disapproved' });
    const result = await service.disapproveTransaction(
      { id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser,
      kind === 'DV' ? 'DV:2' : '55',
      {
        remarks: 'Needs correction',
      },
    );
    expect(result.status).toBe('Disapproved');
    expect(sourceDelegate.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DISAPPROVED' }) }));
    expect(tx.journalEntryHeader.update).toHaveBeenCalledWith({ where: { id: 55n }, data: { status: 'Disapproved' } });
  });

  it.each(['DRAFT', 'POSTED', 'CANCELLED', 'DISAPPROVED'])('rejects direct DV approval when the source status is %s', async (status) => {
    const { service, tx } = paymentApprovalService('DV', status);
    await expect(service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'DV:2')).rejects.toThrow(
      'no longer pending approval',
    );
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  it('does not approve a direct DV that is missing or belongs to another company', async () => {
    const { service, sourceDelegate } = paymentApprovalService('DV');
    sourceDelegate.findMany.mockResolvedValue([]);
    await expect(service.approveTransaction({ id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'DV:2')).rejects.toThrow(
      'Approval transaction not found',
    );
    expect(sourceDelegate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 7, deletedAt: null, id: 2n } }));
  });

  it('rejects a direct DV decision from a user outside its approver path', async () => {
    const { service, tx } = paymentApprovalService('DV');
    await expect(service.approveTransaction({ id: 99, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'DV:2')).rejects.toThrow(
      'not a pending approver',
    );
    expect(tx.$transaction).not.toHaveBeenCalled();
  });

  describe('approver access at decision time', () => {
    const approverUser = (permissions: string[]) => ({ id: 22, companyId: 7, role: AppRole.USER, permissions }) as unknown as AuthUser;
    const decide = {
      approve: (service: ApprovalManagementService, user: AuthUser) => service.approveTransaction(user, '55'),
      disapprove: (service: ApprovalManagementService, user: AuthUser) => service.disapproveTransaction(user, '55', { remarks: 'No' }),
      return: (service: ApprovalManagementService, user: AuthUser) => service.returnForRevision(user, '55', { remarks: 'Fix' }),
    };

    function serviceWithModulePermissions() {
      const built = paymentApprovalService('CV');
      const findFirstModule = jest.fn().mockResolvedValue({ permissions: [{ code: 'CV' }] });
      const service = createService(built.tx, { findFirstModule }, true, built.settlement);
      return { ...built, service, findFirstModule };
    }

    it.each(Object.keys(decide) as (keyof typeof decide)[])('rejects %s when the approver role no longer grants Approval Management', async (action) => {
      const { service, tx } = serviceWithModulePermissions();
      await expect(decide[action](service, approverUser(['CV:view']))).rejects.toThrow('You no longer have access to approve CV transactions');
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('rejects approval when the approver lost access to the transaction module', async () => {
      const { service, tx, findFirstModule } = serviceWithModulePermissions();
      await expect(decide.approve(service, approverUser(['AM:view']))).rejects.toThrow('You no longer have access to approve CV transactions');
      expect(findFirstModule).toHaveBeenCalledWith(expect.objectContaining({ where: { code: 'CV' } }));
      expect(tx.$transaction).not.toHaveBeenCalled();
    });

    it('lets an approver with Approval Management and module access decide', async () => {
      const { service, tx, pending } = serviceWithModulePermissions();
      tx.approvalTransaction.findFirst
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce({ ...pending, status: 'Approved', approvers: [{ ...pending.approvers[0], status: 'Approved' }] });
      await expect(decide.approve(service, approverUser(['AM:view', 'CV:create']))).resolves.toEqual(expect.objectContaining({ status: 'Approved' }));
    });
  });

  function employeeApprovalService(remainingApprover = false, approvalAmountEnabled = true) {
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      cashAdvance: {
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 4 }),
        // One Advance Recipient per Cash Advance: the approved-amount row is the Cash Advance itself.
        findMany: jest.fn().mockResolvedValue([{ id: 50n, amount: new Prisma.Decimal(15000), partyNameSnapshot: 'Jason Castro' }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      approvalTransaction: { update: jest.fn() },
      approvalTransactionApprover: { update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = createService(prisma, {}, approvalAmountEnabled);
    jest.spyOn(service as never, 'getApprovalContextForAction').mockResolvedValue({
      amount: new Prisma.Decimal(15000),
      header: { referenceType: 'CA', referenceId: 50n },
      displayReferenceNo: 'CA000002',
      progress: {
        id: 'approval-ca',
        approvers: [{ userId: 22, sequence: 1, status: 'Pending' }, ...(remainingApprover ? [{ userId: 31, sequence: 2, status: 'Pending' }] : [])],
      },
      rule: createApprovalRule({ ruleType: 'default' }),
    } as never);
    const sync = jest.spyOn(service as never, 'syncApprovedSourceTransaction').mockResolvedValue(undefined as never);
    jest.spyOn(service as never, 'mapUpdatedApprovalTransaction').mockResolvedValue({} as never);
    return { service, prisma, sync };
  }

  it('uses the requested amount when Approval of Amount is disabled', async () => {
    const { service, prisma } = employeeApprovalService(false, false);
    await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50');
    expect(prisma.cashAdvance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 50n, companyId: 7, deletedAt: null } }));
    expect(prisma.cashAdvance.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { approvedAmount: new Prisma.Decimal(15000) } }));
  });

  it('requires the approver to acknowledge a Cash Advance submitted above a limit', async () => {
    const { service, prisma } = employeeApprovalService(false, false);
    prisma.cashAdvance.findFirst.mockResolvedValue({
      branchUnitId: 4,
      limitEvaluation: { flagged: true, result: 'EXCEEDS_BOTH', employee: { excess: '1000.00' }, type: { excess: '4000.00' } },
    });

    await expect(service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50')).rejects.toThrow(
      'acknowledge the limit exception',
    );
    expect(prisma.cashAdvance.updateMany).not.toHaveBeenCalled();

    await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
      limitExceptionAcknowledged: true,
    });
    expect(prisma.cashAdvance.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { approvedAmount: new Prisma.Decimal(15000) } }));
  });

  it('does not ask for acknowledgement when the Cash Advance was within limits', async () => {
    const { service, prisma } = employeeApprovalService(false, false);
    prisma.cashAdvance.findFirst.mockResolvedValue({ branchUnitId: 4, limitEvaluation: { flagged: false, result: 'WITHIN_LIMITS' } });
    await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50');
    expect(prisma.cashAdvance.updateMany).toHaveBeenCalled();
  });

  it('rejects manually submitted amounts when Approval of Amount is disabled', async () => {
    const { service, prisma } = employeeApprovalService(false, false);
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
        cashAdvanceRows: [{ detailId: '50', approvedAmount: '1' }],
      }),
    ).rejects.toThrow('Approval of Amount is disabled');
    expect(prisma.cashAdvance.updateMany).not.toHaveBeenCalled();
  });

  it.each([false, true])('saves an explicit approved amount below the request (remaining approver: %s)', async (remainingApprover) => {
    const { service, prisma, sync } = employeeApprovalService(remainingApprover);
    await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
      cashAdvanceRows: [{ detailId: '50', approvedAmount: '5000' }],
    });
    expect(prisma.cashAdvance.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { approvedAmount: new Prisma.Decimal(5000) } }));
    expect(prisma.approvalTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: remainingApprover ? 'For Approval' : 'Approved' } }),
    );
    expect(sync).toHaveBeenCalledTimes(remainingApprover ? 0 : 1);
  });

  it.each([
    [[]],
    [
      [
        { detailId: '50', approvedAmount: '5000' },
        { detailId: '50', approvedAmount: '5000' },
      ],
    ],
    [[{ detailId: '999', approvedAmount: '5000' }]],
  ])('rejects missing, duplicate or foreign rows: %j', async (cashAdvanceRows) => {
    const { service, prisma } = employeeApprovalService();
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', { cashAdvanceRows }),
    ).rejects.toThrow(/every (Cash Advance )?employee row/);
    expect(prisma.cashAdvance.updateMany).not.toHaveBeenCalled();
  });

  it.each(['15000.01', '-1', '', '5000.001'])('rejects invalid approval %s and identifies the recipient', async (amount) => {
    const { service, prisma } = employeeApprovalService();
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
        cashAdvanceRows: [{ detailId: '50', approvedAmount: amount }],
      }),
    ).rejects.toThrow('Jason Castro');
    expect(prisma.cashAdvance.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an all-zero approval', async () => {
    const { service } = employeeApprovalService();
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
        cashAdvanceRows: [{ detailId: '50', approvedAmount: '0' }],
      }),
    ).rejects.toThrow('Total Approved Amount must be greater than zero');
  });

  it('rejects a decision without an explicit approved amount', async () => {
    const { service } = employeeApprovalService();
    await expect(service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50')).rejects.toThrow(
      'every Cash Advance employee row',
    );
  });

  it('does not let another user change the approved amount', async () => {
    const { service, prisma } = employeeApprovalService();
    await expect(
      service.approveTransaction({ companyId: 7, id: 99, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
        cashAdvanceRows: [{ detailId: '50', approvedAmount: '5000' }],
      }),
    ).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a stale approver decision before changing the approved amount', async () => {
    const { service, prisma } = employeeApprovalService();
    prisma.approvalTransactionApprover.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', {
        cashAdvanceRows: [{ detailId: '50', approvedAmount: '5000' }],
      }),
    ).rejects.toThrow('already been recorded');
    expect(prisma.cashAdvance.updateMany).not.toHaveBeenCalled();
  });

  it.each(['0', '-1', '5000.01', '3000.001'])('rejects invalid Cash Advance approved amount %s', async (approvedAmount) => {
    const prisma = { $transaction: jest.fn() };
    const service = createService(prisma);
    jest.spyOn(service as never, 'getApprovalContextForAction').mockResolvedValue({
      amount: new Prisma.Decimal(5000),
      header: { referenceType: 'CA' },
      progress: { approvers: [{ userId: 22, sequence: 1, status: 'Pending' }] },
      rule: createApprovalRule({ ruleType: 'default' }),
    } as never);
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', { approvedAmount }),
    ).rejects.toThrow('Enter an Approved Amount for each');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects header-level amounts instead of proportionally allocating employee approvals', async () => {
    const service = createService();
    jest.spyOn(service as never, 'getApprovalContextForAction').mockResolvedValue({
      amount: new Prisma.Decimal(5000),
      header: { referenceType: 'CA' },
      progress: {
        approvers: [
          { userId: 22, sequence: 1, status: 'Pending' },
          { userId: 31, sequence: 2, status: 'Pending' },
        ],
      },
      rule: createApprovalRule({ ruleType: 'amount' }),
    } as never);
    await expect(
      service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA:50', { approvedAmount: '3000' }),
    ).rejects.toThrow('Enter an Approved Amount for each');
  });

  it('marks SQ for approval when an amount rule and approver path match without creating progress on save', async () => {
    const rule = createApprovalRule({
      amount: '1,000',
      id: 'sq-amount-rule',
      moduleName: 'Sales Quotation',
      moduleScope: 'SQ',
      ruleType: 'amount',
    });
    const createProgress = jest.fn();
    const tx = {
      approvalTransaction: { create: createProgress },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
    } as unknown as Prisma.TransactionClient;
    const service = createService();

    const status = await service.resolveSalesQuotationSubmissionStatus(tx, {
      companyId: 7,
      grossAmount: new Prisma.Decimal('2500'),
    });

    expect(status).toBe('FOR_APPROVAL');
    expect(createProgress).not.toHaveBeenCalled();
  });

  it('keeps an SQ in Draft when no active rule matches its amount', async () => {
    const rule = createApprovalRule({
      amount: '5,000',
      amountRule: 'greaterThanOrEqual',
      id: 'sq-high-amount-rule',
      moduleName: 'Sales Quotation',
      moduleScope: 'SQ',
      ruleType: 'amount',
    });
    const createProgress = jest.fn();
    const tx = {
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: createProgress,
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as Prisma.TransactionClient;
    const service = createService();

    const status = await service.resolveSalesQuotationSubmissionStatus(tx, {
      companyId: 7,
      grossAmount: new Prisma.Decimal('2500'),
    });

    expect(status).toBe('DRAFT');
    expect(createProgress).not.toHaveBeenCalled();
  });

  it('lists pending Sales Invoices under the SI approval scope', async () => {
    const invoiceRule = createApprovalRule({
      id: 'si-rule',
      moduleName: 'Sales Invoice',
      moduleScope: 'SI',
      ruleType: 'default',
    });
    const invoice = {
      branchUnitId: 2,
      companyId: 7,
      createdAt: new Date('2026-10-12T08:00:00.000Z'),
      grossAmount: new Prisma.Decimal('2500'),
      id: 55n,
      invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
      remarks: 'Invoice approval',
      status: 'Draft',
      transactionNo: 'SITMP-000001',
    };
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: 'Mara Santos' },
        })),
        createdAt: invoice.createdAt,
        id: 'si-progress-1',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(invoiceRule),
        status: args.data.status,
      }),
    );
    const approvalRuleFindMany = jest.fn().mockResolvedValue([invoiceRule]);
    const prisma = {
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: approvalRuleFindMany },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
      salesInvoice: { findMany: jest.fn().mockResolvedValue([invoice]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalRuleFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ moduleScope: { in: ['SI'] } }) }));
    expect(approvalTransactionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moduleScope: 'SI', referenceNo: 'SALE-55' }) }),
    );
    expect(result.transactions).toEqual([
      expect.objectContaining({
        id: 'SALE-55',
        moduleName: 'Sales Invoice',
        moduleScope: 'SI',
        referenceNo: 'SITMP-000001',
      }),
    ]);
  });

  it('creates approval progress with the first matching ordered amount rule for pending journal headers', async () => {
    const header = {
      branchUnitId: 2,
      companyId: 7,
      createdAt: new Date('2026-09-04T08:00:00.000Z'),
      id: 900n,
      jeno: 15n,
      remarks: 'Monthly service billing',
      referenceId: 5n,
      referenceNo: null,
      referenceType: 'JV',
      status: 'For Approval',
      totalDebit: new Prisma.Decimal('1500'),
      transactionDate: new Date('2026-09-04T00:00:00.000Z'),
    };
    const selectedRule = createApprovalRule({
      amount: '1,000',
      id: 'rule-condition-2',
      routeName: 'Condition 2',
    });
    const fallbackRule = createApprovalRule({
      amount: '',
      id: 'rule-default',
      routeName: 'Otherwise',
      ruleType: 'default',
    });
    const laterMatchingRule = createApprovalRule({
      amount: '1,000',
      id: 'rule-condition-10',
      routeName: 'Condition 10',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: {
            id: approver.userId,
            name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes',
          },
        })),
        createdAt: new Date('2026-09-04T08:01:00.000Z'),
        id: 'approval-progress-1',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(args.data.ruleId === fallbackRule.id ? fallbackRule : selectedRule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([fallbackRule, laterMatchingRule, selectedRule]) },
      approvalTransactionApprover: { deleteMany: jest.fn(), createMany: jest.fn() },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue(undefined),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([header]) },
      journalVoucher: { findMany: jest.fn().mockResolvedValue([{ id: 5n, transactionNo: 'JV-0005' }]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('1500'),
      moduleScope: 'JV',
      referenceNo: 'JV-5',
      ...ruleDetails(selectedRule),
      status: 'For Approval',
      approvers: {
        create: [
          { sequence: 1, status: 'Pending', userId: 22 },
          { sequence: 2, status: 'Pending', userId: 33 },
        ],
      },
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '1500',
        canUpdateStatus: true,
        currentApproverId: 22,
        id: '900',
        moduleName: 'Journal Voucher',
        moduleScope: 'JV',
        referenceNo: 'JV-0005',
        ruleId: 'rule-condition-2',
        ruleName: 'Condition 2',
        status: 'For Approval',
      }),
    ]);

    const waitingApprover = await service.findTransactions({ companyId: 7, id: 33 } as AuthUser);
    expect(waitingApprover.transactions).toEqual([]);

    const personalInbox = await service.findTransactions({ companyId: 7, id: 33 } as AuthUser, true);
    expect(personalInbox.canMonitorAll).toBe(false);
    expect(personalInbox.transactions).toEqual([]);
    expect(prisma.approvalTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ approvers: { some: { userId: 33, status: { in: ['Approved', 'Disapproved', 'Returned for Revision'] } } } }),
      }),
    );

    const monitor = await service.findTransactions({ companyId: 7, id: 99, role: AppRole.SUPER_ADMIN } as AuthUser, true);
    expect(monitor.canMonitorAll).toBe(true);
    expect(monitor.transactions).toEqual([expect.objectContaining({ id: '900', canUpdateStatus: false })]);

    const createdProgress = await approvalTransactionCreate.mock.results[0]?.value;
    prisma.approvalTransaction.findFirst.mockResolvedValue({
      ...createdProgress,
      approvers: createdProgress.approvers.map((approver: { userId: number; status: string }) =>
        approver.userId === 22 ? { ...approver, status: 'Approved' } : approver,
      ),
    });
    const nextApprover = await service.findTransactions({ companyId: 7, id: 33 } as AuthUser);
    expect(nextApprover.transactions).toEqual([expect.objectContaining({ id: '900', canUpdateStatus: true, currentApproverId: 33 })]);

    // Saving the workflow deleted the rule of this record: history stays, and a pending record restarts under the new rule.
    const orphaned = { ...createdProgress, ruleId: null };
    prisma.approvalTransaction.findMany.mockResolvedValue([{ ...orphaned, status: 'Approved', updatedAt: new Date('2026-09-05T00:00:00.000Z') }]);
    const afterSave = await service.findTransactions({ companyId: 7, id: 99, role: AppRole.SUPER_ADMIN } as AuthUser, true);
    expect(afterSave.historyTransactions).toEqual([
      expect.objectContaining({
        ruleId: 'deleted:Condition 2',
        ruleName: 'Condition 2',
        moduleName: 'Journal Voucher',
        isSequential: true,
        status: 'Approved',
      }),
    ]);
    expect(prisma.approvalTransactionApprover.deleteMany).not.toHaveBeenCalled();
    prisma.approvalTransaction.findFirst.mockResolvedValue(orphaned);
    await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);
    expect(prisma.approvalTransaction.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { amount: header.totalDebit, ...ruleDetails(selectedRule), status: 'For Approval' } }),
    );
    expect(prisma.approvalTransactionApprover.deleteMany).toHaveBeenCalledWith({ where: { transactionId: 'approval-progress-1' } });
    expect(prisma.approvalTransactionApprover.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: 22, status: 'Pending' }), expect.objectContaining({ userId: 33, status: 'Pending' })],
    });

    fallbackRule.approverSetup.type = 'Level-based';
    prisma.approvalRule.findMany.mockResolvedValue([fallbackRule]);
    prisma.approvalTransaction.findFirst.mockResolvedValue(null);
    const waitingLevelApprover = await service.findTransactions({ companyId: 7, id: 33 } as AuthUser);
    expect(waitingLevelApprover.transactions).toEqual([]);
    const firstLevelApprover = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);
    expect(firstLevelApprover.transactions).toEqual([expect.objectContaining({ id: '900', canUpdateStatus: true, isSequential: true })]);

    fallbackRule.approverSetup.type = 'No condition';
    const parallelApprover = await service.findTransactions({ companyId: 7, id: 33 } as AuthUser);
    expect(parallelApprover.transactions).toEqual([expect.objectContaining({ id: '900', canUpdateStatus: true, isSequential: false })]);
  });

  it.each(['Draft', 'For Approval'])('includes %s Billing journals in approval transactions with the Billing number', async (status) => {
    const header = {
      branchUnitId: 2,
      companyId: 7,
      createdAt: new Date('2026-10-06T08:00:00.000Z'),
      id: 901n,
      jeno: 16n,
      remarks: 'October billing',
      referenceId: 42n,
      referenceNo: null,
      referenceType: 'BILL',
      status,
      totalDebit: new Prisma.Decimal('4435.2'),
      transactionDate: new Date('2026-10-06T00:00:00.000Z'),
    };
    const billingRule = createApprovalRule({
      id: 'billing-rule',
      moduleName: 'Billing',
      moduleScope: 'B',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: 'Mara Santos' },
        })),
        createdAt: new Date('2026-10-06T08:01:00.000Z'),
        id: 'billing-approval-progress',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(billingRule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([billingRule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      billing: { findMany: jest.fn().mockResolvedValue([{ id: 42n, transactionNo: 'B-TMP-000001' }]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntryHeader: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            header,
            { ...header, id: 902n, referenceId: 40n, totalDebit: new Prisma.Decimal('27126.4') },
            { ...header, id: 903n, referenceId: 41n, totalDebit: new Prisma.Decimal('160410.1') },
          ]),
      },
      journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(prisma.journalEntryHeader.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: [{ status: 'For Approval' }, { referenceType: 'BILL', status: 'Draft' }] }),
      }),
    );
    expect(prisma.approvalRule.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ moduleScope: { in: ['B'] } }) }));
    expect(approvalTransactionCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ moduleScope: 'B' }) }));
    expect(approvalTransactionCreate).toHaveBeenCalledTimes(1);
    expect(result.transactions).toEqual([
      expect.objectContaining({
        id: '901',
        moduleName: 'Billing',
        moduleScope: 'B',
        referenceNo: 'B-TMP-000001',
      }),
    ]);
  });

  it('rejects approval of a Billing journal whose Billing record no longer exists', async () => {
    const prisma = {
      billing: { findFirst: jest.fn().mockResolvedValue(null) },
      journalEntryHeader: {
        findFirst: jest.fn().mockResolvedValue({
          companyId: 7,
          id: 54n,
          referenceId: 2n,
          referenceType: 'BILL',
          status: 'Draft',
        }),
      },
    } as any;
    const service = createService(prisma);

    await expect(service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, '54')).rejects.toThrow(
      'Billing record is no longer pending approval.',
    );
  });

  it('uses cash and disbursement voucher numbers as approval transaction references', async () => {
    const cvHeader = {
      branchUnitId: 1,
      companyId: 7,
      createdAt: new Date('2026-09-11T05:29:00.000Z'),
      id: 901n,
      jeno: 3n,
      remarks: 'Cash voucher approval',
      referenceId: 6n,
      referenceNo: null,
      referenceType: 'CV',
      status: 'For Approval',
      totalDebit: new Prisma.Decimal('300'),
      transactionDate: new Date('2026-09-11T00:00:00.000Z'),
    };
    const cvRule = createApprovalRule({
      id: 'rule-cv',
      moduleName: 'Cash Voucher',
      moduleScope: 'CV',
      routeName: 'Department Review',
      ruleType: 'default',
    });
    const dvRule = createApprovalRule({
      id: 'rule-dv',
      moduleName: 'Disbursement Voucher',
      moduleScope: 'DV',
      routeName: 'Department Review',
      ruleType: 'default',
    });
    const rulesById = new Map<string, ApprovalRulePayload>([
      [cvRule.id, cvRule],
      [dvRule.id, dvRule],
    ]);
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) => {
      const rule = rulesById.get(args.data.ruleId)!;

      return Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: {
            id: approver.userId,
            name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes',
          },
        })),
        createdAt: new Date('2026-09-11T05:30:00.000Z'),
        id: `approval-progress-${args.data.moduleScope}`,
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      });
    });
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([cvRule, dvRule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([{ id: 6n, transactionNo: 'CV-000003' }]) },
      disbursementVoucher: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('1000'),
            branchUnitId: 2,
            companyId: 7,
            createdAt: new Date('2026-09-04T08:00:00.000Z'),
            id: 8n,
            remarks: 'Disbursement',
            documentDate: new Date('2026-09-04T00:00:00.000Z'),
            transactionNo: 'DV-000004',
          },
        ]),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([cvHeader]) },
      journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(result.transactions).toEqual([
      expect.objectContaining({
        id: '901',
        moduleScope: 'CV',
        referenceNo: 'CV-000003',
      }),
      expect.objectContaining({
        id: 'DV-8',
        moduleScope: 'DV',
        referenceNo: 'DV-000004',
      }),
    ]);
    const cvCreateArg = approvalTransactionCreate.mock.calls.find(([args]) => args.data.moduleScope === 'CV')?.[0];
    const dvCreateArg = approvalTransactionCreate.mock.calls.find(([args]) => args.data.moduleScope === 'DV')?.[0];

    expect(cvCreateArg?.data.referenceNo).toBe('CV-6');
    expect(dvCreateArg?.data.referenceNo).toBe('DV-8');
    expect(prisma.disbursementVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'FOR_APPROVAL' }),
      }),
    );
  });

  it('lists petty cash vouchers for approval without a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-pcv',
      moduleName: 'Petty Cash Voucher',
      moduleScope: 'PCV',
      routeName: 'Petty Cash Review',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes' },
        })),
        createdAt: new Date('2026-09-14T08:01:00.000Z'),
        id: 'approval-progress-pcv',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('825.50'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 45n,
            remarks: 'Office supplies',
            status: 'FOR_APPROVAL',
            transactionNo: 'PCV-000045',
          },
        ]),
      },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('825.5'),
      moduleScope: 'PCV',
      referenceNo: 'PCV-45',
      ruleId: 'rule-pcv',
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '825.5',
        id: 'PCV-45',
        moduleName: 'Petty Cash Voucher',
        moduleScope: 'PCV',
        referenceId: '45',
        referenceNo: 'PCV-000045',
      }),
    ]);
  });

  it('approves a direct petty cash voucher without updating a journal entry header', async () => {
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValueOnce('PCV-000045');
    const rule = createApprovalRule({
      id: 'rule-pcv',
      moduleName: 'Petty Cash Voucher',
      moduleScope: 'PCV',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Management Review',
      },
    });
    const source = {
      amount: new Prisma.Decimal('825.50'),
      branchUnitId: null,
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 45n,
      remarks: 'Office supplies',
      status: 'FOR_APPROVAL',
      transactionNo: 'PCV-000045',
    };
    const pendingProgress = {
      amount: source.amount,
      approvers: [
        {
          approvedAt: null,
          remarks: null,
          sequence: 1,
          status: 'Pending',
          user: { id: 22, name: 'Mara Santos' },
          userId: 22,
        },
      ],
      createdAt: source.createdAt,
      id: 'approval-progress-pcv',
      moduleScope: 'PCV',
      referenceNo: 'PCV-45',
      ...ruleDetails(rule),
      status: 'For Approval',
    };
    const approvedProgress = {
      ...pendingProgress,
      approvers: [{ ...pendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), status: 'Approved' }],
      status: 'Approved',
    };
    const journalEntryUpdate = jest.fn();
    const pettyCashVoucherUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(approvedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
      journalEntryHeader: { update: journalEntryUpdate },
      pettyCashVoucher: {
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 2 }),
        findMany: jest.fn().mockResolvedValue([source]),
        updateMany: pettyCashVoucherUpdate,
      },
    } as any;
    const service = createService(prisma);

    const result = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PCV:45');

    const [updateArgs] = pettyCashVoucherUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 45n });
    expect(updateArgs?.data.status).toBe('APPROVED');
    expect(updateArgs?.data.postedByUserId).toBe(22);
    expect(updateArgs?.data.transactionNo).toBe('PCV-000045');
    expect(updateArgs?.data.temporaryTransactionNo).toBeNull();
    expect(prisma.pettyCashVoucher.findFirst).toHaveBeenCalledWith({ where: { companyId: 7, id: 45n }, select: { branchUnitId: true } });
    expect(resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ branchUnitId: 2, companyId: 7, moduleCode: 'PCV' }),
      expect.anything(),
    );
    expect(journalEntryUpdate).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'PCV-45', status: 'Approved' }));
  });

  it('lists petty cash replenishments for approval without a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-pcr',
      moduleName: 'Petty Cash Replenishment',
      moduleScope: 'PCR',
      routeName: 'Petty Cash Replenishment Review',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes' },
        })),
        createdAt: new Date('2026-09-14T08:01:00.000Z'),
        id: 'approval-progress-pcr',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('1500.00'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 88n,
            remarks: 'Replenishment for week 37',
            status: 'FOR_APPROVAL',
            transactionNo: 'PCR-000088',
          },
        ]),
      },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('1500'),
      moduleScope: 'PCR',
      referenceNo: 'PCR-88',
      ruleId: 'rule-pcr',
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '1500',
        id: 'PCR-88',
        moduleName: 'Petty Cash Replenishment',
        moduleScope: 'PCR',
        referenceId: '88',
        referenceNo: 'PCR-000088',
      }),
    ]);
  });

  it('approves a direct petty cash replenishment without updating a journal entry header', async () => {
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValueOnce('PCR-000088');
    const rule = createApprovalRule({
      id: 'rule-pcr',
      moduleName: 'Petty Cash Replenishment',
      moduleScope: 'PCR',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Management Review',
      },
    });
    const source = {
      amount: new Prisma.Decimal('1500.00'),
      branchUnitId: null,
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 88n,
      remarks: 'Replenishment for week 37',
      status: 'FOR_APPROVAL',
      transactionNo: 'PCR-000088',
    };
    const pendingProgress = {
      amount: source.amount,
      approvers: [
        {
          approvedAt: null,
          remarks: null,
          sequence: 1,
          status: 'Pending',
          user: { id: 22, name: 'Mara Santos' },
          userId: 22,
        },
      ],
      createdAt: source.createdAt,
      id: 'approval-progress-pcr',
      moduleScope: 'PCR',
      referenceNo: 'PCR-88',
      ...ruleDetails(rule),
      status: 'For Approval',
    };
    const approvedProgress = {
      ...pendingProgress,
      approvers: [{ ...pendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), status: 'Approved' }],
      status: 'Approved',
    };
    const journalEntryUpdate = jest.fn();
    const pettyCashReplenishmentUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(approvedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
      journalEntryHeader: { update: journalEntryUpdate },
      pettyCashReplenishment: {
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 2 }),
        findMany: jest.fn().mockResolvedValue([source]),
        updateMany: pettyCashReplenishmentUpdate,
      },
    } as any;
    const service = createService(prisma);

    const result = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PCR-88');

    const [updateArgs] = pettyCashReplenishmentUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 88n });
    expect(updateArgs?.data.status).toBe('APPROVED');
    expect(updateArgs?.data.postedByUserId).toBe(22);
    expect(updateArgs?.data.approvedByUserId).toBe(22);
    expect(updateArgs?.data.transactionNo).toBe('PCR-000088');
    expect(updateArgs?.data.temporaryTransactionNo).toBeNull();
    expect(prisma.pettyCashReplenishment.findFirst).toHaveBeenCalledWith({ where: { companyId: 7, id: 88n }, select: { branchUnitId: true } });
    expect(resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ branchUnitId: 2, companyId: 7, moduleCode: 'PCR' }),
      expect.anything(),
    );
    expect(journalEntryUpdate).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'PCR-88', status: 'Approved' }));
  });

  it('disapproves a direct petty cash replenishment without updating a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-pcr',
      moduleName: 'Petty Cash Replenishment',
      moduleScope: 'PCR',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Management Review',
      },
    });
    const source = {
      amount: new Prisma.Decimal('1500.00'),
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 88n,
      remarks: 'Replenishment for week 37',
      status: 'FOR_APPROVAL',
      transactionNo: 'PCR-000088',
    };
    const pendingProgress = {
      amount: source.amount,
      approvers: [
        {
          approvedAt: null,
          remarks: null,
          sequence: 1,
          status: 'Pending',
          user: { id: 22, name: 'Mara Santos' },
          userId: 22,
        },
      ],
      createdAt: source.createdAt,
      id: 'approval-progress-pcr',
      moduleScope: 'PCR',
      referenceNo: 'PCR-88',
      ...ruleDetails(rule),
      status: 'For Approval',
    };
    const disapprovedProgress = {
      ...pendingProgress,
      approvers: [{ ...pendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), remarks: 'Incomplete receipts', status: 'Disapproved' }],
      status: 'Disapproved',
    };
    const journalEntryUpdate = jest.fn();
    const pettyCashReplenishmentUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(disapprovedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
      journalEntryHeader: { update: journalEntryUpdate },
      pettyCashReplenishment: {
        findMany: jest.fn().mockResolvedValue([source]),
        updateMany: pettyCashReplenishmentUpdate,
      },
    } as any;
    const service = createService(prisma);

    const result = await service.disapproveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PCR-88', {
      remarks: 'Incomplete receipts',
    });

    const [updateArgs] = pettyCashReplenishmentUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 88n });
    expect(updateArgs?.data.status).toBe('DISAPPROVED');
    expect(updateArgs?.data.disapprovedByUserId).toBe(22);
    expect(journalEntryUpdate).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'PCR-88', status: 'Disapproved' }));
  });

  describe('PCF/RF Count Sheet', () => {
    const rule = createApprovalRule({
      id: 'rule-prcs',
      moduleName: 'PCF/RF Count Sheet',
      moduleScope: 'PRCS',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Treasury Review',
      },
    });
    const sheet = {
      authorizedFundAmount: new Prisma.Decimal('5000.00'),
      branchUnitId: 3,
      companyId: 7,
      countDate: new Date('2026-11-22T00:00:00.000Z'),
      createdAt: new Date('2026-11-22T08:00:00.000Z'),
      id: 31n,
      remarks: null,
      sheetNo: 'PRCS000031',
      status: 'FOR_APPROVAL',
    };
    const pendingProgress = {
      amount: sheet.authorizedFundAmount,
      approvers: [{ approvedAt: null, remarks: null, sequence: 1, status: 'Pending', user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      createdAt: sheet.createdAt,
      id: 'approval-progress-prcs',
      moduleScope: 'PRCS',
      referenceNo: 'PRCS-31',
      ...ruleDetails(rule),
      status: 'For Approval',
    };

    function prismaFor(source: object, finalProgress: object) {
      const countSheetUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
        void args;
        return Promise.resolve({ count: 1 });
      });
      const journalEntryUpdate = jest.fn();
      const prisma = {
        $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
        auditLog: { create: jest.fn().mockResolvedValue(undefined) },
        accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
        approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
        approvalTransaction: {
          findFirst: jest.fn().mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(pendingProgress).mockResolvedValueOnce(finalProgress),
          update: jest.fn().mockResolvedValue(undefined),
        },
        approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
        journalEntryHeader: { update: journalEntryUpdate },
        pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([source]), updateMany: countSheetUpdate },
      } as any;
      return { prisma, countSheetUpdate, journalEntryUpdate };
    }

    it('lists submitted count sheets under the PRCS scope with the authorized fund as the amount', async () => {
      const { prisma } = prismaFor(sheet, pendingProgress);
      const approvalTransactionCreate = jest.fn().mockResolvedValue(pendingProgress);
      Object.assign(prisma, {
        advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
        approvalTransaction: { create: approvalTransactionCreate, findFirst: jest.fn().mockResolvedValue(null) },
        cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
        journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
        pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
        pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
        revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
        revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
        requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      });
      const service = createService(prisma);

      const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

      expect(prisma.pcfRfCountSheet.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 7, deletedAt: null, status: 'FOR_APPROVAL' } }),
      );
      expect(approvalTransactionCreate).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ moduleScope: 'PRCS', referenceNo: 'PRCS-31' }) }),
      );
      expect(result.transactions).toEqual([expect.objectContaining({ id: 'PRCS-31', referenceNo: 'PRCS000031' })]);
    });

    it('approves a count sheet to APPROVED without posting or touching a journal', async () => {
      const approvedProgress = {
        ...pendingProgress,
        approvers: [{ ...pendingProgress.approvers[0], approvedAt: new Date('2026-11-22T09:00:00.000Z'), status: 'Approved' }],
        status: 'Approved',
      };
      const { prisma, countSheetUpdate, journalEntryUpdate } = prismaFor(sheet, approvedProgress);
      const service = createService(prisma);

      const result = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PRCS:31');

      const [updateArgs] = countSheetUpdate.mock.calls[0] ?? [];
      expect(updateArgs?.where).toEqual({ companyId: 7, id: 31n });
      expect(updateArgs?.data).toEqual(expect.objectContaining({ status: 'APPROVED', approvedByUserId: 22 }));
      expect(updateArgs?.data).not.toHaveProperty('postedAt');
      expect(updateArgs?.data).not.toHaveProperty('sheetNo');
      expect(journalEntryUpdate).not.toHaveBeenCalled();
      expect(result).toEqual(expect.objectContaining({ id: 'PRCS-31', status: 'Approved' }));
    });

    it('disapproves a count sheet', async () => {
      const disapprovedProgress = {
        ...pendingProgress,
        approvers: [{ ...pendingProgress.approvers[0], approvedAt: new Date('2026-11-22T09:00:00.000Z'), remarks: 'Recount', status: 'Disapproved' }],
        status: 'Disapproved',
      };
      const { prisma, countSheetUpdate } = prismaFor(sheet, disapprovedProgress);
      const service = createService(prisma);

      await service.disapproveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PRCS-31', {
        remarks: 'Recount',
      });

      const [updateArgs] = countSheetUpdate.mock.calls[0] ?? [];
      expect(updateArgs?.data).toEqual(expect.objectContaining({ status: 'DISAPPROVED', disapprovedByUserId: 22 }));
    });

    it('refuses to act on a count sheet that was recalled to Draft', async () => {
      const { prisma, countSheetUpdate } = prismaFor({ ...sheet, status: 'DRAFT' }, pendingProgress);
      const service = createService(prisma);

      await expect(
        service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'PRCS:31'),
      ).rejects.toThrow('no longer pending approval');
      expect(countSheetUpdate).not.toHaveBeenCalled();
    });
  });

  it('lists revolving funds for approval without a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-rf',
      moduleName: 'Revolving Fund',
      moduleScope: 'RF',
      routeName: 'Revolving Fund Review',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes' },
        })),
        createdAt: new Date('2026-09-14T08:01:00.000Z'),
        id: 'approval-progress-rf',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('5000.00'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 12n,
            remarks: 'Revolving fund replenishment batch 1',
            status: 'FOR_APPROVAL',
            transactionNo: 'RF-000012',
          },
        ]),
      },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('5000'),
      moduleScope: 'RF',
      referenceNo: 'RF-12',
      ruleId: 'rule-rf',
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '5000',
        id: 'RF-12',
        moduleName: 'Revolving Fund',
        moduleScope: 'RF',
        referenceId: '12',
        referenceNo: 'RF-000012',
      }),
    ]);
  });

  it('lists requests for payment for approval without a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-rfp',
      moduleName: 'Request for Payment',
      moduleScope: 'RFP',
      routeName: 'Request for Payment Review',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes' },
        })),
        createdAt: new Date('2026-09-14T08:01:00.000Z'),
        id: 'approval-progress-rfp',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('5000.00'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 12n,
            remarks: 'Supplier payment request',
            status: 'FOR_APPROVAL',
            transactionNo: 'RFP-000012',
          },
        ]),
      },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('5000'),
      moduleScope: 'RFP',
      referenceNo: 'RFP-12',
      ruleId: 'rule-rfp',
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '5000',
        id: 'RFP-12',
        moduleName: 'Request for Payment',
        moduleScope: 'RFP',
        referenceId: '12',
        referenceNo: 'RFP-000012',
      }),
    ]);
  });

  it('approves a direct revolving fund and advances to supplier without creating a journal entry', async () => {
    const approverSetup = {
      approverCondition: 'All approvers',
      approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      id: 'setup-1',
      level: 1,
      levelName: 'Management Review',
    };
    const rfRule = createApprovalRule({
      approverSetup,
      id: 'rule-rf',
      moduleName: 'Revolving Fund',
      moduleScope: 'RF',
      ruleType: 'default',
    });
    const atsRule = createApprovalRule({
      approverSetup,
      id: 'rule-ats',
      moduleName: 'Advances to Suppliers',
      moduleScope: 'ATS',
      ruleType: 'default',
    });
    const rfSource = {
      amount: new Prisma.Decimal('5000.00'),
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 12n,
      remarks: 'Revolving fund',
      status: 'FOR_APPROVAL',
      transactionNo: 'RF-000012',
    };
    const atsSource = {
      amount: new Prisma.Decimal('7500.00'),
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 34n,
      remarks: 'Supplier advance',
      status: 'FOR_APPROVAL',
      transactionNo: 'ATS-000034',
    };
    const rfPendingProgress = {
      amount: rfSource.amount,
      approvers: [{ approvedAt: null, remarks: null, sequence: 1, status: 'Pending', user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      createdAt: rfSource.createdAt,
      id: 'approval-progress-rf',
      moduleScope: 'RF',
      referenceNo: 'RF-12',
      ...ruleDetails(rfRule),
      status: 'For Approval',
    };
    const rfApprovedProgress = {
      ...rfPendingProgress,
      approvers: [{ ...rfPendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), status: 'Approved' }],
      status: 'Approved',
    };
    const atsPendingProgress = {
      amount: atsSource.amount,
      approvers: [{ approvedAt: null, remarks: null, sequence: 1, status: 'Pending', user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      createdAt: atsSource.createdAt,
      id: 'approval-progress-ats',
      moduleScope: 'ATS',
      referenceNo: 'ATS-34',
      ...ruleDetails(atsRule),
      status: 'For Approval',
    };
    const atsApprovedProgress = {
      ...atsPendingProgress,
      approvers: [{ ...atsPendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), status: 'Approved' }],
      status: 'Approved',
    };

    const journalEntryUpdate = jest.fn();
    const revolvingFundUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });
    const advanceToSupplierUpdate = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; id: bigint } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });

    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: {
        findMany: jest.fn().mockResolvedValue([atsSource]),
        updateMany: advanceToSupplierUpdate,
      },
      approvalRule: {
        findMany: jest.fn().mockImplementation((args: { where: { moduleScope: { in: string[] } } }) => {
          if (args.where?.moduleScope?.in?.includes('RF')) return Promise.resolve([rfRule]);
          if (args.where?.moduleScope?.in?.includes('ATS')) return Promise.resolve([atsRule]);
          return Promise.resolve([]);
        }),
      },
      approvalTransaction: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(rfPendingProgress)
          .mockResolvedValueOnce(rfPendingProgress)
          .mockResolvedValueOnce(rfApprovedProgress)
          .mockResolvedValueOnce(atsPendingProgress)
          .mockResolvedValueOnce(atsPendingProgress)
          .mockResolvedValueOnce(atsApprovedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: {
        createMany: jest.fn().mockResolvedValue(undefined),
        deleteMany: jest.fn().mockResolvedValue(undefined),
        update: jest.fn().mockResolvedValue(undefined),
      },
      journalEntryHeader: { update: journalEntryUpdate },
      revolvingFund: {
        findMany: jest.fn().mockResolvedValue([rfSource]),
        updateMany: revolvingFundUpdate,
      },
    } as any;
    const service = createService(prisma);

    const rfResult = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'RF-12');
    const [rfUpdateArgs] = revolvingFundUpdate.mock.calls[0] ?? [];
    expect(rfUpdateArgs?.where).toEqual({ companyId: 7, id: 12n });
    expect(rfUpdateArgs?.data.status).toBe('APPROVED');
    expect(rfUpdateArgs?.data.postedByUserId).toBe(22);
    expect(rfResult).toEqual(expect.objectContaining({ id: 'RF-12', status: 'Approved' }));

    const atsResult = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'ATS-34');
    const [atsUpdateArgs] = advanceToSupplierUpdate.mock.calls[0] ?? [];
    expect(atsUpdateArgs?.where).toEqual({ companyId: 7, id: 34n });
    expect(atsUpdateArgs?.data.status).toBe('POSTED');
    expect(atsUpdateArgs?.data.postedByUserId).toBe(22);
    expect(atsResult).toEqual(expect.objectContaining({ id: 'ATS-34', status: 'Approved' }));
    expect(journalEntryUpdate).not.toHaveBeenCalled();
  });

  it('lists cash advances for approval grouped by batch without a journal entry header', async () => {
    const rule = createApprovalRule({
      id: 'rule-ca',
      moduleName: 'Cash Advance',
      moduleScope: 'CA',
      routeName: 'Cash Advance Review',
      ruleType: 'default',
    });
    const approvalTransactionCreate = jest.fn((args: ApprovalTransactionCreateArgs) =>
      Promise.resolve({
        amount: args.data.amount,
        approvers: args.data.approvers.create.map((approver) => ({
          ...approver,
          approvedAt: null,
          remarks: null,
          user: { id: approver.userId, name: approver.userId === 22 ? 'Mara Santos' : 'Nico Reyes' },
        })),
        createdAt: new Date('2026-09-14T08:01:00.000Z'),
        id: 'approval-progress-ca',
        moduleScope: args.data.moduleScope,
        referenceNo: args.data.referenceNo,
        ...ruleDetails(rule),
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: {
        findMany: jest.fn().mockResolvedValue([
          {
            amount: new Prisma.Decimal('2000.00'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 50n,
            remarks: 'Travel expense advance',
            status: 'FOR_APPROVAL',
            transactionNo: 'CA-000001-L001',
          },
          {
            amount: new Prisma.Decimal('1500.00'),
            companyId: 7,
            createdAt: new Date('2026-09-14T08:00:00.000Z'),
            documentDate: new Date('2026-09-14T00:00:00.000Z'),
            id: 51n,
            remarks: 'Travel expense advance',
            status: 'FOR_APPROVAL',
            transactionNo: 'CA-000001-L002',
          },
        ]),
      },
      approvalRule: { findMany: jest.fn().mockResolvedValue([rule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      requestForPayment: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('3500'),
      moduleScope: 'CA',
      referenceNo: 'CA-50',
      ruleId: 'rule-ca',
    });
    expect(result.transactions).toEqual([
      expect.objectContaining({
        amount: '3500',
        id: 'CA-50',
        moduleName: 'Cash Advance',
        moduleScope: 'CA',
        referenceId: '50',
        referenceNo: 'CA-000001',
      }),
    ]);
  });

  it.each(['5000.00', '3000.00'])('approves a Cash Advance row for %s and preserves the request', async (approvedAmount) => {
    const caRule = createApprovalRule({
      id: 'rule-ca',
      moduleName: 'Cash Advance',
      moduleScope: 'CA',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Management Review',
      },
    });
    const caSource = {
      amount: new Prisma.Decimal('5000.00'),
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 50n,
      remarks: 'Travel expense advance',
      status: 'FOR_APPROVAL',
      transactionNo: 'CA-000001',
    };
    const caPendingProgress = {
      amount: new Prisma.Decimal('5000.00'),
      approvers: [{ approvedAt: null, remarks: null, sequence: 1, status: 'Pending', user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      createdAt: caSource.createdAt,
      id: 'approval-progress-ca',
      moduleScope: 'CA',
      referenceNo: 'CA-50',
      ...ruleDetails(caRule),
      status: 'For Approval',
    };
    const caApprovedProgress = {
      ...caPendingProgress,
      approvers: [{ ...caPendingProgress.approvers[0], approvedAt: new Date('2026-09-14T09:00:00.000Z'), status: 'Approved' }],
      status: 'Approved',
    };

    const journalEntryUpdate = jest.fn();
    const cashAdvanceUpdateMany = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; transactionNo: { startsWith: string } } }) => {
      void args;
      return Promise.resolve({ count: 1 });
    });

    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: {
        findFirst: jest.fn().mockResolvedValue({ transactionNo: 'CA-000001' }),
        findMany: jest.fn().mockImplementation((args: { where: { id?: bigint; transactionNo?: { startsWith?: string } } }) => {
          if (args.where?.id) {
            return Promise.resolve([caSource]);
          }
          if (args.where?.transactionNo?.startsWith) {
            return Promise.resolve([{ amount: new Prisma.Decimal('5000.00') }, { amount: new Prisma.Decimal('1500.00') }]);
          }
          return Promise.resolve([]);
        }),
        updateMany: cashAdvanceUpdateMany,
      },
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([caRule]),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caApprovedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      journalEntryHeader: { update: journalEntryUpdate },
    } as any;
    const service = createService(prisma);

    const caResult = await service.approveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA-50', {
      cashAdvanceRows: [{ detailId: '50', approvedAmount }],
    });
    const [caUpdateArgs] = cashAdvanceUpdateMany.mock.calls[1] ?? [];
    expect(caUpdateArgs?.where).toEqual({ companyId: 7, transactionNo: 'CA-000001' });
    expect(caUpdateArgs?.data.status).toBe('POSTED');
    expect(caUpdateArgs?.data.postedByUserId).toBe(22);
    expect(caUpdateArgs?.data.approvedByUserId).toBe(22);
    expect(caResult).toEqual(expect.objectContaining({ id: 'CA-50', status: 'Approved' }));
    expect(journalEntryUpdate).not.toHaveBeenCalled();
    expect((cashAdvanceUpdateMany.mock.calls[0][0].data.approvedAmount as Prisma.Decimal).toFixed(2)).toBe(approvedAmount);
    expect(cashAdvanceUpdateMany.mock.calls[0][0].data).not.toHaveProperty('amount');
  });

  it('disapproves a direct cash advance batch without creating a journal entry', async () => {
    const caRule = createApprovalRule({
      id: 'rule-ca',
      moduleName: 'Cash Advance',
      moduleScope: 'CA',
      ruleType: 'default',
      approverSetup: {
        approverCondition: 'All approvers',
        approvers: [{ sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
        id: 'setup-1',
        level: 1,
        levelName: 'Management Review',
      },
    });
    const caSource = {
      amount: new Prisma.Decimal('2000.00'),
      companyId: 7,
      createdAt: new Date('2026-09-14T08:00:00.000Z'),
      documentDate: new Date('2026-09-14T00:00:00.000Z'),
      id: 50n,
      remarks: 'Travel expense advance',
      status: 'FOR_APPROVAL',
      transactionNo: 'CA-000001-L001',
    };
    const caPendingProgress = {
      amount: new Prisma.Decimal('3500.00'),
      approvers: [{ approvedAt: null, remarks: null, sequence: 1, status: 'Pending', user: { id: 22, name: 'Mara Santos' }, userId: 22 }],
      createdAt: caSource.createdAt,
      id: 'approval-progress-ca',
      moduleScope: 'CA',
      referenceNo: 'CA-50',
      ...ruleDetails(caRule),
      status: 'For Approval',
    };
    const caDisapprovedProgress = {
      ...caPendingProgress,
      approvers: [
        {
          ...caPendingProgress.approvers[0],
          approvedAt: new Date('2026-09-14T09:00:00.000Z'),
          remarks: 'Budget exceeded',
          status: 'Disapproved',
        },
      ],
      status: 'Disapproved',
    };

    const journalEntryUpdate = jest.fn();
    const cashAdvanceUpdateMany = jest.fn((args: { data: Record<string, unknown>; where: { companyId: number; transactionNo: { startsWith: string } } }) => {
      void args;
      return Promise.resolve({ count: 2 });
    });

    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) => callback(prisma)),
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: {
        findFirst: jest.fn().mockResolvedValue({ transactionNo: 'CA-000001-L001' }),
        findMany: jest.fn().mockImplementation((args: { where: { id?: bigint; transactionNo?: { startsWith?: string } } }) => {
          if (args.where?.id) {
            return Promise.resolve([caSource]);
          }
          if (args.where?.transactionNo?.startsWith) {
            return Promise.resolve([{ amount: new Prisma.Decimal('2000.00') }, { amount: new Prisma.Decimal('1500.00') }]);
          }
          return Promise.resolve([]);
        }),
        updateMany: cashAdvanceUpdateMany,
      },
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([caRule]),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caDisapprovedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
      journalEntryHeader: { update: journalEntryUpdate },
    } as any;
    const service = createService(prisma);

    const caResult = await service.disapproveTransaction({ companyId: 7, id: 22, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser, 'CA-50', {
      remarks: 'Budget exceeded',
    });
    const [caDisapproveArgs] = cashAdvanceUpdateMany.mock.calls[0] ?? [];
    expect(caDisapproveArgs?.where).toEqual({ companyId: 7, transactionNo: 'CA-000001' });
    expect(caDisapproveArgs?.data.status).toBe('DISAPPROVED');
    expect(caDisapproveArgs?.data.disapprovedByUserId).toBe(22);
    expect(caResult).toEqual(expect.objectContaining({ id: 'CA-50', status: 'Disapproved' }));
    expect(journalEntryUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['OR', 'officialReceipt'],
    ['CR', 'collectionReceipt'],
    ['AR', 'acknowledgementReceipt'],
    ['PVR', 'provisionalReceipt'],
  ])('clears the submission of a returned %s', async (referenceType, model) => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = createService();
    await service['syncReturnedSourceTransaction'](
      { [model]: { updateMany } },
      { companyId: 7, referenceType, referenceId: 9n, isJournalEntryBacked: false } as never,
      22,
      new Date(),
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: { companyId: 7, id: 9n },
      data: expect.objectContaining({ status: 'DRAFT', submittedAt: null, submittedByUserId: null }),
    });
  });

  describe('realtime signals', () => {
    function realtimeDecisionService(options: { remainingApprover?: boolean; transactionError?: Error } = {}) {
      const events: string[] = [];
      const prisma = {
        $transaction: jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
          if (options.transactionError) throw options.transactionError;
          const result = await callback(prisma);
          events.push('committed');
          return result;
        }),
        $executeRaw: jest.fn().mockResolvedValue(1),
        approvalTransaction: { update: jest.fn() },
        approvalTransactionApprover: { update: jest.fn() },
      };
      const realtime = { emit: jest.fn(() => events.push('emit')) };
      const service = createService(
        prisma,
        { findManyAuditLogs: jest.fn().mockResolvedValue([{ action: 'CREATE', actorUserId: 31 }]) },
        true,
        undefined,
        realtime,
      );
      jest.spyOn(service as never, 'getApprovalContextForAction').mockResolvedValue({
        amount: new Prisma.Decimal(100),
        header: { referenceType: 'PR', referenceId: 9n },
        displayReferenceNo: 'PR000009',
        progress: {
          id: 'approval-pr',
          approvers: [{ userId: 22, sequence: 1, status: 'Pending' }, ...(options.remainingApprover ? [{ userId: 12, sequence: 2, status: 'Pending' }] : [])],
        },
        rule: createApprovalRule({ ruleType: 'default' }),
      } as never);
      for (const sync of ['syncApprovedSourceTransaction', 'syncDisapprovedSourceTransaction', 'syncReturnedSourceTransaction'])
        jest.spyOn(service as never, sync).mockResolvedValue(undefined as never);
      jest.spyOn(service as never, 'mapUpdatedApprovalTransaction').mockResolvedValue({} as never);
      return { service, realtime, events };
    }
    const approver = { id: 22, companyId: 7, role: AppRole.ADMIN, membershipStatus: 'ACTIVE' } as AuthUser;

    it('emits requester and company signals only after the completing approval commits', async () => {
      const { service, realtime, events } = realtimeDecisionService();
      await service.approveTransaction(approver, 'PR:9');
      expect(realtime.emit).toHaveBeenCalledWith('user:31', 'notifications.changed', { source: 'approval' });
      expect(realtime.emit).toHaveBeenCalledWith('company:7', 'approvals.changed', { moduleScope: 'PR' });
      expect(events).toEqual(['committed', 'emit', 'emit']);
    });

    it('emits only approvals.changed when the approval is not yet complete', async () => {
      const { service, realtime } = realtimeDecisionService({ remainingApprover: true });
      await service.approveTransaction(approver, 'PR:9');
      expect(realtime.emit).toHaveBeenCalledTimes(1);
      expect(realtime.emit).toHaveBeenCalledWith('company:7', 'approvals.changed', { moduleScope: 'PR' });
    });

    it.each([
      ['disapproveTransaction', {}],
      ['returnForRevision', { remarks: 'Fix amount' }],
    ] as const)('%s emits both signals after commit', async (method, dto) => {
      const { service, realtime, events } = realtimeDecisionService();
      await service[method](approver, 'PR:9', dto);
      expect(realtime.emit).toHaveBeenCalledWith('user:31', 'notifications.changed', { source: 'approval' });
      expect(realtime.emit).toHaveBeenCalledWith('company:7', 'approvals.changed', { moduleScope: 'PR' });
      expect(events).toEqual(['committed', 'emit', 'emit']);
    });

    it.each(['approveTransaction', 'disapproveTransaction', 'returnForRevision'] as const)('%s emits nothing when the transaction rejects', async (method) => {
      const { service, realtime } = realtimeDecisionService({ transactionError: new Error('rollback') });
      await expect(service[method](approver, 'PR:9', { remarks: 'x' })).rejects.toThrow('rollback');
      expect(realtime.emit).not.toHaveBeenCalled();
    });
  });
});

function createApprovalRule(overrides: Partial<ApprovalRulePayload> = {}): ApprovalRulePayload {
  return {
    amount: '0',
    amountRule: 'greaterThanOrEqual',
    approverSetupId: 'setup-1',
    description: '',
    id: 'rule-1',
    moduleName: 'Journal Voucher',
    moduleScope: 'JV',
    routeName: 'Condition 1',
    ruleType: 'amount',
    status: 'Active',
    updatedAt: new Date('2026-09-04T00:00:00.000Z'),
    approverSetup: {
      approverCondition: 'All approvers',
      approvers: [
        { sequence: 1, user: { id: 22, name: 'Mara Santos' }, userId: 22 },
        { sequence: 2, user: { id: 33, name: 'Nico Reyes' }, userId: 33 },
      ],
      id: 'setup-1',
      level: 1,
      levelName: 'Management Review',
    },
    ...overrides,
  };
}

describe('getExistingOfficialPurchaseNumber', () => {
  it('keeps the official PR/PO number when an edited record is re-approved', () => {
    expect(getExistingOfficialPurchaseNumber({ transNo: 'PR000001', temporaryId: 'PRTMP-000001' })).toBe('PR000001');
    expect(getExistingOfficialPurchaseNumber({ transNo: 'PO-000003', temporaryId: null })).toBe('PO-000003');
  });

  it('returns undefined while the record still carries a temporary number', () => {
    expect(getExistingOfficialPurchaseNumber({ transNo: 'PRTMP-000001', temporaryId: 'PRTMP-000001' })).toBeUndefined();
    expect(getExistingOfficialPurchaseNumber({ transNo: 'POTMP-000001', temporaryId: null })).toBeUndefined();
    expect(getExistingOfficialPurchaseNumber(null)).toBeUndefined();
  });
});
