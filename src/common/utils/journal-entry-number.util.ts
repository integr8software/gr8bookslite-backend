import { Prisma } from '#gr8neo/prisma/books';

// Lock namespace shared by CV, DV, PCV and RF so their company-wide journal numbers serialize.
const JournalEntryNumberAdvisoryLockNamespace = 7082;

/** Next company-wide journal entry number, held under a transaction-scoped lock until commit. */
export async function allocateJournalEntryNumber(tx: Prisma.TransactionClient, companyId: number): Promise<bigint> {
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${JournalEntryNumberAdvisoryLockNamespace}::int, ${companyId}::int)`);

  const latest = await tx.journalEntryHeader.findFirst({
    where: { companyId },
    orderBy: { jeno: 'desc' },
    select: { jeno: true },
  });

  return (latest?.jeno ?? 0n) + 1n;
}
