import { CashVoucherStatus, DisbursementVoucherStatus, PettyCashVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { roundMoney } from '../../../../common/utils/money.util';

/**
 * Request for Payment balances. A Request for Payment has no stored "paid" column: like the APV
 * balance, it is always computed from the vouchers that copied its lines.
 * - Reserved: every voucher that is not cancelled, disapproved or deleted (Draft and For Approval
 *   included), so the same balance cannot be used twice.
 * - Paid: posted Cash/Disbursement Vouchers and saved Petty Cash Vouchers (closed ones included).
 *   Only paid amounts close the request.
 */
export const RfpReservingCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
export const RfpReservingDisbursementVoucherStatuses = [
  DisbursementVoucherStatus.DRAFT,
  DisbursementVoucherStatus.FOR_APPROVAL,
  DisbursementVoucherStatus.POSTED,
  DisbursementVoucherStatus.CLOSED,
];
export const RfpReservingPettyCashVoucherStatuses = [
  PettyCashVoucherStatus.DRAFT,
  PettyCashVoucherStatus.FOR_APPROVAL,
  PettyCashVoucherStatus.SAVED,
  PettyCashVoucherStatus.CLOSED,
];

const PaidCashVoucherStatuses: CashVoucherStatus[] = [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const PaidDisbursementVoucherStatuses: DisbursementVoucherStatus[] = [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED];
const PaidPettyCashVoucherStatuses: PettyCashVoucherStatus[] = [PettyCashVoucherStatus.SAVED, PettyCashVoucherStatus.CLOSED];

/** Voucher kinds that consume a Request for Payment balance. */
export type RequestForPaymentConsumerType = 'CV' | 'DV' | 'PCV';

/** The voucher being saved; its own earlier allocations are not counted against it. */
export type RequestForPaymentConsumer = { type: RequestForPaymentConsumerType; id?: bigint | null };

export type RequestForPaymentLineConsumption = { reserved: number; paid: number };

type ReadClient = Pick<Prisma.TransactionClient, 'cashVoucherSourceAllocation' | 'disbursementVoucherSourceAllocation' | 'pettyCashVoucherDetail'>;

/** Reserved and paid amounts per Request for Payment line id. */
export async function getRequestForPaymentLineConsumption(
  client: ReadClient,
  companyId: number,
  requestForPaymentIds: bigint[],
  exclude?: RequestForPaymentConsumer,
): Promise<Map<string, RequestForPaymentLineConsumption>> {
  const consumption = new Map<string, RequestForPaymentLineConsumption>();
  if (requestForPaymentIds.length === 0) return consumption;

  const sourceLine = { requestForPaymentId: { in: requestForPaymentIds } };
  const excludeId = (type: RequestForPaymentConsumerType) => (exclude?.type === type && exclude.id ? { id: { not: exclude.id } } : {});
  const [cashAllocations, disbursementAllocations, pettyCashLines] = await Promise.all([
    client.cashVoucherSourceAllocation.findMany({
      where: {
        requestForPaymentDetail: sourceLine,
        cashVoucherDetail: { companyId, voucher: { deletedAt: null, status: { in: RfpReservingCashVoucherStatuses }, ...excludeId('CV') } },
      },
      select: { requestForPaymentDetailId: true, amountApplied: true, cashVoucherDetail: { select: { voucher: { select: { status: true } } } } },
    }),
    client.disbursementVoucherSourceAllocation.findMany({
      where: {
        requestForPaymentDetail: sourceLine,
        disbursementVoucherDetail: {
          companyId,
          voucher: { deletedAt: null, status: { in: RfpReservingDisbursementVoucherStatuses }, ...excludeId('DV') },
        },
      },
      select: {
        requestForPaymentDetailId: true,
        amountApplied: true,
        disbursementVoucherDetail: { select: { voucher: { select: { status: true } } } },
      },
    }),
    client.pettyCashVoucherDetail.findMany({
      where: {
        companyId,
        requestForPaymentDetail: sourceLine,
        pettyCashVoucher: { deletedAt: null, status: { in: RfpReservingPettyCashVoucherStatuses }, ...excludeId('PCV') },
      },
      select: { requestForPaymentDetailId: true, netPayableAmount: true, pettyCashVoucher: { select: { status: true } } },
    }),
  ]);

  const add = (lineId: bigint | null, amount: Prisma.Decimal | number, paid: boolean) => {
    if (!lineId) return;
    const key = lineId.toString();
    const current = consumption.get(key) ?? { reserved: 0, paid: 0 };
    const value = Number(amount);
    consumption.set(key, {
      reserved: roundMoney(current.reserved + value),
      paid: paid ? roundMoney(current.paid + value) : current.paid,
    });
  };
  for (const allocation of cashAllocations) {
    add(allocation.requestForPaymentDetailId, allocation.amountApplied, PaidCashVoucherStatuses.includes(allocation.cashVoucherDetail.voucher.status));
  }
  for (const allocation of disbursementAllocations) {
    add(
      allocation.requestForPaymentDetailId,
      allocation.amountApplied,
      PaidDisbursementVoucherStatuses.includes(allocation.disbursementVoucherDetail.voucher.status),
    );
  }
  for (const line of pettyCashLines) {
    add(line.requestForPaymentDetailId, line.netPayableAmount, PaidPettyCashVoucherStatuses.includes(line.pettyCashVoucher.status));
  }
  return consumption;
}

export type RequestForPaymentBalance = {
  totalAmount: number;
  reservedAmount: number;
  paidAmount: number;
  balanceAmount: number;
  lines: Map<string, { amount: number; reserved: number; paid: number; available: number }>;
};

/** Totals for one request from its lines (net payable amounts) and the consumption map. */
export function summarizeRequestForPaymentBalance(
  details: Array<{ id: bigint; netPayableAmount: Prisma.Decimal | number }>,
  consumption: Map<string, RequestForPaymentLineConsumption>,
): RequestForPaymentBalance {
  const lines = new Map<string, { amount: number; reserved: number; paid: number; available: number }>();
  let totalAmount = 0;
  let reservedAmount = 0;
  let paidAmount = 0;
  for (const detail of details) {
    const key = detail.id.toString();
    const amount = roundMoney(Number(detail.netPayableAmount));
    const used = consumption.get(key) ?? { reserved: 0, paid: 0 };
    lines.set(key, { amount, reserved: used.reserved, paid: used.paid, available: roundMoney(Math.max(0, amount - used.reserved)) });
    totalAmount += amount;
    reservedAmount += used.reserved;
    paidAmount += used.paid;
  }
  totalAmount = roundMoney(totalAmount);
  reservedAmount = roundMoney(reservedAmount);
  paidAmount = roundMoney(paidAmount);
  return { totalAmount, reservedAmount, paidAmount, balanceAmount: roundMoney(Math.max(0, totalAmount - reservedAmount)), lines };
}

/** CV/DV lines carry the Request for Payment line in referenceId as RFP-DETAIL:<id>. */
export const RequestForPaymentDetailReferencePrefix = 'RFP-DETAIL:';

export function formatRequestForPaymentDetailReference(detailId: bigint | string) {
  return `${RequestForPaymentDetailReferencePrefix}${detailId.toString()}`;
}

export function parseRequestForPaymentDetailReference(reference: string | null | undefined): bigint | null {
  const match = /^RFP-DETAIL:(\d+)$/i.exec(reference?.trim() ?? '');
  return match ? BigInt(match[1]) : null;
}
