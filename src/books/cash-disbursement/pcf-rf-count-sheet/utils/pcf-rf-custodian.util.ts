import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';

type PartyName = { partyName: string | null; firstName: string | null; lastName: string | null; partyCodeNo: string };

export const CustodianPartySelect = { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true } satisfies Prisma.PartySelect;

export function partyDisplayName(party: PartyName) {
  return party.partyName?.trim() || [party.firstName, party.lastName].filter(Boolean).join(' ').trim() || party.partyCodeNo;
}

/** A PCF/RF custodian is a non-deleted party of the active company. Returns its id, code and display name for the snapshots. */
export async function resolveCustodianParty(client: Pick<Prisma.TransactionClient, 'party'>, companyId: number, custodianPartyId: string) {
  const id = parsePositiveBigIntId(custodianPartyId, 'Custodian Party ID');
  const party = await client.party.findFirst({ where: { id, companyId, deletedAt: null }, select: CustodianPartySelect });
  if (!party) throw new BadRequestException('Select a Custodian from this company.');
  return { id: party.id, code: party.partyCodeNo, name: partyDisplayName(party) };
}
