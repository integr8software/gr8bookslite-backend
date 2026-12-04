import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  FundClassification,
  CashVoucherStatus,
  DisbursementVoucherStatus,
  Party,
  PartyAddress,
  RevolvingFundReplenishmentStatus,
  RevolvingFundStatus,
  Prisma,
  ProjectMaintenance,
  ResponsibilityCenter,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { FundLifecycleSyncService, type SpendingFundSnapshot } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { resolveTaxId } from '../../../common/utils/tax.util';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateRevolvingFundReplenishmentDto } from './dto/create-revolving-fund-replenishment.dto';
import { GetRevolvingFundReplenishmentListQueryDto } from './dto/get-revolving-fund-replenishment-list-query.dto';
import { RevolvingFundReplenishmentDetailDto } from './dto/revolving-fund-replenishment-detail.dto';
import { UpdateRevolvingFundReplenishmentDto } from './dto/update-revolving-fund-replenishment.dto';
import { UpdateRevolvingFundReplenishmentStatusDto } from './dto/update-revolving-fund-replenishment-status.dto';
import { RevolvingFundReplenishmentMapper } from './mappers/revolving-fund-replenishment.mapper';
import { RevolvingFundReplenishmentInclude } from './prisma/revolving-fund-replenishment.include';
import {
  assertOpeningSettlementLines,
  FundVoucherJournalReferenceTypes,
  historicalLineAccount,
  withExpenseRecognition,
} from '../../maintenance/fund-maintenance/utils/fund-opening-settlement.util';
export { RevolvingFundReplenishmentCopySourceLabel } from './copy-from/revolving-fund-replenishment-copy-source.service';
export const RevolvingFundReplenishmentModuleCode = 'RFR';
type PartyWithAddresses = Party & { addresses: PartyAddress[] };
type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

// A Closed (paid and received) replenishment keeps consuming its vouchers; only cancelled or disapproved ones release them.
const ActiveRevolvingFundReplenishmentStatuses = [
  RevolvingFundReplenishmentStatus.DRAFT,
  RevolvingFundReplenishmentStatus.FOR_APPROVAL,
  RevolvingFundReplenishmentStatus.APPROVED,
  RevolvingFundReplenishmentStatus.CLOSED,
];
const ProtectedRevolvingFundReplenishmentStatuses: RevolvingFundReplenishmentStatus[] = [
  RevolvingFundReplenishmentStatus.DRAFT,
  RevolvingFundReplenishmentStatus.FOR_APPROVAL,
  RevolvingFundReplenishmentStatus.APPROVED,
  RevolvingFundReplenishmentStatus.CANCELLED,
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
export class RevolvingFundReplenishmentService {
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
  async findAll(user: AuthUser, query: GetRevolvingFundReplenishmentListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view RevolvingFundReplenishment records.',
    );
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, branchUnitId, query);
    const orderBy = this.buildOrderBy(query);
    const [records, total] = await Promise.all([
      this.prisma.revolvingFundReplenishment.findMany({
        where,
        include: RevolvingFundReplenishmentInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.revolvingFundReplenishment.count({ where }),
    ]);
    const totalPages = Math.ceil(total / limit);
    return {
      items: records.map((record) => RevolvingFundReplenishmentMapper.toResponseDto(record)),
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
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view RevolvingFundReplenishment records.',
    );
    const recordId = parsePositiveBigIntId(id, 'RevolvingFundReplenishment ID');
    const record = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: RevolvingFundReplenishmentInclude,
    });
    if (!record) {
      throw new NotFoundException(`RevolvingFundReplenishment #${id} not found.`);
    }
    return RevolvingFundReplenishmentMapper.toResponseDto(record);
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund Replenishment ID');
    const record = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund Replenishment record not found.');
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: RevolvingFundReplenishmentModuleCode,
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund Replenishment ID');
    const record = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund Replenishment record not found.');
    return getAuditTrail(this.core, {
      companyId,
      entityType: ['RevolvingFundReplenishment', 'Transaction:RFR'],
      entityId: recordId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund Replenishment ID');
    const record = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund Replenishment record not found.');
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Revolving Fund Replenishment ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Revolving Fund Replenishment view recorded.' };
  }

  async create(user: AuthUser, dto: CreateRevolvingFundReplenishmentDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.CREATE,
      'You do not have permission to create RevolvingFundReplenishment records.',
    );
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const resolvedReferences = await this.resolveReferences(companyId, dto);
    const result = await this.prisma.$transaction(async (tx) => {
      const inputNo = cleanOptional(dto.transactionNo);
      let calculatedAmount = dto.amount ?? 0;
      if (dto.details && dto.details.length > 0) {
        calculatedAmount = dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? detail.grossAmount ?? 0), 0);
      }
      const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? RevolvingFundReplenishmentStatus.DRAFT, calculatedAmount);
      const temporaryTransactionNo =
        targetStatus === RevolvingFundReplenishmentStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: RevolvingFundReplenishmentModuleCode },
              this.core.numberingReferences(),
            )
          : null;
      const isIssued = (value: string) => this.isTransactionNoIssued(tx, companyId, value);
      const assignedNo = temporaryTransactionNo
        ? await resolveUnissuedTransactionNumber(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: RevolvingFundReplenishmentModuleCode,
              requestedTransactionNumber: inputNo,
              temporaryTransactionNumber: temporaryTransactionNo,
              isIssued,
            },
            this.core.numberingReferences(),
          )
        : await resolveTransactionNumberForCompanyBranch(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: RevolvingFundReplenishmentModuleCode,
              requestedTransactionNumber: inputNo,
              isIssued,
            },
            this.core.numberingReferences(),
          );
      const existing = await tx.revolvingFundReplenishment.findFirst({
        where: { companyId, transactionNo: assignedNo, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException(`RevolvingFundReplenishment number "${assignedNo}" already exists.`);
      }
      const currencyCode = cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? 'PHP';
      const fundIdText = dto.fundId;
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.REVOLVING_FUND,
            branchUnitId: branchUnitId,
            currencyCode,
            isReplenishment: true,
          })
        : null;
      this.assertUniqueRevolvingFundNumbers(dto.details);
      await this.validateRevolvingFundSourceDetails(tx, {
        branchUnitId,
        companyId,
        currencyCode,
        fundId: fund?.fundId ?? null,
        details: dto.details,
        partyCode: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? '',
        partyId: resolvedReferences.party?.id ?? null,
      });
      const created = await tx.revolvingFundReplenishment.create({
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
      const reloaded = await tx.revolvingFundReplenishment.findUniqueOrThrow({
        where: { id: created.id },
        include: RevolvingFundReplenishmentInclude,
      });
      if (this.isSubmittedStatus(targetStatus)) {
        this.assertRevolvingFundReplenishmentReady(reloaded);
      }
      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'CREATE',
        `Revolving Fund Replenishment ${reloaded.transactionNo} was created${targetStatus === RevolvingFundReplenishmentStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: reloaded.status },
        tx,
      );
      // A save straight to Approved opens a pending replenishment: refresh the fund snapshot as updateStatus does.
      if (reloaded.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, reloaded.fundId, `RFR ${reloaded.transactionNo}`);
      return RevolvingFundReplenishmentMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundReplenishmentModuleCode, result.status);
    return result;
  }
  async update(user: AuthUser, id: string, dto: UpdateRevolvingFundReplenishmentDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.UPDATE,
      'You do not have permission to update RevolvingFundReplenishment records.',
    );
    const recordId = parsePositiveBigIntId(id, 'RevolvingFundReplenishment ID');
    const existing = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: RevolvingFundReplenishmentInclude,
    });
    if (!existing) {
      throw new NotFoundException(`RevolvingFundReplenishment #${id} not found.`);
    }
    if (existing.status !== RevolvingFundReplenishmentStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a RevolvingFundReplenishment in ${existing.status} status.`);
    }
    const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;
    const resolvedReferences = await this.resolveReferences(companyId, dto as CreateRevolvingFundReplenishmentDto);
    const result = await this.prisma.$transaction(async (tx) => {
      const currencyCode =
        dto.currencyCode || dto.currency ? (cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? existing.currencyCode) : existing.currencyCode;
      // The fund is re-validated on every save: its status, branch or currency may have changed.
      const fundIdText = dto.fundId !== undefined ? dto.fundId : existing.fundId?.toString();
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.REVOLVING_FUND,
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
      if (targetStatus !== existing.status) {
        await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
      }
      this.assertUniqueRevolvingFundNumbers(dto.details);
      await this.validateRevolvingFundSourceDetails(tx, {
        branchUnitId,
        companyId,
        currencyCode,
        fundId: fund?.fundId ?? null,
        currentTargetId: recordId,
        // A header-only save re-checks the stored lines against the (possibly changed) fund, branch and currency.
        details: dto.details ?? this.toStoredSourceDetails(existing.details),
        partyCode: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? existing.partyCodeSnapshot,
        partyId: resolvedReferences.party?.id ?? existing.partyId,
      });
      // An issued number never changes on edit; an unissued one keeps its MANUAL entry or is issued on submit.
      const requestedTransactionNo = dto.transactionNo ?? existing.transactionNo;
      const numberingContext = {
        branchUnitId: branchUnitId ?? existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
        companyId,
        moduleCode: RevolvingFundReplenishmentModuleCode,
        isIssued: (value: string) => this.isTransactionNoIssued(tx, companyId, value, recordId),
      };
      const transactionNo = !existing.temporaryTransactionNo
        ? existing.transactionNo
        : targetStatus === RevolvingFundReplenishmentStatus.DRAFT
          ? await resolveUnissuedTransactionNumber(
              tx,
              { ...numberingContext, requestedTransactionNumber: requestedTransactionNo, temporaryTransactionNumber: existing.temporaryTransactionNo },
              this.core.numberingReferences(),
            )
          : await resolveTransactionNumberForCompanyBranch(
              tx,
              { ...numberingContext, requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, requestedTransactionNo) },
              this.core.numberingReferences(),
            );
      await tx.revolvingFundReplenishment.update({
        where: { id: recordId },
        data: {
          branchUnitId,
          transactionNo,
          ...(existing.temporaryTransactionNo && targetStatus !== RevolvingFundReplenishmentStatus.DRAFT ? { temporaryTransactionNo: null } : {}),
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
          ...this.getPostedAuditData(targetStatus, user.id),
        },
      });
      if (dto.details !== undefined) {
        await tx.revolvingFundReplenishmentDetail.deleteMany({ where: { replenishmentId: recordId } });
        if (dto.details.length > 0) {
          await this.createDetails(tx, companyId, branchUnitId, recordId, dto.details);
        }
      }
      const reloaded = await tx.revolvingFundReplenishment.findUniqueOrThrow({
        where: { id: recordId },
        include: RevolvingFundReplenishmentInclude,
      });
      if (this.isSubmittedStatus(targetStatus)) {
        this.assertRevolvingFundReplenishmentReady(reloaded);
      }
      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'UPDATE',
        `Revolving Fund Replenishment ${reloaded.transactionNo} was saved.`,
        { fromStatus: existing.status, status: reloaded.status },
        tx,
      );
      // Refresh both funds when the replenishment moved to another fund.
      for (const fundId of new Set([existing.fundId, reloaded.fundId].filter((value) => value !== null).map(String)))
        await this.fundLifecycle.syncFund(tx, user, companyId, BigInt(fundId), `RFR ${reloaded.transactionNo}`);
      return RevolvingFundReplenishmentMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundReplenishmentModuleCode, result.status);
    return result;
  }
  async updateStatus(user: AuthUser, id: string, dto: UpdateRevolvingFundReplenishmentStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const requestedStatus = dto.status;
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      requestedStatus === RevolvingFundReplenishmentStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change RevolvingFundReplenishment status.',
    );
    const recordId = parsePositiveBigIntId(id, 'RevolvingFundReplenishment ID');
    const existing = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: RevolvingFundReplenishmentInclude,
    });
    if (!existing) {
      throw new NotFoundException(`RevolvingFundReplenishment #${id} not found.`);
    }
    const isUncancel = existing.status === RevolvingFundReplenishmentStatus.CANCELLED;
    if (isUncancel) {
      ensureModuleAction(
        user,
        companyId,
        RevolvingFundReplenishmentModuleCode,
        PermissionAction.UNCANCEL,
        'You do not have permission to uncancel Revolving Fund Replenishment records.',
      );
    }
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, existing.amount);
    if (existing.status === targetStatus) return RevolvingFundReplenishmentMapper.toResponseDto(existing);
    assertTransactionStatusChange(existing, targetStatus);
    await this.assertNotDecidedOutsideApproval(companyId, existing, targetStatus);
    if (this.isSubmittedStatus(targetStatus)) {
      this.assertRevolvingFundReplenishmentReady(existing);
    }
    const now = new Date();
    const statusData: Prisma.RevolvingFundReplenishmentUncheckedUpdateInput = {
      status: targetStatus,
      updatedByUserId: user.id,
    };
    if (existing.status === RevolvingFundReplenishmentStatus.APPROVED && targetStatus !== RevolvingFundReplenishmentStatus.APPROVED) {
      statusData.postedByUserId = null;
      statusData.postedAt = null;
    }
    // Uncancel returns the replenishment to Draft so it must be approved again.
    if (existing.status === RevolvingFundReplenishmentStatus.CANCELLED && targetStatus === RevolvingFundReplenishmentStatus.DRAFT) {
      statusData.cancelledByUserId = null;
      statusData.cancelledAt = null;
      statusData.approvedByUserId = null;
      statusData.approvedAt = null;
    }
    if (targetStatus === RevolvingFundReplenishmentStatus.APPROVED) {
      statusData.approvedByUserId = user.id;
      statusData.approvedAt = now;
      statusData.postedByUserId = user.id;
      statusData.postedAt = now;
    } else if (targetStatus === RevolvingFundReplenishmentStatus.DISAPPROVED) {
      statusData.disapprovedByUserId = user.id;
      statusData.disapprovedAt = now;
    } else if (targetStatus === RevolvingFundReplenishmentStatus.CANCELLED) {
      statusData.cancelledByUserId = user.id;
      statusData.cancelledAt = now;
    }
    // One transaction: the number issue, status change, fund refresh and audit succeed or fail together.
    const updated = await this.prisma.$transaction(async (tx) => {
      // Same lock a CV/DV takes when it copies this replenishment, so "used by" cannot change underneath us.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.revolvingFundReplenishment.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.revolvingFundReplenishment.findUniqueOrThrow({ where: { id: recordId }, select: { status: true } });
      if (latest.status !== existing.status)
        throw new ConflictException(`Revolving Fund Replenishment ${existing.transactionNo} changed. Refresh and try again.`);
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus, tx);
      // Submitting or uncancelling holds the source vouchers again: re-check them (and the fund) under their locks.
      if (isUncancel || this.isSubmittedStatus(targetStatus)) {
        try {
          const fund = existing.fundId
            ? await this.fundLifecycle.resolveSpendingFund(tx, {
                companyId,
                fundId: existing.fundId,
                classification: FundClassification.REVOLVING_FUND,
                branchUnitId: existing.branchUnitId,
                currencyCode: existing.currencyCode,
                isReplenishment: true,
              })
            : null;
          await this.validateRevolvingFundSourceDetails(tx, {
            branchUnitId: existing.branchUnitId,
            companyId,
            currencyCode: existing.currencyCode,
            fundId: fund?.fundId ?? null,
            currentTargetId: recordId,
            details: this.toStoredSourceDetails(existing.details),
            partyCode: existing.partyCodeSnapshot,
            partyId: existing.partyId,
          });
        } catch (error) {
          if (isUncancel && error instanceof BadRequestException) {
            throw new BadRequestException(`Cannot uncancel ${existing.transactionNo}: ${error.message}`);
          }
          throw error;
        }
      }
      if (targetStatus !== RevolvingFundReplenishmentStatus.DRAFT && existing.temporaryTransactionNo) {
        statusData.transactionNo = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: RevolvingFundReplenishmentModuleCode,
            requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, existing.transactionNo),
            isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value, recordId),
          },
          this.core.numberingReferences(),
        );
        statusData.temporaryTransactionNo = null;
      }
      const record = await tx.revolvingFundReplenishment.update({
        where: { id: recordId },
        data: statusData,
        include: RevolvingFundReplenishmentInclude,
      });
      await this.writeAuditEvent(
        user,
        companyId,
        record.id,
        record.transactionNo,
        'STATUS_CHANGE',
        `Revolving Fund Replenishment ${record.transactionNo} status changed from ${existing.status} to ${record.status}.`,
        { fromStatus: existing.status, status: record.status },
        tx,
      );
      // Pending replenishment on the fund snapshot follows the approval and cancellation of replenishments.
      if (record.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, record.fundId, `RFR ${record.transactionNo}`);
      return record;
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundReplenishmentModuleCode, updated.status);
    return RevolvingFundReplenishmentMapper.toResponseDto(updated);
  }
  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.CANCEL,
      'You do not have permission to cancel/delete RevolvingFundReplenishment records.',
    );
    const recordId = parsePositiveBigIntId(id, 'RevolvingFundReplenishment ID');
    const existing = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException(`RevolvingFundReplenishment #${id} not found.`);
    }
    assertDraftCanBeDeleted(existing);
    if (existing.status === RevolvingFundReplenishmentStatus.APPROVED) {
      throw new BadRequestException('Cannot delete a posted record.');
    }
    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, RevolvingFundReplenishmentStatus.CANCELLED);
    await this.prisma.$transaction(async (tx) => {
      await tx.revolvingFundReplenishment.update({
        where: { id: recordId },
        data: { deletedAt: new Date(), updatedByUserId: user.id },
      });
      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Revolving Fund Replenishment ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });
    return { success: true, message: `RevolvingFundReplenishment #${id} deleted successfully.` };
  }
  private isSubmittedStatus(status: RevolvingFundReplenishmentStatus) {
    return status === RevolvingFundReplenishmentStatus.FOR_APPROVAL || status === RevolvingFundReplenishmentStatus.APPROVED;
  }
  /** Submitting (For Approval or Approved) follows the approval rule matching the amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: RevolvingFundReplenishmentStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== RevolvingFundReplenishmentStatus.FOR_APPROVAL && requestedStatus !== RevolvingFundReplenishmentStatus.APPROVED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, RevolvingFundReplenishmentModuleCode, amount);
    return path.length ? RevolvingFundReplenishmentStatus.FOR_APPROVAL : RevolvingFundReplenishmentStatus.APPROVED;
  }

  private getPostedAuditData(status: RevolvingFundReplenishmentStatus, userId: number) {
    if (status !== RevolvingFundReplenishmentStatus.APPROVED) {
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
  private assertRevolvingFundReplenishmentReady(record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) {
    if (!record.fundId) throw new BadRequestException('Select the Revolving Fund this replenishment restores.');
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a party before submitting this Revolving Fund Replenishment.');
    }
    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter a gross amount greater than zero before submitting this Revolving Fund Replenishment.');
    }
    const details = record.details ?? [];
    const validDetails = details.filter((detail) => detail.supplierNameSnapshot?.trim() && Number(detail.grossAmount) > 0);
    if (validDetails.length === 0) {
      throw new BadRequestException(
        'Add at least one detail row with a supplier and non-zero gross amount before submitting this Revolving Fund Replenishment.',
      );
    }
  }
  private assertUniqueRevolvingFundNumbers(details: RevolvingFundReplenishmentDetailDto[] = []) {
    const voucherNumbers = details
      .map((detail) => cleanOptional(detail.revolvingFundNo ?? detail.voucherNo)?.toLowerCase())
      .filter((revolvingFundNo): revolvingFundNo is string => Boolean(revolvingFundNo?.startsWith('rf:')));
    if (new Set(voucherNumbers).size !== voucherNumbers.length) {
      throw new BadRequestException('Revolving Fund Numbers must be unique.');
    }
  }
  private async createDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    replenishmentId: bigint,
    details: RevolvingFundReplenishmentDetailDto[],
  ) {
    for (let i = 0; i < details.length; i++) {
      const line = details[i];
      const lineNumber = line.lineNumber ?? i + 1;
      const grossAmount = line.grossAmount ?? 0;
      const vatAmount = line.vatAmount ?? 0;
      const atcAmount = line.atcAmount ?? 0;
      const netOfVatAmount = line.netOfVatAmount ?? grossAmount - vatAmount;
      const netPayableAmount = line.netPayableAmount ?? grossAmount - atcAmount;
      const sourceNo = cleanOptional(line.revolvingFundNo ?? line.voucherNo)?.replace(/^RF:/i, '');
      const sourceFund = sourceNo
        ? await tx.revolvingFund.findFirst({
            where: { companyId, transactionNo: sourceNo, deletedAt: null },
            select: {
              id: true,
              partyId: true,
              openingSource: true,
              fund: { select: { fundAccount: { select: { id: true, accountCode: true, accountTitle: true } } } },
            },
          })
        : null;
      const historicalAccount = historicalLineAccount(
        sourceFund ? (await withExpenseRecognition(tx, FundVoucherJournalReferenceTypes.RF, [sourceFund]))[0] : null,
      );
      const custodianPartyId = line.custodianPartyId ? parsePositiveBigIntId(line.custodianPartyId, 'Custodian Party ID') : sourceFund?.partyId;
      const supplierPartyId = line.supplierPartyId ? parsePositiveBigIntId(line.supplierPartyId, 'Supplier Party ID') : null;
      const custodianCode = cleanOptional(line.custodianCodeSnapshot ?? line.custodianCode);
      const supplierCode = cleanOptional(line.supplierCodeSnapshot ?? line.supplierCode);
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
      await tx.revolvingFundReplenishmentDetail.create({
        data: {
          replenishmentId,
          companyId,
          branchUnitId,
          lineNumber,
          revolvingFundDate: line.revolvingFundDate ? new Date(line.revolvingFundDate) : line.date ? new Date(line.date) : null,
          revolvingFundNo: cleanOptional(line.revolvingFundNo ?? line.voucherNo) ?? undefined,
          revolvingFundId: sourceFund?.id ?? null,
          custodianPartyId: custodianParty?.id ?? null,
          custodianCodeSnapshot: custodianParty?.partyCodeNo ?? custodianCode ?? null,
          custodianNameSnapshot: custodianParty?.partyName ?? cleanOptional(line.custodianNameSnapshot ?? line.custodianName) ?? null,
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
          atcId: await resolveTaxId(tx, line.atcId, line.atcCode, { taxTypes: ['EWT', 'CWT', 'FWT', 'WVAT'], label: 'ATC' }),
          atcTreatment: line.atcTreatment ?? (line.atcCode || line.atcId ? 'Inclusive' : 'None'),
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
  private async validateRevolvingFundSourceDetails(
    tx: Prisma.TransactionClient,
    input: {
      branchUnitId: number | null;
      companyId: number;
      currencyCode: string;
      currentTargetId?: bigint;
      /** Fund of the replenishment: every source voucher must be paid from it. */
      fundId: bigint | null;
      details?: RevolvingFundReplenishmentDetailDto[];
      partyCode: string;
      partyId?: bigint | null;
    },
  ) {
    const allocations = this.getRevolvingFundSourceDetailAmounts(input.details);
    if (allocations.length === 0) {
      return;
    }
    const rfNos = allocations.map((allocation) => allocation.transactionNo);
    const records = await tx.revolvingFund.findMany({
      where: { companyId: input.companyId, deletedAt: null, transactionNo: { in: rfNos } },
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
    });
    for (const record of records) {
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.revolvingFund.update({ where: { id: record.id }, data: { updatedAt: new Date() } });
    }
    const recordByNo = new Map(records.map((record) => [record.transactionNo, record] as const));
    assertOpeningSettlementLines(
      'RF',
      (input.details ?? []).map((detail) => ({
        reference:
          cleanOptional(detail.revolvingFundNo ?? detail.voucherNo)
            ?.replace(/^RF:/i, '')
            .trim() || null,
        hasDisbursementType: Boolean(detail.disbursementTypeId || cleanOptional(detail.disbursementType ?? detail.disbursementTypeSnapshot)),
        vatAmount: detail.vatAmount ?? 0,
        atcAmount: detail.atcAmount ?? 0,
      })),
      await withExpenseRecognition(tx, FundVoucherJournalReferenceTypes.RF, records),
    );
    const consumedAmounts = await this.getRevolvingFundReplenishmentConsumedAmounts(
      tx,
      input.companyId,
      records.map((record) => ({ id: record.id, transactionNo: record.transactionNo })),
      input.currentTargetId,
    );
    for (const allocation of allocations) {
      const record = recordByNo.get(allocation.transactionNo);
      if (!record) {
        throw new BadRequestException(`RF ${allocation.transactionNo} was not found.`);
      }
      if (input.branchUnitId && record.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`RF ${allocation.transactionNo} belongs to a different branch.`);
      }
      // An RF's party is its requestor; the replenishment's party is the fund custodian, so the fund is matched instead.
      if (input.fundId && record.fundId !== input.fundId) {
        throw new BadRequestException(`RF ${allocation.transactionNo} is paid from another fund.`);
      }
      // Only cash already handed out can be replenished.
      if (!record.releasedAt) {
        throw new BadRequestException(`RF ${allocation.transactionNo} cash is not released yet.`);
      }
      if (record.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`RF ${allocation.transactionNo} uses ${record.currencyCode}, not ${input.currencyCode}.`);
      }
      const sourceGrossAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount || 0), 0));
      const sourceDisburseAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount || detail.grossAmount || 0), 0));
      const consumed = consumedAmounts.get(`RF:${allocation.transactionNo}`) ?? { grossAmount: 0, disburseAmount: 0 };
      const availableGrossAmount = roundMoney(sourceGrossAmount - consumed.grossAmount);
      const availableAmount = roundMoney(sourceDisburseAmount - consumed.disburseAmount);
      if (allocation.grossAmount > availableGrossAmount) {
        throw new BadRequestException(`RF ${allocation.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.disburseAmount > availableAmount) {
        throw new BadRequestException(`RF ${allocation.transactionNo} only has ${availableAmount.toFixed(2)} disburse amount remaining.`);
      }
      if (record.status !== RevolvingFundStatus.APPROVED) {
        throw new BadRequestException(`RF ${allocation.transactionNo} is not available for replenishment copying.`);
      }
    }
  }
  private getRevolvingFundSourceDetailAmounts(details: RevolvingFundReplenishmentDetailDto[] = []) {
    const amountsByReference = new Map<string, { disburseAmount: number; grossAmount: number; transactionNo: string }>();
    for (const detail of details) {
      // The screen sends the bare voucher number; the legacy `RF:` prefix is still accepted. Every referenced line is validated.
      const reference = cleanOptional(detail.revolvingFundNo ?? detail.voucherNo);
      if (!reference) {
        continue;
      }
      const transactionNo = reference.replace(/^RF:/i, '').trim();
      if (!transactionNo) {
        continue;
      }
      const key = `RF:${transactionNo}`;
      const current = amountsByReference.get(key) ?? { disburseAmount: 0, grossAmount: 0, transactionNo };
      amountsByReference.set(key, {
        ...current,
        grossAmount: roundMoney(current.grossAmount + Number(detail.grossAmount || 0)),
        disburseAmount: roundMoney(current.disburseAmount + Number(detail.netPayableAmount || detail.grossAmount || 0)),
      });
    }
    return [...amountsByReference.values()];
  }
  private async getRevolvingFundReplenishmentConsumedAmounts(
    tx: PrismaWriteClient,
    companyId: number,
    sources: Array<{ id: bigint; transactionNo: string }>,
    currentTargetId?: bigint,
  ) {
    const consumed = new Map<string, { disburseAmount: number; grossAmount: number }>();
    if (sources.length === 0) {
      return consumed;
    }
    const sourceKeyByReference = new Map<string, string>();
    for (const source of sources) {
      sourceKeyByReference.set(source.id.toString(), `RF:${source.transactionNo}`);
    }
    const details = await tx.revolvingFundReplenishmentDetail.findMany({
      where: {
        companyId,
        revolvingFundId: { in: sources.map((source) => source.id) },
        replenishment: {
          deletedAt: null,
          status: { in: ActiveRevolvingFundReplenishmentStatuses },
          ...(currentTargetId ? { id: { not: currentTargetId } } : {}),
        },
      },
      select: { grossAmount: true, netPayableAmount: true, revolvingFundId: true },
    });
    for (const detail of details) {
      const sourceId = detail.revolvingFundId?.toString();
      if (!sourceId) {
        continue;
      }
      const sourceKey = sourceKeyByReference.get(sourceId);
      if (!sourceKey) {
        continue;
      }
      const current = consumed.get(sourceKey) ?? { grossAmount: 0, disburseAmount: 0 };
      consumed.set(sourceKey, {
        grossAmount: roundMoney(current.grossAmount + Number(detail.grossAmount || 0)),
        disburseAmount: roundMoney(current.disburseAmount + Number(detail.netPayableAmount || detail.grossAmount || 0)),
      });
    }
    return consumed;
  }
  /** Saved lines in the shape the source validation reads (it keys on the voucher number and the amounts). */
  private toStoredSourceDetails(
    details: Array<{ revolvingFundNo: string | null; grossAmount: Prisma.Decimal; netPayableAmount: Prisma.Decimal }>,
  ): RevolvingFundReplenishmentDetailDto[] {
    return details.map((detail) => ({
      revolvingFundNo: detail.revolvingFundNo ?? undefined,
      grossAmount: Number(detail.grossAmount),
      netPayableAmount: Number(detail.netPayableAmount),
    }));
  }
  /** Approve and Disapprove of a submitted replenishment belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { status: RevolvingFundReplenishmentStatus; transactionNo: string },
    targetStatus: RevolvingFundReplenishmentStatus,
  ) {
    if (current.status !== RevolvingFundReplenishmentStatus.FOR_APPROVAL) return;
    if (targetStatus !== RevolvingFundReplenishmentStatus.APPROVED && targetStatus !== RevolvingFundReplenishmentStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: RevolvingFundReplenishmentModuleCode, referenceNo: current.transactionNo },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this Revolving Fund Replenishment through Approval Management.');
  }
  private async assertStatusChangeAllowedWhenUsed(
    companyId: number,
    recordId: bigint,
    transactionNo: string,
    targetStatus: RevolvingFundReplenishmentStatus,
    client: PrismaWriteClient = this.prisma,
  ) {
    if (!ProtectedRevolvingFundReplenishmentStatuses.includes(targetStatus)) {
      return;
    }
    const [cashUsage, disbursementUsage] = await Promise.all([
      client.cashVoucherDetail.findFirst({
        where: {
          companyId,
          revolvingFundReplenishmentId: recordId,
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
          revolvingFundReplenishmentId: recordId,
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
      if (targetStatus === RevolvingFundReplenishmentStatus.CANCELLED) {
        throw new BadRequestException(
          usedBy
            ? `Cannot cancel: this transaction is used by ${usedBy}.`
            : `Cannot cancel: this transaction is used by a Cash Voucher or Disbursement Voucher.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change RevolvingFundReplenishment ${transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change RevolvingFundReplenishment ${transactionNo} because it is already used in a Cash Voucher or Disbursement Voucher.`,
      );
    }
  }
  private buildListWhere(
    companyId: number,
    branchUnitId: number | null,
    query: GetRevolvingFundReplenishmentListQueryDto,
  ): Prisma.RevolvingFundReplenishmentWhereInput {
    const where: Prisma.RevolvingFundReplenishmentWhereInput = {
      companyId,
      deletedAt: null,
    };
    if (branchUnitId !== null) {
      where.branchUnitId = branchUnitId;
    }
    if (query.sourceRfId) {
      where.details = { some: { revolvingFundId: parsePositiveBigIntId(query.sourceRfId, 'sourceRfId') } };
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
  private buildOrderBy(query: GetRevolvingFundReplenishmentListQueryDto): Prisma.RevolvingFundReplenishmentOrderByWithRelationInput[] {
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
  private async resolveReferences(companyId: number, dto: CreateRevolvingFundReplenishmentDto) {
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
    const count = await tx.revolvingFundReplenishment.count({ where: { companyId, transactionNo, ...(excludedId ? { id: { not: excludedId } } : {}) } });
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
      return writeModuleAuditEvent(this.core, { module: 'Revolving Fund Replenishment', entityType: 'RevolvingFundReplenishment' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Revolving Fund Replenishment', entityType: 'RevolvingFundReplenishment' },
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

type StatusRecord = { status: RevolvingFundReplenishmentStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<RevolvingFundReplenishmentStatus, readonly RevolvingFundReplenishmentStatus[]> = {
  [RevolvingFundReplenishmentStatus.DRAFT]: [RevolvingFundReplenishmentStatus.FOR_APPROVAL, RevolvingFundReplenishmentStatus.APPROVED],
  [RevolvingFundReplenishmentStatus.FOR_APPROVAL]: [
    RevolvingFundReplenishmentStatus.DRAFT,
    RevolvingFundReplenishmentStatus.APPROVED,
    RevolvingFundReplenishmentStatus.DISAPPROVED,
    RevolvingFundReplenishmentStatus.CANCELLED,
  ],
  // An approved replenishment can only be cancelled; uncancel returns to Draft. CLOSED is set by the system.
  [RevolvingFundReplenishmentStatus.APPROVED]: [RevolvingFundReplenishmentStatus.CANCELLED],
  [RevolvingFundReplenishmentStatus.DISAPPROVED]: [
    RevolvingFundReplenishmentStatus.DRAFT,
    RevolvingFundReplenishmentStatus.FOR_APPROVAL,
    RevolvingFundReplenishmentStatus.CANCELLED,
  ],
  [RevolvingFundReplenishmentStatus.CANCELLED]: [RevolvingFundReplenishmentStatus.DRAFT],
  [RevolvingFundReplenishmentStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: RevolvingFundReplenishmentStatus): void {
  if (record.status === target) return;
  if (record.postedAt && !(record.status === RevolvingFundReplenishmentStatus.APPROVED && target === RevolvingFundReplenishmentStatus.CANCELLED)) {
    throw new BadRequestException(
      target === RevolvingFundReplenishmentStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === RevolvingFundReplenishmentStatus.CANCELLED && record.status === RevolvingFundReplenishmentStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === RevolvingFundReplenishmentStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== RevolvingFundReplenishmentStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
