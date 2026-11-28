import { Injectable } from '@nestjs/common';
import { PettyCashReplenishmentStatus, PettyCashVoucherStatus, Prisma, RevolvingFundReplenishmentStatus, RevolvingFundStatus } from '#gr8neo/prisma/books';
import { roundMoney } from '../../../../common/utils/money.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CheckReleasableStatuses } from '../../disbursement-voucher/services/disbursement-voucher-check-release.service';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../../disbursement-voucher/utils/disbursement-voucher-checks.util';
import { toDisbursementVoucherCheckStatus } from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';

export type PcfRfFundType = 'PETTY_CASH' | 'REVOLVING_FUND';

export type PcfRfUnreleasedCheck = {
  dvId: string;
  dvNo: string;
  date: string | null;
  bankName: string;
  checkNo: string;
  payee: string;
  amount: number;
};

export type PcfRfOutstandingVoucher = {
  sourceModule: 'PCV' | 'RF';
  id: string;
  voucherNo: string;
  date: string;
  payee: string;
  particulars: string;
  amount: number;
};

type PrismaReader = Pick<Prisma.TransactionClient, 'disbursementVoucher' | 'pettyCashVoucher' | 'revolvingFund'>;

/** A replenishment in one of these statuses holds its vouchers; Draft, Disapproved and Cancelled ones do not. */
export const HoldingPettyCashReplenishmentStatuses: PettyCashReplenishmentStatus[] = [
  PettyCashReplenishmentStatus.FOR_APPROVAL,
  PettyCashReplenishmentStatus.APPROVED,
  PettyCashReplenishmentStatus.CLOSED,
];
export const HoldingRevolvingFundReplenishmentStatuses: RevolvingFundReplenishmentStatus[] = [
  RevolvingFundReplenishmentStatus.FOR_APPROVAL,
  RevolvingFundReplenishmentStatus.APPROVED,
  RevolvingFundReplenishmentStatus.CLOSED,
];
/** Approved vouchers only. */
const QualifyingPettyCashVoucherStatuses: PettyCashVoucherStatus[] = [PettyCashVoucherStatus.APPROVED, PettyCashVoucherStatus.CLOSED];
const QualifyingRevolvingFundStatuses: RevolvingFundStatus[] = [RevolvingFundStatus.APPROVED, RevolvingFundStatus.CLOSED];

const toDateText = (value: Date) => value.toISOString().slice(0, 10);
const joinDistinct = (values: Array<string | null | undefined>) => [...new Set(values.map((value) => value?.trim()).filter(Boolean))].join('; ');

/**
 * Reads what a PCF/RF Count Sheet pulls for a custodian. All filtering happens here, never in the client.
 */
@Injectable()
export class PcfRfCountSheetSourcesService {
  constructor(private readonly prismaProvider: BooksPrismaService) {}

  /**
   * Unreleased checks: checks on Posted/Closed Disbursement Vouchers payable to the custodian whose status is UNRELEASED.
   * Released, cleared and cancelled checks are not outstanding.
   * Draft, For Approval, Disapproved and Cancelled DVs are excluded (a cancelled DV is the void).
   */
  async findUnreleasedChecks(companyId: number, custodianPartyId: bigint, client: PrismaReader = this.prismaProvider.persistence) {
    const vouchers = await client.disbursementVoucher.findMany({
      where: { companyId, deletedAt: null, partyId: custodianPartyId, status: { in: CheckReleasableStatuses } },
      include: { details: { orderBy: { lineNumber: 'asc' } }, checkReleases: true },
      orderBy: [{ documentDate: 'asc' }, { transactionNo: 'asc' }],
    });
    const checks: PcfRfUnreleasedCheck[] = [];
    for (const voucher of vouchers) {
      const released = new Set(
        voucher.checkReleases.filter((item) => toDisbursementVoucherCheckStatus(item.status) !== 'UNRELEASED').map((item) => normalizeCheckNo(item.checkNo)),
      );
      for (const check of listDisbursementVoucherChecks(voucher)) {
        if (released.has(normalizeCheckNo(check.checkNo))) continue;
        checks.push({
          dvId: voucher.id.toString(),
          dvNo: voucher.transactionNo,
          date: check.checkDate,
          bankName: check.bankName,
          checkNo: check.checkNo,
          payee: check.payee,
          amount: check.amount,
        });
      }
    }
    return { records: checks, total: roundMoney(checks.reduce((sum, check) => sum + check.amount, 0)) };
  }

  /**
   * Outstanding vouchers: approved PCVs (petty cash) or RFs (revolving fund) of the custodian that no holding replenishment
   * includes. A Draft, Disapproved or Cancelled replenishment does not hold the voucher, so it stays outstanding.
   */
  async findOutstandingVouchers(companyId: number, fundType: PcfRfFundType, custodianPartyId: bigint, client: PrismaReader = this.prismaProvider.persistence) {
    const records =
      fundType === 'REVOLVING_FUND'
        ? await this.findRevolvingFunds(client, companyId, custodianPartyId)
        : await this.findPettyCashVouchers(client, companyId, custodianPartyId);
    return { records, total: roundMoney(records.reduce((sum, record) => sum + record.amount, 0)) };
  }

  private async findPettyCashVouchers(client: PrismaReader, companyId: number, custodianPartyId: bigint): Promise<PcfRfOutstandingVoucher[]> {
    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      deletedAt: null,
      partyId: custodianPartyId,
      status: { in: QualifyingPettyCashVoucherStatuses },
      replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { in: HoldingPettyCashReplenishmentStatuses } } } },
    };
    const vouchers = await client.pettyCashVoucher.findMany({
      where,
      include: { details: { orderBy: { lineNumber: 'asc' } } },
      orderBy: [{ documentDate: 'asc' }, { transactionNo: 'asc' }],
    });
    return vouchers.map((voucher) => ({
      sourceModule: 'PCV' as const,
      id: voucher.id.toString(),
      voucherNo: voucher.transactionNo,
      date: toDateText(voucher.documentDate),
      payee: joinDistinct(voucher.details.map((line) => line.partyNameSnapshot)) || voucher.partyNameSnapshot,
      particulars: joinDistinct(voucher.details.map((line) => line.particulars)) || voucher.remarks || '',
      amount: roundMoney(Number(voucher.amount)),
    }));
  }

  private async findRevolvingFunds(client: PrismaReader, companyId: number, custodianPartyId: bigint): Promise<PcfRfOutstandingVoucher[]> {
    const where: Prisma.RevolvingFundWhereInput = {
      companyId,
      deletedAt: null,
      partyId: custodianPartyId,
      status: { in: QualifyingRevolvingFundStatuses },
      replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { in: HoldingRevolvingFundReplenishmentStatuses } } } },
    };
    const funds = await client.revolvingFund.findMany({
      where,
      include: { details: { orderBy: { lineNumber: 'asc' } } },
      orderBy: [{ documentDate: 'asc' }, { transactionNo: 'asc' }],
    });
    return funds.map((fund) => ({
      sourceModule: 'RF' as const,
      id: fund.id.toString(),
      voucherNo: fund.transactionNo,
      date: toDateText(fund.documentDate),
      payee: joinDistinct(fund.details.map((line) => line.partyNameSnapshot)) || fund.partyNameSnapshot,
      particulars: joinDistinct(fund.details.map((line) => line.particulars)) || fund.remarks || '',
      amount: roundMoney(Number(fund.amount)),
    }));
  }
}
