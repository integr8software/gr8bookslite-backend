import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { Prisma, TermDateMode, TermStatus, TermType } from '#gr8neo/prisma/books';

type TermWriteClient = BooksSeedTransaction;

export const TermsMaintenanceSeedRecords = [
  {
    name: '7 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 7,
    description: 'Payment due within 7 days from invoice date.',
  },
  {
    name: '15 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 15,
    description: 'Payment due within 15 days from invoice date.',
  },
  {
    name: '30 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 30,
    description: 'Payment due within 30 days from invoice date.',
  },
  {
    name: '45 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 45,
    description: 'Payment due within 45 days from invoice date.',
  },
  {
    name: '60 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 60,
    description: 'Payment due within 60 days from invoice date.',
  },
  {
    name: '90 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 90,
    description: 'Payment due within 90 days from invoice date.',
  },
  {
    name: '120 Days',
    termType: TermType.CREDIT,
    dateMode: TermDateMode.DAY,
    period: 120,
    description: 'Payment due within 120 days from invoice date.',
  },
] as const;

export async function seedCompanyTermsMaintenanceDefaults(tx: TermWriteClient, companyId: number) {
  const termFindManyArgs1 = {
    where: {
      companyId,
      name: {
        in: TermsMaintenanceSeedRecords.map((term) => term.name),
      },
    },
    select: { name: true },
  } satisfies Prisma.TermFindManyArgs;
  const findManyTerm1 = tx.term.findMany<typeof termFindManyArgs1>;
  const existingTerms = await findManyTerm1(termFindManyArgs1);
  const existingNames = new Set(existingTerms.map((term) => term.name));
  const missingTerms = TermsMaintenanceSeedRecords.filter((term) => !existingNames.has(term.name));

  if (missingTerms.length === 0) {
    return 0;
  }

  const termCreateManyArgs2 = {
    data: missingTerms.map((term) => ({
      companyId,
      name: term.name,
      termType: term.termType,
      description: term.description,
      dateMode: term.dateMode,
      period: term.period,
      status: TermStatus.ACTIVE,
      createdByUserId: null,
    })),
    skipDuplicates: true,
  } satisfies Prisma.TermCreateManyArgs;
  const createManyTerm2 = tx.term.createMany<typeof termCreateManyArgs2>;
  const result = await createManyTerm2(termCreateManyArgs2);

  return result.count;
}
