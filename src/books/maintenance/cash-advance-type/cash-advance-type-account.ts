import { BadRequestException } from '@nestjs/common';
import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';

export async function resolveCashAdvanceTypeAccount(client: BooksSeedTransaction, companyId: number, id: bigint | null | undefined) {
  const mapping = id
    ? await client.defaultAccount.findFirst({
        where: {
          id,
          companyId,
          type: 'EXPENSE',
          status: 'ACTIVE',
          deletedAt: null,
          expenseCoa: { companyId, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
        },
        include: { expenseCoa: true },
      })
    : null;
  if (!mapping?.expenseCoa)
    throw new BadRequestException('Configure an active Advance Account on the Cash Advance Type, linked to an active posting account in this company.');
  return mapping;
}
