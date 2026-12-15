import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OfficialReceiptStatus, PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { OfficialReceiptService } from './official-receipt.service';
import type { OfficialReceiptAccountingService } from './services/official-receipt-accounting.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';

const dummyCore = {
  createAuditLog: jest.fn().mockResolvedValue({}),
  assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  auditUserNames: jest.fn().mockResolvedValue(new Map()),
  numberingReferences: jest.fn().mockReturnValue({}),
  findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
} as unknown as CoreLookupService;

describe('OfficialReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  } as unknown as Prisma.TransactionClient;
  const service = new OfficialReceiptService(
    { persistence: prisma } as unknown as BooksPrismaService,
    dummyCore,
    {} as OfficialReceiptAccountingService,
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

describe('OfficialReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new OfficialReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    core,
    {} as OfficialReceiptAccountingService,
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

describe('OfficialReceiptService approval journal sync', () => {
  it('moves the journal to For Approval with the receipt', async () => {
    const target = OfficialReceiptStatus.FOR_APPROVAL;
    const current = {
      id: 8n,
      status: OfficialReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'OR-8',
      partyCodeSnapshot: 'EMP-8',
      currencyCode: 'PHP',
      exchangeRate: 1,
      grossAmount: 500,
      details: [],
      journalEntries: [],
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue(null) },
      officialReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(current), update: jest.fn().mockResolvedValue({ ...current, status: target }) },
      journalEntryHeader: { updateMany },
    };
    const service = new OfficialReceiptService(
      {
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
            findFirst: jest.fn().mockResolvedValue(null),
          },
          approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
          journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null) },
          approvalTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
          $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      { validatePersistedPayload: jest.fn() } as unknown as OfficialReceiptAccountingService,
      {} as JournalVoucherCopySourceService,
      {} as CashAdvanceSettlementService,
    );
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    jest.spyOn(service as never, 'attachJournalEntries').mockResolvedValue([current] as never);
    jest.spyOn(service as never, 'mapReceiptsWithAuditUsers').mockResolvedValue([current] as never);

    await service.updateStatus({ id: 2, companyId: 12, permissions: ['OR:update'] } as AuthUser, '8', { status: target });
    expect(updateMany).toHaveBeenCalledWith({
      where: { companyId: 12, referenceId: 8n, referenceType: 'OR' },
      data: { status: 'For Approval' },
    });
  });
});

describe('OfficialReceiptService concurrent submission', () => {
  it('does not update the receipt again when another request already submitted it', async () => {
    const current = {
      id: 8n,
      branchUnitId: 4,
      status: OfficialReceiptStatus.DRAFT,
      temporaryId: 'ORTMP-000001',
      transactionNo: 'ORTMP-000001',
      partyCodeSnapshot: 'EMP-8',
      currencyCode: 'PHP',
      exchangeRate: 1,
      grossAmount: 500,
      details: [],
      journalEntries: [],
    };
    const submitted = { ...current, status: OfficialReceiptStatus.FOR_APPROVAL };
    const update = jest.fn();
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      officialReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(submitted), update },
    };
    const service = new OfficialReceiptService(
      {
        persistence: {
          journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null) },
          $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      { validatePersistedPayload: jest.fn() } as unknown as OfficialReceiptAccountingService,
      {} as JournalVoucherCopySourceService,
      {} as CashAdvanceSettlementService,
    );
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    jest.spyOn(service as never, 'resolveSubmissionStatus').mockResolvedValue(OfficialReceiptStatus.FOR_APPROVAL as never);
    jest.spyOn(service as never, 'attachJournalEntries').mockResolvedValue([submitted] as never);
    jest.spyOn(service as never, 'mapReceiptsWithAuditUsers').mockResolvedValue([submitted] as never);

    await service.updateStatus({ id: 2, companyId: 12, permissions: ['OR:update'] } as AuthUser, '8', { status: OfficialReceiptStatus.FOR_APPROVAL });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('OfficialReceiptService save submission and audit', () => {
  it.each([true, false])('submits only with an approval workflow (workflow = %s) and synchronizes the journal and audit', async (hasWorkflow) => {
    const target = OfficialReceiptStatus.FOR_APPROVAL;
    const current = {
      id: 18n,
      branchUnitId: 4,
      status: OfficialReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'OR-18',
      receiptNo: 'OR-18',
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
      officialReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(current), update },
      journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null), updateMany },
      cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue({ cashAdvanceId: 9n, purpose: 'REFUND' }) },
    };
    const provider = {
      persistence: { ...tx, $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined), createAuditLog } as unknown as CoreLookupService;
    const accounting = { validatePersistedPayload: jest.fn() } as unknown as OfficialReceiptAccountingService;
    const settlement = { reserveCopiedSettlement } as unknown as CashAdvanceSettlementService;
    const service = new OfficialReceiptService(provider, core, accounting, {} as JournalVoucherCopySourceService, settlement);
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
        service.updateStatus({ id: 2, companyId: 12, permissions: ['OR:update'] } as AuthUser, '18', { status: OfficialReceiptStatus.FOR_APPROVAL }),
      ).rejects.toThrow('No active approval workflow');
      expect(update).not.toHaveBeenCalled();
      expect(updateMany).not.toHaveBeenCalled();
      expect(createAuditLog).not.toHaveBeenCalled();
      expect(reserveCopiedSettlement).not.toHaveBeenCalled();
      return;
    }
    const result = await service.updateStatus({ id: 2, companyId: 12, permissions: ['OR:update'] } as AuthUser, '18', {
      status: OfficialReceiptStatus.FOR_APPROVAL,
    });
    expect(result.receipt.status).toBe(target);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'For Approval' }) }));
    expect(createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 2,
        companyId: 12,
        entityType: 'Official Receipt',
        entityId: '18',
        action: 'STATUS_CHANGE',
        metadata: expect.objectContaining({ status: target, module: 'Official Receipt', referenceNo: 'OR-18' }),
      }),
    });
    expect(reserveCopiedSettlement).not.toHaveBeenCalled();
  });
});

describe('OfficialReceiptService approval and uncancel status rules', () => {
  const user = { id: 2, companyId: 12, permissions: ['OR:update', 'OR:uncancel'] } as AuthUser;
  const baseReceipt = {
    id: 8n,
    branchUnitId: 4,
    companyId: 12,
    temporaryId: null,
    transactionNo: 'OR-8',
    partyCodeSnapshot: 'EMP-8',
    currencyCode: 'PHP',
    exchangeRate: 1,
    grossAmount: 500,
    fromBankId: null,
    details: [{ checkNo: '', referenceNo: 'JV:JV-1:1', totalReceived: 500 }],
    journalEntries: [],
  };

  function createService(current: Record<string, unknown>, options: { approval?: unknown; validateCopiedDetails?: jest.Mock } = {}) {
    const update = jest.fn().mockResolvedValue({ ...current, status: OfficialReceiptStatus.DRAFT });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue(null) },
      officialReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(current), update },
      journalEntryHeader: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const service = new OfficialReceiptService(
      {
        persistence: {
          approvalTransaction: { findFirst: jest.fn().mockResolvedValue(options.approval ?? null) },
          $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      { validatePersistedPayload: jest.fn() } as unknown as OfficialReceiptAccountingService,
      { validateCopiedDetails: options.validateCopiedDetails ?? jest.fn().mockResolvedValue(undefined) } as unknown as JournalVoucherCopySourceService,
      {} as CashAdvanceSettlementService,
    );
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    jest.spyOn(service as never, 'attachJournalEntries').mockResolvedValue([current] as never);
    jest.spyOn(service as never, 'mapReceiptsWithAuditUsers').mockResolvedValue([current] as never);
    return { service, update };
  }

  it('rejects a direct post of a submitted receipt that has an approval transaction', async () => {
    const { service, update } = createService({ ...baseReceipt, status: OfficialReceiptStatus.FOR_APPROVAL }, { approval: { id: 1 } });

    await expect(service.updateStatus(user, '8', { status: 'POSTED' })).rejects.toThrow('through Approval Management');
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects a direct post of a submitted receipt even before any approver has acted', async () => {
    const { service, update } = createService({ ...baseReceipt, status: OfficialReceiptStatus.FOR_APPROVAL });

    await expect(service.updateStatus(user, '8', { status: 'POSTED' })).rejects.toThrow('Cannot move Official Receipt from FOR_APPROVAL to POSTED.');
    expect(update).not.toHaveBeenCalled();
  });

  it('uncancels to Draft and clears the cancel audit when the copied sources are still available', async () => {
    const { service, update } = createService({ ...baseReceipt, status: OfficialReceiptStatus.CANCELLED });

    await service.updateStatus(user, '8', { status: 'DRAFT' });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: OfficialReceiptStatus.DRAFT, cancelledAt: null, cancelledByUserId: null }),
      }),
    );
  });

  it('keeps the receipt cancelled when a copied source is no longer available', async () => {
    const validateCopiedDetails = jest.fn().mockRejectedValue(new BadRequestException('JV-1 line 1 has no remaining balance.'));
    const { service, update } = createService({ ...baseReceipt, status: OfficialReceiptStatus.CANCELLED }, { validateCopiedDetails });

    await expect(service.updateStatus(user, '8', { status: 'DRAFT' })).rejects.toThrow('Cannot uncancel OR-8: JV-1 line 1 has no remaining balance.');
    expect(update).not.toHaveBeenCalled();
  });
});
