import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { ProvisionalReceiptDetailDto } from './dto/provisional-receipt-detail.dto';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ProvisionalReceiptService } from './provisional-receipt.service';
import type { ProvisionalReceiptAccountingService } from './services/provisional-receipt-accounting.service';

const dummyCore = {
  assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  auditUserNames: jest.fn().mockResolvedValue(new Map()),
  numberingReferences: jest.fn().mockReturnValue({}),
  findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
} as unknown as CoreLookupService;

describe('ProvisionalReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  } as unknown as Prisma.TransactionClient;
  const service = new ProvisionalReceiptService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore, {} as ProvisionalReceiptAccountingService);

  beforeEach(() => {
    findFirst.mockReset();
  });

  it('accepts an active payment type belonging to the receipt company', async () => {
    const paymentType = {
      companyId: 12,
      id: 31n,
      status: PaymentTypeStatus.ACTIVE,
    } as PaymentType;
    findFirst.mockResolvedValue(paymentType);

    await expect(service['resolvePaymentType'](prisma, 12, '31')).resolves.toBe(paymentType);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        companyId: 12,
        deletedAt: null,
        id: 31n,
        status: PaymentTypeStatus.ACTIVE,
      },
    });
  });

  it("defaults to the company's Cash Payment Type when no payment ID is supplied", async () => {
    const cash = { id: 3n, name: 'Cash', classification: 'CASH' };
    findFirst.mockResolvedValue(cash);

    await expect(service['resolvePaymentType'](prisma, 12, null)).resolves.toBe(cash);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 12, classification: 'CASH', status: 'ACTIVE' }) }),
    );
  });

  it('rejects a cash receipt when the company has no Cash Payment Type', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service['resolvePaymentType'](prisma, 12, null)).rejects.toThrow('Set up a Payment Type classified as Cash first.');
  });

  it('rejects a payment ID that does not reference an active company payment type', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service['resolvePaymentType'](prisma, 12, '31')).rejects.toThrow(
      new BadRequestException('Payment type must reference an active company payment type.'),
    );
  });
});

describe('ProvisionalReceiptService entry persistence', () => {
  const service = new ProvisionalReceiptService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, {} as ProvisionalReceiptAccountingService);

  it('stores each collection item and its hidden columns in ProvisionalReceiptDetails', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      provisionalReceiptDetails: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany },
    } as unknown as Prisma.TransactionClient;
    const input: ProvisionalReceiptDetailDto = {
      lineNumber: 1,
      checkNo: 'CHK-001',
      checkDate: '2026-10-24',
      description: 'Service Revenue',
      partyCode: 'PM-1',
      partyName: 'Customer',
      particulars: 'Collection',
      referenceNo: 'REF-1',
      responsibilityCenter: 'Sales',
      vatType: 'Output VAT (12%)',
      vatPercent: 12,
      cwtCode: 'WC160',
      cwtPercent: 2,
      netAmount: 44000,
      vatAmount: 6000,
      ewtAmount: 1000,
      grossAmount: 50000,
      totalReceived: 49000,
    };

    await service['replaceDetails'](tx, 7n, 1, 2, [{ input, responsibilityCenter: null }]);

    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          provisionalReceiptId: 7n,
          companyId: 1,
          branchUnitId: 2,
          lineNumber: 1,
          checkNo: 'CHK-001',
          checkDate: '2026-10-24',
          description: 'Service Revenue',
          partyCodeSnapshot: 'PM-1',
          partyNameSnapshot: 'Customer',
          particulars: 'Collection',
          referenceNo: 'REF-1',
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: 'Sales',
          vatType: 'Output VAT (12%)',
          vatPercent: 12,
          cwtCode: 'WC160',
          cwtPercent: 2,
          netAmount: 44000,
          vatAmount: 6000,
          ewtAmount: 1000,
          grossAmount: 50000,
          totalReceived: 49000,
        },
      ],
    });
  });

  it('stores accounting rows under JournalEntryHeader with nested JournalEntryDetail rows', async () => {
    const create = jest.fn<Promise<unknown>, [Prisma.JournalEntryHeaderCreateArgs]>().mockResolvedValue({});
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      journalEntryHeader: { create, deleteMany, aggregate: jest.fn().mockResolvedValue({ _max: { jeno: 4n } }) },
    } as unknown as Prisma.TransactionClient;
    const journalEntries = [
      { debit: 500, credit: 0, accountCode: '1010103001', accountTitle: 'Cash in Bank' },
      { debit: 0, credit: 500, accountCode: '4020000001', accountTitle: 'Service Revenue' },
    ].map((entry, index) => ({
      account: null,
      responsibilityCenter: null,
      input: { ...entry, lineNumber: index + 1, currencyCode: 'PHP', exchangeRate: 1, partyCode: 'PM-1', partyName: 'Customer' },
    }));

    await service['replaceJournalEntries'](tx, 7n, 1, 2, 'PHP', 1, journalEntries);

    expect(deleteMany).toHaveBeenCalledWith({ where: { referenceId: 7n, referenceType: 'PVR' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      data: {
        referenceId: 7n,
        referenceType: 'PVR',
        companyId: 1,
        branchUnitId: 2,
        jeno: 5n,
        totalDebit: 500,
        totalCredit: 500,
        details: {
          create: [
            { lineNumber: 1, debit: 500, credit: 0, partyCodeSnapshot: 'PM-1' },
            { lineNumber: 2, debit: 0, credit: 500, partyNameSnapshot: 'Customer' },
          ],
        },
      },
    });
  });
});

describe('ProvisionalReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new ProvisionalReceiptService({ persistence: {} } as unknown as BooksPrismaService, core, {} as ProvisionalReceiptAccountingService);
  const user = { companyId: 12, role: 'USER', permissions: ['OTHER:create', 'OTHER:update'] } as unknown as AuthUser;

  it('denies create, update, and approval submission without module permissions', async () => {
    await expect(service.create(user, {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(user, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus(user, '1', { status: 'FOR_APPROVAL' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ProvisionalReceiptService submission approval', () => {
  const approver = { userId: 1, sequence: 1 };
  const serviceWithRules = (rules: unknown[]) => {
    const prisma = {
      approvalRule: { findMany: jest.fn().mockResolvedValue(rules), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new ProvisionalReceiptService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {} as ProvisionalReceiptAccountingService,
    );
    return service as unknown as { resolveSubmissionStatus: (companyId: number, status: string, amount: number) => Promise<string> };
  };

  it('sends a submitted receipt to approval when an approver is set up', async () => {
    const service = serviceWithRules([
      { ruleType: 'default', routeName: 'Default', amount: '', amountRule: 'greaterThan', approverSetup: { type: 'Approver-based', approvers: [approver] } },
    ]);
    await expect(service.resolveSubmissionStatus(12, 'FOR_APPROVAL', 500)).resolves.toBe('FOR_APPROVAL');
  });

  it('refuses to submit a receipt when no approver is set up, so it stays a draft', async () => {
    const service = serviceWithRules([]);
    await expect(service.resolveSubmissionStatus(12, 'FOR_APPROVAL', 500)).rejects.toThrow('No active approval workflow');
  });
});

describe('ProvisionalReceiptService posting', () => {
  it('does not allow the regular status endpoint to post a receipt awaiting approval', () => {
    const service = new ProvisionalReceiptService({} as BooksPrismaService, {} as CoreLookupService, {} as ProvisionalReceiptAccountingService);
    expect(() => service['ensureStatusTransitionAllowed']('FOR_APPROVAL', 'POSTED')).toThrow('Cannot move Provisional Receipt from FOR_APPROVAL to POSTED.');
  });
});
