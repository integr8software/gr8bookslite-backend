import type { TransactionNumberReferences } from '../../../system-administration/transaction-number-sequences/types/transaction-number-sequence-runtime.types';
import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { BadRequestException } from '@nestjs/common';
import { PartyClassification, PartyStatus, PartyType, Prisma } from '#gr8neo/prisma/books';
import { resolveSeedPartyCode } from './party-code.seed';
import { findPartyAccountingAccountOptions } from '../utils/party-accounting-account.util';

/** Give the company creator a party linked to their user account. */
export async function ensureUserParty(
  tx: BooksSeedTransaction,
  companyId: number,
  userId: number,
  branchUnitId: number,
  profile?: { name: string; email: string; contactNumber: string | null },
  references?: TransactionNumberReferences,
) {
  const partyFindFirstArgs1 = { where: { companyId, userId } } satisfies Prisma.PartyFindFirstArgs;
  const findFirstParty1 = tx.party.findFirst<typeof partyFindFirstArgs1>;
  const existing = await findFirstParty1(partyFindFirstArgs1);
  if (existing) return;

  let user = profile;
  if (!user) {
    if (!('user' in tx)) throw new Error('A Core user profile is required for Books employee provisioning.');
    user = await (tx as any).user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, email: true, contactNumber: true } });
  }
  if (!user) throw new Error(`User not found for ID ${userId}`);
  const { defaultAccounts } = await findPartyAccountingAccountOptions(tx, companyId);
  if (!defaultAccounts.employeeAdvanceAccount || !defaultAccounts.employeePayableAccount) {
    throw new BadRequestException('Configure the default Employee advance disbursement type and payable account before creating an Employee party.');
  }
  const employeeAdvanceDisbursementTypeId = BigInt(defaultAccounts.employeeAdvanceAccount);
  const employeePayableDisbursementTypeId = BigInt(defaultAccounts.employeePayableAccount);
  const nameParts = user.name.trim().split(/\s+/);
  const lastName = nameParts.length > 1 ? nameParts.pop()! : null;
  const partyCodeNo = await resolveSeedPartyCode(tx, companyId, branchUnitId, references);

  const partyCreateArgs2 = {
    data: {
      companyId,
      userId,
      partyCodeNo,
      classification: PartyClassification.INDIVIDUAL,
      partyTypes: [PartyType.EMPLOYEE],
      employeeAdvanceDisbursementTypeId,
      employeePayableDisbursementTypeId,
      status: PartyStatus.ACTIVE,
      firstName: nameParts.join(' '),
      lastName,
      email: user.email,
      contactNo: user.contactNumber,
    },
  } satisfies Prisma.PartyCreateArgs;
  const createParty2 = tx.party.create<typeof partyCreateArgs2>;
  await createParty2(partyCreateArgs2);
}
