import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { AccountsPayableVoucherStatus, PaymentTypeClassification, Prisma, PurchaseOrderStatus, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateRequestForPaymentDto } from './dto/create-request-for-payment.dto';
import { GetRequestForPaymentCopyFromCandidatesQueryDto } from './dto/get-request-for-payment-copy-from-candidates-query.dto';
import { GetRequestForPaymentListQueryDto } from './dto/get-request-for-payment-list-query.dto';
import { RequestForPaymentDetailDto } from './dto/request-for-payment-detail.dto';
import { resolveTaxId } from '../../../common/utils/tax.util';
import { calculateRequestForPaymentLineAmounts } from './utils/request-for-payment-amounts.util';
import { isDateNeededBeforeDocumentDate, parseRequestForPaymentDateNeeded } from './utils/request-for-payment-date-needed.util';
import { getNextRequestForPaymentSchedule, getRequestForPaymentScheduleError, readRequestForPaymentSchedules } from './utils/request-for-payment-schedule.util';
import { RequestForPaymentScheduleDto } from './dto/request-for-payment-schedule.dto';
import { UpdateRequestForPaymentDto } from './dto/update-request-for-payment.dto';
import { UpdateRequestForPaymentStatusDto } from './dto/update-request-for-payment-status.dto';
import { getAllowedVoucherTypes } from './utils/request-for-payment-voucher-rules.util';
import { lockRequestForPayment } from './copy-from/request-for-payment-copy-source.service';
import {
  getRequestForPaymentLineConsumption,
  getRequestForPaymentVouchers,
  summarizeRequestForPaymentBalance,
  type RequestForPaymentLineConsumption,
} from './utils/request-for-payment-balance.util';
import {
  getAccountsPayableVoucherConsumedAmounts,
  lockAccountsPayableVoucherAllocation,
} from '../../accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service';

export const RequestForPaymentModuleCode = 'RFP';

const RequestForPaymentInclude = {
  paymentType: { select: { classification: true } },
  details: {
    orderBy: { lineNumber: 'asc' },
    include: {
      vatTypeTax: { select: { taxCode: true } },
      atcTax: { select: { taxCode: true, officialAtcCode: true } },
    },
  },
} satisfies Prisma.RequestForPaymentInclude;

type RequestForPaymentWithDetails = Prisma.RequestForPaymentGetPayload<{ include: typeof RequestForPaymentInclude }>;

@Injectable()
export class RequestForPaymentService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetRequestForPaymentListQueryDto) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const branchUnitId = query.branchUnitId ? await this.resolveBranchUnitId(companyId, query.branchUnitId) : null;
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildWhere(companyId, branchUnitId, query);
    const [records, total] = await Promise.all([
      this.prisma.requestForPayment.findMany({
        where,
        include: RequestForPaymentInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.requestForPayment.count({ where }),
    ]);
    const totalPages = Math.ceil(total / limit);
    const consumption = await getRequestForPaymentLineConsumption(
      this.prisma,
      companyId,
      records.map((record) => record.id),
    );
    return {
      items: records.map((record) => this.toResponse(record, consumption)),
      meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPreviousPage: page > 1 },
    };
  }

  async findCopyFromCandidates(user: AuthUser, query: GetRequestForPaymentCopyFromCandidatesQueryDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    const skip = (page - 1) * limit;
    const purchaseOrderWhere: Prisma.PurchaseOrderWhereInput = {
      companyId,
      branchUnitId,
      deletedAt: null,
      status: PurchaseOrderStatus.POSTED,
    };
    const payableWhere: Prisma.AccountsPayableVoucherWhereInput = {
      companyId,
      branchUnitId,
      deletedAt: null,
      status: AccountsPayableVoucherStatus.POSTED,
    };
    const [orders, payables, orderCount, payableCount] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where: purchaseOrderWhere,
        include: { entries: { orderBy: { lineNo: 'asc' } } },
        orderBy: [{ poDate: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.accountsPayableVoucher.findMany({
        where: payableWhere,
        include: { details: { orderBy: { lineNumber: 'asc' } } },
        orderBy: [{ documentDate: 'desc' }, { apvId: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.purchaseOrder.count({ where: purchaseOrderWhere }),
      this.prisma.accountsPayableVoucher.count({ where: payableWhere }),
    ]);
    return {
      records: [
        ...orders.map((order) => ({
          id: order.id.toString(),
          sourceModule: 'PO' as const,
          source: 'Purchase Order',
          sourceNo: order.transNo,
          documentDate: order.poDate.toISOString().slice(0, 10),
          partyId: order.partyId.toString(),
          partyCode: order.partyCodeSnapshot,
          partyName: order.partyNameSnapshot,
          currency: order.currencyCode,
          exchangeRate: Number(order.exchangeRate),
          remarks: order.remarks ?? '',
          details: order.entries.map((entry) => ({
            id: entry.id.toString(),
            lineNumber: entry.lineNo,
            particulars: entry.description,
            amount: Number(entry.netAmount),
            responsibilityCenterId: entry.responsibilityCenterId?.toString() ?? null,
            responsibilityCenterName: entry.responsibilityCenterName ?? null,
          })),
        })),
        ...payables.map((payable) => ({
          id: payable.apvId.toString(),
          sourceModule: 'APV' as const,
          source: 'Accounts Payable Voucher',
          sourceNo: payable.transactionNo,
          documentDate: payable.documentDate.toISOString().slice(0, 10),
          partyId: payable.partyId?.toString() ?? null,
          partyCode: payable.partyCodeSnapshot,
          partyName: payable.partyNameSnapshot,
          currency: payable.currencyCode,
          exchangeRate: Number(payable.exchangeRate),
          remarks: payable.remarks ?? '',
          details: payable.details.map((detail) => ({
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            particulars: detail.particulars ?? detail.expenseTypeSnapshot,
            amount: Number(detail.totalAmountDue),
            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
            responsibilityCenterName: detail.responsibilityCenterSnapshot ?? null,
          })),
        })),
      ],
      pagination: { page, limit, total: orderCount + payableCount, hasNext: page * limit < Math.max(orderCount, payableCount) },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const record = await this.findRecord(companyId, id);
    return this.toResponseWithBalance(this.prisma, companyId, record);
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const record = await this.findRecord(companyId, id);
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: RequestForPaymentModuleCode,
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const record = await this.findRecord(companyId, id);
    return getAuditTrail(this.core, {
      companyId,
      entityType: ['RequestForPayment', 'Transaction:RFP'],
      entityId: record.id,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const record = await this.findRecord(companyId, id);
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Request for Payment ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Request for Payment view recorded.' };
  }

  async create(user: AuthUser, dto: CreateRequestForPaymentDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const result = await this.prisma.$transaction(async (tx) => {
      const requestedStatus = assertSavableStatus(dto.status ?? RequestForPaymentStatus.DRAFT);
      const status = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, this.calculateAmount(dto.details));
      const temporaryTransactionNo = this.keepsTemporaryNumber(status)
        ? await generateTemporaryTransactionNumberForCompanyBranch(
            tx,
            { branchUnitId, companyId, moduleCode: RequestForPaymentModuleCode },
            this.core.numberingReferences(),
          )
        : null;
      const isIssued = (value: string) => this.isTransactionNoIssued(tx, companyId, value);
      const transactionNo = temporaryTransactionNo
        ? await resolveUnissuedTransactionNumber(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: RequestForPaymentModuleCode,
              requestedTransactionNumber: dto.transactionNo,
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
              moduleCode: RequestForPaymentModuleCode,
              requestedTransactionNumber: cleanOptional(dto.transactionNo),
              isIssued,
            },
            this.core.numberingReferences(),
          );
      const duplicate = await tx.requestForPayment.findFirst({ where: { companyId, transactionNo, deletedAt: null } });
      if (duplicate) throw new ConflictException(`Request for Payment number "${transactionNo}" already exists.`);

      const amount = this.calculateAmount(dto.details);
      const projectId = dto.projectId ? parsePositiveBigIntId(dto.projectId, 'Project ID') : null;
      const project = projectId ? await tx.projectMaintenance.findFirst({ where: { id: projectId, companyId, deletedAt: null } }) : null;
      if (projectId && !project) throw new BadRequestException('Project does not belong to this company.');
      const created = await tx.requestForPayment.create({
        data: {
          ...this.createData(companyId, branchUnitId, transactionNo, dto, amount, status, user.id),
          ...(await this.resolveHeaderSnapshots(tx, companyId, dto)),
          projectId: project?.id ?? null,
          projectCodeSnapshot: project?.projectCode ?? cleanOptional(dto.projectCode),
          projectNameSnapshot: project?.projectName ?? cleanOptional(dto.projectName),
          temporaryTransactionNo,
        },
      });
      const resolvedAmount = await this.replaceDetails(tx, companyId, branchUnitId, created.id, dto.details ?? []);
      if (resolvedAmount !== amount) await tx.requestForPayment.update({ where: { id: created.id }, data: { amount: resolvedAmount } });
      const reloaded = await this.reloadSaved(tx, created.id);
      if (this.isSubmittedStatus(status)) {
        this.assertReady(reloaded);
      }
      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'CREATE',
        `Request for Payment ${reloaded.transactionNo} was created${status === RequestForPaymentStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: reloaded.status },
        tx,
      );
      return this.toResponseWithBalance(tx, companyId, reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RequestForPaymentModuleCode, result.status);
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdateRequestForPaymentDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    if (existing.status !== RequestForPaymentStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a Request for Payment in ${existing.status} status.`);
    }
    const branchUnitId = dto.branchUnitId === undefined ? existing.branchUnitId : await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const requestedStatus = assertSavableStatus(dto.status ?? existing.status);
    const amount = dto.details === undefined ? Number(existing.amount) : this.calculateAmount(dto.details);
    const status = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, amount);
    const result = await this.prisma.$transaction(async (tx) => {
      // An unissued request keeps its MANUAL entry (or temporary ID) until it is approved.
      const requestedTransactionNo = dto.transactionNo ?? existing.transactionNo;
      const numberingContext = {
        branchUnitId: branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
        companyId,
        moduleCode: RequestForPaymentModuleCode,
        isIssued: (value: string) => this.isTransactionNoIssued(tx, companyId, value, existing.id),
      };
      const finalizedTransactionNo = !existing.temporaryTransactionNo
        ? undefined
        : this.keepsTemporaryNumber(status)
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
      if (dto.projectId) {
        const project = await tx.projectMaintenance.findFirst({
          where: { id: parsePositiveBigIntId(dto.projectId, 'Project ID'), companyId, deletedAt: null },
          select: { id: true, projectCode: true, projectName: true },
        });
        if (!project) throw new BadRequestException('Project does not belong to this company.');
      }
      await tx.requestForPayment.update({
        where: { id: existing.id },
        data: {
          ...this.updateData(dto, branchUnitId, amount, status, user.id),
          ...(await this.resolveHeaderSnapshots(tx, companyId, dto)),
          ...(finalizedTransactionNo ? { transactionNo: finalizedTransactionNo } : {}),
          temporaryTransactionNo: this.keepsTemporaryNumber(status) ? existing.temporaryTransactionNo : null,
        },
      });
      if (dto.details !== undefined) {
        const resolvedAmount = await this.replaceDetails(tx, companyId, branchUnitId, existing.id, dto.details);
        if (resolvedAmount !== amount) await tx.requestForPayment.update({ where: { id: existing.id }, data: { amount: resolvedAmount } });
      }
      const reloaded = await this.reloadSaved(tx, existing.id);
      if (this.isSubmittedStatus(status)) {
        this.assertReady(reloaded);
      }
      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'UPDATE',
        `Request for Payment ${reloaded.transactionNo} was saved.`,
        { fromStatus: existing.status, status: reloaded.status },
        tx,
      );
      return this.toResponseWithBalance(tx, companyId, reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RequestForPaymentModuleCode, result.status);
    return result;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateRequestForPaymentStatusDto) {
    const companyId = await this.authorize(user, dto.status === RequestForPaymentStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE);
    if (dto.status === RequestForPaymentStatus.DISAPPROVED) {
      // Disapproval is an approver decision (approval-management); a plain status change cannot make it.
      throw new BadRequestException('Use Disapprove in the approval to disapprove a Request for Payment.');
    }
    const found = await this.findRecord(companyId, id);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status, found.amount);
    if (found.status === targetStatus) return this.toResponseWithBalance(this.prisma, companyId, found);
    const result = await this.prisma.$transaction(async (tx) => {
      // Same lock CV/DV take before reading the balance, so a voucher save cannot slip past a cancel or reopen.
      await lockRequestForPayment(tx, found.id);
      const existing = await this.findRecord(companyId, id, tx);
      assertTransactionStatusChange(existing, targetStatus);
      if (this.isSubmittedStatus(targetStatus)) this.assertReady(existing);
      if (existing.status === RequestForPaymentStatus.APPROVED) {
        // An approved request that vouchers already pay cannot be reopened or cancelled under them.
        const balance = summarizeRequestForPaymentBalance(existing.details, await getRequestForPaymentLineConsumption(tx, companyId, [existing.id]));
        if (balance.reservedAmount > 0) {
          throw new BadRequestException(`Request for Payment ${existing.transactionNo} is already being paid by vouchers. Cancel those vouchers first.`);
        }
      }
      const now = new Date();
      const data: Prisma.RequestForPaymentUncheckedUpdateInput = { status: targetStatus, updatedByUserId: user.id };
      if (!this.keepsTemporaryNumber(targetStatus) && existing.temporaryTransactionNo) {
        data.transactionNo = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: RequestForPaymentModuleCode,
            requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, existing.transactionNo),
            isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value, existing.id),
          },
          this.core.numberingReferences(),
        );
        data.temporaryTransactionNo = null;
      }
      if (targetStatus === RequestForPaymentStatus.APPROVED) {
        data.approvedByUserId = user.id;
        data.approvedAt = now;
      } else if (targetStatus === RequestForPaymentStatus.CANCELLED) {
        data.cancelledByUserId = user.id;
        data.cancelledAt = now;
      }
      const updated = await tx.requestForPayment.update({ where: { id: existing.id }, data, include: RequestForPaymentInclude });
      await this.writeAuditEvent(
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'STATUS_CHANGE',
        `Request for Payment ${updated.transactionNo} status changed from ${existing.status} to ${updated.status}.`,
        { fromStatus: existing.status, status: updated.status, ...(dto.reason?.trim() ? { reason: dto.reason.trim() } : {}) },
        tx,
      );
      return this.toResponseWithBalance(tx, companyId, updated);
    });
    this.realtime.signalApprovalSubmitted(companyId, RequestForPaymentModuleCode, result.status);
    return result;
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.CANCEL);
    const existing = await this.findRecord(companyId, id);
    assertDraftCanBeDeleted(existing);
    await this.prisma.$transaction(async (tx) => {
      await tx.requestForPayment.update({ where: { id: existing.id }, data: { deletedAt: new Date(), updatedByUserId: user.id } });
      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Request for Payment ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });
    return { success: true, message: `Request for Payment #${id} deleted successfully.` };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RequestForPaymentModuleCode,
      action,
      `You do not have permission to ${action.toLowerCase()} Request for Payment records.`,
    );
    return companyId;
  }

  private async findRecord(companyId: number, id: string, client: Prisma.TransactionClient | BooksPrismaService['persistence'] = this.prisma) {
    const recordId = parsePositiveBigIntId(id, 'Request for Payment ID');
    const record = await client.requestForPayment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: RequestForPaymentInclude,
    });
    if (!record) throw new NotFoundException(`Request for Payment #${id} not found.`);
    return record;
  }

  /**
   * Snapshots of the header references, read from their master records so the saved request keeps
   * the names and codes used at the time. Only references the payload sets are returned.
   */
  private async resolveHeaderSnapshots(tx: Prisma.TransactionClient, companyId: number, dto: UpdateRequestForPaymentDto) {
    const data: Partial<Prisma.RequestForPaymentUncheckedCreateInput> = {};
    if (dto.partyId) {
      const party = await tx.party.findFirst({ where: { id: parsePositiveBigIntId(dto.partyId, 'Party ID'), companyId, deletedAt: null } });
      if (!party) throw new BadRequestException('Requestor does not belong to this company.');
      Object.assign(data, { partyCodeSnapshot: party.partyCodeNo, partyNameSnapshot: party.partyName });
    }
    if (dto.termId) {
      const term = await tx.term.findFirst({
        where: { id: parsePositiveBigIntId(dto.termId, 'Terms ID'), companyId, deletedAt: null },
        select: { name: true },
      });
      if (!term) throw new BadRequestException('Terms do not belong to this company.');
      data.termNameSnapshot = term.name;
    }
    if (dto.paymentTypeId) {
      const paymentType = await tx.paymentType.findFirst({
        where: { id: parsePositiveBigIntId(dto.paymentTypeId, 'Payment Type ID'), companyId, deletedAt: null },
        select: { name: true },
      });
      if (!paymentType) throw new BadRequestException('Payment Method does not belong to this company.');
      data.paymentTypeNameSnapshot = paymentType.name;
    }
    if (dto.bankId) {
      const bank = await tx.bankAccount.findFirst({
        where: { id: parsePositiveBigIntId(dto.bankId, 'Bank ID'), companyId },
        select: { accountNumber: true, bankName: true },
      });
      if (!bank) throw new BadRequestException('Bank does not belong to this company.');
      Object.assign(data, { bankAccountNoSnapshot: bank.accountNumber, bankNameSnapshot: bank.bankName });
    }
    if (dto.responsibilityCenterId) {
      const center = await tx.responsibilityCenter.findFirst({
        where: { id: parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID'), companyId, deletedAt: null },
        select: { code: true, name: true },
      });
      if (!center) throw new BadRequestException('Responsibility Center does not belong to this company.');
      Object.assign(data, { responsibilityCenterCodeSnapshot: center.code, responsibilityCenterSnapshot: center.name });
    }
    return data;
  }

  private toScheduleJson(rows?: RequestForPaymentScheduleDto[] | null) {
    return rows?.length ? (rows.map((row) => ({ ...row })) as Prisma.InputJsonValue) : Prisma.DbNull;
  }

  private async reloadSaved(tx: Prisma.TransactionClient, id: bigint): Promise<RequestForPaymentWithDetails> {
    const record = await tx.requestForPayment.findUniqueOrThrow({ where: { id }, include: RequestForPaymentInclude });
    if (!record.paymentSchedules || record.paymentType?.classification === PaymentTypeClassification.CHECK) return record;
    return tx.requestForPayment.update({ where: { id }, data: { paymentSchedules: Prisma.DbNull }, include: RequestForPaymentInclude });
  }

  private createData(
    companyId: number,
    branchUnitId: number,
    transactionNo: string,
    dto: CreateRequestForPaymentDto,
    amount: number,
    status: RequestForPaymentStatus,
    userId: number,
  ): Prisma.RequestForPaymentUncheckedCreateInput {
    return {
      companyId,
      branchUnitId,
      transactionNo,
      documentDate: new Date(dto.documentDate),
      dateNeeded: parseRequestForPaymentDateNeeded(dto.dateNeeded),
      partyId: dto.partyId ? parsePositiveBigIntId(dto.partyId, 'Party ID') : null,
      partyCodeSnapshot: dto.partyCode ?? '',
      partyNameSnapshot: dto.partyName ?? '',
      termId: dto.termId ? parsePositiveBigIntId(dto.termId, 'Terms ID') : null,
      termNameSnapshot: cleanOptional(dto.termName),
      paymentTypeId: dto.paymentTypeId ? parsePositiveBigIntId(dto.paymentTypeId, 'Payment Type ID') : null,
      // The name snapshot comes only from the Payment Type record (resolveHeaderSnapshots); there is
      // no free-text or built-in "Cash" payment method.
      paymentTypeNameSnapshot: null,
      paymentSchedules: this.toScheduleJson(dto.paymentSchedules),
      bankId: dto.bankId ? parsePositiveBigIntId(dto.bankId, 'Bank ID') : null,
      bankAccountNoSnapshot: cleanOptional(dto.bankAccountNo),
      bankNameSnapshot: cleanOptional(dto.bankName),
      toBankSnapshot: cleanOptional(dto.toBank),
      toAccountNoSnapshot: cleanOptional(dto.toAccountNo),
      responsibilityCenterId: dto.responsibilityCenterId ? parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID') : null,
      responsibilityCenterCodeSnapshot: cleanOptional(dto.responsibilityCenterCode),
      responsibilityCenterSnapshot: cleanOptional(dto.responsibilityCenter),
      projectCodeSnapshot: cleanOptional(dto.projectCode),
      projectNameSnapshot: cleanOptional(dto.projectName),
      currencyCode: cleanCurrencyCode(dto.currencyCode ?? 'PHP') ?? 'PHP',
      exchangeRate: dto.exchangeRate ?? 1,
      amount,
      remarks: cleanOptional(dto.remarks),
      status,
      createdByUserId: userId,
    };
  }

  private updateData(
    dto: UpdateRequestForPaymentDto,
    branchUnitId: number | null,
    amount: number,
    status: RequestForPaymentStatus,
    userId: number,
  ): Prisma.RequestForPaymentUncheckedUpdateInput {
    const data: Prisma.RequestForPaymentUncheckedUpdateInput = { branchUnitId, amount, status, updatedByUserId: userId };
    if (dto.transactionNo !== undefined) data.transactionNo = cleanOptional(dto.transactionNo) ?? undefined;
    if (dto.documentDate !== undefined) data.documentDate = new Date(dto.documentDate);
    if (dto.dateNeeded !== undefined) data.dateNeeded = parseRequestForPaymentDateNeeded(dto.dateNeeded);
    if (dto.partyId !== undefined) data.partyId = dto.partyId ? parsePositiveBigIntId(dto.partyId, 'Party ID') : null;
    if (dto.partyCode !== undefined) data.partyCodeSnapshot = dto.partyCode;
    if (dto.partyName !== undefined) data.partyNameSnapshot = dto.partyName;
    if (dto.termId !== undefined) data.termId = dto.termId ? parsePositiveBigIntId(dto.termId, 'Terms ID') : null;
    if (dto.termName !== undefined) data.termNameSnapshot = cleanOptional(dto.termName);
    if (dto.paymentTypeId !== undefined) {
      data.paymentTypeId = dto.paymentTypeId ? parsePositiveBigIntId(dto.paymentTypeId, 'Payment Type ID') : null;
      if (!dto.paymentTypeId) data.paymentTypeNameSnapshot = null;
    }
    if (dto.paymentSchedules !== undefined) data.paymentSchedules = this.toScheduleJson(dto.paymentSchedules);
    if (dto.bankId !== undefined) data.bankId = dto.bankId ? parsePositiveBigIntId(dto.bankId, 'Bank ID') : null;
    if (dto.bankAccountNo !== undefined) data.bankAccountNoSnapshot = cleanOptional(dto.bankAccountNo);
    if (dto.bankName !== undefined) data.bankNameSnapshot = cleanOptional(dto.bankName);
    if (dto.toBank !== undefined) data.toBankSnapshot = cleanOptional(dto.toBank);
    if (dto.toAccountNo !== undefined) data.toAccountNoSnapshot = cleanOptional(dto.toAccountNo);
    if (dto.responsibilityCenterId !== undefined)
      data.responsibilityCenterId = dto.responsibilityCenterId ? parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID') : null;
    if (dto.responsibilityCenterCode !== undefined) data.responsibilityCenterCodeSnapshot = cleanOptional(dto.responsibilityCenterCode);
    if (dto.responsibilityCenter !== undefined) data.responsibilityCenterSnapshot = cleanOptional(dto.responsibilityCenter);
    if (dto.projectId !== undefined) data.projectId = dto.projectId ? parsePositiveBigIntId(dto.projectId, 'Project ID') : null;
    if (dto.projectCode !== undefined) data.projectCodeSnapshot = cleanOptional(dto.projectCode);
    if (dto.projectName !== undefined) data.projectNameSnapshot = cleanOptional(dto.projectName);
    if (dto.currencyCode !== undefined) data.currencyCode = cleanCurrencyCode(dto.currencyCode) ?? 'PHP';
    if (dto.exchangeRate !== undefined) data.exchangeRate = dto.exchangeRate;
    if (dto.remarks !== undefined) data.remarks = cleanOptional(dto.remarks);
    return data;
  }

  private async replaceDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    requestId: bigint,
    details: RequestForPaymentDetailDto[],
  ): Promise<number> {
    const previousDetails = await tx.requestForPaymentDetail.findMany({ where: { requestForPaymentId: requestId } });
    if (!details.length) {
      await tx.requestForPaymentDetail.deleteMany({ where: { requestForPaymentId: requestId } });
      return 0;
    }
    const sourceKeys = new Set<string>();
    const sourceSnapshots = await Promise.all(
      details.map(async (detail) => {
        if (detail.purchaseOrderEntryId && detail.accountsPayableVoucherDetailId) {
          throw new BadRequestException('A Request for Payment line can copy from one source line only.');
        }
        const sourceModule = detail.purchaseOrderEntryId ? ('PO' as const) : detail.accountsPayableVoucherDetailId ? ('APV' as const) : null;
        if (!sourceModule) return null;
        if (branchUnitId === null) throw new BadRequestException('Select a branch before copying a source document.');
        const lineId =
          sourceModule === 'PO'
            ? parsePositiveBigIntId(detail.purchaseOrderEntryId!, 'Purchase Order line ID')
            : parsePositiveBigIntId(detail.accountsPayableVoucherDetailId!, 'Accounts Payable Voucher line ID');
        const sourceKey = `${sourceModule}:${lineId}`;
        if (sourceKeys.has(sourceKey)) throw new BadRequestException('A source line can only be copied once into a Request for Payment.');
        sourceKeys.add(sourceKey);
        const previous = previousDetails.find((line) =>
          sourceModule === 'PO' ? line.purchaseOrderEntryId === lineId : line.accountsPayableVoucherDetailId === lineId,
        );
        if (previous)
          return {
            sourceModule,
            sourceRecordId: (sourceModule === 'PO' ? previous.purchaseOrderId : previous.accountsPayableVoucherId)!,
            sourceDetailId: lineId,
            sourceTransactionNoSnapshot: previous.sourceTransactionNoSnapshot,
            sourcePartyCodeSnapshot: previous.sourcePartyCodeSnapshot,
            sourcePartyNameSnapshot: previous.sourcePartyNameSnapshot,
            sourceCurrencyCodeSnapshot: previous.sourceCurrencyCodeSnapshot,
            sourceAmountSnapshot: previous.sourceAmountSnapshot,
          };
        if (sourceModule === 'PO') {
          const source = await tx.purchaseOrder.findFirst({
            where: { companyId, branchUnitId, deletedAt: null, status: PurchaseOrderStatus.POSTED, entries: { some: { id: lineId } } },
            include: { entries: { where: { id: lineId } } },
          });
          if (!source || source.entries.length !== 1) throw new BadRequestException('The selected Purchase Order line is no longer available.');
          return {
            sourceModule,
            sourceRecordId: source.id,
            sourceDetailId: lineId,
            sourceTransactionNoSnapshot: source.transNo,
            sourcePartyCodeSnapshot: source.partyCodeSnapshot,
            sourcePartyNameSnapshot: source.partyNameSnapshot,
            sourceCurrencyCodeSnapshot: source.currencyCode,
            sourceAmountSnapshot: source.entries[0].netAmount,
          };
        }
        const source = await tx.accountsPayableVoucher.findFirst({
          where: {
            details: { some: { id: lineId } },
            companyId,
            branchUnitId,
            deletedAt: null,
            status: AccountsPayableVoucherStatus.POSTED,
          },
          include: { details: { where: { id: lineId } } },
        });
        if (!source || source.details.length !== 1) throw new BadRequestException('The selected Accounts Payable Voucher line is no longer available.');
        return {
          sourceModule,
          sourceRecordId: source.apvId,
          sourceDetailId: lineId,
          sourceTransactionNoSnapshot: source.transactionNo,
          sourcePartyCodeSnapshot: source.partyCodeSnapshot,
          sourcePartyNameSnapshot: source.partyNameSnapshot,
          sourceCurrencyCodeSnapshot: source.currencyCode,
          sourceAmountSnapshot: source.details[0].totalAmountDue,
        };
      }),
    );
    if (sourceSnapshots.some(Boolean)) {
      const request = await tx.requestForPayment.findUniqueOrThrow({
        where: { id: requestId },
        select: { partyCodeSnapshot: true, currencyCode: true },
      });
      for (const source of sourceSnapshots) {
        if (!source) continue;
        if (source.sourcePartyCodeSnapshot?.trim().toLowerCase() !== request.partyCodeSnapshot.trim().toLowerCase()) {
          throw new BadRequestException('Copied source payee does not match the Request for Payment Requestor.');
        }
        if (source.sourceCurrencyCodeSnapshot?.trim().toUpperCase() !== request.currencyCode.trim().toUpperCase()) {
          throw new BadRequestException('Copied source currency does not match the Request for Payment currency.');
        }
      }
      sourceSnapshots.forEach((source, index) => {
        if (source && (Number(details[index].amount ?? 0) <= 0 || Number(details[index].amount) > Number(source.sourceAmountSnapshot))) {
          throw new BadRequestException('Copied amount must be greater than zero and cannot exceed the source line amount.');
        }
      });
      await this.assertAccountsPayableVoucherBalance(tx, companyId, requestId, details, sourceSnapshots);
    }
    const header = await tx.requestForPayment.findUniqueOrThrow({
      where: { id: requestId },
      select: { partyId: true, partyCodeSnapshot: true, partyNameSnapshot: true },
    });
    const resolvedLines: Awaited<ReturnType<RequestForPaymentService['resolveDetailLine']>>[] = [];
    for (const [index, detail] of details.entries()) {
      resolvedLines.push(await this.resolveDetailLine(tx, companyId, header, detail, index, Boolean(sourceSnapshots[index])));
    }
    const lineAmounts = details.map((detail, index) => this.calculateDetailAmount(detail, resolvedLines[index].vatPercent, resolvedLines[index].atcPercent));
    await tx.requestForPaymentDetail.deleteMany({ where: { requestForPaymentId: requestId } });
    await tx.requestForPaymentDetail.createMany({
      data: details.map((detail, index) => {
        const line = resolvedLines[index];
        const amounts = lineAmounts[index];
        const source = sourceSnapshots[index];
        return {
          requestForPaymentId: requestId,
          companyId,
          branchUnitId,
          lineNumber: detail.lineNumber ?? index + 1,
          date: detail.date ? new Date(detail.date) : null,
          particulars: cleanOptional(detail.particulars),
          sourceTransactionNoSnapshot: source?.sourceTransactionNoSnapshot ?? null,
          sourcePartyCodeSnapshot: source?.sourcePartyCodeSnapshot ?? null,
          sourcePartyNameSnapshot: source?.sourcePartyNameSnapshot ?? null,
          sourceCurrencyCodeSnapshot: source?.sourceCurrencyCodeSnapshot ?? null,
          sourceAmountSnapshot: source?.sourceAmountSnapshot ?? null,
          // Copy From links by id: the validated source document and line get real foreign keys.
          purchaseOrderId: source?.sourceModule === 'PO' ? source.sourceRecordId : null,
          purchaseOrderEntryId: source?.sourceModule === 'PO' ? source.sourceDetailId : null,
          accountsPayableVoucherId: source?.sourceModule === 'APV' ? source.sourceRecordId : null,
          accountsPayableVoucherDetailId: source?.sourceModule === 'APV' ? source.sourceDetailId : null,
          responsibilityCenterId: line.responsibilityCenterId,
          responsibilityCenterCodeSnapshot: line.responsibilityCenterCodeSnapshot,
          responsibilityCenterSnapshot: line.responsibilityCenterSnapshot,
          partyId: line.partyId,
          partyCodeSnapshot: line.partyCodeSnapshot,
          partyNameSnapshot: line.partyNameSnapshot,
          disbursementTypeId: line.disbursementTypeId,
          disbursementTypeSnapshot: line.disbursementTypeSnapshot,
          disbursementAccountId: line.disbursementAccountId,
          accountCodeSnapshot: line.accountCodeSnapshot,
          accountTitleSnapshot: line.accountTitleSnapshot,
          vatTypeId: line.vatTypeId,
          vatTypeSnapshot: line.vatTypeSnapshot,
          vatPercent: line.vatPercent,
          vatAmount: amounts.vatAmount,
          netOfVatAmount: amounts.netOfVatAmount,
          atcId: line.atcId,
          atcSnapshot: line.atcSnapshot,
          amount: detail.amount ?? 0,
          atcTreatment: detail.atcTreatment ?? 'None',
          atcRate: line.atcPercent,
          atcAmount: amounts.atcAmount,
          grossAmount: amounts.grossAmount,
          netPayableAmount: amounts.totalAmount,
          remarks: cleanOptional(detail.remarks),
        };
      }),
    });
    return Math.round(lineAmounts.reduce((sum, amounts) => sum + amounts.totalAmount, 0) * 100) / 100;
  }

  /**
   * An APV copied into a Request for Payment is consumed by the request, exactly as when a Cash or
   * Disbursement Voucher copies it. The request's amount per APV may not exceed what the APV still
   * has after vouchers, other requests and Petty Cash Vouchers (this request's earlier save excluded).
   */
  private async assertAccountsPayableVoucherBalance(
    tx: Prisma.TransactionClient,
    companyId: number,
    requestId: bigint,
    details: RequestForPaymentDetailDto[],
    sourceSnapshots: Array<{ sourceModule: string; sourceRecordId: bigint } | null>,
  ) {
    const requestedByApv = new Map<string, number>();
    sourceSnapshots.forEach((source, index) => {
      if (source?.sourceModule !== 'APV') return;
      const key = source.sourceRecordId.toString();
      requestedByApv.set(key, Math.round(((requestedByApv.get(key) ?? 0) + Number(details[index].amount ?? 0)) * 100) / 100);
    });
    if (requestedByApv.size === 0) return;
    const apvIds = [...requestedByApv.keys()].map((id) => BigInt(id)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const apvId of apvIds) await lockAccountsPayableVoucherAllocation(tx, apvId);
    const [consumed, apvs] = await Promise.all([
      getAccountsPayableVoucherConsumedAmounts(tx, companyId, apvIds, { target: 'request-for-payment', id: requestId }),
      tx.accountsPayableVoucher.findMany({
        where: { apvId: { in: apvIds }, companyId },
        select: { apvId: true, transactionNo: true, amount: true, details: { select: { totalAmountDue: true } } },
      }),
    ]);
    for (const apv of apvs) {
      const linePayable = apv.details.reduce((sum, detail) => sum + Number(detail.totalAmountDue), 0);
      const payable = linePayable > 0 ? linePayable : Number(apv.amount);
      const available = Math.round((payable - (consumed.payable.get(apv.apvId.toString()) ?? 0)) * 100) / 100;
      const requested = requestedByApv.get(apv.apvId.toString()) ?? 0;
      if (requested > available) {
        throw new BadRequestException(`APV ${apv.transactionNo} only has ${Math.max(0, available).toFixed(2)} payable amount remaining.`);
      }
    }
  }

  /**
   * Resolves a line's supplier, disbursement type and tax rows. VAT and EWT rates come
   * only from the Tax catalog. Copied lines and lines without a supplier use the header payee.
   */
  private async resolveDetailLine(
    tx: Prisma.TransactionClient,
    companyId: number,
    header: { partyId: bigint | null; partyCodeSnapshot: string; partyNameSnapshot: string },
    detail: RequestForPaymentDetailDto,
    index: number,
    isCopied: boolean,
  ) {
    const lineNumber = detail.lineNumber ?? index + 1;
    const requestedPartyId = !isCopied && detail.partyId ? parsePositiveBigIntId(detail.partyId, 'Detail Party ID') : null;
    const requestedPartyCode = isCopied ? null : cleanOptional(detail.supplierCode);
    const party = requestedPartyId
      ? await tx.party.findFirst({ where: { id: requestedPartyId, companyId, deletedAt: null } })
      : requestedPartyCode
        ? await tx.party.findFirst({ where: { partyCodeNo: requestedPartyCode, companyId, deletedAt: null } })
        : null;
    if (requestedPartyId && !party) throw new BadRequestException('Detail Party ID does not belong to this company.');
    const usesHeaderPayee = !party && !requestedPartyCode;

    const disbursementTypeId = detail.disbursementTypeId ? parsePositiveBigIntId(detail.disbursementTypeId, 'Disbursement Type ID') : null;
    const disbursementTypeName = cleanOptional(detail.disbursementType);
    const disbursementType = disbursementTypeId
      ? await tx.disbursementType.findFirst({
          where: { id: disbursementTypeId, companyId },
          include: { expenseCoa: true },
        })
      : disbursementTypeName
        ? await tx.disbursementType.findFirst({
            where: { name: disbursementTypeName, companyId },
            include: { expenseCoa: true },
          })
        : null;
    if ((disbursementTypeId || disbursementTypeName) && !disbursementType) {
      throw new BadRequestException('Disbursement Type does not belong to this company.');
    }

    const responsibilityCenterId = detail.responsibilityCenterId
      ? parsePositiveBigIntId(detail.responsibilityCenterId, 'Detail Responsibility Center ID')
      : null;
    const responsibilityCenter = responsibilityCenterId
      ? await tx.responsibilityCenter.findFirst({
          where: { id: responsibilityCenterId, companyId, deletedAt: null },
          select: { id: true, code: true, name: true },
        })
      : null;
    if (responsibilityCenterId && !responsibilityCenter)
      throw new BadRequestException(`Line ${lineNumber}: Responsibility Center does not belong to this company.`);

    const vatTypeId = await resolveTaxId(tx, detail.vatTypeId, detail.vatType, { taxTypes: ['INPUT VAT'], label: `Line ${lineNumber} VAT` });
    const treatment = detail.atcTreatment ?? 'None';
    const atcId = treatment === 'None' ? null : await resolveTaxId(tx, detail.atcId, detail.atcCode, { taxTypes: ['EWT'], label: `Line ${lineNumber} EWT` });
    const vatTax = vatTypeId ? await tx.tax.findUnique({ where: { id: vatTypeId }, select: { taxCode: true, taxRate: true } }) : null;
    const atcTax = atcId ? await tx.tax.findUnique({ where: { id: atcId }, select: { officialAtcCode: true, taxCode: true, taxRate: true } }) : null;
    // Without an EWT code there is no rate; submission is blocked by assertReady.
    const atcPercent = atcTax ? Number(atcTax.taxRate) : 0;

    return {
      partyId: party?.id ?? (usesHeaderPayee ? header.partyId : null),
      partyCodeSnapshot: party?.partyCodeNo ?? (usesHeaderPayee ? cleanOptional(header.partyCodeSnapshot) : requestedPartyCode),
      partyNameSnapshot: party?.partyName ?? (usesHeaderPayee ? cleanOptional(header.partyNameSnapshot) : cleanOptional(detail.supplierName)),
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      responsibilityCenterCodeSnapshot: responsibilityCenter?.code ?? cleanOptional(detail.responsibilityCenterCode),
      responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(detail.responsibilityCenter),
      disbursementTypeId: disbursementType?.id ?? null,
      disbursementTypeSnapshot: disbursementType?.name ?? null,
      disbursementAccountId: disbursementType?.expenseCoaId ?? null,
      accountCodeSnapshot: disbursementType?.expenseCoa?.accountCode ?? null,
      accountTitleSnapshot: disbursementType?.expenseCoa?.accountTitle ?? null,
      vatTypeId,
      vatTypeSnapshot: vatTax?.taxCode ?? null,
      vatPercent: vatTax ? Number(vatTax.taxRate) : 0,
      atcId,
      atcSnapshot: atcTax ? (atcTax.officialAtcCode ?? atcTax.taxCode) : null,
      atcPercent,
    };
  }

  private calculateAmount(details?: RequestForPaymentDetailDto[]) {
    return (details ?? []).reduce((sum, detail) => sum + this.calculateDetailAmount(detail).totalAmount, 0);
  }

  private calculateDetailAmount(detail: Pick<RequestForPaymentDetailDto, 'amount' | 'atcTreatment'>, vatPercent = 0, atcPercent = 0) {
    const treatment = detail.atcTreatment ?? 'None';
    if (treatment === 'Gross Up' && atcPercent >= 100) throw new BadRequestException('Gross Up EWT must be below 100%.');
    return calculateRequestForPaymentLineAmounts(detail.amount ?? 0, vatPercent, atcPercent, treatment);
  }

  /** A request keeps its temporary number until it is approved, which issues the official one. */
  private keepsTemporaryNumber(status: RequestForPaymentStatus) {
    return (
      status === RequestForPaymentStatus.DRAFT ||
      status === RequestForPaymentStatus.FOR_APPROVAL ||
      status === RequestForPaymentStatus.DISAPPROVED ||
      status === RequestForPaymentStatus.CANCELLED
    );
  }

  private isSubmittedStatus(status: RequestForPaymentStatus) {
    return status === RequestForPaymentStatus.FOR_APPROVAL || status === RequestForPaymentStatus.APPROVED || status === RequestForPaymentStatus.CLOSED;
  }

  private assertReady(record: RequestForPaymentWithDetails) {
    if (!record.partyCodeSnapshot.trim() || !record.partyNameSnapshot.trim())
      throw new BadRequestException('Select a Requestor before submitting this Request for Payment.');
    if (isDateNeededBeforeDocumentDate(record.dateNeeded, record.documentDate))
      throw new BadRequestException('Date Needed cannot be earlier than the RFP Date.');
    // Line particulars are optional (they follow the header Remarks on screen, as in Cash Vouchers).
    if (Number(record.amount) <= 0 || !record.details.some((detail) => Number(detail.amount) > 0)) {
      throw new BadRequestException('Add at least one request detail with an amount greater than zero.');
    }
    for (const detail of record.details) {
      if (!detail.disbursementTypeId) {
        throw new BadRequestException(`Select a Disbursement Type on line ${detail.lineNumber} before submitting this Request for Payment.`);
      }
      if (detail.atcTreatment !== 'None' && !detail.atcId) {
        throw new BadRequestException(`Select an EWT Code on line ${detail.lineNumber} before submitting this Request for Payment.`);
      }
    }
    const scheduleError = getRequestForPaymentScheduleError(readRequestForPaymentSchedules(record.paymentSchedules), {
      documentDate: record.documentDate.toISOString().slice(0, 10),
      netPayable: Number(record.amount),
      currencyCode: record.currencyCode,
    });
    if (scheduleError) throw new BadRequestException(scheduleError);
  }

  private buildWhere(companyId: number, branchUnitId: number | null, query: GetRequestForPaymentListQueryDto): Prisma.RequestForPaymentWhereInput {
    const where: Prisma.RequestForPaymentWhereInput = { companyId, deletedAt: null };
    if (branchUnitId !== null) where.branchUnitId = branchUnitId;
    if (query.status) where.status = query.status;
    if (query.startDate || query.endDate)
      where.documentDate = { ...(query.startDate ? { gte: new Date(query.startDate) } : {}), ...(query.endDate ? { lte: new Date(query.endDate) } : {}) };
    if (query.amountFrom !== undefined || query.amountTo !== undefined)
      where.amount = { ...(query.amountFrom !== undefined ? { gte: query.amountFrom } : {}), ...(query.amountTo !== undefined ? { lte: query.amountTo } : {}) };
    if (query.sourceApvId || query.sourcePurchaseOrderId)
      where.details = {
        some: {
          ...(query.sourceApvId ? { accountsPayableVoucherId: BigInt(query.sourceApvId) } : {}),
          ...(query.sourcePurchaseOrderId ? { purchaseOrderId: BigInt(query.sourcePurchaseOrderId) } : {}),
        },
      };
    if (query.search?.trim()) {
      const search = query.search.trim();
      where.OR = ['transactionNo', 'partyCodeSnapshot', 'partyNameSnapshot', 'paymentTypeNameSnapshot', 'responsibilityCenterSnapshot', 'remarks'].map(
        (field) => ({
          [field]: { contains: search, mode: 'insensitive' },
        }),
      );
    }
    return where;
  }

  private async toResponseWithBalance(
    client: Prisma.TransactionClient | BooksPrismaService['persistence'],
    companyId: number,
    record: RequestForPaymentWithDetails,
  ) {
    const [consumption, vouchers] = await Promise.all([
      getRequestForPaymentLineConsumption(client, companyId, [record.id]),
      getRequestForPaymentVouchers(client, companyId, record.id),
    ]);
    return { ...this.toResponse(record, consumption), vouchers };
  }

  private toResponse(record: RequestForPaymentWithDetails, consumption: Map<string, RequestForPaymentLineConsumption>) {
    const balance = summarizeRequestForPaymentBalance(record.details, consumption);
    const paymentSchedules = readRequestForPaymentSchedules(record.paymentSchedules);
    return {
      id: record.id.toString(),
      companyId: record.companyId,
      branchUnitId: record.branchUnitId,
      transactionNo: record.transactionNo,
      temporaryTransactionNo: record.temporaryTransactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      dateNeeded: record.dateNeeded.toISOString(),
      partyId: record.partyId?.toString() ?? null,
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      termId: record.termId?.toString() ?? null,
      termName: record.termNameSnapshot,
      paymentTypeId: record.paymentTypeId?.toString() ?? null,
      paymentTypeName: record.paymentTypeNameSnapshot,
      paymentTypeClassification: record.paymentType?.classification ?? null,
      allowedVoucherTypes: getAllowedVoucherTypes({ paymentTypeClassification: record.paymentType?.classification ?? null }),
      reservedAmount: balance.reservedAmount,
      paidAmount: balance.paidAmount,
      balanceAmount: balance.balanceAmount,
      paymentSchedules,
      nextPaymentSchedule: getNextRequestForPaymentSchedule(
        paymentSchedules,
        record.details.flatMap((detail) => consumption.get(detail.id.toString()) ?? []),
      ),
      bankId: record.bankId?.toString() ?? null,
      bankAccountNo: record.bankAccountNoSnapshot,
      bankName: record.bankNameSnapshot,
      toBank: record.toBankSnapshot,
      toAccountNo: record.toAccountNoSnapshot,
      responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
      responsibilityCenterCode: record.responsibilityCenterCodeSnapshot,
      responsibilityCenter: record.responsibilityCenterSnapshot,
      projectId: record.projectId?.toString() ?? null,
      projectCode: record.projectCodeSnapshot,
      projectName: record.projectNameSnapshot,
      currencyCode: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      amount: Number(record.amount),
      remarks: record.remarks,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      details: record.details.map((detail) => ({
        id: detail.id.toString(),
        lineNumber: detail.lineNumber,
        date: detail.date?.toISOString().slice(0, 10),
        purchaseOrderId: detail.purchaseOrderId?.toString() ?? null,
        purchaseOrderEntryId: detail.purchaseOrderEntryId?.toString() ?? null,
        accountsPayableVoucherId: detail.accountsPayableVoucherId?.toString() ?? null,
        accountsPayableVoucherDetailId: detail.accountsPayableVoucherDetailId?.toString() ?? null,
        sourceTransactionNoSnapshot: detail.sourceTransactionNoSnapshot,
        sourcePartyCodeSnapshot: detail.sourcePartyCodeSnapshot,
        sourcePartyNameSnapshot: detail.sourcePartyNameSnapshot,
        sourceCurrencyCodeSnapshot: detail.sourceCurrencyCodeSnapshot,
        sourceAmountSnapshot: detail.sourceAmountSnapshot === null ? null : Number(detail.sourceAmountSnapshot),
        particulars: detail.particulars,
        responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
        responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,
        responsibilityCenter: detail.responsibilityCenterSnapshot,
        partyId: detail.partyId?.toString() ?? null,
        supplierCode: detail.partyCodeSnapshot,
        supplierName: detail.partyNameSnapshot,
        disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
        disbursementType: detail.disbursementTypeSnapshot,
        accountCode: detail.accountCodeSnapshot,
        accountTitle: detail.accountTitleSnapshot,
        vatTypeId: detail.vatTypeId,
        vatType: detail.vatTypeSnapshot ?? detail.vatTypeTax?.taxCode ?? null,
        vatPercent: Number(detail.vatPercent),
        vatAmount: Number(detail.vatAmount),
        netOfVatAmount: Number(detail.netOfVatAmount),
        atcId: detail.atcId,
        atcCode: detail.atcSnapshot ?? (detail.atcTax ? (detail.atcTax.officialAtcCode ?? detail.atcTax.taxCode) : null),
        amount: Number(detail.amount),
        atcTreatment: detail.atcTreatment,
        atcPercent: Number(detail.atcRate),
        atcAmount: Number(detail.atcAmount),
        grossAmount: Number(detail.grossAmount),
        totalAmount: Number(detail.netPayableAmount),
        availableAmount: balance.lines.get(detail.id.toString())?.available ?? Number(detail.netPayableAmount),
        remarks: detail.remarks,
      })),
    };
  }

  private async isTransactionNoIssued(tx: Prisma.TransactionClient, companyId: number, transactionNo: string, excludedId?: bigint) {
    const count = await tx.requestForPayment.count({ where: { companyId, transactionNo, ...(excludedId ? { id: { not: excludedId } } : {}) } });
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
      select: { id: true },
    });
    if (!unit) throw new BadRequestException('Select an active branch.');
    return unit.id;
  }

  /** Submitting (For Approval or Approved) follows the approval rule matching the amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: RequestForPaymentStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== RequestForPaymentStatus.FOR_APPROVAL && requestedStatus !== RequestForPaymentStatus.APPROVED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, RequestForPaymentModuleCode, amount);
    return path.length ? RequestForPaymentStatus.FOR_APPROVAL : RequestForPaymentStatus.APPROVED;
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
      return writeModuleAuditEvent(this.core, { module: 'Request for Payment', entityType: 'RequestForPayment' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Request for Payment', entityType: 'RequestForPayment' },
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

type StatusRecord = { status: RequestForPaymentStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<RequestForPaymentStatus, readonly RequestForPaymentStatus[]> = {
  [RequestForPaymentStatus.DRAFT]: [RequestForPaymentStatus.FOR_APPROVAL, RequestForPaymentStatus.APPROVED],
  [RequestForPaymentStatus.FOR_APPROVAL]: [
    RequestForPaymentStatus.DRAFT,
    RequestForPaymentStatus.APPROVED,
    RequestForPaymentStatus.DISAPPROVED,
    RequestForPaymentStatus.CANCELLED,
  ],
  [RequestForPaymentStatus.APPROVED]: [RequestForPaymentStatus.FOR_APPROVAL, RequestForPaymentStatus.CANCELLED],
  [RequestForPaymentStatus.DISAPPROVED]: [RequestForPaymentStatus.DRAFT, RequestForPaymentStatus.FOR_APPROVAL, RequestForPaymentStatus.CANCELLED],
  [RequestForPaymentStatus.CANCELLED]: [],
  [RequestForPaymentStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: RequestForPaymentStatus): void {
  if (record.status === target) return;
  if (record.postedAt) {
    throw new BadRequestException(
      target === RequestForPaymentStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === RequestForPaymentStatus.CANCELLED && record.status === RequestForPaymentStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === RequestForPaymentStatus.CANCELLED
        ? `Cannot cancel a Request for Payment in ${record.status} status.`
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

/** Create/update may only save a draft or submit it; other statuses come from status changes and vouchers. */
function assertSavableStatus(status: RequestForPaymentStatus): RequestForPaymentStatus {
  if (status === RequestForPaymentStatus.DRAFT || status === RequestForPaymentStatus.FOR_APPROVAL || status === RequestForPaymentStatus.APPROVED) {
    return status;
  }
  throw new BadRequestException(`Cannot save a Request for Payment as ${status}.`);
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== RequestForPaymentStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
