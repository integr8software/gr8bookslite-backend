import { writeAuditEvent } from '../../../common/utils/audit-trail.util';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import {
  AccountsPayableVoucherPayableType,
  AccountsPayableVoucherStatus,
  ChartAccount,
  ChartAccountStatus,
  Party,
  PartyAddress,
  PartyStatus,
  PartyType,
  Prisma,
  PurchaseOrderStatus,
  ResponsibilityCenter,
  ResponsibilityCenterFinancialType,
  ResponsibilityCenterStatus,
  Term,
  TermDateMode,
  TermStatus,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  findTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { AccountsPayableVoucherDetailsDto } from './dto/accounts-payable-voucher-details.dto';
import { CreateAccountsPayableVoucherDto } from './dto/create-accounts-payable-voucher.dto';
import { GetAccountsPayableVoucherListQueryDto } from './dto/get-accounts-payable-voucher-list-query.dto';
import { JournalEntryDto } from './dto/journal-entry.dto';
import { UpdateAccountsPayableVoucherDto } from './dto/update-accounts-payable-voucher.dto';
import { UpdateAccountsPayableVoucherStatusDto } from './dto/update-accounts-payable-voucher-status.dto';
import { mapAccountsPayableVoucher } from './mappers/accounts-payable-voucher.mapper';
import { AccountsPayableVoucherInclude } from './prisma/accounts-payable-voucher.include';
import { AccountsPayableVoucherAccountingService } from './services/accounts-payable-voucher-accounting.service';
import type { AccountsPayableVoucherJournalEntry, AccountsPayableVoucherWithDetails } from './types/accounts-payable-voucher-with-details.type';

const AccountsPayableVoucherModuleCode = 'APV';
const AccountsPayableVoucherReferenceType = 'APV';
const JournalEntryNumberAdvisoryLockNamespace = 7081;
const PayablePartyTypes = new Set<PartyType>([PartyType.VENDOR, PartyType.EMPLOYEE]);

type PrismaWriteClient = Prisma.TransactionClient;
type PartyWithAddresses = Party & { addresses: PartyAddress[] };

type ResolvedVoucherReferences = {
  creditAccount: ChartAccount;
  details: ResolvedDetailLine[];
  journalEntries: ResolvedJournalEntry[];
  party: PartyWithAddresses;
  responsibilityCenter: ResponsibilityCenter | null;
  term: Term;
  purchaseOrderId: bigint | null;
};

type ResolvedDetailLine = {
  expenseAccount: ChartAccount;
  input: AccountsPayableVoucherDetailsDto;
  party: PartyWithAddresses | null;
  purchaseOrderEntryId: bigint | null;
  responsibilityCenter: ResponsibilityCenter | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount;
  input: JournalEntryDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class AccountsPayableVoucherService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly accountingService: AccountsPayableVoucherAccountingService,
    private readonly journalVoucherCopySourceService: JournalVoucherCopySourceService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetAccountsPayableVoucherListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, branchUnitId, query);
    const orderBy = this.buildOrderBy(query);

    const [voucherRows, total, statistics] = await Promise.all([
      this.prisma.accountsPayableVoucher.findMany({
        where,
        include: AccountsPayableVoucherInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.accountsPayableVoucher.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);
    const vouchers = await this.attachJournalEntries(voucherRows);

    return {
      vouchers: await this.mapVouchersWithAuditUsers(vouchers),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: this.getPermissions(user, companyId),
    };
  }

  async findOne(user: AuthUser, id: string, requestedBranchUnitId?: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = requestedBranchUnitId ? await this.resolveBranchUnitId(companyId, requestedBranchUnitId) : undefined;
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id), branchUnitId);

    return {
      voucher: (await this.mapVouchersWithAuditUsers([voucher]))[0],
      permissions: this.getPermissions(user, companyId),
    };
  }

  async create(user: AuthUser, dto: CreateAccountsPayableVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const saveStatus = await this.resolveSaveStatus(companyId, normalized.amount);
    const legacyTemporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId,
        companyId,
        moduleCode: AccountsPayableVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );
    this.accountingService.validateSubmittedPayload({
      currencyCode: normalized.currencyCode,
      details: dto.details,
      exchangeRate: normalized.exchangeRate,
      journalEntries: dto.journalEntries,
      voucherAmount: normalized.amount,
    });

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const temporaryId =
          legacyTemporaryId ??
          (await generateTemporaryTransactionNumberForCompanyBranch(
            tx,
            { branchUnitId, companyId, moduleCode: AccountsPayableVoucherModuleCode },
            this.core.numberingReferences(),
          ));
        const references = await this.resolveVoucherReferences(tx, companyId, dto);
        await this.ensureUniqueSupplierInvoice(tx, companyId, references.party.id, dto.supplierInvoiceNo);
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details: dto.details,
          partyCode: references.party.partyCodeNo,
          target: 'accounts-payable-voucher',
        });
        // Without an active approval rule the voucher posts on save and takes its official number now.
        const isPostedOnSave = saveStatus === AccountsPayableVoucherStatus.POSTED;
        const transactionNo = isPostedOnSave
          ? await this.resolveTransactionNumberForCreate(tx, { branchUnitId, companyId, requestedTransactionNo: null })
          : temporaryId;

        const created = await tx.accountsPayableVoucher.create({
          data: {
            amount: normalized.amount,
            branchUnitId,
            companyId,
            contactNoSnapshot: cleanOptional(dto.contactNo),
            contactPersonSnapshot: cleanOptional(dto.contactPerson),
            createdByUserId: user.id,
            creditAccountId: references.creditAccount.id,
            currencyCode: normalized.currencyCode,
            documentDate: normalized.documentDate,
            supplierInvoiceNo: cleanOptional(dto.supplierInvoiceNo),
            supplierInvoiceDate: normalized.supplierInvoiceDate,
            paymentSchedules: (dto.paymentSchedules ?? []) as unknown as Prisma.InputJsonValue,
            dueDate: this.calculateDueDate(normalized.supplierInvoiceDate ?? normalized.documentDate, references.term),
            exchangeRate: normalized.exchangeRate,
            partyCodeSnapshot: references.party.partyCodeNo,
            partyId: references.party.id,
            partyNameSnapshot: this.getPartyName(references.party, dto.partyName),
            addressSnapshot: this.getPartyAddress(references.party) ?? cleanOptional(dto.address),
            payableType: normalized.payableType,
            projectCode: cleanOptional(dto.projectCode),
            projectName: cleanOptional(dto.projectName),
            responsibilityCenterId: references.responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: references.responsibilityCenter?.name ?? cleanOptional(dto.responsibilityCenter),
            referenceNo: cleanOptional(dto.referenceNo),
            purchaseOrderId: references.purchaseOrderId,
            remarks: cleanOptional(dto.remarks),
            ...(isPostedOnSave ? { approvedAt: new Date(), approvedByUserId: user.id } : {}),
            status: saveStatus,
            temporaryId: isPostedOnSave ? null : temporaryId,
            termId: references.term.id,
            transactionNo,
          },
          include: AccountsPayableVoucherInclude,
        });

        await this.replaceDetails(tx, created.apvId, companyId, branchUnitId, normalized.currencyCode, normalized.exchangeRate, references.details);
        await this.replaceJournalEntries(
          tx,
          created.apvId,
          companyId,
          branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          cleanOptional(dto.remarks),
          references.journalEntries,
          saveStatus,
        );

        const saved = await tx.accountsPayableVoucher.findUniqueOrThrow({
          where: { apvId: created.apvId },
          include: AccountsPayableVoucherInclude,
        });

        await this.writeAuditEvent(
          tx,
          user.id,
          companyId,
          saved.apvId,
          saved.transactionNo,
          'CREATE',
          `Accounts Payable Voucher ${saved.transactionNo} was created.`,
          saved.status,
        );

        const voucher = (await this.attachJournalEntries([saved], tx))[0];
        return {
          message: 'Accounts payable voucher created successfully.',
          voucher: (await this.mapVouchersWithAuditUsers([voucher]))[0],
          permissions: this.getPermissions(user, companyId),
        };
      });
      this.realtime.signalApprovalSubmitted(companyId, AccountsPayableVoucherReferenceType, result.voucher.status);
      return result;
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateAccountsPayableVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const apvId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, apvId);

    if (current.status !== AccountsPayableVoucherStatus.DRAFT && current.status !== AccountsPayableVoucherStatus.FOR_APPROVAL) {
      throw new BadRequestException('Only draft or for-approval AP vouchers can be edited.');
    }

    if (dto.branchUnitId !== undefined && dto.branchUnitId !== current.branchUnitId) {
      throw new BadRequestException('AP voucher branch cannot be changed after creation.');
    }

    const branchUnitId = current.branchUnitId;
    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const saveStatus = await this.resolveSaveStatus(companyId, normalized.amount);
    const temporaryId =
      current.temporaryId ??
      (await generateTemporaryTransactionNumberForCompanyBranch(
        this.prisma,
        {
          branchUnitId,
          companyId,
          moduleCode: AccountsPayableVoucherModuleCode,
        },
        this.core.numberingReferences(),
      ));
    this.accountingService.validateSubmittedPayload({
      currencyCode: normalized.currencyCode,
      details: dto.details,
      exchangeRate: normalized.exchangeRate,
      journalEntries: dto.journalEntries,
      voucherAmount: normalized.amount,
    });

    try {
      const voucher = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveVoucherReferences(tx, companyId, dto, apvId);
        await this.ensureUniqueSupplierInvoice(tx, companyId, references.party.id, dto.supplierInvoiceNo, apvId);
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currentTargetId: apvId,
          currencyCode: normalized.currencyCode,
          details: dto.details,
          partyCode: references.party.partyCodeNo,
          target: 'accounts-payable-voucher',
        });
        // Without an active approval rule the voucher posts on save and takes its official number now.
        const isPostedOnSave = saveStatus === AccountsPayableVoucherStatus.POSTED;
        const hasOfficialNumber = !current.temporaryId || current.transactionNo !== current.temporaryId;
        const transactionNo = isPostedOnSave
          ? hasOfficialNumber
            ? current.transactionNo
            : await this.resolveTransactionNumberForCreate(tx, { branchUnitId, companyId, requestedTransactionNo: null })
          : temporaryId;

        await tx.accountsPayableVoucher.update({
          where: { apvId },
          data: {
            amount: normalized.amount,
            contactNoSnapshot: cleanOptional(dto.contactNo),
            contactPersonSnapshot: cleanOptional(dto.contactPerson),
            creditAccountId: references.creditAccount.id,
            currencyCode: normalized.currencyCode,
            documentDate: normalized.documentDate,
            supplierInvoiceNo: cleanOptional(dto.supplierInvoiceNo),
            supplierInvoiceDate: normalized.supplierInvoiceDate,
            paymentSchedules: (dto.paymentSchedules ?? []) as unknown as Prisma.InputJsonValue,
            dueDate: this.calculateDueDate(normalized.supplierInvoiceDate ?? normalized.documentDate, references.term),
            exchangeRate: normalized.exchangeRate,
            partyCodeSnapshot: references.party.partyCodeNo,
            partyId: references.party.id,
            partyNameSnapshot: this.getPartyName(references.party, dto.partyName),
            addressSnapshot: this.getPartyAddress(references.party) ?? cleanOptional(dto.address),
            payableType: normalized.payableType,
            projectCode: cleanOptional(dto.projectCode),
            projectName: cleanOptional(dto.projectName),
            responsibilityCenterId: references.responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: references.responsibilityCenter?.name ?? cleanOptional(dto.responsibilityCenter),
            referenceNo: cleanOptional(dto.referenceNo),
            purchaseOrderId: references.purchaseOrderId,
            remarks: cleanOptional(dto.remarks),
            ...(current.status === saveStatus ? {} : this.getStatusAuditData(saveStatus, user.id)),
            status: saveStatus,
            temporaryId: isPostedOnSave ? null : temporaryId,
            termId: references.term.id,
            transactionNo,
            updatedByUserId: user.id,
          },
        });

        await this.replaceDetails(tx, apvId, companyId, branchUnitId, normalized.currencyCode, normalized.exchangeRate, references.details);
        await this.replaceJournalEntries(
          tx,
          apvId,
          companyId,
          branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          cleanOptional(dto.remarks),
          references.journalEntries,
          saveStatus,
        );

        const saved = await tx.accountsPayableVoucher.findUniqueOrThrow({
          where: { apvId },
          include: AccountsPayableVoucherInclude,
        });

        await this.writeAuditEvent(
          tx,
          user.id,
          companyId,
          saved.apvId,
          saved.transactionNo,
          'UPDATE',
          `Accounts Payable Voucher ${saved.transactionNo} was updated.`,
          saved.status,
        );

        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime.signalApprovalSubmitted(companyId, AccountsPayableVoucherReferenceType, voucher.status);

      return {
        message: 'Accounts payable voucher updated successfully.',
        voucher: (await this.mapVouchersWithAuditUsers([voucher]))[0],
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateAccountsPayableVoucherStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const targetStatus = this.normalizeStatus(dto.status);
    const requiredAction = targetStatus === AccountsPayableVoucherStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const apvId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, apvId);

    if (current.status === targetStatus) {
      return {
        message: 'Accounts payable voucher status is already up to date.',
        voucher: (await this.mapVouchersWithAuditUsers([current]))[0],
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.ensureStatusTransitionAllowed(current.status, targetStatus);

    if (targetStatus === AccountsPayableVoucherStatus.POSTED) {
      this.accountingService.validatePersistedPayload({
        amount: Number(current.amount),
        details: current.details,
        journalEntries: current.journalEntries,
      });
    }

    const voucher = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.accountsPayableVoucher.update({
        where: { apvId },
        data: {
          ...this.getStatusAuditData(targetStatus, user.id),
          status: targetStatus,
          updatedByUserId: user.id,
        },
        include: AccountsPayableVoucherInclude,
      });
      const action = targetStatus === AccountsPayableVoucherStatus.CANCELLED ? 'CANCEL' : 'UPDATE';
      await this.writeAuditEvent(
        tx,
        user.id,
        companyId,
        saved.apvId,
        saved.transactionNo,
        action,
        `Accounts Payable Voucher ${saved.transactionNo} status changed from ${current.status} to ${saved.status}.`,
        saved.status,
      );
      return saved;
    });
    this.realtime.signalApprovalSubmitted(companyId, AccountsPayableVoucherReferenceType, voucher.status);
    const saved = (await this.attachJournalEntries([voucher]))[0];

    return {
      message: 'Accounts payable voucher status updated successfully.',
      voucher: (await this.mapVouchersWithAuditUsers([saved]))[0],
      permissions: this.getPermissions(user, companyId),
    };
  }

  private writeAuditEvent(
    client: PrismaWriteClient,
    actorUserId: number,
    companyId: number,
    recordId: bigint,
    referenceNo: string,
    action: string,
    description: string,
    status: AccountsPayableVoucherStatus,
  ) {
    const auditClient = 'auditLog' in client || 'createAuditLog' in client ? client : this.core;
    return writeAuditEvent(auditClient, {
      actorUserId,
      companyId,
      action,
      entityType: 'AccountsPayableVoucher',
      entityId: recordId.toString(),
      module: 'Accounts Payable Voucher',
      referenceNo,
      description,
      details: { status },
    });
  }

  private buildListWhere(companyId: number, branchUnitId: number, query: GetAccountsPayableVoucherListQueryDto): Prisma.AccountsPayableVoucherWhereInput {
    const search = query.search?.trim();
    const documentDateFrom = query.documentDateFrom ? this.parseDate(query.documentDateFrom, 'documentDateFrom') : undefined;
    const documentDateTo = query.documentDateTo ? this.parseDate(query.documentDateTo, 'documentDateTo') : undefined;
    const searchConditions: Prisma.AccountsPayableVoucherWhereInput[] = [];

    if (query.amountFrom !== undefined && query.amountTo !== undefined && query.amountFrom > query.amountTo) {
      throw new BadRequestException('Amount from cannot be greater than amount to.');
    }

    if (search) {
      const payableType = this.tryNormalizePayableType(search);

      searchConditions.push(
        { transactionNo: { contains: search, mode: 'insensitive' } },
        { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
        { referenceNo: { contains: search, mode: 'insensitive' } },
        { remarks: { contains: search, mode: 'insensitive' } },
      );

      if (payableType) {
        searchConditions.push({ payableType });
      }
    }

    return {
      branchUnitId,
      companyId,
      deletedAt: null,
      ...(query.status ? { status: this.normalizeStatus(query.status) } : {}),
      ...(documentDateFrom || documentDateTo
        ? {
            documentDate: {
              ...(documentDateFrom ? { gte: documentDateFrom } : {}),
              ...(documentDateTo ? { lte: documentDateTo } : {}),
            },
          }
        : {}),
      ...(query.amountFrom !== undefined || query.amountTo !== undefined
        ? {
            amount: {
              ...(query.amountFrom !== undefined ? { gte: query.amountFrom } : {}),
              ...(query.amountTo !== undefined ? { lte: query.amountTo } : {}),
            },
          }
        : {}),
      ...(searchConditions.length > 0 ? { OR: searchConditions } : {}),
    };
  }

  private buildOrderBy(query: GetAccountsPayableVoucherListQueryDto): Prisma.AccountsPayableVoucherOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? 'desc';
    const field = sortBy === 'partyName' ? 'partyNameSnapshot' : sortBy === 'currency' ? 'currencyCode' : sortBy === 'transactionNo' ? 'transactionNo' : sortBy;

    return [{ [field]: sortDirection }, { apvId: 'desc' }];
  }

  private getStatistics(companyId: number, branchUnitId: number) {
    return this.prisma.accountsPayableVoucher
      .groupBy({
        by: ['status'],
        where: {
          branchUnitId,
          companyId,
          deletedAt: null,
        },
        _count: {
          _all: true,
        },
      })
      .then((groups) => {
        const statistics = {
          cancelledVouchers: 0,
          disapprovedVouchers: 0,
          draftVouchers: 0,
          forApprovalVouchers: 0,
          postedVouchers: 0,
          totalVouchers: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalVouchers += count;
          if (group.status === AccountsPayableVoucherStatus.FOR_APPROVAL) statistics.forApprovalVouchers += count;
          if (group.status === AccountsPayableVoucherStatus.CANCELLED) statistics.cancelledVouchers += count;
          if (group.status === AccountsPayableVoucherStatus.POSTED) statistics.postedVouchers += count;
          if (group.status === AccountsPayableVoucherStatus.DISAPPROVED) statistics.disapprovedVouchers += count;
          if (group.status === AccountsPayableVoucherStatus.DRAFT) statistics.draftVouchers += count;
        }

        return statistics;
      });
  }

  private async mapVouchersWithAuditUsers(vouchers: AccountsPayableVoucherWithDetails[]) {
    const userNames = await resolveAuditUserNames(
      this.core,
      vouchers.flatMap((voucher) => [voucher.createdByUserId, voucher.updatedByUserId]),
    );

    return vouchers.map((voucher) => mapAccountsPayableVoucher(voucher, userNames));
  }

  private async findVoucherOrThrow(companyId: number, apvId: bigint, branchUnitId?: number) {
    const voucher = await this.prisma.accountsPayableVoucher.findFirst({
      where: {
        ...(branchUnitId ? { branchUnitId } : {}),
        apvId,
        companyId,
        deletedAt: null,
      },
      include: AccountsPayableVoucherInclude,
    });

    if (!voucher) {
      throw new NotFoundException('Accounts payable voucher not found.');
    }

    return (await this.attachJournalEntries([voucher]))[0];
  }

  private async attachJournalEntries<T extends Prisma.AccountsPayableVoucherGetPayload<{ include: typeof AccountsPayableVoucherInclude }>>(
    vouchers: T[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<Array<T & { journalEntries: AccountsPayableVoucherJournalEntry[] }>> {
    if (vouchers.length === 0) {
      return [];
    }

    const journalEntryHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: {
          in: vouchers.map((voucher) => voucher.apvId),
        },
        referenceType: AccountsPayableVoucherReferenceType,
      },
      include: {
        details: {
          orderBy: {
            lineNumber: 'asc',
          },
        },
      },
      orderBy: [{ referenceId: 'asc' }],
    });
    const journalEntriesByReferenceId = new Map<string, AccountsPayableVoucherJournalEntry[]>();

    for (const header of journalEntryHeaders) {
      const entries = header.details.map((entry) => ({
        ...entry,
        currencyCode: header.currencyCode,
        exchangeRate: header.exchangeRate,
        particulars: entry.particulars ?? header.remarks,
        referenceId: header.referenceId,
        referenceNo: header.referenceNo,
        referenceType: header.referenceType,
      }));

      journalEntriesByReferenceId.set(header.referenceId.toString(), entries);
    }

    return vouchers.map((voucher) => ({
      ...voucher,
      journalEntries: journalEntriesByReferenceId.get(voucher.apvId.toString()) ?? [],
    }));
  }

  private async normalizeVoucherInput(companyId: number, dto: CreateAccountsPayableVoucherDto) {
    const currencyCode = cleanCurrencyCode(dto.currency) ?? (await this.companyCurrencyService.getBaseCurrencyCode(companyId));

    if (!currencyCode) {
      throw new BadRequestException('Currency is required.');
    }

    return {
      amount: roundToDecimal(dto.amount, 2),
      currencyCode,
      documentDate: this.parseDate(dto.documentDate, 'documentDate'),
      supplierInvoiceDate: dto.supplierInvoiceDate ? this.parseDate(dto.supplierInvoiceDate, 'supplierInvoiceDate') : null,
      exchangeRate: Number(dto.exchangeRate),
      payableType: this.normalizePayableType(dto.payableType),
    };
  }

  private async resolveVoucherReferences(
    tx: PrismaWriteClient,
    companyId: number,
    dto: CreateAccountsPayableVoucherDto,
    currentApvId?: bigint,
  ): Promise<ResolvedVoucherReferences> {
    const referencedPurchaseOrderNumbers = [...(dto.referenceNo ?? '').split(/[;,]/), ...dto.details.map((detail) => detail.referenceNo ?? '')]
      .flatMap((reference) => reference.split(/[;,]/))
      .map((reference) => reference.trim())
      .filter(Boolean);
    let referencedPurchaseOrders: Array<{
      id: bigint;
      transNo: string;
      status: PurchaseOrderStatus;
      entries: Array<{ id: bigint; netAmount: Prisma.Decimal }>;
    }> = [];
    if (referencedPurchaseOrderNumbers.length > 0) {
      referencedPurchaseOrders = await tx.purchaseOrder.findMany({
        where: {
          companyId,
          deletedAt: null,
          OR: referencedPurchaseOrderNumbers.map((reference) => ({
            transNo: { equals: stripPurchaseOrderReference(reference), mode: 'insensitive' as const },
          })),
        },
        select: { id: true, transNo: true, status: true, entries: { select: { id: true, netAmount: true } } },
      });
      if (referencedPurchaseOrders.some((order) => order.status !== PurchaseOrderStatus.POSTED)) {
        throw new BadRequestException('Approve the purchase order before copying it to an AP voucher.');
      }
      await this.validatePurchaseOrderBilling(tx, companyId, dto.details, referencedPurchaseOrders, currentApvId);
    }

    const purchaseOrderId = await this.resolveSourcePurchaseOrderId(tx, companyId, dto.purchaseOrderId, referencedPurchaseOrders);
    const purchaseOrderEntryIds = new Set(referencedPurchaseOrders.flatMap((order) => order.entries.map((entry) => entry.id.toString())));

    const [party, term, creditAccount, responsibilityCenter] = await Promise.all([
      this.resolveParty(tx, companyId, { partyCode: dto.partyCode, partyId: dto.partyId, required: true }),
      this.resolveTerm(tx, companyId, dto.termId),
      this.resolvePostingAccount(tx, companyId, {
        accountCode: dto.creditAccountCode,
        accountId: dto.creditAccountId,
        label: 'Credit account',
      }),
      this.resolveResponsibilityCenter(tx, companyId, {
        financialType: ResponsibilityCenterFinancialType.COST_CENTER,
        label: 'Header cost center',
        responsibilityCenter: dto.responsibilityCenter,
        responsibilityCenterId: dto.responsibilityCenterId,
      }),
    ]);

    if (!party) {
      throw new BadRequestException('Party is required.');
    }
    const details: ResolvedDetailLine[] = [];
    const journalEntries: ResolvedJournalEntry[] = [];
    const detailLineNumbers = new Set<number>();
    const journalLineNumbers = new Set<number>();

    for (const input of dto.details) {
      if (detailLineNumbers.has(input.lineNumber)) {
        throw new BadRequestException(`Duplicate APV detail line number: ${input.lineNumber}.`);
      }

      detailLineNumbers.add(input.lineNumber);
      const purchaseOrderEntryId = cleanOptional(input.purchaseOrderEntryId);
      if (purchaseOrderEntryId && !purchaseOrderEntryIds.has(purchaseOrderEntryId)) {
        throw new BadRequestException(`Detail line ${input.lineNumber} is linked to a purchase order line that is not on the referenced purchase order.`);
      }
      details.push({
        input,
        purchaseOrderEntryId: purchaseOrderEntryId ? BigInt(purchaseOrderEntryId) : null,
        expenseAccount: await this.resolvePostingAccount(tx, companyId, {
          accountCode: input.expenseAccountCode,
          accountId: input.expenseAccountId,
          label: `Detail line ${input.lineNumber} expense account`,
        }),
        party:
          input.partyId || input.partyCode
            ? await this.resolveParty(tx, companyId, { partyCode: input.partyCode, partyId: input.partyId, required: false })
            : null,
        responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
          label: `Detail line ${input.lineNumber} responsibility center`,
          responsibilityCenter: input.responsibilityCenter,
          responsibilityCenterId: input.responsibilityCenterId,
        }),
      });
    }

    for (const input of dto.journalEntries) {
      if (journalLineNumbers.has(input.lineNumber)) {
        throw new BadRequestException(`Duplicate APV journal line number: ${input.lineNumber}.`);
      }

      journalLineNumbers.add(input.lineNumber);
      journalEntries.push({
        input,
        account: await this.resolvePostingAccount(tx, companyId, {
          accountCode: input.accountCode,
          accountId: input.accountId,
          label: `Journal line ${input.lineNumber} account`,
        }),
        responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
          label: `Journal line ${input.lineNumber} responsibility center`,
          responsibilityCenter: input.responsibilityCenter,
          responsibilityCenterId: input.responsibilityCenterId,
        }),
      });
    }

    return {
      creditAccount,
      details,
      journalEntries,
      party,
      purchaseOrderId,
      responsibilityCenter,
      term,
    };
  }

  /** The copied Purchase Order: the id sent by Copy From, else the only purchase order the voucher references. */
  private async resolveSourcePurchaseOrderId(
    tx: PrismaWriteClient,
    companyId: number,
    requestedPurchaseOrderId: string | null | undefined,
    referencedPurchaseOrders: Array<{ id: bigint }>,
  ) {
    const requested = cleanOptional(requestedPurchaseOrderId);
    if (requested) {
      const purchaseOrderId = parsePositiveBigIntId(requested, 'purchaseOrderId');
      const order = await tx.purchaseOrder.findFirst({ where: { companyId, deletedAt: null, id: purchaseOrderId }, select: { id: true, status: true } });
      if (!order) {
        throw new BadRequestException('The copied purchase order was not found.');
      }
      if (order.status !== PurchaseOrderStatus.POSTED) {
        throw new BadRequestException('Approve the purchase order before copying it to an AP voucher.');
      }
      return order.id;
    }
    return referencedPurchaseOrders.length === 1 ? referencedPurchaseOrders[0].id : null;
  }

  private async ensureUniqueSupplierInvoice(
    tx: Prisma.TransactionClient,
    companyId: number,
    partyId: bigint,
    supplierInvoiceNo?: string | null,
    currentApvId?: bigint,
  ) {
    const invoiceNo = cleanOptional(supplierInvoiceNo);
    if (!invoiceNo) return;

    const lockKey = `APV-INVOICE:${companyId}:${partyId}:${invoiceNo.toLocaleUpperCase()}`;
    // Return a boolean scalar so Prisma doesn't deserialize PostgreSQL's void lock result.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey})) IS NULL AS acquired`;
    const duplicate = await tx.accountsPayableVoucher.findFirst({
      where: {
        companyId,
        partyId,
        supplierInvoiceNo: { equals: invoiceNo, mode: 'insensitive' },
        status: { notIn: [AccountsPayableVoucherStatus.CANCELLED, AccountsPayableVoucherStatus.DISAPPROVED] },
        deletedAt: null,
        ...(currentApvId ? { apvId: { not: currentApvId } } : {}),
      },
      select: { transactionNo: true },
    });

    if (duplicate) {
      throw new ConflictException(`Supplier invoice ${invoiceNo} is already recorded for this supplier on APV ${duplicate.transactionNo}.`);
    }
  }

  private async validatePurchaseOrderBilling(
    tx: PrismaWriteClient,
    companyId: number,
    details: AccountsPayableVoucherDetailsDto[],
    purchaseOrders: Array<{ transNo: string; status: PurchaseOrderStatus; entries: Array<{ netAmount: Prisma.Decimal }> }>,
    currentApvId?: bigint,
  ) {
    if (purchaseOrders.length === 0) return;

    const sortedOrders = [...purchaseOrders].sort((left, right) => left.transNo.localeCompare(right.transNo));
    for (const order of sortedOrders) {
      const lockKey = `APV-PO-BILLING:${companyId}:${order.transNo.toLocaleUpperCase()}`;
      // Return a boolean scalar so Prisma doesn't deserialize PostgreSQL's void lock result.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey})) IS NULL AS acquired`;
    }

    const orderNumbers = new Set(purchaseOrders.map((order) => normalizeReference(order.transNo)));
    const activeBills = await tx.accountsPayableVoucher.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { notIn: [AccountsPayableVoucherStatus.CANCELLED, AccountsPayableVoucherStatus.DISAPPROVED] },
        ...(currentApvId ? { apvId: { not: currentApvId } } : {}),
        OR: [
          ...purchaseOrders.map((order) => ({ referenceNo: { equals: order.transNo, mode: 'insensitive' as const } })),
          { details: { some: { OR: purchaseOrders.map((order) => ({ referenceNo: { equals: order.transNo, mode: 'insensitive' as const } })) } } },
        ],
      },
      select: { amount: true, referenceNo: true, details: { select: { referenceNo: true, totalAmountDue: true } } },
    });

    const requestedByOrder = new Map<string, number>();
    let detailsContainPurchaseOrderReferences = false;
    for (const detail of details) {
      const reference = normalizeReference(detail.referenceNo ?? '');
      if (reference && orderNumbers.has(reference)) {
        detailsContainPurchaseOrderReferences = true;
        requestedByOrder.set(reference, (requestedByOrder.get(reference) ?? 0) + Number(detail.totalAmountDue || 0));
      }
    }
    if (!detailsContainPurchaseOrderReferences && purchaseOrders.length === 1) {
      requestedByOrder.set(
        normalizeReference(purchaseOrders[0].transNo),
        details.reduce((sum, detail) => sum + Number(detail.totalAmountDue || 0), 0),
      );
    }

    const billedByOrder = new Map<string, number>();
    for (const bill of activeBills) {
      let hasDetailReference = false;
      for (const detail of bill.details) {
        const reference = normalizeReference(detail.referenceNo ?? '');
        if (reference && orderNumbers.has(reference)) {
          hasDetailReference = true;
          billedByOrder.set(reference, (billedByOrder.get(reference) ?? 0) + Number(detail.totalAmountDue));
        }
      }
      if (!hasDetailReference && bill.referenceNo) {
        const references = bill.referenceNo
          .split(/[;,]/)
          .map(normalizeReference)
          .filter((reference) => orderNumbers.has(reference));
        const fallbackAmount = Number(bill.amount) / Math.max(1, references.length);
        references.forEach((reference) => billedByOrder.set(reference, (billedByOrder.get(reference) ?? 0) + fallbackAmount));
      }
    }

    for (const order of purchaseOrders) {
      const key = normalizeReference(order.transNo);
      const poTotal = roundToDecimal(
        order.entries.reduce((sum, entry) => sum + Number(entry.netAmount), 0),
        2,
      );
      const billed = roundToDecimal(billedByOrder.get(key) ?? 0, 2);
      const requested = roundToDecimal(requestedByOrder.get(key) ?? 0, 2);
      if (requested > poTotal - billed + 0.01) {
        const remaining = Math.max(0, roundToDecimal(poTotal - billed, 2));
        throw new BadRequestException(`AP voucher amount for PO ${order.transNo} exceeds the remaining billable balance of ${remaining.toFixed(2)}.`);
      }
    }
  }

  private async replaceDetails(
    tx: Prisma.TransactionClient,
    apvId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    details: ResolvedDetailLine[],
  ) {
    await tx.accountsPayableVoucherDetails.deleteMany({ where: { apvId } });
    await tx.accountsPayableVoucherDetails.createMany({
      data: details.map(({ expenseAccount, input, party, purchaseOrderEntryId, responsibilityCenter }) => ({
        purchaseOrderEntryId,
        amount: roundToDecimal(input.amount, 2),
        grossAmount: roundToDecimal(input.grossAmount ?? input.amount, 2),
        branchUnitId,
        companyId,
        currencyCode,
        atc: cleanOptional(input.atc),
        atcAmount: roundToDecimal(input.atcAmount, 2),
        atcTreatment: input.atcTreatment ?? 'None',
        atcPercent: roundToDecimal(input.atcPercent, 4),
        exchangeRate,
        expenseAccountCodeSnapshot: expenseAccount.accountCode,
        expenseAccountId: expenseAccount.id,
        expenseTypeSnapshot: input.expenseType.trim() || expenseAccount.accountTitle,
        lineNumber: input.lineNumber,
        netAmount: roundToDecimal(input.netAmount, 2),
        particulars: cleanOptional(input.particulars),
        partyCodeSnapshot: party?.partyCodeNo ?? cleanOptional(input.partyCode),
        partyId: party?.id ?? null,
        partyNameSnapshot: party ? this.getPartyName(party, input.partyName) : cleanOptional(input.partyName),
        referenceNo: cleanOptional(input.referenceNo),
        responsibilityCenterId: responsibilityCenter?.id ?? null,
        responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(input.responsibilityCenter),
        totalAmountDue: roundToDecimal(input.totalAmountDue, 2),
        vat: cleanOptional(input.vat),
        vatAmount: roundToDecimal(input.vatAmount, 2),
        vatPercent: roundToDecimal(input.vatPercent, 4),
        apvId,
      })),
    });
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    apvId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    remarks: string | null,
    journalEntries: ResolvedJournalEntry[],
    status: AccountsPayableVoucherStatus,
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        referenceId: apvId,
        referenceType: AccountsPayableVoucherReferenceType,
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
        remarks: remarks,
        referenceId: apvId,
        referenceNo: cleanOptional(journalEntries[0]?.input.refNo),
        referenceType: AccountsPayableVoucherReferenceType,
        status: this.getJournalEntryStatus(status),
        totalCredit: totals.credit,
        totalDebit: totals.debit,
        transactionDate: new Date(),
        details: {
          create: journalEntries.map(({ account, input, responsibilityCenter }) => ({
            accountCodeSnapshot: account.accountCode,
            accountId: account.id,
            accountTitleSnapshot: account.accountTitle,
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
    {
      branchUnitId,
      companyId,
      requestedTransactionNo,
    }: {
      branchUnitId: number;
      companyId: number;
      requestedTransactionNo?: string | null;
    },
  ) {
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: AccountsPayableVoucherModuleCode,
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
      excludedVoucherId,
      requestedTransactionNo,
    }: {
      branchUnitId: number;
      companyId: number;
      currentTransactionNo: string;
      excludedVoucherId: bigint;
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
        moduleCode: AccountsPayableVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) {
      throw new BadRequestException('APV transaction number is auto-generated for this branch and cannot be changed manually.');
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: AccountsPayableVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );

    await this.ensureTransactionNoAvailable(tx, companyId, branchUnitId, nextTransactionNo, excludedVoucherId, sequenceScope.scope);
    return nextTransactionNo;
  }

  private async resolvePostingAccount(
    tx: PrismaWriteClient,
    companyId: number,
    {
      accountCode,
      accountId,
      label,
    }: {
      accountCode?: string | null;
      accountId?: string | null;
      label: string;
    },
  ) {
    const parsedAccountId = parseOptionalPositiveBigIntId(accountId, `${label} ID`);
    const normalizedCode = cleanOptional(accountCode);

    if (!parsedAccountId && !normalizedCode) {
      throw new BadRequestException(`${label} is required.`);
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
      throw new BadRequestException(`${label} must be an active company posting account.`);
    }

    return account;
  }

  private async resolveParty(
    tx: PrismaWriteClient,
    companyId: number,
    {
      partyCode,
      partyId,
      required,
    }: {
      partyCode?: string | null;
      partyId?: string | null;
      required: boolean;
    },
  ) {
    const parsedPartyId = parseOptionalPositiveBigIntId(partyId, 'partyId');
    const normalizedCode = cleanOptional(partyCode);

    if (!parsedPartyId && !normalizedCode) {
      if (required) {
        throw new BadRequestException('Party is required.');
      }

      return null;
    }

    const party = await tx.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        ...(parsedPartyId ? { id: parsedPartyId } : { partyCodeNo: { equals: normalizedCode ?? '', mode: 'insensitive' } }),
      },
      include: {
        addresses: true,
      },
    });

    if (!party) {
      throw new BadRequestException('Party must reference an active company party.');
    }

    if (!party.partyTypes.some((partyType) => PayablePartyTypes.has(partyType))) {
      throw new BadRequestException('Party must be a vendor or employee for APV.');
    }

    return party;
  }

  private async resolveTerm(tx: PrismaWriteClient, companyId: number, termId: string) {
    const parsedTermId = parseOptionalPositiveBigIntId(termId, 'termId');

    if (!parsedTermId) {
      throw new BadRequestException('Terms are required.');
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
    {
      label,
      financialType,
      responsibilityCenter,
      responsibilityCenterId,
    }: {
      label: string;
      financialType?: ResponsibilityCenterFinancialType;
      responsibilityCenter?: string | null;
      responsibilityCenterId?: string | null;
    },
  ) {
    const parsedResponsibilityCenterId = parseOptionalPositiveBigIntId(responsibilityCenterId, `${label} ID`);
    const normalizedName = cleanOptional(responsibilityCenter);

    if (!parsedResponsibilityCenterId && !normalizedName) {
      return null;
    }

    const activeCompanyCenterFilter = {
      companyId,
      deletedAt: null,
      status: ResponsibilityCenterStatus.ACTIVE,
      ...(financialType ? { financialType } : {}),
    };
    let center = parsedResponsibilityCenterId
      ? await tx.responsibilityCenter.findFirst({
          where: { ...activeCompanyCenterFilter, id: parsedResponsibilityCenterId },
        })
      : null;

    // Imported/copied transactions can carry a stale center ID while still
    // retaining the center's name. Resolve that name within this active company
    // rather than rejecting an otherwise valid header selection.
    if (!center && normalizedName) {
      center = await tx.responsibilityCenter.findFirst({
        where: {
          ...activeCompanyCenterFilter,
          OR: [{ code: { equals: normalizedName, mode: 'insensitive' } }, { name: { equals: normalizedName, mode: 'insensitive' } }],
        },
      });
    }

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
    excludedVoucherId?: bigint,
    scope: 'all' | 'branch' = 'branch',
  ) {
    const existing = await tx.accountsPayableVoucher.findFirst({
      where: {
        ...(scope === 'branch' ? { branchUnitId } : {}),
        apvId: excludedVoucherId ? { not: excludedVoucherId } : undefined,
        companyId,
        deletedAt: null,
        transactionNo: { equals: transactionNo, mode: 'insensitive' },
      },
      select: { apvId: true },
    });

    if (existing) {
      throw new ConflictException('An AP voucher with this transaction number already exists for this branch.');
    }
  }

  private isTransactionNoIssued(tx: PrismaWriteClient, companyId: number, branchUnitId: number, transactionNo: string, scope: 'all' | 'branch' = 'branch') {
    return tx.accountsPayableVoucher
      .findFirst({
        where: {
          ...(scope === 'branch' ? { branchUnitId } : {}),
          companyId,
          transactionNo: { equals: transactionNo, mode: 'insensitive' },
        },
        select: { apvId: true },
      })
      .then(Boolean);
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number | null) {
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
        type: {
          in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE],
        },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
      },
    });

    if (!branch) {
      throw new BadRequestException('Select an active branch.');
    }

    return branch.id;
  }

  private ensureStatusTransitionAllowed(currentStatus: AccountsPayableVoucherStatus, targetStatus: AccountsPayableVoucherStatus) {
    const allowedStatuses: Record<AccountsPayableVoucherStatus, AccountsPayableVoucherStatus[]> = {
      [AccountsPayableVoucherStatus.FOR_APPROVAL]: [AccountsPayableVoucherStatus.DRAFT, AccountsPayableVoucherStatus.POSTED],
      [AccountsPayableVoucherStatus.CANCELLED]: [AccountsPayableVoucherStatus.DRAFT],
      [AccountsPayableVoucherStatus.CLOSED]: [],
      [AccountsPayableVoucherStatus.POSTED]: [AccountsPayableVoucherStatus.FOR_APPROVAL, AccountsPayableVoucherStatus.CLOSED],
      [AccountsPayableVoucherStatus.DISAPPROVED]: [AccountsPayableVoucherStatus.DRAFT],
      [AccountsPayableVoucherStatus.DRAFT]: [
        AccountsPayableVoucherStatus.FOR_APPROVAL,
        AccountsPayableVoucherStatus.CANCELLED,
        AccountsPayableVoucherStatus.DISAPPROVED,
      ],
    };

    if (!allowedStatuses[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move APV from ${currentStatus} to ${targetStatus}.`);
    }
  }

  /** For Approval when the APV approval rule matching the amount has approvers (same lookup as the approval inbox); otherwise the voucher posts on save. */
  private async resolveSaveStatus(companyId: number, amount: Prisma.Decimal.Value) {
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, AccountsPayableVoucherModuleCode, amount);
    return path.length ? AccountsPayableVoucherStatus.FOR_APPROVAL : AccountsPayableVoucherStatus.POSTED;
  }

  private getStatusAuditData(targetStatus: AccountsPayableVoucherStatus, userId: number): Prisma.AccountsPayableVoucherUncheckedUpdateInput {
    const now = new Date();

    if (targetStatus === AccountsPayableVoucherStatus.FOR_APPROVAL) {
      return {
        approvedAt: null,
        approvedByUserId: null,
        cancelledAt: null,
        cancelledByUserId: null,
        closedAt: null,
        closedByUserId: null,
        disapprovedAt: null,
        disapprovedByUserId: null,
      };
    }

    if (targetStatus === AccountsPayableVoucherStatus.DISAPPROVED) {
      return {
        approvedAt: null,
        approvedByUserId: null,
        cancelledAt: null,
        cancelledByUserId: null,
        closedAt: null,
        closedByUserId: null,
        disapprovedAt: now,
        disapprovedByUserId: userId,
      };
    }

    if (targetStatus === AccountsPayableVoucherStatus.CANCELLED) {
      return {
        approvedAt: null,
        approvedByUserId: null,
        cancelledAt: now,
        cancelledByUserId: userId,
        closedAt: null,
        closedByUserId: null,
        disapprovedAt: null,
        disapprovedByUserId: null,
      };
    }

    if (targetStatus === AccountsPayableVoucherStatus.POSTED) {
      return {
        approvedAt: now,
        approvedByUserId: userId,
        cancelledAt: null,
        cancelledByUserId: null,
        closedAt: null,
        closedByUserId: null,
        disapprovedAt: null,
        disapprovedByUserId: null,
      };
    }

    if (targetStatus === AccountsPayableVoucherStatus.CLOSED) {
      return {
        closedAt: now,
        closedByUserId: userId,
      };
    }

    return {
      approvedAt: null,
      approvedByUserId: null,
      cancelledAt: null,
      cancelledByUserId: null,
      closedAt: null,
      closedByUserId: null,
      disapprovedAt: null,
      disapprovedByUserId: null,
    };
  }

  private normalizeStatus(status: string) {
    const normalized = status
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    const legacyNormalized = normalized === 'APPROVED' ? 'POSTED' : normalized;

    if (!Object.values(AccountsPayableVoucherStatus).includes(legacyNormalized as AccountsPayableVoucherStatus)) {
      throw new BadRequestException('Invalid APV status.');
    }

    return legacyNormalized as AccountsPayableVoucherStatus;
  }

  private getJournalEntryStatus(status: AccountsPayableVoucherStatus) {
    if (status === AccountsPayableVoucherStatus.FOR_APPROVAL) {
      return 'For Approval';
    }

    if (status === AccountsPayableVoucherStatus.POSTED) {
      return 'Posted';
    }

    return status.toLowerCase().replace(/(^|_)([a-z])/g, (_, prefix: string, letter: string) => `${prefix ? ' ' : ''}${letter.toUpperCase()}`);
  }

  private normalizePayableType(payableType: string) {
    const normalized = payableType
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (!Object.values(AccountsPayableVoucherPayableType).includes(normalized as AccountsPayableVoucherPayableType)) {
      throw new BadRequestException('Invalid APV payable type.');
    }

    return normalized as AccountsPayableVoucherPayableType;
  }

  private tryNormalizePayableType(payableType: string) {
    try {
      return this.normalizePayableType(payableType);
    } catch {
      return null;
    }
  }

  private parseDate(value: string, label: string) {
    const date = new Date(`${value}T00:00:00.000Z`);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${label} must be a valid date.`);
    }

    return date;
  }

  private calculateDueDate(baseDate: Date, term: Term) {
    const dueDate = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
    const period = Math.max(0, term.period);

    if (term.dateMode === TermDateMode.MONTH || term.dateMode === TermDateMode.YEAR) {
      const monthsToAdd = term.dateMode === TermDateMode.YEAR ? period * 12 : period;
      const day = dueDate.getUTCDate();
      dueDate.setUTCDate(1);
      dueDate.setUTCMonth(dueDate.getUTCMonth() + monthsToAdd);
      const lastDay = new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth() + 1, 0)).getUTCDate();
      dueDate.setUTCDate(Math.min(day, lastDay));
      return dueDate;
    }

    dueDate.setUTCDate(dueDate.getUTCDate() + period);
    return dueDate;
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

  private getActiveCompanyId(user: AuthUser) {
    if (!user.companyId) {
      throw new BadRequestException('Select an active company first.');
    }

    return user.companyId;
  }

  private async ensureCompanyAccess(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const membership = await this.core.findUniqueMembership({
      where: {
        userId_companyId: {
          userId: user.id,
          companyId,
        },
      },
      select: { status: true },
    });

    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new NotFoundException('Company not found.');
    }
  }

  private ensureCan(user: AuthUser, companyId: number, action: PermissionAction) {
    if (this.hasReservedRoleAccess(user, companyId)) {
      return;
    }

    if (user.companyId === companyId && user.permissions.includes(`${AccountsPayableVoucherModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage accounts payable vouchers.');
  }

  private getPermissions(user: AuthUser, companyId: number) {
    return {
      canApprove: this.can(user, companyId, PermissionAction.UPDATE),
      canCancel: this.can(user, companyId, PermissionAction.CANCEL),
      canClose: this.can(user, companyId, PermissionAction.UPDATE),
      canCreate: this.can(user, companyId, PermissionAction.CREATE),
      canDisapprove: this.can(user, companyId, PermissionAction.UPDATE),
      canExport: this.can(user, companyId, PermissionAction.EXPORT),
      canUpdate: this.can(user, companyId, PermissionAction.UPDATE),
      canView: this.can(user, companyId, PermissionAction.VIEW),
    };
  }

  private can(user: AuthUser, companyId: number, action: PermissionAction) {
    if (this.hasReservedRoleAccess(user, companyId)) {
      return true;
    }

    return user.companyId === companyId && user.permissions.includes(`${AccountsPayableVoucherModuleCode}:${action}`);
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
      throw new ConflictException('An AP voucher with this transaction number already exists for this branch.');
    }
  }
}

function roundToDecimal(value: number, decimalPlaces: number) {
  const multiplier = 10 ** decimalPlaces;

  return Math.round(Number(value || 0) * multiplier) / multiplier;
}

function stripPurchaseOrderReference(value: string) {
  return value.replace(/^PO\s*:/i, '').trim();
}

function normalizeReference(value: string) {
  return stripPurchaseOrderReference(value).toLocaleLowerCase();
}
