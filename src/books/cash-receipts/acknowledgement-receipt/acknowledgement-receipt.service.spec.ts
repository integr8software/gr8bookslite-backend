import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AcknowledgementReceiptStatus, PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { AcknowledgementReceiptDetailDto } from './dto/acknowledgement-receipt-detail.dto';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';
import { AcknowledgementReceiptService } from './acknowledgement-receipt.service';
import type { AcknowledgementReceiptAccountingService } from './services/acknowledgement-receipt-accounting.service';

const dummyCore = {
  createAuditLog: jest.fn().mockResolvedValue({}),
  assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  auditUserNames: jest.fn().mockResolvedValue(new Map()),
  numberingReferences: jest.fn().mockReturnValue({}),
  findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
} as unknown as CoreLookupService;

describe('AcknowledgementReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  } as unknown as Prisma.TransactionClient;
  const service = new AcknowledgementReceiptService(
    { persistence: prisma } as unknown as BooksPrismaService,
    dummyCore,
    {} as AcknowledgementReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
    {} as CashAdvanceSettlementService,
  );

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

describe('AcknowledgementReceiptService entry persistence', () => {
  const service = new AcknowledgementReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    dummyCore,
    {} as AcknowledgementReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
    {} as CashAdvanceSettlementService,
  );

  it('stores each collection item and its hidden columns in AcknowledgementReceiptDetails', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      acknowledgementReceiptDetails: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany },
    } as unknown as Prisma.TransactionClient;
    const input: AcknowledgementReceiptDetailDto = {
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

    await service['replaceDetails'](tx, 7n, 1, 2, [
      { account: { id: 31n, accountCode: '1130', accountTitle: 'Advances to Employees' }, input, responsibilityCenter: null },
    ]);

    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          accountId: 31n,
          accountCodeSnapshot: '1130',
          accountTitleSnapshot: 'Advances to Employees',
          acknowledgementReceiptId: 7n,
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

    expect(deleteMany).toHaveBeenCalledWith({ where: { referenceId: 7n, referenceType: 'AR' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      data: {
        referenceId: 7n,
        referenceType: 'AR',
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

describe('AcknowledgementReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new AcknowledgementReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    core,
    {} as AcknowledgementReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
    {} as CashAdvanceSettlementService,
  );
  const user = { companyId: 12, role: 'USER', permissions: ['OTHER:create', 'OTHER:update'] } as unknown as AuthUser;

  it('denies create, update, and approval submission without module permissions', async () => {
    await expect(service.create(user, {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(user, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus(user, '1', { status: 'FOR_APPROVAL' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('AcknowledgementReceiptService save submission and audit', () => {
  it.each([true, false])('submits only with an approval workflow (workflow = %s) and synchronizes the journal and audit', async (hasWorkflow) => {
    const target = AcknowledgementReceiptStatus.FOR_APPROVAL;
    const current = {
      id: 18n,
      branchUnitId: 4,
      status: AcknowledgementReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'AR-18',
      receiptNo: 'AR-18',
      partyCodeSnapshot: 'EMP-18',
      currencyCode: 'PHP',
      exchangeRate: 1,
      grossAmount: 500,
      details: [],
      journalEntries: [],
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...current, ...data }));
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const createAuditLog = jest.fn().mockResolvedValue({});
    const reserveCopiedSettlement = jest.fn().mockResolvedValue(undefined);
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      approvalRule: {
        findMany: jest.fn().mockResolvedValue(
          (hasWorkflow ? { id: 1 } : null)
            ? [
                {
                  ruleType: 'default',
                  routeName: 'Default',
                  amount: '',
                  amountRule: 'greaterThan',
                  approverSetup: { type: 'Approver-based', approvers: [{ userId: 1, sequence: 1 }] },
                },
              ]
            : [],
        ),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
      acknowledgementReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(current), update },
      journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null), updateMany },
      cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue({ cashAdvanceId: 9n, purpose: 'REFUND' }) },
    };
    const provider = {
      persistence: { ...tx, $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined), createAuditLog } as unknown as CoreLookupService;
    const accounting = { validatePersistedPayload: jest.fn() } as unknown as AcknowledgementReceiptAccountingService;
    const settlement = { reserveCopiedSettlement } as unknown as CashAdvanceSettlementService;
    const service = new AcknowledgementReceiptService(provider, core, accounting, {} as JournalVoucherCopySourceService, settlement);
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    const internals = service as unknown as {
      attachJournalEntries: (rows: unknown[]) => Promise<unknown[]>;
      mapReceiptsWithAuditUsers: (rows: unknown[]) => Promise<unknown[]>;
    };
    jest.spyOn(internals, 'attachJournalEntries').mockImplementation(async (rows) => rows);
    jest.spyOn(internals, 'mapReceiptsWithAuditUsers').mockImplementation(async (rows) => rows);
    if (!hasWorkflow) {
      // Nobody can approve it: it stays a draft with its temporary number and is never posted.
      await expect(
        service.updateStatus({ id: 2, companyId: 12, permissions: ['AR:update'] } as AuthUser, '18', { status: AcknowledgementReceiptStatus.FOR_APPROVAL }),
      ).rejects.toThrow('No active approval workflow');
      expect(update).not.toHaveBeenCalled();
      expect(updateMany).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(reserveCopiedSettlement).not.toHaveBeenCalled();
      return;
    }
    const result = await service.updateStatus({ id: 2, companyId: 12, permissions: ['AR:update'] } as AuthUser, '18', {
      status: AcknowledgementReceiptStatus.FOR_APPROVAL,
    });
    expect(result.receipt.status).toBe(target);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'For Approval' }) }));
    expect(createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 2,
        companyId: 12,
        entityType: 'Acknowledgement Receipt',
        entityId: '18',
        action: 'STATUS_CHANGE',
        metadata: expect.objectContaining({ status: target, module: 'Acknowledgement Receipt', referenceNo: 'AR-18' }),
      }),
    });
    expect(reserveCopiedSettlement).not.toHaveBeenCalled();
  });
});

describe('AcknowledgementReceiptService posting', () => {
  it('does not allow the regular status endpoint to post a receipt awaiting approval', () => {
    const service = new AcknowledgementReceiptService(
      {} as BooksPrismaService,
      {} as CoreLookupService,
      {} as AcknowledgementReceiptAccountingService,
      {} as JournalVoucherCopySourceService,
      {} as CashAdvanceSettlementService,
    );
    expect(() => service['ensureStatusTransitionAllowed']('FOR_APPROVAL', 'POSTED')).toThrow(
      'Cannot move Acknowledgement Receipt from FOR_APPROVAL to POSTED.',
    );
  });
});
