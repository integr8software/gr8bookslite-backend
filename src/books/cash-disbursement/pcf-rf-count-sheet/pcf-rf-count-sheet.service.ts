import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { PcfRfCountSheetStatus, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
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
import { partyDisplayName, resolveCustodianParty } from '../../maintenance/pcf-rf-fund/utils/pcf-rf-custodian.util';
import { CreatePcfRfCountSheetDto, PcfRfCountSheetFundType, PcfRfCountSheetFundTypes, PcfRfCountSheetSaveStatus } from './dto/create-pcf-rf-count-sheet.dto';
import { GetPcfRfCountSheetListQueryDto } from './dto/get-pcf-rf-count-sheet-list-query.dto';
import { PcfRfCountSheetDenominationItemDto } from './dto/pcf-rf-count-sheet-detail.dto';
import { GetPcfRfCountSheetDuplicatesQueryDto, UpdatePcfRfCountSheetDto, UpdatePcfRfCountSheetStatusDto } from './dto/update-pcf-rf-count-sheet.dto';
import { PcfRfCountSheetMapper } from './mappers/pcf-rf-count-sheet.mapper';
import { PcfRfCountSheetInclude, PcfRfCountSheetWithRelations } from './prisma/pcf-rf-count-sheet.include';
import { PcfRfCountSheetSourcesService } from './services/pcf-rf-count-sheet-sources.service';

export const PcfRfCountSheetModuleCode = 'PRCS';
const ViewDenied = 'You do not have permission to view PCF/RF Count Sheet records.';
const UpdateDenied = 'You do not have permission to update PCF/RF Count Sheet records.';
/** Draft and Disapproved sheets can be edited; every editable save re-pulls unreleased checks and outstanding vouchers. */
const EditableStatuses: readonly PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.DRAFT, PcfRfCountSheetStatus.DISAPPROVED];
/** A sheet in one of these statuses counts as a submitted count for its fund and date. */
const SubmittedStatuses: PcfRfCountSheetStatus[] = [PcfRfCountSheetStatus.FOR_APPROVAL, PcfRfCountSheetStatus.SAVED];
const SortableColumns = new Set([
  'sheetNo',
  'countDate',
  'fundType',
  'fundCode',
  'custodianName',
  'status',
  'totalCashOnHand',
  'overShortAmount',
  'createdAt',
  'updatedAt',
]);

type PrismaWrite = Prisma.TransactionClient;
type FundSnapshot = Prisma.PcfRfFundGetPayload<{
  include: { custodianParty: { select: { id: true; partyCodeNo: true; partyName: true; firstName: true; lastName: true } } };
}>;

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

  async suggestSheetNumber(user: AuthUser, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const resolvedBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId);
    const scope = { branchUnitId: resolvedBranchUnitId, companyId, moduleCode: PcfRfCountSheetModuleCode };
    const suggestion = await suggestTransactionNumberForCompanyBranch(this.prisma, scope, this.core.numberingReferences());
    const temporarySheetNo = await suggestTemporaryTransactionNumberForCompanyBranch(this.prisma, scope, this.core.numberingReferences());
    return { branchUnitId: resolvedBranchUnitId, inputMode: suggestion.inputMode, sheetNo: temporarySheetNo, temporarySheetNo };
  }

  /** The default custodian is the employee party linked to the logged-in user. */
  async getCustodianDefault(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const party = await this.prisma.party.findFirst({
      where: { companyId, userId: user.id, deletedAt: null },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true },
    });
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

  /** Submitted (For Approval or Saved) sheets of the same fund and count date. Used for a warning only; saving is never blocked. */
  async findDuplicates(user: AuthUser, query: GetPcfRfCountSheetDuplicatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfCountSheetModuleCode, PermissionAction.VIEW, ViewDenied);
    const excludeId = cleanOptional(query.excludeId);
    const records = await this.prisma.pcfRfCountSheet.findMany({
      where: {
        companyId,
        deletedAt: null,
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
      ...(query.startDate || query.endDate
        ? { countDate: { ...(query.startDate ? { gte: new Date(query.startDate) } : {}), ...(query.endDate ? { lte: new Date(query.endDate) } : {}) } }
        : {}),
      ...(search
        ? {
            OR: [
              { sheetNo: { contains: search, mode: 'insensitive' } },
              { custodianName: { contains: search, mode: 'insensitive' } },
              { pettyCashFundName: { contains: search, mode: 'insensitive' } },
              { fundCode: { contains: search, mode: 'insensitive' } },
              { countedBy: { contains: search, mode: 'insensitive' } },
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
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const cash = buildDenominationRows(dto.denominations ?? []);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const fund = await this.resolveFund(tx, companyId, dto.fundId, fundType);
      const custodian = await this.resolveSheetCustodian(tx, companyId, dto.custodianPartyId, fund.custodianPartyId);
      const pulled = await this.pullSources(tx, companyId, fundType, custodian.id);
      const authorizedFund = Number(fund.authorizedAmount);
      const totals = computeCountSheetTotals({
        cash: cash.total,
        unreleasedChecks: pulled.checkTotal,
        outstandingVouchers: pulled.voucherTotal,
        authorizedFund,
      });
      const scope = { branchUnitId, companyId, moduleCode: PcfRfCountSheetModuleCode };
      const temporarySheetNo =
        status === PcfRfCountSheetStatus.DRAFT ? await generateTemporaryTransactionNumberForCompanyBranch(tx, scope, this.core.numberingReferences()) : null;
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
          custodianPartyId: custodian.id,
          custodianName: custodian.name,
          countedBy: dto.countedBy || '',
          location: dto.location ?? fund.location,
          remarks: dto.remarks ?? '',
          totalCashOnHand: new Prisma.Decimal(cash.total),
          totalUnreleasedChecks: new Prisma.Decimal(pulled.checkTotal),
          totalCashAndChecks: new Prisma.Decimal(totals.totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(pulled.voucherTotal),
          actualPettyCashOnHand: new Prisma.Decimal(totals.actualPettyCashOnHand),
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
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const fundId = cleanOptional(dto.fundId) ?? existing.fundId?.toString();
      if (!fundId) throw new BadRequestException('Select a Fund.');
      const fund = await this.resolveFund(tx, companyId, fundId, fundType, existing.fundId);
      const fundChanged = existing.fundId === null || fund.id !== existing.fundId;
      const custodian = await this.resolveSheetCustodian(
        tx,
        companyId,
        dto.custodianPartyId,
        fundChanged ? fund.custodianPartyId : (existing.custodianPartyId ?? fund.custodianPartyId),
      );
      const cash = dto.denominations ? buildDenominationRows(dto.denominations) : null;
      const cashTotal = cash ? cash.total : Number(existing.totalCashOnHand);
      const pulled = await this.pullSources(tx, companyId, fundType, custodian.id);
      const totals = computeCountSheetTotals({
        cash: cashTotal,
        unreleasedChecks: pulled.checkTotal,
        outstandingVouchers: pulled.voucherTotal,
        authorizedFund: Number(fund.authorizedAmount),
      });

      // A sheet keeps its final number once it has one (a recalled or disapproved sheet); a draft gets it on first submit.
      const scope = { branchUnitId, companyId, moduleCode: PcfRfCountSheetModuleCode };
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
          custodianPartyId: custodian.id,
          custodianName: custodian.name,
          ...(dto.countedBy !== undefined ? { countedBy: dto.countedBy } : {}),
          ...(dto.location !== undefined ? { location: dto.location } : fundChanged ? { location: fund.location } : {}),
          ...(dto.remarks !== undefined ? { remarks: dto.remarks } : {}),
          totalCashOnHand: new Prisma.Decimal(cashTotal),
          totalUnreleasedChecks: new Prisma.Decimal(pulled.checkTotal),
          totalCashAndChecks: new Prisma.Decimal(totals.totalCashAndChecks),
          totalOutstandingPcvs: new Prisma.Decimal(pulled.voucherTotal),
          actualPettyCashOnHand: new Prisma.Decimal(totals.actualPettyCashOnHand),
          overShortAmount: new Prisma.Decimal(totals.overShortAmount),
          status: targetStatus,
          ...(targetStatus === PcfRfCountSheetStatus.SAVED ? { approvedByUserId: user.id, approvedAt: now } : { approvedByUserId: null, approvedAt: null }),
          updatedByUserId: user.id,
        },
        include: PcfRfCountSheetInclude,
      });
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

  private resolveFinalSheetNo(tx: PrismaWrite, scope: { branchUnitId: number; companyId: number; moduleCode: string }, requested?: string) {
    const requestedTransactionNumber = cleanOptional(requested)?.includes('TMP-') ? null : cleanOptional(requested);
    return resolveTransactionNumberForCompanyBranch(tx, { ...scope, requestedTransactionNumber }, this.core.numberingReferences());
  }

  /** The fund must belong to the company and match the sheet's fund type. An inactive fund is accepted only if the sheet already uses it. */
  private async resolveFund(
    client: Pick<PrismaWrite, 'pcfRfFund'>,
    companyId: number,
    fundId: string,
    fundType: PcfRfCountSheetFundType,
    currentFundId?: bigint | null,
  ) {
    const fund = await client.pcfRfFund.findFirst({
      where: { id: parsePositiveBigIntId(fundId, 'Fund ID'), companyId, deletedAt: null },
      include: { custodianParty: { select: { id: true, partyCodeNo: true, partyName: true, firstName: true, lastName: true } } },
    });
    if (!fund) throw new BadRequestException('Select a Fund from this company.');
    if (fund.fundType !== fundType) throw new BadRequestException(fundType === 'REVOLVING_FUND' ? 'Select a Revolving Fund.' : 'Select a Petty Cash Fund.');
    if (!fund.isActive && fund.id !== currentFundId) throw new BadRequestException('The selected fund is inactive.');
    return fund;
  }

  private fundSnapshot(fund: FundSnapshot) {
    return {
      fundId: fund.id,
      pettyCashFundName: fund.fundName,
      fundCode: fund.fundCode,
      authorizedFundAmount: new Prisma.Decimal(fund.authorizedAmount),
    };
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
