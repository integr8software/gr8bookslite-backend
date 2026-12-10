import { Prisma } from '#gr8neo/prisma/books';

export const PcfRfCountSheetInclude = {
  denominations: { orderBy: { sortOrder: 'asc' } },
  checks: { orderBy: { sortOrder: 'asc' } },
  vouchers: { orderBy: { sortOrder: 'asc' } },
  incomingCustodianParty: { select: { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true } },
  fund: { select: { fundAccountId: true, accountingMethod: true } },
} satisfies Prisma.PcfRfCountSheetInclude;

export type PcfRfCountSheetWithRelations = Prisma.PcfRfCountSheetGetPayload<{
  include: typeof PcfRfCountSheetInclude;
}>;
