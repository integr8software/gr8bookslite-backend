import { CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { DefaultCashAdvanceSettings } from './settings/cash-advance-settings.service';
import { CashAdvanceLimitService } from './services/cash-advance-limit.service';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { calculateCashAdvanceDueAt, normalizeCashAdvanceTermUnit, resolveCashAdvanceDueDateBasis, toDueDateOnly } from './cash-advance-due-date.util';

const dummyCore = { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService;

describe('Cash Advance hour-based liquidation', () => {
  describe('due date helpers', () => {
    it('adds elapsed hours, not business hours, across a weekend', () => {
      // Friday 17:00 Manila + 48h = Sunday 17:00 Manila.
      expect(calculateCashAdvanceDueAt(new Date('2026-11-20T09:00:00.000Z'), 48, 'HOUR').toISOString()).toBe('2026-11-22T09:00:00.000Z');
    });

    it('keeps day, month and year terms on the existing calendar math', () => {
      expect(calculateCashAdvanceDueAt('2026-01-31', 1, 'MONTH').toISOString().slice(0, 10)).toBe('2026-02-28');
      expect(calculateCashAdvanceDueAt('2026-09-01', 7, 'DAY').toISOString().slice(0, 10)).toBe('2026-09-08');
    });

    it('stores the Manila calendar date for the legacy date column', () => {
      expect(toDueDateOnly(new Date('2026-11-22T17:30:00.000Z')).toISOString()).toBe('2026-11-23T00:00:00.000Z');
    });

    it('normalizes legacy units and lets the type basis override the module default', () => {
      expect(normalizeCashAdvanceTermUnit('HOURS')).toBe('HOUR');
      expect(normalizeCashAdvanceTermUnit(undefined)).toBe('DAY');
      expect(resolveCashAdvanceDueDateBasis('ACTUAL_ARRIVAL', 'CASH_RELEASE')).toBe('ACTUAL_ARRIVAL');
      expect(resolveCashAdvanceDueDateBasis(null, 'ACTIVITY_COMPLETION')).toBe('ACTIVITY_COMPLETION');
    });
  });

  describe('createRows', () => {
    const createRows = (type: unknown, dto: Record<string, unknown>) => {
      const tx = {
        chartAccount: { findFirst: jest.fn().mockResolvedValue({ id: 8n, accountCode: '1130', accountTitle: 'Advances' }) },
        cashAdvanceType: { findFirst: jest.fn().mockResolvedValue(type ? { advanceAccountId: 8n, ...type } : null) },
        cashAdvance: { create: jest.fn().mockResolvedValue({ id: 91n }) },
        party: { findFirst: jest.fn().mockResolvedValue({ id: 9n }) },
      };
      const service = new CashAdvanceService(
        { persistence: { party: { findFirst: jest.fn().mockResolvedValue({ id: 9n }) } } } as unknown as BooksPrismaService,
        dummyCore,
        { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings }) } as never,
      ) as unknown as { createRows: (...args: unknown[]) => Promise<void> };
      return {
        tx,
        run: () =>
          service.createRows(
            { id: 7 },
            1,
            2,
            'CA-000001',
            { documentDate: '2026-09-01', partyCode: 'EMP-1', partyName: 'Employee', amount: '100.00', ...dto },
            tx,
          ),
      };
    };

    it('requires a Cash Advance Type even for drafts', async () => {
      const { run } = createRows(null, { status: CashAdvanceStatus.DRAFT });
      await expect(run()).rejects.toThrow('Select a Cash Advance Type.');
    });

    it('counts a travel-arrival type from the expected arrival with its hour term', async () => {
      const { tx, run } = createRows(
        {
          id: 4n,
          name: 'Travel',
          limit: null,
          dueDateBasis: 'ACTUAL_ARRIVAL',
          liquidationTermId: 8n,
          liquidationTerm: { name: '72 Hours', period: 72, dateMode: 'HOUR' },
        },
        { cashAdvanceTypeId: '4', expectedEventDate: '2026-09-05', expectedEventAt: '2026-09-05T09:30:00.000Z' },
      );
      await run();
      expect(tx.cashAdvance.create.mock.calls[0][0].data).toMatchObject({
        expectedEventAt: new Date('2026-09-05T09:30:00.000Z'),
        liquidationDueAt: new Date('2026-09-08T09:30:00.000Z'),
        liquidationDueDate: new Date('2026-09-08T00:00:00.000Z'),
        cashAdvanceTypeSnapshot: expect.objectContaining({ dueDateBasis: 'ACTUAL_ARRIVAL', term: 72, termUnit: 'HOUR' }),
      });
    });

    it('requires an exact expected arrival when submitting but allows an incomplete draft', async () => {
      const type = { id: 4n, name: 'Travel', dueDateBasis: 'ACTUAL_ARRIVAL', liquidationTerm: null };
      await expect(createRows(type, { cashAdvanceTypeId: '4', status: CashAdvanceStatus.FOR_APPROVAL, expectedEventDate: '2026-09-05' }).run()).rejects.toThrow(
        'expected arrival date and time',
      );
      const draft = createRows(type, { cashAdvanceTypeId: '4', status: CashAdvanceStatus.DRAFT });
      await draft.run();
      expect(draft.tx.cashAdvance.create.mock.calls[0][0].data.expectedEventAt).toBeNull();
    });
  });

  describe('actual arrival persistence', () => {
    it('retains the exact arrival and recalculates the hour deadline', async () => {
      const prisma = { cashAdvance: { update: jest.fn() } };
      const service = new CashAdvanceService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore, {} as never);
      jest
        .spyOn(service as never, 'findBatchRows')
        .mockResolvedValue([
          { id: 19n, status: CashAdvanceStatus.POSTED, cashAdvanceTypeSnapshot: { dueDateBasis: 'ACTUAL_ARRIVAL', term: 48, termUnit: 'HOUR' } },
        ] as never);
      jest.spyOn(service, 'findOne').mockResolvedValue({} as never);
      await service.updateEventDate({ id: 1, companyId: 1, role: 'SUPER_ADMIN', permissions: [] } as never, '19', '2026-11-20T16:30:00.000Z');
      expect(prisma.cashAdvance.update).toHaveBeenCalledWith({
        where: { id: 19n },
        data: {
          actualEventAt: new Date('2026-11-20T16:30:00.000Z'),
          actualEventDate: new Date('2026-11-21T00:00:00.000Z'),
          liquidationDueAt: new Date('2026-11-22T16:30:00.000Z'),
          liquidationDueDate: new Date('2026-11-23T00:00:00.000Z'),
          liquidationReminderSentAt: null,
          overdueAlertSentAt: null,
        },
      });
    });
  });

  describe('stampReleaseDueDates', () => {
    const createSettlement = (advance: unknown, voucherStatus = 'POSTED') => {
      const tx = {
        cashVoucher: {
          findUnique: jest.fn().mockResolvedValue({ status: voucherStatus, postedAt: new Date('2026-11-20T09:00:00.000Z'), updatedAt: new Date() }),
        },
        cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([{ cashAdvanceId: 7n }]) },
        cashAdvance: { findFirst: jest.fn().mockResolvedValue(advance), updateMany: jest.fn(), update: jest.fn() },
      };
      const settings = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings }) };
      const service = new CashAdvanceSettlementService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, settings as never);
      return { tx, service };
    };

    it('starts the 48-hour clock at the first posted release for a fund-release basis', async () => {
      const { tx, service } = createSettlement({
        id: 7n,
        companyId: 1,
        branchUnitId: 2,
        cashAdvanceTypeSnapshot: { dueDateBasis: 'CASH_RELEASE', term: 48, termUnit: 'HOUR' },
      });
      await service.stampReleaseDueDates(tx as never, 'CV', 120n);
      expect(tx.cashAdvance.updateMany).toHaveBeenCalledWith({
        where: { id: 7n, releasedAt: null },
        data: {
          releasedAt: new Date('2026-11-20T09:00:00.000Z'),
          liquidationDueAt: new Date('2026-11-22T09:00:00.000Z'),
          liquidationDueDate: new Date('2026-11-22T00:00:00.000Z'),
          liquidationReminderSentAt: null,
          overdueAlertSentAt: null,
        },
      });
    });

    it('only records the release time for an arrival basis and ignores unposted vouchers', async () => {
      const arrival = createSettlement({
        id: 7n,
        companyId: 1,
        branchUnitId: 2,
        cashAdvanceTypeSnapshot: { dueDateBasis: 'ACTUAL_ARRIVAL', term: 48, termUnit: 'HOUR' },
      });
      await arrival.service.stampReleaseDueDates(arrival.tx as never, 'CV', 120n);
      expect(arrival.tx.cashAdvance.updateMany).toHaveBeenCalledWith({
        where: { id: 7n, releasedAt: null },
        data: { releasedAt: new Date('2026-11-20T09:00:00.000Z') },
      });

      const draft = createSettlement({ id: 7n, companyId: 1 }, 'DRAFT');
      // No other release counts for the advance: a stale release date is cleared.
      jest.spyOn(draft.service as never, 'state').mockResolvedValue({ released: new Prisma.Decimal(0) } as never);
      await draft.service.stampReleaseDueDates(draft.tx as never, 'CV', 120n);
      expect(draft.tx.cashAdvance.updateMany).not.toHaveBeenCalled();
      expect(draft.tx.cashAdvance.update).toHaveBeenCalledWith({ where: { id: 7n }, data: { releasedAt: null } });
    });

    it('releases a check DV only when all its checks are released, from the last release date', async () => {
      const dv = (checkReleases: unknown[]) => ({
        status: 'POSTED',
        postedAt: new Date('2026-11-20T09:00:00.000Z'),
        updatedAt: new Date(),
        amount: '3000.00',
        documentDate: new Date('2026-11-20T00:00:00.000Z'),
        creditAccountId: 900n,
        partyNameSnapshot: 'Ana',
        paymentDetails: { isMultiCheckNumber: true, bankName: 'BDO' },
        details: [
          { accountId: 900n, checkNo: '1001', checkDate: null, credit: 1000, debit: 0, netPayableAmount: 0, partyNameSnapshot: null },
          { accountId: 900n, checkNo: '1002', checkDate: null, credit: 2000, debit: 0, netPayableAmount: 0, partyNameSnapshot: null },
        ],
        checkReleases,
      });
      const createDvSettlement = (checkReleases: unknown[]) => {
        const tx = {
          disbursementVoucher: { findUnique: jest.fn().mockResolvedValue(dv(checkReleases)) },
          disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([{ cashAdvanceId: 7n }]) },
          cashAdvance: {
            findFirst: jest.fn().mockResolvedValue({ id: 7n, companyId: 1, branchUnitId: 2, cashAdvanceTypeSnapshot: { dueDateBasis: 'ACTUAL_ARRIVAL' } }),
            updateMany: jest.fn(),
            update: jest.fn(),
          },
        };
        const settings = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings }) };
        return { tx, service: new CashAdvanceSettlementService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, settings as never) };
      };

      const partial = createDvSettlement([{ checkNo: '1001', status: 'RELEASED', releasedAt: new Date('2026-11-21') }]);
      // Another effective release still counts for the advance: its release date stays.
      jest.spyOn(partial.service as never, 'state').mockResolvedValue({ released: new Prisma.Decimal(500) } as never);
      await partial.service.stampReleaseDueDates(partial.tx as never, 'DV', 130n);
      expect(partial.tx.cashAdvance.updateMany).not.toHaveBeenCalled();
      expect(partial.tx.cashAdvance.update).not.toHaveBeenCalled();

      const full = createDvSettlement([
        { checkNo: '1001', status: 'RELEASED', releasedAt: new Date('2026-11-21') },
        { checkNo: '1002', status: 'CLEARED', releasedAt: new Date('2026-11-23') },
      ]);
      await full.service.stampReleaseDueDates(full.tx as never, 'DV', 130n);
      expect(full.tx.cashAdvance.updateMany).toHaveBeenCalledWith({ where: { id: 7n, releasedAt: null }, data: { releasedAt: new Date('2026-11-23') } });
    });

    it('never moves the due time for a later installment release', async () => {
      const { tx, service } = createSettlement(null);
      await service.stampReleaseDueDates(tx as never, 'CV', 121n);
      expect(tx.cashAdvance.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7n, releasedAt: null } }));
      expect(tx.cashAdvance.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('getEmployeeBalances', () => {
    it('returns employee and type balances separately and excludes the record being edited', async () => {
      const prisma = {
        cashAdvance: {
          findFirst: jest.fn().mockResolvedValue(null),
          // Pending request counts in full; posted request counts its settlement usage (released but unliquidated).
          findMany: jest.fn().mockResolvedValue([
            {
              id: 1n,
              status: CashAdvanceStatus.FOR_APPROVAL,
              cashAdvanceTypeId: 4n,
              amount: new Prisma.Decimal(1500),
              approvedAmount: null,
              exchangeRate: new Prisma.Decimal(1),
            },
            {
              id: 2n,
              status: CashAdvanceStatus.POSTED,
              cashAdvanceTypeId: 5n,
              amount: new Prisma.Decimal(5000),
              approvedAmount: null,
              exchangeRate: new Prisma.Decimal(1),
            },
          ]),
        },
        cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, name: 'Travel', limit: new Prisma.Decimal(10000) }) },
        party: {
          findFirst: jest.fn().mockResolvedValue({ id: 10n, partyCodeNo: 'EMP-1', partyName: 'Employee One', cashAdvanceLimit: new Prisma.Decimal(50000) }),
        },
      };
      const settlement = { getLimitUsage: jest.fn().mockResolvedValue(new Prisma.Decimal(2000)) };
      const settings = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings }) };
      const books = { persistence: prisma } as unknown as BooksPrismaService;
      const limits = new CashAdvanceLimitService(
        books,
        settings as never,
        settlement as never,
        { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') } as never,
      );
      const service = new CashAdvanceService(
        books,
        { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 2 }) } as unknown as CoreLookupService,
        settings as never,
        settlement as never,
        limits,
      );
      jest.spyOn(service as never, 'resolveBranchUnitId').mockResolvedValue(2 as never);
      const user = { id: 1, companyId: 1, role: 'SUPER_ADMIN', permissions: [] } as never;
      const result = await service.getEmployeeBalances(user, { partyCodes: ['EMP-1'], cashAdvanceTypeId: '4' });
      expect(result.records).toEqual([
        {
          partyId: '10',
          partyCode: 'EMP-1',
          partyName: 'Employee One',
          baseCurrencyCode: 'PHP',
          // Employee limit counts every type: 1,500 pending + 2,000 posted usage.
          employee: { limit: '50000.00', utilized: '3500.00', remaining: '46500.00', available: '46500.00', existingOverLimit: '0.00' },
          // Type limit counts only the Travel advance of this employee.
          type: {
            cashAdvanceTypeId: '4',
            cashAdvanceTypeName: 'Travel',
            limit: '10000.00',
            utilized: '1500.00',
            remaining: '8500.00',
            available: '8500.00',
            existingOverLimit: '0.00',
          },
          // The type limit has the lower available balance.
          maximumAvailable: '8500.00',
          restrictingLimit: 'TYPE',
          overLimitSubmission: 'BLOCK',
          hasActiveAdvance: true,
        },
      ]);
      // A liquidated-but-not-closed posted CA no longer reduces the balance by its full amount.
      expect(settlement.getLimitUsage).toHaveBeenCalledWith(1, 2n, prisma);
    });
  });
});
