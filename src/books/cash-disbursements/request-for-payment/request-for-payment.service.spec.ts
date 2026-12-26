import { BadRequestException } from '@nestjs/common';
import { Prisma, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RequestForPaymentService } from './request-for-payment.service';

type RequestForPaymentServiceInternals = {
  calculateAmount: (details: Array<{ amount?: number; atcTreatment?: 'Inclusive' | 'Gross Up' | 'None' }>) => number;
  calculateDetailAmount: (
    detail: { amount?: number; atcTreatment?: 'Inclusive' | 'Gross Up' | 'None' },
    vatPercent?: number,
    atcPercent?: number,
  ) => {
    grossAmount: number;
    vatAmount: number;
    netOfVatAmount: number;
    atcAmount: number;
    totalAmount: number;
  };
  isSubmittedStatus: (status: RequestForPaymentStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: RequestForPaymentStatus, amount?: number) => Promise<RequestForPaymentStatus>;
  assertReady: (record: {
    partyCodeSnapshot: string;
    partyNameSnapshot: string;
    paymentTypeNameSnapshot: string | null;
    documentDate: Date;
    dateNeeded: Date;
    amount: Prisma.Decimal;
    status: RequestForPaymentStatus;
    currencyCode?: string;
    paymentSchedules?: Prisma.JsonValue;
    details: Array<{
      lineNumber?: number;
      amount: Prisma.Decimal;
      particulars: string | null;
      disbursementTypeId?: bigint | null;
      atcTreatment?: string;
      atcId?: number | null;
    }>;
  }) => void;
};

describe('RequestForPaymentService', () => {
  const service = new RequestForPaymentService(
    { persistence: {} } as BooksPrismaService,
    {} as CoreLookupService,
    { signalApprovalSubmitted: jest.fn() } as never,
  ) as unknown as RequestForPaymentServiceInternals;

  it('calculates the header amount from its request details', () => {
    expect(service.calculateAmount([{ amount: 1250 }, { amount: 3750 }, {}])).toBe(5000);
  });

  it('applies EWT treatment to each request amount', () => {
    expect(service.calculateDetailAmount({ amount: 100, atcTreatment: 'Inclusive' }, 0, 10)).toMatchObject({
      grossAmount: 100,
      atcAmount: 10,
      totalAmount: 90,
    });
    expect(service.calculateDetailAmount({ amount: 100, atcTreatment: 'Gross Up' }, 0, 10)).toMatchObject({
      grossAmount: 111.11,
      atcAmount: 11.11,
      totalAmount: 100,
    });
    expect(service.calculateDetailAmount({ amount: 100, atcTreatment: 'None' }, 0, 10)).toMatchObject({
      grossAmount: 100,
      atcAmount: 0,
      totalAmount: 100,
    });
    expect(() => service.calculateDetailAmount({ amount: 100, atcTreatment: 'Gross Up' }, 0, 100)).toThrow(BadRequestException);
  });

  it('treats VAT as included at any rate and withholds EWT on the net of VAT, as the screen preview does', () => {
    expect(service.calculateDetailAmount({ amount: 1120, atcTreatment: 'Inclusive' }, 12, 2)).toEqual({
      grossAmount: 1120,
      vatAmount: 120,
      netOfVatAmount: 1000,
      atcAmount: 20,
      totalAmount: 1100,
    });
    expect(service.calculateDetailAmount({ amount: 1100, atcTreatment: 'Gross Up' }, 12, 2)).toEqual({
      grossAmount: 1120,
      vatAmount: 120,
      netOfVatAmount: 1000,
      atcAmount: 20,
      totalAmount: 1100,
    });
    expect(service.calculateDetailAmount({ amount: 1050, atcTreatment: 'Inclusive' }, 5, 2)).toEqual({
      grossAmount: 1050,
      vatAmount: 50,
      netOfVatAmount: 1000,
      atcAmount: 20,
      totalAmount: 1030,
    });
  });

  it('charges no VAT on a zero-rated line and withholds EWT on the gross', () => {
    expect(service.calculateDetailAmount({ amount: 1000, atcTreatment: 'Inclusive' }, 0, 2)).toEqual({
      grossAmount: 1000,
      vatAmount: 0,
      netOfVatAmount: 1000,
      atcAmount: 20,
      totalAmount: 980,
    });
  });

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(RequestForPaymentStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.CLOSED)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.CANCELLED)).toBe(false);
  });

  it('accepts a complete request and rejects an empty or incomplete submitted request', () => {
    const complete = {
      partyCodeSnapshot: 'SUP-001',
      partyNameSnapshot: 'Acme Supplies',
      paymentTypeNameSnapshot: 'Check Payment',
      documentDate: new Date('2026-09-14'),
      dateNeeded: new Date('2026-09-21'),
      amount: new Prisma.Decimal(5000),
      status: RequestForPaymentStatus.FOR_APPROVAL,
      details: [
        {
          lineNumber: 1,
          amount: new Prisma.Decimal(5000),
          particulars: 'Office equipment',
          disbursementTypeId: 4n,
          atcTreatment: 'Inclusive',
          atcId: 9,
        },
      ],
    };
    expect(() => service.assertReady(complete)).not.toThrow();
    const row = { id: 'row-1', installmentNo: 1, dueDate: '2026-10-14', percentage: 100, amount: 5000, remarks: '' };
    expect(() => service.assertReady({ ...complete, currencyCode: 'PHP', paymentSchedules: [row] })).not.toThrow();
    expect(() => service.assertReady({ ...complete, currencyCode: 'PHP', paymentSchedules: [{ ...row, amount: 4000 }] })).toThrow(
      'must equal the net payable amount',
    );
    expect(() => service.assertReady({ ...complete, details: [{ ...complete.details[0], disbursementTypeId: null }] })).toThrow(
      'Select a Disbursement Type on line 1',
    );
    expect(() => service.assertReady({ ...complete, details: [{ ...complete.details[0], atcId: null }] })).toThrow('Select an EWT Code on line 1');
    // Line particulars are optional, as in Cash and Disbursement Vouchers.
    expect(() => service.assertReady({ ...complete, details: [{ ...complete.details[0], particulars: null }] })).not.toThrow();
    // Payment Method is optional: an empty method lets the user pay by Cash or Disbursement Voucher.
    expect(() => service.assertReady({ ...complete, paymentTypeNameSnapshot: null })).not.toThrow();

    expect(() =>
      service.assertReady({
        partyCodeSnapshot: '',
        partyNameSnapshot: '',
        paymentTypeNameSnapshot: null,
        documentDate: new Date('2026-09-14'),
        dateNeeded: new Date('2026-09-21'),
        amount: new Prisma.Decimal(0),
        status: RequestForPaymentStatus.FOR_APPROVAL,
        details: [],
      }),
    ).toThrow(BadRequestException);
  });

  it('lists only the requests copied from a given Purchase Order or AP Voucher', () => {
    const { buildWhere } = service as unknown as {
      buildWhere: (companyId: number, branchUnitId: number | null, query: object) => Prisma.RequestForPaymentWhereInput;
    };
    expect(buildWhere(12, null, { sourceApvId: '7' })).toMatchObject({ companyId: 12, details: { some: { accountsPayableVoucherId: 7n } } });
    expect(buildWhere(12, null, { sourcePurchaseOrderId: '5' })).toMatchObject({ companyId: 12, details: { some: { purchaseOrderId: 5n } } });
    expect(buildWhere(12, null, {}).details).toBeUndefined();
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      persistence: {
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
        },
        approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
      },
    } as unknown as BooksPrismaService;
    const serviceWithWorkflow = new RequestForPaymentService(
      prismaWithWorkflow,
      {} as CoreLookupService,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RequestForPaymentServiceInternals;

    const prismaWithoutWorkflow = {
      persistence: {
        approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
        approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
      },
    } as unknown as BooksPrismaService;
    const serviceWithoutWorkflow = new RequestForPaymentService(
      prismaWithoutWorkflow,
      {} as CoreLookupService,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RequestForPaymentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RequestForPaymentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RequestForPaymentStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.DRAFT, 100)).resolves.toBe(RequestForPaymentStatus.DRAFT);
    // The client cannot skip approval by requesting Approved while a rule applies.
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.APPROVED, 100)).resolves.toBe(
      RequestForPaymentStatus.FOR_APPROVAL,
    );
  });

  it('loads approval history and audit trail for a request for payment', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const rfp = {
      id: 401n,
      companyId: 7,
      transactionNo: 'RFP-2026-000001',
      status: RequestForPaymentStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 8n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Needs review',
          user: { name: 'Finance Lead' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 4n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Requestor' },
        metadata: { description: 'RFP submitted' },
      },
    ];
    const prisma = {
      persistence: {
        requestForPayment: {
          findFirst: jest.fn().mockResolvedValue(rfp),
        },
        approvalTransaction: {
          findFirst: jest.fn().mockResolvedValue(approvalTransaction),
        },
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findManyAuditLogs: jest.fn().mockResolvedValue(auditLogs),
      countAuditLog: jest.fn().mockResolvedValue(1),
    } as unknown as CoreLookupService;
    const paymentService = new RequestForPaymentService(prisma, core, { signalApprovalSubmitted: jest.fn() } as never);

    const historyResult = await paymentService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '401');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('Finance Lead');

    const auditResult = await paymentService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '401');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Requestor');
  });

  it('captures verified Purchase Order IDs and snapshots on copied request lines', async () => {
    const tx = {
      requestForPaymentDetail: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      requestForPayment: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ partyId: 3n, partyCodeSnapshot: 'SUP-001', partyNameSnapshot: 'Supplier', currencyCode: 'PHP' }),
      },
      party: { findFirst: jest.fn() },
      purchaseOrder: {
        findFirst: jest.fn().mockResolvedValue({
          id: 12n,
          transNo: 'PO-001',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Supplier',
          currencyCode: 'PHP',
          entries: [{ id: 34n, netAmount: new Prisma.Decimal(100) }],
        }),
      },
    };
    const internals = service as RequestForPaymentServiceInternals & {
      replaceDetails: (...args: unknown[]) => Promise<void>;
    };
    await internals.replaceDetails(tx, 7, 2, 40n, [{ purchaseOrderEntryId: '34', amount: 75 }]);
    expect(tx.purchaseOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: 7, branchUnitId: 2, entries: { some: { id: 34n } } }),
      }),
    );
    expect(tx.requestForPaymentDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceTransactionNoSnapshot: 'PO-001',
          sourcePartyCodeSnapshot: 'SUP-001',
          sourcePartyNameSnapshot: 'Supplier',
          sourceCurrencyCodeSnapshot: 'PHP',
          purchaseOrderId: 12n,
          purchaseOrderEntryId: 34n,
          partyId: 3n,
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Supplier',
          netPayableAmount: 75,
        }),
      ],
    });
    expect(tx.party.findFirst).not.toHaveBeenCalled();
    await expect(internals.replaceDetails(tx, 7, 2, 40n, [{ purchaseOrderEntryId: '34', amount: 101 }])).rejects.toThrow(BadRequestException);
  });

  it('keeps the original Copy From snapshot when a draft request is edited', async () => {
    const tx = {
      requestForPaymentDetail: {
        findMany: jest.fn().mockResolvedValue([
          {
            purchaseOrderId: 12n,
            purchaseOrderEntryId: 34n,
            sourceTransactionNoSnapshot: 'PO-ORIGINAL',
            sourcePartyCodeSnapshot: 'SUP-001',
            sourcePartyNameSnapshot: 'Original Supplier',
            sourceCurrencyCodeSnapshot: 'PHP',
            sourceAmountSnapshot: new Prisma.Decimal(100),
          },
        ]),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      requestForPayment: { findUniqueOrThrow: jest.fn().mockResolvedValue({ partyCodeSnapshot: 'SUP-001', currencyCode: 'PHP' }) },
      purchaseOrder: { findFirst: jest.fn() },
    };
    const internals = service as RequestForPaymentServiceInternals & {
      replaceDetails: (...args: unknown[]) => Promise<void>;
    };
    await internals.replaceDetails(tx, 7, 2, 40n, [{ purchaseOrderEntryId: '34', amount: 75 }]);
    expect(tx.purchaseOrder.findFirst).not.toHaveBeenCalled();
    expect(tx.requestForPaymentDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceTransactionNoSnapshot: 'PO-ORIGINAL',
          sourcePartyNameSnapshot: 'Original Supplier',
        }),
      ],
    });
  });

  it('captures Accounts Payable Voucher line identity and rejects another payee', async () => {
    const tx = {
      requestForPaymentDetail: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      requestForPayment: { findUniqueOrThrow: jest.fn().mockResolvedValue({ partyCodeSnapshot: 'SUP-001', currencyCode: 'PHP' }) },
      accountsPayableVoucher: {
        findFirst: jest.fn().mockResolvedValue({
          apvId: 5n,
          transactionNo: 'APV-001',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Supplier',
          currencyCode: 'PHP',
          details: [{ id: 8n, totalAmountDue: new Prisma.Decimal(200) }],
        }),
        findMany: jest
          .fn()
          .mockResolvedValue([
            { apvId: 5n, transactionNo: 'APV-001', amount: new Prisma.Decimal(200), details: [{ totalAmountDue: new Prisma.Decimal(200) }] },
          ]),
      },
      $executeRaw: jest.fn(),
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const internals = service as RequestForPaymentServiceInternals & {
      replaceDetails: (...args: unknown[]) => Promise<void>;
    };
    await internals.replaceDetails(tx, 7, 2, 40n, [{ accountsPayableVoucherDetailId: '8', amount: 150 }]);
    expect(tx.requestForPaymentDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          accountsPayableVoucherId: 5n,
          accountsPayableVoucherDetailId: 8n,
        }),
      ],
    });
    tx.requestForPayment.findUniqueOrThrow.mockResolvedValue({ partyCodeSnapshot: 'OTHER', currencyCode: 'PHP' });
    await expect(internals.replaceDetails(tx, 7, 2, 40n, [{ accountsPayableVoucherDetailId: '8', amount: 150 }])).rejects.toThrow(BadRequestException);
  });

  it('rejects copying more of an APV than vouchers, other requests and Petty Cash Vouchers left', async () => {
    const tx = {
      requestForPaymentDetail: {
        // First call: this request's previous lines; second: other requests that copied the APV.
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([{ amount: new Prisma.Decimal(60), accountsPayableVoucherId: 5n }]),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      requestForPayment: { findUniqueOrThrow: jest.fn().mockResolvedValue({ partyCodeSnapshot: 'SUP-001', currencyCode: 'PHP' }) },
      accountsPayableVoucher: {
        findFirst: jest.fn().mockResolvedValue({
          apvId: 5n,
          transactionNo: 'APV-001',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Supplier',
          currencyCode: 'PHP',
          details: [{ id: 8n, totalAmountDue: new Prisma.Decimal(200) }],
        }),
        findMany: jest
          .fn()
          .mockResolvedValue([
            { apvId: 5n, transactionNo: 'APV-001', amount: new Prisma.Decimal(200), details: [{ totalAmountDue: new Prisma.Decimal(200) }] },
          ]),
      },
      $executeRaw: jest.fn(),
      cashVoucherDetail: {
        findMany: jest.fn().mockResolvedValue([{ netPayableAmount: new Prisma.Decimal(50), accountsPayableVoucherId: 5n }]),
      },
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucherDetail: {
        findMany: jest.fn().mockResolvedValue([{ netPayableAmount: new Prisma.Decimal(40), accountsPayableVoucherId: 5n }]),
      },
    };
    const internals = service as RequestForPaymentServiceInternals & {
      replaceDetails: (...args: unknown[]) => Promise<void>;
    };
    // 200 - 50 (CV) - 60 (another RFP) - 40 (PCV) = 50 left.
    await expect(internals.replaceDetails(tx, 7, 2, 40n, [{ accountsPayableVoucherDetailId: '8', amount: 51 }])).rejects.toThrow(
      'APV APV-001 only has 50.00 payable amount remaining.',
    );
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.requestForPaymentDetail.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ requestForPayment: expect.objectContaining({ id: { not: 40n } }) }) }),
    );
    expect(tx.requestForPaymentDetail.createMany).not.toHaveBeenCalled();
  });

  it('only saves a request as Draft, For Approval or Approved', async () => {
    const real = new RequestForPaymentService(
      { persistence: {} } as BooksPrismaService,
      {} as CoreLookupService,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as {
      authorize: () => Promise<number>;
      resolveBranchUnitId: () => Promise<number>;
      create: (user: unknown, dto: { status: RequestForPaymentStatus; details: [] }) => Promise<unknown>;
    };
    real.authorize = async () => 7;
    real.resolveBranchUnitId = async () => 1;
    (real as unknown as { prismaProvider: unknown }).prismaProvider = { persistence: { $transaction: (fn: (tx: unknown) => unknown) => fn({}) } };
    for (const status of [RequestForPaymentStatus.CLOSED, RequestForPaymentStatus.CANCELLED, RequestForPaymentStatus.DISAPPROVED]) {
      await expect(real.create({}, { status, details: [] })).rejects.toThrow(`Cannot save a Request for Payment as ${status}.`);
    }
  });

  it('keeps the temporary number until the request is approved', () => {
    const internals = service as unknown as { keepsTemporaryNumber: (status: RequestForPaymentStatus) => boolean };
    expect(internals.keepsTemporaryNumber(RequestForPaymentStatus.DRAFT)).toBe(true);
    expect(internals.keepsTemporaryNumber(RequestForPaymentStatus.FOR_APPROVAL)).toBe(true);
    expect(internals.keepsTemporaryNumber(RequestForPaymentStatus.APPROVED)).toBe(false);
  });

  it('leaves disapproval to the approval decision', async () => {
    const real = new RequestForPaymentService(
      { persistence: {} } as BooksPrismaService,
      {} as CoreLookupService,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as {
      authorize: () => Promise<number>;
      updateStatus: (user: unknown, id: string, dto: { status: RequestForPaymentStatus }) => Promise<unknown>;
    };
    real.authorize = async () => 7;
    await expect(real.updateStatus({}, '12', { status: RequestForPaymentStatus.DISAPPROVED })).rejects.toThrow('Use Disapprove in the approval');
  });
});
