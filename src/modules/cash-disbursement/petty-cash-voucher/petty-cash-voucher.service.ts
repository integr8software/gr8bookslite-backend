import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CompanyUnitType,
  Party,
  PartyAddress,
  PettyCashVoucherStatus,
  PettyCashReplenishmentStatus,
  Prisma,
  ProjectMaintenance,
  ResponsibilityCenter,
} from '@prisma/client';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  resolveTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePettyCashVoucherDto } from './dto/create-petty-cash-voucher.dto';
import { GetPettyCashVoucherCopyFromCandidatesQueryDto } from './copy-from/dto/get-petty-cash-voucher-copy-from-candidates-query.dto';
import { GetPettyCashVoucherListQueryDto } from './dto/get-petty-cash-voucher-list-query.dto';
import { PettyCashVoucherDetailDto } from './dto/petty-cash-voucher-detail.dto';
import { UpdatePettyCashVoucherDto } from './dto/update-petty-cash-voucher.dto';
import { UpdatePettyCashVoucherStatusDto } from './dto/update-petty-cash-voucher-status.dto';
import { PettyCashVoucherMapper } from './mappers/petty-cash-voucher.mapper';
import { PettyCashVoucherInclude } from './prisma/petty-cash-voucher.include';
export const PettyCashVoucherModuleCode = 'PCV';
export const PettyCashVoucherCopySourceLabel = 'Petty Cash Voucher';

const ActivePettyCashReplenishmentStatuses = [
  PettyCashReplenishmentStatus.DRAFT,
  PettyCashReplenishmentStatus.FOR_APPROVAL,
  PettyCashReplenishmentStatus.SAVED,
];
const ProtectedPettyCashVoucherStatuses: PettyCashVoucherStatus[] = [
  PettyCashVoucherStatus.DRAFT,
  PettyCashVoucherStatus.FOR_APPROVAL,
  PettyCashVoucherStatus.CANCELLED,
];

type PartyWithAddresses = Party & { addresses: PartyAddress[] };

function getPettyCashVoucherDetailConsumptionKey(sourceId: string, supplierCode?: string | null, supplierName?: string | null) {
  return [sourceId, cleanOptional(supplierCode)?.toLowerCase() ?? '', cleanOptional(supplierName)?.toLowerCase() ?? ''].join(':');
}

@Injectable()
export class PettyCashVoucherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companyCurrencyService: CompanyCurrencyService,
  ) {}

  async findAll(user: AuthUser, query: GetPettyCashVoucherListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view PettyCashVoucher records.');
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const hasGrossAmountFilter = query.amountFrom !== undefined || query.amountTo !== undefined;
    const where = this.buildListWhere(companyId, branchUnitId, hasGrossAmountFilter ? { ...query, amountFrom: undefined, amountTo: undefined } : query);
    const orderBy = this.buildOrderBy(query);

    const [loadedRecords, totalCount] = await Promise.all([
      this.prisma.pettyCashVoucher.findMany({
        where,
        include: PettyCashVoucherInclude,
        orderBy,
        ...(hasGrossAmountFilter ? {} : { skip, take: limit }),
      }),
      hasGrossAmountFilter ? Promise.resolve(0) : this.prisma.pettyCashVoucher.count({ where }),
    ]);
    const grossFilteredRecords = hasGrossAmountFilter
      ? loadedRecords.filter((record) => {
          const grossAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
          return (query.amountFrom === undefined || grossAmount >= query.amountFrom) && (query.amountTo === undefined || grossAmount <= query.amountTo);
        })
      : loadedRecords;
    const records = hasGrossAmountFilter ? grossFilteredRecords.slice(skip, skip + limit) : grossFilteredRecords;
    const total = hasGrossAmountFilter ? grossFilteredRecords.length : totalCount;

    const totalPages = Math.ceil(total / limit);

    return {
      items: records.map((record) => PettyCashVoucherMapper.toResponseDto(record)),
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view PettyCashVoucher records.');

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!record) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    return PettyCashVoucherMapper.toResponseDto(record);
  }

  async suggestTransactionNumber(user: AuthUser, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const resolvedBranchId = await this.resolveBranchUnitId(companyId, branchUnitId);

    const suggestion = await suggestTransactionNumberForCompanyBranch(this.prisma, {
      branchUnitId: resolvedBranchId,
      companyId,
      moduleCode: PettyCashVoucherModuleCode,
    });

    return {
      branchUnitId: resolvedBranchId,
      inputMode: suggestion.inputMode,
      transactionNo: suggestion.transactionNumber,
    };
  }

  async findCopyFromCandidates(user: AuthUser, query: GetPettyCashVoucherCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    // Copy From is part of creating a Petty Cash Replenishment, so authorize it
    // with PCR Add instead of requiring a separate PCV View permission.
    ensureModuleAction(user, companyId, 'PCR', PermissionAction.CREATE, 'You do not have permission to add PettyCashReplenishment records.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const branchUnitId = query.branchUnitId;
    const partyFilter: Prisma.PettyCashVoucherWhereInput | null = partyId
      ? { partyId }
      : partyCode
        ? {
            OR: [{ partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } }, { party: { partyCodeNo: { equals: partyCode, mode: 'insensitive' } } }],
          }
        : null;
    const searchFilter: Prisma.PettyCashVoucherWhereInput | null = search
      ? {
          OR: [
            { transactionNo: { contains: search, mode: 'insensitive' } },
            { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
            { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
            { remarks: { contains: search, mode: 'insensitive' } },
          ],
        }
      : null;
    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      deletedAt: null,
      status: PettyCashVoucherStatus.SAVED,
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(partyFilter || searchFilter ? { AND: [partyFilter, searchFilter].filter(Boolean) as Prisma.PettyCashVoucherWhereInput[] } : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.pettyCashVoucher.findMany({
        where,
        include: { party: true, project: true, details: { orderBy: { lineNumber: 'asc' } } },
        orderBy: [{ transactionNo: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.pettyCashVoucher.count({ where }),
    ]);
    const consumedDetailAmounts = await this.getReplenishmentConsumedDetailAmounts(
      records.map((record) => ({ id: record.id.toString(), transactionNo: record.transactionNo })),
      companyId,
    );

    const candidates = records
      .map((record) => {
        const sourceId = record.id.toString();
        const allDetails = record.details.map((detail) => {
          const detailGrossAmount = Number(detail.grossAmount);
          const detailDisburseAmount = Number(detail.netPayableAmount);
          const consumptionKey = getPettyCashVoucherDetailConsumptionKey(sourceId, detail.partyCodeSnapshot, detail.partyNameSnapshot);
          const remainingConsumedDetail = consumedDetailAmounts.get(consumptionKey) ?? {
            gross: 0,
            disburse: 0,
          };
          const consumedDetail = {
            gross: roundMoney(Math.min(detailGrossAmount, remainingConsumedDetail.gross)),
            disburse: roundMoney(Math.min(detailDisburseAmount, remainingConsumedDetail.disburse)),
          };
          consumedDetailAmounts.set(consumptionKey, {
            gross: roundMoney(remainingConsumedDetail.gross - consumedDetail.gross),
            disburse: roundMoney(remainingConsumedDetail.disburse - consumedDetail.disburse),
          });
          const availableGrossAmount = roundMoney(detailGrossAmount - consumedDetail.gross);
          const availableAmount = roundMoney(detailDisburseAmount - consumedDetail.disburse);

          return {
            date: detail.date ? detail.date.toISOString().slice(0, 10) : null,
            disburseAmount: detailDisburseAmount,
            consumedAmount: consumedDetail.disburse,
            availableAmount,
            ewtAmount: Number(detail.ewtAmount),
            ewtCode: detail.ewtCode,
            ewtPercent: Number(detail.ewtPercent),
            grossAmount: detailGrossAmount,
            consumedGrossAmount: consumedDetail.gross,
            availableGrossAmount,
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            netAmount: Number(detail.netAmount),
            particulars: detail.particulars,
            responsibilityCenter: detail.responsibilityCenterSnapshot,
            responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,
            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
            supplierCode: detail.partyCodeSnapshot,
            supplierPartyId: detail.partyId?.toString() ?? null,
            supplierName: detail.partyNameSnapshot,
            vatAmount: Number(detail.vatAmount),
            vatPercent: Number(detail.vatPercent),
            vatType: detail.vatType,
            disbursementType: detail.expenseTypeSnapshot ?? null,
            expenseType: detail.expenseTypeSnapshot ?? null,
            expenseTypeId: detail.expenseTypeId?.toString() ?? null,
            expenseAccountId: detail.expenseAccountId?.toString() ?? null,
          };
        });
        const details = allDetails.filter((detail) => detail.availableGrossAmount > 0 && detail.availableAmount > 0);
        const amount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
        const disburseAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount), 0));
        const consumedGrossAmount = roundMoney(allDetails.reduce((sum, detail) => sum + detail.consumedGrossAmount, 0));
        const consumedAmount = roundMoney(allDetails.reduce((sum, detail) => sum + detail.consumedAmount, 0));
        const availableGrossAmount = roundMoney(details.reduce((sum, detail) => sum + detail.availableGrossAmount, 0));
        const availableAmount = roundMoney(details.reduce((sum, detail) => sum + detail.availableAmount, 0));

        return {
          amount,
          grossAmount: amount,
          ewtAmount: roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.ewtAmount || 0), 0)),
          cashReleased: disburseAmount,
          availableAmount,
          availableGrossAmount,
          consumedAmount,
          consumedGrossAmount,
          currency: record.currencyCode,
          details,
          disburseAmount,
          documentDate: record.documentDate.toISOString().slice(0, 10),
          exchangeRate: Number(record.exchangeRate),
          id: sourceId,
          partyCode: record.party?.partyCodeNo ?? record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.party?.partyName ?? record.partyNameSnapshot,
          projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,
          projectId: record.projectId?.toString() ?? null,
          projectName: record.project?.projectName ?? record.projectNameSnapshot,
          remarks: record.remarks,
          responsibilityCenter: record.responsibilityCenterSnapshot,
          responsibilityCenterCode: record.responsibilityCenterCodeSnapshot,
          responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
          source: PettyCashVoucherCopySourceLabel,
          sourceNo: record.transactionNo,
          transactionNo: record.transactionNo,
        };
      })
      .filter((record) => record.availableGrossAmount > 0 && record.availableAmount > 0 && record.details.length > 0);

    return {
      records: candidates,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(user: AuthUser, dto: CreatePettyCashVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.CREATE, 'You do not have permission to create PettyCashVoucher records.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const resolvedReferences = await this.resolveReferences(companyId, dto);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? PettyCashVoucherStatus.DRAFT);

    return this.prisma.$transaction(async (tx) => {
      const inputNo = cleanOptional(dto.transactionNo);
      const assignedNo = await resolveTransactionNumberForCompanyBranch(tx, {
        branchUnitId,
        companyId,
        moduleCode: PettyCashVoucherModuleCode,
        requestedTransactionNumber: inputNo,
      });

      const existing = await tx.pettyCashVoucher.findFirst({
        where: { companyId, transactionNo: assignedNo, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException(`PettyCashVoucher number "${assignedNo}" already exists.`);
      }

      const currencyCode = cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? 'PHP';

      const calculatedAmount = (dto.details ?? []).reduce(
        (sum, detail) => sum + (detail.netPayableAmount ?? (detail.grossAmount ?? 0) - (detail.ewtAmount ?? 0)),
        0,
      );
      const postedAuditData = this.getPostedAuditData(targetStatus, user.id);

      const created = await tx.pettyCashVoucher.create({
        data: {
          companyId,
          branchUnitId,
          transactionNo: assignedNo,
          documentDate: new Date(dto.documentDate),
          partyId: resolvedReferences.party?.id ?? null,
          partyCodeSnapshot: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? '',
          partyNameSnapshot: resolvedReferences.party?.partyName ?? dto.partyName ?? '',
          responsibilityCenterId: resolvedReferences.responsibilityCenter?.id ?? null,
          responsibilityCenterCodeSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.code
            : (cleanOptional(dto.responsibilityCenterCode) ?? undefined),
          responsibilityCenterSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.name
            : (cleanOptional(dto.responsibilityCenter) ?? undefined),
          projectId: resolvedReferences.project?.id ?? null,
          projectCodeSnapshot: resolvedReferences.project?.projectCode ?? null,
          projectNameSnapshot: resolvedReferences.project?.projectName ?? null,
          currencyCode,
          exchangeRate: dto.exchangeRate ?? 1.0,
          amount: calculatedAmount,
          remarks: cleanOptional(dto.remarks) ?? undefined,
          status: targetStatus,
          createdByUserId: user.id,
          ...postedAuditData,
        },
      });

      if (dto.details && dto.details.length > 0) {
        await this.createDetails(tx, companyId, branchUnitId, created.id, dto.details);
      }

      const reloaded = await tx.pettyCashVoucher.findUniqueOrThrow({
        where: { id: created.id },
        include: PettyCashVoucherInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashVoucherReady(reloaded);
      }

      return PettyCashVoucherMapper.toResponseDto(reloaded);
    });
  }

  async update(user: AuthUser, id: string, dto: UpdatePettyCashVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to update PettyCashVoucher records.');

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    if (existing.status === PettyCashVoucherStatus.SAVED || existing.status === PettyCashVoucherStatus.CANCELLED) {
      throw new BadRequestException(`Cannot update a PettyCashVoucher in ${existing.status} status.`);
    }

    const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;

    const resolvedReferences = await this.resolveReferences(companyId, dto as CreatePettyCashVoucherDto);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? existing.status);

    if (targetStatus !== existing.status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
    }

    return this.prisma.$transaction(async (tx) => {
      const currencyCode =
        dto.currencyCode || dto.currency ? (cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? existing.currencyCode) : existing.currencyCode;

      const calculatedAmount =
        dto.details === undefined
          ? Number(existing.amount)
          : dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? (detail.grossAmount ?? 0) - (detail.ewtAmount ?? 0)), 0);
      const postedAuditData = this.getPostedAuditData(targetStatus, user.id);

      await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: {
          branchUnitId,
          transactionNo: dto.transactionNo ? (cleanOptional(dto.transactionNo) ?? undefined) : existing.transactionNo,
          documentDate: dto.documentDate ? new Date(dto.documentDate) : existing.documentDate,
          partyId: resolvedReferences.party ? resolvedReferences.party.id : existing.partyId,
          partyCodeSnapshot: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? existing.partyCodeSnapshot,
          partyNameSnapshot: resolvedReferences.party?.partyName ?? dto.partyName ?? existing.partyNameSnapshot,
          responsibilityCenterId: resolvedReferences.responsibilityCenter ? resolvedReferences.responsibilityCenter.id : existing.responsibilityCenterId,
          responsibilityCenterCodeSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.code
            : dto.responsibilityCenterCode !== undefined
              ? (cleanOptional(dto.responsibilityCenterCode) ?? undefined)
              : (existing.responsibilityCenterCodeSnapshot ?? undefined),
          responsibilityCenterSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.name
            : dto.responsibilityCenter !== undefined
              ? (cleanOptional(dto.responsibilityCenter) ?? undefined)
              : (existing.responsibilityCenterSnapshot ?? undefined),
          projectId: dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.id ?? null) : existing.projectId,
          projectCodeSnapshot:
            dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.projectCode ?? null) : existing.projectCodeSnapshot,
          projectNameSnapshot:
            dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.projectName ?? null) : existing.projectNameSnapshot,
          currencyCode,
          exchangeRate: dto.exchangeRate ?? existing.exchangeRate,
          amount: calculatedAmount,
          remarks: dto.remarks !== undefined ? (cleanOptional(dto.remarks) ?? undefined) : (existing.remarks ?? undefined),
          status: targetStatus,
          updatedByUserId: user.id,
          ...postedAuditData,
        },
      });

      if (dto.details !== undefined) {
        await tx.pettyCashVoucherDetail.deleteMany({ where: { voucherId: recordId } });
        if (dto.details.length > 0) {
          await this.createDetails(tx, companyId, branchUnitId, recordId, dto.details);
        }
      }

      const reloaded = await tx.pettyCashVoucher.findUniqueOrThrow({
        where: { id: recordId },
        include: PettyCashVoucherInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashVoucherReady(reloaded);
      }

      return PettyCashVoucherMapper.toResponseDto(reloaded);
    });
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePettyCashVoucherStatusDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to update PettyCashVoucher status.');

    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status);
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    if (targetStatus !== existing.status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
    }

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertPettyCashVoucherReady(existing);
    }

    const now = new Date();
    const statusData: Prisma.PettyCashVoucherUncheckedUpdateInput = {
      status: targetStatus,
      updatedByUserId: user.id,
    };

    if (targetStatus === PettyCashVoucherStatus.SAVED) {
      statusData.approvedByUserId = user.id;
      statusData.approvedAt = now;
      statusData.postedByUserId = user.id;
      statusData.postedAt = now;
    } else if (targetStatus === PettyCashVoucherStatus.DISAPPROVED) {
      statusData.disapprovedByUserId = user.id;
      statusData.disapprovedAt = now;
    } else if (targetStatus === PettyCashVoucherStatus.CANCELLED) {
      statusData.cancelledByUserId = user.id;
      statusData.cancelledAt = now;
    }

    const updated = await this.prisma.pettyCashVoucher.update({
      where: { id: recordId },
      data: statusData,
      include: PettyCashVoucherInclude,
    });

    return PettyCashVoucherMapper.toResponseDto(updated);
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashVoucherModuleCode,
      PermissionAction.CANCEL,
      'You do not have permission to cancel/delete PettyCashVoucher records.',
    );

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, PettyCashVoucherStatus.CANCELLED);

    if (existing.status === PettyCashVoucherStatus.SAVED) {
      throw new BadRequestException('Cannot delete a saved record.');
    }

    await this.prisma.pettyCashVoucher.update({
      where: { id: recordId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });

    return { success: true, message: `PettyCashVoucher #${id} deleted successfully.` };
  }

  private async createDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    voucherId: bigint,
    details: PettyCashVoucherDetailDto[],
  ) {
    for (let i = 0; i < details.length; i++) {
      const line = details[i];
      const lineNumber = line.lineNumber ?? i + 1;
      const grossAmount = line.grossAmount ?? 0;
      const vatAmount = line.vatAmount ?? 0;
      const ewtAmount = line.ewtAmount ?? 0;
      const netAmount = line.netAmount ?? grossAmount - vatAmount;
      const netPayableAmount = line.netPayableAmount ?? grossAmount - ewtAmount;

      const detailPartyId = line.partyId ? parsePositiveBigIntId(line.partyId, 'Detail Party ID') : null;
      const detailParty = detailPartyId
        ? await tx.party.findFirst({ where: { id: detailPartyId, companyId, deletedAt: null } })
        : line.supplierCode
          ? await tx.party.findFirst({ where: { partyCodeNo: line.supplierCode, companyId, deletedAt: null } })
          : null;
      if (detailPartyId && !detailParty) throw new BadRequestException('Detail Party ID does not belong to this company.');

      const selectedExpenseTypeId = line.expenseTypeId ? parsePositiveBigIntId(line.expenseTypeId, 'Expense Type ID') : null;
      const expenseType = selectedExpenseTypeId
        ? await tx.defaultAccount.findFirst({
            where: { id: selectedExpenseTypeId, companyId, type: 'EXPENSE', deletedAt: null },
            include: { expenseCoa: true },
          })
        : line.expenseType
          ? await tx.defaultAccount.findFirst({
              where: { name: line.expenseType, companyId, type: 'EXPENSE', deletedAt: null },
              include: { expenseCoa: true },
            })
          : null;
      if ((selectedExpenseTypeId || line.expenseType) && !expenseType) {
        throw new BadRequestException('Expense Type does not belong to this company.');
      }

      let detailRcId: bigint | null = null;
      if (line.responsibilityCenterId) {
        detailRcId = parsePositiveBigIntId(line.responsibilityCenterId, 'Detail RC ID');
      }

      await tx.pettyCashVoucherDetail.create({
        data: {
          voucherId,
          companyId,
          branchUnitId,
          lineNumber,
          date: line.date || line.itemDate ? new Date(line.date ?? line.itemDate!) : null,
          partyId: detailParty?.id ?? null,
          partyCodeSnapshot: detailParty?.partyCodeNo ?? line.partyCodeSnapshot ?? line.supplierCode ?? null,
          partyNameSnapshot: detailParty?.partyName ?? line.partyNameSnapshot ?? line.supplierName ?? null,
          particulars: cleanOptional(line.particulars) ?? undefined,
          expenseTypeId: expenseType?.id ?? null,
          expenseTypeSnapshot: expenseType?.name ?? null,
          expenseAccountId: expenseType?.expenseCoaId ?? null,
          accountCodeSnapshot: expenseType?.expenseCoa?.accountCode ?? null,
          accountTitleSnapshot: expenseType?.expenseCoa?.accountTitle ?? null,
          grossAmount,
          netAmount,
          netPayableAmount,
          vatType: cleanOptional(line.vatType) ?? undefined,
          vatPercent: line.vatPercent ?? 0,
          vatAmount,
          ewtCode: cleanOptional(line.ewtCode) ?? undefined,
          ewtPercent: line.ewtPercent ?? 0,
          ewtAmount,
          responsibilityCenterId: detailRcId,
          responsibilityCenterCodeSnapshot: cleanOptional(line.responsibilityCenterCodeSnapshot ?? line.responsibilityCenterCode) ?? undefined,
          responsibilityCenterSnapshot: cleanOptional(line.responsibilityCenterSnapshot ?? line.responsibilityCenter) ?? undefined,
        },
      });
    }
  }

  private async getReplenishmentConsumedAmounts(sources: Array<{ id: string; transactionNo: string }>, companyId: number) {
    const consumed = {
      disburse: new Map<string, number>(),
      gross: new Map<string, number>(),
    };
    if (sources.length === 0) {
      return consumed;
    }

    const sourceIdByReference = new Map<string, string>();
    for (const source of sources) {
      sourceIdByReference.set(source.id, source.id);
      sourceIdByReference.set(formatPettyCashVoucherReference(source.transactionNo), source.id);
      sourceIdByReference.set(source.transactionNo, source.id);
    }

    const details = await this.prisma.pettyCashReplenishmentDetail.findMany({
      where: {
        companyId,
        pettyCashNo: { in: [...sourceIdByReference.keys()] },
        replenishment: {
          deletedAt: null,
          status: {
            in: [PettyCashReplenishmentStatus.DRAFT, PettyCashReplenishmentStatus.FOR_APPROVAL, PettyCashReplenishmentStatus.SAVED],
          },
        },
      },
      select: { amount: true, netPayableAmount: true, pettyCashNo: true },
    });

    for (const detail of details) {
      const reference = cleanOptional(detail.pettyCashNo);
      if (!reference) {
        continue;
      }

      const sourceId = sourceIdByReference.get(reference);
      if (!sourceId) {
        continue;
      }

      consumed.gross.set(sourceId, roundMoney((consumed.gross.get(sourceId) ?? 0) + Number(detail.amount || 0)));
      consumed.disburse.set(sourceId, roundMoney((consumed.disburse.get(sourceId) ?? 0) + Number(detail.netPayableAmount || detail.amount || 0)));
    }

    return consumed;
  }

  private async assertStatusChangeAllowedWhenUsed(companyId: number, recordId: bigint, transactionNo: string, targetStatus: PettyCashVoucherStatus) {
    if (!ProtectedPettyCashVoucherStatuses.includes(targetStatus)) {
      return;
    }

    const references = [recordId.toString(), formatPettyCashVoucherReference(transactionNo), transactionNo];
    const usage = await this.prisma.pettyCashReplenishmentDetail.findFirst({
      where: {
        companyId,
        pettyCashNo: { in: references },
        replenishment: {
          deletedAt: null,
          status: { in: ActivePettyCashReplenishmentStatuses },
        },
      },
      select: { id: true },
    });

    if (usage) {
      throw new BadRequestException(`Cannot change PettyCashVoucher ${transactionNo} because it is already used in a Petty Cash Replenishment.`);
    }
  }

  private async getReplenishmentConsumedDetailAmounts(sources: Array<{ id: string; transactionNo: string }>, companyId: number) {
    const consumed = new Map<string, { gross: number; disburse: number }>();
    if (sources.length === 0) {
      return consumed;
    }

    const sourceIdByReference = new Map<string, string>();
    for (const source of sources) {
      sourceIdByReference.set(source.id, source.id);
      sourceIdByReference.set(formatPettyCashVoucherReference(source.transactionNo), source.id);
      sourceIdByReference.set(source.transactionNo, source.id);
    }

    const details = await this.prisma.pettyCashReplenishmentDetail.findMany({
      where: {
        companyId,
        pettyCashNo: { in: [...sourceIdByReference.keys()] },
        replenishment: {
          deletedAt: null,
          status: {
            in: [PettyCashReplenishmentStatus.DRAFT, PettyCashReplenishmentStatus.FOR_APPROVAL, PettyCashReplenishmentStatus.SAVED],
          },
        },
      },
      select: {
        amount: true,
        netPayableAmount: true,
        pettyCashNo: true,
        supplierCodeSnapshot: true,
        supplierNameSnapshot: true,
      },
    });

    for (const detail of details) {
      const reference = cleanOptional(detail.pettyCashNo);
      if (!reference) {
        continue;
      }

      const sourceId = sourceIdByReference.get(reference);
      if (!sourceId) {
        continue;
      }

      const key = getPettyCashVoucherDetailConsumptionKey(sourceId, detail.supplierCodeSnapshot, detail.supplierNameSnapshot);
      const current = consumed.get(key) ?? { gross: 0, disburse: 0 };
      consumed.set(key, {
        gross: roundMoney(current.gross + Number(detail.amount || 0)),
        disburse: roundMoney(current.disburse + Number(detail.netPayableAmount || detail.amount || 0)),
      });
    }

    return consumed;
  }

  private isSubmittedStatus(status: PettyCashVoucherStatus) {
    return status === PettyCashVoucherStatus.FOR_APPROVAL || status === PettyCashVoucherStatus.SAVED;
  }

  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: PettyCashVoucherStatus) {
    if (requestedStatus !== PettyCashVoucherStatus.FOR_APPROVAL) {
      return requestedStatus;
    }

    const workflow = await this.prisma.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope: PettyCashVoucherModuleCode,
        status: 'Active',
        approverSetup: {
          status: 'Active',
          approvers: {
            some: {},
          },
        },
      },
      select: {
        id: true,
      },
    });

    return workflow ? PettyCashVoucherStatus.FOR_APPROVAL : PettyCashVoucherStatus.SAVED;
  }

  private getPostedAuditData(status: PettyCashVoucherStatus, userId: number) {
    if (status !== PettyCashVoucherStatus.SAVED) {
      return {};
    }

    const now = new Date();

    return {
      approvedAt: now,
      approvedByUserId: userId,
      postedAt: now,
      postedByUserId: userId,
    };
  }

  private assertPettyCashVoucherReady(record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      partyNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) {
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a party before submitting this Petty Cash Voucher.');
    }
    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter a gross amount greater than zero before submitting this Petty Cash Voucher.');
    }

    const details = record.details ?? [];
    const validDetails = details.filter((detail) => detail.partyNameSnapshot?.trim() && Number(detail.grossAmount) > 0);
    if (validDetails.length === 0) {
      throw new BadRequestException('Add at least one detail row with a supplier and non-zero gross amount before submitting this Petty Cash Voucher.');
    }
  }

  private buildListWhere(companyId: number, branchUnitId: number | null, query: GetPettyCashVoucherListQueryDto): Prisma.PettyCashVoucherWhereInput {
    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      deletedAt: null,
    };

    if (branchUnitId !== null) {
      where.branchUnitId = branchUnitId;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.partyCode) {
      where.partyCodeSnapshot = { contains: query.partyCode, mode: 'insensitive' };
    }

    if (query.startDate || query.endDate) {
      where.documentDate = {};
      if (query.startDate) {
        where.documentDate.gte = new Date(query.startDate);
      }
      if (query.endDate) {
        where.documentDate.lte = new Date(query.endDate);
      }
    }

    if (query.amountFrom !== undefined || query.amountTo !== undefined) {
      where.amount = {};
      if (query.amountFrom !== undefined) {
        where.amount.gte = query.amountFrom;
      }
      if (query.amountTo !== undefined) {
        where.amount.lte = query.amountTo;
      }
    }

    if (query.search && query.search.trim()) {
      const search = query.search.trim();
      where.OR = [
        { transactionNo: { contains: search, mode: 'insensitive' } },
        { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
        { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { remarks: { contains: search, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  private buildOrderBy(query: GetPettyCashVoucherListQueryDto): Prisma.PettyCashVoucherOrderByWithRelationInput[] {
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';
    const sortBy = query.sortBy ?? 'createdAt';

    switch (sortBy) {
      case 'transactionNo':
      case 'voucherNo':
        return [{ transactionNo: sortOrder }, { id: 'desc' }];
      case 'documentDate':
        return [{ documentDate: sortOrder }, { id: 'desc' }];
      case 'partyName':
      case 'partyNameSnapshot':
        return [{ partyNameSnapshot: sortOrder }, { id: 'desc' }];
      case 'amount':
        return [{ amount: sortOrder }, { id: 'desc' }];
      case 'status':
        return [{ status: sortOrder }, { id: 'desc' }];
      default:
        return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
  }

  private async resolveReferences(companyId: number, dto: CreatePettyCashVoucherDto) {
    let party: PartyWithAddresses | null = null;
    let project: ProjectMaintenance | null = null;
    let responsibilityCenter: ResponsibilityCenter | null = null;

    if (dto.partyId) {
      const partyId = parsePositiveBigIntId(dto.partyId, 'Party ID');
      party = await this.prisma.party.findFirst({
        where: { id: partyId, companyId, deletedAt: null },
        include: { addresses: true },
      });
    } else if (dto.partyCode) {
      party = await this.prisma.party.findFirst({
        where: { partyCodeNo: dto.partyCode, companyId, deletedAt: null },
        include: { addresses: true },
      });
    }

    if (dto.projectId) {
      project = await this.prisma.projectMaintenance.findFirst({
        where: { id: parsePositiveBigIntId(dto.projectId, 'Project ID'), companyId, deletedAt: null },
      });
      if (!project) throw new BadRequestException('Project ID does not belong to this company or is inactive.');
    } else if (dto.projectCode) {
      project = await this.prisma.projectMaintenance.findFirst({
        where: { projectCode: dto.projectCode, companyId, deletedAt: null },
      });
      if (!project) throw new BadRequestException('Project code was not found for this company.');
    }

    if (dto.responsibilityCenterId) {
      const rcId = parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID');
      responsibilityCenter = await this.prisma.responsibilityCenter.findFirst({
        where: { id: rcId, companyId, deletedAt: null },
      });
    } else if (dto.responsibilityCenterCode) {
      responsibilityCenter = await this.prisma.responsibilityCenter.findFirst({
        where: { code: dto.responsibilityCenterCode, companyId, deletedAt: null },
      });
    }

    return { party, project, responsibilityCenter };
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number): Promise<number> {
    const unit = await this.prisma.companyUnit.findFirst({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    });
    if (!unit) {
      throw new BadRequestException('Select an active branch.');
    }

    return unit.id;
  }
}

export function formatPettyCashVoucherReference(transactionNo: string) {
  return `PCV:${transactionNo.trim()}`;
}
