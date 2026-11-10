import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CashAdvanceStatus, CashVoucherStatus, DisbursementVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { CashAdvanceCopySourceLabel, formatCashAdvanceReference } from './copy-from/cash-advance-copy-source.service';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { SystemGeneratedAuditLabel } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateCashAdvanceDto, GetCashAdvanceListQueryDto, UpdateCashAdvanceDto, UpdateCashAdvanceStatusDto } from './dto/cash-advance.dto';
import { ModuleSettingsService, type CashAdvanceSettings } from '../../system-administration/module-settings/module-settings.service';

const BatchTransNoPattern = /^(CA-(?:\d{4}-)?\d{6})/;
const CashAdvanceModuleCode = 'CA';
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED];
const ActiveDisbursementVoucherStatuses = [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED];

function cashAdvanceUsageReferences(rows: Array<{ id: bigint; transactionNo: string; legacyId?: string | null }>) {
  return rows
    .flatMap((row) => [row.id.toString(), row.transactionNo, row.legacyId, formatCashAdvanceReference(row.transactionNo)])
    .filter((reference): reference is string => Boolean(reference));
}

export const CashAdvanceInclude = {
  details: { orderBy: { lineNumber: 'asc' as const }, include: { disbursementAccount: true, disbursementType: true } },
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
    private readonly moduleSettings: ModuleSettingsService,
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
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? CashAdvanceStatus.DRAFT);
    if (this.isSubmittedStatus(targetStatus)) {
      this.assertCashAdvanceDtoReady(dto);
      await this.assertRequestPolicy(companyId, branchUnitId, dto.items ?? []);
    }

    const transactionNo = await this.prisma.$transaction(async (tx) => {
      const temporaryTransactionNo =
        targetStatus === CashAdvanceStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: CashAdvanceModuleCode },
              this.core.numberingReferences(),
            )
          : null;
      const transactionNo =
        temporaryTransactionNo ??
        (await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: CashAdvanceModuleCode,
            requestedTransactionNumber: cleanOptional(dto.transactionNo ?? dto.transNo),
            isIssued: (value) => this.isBatchNoIssued(companyId, value, tx),
          },
          this.core.numberingReferences(),
        ));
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
      );
      await this.writeAuditEvent(
        user,
        companyId,
        header.id,
        transactionNo,
        'CREATE',
        `Cash Advance ${transactionNo} was created${targetStatus === CashAdvanceStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: header.status },
        tx,
      );
      return transactionNo;
    });
    return this.findOne(user, transactionNo);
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
    const targetStatus = dto.status !== undefined ? await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status) : rows[0].status;
    if (this.isSubmittedStatus(targetStatus)) {
      this.assertCashAdvanceDtoReady(dto);
      await this.assertRequestPolicy(companyId, branchUnitId, dto.items ?? [], rows[0].id);
    }

    let resultingBatchNo = batchNo;
    await this.prisma.$transaction(async (tx) => {
      await tx.cashAdvanceDetail.deleteMany({ where: { cashAdvanceId: rows[0].id } });
      const assignedBatchNo =
        targetStatus === CashAdvanceStatus.DRAFT || !rows[0].temporaryTransactionNo
          ? batchNo
          : await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId,
                companyId,
                moduleCode: CashAdvanceModuleCode,
                requestedTransactionNumber: null,
                isIssued: (value) => this.isBatchNoIssued(companyId, value, tx),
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
      );
      await this.writeAuditEvent(
        user,
        companyId,
        header.id,
        assignedBatchNo,
        'UPDATE',
        `Cash Advance ${assignedBatchNo} was saved.`,
        { fromStatus: rows[0].status, status: header.status },
        tx,
      );
    });

    return this.findOne(user, resultingBatchNo);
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

    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status);
    const approvalEnabled = (await this.resolveApprovalAwareSubmissionStatus(companyId, CashAdvanceStatus.FOR_APPROVAL)) === CashAdvanceStatus.FOR_APPROVAL;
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
    if (this.isSubmittedStatus(targetStatus)) {
      this.assertCashAdvanceRowsReady(rows);
      await this.assertRequestPolicy(
        companyId,
        rows[0].branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
        rows[0].details.map((item) => ({ partyCode: item.partyCodeSnapshot, amount: item.amount.toString() })),
        rows[0].id,
      );
    }

    const batchNo = getBatchTransNo(rows[0].transactionNo);
    let finalBatchNo = batchNo;
    const actionDate = new Date();
    await this.prisma.$transaction(async (tx) => {
      finalBatchNo =
        targetStatus !== CashAdvanceStatus.DRAFT && rows[0].temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: rows[0].branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
                companyId,
                moduleCode: CashAdvanceModuleCode,
                requestedTransactionNumber: null,
                isIssued: (value) => this.isBatchNoIssued(companyId, value, tx),
              },
              this.core.numberingReferences(),
            )
          : batchNo;
      if (targetStatus === CashAdvanceStatus.DRAFT || targetStatus === CashAdvanceStatus.FOR_APPROVAL) {
        await tx.cashAdvanceDetail.updateMany({
          where: { companyId, cashAdvanceId: { in: rows.map((row) => row.id) } },
          data: { approvedAmount: null },
        });
      }
      await tx.cashAdvance.updateMany({
        where: { companyId, transactionNo: batchNo, deletedAt: null },
        data: {
          transactionNo: finalBatchNo,
          temporaryTransactionNo: null,
          status: targetStatus,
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
        { fromStatus: rows[0].status, status: targetStatus },
        tx,
      );
    });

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
    const references = cashAdvanceUsageReferences(rows);

    const [cashUsage, disbursementUsage] = await Promise.all([
      this.prisma.cashVoucherDetail.findFirst({
        where: {
          companyId,
          referenceId: { in: references },
          voucher: {
            deletedAt: null,
            referenceModule: CashAdvanceCopySourceLabel,
            status: { in: ActiveCashVoucherStatuses },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
      this.prisma.disbursementVoucherDetail.findFirst({
        where: {
          companyId,
          referenceId: { in: references },
          voucher: {
            deletedAt: null,
            referenceModule: CashAdvanceCopySourceLabel,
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
  ) {
    const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId);
    const status = dto.status ?? CashAdvanceStatus.DRAFT;
    const sourceItems =
      status === CashAdvanceStatus.DRAFT
        ? ((dto.items ?? []).filter((item) => item.partyCode?.trim() || item.partyName?.trim() || item.amount?.trim()) ?? [])
        : (dto.items ?? []).filter((item) => item.partyCode?.trim() && item.partyName?.trim());
    const validItems = sourceItems.length > 0 ? sourceItems : status === CashAdvanceStatus.DRAFT ? [{ partyCode: '', partyName: '', amount: '0.00' }] : [];

    if (validItems.length === 0) {
      throw new BadRequestException('Add at least one cash advance entry.');
    }

    const selectedDisbursementTypeId =
      validItems[0]?.disbursementTypeId || dto.disbursementTypeId
        ? parsePositiveBigIntId((validItems[0]?.disbursementTypeId || dto.disbursementTypeId)!, 'Disbursement Type ID')
        : null;
    const disbursementTypeName = cleanOptional(dto.disbursementType);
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

    const accountCode = dto.accountCode?.trim() || disbursementType?.expenseCoa?.accountCode || '';
    const disbursementAccount = disbursementType?.expenseCoa
      ? disbursementType.expenseCoa
      : dto.disbursementAccountId || dto.creditAccountId
        ? await tx.chartAccount.findFirst({
            where: { id: parsePositiveBigIntId((dto.disbursementAccountId || dto.creditAccountId)!, 'Disbursement Account ID'), companyId, deletedAt: null },
          })
        : accountCode
          ? await tx.chartAccount.findFirst({
              where: { companyId, accountCode, deletedAt: null },
            })
          : null;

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

    const details: Omit<Prisma.CashAdvanceDetailCreateManyInput, 'cashAdvanceId'>[] = [];
    for (const [index, item] of validItems.entries()) {
      const partyCode = item.partyCode?.trim() ?? '';
      const partyName = item.partyName?.trim() ?? '';
      const party = partyCode
        ? await this.prisma.party.findFirst({
            where: { companyId, partyCodeNo: partyCode, deletedAt: null },
          })
        : null;
      const itemDisbursementType = item.disbursementTypeId
        ? await tx.defaultAccount.findFirst({
            where: { id: parsePositiveBigIntId(item.disbursementTypeId, 'Disbursement Type ID'), companyId, type: 'EXPENSE', deletedAt: null },
            include: { expenseCoa: true },
          })
        : null;
      if (item.disbursementTypeId && !itemDisbursementType) {
        throw new BadRequestException('Disbursement Type does not belong to this company.');
      }
      const rcName = cleanOptional(item.responsibilityCenter) || cleanOptional(dto.responsibilityCenter) || cleanOptional(dto.costCenter);
      const rcCode = item.responsibilityCenter ? null : cleanOptional(dto.responsibilityCenterCode);
      const rcId = item.responsibilityCenterId || (item.responsibilityCenter ? null : dto.responsibilityCenterId);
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

      details.push({
        companyId,
        branchUnitId,
        lineNumber: index + 1,
        partyId: party?.id ?? null,
        partyCodeSnapshot: partyCode,
        partyNameSnapshot: partyName,
        disbursementAccountId: itemDisbursementType?.expenseCoa?.id ?? (index === 0 ? disbursementAccount?.id : null),
        accountCodeSnapshot: itemDisbursementType?.expenseCoa?.accountCode ?? (index === 0 ? accountCode : ''),
        accountTitleSnapshot: itemDisbursementType?.expenseCoa?.accountTitle ?? (index === 0 ? disbursementAccount?.accountTitle : null),
        disbursementTypeId: itemDisbursementType?.id ?? (index === 0 ? (disbursementType?.id ?? null) : null),
        disbursementTypeSnapshot: itemDisbursementType?.name ?? (index === 0 ? (disbursementType?.name ?? null) : null),
        responsibilityCenterId: responsibilityCenter?.id ?? null,
        responsibilityCenterSnapshot: responsibilityCenter?.name ?? null,
        responsibilityCenterCodeSnapshot: responsibilityCenter?.code ?? null,
        amount: new Prisma.Decimal((item.amount || '0.00').replaceAll(',', '').trim() || '0.00'),
        particulars: cleanOptional(item.particulars) || cleanOptional(dto.remarks),
      });
    }
    const first = details[0];
    const requestorName = cleanOptional(dto.partyName);
    const requestorMatches = requestorName
      ? await tx.party.findMany({ where: { companyId, partyName: requestorName, deletedAt: null }, include: { liquidationTerm: true }, take: 2 })
      : [];
    const requestor = requestorMatches.length === 1 ? requestorMatches[0] : null;
    const employee = first.partyId ? await this.prisma.party.findFirst({ where: { id: first.partyId, companyId }, include: { liquidationTerm: true } }) : null;
    const defaultTermParty = requestor ?? employee;
    let selectedTerm = defaultTermParty?.liquidationTerm ?? null;
    if (settings.allowLiquidationTermOverride && dto.liquidationTermId !== undefined) {
      selectedTerm = dto.liquidationTermId
        ? dto.liquidationTermId === defaultTermParty?.liquidationTermId?.toString()
          ? defaultTermParty.liquidationTerm
          : await tx.term.findFirst({
              where: { id: parsePositiveBigIntId(dto.liquidationTermId, 'Liquidation Term ID'), companyId, deletedAt: null, status: 'ACTIVE' },
            })
        : null;
    }
    if (settings.allowLiquidationTermOverride && dto.liquidationTermId && !selectedTerm) {
      throw new BadRequestException('Liquidation Term does not belong to this company or is inactive.');
    }
    let liquidationDueDate = calculateCashAdvanceLiquidationDueDate(dto.documentDate, settings.defaultLiquidationDueDays, 'DAY');
    if (selectedTerm) {
      liquidationDueDate = calculateCashAdvanceLiquidationDueDate(dto.documentDate, selectedTerm.period, selectedTerm.dateMode);
    } else if (dto.liquidationDueDate) {
      liquidationDueDate = new Date(dto.liquidationDueDate);
    }
    const amount = validItems.reduce(
      (sum, item) => sum.plus(new Prisma.Decimal((item.amount || '0.00').replaceAll(',', '').trim() || '0.00')),
      new Prisma.Decimal(0),
    );
    const latestDateNeeded = this.dateNeededAt(dto.documentDate, settings);
    const requestedDateNeeded = dto.dateNeededAt ? new Date(dto.dateNeededAt) : latestDateNeeded;
    if (requestedDateNeeded < new Date(dto.documentDate) || requestedDateNeeded > latestDateNeeded) {
      throw new BadRequestException('Date Needed must be between the CA Date and the configured Date Needed limit.');
    }
    const headerData = {
      companyId,
      branchUnitId,
      partyId: first.partyId,
      transactionNo: batchNo,
      temporaryTransactionNo: temporaryTransactionNo ?? null,
      documentDate: new Date(dto.documentDate),
      liquidationDueDate,
      liquidationTermId: selectedTerm?.id ?? null,
      liquidationTermNameSnapshot: selectedTerm?.name ?? null,
      liquidationTermPeriodSnapshot: selectedTerm?.period ?? null,
      liquidationTermUnitSnapshot: selectedTerm?.dateMode ?? null,
      dateNeededAt: requestedDateNeeded,
      partyCodeSnapshot: first.partyCodeSnapshot,
      partyNameSnapshot: cleanOptional(dto.partyName) ?? first.partyNameSnapshot,
      responsibilityCenterId: first.responsibilityCenterId,
      responsibilityCenterSnapshot: first.responsibilityCenterSnapshot,
      responsibilityCenterCodeSnapshot: first.responsibilityCenterCodeSnapshot,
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
      updatedByUserId: user.id,
    };
    const header = existingHeaderId
      ? await tx.cashAdvance.update({ where: { id: existingHeaderId }, data: headerData })
      : await tx.cashAdvance.create({ data: { ...headerData, createdByUserId: user.id, ...this.getPostedAuditData(status, user.id) } });
    await tx.cashAdvanceDetail.createMany({ data: details.map((detail) => ({ ...detail, cashAdvanceId: header.id })) });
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
      const legacyDetail = !single
        ? await this.prisma.cashAdvanceDetail.findFirst({
            where: { companyId, id: BigInt(trimmedId), cashAdvance: { deletedAt: null } },
            select: { cashAdvance: { select: { transactionNo: true } } },
          })
        : null;
      if (single || legacyDetail) {
        batchNo = getBatchTransNo(single?.transactionNo ?? legacyDetail!.cashAdvance.transactionNo);
        rows = await this.prisma.cashAdvance.findMany({
          where: { companyId, deletedAt: null, transactionNo: batchNo },
          include: CashAdvanceInclude,
          orderBy: { transactionNo: 'asc' },
        });
      }
    }

    return rows;
  }

  private async isBatchNoIssued(companyId: number, transactionNo: string, tx: Prisma.TransactionClient = this.prisma) {
    const batchNo = getBatchTransNo(transactionNo);
    const count = await tx.cashAdvance.count({
      where: { companyId, transactionNo: batchNo },
    });
    return count > 0;
  }

  private async mapGroups(rows: CashAdvanceBatchRow[]) {
    const groups = new Map<string, CashAdvanceBatchRow[]>();

    for (const row of rows) {
      const batchNo = getBatchTransNo(row.transactionNo);
      groups.set(batchNo, [...(groups.get(batchNo) ?? []), row]);
    }

    const references = [...new Set(cashAdvanceUsageReferences(rows))];
    const [cashUsage, disbursementUsage] = references.length
      ? await Promise.all([
          this.prisma.cashVoucherDetail.findMany({
            where: {
              companyId: rows[0].companyId,
              referenceId: { in: references },
              voucher: { deletedAt: null, referenceModule: CashAdvanceCopySourceLabel, status: { in: ActiveCashVoucherStatuses } },
            },
            select: { referenceId: true },
          }),
          this.prisma.disbursementVoucherDetail.findMany({
            where: {
              companyId: rows[0].companyId,
              referenceId: { in: references },
              voucher: { deletedAt: null, referenceModule: CashAdvanceCopySourceLabel, status: { in: ActiveDisbursementVoucherStatuses } },
            },
            select: { referenceId: true },
          }),
        ])
      : [[], []];
    const usedReferences = new Set([...cashUsage, ...disbursementUsage].map((usage) => usage.referenceId));

    const userIds = new Set<number>();
    for (const row of rows) {
      if (row.createdByUserId) userIds.add(row.createdByUserId);
      if (row.updatedByUserId) userIds.add(row.updatedByUserId);
    }

    const userNames = await this.core.auditUserNames([...userIds]);
    const partyIds = [
      ...new Set(
        rows
          .flatMap((row) => row.details)
          .map((detail) => detail.partyId)
          .filter((id): id is bigint => id !== null),
      ),
    ];
    const parties =
      partyIds.length > 0
        ? await this.prisma.party.findMany({
            where: { id: { in: partyIds } },
            select: { id: true, cashAdvanceLimit: true },
          })
        : [];
    const partyLimits = new Map(parties.map((party) => [party.id.toString(), party.cashAdvanceLimit]));
    const settingsByBranch = new Map<string, ReturnType<ModuleSettingsService['getCashAdvanceSettings']>>();

    return Promise.all(
      [...groups.entries()].map(async ([batchNo, batchRows]) => {
        const first = batchRows[0];
        const settingsKey = `${first.companyId}:${first.branchUnitId}`;
        const settingsPromise = settingsByBranch.get(settingsKey) ?? this.moduleSettings.getCashAdvanceSettings(first.companyId, first.branchUnitId);
        settingsByBranch.set(settingsKey, settingsPromise);
        const settings = await settingsPromise;
        const amount = Number(first.amount);
        const items = first.details.map((row) => ({
          id: row.id.toString(),
          partyCode: row.partyCodeSnapshot,
          partyName: row.partyNameSnapshot,
          disbursementTypeId: row.disbursementTypeId?.toString() ?? '',
          disbursementType: row.disbursementTypeSnapshot ?? '',
          cashAdvanceBalance: '',
          cashAdvanceLimit: row.partyId && partyLimits.get(row.partyId.toString()) != null ? Number(partyLimits.get(row.partyId.toString())).toFixed(2) : '',
          particulars: row.particulars ?? '',
          amount: Number(row.amount).toFixed(2),
          approvedAmount: row.approvedAmount?.toFixed(2) ?? null,
          responsibilityCenter: row.responsibilityCenterSnapshot ?? '',
        }));
        const accountingEntries = items.map((item, index) => ({
          id: `${batchNo}-accounting-${index + 1}`,
          accountCode: first.details[index]?.accountCodeSnapshot ?? '',
          accountTitle: first.details[index]?.accountTitleSnapshot ?? '',
          debit: item.amount,
          credit: '',
          partyCode: item.partyCode,
          partyName: item.partyName,
          particulars: item.particulars,
          responsibilityCenter: item.responsibilityCenter,
        }));

        return {
          id: first.id.toString(),
          transactionNo: batchNo,
          temporaryTransactionNo: first.temporaryTransactionNo,
          approvalAmountEnabled: settings.approvalAmountEnabled,
          documentDate: first.documentDate.toISOString().slice(0, 10),
          liquidationDueDate: first.liquidationDueDate?.toISOString().slice(0, 10) ?? '',
          liquidationTermId: first.liquidationTermId?.toString() ?? null,
          liquidationTermName: first.liquidationTermNameSnapshot ?? '',
          dateNeededAt: first.dateNeededAt?.toISOString() ?? '',
          partyCode: first.partyCodeSnapshot,
          partyName: first.partyNameSnapshot,
          projectCode: first.projectCodeSnapshot ?? '',
          projectName: first.projectNameSnapshot ?? '',
          disbursementTypeId: first.details[0]?.disbursementTypeId?.toString() ?? null,
          disbursementTypeSnapshot: first.details[0]?.disbursementTypeSnapshot ?? null,
          disbursementType: first.details[0]?.disbursementType?.name ?? first.details[0]?.disbursementTypeSnapshot ?? null,
          disbursementAccountId: first.details[0]?.disbursementAccountId?.toString() ?? null,
          creditAccountId: first.details[0]?.disbursementAccountId?.toString() ?? null,
          accountCode: first.details[0]?.accountCodeSnapshot,
          accountTitle: first.details[0]?.accountTitleSnapshot ?? first.details[0]?.disbursementAccount?.accountTitle ?? '',
          costCenter: first.responsibilityCenterSnapshot ?? '',
          amount,
          paymentMethod: first.paymentMethod ?? '',
          fromBankId: first.fromBankId?.toString() ?? '',
          fromAccountNo: first.fromAccountNo ?? '',
          toBank: first.toBank ?? '',
          toAccountNo: first.toAccountNo ?? '',
          remarks: first.remarks ?? '',
          status: first.status,
          hasActiveVoucherUsage: cashAdvanceUsageReferences(batchRows).some((reference) => usedReferences.has(reference)),
          formValues: {
            disbursementTypeId: first.details[0]?.disbursementTypeId?.toString() ?? undefined,
            disbursementType: first.details[0]?.disbursementType?.name ?? first.details[0]?.disbursementTypeSnapshot ?? undefined,
            disbursementAccountId: first.details[0]?.disbursementAccountId?.toString() ?? undefined,
            creditAccountId: first.details[0]?.disbursementAccountId?.toString() ?? undefined,
            accountCode: first.details[0]?.accountCodeSnapshot,
            accountTitle: first.details[0]?.accountTitleSnapshot ?? first.details[0]?.disbursementAccount?.accountTitle ?? '',
            accountingEntries,
            attachments: [],
            contractNo: '',
            costCenter: first.responsibilityCenterSnapshot ?? '',
            currency: first.currencyCode,
            documentDate: first.documentDate.toISOString().slice(0, 10),
            liquidationDueDate: first.liquidationDueDate?.toISOString().slice(0, 10) ?? '',
            liquidationTermId: first.liquidationTermId?.toString() ?? '',
            liquidationTermName: first.liquidationTermNameSnapshot ?? '',
            dateNeededAt: first.dateNeededAt?.toISOString() ?? '',
            exchangeRate: Number(first.exchangeRate).toFixed(2),
            items,
            partyCode: first.partyCodeSnapshot,
            partyName: first.partyNameSnapshot,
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
    if (!dto.accountCode?.trim()) {
      throw new BadRequestException('Select a default account before submitting this Cash Advance.');
    }

    const validItems = (dto.items ?? []).filter(
      (item) => item.partyCode?.trim() && item.partyName?.trim() && Number((item.amount ?? '0').replaceAll(',', '')) > 0,
    );
    if (validItems.length === 0) {
      throw new BadRequestException('Add at least one cash advance entry with a party and non-zero amount before submitting.');
    }
  }

  private assertCashAdvanceRowsReady(rows: CashAdvanceBatchRow[]) {
    if (rows.some((row) => row.details.some((detail) => !detail.accountCodeSnapshot?.trim()))) {
      throw new BadRequestException('Select a default account before submitting this Cash Advance.');
    }

    const validRows = rows
      .flatMap((row) => row.details)
      .filter((row) => row.partyCodeSnapshot?.trim() && row.partyNameSnapshot?.trim() && Number(row.amount) > 0);
    if (validRows.length === 0) {
      throw new BadRequestException('Add at least one cash advance entry with a party and non-zero amount before submitting.');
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

  private async assertRequestPolicy(
    companyId: number,
    branchUnitId: number,
    items: { partyCode?: string; amount?: string }[],
    excludeId?: bigint,
  ): Promise<void> {
    const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId);
    const requested = new Map<string, Prisma.Decimal>();
    for (const item of items) {
      const code = item.partyCode?.trim();
      if (!code) continue;
      const amount = new Prisma.Decimal((item.amount ?? '0').replaceAll(',', '') || '0');
      requested.set(code, (requested.get(code) ?? new Prisma.Decimal(0)).plus(amount));
    }
    if (!requested.size) return;
    const parties = await this.prisma.party.findMany({
      where: { companyId, deletedAt: null, partyCodeNo: { in: [...requested.keys()] } },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true, cashAdvanceLimit: true },
    });
    for (const party of parties) {
      const fullName = [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ').trim();
      const partyName = party.partyName?.trim() || fullName || 'Unnamed employee';
      const active = await this.prisma.cashAdvanceDetail.findMany({
        where: {
          companyId,
          partyId: party.id,
          cashAdvance: {
            deletedAt: null,
            status: { in: [CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.POSTED] },
            ...(excludeId ? { id: { not: excludeId } } : {}),
          },
        },
        select: { amount: true, approvedAmount: true },
      });
      if (!settings.allowConcurrentRequests && active.length) {
        throw new BadRequestException(
          `${partyName} already has a Cash Advance in progress. Complete its liquidation and settlement, then close it before creating another request.`,
        );
      }
      const limit =
        settings.allowPartyLimitOverride && party.cashAdvanceLimit !== null
          ? party.cashAdvanceLimit
          : settings.defaultLimit === null
            ? null
            : new Prisma.Decimal(settings.defaultLimit);
      if (limit !== null) {
        const outstanding = active.reduce((sum, row) => sum.plus(row.approvedAmount ?? row.amount), new Prisma.Decimal(0));
        if (outstanding.plus(requested.get(party.partyCodeNo)!).greaterThan(limit)) {
          throw new BadRequestException(`${partyName} exceeds the Cash Advance limit of ${limit.toFixed(2)}.`);
        }
      }
    }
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

  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: CashAdvanceStatus) {
    if (requestedStatus !== CashAdvanceStatus.FOR_APPROVAL && requestedStatus !== CashAdvanceStatus.POSTED) {
      return requestedStatus;
    }

    const workflow = await this.prisma.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope: CashAdvanceModuleCode,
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

    if (workflow && requestedStatus === CashAdvanceStatus.POSTED) {
      throw new BadRequestException('Approve this Cash Advance through the configured approval workflow.');
    }
    return workflow ? CashAdvanceStatus.FOR_APPROVAL : CashAdvanceStatus.POSTED;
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

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== CashAdvanceStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}

export function calculateCashAdvanceLiquidationDueDate(documentDate: string, period: number, dateMode: 'DAY' | 'MONTH' | 'YEAR'): Date {
  const start = new Date(documentDate);
  const due = new Date(start);
  if (dateMode === 'DAY') {
    due.setUTCDate(due.getUTCDate() + period);
  } else {
    const targetMonth = due.getUTCMonth() + (dateMode === 'MONTH' ? period : period * 12);
    const lastDay = new Date(Date.UTC(due.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
    due.setUTCDate(1);
    due.setUTCMonth(targetMonth);
    due.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  }
  return due;
}
