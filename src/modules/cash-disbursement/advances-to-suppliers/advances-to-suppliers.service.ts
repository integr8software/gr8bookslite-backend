import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AdvancesToSuppliersPaymentType,
  AdvancesToSuppliers,
  CashVoucherStatus,
  CompanyUnitType,
  DisbursementVoucherStatus,
  Prisma,
  PurchaseOrderStatus,
} from '@prisma/client';
import { AdvanceToSupplierCopySourceLabel, formatAdvanceToSupplierReference } from './copy-from/advance-to-supplier-copy-source.service';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureActiveCompanyAccess } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { assertDraftCanBeDeleted, assertTransactionStatusChange } from '../transaction-status-policy';
import { CreateAdvanceToSupplierDto } from './dto/create-advance-to-supplier.dto';
import { GetAdvanceToSupplierListQueryDto } from './dto/get-advance-to-supplier-list-query.dto';
import { UpdateAdvanceToSupplierStatusDto } from './dto/update-advance-to-supplier-status.dto';
import { UpdateAdvanceToSupplierDto } from './dto/update-advance-to-supplier.dto';
import { mapAdvanceToSupplier } from './mappers/advance-to-supplier.mapper';
import { AdvanceToSupplierInclude, AdvanceToSupplierWithPayload } from './prisma/advance-to-supplier.include';

const AdvancesToSuppliersModuleCode = 'ATS';
const PurchaseOrderAllocationLockNamespace = 7096n;
const ActiveAdvanceToSupplierStatuses = [AdvancesToSuppliers.DRAFT, AdvancesToSuppliers.FOR_APPROVAL, AdvancesToSuppliers.POSTED];

@Injectable()
export class AdvancesToSuppliersService {
  constructor(private readonly prisma: PrismaService) {}

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Advances to Suppliers record not found.');
    return getApprovalHistory(this.prisma, {
      companyId,
      moduleScope: AdvancesToSuppliersModuleCode,
      referenceNo: record.transactionNo,
      record,
    });
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Advances to Suppliers record not found.');
    return getAuditTrail(this.prisma, {
      companyId,
      entityType: ['AdvancesToSupplier', 'Transaction:ATS'],
      entityId: recordId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Advances to Suppliers record not found.');
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Advances to Supplier ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Advances to Supplier view recorded.' };
  }

  async findAuditTrail(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      select: { transactionNo: true },
    });
    if (!record) throw new NotFoundException('Advances to Suppliers record not found.');
    const logs = await this.prisma.auditLog.findMany({
      where: { companyId, entityType: { in: ['AdvancesToSupplier', 'Transaction:ATS'] }, entityId: recordId.toString() },
      include: { actorUser: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return logs.map((log) => {
      const metadata = typeof log.metadata === 'object' && log.metadata !== null ? log.metadata : {};
      const actionLabels: Record<string, string> = { CREATE: 'Created', UPDATE: 'Updated', DELETE: 'Deleted' };
      return {
        action: log.action,
        label: 'label' in metadata ? stringifyAuditMetadataValue(metadata.label) : (actionLabels[log.action] ?? log.action),
        referenceNo: 'referenceNo' in metadata ? stringifyAuditMetadataValue(metadata.referenceNo) : record.transactionNo,
        actor: log.actorUser?.name || 'System',
        createdAt: log.createdAt,
        remarks:
          'remarks' in metadata
            ? stringifyAuditMetadataValue(metadata.remarks)
            : 'description' in metadata
              ? stringifyAuditMetadataValue(metadata.description)
              : '',
      };
    });
  }

  async findAll(user: AuthUser, query: GetAdvanceToSupplierListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);

    const [records, total] = await Promise.all([
      this.prisma.advancesToSupplier.findMany({
        where,
        include: AdvanceToSupplierInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.advancesToSupplier.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      items: await this.mapWithAuditUsers(records),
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
    const companyId = this.getActiveCompanyId(user);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: AdvanceToSupplierInclude,
    });

    if (!record) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }

    const mapped = (await this.mapWithAuditUsers([record]))[0];
    return mapped;
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    return getApprovalHistory(this.prisma, {
      companyId,
      entityType: 'AdvancesToSupplier',
      entityId: recordId,
      referenceNo: record.transactionNo,
    });
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    return getAuditTrail(this.prisma, {
      companyId,
      entityType: 'AdvancesToSupplier',
      entityId: recordId,
      referenceNo: record.transactionNo,
      includeAll,
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const record = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Advances to Supplier ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Advances to Suppliers view recorded.' };
  }

  async suggestTransactionNumber(user: AuthUser, requestedBranchUnitId?: number | string) {
    const companyId = this.getActiveCompanyId(user);
    const branchUnitId = await this.resolveBranchUnitId(companyId, requestedBranchUnitId);
    const suggestion = await suggestTransactionNumberForCompanyBranch(this.prisma, {
      branchUnitId,
      companyId,
      moduleCode: AdvancesToSuppliersModuleCode,
      isIssued: (transactionNo) => this.isTransactionNoIssued(companyId, transactionNo),
    });

    return {
      branchUnitId,
      inputMode: suggestion.inputMode,
      transactionNo: suggestion.transactionNumber,
      temporaryTransactionNo: await suggestTemporaryTransactionNumberForCompanyBranch(this.prisma, {
        branchUnitId,
        companyId,
        moduleCode: AdvancesToSuppliersModuleCode,
      }),
    };
  }

  async create(user: AuthUser, dto: CreateAdvanceToSupplierDto) {
    const companyId = this.getActiveCompanyId(user);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const references = await this.resolveReferences(companyId, dto);
    const partyCode = dto.partyCode?.trim() ?? '';
    const accountCode = dto.accountCode?.trim() ?? '';
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? AdvancesToSuppliers.DRAFT);
    const temporaryTransactionNo =
      targetStatus === AdvancesToSuppliers.DRAFT
        ? await generateTemporaryTransactionNumberForCompanyBranch(this.prisma, { branchUnitId, companyId, moduleCode: AdvancesToSuppliersModuleCode })
        : null;
    const transactionNo =
      temporaryTransactionNo ??
      (await resolveTransactionNumberForCompanyBranch(this.prisma, {
        branchUnitId,
        companyId,
        moduleCode: AdvancesToSuppliersModuleCode,
        requestedTransactionNumber: cleanOptional(dto.transactionNo ?? dto.transNo),
        isIssued: (value) => this.isTransactionNoIssued(companyId, value),
      }));

    const existing = await this.prisma.advancesToSupplier.findFirst({
      where: { companyId, transactionNo, deletedAt: null },
    });
    if (existing) {
      throw new ConflictException(`Advances to Suppliers number "${transactionNo}" already exists.`);
    }

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertAdvanceToSupplierReady({
        partyCodeSnapshot: references.party?.partyCodeNo ?? partyCode,
        partyNameSnapshot: references.party?.partyName ?? dto.partyName?.trim() ?? '',
        accountCodeSnapshot: references.disbursementAccount?.accountCode ?? accountCode,
        totalPoAmount: this.toDecimal(dto.totalPoAmount, '0.00'),
        amount: this.toDecimal(dto.advancePaymentAmount, '0.00'),
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await this.validatePurchaseOrderCopyReference(tx, {
        branchUnitId,
        companyId,
        currencyCode: dto.currency?.trim() || 'PHP',
        partyCode: references.party?.partyCodeNo ?? partyCode,
        partyId: references.party?.id ?? null,
        poReference: dto.poReference,
        requestedAmount: this.toDecimal(dto.advancePaymentAmount, '0.00'),
        totalPoAmount: this.toDecimal(dto.totalPoAmount, '0.00'),
      });

      const responsibilityCenter =
        dto.responsibilityCenterId || dto.responsibilityCenterCode || dto.responsibilityCenter
          ? await tx.responsibilityCenter.findFirst({
              where: {
                companyId,
                deletedAt: null,
                ...(dto.responsibilityCenterId
                  ? { id: parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility center ID') }
                  : dto.responsibilityCenterCode
                    ? { code: dto.responsibilityCenterCode.trim() }
                    : { name: dto.responsibilityCenter!.trim() }),
              },
            })
          : null;
      if ((dto.responsibilityCenterId || dto.responsibilityCenterCode || dto.responsibilityCenter) && !responsibilityCenter) {
        throw new BadRequestException('Responsibility center does not belong to this company.');
      }
      const project =
        dto.projectId || dto.projectCode || dto.projectName
          ? await tx.projectMaintenance.findFirst({
              where: {
                companyId,
                deletedAt: null,
                ...(dto.projectId
                  ? { id: parsePositiveBigIntId(dto.projectId, 'Project ID') }
                  : dto.projectCode
                    ? { projectCode: dto.projectCode.trim() }
                    : { projectName: dto.projectName!.trim() }),
              },
            })
          : null;
      if ((dto.projectId || dto.projectCode || dto.projectName) && !project) {
        throw new BadRequestException('Project does not belong to this company.');
      }

      return tx.advancesToSupplier.create({
        data: {
          companyId,
          branchUnitId,
          partyId: references.party?.id ?? null,
          disbursementTypeId: references.disbursementType?.id ?? null,
          disbursementTypeSnapshot: references.disbursementType?.name ?? cleanOptional(dto.disbursementType) ?? cleanOptional(dto.disbursementType),
          disbursementAccountId: references.disbursementAccount?.id ?? null,
          transactionNo,
          temporaryTransactionNo,
          documentDate: new Date(dto.documentDate),
          partyCodeSnapshot: references.party?.partyCodeNo ?? partyCode,
          partyNameSnapshot: references.party?.partyName ?? dto.partyName?.trim() ?? '',
          accountCodeSnapshot: references.disbursementAccount?.accountCode ?? accountCode,
          accountTitleSnapshot: references.disbursementAccount?.accountTitle ?? cleanOptional(dto.accountTitle),
          responsibilityCenterId: responsibilityCenter?.id ?? null,
          responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(dto.responsibilityCenter),
          responsibilityCenterCodeSnapshot: responsibilityCenter?.code ?? cleanOptional(dto.responsibilityCenterCode),
          projectId: project?.id ?? null,
          projectNameSnapshot: project?.projectName ?? cleanOptional(dto.projectName),
          projectCodeSnapshot: project?.projectCode ?? cleanOptional(dto.projectCode),
          currencyCode: dto.currency?.trim() || 'PHP',
          exchangeRate: this.toDecimal(dto.exchangeRate, '1.0000'),
          poReference: normalizePurchaseOrderReference(dto.poReference),
          totalPoAmount: this.toDecimal(dto.totalPoAmount, '0.00'),
          advancePaymentType: dto.advancePaymentType ?? AdvancesToSuppliersPaymentType.PERCENTAGE,
          advancePaymentPercentage: this.toDecimal(dto.advancePaymentPercentage, '0.00'),
          amount: this.toDecimal(dto.advancePaymentAmount, '0.00'),
          remarks: cleanOptional(dto.remarks),
          status: targetStatus,
          createdByUserId: user.id,
          ...this.getPostedAuditData(targetStatus, user.id),
        },
        include: AdvanceToSupplierInclude,
      });

      await this.writeAuditEvent(
        user,
        companyId,
        created.id,
        created.transactionNo,
        'CREATE',
        `Advances to Supplier ${created.transactionNo} was created${targetStatus === AdvancesToSuppliers.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: created.status },
        tx,
      );

      return created;
    });

    const mapped = (await this.mapWithAuditUsers([created]))[0];
    return mapped;
  }

  async update(user: AuthUser, id: string, dto: UpdateAdvanceToSupplierDto) {
    const companyId = this.getActiveCompanyId(user);
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const existing = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    if (existing.status !== AdvancesToSuppliers.DRAFT) {
      throw new BadRequestException('Only Draft Advances to Suppliers records can be updated.');
    }

    const references = await this.resolveReferences(companyId, dto);
    const targetStatus = dto.status !== undefined ? await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status) : existing.status;
    assertTransactionStatusChange(existing, targetStatus);
    if (this.isSubmittedStatus(targetStatus)) {
      this.assertAdvanceToSupplierReady({
        partyCodeSnapshot: references.party?.partyCodeNo ?? dto.partyCode ?? existing.partyCodeSnapshot,
        partyNameSnapshot: references.party?.partyName ?? dto.partyName ?? existing.partyNameSnapshot,
        accountCodeSnapshot: references.disbursementAccount?.accountCode ?? dto.accountCode ?? existing.accountCodeSnapshot,
        totalPoAmount: dto.totalPoAmount ? this.toDecimal(dto.totalPoAmount, '0.00') : existing.totalPoAmount,
        amount: dto.advancePaymentAmount ? this.toDecimal(dto.advancePaymentAmount, '0.00') : existing.amount,
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const finalizedTransactionNo =
        targetStatus !== AdvancesToSuppliers.DRAFT && existing.temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(tx, {
              branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId)),
              companyId,
              moduleCode: AdvancesToSuppliersModuleCode,
              requestedTransactionNumber: null,
              isIssued: (value) => this.isTransactionNoIssued(companyId, value),
            })
          : undefined;
      await this.validatePurchaseOrderCopyReference(tx, {
        branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId)),
        companyId,
        currencyCode: dto.currency ?? existing.currencyCode,
        currentTargetId: recordId,
        partyCode: references.party?.partyCodeNo ?? dto.partyCode ?? existing.partyCodeSnapshot,
        partyId: references.party?.id ?? existing.partyId,
        poReference: dto.poReference ?? existing.poReference,
        requestedAmount: dto.advancePaymentAmount ? this.toDecimal(dto.advancePaymentAmount, '0.00') : existing.amount,
        totalPoAmount: dto.totalPoAmount ? this.toDecimal(dto.totalPoAmount, '0.00') : existing.totalPoAmount,
      });

      return tx.advancesToSupplier.update({
        where: { id: recordId },
        data: {
          ...(references.party ? { partyId: references.party.id } : {}),
          ...(references.disbursementType !== undefined ? { disbursementTypeId: references.disbursementType?.id ?? null } : {}),
          ...(dto.disbursementType !== undefined || dto.disbursementType !== undefined
            ? { disbursementTypeSnapshot: references.disbursementType?.name ?? cleanOptional(dto.disbursementType) ?? cleanOptional(dto.disbursementType) }
            : {}),
          ...(references.disbursementAccount ? { disbursementAccountId: references.disbursementAccount.id } : {}),
          ...(dto.documentDate ? { documentDate: new Date(dto.documentDate) } : {}),
          ...(dto.partyCode ? { partyCodeSnapshot: references.party?.partyCodeNo ?? dto.partyCode.trim() } : {}),
          ...(dto.partyName ? { partyNameSnapshot: references.party?.partyName ?? dto.partyName.trim() } : {}),
          ...(dto.accountCode || references.disbursementAccount
            ? { accountCodeSnapshot: references.disbursementAccount?.accountCode ?? dto.accountCode?.trim() }
            : {}),
          ...(dto.accountTitle !== undefined || references.disbursementAccount
            ? { accountTitleSnapshot: references.disbursementAccount?.accountTitle ?? cleanOptional(dto.accountTitle) }
            : {}),
          ...(dto.responsibilityCenter !== undefined ? { responsibilityCenterSnapshot: cleanOptional(dto.responsibilityCenter) } : {}),
          ...(dto.responsibilityCenterCode !== undefined ? { responsibilityCenterCodeSnapshot: cleanOptional(dto.responsibilityCenterCode) } : {}),
          ...(dto.projectName !== undefined ? { projectNameSnapshot: cleanOptional(dto.projectName) } : {}),
          ...(dto.projectCode !== undefined ? { projectCodeSnapshot: cleanOptional(dto.projectCode) } : {}),
          ...(dto.currency ? { currencyCode: dto.currency.trim() } : {}),
          ...(dto.exchangeRate ? { exchangeRate: this.toDecimal(dto.exchangeRate, '1.0000') } : {}),
          ...(dto.poReference ? { poReference: normalizePurchaseOrderReference(dto.poReference) } : {}),
          ...(dto.totalPoAmount ? { totalPoAmount: this.toDecimal(dto.totalPoAmount, '0.00') } : {}),
          ...(dto.advancePaymentType ? { advancePaymentType: dto.advancePaymentType } : {}),
          ...(dto.advancePaymentPercentage ? { advancePaymentPercentage: this.toDecimal(dto.advancePaymentPercentage, '0.00') } : {}),
          ...(dto.advancePaymentAmount ? { amount: this.toDecimal(dto.advancePaymentAmount, '0.00') } : {}),
          ...(dto.remarks !== undefined ? { remarks: cleanOptional(dto.remarks) } : {}),
          status: targetStatus,
          ...(finalizedTransactionNo ? { transactionNo: finalizedTransactionNo } : {}),
          temporaryTransactionNo: targetStatus === AdvancesToSuppliers.DRAFT ? existing.temporaryTransactionNo : null,
          updatedByUserId: user.id,
          ...this.getPostedAuditData(targetStatus, user.id),
        },
        include: AdvanceToSupplierInclude,
      });

      await this.writeAuditEvent(
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'UPDATE',
        `Advances to Supplier ${updated.transactionNo} was saved.`,
        { fromStatus: existing.status, status: updated.status },
        tx,
      );

      return updated;
    });

    const mapped = (await this.mapWithAuditUsers([updated]))[0];
    return mapped;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateAdvanceToSupplierStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status);
    ensureModuleAction(
      user,
      companyId,
      AdvancesToSuppliersModuleCode,
      targetStatus === AdvancesToSuppliers.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change this Advances to Suppliers status.',
    );
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const existing = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    if (existing.status === targetStatus) return this.findOne(user, id);
    assertTransactionStatusChange(existing, targetStatus);
    if (targetStatus !== existing.status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
    }

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertAdvanceToSupplierReady(existing);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (this.isSubmittedStatus(targetStatus)) {
        await this.validatePurchaseOrderCopyReference(tx, {
          branchUnitId: existing.branchUnitId,
          companyId,
          currencyCode: existing.currencyCode,
          currentTargetId: recordId,
          partyCode: existing.partyCodeSnapshot,
          partyId: existing.partyId,
          poReference: existing.poReference,
          requestedAmount: existing.amount,
          totalPoAmount: existing.totalPoAmount,
        });
      }

      const actionDate = new Date();
      const transactionNo =
        targetStatus !== AdvancesToSuppliers.DRAFT && existing.temporaryTransactionNo
          ? await resolveTransactionNumberForCompanyBranch(tx, {
              branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
              companyId,
              moduleCode: AdvancesToSuppliersModuleCode,
              requestedTransactionNumber: null,
              isIssued: (value) => this.isTransactionNoIssued(companyId, value),
            })
          : undefined;
      return tx.advancesToSupplier.update({
        where: { id: recordId },
        data: {
          status: targetStatus,
          ...(transactionNo ? { transactionNo, temporaryTransactionNo: null } : {}),
          updatedByUserId: user.id,
          ...(targetStatus === AdvancesToSuppliers.POSTED
            ? { approvedByUserId: user.id, approvedAt: actionDate, postedByUserId: user.id, postedAt: actionDate }
            : {}),
          ...(targetStatus === AdvancesToSuppliers.DISAPPROVED ? { disapprovedByUserId: user.id, disapprovedAt: actionDate } : {}),
          ...(targetStatus === AdvancesToSuppliers.CANCELLED ? { cancelledByUserId: user.id, cancelledAt: actionDate } : {}),
        },
        include: AdvanceToSupplierInclude,
      });

      await this.writeAuditEvent(
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'STATUS_CHANGE',
        `Advances to Supplier ${updated.transactionNo} status changed from ${existing.status} to ${updated.status}.`,
        { fromStatus: existing.status, status: updated.status },
        tx,
      );

      return updated;
    });

    const mapped = (await this.mapWithAuditUsers([updated]))[0];
    return mapped;
  }

  async submitApproval(user: AuthUser, id: string) {
    return this.updateStatus(user, id, { status: AdvancesToSuppliers.FOR_APPROVAL });
  }

  async remove(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    ensureModuleAction(
      user,
      companyId,
      AdvancesToSuppliersModuleCode,
      PermissionAction.CANCEL,
      'You do not have permission to delete this Advances to Suppliers draft.',
    );
    const recordId = parsePositiveBigIntId(id, 'Advances to Suppliers ID');
    const existing = await this.prisma.advancesToSupplier.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Advances to Suppliers record not found.');
    }
    assertDraftCanBeDeleted(existing);
    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, AdvancesToSuppliers.CANCELLED);

    await this.prisma.$transaction(async (tx) => {
      await tx.advancesToSupplier.update({
        where: { id: recordId },
        data: {
          deletedAt: new Date(),
          updatedByUserId: user.id,
        },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Advances to Supplier ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { success: true, message: 'Advances to Suppliers draft deleted successfully.' };
  }

  private async assertStatusChangeAllowedWhenUsed(companyId: number, recordId: bigint, transactionNo: string, targetStatus: AdvancesToSuppliers) {
    const references = [recordId.toString(), transactionNo, formatAdvanceToSupplierReference(transactionNo)];
    const [cashUsage, disbursementUsage] = await Promise.all([
      this.prisma.cashVoucherDetail.findFirst({
        where: {
          companyId,
          referenceId: { in: references },
          voucher: {
            deletedAt: null,
            referenceModule: AdvanceToSupplierCopySourceLabel,
            status: { in: [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED] },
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
            referenceModule: AdvanceToSupplierCopySourceLabel,
            status: { in: [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED] },
          },
        },
        select: { id: true, voucher: { select: { transactionNo: true } } },
      }),
    ]);

    if (cashUsage || disbursementUsage) {
      const usedBy = cashUsage?.voucher?.transactionNo || disbursementUsage?.voucher?.transactionNo;
      if (targetStatus === AdvancesToSuppliers.CANCELLED) {
        throw new BadRequestException(
          usedBy
            ? `Cannot cancel: this transaction is used by ${usedBy}.`
            : `Cannot cancel: this transaction is used by a Cash Voucher or Disbursement Voucher.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change Advances to Suppliers ${transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change Advances to Suppliers ${transactionNo} because it is already used in a Cash Voucher or Disbursement Voucher.`,
      );
    }
  }

  private buildListWhere(companyId: number, query: GetAdvanceToSupplierListQueryDto): Prisma.AdvancesToSupplierWhereInput {
    const where: Prisma.AdvancesToSupplierWhereInput = { companyId, deletedAt: null };

    if (query.search?.trim()) {
      const search = query.search.trim();
      where.OR = [
        { transactionNo: { contains: search, mode: 'insensitive' } },
        { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
        { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { disbursementTypeSnapshot: { contains: search, mode: 'insensitive' } },
        { accountCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { accountTitleSnapshot: { contains: search, mode: 'insensitive' } },
        { poReference: { contains: search, mode: 'insensitive' } },
        { remarks: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.status?.trim()) {
      const statusUpper = query.status.trim().toUpperCase();
      if (Object.values(AdvancesToSuppliers).includes(statusUpper as AdvancesToSuppliers)) {
        where.status = statusUpper as AdvancesToSuppliers;
      }
    }

    if (query.partyCode?.trim()) {
      where.partyCodeSnapshot = { equals: query.partyCode.trim(), mode: 'insensitive' };
    }

    if (query.startDate || query.endDate) {
      where.documentDate = {};
      if (query.startDate) where.documentDate.gte = new Date(query.startDate);
      if (query.endDate) where.documentDate.lte = new Date(query.endDate);
    }

    return where;
  }

  private buildOrderBy(query: GetAdvanceToSupplierListQueryDto): Prisma.AdvancesToSupplierOrderByWithRelationInput {
    const allowedSortFields = new Set([
      'transactionNo',
      'documentDate',
      'partyCodeSnapshot',
      'partyNameSnapshot',
      'amount',
      'createdAt',
      'updatedAt',
      'status',
    ]);
    const sortBy = query.sortBy && allowedSortFields.has(query.sortBy) ? query.sortBy : 'createdAt';
    return { [sortBy]: query.sortOrder ?? 'desc' };
  }

  private async resolveReferences(companyId: number, dto: Partial<CreateAdvanceToSupplierDto>) {
    const party = dto.partyId
      ? await this.prisma.party.findFirst({ where: { id: parsePositiveBigIntId(dto.partyId), companyId, deletedAt: null } })
      : dto.partyCode
        ? await this.prisma.party.findFirst({ where: { companyId, partyCodeNo: dto.partyCode.trim(), deletedAt: null } })
        : null;

    const selectedDisbursementTypeId = dto.disbursementTypeId ? parsePositiveBigIntId(dto.disbursementTypeId, 'Disbursement Type ID') : null;
    const disbursementTypeName = cleanOptional(dto.disbursementType) || cleanOptional(dto.disbursementType);
    const disbursementType = selectedDisbursementTypeId
      ? await this.prisma.defaultAccount.findFirst({
          where: { id: selectedDisbursementTypeId, companyId, type: 'EXPENSE', deletedAt: null },
          include: { expenseCoa: true },
        })
      : disbursementTypeName
        ? await this.prisma.defaultAccount.findFirst({
            where: { name: disbursementTypeName, companyId, type: 'EXPENSE', deletedAt: null },
            include: { expenseCoa: true },
          })
        : null;

    const accountCode = dto.accountCode?.trim() || disbursementType?.expenseCoa?.accountCode || '';
    const disbursementAccount = disbursementType?.expenseCoa
      ? disbursementType.expenseCoa
      : dto.disbursementAccountId || dto.creditAccountId
        ? await this.prisma.chartAccount.findFirst({
            where: { id: parsePositiveBigIntId((dto.disbursementAccountId || dto.creditAccountId)!, 'Disbursement Account ID'), companyId, deletedAt: null },
          })
        : accountCode
          ? await this.prisma.chartAccount.findFirst({
              where: { companyId, accountCode, deletedAt: null },
            })
          : null;

    return { party, disbursementType, disbursementAccount };
  }

  private async isTransactionNoIssued(companyId: number, transactionNo: string) {
    const count = await this.prisma.advancesToSupplier.count({
      where: { companyId, transactionNo, deletedAt: null },
    });
    return count > 0;
  }

  private toDecimal(value: string | undefined, fallback: string) {
    return new Prisma.Decimal((value ?? fallback).replaceAll(',', '').trim() || fallback);
  }

  private isSubmittedStatus(status: AdvancesToSuppliers) {
    return status === AdvancesToSuppliers.FOR_APPROVAL || status === AdvancesToSuppliers.POSTED;
  }

  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: AdvancesToSuppliers) {
    if (requestedStatus !== AdvancesToSuppliers.FOR_APPROVAL) {
      return requestedStatus;
    }

    const workflow = await this.prisma.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope: AdvancesToSuppliersModuleCode,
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

    return workflow ? AdvancesToSuppliers.FOR_APPROVAL : AdvancesToSuppliers.POSTED;
  }

  private getPostedAuditData(status: AdvancesToSuppliers, userId: number) {
    if (status !== AdvancesToSuppliers.POSTED) {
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

  private assertAdvanceToSupplierReady(record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    totalPoAmount: Prisma.Decimal;
    amount: Prisma.Decimal;
  }) {
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a supplier before submitting this Advances to Suppliers record.');
    }
    if (!record.accountCodeSnapshot?.trim()) {
      throw new BadRequestException('Select a default account before submitting this Advances to Suppliers record.');
    }
    if (Number(record.totalPoAmount) <= 0) {
      throw new BadRequestException('Enter a total PO amount greater than zero before submitting this Advances to Suppliers record.');
    }
    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter an advance payment amount greater than zero before submitting this Advances to Suppliers record.');
    }
  }

  private getActiveCompanyId(user: AuthUser): number {
    if (!user.companyId) {
      throw new BadRequestException('Select an active company first.');
    }
    return user.companyId;
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number | string | null): Promise<number> {
    const parsedBranchUnitId = requestedBranchUnitId ? Number(requestedBranchUnitId) : undefined;

    if (parsedBranchUnitId !== undefined && !Number.isInteger(parsedBranchUnitId)) {
      throw new BadRequestException('Select an active branch.');
    }

    const branch = await this.prisma.companyUnit.findFirst({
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

  private async validatePurchaseOrderCopyReference(
    tx: Prisma.TransactionClient,
    input: {
      branchUnitId: number | null;
      companyId: number;
      currencyCode: string;
      currentTargetId?: bigint;
      partyCode: string;
      partyId?: bigint | null;
      poReference?: string | null;
      requestedAmount: Prisma.Decimal;
      totalPoAmount: Prisma.Decimal;
    },
  ) {
    const poReference = cleanOptional(input.poReference);
    if (!poReference) {
      return;
    }

    const transactionNo = parsePurchaseOrderReference(poReference);
    const source = await tx.purchaseOrder.findFirst({
      where: {
        companyId: input.companyId,
        deletedAt: null,
        transNo: { equals: transactionNo, mode: 'insensitive' },
        ...(input.branchUnitId ? { branchUnitId: input.branchUnitId } : {}),
      },
      include: {
        entries: true,
      },
    });

    if (!source) {
      throw new BadRequestException('Select a valid Purchase Order for this Advances to Suppliers record.');
    }

    await this.lockPurchaseOrderAllocation(tx, source.id);

    if (source.status !== PurchaseOrderStatus.POSTED) {
      throw new BadRequestException(`PO ${source.transNo} is not available for Advances to Suppliers copying.`);
    }

    if (input.branchUnitId && source.branchUnitId !== input.branchUnitId) {
      throw new BadRequestException(`PO ${source.transNo} belongs to a different branch.`);
    }

    if (input.partyId && source.partyId !== input.partyId) {
      throw new BadRequestException(`PO ${source.transNo} belongs to a different supplier.`);
    }

    if (!input.partyId && input.partyCode && source.partyCodeSnapshot.trim().toLowerCase() !== input.partyCode.trim().toLowerCase()) {
      throw new BadRequestException(`PO ${source.transNo} belongs to a different supplier.`);
    }

    if (source.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
      throw new BadRequestException(`PO ${source.transNo} uses ${source.currencyCode}, not ${input.currencyCode}.`);
    }

    const sourceAmount = roundMoney(source.entries.reduce((sum, entry) => sum + Number(entry.netAmount), 0));
    if (!input.totalPoAmount.equals(0) && Math.abs(Number(input.totalPoAmount) - sourceAmount) > 0.01) {
      throw new BadRequestException(`PO ${source.transNo} total amount has changed. Copy the Purchase Order again.`);
    }

    const consumedAmount = await this.getPurchaseOrderConsumedAmount(tx, input.companyId, source.transNo, input.currentTargetId);
    const availableAmount = roundMoney(sourceAmount - consumedAmount);
    if (Number(input.requestedAmount) > availableAmount) {
      throw new BadRequestException(`PO ${source.transNo} only has ${availableAmount.toFixed(2)} available for supplier advances.`);
    }
  }

  private async getPurchaseOrderConsumedAmount(tx: Prisma.TransactionClient, companyId: number, transactionNo: string, currentTargetId?: bigint) {
    const refs = [transactionNo, formatPurchaseOrderReference(transactionNo)];
    const rows = await tx.advancesToSupplier.aggregate({
      where: {
        companyId,
        deletedAt: null,
        poReference: { in: refs },
        status: { in: ActiveAdvanceToSupplierStatuses },
        ...(currentTargetId ? { id: { not: currentTargetId } } : {}),
      },
      _sum: { amount: true },
    });

    return roundMoney(Number(rows._sum.amount ?? 0));
  }

  private async lockPurchaseOrderAllocation(tx: Prisma.TransactionClient, purchaseOrderId: bigint) {
    const lockKey = (PurchaseOrderAllocationLockNamespace << 32n) + purchaseOrderId;
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
  }

  private async mapWithAuditUsers(records: AdvanceToSupplierWithPayload[]) {
    const userIds = new Set<number>();
    for (const record of records) {
      if (record.createdByUserId) userIds.add(record.createdByUserId);
      if (record.updatedByUserId) userIds.add(record.updatedByUserId);
    }

    const userNames = await resolveAuditUserNames(this.prisma, [...userIds]);
    return records.map((record) => mapAdvanceToSupplier(record, userNames));
  }

  private async writeAuditEvent(
    inputOrUser: ServiceAuditInput | AuthUser,
    companyId?: number,
    recordId?: bigint | string | number,
    transNo?: string,
    action?: string,
    description?: string,
    details?: AuditLogDetails,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if ('user' in inputOrUser) {
      return writeModuleAuditEvent(this.prisma, { module: 'Advances to Supplier', entityType: 'AdvancesToSupplier' }, inputOrUser);
    }
    return writeModuleAuditEvent(this.prisma, { module: 'Advances to Supplier', entityType: 'AdvancesToSupplier' }, {
      user: inputOrUser,
      companyId: companyId!,
      recordId: recordId!,
      transNo: transNo!,
      action: action!,
      description: description!,
      details,
      client,
    });
  }
}

function normalizePurchaseOrderReference(reference?: string | null) {
  const normalized = cleanOptional(reference);
  if (!normalized) {
    return '';
  }

  return formatPurchaseOrderReference(parsePurchaseOrderReference(normalized));
}

function parsePurchaseOrderReference(reference: string) {
  const separatorIndex = reference.indexOf(':');
  if (separatorIndex < 0) {
    return reference.trim();
  }

  const prefix = reference.slice(0, separatorIndex).trim().toUpperCase();
  const transactionNo = reference.slice(separatorIndex + 1).trim();
  if (prefix !== 'PO' || !transactionNo) {
    throw new BadRequestException('Purchase Order reference must use PO:<transactionNo>.');
  }

  return transactionNo;
}
