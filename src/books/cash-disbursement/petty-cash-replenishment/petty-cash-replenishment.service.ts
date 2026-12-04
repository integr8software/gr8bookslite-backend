import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  FundClassification,
  CashVoucherStatus,
  DisbursementVoucherStatus,
  Party,
  PartyAddress,
  PettyCashVoucherStatus,
  PettyCashReplenishmentStatus,
  Prisma,
  ProjectMaintenance,
  ResponsibilityCenter,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { stringifyAuditMetadataValue } from '../../../common/utils/audit-metadata.util';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { roundMoney } from '../../../common/utils/money.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { FundLifecycleSyncService, type SpendingFundSnapshot } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTaxId } from '../../../common/utils/tax.util';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePettyCashReplenishmentDto } from './dto/create-petty-cash-replenishment.dto';
import { GetPettyCashReplenishmentListQueryDto } from './dto/get-petty-cash-replenishment-list-query.dto';
import { PettyCashReplenishmentDetailDto } from './dto/petty-cash-replenishment-detail.dto';
import { UpdatePettyCashReplenishmentDto } from './dto/update-petty-cash-replenishment.dto';
import { UpdatePettyCashReplenishmentStatusDto } from './dto/update-petty-cash-replenishment-status.dto';
import { PettyCashReplenishmentMapper } from './mappers/petty-cash-replenishment.mapper';
import { PettyCashReplenishmentInclude } from './prisma/petty-cash-replenishment.include';
import {
  assertOpeningSettlementLines,
  FundVoucherJournalReferenceTypes,
  historicalLineAccount,
  withExpenseRecognition,
} from '../../maintenance/fund-maintenance/utils/fund-opening-settlement.util';

export { PettyCashReplenishmentCopySourceLabel } from './copy-from/petty-cash-replenishment-copy-source.service';

export const PettyCashReplenishmentModuleCode = 'PCR';

type PartyWithAddresses = Party & { addresses: PartyAddress[] };
type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

// A Closed (paid and received) replenishment keeps consuming its vouchers; only cancelled or disapproved ones release them.
const ActivePettyCashReplenishmentStatuses = [
  PettyCashReplenishmentStatus.DRAFT,
  PettyCashReplenishmentStatus.FOR_APPROVAL,
  PettyCashReplenishmentStatus.APPROVED,
  PettyCashReplenishmentStatus.CLOSED,
];
const ProtectedPettyCashReplenishmentStatuses: PettyCashReplenishmentStatus[] = [
  PettyCashReplenishmentStatus.DRAFT,
  PettyCashReplenishmentStatus.FOR_APPROVAL,
  PettyCashReplenishmentStatus.APPROVED,
  PettyCashReplenishmentStatus.CANCELLED,
];

/** A replenishment belongs to one fund; its party is always the fund custodian (decision 2026-11-28). */
function toReplenishmentFundData(fund: SpendingFundSnapshot | null) {
  if (!fund) return { fundId: null, fundCodeSnapshot: null, fundNameSnapshot: null };
  return {
    fundId: fund.fundId,
    fundCodeSnapshot: fund.fundCodeSnapshot,
    fundNameSnapshot: fund.fundNameSnapshot,
    partyId: fund.custodianPartyId,
    partyCodeSnapshot: fund.custodianCodeSnapshot,
    partyNameSnapshot: fund.custodianNameSnapshot,
  };
}

@Injectable()
export class PettyCashReplenishmentService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly fundLifecycle: FundLifecycleSyncService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetPettyCashReplenishmentListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view PettyCashReplenishment records.',
    );
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, branchUnitId, query);
    const orderBy = this.buildOrderBy(query);

    const [records, total] = await Promise.all([
      this.prisma.pettyCashReplenishment.findMany({
        where,
        include: PettyCashReplenishmentInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.pettyCashReplenishment.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      items: records.map((record) => PettyCashReplenishmentMapper.toResponseDto(record)),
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
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view PettyCashReplenishment records.',
    );

    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const record = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashReplenishmentInclude,
    });

    if (!record) {
      throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    }

    return PettyCashReplenishmentMapper.toResponseDto(record);
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const record = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: PettyCashReplenishmentModuleCode,
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const record = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    return getAuditTrail(this.core, {
      companyId,
      entityType: ['PettyCashReplenishment', 'Transaction:PCR'],
      entityId: recordId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const record = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Petty Cash Replenishment ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Petty cash replenishment view recorded.' };
  }

  async findAuditTrail(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view PettyCashReplenishment records.',
    );
    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const record = await this.prisma.pettyCashReplenishment.findFirst({ where: { id: recordId, companyId }, select: { id: true } });
    if (!record) throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);

    const logs = await this.core.findManyAuditLogs({
      where: { companyId, entityType: { in: ['PettyCashReplenishment', 'Transaction:PCR'] }, entityId: recordId.toString() },
      include: { actorUser: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return logs.map((log) => ({
      action: log.action,
      label:
        typeof log.metadata === 'object' && log.metadata !== null && 'label' in log.metadata ? stringifyAuditMetadataValue(log.metadata.label) : log.action,
      referenceNo:
        typeof log.metadata === 'object' && log.metadata !== null && 'referenceNo' in log.metadata ? stringifyAuditMetadataValue(log.metadata.referenceNo) : '',
      actor: log.actorUser?.name || 'System',
      createdAt: log.createdAt,
      remarks: typeof log.metadata === 'object' && log.metadata !== null && 'remarks' in log.metadata ? stringifyAuditMetadataValue(log.metadata.remarks) : '',
    }));
  }

  async create(user: AuthUser, dto: CreatePettyCashReplenishmentDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.CREATE,
      'You do not have permission to create PettyCashReplenishment records.',
    );

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const resolvedReferences = await this.resolveReferences(companyId, dto);

    const result = await this.prisma.$transaction(async (tx) => {
      const inputNo = cleanOptional(dto.transactionNo);
      let calculatedAmount = dto.amount ?? 0;
      if (dto.details && dto.details.length > 0) {
        calculatedAmount = dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? detail.grossAmount ?? 0), 0);
      }
      const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? PettyCashReplenishmentStatus.DRAFT, calculatedAmount);
      const temporaryTransactionNo =
        targetStatus !== PettyCashReplenishmentStatus.APPROVED
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: PettyCashReplenishmentModuleCode },
              this.core.numberingReferences(),
            )
          : null;
      const assignedNo =
        targetStatus === PettyCashReplenishmentStatus.APPROVED
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: PettyCashReplenishmentModuleCode,
                requestedTransactionNumber: inputNo,
                isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value),
              },
              this.core.numberingReferences(),
            )
          : await resolveUnissuedTransactionNumber(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: PettyCashReplenishmentModuleCode,
                requestedTransactionNumber: inputNo,
                temporaryTransactionNumber: temporaryTransactionNo!,
                isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value),
              },
              this.core.numberingReferences(),
            );

      const existing = await tx.pettyCashReplenishment.findFirst({
        where: { companyId, transactionNo: assignedNo, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException(`PettyCashReplenishment number "${assignedNo}" already exists.`);
      }

      const currencyCode = cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? 'PHP';
      const fundIdText = dto.fundId;
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.PETTY_CASH,
            branchUnitId: branchUnitId,
            currencyCode,
            isReplenishment: true,
          })
        : null;

      this.assertUniquePettyCashVoucherNumbers(dto.details);
      await this.validatePettyCashSourceDetails(tx, {
        branchUnitId,
        companyId,
        currencyCode,
        fundId: fund?.fundId ?? null,
        details: dto.details,
      });

      const created = await tx.pettyCashReplenishment.create({
        data: {
          companyId,
          branchUnitId,
          transactionNo: assignedNo,
          temporaryTransactionNo,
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
          ...toReplenishmentFundData(fund),
          status: targetStatus,
          createdByUserId: user.id,
          ...this.getPostedAuditData(targetStatus, user.id),
        },
      });

      if (dto.details && dto.details.length > 0) {
        await this.createDetails(tx, companyId, branchUnitId, created.id, dto.details);
      }

      const reloaded = await tx.pettyCashReplenishment.findUniqueOrThrow({
        where: { id: created.id },
        include: PettyCashReplenishmentInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashReplenishmentReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'CREATE',
        `Petty Cash Replenishment ${reloaded.transactionNo} was created${targetStatus === PettyCashReplenishmentStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: reloaded.status },
        tx,
      );
      // A save straight to Approved opens a pending replenishment: refresh the fund snapshot as updateStatus does.
      if (reloaded.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, reloaded.fundId, `PCR ${reloaded.transactionNo}`);

      return PettyCashReplenishmentMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashReplenishmentModuleCode, result.status);
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdatePettyCashReplenishmentDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.UPDATE,
      'You do not have permission to update PettyCashReplenishment records.',
    );

    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const existing = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashReplenishmentInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    }

    if (existing.status !== PettyCashReplenishmentStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a PettyCashReplenishment in ${existing.status} status.`);
    }

    if (dto.status !== undefined && dto.status !== existing.status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, dto.status);
    }

    const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;

    const resolvedReferences = await this.resolveReferences(companyId, dto as CreatePettyCashReplenishmentDto);

    const result = await this.prisma.$transaction(async (tx) => {
      const currencyCode =
        dto.currencyCode || dto.currency ? (cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? existing.currencyCode) : existing.currencyCode;
      // The fund is re-validated on every save: its status, branch or currency may have changed.
      const fundIdText = dto.fundId !== undefined ? dto.fundId : existing.fundId?.toString();
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.PETTY_CASH,
            branchUnitId: branchUnitId ?? null,
            currencyCode,
            isReplenishment: true,
          })
        : null;

      let calculatedAmount = dto.amount !== undefined ? dto.amount : Number(existing.amount);
      if (dto.details && dto.details.length > 0) {
        calculatedAmount = dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? detail.grossAmount ?? 0), 0);
      }
      const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? existing.status, calculatedAmount);
      const temporaryTransactionNo =
        targetStatus !== PettyCashReplenishmentStatus.APPROVED
          ? (existing.temporaryTransactionNo ??
            (await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
                companyId,
                moduleCode: PettyCashReplenishmentModuleCode,
              },
              this.core.numberingReferences(),
            )))
          : null;
      const numberingBranchUnitId = branchUnitId ?? (await this.resolveBranchUnitId(companyId));
      // A still-unissued record keeps its MANUAL number; a re-opened issued record falls back to its new temporary ID.
      const requestedTransactionNo = dto.transactionNo ?? (existing.temporaryTransactionNo ? existing.transactionNo : null);
      const isIssued = (value: string) => this.isTransactionNoIssued(tx, companyId, value, recordId);
      const assignedTransactionNo =
        targetStatus === PettyCashReplenishmentStatus.APPROVED && existing.temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: numberingBranchUnitId,
                companyId,
                moduleCode: PettyCashReplenishmentModuleCode,
                requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, requestedTransactionNo),
                isIssued,
              },
              this.core.numberingReferences(),
            )
          : targetStatus === PettyCashReplenishmentStatus.APPROVED
            ? existing.transactionNo
            : await resolveUnissuedTransactionNumber(
                tx,
                {
                  branchUnitId: numberingBranchUnitId,
                  companyId,
                  moduleCode: PettyCashReplenishmentModuleCode,
                  requestedTransactionNumber: requestedTransactionNo,
                  temporaryTransactionNumber: temporaryTransactionNo!,
                  isIssued,
                },
                this.core.numberingReferences(),
              );
      this.assertUniquePettyCashVoucherNumbers(dto.details);
      await this.validatePettyCashSourceDetails(tx, {
        branchUnitId,
        companyId,
        currencyCode,
        fundId: fund?.fundId ?? null,
        currentTargetId: recordId,
        // A header-only save re-checks the stored lines against the (possibly changed) fund, branch and currency.
        details: dto.details ?? this.toStoredSourceDetails(existing.details),
      });

      await tx.pettyCashReplenishment.update({
        where: { id: recordId },
        data: {
          branchUnitId,
          transactionNo: assignedTransactionNo,
          temporaryTransactionNo,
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
          projectId: dto.projectId !== undefined ? (resolvedReferences.project?.id ?? null) : existing.projectId,
          projectCodeSnapshot: dto.projectId !== undefined ? (resolvedReferences.project?.projectCode ?? null) : existing.projectCodeSnapshot,
          projectNameSnapshot: dto.projectId !== undefined ? (resolvedReferences.project?.projectName ?? null) : existing.projectNameSnapshot,
          currencyCode,
          exchangeRate: dto.exchangeRate ?? existing.exchangeRate,
          amount: calculatedAmount,
          remarks: dto.remarks !== undefined ? (cleanOptional(dto.remarks) ?? undefined) : (existing.remarks ?? undefined),
          ...toReplenishmentFundData(fund),
          status: targetStatus,
          updatedByUserId: user.id,
          ...(existing.status !== PettyCashReplenishmentStatus.APPROVED ? this.getPostedAuditData(targetStatus, user.id) : {}),
        },
      });

      if (dto.details !== undefined) {
        await tx.pettyCashReplenishmentDetail.deleteMany({ where: { replenishmentId: recordId } });
        if (dto.details.length > 0) {
          await this.createDetails(tx, companyId, branchUnitId, recordId, dto.details);
        }
      }

      const reloaded = await tx.pettyCashReplenishment.findUniqueOrThrow({
        where: { id: recordId },
        include: PettyCashReplenishmentInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashReplenishmentReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'UPDATE',
        `Petty Cash Replenishment ${reloaded.transactionNo} was saved.`,
        { fromStatus: existing.status, status: reloaded.status },
        tx,
      );
      // Refresh both funds when the replenishment moved to another fund.
      for (const fundId of new Set([existing.fundId, reloaded.fundId].filter((value) => value !== null).map(String)))
        await this.fundLifecycle.syncFund(tx, user, companyId, BigInt(fundId), `PCR ${reloaded.transactionNo}`);

      return PettyCashReplenishmentMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashReplenishmentModuleCode, result.status);
    return result;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePettyCashReplenishmentStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const requestedStatus = dto.status;
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      requestedStatus === PettyCashReplenishmentStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change PettyCashReplenishment status.',
    );
    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const existing = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashReplenishmentInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    }
    const isUncancel = existing.status === PettyCashReplenishmentStatus.CANCELLED;
    if (isUncancel) {
      ensureModuleAction(
        user,
        companyId,
        PettyCashReplenishmentModuleCode,
        PermissionAction.UNCANCEL,
        'You do not have permission to uncancel Petty Cash Replenishment records.',
      );
    }

    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, existing.amount);
    if (existing.status === targetStatus) return PettyCashReplenishmentMapper.toResponseDto(existing);
    assertTransactionStatusChange(existing, targetStatus);
    await this.assertNotDecidedOutsideApproval(companyId, existing, targetStatus);

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertPettyCashReplenishmentReady(existing);
    }

    const now = new Date();
    const statusData: Prisma.PettyCashReplenishmentUncheckedUpdateInput = {
      status: targetStatus,
      updatedByUserId: user.id,
    };
    if (existing.status === PettyCashReplenishmentStatus.APPROVED && targetStatus !== PettyCashReplenishmentStatus.APPROVED) {
      statusData.postedByUserId = null;
      statusData.postedAt = null;
    }
    // Uncancel returns the replenishment to Draft so it must be approved again.
    if (existing.status === PettyCashReplenishmentStatus.CANCELLED && targetStatus === PettyCashReplenishmentStatus.DRAFT) {
      statusData.cancelledByUserId = null;
      statusData.cancelledAt = null;
      statusData.approvedByUserId = null;
      statusData.approvedAt = null;
    }
    if (targetStatus === PettyCashReplenishmentStatus.APPROVED) {
      statusData.approvedByUserId = user.id;
      statusData.approvedAt = now;
    } else if (targetStatus === PettyCashReplenishmentStatus.DISAPPROVED) {
      statusData.disapprovedByUserId = user.id;
      statusData.disapprovedAt = now;
    } else if (targetStatus === PettyCashReplenishmentStatus.CANCELLED) {
      statusData.cancelledByUserId = user.id;
      statusData.cancelledAt = now;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Same lock a CV/DV takes when it copies this replenishment, so "used by" cannot change underneath us.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.pettyCashReplenishment.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.pettyCashReplenishment.findUniqueOrThrow({ where: { id: recordId }, select: { status: true } });
      if (latest.status !== existing.status) throw new ConflictException(`Petty Cash Replenishment ${existing.transactionNo} changed. Refresh and try again.`);
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus, tx);
      // Submitting or uncancelling holds the source vouchers again: re-check them (and the fund) under their locks.
      if (isUncancel || this.isSubmittedStatus(targetStatus)) {
        try {
          const fund = existing.fundId
            ? await this.fundLifecycle.resolveSpendingFund(tx, {
                companyId,
                fundId: existing.fundId,
                classification: FundClassification.PETTY_CASH,
                branchUnitId: existing.branchUnitId,
                currencyCode: existing.currencyCode,
                isReplenishment: true,
              })
            : null;
          await this.validatePettyCashSourceDetails(tx, {
            branchUnitId: existing.branchUnitId,
            companyId,
            currencyCode: existing.currencyCode,
            fundId: fund?.fundId ?? null,
            currentTargetId: recordId,
            details: this.toStoredSourceDetails(existing.details),
          });
        } catch (error) {
          if (isUncancel && error instanceof BadRequestException) {
            throw new BadRequestException(`Cannot uncancel ${existing.transactionNo}: ${error.message}`);
          }
          throw error;
        }
      }
      if (targetStatus === PettyCashReplenishmentStatus.APPROVED && existing.temporaryTransactionNo) {
        statusData.transactionNo = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: PettyCashReplenishmentModuleCode,
            requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, existing.transactionNo),
            isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value, recordId),
          },
          this.core.numberingReferences(),
        );
        statusData.temporaryTransactionNo = null;
      } else if (targetStatus !== PettyCashReplenishmentStatus.APPROVED && !existing.temporaryTransactionNo) {
        const temporaryTransactionNo = await generateTemporaryTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: PettyCashReplenishmentModuleCode,
          },
          this.core.numberingReferences(),
        );
        statusData.transactionNo = temporaryTransactionNo;
        statusData.temporaryTransactionNo = temporaryTransactionNo;
      }

      const updatedRecord = await tx.pettyCashReplenishment.update({
        where: { id: recordId },
        data: statusData,
        include: PettyCashReplenishmentInclude,
      });

      await this.writeAuditEvent(
        user,
        companyId,
        updatedRecord.id,
        updatedRecord.transactionNo,
        'STATUS_CHANGE',
        `Petty Cash Replenishment ${updatedRecord.transactionNo} status changed from ${existing.status} to ${updatedRecord.status}.`,
        { fromStatus: existing.status, status: updatedRecord.status },
        tx,
      );
      // Pending replenishment on the fund snapshot follows the approval and cancellation of replenishments.
      if (updatedRecord.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, updatedRecord.fundId, `PCR ${updatedRecord.transactionNo}`);

      return updatedRecord;
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashReplenishmentModuleCode, updated.status);

    return PettyCashReplenishmentMapper.toResponseDto(updated);
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.CANCEL,
      'You do not have permission to cancel/delete PettyCashReplenishment records.',
    );

    const recordId = parsePositiveBigIntId(id, 'PettyCashReplenishment ID');
    const existing = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashReplenishment #${id} not found.`);
    }

    assertDraftCanBeDeleted(existing);
    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, PettyCashReplenishmentStatus.CANCELLED);

    if (existing.status === PettyCashReplenishmentStatus.APPROVED) {
      throw new BadRequestException('Cannot delete a posted record.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.pettyCashReplenishment.update({
        where: { id: recordId },
        data: { deletedAt: new Date(), updatedByUserId: user.id },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Petty Cash Replenishment ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { success: true, message: `PettyCashReplenishment #${id} deleted successfully.` };
  }

  private isSubmittedStatus(status: PettyCashReplenishmentStatus) {
    return status === PettyCashReplenishmentStatus.FOR_APPROVAL || status === PettyCashReplenishmentStatus.APPROVED;
  }

  /** Submitting (For Approval or Approved) follows the approval rule matching the amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: PettyCashReplenishmentStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== PettyCashReplenishmentStatus.FOR_APPROVAL && requestedStatus !== PettyCashReplenishmentStatus.APPROVED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, PettyCashReplenishmentModuleCode, amount);
    return path.length ? PettyCashReplenishmentStatus.FOR_APPROVAL : PettyCashReplenishmentStatus.APPROVED;
  }

  private getPostedAuditData(status: PettyCashReplenishmentStatus, userId: number) {
    if (status !== PettyCashReplenishmentStatus.APPROVED) {
      return {};
    }

    const now = new Date();

    return {
      approvedAt: now,
      approvedByUserId: userId,
    };
  }

  private assertPettyCashReplenishmentReady(record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) {
    if (!record.fundId) throw new BadRequestException('Select the Petty Cash Fund this replenishment restores.');
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a party before submitting this Petty Cash Replenishment.');
    }
    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter a gross amount greater than zero before submitting this Petty Cash Replenishment.');
    }

    const details = record.details ?? [];
    const validDetails = details.filter((detail) => detail.supplierNameSnapshot?.trim() && Number(detail.grossAmount) > 0);
    if (validDetails.length === 0) {
      throw new BadRequestException('Add at least one detail row with an employee and non-zero gross amount before submitting this Petty Cash Replenishment.');
    }
  }

  /** Saved lines in the shape the source validation reads (it keys on the voucher number and the amounts). */
  private toStoredSourceDetails(
    details: Array<{ pettyCashNo: string | null; grossAmount: Prisma.Decimal; netPayableAmount: Prisma.Decimal }>,
  ): PettyCashReplenishmentDetailDto[] {
    return details.map((detail) => ({
      pettyCashNo: detail.pettyCashNo ?? undefined,
      grossAmount: Number(detail.grossAmount),
      netPayableAmount: Number(detail.netPayableAmount),
    }));
  }

  /** Approve and Disapprove of a submitted replenishment belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { status: PettyCashReplenishmentStatus; transactionNo: string },
    targetStatus: PettyCashReplenishmentStatus,
  ) {
    if (current.status !== PettyCashReplenishmentStatus.FOR_APPROVAL) return;
    if (targetStatus !== PettyCashReplenishmentStatus.APPROVED && targetStatus !== PettyCashReplenishmentStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: PettyCashReplenishmentModuleCode, referenceNo: current.transactionNo },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this Petty Cash Replenishment through Approval Management.');
  }

  private assertUniquePettyCashVoucherNumbers(details: PettyCashReplenishmentDetailDto[] = []) {
    void details;
  }

  private async createDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    replenishmentId: bigint,
    details: PettyCashReplenishmentDetailDto[],
  ) {
    const pettyCashNumbers = Array.from(
      new Set(
        details.map((line) => cleanOptional(line.pettyCashNo ?? line.voucherNo)?.replace(/^PCV:/i, '')).filter((value): value is string => Boolean(value)),
      ),
    );
    const sourceVouchers = pettyCashNumbers.length
      ? await tx.pettyCashVoucher.findMany({
          where: {
            companyId,
            deletedAt: null,
            transactionNo: { in: pettyCashNumbers },
          },
          select: {
            id: true,
            transactionNo: true,
            partyId: true,
            partyCodeSnapshot: true,
            partyNameSnapshot: true,
            openingSource: true,
            fund: { select: { fundAccount: { select: { id: true, accountCode: true, accountTitle: true } } } },
          },
        })
      : [];
    const recognizedVouchers = await withExpenseRecognition(tx, FundVoucherJournalReferenceTypes.PCV, sourceVouchers);
    const historicalAccountByNumber = new Map(recognizedVouchers.map((voucher) => [voucher.transactionNo, historicalLineAccount(voucher)]));
    const custodianByPettyCashNumber = new Map(
      sourceVouchers.map((voucher) => [
        voucher.transactionNo,
        {
          voucherId: voucher.id,
          code: voucher.partyCodeSnapshot,
          partyId: voucher.partyId,
          name: voucher.partyNameSnapshot,
        },
      ]),
    );

    for (let i = 0; i < details.length; i++) {
      const line = details[i];
      const lineNumber = line.lineNumber ?? i + 1;
      const pettyCashNo = cleanOptional(line.pettyCashNo ?? line.voucherNo);
      const sourceCustodian = pettyCashNo ? custodianByPettyCashNumber.get(pettyCashNo.replace(/^PCV:/i, '')) : undefined;
      const historicalAccount = pettyCashNo ? historicalAccountByNumber.get(pettyCashNo.replace(/^PCV:/i, '')) : null;
      const grossAmount = line.grossAmount ?? line.netPayableAmount ?? 0;
      const vatAmount = line.vatAmount ?? 0;
      const atcAmount = line.atcAmount ?? 0;
      const netOfVatAmount = line.netOfVatAmount ?? grossAmount - vatAmount;
      const netPayableAmount = line.netPayableAmount ?? grossAmount - atcAmount;
      const custodianCode = sourceCustodian?.code ?? cleanOptional(line.custodianCodeSnapshot ?? line.custodianCode);
      const supplierCode = cleanOptional(line.supplierCodeSnapshot ?? line.supplierCode);
      const custodianPartyId = line.custodianPartyId ? parsePositiveBigIntId(line.custodianPartyId, 'Custodian Party ID') : sourceCustodian?.partyId;
      const supplierPartyId = line.supplierPartyId ? parsePositiveBigIntId(line.supplierPartyId, 'Supplier Party ID') : undefined;
      const custodianParty = custodianPartyId
        ? await tx.party.findFirst({ where: { id: custodianPartyId, companyId, deletedAt: null } })
        : custodianCode
          ? await tx.party.findFirst({ where: { partyCodeNo: custodianCode, companyId, deletedAt: null } })
          : null;
      const supplierParty = supplierPartyId
        ? await tx.party.findFirst({ where: { id: supplierPartyId, companyId, deletedAt: null } })
        : supplierCode
          ? await tx.party.findFirst({ where: { partyCodeNo: supplierCode, companyId, deletedAt: null } })
          : null;
      if (custodianPartyId && !custodianParty) throw new BadRequestException('Custodian Party ID does not belong to this company.');
      if (supplierPartyId && !supplierParty) throw new BadRequestException('Supplier Party ID does not belong to this company.');

      const selectedDisbursementTypeId = line.disbursementTypeId ? parsePositiveBigIntId(line.disbursementTypeId, 'Disbursement Type ID') : null;
      const disbursementTypeName = cleanOptional(line.disbursementType ?? line.disbursementTypeSnapshot);
      const disbursementType = selectedDisbursementTypeId
        ? await tx.defaultAccount.findFirst({
            where: { id: selectedDisbursementTypeId, companyId, type: 'EXPENSE', deletedAt: null },
            include: { expenseCoa: true },
          })
        : disbursementTypeName
          ? await tx.defaultAccount.findFirst({
              where: { name: disbursementTypeName, companyId, type: 'EXPENSE', deletedAt: null },
              include: { expenseCoa: true },
            })
          : null;
      if ((selectedDisbursementTypeId || disbursementTypeName) && !disbursementType)
        throw new BadRequestException('Disbursement Type does not belong to this company.');
      const isHistoricalAccount = historicalAccount && line.disbursementAccountId === historicalAccount.id.toString();
      if (line.disbursementAccountId && !isHistoricalAccount && disbursementType?.expenseCoaId?.toString() !== line.disbursementAccountId) {
        throw new BadRequestException('Disbursement Account ID does not match the selected Disbursement Type.');
      }

      let detailRcId: bigint | null = null;
      if (line.responsibilityCenterId) {
        detailRcId = parsePositiveBigIntId(line.responsibilityCenterId, 'Detail RC ID');
      }

      await tx.pettyCashReplenishmentDetail.create({
        data: {
          replenishmentId,
          companyId,
          branchUnitId,
          lineNumber,
          pettyCashDate: line.pettyCashDate ? new Date(line.pettyCashDate) : line.date ? new Date(line.date) : null,
          pettyCashNo: pettyCashNo ?? undefined,
          pettyCashVoucherId: sourceCustodian?.voucherId ?? null,
          custodianPartyId: custodianParty?.id ?? null,
          custodianCodeSnapshot: custodianParty?.partyCodeNo ?? custodianCode ?? undefined,
          custodianNameSnapshot:
            custodianParty?.partyName ?? sourceCustodian?.name ?? cleanOptional(line.custodianNameSnapshot ?? line.custodianName) ?? undefined,
          supplierPartyId: supplierParty?.id ?? null,
          supplierCodeSnapshot: supplierParty?.partyCodeNo ?? supplierCode ?? null,
          supplierNameSnapshot: supplierParty?.partyName ?? cleanOptional(line.supplierNameSnapshot ?? line.supplierName) ?? null,
          disbursementTypeId: disbursementType?.id ?? null,
          disbursementTypeSnapshot: disbursementType?.name ?? null,
          disbursementAccountId: historicalAccount?.id ?? disbursementType?.expenseCoaId ?? null,
          accountCodeSnapshot: historicalAccount?.accountCode ?? disbursementType?.expenseCoa?.accountCode ?? null,
          accountTitleSnapshot: historicalAccount?.accountTitle ?? disbursementType?.expenseCoa?.accountTitle ?? null,
          particulars: cleanOptional(line.particulars) ?? undefined,
          grossAmount,
          netOfVatAmount,
          vatTypeId: await resolveTaxId(tx, line.vatTypeId, line.vatType, { taxTypes: ['INPUT VAT'], label: 'VAT' }),
          vatPercent: line.vatPercent ?? 0,
          vatAmount,
          atcId: await resolveTaxId(tx, line.atcId, line.atcCode, { taxTypes: ['EWT'], label: 'ATC' }),
          atcTreatment: line.atcTreatment ?? 'None',
          atcRate: line.atcRate ?? 0,
          atcAmount,
          netPayableAmount,
          responsibilityCenterId: detailRcId,
          responsibilityCenterCodeSnapshot: cleanOptional(line.responsibilityCenterCodeSnapshot ?? line.responsibilityCenterCode) ?? undefined,
          responsibilityCenterSnapshot: cleanOptional(line.responsibilityCenterSnapshot ?? line.responsibilityCenter) ?? undefined,
        },
      });
    }
  }

  private async validatePettyCashSourceDetails(
    tx: Prisma.TransactionClient,
    input: {
      branchUnitId: number | null;
      companyId: number;
      currencyCode: string;
      currentTargetId?: bigint;
      /** Fund of the replenishment: every source voucher must be paid from it. */
      fundId: bigint | null;
      details?: PettyCashReplenishmentDetailDto[];
    },
  ) {
    const allocations = this.getPettyCashSourceDetailAmounts(input.details);
    if (allocations.length === 0) {
      return;
    }

    const pcvNos = allocations.map((allocation) => allocation.transactionNo);
    const pcvs =
      pcvNos.length > 0
        ? await tx.pettyCashVoucher.findMany({
            where: { companyId: input.companyId, deletedAt: null, transactionNo: { in: pcvNos } },
            select: {
              branchUnitId: true,
              currencyCode: true,
              details: { select: { netPayableAmount: true, grossAmount: true } },
              id: true,
              fundId: true,
              partyCodeSnapshot: true,
              partyId: true,
              releasedAt: true,
              status: true,
              transactionNo: true,
              openingSource: true,
            },
          })
        : [];

    // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
    await tx.pettyCashVoucher.updateMany({ where: { id: { in: pcvs.map((pcv) => pcv.id) } }, data: { updatedAt: new Date() } });
    assertOpeningSettlementLines(
      'PCV',
      (input.details ?? []).map((detail) => ({
        reference:
          cleanOptional(detail.pettyCashNo ?? detail.voucherNo)
            ?.replace(/^PCV:/i, '')
            .trim() || null,
        hasDisbursementType: Boolean(detail.disbursementTypeId || cleanOptional(detail.disbursementType ?? detail.disbursementTypeSnapshot)),
        vatAmount: detail.vatAmount ?? 0,
        atcAmount: detail.atcAmount ?? 0,
      })),
      await withExpenseRecognition(tx, FundVoucherJournalReferenceTypes.PCV, pcvs),
    );

    const pcvByNo = new Map(pcvs.map((record) => [record.transactionNo, record] as const));
    const consumedAmounts = await this.getPettyCashReplenishmentConsumedAmounts(
      tx,
      input.companyId,
      pcvs.map((record) => ({ id: record.id, source: 'PCV' as const, transactionNo: record.transactionNo })),
      input.currentTargetId,
    );

    for (const allocation of allocations) {
      const record = pcvByNo.get(allocation.transactionNo);
      const sourceSummary = record
        ? {
            branchUnitId: record.branchUnitId,
            currencyCode: record.currencyCode,
            netPayableAmount: roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount), 0)),
            grossAmount: roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0)),
            isAvailable: record.status === PettyCashVoucherStatus.APPROVED,
            fundId: record.fundId,
            releasedAt: record.releasedAt,
            partyCodeSnapshot: record.partyCodeSnapshot,
            partyId: record.partyId,
          }
        : null;
      if (!sourceSummary) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} was not found.`);
      }
      if (input.fundId && sourceSummary.fundId !== input.fundId) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} is paid from another fund.`);
      }
      // Only cash already handed out can be replenished.
      if (!sourceSummary.releasedAt) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} cash is not released yet.`);
      }
      if (input.branchUnitId && sourceSummary.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} belongs to a different branch.`);
      }
      if (sourceSummary.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} uses ${sourceSummary.currencyCode}, not ${input.currencyCode}.`);
      }

      const sourceGrossAmount = sourceSummary.grossAmount;
      const sourceDisburseAmount = sourceSummary.netPayableAmount;
      const consumed = consumedAmounts.get(`${allocation.source}:${allocation.transactionNo}`) ?? { grossAmount: 0, netPayableAmount: 0 };
      const availableGrossAmount = roundMoney(sourceGrossAmount - consumed.grossAmount);
      const availableAmount = roundMoney(sourceDisburseAmount - consumed.netPayableAmount);

      if (allocation.grossAmount > availableGrossAmount) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.netPayableAmount > availableAmount) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} only has ${availableAmount.toFixed(2)} disburse amount remaining.`);
      }
      if (!sourceSummary.isAvailable) {
        throw new BadRequestException(`${allocation.source} ${allocation.transactionNo} is not available for replenishment copying.`);
      }
    }
  }

  private getPettyCashSourceDetailAmounts(details: PettyCashReplenishmentDetailDto[] = []) {
    const amountsByReference = new Map<string, { netPayableAmount: number; grossAmount: number; source: 'PCV'; transactionNo: string }>();
    for (const detail of details) {
      // The screen sends the bare voucher number; the legacy `PCV:` prefix is still accepted. Every referenced line is validated.
      const reference = cleanOptional(detail.pettyCashNo ?? detail.voucherNo);
      if (!reference) {
        continue;
      }

      const source = 'PCV';
      const transactionNo = reference.replace(/^PCV:/i, '').trim();
      if (!transactionNo) {
        continue;
      }

      const key = `${source}:${transactionNo}`;
      const current = amountsByReference.get(key) ?? { netPayableAmount: 0, grossAmount: 0, source, transactionNo };
      amountsByReference.set(key, {
        ...current,
        grossAmount: roundMoney(current.grossAmount + Number(detail.grossAmount || 0)),
        netPayableAmount: roundMoney(current.netPayableAmount + Number(detail.netPayableAmount || detail.grossAmount || 0)),
      });
    }

    return [...amountsByReference.values()];
  }

  private async getPettyCashReplenishmentConsumedAmounts(
    tx: PrismaWriteClient,
    companyId: number,
    sources: Array<{ id: bigint; source: 'PCV'; transactionNo: string }>,
    currentTargetId?: bigint,
  ) {
    const consumed = new Map<string, { netPayableAmount: number; grossAmount: number }>();
    if (sources.length === 0) {
      return consumed;
    }

    const sourceKeyByReference = new Map<string, string>();
    for (const source of sources) {
      sourceKeyByReference.set(source.id.toString(), `${source.source}:${source.transactionNo}`);
    }

    const details = await tx.pettyCashReplenishmentDetail.findMany({
      where: {
        companyId,
        pettyCashVoucherId: { in: sources.map((source) => source.id) },
        replenishment: {
          deletedAt: null,
          status: { in: ActivePettyCashReplenishmentStatuses },
          ...(currentTargetId ? { id: { not: currentTargetId } } : {}),
        },
      },
      select: { grossAmount: true, netPayableAmount: true, pettyCashVoucherId: true },
    });

    for (const detail of details) {
      const sourceId = detail.pettyCashVoucherId?.toString();
      if (!sourceId) {
        continue;
      }
      const sourceKey = sourceKeyByReference.get(sourceId);
      if (!sourceKey) {
        continue;
      }
      const current = consumed.get(sourceKey) ?? { grossAmount: 0, netPayableAmount: 0 };
      consumed.set(sourceKey, {
        grossAmount: roundMoney(current.grossAmount + Number(detail.grossAmount || 0)),
        netPayableAmount: roundMoney(current.netPayableAmount + Number(detail.netPayableAmount || detail.grossAmount || 0)),
      });
    }

    return consumed;
  }

  private async assertStatusChangeAllowedWhenUsed(
    companyId: number,
    recordId: bigint,
    transactionNo: string,
    targetStatus: PettyCashReplenishmentStatus,
    client: PrismaWriteClient = this.prisma,
  ) {
    if (!ProtectedPettyCashReplenishmentStatuses.includes(targetStatus)) {
      return;
    }

    const [cashUsage, disbursementUsage] = await Promise.all([
      client.cashVoucherDetail.findFirst({
        where: {
          companyId,
          pettyCashReplenishmentId: recordId,
          voucher: {
            deletedAt: null,
            status: { not: CashVoucherStatus.CANCELLED },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
      client.disbursementVoucherDetail.findFirst({
        where: {
          companyId,
          pettyCashReplenishmentId: recordId,
          voucher: {
            deletedAt: null,
            status: { not: DisbursementVoucherStatus.CANCELLED },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
    ]);

    if (cashUsage || disbursementUsage) {
      const usedBy = cashUsage?.voucher?.transactionNo || disbursementUsage?.voucher?.transactionNo;
      if (targetStatus === PettyCashReplenishmentStatus.CANCELLED) {
        throw new BadRequestException(
          usedBy
            ? `Cannot cancel: this transaction is used by ${usedBy}.`
            : `Cannot cancel: this transaction is used by a Cash Voucher or Disbursement Voucher.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change PettyCashReplenishment ${transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change PettyCashReplenishment ${transactionNo} because it is already used in a Cash Voucher or Disbursement Voucher.`,
      );
    }
  }

  private buildListWhere(
    companyId: number,
    branchUnitId: number | null,
    query: GetPettyCashReplenishmentListQueryDto,
  ): Prisma.PettyCashReplenishmentWhereInput {
    const where: Prisma.PettyCashReplenishmentWhereInput = {
      companyId,
      deletedAt: null,
    };

    if (query.sourcePcvId) {
      where.details = { some: { pettyCashVoucherId: parsePositiveBigIntId(query.sourcePcvId, 'sourcePcvId') } };
    }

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

  private buildOrderBy(query: GetPettyCashReplenishmentListQueryDto): Prisma.PettyCashReplenishmentOrderByWithRelationInput[] {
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

  private async resolveReferences(companyId: number, dto: CreatePettyCashReplenishmentDto) {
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
      if (!project) throw new BadRequestException('Project ID does not belong to this company.');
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

  private async isTransactionNoIssued(tx: Prisma.TransactionClient, companyId: number, transactionNo: string, excludedId?: bigint) {
    const count = await tx.pettyCashReplenishment.count({ where: { companyId, transactionNo, ...(excludedId ? { id: { not: excludedId } } : {}) } });
    return count > 0;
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
    });
    if (!unit) {
      throw new BadRequestException('Select an active branch.');
    }

    return unit.id;
  }

  private async writeAuditEvent(
    inputOrUser: ServiceAuditInput | AuthUser,
    companyId?: number,
    recordId?: bigint | string | number,
    transNo?: string,
    action?: string,
    description?: string,
    details?: AuditLogDetails,
    client?: Prisma.TransactionClient,
  ) {
    if ('user' in inputOrUser) {
      return writeModuleAuditEvent(this.core, { module: 'Petty Cash Replenishment', entityType: 'PettyCashReplenishment' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Petty Cash Replenishment', entityType: 'PettyCashReplenishment' },
      {
        user: inputOrUser,
        companyId: companyId!,
        recordId: recordId!,
        transNo: transNo!,
        action: action!,
        description: description!,
        details,
        client,
      },
    );
  }
}

type StatusRecord = { status: PettyCashReplenishmentStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<PettyCashReplenishmentStatus, readonly PettyCashReplenishmentStatus[]> = {
  [PettyCashReplenishmentStatus.DRAFT]: [PettyCashReplenishmentStatus.FOR_APPROVAL, PettyCashReplenishmentStatus.APPROVED],
  [PettyCashReplenishmentStatus.FOR_APPROVAL]: [
    PettyCashReplenishmentStatus.DRAFT,
    PettyCashReplenishmentStatus.APPROVED,
    PettyCashReplenishmentStatus.DISAPPROVED,
    PettyCashReplenishmentStatus.CANCELLED,
  ],
  // An approved replenishment can only be cancelled; uncancel returns to Draft. CLOSED is set by the system.
  [PettyCashReplenishmentStatus.APPROVED]: [PettyCashReplenishmentStatus.CANCELLED],
  [PettyCashReplenishmentStatus.DISAPPROVED]: [
    PettyCashReplenishmentStatus.DRAFT,
    PettyCashReplenishmentStatus.FOR_APPROVAL,
    PettyCashReplenishmentStatus.CANCELLED,
  ],
  [PettyCashReplenishmentStatus.CANCELLED]: [PettyCashReplenishmentStatus.DRAFT],
  [PettyCashReplenishmentStatus.CLOSED]: [],
};

export function assertTransactionStatusChange(record: StatusRecord, target: PettyCashReplenishmentStatus): void {
  if (record.status === target) return;
  if (record.postedAt && !(record.status === PettyCashReplenishmentStatus.APPROVED && target === PettyCashReplenishmentStatus.CANCELLED)) {
    throw new BadRequestException(
      target === PettyCashReplenishmentStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === PettyCashReplenishmentStatus.CANCELLED && record.status === PettyCashReplenishmentStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === PettyCashReplenishmentStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

export function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== PettyCashReplenishmentStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
