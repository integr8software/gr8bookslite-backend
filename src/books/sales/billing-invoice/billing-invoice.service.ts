import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ChartAccount,
  ChartAccountStatus,
  Party,
  PartyAddress,
  PartyStatus,
  PartyType,
  Prisma,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
  BillingInvoiceStatus,
  TermStatus,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { withoutAttachmentFileData } from '../../../common/utils/attachment.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  findTransactionNumberForCompanyBranch,
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
  resolveTransactionNumberSequenceForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateBillingInvoiceDto } from './dto/create-billing-invoice.dto';
import { GetBillingInvoiceListQueryDto } from './dto/get-billing-invoice-list-query.dto';
import { BillingInvoiceDetailDto } from './dto/billing-invoice-detail.dto';
import { BillingInvoiceJournalEntryDto } from './dto/billing-invoice-journal-entry.dto';
import { UpdateBillingInvoiceStatusDto } from './dto/update-billing-invoice-status.dto';
import { UpdateBillingInvoiceDto } from './dto/update-billing-invoice.dto';
import { mapBillingInvoice } from './mappers/billing-invoice.mapper';
import { BillingInvoiceInclude } from './prisma/billing-invoice.include';
import { BillingInvoiceAccountingService } from './services/billing-invoice-accounting.service';
import type { BillingInvoiceWithDetails } from './types/billing-invoice-with-details.type';

const BillingInvoiceModuleCode = 'BI';
const BillingInvoiceReferenceType = 'BI';
const JournalEntryNumberAdvisoryLockNamespace = 9081;
const CustomerPartyTypes = new Set<PartyType>([PartyType.CUSTOMER, PartyType.MEMBER]);

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;
type PartyWithAddresses = Party & { addresses: PartyAddress[] };

type ResolvedDetailLine = {
  input: BillingInvoiceDetailDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount | null;
  input: BillingInvoiceJournalEntryDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class BillingInvoiceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly accountingService: BillingInvoiceAccountingService,
  ) {}

  async findAll(user: AuthUser, query: GetBillingInvoiceListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, branchUnitId, query);

    const [invoiceRows, total, statistics] = await Promise.all([
      this.prisma.billingInvoice.findMany({
        where,
        include: BillingInvoiceInclude,
        orderBy: this.buildOrderBy(query),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.billingInvoice.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);
    const invoices = await this.attachJournalEntries(
      invoiceRows.map((invoice) => ({ ...invoice, attachments: withoutAttachmentFileData(invoice.attachments) })),
    );

    return {
      invoices: await this.mapInvoicesWithAuditUsers(invoices),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: this.getPermissions(user, companyId),
      statistics,
    };
  }

  async findOne(user: AuthUser, id: string, requestedBranchUnitId?: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = requestedBranchUnitId ? await this.resolveBranchUnitId(companyId, requestedBranchUnitId) : undefined;
    const invoice = await this.findInvoiceOrThrow(companyId, parsePositiveBigIntId(id), branchUnitId);

    return {
      invoice: (await this.mapInvoicesWithAuditUsers([invoice]))[0],
      permissions: this.getPermissions(user, companyId),
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const record = await this.findInvoiceOrThrow(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: BillingInvoiceModuleCode, referenceNo: record.transactionNo },
      include: { approvers: { orderBy: { sequence: 'asc' } } },
    });
    const approverUserIds = approval?.approvers.map((item) => item.userId).filter((uid): uid is number => typeof uid === 'number') ?? [];
    const userMap = await this.core.auditUserNames(approverUserIds);
    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt: approval?.createdAt.toISOString() ?? null,
        status: record.status,
        postedAt: record.postedAt?.toISOString() ?? null,
        disapprovedAt: record.disapprovedAt?.toISOString() ?? null,
        approvers:
          approval?.approvers.map((item) => ({
            name: (item.userId ? userMap.get(item.userId) : null) ?? 'Unknown user',
            sequence: item.sequence,
            status: item.status,
            approvedAt: item.approvedAt?.toISOString() ?? null,
            remarks: item.remarks,
          })) ?? [],
      },
    };
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const record = await this.findInvoiceOrThrow(companyId, parsePositiveBigIntId(id));
    const events = await this.core.findManyAuditLogs({
      where: { companyId, entityType: 'BillingInvoice', entityId: record.id.toString() },
      orderBy: { createdAt: 'desc' },
    });
    const actorUserIds = events.map((e) => e.actorUserId).filter((uid): uid is number => typeof uid === 'number');
    const userMap = await this.core.auditUserNames(actorUserIds);
    return {
      events: events.map((event) => ({
        action: event.action,
        description:
          event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) && 'description' in event.metadata
            ? ((event.metadata as Record<string, unknown>).description as string)
            : event.action,
        actorName: (event.actorUserId ? userMap.get(event.actorUserId) : null) ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  async suggestTransactionNumber(user: AuthUser, requestedBranchUnitId?: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, requestedBranchUnitId);
    const suggestion = await suggestTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId,
        companyId,
        moduleCode: BillingInvoiceModuleCode,
        isIssued: (transactionNo, context) => this.isTransactionNoIssued(this.prisma, companyId, branchUnitId, transactionNo, context.scope),
      },
      this.core.numberingReferences(),
    );

    // Auto numbering shows the temporary number a new draft will get; the official number is issued on posting.
    const transactionNo =
      suggestion.inputMode === TransactionNumberInputMode.MANUAL
        ? suggestion.transactionNumber
        : await suggestTemporaryTransactionNumberForCompanyBranch(
            this.prisma,
            { branchUnitId, companyId, moduleCode: BillingInvoiceModuleCode },
            this.core.numberingReferences(),
          );

    return {
      branchUnitId,
      inputMode: suggestion.inputMode,
      transactionNo,
    };
  }

  async create(user: AuthUser, dto: CreateBillingInvoiceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = this.normalizeInvoiceInput(dto);

    this.accountingService.validateSubmittedPayload({
      currencyCode: normalized.currencyCode,
      details: dto.details,
      exchangeRate: normalized.exchangeRate,
      grossAmount: normalized.grossAmount,
      journalEntries: dto.journalEntries,
    });

    try {
      const invoice = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveInvoiceReferences(tx, companyId, dto);
        const transactionNo = await this.resolveInitialTransactionNumber(tx, {
          branchUnitId,
          companyId,
          requestedTransactionNo: dto.transactionNo,
        });

        const created = await tx.billingInvoice.create({
          data: {
            addressSnapshot: (references.party ? this.getPartyAddress(references.party) : null) ?? cleanOptional(dto.address),
            billToNameSnapshot: cleanOptional(dto.billToName),
            branchUnitId,
            businessStyle: cleanOptional(dto.businessStyle),
            companyId,
            contactNoSnapshot: cleanOptional(dto.contactNo),
            contactPersonSnapshot: cleanOptional(dto.contactPerson),
            createdByUserId: user.id,
            currencyCode: normalized.currencyCode,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: normalized.dueDate,
            ewtAmount: normalized.ewtAmount,
            exchangeRate: normalized.exchangeRate,
            grossAmount: normalized.grossAmount,
            invoiceNo: cleanOptional(dto.invoiceNo),
            netAmount: normalized.netAmount,
            partyCodeSnapshot: references.party?.partyCodeNo ?? cleanOptional(dto.customerCode) ?? 'MANUAL',
            partyId: references.party?.id ?? null,
            partyNameSnapshot:
              (references.party ? this.getPartyName(references.party, dto.customerName) : null) ??
              cleanOptional(dto.customerName) ??
              cleanOptional(dto.billToName) ??
              cleanOptional(dto.customerCode) ??
              'Manual customer',
            projectCode: cleanOptional(dto.projectCode),
            projectName: cleanOptional(dto.projectName),
            projectRef: cleanOptional(dto.projectRef),
            receivableAccountId: references.receivableAccount?.id ?? null,
            referenceNo: cleanOptional(dto.referenceNo),
            remarks: cleanOptional(dto.remarks),
            attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
            salesAssociate: cleanOptional(dto.salesAssociate),
            status: BillingInvoiceStatus.DRAFT,
            teamAssigned: cleanOptional(dto.teamAssigned),
            termId: references.term?.id ?? null,
            transactionNo,
            vatAmount: normalized.vatAmount,
            wvatAmount: normalized.wvatAmount,
          },
          include: BillingInvoiceInclude,
        });

        await this.replaceDetails(tx, created.id, companyId, branchUnitId, references.details);
        await this.replaceJournalEntries(tx, created.id, companyId, branchUnitId, normalized.currencyCode, normalized.exchangeRate, references.journalEntries);
        await this.applySubmission(tx, created.id, companyId, user.id, dto.submitForApproval);

        const saved = await tx.billingInvoice.findUniqueOrThrow({ where: { id: created.id }, include: BillingInvoiceInclude });
        return (await this.attachJournalEntries([saved], tx))[0];
      });

      await this.writeDocumentAudit(
        user,
        companyId,
        invoice.id,
        invoice.transactionNo,
        'CREATE',
        `Billing Invoice ${invoice.transactionNo} was created.`,
        invoice.status,
      );
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([invoice]))[0],
        message: 'Billing invoice created successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateBillingInvoiceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const billingInvoiceId = parsePositiveBigIntId(id);
    const current = await this.findInvoiceOrThrow(companyId, billingInvoiceId);

    if (current.status !== BillingInvoiceStatus.DRAFT) {
      throw new BadRequestException('Only draft billing invoices can be edited.');
    }

    if (dto.branchUnitId !== undefined && dto.branchUnitId !== current.branchUnitId) {
      throw new BadRequestException('Billing invoice branch cannot be changed after creation.');
    }

    const fullDto = this.requireCompleteUpdateDto(dto);
    const normalized = this.normalizeInvoiceInput(fullDto);

    this.accountingService.validateSubmittedPayload({
      currencyCode: normalized.currencyCode,
      details: fullDto.details,
      exchangeRate: normalized.exchangeRate,
      grossAmount: normalized.grossAmount,
      journalEntries: fullDto.journalEntries,
    });

    try {
      const invoice = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveInvoiceReferences(tx, companyId, fullDto);
        const transactionNo = await this.resolveTransactionNumberForUpdate(tx, {
          branchUnitId: current.branchUnitId,
          companyId,
          currentTransactionNo: current.transactionNo,
          excludedInvoiceId: billingInvoiceId,
          requestedTransactionNo: fullDto.transactionNo,
        });

        await tx.billingInvoice.update({
          where: { id: billingInvoiceId },
          data: {
            addressSnapshot: (references.party ? this.getPartyAddress(references.party) : null) ?? cleanOptional(fullDto.address),
            billToNameSnapshot: cleanOptional(fullDto.billToName),
            businessStyle: cleanOptional(fullDto.businessStyle),
            contactNoSnapshot: cleanOptional(fullDto.contactNo),
            contactPersonSnapshot: cleanOptional(fullDto.contactPerson),
            currencyCode: normalized.currencyCode,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: normalized.dueDate,
            ewtAmount: normalized.ewtAmount,
            exchangeRate: normalized.exchangeRate,
            grossAmount: normalized.grossAmount,
            invoiceNo: cleanOptional(fullDto.invoiceNo),
            netAmount: normalized.netAmount,
            partyCodeSnapshot: references.party?.partyCodeNo ?? cleanOptional(fullDto.customerCode) ?? 'MANUAL',
            partyId: references.party?.id ?? null,
            partyNameSnapshot:
              (references.party ? this.getPartyName(references.party, fullDto.customerName) : null) ??
              cleanOptional(fullDto.customerName) ??
              cleanOptional(fullDto.billToName) ??
              cleanOptional(fullDto.customerCode) ??
              'Manual customer',
            projectCode: cleanOptional(fullDto.projectCode),
            projectName: cleanOptional(fullDto.projectName),
            projectRef: cleanOptional(fullDto.projectRef),
            receivableAccountId: references.receivableAccount?.id ?? null,
            referenceNo: cleanOptional(fullDto.referenceNo),
            remarks: cleanOptional(fullDto.remarks),
            attachments: (fullDto.attachments ?? current.attachments) as Prisma.InputJsonValue,
            salesAssociate: cleanOptional(fullDto.salesAssociate),
            teamAssigned: cleanOptional(fullDto.teamAssigned),
            termId: references.term?.id ?? null,
            transactionNo,
            updatedByUserId: user.id,
            vatAmount: normalized.vatAmount,
            wvatAmount: normalized.wvatAmount,
          },
        });

        await this.replaceDetails(tx, billingInvoiceId, companyId, current.branchUnitId, references.details);
        await this.replaceJournalEntries(
          tx,
          billingInvoiceId,
          companyId,
          current.branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          references.journalEntries,
        );

        await this.applySubmission(tx, billingInvoiceId, companyId, user.id, dto.submitForApproval);
        const saved = await tx.billingInvoice.findUniqueOrThrow({ where: { id: billingInvoiceId }, include: BillingInvoiceInclude });
        return (await this.attachJournalEntries([saved], tx))[0];
      });

      await this.writeDocumentAudit(
        user,
        companyId,
        invoice.id,
        invoice.transactionNo,
        'UPDATE',
        `Billing Invoice ${invoice.transactionNo} was updated.`,
        invoice.status,
      );
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([invoice]))[0],
        message: 'Billing invoice updated successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateBillingInvoiceStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const targetStatus = this.normalizeStatus(dto.status);
    const requiredAction = targetStatus === BillingInvoiceStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const billingInvoiceId = parsePositiveBigIntId(id);
    const current = await this.findInvoiceOrThrow(companyId, billingInvoiceId);

    if (current.status === targetStatus) {
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([current]))[0],
        message: 'Billing invoice status is already up to date.',
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.ensureStatusTransitionAllowed(current.status, targetStatus);

    if (targetStatus === BillingInvoiceStatus.POSTED) {
      this.accountingService.validatePersistedPayload({
        details: current.details,
        journalEntries: current.journalEntries,
      });
    }

    const invoice = await this.prisma.$transaction(async (tx) => {
      // Posting replaces a temporary BITMP number with the official number from the BI setup.
      const transactionNo =
        targetStatus === BillingInvoiceStatus.POSTED && isTemporaryTransactionNo(current.transactionNo)
          ? await this.resolveTransactionNumberForCreate(tx, { branchUnitId: current.branchUnitId, companyId, requestedTransactionNo: null })
          : current.transactionNo;
      const updated = await tx.billingInvoice.update({
        where: { id: billingInvoiceId },
        data: {
          ...this.getStatusAuditData(targetStatus, user.id),
          status: targetStatus,
          transactionNo,
          updatedByUserId: user.id,
        },
        include: BillingInvoiceInclude,
      });
      // Keep the invoice journal in step with the invoice, as Approval Management does.
      await tx.journalEntryHeader.updateMany({
        where: { companyId, referenceId: billingInvoiceId, referenceType: BillingInvoiceReferenceType },
        data: {
          status: getBillingInvoiceJournalStatus(targetStatus),
          ...(transactionNo !== current.transactionNo ? { referenceNo: transactionNo } : {}),
        },
      });
      return updated;
    });
    const saved = (await this.attachJournalEntries([invoice]))[0];
    await this.writeDocumentAudit(
      user,
      companyId,
      saved.id,
      saved.transactionNo,
      'STATUS_CHANGE',
      `Billing Invoice ${saved.transactionNo} status changed from ${current.status} to ${saved.status}.`,
      saved.status,
    );

    return {
      invoice: (await this.mapInvoicesWithAuditUsers([saved]))[0],
      message: 'Billing invoice status updated successfully.',
      permissions: this.getPermissions(user, companyId),
    };
  }

  private buildListWhere(companyId: number, branchUnitId: number, query: GetBillingInvoiceListQueryDto): Prisma.BillingInvoiceWhereInput {
    const search = query.search?.trim();

    if (query.amountFrom !== undefined && query.amountTo !== undefined && query.amountFrom > query.amountTo) {
      throw new BadRequestException('Amount from cannot be greater than amount to.');
    }

    return {
      branchUnitId,
      companyId,
      deletedAt: null,
      ...(query.status ? { status: this.normalizeStatus(query.status) } : {}),
      ...(query.documentDateFrom || query.documentDateTo
        ? {
            documentDate: {
              ...(query.documentDateFrom ? { gte: this.parseDate(query.documentDateFrom, 'documentDateFrom') } : {}),
              ...(query.documentDateTo ? { lte: this.parseDate(query.documentDateTo, 'documentDateTo') } : {}),
            },
          }
        : {}),
      ...(query.amountFrom !== undefined || query.amountTo !== undefined
        ? {
            grossAmount: {
              ...(query.amountFrom !== undefined ? { gte: query.amountFrom } : {}),
              ...(query.amountTo !== undefined ? { lte: query.amountTo } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { transactionNo: { contains: search, mode: 'insensitive' } },
              { invoiceNo: { contains: search, mode: 'insensitive' } },
              { referenceNo: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(query: GetBillingInvoiceListQueryDto): Prisma.BillingInvoiceOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? 'desc';
    const field = sortBy === 'customerName' ? 'partyNameSnapshot' : sortBy;

    return [{ [field]: sortDirection }, { id: 'desc' }];
  }

  private getStatistics(companyId: number, branchUnitId: number) {
    return this.prisma.billingInvoice
      .groupBy({
        by: ['status'],
        where: { branchUnitId, companyId, deletedAt: null },
        _count: { _all: true },
      })
      .then((groups) => {
        const statistics = {
          cancelledInvoices: 0,
          disapprovedInvoices: 0,
          draftInvoices: 0,
          forApprovalInvoices: 0,
          postedInvoices: 0,
          totalInvoices: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalInvoices += count;
          if (group.status === BillingInvoiceStatus.CANCELLED) statistics.cancelledInvoices += count;
          if (group.status === BillingInvoiceStatus.DISAPPROVED) statistics.disapprovedInvoices += count;
          if (group.status === BillingInvoiceStatus.DRAFT) statistics.draftInvoices += count;
          if (group.status === BillingInvoiceStatus.FOR_APPROVAL) statistics.forApprovalInvoices += count;
          if (group.status === BillingInvoiceStatus.POSTED) statistics.postedInvoices += count;
        }

        return statistics;
      });
  }

  private async mapInvoicesWithAuditUsers(invoices: BillingInvoiceWithDetails[]) {
    const userIds = invoices.flatMap((invoice) => [invoice.createdByUserId, invoice.updatedByUserId]).filter((id): id is number => typeof id === 'number');
    const userNames = await this.core.auditUserNames(userIds);

    return invoices.map((invoice) => mapBillingInvoice(invoice, userNames));
  }

  private async findInvoiceOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const invoice = await this.prisma.billingInvoice.findFirst({
      where: {
        ...(branchUnitId ? { branchUnitId } : {}),
        companyId,
        deletedAt: null,
        id,
      },
      include: BillingInvoiceInclude,
    });

    if (!invoice) {
      throw new NotFoundException('Billing invoice not found.');
    }

    return (await this.attachJournalEntries([invoice]))[0];
  }

  /** Save and submit: the invoice and its journal go to For Approval so Approval Management lists them. */
  private async applySubmission(tx: Prisma.TransactionClient, billingInvoiceId: bigint, companyId: number, userId: number, submitForApproval?: boolean) {
    if (!submitForApproval) return;
    await tx.billingInvoice.update({
      where: { id: billingInvoiceId },
      data: { status: BillingInvoiceStatus.FOR_APPROVAL, updatedByUserId: userId },
    });
    await tx.journalEntryHeader.updateMany({
      where: { companyId, referenceId: billingInvoiceId, referenceType: BillingInvoiceReferenceType },
      data: { status: getBillingInvoiceJournalStatus(BillingInvoiceStatus.FOR_APPROVAL) },
    });
  }

  private async attachJournalEntries(
    invoices: Prisma.BillingInvoiceGetPayload<{ include: typeof BillingInvoiceInclude }>[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<BillingInvoiceWithDetails[]> {
    if (invoices.length === 0) {
      return [];
    }

    const journalHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: { in: invoices.map((invoice) => invoice.id) },
        referenceType: BillingInvoiceReferenceType,
      },
      include: {
        details: {
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    const entriesByReferenceId = new Map<string, BillingInvoiceWithDetails['journalEntries']>();

    for (const header of journalHeaders) {
      entriesByReferenceId.set(
        header.referenceId.toString(),
        header.details.map((detail) => ({
          ...detail,
          currencyCode: header.currencyCode,
          exchangeRate: header.exchangeRate,
          particulars: detail.particulars ?? header.remarks,
          referenceId: header.referenceId,
          referenceNo: header.referenceNo,
          referenceType: header.referenceType,
        })),
      );
    }

    return invoices.map((invoice) => ({
      ...invoice,
      journalEntries: entriesByReferenceId.get(invoice.id.toString()) ?? [],
    }));
  }

  private async resolveInvoiceReferences(tx: PrismaWriteClient, companyId: number, dto: CreateBillingInvoiceDto) {
    const [party, receivableAccount, term, details, journalEntries] = await Promise.all([
      this.resolveParty(tx, companyId, { partyCode: dto.customerCode, partyId: dto.partyId }),
      this.resolvePostingAccount(tx, companyId, {
        accountCode: dto.receivableAccountCode,
        accountId: dto.receivableAccountId,
        label: 'Receivable account',
      }),
      this.resolveTerm(tx, companyId, dto.termId),
      Promise.all(dto.details.map((input) => this.resolveDetailLine(tx, companyId, input))),
      Promise.all(dto.journalEntries.map((input) => this.resolveJournalEntry(tx, companyId, input))),
    ]);

    return { details, journalEntries, party, receivableAccount, term };
  }

  private async resolveDetailLine(tx: PrismaWriteClient, companyId: number, input: BillingInvoiceDetailDto): Promise<ResolvedDetailLine> {
    return {
      input,
      responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
        label: `Item line ${input.lineNumber} responsibility center`,
        responsibilityCenter: input.responsibilityCenter,
        responsibilityCenterId: input.responsibilityCenterId,
      }),
    };
  }

  private async resolveJournalEntry(tx: PrismaWriteClient, companyId: number, input: BillingInvoiceJournalEntryDto): Promise<ResolvedJournalEntry> {
    return {
      account: await this.resolvePostingAccount(tx, companyId, {
        accountCode: input.accountCode,
        accountId: input.accountId,
        label: `Journal line ${input.lineNumber} account`,
      }),
      input,
      responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
        label: `Journal line ${input.lineNumber} responsibility center`,
        responsibilityCenter: input.responsibilityCenter,
        responsibilityCenterId: input.responsibilityCenterId,
      }),
    };
  }

  private async replaceDetails(tx: Prisma.TransactionClient, billingInvoiceId: bigint, companyId: number, branchUnitId: number, details: ResolvedDetailLine[]) {
    await tx.billingInvoiceDetails.deleteMany({ where: { billingInvoiceId } });
    await tx.billingInvoiceDetails.createMany({
      data: details.map(({ input, responsibilityCenter }) => ({
        amount: roundToDecimal(input.amount, 2),
        branchUnitId,
        companyId,
        description: input.description.trim(),
        discountAmount: roundToDecimal(input.discountAmount, 2),
        discountPercent: roundToDecimal(input.discountPercent, 4),
        ewtAmount: roundToDecimal(input.ewtAmount, 2),
        ewtType: cleanOptional(input.ewtType),
        grossAmount: roundToDecimal(input.grossAmount, 2),
        lineNumber: input.lineNumber,
        netAmount: roundToDecimal(input.netAmount, 2),
        particulars: cleanOptional(input.particulars),
        quantity: roundToDecimal(input.quantity, 4),
        responsibilityCenterId: responsibilityCenter?.id ?? null,
        responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(input.responsibilityCenter),
        billingInvoiceId,
        vatAmount: roundToDecimal(input.vatAmount, 2),
        vatInclusive: input.vatInclusive,
        vatType: cleanOptional(input.vatType),
        vatable: input.vatable,
        withEwt: input.withEwt,
        withWvat: input.withWvat,
        wvatAmount: roundToDecimal(input.wvatAmount, 2),
        wvatType: cleanOptional(input.wvatType),
      })),
    });
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    billingInvoiceId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    journalEntries: ResolvedJournalEntry[],
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        referenceId: billingInvoiceId,
        referenceType: BillingInvoiceReferenceType,
      },
    });

    const totals = journalEntries.reduce(
      (current, { input }) => ({
        credit: roundToDecimal(current.credit + Number(input.credit), 2),
        debit: roundToDecimal(current.debit + Number(input.debit), 2),
      }),
      { credit: 0, debit: 0 },
    );
    const jeno = await this.resolveNextJournalEntryNo(tx, companyId);

    await tx.journalEntryHeader.create({
      data: {
        branchUnitId,
        companyId,
        currencyCode,
        exchangeRate,
        jeno,
        remarks: cleanOptional(journalEntries[0]?.input.particulars),
        referenceId: billingInvoiceId,
        referenceNo: cleanOptional(journalEntries[0]?.input.refNo),
        referenceType: BillingInvoiceReferenceType,
        status: 'Draft',
        totalCredit: totals.credit,
        totalDebit: totals.debit,
        transactionDate: new Date(),
        details: {
          create: journalEntries.map(({ account, input, responsibilityCenter }) => ({
            accountCodeSnapshot: account?.accountCode ?? input.accountCode.trim(),
            accountId: account?.id ?? null,
            accountTitleSnapshot: account?.accountTitle ?? input.accountTitle.trim(),
            atcCode: cleanOptional(input.atcCode),
            credit: roundToDecimal(input.credit, 2),
            debit: roundToDecimal(input.debit, 2),
            lineNumber: input.lineNumber,
            particulars: cleanOptional(input.particulars),
            partyCodeSnapshot: cleanOptional(input.partyCode),
            partyNameSnapshot: cleanOptional(input.partyName),
            refNo: cleanOptional(input.refNo),
            responsibilityCenterId: responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(input.responsibilityCenter),
            vatType: cleanOptional(input.vatType),
          })),
        },
      },
    });
  }

  private async resolveNextJournalEntryNo(tx: Prisma.TransactionClient, companyId: number) {
    const lockKey = (BigInt(JournalEntryNumberAdvisoryLockNamespace) << 32n) + BigInt(companyId);

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

    const latest = await tx.journalEntryHeader.aggregate({
      where: { companyId },
      _max: { jeno: true },
    });

    return (latest._max.jeno ?? 0n) + 1n;
  }

  /** Manual numbering keeps the typed number; auto numbering gives a draft a temporary BITMP number until it is posted. */
  private async resolveInitialTransactionNumber(
    tx: Prisma.TransactionClient,
    args: { branchUnitId: number; companyId: number; requestedTransactionNo?: string | null },
  ) {
    const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
      tx,
      { branchUnitId: args.branchUnitId, companyId: args.companyId, moduleCode: BillingInvoiceModuleCode, createDefaultIfMissing: true },
      this.core.numberingReferences(),
    );
    if (sequence.inputMode === TransactionNumberInputMode.MANUAL) {
      return this.resolveTransactionNumberForCreate(tx, args);
    }
    return generateTemporaryTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId: args.branchUnitId,
        companyId: args.companyId,
        moduleCode: BillingInvoiceModuleCode,
        isUsed: (transactionNo, context) => this.isTransactionNoIssued(tx, args.companyId, args.branchUnitId, transactionNo, context.scope),
      },
      this.core.numberingReferences(),
    );
  }

  private async resolveTransactionNumberForCreate(
    tx: Prisma.TransactionClient,
    { branchUnitId, companyId, requestedTransactionNo }: { branchUnitId: number; companyId: number; requestedTransactionNo?: string | null },
  ) {
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: BillingInvoiceModuleCode,
        requestedTransactionNumber: requestedTransactionNo,
        isIssued: (transactionNo, context) => this.isTransactionNoIssued(tx, companyId, branchUnitId, transactionNo, context.scope),
      },
      this.core.numberingReferences(),
    );
  }

  private async resolveTransactionNumberForUpdate(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      currentTransactionNo,
      excludedInvoiceId,
      requestedTransactionNo,
    }: {
      branchUnitId: number;
      companyId: number;
      currentTransactionNo: string;
      excludedInvoiceId: bigint;
      requestedTransactionNo?: string | null;
    },
  ) {
    const nextTransactionNo = cleanOptional(requestedTransactionNo) ?? currentTransactionNo;

    if (nextTransactionNo === currentTransactionNo) {
      return currentTransactionNo;
    }

    const sequence = await findTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: BillingInvoiceModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) {
      throw new BadRequestException('Billing invoice transaction number is auto-generated for this branch and cannot be changed manually.');
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: BillingInvoiceModuleCode,
      },
      this.core.numberingReferences(),
    );

    await this.ensureTransactionNoAvailable(tx, companyId, branchUnitId, nextTransactionNo, excludedInvoiceId, sequenceScope.scope);
    return nextTransactionNo;
  }

  private async resolvePostingAccount(
    tx: PrismaWriteClient,
    companyId: number,
    { accountCode, accountId, label }: { accountCode?: string | null; accountId?: string | null; label: string },
  ) {
    const parsedAccountId = parseOptionalPositiveBigIntId(accountId, `${label} ID`);
    const normalizedCode = cleanOptional(accountCode);

    if (!parsedAccountId && !normalizedCode) {
      // Temporary bypass while account records are supplied by another module.
      return null;
    }

    const account = await tx.chartAccount.findFirst({
      where: {
        companyId,
        deletedAt: null,
        isPostingAccount: true,
        status: ChartAccountStatus.ACTIVE,
        ...(parsedAccountId ? { id: parsedAccountId } : { accountCode: { equals: normalizedCode ?? '', mode: 'insensitive' } }),
      },
    });

    if (!account) {
      // Temporary bypass while account records are supplied by another module.
      return null;
    }

    return account;
  }

  private async resolveParty(tx: PrismaWriteClient, companyId: number, { partyCode, partyId }: { partyCode?: string | null; partyId?: string | null }) {
    const parsedPartyId = parseOptionalPositiveBigIntId(partyId, 'partyId');
    const normalizedCode = cleanOptional(partyCode);

    if (!parsedPartyId && !normalizedCode) {
      throw new BadRequestException('Customer is required.');
    }

    const party = await tx.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        ...(parsedPartyId ? { id: parsedPartyId } : { partyCodeNo: { equals: normalizedCode ?? '', mode: 'insensitive' } }),
      },
      include: { addresses: true },
    });

    if (!party) {
      // Temporary bypass while company party records are being populated manually.
      return null;
    }

    if (!party.partyTypes.some((partyType) => CustomerPartyTypes.has(partyType))) {
      throw new BadRequestException('Party must be a customer or member for billing invoice.');
    }

    return party;
  }

  private async resolveTerm(tx: PrismaWriteClient, companyId: number, termId?: string | null) {
    const parsedTermId = parseOptionalPositiveBigIntId(termId, 'termId');

    if (!parsedTermId) {
      return null;
    }

    const term = await tx.term.findFirst({
      where: {
        companyId,
        deletedAt: null,
        dateMode: { not: 'HOUR' },
        id: parsedTermId,
        status: TermStatus.ACTIVE,
      },
    });

    if (!term) {
      throw new BadRequestException('Terms must reference an active company term.');
    }

    return term;
  }

  private async resolveResponsibilityCenter(
    tx: PrismaWriteClient,
    companyId: number,
    { label, responsibilityCenter, responsibilityCenterId }: { label: string; responsibilityCenter?: string | null; responsibilityCenterId?: string | null },
  ) {
    const parsedResponsibilityCenterId = parseOptionalPositiveBigIntId(responsibilityCenterId, `${label} ID`);
    const normalizedName = cleanOptional(responsibilityCenter);

    if (!parsedResponsibilityCenterId && !normalizedName) {
      return null;
    }

    const center = await tx.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(parsedResponsibilityCenterId
          ? { id: parsedResponsibilityCenterId }
          : { OR: [{ code: { equals: normalizedName ?? '', mode: 'insensitive' } }, { name: { equals: normalizedName ?? '', mode: 'insensitive' } }] }),
      },
    });

    if (!center) {
      throw new BadRequestException(`${label} must reference an active company responsibility center.`);
    }

    return center;
  }

  private async ensureTransactionNoAvailable(
    tx: PrismaWriteClient,
    companyId: number,
    branchUnitId: number,
    transactionNo: string,
    excludedInvoiceId?: bigint,
    scope: 'all' | 'branch' = 'branch',
  ) {
    const existing = await tx.billingInvoice.findFirst({
      where: {
        ...(scope === 'branch' ? { branchUnitId } : {}),
        companyId,
        deletedAt: null,
        id: excludedInvoiceId ? { not: excludedInvoiceId } : undefined,
        transactionNo: { equals: transactionNo, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('A billing invoice with this transaction number already exists for this branch.');
    }
  }

  private isTransactionNoIssued(tx: PrismaWriteClient, companyId: number, branchUnitId: number, transactionNo: string, scope: 'all' | 'branch' = 'branch') {
    return tx.billingInvoice
      .findFirst({
        where: {
          ...(scope === 'branch' ? { branchUnitId } : {}),
          companyId,
          transactionNo: { equals: transactionNo, mode: 'insensitive' },
        },
        select: { id: true },
      })
      .then(Boolean);
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number | null) {
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });

    if (!branch) {
      throw new BadRequestException('Select an active branch.');
    }

    return branch.id;
  }

  private ensureStatusTransitionAllowed(currentStatus: BillingInvoiceStatus, targetStatus: BillingInvoiceStatus) {
    const allowedStatuses: Record<BillingInvoiceStatus, BillingInvoiceStatus[]> = {
      [BillingInvoiceStatus.CANCELLED]: [],
      [BillingInvoiceStatus.DISAPPROVED]: [BillingInvoiceStatus.DRAFT],
      [BillingInvoiceStatus.DRAFT]: [BillingInvoiceStatus.CANCELLED, BillingInvoiceStatus.DISAPPROVED, BillingInvoiceStatus.FOR_APPROVAL],
      [BillingInvoiceStatus.FOR_APPROVAL]: [BillingInvoiceStatus.CANCELLED, BillingInvoiceStatus.DISAPPROVED, BillingInvoiceStatus.POSTED],
      [BillingInvoiceStatus.POSTED]: [],
    };

    if (!allowedStatuses[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move billing invoice from ${currentStatus} to ${targetStatus}.`);
    }
  }

  private getStatusAuditData(targetStatus: BillingInvoiceStatus, userId: number): Prisma.BillingInvoiceUncheckedUpdateInput {
    const now = new Date();

    if (targetStatus === BillingInvoiceStatus.FOR_APPROVAL) {
      return { approvedAt: now, approvedByUserId: userId };
    }

    if (targetStatus === BillingInvoiceStatus.DISAPPROVED) {
      return { disapprovedAt: now, disapprovedByUserId: userId };
    }

    if (targetStatus === BillingInvoiceStatus.CANCELLED) {
      return { cancelledAt: now, cancelledByUserId: userId };
    }

    if (targetStatus === BillingInvoiceStatus.POSTED) {
      return { postedAt: now, postedByUserId: userId };
    }

    return {};
  }

  private normalizeInvoiceInput(dto: CreateBillingInvoiceDto) {
    const currencyCode = cleanCurrencyCode(dto.currency);

    if (!currencyCode) {
      throw new BadRequestException('Currency is required.');
    }

    return {
      currencyCode,
      discountAmount: roundToDecimal(dto.discountAmount, 2),
      documentDate: this.parseDate(dto.documentDate, 'documentDate'),
      dueDate: this.parseDate(dto.dueDate, 'dueDate'),
      ewtAmount: roundToDecimal(dto.ewtAmount, 2),
      exchangeRate: roundToDecimal(dto.exchangeRate, 6),
      grossAmount: roundToDecimal(dto.grossAmount, 2),
      netAmount: roundToDecimal(dto.netAmount, 2),
      vatAmount: roundToDecimal(dto.vatAmount, 2),
      wvatAmount: roundToDecimal(dto.wvatAmount, 2),
    };
  }

  private requireCompleteUpdateDto(dto: UpdateBillingInvoiceDto): CreateBillingInvoiceDto {
    const requiredFields: Array<keyof CreateBillingInvoiceDto> = [
      'customerCode',
      'customerName',
      'currency',
      'details',
      'documentDate',
      'dueDate',
      'exchangeRate',
      'grossAmount',
      'journalEntries',
      'netAmount',
      'receivableAccountCode',
      'receivableAccountTitle',
      'vatAmount',
      'wvatAmount',
      'ewtAmount',
      'discountAmount',
    ];

    for (const field of requiredFields) {
      if (dto[field] === undefined || dto[field] === null) {
        throw new BadRequestException(`Field ${String(field)} is required when updating a billing invoice.`);
      }
    }

    return dto as CreateBillingInvoiceDto;
  }

  private normalizeStatus(status: string) {
    const normalized = status
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (!Object.values(BillingInvoiceStatus).includes(normalized as BillingInvoiceStatus)) {
      throw new BadRequestException('Invalid billing invoice status.');
    }

    return normalized as BillingInvoiceStatus;
  }

  private parseDate(value: string, label: string) {
    const date = new Date(`${value}T00:00:00.000Z`);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${label} must be a valid date.`);
    }

    return date;
  }

  private getPartyName(party: Party, fallback?: string | null) {
    const individualName = [party.firstName, party.middleName, party.lastName, party.suffixName]
      .map((value) => value?.trim())
      .filter(Boolean)
      .join(' ');

    return cleanOptional(party.partyName) ?? cleanOptional(party.tradeName) ?? cleanOptional(individualName) ?? cleanOptional(fallback) ?? party.partyCodeNo;
  }

  private getPartyAddress(party: PartyWithAddresses) {
    const address = party.addresses.find((item) => item.isDefault) ?? party.addresses[0];

    if (!address) {
      return null;
    }

    return [address.addressLine1, address.addressLine2, address.barangay, address.cityMunicipality, address.province, address.region]
      .map(cleanOptional)
      .filter(Boolean)
      .join(', ');
  }

  private async writeDocumentAudit(user: AuthUser, companyId: number, id: bigint, referenceNo: string, action: string, description: string, status: string) {
    await this.core.createAuditLog({
      data: {
        actorUserId: user.id,
        companyId,
        action,
        entityType: 'BillingInvoice',
        entityId: id.toString(),
        metadata: { description, module: 'Billing Invoice', referenceNo, status },
      },
    });
  }

  private getActiveCompanyId(user: AuthUser) {
    if (!user.companyId) {
      throw new BadRequestException('Select an active company first.');
    }

    return user.companyId;
  }

  private async ensureCompanyAccess(user: AuthUser, companyId: number) {
    await this.core.assertCompanyAccess(user, companyId);
  }

  private ensureCan(user: AuthUser, companyId: number, action: PermissionAction) {
    if (this.hasReservedRoleAccess(user, companyId)) {
      return;
    }

    if (user.companyId === companyId && user.permissions.includes(`${BillingInvoiceModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage billing invoices.');
  }

  private getPermissions(user: AuthUser, companyId: number) {
    return {
      canApprove: this.can(user, companyId, PermissionAction.UPDATE),
      canCancel: this.can(user, companyId, PermissionAction.CANCEL),
      canCreate: this.can(user, companyId, PermissionAction.CREATE),
      canDisapprove: this.can(user, companyId, PermissionAction.UPDATE),
      canExport: this.can(user, companyId, PermissionAction.EXPORT),
      canPost: this.can(user, companyId, PermissionAction.UPDATE),
      canUpdate: this.can(user, companyId, PermissionAction.UPDATE),
      canView: this.can(user, companyId, PermissionAction.VIEW),
    };
  }

  private can(user: AuthUser, companyId: number, action: PermissionAction) {
    if (this.hasReservedRoleAccess(user, companyId)) {
      return true;
    }

    return user.companyId === companyId && user.permissions.includes(`${BillingInvoiceModuleCode}:${action}`);
  }

  private hasReservedRoleAccess(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return true;
    }

    return (
      user.companyId === companyId &&
      user.membershipStatus === MembershipStatus.ACTIVE &&
      (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN)
    );
  }

  private throwFriendlyPrismaError(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('A billing invoice with this transaction number already exists for this branch.');
    }
  }
}

function roundToDecimal(value: number, decimalPlaces: number) {
  const multiplier = 10 ** decimalPlaces;

  return Math.round(Number(value || 0) * multiplier) / multiplier;
}

function isTemporaryTransactionNo(transactionNo: string) {
  return transactionNo.includes('TMP-');
}

function getBillingInvoiceJournalStatus(status: BillingInvoiceStatus) {
  switch (status) {
    case BillingInvoiceStatus.POSTED:
      return 'Posted';
    case BillingInvoiceStatus.FOR_APPROVAL:
      return 'For Approval';
    case BillingInvoiceStatus.DISAPPROVED:
      return 'Disapproved';
    case BillingInvoiceStatus.CANCELLED:
      return 'Cancelled';
    default:
      return 'Draft';
  }
}
