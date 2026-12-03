import { Prisma } from '#gr8neo/prisma/books';
import { allocateJournalEntryNumber } from './journal-entry-number.util';

describe('allocateJournalEntryNumber (shared by CV, DV, PCV and RF)', () => {
  it('locks journal-number allocation with a parameterized query before reading the latest number', async () => {
    let executedQuery: unknown;
    const executeRaw = jest.fn((query: unknown) => {
      executedQuery = query;
      return Promise.resolve(1);
    });
    const findFirst = jest.fn().mockResolvedValue({ jeno: 41n });
    const tx = { $executeRaw: executeRaw, journalEntryHeader: { findFirst } } as unknown as Prisma.TransactionClient;

    await expect(allocateJournalEntryNumber(tx, 17)).resolves.toBe(42n);

    expect(executedQuery).toEqual(expect.objectContaining({ strings: ['SELECT pg_advisory_xact_lock(', '::int, ', '::int)'], values: [7082, 17] }));
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 17 }, orderBy: { jeno: 'desc' }, select: { jeno: true } });
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(findFirst.mock.invocationCallOrder[0]);
  });

  it('starts at 1 for a company without journals', async () => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      journalEntryHeader: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as Prisma.TransactionClient;
    await expect(allocateJournalEntryNumber(tx, 3)).resolves.toBe(1n);
  });
});
