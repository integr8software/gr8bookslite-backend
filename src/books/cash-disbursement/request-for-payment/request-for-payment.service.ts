import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { AccountsPayableVoucherStatus, Prisma, PurchaseOrderStatus, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateRequestForPaymentDto } from './dto/create-request-for-payment.dto';
import { GetRequestForPaymentCopyFromCandidatesQueryDto } from './dto/get-request-for-payment-copy-from-candidates-query.dto';
import { GetRequestForPaymentListQueryDto } from './dto/get-request-for-payment-list-query.dto';
import { RequestForPaymentDetailDto } from './dto/request-for-payment-detail.dto';
import { UpdateRequestForPaymentDto } from './dto/update-request-for-payment.dto';
import { UpdateRequestForPaymentStatusDto } from './dto/update-request-for-payment-status.dto';

export const RequestForPaymentModuleCode = 'RFP';

const RequestForPaymentInclude = {
  details: { orderBy: { lineNumber: 'asc' } },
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
    return {
      items: records.map((record) => this.toResponse(record)),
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
    return this.toResponse(record);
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
    return this.prisma.$transaction(async (tx) => {
      const requestedStatus = dto.status ?? RequestForPaymentStatus.DRAFT;
      const status = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus);
      const temporaryTransactionNo =
        status === RequestForPaymentStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: RequestForPaymentModuleCode },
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
            moduleCode: RequestForPaymentModuleCode,
            requestedTransactionNumber: cleanOptional(dto.transactionNo),
          },
          this.core.numberingReferences(),
        ));
      const duplicate = await tx.requestForPayment.findFirst({ where: { companyId, transactionNo, deletedAt: null } });
      if (duplicate) throw new ConflictException(`Request for Payment number "${transactionNo}" already exists.`);

      const amount = this.calculateAmount(dto.details);
      const projectId = dto.projectId ? parsePositiveBigIntId(dto.projectId, 'Project ID') : null;
      const project = projectId ? await tx.projectMaintenance.findFirst({ where: { id: projectId, companyId, deletedAt: null } }) : null;
      if (projectId && !project) throw new BadRequestException('Project does not belong to this company.');
      const created = await tx.requestForPayment.create({
        data: {
          ...this.createData(companyId, branchUnitId, transactionNo, dto, amount, status, user.id),
          projectId: project?.id ?? null,
          projectCodeSnapshot: project?.projectCode ?? cleanOptional(dto.projectCode),
          projectNameSnapshot: project?.projectName ?? cleanOptional(dto.projectName),
          temporaryTransactionNo,
        },
      });
      await this.replaceDetails(tx, companyId, branchUnitId, created.id, dto.details ?? []);
      const reloaded = await tx.requestForPayment.findUniqueOrThrow({ where: { id: created.id }, include: RequestForPaymentInclude });
      if (this.isSubmittedStatus(status)) this.assertReady(reloaded);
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
      return this.toResponse(reloaded);
    });
  }

  async update(user: AuthUser, id: string, dto: UpdateRequestForPaymentDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    if (existing.status !== RequestForPaymentStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a Request for Payment in ${existing.status} status.`);
    }
    const branchUnitId = dto.branchUnitId === undefined ? existing.branchUnitId : await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const requestedStatus = dto.status ?? existing.status;
    const status = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus);
    const amount = dto.details === undefined ? Number(existing.amount) : this.calculateAmount(dto.details);
    return this.prisma.$transaction(async (tx) => {
      const finalizedTransactionNo =
        status !== RequestForPaymentStatus.DRAFT && existing.temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
                companyId,
                moduleCode: RequestForPaymentModuleCode,
                requestedTransactionNumber: null,
              },
              this.core.numberingReferences(),
            )
          : undefined;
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
          ...(finalizedTransactionNo ? { transactionNo: finalizedTransactionNo } : {}),
          temporaryTransactionNo: status === RequestForPaymentStatus.DRAFT ? existing.temporaryTransactionNo : null,
        },
      });
      if (dto.details !== undefined) await this.replaceDetails(tx, companyId, branchUnitId, existing.id, dto.details);
      const reloaded = await tx.requestForPayment.findUniqueOrThrow({ where: { id: existing.id }, include: RequestForPaymentInclude });
      if (this.isSubmittedStatus(status)) this.assertReady(reloaded);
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
      return this.toResponse(reloaded);
    });
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateRequestForPaymentStatusDto) {
    const companyId = await this.authorize(user, dto.status === RequestForPaymentStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status);
    if (existing.status === targetStatus) return this.toResponse(existing);
    assertTransactionStatusChange(existing, targetStatus);
    if (this.isSubmittedStatus(targetStatus)) this.assertReady(existing);
    const now = new Date();
    const data: Prisma.RequestForPaymentUncheckedUpdateInput = { status: targetStatus, updatedByUserId: user.id };
    if (targetStatus !== RequestForPaymentStatus.DRAFT && existing.temporaryTransactionNo) {
      data.transactionNo = await resolveTransactionNumberForCompanyBranch(
        this.prisma,
        {
          branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
          companyId,
          moduleCode: RequestForPaymentModuleCode,
          requestedTransactionNumber: null,
        },
        this.core.numberingReferences(),
      );
      data.temporaryTransactionNo = null;
    }
    if (targetStatus === RequestForPaymentStatus.APPROVED) {
      data.approvedByUserId = user.id;
      data.approvedAt = now;
    } else if (targetStatus === RequestForPaymentStatus.DISAPPROVED) {
      data.disapprovedByUserId = user.id;
      data.disapprovedAt = now;
    } else if (targetStatus === RequestForPaymentStatus.CANCELLED) {
      data.cancelledByUserId = user.id;
      data.cancelledAt = now;
    }
    const updated = await this.prisma.requestForPayment.update({ where: { id: existing.id }, data, include: RequestForPaymentInclude });
    await this.writeAuditEvent(
      user,
      companyId,
      updated.id,
      updated.transactionNo,
      'STATUS_CHANGE',
      `Request for Payment ${updated.transactionNo} status changed from ${existing.status} to ${updated.status}.`,
      { fromStatus: existing.status, status: updated.status },
    );
    return this.toResponse(updated);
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

  private async findRecord(companyId: number, id: string) {
    const recordId = parsePositiveBigIntId(id, 'Request for Payment ID');
    const record = await this.prisma.requestForPayment.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: RequestForPaymentInclude,
    });
    if (!record) throw new NotFoundException(`Request for Payment #${id} not found.`);
    return record;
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
      dateNeeded: new Date(dto.dateNeeded),
      partyId: dto.partyId ? parsePositiveBigIntId(dto.partyId, 'Party ID') : null,
      partyCodeSnapshot: dto.partyCode ?? '',
      partyNameSnapshot: dto.partyName ?? '',
      termId: dto.termId ? parsePositiveBigIntId(dto.termId, 'Terms ID') : null,
      termNameSnapshot: cleanOptional(dto.termName),
      paymentTypeId: dto.paymentTypeId ? parsePositiveBigIntId(dto.paymentTypeId, 'Payment Type ID') : null,
      paymentTypeNameSnapshot: cleanOptional(dto.paymentTypeName),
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
    if (dto.dateNeeded !== undefined) data.dateNeeded = new Date(dto.dateNeeded);
    if (dto.partyId !== undefined) data.partyId = dto.partyId ? parsePositiveBigIntId(dto.partyId, 'Party ID') : null;
    if (dto.partyCode !== undefined) data.partyCodeSnapshot = dto.partyCode;
    if (dto.partyName !== undefined) data.partyNameSnapshot = dto.partyName;
    if (dto.termId !== undefined) data.termId = dto.termId ? parsePositiveBigIntId(dto.termId, 'Terms ID') : null;
    if (dto.termName !== undefined) data.termNameSnapshot = cleanOptional(dto.termName);
    if (dto.paymentTypeId !== undefined) data.paymentTypeId = dto.paymentTypeId ? parsePositiveBigIntId(dto.paymentTypeId, 'Payment Type ID') : null;
    if (dto.paymentTypeName !== undefined) data.paymentTypeNameSnapshot = cleanOptional(dto.paymentTypeName);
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
  ) {
    const previousDetails = await tx.requestForPaymentDetail.findMany({ where: { requestForPaymentId: requestId } });
    if (!details.length) {
      await tx.requestForPaymentDetail.deleteMany({ where: { requestForPaymentId: requestId } });
      return;
    }
    const sourceKeys = new Set<string>();
    const sourceSnapshots = await Promise.all(
      details.map(async (detail) => {
        const { sourceModule, sourceRecordId, sourceDetailId } = detail;
        if (!sourceModule && !sourceRecordId && !sourceDetailId) return null;
        if (!sourceModule || !sourceRecordId || !sourceDetailId) {
          throw new BadRequestException('Copied request lines require a source module, document ID, and line ID.');
        }
        if (sourceModule !== 'PO' && sourceModule !== 'APV') throw new BadRequestException('Unsupported Copy From source.');
        if (branchUnitId === null) throw new BadRequestException('Select a branch before copying a source document.');
        const recordId = parsePositiveBigIntId(sourceRecordId, 'Source Document ID');
        const lineId = parsePositiveBigIntId(sourceDetailId, 'Source Line ID');
        const sourceKey = `${sourceModule}:${lineId}`;
        if (sourceKeys.has(sourceKey)) throw new BadRequestException('A source line can only be copied once into a Request for Payment.');
        sourceKeys.add(sourceKey);
        const previous = previousDetails.find(
          (line) => line.sourceModule === sourceModule && line.sourceRecordId === recordId && line.sourceDetailId === lineId,
        );
        if (previous)
          return {
            sourceModule,
            sourceRecordId: recordId,
            sourceDetailId: lineId,
            sourceTransactionNoSnapshot: previous.sourceTransactionNoSnapshot,
            sourcePartyCodeSnapshot: previous.sourcePartyCodeSnapshot,
            sourcePartyNameSnapshot: previous.sourcePartyNameSnapshot,
            sourceCurrencyCodeSnapshot: previous.sourceCurrencyCodeSnapshot,
            sourceAmountSnapshot: previous.sourceAmountSnapshot,
          };
        if (sourceModule === 'PO') {
          const source = await tx.purchaseOrder.findFirst({
            where: { id: recordId, companyId, branchUnitId, deletedAt: null, status: PurchaseOrderStatus.POSTED },
            include: { entries: { where: { id: lineId } } },
          });
          if (!source || source.entries.length !== 1) throw new BadRequestException('The selected Purchase Order line is no longer available.');
          return {
            sourceModule,
            sourceRecordId: recordId,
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
            apvId: recordId,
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
          sourceRecordId: recordId,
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
          throw new BadRequestException('Copied source payee does not match the Request for Payment payee.');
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
    }
    await tx.requestForPaymentDetail.deleteMany({ where: { requestForPaymentId: requestId } });
    await tx.requestForPaymentDetail.createMany({
      data: details.map((detail, index) => {
        const amounts = this.calculateDetailAmount(detail);
        const source = sourceSnapshots[index];
        return {
          requestForPaymentId: requestId,
          companyId,
          branchUnitId,
          lineNumber: detail.lineNumber ?? index + 1,
          date: detail.date ? new Date(detail.date) : null,
          refType: source?.sourceModule ?? cleanOptional(detail.refType),
          refNumber: source?.sourceTransactionNoSnapshot ?? cleanOptional(detail.refNumber),
          particulars: cleanOptional(detail.particulars),
          ...source,
          responsibilityCenterId: detail.responsibilityCenterId
            ? parsePositiveBigIntId(detail.responsibilityCenterId, 'Detail Responsibility Center ID')
            : null,
          responsibilityCenterCodeSnapshot: cleanOptional(detail.responsibilityCenterCode),
          responsibilityCenterSnapshot: cleanOptional(detail.responsibilityCenter),
          amount: detail.amount ?? 0,
          atcTreatment: detail.atcTreatment ?? 'None',
          atcPercent: detail.atcPercent ?? 0,
          atcAmount: amounts.atcAmount,
          grossAmount: amounts.grossAmount,
          totalAmount: amounts.totalAmount,
          remarks: cleanOptional(detail.remarks),
        };
      }),
    });
  }

  private calculateAmount(details?: RequestForPaymentDetailDto[]) {
    return (details ?? []).reduce((sum, detail) => sum + this.calculateDetailAmount(detail).totalAmount, 0);
  }

  private calculateDetailAmount(detail: RequestForPaymentDetailDto) {
    const amount = detail.amount ?? 0;
    const rate = (detail.atcPercent ?? 0) / 100;
    const treatment = detail.atcTreatment ?? 'None';
    if (treatment === 'Gross Up' && rate >= 1) throw new BadRequestException('Gross Up EWT must be below 100%.');
    let grossAmount = Math.round((treatment === 'Gross Up' ? amount / (1 - rate) : amount) * 100) / 100;
    let atcAmount = treatment === 'None' ? 0 : Math.round(grossAmount * rate * 100) / 100;
    if (treatment === 'Gross Up') {
      for (let attempt = 0; attempt < 4 && Math.round((grossAmount - atcAmount) * 100) !== Math.round(amount * 100); attempt += 1) {
        grossAmount = Math.round((amount + atcAmount) * 100) / 100;
        atcAmount = Math.round(grossAmount * rate * 100) / 100;
      }
    }
    const totalAmount = Math.round((grossAmount - atcAmount) * 100) / 100;
    return { grossAmount, atcAmount, totalAmount };
  }

  private isSubmittedStatus(status: RequestForPaymentStatus) {
    return status === RequestForPaymentStatus.FOR_APPROVAL || status === RequestForPaymentStatus.APPROVED || status === RequestForPaymentStatus.CLOSED;
  }

  private assertReady(record: RequestForPaymentWithDetails) {
    if (!record.partyCodeSnapshot.trim() || !record.partyNameSnapshot.trim())
      throw new BadRequestException('Select a payee before submitting this Request for Payment.');
    if (!record.paymentTypeNameSnapshot?.trim()) throw new BadRequestException('Select a Payment Type before submitting this Request for Payment.');
    if (record.dateNeeded < record.documentDate) throw new BadRequestException('Date Needed cannot be earlier than the RFP Date.');
    if (Number(record.amount) <= 0 || !record.details.some((detail) => Number(detail.amount) > 0 && detail.particulars?.trim())) {
      throw new BadRequestException('Add at least one request detail with particulars and an amount greater than zero.');
    }
  }

  private buildWhere(companyId: number, branchUnitId: number | null, query: GetRequestForPaymentListQueryDto): Prisma.RequestForPaymentWhereInput {
    const where: Prisma.RequestForPaymentWhereInput = { companyId, deletedAt: null };
    if (branchUnitId !== null) where.branchUnitId = branchUnitId;
    if (query.status) where.status = query.status;
    if (query.startDate || query.endDate)
      where.documentDate = { ...(query.startDate ? { gte: new Date(query.startDate) } : {}), ...(query.endDate ? { lte: new Date(query.endDate) } : {}) };
    if (query.amountFrom !== undefined || query.amountTo !== undefined)
      where.amount = { ...(query.amountFrom !== undefined ? { gte: query.amountFrom } : {}), ...(query.amountTo !== undefined ? { lte: query.amountTo } : {}) };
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

  private toResponse(record: RequestForPaymentWithDetails) {
    return {
      id: record.id.toString(),
      companyId: record.companyId,
      branchUnitId: record.branchUnitId,
      transactionNo: record.transactionNo,
      temporaryTransactionNo: record.temporaryTransactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      dateNeeded: record.dateNeeded.toISOString().slice(0, 10),
      partyId: record.partyId?.toString() ?? null,
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      termId: record.termId?.toString() ?? null,
      termName: record.termNameSnapshot,
      paymentTypeId: record.paymentTypeId?.toString() ?? null,
      paymentTypeName: record.paymentTypeNameSnapshot,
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
        refType: detail.refType,
        refNumber: detail.refNumber,
        sourceModule: detail.sourceModule,
        sourceRecordId: detail.sourceRecordId?.toString() ?? null,
        sourceDetailId: detail.sourceDetailId?.toString() ?? null,
        sourceTransactionNoSnapshot: detail.sourceTransactionNoSnapshot,
        sourcePartyCodeSnapshot: detail.sourcePartyCodeSnapshot,
        sourcePartyNameSnapshot: detail.sourcePartyNameSnapshot,
        sourceCurrencyCodeSnapshot: detail.sourceCurrencyCodeSnapshot,
        sourceAmountSnapshot: detail.sourceAmountSnapshot === null ? null : Number(detail.sourceAmountSnapshot),
        particulars: detail.particulars,
        responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
        responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,
        responsibilityCenter: detail.responsibilityCenterSnapshot,
        amount: Number(detail.amount),
        atcTreatment: detail.atcTreatment,
        atcPercent: Number(detail.atcPercent),
        atcAmount: Number(detail.atcAmount),
        grossAmount: Number(detail.grossAmount),
        totalAmount: Number(detail.totalAmount),
        remarks: detail.remarks,
      })),
    };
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

  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: RequestForPaymentStatus) {
    if (requestedStatus !== RequestForPaymentStatus.FOR_APPROVAL) {
      return requestedStatus;
    }

    const workflow = await this.prisma.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope: RequestForPaymentModuleCode,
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

    return workflow ? RequestForPaymentStatus.FOR_APPROVAL : RequestForPaymentStatus.APPROVED;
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
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== RequestForPaymentStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
