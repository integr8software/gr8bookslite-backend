import { Prisma } from '#gr8neo/prisma/books';

type PartyName = { partyName: string | null; firstName: string | null; lastName: string | null; partyCodeNo: string };

export const CustodianPartySelect = { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true } satisfies Prisma.PartySelect;

export function partyDisplayName(party: PartyName) {
  return party.partyName?.trim() || [party.firstName, party.lastName].filter(Boolean).join(' ').trim() || party.partyCodeNo;
}
