import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { JournalVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { JournalVoucherService } from './journal-voucher.service';
import { GetJournalVoucherListQueryDto } from './dto/get-journal-voucher-list-query.dto';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';

type JournalVoucherServiceInternals = {
  buildListWhere: (companyId: number, branchUnitId: number, query: GetJournalVoucherListQueryDto) => Promise<Prisma.JournalVoucherWhereInput>;
  ensureStatusTransitionAllowed: (currentStatus: JournalVoucherStatus, targetStatus: JournalVoucherStatus) => void;
  getJournalEntryStatus: (status: JournalVoucherStatus) => string;
  resolveSourceVoucherLink: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    details: Array<{ source: string; voucherNo: string }>,
  ) => Promise<{ cvId: bigint | null; dvId: bigint | null }>;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
};

describe('JournalVoucherService', () => {
  const service = new JournalVoucherService(
    ...booksPersistence({}),
    {} as CompanyCurrencyService,
    {} as JournalVoucherAccountingService,
  ) as unknown as JournalVoucherServiceInternals;

  it('allows only JV lifecycle transitions supported by the workflow', () => {
    const allowedTransitions: Array<[JournalVoucherStatus, JournalVoucherStatus]> = [
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.CANCELLED],
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.CANCELLED],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.DISAPPROVED],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.POSTED, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.DISAPPROVED, JournalVoucherStatus.FOR_APPROVAL],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.POSTED, JournalVoucherStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.CANCELLED, JournalVoucherStatus.POSTED)).toThrow(BadRequestException);
  });

  it('maps persisted JV statuses to journal entry status labels', () => {
    expect(service.getJournalEntryStatus(JournalVoucherStatus.DRAFT)).toBe('Draft');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.FOR_APPROVAL)).toBe('For Approval');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.POSTED)).toBe('Posted');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.DISAPPROVED)).toBe('Disapproved');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.CANCELLED)).toBe('Cancelled');
  });

  it('filters JVs by the saved payment voucher source', async () => {
    await expect(service.buildListWhere(17, 4, { sourceVoucherKind: 'CV', sourceVoucherNo: 'CV-001' })).resolves.toMatchObject({
      companyId: 17,
      branchUnitId: 4,
      sourceDetails: { array_contains: [{ source: 'CV', voucherNo: 'CV-001' }] },
    });
  });

  it('links a copied JV to the posted voucher in its company and branch', async () => {
    const findCashVoucher = jest.fn().mockResolvedValue({ id: 31n });
    const findDisbursementVoucher = jest.fn().mockResolvedValue({ id: 42n });
    const tx = {
      cashVoucher: { findFirst: findCashVoucher },
      disbursementVoucher: { findFirst: findDisbursementVoucher },
    } as unknown as Prisma.TransactionClient;

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'CV', voucherNo: 'CV-001' }])).resolves.toEqual({ cvId: 31n, dvId: null });
    expect(findCashVoucher).toHaveBeenCalledWith({
      where: { companyId: 17, branchUnitId: 4, transactionNo: 'CV-001', status: 'POSTED', deletedAt: null },
      select: { id: true },
    });

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV-001' }])).resolves.toEqual({ cvId: null, dvId: 42n });
    expect(findDisbursementVoucher).toHaveBeenCalledWith({
      where: { companyId: 17, branchUnitId: 4, transactionNo: 'DV-001', status: 'POSTED', deletedAt: null },
      select: { id: true },
    });
  });

  it('rejects missing or multiple copied voucher references', async () => {
    const tx = {
      cashVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
      disbursementVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as Prisma.TransactionClient;

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'CV', voucherNo: 'CV-404' }])).rejects.toThrow(BadRequestException);
    await expect(
      service.resolveSourceVoucherLink(tx, 17, 4, [
        { source: 'CV', voucherNo: 'CV-001' },
        { source: 'DV', voucherNo: 'DV-001' },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('locks journal-number allocation before reading the latest JV journal number', async () => {
    const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
    const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: 41n } });
    const transaction = {
      $executeRaw: executeRaw,
      journalEntryHeader: { aggregate },
    } as unknown as Prisma.TransactionClient;

    const result = await service.resolveNextJournalEntryNo(transaction, 17);

    expect(result).toBe(42n);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(Array.from(executeRaw.mock.calls[0][0] as TemplateStringsArray)).toEqual(['SELECT pg_advisory_xact_lock(', ')']);
    expect(executeRaw.mock.calls[0][1]).toBe((7082n << 32n) + 17n);
    expect(aggregate).toHaveBeenCalledWith({
      where: { companyId: 17 },
      _max: { jeno: true },
    });
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(aggregate.mock.invocationCallOrder[0]);
  });
});
