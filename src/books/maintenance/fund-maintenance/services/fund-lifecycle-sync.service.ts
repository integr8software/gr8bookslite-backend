import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CashVoucherStatus,
  DisbursementVoucherStatus,
  FundClassification,
  FundOpeningStatus,
  FundReturnPurpose,
  FundSourcePurpose,
  FundStatus,
  PcfRfCountPurpose,
  PcfRfCountSheetStatus,
  PettyCashVoucherStatus,
  Prisma,
  RevolvingFundStatus,
} from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { CustodianPartySelect, partyDisplayName } from '../../../cash-disbursement/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';
import { FundBalanceService, FundReceiptModules, LiveJournalVoucherStatuses, LiveReceiptStatuses, type FundLinkedDocumentType } from './fund-balance.service';

export type FundPaymentTarget = 'CV' | 'DV';

/** Settlement state of a count sheet variance, derived from its linked documents (never stored). */
export type CountSheetSettlementStatus = 'NOT_REQUIRED' | 'UNSETTLED' | 'PARTIAL' | 'SETTLED';
export type CountSheetSettlementDocument = { type: FundLinkedDocumentType; module: string; id: string; documentNo: string; status: string; amount: number };
export type CountSheetSettlement = {
  documents: CountSheetSettlementDocument[];
  /** Posted write-off (shortage) or recognition (overage) on the fund account: the accounting settlement. */
  settledAmount: number;
  varianceAmount: number;
  status: CountSheetSettlementStatus;
  /** Posted documents in the opposite direction: shortage cash recovered into the fund, or overage excess returned. */
  restoredAmount: number;
  /** Recognized overage kept in the fund by an authorized funding adjustment. */
  retainedAmount: number;
  /** Recognized overage neither returned nor retained (excess pending disposition); 0 for a shortage. */
  remainingExcessAmount: number;
};
type SettlementSheet = {
  id: bigint;
  countResult: string | null;
  overShortAmount: Prisma.Decimal | number;
  retainedExcessAmount?: Prisma.Decimal | number | null;
  fund: { fundAccountId: bigint } | null;
};
type LinkedDocument = {
  companyId: number;
  transactionNo: string;
  status: string;
  currencyCode: string;
  partyId: bigint | null;
  fundId: bigint | null;
  fundReturnPurpose: FundReturnPurpose | null;
  pcfRfCountSheetId: bigint | null;
};
const LinkedReceiptSelect = {
  companyId: true,
  transactionNo: true,
  status: true,
  currencyCode: true,
  partyId: true,
  fundId: true,
  fundReturnPurpose: true,
  pcfRfCountSheetId: true,
} as const;
/** Fund statuses whose replenishment can still be requested and paid (a closing fund replenishes before returning cash). */
const ReplenishableFundStatuses: FundStatus[] = [FundStatus.ACTIVE, FundStatus.FOR_CLOSURE];

/** Funding vouchers that still hold the fund's establishment (a cancelled or disapproved one frees it). */
const LiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const LiveDisbursementVoucherStatuses = [
  DisbursementVoucherStatus.DRAFT,
  DisbursementVoucherStatus.FOR_APPROVAL,
  DisbursementVoucherStatus.POSTED,
  DisbursementVoucherStatus.CLOSED,
];
const AuditConfig = { module: 'Fund Maintenance', entityType: 'Fund' };
const ClassificationLabels: Record<FundClassification, string> = { PETTY_CASH: 'Petty Cash', REVOLVING_FUND: 'Revolving Fund' };

export type SpendingFundInput = {
  companyId: number;
  fundId: bigint;
  classification: FundClassification;
  branchUnitId: number | null;
  currencyCode: string;
  /** Replenishment (PCR/RFR): a fund being closed can still be replenished. */
  isReplenishment?: boolean;
};

/** Fund and custodian snapshot a PCV or RF stores when it is paid from a fund. */
export type SpendingFundSnapshot = {
  fundId: bigint;
  fundCodeSnapshot: string;
  fundNameSnapshot: string;
  custodianPartyId: bigint;
  custodianCodeSnapshot: string;
  custodianNameSnapshot: string;
};

export type FundSourceInput = {
  companyId: number;
  target: FundPaymentTarget;
  /** The voucher being saved (excluded from the duplicate establishment check). */
  voucherId?: bigint | null;
  fundId: bigint;
  purpose: FundSourcePurpose | null | undefined;
  partyId: bigint | null;
  currencyCode: string;
  /** Resolved lines. Checked only on submission, when the lines must be complete. */
  lines: Array<{ accountId: bigint | null; debit: number }>;
  isSubmission: boolean;
};

/**
 * Fund establishment and increase through a Cash or Disbursement Voucher (Copy From Fund, decision 2026-11-28).
 * The voucher's approval is the authorization; the fund becomes ACTIVE once the custodian receives the money
 * (CV posted, or every DV check released).
 */
/** Money in messages, as the screens show it (e.g. 20,000.00). */
const formatMoney = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

@Injectable()
export class FundLifecycleSyncService {
  constructor(
    private readonly fundBalance: FundBalanceService,
    private readonly core: CoreLookupService,
  ) {}

  /** Rejects a fund payment that does not match the fund. Runs inside the voucher save transaction. */
  /** True while an opening or establishment payment is live: the fund's accounting method is then fixed (decision 2026-12-01). */
  async hasLiveFundSetup(tx: Prisma.TransactionClient, companyId: number, fundId: bigint) {
    const where = { companyId, fundId, fundSourcePurpose: FundSourcePurpose.ESTABLISHMENT, deletedAt: null };
    const [openingCount, cashCount, disbursementCount] = await Promise.all([
      tx.fundOpening.count({
        where: { companyId, fundId, status: { in: [FundOpeningStatus.DRAFT, FundOpeningStatus.FOR_APPROVAL, FundOpeningStatus.APPROVED] } },
      }),
      tx.cashVoucher.count({ where: { ...where, status: { in: LiveCashVoucherStatuses } } }),
      tx.disbursementVoucher.count({ where: { ...where, status: { in: LiveDisbursementVoucherStatuses } } }),
    ]);
    return openingCount + cashCount + disbursementCount > 0;
  }

  async validateFundSource(tx: Prisma.TransactionClient, input: FundSourceInput) {
    if (!input.purpose) throw new BadRequestException('Select whether the payment establishes or increases the fund.');
    // Serializes parallel fund payments so two vouchers cannot both pass the single-establishment check.
    await this.fundBalance.lockFund(tx, input.fundId);
    const fund = await tx.fund.findFirst({ where: { id: input.fundId, companyId: input.companyId, deletedAt: null } });
    if (!fund) throw new BadRequestException('Select a valid fund.');

    if (input.purpose === FundSourcePurpose.ESTABLISHMENT) {
      if (fund.status !== FundStatus.PENDING) throw new BadRequestException(`Fund ${fund.fundCode} is already established. Use a fund increase instead.`);
      // The Existing Fund path (approved opening) and the New Fund path (establishment payment) exclude each other.
      const opening = await tx.fundOpening.findFirst({
        where: {
          companyId: input.companyId,
          fundId: fund.id,
          status: { in: [FundOpeningStatus.DRAFT, FundOpeningStatus.FOR_APPROVAL, FundOpeningStatus.APPROVED] },
        },
        select: { transactionNo: true },
      });
      if (opening)
        throw new BadRequestException(
          `Fund ${fund.fundCode} is being set up as an existing fund (opening ${opening.transactionNo}): it cannot also be established by payment.`,
        );
      const notSelf = input.voucherId ? { id: { not: input.voucherId } } : {};
      const where = { companyId: input.companyId, fundId: fund.id, fundSourcePurpose: FundSourcePurpose.ESTABLISHMENT, deletedAt: null, ...notSelf };
      const [cashCount, disbursementCount] = await Promise.all([
        tx.cashVoucher.count({ where: { ...where, status: { in: LiveCashVoucherStatuses } } }),
        tx.disbursementVoucher.count({ where: { ...where, status: { in: LiveDisbursementVoucherStatuses } } }),
      ]);
      if (cashCount + disbursementCount > 0) throw new BadRequestException(`Fund ${fund.fundCode} already has an establishment payment.`);
    } else if (fund.status !== FundStatus.ACTIVE) {
      throw new BadRequestException(`Fund ${fund.fundCode} must be active before its allocation can be increased.`);
    }

    if (input.partyId !== null && input.partyId !== fund.custodianPartyId)
      throw new BadRequestException('The payee of a fund payment must be the fund custodian.');
    if (input.currencyCode !== fund.currencyCode) throw new BadRequestException(`A fund payment must be in the fund currency (${fund.currencyCode}).`);
    if (!input.isSubmission) return;
    if (input.partyId === null) throw new BadRequestException('The payee of a fund payment must be the fund custodian.');
    const debitLines = input.lines.filter((line) => line.debit > 0);
    if (!debitLines.length || debitLines.some((line) => line.accountId !== fund.fundAccountId)) {
      throw new BadRequestException('A fund payment must debit the fund account only.');
    }
  }

  /**
   * Re-derives the fund status from its received funding after a funding voucher changes (save, post, cancel,
   * check release or undo). Idempotent: it recomputes from the rows, so a retry never double counts.
   */
  async syncForVoucher(tx: Prisma.TransactionClient, user: AuthUser, target: FundPaymentTarget, voucherId: bigint) {
    const select = {
      companyId: true,
      fundId: true,
      transactionNo: true,
      details: { select: { pettyCashReplenishmentId: true, revolvingFundReplenishmentId: true } },
    } as const;
    const voucher =
      target === 'CV'
        ? await tx.cashVoucher.findUnique({ where: { id: voucherId }, select })
        : await tx.disbursementVoucher.findUnique({ where: { id: voucherId }, select });
    if (!voucher) return;
    const label = `${target} ${voucher.transactionNo}`;
    if (voucher.fundId) await this.syncFund(tx, user, voucher.companyId, voucher.fundId, label);
    // A CV/DV that pays a replenishment closes it once the custodian receives the full amount (and reopens it on undo).
    const unique = (ids: Array<bigint | null>) => [...new Map(ids.filter((id): id is bigint => id !== null).map((id) => [id.toString(), id])).values()];
    const pcrIds = unique(voucher.details.map((line) => line.pettyCashReplenishmentId));
    const rfrIds = unique(voucher.details.map((line) => line.revolvingFundReplenishmentId));
    if (pcrIds.length) await this.syncReplenishments(tx, user, voucher.companyId, 'PCR', pcrIds, label);
    if (rfrIds.length) await this.syncReplenishments(tx, user, voucher.companyId, 'RFR', rfrIds, label);
  }

  /**
   * Closes a replenishment when its received payment covers its amount (closedAt = the last receipt time), and
   * closes the source vouchers it fully covers; reopens both when the payment is undone (decision 2026-11-28).
   */
  private async syncReplenishments(tx: Prisma.TransactionClient, user: AuthUser, companyId: number, kind: 'PCR' | 'RFR', ids: bigint[], label: string) {
    const isPcr = kind === 'PCR';
    const receipts = await this.fundBalance.findReplenishmentReceipts(tx, companyId, isPcr ? 'pettyCashReplenishmentId' : 'revolvingFundReplenishmentId', ids);
    const select = { id: true, amount: true, status: true, fundId: true, transactionNo: true } as const;
    const replenishments = isPcr
      ? await tx.pettyCashReplenishment.findMany({ where: { id: { in: ids }, deletedAt: null }, select })
      : await tx.revolvingFundReplenishment.findMany({ where: { id: { in: ids }, deletedAt: null }, select });
    const fundIds = new Map<string, bigint>();
    for (const replenishment of replenishments) {
      const received = receipts.filter((receipt) => receipt.sourceId === replenishment.id.toString() && receipt.receivedAt);
      const receivedAmount = roundMoney(received.reduce((total, receipt) => total + receipt.amount, 0));
      const isFullyReceived = Number(replenishment.amount) > 0 && receivedAmount >= roundMoney(Number(replenishment.amount));
      const closedAt = received.reduce<Date | null>((latest, receipt) => (!latest || receipt.receivedAt! > latest ? receipt.receivedAt : latest), null);
      const status = replenishment.status as string;
      const next: 'CLOSED' | 'APPROVED' | null =
        status === 'APPROVED' && isFullyReceived ? 'CLOSED' : status === 'CLOSED' && !isFullyReceived ? 'APPROVED' : null;
      if (next) {
        const data = { status: next, closedAt: next === 'CLOSED' ? closedAt : null, updatedByUserId: user.id };
        if (isPcr) await tx.pettyCashReplenishment.update({ where: { id: replenishment.id }, data });
        else await tx.revolvingFundReplenishment.update({ where: { id: replenishment.id }, data });
        await writeModuleAuditEvent(
          this.core,
          {
            module: isPcr ? 'Petty Cash Replenishment' : 'Revolving Fund Replenishment',
            entityType: isPcr ? 'PettyCashReplenishment' : 'RevolvingFundReplenishment',
          },
          {
            user,
            companyId,
            recordId: replenishment.id,
            transNo: replenishment.transactionNo,
            action: next === 'CLOSED' ? 'CLOSE' : 'REOPEN',
            description:
              next === 'CLOSED'
                ? `${kind} ${replenishment.transactionNo} was closed: its payment through ${label} was received.`
                : `${kind} ${replenishment.transactionNo} was reopened: its payment through ${label} is no longer received.`,
            client: tx,
          },
        );
      }
      await this.syncSourceVouchers(tx, isPcr, replenishment.id);
      if (replenishment.fundId) fundIds.set(replenishment.fundId.toString(), replenishment.fundId);
    }
    for (const fundId of fundIds.values()) await this.syncFund(tx, user, companyId, fundId, label);
  }

  /** A PCV/RF is closed once closed replenishments cover its amount; closedAt is the latest of those closings. */
  private async syncSourceVouchers(tx: Prisma.TransactionClient, isPcr: boolean, replenishmentId: bigint) {
    const sourceIds = isPcr
      ? (await tx.pettyCashReplenishmentDetail.findMany({ where: { replenishmentId }, select: { pettyCashVoucherId: true } })).map(
          (line) => line.pettyCashVoucherId,
        )
      : (await tx.revolvingFundReplenishmentDetail.findMany({ where: { replenishmentId }, select: { revolvingFundId: true } })).map(
          (line) => line.revolvingFundId,
        );
    for (const sourceId of new Set(sourceIds.filter((id): id is bigint => id !== null).map((id) => id.toString()))) {
      const id = BigInt(sourceId);
      const covering = isPcr
        ? await tx.pettyCashReplenishmentDetail.findMany({
            where: { pettyCashVoucherId: id, replenishment: { deletedAt: null, status: 'CLOSED' } },
            select: { netPayableAmount: true, replenishment: { select: { closedAt: true } } },
          })
        : await tx.revolvingFundReplenishmentDetail.findMany({
            where: { revolvingFundId: id, replenishment: { deletedAt: null, status: 'CLOSED' } },
            select: { netPayableAmount: true, replenishment: { select: { closedAt: true } } },
          });
      const voucher = isPcr
        ? await tx.pettyCashVoucher.findUnique({ where: { id }, select: { amount: true, status: true } })
        : await tx.revolvingFund.findUnique({ where: { id }, select: { amount: true, status: true } });
      if (!voucher) continue;
      const covered = roundMoney(covering.reduce((total, line) => total + Number(line.netPayableAmount), 0));
      const isCovered = covered >= roundMoney(Number(voucher.amount));
      const closedAt = covering.reduce<Date | null>((latest, line) => {
        const at = line.replenishment.closedAt;
        return at && (!latest || at > latest) ? at : latest;
      }, null);
      const status = voucher.status as string;
      const next: 'CLOSED' | 'APPROVED' | null = status === 'APPROVED' && isCovered ? 'CLOSED' : status === 'CLOSED' && !isCovered ? 'APPROVED' : null;
      if (!next) continue;
      const data = { status: next, closedAt: next === 'CLOSED' ? closedAt : null };
      if (isPcr) await tx.pettyCashVoucher.update({ where: { id }, data });
      else await tx.revolvingFund.update({ where: { id }, data });
    }
  }

  /**
   * Refreshes the fund's balance snapshot and re-derives its status from received funding. Every document that
   * moves the fund's cash (funding CV/DV, PCV/RF release, replenishment) calls this inside its transaction.
   */
  async syncFund(tx: Prisma.TransactionClient, user: AuthUser, companyId: number, fundId: bigint, sourceLabel: string) {
    // The snapshot refresh takes the fund lock first, so the status read below is not stale.
    const balance = await this.fundBalance.refreshSnapshot(tx, companyId, fundId);
    const fund = await tx.fund.findUniqueOrThrow({ where: { id: fundId } });
    const isFunded = balance.authorizedAmount > 0;
    // A closed fund is final: nothing may put cash back into it or take its closure return away.
    if (fund.status === FundStatus.CLOSED && (balance.authorizedAmount !== 0 || balance.expectedCashAmount !== 0)) {
      throw new BadRequestException(`Fund ${fund.fundCode} is closed: its documents can no longer change its cash.`);
    }

    if (fund.status === FundStatus.PENDING && isFunded) {
      await tx.fund.update({ where: { id: fundId }, data: { status: FundStatus.ACTIVE, activatedAt: new Date(), updatedByUserId: user.id } });
      await this.audit(
        tx,
        user,
        companyId,
        fund.id,
        fund.fundCode,
        'ACTIVATE',
        `Fund ${fund.fundCode} was activated: funding received through ${sourceLabel}.`,
      );
      return;
    }
    if (fund.status === FundStatus.ACTIVE && !isFunded) {
      const where = { companyId, fundId, deletedAt: null, releasedAt: { not: null } };
      const released =
        (await tx.pettyCashVoucher.count({ where: { ...where, status: { in: [PettyCashVoucherStatus.APPROVED, PettyCashVoucherStatus.CLOSED] } } })) +
        (await tx.revolvingFund.count({ where: { ...where, status: { in: [RevolvingFundStatus.APPROVED, RevolvingFundStatus.CLOSED] } } }));
      if (released > 0) throw new BadRequestException(`Cannot undo the funding of fund ${fund.fundCode}: cash was already released from it.`);
      await tx.fund.update({ where: { id: fundId }, data: { status: FundStatus.PENDING, activatedAt: null, updatedByUserId: user.id } });
      await this.audit(
        tx,
        user,
        companyId,
        fund.id,
        fund.fundCode,
        'DEACTIVATE',
        `Fund ${fund.fundCode} returned to Pending: its funding through ${sourceLabel} was undone.`,
      );
    }
  }

  /**
   * Validates the fund a PCV or RF is paid from and returns its fund and custodian snapshot.
   * Only an ACTIVE fund of the matching classification, branch and currency can pay new vouchers.
   */
  async resolveSpendingFund(tx: Prisma.TransactionClient, input: SpendingFundInput): Promise<SpendingFundSnapshot> {
    const fund = await tx.fund.findFirst({
      where: { id: input.fundId, companyId: input.companyId, deletedAt: null },
      include: { custodianParty: { select: CustodianPartySelect } },
    });
    if (!fund) throw new BadRequestException('Select a valid fund.');
    if (fund.classification !== input.classification) throw new BadRequestException(`Select a ${ClassificationLabels[input.classification]} fund.`);
    if (input.isReplenishment ? !ReplenishableFundStatuses.includes(fund.status) : fund.status !== FundStatus.ACTIVE) {
      const allowed = input.isReplenishment ? 'an active or closing fund can be replenished' : 'only an active fund can pay new vouchers';
      throw new BadRequestException(`Fund ${fund.fundCode} is ${this.statusLabel(fund.status)}: ${allowed}.`);
    }
    if (fund.branchUnitId && input.branchUnitId && fund.branchUnitId !== input.branchUnitId)
      throw new BadRequestException(`Fund ${fund.fundCode} belongs to another branch.`);
    if (fund.currencyCode !== input.currencyCode) throw new BadRequestException(`The voucher must be in the fund currency (${fund.currencyCode}).`);
    return {
      fundId: fund.id,
      fundCodeSnapshot: fund.fundCode,
      fundNameSnapshot: fund.fundName,
      custodianPartyId: fund.custodianPartyId,
      custodianCodeSnapshot: fund.custodianParty.partyCodeNo,
      custodianNameSnapshot: partyDisplayName(fund.custodianParty),
    };
  }

  /**
   * Final approval re-checks the fund, which may have changed since the document was submitted:
   * a PCV/RF needs an ACTIVE fund; a CLOSURE count needs FOR_CLOSURE; a TURNOVER count needs ACTIVE or
   * SUSPENDED and an incoming custodian who is still not the current one; a REGULAR count needs an open fund.
   */
  async assertFundAllowsApproval(tx: Prisma.TransactionClient, type: 'PCV' | 'RF' | 'PRCS', documentId: bigint) {
    if (type === 'PRCS') {
      const sheet = await tx.pcfRfCountSheet.findUnique({
        where: { id: documentId },
        select: {
          sheetNo: true,
          countPurpose: true,
          incomingCustodianPartyId: true,
          fund: { select: { fundCode: true, status: true, custodianPartyId: true } },
        },
      });
      if (!sheet?.fund) return;
      const { fund } = sheet;
      if (sheet.countPurpose === PcfRfCountPurpose.CLOSURE && fund.status !== FundStatus.FOR_CLOSURE)
        throw new BadRequestException(`Count sheet ${sheet.sheetNo} is a closure count, but fund ${fund.fundCode} is no longer being closed.`);
      if (sheet.countPurpose === PcfRfCountPurpose.TURNOVER) {
        if (fund.status !== FundStatus.ACTIVE && fund.status !== FundStatus.SUSPENDED)
          throw new BadRequestException(`Fund ${fund.fundCode} must be active or suspended to approve turnover count ${sheet.sheetNo}.`);
        if (sheet.incomingCustodianPartyId === fund.custodianPartyId)
          throw new BadRequestException(`The incoming custodian of count sheet ${sheet.sheetNo} is already the custodian of fund ${fund.fundCode}.`);
      }
      if (fund.status === FundStatus.CLOSED) throw new BadRequestException(`Fund ${fund.fundCode} is closed.`);
      return;
    }
    const where = { id: documentId };
    const select = { transactionNo: true, companyId: true, fundId: true, amount: true, fund: { select: { fundCode: true, status: true } } } as const;
    const voucher = type === 'PCV' ? await tx.pettyCashVoucher.findUnique({ where, select }) : await tx.revolvingFund.findUnique({ where, select });
    if (voucher?.fund && voucher.fund.status !== FundStatus.ACTIVE) {
      throw new BadRequestException(
        `Fund ${voucher.fund.fundCode} is ${this.statusLabel(voucher.fund.status)}: ${type} ${voucher.transactionNo} cannot be approved.`,
      );
    }
    if (voucher?.fundId) {
      await this.assertReservationAvailable(tx, voucher.companyId, voucher.fundId, Number(voucher.amount), `${type} ${voucher.transactionNo}`);
    }
  }

  /**
   * Rejects approving a PCV/RF its fund cannot cover: an approved voucher reserves the fund's available cash.
   * Call before the voucher becomes APPROVED, so the balance does not count it yet.
   */
  async assertReservationAvailable(tx: Prisma.TransactionClient, companyId: number, fundId: bigint, amount: number, label: string) {
    await this.fundBalance.lockFund(tx, fundId);
    const balance = await this.fundBalance.getBalance(companyId, fundId, { client: tx });
    if (roundMoney(amount) > balance.availableAmount) {
      // Decision 2026-12-02: a released fund check is spendable only once it is Cleared, so say what is held there.
      const held =
        balance.unencashedCheckAmount > 0
          ? ` ${formatMoney(balance.unencashedCheckAmount)} is still in checks not yet encashed; mark them Cleared in Cash and Check Release to make it available.`
          : '';
      throw new BadRequestException(
        `The fund has only ${formatMoney(balance.availableAmount)} available; ${label} needs ${formatMoney(roundMoney(amount))}.${held}`,
      );
    }
  }

  /** Locks the fund and rejects a cash release larger than the cash the custodian should hold. */
  async assertCashAvailable(tx: Prisma.TransactionClient, companyId: number, fundId: bigint, amount: number, releasedAt?: Date) {
    await this.fundBalance.lockFund(tx, fundId);
    const fund = await tx.fund.findFirst({ where: { id: fundId, companyId, deletedAt: null }, select: { fundCode: true, status: true } });
    if (!fund) throw new BadRequestException('Select a valid fund.');
    if (fund.status !== FundStatus.ACTIVE) {
      throw new BadRequestException(`Fund ${fund.fundCode} is ${this.statusLabel(fund.status)}: no new cash can be released from it.`);
    }
    // A fund set up from an approved opening holds no cash before its opening cutoff (decision 2026-12-01).
    const opening = releasedAt
      ? await tx.fundOpening.findFirst({
          where: { companyId, fundId, status: FundOpeningStatus.APPROVED },
          select: { openingCutoffAt: true, transactionNo: true },
        })
      : null;
    if (opening && releasedAt! < opening.openingCutoffAt) {
      throw new BadRequestException(`The release time cannot be before the fund opening cutoff of ${opening.transactionNo}.`);
    }
    const balance = await this.fundBalance.getBalance(companyId, fundId, { client: tx });
    // A check the custodian holds is not cash until it is encashed (decision 2026-12-02).
    const cashOnHand = roundMoney(balance.expectedCashAmount - balance.unencashedCheckAmount);
    if (amount > cashOnHand) {
      const held = balance.unencashedCheckAmount > 0 ? ` (${formatMoney(balance.unencashedCheckAmount)} is still in checks not yet encashed)` : '';
      throw new BadRequestException(`The fund has only ${formatMoney(cashOnHand)} cash on hand${held}; this voucher needs ${formatMoney(amount)}.`);
    }
  }

  /**
   * Validates the fund link of a saved OR/CR/AR (fund return) or OR/CR/AR/JV (count sheet settlement), reading
   * the persisted document and its journal lines. Call after every save, and with `isSubmission` before the
   * document is submitted or posted (decision 2026-11-28, round 2).
   */
  async checkFundDocumentLink(tx: Prisma.TransactionClient, type: FundLinkedDocumentType, documentId: bigint, options: { isSubmission: boolean }) {
    const document = await this.loadLinkedDocument(tx, type, documentId);
    if (!document) return;
    if (document.fundId && document.pcfRfCountSheetId) throw new BadRequestException('A receipt can return fund cash or settle a count sheet, not both.');
    if (document.fundId) await this.checkFundReturn(tx, type, documentId, document, document.fundId, options.isSubmission);
    else if (document.pcfRfCountSheetId) await this.checkSettlement(tx, type, documentId, document, document.pcfRfCountSheetId, options.isSubmission);
  }

  /** Refreshes the fund a return or settlement document belongs to after the document changes status. Idempotent. */
  async syncForFundDocument(tx: Prisma.TransactionClient, user: AuthUser, type: FundLinkedDocumentType, documentId: bigint) {
    const document = await this.loadLinkedDocument(tx, type, documentId);
    if (!document) return;
    const fundId =
      document.fundId ??
      (document.pcfRfCountSheetId
        ? ((await tx.pcfRfCountSheet.findUnique({ where: { id: document.pcfRfCountSheetId }, select: { fundId: true } }))?.fundId ?? null)
        : null);
    if (fundId) await this.syncFund(tx, user, document.companyId, fundId, `${type} ${document.transactionNo}`);
  }

  /**
   * Settlement of a count sheet's shortage or overage from its live linked documents. A shortage is settled by
   * crediting the fund account (receivable or expense); an overage by debiting it (other income). Documents in
   * the opposite direction restore cash to (shortage) or return excess from (overage) the fund.
   */
  async getCountSheetSettlement(
    client:
      | Prisma.TransactionClient
      | Pick<Prisma.TransactionClient, 'officialReceipt' | 'collectionReceipt' | 'acknowledgementReceipt' | 'journalVoucher' | 'journalEntryDetail'>,
    companyId: number,
    sheet: SettlementSheet,
  ): Promise<CountSheetSettlement> {
    const varianceAmount = roundMoney(Math.abs(Number(sheet.overShortAmount)));
    const isVariance = sheet.countResult === 'SHORTAGE' || sheet.countResult === 'OVERAGE';
    const none = { documents: [], settledAmount: 0, restoredAmount: 0, retainedAmount: 0, remainingExcessAmount: 0 };
    if (!isVariance || !sheet.fund) return { ...none, varianceAmount: isVariance ? varianceAmount : 0, status: 'NOT_REQUIRED' };
    const where = { companyId, pcfRfCountSheetId: sheet.id };
    const select = { id: true, transactionNo: true, status: true } as const;
    const [officialReceipts, collectionReceipts, acknowledgementReceipts, journalVouchers] = await Promise.all([
      client.officialReceipt.findMany({ where: { ...where, deletedAt: null, status: { in: [...LiveReceiptStatuses.OR] } }, select }),
      client.collectionReceipt.findMany({ where: { ...where, deletedAt: null, status: { in: [...LiveReceiptStatuses.CR] } }, select }),
      client.acknowledgementReceipt.findMany({ where: { ...where, deletedAt: null, status: { in: [...LiveReceiptStatuses.AR] } }, select }),
      client.journalVoucher.findMany({ where: { ...where, status: { in: LiveJournalVoucherStatuses } }, select }),
    ]);
    const rows = [
      ...officialReceipts.map((row) => ({ type: 'OR' as const, row })),
      ...collectionReceipts.map((row) => ({ type: 'CR' as const, row })),
      ...acknowledgementReceipts.map((row) => ({ type: 'AR' as const, row })),
      ...journalVouchers.map((row) => ({ type: 'JV' as const, row })),
    ];
    const effects = await this.fundBalance.documentAccountEffects(
      client,
      companyId,
      sheet.fund.fundAccountId,
      rows.map(({ type, row }) => ({ type, id: row.id })),
    );
    const documents = rows.map(({ type, row }) => ({
      type,
      module: FundReceiptModules[type],
      id: row.id.toString(),
      documentNo: row.transactionNo,
      status: row.status,
      amount: effects.get(`${type}:${row.id.toString()}`) ?? 0,
    }));
    const direction = sheet.countResult === 'SHORTAGE' ? -1 : 1;
    const posted = documents.filter((doc) => doc.status === 'POSTED');
    const settledAmount = roundMoney(posted.reduce((total, doc) => total + Math.max(0, direction * doc.amount), 0));
    const restoredAmount = roundMoney(posted.reduce((total, doc) => total + Math.max(0, -direction * doc.amount), 0));
    const retainedAmount = direction > 0 ? roundMoney(Number(sheet.retainedExcessAmount ?? 0)) : 0;
    const remainingExcessAmount = direction > 0 ? Math.max(0, roundMoney(settledAmount - restoredAmount - retainedAmount)) : 0;
    const status: CountSheetSettlementStatus = settledAmount >= varianceAmount ? 'SETTLED' : settledAmount > 0 ? 'PARTIAL' : 'UNSETTLED';
    return { documents, settledAmount, varianceAmount, status, restoredAmount, retainedAmount, remainingExcessAmount };
  }

  private async loadLinkedDocument(tx: Prisma.TransactionClient, type: FundLinkedDocumentType, id: bigint): Promise<LinkedDocument | null> {
    if (type === 'JV') {
      const voucher = await tx.journalVoucher.findUnique({
        where: { id },
        select: { companyId: true, transactionNo: true, status: true, currencyCode: true, pcfRfCountSheetId: true },
      });
      return voucher ? { ...voucher, partyId: null, fundId: null, fundReturnPurpose: null } : null;
    }
    if (type === 'OR') return tx.officialReceipt.findUnique({ where: { id }, select: LinkedReceiptSelect });
    if (type === 'CR') return tx.collectionReceipt.findUnique({ where: { id }, select: LinkedReceiptSelect });
    return tx.acknowledgementReceipt.findUnique({ where: { id }, select: LinkedReceiptSelect });
  }

  /** Fund decrease (ACTIVE/SUSPENDED fund, less than the allocation) or closure (FOR_CLOSURE fund, all expected cash). */
  private async checkFundReturn(
    tx: Prisma.TransactionClient,
    type: FundLinkedDocumentType,
    documentId: bigint,
    document: LinkedDocument,
    fundId: bigint,
    isSubmission: boolean,
  ) {
    if (type === 'JV') throw new BadRequestException('A fund return is recorded on an Official, Collection or Acknowledgement Receipt.');
    if (!document.fundReturnPurpose) throw new BadRequestException('Select whether the receipt decreases or closes the fund.');
    await this.fundBalance.lockFund(tx, fundId);
    const fund = await tx.fund.findFirst({ where: { id: fundId, companyId: document.companyId, deletedAt: null } });
    if (!fund) throw new BadRequestException('Select a valid fund.');
    const isClosure = document.fundReturnPurpose === FundReturnPurpose.CLOSURE;
    if (!isClosure && fund.status !== FundStatus.ACTIVE && fund.status !== FundStatus.SUSPENDED) {
      throw new BadRequestException(`Fund ${fund.fundCode} is ${this.statusLabel(fund.status)}: only an active or suspended fund can be decreased.`);
    }
    if (isClosure && fund.status !== FundStatus.FOR_CLOSURE)
      throw new BadRequestException(`Initiate the closure of fund ${fund.fundCode} before returning its cash.`);
    if (isClosure) {
      const where = { companyId: document.companyId, fundId, fundReturnPurpose: FundReturnPurpose.CLOSURE, deletedAt: null };
      const notSelf = (docType: FundLinkedDocumentType) => (docType === type ? { id: { not: documentId } } : {});
      const count =
        (await tx.officialReceipt.count({ where: { ...where, ...notSelf('OR'), status: { in: [...LiveReceiptStatuses.OR] } } })) +
        (await tx.collectionReceipt.count({ where: { ...where, ...notSelf('CR'), status: { in: [...LiveReceiptStatuses.CR] } } })) +
        (await tx.acknowledgementReceipt.count({ where: { ...where, ...notSelf('AR'), status: { in: [...LiveReceiptStatuses.AR] } } }));
      if (count > 0) throw new BadRequestException(`Fund ${fund.fundCode} already has a closure return.`);
    }
    if (document.partyId !== null && document.partyId !== fund.custodianPartyId)
      throw new BadRequestException('The payer of a fund return must be the fund custodian.');
    if (document.currencyCode !== fund.currencyCode) throw new BadRequestException(`A fund return must be in the fund currency (${fund.currencyCode}).`);
    if (!isSubmission) return;
    if (document.partyId === null) throw new BadRequestException('The payer of a fund return must be the fund custodian.');

    const effects = await this.fundBalance.documentAccountEffects(tx, document.companyId, fund.fundAccountId, [{ type, id: documentId }]);
    const amount = roundMoney(-(effects.get(`${type}:${documentId.toString()}`) ?? 0));
    if (amount <= 0) throw new BadRequestException('A fund return must credit the fund account.');
    const balance = await this.fundBalance.getBalance(document.companyId, fundId, { client: tx });
    // Judge the return against the balance before it: a posted receipt is already deducted, an unposted one is pending.
    const isPostedReturn = document.status === 'POSTED';
    const before = (value: number) => roundMoney(value + (isPostedReturn ? amount : 0));
    const otherPending = Math.max(0, roundMoney(balance.pendingReturnAmount - (isPostedReturn ? 0 : amount)));
    if (isClosure) {
      if (balance.outstandingPaidAmount > 0 || balance.pendingReplenishmentAmount > 0 || balance.reservedAmount > 0) {
        throw new BadRequestException(`Replenish or cancel every outstanding voucher of fund ${fund.fundCode} before returning its cash.`);
      }
      if (amount !== before(balance.expectedCashAmount)) {
        throw new BadRequestException(`The closure return must be the fund's full expected cash (${formatMoney(before(balance.expectedCashAmount))}).`);
      }
      return;
    }
    if (roundMoney(amount + otherPending) > before(balance.availableAmount)) {
      throw new BadRequestException(`The fund has only ${formatMoney(before(balance.availableAmount))} available; this return needs ${formatMoney(amount)}.`);
    }
    if (roundMoney(amount + otherPending) >= before(balance.authorizedAmount)) {
      throw new BadRequestException('A fund decrease cannot return the whole allocation. Close the fund instead.');
    }
  }

  /** Settlement of an approved count sheet's shortage or overage, never more than the variance. */
  private async checkSettlement(
    tx: Prisma.TransactionClient,
    type: FundLinkedDocumentType,
    documentId: bigint,
    document: LinkedDocument,
    sheetId: bigint,
    isSubmission: boolean,
  ) {
    const sheet = await tx.pcfRfCountSheet.findFirst({
      where: { id: sheetId, companyId: document.companyId, deletedAt: null },
      select: {
        id: true,
        sheetNo: true,
        status: true,
        fundId: true,
        countResult: true,
        overShortAmount: true,
        currencyCode: true,
        countedAt: true,
        retainedExcessAmount: true,
        fund: { select: { fundAccountId: true, fundCode: true, cashOverAccountId: true, cashShortAccountId: true } },
      },
    });
    if (!sheet) throw new BadRequestException('Select a valid count sheet.');
    if (sheet.status !== PcfRfCountSheetStatus.APPROVED)
      throw new BadRequestException(`Count sheet ${sheet.sheetNo} must be approved before its variance is settled.`);
    if (!sheet.fundId || !sheet.fund) throw new BadRequestException(`Count sheet ${sheet.sheetNo} is not linked to a fund.`);
    if (sheet.countResult !== 'SHORTAGE' && sheet.countResult !== 'OVERAGE')
      throw new BadRequestException(`Count sheet ${sheet.sheetNo} is balanced: there is nothing to settle.`);
    if (sheet.currencyCode && document.currencyCode !== sheet.currencyCode)
      throw new BadRequestException(`A settlement must be in the fund currency (${sheet.currencyCode}).`);
    if (!isSubmission) return;
    await this.fundBalance.lockFund(tx, sheet.fundId);
    const settlement = await this.getCountSheetSettlement(tx, document.companyId, sheet);
    const self = settlement.documents.find((doc) => doc.type === type && doc.id === documentId.toString());
    if (!self || self.amount === 0) throw new BadRequestException('A count sheet settlement must debit or credit the fund account.');
    const direction = sheet.countResult === 'SHORTAGE' ? -1 : 1;
    const resolving = roundMoney(settlement.documents.reduce((total, doc) => total + Math.max(0, direction * doc.amount), 0));
    const reversing = roundMoney(settlement.documents.reduce((total, doc) => total + Math.max(0, -direction * doc.amount), 0));
    const postedResolving = roundMoney(
      settlement.documents.filter((doc) => doc.status === 'POSTED').reduce((total, doc) => total + Math.max(0, direction * doc.amount), 0),
    );
    const label = sheet.countResult === 'SHORTAGE' ? 'shortage' : 'overage';
    // Decision 2026-12-02: a genuine overage is recognized as Dr Fund / Cr the fund's configured Cash Over account.
    if (direction > 0 && self.amount > 0) {
      const accountId = sheet.fund.cashOverAccountId;
      if (!accountId) throw new BadRequestException(`Set the Cash Over account of fund ${sheet.fund.fundCode} before recognizing an overage.`);
      const effects = await this.fundBalance.documentAccountEffects(tx, document.companyId, accountId, [{ type, id: documentId }]);
      if (roundMoney(-(effects.get(`${type}:${documentId.toString()}`) ?? 0)) < self.amount) {
        throw new BadRequestException(`An overage of count sheet ${sheet.sheetNo} must credit the fund's Cash Over account.`);
      }
    }
    // Existing funds without a Cash Short setting retain manual write-off account selection.
    if (direction < 0 && self.amount < 0 && sheet.fund.cashShortAccountId) {
      const effects = await this.fundBalance.documentAccountEffects(tx, document.companyId, sheet.fund.cashShortAccountId, [{ type, id: documentId }]);
      if (roundMoney(effects.get(`${type}:${documentId.toString()}`) ?? 0) < -self.amount) {
        throw new BadRequestException(`A shortage of count sheet ${sheet.sheetNo} must debit the fund's Cash Short account.`);
      }
    }
    // A later approved count already carries this sheet's unsettled variance: writing it off here as well would adjust the fund twice.
    if (direction * self.amount > 0) {
      const newer = await tx.pcfRfCountSheet.findFirst({
        where: {
          companyId: document.companyId,
          fundId: sheet.fundId,
          deletedAt: null,
          status: PcfRfCountSheetStatus.APPROVED,
          id: { not: sheet.id },
          OR: [{ countedAt: { gt: sheet.countedAt ?? new Date(0) } }, { countedAt: sheet.countedAt, id: { gt: sheet.id } }],
        },
        select: { sheetNo: true },
      });
      if (newer) throw new BadRequestException(`Count sheet ${sheet.sheetNo} is superseded by count sheet ${newer.sheetNo}: settle the latest count instead.`);
    }
    if (resolving > settlement.varianceAmount) {
      throw new BadRequestException(`The settlements of count sheet ${sheet.sheetNo} exceed its ${formatMoney(settlement.varianceAmount)} ${label}.`);
    }
    // Retained excess became part of the allocation, so it can no longer be returned as excess.
    const retained = direction > 0 ? roundMoney(Number(sheet.retainedExcessAmount ?? 0)) : 0;
    const restorationLimit = roundMoney((direction * self.amount < 0 ? postedResolving : resolving) - retained);
    if (reversing > restorationLimit) {
      // What other live documents left for this one, so the message says what can still be entered.
      const remaining = Math.max(0, roundMoney(restorationLimit - (reversing - Math.max(0, -direction * self.amount))));
      throw new BadRequestException(
        sheet.countResult === 'SHORTAGE'
          ? `Cash restored to the fund cannot exceed the ${formatMoney(restorationLimit)} shortage already settled; only ${formatMoney(remaining)} can still be restored.`
          : `Excess returned from the fund cannot exceed the ${formatMoney(restorationLimit)} overage already recognized and not retained; only ${formatMoney(remaining)} can still be returned.`,
      );
    }
  }

  private statusLabel(status: FundStatus) {
    return status.toLowerCase().replace('_', ' ');
  }

  private audit(tx: Prisma.TransactionClient, user: AuthUser, companyId: number, fundId: bigint, fundCode: string, action: string, description: string) {
    return writeModuleAuditEvent(this.core, AuditConfig, { user, companyId, recordId: fundId, transNo: fundCode, action, description, client: tx });
  }
}
