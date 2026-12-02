import { Injectable } from '@nestjs/common';
import { FundClassification, PettyCashVoucherStatus, Prisma, RevolvingFundStatus } from '#gr8neo/prisma/books';
import { roundMoney } from '../../../../common/utils/money.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { FundBalanceService } from '../../../maintenance/fund-maintenance/services/fund-balance.service';
import { CheckReleasableStatuses } from '../../disbursement-voucher/services/disbursement-voucher-check-release.service';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../../disbursement-voucher/utils/disbursement-voucher-checks.util';
import { isCheckReleased } from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';

export type PcfRfFundType = 'PETTY_CASH' | 'REVOLVING_FUND';

/** Check state at the count cutoff. A released check is in the custodian's hands; an unreleased one is not yet fund money. */
export type PcfRfCheckStatus = 'UNRELEASED' | 'RELEASED';

export type PcfRfFundCheck = {
  /** `${dvId}:${checkNo}`, used to mark a released check as on hand. */
  key: string;
  dvId: string;
  dvNo: string;
  date: string | null;
  bankName: string;
  checkNo: string;
  payee: string;
  amount: number;
  status: PcfRfCheckStatus;
  /** When the check was released to the custodian (null while unreleased). */
  releasedAt: string | null;
  /** Earlier approved counts of this fund that already reported this check on hand (warning: likely encashed). */
  priorOnHandCount: number;
};

export type PcfRfOutstandingVoucher = {
  sourceModule: 'PCV' | 'RF';
  id: string;
  voucherNo: string;
  date: string;
  payee: string;
  particulars: string;
  /** Released amount not yet covered by received replenishment as of the cutoff. */
  amount: number;
};

export type PcfRfFundSources = {
  authorizedAmount: number;
  settlementAdjustmentAmount: number;
  checks: PcfRfFundCheck[];
  vouchers: PcfRfOutstandingVoucher[];
  unreleasedCheckTotal: number;
  outstandingVoucherTotal: number;
};

type PrismaReader = Prisma.TransactionClient;

const toDateText = (value: Date) => value.toISOString().slice(0, 10);
const joinDistinct = (values: Array<string | null | undefined>) => [...new Set(values.map((value) => value?.trim()).filter(Boolean))].join('; ');
const atOrBefore = (value: Date | null | undefined, cutoff: Date) => Boolean(value && value.getTime() <= cutoff.getTime());
export const checkKey = (dvId: bigint | string, checkNo: string) => `${dvId.toString()}:${normalizeCheckNo(checkNo)}`;

/**
 * What a PCF/RF Count Sheet reconciles for one fund at the count cutoff (decision 2026-11-28). All filtering happens
 * here, never in the client, and only from documents of that fund: matching the custodian is not enough.
 */
@Injectable()
export class PcfRfCountSheetSourcesService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly fundBalance: FundBalanceService,
  ) {}

  async pullForFund(
    companyId: number,
    fund: { id: bigint; classification: FundClassification },
    cutoff: Date,
    client?: PrismaReader,
  ): Promise<PcfRfFundSources> {
    const reader = client ?? this.prismaProvider.persistence;
    const balance = await this.fundBalance.getBalance(companyId, fund.id, { asOf: cutoff, client: reader });
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    const [checks, vouchers] = await Promise.all([
      this.findFundChecks(reader, companyId, fund.id, isPettyCash, cutoff),
      this.findOutstandingVouchers(reader, companyId, fund.id, isPettyCash, cutoff, balance.receivedByReplenishment),
    ]);
    return {
      authorizedAmount: balance.authorizedAmount,
      settlementAdjustmentAmount: balance.settlementAdjustmentAmount ?? 0,
      checks,
      vouchers,
      unreleasedCheckTotal: roundMoney(checks.filter((check) => check.status === 'UNRELEASED').reduce((sum, check) => sum + check.amount, 0)),
      outstandingVoucherTotal: roundMoney(vouchers.reduce((sum, voucher) => sum + voucher.amount, 0)),
    };
  }

  /**
   * Checks of posted DVs that fund this fund or pay its replenishments, as of the cutoff. A check cleared or cancelled
   * by the cutoff is left out (encashed or void). An unreleased check is shown only; a released one may be on hand.
   */
  private async findFundChecks(client: PrismaReader, companyId: number, fundId: bigint, isPettyCash: boolean, cutoff: Date): Promise<PcfRfFundCheck[]> {
    const replenishmentIds = isPettyCash
      ? (await client.pettyCashReplenishment.findMany({ where: { companyId, fundId, deletedAt: null }, select: { id: true } })).map((row) => row.id)
      : (await client.revolvingFundReplenishment.findMany({ where: { companyId, fundId, deletedAt: null }, select: { id: true } })).map((row) => row.id);
    const linesOfFund: Prisma.DisbursementVoucherDetailWhereInput = isPettyCash
      ? { pettyCashReplenishmentId: { in: replenishmentIds } }
      : { revolvingFundReplenishmentId: { in: replenishmentIds } };
    const vouchers = await client.disbursementVoucher.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: CheckReleasableStatuses },
        postedAt: { lte: cutoff },
        OR: [{ fundId }, ...(replenishmentIds.length ? [{ details: { some: linesOfFund } }] : [])],
      },
      include: { details: { orderBy: { lineNumber: 'asc' } }, checkReleases: true },
      orderBy: [{ documentDate: 'asc' }, { transactionNo: 'asc' }],
    });
    // A check reported on hand again and again was most likely encashed without being marked Cleared (decision 2026-12-02).
    const priorOnHand = vouchers.length
      ? await client.pcfRfCountSheetCheck.findMany({
          where: {
            isOnHand: true,
            dvId: { in: vouchers.map((voucher) => voucher.id) },
            countSheet: { companyId, fundId, deletedAt: null, status: 'APPROVED', countedAt: { lt: cutoff } },
          },
          select: { dvId: true, checkNo: true },
        })
      : [];
    const priorCounts = new Map<string, number>();
    for (const row of priorOnHand) {
      if (!row.dvId) continue;
      const key = checkKey(row.dvId, row.checkNo);
      priorCounts.set(key, (priorCounts.get(key) ?? 0) + 1);
    }
    const checks: PcfRfFundCheck[] = [];
    for (const voucher of vouchers) {
      for (const check of listDisbursementVoucherChecks(voucher)) {
        const release = voucher.checkReleases.find((row) => normalizeCheckNo(row.checkNo) === normalizeCheckNo(check.checkNo));
        if (release && (atOrBefore(release.clearedAt, cutoff) || (release.status === 'CANCELLED' && atOrBefore(release.cancelledAt, cutoff)))) continue;
        const released = Boolean(release && isCheckReleased(release.status) && atOrBefore(release.releasedAt, cutoff));
        const key = checkKey(voucher.id, check.checkNo);
        checks.push({
          key,
          dvId: voucher.id.toString(),
          dvNo: voucher.transactionNo,
          date: check.checkDate,
          bankName: check.bankName,
          checkNo: check.checkNo,
          payee: check.payee,
          amount: check.amount,
          status: released ? 'RELEASED' : 'UNRELEASED',
          releasedAt: released ? (release?.releasedAt?.toISOString() ?? null) : null,
          priorOnHandCount: priorCounts.get(key) ?? 0,
        });
      }
    }
    return checks;
  }

  /**
   * Released vouchers of the fund not yet replenished at the cutoff. Received replenishment is applied to each
   * replenishment's lines in line order, so a partly received replenishment reduces only part of its vouchers.
   */
  private async findOutstandingVouchers(
    client: PrismaReader,
    companyId: number,
    fundId: bigint,
    isPettyCash: boolean,
    cutoff: Date,
    receivedByReplenishment: Map<string, number>,
  ): Promise<PcfRfOutstandingVoucher[]> {
    const released = {
      companyId,
      fundId,
      deletedAt: null,
      releasedAt: { lte: cutoff },
      AND: [
        { OR: [{ closedAt: null }, { closedAt: { gt: cutoff } }] },
        // An opening voucher (paid before setup) belongs to the fund only from its opening cutoff (decision 2026-12-01).
        { OR: [{ openingSource: null }, { fundOpening: { openingCutoffAt: { lte: cutoff } } }] },
      ],
    };
    const include = { details: { orderBy: { lineNumber: 'asc' as const } } };
    const orderBy = [{ releasedAt: 'asc' as const }, { transactionNo: 'asc' as const }];
    const spend = isPettyCash
      ? await client.pettyCashVoucher.findMany({
          where: { ...released, status: { in: [PettyCashVoucherStatus.APPROVED, PettyCashVoucherStatus.CLOSED] } },
          include,
          orderBy,
        })
      : await client.revolvingFund.findMany({
          where: { ...released, status: { in: [RevolvingFundStatus.APPROVED, RevolvingFundStatus.CLOSED] } },
          include,
          orderBy,
        });

    const lineSelect = { replenishmentId: true, lineNumber: true, netPayableAmount: true } as const;
    const lines = isPettyCash
      ? (
          await client.pettyCashReplenishmentDetail.findMany({
            where: { replenishment: { companyId, fundId, deletedAt: null }, pettyCashVoucherId: { not: null } },
            select: { ...lineSelect, pettyCashVoucherId: true },
            orderBy: [{ replenishmentId: 'asc' }, { lineNumber: 'asc' }],
          })
        ).map((line) => ({ ...line, voucherId: line.pettyCashVoucherId! }))
      : (
          await client.revolvingFundReplenishmentDetail.findMany({
            where: { replenishment: { companyId, fundId, deletedAt: null }, revolvingFundId: { not: null } },
            select: { ...lineSelect, revolvingFundId: true },
            orderBy: [{ replenishmentId: 'asc' }, { lineNumber: 'asc' }],
          })
        ).map((line) => ({ ...line, voucherId: line.revolvingFundId! }));

    // shortcut: received replenishment is allocated to lines in line order; upgrade if payments ever link to lines.
    const covered = new Map<string, number>();
    const remainingByReplenishment = new Map(receivedByReplenishment);
    for (const line of lines) {
      const key = line.replenishmentId.toString();
      const available = remainingByReplenishment.get(key) ?? 0;
      if (available <= 0) continue;
      const take = Math.min(available, Number(line.netPayableAmount));
      remainingByReplenishment.set(key, roundMoney(available - take));
      covered.set(line.voucherId.toString(), roundMoney((covered.get(line.voucherId.toString()) ?? 0) + take));
    }

    return spend
      .map((voucher) => ({
        sourceModule: isPettyCash ? ('PCV' as const) : ('RF' as const),
        id: voucher.id.toString(),
        voucherNo: voucher.transactionNo,
        date: toDateText(voucher.documentDate),
        payee: joinDistinct(voucher.details.map((line) => line.partyNameSnapshot)) || voucher.partyNameSnapshot,
        particulars: joinDistinct(voucher.details.map((line) => line.particulars)) || voucher.remarks || '',
        amount: Math.max(0, roundMoney(Number(voucher.amount) - (covered.get(voucher.id.toString()) ?? 0))),
      }))
      .filter((voucher) => voucher.amount > 0);
  }
}
