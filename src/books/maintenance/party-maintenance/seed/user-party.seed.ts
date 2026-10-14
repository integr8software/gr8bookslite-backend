import { PartyClassification, PartyStatus, PartyType, Prisma } from '@prisma/client';
import { resolveSeedPartyCode } from './party-code.seed';

/** Give the company creator a party linked to their user account. */
export async function ensureUserParty(tx: Prisma.TransactionClient, companyId: number, userId: number, branchUnitId: number) {
  const existing = await tx.party.findFirst({ where: { companyId, userId } });
  if (existing) return;

  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, contactNumber: true },
  });
  const nameParts = user.name.trim().split(/\s+/);
  const lastName = nameParts.length > 1 ? nameParts.pop()! : null;
  const partyCodeNo = await resolveSeedPartyCode(tx, companyId, branchUnitId);

  await tx.party.create({
    data: {
      companyId,
      userId,
      partyCodeNo,
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.EMPLOYEE],
      status: PartyStatus.ACTIVE,
      firstName: nameParts.join(' '),
      lastName,
      email: user.email,
      contactNo: user.contactNumber,
    },
  });
}
