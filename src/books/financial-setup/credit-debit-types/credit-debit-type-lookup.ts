import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, type CreditDebitMemoKind } from '#gr8neo/prisma/books';
import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';

/** Resolves the memo type a Credit or Debit Memo picks: an active type of that kind in the company. */
export async function resolveActiveCreditDebitType(client: BooksSeedTransaction, companyId: number, memoKind: CreditDebitMemoKind, id: string) {
  const type = await client.creditDebitType.findFirst({
    where: { id: parsePositiveBigIntId(id, 'memo type ID'), companyId, memoKind, status: ChartAccountStatus.ACTIVE },
    select: { id: true, name: true },
  });
  if (!type) throw new BadRequestException('Select an active memo type from Credit & Debit Memo Maintenance.');
  return type;
}
