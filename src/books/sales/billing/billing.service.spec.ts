import { BadRequestException } from '@nestjs/common';
import { BillingStatus, Prisma } from '#gr8neo/prisma/books';
import { BillingService, resolveBillingInvoiceNo } from './billing.service';
import { BillingAccountingService } from './services/billing-accounting.service';

type BillingServiceInternals = {
  ensureStatusTransitionAllowed: (currentStatus: BillingStatus, targetStatus: BillingStatus) => void;
  normalizeStatus: (status: string) => BillingStatus;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
  replaceDetails: (tx: Prisma.TransactionClient, billingId: bigint, companyId: number, branchUnitId: number, details: []) => Promise<void>;
  replaceJournalEntries: (
    tx: Prisma.TransactionClient,
    billingId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    entries: [],
    status: BillingStatus,
  ) => Promise<void>;
};

describe('BillingService', () => {
  const service = new BillingService({ persistence: {} } as never, {} as never, {} as BillingAccountingService) as unknown as BillingServiceInternals;

  it('allows only billing lifecycle transitions supported by the workflow', () => {
    const allowedTransitions: Array<[BillingStatus, BillingStatus]> = [
      [BillingStatus.DRAFT, BillingStatus.CANCELLED],
      [BillingStatus.DRAFT, BillingStatus.DISAPPROVED],
      [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL],
      [BillingStatus.FOR_APPROVAL, BillingStatus.CANCELLED],
      [BillingStatus.FOR_APPROVAL, BillingStatus.DISAPPROVED],
      [BillingStatus.FOR_APPROVAL, BillingStatus.POSTED],
      [BillingStatus.DISAPPROVED, BillingStatus.DRAFT],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(BillingStatus.POSTED, BillingStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(BillingStatus.CANCELLED, BillingStatus.FOR_APPROVAL)).toThrow(BadRequestException);
  });

  it('normalizes UI status labels into persisted billing statuses', () => {
    expect(service.normalizeStatus('for approval')).toBe(BillingStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('For-Approval')).toBe(BillingStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('posted')).toBe(BillingStatus.POSTED);
    expect(() => service.normalizeStatus('approved')).toThrow(BadRequestException);
  });

  it('stores an empty draft without creating detail or journal rows', async () => {
    const deleteDetails = jest.fn().mockResolvedValue({ count: 0 });
    const deleteJournal = jest.fn().mockResolvedValue({ count: 0 });
    const transaction = {
      billingDetails: { deleteMany: deleteDetails },
      journalEntryHeader: { deleteMany: deleteJournal },
    } as unknown as Prisma.TransactionClient;

    await service.replaceDetails(transaction, 1n, 1, 1, []);
    await service.replaceJournalEntries(transaction, 1n, 1, 1, 'PHP', 1, [], BillingStatus.DRAFT);

    expect(deleteDetails).toHaveBeenCalledTimes(1);
    expect(deleteJournal).toHaveBeenCalledTimes(1);
  });

  it('locks journal-number allocation before reading the latest billing journal number', async () => {
    const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
    const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: 7n } });
    const transaction = {
      $executeRaw: executeRaw,
      journalEntryHeader: { aggregate },
    } as unknown as Prisma.TransactionClient;

    await expect(service.resolveNextJournalEntryNo(transaction, 4)).resolves.toBe(8n);
    expect(executeRaw.mock.calls[0][1]).toBe((9081n << 32n) + 4n);
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(aggregate.mock.invocationCallOrder[0]);
  });
});

describe('billing invoice number handling', () => {
  it('keeps a duplicated invoice number empty instead of mirroring the transaction number', () => {
    expect(
      resolveBillingInvoiceNo('B-TMP-000001', 'B-TMP-000001', {
        invoiceNo: 'B-TMP-000001',
        transactionNo: 'B-TMP-000001',
      }),
    ).toBeNull();
  });

  it('preserves an independently entered invoice number', () => {
    expect(
      resolveBillingInvoiceNo('INVOICE-7', 'B-TMP-000001', {
        invoiceNo: 'INVOICE-7',
        transactionNo: 'B-TMP-000001',
      }),
    ).toBe('INVOICE-7');
  });
});
