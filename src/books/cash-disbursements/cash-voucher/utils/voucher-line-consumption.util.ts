import { CashVoucherStatus, DisbursementVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { getCopiedDetailAmount, getCopiedDetailPayableAmount } from '../../../../common/utils/copy-from.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { parsePaymentVoucherLineSource, type PaymentVoucherLineSourceInput } from './payment-voucher-source';

/** Header-level sources a CV/DV line consumes directly (the line FK points at the source header). */
export type VoucherHeaderSourceKey = 'advancesToSupplierId' | 'pettyCashReplenishmentId' | 'revolvingFundReplenishmentId';
export type VoucherTarget = 'cash-voucher' | 'disbursement-voucher';

// A Closed voucher was posted and still pays its sources (same rule as the Request for Payment balance).
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const ActiveDisbursementVoucherStatuses = [
  DisbursementVoucherStatus.DRAFT,
  DisbursementVoucherStatus.FOR_APPROVAL,
  DisbursementVoucherStatus.POSTED,
  DisbursementVoucherStatus.CLOSED,
];

type ReadClient = Pick<Prisma.TransactionClient, 'cashVoucherDetail' | 'disbursementVoucherDetail'>;

export type CopiedVoucherLineInput = PaymentVoucherLineSourceInput & {
  amount?: number | Prisma.Decimal;
  debit?: number | Prisma.Decimal;
  grossAmount?: number | Prisma.Decimal;
  netPayableAmount?: number | Prisma.Decimal;
  disburseAmount?: number | Prisma.Decimal;
};

type LineAmounts = { grossAmount?: Prisma.Decimal | number | null; netPayableAmount?: Prisma.Decimal | number | null; debit?: Prisma.Decimal | number | null };

const grossOf = (line: LineAmounts) => getCopiedDetailAmount({ grossAmount: line.grossAmount ?? undefined, debit: line.debit ?? undefined });
const payableOf = (line: LineAmounts) =>
  getCopiedDetailPayableAmount({
    disburseAmount: line.netPayableAmount ?? undefined,
    debit: line.debit ?? undefined,
    grossAmount: line.grossAmount ?? undefined,
  });

/** Gross and payable amounts each source receives from the lines of a voucher being saved. */
export function groupCopiedLinesBySource(details: CopiedVoucherLineInput[] = [], key: VoucherHeaderSourceKey) {
  const amounts = new Map<string, { sourceId: bigint; grossAmount: number; netPayableAmount: number }>();
  for (const detail of details) {
    const sourceId = parsePaymentVoucherLineSource(detail)[key];
    if (!sourceId) continue;
    const current = amounts.get(sourceId.toString()) ?? { sourceId, grossAmount: 0, netPayableAmount: 0 };
    const amountLine = {
      grossAmount: detail.grossAmount ?? detail.amount,
      netPayableAmount: detail.netPayableAmount ?? detail.disburseAmount,
      debit: detail.debit,
    };
    amounts.set(sourceId.toString(), {
      sourceId,
      grossAmount: roundMoney(current.grossAmount + grossOf(amountLine)),
      netPayableAmount: roundMoney(current.netPayableAmount + payableOf(amountLine)),
    });
  }
  return [...amounts.values()];
}

/** Gross and payable amounts other active CV/DV lines already consume from each source, read from the line FK. */
export async function getVoucherLineConsumption(
  tx: ReadClient,
  companyId: number,
  key: VoucherHeaderSourceKey,
  sourceIds: bigint[],
  target?: VoucherTarget,
  currentTargetId?: bigint,
) {
  const consumed = { gross: new Map<string, number>(), disburse: new Map<string, number>() };
  if (sourceIds.length === 0) return consumed;
  const select = { [key]: true, grossAmount: true, netPayableAmount: true, debit: true } as const;
  const [cashLines, disbursementLines] = await Promise.all([
    tx.cashVoucherDetail.findMany({
      where: {
        companyId,
        [key]: { in: sourceIds },
        voucher: {
          deletedAt: null,
          status: { in: ActiveCashVoucherStatuses },
          ...(target === 'cash-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
        },
      },
      select,
    }),
    tx.disbursementVoucherDetail.findMany({
      where: {
        companyId,
        [key]: { in: sourceIds },
        voucher: {
          deletedAt: null,
          status: { in: ActiveDisbursementVoucherStatuses },
          ...(target === 'disbursement-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
        },
      },
      select,
    }),
  ]);
  for (const line of [...cashLines, ...disbursementLines] as unknown as Array<LineAmounts & Record<VoucherHeaderSourceKey, bigint | null>>) {
    const sourceId = line[key]?.toString();
    if (!sourceId) continue;
    consumed.gross.set(sourceId, roundMoney((consumed.gross.get(sourceId) ?? 0) + grossOf(line)));
    consumed.disburse.set(sourceId, roundMoney((consumed.disburse.get(sourceId) ?? 0) + payableOf(line)));
  }
  return consumed;
}

type StoredVoucherSourceLine = LineAmounts & {
  advancesToSupplierId?: bigint | null;
  pettyCashReplenishmentId?: bigint | null;
  revolvingFundReplenishmentId?: bigint | null;
};

/** Saved CV/DV lines in the shape the header-source validators read, so a status change can re-check what the voucher already holds. */
export function toStoredSourceLines(details: StoredVoucherSourceLine[]): CopiedVoucherLineInput[] {
  return details.map((detail) => ({
    advancesToSupplierId: detail.advancesToSupplierId?.toString() ?? null,
    pettyCashReplenishmentId: detail.pettyCashReplenishmentId?.toString() ?? null,
    revolvingFundReplenishmentId: detail.revolvingFundReplenishmentId?.toString() ?? null,
    grossAmount: detail.grossAmount ?? undefined,
    netPayableAmount: detail.netPayableAmount ?? undefined,
    debit: detail.debit ?? undefined,
  }));
}
