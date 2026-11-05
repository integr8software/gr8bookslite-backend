import { BadRequestException } from '@nestjs/common';
import { Prisma, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RequestForPaymentService } from './request-for-payment.service';

type RequestForPaymentServiceInternals = {
  calculateAmount: (details: Array<{ amount?: number; atcPercent?: number; atcTreatment?: 'Inclusive' | 'Gross Up' | 'None' }>) => number;
  calculateDetailAmount: (detail: { amount?: number; atcPercent?: number; atcTreatment?: 'Inclusive' | 'Gross Up' | 'None' }) => {
    grossAmount: number;
    atcAmount: number;
    totalAmount: number;
  };
  isSubmittedStatus: (status: RequestForPaymentStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: RequestForPaymentStatus) => Promise<RequestForPaymentStatus>;
  assertReady: (record: {
    partyCodeSnapshot: string;
    partyNameSnapshot: string;
    paymentTypeNameSnapshot: string | null;
    documentDate: Date;
    dateNeeded: Date;
    amount: Prisma.Decimal;
    status: RequestForPaymentStatus;
    details: Array<{ amount: Prisma.Decimal; particulars: string | null }>;
  }) => void;
};

describe('RequestForPaymentService', () => {
  const service = new RequestForPaymentService(
    { persistence: {} } as BooksPrismaService,
    {} as CoreLookupService,
  ) as unknown as RequestForPaymentServiceInternals;

  it('calculates the header amount from its request details', () => {
    expect(service.calculateAmount([{ amount: 1250 }, { amount: 3750 }, {}])).toBe(5000);
  });

  it('applies ATC treatment to each request amount', () => {
    expect(service.calculateDetailAmount({ amount: 100, atcPercent: 10, atcTreatment: 'Inclusive' })).toEqual({
      grossAmount: 100,
      atcAmount: 10,
      totalAmount: 90,
    });
    expect(service.calculateDetailAmount({ amount: 100, atcPercent: 10, atcTreatment: 'Gross Up' })).toEqual({
      grossAmount: 111.11,
      atcAmount: 11.11,
      totalAmount: 100,
    });
    expect(service.calculateDetailAmount({ amount: 100, atcPercent: 10, atcTreatment: 'None' })).toEqual({ grossAmount: 100, atcAmount: 0, totalAmount: 100 });
    expect(service.calculateDetailAmount({ amount: 100, atcPercent: 10 })).toEqual({ grossAmount: 100, atcAmount: 0, totalAmount: 100 });
    expect(
      service.calculateAmount([
        { amount: 100, atcPercent: 10, atcTreatment: 'Inclusive' },
        { amount: 100, atcPercent: 10, atcTreatment: 'Gross Up' },
      ]),
    ).toBe(190);
    expect(() => service.calculateDetailAmount({ amount: 100, atcPercent: 100, atcTreatment: 'Gross Up' })).toThrow(BadRequestException);
  });

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(RequestForPaymentStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.CLOSED)).toBe(true);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(RequestForPaymentStatus.CANCELLED)).toBe(false);
  });

  it('accepts a complete request and rejects an empty submitted request', () => {
    expect(() =>
      service.assertReady({
        partyCodeSnapshot: 'SUP-001',
        partyNameSnapshot: 'Acme Supplies',
        paymentTypeNameSnapshot: 'Check Payment',
        documentDate: new Date('2026-09-14'),
        dateNeeded: new Date('2026-09-21'),
        amount: new Prisma.Decimal(5000),
        status: RequestForPaymentStatus.FOR_APPROVAL,
        details: [{ amount: new Prisma.Decimal(5000), particulars: 'Office equipment' }],
      }),
    ).not.toThrow();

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

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      persistence: {
        approvalRule: {
          findFirst: jest.fn().mockResolvedValue({ id: 'rule-rfp-1' }),
        },
      },
    } as unknown as BooksPrismaService;
    const serviceWithWorkflow = new RequestForPaymentService(prismaWithWorkflow, {} as CoreLookupService) as unknown as RequestForPaymentServiceInternals;

    const prismaWithoutWorkflow = {
      persistence: {
        approvalRule: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      },
    } as unknown as BooksPrismaService;
    const serviceWithoutWorkflow = new RequestForPaymentService(prismaWithoutWorkflow, {} as CoreLookupService) as unknown as RequestForPaymentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL)).resolves.toBe(
      RequestForPaymentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL)).resolves.toBe(
      RequestForPaymentStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.DRAFT)).resolves.toBe(RequestForPaymentStatus.DRAFT);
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
    const paymentService = new RequestForPaymentService(prisma, core);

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
      requestForPayment: { findUniqueOrThrow: jest.fn().mockResolvedValue({ partyCodeSnapshot: 'SUP-001', currencyCode: 'PHP' }) },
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
    await internals.replaceDetails(tx, 7, 2, 40n, [{ sourceModule: 'PO', sourceRecordId: '12', sourceDetailId: '34', amount: 75 }]);
    expect(tx.purchaseOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: 7, branchUnitId: 2, id: 12n }),
      }),
    );
    expect(tx.requestForPaymentDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceModule: 'PO',
          sourceRecordId: 12n,
          sourceDetailId: 34n,
          sourceTransactionNoSnapshot: 'PO-001',
          sourcePartyCodeSnapshot: 'SUP-001',
          sourcePartyNameSnapshot: 'Supplier',
          sourceCurrencyCodeSnapshot: 'PHP',
          refNumber: 'PO-001',
        }),
      ],
    });
    await expect(internals.replaceDetails(tx, 7, 2, 40n, [{ sourceModule: 'PO', sourceRecordId: '12', sourceDetailId: '34', amount: 101 }])).rejects.toThrow(
      BadRequestException,
    );
  });

  it('keeps the original Copy From snapshot when a draft request is edited', async () => {
    const tx = {
      requestForPaymentDetail: {
        findMany: jest.fn().mockResolvedValue([
          {
            sourceModule: 'PO',
            sourceRecordId: 12n,
            sourceDetailId: 34n,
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
    await internals.replaceDetails(tx, 7, 2, 40n, [{ sourceModule: 'PO', sourceRecordId: '12', sourceDetailId: '34', amount: 75 }]);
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
          transactionNo: 'APV-001',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Supplier',
          currencyCode: 'PHP',
          details: [{ id: 8n, totalAmountDue: new Prisma.Decimal(200) }],
        }),
      },
    };
    const internals = service as RequestForPaymentServiceInternals & {
      replaceDetails: (...args: unknown[]) => Promise<void>;
    };
    await internals.replaceDetails(tx, 7, 2, 40n, [{ sourceModule: 'APV', sourceRecordId: '5', sourceDetailId: '8', amount: 150 }]);
    expect(tx.requestForPaymentDetail.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ sourceModule: 'APV', sourceRecordId: 5n, sourceDetailId: 8n, refType: 'APV', refNumber: 'APV-001' })],
    });
    tx.requestForPayment.findUniqueOrThrow.mockResolvedValue({ partyCodeSnapshot: 'OTHER', currencyCode: 'PHP' });
    await expect(internals.replaceDetails(tx, 7, 2, 40n, [{ sourceModule: 'APV', sourceRecordId: '5', sourceDetailId: '8', amount: 150 }])).rejects.toThrow(
      BadRequestException,
    );
  });
});
