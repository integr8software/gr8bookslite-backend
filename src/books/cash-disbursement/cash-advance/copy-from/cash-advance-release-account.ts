import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { CashAdvanceCopySourceLabel } from './cash-advance-copy-source.service';

/** Resolve a copied release from its saved Cash Advance account, independent of later type maintenance. */
export async function resolveCashAdvanceReleaseAccount(
  tx: Prisma.TransactionClient,
  companyId: number,
  referenceModule: string | null | undefined,
  line: {
    referenceId?: string | null;
    cashAdvanceDetailId?: string | null;
    accountId?: string | null;
    accountCode?: string | null;
    debit?: number | string;
    credit?: number | string;
  },
) {
  if (referenceModule !== CashAdvanceCopySourceLabel || (Number(line.credit ?? 0) > 0 && Number(line.debit ?? 0) <= 0)) return null;
  const reference = line.referenceId?.trim() ?? '';
  // cashAdvanceDetailId carries the Cash Advance ID (one source per Cash Advance).
  const sourceId = line.cashAdvanceDetailId?.trim() || null;
  const transactionNo = /^CA:(.+)$/i.exec(reference)?.[1]?.trim();
  if (!sourceId && !transactionNo) return null;
  const matches = await tx.cashAdvance.findMany({
    where: {
      companyId,
      deletedAt: null,
      status: 'POSTED',
      ...(transactionNo ? { transactionNo } : {}),
      ...(sourceId ? { id: parsePositiveBigIntId(sourceId, 'Cash Advance ID') } : {}),
    },
    include: { disbursementType: true },
  });
  const source = matches.length === 1 ? matches[0] : null;
  if (!source?.disbursementAccountId) throw new BadRequestException('Copy a Cash Advance with a saved Advance Account.');
  if ((line.accountId && line.accountId !== source.disbursementAccountId.toString()) || (line.accountCode && line.accountCode !== source.accountCodeSnapshot)) {
    throw new BadRequestException('Employee Advance release must use the account saved on its Cash Advance.');
  }
  return source;
}
