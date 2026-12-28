import { BadRequestException } from '@nestjs/common';
import { PartyClassification, Prisma, ServiceInvoiceStatus, TermDateMode, TermStatus } from '#gr8neo/prisma/books';
import { mapServiceInvoice } from './mappers/service-invoice.mapper';
import { ServiceInvoiceService } from './service-invoice.service';
import { ServiceInvoiceAccountingService } from './services/service-invoice-accounting.service';

type ServiceInvoiceServiceInternals = {
  assertApprovedServiceQuotationReference: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    referenceNo?: string | null,
  ) => Promise<void>;
  ensureStatusTransitionAllowed: (currentStatus: ServiceInvoiceStatus, targetStatus: ServiceInvoiceStatus) => void;
  getPartyName: (party: Record<string, unknown>, fallback?: string | null) => string;
  normalizeInvoiceInput: (dto: Record<string, unknown>) => { dateFrom: Date | null; dateTo: Date | null };
  normalizeStatus: (status: string) => ServiceInvoiceStatus;
  resolveDueDate: (dates: { documentDate: Date; dueDate: Date }, term: unknown) => Date;
  resolveTerm: (tx: unknown, companyId: number, dto: { termId?: string | null; terms?: string | null }, savedTermId?: bigint | null) => Promise<unknown>;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
  replaceDetails: (tx: Prisma.TransactionClient, invoiceId: bigint, companyId: number, branchUnitId: number, details: []) => Promise<void>;
  replaceJournalEntries: (
    tx: Prisma.TransactionClient,
    invoiceId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    entries: [],
  ) => Promise<void>;
};

describe('ServiceInvoiceService', () => {
  const service = new ServiceInvoiceService(
    { persistence: {} } as never,
    {} as never,
    {} as ServiceInvoiceAccountingService,
    {} as never,
  ) as unknown as ServiceInvoiceServiceInternals;

  it('allows only service invoice lifecycle transitions supported by the workflow', () => {
    const allowedTransitions: Array<[ServiceInvoiceStatus, ServiceInvoiceStatus]> = [
      [ServiceInvoiceStatus.DRAFT, ServiceInvoiceStatus.CANCELLED],
      [ServiceInvoiceStatus.DRAFT, ServiceInvoiceStatus.DISAPPROVED],
      [ServiceInvoiceStatus.DRAFT, ServiceInvoiceStatus.FOR_APPROVAL],
      [ServiceInvoiceStatus.FOR_APPROVAL, ServiceInvoiceStatus.CANCELLED],
      [ServiceInvoiceStatus.FOR_APPROVAL, ServiceInvoiceStatus.DISAPPROVED],
      [ServiceInvoiceStatus.FOR_APPROVAL, ServiceInvoiceStatus.POSTED],
      [ServiceInvoiceStatus.DISAPPROVED, ServiceInvoiceStatus.DRAFT],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(ServiceInvoiceStatus.POSTED, ServiceInvoiceStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(ServiceInvoiceStatus.CANCELLED, ServiceInvoiceStatus.FOR_APPROVAL)).toThrow(BadRequestException);
  });

  it('routes a submitted invoice to approval only when an SVI approval rule applies', async () => {
    const resolveServiceInvoiceSubmissionStatus = jest.fn();
    const submitting = new ServiceInvoiceService(
      { persistence: {} } as never,
      {} as never,
      {} as ServiceInvoiceAccountingService,
      { resolveServiceInvoiceSubmissionStatus } as never,
    ) as unknown as {
      applySubmissionStatus: (tx: unknown, id: bigint, companyId: number, gross: number, userId: number, submit?: boolean) => Promise<void>;
    };
    const tx = { serviceInvoice: { update: jest.fn() } };

    await submitting.applySubmissionStatus(tx, 5n, 7, 549.36, 3, false);
    expect(resolveServiceInvoiceSubmissionStatus).not.toHaveBeenCalled();

    resolveServiceInvoiceSubmissionStatus.mockResolvedValueOnce(ServiceInvoiceStatus.DRAFT);
    await submitting.applySubmissionStatus(tx, 5n, 7, 549.36, 3, true);
    expect(tx.serviceInvoice.update).not.toHaveBeenCalled();

    resolveServiceInvoiceSubmissionStatus.mockResolvedValueOnce(ServiceInvoiceStatus.FOR_APPROVAL);
    await submitting.applySubmissionStatus(tx, 5n, 7, 549.36, 3, true);
    expect(tx.serviceInvoice.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { status: ServiceInvoiceStatus.FOR_APPROVAL, updatedByUserId: 3 } });
  });

  it('uses the person name for individual customers and the party name for companies', () => {
    const individual = {
      classification: PartyClassification.INDIVIDUAL,
      firstName: 'Ralph Vincent',
      middleName: null,
      lastName: 'Hontiveros',
      suffixName: null,
      partyName: 'Demon Slayer Corps.',
      tradeName: 'Demon Slayer Corps.',
      partyCodeNo: 'PM000003',
    };
    const company = { ...individual, classification: PartyClassification.NON_INDIVIDUAL, partyName: 'Acme Corp.' };

    expect(service.getPartyName(individual)).toBe('Ralph Vincent Hontiveros');
    expect(service.getPartyName(company)).toBe('Acme Corp.');
  });

  it('normalizes UI status labels into persisted service invoice statuses', () => {
    expect(service.normalizeStatus('for approval')).toBe(ServiceInvoiceStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('For-Approval')).toBe(ServiceInvoiceStatus.FOR_APPROVAL);
    expect(service.normalizeStatus('posted')).toBe(ServiceInvoiceStatus.POSTED);
    expect(() => service.normalizeStatus('approved')).toThrow(BadRequestException);
  });

  it('requires an approved same-branch Service Quotation when the invoice references SQS', async () => {
    const findFirst = jest.fn().mockResolvedValueOnce({ status: 'Approved' }).mockResolvedValueOnce({ status: 'FOR_APPROVAL' }).mockResolvedValueOnce(null);
    const transaction = { serviceQuotation: { findFirst } } as unknown as Prisma.TransactionClient;

    await expect(service.assertApprovedServiceQuotationReference(transaction, 1, 7, 'SQS-10')).resolves.toBeUndefined();
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 1, branchUnitId: 7, deletedAt: null, transactionNo: 'SQS-10' } }));
    await expect(service.assertApprovedServiceQuotationReference(transaction, 1, 7, 'SQS-11')).rejects.toThrow(BadRequestException);
    await expect(service.assertApprovedServiceQuotationReference(transaction, 1, 7, 'SQS-12')).rejects.toThrow(BadRequestException);
    await expect(service.assertApprovedServiceQuotationReference(transaction, 1, 7, 'PO-20')).resolves.toBeUndefined();
    expect(findFirst).toHaveBeenCalledTimes(3);
  });

  it('stores an empty draft without creating detail or journal rows', async () => {
    const deleteDetails = jest.fn().mockResolvedValue({ count: 0 });
    const deleteJournal = jest.fn().mockResolvedValue({ count: 0 });
    const transaction = {
      serviceInvoiceDetails: { deleteMany: deleteDetails },
      journalEntryHeader: { deleteMany: deleteJournal },
    } as unknown as Prisma.TransactionClient;

    await service.replaceDetails(transaction, 1n, 1, 1, []);
    await service.replaceJournalEntries(transaction, 1n, 1, 1, 'PHP', 1, []);

    expect(deleteDetails).toHaveBeenCalledTimes(1);
    expect(deleteJournal).toHaveBeenCalledTimes(1);
  });

  it('locks journal-number allocation before reading the latest service invoice journal number', async () => {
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

  it('resolves payment terms by name, limited to active non-hour terms of the company', async () => {
    const term = { id: 4n, name: '30 Days' };
    const findFirst = jest.fn().mockResolvedValueOnce(term).mockResolvedValueOnce(null);
    const tx = { term: { findFirst } };

    await expect(service.resolveTerm(tx, 1, { termId: null, terms: ' 30 Days ' })).resolves.toBe(term);
    expect(findFirst).toHaveBeenCalledWith({
      where: { companyId: 1, name: '30 Days', OR: [{ deletedAt: null, dateMode: { not: 'HOUR' }, status: TermStatus.ACTIVE }] },
    });
    await expect(service.resolveTerm(tx, 1, { terms: 'Unknown' })).rejects.toThrow(BadRequestException);
    await expect(service.resolveTerm(tx, 1, { termId: null, terms: '' })).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledTimes(2);
  });

  it('lets an invoice keep its saved term after the term is deactivated', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 9n });

    await service.resolveTerm({ term: { findFirst } }, 1, { terms: 'Old Terms' }, 9n);

    expect(findFirst).toHaveBeenCalledWith({
      where: { companyId: 1, name: 'Old Terms', OR: [{ deletedAt: null, dateMode: { not: 'HOUR' }, status: TermStatus.ACTIVE }, { id: 9n }] },
    });
  });

  it('computes the due date from the term and keeps the typed date without one', () => {
    const dates = { documentDate: new Date('2026-12-14T00:00:00.000Z'), dueDate: new Date('2026-12-20T00:00:00.000Z') };

    expect(service.resolveDueDate(dates, { dateMode: TermDateMode.DAY, period: 30 })).toEqual(new Date('2027-01-13T00:00:00.000Z'));
    expect(service.resolveDueDate(dates, null)).toEqual(dates.dueDate);
  });

  it('returns the customer PO number', () => {
    const invoice = {
      id: 1n,
      documentDate: new Date('2026-12-14'),
      dueDate: new Date('2026-12-14'),
      createdAt: new Date('2026-12-14'),
      updatedAt: new Date('2026-12-14'),
      customerPoNo: 'PO-123',
      details: [],
      journalEntries: [],
    } as unknown as Parameters<typeof mapServiceInvoice>[0];

    expect(mapServiceInvoice(invoice, new Map()).customerPoNo).toBe('PO-123');
  });

  it('returns the service period, or null when it is blank', () => {
    const invoice = {
      id: 1n,
      documentDate: new Date('2026-12-14'),
      dueDate: new Date('2026-12-14'),
      createdAt: new Date('2026-12-14'),
      updatedAt: new Date('2026-12-14'),
      dateFrom: new Date('2026-12-01'),
      dateTo: null,
      details: [],
      journalEntries: [],
    } as unknown as Parameters<typeof mapServiceInvoice>[0];

    expect(mapServiceInvoice(invoice, new Map())).toMatchObject({ dateFrom: '2026-12-01', dateTo: null });
  });

  it('accepts a blank or ordered service period and rejects a reversed one', () => {
    const dto = { currency: 'PHP', documentDate: '2026-12-21', dueDate: '2026-12-21' };

    expect(service.normalizeInvoiceInput(dto)).toMatchObject({ dateFrom: null, dateTo: null });
    expect(service.normalizeInvoiceInput({ ...dto, dateFrom: '2026-12-01', dateTo: '2026-12-31' })).toMatchObject({
      dateFrom: new Date('2026-12-01T00:00:00.000Z'),
      dateTo: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(() => service.normalizeInvoiceInput({ ...dto, dateFrom: '2026-12-31', dateTo: '2026-12-01' })).toThrow('Date To cannot be earlier than Date From.');
  });
});
