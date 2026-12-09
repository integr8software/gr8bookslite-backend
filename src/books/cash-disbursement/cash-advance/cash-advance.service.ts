import { resolveCashAdvanceTypeAccount } from '../../maintenance/cash-advance-type/cash-advance-type-account';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CashAdvanceStatus, CashVoucherStatus, DisbursementVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { SystemGeneratedAuditLabel } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import {
  CashAdvanceQuickEntryMaxRows,
  CreateCashAdvanceDto,
  CreateCashAdvanceQuickEntryDto,
  GetCashAdvanceListQueryDto,
  UpdateCashAdvanceDto,
  UpdateCashAdvanceStatusDto,
} from './dto/cash-advance.dto';
import { CashAdvanceSettingsService, type CashAdvanceSettings } from './settings/cash-advance-settings.service';
import { CashAdvanceLimitService, type CashAdvanceLimitEvaluationSnapshot } from './services/cash-advance-limit.service';
import { summarizeCashAdvanceLimitCapacity } from './utils/cash-advance-limit.util';
import {
  calculateCashAdvanceDueAt,
  normalizeCashAdvanceTermUnit,
  resolveCashAdvanceDueDateBasis,
  toDueDateOnly,
  type CashAdvanceDueDateBasis,
  type CashAdvanceTermUnit,
} from './cash-advance-due-date.util';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';

const BatchTransNoPattern = /^(CA-(?:\d{4}-)?\d{6})/;
const CashAdvanceModuleCode = 'CA';
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED];
const ActiveDisbursementVoucherStatuses = [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED];

export const CashAdvanceInclude = {
  disbursementAccount: true,
  disbursementType: true,
  party: {
    select: {
      id: true,
      partyCodeNo: true,
      partyName: true,
      cashAdvanceLimit: true,
    },
  },
} satisfies Prisma.CashAdvanceInclude;

type CashAdvanceBatchRow = Prisma.CashAdvanceGetPayload<{
  include: typeof CashAdvanceInclude;
}>;

@Injectable()
export class CashAdvanceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: CashAdvanceSettingsService,
    private readonly settlement?: CashAdvanceSettlementService,
    private readonly limits?: CashAdvanceLimitService,
    private readonly realtime?: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetCashAdvanceListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const status = this.normalizeStatus(query.status);
    const search = query.search?.trim().toLowerCase();

    const rows = await this.prisma.cashAdvance.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...(status ? { status } : {}),
      },
      include: CashAdvanceInclude,
      orderBy: [{ createdAt: 'desc' }, { transactionNo: 'asc' }],
    });

    const records = (await this.mapGroups(rows))
      .filter((record) => {
        if (!search) return true;

        return [record.transactionNo, record.partyCode, record.partyName, record.accountCode, record.accountTitle, record.costCenter, record.remarks]
          .join(' ')
          .toLowerCase()
          .includes(search);
      })
      .sort((left, right) => (right.createdAt ?? '').localeCompare(left.createdAt ?? ''));

    const total = records.length;
    const data = records.slice((page - 1) * limit, page * limit);

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const rows = await this.findBatchRows(companyId, id);
    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }
    const first = rows[0];
    const batchNo = getBatchTransNo(first.transactionNo);
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: CashAdvanceModuleCode,
        referenceNo: batchNo,
        record: first,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const rows = await this.findBatchRows(companyId, id);
    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }
    const rowIds = rows.map((r) => r.id.toString());
    const where = {
      companyId,
      entityType: { in: ['CashAdvance', 'Transaction:CA'] },
      entityId: { in: rowIds },
    };
    const [events, total] = await Promise.all([
      this.core.findManyAuditLogs({
        where,
        include: { actorUser: { select: { name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(includeAll ? {} : { take: 6 }),
      }),
      this.core.countAuditLog({ where }),
    ]);

    return {
      events: events.map((event) => {
        const metadata = event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) ? event.metadata : {};
        const description = 'description' in metadata && typeof (metadata as any).description === 'string' ? (metadata as any).description : event.action;
        return {
          id: event.id.toString(),
          action: event.action,
          actorName: event.actorUser?.name ?? 'Unknown user',
          description,
          createdAt: event.createdAt.toISOString(),
        };
      }),
      total,
    };
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const rows = await this.findBatchRows(companyId, id);
    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }
    const first = rows[0];
    const batchNo = getBatchTransNo(first.transactionNo);
    await this.writeAuditEvent(
      user,
      companyId,
      first.id,
      batchNo,
      'VIEW',
      `Cash Advance ${batchNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: first.status },
    );
    return { message: 'Cash Advance view recorded.' };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const rows = await this.findBatchRows(companyId, id);

    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }

    const record = (await this.mapGroups(rows))[0];
    return { data: record };
  }

  async create(user: AuthUser, dto: CreateCashAdvanceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? CashAdvanceStatus.DRAFT, dto.amount || 0);
    if (this.isSubmittedStatus(targetStatus)) this.assertCashAdvanceDtoReady(dto);

    const transactionNo = await this.prisma.$transaction(async (tx) => {
      // Limits are checked inside the transaction after locking the employee (concurrent submissions).
      const limitEvaluation = this.isSubmittedStatus(targetStatus)
        ? await this.assertSubmissionLimits(tx, user, companyId, branchUnitId, targetStatus, {
            partyCode: dto.partyCode,
            amount: dto.amount,
            exchangeRate: dto.exchangeRate,
            currencyCode: dto.currency,
            cashAdvanceTypeId: dto.cashAdvanceTypeId,
            overLimitAcknowledged: dto.overLimitAcknowledged,
          })
        : null;
      return this.createInTransaction(user, companyId, branchUnitId, dto, targetStatus, tx, limitEvaluation);
    });
    this.realtime?.signalApprovalSubmitted(companyId, CashAdvanceModuleCode, targetStatus);
    return this.findOne(user, transactionNo);
  }

  /** Quick Entry: one draft Cash Advance per entry, all-or-nothing. Errors are prefixed with the 1-based row number. */
  async createQuickEntry(user: AuthUser, dto: CreateCashAdvanceQuickEntryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.CREATE, 'You do not have permission to create Cash Advances.');
    if (!dto.entries?.length) throw new BadRequestException('Enter at least one Cash Advance.');
    if (dto.entries.length > CashAdvanceQuickEntryMaxRows) {
      throw new BadRequestException(`Quick Entry accepts up to ${CashAdvanceQuickEntryMaxRows} Cash Advances at a time.`);
    }
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    dto.entries.forEach((entry, index) => {
      const row = index + 1;
      if (!entry.cashAdvanceTypeId?.trim()) throw new BadRequestException(`Row ${row}: Select a Cash Advance Type.`);
      if (!entry.requestorCode?.trim()) throw new BadRequestException(`Row ${row}: Select a Requestor.`);
      if (!entry.partyCode?.trim()) throw new BadRequestException(`Row ${row}: Select an Advance Recipient.`);
      if (!(Number((entry.amount ?? '0').replaceAll(',', '')) > 0)) throw new BadRequestException(`Row ${row}: Enter an amount greater than zero.`);
    });

    const transactionNos = await this.prisma.$transaction(
      async (tx) => {
        const created: string[] = [];
        for (const [index, entry] of dto.entries.entries()) {
          try {
            created.push(await this.createInTransaction(user, companyId, branchUnitId, { ...entry, branchUnitId }, CashAdvanceStatus.DRAFT, tx));
          } catch (error) {
            if (error instanceof BadRequestException || error instanceof NotFoundException) {
              throw new BadRequestException(`Row ${index + 1}: ${error.message}`);
            }
            throw error;
          }
        }
        return created;
      },
      { timeout: 60_000 },
    );
    return { transactionNos };
  }

  private async createInTransaction(
    user: AuthUser,
    companyId: number,
    branchUnitId: number,
    dto: CreateCashAdvanceDto,
    targetStatus: CashAdvanceStatus,
    tx: Prisma.TransactionClient,
    limitEvaluation: CashAdvanceLimitEvaluationSnapshot | null = null,
  ) {
    const temporaryTransactionNo =
      targetStatus === CashAdvanceStatus.DRAFT
        ? await generateTemporaryTransactionNumberForCompanyBranch(
            tx,
            { branchUnitId, companyId, moduleCode: CashAdvanceModuleCode },
            this.core.numberingReferences(),
          )
        : null;
    const transactionNo = temporaryTransactionNo
      ? await resolveUnissuedTransactionNumber(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: CashAdvanceModuleCode,
            requestedTransactionNumber: dto.transactionNo ?? dto.transNo,
            temporaryTransactionNumber: temporaryTransactionNo,
            isIssued: (value) => this.isBatchNoIssued(companyId, value, tx),
          },
          this.core.numberingReferences(),
        )
      : await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: CashAdvanceModuleCode,
            requestedTransactionNumber: cleanOptional(dto.transactionNo ?? dto.transNo),
            isIssued: (value) => this.isBatchNoIssued(companyId, value, tx),
          },
          this.core.numberingReferences(),
        );
    const existing = await tx.cashAdvance.findFirst({
      where: { companyId, transactionNo },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException('Cash Advance transaction number already exists.');
    }
    const header = await this.createRows(
      user,
      companyId,
      branchUnitId,
      transactionNo,
      { ...dto, status: targetStatus },
      tx,
      undefined,
      temporaryTransactionNo,
      undefined,
      limitEvaluation,
    );
    await this.writeAuditEvent(
      user,
      companyId,
      header.id,
      transactionNo,
      'CREATE',
      `Cash Advance ${transactionNo} was created${targetStatus === CashAdvanceStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
      { status: header.status, ...limitAuditDetails(limitEvaluation) },
      tx,
    );
    return transactionNo;
  }

  async update(user: AuthUser, id: string, dto: UpdateCashAdvanceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const rows = await this.findBatchRows(companyId, id);

    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }

    if (rows.some((row) => row.status !== CashAdvanceStatus.DRAFT)) {
      throw new BadRequestException('Only Draft Cash Advance records can be updated.');
    }

    const batchNo = getBatchTransNo(rows[0].transactionNo);
    const branchUnitId = rows[0].branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    const targetStatus = dto.status !== undefined ? await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status, dto.amount || 0) : rows[0].status;
    if (this.isSubmittedStatus(targetStatus)) this.assertCashAdvanceDtoReady(dto);

    let resultingBatchNo = batchNo;
    await this.prisma.$transaction(async (tx) => {
      // Evaluated against the newly selected type and amount, excluding this record's own usage.
      const limitEvaluation = this.isSubmittedStatus(targetStatus)
        ? await this.assertSubmissionLimits(tx, user, companyId, branchUnitId, targetStatus, {
            partyCode: dto.partyCode,
            amount: dto.amount,
            exchangeRate: dto.exchangeRate,
            currencyCode: dto.currency,
            cashAdvanceTypeId: dto.cashAdvanceTypeId,
            excludeId: rows[0].id,
            overLimitAcknowledged: dto.overLimitAcknowledged,
          })
        : null;
      const temporaryBatchNo = rows[0].temporaryTransactionNo;
      const requestedBatchNo = dto.transactionNo ?? dto.transNo ?? batchNo;
      const assignedBatchNo = !temporaryBatchNo
        ? batchNo
        : targetStatus === CashAdvanceStatus.DRAFT
          ? await resolveUnissuedTransactionNumber(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CashAdvanceModuleCode,
                requestedTransactionNumber: requestedBatchNo,
                temporaryTransactionNumber: temporaryBatchNo,
                isIssued: (value) => this.isBatchNoIssued(companyId, value, tx, rows[0].id),
              },
              this.core.numberingReferences(),
            )
          : await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CashAdvanceModuleCode,
                requestedTransactionNumber: pickRequestedTransactionNumber(temporaryBatchNo, requestedBatchNo),
                isIssued: (value) => this.isBatchNoIssued(companyId, value, tx, rows[0].id),
              },
              this.core.numberingReferences(),
            );
      resultingBatchNo = assignedBatchNo;
      const header = await this.createRows(
        user,
        companyId,
        branchUnitId,
        assignedBatchNo,
        { ...dto, status: targetStatus },
        tx,
        rows[0].id,
        targetStatus === CashAdvanceStatus.DRAFT ? rows[0].temporaryTransactionNo : null,
        rows[0].cashAdvanceTypeSnapshot,
        limitEvaluation,
      );
      await this.writeAuditEvent(
        user,
        companyId,
        header.id,
        assignedBatchNo,
        'UPDATE',
        `Cash Advance ${assignedBatchNo} was saved.`,
        { fromStatus: rows[0].status, status: header.status, ...limitAuditDetails(limitEvaluation) },
        tx,
      );
    });
    this.realtime?.signalApprovalSubmitted(companyId, CashAdvanceModuleCode, targetStatus);

    return this.findOne(user, resultingBatchNo);
  }

  async updateEventDate(user: AuthUser, id: string, eventDate: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.UPDATE, 'You do not have permission to update this Cash Advance.');
    const rows = await this.findBatchRows(companyId, id);
    if (!rows.length) throw new NotFoundException('Cash Advance record not found.');
    if (rows[0].status !== CashAdvanceStatus.POSTED) throw new BadRequestException('Record the actual event date after the Cash Advance is approved.');
    const snapshot = rows[0].cashAdvanceTypeSnapshot;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.dueDateBasis === 'CASH_RELEASE')
      throw new BadRequestException('This Cash Advance does not use an event-based due date.');
    // Accept a date (YYYY-MM-DD) or an exact ISO date-time so hour-based terms can count from the actual arrival time.
    const parsed = new Date(eventDate);
    if (!/^\d{4}-\d{2}-\d{2}($|T)/.test(eventDate) || Number.isNaN(parsed.getTime())) throw new BadRequestException('Enter a valid event date.');
    const hasSnapshotTerm = typeof snapshot.term === 'number';
    const term = hasSnapshotTerm
      ? (snapshot.term as number)
      : (await this.moduleSettings.getCashAdvanceSettings(companyId, rows[0].branchUnitId)).defaultLiquidationHours;
    const dueAt = calculateCashAdvanceDueAt(parsed, term, hasSnapshotTerm ? normalizeCashAdvanceTermUnit(snapshot.termUnit) : 'HOUR');
    await this.prisma.cashAdvance.update({
      where: { id: rows[0].id },
      data: {
        actualEventDate: toDueDateOnly(parsed),
        actualEventAt: eventDate.includes('T') ? parsed : null,
        liquidationDueAt: dueAt,
        liquidationDueDate: toDueDateOnly(dueAt),
        liquidationReminderSentAt: null,
        overdueAlertSentAt: null,
      },
    });
    return this.findOne(user, id);
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateCashAdvanceStatusDto) {
    if (dto.status === CashAdvanceStatus.CLOSED) {
      throw new BadRequestException('Close Cash Advance through settlement reconciliation.');
    }
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      CashAdvanceModuleCode,
      dto.status === CashAdvanceStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change this Cash Advance status.',
    );
    const rows = await this.findBatchRows(companyId, id);

    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }

    const recordAmount = rows.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status, recordAmount);
    const approvalEnabled =
      (await this.resolveApprovalAwareSubmissionStatus(companyId, CashAdvanceStatus.FOR_APPROVAL, recordAmount)) === CashAdvanceStatus.FOR_APPROVAL;
    if (!approvalEnabled && rows[0].status === CashAdvanceStatus.CANCELLED && targetStatus !== CashAdvanceStatus.POSTED) {
      throw new BadRequestException('A cancelled Cash Advance can only be restored to Saved.');
    }
    if (
      approvalEnabled &&
      (rows[0].status === CashAdvanceStatus.CANCELLED || (rows[0].status === CashAdvanceStatus.POSTED && targetStatus === CashAdvanceStatus.DRAFT))
    ) {
      throw new BadRequestException('This status action is available only when approval is disabled.');
    }
    if (rows.every((row) => row.status === targetStatus)) return this.findOne(user, id);
    rows.forEach((row) => assertTransactionStatusChange(row, targetStatus));
    if (targetStatus !== rows[0].status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, rows, targetStatus);
    }
    if (this.isSubmittedStatus(targetStatus)) this.assertCashAdvanceRowsReady(rows);
    const statusBranchUnitId = rows[0].branchUnitId ?? (await this.resolveBranchUnitId(companyId));

    const batchNo = getBatchTransNo(rows[0].transactionNo);
    let finalBatchNo = batchNo;
    const actionDate = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Resubmission and restore re-check both limits against current utilization.
      const limitEvaluation = this.isSubmittedStatus(targetStatus)
        ? await this.assertSubmissionLimits(tx, user, companyId, statusBranchUnitId, targetStatus, {
            partyCode: rows[0].partyCodeSnapshot,
            amount: rows[0].amount.toString(),
            exchangeRate: rows[0].exchangeRate.toString(),
            currencyCode: rows[0].currencyCode,
            cashAdvanceTypeId: rows[0].cashAdvanceTypeId?.toString(),
            excludeId: rows[0].id,
            overLimitAcknowledged: dto.overLimitAcknowledged,
          })
        : null;
      finalBatchNo =
        targetStatus !== CashAdvanceStatus.DRAFT && rows[0].temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: statusBranchUnitId,
                companyId,
                moduleCode: CashAdvanceModuleCode,
                requestedTransactionNumber: pickRequestedTransactionNumber(rows[0].temporaryTransactionNo, batchNo),
                isIssued: (value) => this.isBatchNoIssued(companyId, value, tx, rows[0].id),
              },
              this.core.numberingReferences(),
            )
          : batchNo;
      await tx.cashAdvance.updateMany({
        where: { companyId, transactionNo: batchNo, deletedAt: null },
        data: {
          transactionNo: finalBatchNo,
          temporaryTransactionNo: null,
          status: targetStatus,
          ...(limitEvaluation ? { limitEvaluation } : {}),
          ...(targetStatus === CashAdvanceStatus.DRAFT || targetStatus === CashAdvanceStatus.FOR_APPROVAL ? { approvedAmount: null } : {}),
          returnedForCorrectionAt:
            targetStatus === CashAdvanceStatus.DRAFT && rows[0].status === CashAdvanceStatus.FOR_APPROVAL
              ? actionDate
              : targetStatus === CashAdvanceStatus.FOR_APPROVAL
                ? null
                : rows[0].returnedForCorrectionAt,
          updatedByUserId: user.id,
          ...(targetStatus === CashAdvanceStatus.POSTED
            ? { postedByUserId: user.id, postedAt: actionDate, approvedByUserId: user.id, approvedAt: actionDate }
            : {}),
          ...(rows[0].status === CashAdvanceStatus.POSTED && targetStatus !== CashAdvanceStatus.POSTED
            ? { postedByUserId: null, postedAt: null, approvedByUserId: null, approvedAt: null }
            : {}),
          ...(targetStatus === CashAdvanceStatus.DISAPPROVED ? { disapprovedByUserId: user.id, disapprovedAt: actionDate } : {}),
          ...(targetStatus === CashAdvanceStatus.CANCELLED ? { cancelledByUserId: user.id, cancelledAt: actionDate } : {}),
          ...(rows[0].status === CashAdvanceStatus.CANCELLED ? { cancelledByUserId: null, cancelledAt: null } : {}),
        },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        rows[0].id,
        finalBatchNo,
        'STATUS_CHANGE',
        `Cash Advance ${finalBatchNo} status changed from ${rows[0].status} to ${targetStatus}.`,
        { fromStatus: rows[0].status, status: targetStatus, ...limitAuditDetails(limitEvaluation) },
        tx,
      );
    });
    this.realtime?.signalApprovalSubmitted(companyId, CashAdvanceModuleCode, targetStatus);

    return this.findOne(user, finalBatchNo);
  }

  async submitApproval(user: AuthUser, id: string) {
    return this.updateStatus(user, id, { status: CashAdvanceStatus.FOR_APPROVAL });
  }

  async remove(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.CANCEL, 'You do not have permission to delete this Cash Advance draft.');
    const rows = await this.findBatchRows(companyId, id);

    if (rows.length === 0) {
      throw new NotFoundException('Cash Advance record not found.');
    }

    rows.forEach(assertDraftCanBeDeleted);
    await this.assertStatusChangeAllowedWhenUsed(companyId, rows, CashAdvanceStatus.CANCELLED);
    const batchNo = getBatchTransNo(rows[0].transactionNo);
    await this.prisma.$transaction(async (tx) => {
      await tx.cashAdvance.updateMany({
        where: { companyId, transactionNo: batchNo, deletedAt: null },
        data: {
          deletedAt: new Date(),
          updatedByUserId: user.id,
        },
      });

      await this.writeAuditEvent(user, companyId, rows[0].id, batchNo, 'DELETE', `Draft Cash Advance ${batchNo} was deleted.`, { status: rows[0].status }, tx);
    });

    return { message: 'Cash Advance draft deleted successfully.' };
  }

  private async assertStatusChangeAllowedWhenUsed(
    companyId: number,
    rows: Array<{ id: bigint; transactionNo: string; legacyId?: string | null }>,
    targetStatus: CashAdvanceStatus,
  ) {
    const advanceIds = rows.map((row) => row.id);

    const [cashUsage, disbursementUsage] = await Promise.all([
      this.prisma.cashVoucherDetail.findFirst({
        where: {
          companyId,
          cashAdvanceId: { in: advanceIds },
          voucher: {
            deletedAt: null,
            status: { in: ActiveCashVoucherStatuses },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
      this.prisma.disbursementVoucherDetail.findFirst({
        where: {
          companyId,
          cashAdvanceId: { in: advanceIds },
          voucher: {
            deletedAt: null,
            status: { in: ActiveDisbursementVoucherStatuses },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
    ]);

    if (cashUsage || disbursementUsage) {
      const usedBy = cashUsage?.voucher?.transactionNo || disbursementUsage?.voucher?.transactionNo;
      if (targetStatus === CashAdvanceStatus.CANCELLED) {
        throw new BadRequestException(
          usedBy
            ? `Cannot cancel: this transaction is used by ${usedBy}.`
            : `Cannot cancel: this transaction is used by a Cash Voucher or Disbursement Voucher.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change Cash Advance ${rows[0].transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change Cash Advance ${rows[0].transactionNo} because it is already used in a Cash Voucher or Disbursement Voucher.`,
      );
    }
  }

  private async createRows(
    user: AuthUser,
    companyId: number,
    branchUnitId: number,
    batchNo: string,
    dto: CreateCashAdvanceDto,
    tx: Prisma.TransactionClient,
    existingHeaderId?: bigint,
    temporaryTransactionNo?: string | null,
    _existingTypeSnapshot?: Prisma.JsonValue,
    limitEvaluation: CashAdvanceLimitEvaluationSnapshot | null = null,
  ) {
    const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId);
    const status = dto.status ?? CashAdvanceStatus.DRAFT;
    const cashAdvanceType = dto.cashAdvanceTypeId
      ? await tx.cashAdvanceType.findFirst({
          where: { id: parsePositiveBigIntId(dto.cashAdvanceTypeId, 'Cash Advance Type ID'), companyId, status: 'ACTIVE' },
          include: { liquidationTerm: true },
        })
      : null;
    if (dto.cashAdvanceTypeId && !cashAdvanceType) throw new BadRequestException('Select an active Cash Advance Type.');
    if (!cashAdvanceType) throw new BadRequestException('Select a Cash Advance Type.');
    const effectiveDueDateBasis = resolveCashAdvanceDueDateBasis(cashAdvanceType.dueDateBasis, settings.defaultDueDateBasis);
    // Without a type term the company default is elapsed hours (48 unless configured).
    const effectiveTerm = cashAdvanceType.liquidationTerm?.period ?? settings.defaultLiquidationHours;
    const effectiveTermUnit: CashAdvanceTermUnit = cashAdvanceType.liquidationTerm?.dateMode ?? 'HOUR';
    if (effectiveDueDateBasis === 'ACTUAL_ARRIVAL' && !dto.expectedEventAt && status !== CashAdvanceStatus.DRAFT) {
      throw new BadRequestException('Enter the expected arrival date and time.');
    }
    if (cashAdvanceType && effectiveDueDateBasis !== 'CASH_RELEASE' && !dto.expectedEventAt && !dto.expectedEventDate && status !== CashAdvanceStatus.DRAFT) {
      throw new BadRequestException('Enter the expected arrival or activity completion date.');
    }
    const recipientCode = dto.partyCode?.trim() ?? '';
    const recipientName = dto.partyName?.trim() ?? '';
    if (status !== CashAdvanceStatus.DRAFT && (!recipientCode || !recipientName)) {
      throw new BadRequestException('Select an Advance Recipient.');
    }

    // The Cash Advance Type maps directly to its Employee Advance account; no Disbursement Type is involved.
    const disbursementAccount = await resolveCashAdvanceTypeAccount(tx, companyId, cashAdvanceType.advanceAccountId);
    const accountCode = disbursementAccount.accountCode;

    const projectName = cleanOptional(dto.projectName) ?? cleanOptional(dto.projectRef);
    const project =
      dto.projectId || dto.projectCode || projectName
        ? await tx.projectMaintenance.findFirst({
            where: {
              companyId,
              deletedAt: null,
              ...(dto.projectId
                ? { id: parsePositiveBigIntId(dto.projectId, 'Project ID') }
                : dto.projectCode
                  ? { projectCode: dto.projectCode.trim() }
                  : { projectName: projectName! }),
            },
          })
        : null;
    if ((dto.projectId || dto.projectCode || projectName) && !project) {
      throw new BadRequestException('Project does not belong to this company.');
    }

    const fromBank = dto.fromBankId
      ? await tx.bankAccount.findFirst({
          where: { id: parsePositiveBigIntId(dto.fromBankId, 'From Bank ID'), companyId, status: 'ACTIVE' },
        })
      : null;
    if (dto.fromBankId && !fromBank) {
      throw new BadRequestException('From Bank does not belong to this company.');
    }

    const findEmployee = async (code: string, label: string) => {
      if (!code) return null;
      const party = await tx.party.findFirst({ where: { companyId, partyCodeNo: code, deletedAt: null }, select: { id: true } });
      if (!party) throw new BadRequestException(`${label} ${code} does not belong to this company.`);
      return party;
    };
    const recipient = await findEmployee(recipientCode, 'Advance Recipient');
    const requestorCode = dto.requestorCode?.trim() ?? '';
    const requestor = await findEmployee(requestorCode, 'Requestor');

    const rcName = cleanOptional(dto.responsibilityCenter) || cleanOptional(dto.costCenter);
    const rcCode = cleanOptional(dto.responsibilityCenterCode);
    const rcId = cleanOptional(dto.responsibilityCenterId);
    const responsibilityCenter =
      rcId || rcCode || rcName
        ? await tx.responsibilityCenter.findFirst({
            where: {
              companyId,
              deletedAt: null,
              ...(rcId ? { id: parsePositiveBigIntId(rcId, 'Responsibility center ID') } : rcCode ? { code: rcCode } : { name: rcName! }),
            },
          })
        : null;
    if ((rcId || rcCode || rcName) && !responsibilityCenter) {
      throw new BadRequestException('Responsibility center does not belong to this company.');
    }
    let selectedTerm = null as Awaited<ReturnType<typeof tx.term.findFirst>>;
    if (settings.allowLiquidationTermOverride && dto.liquidationTermId !== undefined) {
      selectedTerm = dto.liquidationTermId
        ? await tx.term.findFirst({
            where: { id: parsePositiveBigIntId(dto.liquidationTermId, 'Liquidation Term ID'), companyId, deletedAt: null, status: 'ACTIVE' },
          })
        : null;
    }
    if (settings.allowLiquidationTermOverride && dto.liquidationTermId && !selectedTerm) {
      throw new BadRequestException('Liquidation Term does not belong to this company or is inactive.');
    }
    // Fund-release basis: the clock starts when the first release CV/DV posts (see CashAdvanceSettlementService.stampReleaseDueDate).
    // Event basis: provisional from the expected arrival, recomputed when the actual arrival is recorded.
    const liquidationDueAt =
      effectiveDueDateBasis === 'CASH_RELEASE' || !(dto.expectedEventAt || dto.expectedEventDate)
        ? null
        : calculateCashAdvanceDueAt(
            (effectiveTermUnit === 'HOUR' ? dto.expectedEventAt : undefined) || dto.expectedEventDate || toDueDateOnly(new Date(dto.expectedEventAt!)),
            effectiveTerm,
            effectiveTermUnit,
          );
    const liquidationDueDate = liquidationDueAt ? toDueDateOnly(liquidationDueAt) : null;
    const amount = new Prisma.Decimal((dto.amount || '0.00').replaceAll(',', '').trim() || '0.00');
    const latestDateNeeded = this.dateNeededAt(dto.documentDate, settings);
    const requestedDateNeeded = dto.dateNeededAt ? new Date(dto.dateNeededAt) : latestDateNeeded;
    if (requestedDateNeeded < new Date(dto.documentDate) || requestedDateNeeded > latestDateNeeded) {
      throw new BadRequestException('Date Needed must be between the CA Date and the configured Date Needed limit.');
    }
    const headerData = {
      companyId,
      branchUnitId,
      cashAdvanceTypeId: cashAdvanceType?.id ?? null,
      cashAdvanceTypeSnapshot: cashAdvanceType
        ? {
            name: cashAdvanceType.name,
            liquidationRequired: true,
            dueDateBasis: effectiveDueDateBasis,
            defaultPaymentTypeId: cashAdvanceType.defaultPaymentTypeId?.toString() ?? null,
            defaultDisbursementMethod: cashAdvanceType.defaultDisbursementMethod ?? null,
            liquidationTermId: cashAdvanceType.liquidationTermId?.toString() ?? null,
            liquidationTermName: cashAdvanceType.liquidationTerm?.name ?? null,
            term: effectiveTerm,
            termUnit: effectiveTermUnit,
            limit: cashAdvanceType.limit?.toString() ?? null,
            allowPartialReturns: settings.allowPartialReturns,
            allowExcessReimbursement: settings.allowExcessReimbursement,
            allowMultipleLiquidationJvs: settings.allowMultipleLiquidationJvs,
          }
        : undefined,
      expectedEventDate: dto.expectedEventAt ? toDueDateOnly(new Date(dto.expectedEventAt)) : dto.expectedEventDate ? new Date(dto.expectedEventDate) : null,
      expectedEventAt: dto.expectedEventAt ? new Date(dto.expectedEventAt) : null,
      partyId: recipient?.id ?? null,
      partyCodeSnapshot: recipientCode,
      partyNameSnapshot: recipientName,
      requestorPartyId: requestor?.id ?? null,
      requestorCodeSnapshot: requestorCode || null,
      requestorNameSnapshot: cleanOptional(dto.requestorName),
      disbursementTypeId: null,
      disbursementTypeSnapshot: null,
      disbursementAccountId: disbursementAccount.id,
      accountCodeSnapshot: accountCode,
      accountTitleSnapshot: disbursementAccount.accountTitle,
      particulars: cleanOptional(dto.particulars),
      transactionNo: batchNo,
      temporaryTransactionNo: temporaryTransactionNo ?? null,
      documentDate: new Date(dto.documentDate),
      liquidationDueDate,
      liquidationDueAt,
      liquidationReminderSentAt: null,
      overdueAlertSentAt: null,
      liquidationTermId: selectedTerm?.id ?? null,
      liquidationTermNameSnapshot: selectedTerm?.name ?? null,
      liquidationTermPeriodSnapshot: selectedTerm?.period ?? null,
      liquidationTermUnitSnapshot: selectedTerm?.dateMode ?? null,
      dateNeededAt: requestedDateNeeded,
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      responsibilityCenterSnapshot: responsibilityCenter?.name ?? null,
      responsibilityCenterCodeSnapshot: responsibilityCenter?.code ?? null,
      projectId: project?.id ?? null,
      projectNameSnapshot: project?.projectName ?? cleanOptional(dto.projectName) ?? cleanOptional(dto.projectRef),
      projectCodeSnapshot: project?.projectCode ?? cleanOptional(dto.projectCode),
      currencyCode: dto.currency?.trim() || 'PHP',
      exchangeRate: new Prisma.Decimal((dto.exchangeRate || '1.0000').replaceAll(',', '').trim() || '1.0000'),
      amount,
      approvedAmount: null,
      paymentMethod: dto.paymentMethod === undefined ? undefined : cleanOptional(dto.paymentMethod),
      fromBankId: dto.fromBankId === undefined ? undefined : (fromBank?.id ?? null),
      fromAccountNo: dto.fromBankId === undefined ? undefined : (fromBank?.accountNumber ?? null),
      toBank: dto.toBank === undefined ? undefined : cleanOptional(dto.toBank),
      toAccountNo: dto.toAccountNo === undefined ? undefined : cleanOptional(dto.toAccountNo),
      remarks: cleanOptional(dto.remarks),
      status,
      // Drafts carry no submission evaluation; the form shows a live summary instead.
      limitEvaluation: limitEvaluation ? (limitEvaluation as unknown as Prisma.InputJsonObject) : Prisma.DbNull,
      updatedByUserId: user.id,
    };
    const header = existingHeaderId
      ? await tx.cashAdvance.update({ where: { id: existingHeaderId }, data: headerData })
      : await tx.cashAdvance.create({ data: { ...headerData, createdByUserId: user.id, ...this.getPostedAuditData(status, user.id) } });
    return header;
  }

  private async findBatchRows(companyId: number, id: string) {
    const trimmedId = id.trim();
    let batchNo = getBatchTransNo(trimmedId);

    let rows = await this.prisma.cashAdvance.findMany({
      where: { companyId, deletedAt: null, transactionNo: batchNo },
      include: CashAdvanceInclude,
      orderBy: { transactionNo: 'asc' },
    });

    if (rows.length === 0 && /^\d+$/.test(trimmedId)) {
      const single = await this.prisma.cashAdvance.findFirst({
        where: { companyId, id: BigInt(trimmedId), deletedAt: null },
        select: { transactionNo: true },
      });
      if (single) {
        batchNo = getBatchTransNo(single.transactionNo);
        rows = await this.prisma.cashAdvance.findMany({
          where: { companyId, deletedAt: null, transactionNo: batchNo },
          include: CashAdvanceInclude,
          orderBy: { transactionNo: 'asc' },
        });
      }
    }

    return rows;
  }

  private async isBatchNoIssued(companyId: number, transactionNo: string, tx: Prisma.TransactionClient = this.prisma, excludedId?: bigint) {
    const batchNo = getBatchTransNo(transactionNo);
    const count = await tx.cashAdvance.count({
      where: { companyId, transactionNo: batchNo, ...(excludedId ? { id: { not: excludedId } } : {}) },
    });
    return count > 0;
  }

  private async mapGroups(rows: CashAdvanceBatchRow[]) {
    const groups = new Map<string, CashAdvanceBatchRow[]>();

    for (const row of rows) {
      const batchNo = getBatchTransNo(row.transactionNo);
      groups.set(batchNo, [...(groups.get(batchNo) ?? []), row]);
    }

    const advanceIds = rows.map((row) => row.id);
    const [cashUsage, disbursementUsage] = advanceIds.length
      ? await Promise.all([
          this.prisma.cashVoucherDetail.findMany({
            where: {
              companyId: rows[0].companyId,
              cashAdvanceId: { in: advanceIds },
              voucher: { deletedAt: null, status: { in: ActiveCashVoucherStatuses } },
            },
            select: { cashAdvanceId: true },
          }),
          this.prisma.disbursementVoucherDetail.findMany({
            where: {
              companyId: rows[0].companyId,
              cashAdvanceId: { in: advanceIds },
              voucher: { deletedAt: null, status: { in: ActiveDisbursementVoucherStatuses } },
            },
            select: { cashAdvanceId: true },
          }),
        ])
      : [[], []];
    const usedAdvanceIds = new Set([...cashUsage, ...disbursementUsage].map((usage) => usage.cashAdvanceId?.toString()));

    const userIds = new Set<number>();
    for (const row of rows) {
      if (row.createdByUserId) userIds.add(row.createdByUserId);
      if (row.updatedByUserId) userIds.add(row.updatedByUserId);
    }

    const userNames = await this.core.auditUserNames([...userIds]);
    const settingsByBranch = new Map<string, ReturnType<CashAdvanceSettingsService['getCashAdvanceSettings']>>();

    return Promise.all(
      [...groups.entries()].map(async ([batchNo, batchRows]) => {
        const first = batchRows[0];
        const settingsKey = `${first.companyId}:${first.branchUnitId}`;
        const settingsPromise = settingsByBranch.get(settingsKey) ?? this.moduleSettings.getCashAdvanceSettings(first.companyId, first.branchUnitId);
        settingsByBranch.set(settingsKey, settingsPromise);
        const settings = await settingsPromise;
        const amount = Number(first.amount);
        const accountTitle = first.accountTitleSnapshot ?? first.disbursementAccount?.accountTitle ?? '';
        const disbursementTypeName = first.disbursementType?.name ?? first.disbursementTypeSnapshot ?? null;
        const accountingEntries = [
          {
            id: `${batchNo}-accounting-1`,
            accountCode: first.accountCodeSnapshot,
            accountTitle,
            debit: amount.toFixed(2),
            credit: '',
            partyCode: first.partyCodeSnapshot,
            partyName: first.partyNameSnapshot,
            particulars: first.particulars ?? '',
            responsibilityCenter: first.responsibilityCenterSnapshot ?? '',
          },
        ];

        return {
          id: first.id.toString(),
          transactionNo: batchNo,
          temporaryTransactionNo: first.temporaryTransactionNo,
          approvalAmountEnabled: settings.approvalAmountEnabled,
          cashAdvanceTypeId: first.cashAdvanceTypeId?.toString() ?? null,
          cashAdvanceTypeName:
            typeof first.cashAdvanceTypeSnapshot === 'object' &&
            first.cashAdvanceTypeSnapshot &&
            !Array.isArray(first.cashAdvanceTypeSnapshot) &&
            typeof first.cashAdvanceTypeSnapshot.name === 'string'
              ? first.cashAdvanceTypeSnapshot.name
              : '',
          expectedEventDate: first.expectedEventDate?.toISOString().slice(0, 10) ?? '',
          actualEventDate: first.actualEventDate?.toISOString().slice(0, 10) ?? '',
          expectedEventAt: first.expectedEventAt?.toISOString() ?? '',
          actualEventAt: first.actualEventAt?.toISOString() ?? '',
          documentDate: first.documentDate.toISOString().slice(0, 10),
          liquidationDueDate: first.liquidationDueDate?.toISOString().slice(0, 10) ?? '',
          liquidationDueAt: first.liquidationDueAt?.toISOString() ?? '',
          releasedAt: first.releasedAt?.toISOString() ?? '',
          dueDateBasis: snapshotDueDateBasis(first.cashAdvanceTypeSnapshot),
          liquidationTermId: first.liquidationTermId?.toString() ?? null,
          liquidationTermName: first.liquidationTermNameSnapshot ?? '',
          dateNeededAt: first.dateNeededAt?.toISOString() ?? '',
          partyCode: first.partyCodeSnapshot,
          partyName: first.partyNameSnapshot,
          requestorCode: first.requestorCodeSnapshot ?? '',
          requestorName: first.requestorNameSnapshot ?? '',
          particulars: first.particulars ?? '',
          approvedAmount: first.approvedAmount?.toFixed(2) ?? null,
          projectCode: first.projectCodeSnapshot ?? '',
          projectName: first.projectNameSnapshot ?? '',
          disbursementTypeId: first.disbursementTypeId?.toString() ?? null,
          disbursementTypeSnapshot: first.disbursementTypeSnapshot ?? null,
          disbursementType: disbursementTypeName,
          disbursementAccountId: first.disbursementAccountId?.toString() ?? null,
          creditAccountId: first.disbursementAccountId?.toString() ?? null,
          accountCode: first.accountCodeSnapshot,
          accountTitle: accountTitle,
          costCenter: first.responsibilityCenterSnapshot ?? '',
          amount,
          paymentMethod: first.paymentMethod ?? '',
          fromBankId: first.fromBankId?.toString() ?? '',
          fromAccountNo: first.fromAccountNo ?? '',
          toBank: first.toBank ?? '',
          toAccountNo: first.toAccountNo ?? '',
          remarks: first.remarks ?? '',
          status: first.status,
          limitEvaluation: (first.limitEvaluation as unknown as CashAdvanceLimitEvaluationSnapshot | null) ?? null,
          hasActiveVoucherUsage: batchRows.some((row) => usedAdvanceIds.has(row.id.toString())),
          formValues: {
            cashAdvanceTypeId: first.cashAdvanceTypeId?.toString() ?? '',
            expectedEventDate: first.expectedEventDate?.toISOString().slice(0, 10) ?? '',
            actualEventDate: first.actualEventDate?.toISOString().slice(0, 10) ?? '',
            expectedEventAt: first.expectedEventAt?.toISOString() ?? '',
            actualEventAt: first.actualEventAt?.toISOString() ?? '',
            disbursementTypeId: first.disbursementTypeId?.toString() ?? undefined,
            disbursementType: disbursementTypeName ?? undefined,
            disbursementAccountId: first.disbursementAccountId?.toString() ?? undefined,
            creditAccountId: first.disbursementAccountId?.toString() ?? undefined,
            accountCode: first.accountCodeSnapshot,
            accountTitle: accountTitle,
            accountingEntries,
            attachments: [],
            contractNo: '',
            costCenter: first.responsibilityCenterSnapshot ?? '',
            currency: first.currencyCode,
            documentDate: first.documentDate.toISOString().slice(0, 10),
            liquidationDueDate: first.liquidationDueDate?.toISOString().slice(0, 10) ?? '',
            liquidationDueAt: first.liquidationDueAt?.toISOString() ?? '',
            liquidationTermId: first.liquidationTermId?.toString() ?? '',
            liquidationTermName: first.liquidationTermNameSnapshot ?? '',
            dateNeededAt: first.dateNeededAt?.toISOString() ?? '',
            exchangeRate: Number(first.exchangeRate).toFixed(2),
            amount: amount.toFixed(2),
            partyCode: first.partyCodeSnapshot,
            partyName: first.partyNameSnapshot,
            requestorCode: first.requestorCodeSnapshot ?? '',
            requestorName: first.requestorNameSnapshot ?? '',
            particulars: first.particulars ?? '',
            responsibilityCenterId: first.responsibilityCenterId?.toString() ?? '',
            responsibilityCenter: first.responsibilityCenterSnapshot ?? '',
            projectCode: first.projectCodeSnapshot ?? '',
            projectName: first.projectNameSnapshot ?? '',
            projectRef: first.projectNameSnapshot ?? '',
            paymentMethod: first.paymentMethod ?? '',
            fromBankId: first.fromBankId?.toString() ?? '',
            fromAccountNo: first.fromAccountNo ?? '',
            toBank: first.toBank ?? '',
            toAccountNo: first.toAccountNo ?? '',
            remarks: first.remarks ?? '',
            status: first.status,
            totalAmount: amount.toFixed(2),
            transactionNo: batchNo,
          },
          createdBy: first.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(first.createdByUserId) ?? null),
          createdAt: first.createdAt.toISOString(),
          updatedBy: (first.updatedByUserId && userNames.get(first.updatedByUserId)) ?? null,
          updatedAt: first.updatedAt.toISOString(),
        };
      }),
    );
  }

  private normalizeStatus(status?: string) {
    if (!status?.trim() || status === 'all') {
      return null;
    }

    const normalized = status.trim().toUpperCase().replaceAll(' ', '_');
    return Object.values(CashAdvanceStatus).includes(normalized as CashAdvanceStatus) ? (normalized as CashAdvanceStatus) : null;
  }

  private isSubmittedStatus(status: CashAdvanceStatus) {
    return status === CashAdvanceStatus.FOR_APPROVAL || status === CashAdvanceStatus.POSTED;
  }

  private assertCashAdvanceDtoReady(dto: CreateCashAdvanceDto) {
    if (!dto.partyCode?.trim() || !dto.partyName?.trim() || !(Number((dto.amount ?? '0').replaceAll(',', '')) > 0)) {
      throw new BadRequestException('Select an Advance Recipient and enter a non-zero amount before submitting.');
    }
  }

  private assertCashAdvanceRowsReady(rows: CashAdvanceBatchRow[]) {
    if (
      rows.some(
        (row) => row.status === CashAdvanceStatus.DRAFT && snapshotDueDateBasis(row.cashAdvanceTypeSnapshot) === 'ACTUAL_ARRIVAL' && !row.expectedEventAt,
      )
    ) {
      throw new BadRequestException('Enter the expected arrival date and time.');
    }
    if (rows.some((row) => !row.accountCodeSnapshot?.trim())) {
      throw new BadRequestException('Select a default account before submitting this Cash Advance.');
    }

    if (!rows.some((row) => row.partyCodeSnapshot?.trim() && row.partyNameSnapshot?.trim() && Number(row.amount) > 0)) {
      throw new BadRequestException('Select an Advance Recipient and enter a non-zero amount before submitting.');
    }
  }

  private getActiveCompanyId(user: AuthUser): number {
    if (!user.companyId) {
      throw new BadRequestException('Select an active company first.');
    }
    return user.companyId;
  }

  private dateNeededAt(documentDate: string, settings: CashAdvanceSettings): Date {
    const date = new Date(documentDate);
    const hours = settings.dueOffset * (settings.dueOffsetUnit === 'DAYS' ? 24 : 1);
    return new Date(date.getTime() + hours * 60 * 60 * 1000);
  }

  async getEmployeeBalances(user: AuthUser, query: { partyCodes: string[]; cashAdvanceTypeId?: string; branchUnitId?: number | string; excludeId?: string }) {
    const companyId = this.getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.VIEW, 'You do not have permission to view Cash Advances.');
    const excludeRow = query.excludeId ? (await this.findBatchRows(companyId, query.excludeId))[0] : undefined;
    const branchUnitId = excludeRow?.branchUnitId ?? (await this.resolveBranchUnitId(companyId, query.branchUnitId));
    const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId);
    const partyCodes = [...new Set(query.partyCodes.map((code) => code.trim()).filter(Boolean))];
    const records = await Promise.all(
      partyCodes.map(async (partyCode) => {
        const balance = await this.requireLimits().getBalance({
          companyId,
          branchUnitId,
          partyCode,
          cashAdvanceTypeId: query.cashAdvanceTypeId ? parsePositiveBigIntId(query.cashAdvanceTypeId, 'Cash Advance Type ID') : undefined,
          amount: 0,
          excludeId: excludeRow?.id,
          settings,
        });
        const { employee, type } = balance.evaluation;
        return {
          partyId: balance.party.id.toString(),
          partyCode: balance.party.partyCodeNo,
          partyName: balance.partyName,
          baseCurrencyCode: balance.baseCurrencyCode,
          employee: {
            limit: employee.limit,
            utilized: employee.utilized,
            remaining: employee.remaining,
            available: employee.available,
            existingOverLimit: employee.existingOverLimit,
          },
          type: {
            cashAdvanceTypeId: type.cashAdvanceTypeId,
            cashAdvanceTypeName: type.cashAdvanceTypeName,
            limit: type.limit,
            utilized: type.utilized,
            remaining: type.remaining,
            available: type.available,
            existingOverLimit: type.existingOverLimit,
          },
          // Lower available balance of the configured limits; null when neither is configured.
          ...summarizeCashAdvanceLimitCapacity(employee, type),
          overLimitSubmission: settings.overLimitSubmission,
          hasActiveAdvance: balance.active.length > 0,
        };
      }),
    );
    return { records };
  }

  /** Request policy plus the employee and type limits; runs inside the submission transaction. */
  private assertSubmissionLimits(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    companyId: number,
    branchUnitId: number,
    targetStatus: CashAdvanceStatus,
    input: {
      partyCode?: string;
      amount?: string;
      exchangeRate?: string;
      currencyCode?: string | null;
      cashAdvanceTypeId?: string | null;
      excludeId?: bigint;
      overLimitAcknowledged?: boolean;
    },
  ) {
    if (!input.cashAdvanceTypeId) throw new BadRequestException('Select an active Cash Advance Type.');
    return this.requireLimits().assertSubmission(tx, {
      companyId,
      branchUnitId,
      partyCode: input.partyCode ?? '',
      cashAdvanceTypeId: parsePositiveBigIntId(input.cashAdvanceTypeId, 'Cash Advance Type ID'),
      amount: normalizeDecimalInput(input.amount, '0'),
      exchangeRate: normalizeDecimalInput(input.exchangeRate, '1'),
      currencyCode: input.currencyCode,
      excludeId: input.excludeId,
      // Submission resolves to FOR_APPROVAL only when an active CA approval workflow exists.
      approvalWorkflowActive: targetStatus === CashAdvanceStatus.FOR_APPROVAL,
      overLimitAcknowledged: input.overLimitAcknowledged,
      userId: user.id,
    });
  }

  private requireLimits() {
    if (!this.limits) throw new Error('CashAdvanceLimitService is not configured.');
    return this.limits;
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number | string | null): Promise<number> {
    const parsedBranchUnitId = requestedBranchUnitId ? Number(requestedBranchUnitId) : undefined;

    if (parsedBranchUnitId !== undefined && !Number.isInteger(parsedBranchUnitId)) {
      throw new BadRequestException('Select an active branch.');
    }

    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(parsedBranchUnitId ? { id: parsedBranchUnitId } : {}),
        type: {
          in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE],
        },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });

    if (!branch) {
      throw new BadRequestException('Select an active branch.');
    }

    return branch.id;
  }

  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: CashAdvanceStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== CashAdvanceStatus.FOR_APPROVAL && requestedStatus !== CashAdvanceStatus.POSTED) {
      return requestedStatus;
    }
    // Same rule lookup as the approval inbox, matched by amount.
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, CashAdvanceModuleCode, amount);
    if (path.length && requestedStatus === CashAdvanceStatus.POSTED) {
      throw new BadRequestException('Approve this Cash Advance through the configured approval workflow.');
    }
    return path.length ? CashAdvanceStatus.FOR_APPROVAL : CashAdvanceStatus.POSTED;
  }

  private getPostedAuditData(status: CashAdvanceStatus, userId: number) {
    if (status !== CashAdvanceStatus.POSTED) {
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
      return writeModuleAuditEvent(this.core, { module: 'Cash Advance', entityType: 'CashAdvance' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Cash Advance', entityType: 'CashAdvance' },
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

export function getBatchTransNo(value: string) {
  const lineMatch = value.trim().match(/^(.*?)-L\d+$/i);
  if (lineMatch?.[1]) {
    return lineMatch[1];
  }

  const match = value.trim().match(BatchTransNoPattern);
  return match ? match[1] : value.trim();
}

type StatusRecord = { status: CashAdvanceStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<CashAdvanceStatus, readonly CashAdvanceStatus[]> = {
  [CashAdvanceStatus.DRAFT]: [CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.POSTED],
  [CashAdvanceStatus.FOR_APPROVAL]: [CashAdvanceStatus.DRAFT, CashAdvanceStatus.POSTED, CashAdvanceStatus.DISAPPROVED, CashAdvanceStatus.CANCELLED],
  [CashAdvanceStatus.POSTED]: [CashAdvanceStatus.DRAFT, CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.CANCELLED],
  [CashAdvanceStatus.DISAPPROVED]: [CashAdvanceStatus.DRAFT, CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.CANCELLED],
  [CashAdvanceStatus.CANCELLED]: [CashAdvanceStatus.POSTED],
  [CashAdvanceStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: CashAdvanceStatus): void {
  if (record.status === target) return;
  if (target === CashAdvanceStatus.CANCELLED && record.status === CashAdvanceStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === CashAdvanceStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function snapshotDueDateBasis(snapshot: Prisma.JsonValue): CashAdvanceDueDateBasis | '' {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return '';
  const basis = snapshot.dueDateBasis;
  return basis === 'CASH_RELEASE' || basis === 'ACTUAL_ARRIVAL' || basis === 'ACTIVITY_COMPLETION' ? basis : '';
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== CashAdvanceStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}

export {
  calculateCashAdvanceDueAt,
  calculateCashAdvanceLiquidationDueDate,
  normalizeCashAdvanceTermUnit,
  resolveCashAdvanceDueDateBasis,
  toDueDateOnly,
} from './cash-advance-due-date.util';
export type { CashAdvanceDueDateBasis, CashAdvanceTermUnit } from './cash-advance-due-date.util';

function normalizeDecimalInput(value: string | undefined | null, fallback: string) {
  const normalized = (value ?? '').replaceAll(',', '').trim();
  return normalized || fallback;
}

function limitAuditDetails(evaluation: CashAdvanceLimitEvaluationSnapshot | null) {
  if (!evaluation) return {};
  return {
    limitResult: evaluation.result,
    limitFlagged: evaluation.flagged,
    employeeLimitExcess: evaluation.employee.excess,
    typeLimitExcess: evaluation.type.excess,
  };
}
