import { BadRequestException } from '@nestjs/common';
import { Prisma, RequestForPaymentStatus } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PrismaService } from '../../../prisma/prisma.service';
import { RequestForPaymentService } from './request-for-payment.service';

type RequestForPaymentServiceInternals = {
  calculateAmount: (details: Array<{ amount?: number }>) => number;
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
  const service = new RequestForPaymentService({} as PrismaService) as unknown as RequestForPaymentServiceInternals;

  it('calculates the header amount from its request details', () => {
    expect(service.calculateAmount([{ amount: 1250 }, { amount: 3750 }, {}])).toBe(5000);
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
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue({ id: 'rule-rfp-1' }),
      },
    } as unknown as PrismaService;
    const serviceWithWorkflow = new RequestForPaymentService(
      prismaWithWorkflow,
    ) as unknown as RequestForPaymentServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const serviceWithoutWorkflow = new RequestForPaymentService(
      prismaWithoutWorkflow,
    ) as unknown as RequestForPaymentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL)).resolves.toBe(
      RequestForPaymentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.FOR_APPROVAL)).resolves.toBe(
      RequestForPaymentStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RequestForPaymentStatus.DRAFT)).resolves.toBe(
      RequestForPaymentStatus.DRAFT,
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
      requestForPayment: {
        findFirst: jest.fn().mockResolvedValue(rfp),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValue(approvalTransaction),
      },
      auditLog: {
        findMany: jest.fn().mockResolvedValue(auditLogs),
        count: jest.fn().mockResolvedValue(1),
      },
    } as unknown as PrismaService;
    const paymentService = new RequestForPaymentService(prisma);

    const historyResult = await paymentService.getApprovalHistory(
      { id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never,
      '401',
    );
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('Finance Lead');

    const auditResult = await paymentService.getAuditTrail(
      { id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never,
      '401',
    );
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Requestor');
  });
});
