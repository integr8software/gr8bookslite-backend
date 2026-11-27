import { Prisma } from '#gr8neo/prisma/books';
import {
  assertDateWithinNumberNeighbors,
  assertNotBackdated,
  compareNumberedDocuments,
  compareTransactionNumbers,
  isOfficialNumber,
} from './sales-document-number-order';

const date = (value: string) => new Date(`${value}T00:00:00Z`);

describe('sales document number order', () => {
  it('compares numbers naturally, not as plain strings', () => {
    expect(compareTransactionNumbers('SI-0009', 'SI-0010')).toBeLessThan(0);
    expect(compareTransactionNumbers('SI-9', 'SI-10')).toBeLessThan(0);
    expect(compareTransactionNumbers('SI-10', 'SI-9')).toBeGreaterThan(0);
    expect(compareTransactionNumbers('SI-0010', 'SI-0010')).toBe(0);
  });

  it('treats TMP- numbers and DR numbers equal to their temporaryId as not official', () => {
    expect(isOfficialNumber({ transactionNo: 'SI-0001' })).toBe(true);
    expect(isOfficialNumber({ transactionNo: 'SI-TMP-000001' })).toBe(false);
    expect(isOfficialNumber({ transactionNo: 'DR-0004', temporaryId: 'DR-0004' })).toBe(false);
    expect(isOfficialNumber({ transactionNo: 'DR-0004', temporaryId: null })).toBe(true);
  });

  it('orders by day, then official number, then id', () => {
    // Same day: SI-0001 (id 11) comes before SI-0002 (id 10), even though id 10 was created first.
    expect(
      compareNumberedDocuments(
        { id: 11n, documentDate: date('2026-11-01'), transactionNo: 'SI-0001' },
        { id: 10n, documentDate: date('2026-11-01'), transactionNo: 'SI-0002' },
      ),
    ).toBeLessThan(0);
    // Natural number compare within one day.
    expect(
      compareNumberedDocuments(
        { id: 1n, documentDate: date('2026-11-01'), transactionNo: 'SI-0010' },
        { id: 2n, documentDate: date('2026-11-01'), transactionNo: 'SI-0009' },
      ),
    ).toBeGreaterThan(0);
    // The day wins over the number.
    expect(
      compareNumberedDocuments(
        { id: 1n, documentDate: date('2026-11-02'), transactionNo: 'SI-0001' },
        { id: 2n, documentDate: date('2026-11-01'), transactionNo: 'SI-0002' },
      ),
    ).toBeGreaterThan(0);
    // A temporary number skips the number step and falls back to the id.
    expect(
      compareNumberedDocuments(
        { id: 1n, documentDate: date('2026-11-01'), transactionNo: 'SI-TMP-9' },
        { id: 2n, documentDate: date('2026-11-01'), transactionNo: 'SI-0001' },
      ),
    ).toBeLessThan(0);
  });

  function siDb(invoices: { id: bigint; transactionNo: string; invoiceDate: Date }[]) {
    const findMany = jest.fn().mockResolvedValue(invoices);
    return { db: { salesInvoice: { findMany } } as unknown as Prisma.TransactionClient, findMany };
  }

  describe('assertNotBackdated', () => {
    it('blocks an SI dated before the last numbered SI (Cancelled included)', async () => {
      const { db, findMany } = siDb([
        { id: 1n, transactionNo: 'SI-0001', invoiceDate: date('2026-11-01') },
        { id: 2n, transactionNo: 'SI-0002', invoiceDate: date('2026-11-05') },
      ]);
      await expect(assertNotBackdated(db, { kind: 'SI', companyId: 1, branchUnitId: 2, recordId: 9n, documentDate: date('2026-11-04') })).rejects.toThrow(
        'SI date cannot be earlier than the last posted Sales Invoice SI-0002 (2026-11-05).',
      );
      // Cancelled SIs are not filtered out; temporary numbers and unissued drafts are.
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            companyId: 1,
            branchUnitId: 2,
            status: { notIn: ['Draft', 'Active'] },
            NOT: { transactionNo: { contains: 'TMP-' } },
            id: { not: 9n },
          }),
        }),
      );
    });

    it('allows the same day or a later day', async () => {
      const { db } = siDb([{ id: 2n, transactionNo: 'SI-0002', invoiceDate: date('2026-11-05') }]);
      await expect(assertNotBackdated(db, { kind: 'SI', companyId: 1, branchUnitId: 2, documentDate: date('2026-11-05') })).resolves.toBeUndefined();
      await expect(assertNotBackdated(db, { kind: 'SI', companyId: 1, branchUnitId: 2, documentDate: date('2026-11-06') })).resolves.toBeUndefined();
    });

    it('ignores DRs whose number is still their temporary id', async () => {
      const db = {
        deliveryReceipt: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1n, transactionNo: 'DR-0001', temporaryId: null, documentDate: date('2026-11-01') },
            { id: 2n, transactionNo: 'DR-0007', temporaryId: 'DR-0007', documentDate: date('2026-11-09') },
          ]),
        },
      } as unknown as Prisma.TransactionClient;
      await expect(assertNotBackdated(db, { kind: 'DR', companyId: 1, branchUnitId: 2, documentDate: date('2026-11-02') })).resolves.toBeUndefined();
      await expect(assertNotBackdated(db, { kind: 'DR', companyId: 1, branchUnitId: 2, documentDate: date('2026-10-31') })).rejects.toThrow(
        'DR date cannot be earlier than the last posted Delivery Receipt DR-0001 (2026-11-01).',
      );
    });
  });

  describe('assertDateWithinNumberNeighbors', () => {
    const series = [
      { id: 1n, transactionNo: 'SI-0009', invoiceDate: date('2026-11-01') },
      { id: 3n, transactionNo: 'SI-0011', invoiceDate: date('2026-11-10') },
    ];
    const check = (documentDate: string) =>
      assertDateWithinNumberNeighbors(siDb(series).db, {
        kind: 'SI',
        companyId: 1,
        branchUnitId: 2,
        recordId: 2n,
        transactionNo: 'SI-0010',
        documentDate: date(documentDate),
      });

    it('allows a date between the previous and next numbers', async () => {
      await expect(check('2026-11-01')).resolves.toBeUndefined();
      await expect(check('2026-11-10')).resolves.toBeUndefined();
    });

    it('blocks a date before the previous number or after the next number', async () => {
      await expect(check('2026-10-31')).rejects.toThrow('SI date must be on or after SI-0009 (2026-11-01).');
      await expect(check('2026-11-11')).rejects.toThrow('SI date must be on or before SI-0011 (2026-11-10).');
    });
  });
});
