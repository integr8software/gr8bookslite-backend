import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { PcfRfCountSheetStatus, Prisma, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AuditLogDetails, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePcfRfCountSheetDto, PcfRfCountSheetFundType, PcfRfCountSheetFundTypes, PcfRfCountSheetSaveStatus } from './dto/create-pcf-rf-count-sheet.dto';
import { GetPcfRfCountSheetListQueryDto } from './dto/get-pcf-rf-count-sheet-list-query.dto';
import { PcfRfCountSheetDenominationItemDto } from './dto/pcf-rf-count-sheet-detail.dto';
import { GetPcfRfCountSheetDuplicatesQueryDto, UpdatePcfRfCountSheetDto, UpdatePcfRfCountSheetStatusDto } from './dto/update-pcf-rf-count-sheet.dto';
import { PcfRfCountSheetMapper } from './mappers/pcf-rf-count-sheet.mapper';
import { PcfRfCountSheetInclude, PcfRfCountSheetWithRelations } from './prisma/pcf-rf-count-sheet.include';
import { PcfRfCountSheetSourcesService } from './services/pcf-rf-count-sheet-sources.service';
import { partyDisplayName, resolveCustodianParty } from './utils/pcf-rf-custodian.util';

export const PcfRfCountSheetModuleCode = 'PRCS';
/** Petty Cash and Revolving Fund sheets keep independent number sequences (numbering-only modules PCCS and RFCS). */
export const PcfRfCountSheetNumberingModuleCodes: Record<PcfRfCountSheetFundType, string> = {
  PETTY_CASH: 'PCCS',
  REVOLVING_FUND: 'RFCS',
};
const AuditConfig = { module: 'PCF/RF Count Sheet', entityType: 'PcfRfCountSheet' };
const StatusAuditActions: Partial<Record<PcfRfCountSheetStatus, string>> = {
  [PcfRfCountSheetStatus.DRAFT]: 'RECALL',
  [PcfRfCountSheetStatus.CANCELLED]: 'CANCEL',
  [PcfRfCountSheetStatus.SAVED]: 'UNCANCEL',
};
const StatusAuditVerbs: Partial<Record<PcfRfCountSheetStatus, string>> = {
  [PcfRfCountSheetStatus.DRAFT]: 'returned to Draft',
  [PcfRfCountSheetStatus.CANCELLED]: 'cancelled',
  [PcfRfCountSheetStatus.SAVED]: 'uncancelled',
};
const ViewDenied = 'You do not have permission to view PCF/RF Count Sheet records.';
const UpdateDenied = 'You do not have permission to update PCF/RF Count Sheet records.';
/** Draft and Disapproved sheets can be edited; every editable save re-pulls unreleased checks and outstanding vouchers. */
const EditableStatuses: readonly PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.DRAFT, PcfRfCountSheetStatus.DISAPPROVED];
/** A sheet in one of these statuses counts as a submitted count for its fund type, custodian and date. */
const SubmittedStatuses: PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.FOR_APPROVAL, PcfRfCountSheetStatus.SAVED];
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

/** Actual fund on hand = cash + unreleased checks - outstanding vouchers; over/(short) = actual - authorized fund. */
export function computeCountSheetTotals(input: { cash: number; unreleasedChecks: number; outstandingVouchers: number; authorizedFund: number }) {
  const totalCashAndChecks = roundMoney(input.cash + input.unreleasedChecks);
  const actualPettyCashOnHand = roundMoney(totalCashAndChecks - input.outstandingVouchers);
  return { totalCashAndChecks, actualPettyCashOnHand, overShortAmount: roundMoney(actualPettyCashOnHand - input.authorizedFund) };
}

/**
 * Status actions outside approval (approve/disapprove are done in Approval Management):
 * recall or reopen to Draft, cancel, and uncancel. Returns the permission the action needs.
 */
export function resolveStatusAction(current: PcfRfCountSheetStatus, target: PcfRfCountSheetStatus, approvalEnabled: boolean): PermissionAction {
  const invalid = () => new BadRequestException(`Cannot change status from ${current} to ${target}.`);
  switch (target) {
    case PcfRfCountSheetStatus.DRAFT:
      if (current === PcfRfCountSheetStatus.FOR_APPROVAL || current === PcfRfCountSheetStatus.DISAPPROVED) return PermissionAction.UPDATE;
      if (current === PcfRfCountSheetStatus.SAVED) {
        if (approvalEnabled) throw new BadRequestException('This action is available only when approval is disabled.');
        return PermissionAction.UPDATE;
      }
      throw invalid();
    case PcfRfCountSheetStatus.CANCELLED:
      if (current === PcfRfCountSheetStatus.DRAFT) throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
      if (current === PcfRfCountSheetStatus.FOR_APPROVAL || current === PcfRfCountSheetStatus.SAVED || current === PcfRfCountSheetStatus.DISAPPROVED) {
        return PermissionAction.CANCEL;
      }
      throw invalid();
    case PcfRfCountSheetStatus.SAVED:
      if (current !== PcfRfCountSheetStatus.CANCELLED) throw invalid();
      if (approvalEnabled) throw new BadRequestException('This action is available only when approval is disabled.');
      return PermissionAction.UNCANCEL;
    default:
      throw invalid();
  }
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

  async findUnreleasedChecks(user: AuthUser, custodianPartyId: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const party = await resolveCustodianParty(this.prisma, companyId, custodianPartyId);
    return this.sources.findUnreleasedChecks(companyId, party.id);
  }

  async findOutstandingVouchers(user: AuthUser, fundType: string, custodianPartyId: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const party = await resolveCustodianParty(this.prisma, companyId, custodianPartyId);
    return this.sources.findOutstandingVouchers(companyId, this.parseFundType(fundType), party.id);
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
        custodianPartyId: parsePositiveBigIntId(query.custodianPartyId, 'Custodian Party ID'),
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
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.pcfRfCountSheet.count({ where }),
    ]);
    const actorNames = await this.actorNames(records);
    return {
      records: records.map((record) => this.toResponse(record, actorNames)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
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
    return this.toResponse(record, await this.actorNames([record]));
  }

  async create(user: AuthUser, dto: CreatePcfRfCountSheetDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.CREATE, 'You do not have permission to create PCF/RF Count Sheet records.');
    const fundType = this.parseFundType(dto.fundType);
    const status = await this.resolveSaveStatus(companyId, dto.status);
    const authorizedFund = this.resolveAuthorizedFund(dto.authorizedFundAmount, 0, status);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const cash = buildDenominationRows(dto.denominations ?? []);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const defaultParty = cleanOptional(dto.custodianPartyId) ? null : await this.findUserParty(tx, companyId, user.id);
      const custodian = await this.resolveSheetCustodian(tx, companyId, dto.custodianPartyId, defaultParty?.id ?? null);
      const responsibilityCenter = await this.resolveResponsibilityCenter(tx, companyId, dto.responsibilityCenterId);
      const pulled = await this.pullSources(tx, companyId, fundType, custodian.id);
      const totals = computeCountSheetTotals({
        cash: cash.total,
        unreleasedChecks: pulled.checkTotal,
        outstandingVouchers: pulled.voucherTotal,
        authorizedFund,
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
          custodianPartyId: custodian.id,
          custodianCodeSnapshot: custodian.code,
          custodianNameSnapshot: custodian.name,
          ...responsibilityCenter,
          remarks: dto.remarks ?? '',
          attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
          totalCashOnHand: new Prisma.Decimal(cash.total),
          totalUnreleasedChecks: new Prisma.Decimal(pulled.checkTotal),
          totalCashAndChecks: new Prisma.Decimal(totals.totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(pulled.voucherTotal),
          actualPettyCashOnHand: new Prisma.Decimal(totals.actualPettyCashOnHand),
          authorizedFundAmount: new Prisma.Decimal(authorizedFund),
          overShortAmount: new Prisma.Decimal(totals.overShortAmount),
          status,
          ...(status === PcfRfCountSheetStatus.SAVED ? { approvedByUserId: user.id, approvedAt: now } : {}),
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

    const branchUnitId =
      dto.branchUnitId !== undefined
        ? await this.resolveBranchUnitId(companyId, dto.branchUnitId)
        : (existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)));
    const fundType = this.parseFundType(existing.fundType);
    const targetStatus = await this.resolveSaveStatus(companyId, dto.status);
    const authorizedFund = this.resolveAuthorizedFund(dto.authorizedFundAmount, Number(existing.authorizedFundAmount), targetStatus);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const custodian = await this.resolveSheetCustodian(tx, companyId, dto.custodianPartyId, existing.custodianPartyId);
      const responsibilityCenter =
        dto.responsibilityCenterId !== undefined
          ? await this.resolveResponsibilityCenter(tx, companyId, dto.responsibilityCenterId, existing.responsibilityCenterId)
          : {};
      const cash = dto.denominations ? buildDenominationRows(dto.denominations) : null;
      const cashTotal = cash ? cash.total : Number(existing.totalCashOnHand);
      const pulled = await this.pullSources(tx, companyId, fundType, custodian.id);
      const totals = computeCountSheetTotals({
        cash: cashTotal,
        unreleasedChecks: pulled.checkTotal,
        outstandingVouchers: pulled.voucherTotal,
        authorizedFund,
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
          custodianPartyId: custodian.id,
          custodianCodeSnapshot: custodian.code,
          custodianNameSnapshot: custodian.name,
          ...responsibilityCenter,
          ...(dto.remarks !== undefined ? { remarks: dto.remarks } : {}),
          ...(dto.attachments !== undefined ? { attachments: (dto.attachments ?? []) as Prisma.InputJsonValue } : {}),
          totalCashOnHand: new Prisma.Decimal(cashTotal),
          totalUnreleasedChecks: new Prisma.Decimal(pulled.checkTotal),
          totalCashAndChecks: new Prisma.Decimal(totals.totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(pulled.voucherTotal),
          actualPettyCashOnHand: new Prisma.Decimal(totals.actualPettyCashOnHand),
          authorizedFundAmount: new Prisma.Decimal(authorizedFund),
          overShortAmount: new Prisma.Decimal(totals.overShortAmount),
          status: targetStatus,
          ...(targetStatus === PcfRfCountSheetStatus.SAVED ? { approvedByUserId: user.id, approvedAt: now } : { approvedByUserId: null, approvedAt: null }),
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
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePcfRfCountSheetStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const sheetId = parsePositiveBigIntId(id);
    const existing = await this.prisma.pcfRfCountSheet.findFirst({ where: { id: sheetId, companyId, deletedAt: null }, include: PcfRfCountSheetInclude });
    if (!existing) throw new NotFoundException('PCF/RF Count Sheet not found.');
    const target = dto.status as PcfRfCountSheetStatus;
    if (existing.status === target) return this.toResponse(existing, await this.actorNames([existing]));

    const action = resolveStatusAction(existing.status, target, await this.isApprovalEnabled(companyId));
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, action, 'You do not have permission to change the status of PCF/RF Count Sheet records.');

    const now = new Date();
    const data: Prisma.PcfRfCountSheetUncheckedUpdateInput = { status: target, updatedByUserId: user.id };
    if (target === PcfRfCountSheetStatus.DRAFT) {
      data.approvedByUserId = null;
      data.approvedAt = null;
    } else if (target === PcfRfCountSheetStatus.CANCELLED) {
      data.cancelledByUserId = user.id;
      data.cancelledAt = now;
    } else if (target === PcfRfCountSheetStatus.SAVED) {
      data.cancelledByUserId = null;
      data.cancelledAt = null;
    }
    const updated = await this.prisma.pcfRfCountSheet.update({ where: { id: sheetId }, data, include: PcfRfCountSheetInclude });
    await this.writeAudit(
      this.prisma,
      user,
      companyId,
      updated,
      StatusAuditActions[target] ?? 'STATUS_CHANGE',
      `PCF/RF Count Sheet ${updated.sheetNo} was ${StatusAuditVerbs[target] ?? 'updated'}.`,
      {
        fromStatus: existing.status,
        toStatus: target,
      },
    );
    return this.toResponse(updated, await this.actorNames([updated]));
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

  private toResponse(record: PcfRfCountSheetWithRelations, actorNames: Map<number, string>) {
    const name = (userId: number | null) => (userId ? (actorNames.get(userId) ?? null) : null);
    return {
      ...PcfRfCountSheetMapper.toResponseDto(record),
      countTime: normalizeCountTime(record.countTime),
      createdBy: name(record.createdByUserId),
      updatedBy: name(record.updatedByUserId),
      approvedBy: name(record.approvedByUserId),
    };
  }

  private async actorNames(records: Array<Pick<PcfRfCountSheetWithRelations, 'createdByUserId' | 'updatedByUserId' | 'approvedByUserId'>>) {
    const ids = [...new Set(records.flatMap((record) => [record.createdByUserId, record.updatedByUserId, record.approvedByUserId]))].filter(
      (userId): userId is number => typeof userId === 'number',
    );
    const actors = ids.length ? await this.core.users(ids) : [];
    return new Map(actors.map((actor) => [actor.id, actor.name]));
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

  /** Submitting becomes FOR_APPROVAL when PRCS has an active approval rule with approvers, otherwise SAVED at once. */
  private async resolveSaveStatus(companyId: number, requested: PcfRfCountSheetSaveStatus | undefined): Promise<PcfRfCountSheetStatus> {
    if (requested !== 'FOR_APPROVAL') return PcfRfCountSheetStatus.DRAFT;
    return (await this.isApprovalEnabled(companyId)) ? PcfRfCountSheetStatus.FOR_APPROVAL : PcfRfCountSheetStatus.SAVED;
  }

  private async isApprovalEnabled(companyId: number) {
    const rule = await this.prisma.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope: PcfRfCountSheetModuleCode,
        status: 'Active',
        approverSetup: { status: 'Active', approvers: { some: {} } },
      },
      select: { id: true },
    });
    return Boolean(rule);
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

  /** The authorized fund amount is entered on the sheet. A draft may leave it at zero; submitting needs an amount. */
  private resolveAuthorizedFund(requested: number | undefined, current: number, status: PcfRfCountSheetStatus) {
    const amount = roundMoney(requested ?? current);
    if (amount < 0) throw new BadRequestException('The Authorized Fund Amount cannot be negative.');
    if (status !== PcfRfCountSheetStatus.DRAFT && amount <= 0) throw new BadRequestException('Enter the Authorized Fund Amount.');
    return amount;
  }

  /** The employee party linked to the logged-in user, used as the default custodian. */
  private findUserParty(client: Pick<PrismaWrite, 'party'>, companyId: number, userId: number) {
    return client.party.findFirst({
      where: { companyId, userId, deletedAt: null },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true },
    });
  }

  private async resolveSheetCustodian(
    client: Pick<PrismaWrite, 'party'>,
    companyId: number,
    requestedPartyId: string | undefined,
    fallbackPartyId: bigint | null,
  ) {
    const partyId = cleanOptional(requestedPartyId) ?? fallbackPartyId?.toString();
    if (!partyId) throw new BadRequestException('Select a Custodian.');
    return resolveCustodianParty(client, companyId, partyId);
  }

  /**
   * Optional responsibility center of the company, stored with code and name snapshots.
   * An inactive center is accepted only when the sheet already uses it.
   */
  private async resolveResponsibilityCenter(
    client: Pick<PrismaWrite, 'responsibilityCenter'>,
    companyId: number,
    requestedId: string | null | undefined,
    currentId?: bigint | null,
  ) {
    const id = cleanOptional(requestedId ?? undefined);
    if (!id) return { responsibilityCenterId: null, responsibilityCenterCodeSnapshot: null, responsibilityCenterSnapshot: null };
    const center = await client.responsibilityCenter.findFirst({
      where: { id: parsePositiveBigIntId(id, 'Responsibility Center ID'), companyId, deletedAt: null },
      select: { id: true, code: true, name: true, status: true },
    });
    if (!center) throw new BadRequestException('Select a Responsibility Center from this company.');
    if (center.status !== ResponsibilityCenterStatus.ACTIVE && center.id !== currentId)
      throw new BadRequestException('The selected Responsibility Center is inactive.');
    return { responsibilityCenterId: center.id, responsibilityCenterCodeSnapshot: center.code, responsibilityCenterSnapshot: center.name };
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

  private async pullSources(tx: PrismaWrite, companyId: number, fundType: PcfRfCountSheetFundType, custodianPartyId: bigint) {
    const [checks, vouchers] = await Promise.all([
      this.sources.findUnreleasedChecks(companyId, custodianPartyId, tx),
      this.sources.findOutstandingVouchers(companyId, fundType, custodianPartyId, tx),
    ]);
    return {
      checkTotal: checks.total,
      voucherTotal: vouchers.total,
      checkRows: checks.records.map((check, index) => ({
        dvId: BigInt(check.dvId),
        dvNo: check.dvNo,
        bankName: check.bankName,
        payeeName: check.payee,
        bankPayee: '',
        checkNo: check.checkNo,
        checkDate: check.date ? new Date(check.date) : null,
        amount: new Prisma.Decimal(check.amount),
        sortOrder: index,
      })),
      voucherRows: vouchers.records.map((voucher, index) => ({
        sourceModule: voucher.sourceModule,
        pcvId: BigInt(voucher.id),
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
