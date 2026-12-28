import { BadRequestException } from '@nestjs/common';
import { BillingInvoiceStatus, Prisma } from '#gr8neo/prisma/books';
import { BillingInvoiceService } from './billing-invoice.service';
import { BillingInvoiceAccountingService } from './services/billing-invoice-accounting.service';

type BillingInvoiceServiceInternals = {
  ensureStatusTransitionAllowed: (currentStatus: BillingInvoiceStatus, targetStatus: BillingInvoiceStatus) => void;
  normalizeStatus: (status: string) => BillingInvoiceStatus;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
};

describe('BillingInvoiceService', () => {
  const service = new BillingInvoiceService(
    { persistence: {} } as never,
    {} as never,
    {} as BillingInvoiceAccountingService,
  ) as unknown as BillingInvoiceServiceInternals;

  it('allows only billing invoice lifecycle transitions supported by the workflow', () => {
    const allowedTransitions: Array<[BillingInvoiceStatus, BillingInvoiceStatus]> = [
      [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.CANCELLED],
      [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.DISAPPROVED],
      [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.FOR_APPROVAL],
      [BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.CANCELLED],
      [BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.DISAPPROVED],
      [BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.POSTED],
      [BillingInvoiceStatus.DISAPPROVED, BillingInvoiceStatus.DRAFT],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(BillingInvoiceStatus.POSTED, BillingInvoiceStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(BillingInvoiceStatus.CANCELLED, BillingInvoiceStatus.FOR_APPROVAL)).toThrow(BadRequestException);
  });

  it('lists attachment details without the file data', async () => {
    const invoice = { id: 5n, attachments: [{ id: '1', name: 'bi.pdf', size: 3, dataUrl: 'data:application/pdf;base64,QUJD' }] };
    const listService = new BillingInvoiceService(
      { persistence: { billingInvoice: { findMany: jest.fn().mockResolvedValue([invoice]), count: jest.fn().mockResolvedValue(1) } } } as never,
      {} as never,
      {} as BillingInvoiceAccountingService,
    );
    const attachJournalEntries = jest.fn().mockResolvedValue([]);
    Object.assign(listService, {
      attachJournalEntries,
      buildListWhere: jest.fn().mockReturnValue({}),
      ensureCan: jest.fn(),
      ensureCompanyAccess: jest.fn().mockResolvedValue(undefined),
      getPermissions: jest.fn(),
      getStatistics: jest.fn(),
      mapInvoicesWithAuditUsers: jest.fn().mockResolvedValue([]),
      resolveBranchUnitId: jest.fn().mockResolvedValue(4),
    });

    await listService.findAll({ id: 9, companyId: 12 } as never, {});

    expect(attachJournalEntries).toHaveBeenCalledWith([{ id: 5n, attachments: [{ id: '1', name: 'bi.pdf', size: 3 }] }]);
  });

  it('normalizes UI status labels into persisted billing invoice statuses', () => {
    expect(service.normalizeStatus('for approval')).toBe(BillingInvoiceStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('For-Approval')).toBe(BillingInvoiceStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('posted')).toBe(BillingInvoiceStatus.POSTED);
    expect(() => service.normalizeStatus('approved')).toThrow(BadRequestException);
  });

  it('locks journal-number allocation before reading the latest billing invoice journal number', async () => {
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

  describe('save and submit', () => {
    type SubmissionInternals = {
      applySubmission: (tx: Prisma.TransactionClient, id: bigint, companyId: number, userId: number, submit?: boolean) => Promise<void>;
    };
    const createTx = () => ({
      billingInvoice: { update: jest.fn().mockResolvedValue({}) },
      journalEntryHeader: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    });

    it('moves a submitted invoice and its journal to For Approval', async () => {
      const tx = createTx();
      await (service as unknown as SubmissionInternals).applySubmission(tx as unknown as Prisma.TransactionClient, 5n, 3, 9, true);

      expect(tx.billingInvoice.update).toHaveBeenCalledWith({
        where: { id: 5n },
        data: { status: BillingInvoiceStatus.FOR_APPROVAL, updatedByUserId: 9 },
      });
      expect(tx.journalEntryHeader.updateMany).toHaveBeenCalledWith({
        where: { companyId: 3, referenceId: 5n, referenceType: 'BI' },
        data: { status: 'For Approval' },
      });
    });

    it('keeps a draft save as Draft', async () => {
      const tx = createTx();
      await (service as unknown as SubmissionInternals).applySubmission(tx as unknown as Prisma.TransactionClient, 5n, 3, 9, false);

      expect(tx.billingInvoice.update).not.toHaveBeenCalled();
      expect(tx.journalEntryHeader.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('updateStatus journal sync', () => {
    const createStatusService = (currentStatus: BillingInvoiceStatus, currentTransactionNo = 'BI-1') => {
      const journalUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
      const invoiceUpdate = jest
        .fn()
        .mockImplementation(({ data }: { data: { status: BillingInvoiceStatus } }) => Promise.resolve({ id: 5n, transactionNo: 'BI-1', status: data.status }));
      const tx = { billingInvoice: { update: invoiceUpdate }, journalEntryHeader: { updateMany: journalUpdateMany } };
      const persistence = { $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)) };
      const statusService = new BillingInvoiceService(
        { persistence } as never,
        {} as never,
        { validatePersistedPayload: jest.fn() } as unknown as BillingInvoiceAccountingService,
      );
      const internals = statusService as unknown as Record<string, unknown>;
      internals.getActiveCompanyId = () => 3;
      internals.ensureCompanyAccess = jest.fn().mockResolvedValue(undefined);
      internals.ensureCan = jest.fn();
      internals.findInvoiceOrThrow = jest
        .fn()
        .mockResolvedValue({ id: 5n, branchUnitId: 2, transactionNo: currentTransactionNo, status: currentStatus, details: [], journalEntries: [] });
      internals.resolveTransactionNumberForCreate = jest.fn().mockResolvedValue('BI000007');
      internals.attachJournalEntries = jest.fn((invoices: unknown[]) => Promise.resolve(invoices));
      internals.mapInvoicesWithAuditUsers = jest.fn((invoices: unknown[]) => Promise.resolve(invoices));
      internals.writeDocumentAudit = jest.fn().mockResolvedValue(undefined);
      internals.getPermissions = jest.fn().mockReturnValue({});
      return { invoiceUpdate, journalUpdateMany, statusService };
    };

    it.each([
      [BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.POSTED, 'Posted'],
      [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.CANCELLED, 'Cancelled'],
      [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.FOR_APPROVAL, 'For Approval'],
    ])('moves the BI journal header from %s to %s as %s', async (currentStatus, targetStatus, journalStatus) => {
      const { journalUpdateMany, statusService } = createStatusService(currentStatus);

      await statusService.updateStatus({ id: 1 } as never, '5', { status: targetStatus });

      expect(journalUpdateMany).toHaveBeenCalledWith({
        where: { companyId: 3, referenceId: 5n, referenceType: 'BI' },
        data: { status: journalStatus },
      });
    });

    it('replaces a temporary number with the official BI number when posted', async () => {
      const { invoiceUpdate, journalUpdateMany, statusService } = createStatusService(BillingInvoiceStatus.FOR_APPROVAL, 'BITMP-000002');

      await statusService.updateStatus({ id: 1 } as never, '5', { status: BillingInvoiceStatus.POSTED });

      expect(invoiceUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ transactionNo: 'BI000007' }) }));
      expect(journalUpdateMany).toHaveBeenCalledWith({
        where: { companyId: 3, referenceId: 5n, referenceType: 'BI' },
        data: { status: 'Posted', referenceNo: 'BI000007' },
      });
    });

    it('keeps a temporary number while the invoice waits for approval', async () => {
      const { invoiceUpdate, statusService } = createStatusService(BillingInvoiceStatus.DRAFT, 'BITMP-000002');

      await statusService.updateStatus({ id: 1 } as never, '5', { status: BillingInvoiceStatus.FOR_APPROVAL });

      expect(invoiceUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ transactionNo: 'BITMP-000002' }) }));
    });
  });
});
