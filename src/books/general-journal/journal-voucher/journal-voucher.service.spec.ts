import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { JournalVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { JournalVoucherService } from './journal-voucher.service';
import { GetJournalVoucherListQueryDto } from './dto/get-journal-voucher-list-query.dto';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import * as numbering from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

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
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: JournalVoucherStatus) => Promise<JournalVoucherStatus>;
};

describe('JournalVoucherService', () => {
  it.each([true, false])('creates JV with correct numbering, audit and ledger status for approval setup = %s', async (hasWorkflow) => {
    const status = hasWorkflow ? JournalVoucherStatus.FOR_APPROVAL : JournalVoucherStatus.POSTED;
    const transactionNo = hasWorkflow ? 'JVTMP-000001' : 'JV000001';
    const saved = { id: 5n, status, transactionNo };
    const prisma = {
      approvalRule: { findFirst: jest.fn().mockResolvedValue(hasWorkflow ? { id: 'rule' } : null) },
      journalVoucher: { create: jest.fn().mockResolvedValue(saved), findUniqueOrThrow: jest.fn().mockResolvedValue(saved) },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((callback: (tx: unknown) => Promise<unknown>) => callback(prisma));
    const postingService = new JournalVoucherService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn(), numberingReferences: jest.fn() } as never,
      {} as CompanyCurrencyService,
      { validateSubmittedPayload: jest.fn() } as never,
    );
    const internals = postingService as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    jest.spyOn(internals, 'resolveBranchUnitId').mockResolvedValue(2);
    jest
      .spyOn(internals, 'normalizeVoucherInput')
      .mockResolvedValue({ currencyCode: 'PHP', exchangeRate: 1, documentDate: new Date('2026-10-29'), remarks: 'Medical bills' });
    jest.spyOn(internals, 'resolveSourceVoucherLink').mockResolvedValue({ cvId: null, dvId: 8n });
    jest.spyOn(internals, 'resolveJournalVoucherLines').mockResolvedValue([]);
    const resolveNumber = jest.spyOn(internals, 'resolveTransactionNumberForCreate').mockResolvedValue('JV000001');
    const replaceEntries = jest.spyOn(internals, 'replaceJournalEntries').mockResolvedValue(undefined);
    jest.spyOn(internals, 'recordFinancialAudit').mockResolvedValue(undefined);
    jest.spyOn(internals, 'attachJournalEntries').mockResolvedValue([saved]);
    jest.spyOn(internals, 'mapVoucherWithAuditUsers').mockResolvedValue(saved);
    const findNumber = jest.spyOn(numbering, 'findTransactionNumberForCompanyBranch').mockResolvedValue({ inputMode: 'AUTO' } as never);
    const temporaryNumber = jest.spyOn(numbering, 'generateTemporaryTransactionNumberForCompanyBranch').mockResolvedValue('JVTMP-000001');
    try {
      await postingService.create(
        { id: 1, companyId: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never,
        { status: JournalVoucherStatus.FOR_APPROVAL, documentDate: '2026-10-29', lines: [] } as never,
      );
      expect(prisma.journalVoucher.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status,
          transactionNo,
          temporaryId: hasWorkflow ? 'JVTMP-000001' : null,
          postedAt: hasWorkflow ? null : expect.any(Date),
          postedByUserId: hasWorkflow ? null : 1,
        }),
      });
      expect(replaceEntries).toHaveBeenCalledWith(prisma, expect.objectContaining({ status, transactionNo }));
      expect(resolveNumber).toHaveBeenCalledTimes(hasWorkflow ? 0 : 1);
    } finally {
      findNumber.mockRestore();
      temporaryNumber.mockRestore();
    }
  });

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
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.DISAPPROVED, JournalVoucherStatus.FOR_APPROVAL],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.POSTED, JournalVoucherStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.POSTED, JournalVoucherStatus.FOR_APPROVAL)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.CANCELLED, JournalVoucherStatus.POSTED)).toThrow(BadRequestException);
  });

  it.each([true, false])('resolves JV submission using active approval setup = %s', async (hasWorkflow) => {
    const findFirst = jest.fn().mockResolvedValue(hasWorkflow ? { id: 'jv-workflow' } : null);
    const submissionService = new JournalVoucherService(
      ...booksPersistence({ approvalRule: { findFirst } }),
      {} as CompanyCurrencyService,
      {} as JournalVoucherAccountingService,
    ) as unknown as JournalVoucherServiceInternals;
    await expect(submissionService.resolveApprovalAwareSubmissionStatus(17, JournalVoucherStatus.FOR_APPROVAL)).resolves.toBe(
      hasWorkflow ? JournalVoucherStatus.FOR_APPROVAL : JournalVoucherStatus.POSTED,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 17,
          moduleScope: 'JV',
          status: 'Active',
          approverSetup: { status: 'Active', approvers: { some: {} } },
        }),
      }),
    );
    findFirst.mockClear();
    await expect(submissionService.resolveApprovalAwareSubmissionStatus(17, JournalVoucherStatus.DRAFT)).resolves.toBe(JournalVoucherStatus.DRAFT);
    expect(findFirst).not.toHaveBeenCalled();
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

  it.each(['CV', 'DV'] as const)('uses the %s foreign key before source-number snapshots', async (sourceVoucherKind) => {
    const where = await service.buildListWhere(17, 4, { sourceVoucherKind, sourceVoucherId: '31', sourceVoucherNo: 'An old snapshot' });
    expect(where).toMatchObject({ companyId: 17, branchUnitId: 4, [sourceVoucherKind === 'CV' ? 'cvId' : 'dvId']: 31n });
    expect(where).not.toHaveProperty('sourceDetails');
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
