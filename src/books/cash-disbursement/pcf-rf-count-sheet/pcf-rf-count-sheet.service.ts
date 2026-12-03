import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { FundClassification, FundStatus, PcfRfCountResult, PcfRfCountSheetStatus, Prisma } from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AuditLogDetails, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { parseManilaDateTime } from '../../../common/utils/date.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import {
  CreatePcfRfCountSheetDto,
  GetPcfRfCountSheetSourcesQueryDto,
  PcfRfCountPurpose,
  PcfRfCountPurposes,
  PcfRfCountSheetFundType,
  PcfRfCountSheetFundTypes,
  PcfRfCountSheetSaveStatus,
} from './dto/create-pcf-rf-count-sheet.dto';
import { GetPcfRfCountSheetListQueryDto } from './dto/get-pcf-rf-count-sheet-list-query.dto';
import { PcfRfCountSheetDenominationItemDto } from './dto/pcf-rf-count-sheet-detail.dto';
import {
  GetPcfRfCountSheetDuplicatesQueryDto,
  RetainPcfRfCountSheetExcessDto,
  UpdatePcfRfCountSheetDto,
  UpdatePcfRfCountSheetStatusDto,
} from './dto/update-pcf-rf-count-sheet.dto';
import { PcfRfCountSheetMapper } from './mappers/pcf-rf-count-sheet.mapper';
import { PcfRfCountSheetInclude, PcfRfCountSheetWithRelations } from './prisma/pcf-rf-count-sheet.include';
import { checkKey, PcfRfCountSheetSourcesService } from './services/pcf-rf-count-sheet-sources.service';
import { CustodianPartySelect, partyDisplayName } from './utils/pcf-rf-custodian.util';
import { resolveFundCustodian } from '../../maintenance/fund-maintenance/utils/fund-maintenance-custodian.util';
import { FundLifecycleSyncService, type CountSheetSettlement } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';

export const PcfRfCountSheetModuleCode = 'PRCS';
/** Fund Maintenance module: its updaters authorize fund adjustments such as keeping excess in the fund. */
const FundMaintenanceModuleCode = 'FUND';
/** Petty Cash and Revolving Fund sheets keep independent number sequences (numbering-only modules PCCS and RFCS). */
export const PcfRfCountSheetNumberingModuleCodes: Record<PcfRfCountSheetFundType, string> = {
  PETTY_CASH: 'PCCS',
  REVOLVING_FUND: 'RFCS',
};
const AuditConfig = { module: 'PCF/RF Count Sheet', entityType: 'PcfRfCountSheet' };
const StatusAuditActions: Partial<Record<PcfRfCountSheetStatus, string>> = {
  [PcfRfCountSheetStatus.DRAFT]: 'RECALL',
  [PcfRfCountSheetStatus.CANCELLED]: 'CANCEL',
};
const StatusAuditVerbs: Partial<Record<PcfRfCountSheetStatus, string>> = {
  [PcfRfCountSheetStatus.DRAFT]: 'returned to Draft',
  [PcfRfCountSheetStatus.CANCELLED]: 'cancelled',
};
const ViewDenied = 'You do not have permission to view PCF/RF Count Sheet records.';
const UpdateDenied = 'You do not have permission to update PCF/RF Count Sheet records.';
/** Draft and Disapproved sheets can be edited; every editable save re-pulls unreleased checks and outstanding vouchers. */
const EditableStatuses: readonly PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.DRAFT, PcfRfCountSheetStatus.DISAPPROVED];
/** A sheet in one of these statuses counts as a submitted count for its fund type, custodian and date. */
const SubmittedStatuses: PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.FOR_APPROVAL, PcfRfCountSheetStatus.APPROVED];
const SortableColumns = new Set([
  'sheetNo',
  'countDate',
  'fundType',
  'custodianNameSnapshot',
  'responsibilityCenterSnapshot',
  'status',
  'totalCashOnHand',
  'overShortAmount',
  'createdAt',
  'updatedAt',
]);

type PrismaWrite = Prisma.TransactionClient;
type NumberingScope = { branchUnitId: number; companyId: number; moduleCode: string };

/** Cash on hand from counted denominations. Quantities are whole numbers; amounts are computed here, never trusted from the client. */
export function buildDenominationRows(items: PcfRfCountSheetDenominationItemDto[]) {
  let total = 0;
  const rows = items.map((item, index) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 0) throw new BadRequestException('Denomination quantity must be a whole number of zero or more.');
    const amount = roundMoney(Number(item.denomination) * item.quantity);
    total = roundMoney(total + amount);
    return {
      denomination: new Prisma.Decimal(item.denomination),
      kind: item.kind ?? null,
      quantity: item.quantity,
      amount: new Prisma.Decimal(amount),
      sortOrder: index,
    };
  });
  return { rows, total };
}

/**
 * Imprest reconciliation (decision 2026-11-28): the fund is accounted for by the cash counted, the released vouchers not
 * yet replenished and the released replenishment checks found on hand. Unreleased checks are not fund money yet and are
 * never added, so a voucher and the check that replenishes it are never counted twice. Prior posted settlements adjust
 * the comparison baseline without changing the authorized allocation or recognizing an old discrepancy again.
 */
export function computeCountSheetTotals(input: {
  cash: number;
  outstandingVouchers: number;
  checksOnHand: number;
  authorizedFund: number;
  settlementAdjustmentAmount?: number;
}) {
  const totalFundAccountedFor = roundMoney(input.cash + input.outstandingVouchers + input.checksOnHand);
  const overShortAmount = roundMoney(totalFundAccountedFor - input.authorizedFund - (input.settlementAdjustmentAmount ?? 0));
  const countResult: PcfRfCountResult =
    overShortAmount === 0 ? PcfRfCountResult.BALANCED : overShortAmount < 0 ? PcfRfCountResult.SHORTAGE : PcfRfCountResult.OVERAGE;
  return { totalFundAccountedFor, overShortAmount, countResult };
}

const CountMinuteMs = 60_000;

/**
 * The count cutoff: Date and Time of Count in Manila time, inclusive of the whole minute (decision 2026-12-02):
 * documents carry seconds, so a count at 07:46 includes what was posted at 07:46:12.
 */
export function toCountedAt(countDate: string, countTime: string) {
  const minuteStart = parseManilaDateTime(`${countDate.slice(0, 10)}T${normalizeCountTime(countTime)}`, 'countTime');
  return new Date(minuteStart.getTime() + CountMinuteMs - 1);
}

/**
 * Status actions outside approval (approve/disapprove are done in Approval Management):
 * recall to Draft, cancel, and uncancel (back to Draft for re-approval). Returns the permission the action needs.
 * An approved sheet is final: it can only be cancelled.
 */
export function resolveStatusAction(current: PcfRfCountSheetStatus, target: PcfRfCountSheetStatus): PermissionAction {
  const invalid = () => new BadRequestException(`Cannot change status from ${current} to ${target}.`);
  switch (target) {
    case PcfRfCountSheetStatus.DRAFT:
      if (current === PcfRfCountSheetStatus.FOR_APPROVAL || current === PcfRfCountSheetStatus.DISAPPROVED) return PermissionAction.UPDATE;
      if (current === PcfRfCountSheetStatus.CANCELLED) return PermissionAction.UNCANCEL;
      throw invalid();
    case PcfRfCountSheetStatus.CANCELLED:
      if (current === PcfRfCountSheetStatus.DRAFT) throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
      if (current === PcfRfCountSheetStatus.FOR_APPROVAL || current === PcfRfCountSheetStatus.APPROVED || current === PcfRfCountSheetStatus.DISAPPROVED) {
        return PermissionAction.CANCEL;
      }
      throw invalid();
    default:
      throw invalid();
  }
}

/** A count records cash already counted: its count time cannot be in the future. */
export function assertCountedAtNotFuture(countedAt: Date) {
  // countedAt is the end of the count minute; the current minute itself is not in the future.
  if (countedAt.getTime() - (CountMinuteMs - 1) > Date.now()) throw new BadRequestException('The count date and time cannot be in the future.');
  return countedAt;
}

/** Old rows may hold the count time as "2:00 PM"; the API always returns 24-hour HH:mm when it can be read. */
export function normalizeCountTime(value: string) {
  const text = value.trim().toUpperCase();
  const twelveHour = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/.exec(text);
  if (twelveHour) {
    const hour = Number(twelveHour[1]);
    if (hour >= 1 && hour <= 12) {
      const hour24 = (hour % 12) + (twelveHour[3] === 'PM' ? 12 : 0);
      return `${String(hour24).padStart(2, '0')}:${twelveHour[2]}`;
    }
  }
  const twentyFourHour = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  if (twentyFourHour && Number(twentyFourHour[1]) <= 23) return `${twentyFourHour[1].padStart(2, '0')}:${twentyFourHour[2]}`;
  return value;
}

@Injectable()
export class PcfRfCountSheetService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly sources: PcfRfCountSheetSourcesService,
    @Optional() private readonly fundLifecycle?: FundLifecycleSyncService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async suggestSheetNumber(user: AuthUser, fundType: string, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const resolvedBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId);
    const scope = this.numberingScope(this.parseFundType(fundType), resolvedBranchUnitId, companyId);
    const suggestion = await suggestTransactionNumberForCompanyBranch(this.prisma, scope, this.core.numberingReferences());
    const temporarySheetNo = await suggestTemporaryTransactionNumberForCompanyBranch(this.prisma, scope, this.core.numberingReferences());
    return { branchUnitId: resolvedBranchUnitId, inputMode: suggestion.inputMode, sheetNo: temporarySheetNo, temporarySheetNo };
  }

  /** The default custodian is the employee party linked to the logged-in user. */
  async getCustodianDefault(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const party = await this.findUserParty(this.prisma, companyId, user.id);
    return party
      ? { partyId: party.id.toString(), partyCode: party.partyCodeNo, partyName: partyDisplayName(party) }
      : { partyId: null, partyCode: null, partyName: null };
  }

  /** Authorized amount, outstanding vouchers and checks of one fund at the count cutoff. Editable sheets show this live. */
  async findSources(user: AuthUser, query: GetPcfRfCountSheetSourcesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const fund = await this.resolveSheetFund(this.prisma, companyId, null, query.fundId);
    const countedAt = toCountedAt(query.countDate, query.countTime);
    const sources = await this.sources.pullForFund(companyId, fund, countedAt);
    return { ...sources, currencyCode: fund.currencyCode, countedAt: countedAt.toISOString() };
  }

  /** Submitted (For Approval or Saved) sheets of the same fund type, custodian and count date. Used for a warning only; saving is never blocked. */
  async findDuplicates(user: AuthUser, query: GetPcfRfCountSheetDuplicatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const excludeId = cleanOptional(query.excludeId);
    const records = await this.prisma.pcfRfCountSheet.findMany({
      where: {
        companyId,
        deletedAt: null,
        fundType: this.parseFundType(query.fundType),
        fundId: parsePositiveBigIntId(query.fundId, 'Fund ID'),
        countDate: new Date(query.countDate),
        status: { in: SubmittedStatuses },
        ...(excludeId ? { id: { not: parsePositiveBigIntId(excludeId) } } : {}),
      },
      select: { id: true, sheetNo: true, countTime: true, status: true },
      orderBy: [{ countTime: 'asc' }, { id: 'asc' }],
    });
    return {
      records: records.map((record) => ({
        id: record.id.toString(),
        sheetNo: record.sheetNo,
        countTime: normalizeCountTime(record.countTime),
        status: record.status,
      })),
    };
  }

  async findAll(user: AuthUser, query: GetPcfRfCountSheetListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const search = cleanOptional(query.search);
    const status = this.parseStatusFilter(query.status);
    const where: Prisma.PcfRfCountSheetWhereInput = {
      companyId,
      deletedAt: null,
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(status ? { status } : {}),
      ...(query.countPurpose ? { countPurpose: this.parseCountPurpose(query.countPurpose) } : {}),
      ...(query.startDate || query.endDate
        ? { countDate: { ...(query.startDate ? { gte: new Date(query.startDate) } : {}), ...(query.endDate ? { lte: new Date(query.endDate) } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { sheetNo: { contains: search, mode: 'insensitive' } },
              { custodianNameSnapshot: { contains: search, mode: 'insensitive' } },
              { custodianCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { responsibilityCenterSnapshot: { contains: search, mode: 'insensitive' } },
              { responsibilityCenterCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { remarks: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const sortBy = query.sortBy && SortableColumns.has(query.sortBy) ? query.sortBy : 'countDate';
    const orderBy = { [sortBy]: query.sortOrder === 'asc' ? 'asc' : 'desc' } as Prisma.PcfRfCountSheetOrderByWithRelationInput;

    const [records, total] = await Promise.all([
      this.prisma.pcfRfCountSheet.findMany({
        where,
        include: PcfRfCountSheetInclude,
        orderBy: [orderBy, { id: 'desc' }],
        ...(query.settlementStatus ? {} : { skip: (page - 1) * limit, take: limit }),
      }),
      this.prisma.pcfRfCountSheet.count({ where }),
    ]);
    const [actorNames, settlements] = await Promise.all([this.actorNames(records), this.settlementsFor(companyId, records)]);
    const responses = records.map((record) => this.toResponse(record, actorNames, settlements.get(record.id.toString())));
    const matching = query.settlementStatus ? responses.filter((record) => record.settlementStatus === query.settlementStatus) : responses;
    const filteredTotal = query.settlementStatus ? matching.length : total;
    return {
      records: query.settlementStatus ? matching.slice((page - 1) * limit, page * limit) : matching,
      pagination: { page, limit, total: filteredTotal, totalPages: Math.ceil(filteredTotal / limit) || 1 },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const record = await this.prisma.pcfRfCountSheet.findFirst({
      where: { id: parsePositiveBigIntId(id), companyId, deletedAt: null },
      include: PcfRfCountSheetInclude,
    });
    if (!record) throw new NotFoundException('PCF/RF Count Sheet not found.');
    const settlements = await this.settlementsFor(companyId, [record]);
    return this.toResponse(record, await this.actorNames([record]), settlements.get(record.id.toString()));
  }

  async create(user: AuthUser, dto: CreatePcfRfCountSheetDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.CREATE, 'You do not have permission to create PCF/RF Count Sheet records.');
    const fundType = this.parseFundType(dto.fundType);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const cash = buildDenominationRows(dto.denominations ?? []);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const fund = await this.resolveSheetFund(tx, companyId, fundType, dto.fundId);
      const purpose = await this.resolveCountPurpose(tx, companyId, fund, dto.countPurpose, dto.incomingCustodianPartyId);
      const pulled = await this.pullSources(tx, companyId, fund, assertCountedAtNotFuture(toCountedAt(dto.countDate, dto.countTime)), dto.onHandCheckKeys);
      // The approval rule is matched against the authorized fund, the amount the approval inbox reads.
      const status = await this.resolveSaveStatus(companyId, dto.status, pulled.authorizedFund);
      this.assertSubmittable(status, pulled.authorizedFund);
      this.assertChecksOnHandConfirmed(status, pulled.onHandTotal, dto.onHandChecksConfirmed);
      const totals = computeCountSheetTotals({
        cash: cash.total,
        outstandingVouchers: pulled.voucherTotal,
        checksOnHand: pulled.onHandTotal,
        authorizedFund: pulled.authorizedFund,
        settlementAdjustmentAmount: pulled.settlementAdjustmentAmount,
      });
      const scope = this.numberingScope(fundType, branchUnitId, companyId);
      const temporarySheetNo =
        status === PcfRfCountSheetStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { ...scope, isUsed: (value) => this.isSheetNoUsed(tx, companyId, value) },
              this.core.numberingReferences(),
            )
          : null;
      const sheetNo = temporarySheetNo ?? (await this.resolveFinalSheetNo(tx, scope, dto.sheetNo));

      const created = await tx.pcfRfCountSheet.create({
        data: {
          companyId,
          branchUnitId,
          sheetNo,
          temporarySheetNo,
          countDate: new Date(dto.countDate),
          countTime: dto.countTime,
          fundType,
          ...this.fundSnapshot(fund),
          remarks: dto.remarks ?? '',
          ...purpose,
          attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
          ...this.totalsData(cash.total, pulled, totals),
          status,
          ...(status === PcfRfCountSheetStatus.APPROVED ? { approvedByUserId: user.id, approvedAt: now } : {}),
          createdByUserId: user.id,
          denominations: { create: cash.rows },
          checks: { create: pulled.checkRows },
          vouchers: { create: pulled.voucherRows },
        },
        include: PcfRfCountSheetInclude,
      });
      await this.writeAudit(
        tx,
        user,
        companyId,
        created,
        'CREATE',
        `PCF/RF Count Sheet ${created.sheetNo} was created${status === PcfRfCountSheetStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
      );
      return this.toResponse(created, await this.actorNames([created]));
    });
    this.realtime?.signalApprovalSubmitted(companyId, PcfRfCountSheetModuleCode, result.status);
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdatePcfRfCountSheetDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.UPDATE, UpdateDenied);
    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException('PCF/RF Count Sheet not found.');
    if (!EditableStatuses.includes(existing.status)) {
      throw new BadRequestException('Only Draft or Disapproved PCF/RF Count Sheets can be edited. Recall the sheet to Draft first.');
    }

    // An edit keeps the stored branch (and its numbering series); only a legacy sheet without one takes the active branch.
    const branchUnitId = existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    const fundType = this.parseFundType(existing.fundType);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      // Legacy sheets saved before funds pick a fund on their next edit.
      const fund = await this.resolveSheetFund(tx, companyId, fundType, dto.fundId ?? existing.fundId?.toString());
      const purpose = await this.resolveCountPurpose(
        tx,
        companyId,
        fund,
        dto.countPurpose ?? existing.countPurpose,
        dto.incomingCustodianPartyId !== undefined ? dto.incomingCustodianPartyId : existing.incomingCustodianPartyId?.toString(),
      );
      const cash = dto.denominations ? buildDenominationRows(dto.denominations) : null;
      const cashTotal = cash ? cash.total : Number(existing.totalCashOnHand);
      const countDate = dto.countDate ?? existing.countDate.toISOString().slice(0, 10);
      const countTime = dto.countTime ?? existing.countTime;
      const onHandKeys =
        dto.onHandCheckKeys ??
        (await tx.pcfRfCountSheetCheck.findMany({ where: { countSheetId: sheetId, isOnHand: true }, select: { dvId: true, checkNo: true } }))
          .filter((row) => row.dvId !== null)
          .map((row) => checkKey(row.dvId!, row.checkNo));
      const pulled = await this.pullSources(tx, companyId, fund, assertCountedAtNotFuture(toCountedAt(countDate, countTime)), onHandKeys);
      const targetStatus = await this.resolveSaveStatus(companyId, dto.status, pulled.authorizedFund);
      this.assertSubmittable(targetStatus, pulled.authorizedFund);
      this.assertChecksOnHandConfirmed(targetStatus, pulled.onHandTotal, dto.onHandChecksConfirmed);
      const totals = computeCountSheetTotals({
        cash: cashTotal,
        outstandingVouchers: pulled.voucherTotal,
        checksOnHand: pulled.onHandTotal,
        authorizedFund: pulled.authorizedFund,
        settlementAdjustmentAmount: pulled.settlementAdjustmentAmount,
      });

      // A sheet keeps its final number once it has one (a recalled or disapproved sheet); a draft gets it on first submit.
      const scope = this.numberingScope(fundType, branchUnitId, companyId);
      const assignsFinalNumber = targetStatus !== PcfRfCountSheetStatus.DRAFT && existing.temporarySheetNo !== null;
      const sheetNo = assignsFinalNumber ? await this.resolveFinalSheetNo(tx, scope, dto.sheetNo) : existing.sheetNo;
      const temporarySheetNo = assignsFinalNumber ? null : existing.temporarySheetNo;

      if (cash) {
        await tx.pcfRfCountSheetDenomination.deleteMany({ where: { countSheetId: sheetId } });
        await tx.pcfRfCountSheetDenomination.createMany({ data: cash.rows.map((row) => ({ ...row, countSheetId: sheetId })) });
      }
      await tx.pcfRfCountSheetCheck.deleteMany({ where: { countSheetId: sheetId } });
      await tx.pcfRfCountSheetCheck.createMany({ data: pulled.checkRows.map((row) => ({ ...row, countSheetId: sheetId })) });
      await tx.pcfRfCountSheetVoucher.deleteMany({ where: { countSheetId: sheetId } });
      await tx.pcfRfCountSheetVoucher.createMany({ data: pulled.voucherRows.map((row) => ({ ...row, countSheetId: sheetId })) });

      const updated = await tx.pcfRfCountSheet.update({
        where: { id: sheetId },
        data: {
          branchUnitId,
          sheetNo,
          temporarySheetNo,
          ...(dto.countDate ? { countDate: new Date(dto.countDate) } : {}),
          ...(dto.countTime ? { countTime: dto.countTime } : {}),
          ...this.fundSnapshot(fund),
          ...purpose,
          ...(dto.remarks !== undefined ? { remarks: dto.remarks } : {}),
          ...(dto.attachments !== undefined ? { attachments: (dto.attachments ?? []) as Prisma.InputJsonValue } : {}),
          ...this.totalsData(cashTotal, pulled, totals),
          status: targetStatus,
          ...(targetStatus === PcfRfCountSheetStatus.APPROVED ? { approvedByUserId: user.id, approvedAt: now } : { approvedByUserId: null, approvedAt: null }),
          updatedByUserId: user.id,
        },
        include: PcfRfCountSheetInclude,
      });
      const submitted = targetStatus !== PcfRfCountSheetStatus.DRAFT;
      await this.writeAudit(
        tx,
        user,
        companyId,
        updated,
        submitted ? 'SUBMIT' : 'UPDATE',
        `PCF/RF Count Sheet ${updated.sheetNo} was ${submitted ? 'submitted' : 'updated'}.`,
      );
      return this.toResponse(updated, await this.actorNames([updated]));
    });
    this.realtime?.signalApprovalSubmitted(companyId, PcfRfCountSheetModuleCode, result.status);
    return result;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePcfRfCountSheetStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, deletedAt: null }, include: PcfRfCountSheetInclude });
    if (!existing) throw new NotFoundException('PCF/RF Count Sheet not found.');
    const target = dto.status as PcfRfCountSheetStatus;
    if (existing.status === target) return this.toResponse(existing, await this.actorNames([existing]));

    const action = resolveStatusAction(existing.status, target);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, action, 'You do not have permission to change the status of PCF/RF Count Sheet records.');

    const now = new Date();
    const data: Prisma.PcfRfCountSheetUncheckedUpdateInput = { status: target, updatedByUserId: user.id };
    const isUncancel = existing.status === PcfRfCountSheetStatus.CANCELLED && target === PcfRfCountSheetStatus.DRAFT;
    if (target === PcfRfCountSheetStatus.DRAFT) {
      data.approvedByUserId = null;
      data.approvedAt = null;
      if (isUncancel) {
        data.cancelledByUserId = null;
        data.cancelledAt = null;
      }
    } else if (target === PcfRfCountSheetStatus.CANCELLED) {
      data.cancelledByUserId = user.id;
      data.cancelledAt = now;
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      // Settlements and turnover lock the fund row before linking to a sheet, so the guards below hold until commit.
      // Writing the fund row locks it until commit (settlements and turnover write it first too).
      if (existing.fundId) await tx.fund.update({ where: { id: existing.fundId }, data: { updatedAt: new Date() } });
      const latest = await tx.pcfRfCountSheet.findUniqueOrThrow({ where: { id: sheetId }, select: { status: true } });
      if (latest.status !== existing.status) throw new ConflictException(`PCF/RF Count Sheet ${existing.sheetNo} changed. Refresh and try again.`);
      if (target === PcfRfCountSheetStatus.CANCELLED) await this.assertNotSettledOrTurnedOver(companyId, existing, tx);
      // Uncancel only while the sheet can still be submitted: same fund checks as its final approval.
      if (isUncancel && this.fundLifecycle) {
        try {
          await this.fundLifecycle.assertFundAllowsApproval(tx, 'PRCS', sheetId);
        } catch (error) {
          if (error instanceof BadRequestException) throw new BadRequestException(`Cannot uncancel ${existing.sheetNo}: ${error.message}`);
          throw error;
        }
      }
      const record = await tx.pcfRfCountSheet.update({ where: { id: sheetId }, data, include: PcfRfCountSheetInclude });
      await this.writeAudit(
        tx,
        user,
        companyId,
        record,
        isUncancel ? 'UNCANCEL' : (StatusAuditActions[target] ?? 'STATUS_CHANGE'),
        `PCF/RF Count Sheet ${record.sheetNo} was ${isUncancel ? 'uncancelled to Draft' : (StatusAuditVerbs[target] ?? 'updated')}.`,
        {
          fromStatus: existing.status,
          toStatus: target,
        },
      );
      return record;
    });
    this.realtime?.signalApprovalSubmitted(companyId, PcfRfCountSheetModuleCode, updated.status);
    return this.toResponse(updated, await this.actorNames([updated]));
  }

  /**
   * Keeps recognized overage in the fund by an authorized funding adjustment (decision 2026-12-02). Only a Fund
   * Maintenance updater may authorize it. It raises the allocation and moves no cash or GL: the overage was already
   * recognized (Dr Fund / Cr Cash Over and Short). The amount is the sheet's total retained; 0 reverses it.
   */
  async retainExcess(user: AuthUser, id: string, dto: RetainPcfRfCountSheetExcessDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, FundMaintenanceModuleCode, PermissionAction.UPDATE, 'You do not have permission to authorize a fund adjustment.');
    if (!this.fundLifecycle) throw new BadRequestException('Fund settlement is not available.');
    const fundLifecycle = this.fundLifecycle;
    const sheetId = parsePositiveBigIntId(id);
    const amount = roundMoney(dto.amount);
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, deletedAt: null }, include: PcfRfCountSheetInclude });
      if (!existing) throw new NotFoundException('PCF/RF Count Sheet not found.');
      if (existing.status !== PcfRfCountSheetStatus.APPROVED || existing.countResult !== PcfRfCountResult.OVERAGE || !existing.fundId) {
        throw new BadRequestException(`Only the overage of an approved count sheet can be kept in the fund.`);
      }
      await tx.fund.update({ where: { id: existing.fundId }, data: { updatedAt: new Date() } });
      const settlement = await fundLifecycle.getCountSheetSettlement(tx, companyId, { ...existing, retainedExcessAmount: 0 });
      // Returns still being prepared count too, so a pending return and a retention never cover the same excess.
      const pendingReturns = roundMoney(
        settlement.documents.filter((doc) => doc.status !== 'POSTED').reduce((total, doc) => total + Math.max(0, -doc.amount), 0),
      );
      const retainable = roundMoney(settlement.settledAmount - settlement.restoredAmount - pendingReturns);
      if (amount > retainable) {
        throw new BadRequestException(`Only ${retainable.toFixed(2)} of the recognized overage of ${existing.sheetNo} is neither returned nor being returned.`);
      }
      const record = await tx.pcfRfCountSheet.update({
        where: { id: sheetId },
        data: {
          retainedExcessAmount: new Prisma.Decimal(amount),
          retainedAt: amount > 0 ? new Date() : null,
          retainedByUserId: amount > 0 ? user.id : null,
          retentionRemarks: amount > 0 ? cleanOptional(dto.remarks) || null : null,
          updatedByUserId: user.id,
        },
        include: PcfRfCountSheetInclude,
      });
      await fundLifecycle.syncFund(tx, user, companyId, existing.fundId, `PCF/RF Count Sheet ${existing.sheetNo}`);
      await this.writeAudit(
        tx,
        user,
        companyId,
        record,
        amount > 0 ? 'RETAIN_EXCESS' : 'REVERSE_RETENTION',
        amount > 0
          ? `PCF/RF Count Sheet ${record.sheetNo}: ${amount.toFixed(2)} of the overage was kept in the fund.`
          : `PCF/RF Count Sheet ${record.sheetNo}: the overage retention was reversed.`,
        { fromAmount: Number(existing.retainedExcessAmount), toAmount: amount },
      );
      return record;
    });
    const settlements = await this.settlementsFor(companyId, [updated]);
    return this.toResponse(updated, await this.actorNames([updated]), settlements.get(updated.id.toString()));
  }

  async delete(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.CANCEL, 'You do not have permission to delete PCF/RF Count Sheet records.');
    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException('PCF/RF Count Sheet not found.');
    if (existing.status !== PcfRfCountSheetStatus.DRAFT) {
      throw new BadRequestException('Only Draft PCF/RF Count Sheets can be deleted. Cancel a submitted sheet instead.');
    }
    await this.prisma.pcfRfCountSheet.update({ where: { id: sheetId }, data: { deletedAt: new Date() } });
    await this.writeAudit(this.prisma, user, companyId, existing, 'DELETE', `PCF/RF Count Sheet ${existing.sheetNo} was deleted.`);
    return { message: 'PCF/RF Count Sheet deleted successfully.' };
  }

  private toResponse(record: PcfRfCountSheetWithRelations, actorNames: Map<number, string>, settlement?: CountSheetSettlement) {
    const name = (userId: number | null) => (userId ? (actorNames.get(userId) ?? null) : null);
    const isOpenVariance =
      record.status === PcfRfCountSheetStatus.APPROVED && (record.countResult === PcfRfCountResult.SHORTAGE || record.countResult === PcfRfCountResult.OVERAGE);
    return {
      ...PcfRfCountSheetMapper.toResponseDto(record),
      settlementStatus: settlement?.status ?? (isOpenVariance ? ('UNSETTLED' as const) : ('NOT_REQUIRED' as const)),
      settledAmount: settlement?.settledAmount ?? 0,
      settlementDocuments: settlement?.documents ?? [],
      restoredAmount: settlement?.restoredAmount ?? 0,
      retainedAmount: settlement?.retainedAmount ?? 0,
      remainingExcessAmount: settlement?.remainingExcessAmount ?? 0,
      retainedAt: record.retainedAt?.toISOString() ?? null,
      retainedBy: name(record.retainedByUserId),
      retentionRemarks: record.retentionRemarks ?? null,
      countTime: normalizeCountTime(record.countTime),
      createdBy: name(record.createdByUserId),
      updatedBy: name(record.updatedByUserId),
      approvedBy: name(record.approvedByUserId),
    };
  }

  private async actorNames(
    records: Array<Pick<PcfRfCountSheetWithRelations, 'createdByUserId' | 'updatedByUserId' | 'approvedByUserId'> & { retainedByUserId?: number | null }>,
  ) {
    const ids = [
      ...new Set(records.flatMap((record) => [record.createdByUserId, record.updatedByUserId, record.approvedByUserId, record.retainedByUserId ?? null])),
    ].filter((userId): userId is number => typeof userId === 'number');
    const actors = ids.length ? await this.core.users(ids) : [];
    return new Map(actors.map((actor) => [actor.id, actor.name]));
  }

  /** Settlement of each approved sheet with a shortage or overage (others need none, so they cost no query). */
  private async settlementsFor(companyId: number, records: PcfRfCountSheetWithRelations[], client: PrismaWrite = this.prisma) {
    const settlements = new Map<string, CountSheetSettlement>();
    if (!this.fundLifecycle) return settlements;
    const open = records.filter(
      (record) =>
        record.status === PcfRfCountSheetStatus.APPROVED &&
        (record.countResult === PcfRfCountResult.SHORTAGE || record.countResult === PcfRfCountResult.OVERAGE),
    );
    for (const record of open) settlements.set(record.id.toString(), await this.fundLifecycle.getCountSheetSettlement(client, companyId, record));
    return settlements;
  }

  /**
   * Count purpose (decision 2026-11-28, round 2). A TURNOVER count names the incoming custodian (an active employee,
   * not the current one) of an active or suspended fund; a CLOSURE count is the final count of a fund being closed.
   */
  private async resolveCountPurpose(
    tx: PrismaWrite,
    companyId: number,
    fund: Awaited<ReturnType<PcfRfCountSheetService['resolveSheetFund']>>,
    requested: string | undefined,
    incomingCustodianPartyId: string | null | undefined,
  ): Promise<{ countPurpose: PcfRfCountPurpose; incomingCustodianPartyId: bigint | null }> {
    const countPurpose = this.parseCountPurpose(requested ?? 'REGULAR');
    if (countPurpose === 'CLOSURE' && fund.status !== FundStatus.FOR_CLOSURE) {
      throw new BadRequestException(`Initiate the closure of fund ${fund.fundCode} before its closure count.`);
    }
    if (countPurpose !== 'TURNOVER') return { countPurpose, incomingCustodianPartyId: null };
    if (fund.status !== FundStatus.ACTIVE && fund.status !== FundStatus.SUSPENDED) {
      throw new BadRequestException(`Fund ${fund.fundCode} must be active or suspended for a custodian turnover.`);
    }
    const incomingId = cleanOptional(incomingCustodianPartyId ?? undefined);
    if (!incomingId) throw new BadRequestException('Select the incoming custodian for the turnover count.');
    const incoming = await resolveFundCustodian(tx, companyId, incomingId);
    if (incoming.id === fund.custodianPartyId) throw new BadRequestException('The incoming custodian must differ from the current custodian.');
    return { countPurpose, incomingCustodianPartyId: incoming.id };
  }

  private parseCountPurpose(value: string): PcfRfCountPurpose {
    const purpose = value.trim().toUpperCase();
    if (!(PcfRfCountPurposes as readonly string[]).includes(purpose)) throw new BadRequestException(`Unknown count purpose "${value}".`);
    return purpose as PcfRfCountPurpose;
  }

  /** An approved sheet whose variance is being settled, or that handed the fund to a new custodian, stays approved. */
  private async assertNotSettledOrTurnedOver(companyId: number, sheet: PcfRfCountSheetWithRelations, client: PrismaWrite = this.prisma) {
    if (sheet.status !== PcfRfCountSheetStatus.APPROVED) return;
    const turnover = await client.fundCustodianAssignment.count({ where: { companyId, turnoverCountSheetId: sheet.id } });
    if (turnover > 0) throw new BadRequestException(`Count sheet ${sheet.sheetNo} completed a custodian turnover and cannot be cancelled.`);
    const settlement = (await this.settlementsFor(companyId, [sheet], client)).get(sheet.id.toString());
    if (settlement?.documents.length) {
      throw new BadRequestException(
        `Cancel the settlement documents of count sheet ${sheet.sheetNo} (${settlement.documents.map((doc) => doc.documentNo).join(', ')}) first.`,
      );
    }
  }

  private parseFundType(value: string): PcfRfCountSheetFundType {
    if (!(PcfRfCountSheetFundTypes as readonly string[]).includes(value)) throw new BadRequestException('Select Petty Cash or Revolving Fund.');
    return value as PcfRfCountSheetFundType;
  }

  private parseStatusFilter(value?: string) {
    const status = cleanOptional(value)?.toUpperCase().replace(/\s+/g, '_');
    if (!status) return undefined;
    if (!(Object.values(PcfRfCountSheetStatus) as string[]).includes(status)) throw new BadRequestException(`Unknown status filter "${value}".`);
    return status as PcfRfCountSheetStatus;
  }

  /** Submitting becomes FOR_APPROVAL when the PRCS approval rule matching the amount has approvers (same lookup as the approval inbox), otherwise APPROVED at once. */
  private async resolveSaveStatus(
    companyId: number,
    requested: PcfRfCountSheetSaveStatus | undefined,
    amount: Prisma.Decimal.Value,
  ): Promise<PcfRfCountSheetStatus> {
    if (requested !== 'FOR_APPROVAL') return PcfRfCountSheetStatus.DRAFT;
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, PcfRfCountSheetModuleCode, amount);
    return path.length ? PcfRfCountSheetStatus.FOR_APPROVAL : PcfRfCountSheetStatus.APPROVED;
  }

  private numberingScope(fundType: PcfRfCountSheetFundType, branchUnitId: number, companyId: number): NumberingScope {
    return { branchUnitId, companyId, moduleCode: PcfRfCountSheetNumberingModuleCodes[fundType] };
  }

  /** Petty Cash and Revolving Fund numbers share the company-wide unique sheet number, so either sequence skips numbers the other used. */
  private async isSheetNoUsed(client: Pick<PrismaWrite, 'pcfRfCountSheet'>, companyId: number, sheetNo: string) {
    return (await client.pcfRfCountSheet.count({ where: { companyId, sheetNo } })) > 0;
  }

  private resolveFinalSheetNo(tx: PrismaWrite, scope: NumberingScope, requested?: string) {
    const requestedTransactionNumber = cleanOptional(requested)?.includes('TMP-') ? null : cleanOptional(requested);
    return resolveTransactionNumberForCompanyBranch(
      tx,
      { ...scope, requestedTransactionNumber, isIssued: (value) => this.isSheetNoUsed(tx, scope.companyId, value) },
      this.core.numberingReferences(),
    );
  }

  /** A submitted sheet needs a fund with received funding as of the count. */
  private assertSubmittable(status: PcfRfCountSheetStatus, authorizedFund: number) {
    if (status !== PcfRfCountSheetStatus.DRAFT && authorizedFund <= 0) {
      throw new BadRequestException('The fund had no received funding at the Date and Time of Count.');
    }
  }

  /** The employee party linked to the logged-in user, used as the default custodian. */
  private findUserParty(client: Pick<PrismaWrite, 'party'>, companyId: number, userId: number) {
    return client.party.findFirst({
      where: { companyId, userId, deletedAt: null },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true },
    });
  }

  /** The counted fund: its classification must match the sheet, and a fund that was never funded cannot be counted. */
  private async resolveSheetFund(
    client: Pick<PrismaWrite, 'fund'>,
    companyId: number,
    fundType: PcfRfCountSheetFundType | null,
    fundIdText: string | undefined,
  ) {
    const id = cleanOptional(fundIdText);
    if (!id) throw new BadRequestException('Select the fund to count.');
    const fund = await client.fund.findFirst({
      where: { id: parsePositiveBigIntId(id, 'Fund ID'), companyId, deletedAt: null },
      include: { custodianParty: { select: CustodianPartySelect }, responsibilityCenter: { select: { id: true, code: true, name: true } } },
    });
    if (!fund) throw new BadRequestException('Select a valid fund.');
    if (fundType && fund.classification !== fundType) {
      throw new BadRequestException(fundType === 'PETTY_CASH' ? 'Select a Petty Cash fund.' : 'Select a Revolving Fund.');
    }
    if (fund.status === FundStatus.PENDING) throw new BadRequestException(`Fund ${fund.fundCode} has not been funded yet.`);
    if (fund.status === FundStatus.CLOSED) throw new BadRequestException(`Fund ${fund.fundCode} is closed and cannot be counted again.`);
    return fund;
  }

  /** Fund, custodian, responsibility center and currency snapshots, read-only on the sheet. */
  private fundSnapshot(fund: Awaited<ReturnType<PcfRfCountSheetService['resolveSheetFund']>>) {
    return {
      fundId: fund.id,
      fundCodeSnapshot: fund.fundCode,
      fundNameSnapshot: fund.fundName,
      currencyCode: fund.currencyCode,
      custodianPartyId: fund.custodianPartyId,
      custodianCodeSnapshot: fund.custodianParty.partyCodeNo,
      custodianNameSnapshot: partyDisplayName(fund.custodianParty),
      responsibilityCenterId: fund.responsibilityCenter.id,
      responsibilityCenterCodeSnapshot: fund.responsibilityCenter.code,
      responsibilityCenterSnapshot: fund.responsibilityCenter.name,
    };
  }

  private totalsData(cash: number, pulled: Awaited<ReturnType<PcfRfCountSheetService['pullSources']>>, totals: ReturnType<typeof computeCountSheetTotals>) {
    return {
      countedAt: pulled.countedAt,
      totalCashOnHand: new Prisma.Decimal(cash),
      totalUnreleasedChecks: new Prisma.Decimal(pulled.unreleasedTotal),
      // Kept for older screens: cash plus the checks on hand.
      totalCashAndChecks: new Prisma.Decimal(roundMoney(cash + pulled.onHandTotal)),
      totalOutstandingPcvs: new Prisma.Decimal(pulled.voucherTotal),
      actualPettyCashOnHand: new Prisma.Decimal(cash),
      totalEligibleItems: new Prisma.Decimal(pulled.onHandTotal),
      totalFundAccountedFor: new Prisma.Decimal(totals.totalFundAccountedFor),
      authorizedFundAmount: new Prisma.Decimal(pulled.authorizedFund),
      settlementAdjustmentAmount: new Prisma.Decimal(pulled.settlementAdjustmentAmount),
      overShortAmount: new Prisma.Decimal(totals.overShortAmount),
      countResult: totals.countResult,
    };
  }

  private writeAudit(
    client: unknown,
    user: AuthUser,
    companyId: number,
    record: { id: bigint; sheetNo: string; status: PcfRfCountSheetStatus; fundType: string },
    action: string,
    description: string,
    details: AuditLogDetails = {},
  ) {
    return writeModuleAuditEvent(this.core, AuditConfig, {
      user,
      companyId,
      recordId: record.id,
      transNo: record.sheetNo,
      action,
      description,
      details: { status: record.status, fundType: record.fundType, ...details },
      client,
    });
  }

  /** Submitting a count with checks on hand needs the preparer's confirmation that each check is physically held. */
  private assertChecksOnHandConfirmed(status: PcfRfCountSheetStatus, onHandTotal: number, confirmed: boolean | undefined) {
    if (status !== PcfRfCountSheetStatus.DRAFT && onHandTotal > 0 && confirmed !== true) {
      throw new BadRequestException('Confirm that the checks marked on hand are physically held before submitting the count.');
    }
  }

  /** Pulls the fund's sources at the cutoff and freezes them as the sheet's rows. */
  private async pullSources(
    tx: PrismaWrite,
    companyId: number,
    fund: { id: bigint; classification: FundClassification },
    countedAt: Date,
    onHandKeys: string[] = [],
  ) {
    const sources = await this.sources.pullForFund(companyId, fund, countedAt, tx);
    const onHand = new Set(onHandKeys.map((key) => key.toUpperCase()));
    // Only checks released and not yet cleared (encashed) or cancelled at the count time can be on hand (decision 2026-12-02).
    const eligible = new Set(sources.checks.filter((check) => check.status === 'RELEASED').map((check) => check.key.toUpperCase()));
    const ineligible = [...onHand].filter((key) => !eligible.has(key));
    if (ineligible.length) {
      throw new BadRequestException(
        `A check marked on hand (${ineligible.join(', ')}) was not released, or was already encashed or cancelled, at the count time. Untick it and save again.`,
      );
    }
    const isOnHand = (check: (typeof sources.checks)[number]) => check.status === 'RELEASED' && onHand.has(check.key.toUpperCase());
    return {
      countedAt,
      authorizedFund: sources.authorizedAmount,
      settlementAdjustmentAmount: sources.settlementAdjustmentAmount ?? 0,
      unreleasedTotal: sources.unreleasedCheckTotal,
      voucherTotal: sources.outstandingVoucherTotal,
      onHandTotal: roundMoney(sources.checks.filter(isOnHand).reduce((sum, check) => sum + check.amount, 0)),
      checkRows: sources.checks.map((check, index) => ({
        dvId: BigInt(check.dvId),
        dvNo: check.dvNo,
        bankName: check.bankName,
        payeeName: check.payee,
        bankPayee: '',
        checkNo: check.checkNo,
        checkDate: check.date ? new Date(check.date) : null,
        amount: new Prisma.Decimal(check.amount),
        isOnHand: isOnHand(check),
        checkStatusSnapshot: check.status,
        sortOrder: index,
      })),
      voucherRows: sources.vouchers.map((voucher, index) => ({
        // Count sheet vouchers link to their real source document by foreign key.
        pettyCashVoucherId: voucher.sourceModule === 'PCV' ? BigInt(voucher.id) : null,
        revolvingFundId: voucher.sourceModule === 'RF' ? BigInt(voucher.id) : null,
        pcvNo: voucher.voucherNo,
        pcvDate: new Date(voucher.date),
        payee: voucher.payee,
        particulars: voucher.particulars,
        payeeParticulars: null,
        amount: new Prisma.Decimal(voucher.amount),
        sortOrder: index,
      })),
    };
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number): Promise<number> {
    const unit = (
      await this.core.findManyCompanyUnits({
        where: {
          companyId,
          isActive: true,
          ...(branchUnitId !== undefined ? { id: branchUnitId } : {}),
          type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
        },
        orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: { id: true },
      })
    )[0];
    if (!unit) throw new BadRequestException('Select an active branch.');
    return unit.id;
  }
}
