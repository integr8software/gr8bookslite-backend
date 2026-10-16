import type { TransactionNumberReferences } from '../../../system-administration/transaction-number-sequences/types/transaction-number-sequence-runtime.types';
import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { Prisma } from '#gr8neo/prisma/books';
import { resolveTransactionNumberForCompanyBranch } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { PartyTransactionModuleCode } from '../constants/party-maintenance.constants';

export function resolveSeedPartyCode(tx: BooksSeedTransaction, companyId: number, branchUnitId: number, references?: TransactionNumberReferences) {
  return resolveTransactionNumberForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      moduleCode: PartyTransactionModuleCode,
      isIssued: async (code) => {
        const args = { where: { companyId, partyCodeNo: { equals: code, mode: 'insensitive' } }, select: { id: true } } satisfies Prisma.PartyFindFirstArgs;
        const find = tx.party.findFirst<typeof args>;
        return Boolean(await find(args));
      },
    },
    references,
  );
}
