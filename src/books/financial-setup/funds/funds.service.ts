import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import {
  ChartAccountStatus,
  ChartAccountType,
  FundAccountingMethod,
  FundClassification,
  FundReturnPurpose,
  FundStatus,
  PcfRfCountPurpose,
  PcfRfCountSheetStatus,
  Prisma,
  ProjectMaintenanceStatus,
  ResponsibilityCenterStatus,
} from '#gr8neo/prisma/books';
import { roundMoney } from '../../../common/utils/money.util';
import { partyDisplayName } from '../../cash-disbursements/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AuditLogDetails, getAuditTrail, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { getAccountRoleDefinition } from '../chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { findMappedAccount } from '../chart-of-accounts/utils/system-account-groups.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { resolveTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import {
  CreateFundsDto,
  FundCloseDto,
  FundResponsibilityCenterReassignDto,
  FundTurnoverDto,
  GetFundHistoryQueryDto,
  GetFundsListQueryDto,
  GetFundsOptionsQueryDto,
  UpdateFundsDto,
  UpdateFundsStatusDto,
} from './dto/funds.dto';
import { FundInclude, FundWithRelations, mapFund, mapFundReference } from './mappers/funds.mapper';
import { FundBalanceService, LiveReceiptStatuses } from './services/fund-balance.service';
import { FundLifecycleSyncService } from './services/fund-lifecycle-sync.service';
import { resolveFundCustodian } from './utils/funds-custodian.util';

export const FundsModuleCode = 'FUND';
/** Fund codes use one numbering-only sequence per classification (default prefixes PCF / RFF). */
export const FundsNumberingModuleCodes: Record<FundClassification, string> = {
  PETTY_CASH: 'PCF',
  REVOLVING_FUND: 'RFF',
};
const AuditConfig = { module: 'Funds', entityType: 'Fund' };
const PermissionMessage = 'You do not have permission to manage funds.';

type PrismaWrite = Prisma.TransactionClient;
/** Count sheet fields the turnover and closure gates read. */
const CountSheetGateSelect = {
  id: true,
  sheetNo: true,
  status: true,
  countPurpose: true,
  countedAt: true,
  countResult: true,
  overShortAmount: true,
  totalCashOnHand: true,
  incomingCustodianPartyId: true,
  fund: { select: { fundAccountId: true } },
} satisfies Prisma.PcfRfCountSheetSelect;
type CountSheetGate = Prisma.PcfRfCountSheetGetPayload<{ select: typeof CountSheetGateSelect }>;

/**
 * Custodian, responsibility center, currency, classification and fund account are fixed once a fund leaves PENDING:
 * they change only through custodian turnover or responsibility center reassignment, never a direct edit. The fund
 * account is fixed because returns and count settlements are read from its journal lines.
 */
const LockedAfterFundingFields = ['classification', 'custodianPartyId', 'responsibilityCenterId', 'currencyCode', 'branchUnitId', 'fundAccountId'] as const;

@Injectable()
export class FundsService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly fundBalance: FundBalanceService,
    private readonly fundLifecycle: FundLifecycleSyncService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser, query: GetFundsListQueryDto) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, query);
    const sortBy = query.sortBy ?? 'fundCode';
    const sortDirection = query.sortDirection ?? 'asc';

    const [funds, total, statistics] = await Promise.all([
      this.prisma.fund.findMany({
        where,
        include: FundInclude,
        orderBy: [{ [sortBy]: sortDirection }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.fund.count({ where }),
      this.getStatistics(companyId, query.branchUnitId),
    ]);

    return {
      // Balances come from the snapshot stored on each fund, so the list never recomputes them.
      funds: await this.mapWithAuditUsers(funds),
      statistics,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      permissions: getModulePermissions(user, companyId, FundsModuleCode),
    };
  }

  /**
   * Default Fund Account per classification (decision 2026-12-15): the Default Accounts roles Petty Cash Fund (CD:PETTY_CASH_FUND)
   * and Revolving Fund (CD:REVOLVING_FUND). Null when the role is unset or its account no longer fits (active posting asset).
   * The fund form only prefills a new fund with it; the user can pick another account.
   */
  async findDefaultAccounts(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const read = async (accountRole: 'PETTY_CASH_FUND' | 'REVOLVING_FUND') => {
      const account = await findMappedAccount(this.prisma, companyId, getAccountRoleDefinition('CD', accountRole));
      return account ? { accountId: account.id.toString(), accountCode: account.accountCode, accountTitle: account.accountTitle } : null;
    };
    const [pettyCash, revolvingFund] = await Promise.all([read('PETTY_CASH_FUND'), read('REVOLVING_FUND')]);
    return { [FundClassification.PETTY_CASH]: pettyCash, [FundClassification.REVOLVING_FUND]: revolvingFund };
  }

  /** Funds a transaction can reference. Any user of the company can read them; the consuming module checks its own permission. */
  async findOptions(user: AuthUser, query: GetFundsOptionsQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const funds = await this.prisma.fund.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: query.statuses?.length ? query.statuses : [FundStatus.ACTIVE] },
        ...(query.classification ? { classification: query.classification } : {}),
        ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      },
      include: FundInclude,
      orderBy: [{ fundName: 'asc' }, { id: 'asc' }],
    });
    return { funds: funds.map(mapFundReference) };
  }

  /** Fund balance as of `asOf` (default now). Like the options, any user of the company can read it for the forms that spend from the fund. */
  async getBalance(user: AuthUser, id: string, asOf?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const cutoff = asOf ? new Date(asOf) : new Date();
    if (Number.isNaN(cutoff.getTime())) throw new BadRequestException('asOf must be a valid date-time.');
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    const balance = await this.fundBalance.getBalance(companyId, fundId, { asOf: cutoff });
    return {
      fundId: fundId.toString(),
      asOf: cutoff.toISOString(),
      authorizedAmount: balance.authorizedAmount,
      pendingFundingAmount: balance.pendingFundingAmount,
      expectedCashAmount: balance.expectedCashAmount,
      reservedAmount: balance.reservedAmount,
      availableAmount: balance.availableAmount,
      excessCashAmount: balance.excessCashAmount,
      unencashedCheckAmount: balance.unencashedCheckAmount,
      outstandingPaidAmount: balance.outstandingPaidAmount,
      pendingReplenishmentAmount: balance.pendingReplenishmentAmount,
      pendingReturnAmount: balance.pendingReturnAmount,
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const fund = await this.findOrThrow(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    const [mapped] = await this.mapWithAuditUsers([fund]);
    return {
      fund: { ...mapped, closure: await this.getClosureLinks(companyId, fund) },
      permissions: getModulePermissions(user, companyId, FundsModuleCode),
    };
  }

  async create(user: AuthUser, dto: CreateFundsDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const fundName = this.normalizeName(dto.fundName);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const currencyCode = cleanCurrencyCode(dto.currencyCode) ?? (await this.companyCurrencyService.getBaseCurrencyCode(companyId));

    try {
      const fund = await this.prisma.$transaction(async (tx) => {
        const custodian = await resolveFundCustodian(tx, companyId, dto.custodianPartyId);
        const references = await this.resolveReferences(tx, companyId, {
          responsibilityCenterId: dto.responsibilityCenterId,
          projectId: dto.projectId,
          fundAccountId: dto.fundAccountId,
          cashOverAccountId: dto.cashOverAccountId !== undefined ? dto.cashOverAccountId : dto.cashOverShortAccountId,
          cashShortAccountId: dto.cashShortAccountId,
        });
        await this.ensureNameAvailable(tx, companyId, fundName);
        const fundCode = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: FundsNumberingModuleCodes[dto.classification],
            requestedTransactionNumber: null,
            isIssued: (value) => this.isFundCodeUsed(tx, companyId, value),
          },
          this.core.numberingReferences(),
        );

        const created = await tx.fund.create({
          data: {
            companyId,
            branchUnitId,
            fundCode,
            fundName,
            classification: dto.classification,
            accountingMethod: dto.accountingMethod ?? FundAccountingMethod.IMPREST,
            custodianPartyId: custodian.id,
            responsibilityCenterId: references.responsibilityCenterId!,
            projectId: references.projectId ?? null,
            currencyCode,
            fundAccountId: references.fundAccountId!,
            cashOverAccountId: references.cashOverAccountId ?? null,
            cashShortAccountId: references.cashShortAccountId ?? null,
            remarks: cleanOptional(dto.remarks) ?? null,
            status: FundStatus.PENDING,
            createdByUserId: user.id,
          },
          include: FundInclude,
        });
        await tx.fundCustodianAssignment.create({
          data: {
            companyId,
            fundId: created.id,
            custodianPartyId: custodian.id,
            custodianCodeSnapshot: custodian.code,
            custodianNameSnapshot: custodian.name,
            effectiveFrom: new Date(),
            createdByUserId: user.id,
          },
        });
        await this.writeAudit(user, companyId, created, 'CREATE', `Created fund ${fundCode}.`, { custodian: custodian.name }, tx);
        return created;
      });
      return { message: 'Fund created successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A fund with this code or name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateFundsDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');

    try {
      const fund = await this.prisma.$transaction(async (tx) => {
        const existing = await this.findOrThrow(tx, companyId, fundId);
        if (existing.status === FundStatus.CLOSED) throw new BadRequestException('A closed fund cannot be edited.');
        const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;
        const currencyCode = dto.currencyCode !== undefined ? (cleanCurrencyCode(dto.currencyCode) ?? existing.currencyCode) : existing.currencyCode;
        const next = {
          classification: dto.classification ?? existing.classification,
          custodianPartyId: dto.custodianPartyId !== undefined ? parsePositiveBigIntId(dto.custodianPartyId, 'Custodian Party ID') : existing.custodianPartyId,
          responsibilityCenterId:
            dto.responsibilityCenterId !== undefined
              ? parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID')
              : existing.responsibilityCenterId,
          currencyCode,
          branchUnitId,
          fundAccountId: dto.fundAccountId !== undefined ? parsePositiveBigIntId(dto.fundAccountId, 'Fund Account ID') : existing.fundAccountId,
        };
        if (existing.status !== FundStatus.PENDING) this.assertLockedFieldsUnchanged(existing, next);
        if (next.classification !== existing.classification) {
          throw new BadRequestException('The Fund Type cannot change after the fund is created because the fund code follows it.');
        }
        const accountingMethod = dto.accountingMethod ?? existing.accountingMethod;
        if (accountingMethod !== existing.accountingMethod) await this.assertAccountingMethodChangeable(tx, existing);

        const custodianChanged = next.custodianPartyId !== existing.custodianPartyId;
        const custodian = custodianChanged ? await resolveFundCustodian(tx, companyId, next.custodianPartyId) : null;
        const cashOverAccountId = dto.cashOverAccountId !== undefined ? dto.cashOverAccountId : dto.cashOverShortAccountId;
        const references = await this.resolveReferences(tx, companyId, {
          responsibilityCenterId: next.responsibilityCenterId !== existing.responsibilityCenterId ? next.responsibilityCenterId.toString() : undefined,
          projectId: dto.projectId,
          fundAccountId: dto.fundAccountId !== undefined && dto.fundAccountId !== existing.fundAccountId.toString() ? dto.fundAccountId : undefined,
          // Not locked after funding: only later overage recognitions use it.
          cashOverAccountId: cashOverAccountId !== existing.cashOverAccountId?.toString() ? cashOverAccountId : undefined,
          cashShortAccountId: dto.cashShortAccountId !== existing.cashShortAccountId?.toString() ? dto.cashShortAccountId : undefined,
        });
        const fundName = dto.fundName !== undefined ? this.normalizeName(dto.fundName) : existing.fundName;
        if (fundName.toLowerCase() !== existing.fundName.toLowerCase()) await this.ensureNameAvailable(tx, companyId, fundName, fundId);

        const updated = await tx.fund.update({
          where: { id: fundId },
          data: {
            fundName,
            accountingMethod,
            branchUnitId,
            currencyCode,
            ...(custodian ? { custodianPartyId: custodian.id } : {}),
            ...(references.responsibilityCenterId ? { responsibilityCenterId: references.responsibilityCenterId } : {}),
            ...(dto.projectId !== undefined ? { projectId: references.projectId ?? null } : {}),
            ...(references.fundAccountId ? { fundAccountId: references.fundAccountId } : {}),
            ...(references.cashOverAccountId !== undefined ? { cashOverAccountId: references.cashOverAccountId } : {}),
            ...(references.cashShortAccountId !== undefined ? { cashShortAccountId: references.cashShortAccountId } : {}),
            ...(dto.remarks !== undefined ? { remarks: cleanOptional(dto.remarks) ?? null } : {}),
            updatedByUserId: user.id,
          },
          include: FundInclude,
        });
        // A pending fund has no accountability yet: its open assignment simply follows the corrected custodian.
        if (custodian) {
          await tx.fundCustodianAssignment.updateMany({
            where: { fundId, effectiveTo: null },
            data: { custodianPartyId: custodian.id, custodianCodeSnapshot: custodian.code, custodianNameSnapshot: custodian.name },
          });
        }
        await this.writeAudit(user, companyId, updated, 'UPDATE', `Updated fund ${updated.fundCode}.`, this.describeChanges(existing, updated), tx);
        return updated;
      });
      return { message: 'Fund updated successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A fund with this code or name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateFundsStatusDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');

    const transition = this.resolveStatusTransition(dto.status);
    const fund = await this.prisma.$transaction(async (tx) => {
      await this.fundBalance.lockFund(tx, fundId);
      const existing = await this.findOrThrow(tx, companyId, fundId);
      const isOperating = existing.status === FundStatus.ACTIVE || existing.status === FundStatus.SUSPENDED;
      const allowed =
        (existing.status === FundStatus.ACTIVE && dto.status === FundStatus.SUSPENDED) ||
        (existing.status === FundStatus.SUSPENDED && dto.status === FundStatus.ACTIVE) ||
        (isOperating && dto.status === FundStatus.FOR_CLOSURE) ||
        (existing.status === FundStatus.FOR_CLOSURE && dto.status === FundStatus.ACTIVE);
      if (!allowed) throw new BadRequestException(`A ${this.statusLabel(existing.status)} fund cannot be set to ${this.statusLabel(dto.status)}.`);
      if (existing.status === FundStatus.FOR_CLOSURE && (await this.countLiveClosureReturns(tx, companyId, fundId)) > 0) {
        throw new BadRequestException(`Cancel the closure return of fund ${existing.fundCode} before cancelling its closure.`);
      }

      // The closure window: a closure count must be counted after the closure it closes was initiated.
      const closureInitiatedAt =
        dto.status === FundStatus.FOR_CLOSURE ? new Date() : existing.status === FundStatus.FOR_CLOSURE ? null : existing.closureInitiatedAt;
      const updated = await tx.fund.update({
        where: { id: fundId },
        data: { status: dto.status, closureInitiatedAt, updatedByUserId: user.id },
        include: FundInclude,
      });
      const action = existing.status === FundStatus.FOR_CLOSURE ? 'CANCEL_CLOSURE' : transition.action;
      const verb = existing.status === FundStatus.FOR_CLOSURE ? 'Cancelled the closure of' : transition.verb;
      await this.writeAudit(
        user,
        companyId,
        updated,
        action,
        `${verb} fund ${updated.fundCode}.`,
        cleanOptional(dto.remarks) ? { remarks: dto.remarks! } : {},
        tx,
      );
      return { updated, message: existing.status === FundStatus.FOR_CLOSURE ? 'Fund closure cancelled successfully.' : transition.message };
    });

    return { message: fund.message, fund: (await this.mapWithAuditUsers([fund.updated]))[0] };
  }

  /**
   * Custodian turnover (decision 2026-11-28, round 2). The approved TURNOVER count sheet is the approval; it must be the
   * fund's latest turnover count, settled, and nothing may be pending to the outgoing custodian.
   */
  async turnover(user: AuthUser, id: string, dto: FundTurnoverDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    const sheetId = parsePositiveBigIntId(dto.countSheetId, 'Count Sheet ID');

    const fund = await this.prisma.$transaction(async (tx) => {
      await this.fundBalance.lockFund(tx, fundId);
      const existing = await this.findOrThrow(tx, companyId, fundId);
      if (existing.status !== FundStatus.ACTIVE && existing.status !== FundStatus.SUSPENDED) {
        throw new BadRequestException(`A ${this.statusLabel(existing.status)} fund cannot change custodian.`);
      }
      const sheet = await tx.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, fundId, deletedAt: null }, select: CountSheetGateSelect });
      if (!sheet) throw new BadRequestException('Select an approved turnover count sheet of this fund.');
      if (sheet.countPurpose !== PcfRfCountPurpose.TURNOVER || !sheet.incomingCustodianPartyId) {
        throw new BadRequestException(`Count sheet ${sheet.sheetNo} is not a turnover count.`);
      }
      await this.assertGateSheet(tx, companyId, fundId, sheet, PcfRfCountPurpose.TURNOVER);
      if ((await tx.fundCustodianAssignment.count({ where: { turnoverCountSheetId: sheet.id } })) > 0) {
        throw new BadRequestException(`Count sheet ${sheet.sheetNo} already completed a turnover.`);
      }

      const balance = await this.fundBalance.getBalance(companyId, fundId, { client: tx });
      if (balance.pendingFundingAmount > 0 || balance.pendingReplenishmentAmount > 0 || balance.pendingReturnAmount > 0) {
        throw new BadRequestException(
          'Receive or cancel every pending funding, replenishment and return payment of the outgoing custodian before the turnover.',
        );
      }
      if (balance.reservedAmount > 0) throw new BadRequestException('Release or cancel the approved vouchers of the outgoing custodian before the turnover.');
      const where = { companyId, fundId, deletedAt: null };
      const unapprovedReplenishments =
        (await tx.pettyCashReplenishment.count({ where: { ...where, status: { in: ['DRAFT', 'FOR_APPROVAL'] } } })) +
        (await tx.revolvingFundReplenishment.count({ where: { ...where, status: { in: ['DRAFT', 'FOR_APPROVAL'] } } }));
      if (unapprovedReplenishments > 0)
        throw new BadRequestException('Submit and receive, or cancel, the open replenishment requests of the outgoing custodian first.');
      const releasedAfterCount =
        (await tx.pettyCashVoucher.count({ where: { ...where, releasedAt: { gt: sheet.countedAt! }, status: { in: ['APPROVED', 'CLOSED'] } } })) +
        (await tx.revolvingFund.count({ where: { ...where, releasedAt: { gt: sheet.countedAt! }, status: { in: ['APPROVED', 'CLOSED'] } } }));
      if (releasedAfterCount > 0)
        throw new BadRequestException(`Cash was released after count sheet ${sheet.sheetNo}. Count the fund again before the turnover.`);

      const incoming = await resolveFundCustodian(tx, companyId, sheet.incomingCustodianPartyId);
      if (incoming.id === existing.custodianPartyId) throw new BadRequestException('The incoming custodian must differ from the current custodian.');
      const now = new Date();
      await tx.fundCustodianAssignment.updateMany({ where: { fundId, effectiveTo: null }, data: { effectiveTo: now } });
      await tx.fundCustodianAssignment.create({
        data: {
          companyId,
          fundId,
          custodianPartyId: incoming.id,
          custodianCodeSnapshot: incoming.code,
          custodianNameSnapshot: incoming.name,
          effectiveFrom: now,
          turnoverCountSheetId: sheet.id,
          createdByUserId: user.id,
        },
      });
      const updated = await tx.fund.update({ where: { id: fundId }, data: { custodianPartyId: incoming.id, updatedByUserId: user.id }, include: FundInclude });
      await this.writeAudit(
        user,
        companyId,
        updated,
        'TURNOVER',
        `Turned over fund ${updated.fundCode} from ${partyDisplayName(existing.custodianParty)} to ${incoming.name} (count sheet ${sheet.sheetNo}).`,
        {
          custodian: `${existing.custodianParty.partyCodeNo} -> ${incoming.code}`,
          countSheet: sheet.sheetNo,
          ...(cleanOptional(dto.remarks) ? { remarks: dto.remarks! } : {}),
        },
        tx,
      );
      return updated;
    });
    return { message: 'Custodian turnover completed successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
  }

  /**
   * Closes a fund being closed (decision 2026-11-28, round 2): the final CLOSURE count is approved and settled, no voucher
   * is outstanding or pending, and the closure return brought the allocation and the expected cash to zero.
   */
  async close(user: AuthUser, id: string, dto: FundCloseDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');

    const fund = await this.prisma.$transaction(async (tx) => {
      await this.fundBalance.lockFund(tx, fundId);
      const existing = await this.findOrThrow(tx, companyId, fundId);
      if (existing.status !== FundStatus.FOR_CLOSURE) throw new BadRequestException(`Initiate the closure of fund ${existing.fundCode} first.`);
      const sheet = await tx.pcfRfCountSheet.findFirst({
        where: { companyId, fundId, deletedAt: null, countPurpose: PcfRfCountPurpose.CLOSURE, status: PcfRfCountSheetStatus.APPROVED },
        orderBy: [{ countedAt: 'desc' }, { id: 'desc' }],
        select: CountSheetGateSelect,
      });
      if (!sheet) throw new BadRequestException(`Approve the closure count of fund ${existing.fundCode} first.`);
      if (existing.closureInitiatedAt && sheet.countedAt && sheet.countedAt < existing.closureInitiatedAt) {
        throw new BadRequestException(`Count sheet ${sheet.sheetNo} was counted before this closure was initiated. Count the fund again.`);
      }
      await this.assertGateSheet(tx, companyId, fundId, sheet, PcfRfCountPurpose.CLOSURE);

      const balance = await this.fundBalance.getBalance(companyId, fundId, { client: tx });
      if (balance.outstandingPaidAmount > 0 || balance.pendingReplenishmentAmount > 0 || balance.reservedAmount > 0) {
        throw new BadRequestException('Replenish or cancel every outstanding voucher of the fund before closing it.');
      }
      if (balance.pendingFundingAmount > 0 || balance.pendingReturnAmount > 0)
        throw new BadRequestException('Post or cancel the pending payments and returns of the fund first.');
      // Closure rule (decision 2026-12-01): cash counted on the final count must come back through a posted CLOSURE
      // return. Without one, the fund closes only when the final count found no cash and posted, approved write-offs
      // (count sheet settlements, already part of the balance) cleared the remaining allocation.
      if (roundMoney(Number(sheet.totalCashOnHand)) > 0 && (await this.countLiveClosureReturns(tx, companyId, fundId, true)) === 0) {
        throw new BadRequestException(
          `Count sheet ${sheet.sheetNo} found ${Number(sheet.totalCashOnHand).toFixed(2)} cash: post its closure return receipt before closing the fund.`,
        );
      }
      if (roundMoney(balance.authorizedAmount + (balance.settlementAdjustmentAmount ?? 0)) !== 0 || roundMoney(balance.expectedCashAmount) !== 0) {
        throw new BadRequestException(`Post the closure return of the fund's remaining cash (${balance.expectedCashAmount.toFixed(2)}) before closing it.`);
      }

      const now = new Date();
      await tx.fundCustodianAssignment.updateMany({ where: { fundId, effectiveTo: null }, data: { effectiveTo: now } });
      const updated = await tx.fund.update({
        where: { id: fundId },
        data: {
          status: FundStatus.CLOSED,
          closedAt: now,
          closureCountSheetId: sheet.id,
          authorizedAmount: new Prisma.Decimal(0),
          updatedByUserId: user.id,
        },
        include: FundInclude,
      });
      await this.writeAudit(
        user,
        companyId,
        updated,
        'CLOSE',
        `Closed fund ${updated.fundCode} (closure count ${sheet.sheetNo}).`,
        { countSheet: sheet.sheetNo, ...(cleanOptional(dto.remarks) ? { remarks: dto.remarks! } : {}) },
        tx,
      );
      return updated;
    });
    return { message: 'Fund closed successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
  }

  /** Organizational reassignment: new documents default to the new center; existing documents keep their snapshot. */
  async reassignResponsibilityCenter(user: AuthUser, id: string, dto: FundResponsibilityCenterReassignDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    const reason = cleanOptional(dto.reason);
    if (!reason) throw new BadRequestException('Enter the reason for the reassignment.');

    const fund = await this.prisma.$transaction(async (tx) => {
      const existing = await this.findOrThrow(tx, companyId, fundId);
      if (existing.status === FundStatus.CLOSED) throw new BadRequestException('A closed fund cannot be reassigned.');
      const { responsibilityCenterId } = await this.resolveReferences(tx, companyId, { responsibilityCenterId: dto.responsibilityCenterId });
      if (responsibilityCenterId === existing.responsibilityCenterId) throw new BadRequestException('The fund already belongs to this Responsibility Center.');
      const updated = await tx.fund.update({ where: { id: fundId }, data: { responsibilityCenterId, updatedByUserId: user.id }, include: FundInclude });
      await this.writeAudit(
        user,
        companyId,
        updated,
        'REASSIGN_RESPONSIBILITY_CENTER',
        `Reassigned fund ${updated.fundCode} to Responsibility Center ${updated.responsibilityCenter.code}.`,
        { responsibilityCenter: `${existing.responsibilityCenter.code} -> ${updated.responsibilityCenter.code}`, reason },
        tx,
      );
      return updated;
    });
    return { message: 'Responsibility Center reassigned successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
  }

  /** Cash movements with a running expected-cash balance, custodian periods and counts of one fund. */
  async getHistory(user: AuthUser, id: string, query: GetFundHistoryQueryDto = {}) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const fund = await this.findOrThrow(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : new Date();
    if (from && from > to) throw new BadRequestException('History start must be before its end.');
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const [movements, assignments, countSheets, audit] = await Promise.all([
      this.fundBalance.getMovements(companyId, fund.id, { asOf: to }),
      this.prisma.fundCustodianAssignment.findMany({
        where: { companyId, fundId: fund.id },
        orderBy: [{ effectiveFrom: 'asc' }, { id: 'asc' }],
        include: { turnoverCountSheet: { select: { sheetNo: true } } },
      }),
      this.prisma.pcfRfCountSheet.findMany({
        where: { companyId, fundId: fund.id, deletedAt: null },
        orderBy: [{ countedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, sheetNo: true, countedAt: true, countPurpose: true, status: true, countResult: true, overShortAmount: true, totalCashOnHand: true },
      }),
      getAuditTrail(this.core, { companyId, entityType: AuditConfig.entityType, entityId: fund.id }),
    ]);
    let running = 0;
    const history = movements.map((movement) => {
      running = roundMoney(running + movement.cashIn - movement.cashOut);
      return { ...movement, runningBalance: running };
    });
    const matching = history.filter((movement) => !from || movement.at >= from);
    const start = (page - 1) * limit;
    const selected = matching.slice(start, start + limit);
    const first = selected[0];
    const openingBalance = first ? roundMoney(first.runningBalance - first.cashIn + first.cashOut) : (matching.at(-1)?.runningBalance ?? running);
    return {
      fundId: fund.id.toString(),
      openingBalance,
      pagination: { page, limit, total: matching.length, totalPages: Math.ceil(matching.length / limit) || 1 },
      events: audit.events.filter((event) => (!from || new Date(event.createdAt) >= from) && new Date(event.createdAt) <= to),
      movements: selected.map((movement) => {
        return {
          type: movement.type,
          at: movement.at.toISOString(),
          cashIn: movement.cashIn,
          cashOut: movement.cashOut,
          runningBalance: movement.runningBalance,
          module: movement.document?.module ?? null,
          documentId: movement.document?.id ?? null,
          documentNo: movement.document?.documentNo ?? null,
          documentStatus: movement.document?.status ?? null,
          description: movement.document?.description ?? null,
        };
      }),
      custodianAssignments: assignments.map((row) => ({
        id: row.id.toString(),
        custodianPartyId: row.custodianPartyId.toString(),
        custodianCode: row.custodianCodeSnapshot,
        custodianName: row.custodianNameSnapshot,
        effectiveFrom: row.effectiveFrom.toISOString(),
        effectiveTo: row.effectiveTo?.toISOString() ?? null,
        turnoverCountSheetId: row.turnoverCountSheetId?.toString() ?? null,
        turnoverCountSheetNo: row.turnoverCountSheet?.sheetNo ?? null,
      })),
      countSheets: countSheets.map((sheet) => ({
        id: sheet.id.toString(),
        sheetNo: sheet.sheetNo,
        countedAt: sheet.countedAt?.toISOString() ?? null,
        countPurpose: sheet.countPurpose,
        status: sheet.status,
        countResult: sheet.countResult ?? null,
        overShortAmount: Number(sheet.overShortAmount),
        totalCashOnHand: Number(sheet.totalCashOnHand),
      })),
    };
  }

  private resolveStatusTransition(status: FundStatus) {
    if (status === FundStatus.SUSPENDED) return { action: 'SUSPEND', verb: 'Suspended', message: 'Fund suspended successfully.' };
    if (status === FundStatus.FOR_CLOSURE)
      return { action: 'INITIATE_CLOSURE', verb: 'Initiated the closure of', message: 'Fund closure initiated successfully.' };
    return { action: 'REACTIVATE', verb: 'Reactivated', message: 'Fund reactivated successfully.' };
  }

  /**
   * The gate sheet must be approved, counted, the fund's latest approved count of any purpose (a newer count supersedes
   * it and already carries any older variance), and its variance settled.
   */
  private async assertGateSheet(tx: PrismaWrite, companyId: number, fundId: bigint, sheet: CountSheetGate, purpose: PcfRfCountPurpose) {
    if (sheet.status !== PcfRfCountSheetStatus.APPROVED) throw new BadRequestException(`Count sheet ${sheet.sheetNo} must be approved first.`);
    if (!sheet.countedAt || sheet.countedAt > new Date()) throw new BadRequestException(`Count sheet ${sheet.sheetNo} has no valid count time.`);
    const latest = await tx.pcfRfCountSheet.findFirst({
      where: { companyId, fundId, deletedAt: null, status: PcfRfCountSheetStatus.APPROVED },
      orderBy: [{ countedAt: 'desc' }, { id: 'desc' }],
      select: { id: true, sheetNo: true },
    });
    if (sheet.countPurpose !== purpose) throw new BadRequestException(`Count sheet ${sheet.sheetNo} is not a ${purpose.toLowerCase()} count.`);
    if (latest?.id !== sheet.id) {
      throw new BadRequestException(
        `Count sheet ${sheet.sheetNo} is superseded by count sheet ${latest?.sheetNo ?? ''}. Use the fund's latest approved count.`,
      );
    }
    const settlement = await this.fundLifecycle.getCountSheetSettlement(tx, companyId, sheet);
    if (settlement.status === 'UNSETTLED' || settlement.status === 'PARTIAL') {
      throw new BadRequestException(
        `Settle the ${sheet.countResult === 'SHORTAGE' ? 'shortage' : 'overage'} of count sheet ${sheet.sheetNo} (${settlement.settledAmount.toFixed(2)} of ${settlement.varianceAmount.toFixed(2)} settled) first.`,
      );
    }
  }

  /** Documents that closed the fund: the final count sheet, the posted closure returns and the posted write-offs. */
  private async getClosureLinks(companyId: number, fund: FundWithRelations) {
    if (!fund.closureCountSheetId) return null;
    const client = this.prisma;
    const sheet = await client.pcfRfCountSheet.findFirst({ where: { id: fund.closureCountSheetId, companyId }, select: { id: true, sheetNo: true } });
    const returnWhere = { companyId, fundId: fund.id, deletedAt: null, fundReturnPurpose: FundReturnPurpose.CLOSURE, status: 'POSTED' as never };
    const select = { id: true, transactionNo: true } as const;
    const [officialReceipts, collectionReceipts, acknowledgementReceipts] = await Promise.all([
      client.officialReceipt.findMany({ where: returnWhere, select }),
      client.collectionReceipt.findMany({ where: returnWhere, select }),
      client.acknowledgementReceipt.findMany({ where: returnWhere, select }),
    ]);
    const returnReceipts = [
      ...officialReceipts.map((row) => ({ type: 'OR', id: row.id.toString(), documentNo: row.transactionNo })),
      ...collectionReceipts.map((row) => ({ type: 'CR', id: row.id.toString(), documentNo: row.transactionNo })),
      ...acknowledgementReceipts.map((row) => ({ type: 'AR', id: row.id.toString(), documentNo: row.transactionNo })),
    ];
    const sheets = await client.pcfRfCountSheet.findMany({
      where: { companyId, fundId: fund.id, deletedAt: null, status: PcfRfCountSheetStatus.APPROVED, countResult: { in: ['SHORTAGE', 'OVERAGE'] } },
      select: { id: true, sheetNo: true, countResult: true, overShortAmount: true, fund: { select: { fundAccountId: true } } },
    });
    const writeOffs: Array<{ type: string; id: string; documentNo: string; countSheetNo: string; amount: number }> = [];
    for (const settled of sheets) {
      const settlement = await this.fundLifecycle.getCountSheetSettlement(client, companyId, settled);
      for (const doc of settlement.documents.filter((item) => item.status === 'POSTED')) {
        writeOffs.push({ type: doc.type, id: doc.id, documentNo: doc.documentNo, countSheetNo: settled.sheetNo, amount: doc.amount });
      }
    }
    return { countSheet: sheet ? { id: sheet.id.toString(), sheetNo: sheet.sheetNo } : null, returnReceipts, writeOffs };
  }

  /** Live (or, with `postedOnly`, posted) closure-return receipts of a fund. */
  private async countLiveClosureReturns(tx: PrismaWrite, companyId: number, fundId: bigint, postedOnly = false) {
    const where = { companyId, fundId, deletedAt: null, fundReturnPurpose: FundReturnPurpose.CLOSURE };
    const statuses = (live: readonly string[]) => ({ in: (postedOnly ? ['POSTED'] : [...live]) as never });
    return (
      (await tx.officialReceipt.count({ where: { ...where, status: statuses(LiveReceiptStatuses.OR) } })) +
      (await tx.collectionReceipt.count({ where: { ...where, status: statuses(LiveReceiptStatuses.CR) } })) +
      (await tx.acknowledgementReceipt.count({ where: { ...where, status: statuses(LiveReceiptStatuses.AR) } }))
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const fund = await this.findOrThrow(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    return getAuditTrail(this.core, { companyId, entityType: AuditConfig.entityType, entityId: fund.id, ...(includeAll ? {} : { take: 6 }) });
  }

  private assertLockedFieldsUnchanged(existing: FundWithRelations, next: Record<(typeof LockedAfterFundingFields)[number], string | bigint | number | null>) {
    const labels: Record<(typeof LockedAfterFundingFields)[number], string> = {
      classification: 'Fund Type',
      custodianPartyId: 'Custodian',
      responsibilityCenterId: 'Responsibility Center',
      currencyCode: 'Currency',
      branchUnitId: 'Branch',
      fundAccountId: 'Fund Account',
    };
    for (const field of LockedAfterFundingFields) {
      if (String(existing[field] ?? '') !== String(next[field] ?? '')) {
        throw new BadRequestException(`The ${labels[field]} of a ${this.statusLabel(existing.status)} fund cannot be changed directly.`);
      }
    }
  }

  /**
   * The accounting method decides how releases and replenishments post, so it is fixed once money is involved:
   * only a pending fund with no live opening or establishment payment may switch (decision 2026-12-01).
   */
  private async assertAccountingMethodChangeable(tx: Prisma.TransactionClient, fund: FundWithRelations) {
    if (fund.status !== FundStatus.PENDING) {
      throw new BadRequestException(`The Accounting Method of a ${this.statusLabel(fund.status)} fund cannot be changed.`);
    }
    // Lock first so an opening or establishment payment cannot start between this check and the update.
    await this.fundBalance.lockFund(tx, fund.id);
    if (await this.fundLifecycle.hasLiveFundSetup(tx, fund.companyId, fund.id)) {
      throw new BadRequestException(`Fund ${fund.fundCode} already has an opening or establishment payment: cancel it before changing the Accounting Method.`);
    }
  }

  private describeChanges(before: FundWithRelations, after: FundWithRelations): AuditLogDetails {
    const changes: AuditLogDetails = {};
    if (before.fundName !== after.fundName) changes.fundName = `${before.fundName} -> ${after.fundName}`;
    if (before.accountingMethod !== after.accountingMethod) changes.accountingMethod = `${before.accountingMethod} -> ${after.accountingMethod}`;
    if (before.custodianPartyId !== after.custodianPartyId) changes.custodian = `${before.custodianParty.partyCodeNo} -> ${after.custodianParty.partyCodeNo}`;
    if (before.responsibilityCenterId !== after.responsibilityCenterId) {
      changes.responsibilityCenter = `${before.responsibilityCenter.code} -> ${after.responsibilityCenter.code}`;
    }
    if (before.fundAccountId !== after.fundAccountId) changes.fundAccount = `${before.fundAccount.accountCode} -> ${after.fundAccount.accountCode}`;
    if (before.cashOverAccountId !== after.cashOverAccountId) {
      changes.cashOverAccount = `${before.cashOverAccount?.accountCode ?? '-'} -> ${after.cashOverAccount?.accountCode ?? '-'}`;
    }
    if (before.cashShortAccountId !== after.cashShortAccountId) {
      changes.cashShortAccount = `${before.cashShortAccount?.accountCode ?? '-'} -> ${after.cashShortAccount?.accountCode ?? '-'}`;
    }
    if (before.currencyCode !== after.currencyCode) changes.currency = `${before.currencyCode} -> ${after.currencyCode}`;
    return changes;
  }

  /**
   * Responsibility center and fund account must be active records of this company; the project is optional.
   * Only ids that are being set are checked, so an existing assignment that later became inactive stays valid.
   */
  private async resolveReferences(
    tx: PrismaWrite,
    companyId: number,
    input: {
      responsibilityCenterId?: string;
      projectId?: string;
      fundAccountId?: string;
      cashOverAccountId?: string | null;
      cashShortAccountId?: string | null;
    },
  ) {
    let responsibilityCenterId: bigint | undefined;
    let projectId: bigint | null | undefined;
    let fundAccountId: bigint | undefined;

    if (input.responsibilityCenterId !== undefined) {
      responsibilityCenterId = parsePositiveBigIntId(input.responsibilityCenterId, 'Responsibility Center ID');
      const center = await tx.responsibilityCenter.findFirst({ where: { id: responsibilityCenterId, companyId, deletedAt: null }, select: { status: true } });
      if (!center) throw new BadRequestException('Select a Responsibility Center from this company.');
      if (center.status !== ResponsibilityCenterStatus.ACTIVE) throw new BadRequestException('The Responsibility Center is inactive.');
    }

    if (input.projectId !== undefined) {
      const cleaned = cleanOptional(input.projectId);
      projectId = cleaned ? parsePositiveBigIntId(cleaned, 'Project ID') : null;
      if (projectId) {
        const project = await tx.projectMaintenance.findFirst({ where: { id: projectId, companyId, deletedAt: null }, select: { status: true } });
        if (!project) throw new BadRequestException('Select a Project from this company.');
        if (project.status !== ProjectMaintenanceStatus.ACTIVE) throw new BadRequestException('The Project is inactive.');
      }
    }

    if (input.fundAccountId !== undefined) {
      fundAccountId = parsePositiveBigIntId(input.fundAccountId, 'Fund Account ID');
      const account = await tx.chartAccount.findFirst({
        where: { id: fundAccountId, companyId, deletedAt: null },
        select: { status: true, isPostingAccount: true, accountType: true },
      });
      if (!account) throw new BadRequestException('Select a Fund Account from this company.');
      if (account.status !== ChartAccountStatus.ACTIVE) throw new BadRequestException('The Fund Account is inactive.');
      if (!account.isPostingAccount) throw new BadRequestException('The Fund Account must be a posting account.');
      // The fund holds cash, so its account must be an asset (an expense or liability account would misstate the fund's GL).
      if (account.accountType !== ChartAccountType.ASSET) throw new BadRequestException('The Fund Account must be an asset account.');
    }

    const varianceAccounts: { cashOverAccountId?: bigint | null; cashShortAccountId?: bigint | null } = {};
    for (const [key, label, accountType] of [
      ['cashOverAccountId', 'Cash Over', ChartAccountType.REVENUE],
      ['cashShortAccountId', 'Cash Short', ChartAccountType.EXPENSE],
    ] as const) {
      if (input[key] === undefined) continue;
      const cleaned = cleanOptional(input[key] ?? undefined);
      const accountId = cleaned ? parsePositiveBigIntId(cleaned, `${label} Account ID`) : null;
      varianceAccounts[key] = accountId;
      if (accountId) {
        const account = await tx.chartAccount.findFirst({
          where: { id: accountId, companyId, deletedAt: null },
          select: { status: true, isPostingAccount: true, accountType: true },
        });
        if (!account) throw new BadRequestException(`Select a ${label} account from this company.`);
        if (account.status !== ChartAccountStatus.ACTIVE) throw new BadRequestException(`The ${label} account is inactive.`);
        if (!account.isPostingAccount) throw new BadRequestException(`The ${label} account must be a posting account.`);
        if (account.accountType !== accountType) {
          throw new BadRequestException(`The ${label} account must be ${accountType === ChartAccountType.REVENUE ? 'a revenue' : 'an expense'} account.`);
        }
      }
    }

    return { responsibilityCenterId, projectId, fundAccountId, ...varianceAccounts };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, FundsModuleCode, action, PermissionMessage);
    return companyId;
  }

  private buildListWhere(companyId: number, query: GetFundsListQueryDto): Prisma.FundWhereInput {
    const search = query.search?.trim();
    return {
      companyId,
      deletedAt: null,
      ...(query.classification ? { classification: query.classification } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(query.custodianPartyId ? { custodianPartyId: parsePositiveBigIntId(query.custodianPartyId, 'Custodian Party ID') } : {}),
      ...(query.responsibilityCenterId ? { responsibilityCenterId: parsePositiveBigIntId(query.responsibilityCenterId, 'Responsibility Center ID') } : {}),
      ...(search
        ? {
            OR: [
              { fundCode: { contains: search, mode: 'insensitive' } },
              { fundName: { contains: search, mode: 'insensitive' } },
              { custodianParty: { partyName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { firstName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { lastName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { partyCodeNo: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private async getStatistics(companyId: number, branchUnitId?: number) {
    const groups = await this.prisma.fund.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null, ...(branchUnitId ? { branchUnitId } : {}) },
      _count: { _all: true },
    });
    const statistics = { totalFunds: 0, activeFunds: 0, pendingFundingFunds: 0, suspendedFunds: 0, forClosureFunds: 0, closedFunds: 0 };
    for (const group of groups) {
      statistics.totalFunds += group._count._all;
      if (group.status === FundStatus.ACTIVE) statistics.activeFunds += group._count._all;
      if (group.status === FundStatus.PENDING) statistics.pendingFundingFunds += group._count._all;
      if (group.status === FundStatus.SUSPENDED) statistics.suspendedFunds += group._count._all;
      if (group.status === FundStatus.FOR_CLOSURE) statistics.forClosureFunds += group._count._all;
      if (group.status === FundStatus.CLOSED) statistics.closedFunds += group._count._all;
    }
    return statistics;
  }

  private async mapWithAuditUsers(funds: FundWithRelations[]) {
    const userNames = await this.core.auditUserNames(funds.flatMap((fund) => [fund.createdByUserId, fund.updatedByUserId]));
    return funds.map((fund) => mapFund(fund, userNames));
  }

  private normalizeName(value: string) {
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Fund Name is required.');
    return name;
  }

  private async findOrThrow(client: Pick<PrismaWrite, 'fund'>, companyId: number, id: bigint) {
    const fund = await client.fund.findFirst({ where: { id, companyId, deletedAt: null }, include: FundInclude });
    if (!fund) throw new NotFoundException('Fund not found.');
    return fund;
  }

  private async ensureNameAvailable(client: Pick<PrismaWrite, 'fund'>, companyId: number, fundName: string, excludedId?: bigint) {
    const duplicate = await client.fund.findFirst({
      where: { companyId, fundName: { equals: fundName, mode: 'insensitive' }, ...(excludedId ? { id: { not: excludedId } } : {}) },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException(`Fund name ${fundName} already exists.`);
  }

  private async isFundCodeUsed(client: Pick<PrismaWrite, 'fund'>, companyId: number, fundCode: string) {
    return (await client.fund.count({ where: { companyId, fundCode } })) > 0;
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number): Promise<number> {
    const unit = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!unit) throw new BadRequestException('Select an active branch.');
    return unit.id;
  }

  private statusLabel(status: FundStatus) {
    return status.toLowerCase().replace('_', ' ');
  }

  private writeAudit(
    user: AuthUser,
    companyId: number,
    fund: { id: bigint; fundCode: string },
    action: string,
    description: string,
    details: AuditLogDetails,
    client: PrismaWrite,
  ) {
    return writeModuleAuditEvent(this.core, AuditConfig, { user, companyId, recordId: fund.id, transNo: fund.fundCode, action, description, details, client });
  }
}
