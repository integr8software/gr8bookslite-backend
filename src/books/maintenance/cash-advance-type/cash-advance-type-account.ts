import { BadRequestException } from '@nestjs/common';
import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';

/** Resolves a Cash Advance Type's Advance Account: an active posting Chart of Accounts entry in the company. */
export async function resolveCashAdvanceTypeAccount(client: BooksSeedTransaction, companyId: number, accountId: bigint | null | undefined) {
  const account = accountId
    ? await client.chartAccount.findFirst({
        where: { id: accountId, companyId, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
      })
    : null;
  if (!account)
    throw new BadRequestException('Configure an active Advance Account on the Cash Advance Type, linked to an active posting account in this company.');
  return account;
}
