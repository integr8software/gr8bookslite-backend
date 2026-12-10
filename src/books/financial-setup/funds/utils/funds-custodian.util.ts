import { BadRequestException } from '@nestjs/common';
import { PartyStatus, PartyType, Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { CustodianPartySelect, partyDisplayName } from '../../../cash-disbursements/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';

/**
 * An accountable fund custodian is an ACTIVE, non-deleted EMPLOYEE party of the active company
 * (decision 2026-11-27). Enforced here so a direct API call cannot bypass the employee picker.
 */
export async function resolveFundCustodian(client: Pick<Prisma.TransactionClient, 'party'>, companyId: number, custodianPartyId: string | bigint) {
  const id = typeof custodianPartyId === 'bigint' ? custodianPartyId : parsePositiveBigIntId(custodianPartyId, 'Custodian Party ID');
  const party = await client.party.findFirst({
    where: { id, companyId, deletedAt: null },
    select: { ...CustodianPartySelect, status: true, partyTypes: true, defaultResponsibilityCenterId: true },
  });
  if (!party) throw new BadRequestException('Select a Custodian from this company.');
  if (!party.partyTypes.includes(PartyType.EMPLOYEE)) throw new BadRequestException('The Custodian must be an Employee party.');
  if (party.status !== PartyStatus.ACTIVE) throw new BadRequestException('The Custodian is inactive.');
  return { id: party.id, code: party.partyCodeNo, name: partyDisplayName(party), defaultResponsibilityCenterId: party.defaultResponsibilityCenterId };
}
