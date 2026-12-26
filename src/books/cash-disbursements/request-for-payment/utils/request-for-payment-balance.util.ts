import { CashVoucherStatus, DisbursementVoucherStatus, PettyCashVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { roundMoney } from '../../../../common/utils/money.util';
import {
  DisbursementVoucherCheckReleaseSelect,
  getDisbursementVoucherCheckReleaseState,
} from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';
import { isCashVoucherReleased } from '../../cash-voucher/utils/cash-voucher-cash-release.util';

/**
 * Request for Payment balances. A Request for Payment has no stored "paid" column: like the APV
 * balance, it is always computed from the vouchers that copied its lines.
 * - Reserved: every voucher that is not cancelled, disapproved or deleted (Draft and For Approval
 *   included), so the same balance cannot be used twice.
 * - Paid: posted Cash Vouchers whose cash is released, posted Disbursement Vouchers whose checks are all released (as in the Cash
 *   Advance flow), and saved Petty Cash Vouchers (closed ones included).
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
  PettyCashVoucherStatus.APPROVED,
  PettyCashVoucherStatus.CLOSED,
];

const PaidCashVoucherStatuses: CashVoucherStatus[] = [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const PaidDisbursementVoucherStatuses: DisbursementVoucherStatus[] = [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED];
const PaidPettyCashVoucherStatuses: PettyCashVoucherStatus[] = [PettyCashVoucherStatus.APPROVED, PettyCashVoucherStatus.CLOSED];

/** Voucher kinds that consume a Request for Payment balance. */
export type RequestForPaymentConsumerType = 'CV' | 'DV' | 'PCV';

/** The voucher being saved; its own earlier allocations are not counted against it. */
export type RequestForPaymentConsumer = { type: RequestForPaymentConsumerType; id?: bigint | null };

export type RequestForPaymentLineConsumption = { reserved: number; paid: number; schedules?: Map<string, number> };

type ReadClient = Pick<Prisma.TransactionClient, 'cashVoucherDetail' | 'disbursementVoucherDetail' | 'pettyCashVoucherDetail'>;

/** Reserved and paid amounts per Request for Payment line id. Each consuming voucher line uses its own net payable amount. */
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
  const [cashLines, disbursementLines, pettyCashLines] = await Promise.all([
    client.cashVoucherDetail.findMany({
      where: {
        companyId,
        requestForPaymentDetail: sourceLine,
        voucher: { deletedAt: null, status: { in: RfpReservingCashVoucherStatuses }, ...excludeId('CV') },
      },
      select: { requestForPaymentDetailId: true, netPayableAmount: true, voucher: { select: { status: true, releasedAt: true } } },
    }),
    client.disbursementVoucherDetail.findMany({
      where: {
        companyId,
        requestForPaymentDetail: sourceLine,
        voucher: { deletedAt: null, status: { in: RfpReservingDisbursementVoucherStatuses }, ...excludeId('DV') },
      },
      select: {
        requestForPaymentDetailId: true,
        requestForPaymentScheduleId: true,
        netPayableAmount: true,
        voucher: { select: { status: true, ...DisbursementVoucherCheckReleaseSelect } },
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

  const add = (lineId: bigint | null, amount: Prisma.Decimal | number, paid: boolean, scheduleId?: string | null) => {
    if (!lineId) return;
    const key = lineId.toString();
    const current = consumption.get(key) ?? { reserved: 0, paid: 0 };
    const value = Number(amount);
    const schedules = scheduleId
      ? new Map(current.schedules).set(scheduleId, roundMoney((current.schedules?.get(scheduleId) ?? 0) + value))
      : current.schedules;
    consumption.set(key, {
      reserved: roundMoney(current.reserved + value),
      paid: paid ? roundMoney(current.paid + value) : current.paid,
      ...(schedules ? { schedules } : {}),
    });
  };
  for (const line of cashLines) {
    // A posted CV pays the request only once its cash is released (decision 2026-12-02).
    add(line.requestForPaymentDetailId, line.netPayableAmount, PaidCashVoucherStatuses.includes(line.voucher.status) && isCashVoucherReleased(line.voucher));
  }
  for (const line of disbursementLines) {
    // A posted DV pays the request only once every check is released (a DV without checks counts as released).
    const paid = PaidDisbursementVoucherStatuses.includes(line.voucher.status) && getDisbursementVoucherCheckReleaseState(line.voucher).allReleased;
    add(line.requestForPaymentDetailId, line.netPayableAmount, paid, line.requestForPaymentScheduleId);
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

/** A voucher that takes part of a Request for Payment, for the request's process tracker. */
export type RequestForPaymentVoucherReference = {
  type: RequestForPaymentConsumerType;
  id: string;
  transactionNo: string;
  status: string;
  /** Voucher document date (YYYY-MM-DD). */
  documentDate: string;
  /** Sum of this voucher's lines copied from the request (net payable). */
  amount: number;
  /** Posted Cash Voucher whose cash is not released, or posted Disbursement Voucher whose checks are not all released yet. */
  awaitingCheckRelease: boolean;
};

/** Cash, Disbursement and Petty Cash Vouchers that reserve or pay the request, in the order they were created. */
export async function getRequestForPaymentVouchers(
  client: ReadClient,
  companyId: number,
  requestForPaymentId: bigint,
): Promise<RequestForPaymentVoucherReference[]> {
  const sourceLine = { requestForPaymentId };
  const header = { id: true, transactionNo: true, status: true, documentDate: true, createdAt: true } as const;
  const [cashLines, disbursementLines, pettyCashLines] = await Promise.all([
    client.cashVoucherDetail.findMany({
      where: { companyId, requestForPaymentDetail: sourceLine, voucher: { deletedAt: null, status: { in: RfpReservingCashVoucherStatuses } } },
      select: { netPayableAmount: true, voucher: { select: { ...header, releasedAt: true } } },
    }),
    client.disbursementVoucherDetail.findMany({
      where: { companyId, requestForPaymentDetail: sourceLine, voucher: { deletedAt: null, status: { in: RfpReservingDisbursementVoucherStatuses } } },
      select: { netPayableAmount: true, voucher: { select: { ...header, ...DisbursementVoucherCheckReleaseSelect } } },
    }),
    client.pettyCashVoucherDetail.findMany({
      where: { companyId, requestForPaymentDetail: sourceLine, pettyCashVoucher: { deletedAt: null, status: { in: RfpReservingPettyCashVoucherStatuses } } },
      select: { netPayableAmount: true, pettyCashVoucher: { select: header } },
    }),
  ]);

  const vouchers = new Map<string, RequestForPaymentVoucherReference>();
  const createdAt = new Map<string, number>();
  const add = (
    type: RequestForPaymentConsumerType,
    voucher: { id: bigint; transactionNo: string; status: string; documentDate: Date; createdAt: Date },
    amount: Prisma.Decimal | number,
    awaitingCheckRelease = false,
  ) => {
    const key = `${type}:${voucher.id}`;
    const current = vouchers.get(key);
    if (current) {
      current.amount = roundMoney(current.amount + Number(amount));
      return;
    }
    vouchers.set(key, {
      type,
      id: voucher.id.toString(),
      transactionNo: voucher.transactionNo,
      status: voucher.status,
      documentDate: voucher.documentDate.toISOString().slice(0, 10),
      amount: roundMoney(Number(amount)),
      awaitingCheckRelease,
    });
    createdAt.set(key, voucher.createdAt.getTime());
  };
  for (const line of cashLines)
    add('CV', line.voucher, line.netPayableAmount, line.voucher.status === CashVoucherStatus.POSTED && !isCashVoucherReleased(line.voucher));
  for (const line of disbursementLines) {
    const awaitingCheckRelease = line.voucher.status === DisbursementVoucherStatus.POSTED && !getDisbursementVoucherCheckReleaseState(line.voucher).allReleased;
    add('DV', line.voucher, line.netPayableAmount, awaitingCheckRelease);
  }
  for (const line of pettyCashLines) add('PCV', line.pettyCashVoucher, line.netPayableAmount);
  return [...vouchers.entries()].sort(([left], [right]) => (createdAt.get(left) ?? 0) - (createdAt.get(right) ?? 0)).map(([, voucher]) => voucher);
}
