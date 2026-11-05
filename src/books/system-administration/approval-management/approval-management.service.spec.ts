import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { ApprovalRulePayload } from './mappers/approval-workflow.mapper';
import { ApprovalManagementService } from './approval-management.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  ...jest.requireActual('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper'),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
}));

function createService(prisma: unknown = {}, core: unknown = {}) {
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
    findManyModules: jest.fn().mockResolvedValue([]),
    findFirstModule: jest.fn().mockResolvedValue({ id: 1, name: 'Module' }),
    createAuditLog: jest.fn().mockResolvedValue(undefined),
    numberingReferences: jest.fn().mockReturnValue({}),
    ...(core as object),
  } as unknown as CoreLookupService;
  return new ApprovalManagementService(booksPrisma, coreLookup);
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
        rule: invoiceRule,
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
        id: 'SALE:55',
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
        rule: selectedRule,
        status: args.data.status,
      }),
    );
    const prisma = {
      accountsPayableVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      advancesToSupplier: { findMany: jest.fn().mockResolvedValue([]) },
      approvalRule: { findMany: jest.fn().mockResolvedValue([fallbackRule, laterMatchingRule, selectedRule]) },
      approvalTransaction: {
        create: approvalTransactionCreate,
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([header]) },
      journalVoucher: { findMany: jest.fn().mockResolvedValue([{ id: 5n, transactionNo: 'JV-0005' }]) },
      pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFund: { findMany: jest.fn().mockResolvedValue([]) },
      revolvingFundReplenishment: { findMany: jest.fn().mockResolvedValue([]) },
    } as any;
    const service = createService(prisma);

    const result = await service.findTransactions({ companyId: 7, id: 22 } as AuthUser);

    expect(approvalTransactionCreate.mock.calls[0]?.[0].data).toMatchObject({
      amount: new Prisma.Decimal('1500'),
      moduleScope: 'JV',
      referenceNo: 'JV-5',
      ruleId: 'rule-condition-2',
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
        rule: billingRule,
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

    await expect(service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, '54')).rejects.toThrow('Billing record is no longer pending approval.');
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
        rule,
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
        id: 'DV:8',
        moduleScope: 'DV',
        referenceNo: 'DV-000004',
      }),
    ]);
    const cvCreateArg = approvalTransactionCreate.mock.calls.find(([args]) => args.data.moduleScope === 'CV')?.[0];
    const dvCreateArg = approvalTransactionCreate.mock.calls.find(([args]) => args.data.moduleScope === 'DV')?.[0];

    expect(cvCreateArg?.data.referenceNo).toBe('CV-6');
    expect(dvCreateArg?.data.referenceNo).toBe('DV-8');
    expect(prisma.disbursementVoucher.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'FOR_APPROVAL' }),
    }));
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
        rule,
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
        id: 'PCV:45',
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
      rule,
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

    const result = await service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, 'PCV:45');

    const [updateArgs] = pettyCashVoucherUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 45n });
    expect(updateArgs?.data.status).toBe('SAVED');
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
    expect(result).toEqual(expect.objectContaining({ id: 'PCV:45', status: 'Approved' }));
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
        rule,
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
        id: 'PCR:88',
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
      rule,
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

    const result = await service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, 'PCR:88');

    const [updateArgs] = pettyCashReplenishmentUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 88n });
    expect(updateArgs?.data.status).toBe('SAVED');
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
    expect(result).toEqual(expect.objectContaining({ id: 'PCR:88', status: 'Approved' }));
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
      rule,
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

    const result = await service.disapproveTransaction({ companyId: 7, id: 22 } as AuthUser, 'PCR:88', {
      remarks: 'Incomplete receipts',
    });

    const [updateArgs] = pettyCashReplenishmentUpdate.mock.calls[0] ?? [];
    expect(updateArgs?.where).toEqual({ companyId: 7, id: 88n });
    expect(updateArgs?.data.status).toBe('DISAPPROVED');
    expect(updateArgs?.data.disapprovedByUserId).toBe(22);
    expect(journalEntryUpdate).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'PCR:88', status: 'Disapproved' }));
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
        rule,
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
        id: 'RF:12',
        moduleName: 'Revolving Fund',
        moduleScope: 'RF',
        referenceId: '12',
        referenceNo: 'RF-000012',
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
      rule: rfRule,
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
      rule: atsRule,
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

    const rfResult = await service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, 'RF:12');
    const [rfUpdateArgs] = revolvingFundUpdate.mock.calls[0] ?? [];
    expect(rfUpdateArgs?.where).toEqual({ companyId: 7, id: 12n });
    expect(rfUpdateArgs?.data.status).toBe('SAVED');
    expect(rfUpdateArgs?.data.postedByUserId).toBe(22);
    expect(rfResult).toEqual(expect.objectContaining({ id: 'RF:12', status: 'Approved' }));

    const atsResult = await service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, 'ATS:34');
    const [atsUpdateArgs] = advanceToSupplierUpdate.mock.calls[0] ?? [];
    expect(atsUpdateArgs?.where).toEqual({ companyId: 7, id: 34n });
    expect(atsUpdateArgs?.data.status).toBe('POSTED');
    expect(atsUpdateArgs?.data.postedByUserId).toBe(22);
    expect(atsResult).toEqual(expect.objectContaining({ id: 'ATS:34', status: 'Approved' }));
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
        rule,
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
        id: 'CA:50',
        moduleName: 'Cash Advance',
        moduleScope: 'CA',
        referenceId: '50',
        referenceNo: 'CA-000001',
      }),
    ]);
  });

  it('approves a direct cash advance batch without creating a journal entry', async () => {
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
      rule: caRule,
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
        findFirst: jest.fn().mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caPendingProgress).mockResolvedValueOnce(caApprovedProgress),
        update: jest.fn().mockResolvedValue(undefined),
      },
      approvalTransactionApprover: { update: jest.fn().mockResolvedValue(undefined) },
      journalEntryHeader: { update: journalEntryUpdate },
    } as any;
    const service = createService(prisma);

    const caResult = await service.approveTransaction({ companyId: 7, id: 22 } as AuthUser, 'CA:50');
    const [caUpdateArgs] = cashAdvanceUpdateMany.mock.calls[0] ?? [];
    expect(caUpdateArgs?.where).toEqual({ companyId: 7, transactionNo: 'CA-000001' });
    expect(caUpdateArgs?.data.status).toBe('POSTED');
    expect(caUpdateArgs?.data.postedByUserId).toBe(22);
    expect(caUpdateArgs?.data.approvedByUserId).toBe(22);
    expect(caResult).toEqual(expect.objectContaining({ id: 'CA:50', status: 'Approved' }));
    expect(journalEntryUpdate).not.toHaveBeenCalled();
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
      rule: caRule,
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

    const caResult = await service.disapproveTransaction({ companyId: 7, id: 22 } as AuthUser, 'CA:50', {
      remarks: 'Budget exceeded',
    });
    const [caDisapproveArgs] = cashAdvanceUpdateMany.mock.calls[0] ?? [];
    expect(caDisapproveArgs?.where).toEqual({ companyId: 7, transactionNo: 'CA-000001' });
    expect(caDisapproveArgs?.data.status).toBe('DISAPPROVED');
    expect(caDisapproveArgs?.data.disapprovedByUserId).toBe(22);
    expect(caResult).toEqual(expect.objectContaining({ id: 'CA:50', status: 'Disapproved' }));
    expect(journalEntryUpdate).not.toHaveBeenCalled();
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
