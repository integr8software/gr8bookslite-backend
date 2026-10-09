import { Prisma } from '@prisma/client';
import { resolveTransactionNumberForCompanyBranch } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { PartyTransactionModuleCode } from '../constants/party-maintenance.constants';

export function resolveSeedPartyCode(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number) {
  return resolveTransactionNumberForCompanyBranch(tx, {
    branchUnitId,
    companyId,
    moduleCode: PartyTransactionModuleCode,
    isIssued: async (code) =>
      Boolean(
        await tx.party.findFirst({
          where: { companyId, partyCodeNo: { equals: code, mode: 'insensitive' } },
          select: { id: true },
        }),
      ),
  });
}
