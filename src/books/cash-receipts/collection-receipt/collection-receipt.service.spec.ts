import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CollectionReceiptStatus, PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { CollectionReceiptDetailDto } from './dto/collection-receipt-detail.dto';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CollectionReceiptService, resolveCollectionReceiptNo } from './collection-receipt.service';
import type { CollectionReceiptAccountingService } from './services/collection-receipt-accounting.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';

jest.mock('./utils/collection-receipt-invoice-balance', () => ({ assertCollectionReceiptInvoiceBalance: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../sales/sales-flow-fifo', () => ({ assertFirstInvoiceForCollection: jest.fn().mockResolvedValue(undefined) }));

describe('CollectionReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  };
  const prismaProvider = { persistence: prisma } as unknown as BooksPrismaService;
  const core = {} as CoreLookupService;
  const service = new CollectionReceiptService(prismaProvider, core, {} as CollectionReceiptAccountingService, {} as CashAdvanceSettlementService);

  beforeEach(() => {
    findFirst.mockReset();
  });

  it('allows a draft without a customer', async () => {
    await expect(service['resolveParty'](prisma as unknown as Prisma.TransactionClient, 12, { partyCode: '' })).resolves.toBeNull();
  });

  it('accepts an active payment type belonging to the receipt company', async () => {
    const paymentType = {
      companyId: 12,
      id: 31n,
      status: PaymentTypeStatus.ACTIVE,
    } as PaymentType;
    findFirst.mockResolvedValue(paymentType);

    await expect(service['resolvePaymentType'](prisma as never, 12, '31')).resolves.toBe(paymentType);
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

    await expect(service['resolvePaymentType'](prisma as never, 12, null)).resolves.toBe(cash);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 12, classification: 'CASH', status: 'ACTIVE' }) }),
    );
  });

  it('rejects a cash receipt when the company has no Cash Payment Type', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service['resolvePaymentType'](prisma as never, 12, null)).rejects.toThrow('Set up a Payment Type classified as Cash first.');
  });

  it('rejects a payment ID that does not reference an active company payment type', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service['resolvePaymentType'](prisma as never, 12, '31')).rejects.toThrow(
      new BadRequestException('Payment type must reference an active company payment type.'),
    );
  });
});

describe('collection receipt number resolution', () => {
  it('replaces a temporary receipt number when it mirrors the generated transaction number', () => {
    expect(resolveCollectionReceiptNo('CR-TMP-000001', 'CR-TMP-000001', 'CR-2026-000001')).toBe('CR-2026-000001');
  });

  it('keeps a separate receipt number and defaults a missing receipt number to the transaction number', () => {
    expect(resolveCollectionReceiptNo('CUSTOMER-RCPT-7', 'CR-TMP-000001', 'CR-2026-000001')).toBe('CUSTOMER-RCPT-7');
    expect(resolveCollectionReceiptNo(null, 'CR-TMP-000001', 'CR-2026-000001')).toBe('CR-2026-000001');
  });
});

describe('CollectionReceiptService approval transitions', () => {
  const service = new CollectionReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    {} as CoreLookupService,
    {} as CollectionReceiptAccountingService,
    {} as CashAdvanceSettlementService,
  );

  it('allows a draft receipt to be submitted for approval', () => {
    expect(() => service['ensureStatusTransitionAllowed'](CollectionReceiptStatus.DRAFT, CollectionReceiptStatus.FOR_APPROVAL)).not.toThrow();
  });

  it('does not allow the regular status endpoint to post a receipt awaiting approval', () => {
    expect(() => service['ensureStatusTransitionAllowed'](CollectionReceiptStatus.FOR_APPROVAL, CollectionReceiptStatus.POSTED)).toThrow(
      new BadRequestException('Cannot move Collection Receipt from FOR_APPROVAL to POSTED.'),
    );
  });
});

describe('CollectionReceiptService approval journal sync', () => {
  it('moves the journal to For Approval when a CA refund CR is submitted', async () => {
    const current = {
      id: 7n,
      status: CollectionReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'CR-7',
      partyCodeSnapshot: 'EMP-7',
      currencyCode: 'PHP',
      exchangeRate: 1,
      grossAmount: 500,
      details: [],
      journalEntries: [],
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      collectionReceipt: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(current),
        update: jest.fn().mockResolvedValue({ ...current, status: CollectionReceiptStatus.FOR_APPROVAL }),
      },
      journalEntryHeader: { updateMany },
    };
    const service = new CollectionReceiptService(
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
          $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
        },
      } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn().mockResolvedValue(undefined), createAuditLog: jest.fn().mockResolvedValue({}) } as unknown as CoreLookupService,
      { validatePersistedPayload: jest.fn() } as unknown as CollectionReceiptAccountingService,
      {} as CashAdvanceSettlementService,
    );
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    jest.spyOn(service as never, 'attachJournalEntries').mockResolvedValue([current] as never);
    jest.spyOn(service as never, 'mapReceiptsWithAuditUsers').mockResolvedValue([current] as never);

    await service.updateStatus({ id: 2, companyId: 12, permissions: ['CR:update'] } as AuthUser, '7', { status: 'FOR_APPROVAL' });
    expect(updateMany).toHaveBeenCalledWith({
      where: { companyId: 12, referenceId: 7n, referenceType: 'CR' },
      data: { status: 'For Approval' },
    });
  });
});

describe('CollectionReceiptService entry persistence', () => {
  const service = new CollectionReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    {} as CoreLookupService,
    {} as CollectionReceiptAccountingService,
    {} as CashAdvanceSettlementService,
  );

  it('keeps a draft without journal entries free of a journal header', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const create = jest.fn();
    const tx = { journalEntryHeader: { create, deleteMany } } as unknown as Prisma.TransactionClient;

    await service['replaceJournalEntries'](tx, 7n, 1, 2, 'PHP', 1, []);

    expect(deleteMany).toHaveBeenCalledWith({ where: { referenceId: 7n, referenceType: 'CR' } });
    expect(create).not.toHaveBeenCalled();
  });

  it('stores each collection item and its hidden columns in CollectionReceiptDetails', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      collectionReceiptDetails: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany },
    } as unknown as Prisma.TransactionClient;
    const input: CollectionReceiptDetailDto = {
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
          billingId: null,
          billingInvoiceId: null,
          billingStatementId: null,
          salesInvoiceId: null,
          serviceInvoiceId: null,
          accountId: 31n,
          accountCodeSnapshot: '1130',
          accountTitleSnapshot: 'Advances to Employees',
          collectionReceiptId: 7n,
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

    expect(deleteMany).toHaveBeenCalledWith({ where: { referenceId: 7n, referenceType: 'CR' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      data: {
        referenceId: 7n,
        referenceType: 'CR',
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

describe('CollectionReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new CollectionReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    core,
    {} as CollectionReceiptAccountingService,
    {} as CashAdvanceSettlementService,
  );
  const user = { companyId: 12, role: 'USER', permissions: ['OTHER:create', 'OTHER:update'] } as unknown as AuthUser;

  it('denies create, update, and approval submission without module permissions', async () => {
    await expect(service.create(user, {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(user, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus(user, '1', { status: 'FOR_APPROVAL' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('CollectionReceiptService save submission and audit', () => {
  it.each([true, false])('submits with approval workflow = %s and synchronizes the journal and audit', async (hasWorkflow) => {
    const target = hasWorkflow ? CollectionReceiptStatus.FOR_APPROVAL : CollectionReceiptStatus.POSTED;
    const current = {
      id: 18n,
      branchUnitId: 4,
      status: CollectionReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'CR-18',
      receiptNo: 'CR-18',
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
      collectionReceipt: { findUniqueOrThrow: jest.fn().mockResolvedValue(current), update },
      journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null), updateMany },
      cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue({ cashAdvanceId: 9n, purpose: 'REFUND' }) },
    };
    const provider = {
      persistence: { ...tx, $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined), createAuditLog } as unknown as CoreLookupService;
    const accounting = { validatePersistedPayload: jest.fn() } as unknown as CollectionReceiptAccountingService;
    const settlement = { reserveCopiedSettlement } as unknown as CashAdvanceSettlementService;
    const service = new CollectionReceiptService(provider, core, accounting, settlement);
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    const internals = service as unknown as {
      attachJournalEntries: (rows: unknown[]) => Promise<unknown[]>;
      mapReceiptsWithAuditUsers: (rows: unknown[]) => Promise<unknown[]>;
    };
    jest.spyOn(internals, 'attachJournalEntries').mockImplementation(async (rows) => rows);
    jest.spyOn(internals, 'mapReceiptsWithAuditUsers').mockImplementation(async (rows) => rows);
    const result = await service.updateStatus({ id: 2, companyId: 12, permissions: ['CR:update'] } as AuthUser, '18', {
      status: CollectionReceiptStatus.FOR_APPROVAL,
    });
    expect(result.receipt.status).toBe(target);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: hasWorkflow ? 'For Approval' : 'Posted' }) }));
    expect(createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 2,
        companyId: 12,
        entityType: 'Collection Receipt',
        entityId: '18',
        action: 'STATUS_CHANGE',
        metadata: expect.objectContaining({ status: target, module: 'Collection Receipt', referenceNo: 'CR-18' }),
      }),
    });
    if (hasWorkflow) expect(reserveCopiedSettlement).not.toHaveBeenCalled();
    else
      expect(reserveCopiedSettlement).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        expect.objectContaining({ advanceId: 9n, documentType: 'CR', documentId: 18n, purpose: 'REFUND' }),
      );
  });
});
