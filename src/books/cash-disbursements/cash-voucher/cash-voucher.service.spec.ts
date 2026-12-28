import { CashVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { AccountsPayableVoucherCopySourceService } from '../../accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service';
import { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { AdvanceToSupplierCopySourceService } from '../advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service';
import { CashAdvanceCopySourceService } from '../cash-advance/copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from '../cash-advance/cash-advance-settlement.service';
import { PettyCashReplenishmentCopySourceService } from '../petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service';
import { RevolvingFundReplenishmentCopySourceService } from '../revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service';
import { RequestForPaymentCopySourceService } from '../request-for-payment/copy-from/request-for-payment-copy-source.service';
import { CashVoucherService } from './cash-voucher.service';
import { CashVoucherAccountingService } from './services/cash-voucher-accounting.service';

describe('CashVoucherService', () => {
  it('saves the Cash Advance on the line itself and stores no line reference text', async () => {
    const detailCreateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      cashVoucherDetail: {
        deleteMany: jest.fn(),
        createMany: detailCreateMany,
      },
    };
    const service = createService() as unknown as {
      replaceDetails: (tx: unknown, voucherId: bigint, companyId: number, branchUnitId: number | null, details: unknown[]) => Promise<void>;
    };

    await service.replaceDetails(tx, 5n, 1, null, [
      {
        account: null,
        disbursementType: null,
        input: {
          lineNumber: 1,
          accountCode: '1130-CA',
          accountTitle: 'Employee Advance',
          cashAdvanceId: '10',
          debit: 100,
          credit: 0,
          netPayableAmount: 100,
        },
        party: null,
        responsibilityCenter: null,
      },
    ]);

    expect(detailCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          cashAdvanceId: 10n,
          accountsPayableVoucherId: null,
          requestForPaymentDetailId: null,
          pettyCashReplenishmentId: null,
          journalEntryDetailId: null,
        }),
      ],
    });
    expect(detailCreateMany.mock.calls[0][0].data[0]).not.toHaveProperty('referenceNo');
  });

  it('scales only lines that carry an APV id when the voucher pays part of an APV copy', () => {
    const service = createService() as unknown as {
      normalizeAccountsPayableVoucherCopiedDetails: (details: unknown[], amount: number, sourceModule: string | null) => Array<{ debit?: number }>;
    };
    const details = [
      { accountsPayableVoucherId: '42', debit: 200, netPayableAmount: 200 },
      { debit: 50, netPayableAmount: 50 },
    ];

    expect(service.normalizeAccountsPayableVoucherCopiedDetails(details, 100, 'ACCOUNTS_PAYABLE_VOUCHER').map((line) => line.debit)).toEqual([100, 50]);
    expect(service.normalizeAccountsPayableVoucherCopiedDetails(details, 100, 'EMPLOYEE_ADVANCE')).toBe(details);
  });

  it('keeps submitted cash vouchers for approval when CV has an active approval workflow', async () => {
    const service = createService({
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([
          {
            ruleType: 'default',
            routeName: 'Default',
            amount: '',
            amountRule: 'greaterThan',
            approverSetup: { type: 'Approver-based', approvers: [{ userId: 1, sequence: 1 }] },
          },
        ]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const serviceInternals = service as unknown as {
      resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: CashVoucherStatus, amount?: number) => Promise<CashVoucherStatus>;
    };

    await expect(serviceInternals.resolveApprovalAwareSubmissionStatus(17, CashVoucherStatus.FOR_APPROVAL, 100)).resolves.toBe(CashVoucherStatus.FOR_APPROVAL);
  });

  it('posts submitted cash vouchers when CV has no active approval workflow', async () => {
    const service = createService({
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const serviceInternals = service as unknown as {
      resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: CashVoucherStatus, amount?: number) => Promise<CashVoucherStatus>;
    };

    await expect(serviceInternals.resolveApprovalAwareSubmissionStatus(17, CashVoucherStatus.FOR_APPROVAL, 100)).resolves.toBe(CashVoucherStatus.POSTED);
  });

  it('does not alter draft status while checking approval-aware submission status', async () => {
    const approvalRuleFindFirst = jest.fn();
    const service = createService({
      approvalRule: { findMany: approvalRuleFindFirst, findFirst: approvalRuleFindFirst },
    });
    const serviceInternals = service as unknown as {
      resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: CashVoucherStatus, amount?: number) => Promise<CashVoucherStatus>;
    };

    await expect(serviceInternals.resolveApprovalAwareSubmissionStatus(17, CashVoucherStatus.DRAFT, 100)).resolves.toBe(CashVoucherStatus.DRAFT);
    expect(approvalRuleFindFirst).not.toHaveBeenCalled();
  });

  it('requires submission validation only for non-draft and active statuses', () => {
    const service = createService();
    const serviceInternals = service as unknown as {
      requiresSubmissionValidation: (status: CashVoucherStatus) => boolean;
    };

    expect(serviceInternals.requiresSubmissionValidation(CashVoucherStatus.FOR_APPROVAL)).toBe(true);
    expect(serviceInternals.requiresSubmissionValidation(CashVoucherStatus.POSTED)).toBe(true);
    expect(serviceInternals.requiresSubmissionValidation(CashVoucherStatus.DRAFT)).toBe(false);
    expect(serviceInternals.requiresSubmissionValidation(CashVoucherStatus.CANCELLED)).toBe(false);
    expect(serviceInternals.requiresSubmissionValidation(CashVoucherStatus.DISAPPROVED)).toBe(false);
  });

  it.each([
    [CashVoucherStatus.DRAFT, 'Draft'],
    [CashVoucherStatus.FOR_APPROVAL, 'For Approval'],
    [CashVoucherStatus.POSTED, 'Posted'],
    [CashVoucherStatus.DISAPPROVED, 'Disapproved'],
    [CashVoucherStatus.CANCELLED, 'Cancelled'],
  ])('maps %s to the journal entry header status %s', (status, expected) => {
    const service = createService();
    const serviceInternals = service as unknown as {
      getJournalEntryStatus: (status: CashVoucherStatus) => string;
    };

    expect(serviceInternals.getJournalEntryStatus(status)).toBe(expected);
  });

  it('loads approval history for a cash voucher', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const voucher = {
      id: 201n,
      companyId: 17,
      transactionNo: 'CV-2026-000001',
      status: CashVoucherStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 6n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'APPROVED',
          approvedAt: now,
          remarks: 'Looks good',
          user: { name: 'Approver Bob' },
        },
      ],
    };
    const service = createService({
      cashVoucher: {
        findFirst: jest.fn().mockResolvedValue(voucher),
      },
      journalEntryHeader: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValue(approvalTransaction),
      },
    });

    const result = await service.getApprovalHistory({ id: 1, companyId: 17, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '201');

    expect(result.history).toEqual(
      expect.objectContaining({
        status: CashVoucherStatus.FOR_APPROVAL,
        approvers: [
          expect.objectContaining({
            name: 'Approver Bob',
            sequence: 1,
            status: 'APPROVED',
          }),
        ],
      }),
    );
  });

  it('loads audit trail events for a cash voucher', async () => {
    const voucher = { id: 201n, companyId: 17, transactionNo: 'CV-2026-000001' };
    const auditLogs = [
      {
        id: 2n,
        action: 'UPDATE',
        createdAt: new Date('2026-10-01T09:00:00.000Z'),
        actorUser: { name: 'Bob' },
        metadata: { description: 'Cash Voucher updated' },
      },
    ];
    const service = createService(
      {
        cashVoucher: {
          findFirst: jest.fn().mockResolvedValue(voucher),
        },
        journalEntryHeader: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      },
      {
        findManyAuditLogs: jest.fn().mockResolvedValue(auditLogs),
        countAuditLog: jest.fn().mockResolvedValue(1),
      },
    );

    const result = await service.getAuditTrail({ id: 1, companyId: 17, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '201');

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      action: 'UPDATE',
      actorName: 'Bob',
      description: 'Cash Voucher updated',
    });
    expect(result.total).toBe(1);
  });
});

describe('CashVoucherService default cash account', () => {
  const user = { id: 1, companyId: 17, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

  it('uses the Cash on Hand account set in Default Accounts (CV mapping) first', async () => {
    const mapped = { id: 21n, accountCode: 'A1111', accountTitle: 'Cash on Hand - Main' };
    const prisma = {
      companyAccountMapping: { findFirst: jest.fn().mockResolvedValue({ chartAccount: mapped }) },
      chartAccount: { findFirst: jest.fn() },
      moduleSetting: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = createService(prisma);
    const account = { accountId: '21', accountCode: 'A1111', accountTitle: 'Cash on Hand - Main' };

    await expect(service.getDefaultAccounts(user)).resolves.toEqual({
      defaultCashAccount: account,
      creditAccount: account,
      cashAccountSelection: 'single',
      cashAccounts: [],
    });
    expect(prisma.chartAccount.findFirst).not.toHaveBeenCalled();
  });

  it('lists the active posting accounts under the Cash on Hand Group in multiple mode', async () => {
    const mapped = { id: 21n, accountCode: 'A1111', accountTitle: 'Cash on Hand - Main' };
    const active = 'ACTIVE';
    const prisma = {
      companyAccountMapping: {
        findFirst: jest.fn().mockResolvedValue({ chartAccount: mapped }),
        findUnique: jest.fn().mockResolvedValue({ chartAccountId: 10n }),
      },
      chartAccount: {
        findMany: jest.fn().mockResolvedValue([
          { id: 10n, parentAccountId: null, isPostingAccount: false, status: active, accountCode: 'A111', accountTitle: 'Cash on Hand' },
          { id: 21n, parentAccountId: 10n, isPostingAccount: true, status: active, accountCode: 'A1111', accountTitle: 'Cash on Hand - Main' },
          { id: 22n, parentAccountId: 10n, isPostingAccount: true, status: active, accountCode: 'A1112', accountTitle: 'Cash on Hand - Branch' },
          { id: 23n, parentAccountId: 10n, isPostingAccount: true, status: 'INACTIVE', accountCode: 'A1113', accountTitle: 'Old Cash' },
          { id: 30n, parentAccountId: null, isPostingAccount: true, status: active, accountCode: 'A1201', accountTitle: 'Cash in Bank' },
        ]),
      },
      moduleSetting: { findFirst: jest.fn().mockResolvedValue({ settings: { cashAccountSelection: 'multiple' } }) },
    };
    const service = createService(prisma);

    const result = await service.getDefaultAccounts(user);

    expect(result.cashAccountSelection).toBe('multiple');
    expect(result.cashAccounts.map((item) => item.accountCode)).toEqual(['A1111', 'A1112']);
  });

  it('uses only the Cash on Hand mapping, never an account title or code', async () => {
    const chartAccount = { findFirst: jest.fn() };
    const service = createService({
      companyAccountMapping: { findFirst: jest.fn().mockResolvedValue(null) },
      chartAccount,
      moduleSetting: { findFirst: jest.fn() },
    });

    await expect(service.getDefaultAccounts(user)).rejects.toThrow('Set the Cash on Hand account in Default Accounts.');
    expect(chartAccount.findFirst).not.toHaveBeenCalled();
  });
});

function createService(prisma: Record<string, unknown> = {}, core: Record<string, unknown> = {}) {
  const coreLookup = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 1 }),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    countAuditLog: jest.fn().mockResolvedValue(0),
    numberingReferences: jest.fn().mockReturnValue(undefined),
    ...core,
  };
  return new CashVoucherService(
    { persistence: prisma } as unknown as BooksPrismaService,
    coreLookup as unknown as CoreLookupService,
    {} as CompanyCurrencyService,
    {} as CashVoucherAccountingService,
    {} as AccountsPayableVoucherCopySourceService,
    {} as AdvanceToSupplierCopySourceService,
    {} as CashAdvanceCopySourceService,
    {} as CashAdvanceSettlementService,
    {} as JournalVoucherCopySourceService,
    {} as PettyCashReplenishmentCopySourceService,
    {} as RevolvingFundReplenishmentCopySourceService,
    {
      validateCopiedDetails: jest.fn(),
      findRequestIdsForVoucher: jest.fn().mockResolvedValue([]),
      syncForVoucher: jest.fn(),
    } as unknown as RequestForPaymentCopySourceService,
    { validateFundSource: jest.fn(), syncForVoucher: jest.fn() } as never,
    { signalApprovalSubmitted: jest.fn() } as never,
  );
}

describe('Cash Advance reimbursement payment account', () => {
  it.each(['ASSET', 'LIABILITY'])('resolves the journal credit only when it is a posting asset (%s)', async (accountType) => {
    const service = createService();
    const debit = { id: 13n, accountCode: 'PAYABLE', accountType: 'LIABILITY' };
    const cash = { id: 10n, accountCode: 'CUSTOM-CASH', accountType };
    const internals = service as unknown as {
      resolvePostingAccount: (tx: unknown, companyId: number, input: { accountCode: string }) => Promise<unknown>;
    };
    jest
      .spyOn(internals, 'resolvePostingAccount')
      .mockImplementation(async (_tx, _companyId, input: { accountCode: string }) => (input.accountCode === 'CUSTOM-CASH' ? cash : debit));
    const result = await service['resolveVoucherReferences']({} as never, 7, {
      cashAdvanceReimbursementId: '19',
      journalEntries: [
        { lineNumber: 1, accountCode: 'PAYABLE', accountTitle: 'Employee payable', debit: 7410.71, credit: 0 },
        { lineNumber: 2, accountCode: 'CUSTOM-CASH', accountTitle: 'Configured payment account', debit: 0, credit: 7410.71 },
      ],
    });
    expect(result.creditAccount).toEqual(accountType === 'ASSET' ? cash : null);
  });

  it('does not guess a payment account from multiple journal credit accounts', async () => {
    const service = createService();
    const internals = service as unknown as {
      resolvePostingAccount: (tx: unknown, companyId: number, input: { accountCode: string }) => Promise<unknown>;
    };
    jest
      .spyOn(internals, 'resolvePostingAccount')
      .mockImplementation(async (_tx, _companyId, input: { accountCode: string }) => ({ id: input.accountCode === 'CASH1' ? 10n : 11n, accountType: 'ASSET' }));
    const result = await service['resolveVoucherReferences']({} as never, 7, {
      cashAdvanceReimbursementId: '19',
      journalEntries: [
        { lineNumber: 1, accountCode: 'CASH1', debit: 0, credit: 100 },
        { lineNumber: 2, accountCode: 'CASH2', debit: 0, credit: 200 },
      ],
    } as never);
    expect(result.creditAccount).toBeNull();
  });
});

describe('Cash Voucher status change and Request for Payment balance', () => {
  function setup() {
    const update = jest.fn();
    const service = createService({ $transaction: (fn: (tx: unknown) => unknown) => fn({ cashVoucher: { update } }) });
    const internals = service as unknown as Record<string, unknown>;
    internals.getActiveCompanyId = () => 7;
    internals.ensureCompanyAccess = async () => undefined;
    internals.ensureCan = () => undefined;
    const rfp = internals.requestForPaymentCopySourceService as { validateCopiedDetails: jest.Mock };
    const voucher = (status: CashVoucherStatus) => ({
      id: 5n,
      status,
      postedAt: null,
      currencyCode: 'PHP',
      partyId: 3n,
      partyCodeSnapshot: 'SUP-003',
      amount: new Prisma.Decimal(600),
      details: [{ lineNumber: 1, requestForPaymentDetailId: 101n, netPayableAmount: new Prisma.Decimal(600), debit: new Prisma.Decimal(600) }],
    });
    return { service, internals, rfp, update, voucher };
  }

  it('re-checks the RFP balance when a disapproved voucher returns to Draft', async () => {
    const { service, internals, rfp, update, voucher } = setup();
    internals.findVoucherOrThrow = async () => voucher(CashVoucherStatus.DISAPPROVED);
    rfp.validateCopiedDetails.mockRejectedValue(new Error('Amount exceeds the remaining balance'));
    await expect(service.updateStatus({} as never, '5', { status: 'DRAFT' })).rejects.toThrow('Amount exceeds the remaining balance');
    expect(rfp.validateCopiedDetails).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        currentTargetId: 5n,
        partyCode: 'SUP-003',
        details: [expect.objectContaining({ requestForPaymentDetailId: '101', lineNumber: 1 })],
      }),
    );
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['FOR_APPROVAL', undefined],
    ['POSTED', 'CV000009'],
  ] as const)('issues the official number only when posted, not on %s', async (status, officialNumber) => {
    const { service, internals, update, voucher } = setup();
    internals.findVoucherOrThrow = async () => ({
      ...voucher(CashVoucherStatus.DRAFT),
      branchUnitId: 2,
      transactionNo: 'CVTMP-000001',
      temporaryTransactionNo: 'CVTMP-000001',
    });
    internals.resolveApprovalAwareSubmissionStatus = async () => status;
    internals.resolveTransactionNumberForCreate = jest.fn().mockResolvedValue('CV000009');
    (internals.prisma as Record<string, unknown>).journalEntryHeader = { findFirst: async () => null };
    internals.validateSubmittedHeader = () => undefined;
    internals.accountingService = { validatePersistedPayload: () => undefined };
    update.mockRejectedValue(new Error('stop after update'));
    await expect(service.updateStatus({} as never, '5', { status })).rejects.toThrow('stop after update');
    expect(update.mock.calls[0][0].data.transactionNo).toBe(officialNumber);
    expect(internals.resolveTransactionNumberForCreate).toHaveBeenCalledTimes(officialNumber ? 1 : 0);
  });

  it('does not re-check the RFP when the voucher stops reserving it', async () => {
    const { service, internals, rfp, voucher } = setup();
    internals.findVoucherOrThrow = async () => voucher(CashVoucherStatus.FOR_APPROVAL);
    rfp.validateCopiedDetails.mockRejectedValue(new Error('should not run'));
    await service.updateStatus({} as never, '5', { status: 'CANCELLED' }).catch(() => undefined);
    expect(rfp.validateCopiedDetails).not.toHaveBeenCalled();
  });
});
