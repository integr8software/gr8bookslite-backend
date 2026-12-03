import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';

/** Resolve a copied release (a line with cashAdvanceId) from its saved Cash Advance account, independent of later type maintenance. */
export async function resolveCashAdvanceReleaseAccount(
  tx: Prisma.TransactionClient,
  companyId: number,
  line: {
    cashAdvanceId?: string | null;
    accountId?: string | null;
    accountCode?: string | null;
    debit?: number | string;
    credit?: number | string;
  },
) {
  const sourceId = line.cashAdvanceId?.trim() || null;
  if (!sourceId || (Number(line.credit ?? 0) > 0 && Number(line.debit ?? 0) <= 0)) return null;
  const source = await tx.cashAdvance.findFirst({
    where: { companyId, deletedAt: null, status: 'POSTED', id: parsePositiveBigIntId(sourceId, 'Cash Advance ID') },
    include: { disbursementType: true },
  });
  if (!source?.disbursementAccountId) throw new BadRequestException('Copy a Cash Advance with a saved Advance Account.');
  if ((line.accountId && line.accountId !== source.disbursementAccountId.toString()) || (line.accountCode && line.accountCode !== source.accountCodeSnapshot)) {
    throw new BadRequestException('Employee Advance release must use the account saved on its Cash Advance.');
  }
  return source;
}
