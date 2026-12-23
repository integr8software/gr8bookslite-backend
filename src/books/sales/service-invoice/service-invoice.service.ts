import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ChartAccount,
  ChartAccountStatus,
  Party,
  PartyAddress,
  PartyClassification,
  PartyStatus,
  PartyType,
  Prisma,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
  ServiceInvoiceStatus,
  Term,
  TermStatus,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { calculateTermDueDate } from '../../financial-setup/payment-terms/terms-due-date.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import {
  findTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateServiceInvoiceDto } from './dto/create-service-invoice.dto';
import { GetServiceInvoiceListQueryDto } from './dto/get-service-invoice-list-query.dto';
import { ServiceInvoiceDetailDto } from './dto/service-invoice-detail.dto';
import { ServiceInvoiceJournalEntryDto } from './dto/service-invoice-journal-entry.dto';
import { UpdateServiceInvoiceStatusDto } from './dto/update-service-invoice-status.dto';
import { UpdateServiceInvoiceDto } from './dto/update-service-invoice.dto';
import { mapServiceInvoice } from './mappers/service-invoice.mapper';
import { ServiceInvoiceInclude } from './prisma/service-invoice.include';
import { ServiceInvoiceAccountingService } from './services/service-invoice-accounting.service';
import type { ServiceInvoiceWithDetails } from './types/service-invoice-with-details.type';

const ServiceInvoiceModuleCode = 'SVI';
const ServiceInvoiceReferenceType = 'SI';
const ServiceInvoiceApprovalScope = 'SVI';
const JournalEntryNumberAdvisoryLockNamespace = 9081;
const CustomerPartyTypes = new Set<PartyType>([PartyType.CUSTOMER, PartyType.MEMBER]);

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;
type PartyWithAddresses = Party & { addresses: PartyAddress[] };

type ResolvedDetailLine = {
  input: ServiceInvoiceDetailDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount | null;
  input: ServiceInvoiceJournalEntryDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class ServiceInvoiceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly accountingService: ServiceInvoiceAccountingService,
    private readonly approvalManagement: ApprovalManagementService,
  ) {}

  private async assertApprovedServiceQuotationReference(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, referenceNo?: string | null) {
    const number = cleanOptional(referenceNo);
    if (!number || !/^SQS(?:TMP)?[-\d]/i.test(number)) return;
    const quotation = await tx.serviceQuotation.findFirst({
      where: { companyId, branchUnitId, deletedAt: null, transactionNo: number },
      select: { status: true },
    });
    if (!quotation || quotation.status !== 'Approved') {
      throw new BadRequestException('The referenced Service Quotation must be approved in this branch.');
    }
  }

  async findAll(user: AuthUser, query: GetServiceInvoiceListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, branchUnitId, query);

    const [invoiceRows, total, statistics] = await Promise.all([
      this.prisma.serviceInvoice.findMany({
        where,
        include: ServiceInvoiceInclude,
        orderBy: this.buildOrderBy(query),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.serviceInvoice.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);
    const invoices = await this.attachJournalEntries(invoiceRows);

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
    // Approval Management keys direct-source approvals as `SVI-<id>` under module scope SVI.
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: {
        companyId,
        moduleScope: ServiceInvoiceApprovalScope,
        referenceNo: { in: [`${ServiceInvoiceApprovalScope}-${record.id.toString()}`, record.transactionNo] },
      },
      orderBy: { createdAt: 'desc' },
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
      where: { companyId, entityType: 'ServiceInvoice', entityId: record.id.toString() },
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
        moduleCode: ServiceInvoiceModuleCode,
        isIssued: (transactionNo, context) => this.isTransactionNoIssued(this.prisma, companyId, branchUnitId, transactionNo, context.scope),
      },
      this.core.numberingReferences(),
    );

    return {
      branchUnitId,
      inputMode: suggestion.inputMode,
      transactionNo: suggestion.transactionNumber,
    };
  }

  async create(user: AuthUser, dto: CreateServiceInvoiceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = this.normalizeInvoiceInput(dto);

    try {
      const invoice = await this.prisma.$transaction(async (tx) => {
        await this.assertApprovedServiceQuotationReference(tx, companyId, branchUnitId, dto.referenceNo);
        const references = await this.resolveInvoiceReferences(tx, companyId, dto);
        const transactionNo = await this.resolveTransactionNumberForCreate(tx, {
          branchUnitId,
          companyId,
          requestedTransactionNo: dto.transactionNo,
        });

        const created = await tx.serviceInvoice.create({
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
            customerPoNo: cleanOptional(dto.customerPoNo),
            dateFrom: normalized.dateFrom,
            dateTo: normalized.dateTo,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: this.resolveDueDate(normalized, references.term),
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
            status: ServiceInvoiceStatus.DRAFT,
            teamAssigned: cleanOptional(dto.teamAssigned),
            termId: references.term?.id ?? null,
            transactionNo,
            vatAmount: normalized.vatAmount,
            wvatAmount: normalized.wvatAmount,
          },
          include: ServiceInvoiceInclude,
        });

        await this.replaceDetails(tx, created.id, companyId, branchUnitId, references.details);
        await this.replaceJournalEntries(tx, created.id, companyId, branchUnitId, normalized.currencyCode, normalized.exchangeRate, references.journalEntries);
        await this.applySubmissionStatus(tx, created.id, companyId, normalized.grossAmount, user.id, dto.submitForApproval);

        const saved = await tx.serviceInvoice.findUniqueOrThrow({ where: { id: created.id }, include: ServiceInvoiceInclude });
        return (await this.attachJournalEntries([saved], tx))[0];
      });

      await this.writeDocumentAudit(
        user,
        companyId,
        invoice.id,
        invoice.transactionNo,
        'CREATE',
        `Service Invoice ${invoice.transactionNo} was created.`,
        invoice.status,
      );
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([invoice]))[0],
        message: 'Service invoice created successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateServiceInvoiceDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const serviceInvoiceId = parsePositiveBigIntId(id);
    const current = await this.findInvoiceOrThrow(companyId, serviceInvoiceId);

    if (current.status !== ServiceInvoiceStatus.DRAFT) {
      throw new BadRequestException('Only draft service invoices can be edited.');
    }

    if (dto.branchUnitId !== undefined && dto.branchUnitId !== current.branchUnitId) {
      throw new BadRequestException('Service invoice branch cannot be changed after creation.');
    }

    const fullDto = this.requireCompleteUpdateDto(dto);
    const normalized = this.normalizeInvoiceInput(fullDto);

    try {
      const invoice = await this.prisma.$transaction(async (tx) => {
        await this.assertApprovedServiceQuotationReference(tx, companyId, current.branchUnitId, fullDto.referenceNo);
        const references = await this.resolveInvoiceReferences(tx, companyId, fullDto, current.termId);
        const transactionNo = await this.resolveTransactionNumberForUpdate(tx, {
          branchUnitId: current.branchUnitId,
          companyId,
          currentTransactionNo: current.transactionNo,
          excludedInvoiceId: serviceInvoiceId,
          requestedTransactionNo: fullDto.transactionNo,
        });

        await tx.serviceInvoice.update({
          where: { id: serviceInvoiceId },
          data: {
            addressSnapshot: (references.party ? this.getPartyAddress(references.party) : null) ?? cleanOptional(fullDto.address),
            billToNameSnapshot: cleanOptional(fullDto.billToName),
            businessStyle: cleanOptional(fullDto.businessStyle),
            contactNoSnapshot: cleanOptional(fullDto.contactNo),
            contactPersonSnapshot: cleanOptional(fullDto.contactPerson),
            currencyCode: normalized.currencyCode,
            customerPoNo: cleanOptional(fullDto.customerPoNo),
            dateFrom: normalized.dateFrom,
            dateTo: normalized.dateTo,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: this.resolveDueDate(normalized, references.term),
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

        await this.replaceDetails(tx, serviceInvoiceId, companyId, current.branchUnitId, references.details);
        await this.replaceJournalEntries(
          tx,
          serviceInvoiceId,
          companyId,
          current.branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          references.journalEntries,
        );
        await this.applySubmissionStatus(tx, serviceInvoiceId, companyId, normalized.grossAmount, user.id, fullDto.submitForApproval);

        const saved = await tx.serviceInvoice.findUniqueOrThrow({ where: { id: serviceInvoiceId }, include: ServiceInvoiceInclude });
        return (await this.attachJournalEntries([saved], tx))[0];
      });

      await this.writeDocumentAudit(
        user,
        companyId,
        invoice.id,
        invoice.transactionNo,
        'UPDATE',
        `Service Invoice ${invoice.transactionNo} was updated.`,
        invoice.status,
      );
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([invoice]))[0],
        message: 'Service invoice updated successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateServiceInvoiceStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const targetStatus = this.normalizeStatus(dto.status);
    const requiredAction = targetStatus === ServiceInvoiceStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const serviceInvoiceId = parsePositiveBigIntId(id);
    const current = await this.findInvoiceOrThrow(companyId, serviceInvoiceId);

    if (current.status === targetStatus) {
      return {
        invoice: (await this.mapInvoicesWithAuditUsers([current]))[0],
        message: 'Service invoice status is already up to date.',
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.ensureStatusTransitionAllowed(current.status, targetStatus);

    if (targetStatus === ServiceInvoiceStatus.FOR_APPROVAL || targetStatus === ServiceInvoiceStatus.POSTED) {
      if (current.partyCodeSnapshot === 'MANUAL') {
        throw new BadRequestException('Customer is required before submitting.');
      }
      this.accountingService.validatePersistedPayload({
        details: current.details,
        journalEntries: current.journalEntries,
      });
    }

    const invoice = await this.prisma.serviceInvoice.update({
      where: { id: serviceInvoiceId },
      data: {
        ...this.getStatusAuditData(targetStatus, user.id),
        status: targetStatus,
        updatedByUserId: user.id,
      },
      include: ServiceInvoiceInclude,
    });
    const saved = (await this.attachJournalEntries([invoice]))[0];
    await this.writeDocumentAudit(
      user,
      companyId,
      saved.id,
      saved.transactionNo,
      'STATUS_CHANGE',
      `Service Invoice ${saved.transactionNo} status changed from ${current.status} to ${saved.status}.`,
      saved.status,
    );

    return {
      invoice: (await this.mapInvoicesWithAuditUsers([saved]))[0],
      message: 'Service invoice status updated successfully.',
      permissions: this.getPermissions(user, companyId),
    };
  }

  private buildListWhere(companyId: number, branchUnitId: number, query: GetServiceInvoiceListQueryDto): Prisma.ServiceInvoiceWhereInput {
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

  private buildOrderBy(query: GetServiceInvoiceListQueryDto): Prisma.ServiceInvoiceOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? 'desc';
    const field = sortBy === 'customerName' ? 'partyNameSnapshot' : sortBy;

    return [{ [field]: sortDirection }, { id: 'desc' }];
  }

  private getStatistics(companyId: number, branchUnitId: number) {
    return this.prisma.serviceInvoice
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
          if (group.status === ServiceInvoiceStatus.CANCELLED) statistics.cancelledInvoices += count;
          if (group.status === ServiceInvoiceStatus.DISAPPROVED) statistics.disapprovedInvoices += count;
          if (group.status === ServiceInvoiceStatus.DRAFT) statistics.draftInvoices += count;
          if (group.status === ServiceInvoiceStatus.FOR_APPROVAL) statistics.forApprovalInvoices += count;
          if (group.status === ServiceInvoiceStatus.POSTED) statistics.postedInvoices += count;
        }

        return statistics;
      });
  }

  private async mapInvoicesWithAuditUsers(invoices: ServiceInvoiceWithDetails[]) {
    const userIds = invoices.flatMap((invoice) => [invoice.createdByUserId, invoice.updatedByUserId]).filter((id): id is number => typeof id === 'number');
    const userNames = await this.core.auditUserNames(userIds);

    return invoices.map((invoice) => mapServiceInvoice(invoice, userNames));
  }

  private async findInvoiceOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const invoice = await this.prisma.serviceInvoice.findFirst({
      where: {
        ...(branchUnitId ? { branchUnitId } : {}),
        companyId,
        deletedAt: null,
        id,
      },
      include: ServiceInvoiceInclude,
    });

    if (!invoice) {
      throw new NotFoundException('Service invoice not found.');
    }

    return (await this.attachJournalEntries([invoice]))[0];
  }

  private async attachJournalEntries(
    invoices: Prisma.ServiceInvoiceGetPayload<{ include: typeof ServiceInvoiceInclude }>[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<ServiceInvoiceWithDetails[]> {
    if (invoices.length === 0) {
      return [];
    }

    const journalHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: { in: invoices.map((invoice) => invoice.id) },
        referenceType: ServiceInvoiceReferenceType,
      },
      include: {
        details: {
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    const entriesByReferenceId = new Map<string, ServiceInvoiceWithDetails['journalEntries']>();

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

  private async resolveInvoiceReferences(tx: PrismaWriteClient, companyId: number, dto: CreateServiceInvoiceDto, savedTermId?: bigint | null) {
    const [party, receivableAccount, term, details, journalEntries] = await Promise.all([
      this.resolveParty(tx, companyId, { partyCode: dto.customerCode, partyId: dto.partyId }),
      this.resolvePostingAccount(tx, companyId, {
        accountCode: dto.receivableAccountCode,
        accountId: dto.receivableAccountId,
        label: 'Receivable account',
      }),
      this.resolveTerm(tx, companyId, dto, savedTermId),
      Promise.all(dto.details.map((input) => this.resolveDetailLine(tx, companyId, input))),
      Promise.all(dto.journalEntries.map((input) => this.resolveJournalEntry(tx, companyId, input))),
    ]);

    return { details, journalEntries, party, receivableAccount, term };
  }

  private async resolveDetailLine(tx: PrismaWriteClient, companyId: number, input: ServiceInvoiceDetailDto): Promise<ResolvedDetailLine> {
    return {
      input,
      responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
        label: `Item line ${input.lineNumber} responsibility center`,
        responsibilityCenter: input.responsibilityCenter,
        responsibilityCenterId: input.responsibilityCenterId,
      }),
    };
  }

  private async resolveJournalEntry(tx: PrismaWriteClient, companyId: number, input: ServiceInvoiceJournalEntryDto): Promise<ResolvedJournalEntry> {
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

  private async replaceDetails(tx: Prisma.TransactionClient, serviceInvoiceId: bigint, companyId: number, branchUnitId: number, details: ResolvedDetailLine[]) {
    await tx.serviceInvoiceDetails.deleteMany({ where: { serviceInvoiceId } });
    if (details.length === 0) return;
    await tx.serviceInvoiceDetails.createMany({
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
        serviceInvoiceId,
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
    serviceInvoiceId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    journalEntries: ResolvedJournalEntry[],
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        referenceId: serviceInvoiceId,
        referenceType: ServiceInvoiceReferenceType,
      },
    });
    if (journalEntries.length === 0) return;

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
        referenceId: serviceInvoiceId,
        referenceNo: cleanOptional(journalEntries[0]?.input.refNo),
        referenceType: ServiceInvoiceReferenceType,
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

  private async resolveTransactionNumberForCreate(
    tx: Prisma.TransactionClient,
    { branchUnitId, companyId, requestedTransactionNo }: { branchUnitId: number; companyId: number; requestedTransactionNo?: string | null },
  ) {
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: ServiceInvoiceModuleCode,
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
        moduleCode: ServiceInvoiceModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) {
      throw new BadRequestException('Service invoice transaction number is auto-generated for this branch and cannot be changed manually.');
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: ServiceInvoiceModuleCode,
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

    if (!parsedPartyId && !normalizedCode) return null;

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
      throw new BadRequestException('Party must be a customer or member for service invoice.');
    }

    return party;
  }

  // Clients send the term ID or its name (unique per company). An invoice keeps its saved term even after that term is deactivated.
  private async resolveTerm(
    tx: PrismaWriteClient,
    companyId: number,
    { termId, terms }: Pick<CreateServiceInvoiceDto, 'termId' | 'terms'>,
    savedTermId?: bigint | null,
  ) {
    const parsedTermId = parseOptionalPositiveBigIntId(termId, 'termId');
    const termName = cleanOptional(terms);

    if (!parsedTermId && !termName) {
      return null;
    }

    const term = await tx.term.findFirst({
      where: {
        companyId,
        ...(parsedTermId ? { id: parsedTermId } : { name: termName ?? '' }),
        OR: [{ deletedAt: null, dateMode: { not: 'HOUR' }, status: TermStatus.ACTIVE }, ...(savedTermId ? [{ id: savedTermId }] : [])],
      },
    });

    if (!term) {
      throw new BadRequestException('Terms must reference an active company term.');
    }

    return term;
  }

  // Due Date = SVI Date + term; the typed date is used only when the invoice has no term.
  private resolveDueDate({ documentDate, dueDate }: { documentDate: Date; dueDate: Date }, term: Term | null) {
    return term ? calculateTermDueDate(documentDate, term) : dueDate;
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
    const existing = await tx.serviceInvoice.findFirst({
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
      throw new ConflictException('A service invoice with this transaction number already exists for this branch.');
    }
  }

  private isTransactionNoIssued(tx: PrismaWriteClient, companyId: number, branchUnitId: number, transactionNo: string, scope: 'all' | 'branch' = 'branch') {
    return tx.serviceInvoice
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

  private ensureStatusTransitionAllowed(currentStatus: ServiceInvoiceStatus, targetStatus: ServiceInvoiceStatus) {
    const allowedStatuses: Record<ServiceInvoiceStatus, ServiceInvoiceStatus[]> = {
      [ServiceInvoiceStatus.CANCELLED]: [],
      [ServiceInvoiceStatus.DISAPPROVED]: [ServiceInvoiceStatus.DRAFT],
      [ServiceInvoiceStatus.DRAFT]: [ServiceInvoiceStatus.CANCELLED, ServiceInvoiceStatus.DISAPPROVED, ServiceInvoiceStatus.FOR_APPROVAL],
      [ServiceInvoiceStatus.FOR_APPROVAL]: [ServiceInvoiceStatus.CANCELLED, ServiceInvoiceStatus.DISAPPROVED, ServiceInvoiceStatus.POSTED],
      [ServiceInvoiceStatus.POSTED]: [],
    };

    if (!allowedStatuses[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move service invoice from ${currentStatus} to ${targetStatus}.`);
    }
  }

  private getStatusAuditData(targetStatus: ServiceInvoiceStatus, userId: number): Prisma.ServiceInvoiceUncheckedUpdateInput {
    const now = new Date();

    if (targetStatus === ServiceInvoiceStatus.FOR_APPROVAL) {
      return { approvedAt: now, approvedByUserId: userId };
    }

    if (targetStatus === ServiceInvoiceStatus.DISAPPROVED) {
      return { disapprovedAt: now, disapprovedByUserId: userId };
    }

    if (targetStatus === ServiceInvoiceStatus.CANCELLED) {
      return { cancelledAt: now, cancelledByUserId: userId };
    }

    if (targetStatus === ServiceInvoiceStatus.POSTED) {
      return { postedAt: now, postedByUserId: userId };
    }

    return {};
  }

  private normalizeInvoiceInput(dto: CreateServiceInvoiceDto) {
    const currencyCode = cleanCurrencyCode(dto.currency);

    if (!currencyCode) {
      throw new BadRequestException('Currency is required.');
    }

    const dateFrom = dto.dateFrom ? this.parseDate(dto.dateFrom, 'dateFrom') : null;
    const dateTo = dto.dateTo ? this.parseDate(dto.dateTo, 'dateTo') : null;

    if (dateFrom && dateTo && dateTo < dateFrom) {
      throw new BadRequestException('Date To cannot be earlier than Date From.');
    }

    return {
      currencyCode,
      dateFrom,
      dateTo,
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

  // Save and submit: route to Approval Management when an SVI approval rule applies (same rule as Service Quotation).
  private async applySubmissionStatus(
    tx: Prisma.TransactionClient,
    invoiceId: bigint,
    companyId: number,
    grossAmount: number | Prisma.Decimal,
    userId: number,
    submitForApproval?: boolean,
  ) {
    if (!submitForApproval) return;
    const status = await this.approvalManagement.resolveServiceInvoiceSubmissionStatus(tx, {
      companyId,
      grossAmount: new Prisma.Decimal(grossAmount),
    });
    if (status === ServiceInvoiceStatus.DRAFT) return;
    await tx.serviceInvoice.update({ where: { id: invoiceId }, data: { status, updatedByUserId: userId } });
  }

  private requireCompleteUpdateDto(dto: UpdateServiceInvoiceDto): CreateServiceInvoiceDto {
    const requiredFields: Array<keyof CreateServiceInvoiceDto> = [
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
        throw new BadRequestException(`Field ${String(field)} is required when updating a service invoice.`);
      }
    }

    return dto as CreateServiceInvoiceDto;
  }

  private normalizeStatus(status: string) {
    const normalized = status
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (!Object.values(ServiceInvoiceStatus).includes(normalized as ServiceInvoiceStatus)) {
      throw new BadRequestException('Invalid service invoice status.');
    }

    return normalized as ServiceInvoiceStatus;
  }

  private parseDate(value: string, label: string) {
    const date = new Date(`${value}T00:00:00.000Z`);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${label} must be a valid date.`);
    }

    return date;
  }

  // Same rule as the party lookup (PartyLookupService.getPartyOptionName): individuals use their own name,
  // so a person whose partyName/tradeName holds a company name keeps the name shown on the quotation.
  private getPartyName(party: Party, fallback?: string | null) {
    const individualName = [party.firstName, party.middleName, party.lastName, party.suffixName]
      .map((value) => value?.trim())
      .filter(Boolean)
      .join(' ');

    if (party.classification === PartyClassification.NON_INDIVIDUAL) {
      return cleanOptional(party.partyName) ?? cleanOptional(party.tradeName) ?? cleanOptional(fallback) ?? party.partyCodeNo;
    }

    return cleanOptional(individualName) ?? cleanOptional(party.partyName) ?? cleanOptional(fallback) ?? party.partyCodeNo;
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
        entityType: 'ServiceInvoice',
        entityId: id.toString(),
        metadata: { description, module: 'Service Invoice', referenceNo, status },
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

    if (user.companyId === companyId && user.permissions.includes(`${ServiceInvoiceModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage service invoices.');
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

    return user.companyId === companyId && user.permissions.includes(`${ServiceInvoiceModuleCode}:${action}`);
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
      throw new ConflictException('A service invoice with this transaction number already exists for this branch.');
    }
  }
}

function roundToDecimal(value: number, decimalPlaces: number) {
  const multiplier = 10 ** decimalPlaces;

  return Math.round(Number(value || 0) * multiplier) / multiplier;
}
