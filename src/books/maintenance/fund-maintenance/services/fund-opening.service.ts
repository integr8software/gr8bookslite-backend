import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CashVoucherStatus,
  DisbursementVoucherStatus,
  FundClassification,
  FundOpeningItemSource,
  FundOpeningStatus,
  FundSourcePurpose,
  FundStatus,
  PcfRfCountSheetStatus,
  PettyCashReplenishmentStatus,
  PettyCashVoucherStatus,
  Prisma,
  RevolvingFundReplenishmentStatus,
  RevolvingFundStatus,
} from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { parseManilaDateTime, parseUtcDateOnly } from '../../../../common/utils/date.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CustodianPartySelect, partyDisplayName } from '../../../cash-disbursement/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';
import { resolveSubmissionApproval } from '../../../system-administration/approval-management/utils/approval-rule-match.util';
import { resolveTransactionNumberForCompanyBranch } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import type { FundOpeningItemDto, SaveFundOpeningDto, UpdateFundOpeningStatusDto } from '../dto/fund-opening.dto';
import { FundBalanceService, LiveJournalVoucherStatuses, LiveReceiptStatuses } from './fund-balance.service';
import { FundLifecycleSyncService } from './fund-lifecycle-sync.service';

/** Approval module of an Existing Fund opening (decision 2026-12-01). */
export const FundOpeningModuleCode = 'FOPN';
const FundModuleCode = 'FUND';
const PermissionMessage = 'You do not have permission to manage funds.';
const AuditConfig = { module: 'Fund Maintenance', entityType: 'Fund' };
const LiveOpeningStatuses: FundOpeningStatus[] = [FundOpeningStatus.DRAFT, FundOpeningStatus.FOR_APPROVAL, FundOpeningStatus.APPROVED];
const LiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const LiveDisbursementVoucherStatuses = [
  DisbursementVoucherStatus.DRAFT,
  DisbursementVoucherStatus.FOR_APPROVAL,
  DisbursementVoucherStatus.POSTED,
  DisbursementVoucherStatus.CLOSED,
];
const VoucherLabels: Record<FundClassification, string> = { PETTY_CASH: 'PCV', REVOLVING_FUND: 'RF' };

const OpeningInclude = {
  items: {
    orderBy: { lineNumber: 'asc' },
    include: { pettyCashVoucher: { select: { transactionNo: true } }, revolvingFund: { select: { transactionNo: true } } },
  },
} satisfies Prisma.FundOpeningInclude;
type OpeningWithItems = Prisma.FundOpeningGetPayload<{ include: typeof OpeningInclude }>;

const toCents = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toDecimalPlaces(2);
const money = (value: Prisma.Decimal.Value) => toCents(value).toNumber();
const toJson = (value: Record<string, unknown>[] | null | undefined) => (value ?? []) as Prisma.InputJsonValue;
const jsonList = (value: Prisma.JsonValue) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);

/** A validated opening line ready to store. */
type OpeningLine = {
  sourceType: FundOpeningItemSource;
  voucherId: bigint | null;
  externalReferenceNo: string | null;
  voucherDate: Date;
  supplierName: string;
  description: string | null;
  grossAmount: Prisma.Decimal;
  vatAmount: Prisma.Decimal;
  atcAmount: Prisma.Decimal;
  netPayableAmount: Prisma.Decimal;
  remainingAmount: Prisma.Decimal;
  attachments: Record<string, unknown>[];
};

type FundRow = Prisma.FundGetPayload<{ include: { custodianParty: { select: typeof CustodianPartySelect }; fundAccount: true } }>;

/**
 * Existing Fund opening (decision 2026-12-01). A fund that already operated before setup is activated by an
 * approved opening: at the cutoff, actual cash + outstanding historical vouchers must equal the authorized
 * allocation. Approval (configured Approval Management rules, or at once when no rule applies) adopts the listed
 * app vouchers, creates a flagged PCV/RF for each external voucher (already booked; never released again) and
 * activates the fund through the ordinary balance derivation. No payment and no journal are created.
 */
@Injectable()
export class FundOpeningService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly fundBalance: FundBalanceService,
    private readonly fundLifecycle: FundLifecycleSyncService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async getOpening(user: AuthUser, id: string) {
    const companyId = this.authorize(user, PermissionAction.VIEW);
    await this.core.assertCompanyAccess(user, companyId);
    const fund = await this.findFund(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    const openings = await this.prisma.fundOpening.findMany({ where: { companyId, fundId: fund.id }, include: OpeningInclude, orderBy: { id: 'desc' } });
    const live = openings.find((opening) => LiveOpeningStatuses.includes(opening.status));
    const hasEstablishment = await this.hasLiveEstablishment(this.prisma, companyId, fund.id);
    return {
      opening: live || openings[0] ? this.map(live ?? openings[0]) : null,
      history: openings.map((opening) => this.map(opening)),
      canPrepare: fund.status === FundStatus.PENDING && !live && !hasEstablishment,
    };
  }

  /** App vouchers that can be adopted: approved, released, not linked to a fund, with no live replenishment line. */
  async findCandidates(user: AuthUser, id: string) {
    const companyId = this.authorize(user, PermissionAction.VIEW);
    await this.core.assertCompanyAccess(user, companyId);
    const fund = await this.findFund(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    const where = {
      companyId,
      deletedAt: null,
      fundId: null,
      releasedAt: { not: null },
      currencyCode: fund.currencyCode,
      ...(fund.branchUnitId ? { branchUnitId: fund.branchUnitId } : {}),
      fundOpeningItems: { none: { opening: { status: { in: LiveOpeningStatuses } } } },
    };
    const select = { id: true, transactionNo: true, documentDate: true, releasedAt: true, partyNameSnapshot: true, amount: true, remarks: true } as const;
    const rows = isPettyCash
      ? await this.prisma.pettyCashVoucher.findMany({
          where: {
            ...where,
            status: PettyCashVoucherStatus.APPROVED,
            replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { not: PettyCashReplenishmentStatus.CANCELLED } } } },
          },
          select,
          orderBy: [{ documentDate: 'asc' }, { id: 'asc' }],
        })
      : await this.prisma.revolvingFund.findMany({
          where: {
            ...where,
            status: RevolvingFundStatus.APPROVED,
            replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { not: RevolvingFundReplenishmentStatus.CANCELLED } } } },
          },
          select,
          orderBy: [{ documentDate: 'asc' }, { id: 'asc' }],
        });
    return {
      candidates: rows.map((row) => ({
        id: row.id.toString(),
        voucherNo: row.transactionNo,
        documentDate: row.documentDate.toISOString().slice(0, 10),
        releasedAt: row.releasedAt?.toISOString() ?? null,
        partyName: row.partyNameSnapshot,
        amount: money(row.amount),
        remarks: row.remarks,
      })),
    };
  }

  /** Creates or updates the fund's draft opening; `submit` then submits it. */
  async save(user: AuthUser, id: string, dto: SaveFundOpeningDto) {
    const companyId = this.authorize(user, PermissionAction.UPDATE);
    await this.core.assertCompanyAccess(user, companyId);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    const cutoff = parseManilaDateTime(dto.openingCutoffAt, 'openingCutoffAt');
    if (cutoff.getTime() > Date.now()) throw new BadRequestException('The opening cutoff cannot be in the future.');

    const saved = await this.prisma.$transaction(async (tx) => {
      // Fund lock first: serializes openings with establishment payments and with each other.
      await this.fundBalance.lockFund(tx, fundId);
      const fund = await this.findFund(tx, companyId, fundId);
      await this.assertCanPrepare(tx, fund);
      const live = await tx.fundOpening.findFirst({ where: { companyId, fundId, status: { in: LiveOpeningStatuses } } });
      if (live && live.status !== FundOpeningStatus.DRAFT)
        throw new BadRequestException(`Opening ${live.transactionNo} is ${live.status.toLowerCase().replace('_', ' ')} and cannot be edited.`);

      const lines = await this.resolveLines(tx, fund, cutoff, dto.items, live?.id);
      const outstanding = lines.reduce((total, line) => total.plus(line.remainingAmount), new Prisma.Decimal(0));
      const data = {
        openingCutoffAt: cutoff,
        currencyCode: fund.currencyCode,
        authorizedAmount: toCents(dto.authorizedAmount),
        cashAmount: toCents(dto.cashAmount),
        outstandingAmount: outstanding,
        remarks: cleanOptional(dto.remarks) ?? null,
        attachments: toJson(dto.attachments),
        updatedByUserId: user.id,
      };
      const itemsData = lines.map((line, index) => this.toItemData(fund, companyId, line, index));
      const opening = live
        ? await tx.fundOpening.update({ where: { id: live.id }, data: { ...data, items: { deleteMany: {}, create: itemsData } }, include: OpeningInclude })
        : await tx.fundOpening.create({
            data: {
              ...data,
              companyId,
              fundId,
              transactionNo: `${fund.fundCode}-OPN${(await tx.fundOpening.count({ where: { fundId } })) + 1}`,
              createdByUserId: user.id,
              items: { create: itemsData },
            },
            include: OpeningInclude,
          });
      await this.audit(
        tx,
        user,
        companyId,
        fund,
        live ? 'OPENING_UPDATE' : 'OPENING_CREATE',
        `${live ? 'Updated' : 'Prepared'} opening ${opening.transactionNo}.`,
        {
          authorizedAmount: money(opening.authorizedAmount),
          cashAmount: money(opening.cashAmount),
          outstandingAmount: money(opening.outstandingAmount),
        },
      );
      return opening;
    });
    if (!dto.submit) return { message: 'Fund opening saved successfully.', opening: this.map(saved) };
    return this.updateStatus(user, id, { action: 'SUBMIT' });
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateFundOpeningStatusDto) {
    const companyId = this.authorize(user, PermissionAction.UPDATE);
    await this.core.assertCompanyAccess(user, companyId);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    const result = await this.prisma.$transaction(async (tx) => {
      await this.fundBalance.lockFund(tx, fundId);
      const fund = await this.findFund(tx, companyId, fundId);
      const opening = await tx.fundOpening.findFirst({ where: { companyId, fundId, status: { in: LiveOpeningStatuses } }, include: OpeningInclude });
      if (!opening) throw new BadRequestException(`Fund ${fund.fundCode} has no opening in progress.`);
      if (dto.action === 'SUBMIT') return this.submit(tx, user, fund, opening);
      if (dto.action === 'RECALL') {
        if (opening.status !== FundOpeningStatus.FOR_APPROVAL) throw new BadRequestException('Only an opening awaiting approval can be recalled.');
        const updated = await tx.fundOpening.update({
          where: { id: opening.id },
          data: { status: FundOpeningStatus.DRAFT, submittedAt: null, submittedByUserId: null, updatedByUserId: user.id },
          include: OpeningInclude,
        });
        await this.audit(tx, user, companyId, fund, 'OPENING_RECALL', `Recalled opening ${opening.transactionNo} to draft.`, {});
        return { message: 'Fund opening recalled successfully.', opening: updated };
      }
      return this.cancel(tx, user, fund, opening, dto.reason);
    });
    return { message: result.message, opening: this.map(result.opening) };
  }

  /**
   * Approval completion (Approval Management, or at once when no rule applies): re-validates under the fund lock,
   * adopts the app vouchers, creates the external vouchers and activates the fund. Call inside the approval transaction
   * after the opening was marked APPROVED.
   */
  async activate(tx: Prisma.TransactionClient, user: AuthUser, openingId: bigint, approvedAt: Date) {
    const head = await tx.fundOpening.findUniqueOrThrow({ where: { id: openingId }, select: { fundId: true, companyId: true } });
    await this.fundBalance.lockFund(tx, head.fundId);
    const fund = await this.findFund(tx, head.companyId, head.fundId);
    const opening = await tx.fundOpening.findUniqueOrThrow({ where: { id: openingId }, include: OpeningInclude });
    if (opening.status !== FundOpeningStatus.APPROVED) throw new BadRequestException(`Opening ${opening.transactionNo} is not approved.`);
    if (fund.status !== FundStatus.PENDING)
      throw new BadRequestException(`Fund ${fund.fundCode} is no longer pending: opening ${opening.transactionNo} cannot be approved.`);
    if (await this.hasLiveEstablishment(tx, fund.companyId, fund.id))
      throw new BadRequestException(`Fund ${fund.fundCode} already has an establishment payment: remove it before approving the opening.`);
    // Eligibility may have changed since submission (a voucher replenished, cancelled or adopted elsewhere).
    const lines = await this.resolveLines(
      tx,
      fund,
      opening.openingCutoffAt,
      opening.items.map((item) => this.toItemDto(item)),
      opening.id,
    );
    this.assertBalanced(opening.authorizedAmount, opening.cashAmount, lines);

    const custodian = { id: fund.custodianPartyId, code: fund.custodianParty.partyCodeNo, name: partyDisplayName(fund.custodianParty) };
    const fundSnapshot = {
      fundId: fund.id,
      fundCodeSnapshot: fund.fundCode,
      fundNameSnapshot: fund.fundName,
      custodianPartyId: custodian.id,
      custodianCodeSnapshot: custodian.code,
      custodianNameSnapshot: custodian.name,
      fundOpeningId: opening.id,
    };
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    const label = VoucherLabels[fund.classification];
    for (const item of opening.items) {
      if (item.sourceType === FundOpeningItemSource.APP_VOUCHER) {
        const voucherId = (isPettyCash ? item.pettyCashVoucherId : item.revolvingFundId)!;
        const data = { ...fundSnapshot, openingSource: FundOpeningItemSource.APP_VOUCHER, updatedByUserId: user.id };
        const adopted = isPettyCash
          ? await tx.pettyCashVoucher.update({ where: { id: voucherId }, data, select: { transactionNo: true } })
          : await tx.revolvingFund.update({ where: { id: voucherId }, data, select: { transactionNo: true } });
        await this.voucherAudit(
          tx,
          user,
          fund,
          voucherId,
          adopted.transactionNo,
          'OPENING_ADOPT',
          `${label} ${adopted.transactionNo} was adopted by fund ${fund.fundCode} through opening ${opening.transactionNo}.`,
        );
        continue;
      }
      const transactionNo = await resolveTransactionNumberForCompanyBranch(
        tx,
        {
          branchUnitId: fund.branchUnitId!,
          companyId: fund.companyId,
          moduleCode: label,
          requestedTransactionNumber: null,
          isIssued: async (value) =>
            (isPettyCash
              ? await tx.pettyCashVoucher.count({ where: { companyId: fund.companyId, transactionNo: value } })
              : await tx.revolvingFund.count({ where: { companyId: fund.companyId, transactionNo: value } })) > 0,
        },
        this.core.numberingReferences(),
      );
      const remaining = item.remainingAmount;
      const header = {
        companyId: fund.companyId,
        branchUnitId: fund.branchUnitId,
        transactionNo,
        documentDate: item.voucherDate,
        partyId: custodian.id,
        partyCodeSnapshot: custodian.code,
        partyNameSnapshot: custodian.name,
        currencyCode: fund.currencyCode,
        amount: remaining,
        remarks: `Opening ${opening.transactionNo}: historical voucher ${item.externalReferenceNo}`,
        status: PettyCashVoucherStatus.APPROVED,
        createdByUserId: user.id,
        approvedByUserId: opening.approvedByUserId ?? user.id,
        approvedAt,
        // Already paid before the opening cutoff: never released again, counted from the cutoff.
        releasedAt: opening.openingCutoffAt,
        releasedByUserId: user.id,
        ...fundSnapshot,
        openingSource: FundOpeningItemSource.EXTERNAL,
        externalReferenceNo: item.externalReferenceNo,
      };
      // Replenishing it debits the fund account with no tax: the expense, VAT and withholding are already booked.
      const line = {
        companyId: fund.companyId,
        branchUnitId: fund.branchUnitId,
        lineNumber: 1,
        date: item.voucherDate,
        partyNameSnapshot: item.supplierName,
        disbursementAccountId: fund.fundAccountId,
        accountCodeSnapshot: fund.fundAccount.accountCode,
        accountTitleSnapshot: fund.fundAccount.accountTitle,
        grossAmount: remaining,
        netOfVatAmount: remaining,
        netPayableAmount: remaining,
        particulars: [`Historical voucher ${item.externalReferenceNo}`, item.description].filter(Boolean).join(': ').slice(0, 500),
      };
      const created = isPettyCash
        ? await tx.pettyCashVoucher.create({ data: { ...header, details: { create: [line] } }, select: { id: true } })
        : await tx.revolvingFund.create({ data: { ...header, status: RevolvingFundStatus.APPROVED, details: { create: [line] } }, select: { id: true } });
      await tx.fundOpeningItem.update({ where: { id: item.id }, data: isPettyCash ? { pettyCashVoucherId: created.id } : { revolvingFundId: created.id } });
      await this.voucherAudit(
        tx,
        user,
        fund,
        created.id,
        transactionNo,
        'OPENING_CREATE',
        `${label} ${transactionNo} records historical voucher ${item.externalReferenceNo} of opening ${opening.transactionNo}.`,
      );
    }
    await this.audit(tx, user, fund.companyId, fund, 'OPENING_APPROVE', `Opening ${opening.transactionNo} was approved.`, {
      openingCutoffAt: opening.openingCutoffAt.toISOString(),
      authorizedAmount: money(opening.authorizedAmount),
      cashAmount: money(opening.cashAmount),
      outstandingAmount: money(opening.outstandingAmount),
    });
    // The approved opening is the fund's funding at the cutoff: the ordinary derivation activates the fund.
    await this.fundLifecycle.syncFund(tx, user, fund.companyId, fund.id, `opening ${opening.transactionNo}`);
  }

  private async submit(tx: Prisma.TransactionClient, user: AuthUser, fund: FundRow, opening: OpeningWithItems) {
    if (opening.status !== FundOpeningStatus.DRAFT) throw new BadRequestException(`Opening ${opening.transactionNo} is already submitted.`);
    await this.assertCanPrepare(tx, fund);
    if (opening.openingCutoffAt.getTime() > Date.now()) throw new BadRequestException('The opening cutoff cannot be in the future.');
    const lines = await this.resolveLines(
      tx,
      fund,
      opening.openingCutoffAt,
      opening.items.map((item) => this.toItemDto(item)),
      opening.id,
    );
    this.assertBalanced(opening.authorizedAmount, opening.cashAmount, lines);
    const { path } = await resolveSubmissionApproval(tx, fund.companyId, FundOpeningModuleCode, opening.authorizedAmount);
    const now = new Date();
    const needsApproval = path.length > 0;
    const updated = await tx.fundOpening.update({
      where: { id: opening.id },
      data: {
        status: needsApproval ? FundOpeningStatus.FOR_APPROVAL : FundOpeningStatus.APPROVED,
        submittedAt: now,
        submittedByUserId: user.id,
        ...(needsApproval ? {} : { approvedAt: now, approvedByUserId: user.id }),
        updatedByUserId: user.id,
      },
      include: OpeningInclude,
    });
    await this.audit(
      tx,
      user,
      fund.companyId,
      fund,
      'OPENING_SUBMIT',
      needsApproval ? `Submitted opening ${opening.transactionNo} for approval.` : `Submitted opening ${opening.transactionNo}; no approval rule applies.`,
      {},
    );
    if (!needsApproval) await this.activate(tx, user, opening.id, now);
    const latest = await tx.fundOpening.findUniqueOrThrow({ where: { id: updated.id }, include: OpeningInclude });
    return { message: needsApproval ? 'Fund opening submitted for approval.' : 'Fund opening approved and fund activated.', opening: latest };
  }

  /**
   * Cancels an opening. A draft or submitted one has no effect yet. An approved one is undone only while the fund has
   * no later activity: its external vouchers are cancelled, its app vouchers unlinked and the fund returns to Pending.
   */
  private async cancel(tx: Prisma.TransactionClient, user: AuthUser, fund: FundRow, opening: OpeningWithItems, reason?: string) {
    const cancelReason = cleanOptional(reason);
    const isApproved = opening.status === FundOpeningStatus.APPROVED;
    if (isApproved && !cancelReason) throw new BadRequestException('Enter the reason for cancelling the approved opening.');
    if (isApproved) {
      const blocker = await this.findDependentActivity(tx, fund, opening.id);
      if (blocker) throw new BadRequestException(`Cannot cancel opening ${opening.transactionNo}: ${blocker}.`);
      const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
      const now = new Date();
      for (const item of opening.items) {
        const voucherId = isPettyCash ? item.pettyCashVoucherId : item.revolvingFundId;
        if (!voucherId) continue;
        if (item.sourceType === FundOpeningItemSource.APP_VOUCHER) {
          // The adopted voucher goes back to its pre-opening state: unlinked, history and release kept.
          const data = {
            fundId: null,
            fundCodeSnapshot: null,
            fundNameSnapshot: null,
            custodianPartyId: null,
            custodianCodeSnapshot: null,
            custodianNameSnapshot: null,
            fundOpeningId: null,
            openingSource: null,
            updatedByUserId: user.id,
          };
          if (isPettyCash) await tx.pettyCashVoucher.update({ where: { id: voucherId }, data });
          else await tx.revolvingFund.update({ where: { id: voucherId }, data });
        } else {
          const data = { status: PettyCashVoucherStatus.CANCELLED, cancelledAt: now, cancelledByUserId: user.id, deletedAt: now, updatedByUserId: user.id };
          if (isPettyCash) await tx.pettyCashVoucher.update({ where: { id: voucherId }, data });
          else await tx.revolvingFund.update({ where: { id: voucherId }, data: { ...data, status: RevolvingFundStatus.CANCELLED } });
        }
      }
    }
    const updated = await tx.fundOpening.update({
      where: { id: opening.id },
      data: {
        status: FundOpeningStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelledByUserId: user.id,
        cancelReason: cancelReason ?? null,
        updatedByUserId: user.id,
      },
      include: OpeningInclude,
    });
    await this.audit(tx, user, fund.companyId, fund, 'OPENING_CANCEL', `Cancelled opening ${opening.transactionNo}.`, { reason: cancelReason ?? null });
    // Without its opening the fund has no funding: the ordinary derivation returns it to Pending.
    if (isApproved) await this.fundLifecycle.syncFund(tx, user, fund.companyId, fund.id, `opening ${opening.transactionNo} cancellation`);
    return { message: 'Fund opening cancelled successfully.', opening: updated };
  }

  /** The first later activity that makes an approved opening final, or null (decision 2026-12-01). */
  private async findDependentActivity(tx: Prisma.TransactionClient, fund: FundRow, openingId: bigint): Promise<string | null> {
    const { companyId, id: fundId } = fund;
    if (fund.closureInitiatedAt || fund.status === FundStatus.FOR_CLOSURE || fund.status === FundStatus.CLOSED) return 'the fund closure was started';
    const notOpening = { OR: [{ fundOpeningId: null }, { fundOpeningId: { not: openingId } }] };
    const vouchers =
      fund.classification === FundClassification.PETTY_CASH
        ? await tx.pettyCashVoucher.count({ where: { companyId, fundId, deletedAt: null, status: { not: PettyCashVoucherStatus.CANCELLED }, ...notOpening } })
        : await tx.revolvingFund.count({ where: { companyId, fundId, deletedAt: null, status: { not: RevolvingFundStatus.CANCELLED }, ...notOpening } });
    if (vouchers) return 'the fund already has later spending vouchers';
    const replenishments =
      fund.classification === FundClassification.PETTY_CASH
        ? await tx.pettyCashReplenishment.count({ where: { companyId, fundId, deletedAt: null, status: { not: PettyCashReplenishmentStatus.CANCELLED } } })
        : await tx.revolvingFundReplenishment.count({
            where: { companyId, fundId, deletedAt: null, status: { not: RevolvingFundReplenishmentStatus.CANCELLED } },
          });
    if (replenishments) return 'the fund already has replenishments';
    const where = { companyId, fundId, deletedAt: null };
    const [cash, disbursement] = await Promise.all([
      tx.cashVoucher.count({ where: { ...where, status: { in: LiveCashVoucherStatuses } } }),
      tx.disbursementVoucher.count({ where: { ...where, status: { in: LiveDisbursementVoucherStatuses } } }),
    ]);
    if (cash + disbursement) return 'the fund already has funding payments';
    if (await tx.pcfRfCountSheet.count({ where: { ...where, status: { not: PcfRfCountSheetStatus.CANCELLED } } })) return 'the fund already has count sheets';
    const [or, cr, ar, jv] = await Promise.all([
      tx.officialReceipt.count({ where: { ...where, status: { in: [...LiveReceiptStatuses.OR] } } }),
      tx.collectionReceipt.count({ where: { ...where, status: { in: [...LiveReceiptStatuses.CR] } } }),
      tx.acknowledgementReceipt.count({ where: { ...where, status: { in: [...LiveReceiptStatuses.AR] } } }),
      tx.journalVoucher.count({ where: { companyId, pcfRfCountSheet: { fundId }, status: { in: [...LiveJournalVoucherStatuses] } } }),
    ]);
    if (or + cr + ar + jv) return 'the fund already has return or settlement documents';
    if ((await tx.fundCustodianAssignment.count({ where: { companyId, fundId } })) > 1) return 'the fund custodian was already turned over';
    return null;
  }

  /** Validates every line server-side and locks the adopted vouchers (recheck under the transaction). */
  private async resolveLines(
    tx: Prisma.TransactionClient,
    fund: FundRow,
    cutoff: Date,
    items: FundOpeningItemDto[],
    currentOpeningId?: bigint,
  ): Promise<OpeningLine[]> {
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    const label = VoucherLabels[fund.classification];
    const otherLiveOpening = { opening: { status: { in: LiveOpeningStatuses }, ...(currentOpeningId ? { id: { not: currentOpeningId } } : {}) } };
    const appIds = items
      .filter((item) => item.sourceType === FundOpeningItemSource.APP_VOUCHER)
      .map((item) => parsePositiveBigIntId(item.voucherId ?? '', `${label} ID`));
    if (new Set(appIds.map(String)).size !== appIds.length) throw new BadRequestException(`A ${label} can be listed only once.`);
    const references = items
      .filter((item) => item.sourceType === FundOpeningItemSource.EXTERNAL)
      .map((item) => cleanOptional(item.externalReferenceNo)?.toUpperCase() ?? '');
    if (new Set(references).size !== references.length) throw new BadRequestException('An external voucher number can be listed only once.');

    if (appIds.length) {
      // Writing the rows locks them until commit: replenishment and release paths take the same lock.
      if (isPettyCash) await tx.pettyCashVoucher.updateMany({ where: { id: { in: appIds } }, data: { updatedAt: new Date() } });
      else await tx.revolvingFund.updateMany({ where: { id: { in: appIds } }, data: { updatedAt: new Date() } });
    }
    const select = {
      id: true,
      companyId: true,
      branchUnitId: true,
      transactionNo: true,
      documentDate: true,
      currencyCode: true,
      amount: true,
      status: true,
      fundId: true,
      releasedAt: true,
      deletedAt: true,
      partyNameSnapshot: true,
      remarks: true,
    } as const;
    const vouchers = isPettyCash
      ? await tx.pettyCashVoucher.findMany({ where: { id: { in: appIds } }, select })
      : await tx.revolvingFund.findMany({ where: { id: { in: appIds } }, select });
    const usedIds = new Set(
      (isPettyCash
        ? await tx.pettyCashReplenishmentDetail.findMany({
            where: { pettyCashVoucherId: { in: appIds }, replenishment: { deletedAt: null, status: { not: PettyCashReplenishmentStatus.CANCELLED } } },
            select: { pettyCashVoucherId: true },
          })
        : await tx.revolvingFundReplenishmentDetail.findMany({
            where: { revolvingFundId: { in: appIds }, replenishment: { deletedAt: null, status: { not: RevolvingFundReplenishmentStatus.CANCELLED } } },
            select: { revolvingFundId: true },
          })
      ).map((row) => String('pettyCashVoucherId' in row ? row.pettyCashVoucherId : row.revolvingFundId)),
    );
    const adoptedElsewhere = new Set(
      (
        await tx.fundOpeningItem.findMany({
          where: { ...(isPettyCash ? { pettyCashVoucherId: { in: appIds } } : { revolvingFundId: { in: appIds } }), ...otherLiveOpening },
          select: { pettyCashVoucherId: true, revolvingFundId: true },
        })
      ).map((row) => String(row.pettyCashVoucherId ?? row.revolvingFundId)),
    );
    const takenReferences = references.length
      ? await tx.fundOpeningItem.findMany({
          where: {
            companyId: fund.companyId,
            sourceType: FundOpeningItemSource.EXTERNAL,
            externalReferenceNo: { in: references, mode: 'insensitive' },
            opening: { fund: { classification: fund.classification }, ...otherLiveOpening.opening },
          },
          select: { externalReferenceNo: true },
        })
      : [];
    const takenOnVouchers = references.length
      ? isPettyCash
        ? await tx.pettyCashVoucher.findMany({
            where: {
              companyId: fund.companyId,
              deletedAt: null,
              openingSource: FundOpeningItemSource.EXTERNAL,
              externalReferenceNo: { in: references, mode: 'insensitive' },
            },
            select: { externalReferenceNo: true },
          })
        : await tx.revolvingFund.findMany({
            where: {
              companyId: fund.companyId,
              deletedAt: null,
              openingSource: FundOpeningItemSource.EXTERNAL,
              externalReferenceNo: { in: references, mode: 'insensitive' },
            },
            select: { externalReferenceNo: true },
          })
      : [];
    const taken = new Set([...takenReferences, ...takenOnVouchers].map((row) => row.externalReferenceNo?.toUpperCase()));
    const voucherById = new Map(vouchers.map((voucher) => [voucher.id.toString(), voucher]));

    return items.map((item, index) => {
      const row = `Line ${index + 1}`;
      const remaining = toCents(item.remainingAmount);
      if (remaining.lte(0)) throw new BadRequestException(`${row}: the remaining amount must be greater than zero.`);
      if (item.sourceType === FundOpeningItemSource.APP_VOUCHER) {
        const voucher = voucherById.get(String(item.voucherId).trim());
        if (!voucher || voucher.companyId !== fund.companyId || voucher.deletedAt) throw new BadRequestException(`${row}: the ${label} was not found.`);
        const name = `${label} ${voucher.transactionNo}`;
        const approvedStatus = isPettyCash ? PettyCashVoucherStatus.APPROVED : RevolvingFundStatus.APPROVED;
        if (voucher.status !== approvedStatus) throw new BadRequestException(`${row}: ${name} must be approved and not yet replenished.`);
        if (voucher.fundId !== null) throw new BadRequestException(`${row}: ${name} is already paid from a fund.`);
        if (!voucher.releasedAt || voucher.releasedAt > cutoff) throw new BadRequestException(`${row}: ${name} cash must be released by the opening cutoff.`);
        if (fund.branchUnitId && voucher.branchUnitId !== fund.branchUnitId) throw new BadRequestException(`${row}: ${name} belongs to another branch.`);
        if (voucher.currencyCode.trim().toUpperCase() !== fund.currencyCode.trim().toUpperCase())
          throw new BadRequestException(`${row}: ${name} is in ${voucher.currencyCode}, not the fund currency ${fund.currencyCode}.`);
        if (usedIds.has(voucher.id.toString()))
          throw new BadRequestException(`${row}: ${name} is already in a replenishment; partly replenished vouchers cannot be adopted.`);
        if (adoptedElsewhere.has(voucher.id.toString())) throw new BadRequestException(`${row}: ${name} is already in another opening.`);
        if (!remaining.eq(toCents(voucher.amount)))
          throw new BadRequestException(`${row}: the remaining amount of ${name} must be its full amount ${money(voucher.amount).toFixed(2)}.`);
        return {
          sourceType: item.sourceType,
          voucherId: voucher.id,
          externalReferenceNo: null,
          voucherDate: voucher.documentDate,
          supplierName: voucher.partyNameSnapshot,
          description: voucher.remarks,
          grossAmount: toCents(voucher.amount),
          vatAmount: new Prisma.Decimal(0),
          atcAmount: new Prisma.Decimal(0),
          netPayableAmount: toCents(voucher.amount),
          remainingAmount: remaining,
          attachments: item.attachments ?? [],
        };
      }
      const reference = cleanOptional(item.externalReferenceNo);
      if (!reference) throw new BadRequestException(`${row}: enter the historical voucher number.`);
      if (taken.has(reference.toUpperCase())) throw new BadRequestException(`${row}: historical voucher ${reference} is already recorded.`);
      const supplierName = cleanOptional(item.supplierName);
      if (!supplierName) throw new BadRequestException(`${row}: enter the supplier of historical voucher ${reference}.`);
      if (!item.voucherDate) throw new BadRequestException(`${row}: enter the date of historical voucher ${reference}.`);
      const voucherDate = parseUtcDateOnly(item.voucherDate, 'voucherDate');
      if (voucherDate > cutoff) throw new BadRequestException(`${row}: historical voucher ${reference} is dated after the opening cutoff.`);
      if (!item.attachments?.length) throw new BadRequestException(`${row}: attach the evidence of historical voucher ${reference}.`);
      // A valid zero is kept: the net paid amount never falls back to the gross amount.
      const netPayable = item.netPayableAmount === undefined || item.netPayableAmount === null ? remaining : toCents(item.netPayableAmount);
      if (remaining.gt(netPayable)) throw new BadRequestException(`${row}: the remaining amount of ${reference} exceeds its net paid amount.`);
      return {
        sourceType: item.sourceType,
        voucherId: null,
        externalReferenceNo: reference,
        voucherDate,
        supplierName,
        description: cleanOptional(item.description) ?? null,
        grossAmount: toCents(item.grossAmount ?? 0),
        vatAmount: toCents(item.vatAmount ?? 0),
        atcAmount: toCents(item.atcAmount ?? 0),
        netPayableAmount: netPayable,
        remainingAmount: remaining,
        attachments: item.attachments,
      };
    });
  }

  /** Actual cash + outstanding vouchers must equal the authorized allocation to the centavo. */
  private assertBalanced(authorized: Prisma.Decimal.Value, cash: Prisma.Decimal.Value, lines: OpeningLine[]) {
    const authorizedAmount = toCents(authorized);
    if (authorizedAmount.lte(0)) throw new BadRequestException('The authorized allocation must be greater than zero.');
    const accounted = lines.reduce((total, line) => total.plus(line.remainingAmount), toCents(cash));
    if (!accounted.eq(authorizedAmount)) {
      throw new BadRequestException(
        `Cash ${money(cash).toFixed(2)} + outstanding vouchers ${accounted.minus(toCents(cash)).toFixed(2)} = ${accounted.toFixed(2)} must equal the authorized allocation ${authorizedAmount.toFixed(2)}.`,
      );
    }
  }

  private async assertCanPrepare(tx: Prisma.TransactionClient, fund: FundRow) {
    if (fund.status !== FundStatus.PENDING)
      throw new BadRequestException(`Fund ${fund.fundCode} is no longer pending: only a pending fund can be opened as an existing fund.`);
    if (!fund.branchUnitId) throw new BadRequestException(`Fund ${fund.fundCode} has no branch.`);
    if (await this.hasLiveEstablishment(tx, fund.companyId, fund.id))
      throw new BadRequestException(`Fund ${fund.fundCode} already has an establishment payment: use the New Fund path or cancel that payment first.`);
  }

  private async hasLiveEstablishment(client: Pick<Prisma.TransactionClient, 'cashVoucher' | 'disbursementVoucher'>, companyId: number, fundId: bigint) {
    const where = { companyId, fundId, fundSourcePurpose: FundSourcePurpose.ESTABLISHMENT, deletedAt: null };
    const [cash, disbursement] = await Promise.all([
      client.cashVoucher.count({ where: { ...where, status: { in: LiveCashVoucherStatuses } } }),
      client.disbursementVoucher.count({ where: { ...where, status: { in: LiveDisbursementVoucherStatuses } } }),
    ]);
    return cash + disbursement > 0;
  }

  private async findFund(client: Pick<Prisma.TransactionClient, 'fund'>, companyId: number, fundId: bigint): Promise<FundRow> {
    const fund = await client.fund.findFirst({
      where: { id: fundId, companyId, deletedAt: null },
      include: { custodianParty: { select: CustodianPartySelect }, fundAccount: true },
    });
    if (!fund) throw new NotFoundException('Fund not found.');
    return fund;
  }

  private toItemData(fund: FundRow, companyId: number, line: OpeningLine, index: number) {
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    return {
      companyId,
      lineNumber: index + 1,
      sourceType: line.sourceType,
      pettyCashVoucherId: isPettyCash ? line.voucherId : null,
      revolvingFundId: isPettyCash ? null : line.voucherId,
      externalReferenceNo: line.externalReferenceNo,
      voucherDate: line.voucherDate,
      supplierName: line.supplierName,
      description: line.description,
      grossAmount: line.grossAmount,
      vatAmount: line.vatAmount,
      atcAmount: line.atcAmount,
      netPayableAmount: line.netPayableAmount,
      remainingAmount: line.remainingAmount,
      attachments: toJson(line.attachments),
    };
  }

  private toItemDto(item: OpeningWithItems['items'][number]): FundOpeningItemDto {
    return {
      sourceType: item.sourceType,
      voucherId: (item.pettyCashVoucherId ?? item.revolvingFundId)?.toString(),
      externalReferenceNo: item.externalReferenceNo ?? undefined,
      voucherDate: item.voucherDate.toISOString().slice(0, 10),
      supplierName: item.supplierName,
      description: item.description ?? undefined,
      grossAmount: Number(item.grossAmount),
      vatAmount: Number(item.vatAmount),
      atcAmount: Number(item.atcAmount),
      netPayableAmount: Number(item.netPayableAmount),
      remainingAmount: Number(item.remainingAmount),
      attachments: jsonList(item.attachments),
    };
  }

  map(opening: OpeningWithItems) {
    return {
      id: opening.id.toString(),
      fundId: opening.fundId.toString(),
      transactionNo: opening.transactionNo,
      status: opening.status,
      openingCutoffAt: opening.openingCutoffAt.toISOString(),
      currencyCode: opening.currencyCode,
      authorizedAmount: money(opening.authorizedAmount),
      cashAmount: money(opening.cashAmount),
      outstandingAmount: money(opening.outstandingAmount),
      remarks: opening.remarks,
      attachments: jsonList(opening.attachments),
      submittedAt: opening.submittedAt?.toISOString() ?? null,
      approvedAt: opening.approvedAt?.toISOString() ?? null,
      disapprovedAt: opening.disapprovedAt?.toISOString() ?? null,
      cancelledAt: opening.cancelledAt?.toISOString() ?? null,
      cancelReason: opening.cancelReason,
      createdAt: opening.createdAt.toISOString(),
      items: opening.items.map((item) => ({
        id: item.id.toString(),
        lineNumber: item.lineNumber,
        sourceType: item.sourceType,
        voucherId: (item.pettyCashVoucherId ?? item.revolvingFundId)?.toString() ?? null,
        voucherNo: item.pettyCashVoucher?.transactionNo ?? item.revolvingFund?.transactionNo ?? null,
        externalReferenceNo: item.externalReferenceNo,
        voucherDate: item.voucherDate.toISOString().slice(0, 10),
        supplierName: item.supplierName,
        description: item.description,
        grossAmount: money(item.grossAmount),
        vatAmount: money(item.vatAmount),
        atcAmount: money(item.atcAmount),
        netPayableAmount: money(item.netPayableAmount),
        remainingAmount: money(item.remainingAmount),
        attachments: jsonList(item.attachments),
      })),
    };
  }

  private authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    ensureModuleAction(user, companyId, FundModuleCode, action, PermissionMessage);
    return companyId;
  }

  private audit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    companyId: number,
    fund: { id: bigint; fundCode: string },
    action: string,
    description: string,
    details: Record<string, unknown>,
  ) {
    return writeModuleAuditEvent(this.core, AuditConfig, {
      user,
      companyId,
      recordId: fund.id,
      transNo: fund.fundCode,
      action,
      description,
      details: details as never,
      client: tx,
    });
  }

  private voucherAudit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    fund: FundRow,
    voucherId: bigint,
    transactionNo: string,
    action: string,
    description: string,
  ) {
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    return writeModuleAuditEvent(
      this.core,
      { module: isPettyCash ? 'Petty Cash Voucher' : 'Revolving Fund', entityType: isPettyCash ? 'PettyCashVoucher' : 'RevolvingFund' },
      { user, companyId: fund.companyId, recordId: voucherId, transNo: transactionNo, action, description, client: tx },
    );
  }
}
