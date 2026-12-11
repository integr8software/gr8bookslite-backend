import { resolveCashAdvanceReleaseAccount } from '../cash-advance/copy-from/cash-advance-release-account';
import {
  parsePaymentVoucherLineSource,
  pickPaymentVoucherLineSource,
  resolvePaymentVoucherSourceLinks,
  resolvePaymentVoucherSourceModule,
  type PaymentVoucherSourceModule,
} from './payment-voucher-source';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { resolveCashVoucherPaymentType } from './payment-voucher-payment-type.util';
import { RequestForPaymentCopySourceService, toPaymentVoucherCopiedLines } from '../request-for-payment/copy-from/request-for-payment-copy-source.service';
import { toStoredSourceLines } from './voucher-line-consumption.util';
import { RfpReservingCashVoucherStatuses } from '../request-for-payment/utils/request-for-payment-balance.util';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import {
  CashVoucherStatus,
  ChartAccount,
  ChartAccountStatus,
  ChartAccountType,
  Party,
  PartyAddress,
  PartyStatus,
  Prisma,
  ProjectMaintenance,
  DefaultAccount,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
} from '#gr8neo/prisma/books';
import { getJournalApprovalAmount, resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { FundLifecycleSyncService } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { assertBankCheckNumbersAvailable } from '../../maintenance/bank-masterfile/bank-masterfile.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTaxId } from '../../../common/utils/tax.util';
import { AccountsPayableVoucherCopySourceService } from '../../accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service';
import { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { AdvanceToSupplierCopySourceService } from '../advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service';
import { CashAdvanceCopySourceService } from '../cash-advance/copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from '../cash-advance/cash-advance-settlement.service';
import { CashAdvanceSettlementDocumentPurpose } from '#gr8neo/prisma/books';
import { PettyCashReplenishmentCopySourceService } from '../petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service';
import { RevolvingFundReplenishmentCopySourceService } from '../revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CashVoucherDetailDto } from './dto/cash-voucher-detail.dto';
import { CreateCashVoucherDto } from './dto/create-cash-voucher.dto';
import { GetCashVoucherListQueryDto } from './dto/get-cash-voucher-list-query.dto';
import { JournalEntryDto } from './dto/journal-entry.dto';
import { UpdateCashVoucherDto } from './dto/update-cash-voucher.dto';
import { UpdateCashVoucherStatusDto } from './dto/update-cash-voucher-status.dto';
import { mapCashVoucher } from './mappers/cash-voucher.mapper';
import { CashVoucherInclude } from './prisma/cash-voucher.include';
import { CashVoucherAccountingService, CashVoucherReferenceType, isSourceDetailRow } from './services/cash-voucher-accounting.service';
import { ClearedCashRelease } from './utils/cash-voucher-cash-release.util';
export const CashVoucherModuleCode = 'CV';
import type { CashVoucherJournalEntry, CashVoucherWithDetails } from './types/cash-voucher-with-details.type';
import { roundCurrency } from './utils/cash-voucher-totals.util';
import { allocateJournalEntryNumber } from '../../../common/utils/journal-entry-number.util';

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;
type PartyWithAddresses = Party & { addresses: PartyAddress[] };

type ResolvedVoucherReferences = {
  creditAccount: ChartAccount | null;
  details: ResolvedDetailLine[];
  journalEntries: ResolvedJournalEntry[];
  party: PartyWithAddresses | null;
  project: ProjectMaintenance | null;
};

type ResolvedDetailLine = {
  account: ChartAccount | null;
  input: CashVoucherDetailDto;
  party: PartyWithAddresses | null;
  responsibilityCenter: ResponsibilityCenter | null;
  disbursementType: DefaultAccount | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount;
  input: JournalEntryDto;
  party: PartyWithAddresses | null;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class CashVoucherService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly accountingService: CashVoucherAccountingService,
    private readonly accountsPayableVoucherCopySourceService: AccountsPayableVoucherCopySourceService,
    private readonly advanceToSupplierCopySourceService: AdvanceToSupplierCopySourceService,
    private readonly cashAdvanceCopySourceService: CashAdvanceCopySourceService,
    private readonly cashAdvanceSettlementService: CashAdvanceSettlementService,
    private readonly journalVoucherCopySourceService: JournalVoucherCopySourceService,
    private readonly pettyCashReplenishmentCopySourceService: PettyCashReplenishmentCopySourceService,
    private readonly revolvingFundReplenishmentCopySourceService: RevolvingFundReplenishmentCopySourceService,
    private readonly requestForPaymentCopySourceService: RequestForPaymentCopySourceService,
    private readonly fundLifecycle: FundLifecycleSyncService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetCashVoucherListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, branchUnitId, query);
    const orderBy = this.buildOrderBy(query);

    const [records, total, statistics] = await Promise.all([
      this.prisma.cashVoucher.findMany({
        where,
        include: CashVoucherInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.cashVoucher.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);

    const vouchersWithJournal = await this.attachJournalEntries(records);
    const mapped = await this.mapWithAuditUsers(vouchersWithJournal);

    const pagination = {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
    const permissions = this.getPermissions(user, companyId);

    return {
      data: mapped,
      vouchers: mapped,
      meta: pagination,
      pagination,
      statistics,
      permissions,
    };
  }

  async findOne(user: AuthUser, id: string, requestedBranchUnitId?: number) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = requestedBranchUnitId ? await this.resolveBranchUnitId(companyId, requestedBranchUnitId) : undefined;
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id), branchUnitId);
    const mapped = (await this.mapWithAuditUsers([voucher]))[0];
    const permissions = this.getPermissions(user, companyId);

    return {
      data: mapped,
      voucher: mapped,
      permissions,
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id));
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: CashVoucherModuleCode,
        referenceNo: voucher.transactionNo,
        record: voucher,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const voucherId = parsePositiveBigIntId(id);
    await this.findVoucherOrThrow(companyId, voucherId);
    return getAuditTrail(this.core, {
      companyId,
      entityType: 'CashVoucher',
      entityId: voucherId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id));
    await this.writeAuditEvent(
      user,
      companyId,
      voucher.id,
      voucher.transactionNo,
      'VIEW',
      `Cash Voucher ${voucher.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: voucher.status },
    );

    return { message: 'Cash voucher view recorded.' };
  }

  async getDefaultAccounts(user: AuthUser) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);

    const mappedAccount = await this.prisma.companyAccountMapping.findFirst({
      where: {
        companyId,
        moduleCode: CashVoucherModuleCode,
        accountRole: { in: ['DEFAULT_CASH_CREDIT', 'CASH_ON_HAND', 'CREDIT_ACCOUNT'] },
        chartAccount: {
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          isPostingAccount: true,
        },
      },
      include: {
        chartAccount: true,
      },
    });

    if (mappedAccount?.chartAccount) {
      const defaultCashAccount = {
        accountId: mappedAccount.chartAccount.id.toString(),
        accountCode: mappedAccount.chartAccount.accountCode,
        accountTitle: mappedAccount.chartAccount.accountTitle,
      };
      return {
        defaultCashAccount,
        creditAccount: defaultCashAccount,
      };
    }

    let account = await this.prisma.chartAccount.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
        isPostingAccount: true,
        OR: [
          { accountTitle: { equals: 'Cash on Hand', mode: 'insensitive' } },
          { accountTitle: { equals: 'Cash in Hand', mode: 'insensitive' } },
          { accountCode: '1010101001' },
          { accountTitle: { contains: 'Cash on Hand', mode: 'insensitive' } },
        ],
      },
      orderBy: [{ accountCode: 'asc' }, { id: 'asc' }],
    });

    if (!account) {
      account = await this.prisma.chartAccount.findFirst({
        where: {
          companyId,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          isPostingAccount: true,
          accountCode: { startsWith: '10101' },
        },
        orderBy: [{ accountCode: 'asc' }, { id: 'asc' }],
      });
    }

    if (!account) {
      throw new NotFoundException('Default Cash on Hand account not found in Chart of Accounts.');
    }

    const defaultCashAccount = {
      accountId: account.id.toString(),
      accountCode: account.accountCode,
      accountTitle: account.accountTitle,
    };

    return {
      defaultCashAccount,
      creditAccount: defaultCashAccount,
    };
  }

  async create(user: AuthUser, dto: CreateCashVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(
      companyId,
      dto.status || CashVoucherStatus.DRAFT,
      this.getApprovalAmount(dto.journalEntries, normalized.amount),
    );
    const temporaryTransactionNo =
      targetStatus === CashVoucherStatus.DRAFT
        ? await generateTemporaryTransactionNumberForCompanyBranch(
            this.prisma,
            { branchUnitId, companyId, moduleCode: CashVoucherModuleCode },
            this.core.numberingReferences(),
          )
        : null;
    const lineSources = (dto.details ?? []).map(parsePaymentVoucherLineSource);
    const cashAdvanceReimbursementId = parseOptionalPositiveBigIntId(dto.cashAdvanceReimbursementId);
    const fundId = parseOptionalPositiveBigIntId(dto.fundId);
    const sourceModule = resolvePaymentVoucherSourceModule(lineSources, cashAdvanceReimbursementId, fundId);
    const details = this.normalizeAccountsPayableVoucherCopiedDetails(dto.details ?? [], normalized.amount, sourceModule);
    const effectiveDto = { ...dto, details };

    if (this.requiresSubmissionValidation(targetStatus)) {
      this.validateSubmittedHeader(effectiveDto);
      this.accountingService.validateSubmittedPayload({
        currencyCode: normalized.currencyCode,
        details,
        exchangeRate: normalized.exchangeRate,
        journalEntries: effectiveDto.journalEntries,
        voucherAmount: normalized.amount,
      });
    }

    try {
      const voucher = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveVoucherReferences(tx, companyId, effectiveDto, {
          requireDetailAccounts: this.requiresSubmissionValidation(targetStatus),
        });
        if (references.creditAccount && effectiveDto.details?.some((detail) => detail.checkNo?.trim())) {
          const bank = await tx.bankAccount.findFirst({ where: { companyId, coaId: references.creditAccount.id }, select: { id: true } });
          if (bank)
            await assertBankCheckNumbersAvailable(tx, {
              companyId,
              bankId: bank.id,
              checkNumbers: effectiveDto.details.map((detail) => detail.checkNo ?? ''),
              document: 'CV',
            });
        }
        const requestedTransactionNo = effectiveDto.voucherNo || effectiveDto.transactionNo;
        const transactionNo = temporaryTransactionNo
          ? await this.resolveUnissuedTransactionNumber(tx, { branchUnitId, companyId, requestedTransactionNo, temporaryTransactionNo })
          : await this.resolveTransactionNumberForCreate(tx, { branchUnitId, companyId, requestedTransactionNo });
        await this.accountsPayableVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'cash-voucher',
        });
        await this.advanceToSupplierCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'cash-voucher',
        });
        const cashAdvanceReleaseConfirmations = await this.cashAdvanceCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'cash-voucher',
          releaseConfirmation: dto.cashAdvanceReleaseConfirmation,
        });
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          target: 'cash-voucher',
        });
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'cash-voucher',
        });
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'cash-voucher',
        });
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'CV',
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || null,
          partyId: references.party?.id ?? null,
        });
        if (fundId) {
          await this.fundLifecycle.validateFundSource(tx, {
            companyId,
            target: 'CV',
            fundId,
            purpose: dto.fundSourcePurpose,
            partyId: references.party?.id ?? null,
            currencyCode: normalized.currencyCode,
            lines: references.details.map((line) => ({ accountId: line.account?.id ?? null, debit: Number(line.input.debit || 0) })),
            isSubmission: this.requiresSubmissionValidation(targetStatus),
          });
        }
        const paymentType = await resolveCashVoucherPaymentType(tx, companyId, {
          paymentTypeId: effectiveDto.paymentTypeId,
          paymentMethod: effectiveDto.paymentMethod,
        });

        const created = await tx.cashVoucher.create({
          data: {
            companyId,
            branchUnitId,
            partyId: references.party?.id ?? null,
            creditAccountId: references.creditAccount?.id ?? null,
            transactionNo: transactionNo,
            temporaryTransactionNo,
            documentDate: normalized.documentDate,
            paymentDueDate: normalized.paymentDueDate,
            referenceNoSnapshot: cleanOptional(effectiveDto.referenceNoSnapshot ?? effectiveDto.referenceNo),
            voucherReferenceNoSnapshot: cleanOptional(effectiveDto.voucherReferenceNo),
            invoiceReferenceNoSnapshot: cleanOptional(effectiveDto.invoiceReferenceNo),
            // Copy From links by id: the copied source document as a real foreign key.
            ...(await resolvePaymentVoucherSourceLinks(tx, companyId, lineSources, cashAdvanceReimbursementId)),
            fundId,
            fundSourcePurpose: fundId ? (dto.fundSourcePurpose ?? null) : null,
            paymentMethod: paymentType.paymentMethod,
            paymentTypeId: paymentType.paymentTypeId,
            partyCodeSnapshot: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
            partyNameSnapshot: references.party ? this.getPartyName(references.party, dto.partyName) : dto.partyName?.trim() || '',
            projectId: references.project?.id ?? null,
            projectCodeSnapshot:
              references.project?.projectCode ??
              cleanOptional(effectiveDto.projectCodeSnapshot ?? effectiveDto.projectCode) ??
              cleanOptional(effectiveDto.costCenter),
            projectNameSnapshot: references.project?.projectName ?? cleanOptional(effectiveDto.projectNameSnapshot ?? effectiveDto.projectName),
            preparedBy: cleanOptional(effectiveDto.preparedBy),
            currencyCode: normalized.currencyCode,
            exchangeRate: new Prisma.Decimal(String(normalized.exchangeRate)),
            amount: new Prisma.Decimal(String(normalized.amount)),
            remarks: cleanOptional(effectiveDto.remarks),
            status: targetStatus,
            createdByUserId: user.id ? Number(user.id) : null,
          },
          include: CashVoucherInclude,
        });
        await this.applySubmissionAuditData(tx, created.id, targetStatus, user.id ? Number(user.id) : null);

        await this.replaceDetails(tx, created.id, companyId, branchUnitId, references.details);
        await this.replaceJournalEntries(
          tx,
          created.id,
          companyId,
          branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          cleanOptional(effectiveDto.remarks),
          references.journalEntries,
          targetStatus,
        );

        if (cashAdvanceReimbursementId) {
          await this.cashAdvanceSettlementService.reserveCopiedSettlement(tx, user, {
            advanceId: cashAdvanceReimbursementId,
            documentType: 'CV',
            documentId: created.id,
            purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
          });
        }

        const saved = await tx.cashVoucher.findUniqueOrThrow({
          where: { id: created.id },
          include: CashVoucherInclude,
        });
        await this.cashAdvanceCopySourceService.recordReleaseConfirmations(tx, user, cashAdvanceReleaseConfirmations, 'CV', saved.id, saved.transactionNo);
        await this.cashAdvanceSettlementService.stampReleaseDueDates(tx, 'CV', created.id);
        await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'CV', created.id);
        await this.fundLifecycle.syncForVoucher(tx, user, 'CV', created.id);

        await this.writeAuditEvent(
          user,
          companyId,
          created.id,
          created.transactionNo,
          'CREATE',
          `Cash Voucher ${created.transactionNo} was created${targetStatus === CashVoucherStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
          { status: created.status },
          tx,
        );

        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime.signalApprovalSubmitted(companyId, CashVoucherReferenceType, voucher.status);

      const mapped = (await this.mapWithAuditUsers([voucher]))[0];
      const permissions = this.getPermissions(user, companyId);

      return {
        message: 'Cash Voucher created successfully.',
        data: mapped,
        voucher: mapped,
        permissions,
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateCashVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);

    if (current.status !== CashVoucherStatus.DRAFT) {
      throw new BadRequestException('Only draft cash vouchers can be edited.');
    }

    const branchUnitId = current.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    const normalized = await this.normalizeVoucherInput(companyId, {
      ...dto,
      partyCode: dto.partyCode ?? current.partyCodeSnapshot,
      partyName: dto.partyName ?? current.partyNameSnapshot,
      documentDate: dto.documentDate ?? current.documentDate.toISOString(),
      details: dto.details ?? [],
    });
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(
      companyId,
      dto.status || current.status,
      this.getApprovalAmount(dto.journalEntries?.length ? dto.journalEntries : current.journalEntries, normalized.amount),
    );
    assertTransactionStatusChange(current, targetStatus);
    const temporaryTransactionNo =
      targetStatus === CashVoucherStatus.DRAFT
        ? (current.temporaryTransactionNo ??
          (await generateTemporaryTransactionNumberForCompanyBranch(
            this.prisma,
            { branchUnitId, companyId, moduleCode: CashVoucherModuleCode },
            this.core.numberingReferences(),
          )))
        : null;
    const currentReimbursementId =
      current.cashAdvanceSettlementDocument?.purpose === CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT
        ? current.cashAdvanceSettlementDocument.cashAdvanceId
        : null;
    const cashAdvanceReimbursementId =
      dto.cashAdvanceReimbursementId !== undefined ? parseOptionalPositiveBigIntId(dto.cashAdvanceReimbursementId) : currentReimbursementId;
    const lineSources = dto.details ? dto.details.map(parsePaymentVoucherLineSource) : current.details.map(pickPaymentVoucherLineSource);
    const fundId = dto.fundId !== undefined ? parseOptionalPositiveBigIntId(dto.fundId) : current.fundId;
    const fundSourcePurpose = fundId ? (dto.fundSourcePurpose !== undefined ? dto.fundSourcePurpose : current.fundSourcePurpose) : null;
    const sourceModule = resolvePaymentVoucherSourceModule(lineSources, cashAdvanceReimbursementId, fundId);
    const details = this.normalizeAccountsPayableVoucherCopiedDetails(dto.details ?? [], normalized.amount, sourceModule);
    const effectiveDto = { ...dto, details, cashAdvanceReimbursementId: cashAdvanceReimbursementId?.toString() ?? null };

    if (this.requiresSubmissionValidation(targetStatus)) {
      this.validateSubmittedHeader({
        ...effectiveDto,
        partyCode: effectiveDto.partyCode ?? current.partyCodeSnapshot,
        partyName: effectiveDto.partyName ?? current.partyNameSnapshot,
      });
      this.accountingService.validateSubmittedPayload({
        currencyCode: normalized.currencyCode,
        details:
          effectiveDto.details ??
          current.details.map((detail, index) => ({
            lineNumber: detail.lineNumber || index + 1,
            accountId: detail.accountId?.toString(),
            accountCode: detail.accountCodeSnapshot,
            accountTitle: detail.accountTitleSnapshot,
            debit: Number(detail.debit),
            credit: Number(detail.credit),
            grossAmount: Number(detail.grossAmount),
            netPayableAmount: Number(detail.netPayableAmount),
          })),
        exchangeRate: normalized.exchangeRate,
        journalEntries: effectiveDto.journalEntries,
        voucherAmount: normalized.amount,
      });
    }

    try {
      const voucher = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveVoucherReferences(tx, companyId, effectiveDto, {
          requireDetailAccounts: this.requiresSubmissionValidation(targetStatus),
        });
        if ((dto.details ?? current.details).some((detail) => detail.checkNo?.trim())) {
          const coaId = references.creditAccount?.id ?? current.creditAccountId;
          if (coaId) {
            const bank = await tx.bankAccount.findFirst({ where: { companyId, coaId }, select: { id: true } });
            if (bank)
              await assertBankCheckNumbersAvailable(tx, {
                companyId,
                bankId: bank.id,
                checkNumbers: (dto.details ?? current.details).map((detail) => detail.checkNo ?? ''),
                document: 'CV',
                documentId: voucherId,
              });
          }
        }
        const requestedTransactionNo = effectiveDto.voucherNo || effectiveDto.transactionNo;
        const transactionNo = temporaryTransactionNo
          ? await this.resolveUnissuedTransactionNumber(tx, {
              branchUnitId,
              companyId,
              excludedVoucherId: voucherId,
              requestedTransactionNo,
              temporaryTransactionNo,
            })
          : current.temporaryTransactionNo
            ? await this.resolveTransactionNumberForCreate(tx, {
                branchUnitId,
                companyId,
                excludedVoucherId: voucherId,
                requestedTransactionNo: pickRequestedTransactionNumber(current.temporaryTransactionNo, requestedTransactionNo, current.transactionNo),
              })
            : await this.resolveTransactionNumberForUpdate(tx, {
                branchUnitId,
                companyId,
                currentTransactionNo: current.transactionNo,
                excludedVoucherId: voucherId,
                requestedTransactionNo,
              });
        await this.accountsPayableVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'cash-voucher',
        });
        await this.advanceToSupplierCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'cash-voucher',
        });
        const cashAdvanceReleaseConfirmations = await this.cashAdvanceCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'cash-voucher',
          releaseConfirmation: dto.cashAdvanceReleaseConfirmation,
        });
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currentTargetId: voucherId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          target: 'cash-voucher',
        });
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'cash-voucher',
        });
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'cash-voucher',
        });
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'CV',
          currentTargetId: voucherId,
          currencyCode: normalized.currencyCode,
          // A header-only update re-checks the stored RFP lines against the new payee and currency.
          details: dto.details ? details : toPaymentVoucherCopiedLines(current.details),
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
        });
        if (fundId) {
          await this.fundLifecycle.validateFundSource(tx, {
            companyId,
            target: 'CV',
            voucherId,
            fundId,
            purpose: fundSourcePurpose,
            partyId: references.party !== undefined ? (references.party?.id ?? null) : current.partyId,
            currencyCode: normalized.currencyCode,
            lines: dto.details
              ? references.details.map((line) => ({ accountId: line.account?.id ?? null, debit: Number(line.input.debit || 0) }))
              : current.details.map((line) => ({ accountId: line.accountId, debit: Number(line.debit) })),
            isSubmission: this.requiresSubmissionValidation(targetStatus),
          });
        }
        const previousRequestIds = await this.requestForPaymentCopySourceService.findRequestIdsForVoucher(tx, 'CV', voucherId);
        const paymentType =
          dto.paymentTypeId !== undefined || dto.paymentMethod !== undefined || !current.paymentTypeId
            ? await resolveCashVoucherPaymentType(tx, companyId, {
                paymentTypeId: dto.paymentTypeId,
                paymentMethod: dto.paymentMethod !== undefined ? dto.paymentMethod : current.paymentMethod,
              })
            : { paymentMethod: current.paymentMethod, paymentTypeId: current.paymentTypeId };

        await tx.cashVoucher.update({
          where: { id: voucherId },
          data: {
            partyId: references.party !== undefined ? (references.party?.id ?? null) : current.partyId,
            creditAccountId: references.creditAccount !== undefined ? (references.creditAccount?.id ?? null) : current.creditAccountId,
            transactionNo: transactionNo,
            temporaryTransactionNo,
            documentDate: normalized.documentDate,
            paymentDueDate: normalized.paymentDueDate,
            referenceNoSnapshot:
              dto.referenceNoSnapshot !== undefined || dto.referenceNo !== undefined
                ? cleanOptional(dto.referenceNoSnapshot ?? dto.referenceNo)
                : current.referenceNoSnapshot,
            voucherReferenceNoSnapshot: dto.voucherReferenceNo !== undefined ? cleanOptional(dto.voucherReferenceNo) : current.voucherReferenceNoSnapshot,
            invoiceReferenceNoSnapshot: dto.invoiceReferenceNo !== undefined ? cleanOptional(dto.invoiceReferenceNo) : current.invoiceReferenceNoSnapshot,
            ...(dto.details || dto.cashAdvanceReimbursementId !== undefined
              ? await resolvePaymentVoucherSourceLinks(tx, companyId, lineSources, cashAdvanceReimbursementId)
              : {}),
            fundId,
            fundSourcePurpose,
            paymentMethod: paymentType.paymentMethod,
            paymentTypeId: paymentType.paymentTypeId,
            partyCodeSnapshot: dto.partyCode ? dto.partyCode.trim() : references.party?.partyCodeNo || current.partyCodeSnapshot,
            partyNameSnapshot: dto.partyName
              ? dto.partyName.trim()
              : references.party
                ? this.getPartyName(references.party, dto.partyName)
                : current.partyNameSnapshot,
            projectId:
              dto.projectId !== undefined || dto.projectCode !== undefined || dto.projectCodeSnapshot !== undefined || dto.costCenter !== undefined
                ? (references.project?.id ?? null)
                : current.projectId,
            projectCodeSnapshot:
              dto.projectId !== undefined || dto.projectCode !== undefined || dto.projectCodeSnapshot !== undefined || dto.costCenter !== undefined
                ? (references.project?.projectCode ?? cleanOptional(dto.projectCodeSnapshot ?? dto.projectCode) ?? cleanOptional(dto.costCenter))
                : current.projectCodeSnapshot,
            projectNameSnapshot:
              dto.projectId !== undefined ||
              dto.projectCode !== undefined ||
              dto.projectCodeSnapshot !== undefined ||
              dto.projectName !== undefined ||
              dto.projectNameSnapshot !== undefined
                ? (references.project?.projectName ?? cleanOptional(dto.projectNameSnapshot ?? dto.projectName))
                : current.projectNameSnapshot,
            preparedBy: dto.preparedBy !== undefined ? cleanOptional(dto.preparedBy) : current.preparedBy,
            currencyCode: normalized.currencyCode,
            exchangeRate: new Prisma.Decimal(String(normalized.exchangeRate)),
            amount: new Prisma.Decimal(String(normalized.amount)),
            remarks: dto.remarks !== undefined ? cleanOptional(dto.remarks) : current.remarks,
            status: targetStatus,
            updatedByUserId: user.id ? Number(user.id) : null,
          },
        });
        await this.applySubmissionAuditData(tx, voucherId, targetStatus, user.id ? Number(user.id) : null);

        if (dto.details && dto.details.length > 0) {
          await this.replaceDetails(tx, voucherId, companyId, branchUnitId, references.details);
        }

        if (dto.journalEntries && dto.journalEntries.length > 0) {
          await this.replaceJournalEntries(
            tx,
            voucherId,
            companyId,
            branchUnitId,
            normalized.currencyCode,
            normalized.exchangeRate,
            cleanOptional(dto.remarks) ?? current.remarks,
            references.journalEntries,
            targetStatus,
          );
        }

        const saved = await tx.cashVoucher.findUniqueOrThrow({
          where: { id: voucherId },
          include: CashVoucherInclude,
        });
        await this.cashAdvanceCopySourceService.recordReleaseConfirmations(tx, user, cashAdvanceReleaseConfirmations, 'CV', saved.id, saved.transactionNo);

        await this.cashAdvanceSettlementService.validateLinkedSettlement(
          tx,
          user,
          'CV',
          voucherId,
          Boolean(currentReimbursementId || cashAdvanceReimbursementId),
        );
        await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'CV', voucherId, previousRequestIds);
        await this.fundLifecycle.syncForVoucher(tx, user, 'CV', voucherId);

        await this.writeAuditEvent(
          user,
          companyId,
          saved.id,
          saved.transactionNo,
          'UPDATE',
          `Cash Voucher ${saved.transactionNo} was saved.`,
          { fromStatus: current.status, status: saved.status },
          tx,
        );

        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime.signalApprovalSubmitted(companyId, CashVoucherReferenceType, voucher.status);

      const mapped = (await this.mapWithAuditUsers([voucher]))[0];
      const permissions = this.getPermissions(user, companyId);

      return {
        message: 'Cash Voucher updated successfully.',
        data: mapped,
        voucher: mapped,
        permissions,
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateCashVoucherStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const requestedStatus = this.normalizeStatus(dto.status);
    const requiredAction = requestedStatus === CashVoucherStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(
      companyId,
      requestedStatus,
      // Only a submission needs the approval amount.
      requestedStatus === CashVoucherStatus.FOR_APPROVAL || requestedStatus === CashVoucherStatus.POSTED
        ? await getJournalApprovalAmount(this.prisma, companyId, CashVoucherReferenceType, voucherId, current.amount)
        : 0,
    );
    assertTransactionStatusChange(current, targetStatus);

    if (current.status === targetStatus) {
      const mapped = (await this.mapWithAuditUsers([current]))[0];
      return {
        message: 'Cash Voucher status is already up to date.',
        data: mapped,
        voucher: mapped,
        permissions: this.getPermissions(user, companyId),
      };
    }

    if (targetStatus === CashVoucherStatus.FOR_APPROVAL || targetStatus === CashVoucherStatus.POSTED) {
      this.validateSubmittedHeader({
        partyCode: current.partyCodeSnapshot,
        partyName: current.partyNameSnapshot,
      });
      this.accountingService.validatePersistedPayload({
        amount: Number(current.amount),
        details: current.details,
        journalEntries: current.journalEntries,
      });
    }

    const now = new Date();
    const userId = user.id ? Number(user.id) : null;
    const auditData: Prisma.CashVoucherUpdateInput = {
      status: targetStatus,
      updatedByUserId: userId,
    };

    if (targetStatus === CashVoucherStatus.POSTED) {
      auditData.approvedByUserId = userId;
      auditData.approvedAt = now;
      auditData.postedByUserId = userId;
      auditData.postedAt = now;
    } else if (targetStatus === CashVoucherStatus.DISAPPROVED) {
      auditData.disapprovedByUserId = userId;
      auditData.disapprovedAt = now;
    } else if (targetStatus === CashVoucherStatus.CANCELLED) {
      auditData.cancelledByUserId = userId;
      auditData.cancelledAt = now;
    }
    // A voucher leaving Posted no longer holds released cash; it is released again after it is posted again.
    if (current.status === CashVoucherStatus.POSTED) Object.assign(auditData, ClearedCashRelease);

    const voucher = await this.prisma.$transaction(async (tx) => {
      // Leaving Disapproved/Cancelled makes the voucher reserve its RFP lines again: re-check them under the lock.
      const reserving: readonly CashVoucherStatus[] = RfpReservingCashVoucherStatuses;
      if (!reserving.includes(current.status) && reserving.includes(targetStatus)) {
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'CV',
          currentTargetId: voucherId,
          currencyCode: current.currencyCode,
          details: toPaymentVoucherCopiedLines(current.details),
          partyCode: current.partyCodeSnapshot,
          partyId: current.partyId,
        });
        // The replenishments and the fund payment it holds are re-checked too, so an uncancelled voucher cannot pay them twice.
        const sourceCheck = {
          branchUnitId: current.branchUnitId ?? null,
          companyId,
          currencyCode: current.currencyCode,
          currentTargetId: voucherId,
          details: toStoredSourceLines(current.details),
          partyCode: current.partyCodeSnapshot ?? '',
          partyId: current.partyId,
          target: 'cash-voucher' as const,
        };
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, sourceCheck);
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, sourceCheck);
        if (current.fundId) {
          await this.fundLifecycle.validateFundSource(tx, {
            companyId,
            target: 'CV',
            voucherId,
            fundId: current.fundId,
            purpose: current.fundSourcePurpose,
            partyId: current.partyId,
            currencyCode: current.currencyCode,
            lines: current.details.map((line) => ({ accountId: line.accountId, debit: Number(line.debit) })),
            isSubmission: this.requiresSubmissionValidation(targetStatus),
          });
        }
      }
      // A posted Cash Advance release or reimbursement cannot be undone under a closed advance or a posted liquidation.
      if (current.status === CashVoucherStatus.POSTED) {
        await this.cashAdvanceSettlementService.assertDisbursementVoucherCheckRevertible(tx, companyId, voucherId, 'CV');
      }
      // A draft leaving DRAFT through a status change is issued here, like a submitting update.
      if (current.temporaryTransactionNo && targetStatus !== CashVoucherStatus.DRAFT && targetStatus !== CashVoucherStatus.CANCELLED) {
        const branchUnitId = current.branchUnitId ?? (await this.resolveBranchUnitId(companyId));
        auditData.transactionNo = await this.resolveTransactionNumberForCreate(tx, {
          branchUnitId,
          companyId,
          excludedVoucherId: voucherId,
          requestedTransactionNo: pickRequestedTransactionNumber(current.temporaryTransactionNo, current.transactionNo),
        });
        auditData.temporaryTransactionNo = null;
      }
      const updated = await tx.cashVoucher.update({
        where: { id: voucherId },
        data: auditData,
        include: CashVoucherInclude,
      });

      await this.updateJournalEntryHeaderStatus(tx, companyId, voucherId, targetStatus);
      // Posting closes a fully paid Request for Payment; cancelling or disapproving reopens it.
      await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'CV', voucherId);
      if (targetStatus === CashVoucherStatus.POSTED) {
        await this.cashAdvanceSettlementService.validateLinkedSettlement(tx, user, 'CV', voucherId);
      } else {
        // A cancelled release no longer releases its Cash Advance.
        await this.cashAdvanceSettlementService.stampReleaseDueDates(tx, 'CV', voucherId);
      }
      // Posting a fund payment funds the fund; cancelling it undoes the funding.
      await this.fundLifecycle.syncForVoucher(tx, user, 'CV', voucherId);

      await this.writeAuditEvent(
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'STATUS_CHANGE',
        `Cash Voucher ${updated.transactionNo} status changed from ${current.status} to ${updated.status}.`,
        { fromStatus: current.status, status: updated.status },
        tx,
      );

      return updated;
    });
    this.realtime.signalApprovalSubmitted(companyId, CashVoucherReferenceType, voucher.status);

    const saved = (await this.attachJournalEntries([voucher]))[0];
    const mapped = (await this.mapWithAuditUsers([saved]))[0];

    return {
      message: 'Cash Voucher status updated successfully.',
      data: mapped,
      voucher: mapped,
      permissions: this.getPermissions(user, companyId),
    };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CANCEL);
    const voucherId = parsePositiveBigIntId(id);

    const existing = await this.prisma.cashVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Cash Voucher record not found.');
    }
    assertDraftCanBeDeleted(existing);

    const userId = user.id ? Number(user.id) : null;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.cashVoucher.update({
        where: { id: voucherId },
        data: {
          deletedAt: now,
          updatedByUserId: userId,
        },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Cash Voucher ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { message: 'Cash Voucher draft deleted successfully.' };
  }

  private buildListWhere(companyId: number, branchUnitId?: number, query: GetCashVoucherListQueryDto = {}): Prisma.CashVoucherWhereInput {
    const search = query.search?.trim();
    const startDate = query.documentDateFrom || query.startDate;
    const endDate = query.documentDateTo || query.endDate;
    const dateFrom = startDate ? new Date(startDate) : undefined;
    const dateTo = endDate ? new Date(endDate) : undefined;
    const searchConditions: Prisma.CashVoucherWhereInput[] = [];

    if (query.amountFrom !== undefined && query.amountTo !== undefined && query.amountFrom > query.amountTo) {
      throw new BadRequestException('Amount from cannot be greater than amount to.');
    }

    if (search) {
      searchConditions.push(
        { transactionNo: { contains: search, mode: 'insensitive' } },
        { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
        { referenceNoSnapshot: { contains: search, mode: 'insensitive' } },
        { voucherReferenceNoSnapshot: { contains: search, mode: 'insensitive' } },
        { invoiceReferenceNoSnapshot: { contains: search, mode: 'insensitive' } },
        { remarks: { contains: search, mode: 'insensitive' } },
        { projectCodeSnapshot: { contains: search, mode: 'insensitive' } },
      );
    }

    return {
      companyId,
      deletedAt: null,
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(query.status ? { status: this.normalizeStatus(query.status) } : {}),
      ...(query.partyCode?.trim() ? { partyCodeSnapshot: { equals: query.partyCode.trim(), mode: 'insensitive' } } : {}),
      ...(dateFrom || dateTo
        ? {
            documentDate: {
              ...(dateFrom ? { gte: dateFrom } : {}),
              ...(dateTo ? { lte: dateTo } : {}),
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

  private buildOrderBy(query: GetCashVoucherListQueryDto): Prisma.CashVoucherOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? query.sortOrder ?? 'desc';
    const field = (() => {
      switch (sortBy) {
        case 'partyName':
          return 'partyNameSnapshot';
        case 'partyCode':
          return 'partyCodeSnapshot';
        case 'currency':
          return 'currencyCode';
        case 'transactionNo':
        case 'voucherNo':
          return 'voucherNo';
        case 'amount':
        case 'createdAt':
        case 'updatedAt':
        case 'status':
          return sortBy;
        case 'documentDate':
        default:
          return 'documentDate';
      }
    })();

    return [{ [field]: sortDirection }, { id: 'desc' }];
  }

  private async getStatistics(companyId: number, branchUnitId?: number) {
    const baseWhere: Prisma.CashVoucherWhereInput = {
      companyId,
      deletedAt: null,
      ...(branchUnitId ? { branchUnitId } : {}),
    };

    const counts = await this.prisma.cashVoucher.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { id: true },
    });

    const countsMap = new Map<CashVoucherStatus, number>();
    for (const item of counts) {
      countsMap.set(item.status, item._count.id);
    }

    const totalVouchers = await this.prisma.cashVoucher.count({ where: baseWhere });

    return {
      totalVouchers,
      draftVouchers: countsMap.get(CashVoucherStatus.DRAFT) ?? 0,
      forApprovalVouchers: countsMap.get(CashVoucherStatus.FOR_APPROVAL) ?? 0,
      postedVouchers: countsMap.get(CashVoucherStatus.POSTED) ?? 0,
      disapprovedVouchers: countsMap.get(CashVoucherStatus.DISAPPROVED) ?? 0,
      cancelledVouchers: countsMap.get(CashVoucherStatus.CANCELLED) ?? 0,
    };
  }

  private async mapWithAuditUsers(records: CashVoucherWithDetails[]) {
    const userIds = new Set<number>();
    for (const record of records) {
      if (record.createdByUserId) userIds.add(record.createdByUserId);
      if (record.updatedByUserId) userIds.add(record.updatedByUserId);
      if (record.approvedByUserId) userIds.add(record.approvedByUserId);
      if (record.postedByUserId) userIds.add(record.postedByUserId);
      if (record.disapprovedByUserId) userIds.add(record.disapprovedByUserId);
      if (record.cancelledByUserId) userIds.add(record.cancelledByUserId);
    }

    const userNames = await resolveAuditUserNames(this.core, Array.from(userIds));
    return records.map((record) => mapCashVoucher(record, userNames));
  }

  private async findVoucherOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const voucher = await this.prisma.cashVoucher.findFirst({
      where: {
        id,
        companyId,
        deletedAt: null,
        ...(branchUnitId ? { branchUnitId } : {}),
      },
      include: CashVoucherInclude,
    });

    if (!voucher) {
      throw new NotFoundException('Cash Voucher record not found.');
    }

    return (await this.attachJournalEntries([voucher]))[0];
  }

  private async attachJournalEntries<T extends Prisma.CashVoucherGetPayload<{ include: typeof CashVoucherInclude }>>(
    vouchers: T[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<Array<T & { journalEntries: CashVoucherJournalEntry[] }>> {
    if (vouchers.length === 0) {
      return [];
    }

    const journalEntryHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: {
          in: vouchers.map((voucher) => voucher.id),
        },
        referenceType: CashVoucherReferenceType,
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

    const journalEntriesByReferenceId = new Map<string, CashVoucherJournalEntry[]>();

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
      journalEntries: journalEntriesByReferenceId.get(voucher.id.toString()) ?? [],
    }));
  }

  private async replaceDetails(tx: Prisma.TransactionClient, voucherId: bigint, companyId: number, branchUnitId: number | null, details: ResolvedDetailLine[]) {
    await tx.cashVoucherDetail.deleteMany({
      where: { cvId: voucherId },
    });

    if (details.length === 0) {
      return;
    }

    await tx.cashVoucherDetail.createMany({
      data: await Promise.all(
        details.map(async (line, index) => ({
          cvId: voucherId,
          companyId,
          branchUnitId,
          lineNumber: line.input.lineNumber || index + 1,
          disbursementTypeId: line.disbursementType?.id ?? null,
          disbursementTypeSnapshot: line.disbursementType?.name ?? cleanOptional(line.input.disbursementTypeSnapshot) ?? null,
          accountId: line.account?.id ?? parseOptionalPositiveBigIntId(line.input.accountId) ?? null,
          accountCodeSnapshot: (line.account?.accountCode || line.input.accountCode || '').trim(),
          accountTitleSnapshot: (line.account?.accountTitle || line.input.accountTitle || '').trim(),
          particulars: cleanOptional(line.input.particulars),
          debit: new Prisma.Decimal(String(line.input.debit || 0)),
          credit: new Prisma.Decimal(String(line.input.credit || 0)),
          grossAmount: new Prisma.Decimal(String(line.input.grossAmount || line.input.debit || 0)),
          netOfVatAmount: new Prisma.Decimal(String(line.input.netOfVatAmount || line.input.debit || 0)),
          vatTypeId: await resolveTaxId(tx, line.input.vatTypeId, line.input.vatCode ?? line.input.vatType, {
            taxTypes: ['INPUT VAT'],
            label: 'VAT',
            fallbackTransactionType: 'Purchases',
          }),
          vatPercent: new Prisma.Decimal(String(line.input.vatPercent || 0)),
          vatAmount: new Prisma.Decimal(String(line.input.vatAmount || 0)),
          atcId: await resolveTaxId(tx, line.input.atcId, line.input.atcCode, { taxTypes: ['EWT', 'CWT', 'FWT', 'WVAT'], label: 'ATC' }),
          atcTreatment: line.input.atcTreatment ?? 'None',
          atcRate: new Prisma.Decimal(String(line.input.atcRate || 0)),
          atcAmount: new Prisma.Decimal(String(line.input.atcAmount || 0)),
          netPayableAmount: new Prisma.Decimal(String(line.input.netPayableAmount || line.input.debit || 0)),
          partyId: line.party?.id ?? parseOptionalPositiveBigIntId(line.input.partyId) ?? null,
          partyCodeSnapshot: cleanOptional(line.input.partyCode) || line.party?.partyCodeNo || null,
          partyNameSnapshot: cleanOptional(line.input.partyName) || (line.party ? this.getPartyName(line.party) : null),
          responsibilityCenterId: line.responsibilityCenter?.id ?? parseOptionalPositiveBigIntId(line.input.responsibilityCenterId) ?? null,
          responsibilityCenterSnapshot: cleanOptional(line.input.responsibilityCenter) || line.responsibilityCenter?.name || null,
          checkDate: line.input.checkDate ? new Date(line.input.checkDate) : null,
          checkNo: cleanOptional(line.input.checkNo),
          checkStatus: cleanOptional(line.input.checkStatus),
          ...parsePaymentVoucherLineSource(line.input),
        })),
      ),
    });
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    voucherId: bigint,
    companyId: number,
    branchUnitId: number | null,
    currencyCode: string,
    exchangeRate: number,
    particulars: string | null,
    journalEntries: ResolvedJournalEntry[],
    status: CashVoucherStatus,
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        companyId,
        referenceId: voucherId,
        referenceType: CashVoucherReferenceType,
      },
    });

    if (journalEntries.length === 0 || !branchUnitId) {
      return;
    }

    const jeno = await allocateJournalEntryNumber(tx, companyId);
    const totalDebit = journalEntries.reduce((sum, item) => sum + Number(item.input.debit || 0), 0);
    const totalCredit = journalEntries.reduce((sum, item) => sum + Number(item.input.credit || 0), 0);

    await tx.journalEntryHeader.create({
      data: {
        companyId,
        branchUnitId,
        currencyCode,
        exchangeRate: new Prisma.Decimal(String(exchangeRate)),
        jeno,
        remarks: particulars,
        referenceId: voucherId,
        referenceType: CashVoucherReferenceType,
        status: this.getJournalEntryStatus(status),
        transactionDate: new Date(),
        totalCredit: new Prisma.Decimal(String(roundCurrency(totalCredit))),
        totalDebit: new Prisma.Decimal(String(roundCurrency(totalDebit))),
        details: {
          create: journalEntries.map((item, index) => ({
            lineNumber: item.input.lineNumber || index + 1,
            accountId: item.account.id,
            accountCodeSnapshot: item.account.accountCode,
            accountTitleSnapshot: item.account.accountTitle,
            particulars: cleanOptional(item.input.particulars),
            debit: new Prisma.Decimal(String(item.input.debit || 0)),
            credit: new Prisma.Decimal(String(item.input.credit || 0)),
            vatType: cleanOptional(item.input.vatType),
            atcCode: cleanOptional(item.input.atcCode),
            partyCodeSnapshot: cleanOptional(item.input.partyCode) || item.party?.partyCodeNo || null,
            partyNameSnapshot: cleanOptional(item.input.partyName) || (item.party ? this.getPartyName(item.party) : null),
            responsibilityCenterId: item.responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: cleanOptional(item.input.responsibilityCenter) || item.responsibilityCenter?.name || null,
            refNo: cleanOptional(item.input.refNo),
          })),
        },
      },
    });
  }

  private async normalizeVoucherInput(companyId: number, dto: Partial<CreateCashVoucherDto>) {
    const currencyCode = cleanCurrencyCode(dto.currencyCode || dto.currency) || (await this.companyCurrencyService.getBaseCurrencyCode(companyId)) || 'PHP';
    const exchangeRate = Number(dto.exchangeRate || 1.0);
    const documentDateStr = dto.documentDate || new Date().toISOString().slice(0, 10);
    const documentDate = new Date(documentDateStr);
    const paymentDueDate = dto.paymentDueDate ? new Date(dto.paymentDueDate) : null;

    let amount = Number(dto.amount || 0);
    if (!amount && dto.details && dto.details.length > 0) {
      amount = dto.details.reduce((sum, d) => sum + Number(d.netPayableAmount || d.debit || d.grossAmount || 0), 0);
    }

    return {
      amount: roundCurrency(amount),
      currencyCode,
      exchangeRate,
      paymentDueDate,
      documentDate,
    };
  }

  private normalizeAccountsPayableVoucherCopiedDetails(
    details: CashVoucherDetailDto[],
    voucherAmount: number,
    sourceModule: PaymentVoucherSourceModule | null,
  ): CashVoucherDetailDto[] {
    if (sourceModule !== 'ACCOUNTS_PAYABLE_VOUCHER' || voucherAmount <= 0 || details.length === 0) {
      return details;
    }

    const sourceDetails = details.filter((detail) => this.isAccountsPayableVoucherCopiedSourceDetail(detail));
    const sourceDisburseAmount = roundCurrency(
      sourceDetails.reduce((sum, detail) => sum + Number(detail.netPayableAmount || detail.debit || detail.grossAmount || 0), 0),
    );

    if (sourceDisburseAmount <= 0 || sourceDisburseAmount <= voucherAmount || Math.abs(sourceDisburseAmount - voucherAmount) <= 0.01) {
      return details;
    }

    const ratio = voucherAmount / sourceDisburseAmount;

    return details.map((detail) => {
      if (!detail.accountsPayableVoucherId) {
        return detail;
      }

      return {
        ...detail,
        credit: this.scaleCopiedAmount(detail.credit, ratio),
        debit: this.scaleCopiedAmount(detail.debit, ratio),
        netPayableAmount: this.scaleCopiedAmount(detail.netPayableAmount, ratio),
        atcAmount: this.scaleCopiedAmount(detail.atcAmount, ratio),
        grossAmount: this.scaleCopiedAmount(detail.grossAmount, ratio),
        netOfVatAmount: this.scaleCopiedAmount(detail.netOfVatAmount, ratio),
        vatAmount: this.scaleCopiedAmount(detail.vatAmount, ratio),
      };
    });
  }

  private isAccountsPayableVoucherCopiedSourceDetail(detail: CashVoucherDetailDto) {
    return Boolean(detail.accountsPayableVoucherId) && isSourceDetailRow(detail);
  }

  private scaleCopiedAmount(value: number | undefined, ratio: number) {
    if (value === undefined) {
      return value;
    }

    return roundCurrency(Number(value || 0) * ratio);
  }

  private async resolveVoucherReferences(
    tx: PrismaWriteClient,
    companyId: number,
    dto: Partial<CreateCashVoucherDto>,
    options: { requireDetailAccounts?: boolean } = {},
  ): Promise<ResolvedVoucherReferences> {
    let party: PartyWithAddresses | null = null;
    if (dto.partyId || dto.partyCode) {
      party = await this.resolveParty(tx, companyId, { partyCode: dto.partyCode, partyId: dto.partyId, required: false });
    }

    let creditAccount: ChartAccount | null = null;
    if (dto.creditAccountId || dto.creditAccountCode) {
      creditAccount = await this.resolvePostingAccount(tx, companyId, {
        accountCode: dto.creditAccountCode,
        accountId: dto.creditAccountId,
        label: 'Credit account',
        required: false,
      });
    }

    let project: ProjectMaintenance | null = null;
    const projectId = dto.projectId;
    const projectCode = dto.projectCodeSnapshot ?? dto.projectCode ?? dto.costCenter;
    if (projectId || projectCode) {
      project = await tx.projectMaintenance.findFirst({
        where: {
          companyId,
          deletedAt: null,
          ...(projectId ? { id: parsePositiveBigIntId(projectId, 'Project ID') } : { projectCode: cleanOptional(projectCode) }),
        },
      });
      if (!project) throw new BadRequestException('Selected project was not found for this company.');
    }

    const details: ResolvedDetailLine[] = [];
    if (dto.details && dto.details.length > 0) {
      for (const originalLine of dto.details) {
        const savedAdvance = await resolveCashAdvanceReleaseAccount(tx, companyId, originalLine);
        const line = savedAdvance
          ? {
              ...originalLine,
              accountId: savedAdvance.disbursementAccountId!.toString(),
              accountCode: savedAdvance.accountCodeSnapshot,
              accountTitle: savedAdvance.accountTitleSnapshot ?? originalLine.accountTitle,
            }
          : originalLine;
        const account = await this.resolvePostingAccount(tx, companyId, {
          accountCode: line.accountCode,
          accountId: line.accountId,
          label: `Detail line ${line.lineNumber} account`,
          required: options.requireDetailAccounts,
        });

        const lineParty =
          line.partyId || line.partyCode ? await this.resolveParty(tx, companyId, { partyCode: line.partyCode, partyId: line.partyId, required: false }) : null;

        const responsibilityCenter =
          line.responsibilityCenterId || line.responsibilityCenter
            ? await this.resolveResponsibilityCenter(tx, companyId, {
                code: line.responsibilityCenter,
                id: line.responsibilityCenterId,
              })
            : null;

        const disbursementTypeId = parseOptionalPositiveBigIntId(line.disbursementTypeId);
        const disbursementTypeName = cleanOptional(line.disbursementTypeSnapshot);
        // Cash Advance release and reimbursement lines keep their own account; a type on them is only a label.
        const isCashAdvanceLine = Boolean(savedAdvance) || Boolean(dto.cashAdvanceReimbursementId);
        // The Cash Advance's own saved type (legacy records) is reused as-is, even if maintenance changed it since.
        const keepsSavedType =
          Boolean(savedAdvance?.disbursementType) &&
          ((!disbursementTypeId && !disbursementTypeName) ||
            (disbursementTypeId !== null && disbursementTypeId === savedAdvance!.disbursementTypeId) ||
            (!disbursementTypeId && disbursementTypeName === savedAdvance!.disbursementTypeSnapshot));
        const disbursementType = keepsSavedType
          ? savedAdvance!.disbursementType
          : disbursementTypeId || disbursementTypeName
            ? await tx.defaultAccount.findFirst({
                where: {
                  companyId,
                  type: { in: ['EXPENSE', 'COLLECTION'] },
                  deletedAt: null,
                  status: 'ACTIVE',
                  ...(disbursementTypeId ? { id: disbursementTypeId } : { name: disbursementTypeName! }),
                  ...(isCashAdvanceLine
                    ? {}
                    : { OR: [{ expenseCoa: { accountCode: account?.accountCode } }, { revenueCoa: { accountCode: account?.accountCode } }] }),
                },
              })
            : null;
        const serviceType =
          !isCashAdvanceLine && !disbursementType && !disbursementTypeId && disbursementTypeName
            ? await tx.serviceMaintenance.findFirst({
                where: { companyId, serviceName: disbursementTypeName, deletedAt: null, status: 'ACTIVE', revenueCoa: { accountCode: account?.accountCode } },
              })
            : null;
        if ((line.disbursementTypeId || disbursementTypeName) && !disbursementType && !serviceType)
          throw new BadRequestException(`Detail line ${line.lineNumber} maintenance type was not found.`);

        details.push({
          account,
          input: line,
          party: lineParty,
          responsibilityCenter,
          disbursementType,
        });
      }
    }

    const journalEntries: ResolvedJournalEntry[] = [];
    if (dto.journalEntries && dto.journalEntries.length > 0) {
      for (const entry of dto.journalEntries) {
        const account = await this.resolvePostingAccount(tx, companyId, {
          accountCode: entry.accountCode,
          accountId: entry.accountId,
          label: `Journal line ${entry.lineNumber} account`,
          required: true,
        });

        const entryParty = entry.partyCode ? await this.resolveParty(tx, companyId, { partyCode: entry.partyCode, required: false }) : null;

        const responsibilityCenter =
          entry.responsibilityCenterId || entry.responsibilityCenter
            ? await this.resolveResponsibilityCenter(tx, companyId, {
                code: entry.responsibilityCenter,
                id: entry.responsibilityCenterId,
              })
            : null;

        if (account) {
          journalEntries.push({
            account,
            input: entry,
            party: entryParty,
            responsibilityCenter,
          });
        }
      }
    }

    // Reimbursement accounting resolves active company posting accounts already.
    // Keep the header payment account aligned with its generated journal credit.
    if (!creditAccount && dto.cashAdvanceReimbursementId) {
      const credits = journalEntries.filter(({ input }) => Number(input.credit) > 0);
      const accountIds = new Set(credits.map(({ account }) => account?.id));
      if (credits.length && accountIds.size === 1 && credits[0].account?.accountType === ChartAccountType.ASSET) {
        creditAccount = credits[0].account;
      }
    }

    return {
      creditAccount,
      details,
      journalEntries,
      party,
      project,
    };
  }

  private async resolveParty(
    tx: PrismaWriteClient,
    companyId: number,
    { partyCode, partyId, required = false }: { partyCode?: string | null; partyId?: string | null; required?: boolean },
  ): Promise<PartyWithAddresses | null> {
    const parsedPartyId = parseOptionalPositiveBigIntId(partyId);
    const normalizedPartyCode = partyCode?.trim();

    if (!parsedPartyId && !normalizedPartyCode) {
      if (required) throw new BadRequestException('Party is required.');
      return null;
    }

    const party = await tx.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        ...(parsedPartyId ? { id: parsedPartyId } : { partyCodeNo: normalizedPartyCode }),
      },
      include: {
        addresses: {
          orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
        },
      },
    });

    if (!party && required) {
      throw new BadRequestException('Selected party was not found or is inactive.');
    }

    return party;
  }

  private async resolvePostingAccount(
    tx: PrismaWriteClient,
    companyId: number,
    { accountCode, accountId, label, required = false }: { accountCode?: string | null; accountId?: string | null; label: string; required?: boolean },
  ): Promise<ChartAccount | null> {
    const parsedAccountId = parseOptionalPositiveBigIntId(accountId);
    const normalizedAccountCode = accountCode?.trim();

    if (!parsedAccountId && !normalizedAccountCode) {
      if (required) throw new BadRequestException(`${label} is required.`);
      return null;
    }

    const account = await tx.chartAccount.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
        ...(parsedAccountId ? { id: parsedAccountId } : { accountCode: normalizedAccountCode }),
      },
    });

    if (!account && required) {
      throw new BadRequestException(`${label} was not found or is inactive.`);
    }

    return account;
  }

  private async resolveResponsibilityCenter(
    tx: PrismaWriteClient,
    companyId: number,
    { code, id }: { code?: string | null; id?: string | null },
  ): Promise<ResponsibilityCenter | null> {
    const parsedId = parseOptionalPositiveBigIntId(id);
    const normalizedCode = code?.trim();

    if (!parsedId && !normalizedCode) {
      return null;
    }

    return tx.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(parsedId ? { id: parsedId } : { code: normalizedCode }),
      },
    });
  }

  private async resolveTransactionNumberForCreate(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      excludedVoucherId,
      requestedTransactionNo,
    }: { branchUnitId: number; companyId: number; excludedVoucherId?: bigint; requestedTransactionNo?: string | null },
  ) {
    const transactionNumber = await resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CashVoucherModuleCode,
        requestedTransactionNumber: cleanOptional(requestedTransactionNo),
        isIssued: (transactionNo, context) => this.isTransactionNoIssued(tx, companyId, branchUnitId, transactionNo, context.scope, excludedVoucherId),
      },
      this.core.numberingReferences(),
    );

    return transactionNumber;
  }

  private resolveUnissuedTransactionNumber(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      excludedVoucherId,
      requestedTransactionNo,
      temporaryTransactionNo,
    }: { branchUnitId: number; companyId: number; excludedVoucherId?: bigint; requestedTransactionNo?: string | null; temporaryTransactionNo: string },
  ) {
    return resolveUnissuedTransactionNumber(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CashVoucherModuleCode,
        requestedTransactionNumber: requestedTransactionNo,
        temporaryTransactionNumber: temporaryTransactionNo,
        isIssued: (transactionNo, context) => this.isTransactionNoIssued(tx, companyId, branchUnitId, transactionNo, context.scope, excludedVoucherId),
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
    const normalizedRequested = cleanOptional(requestedTransactionNo);
    if (!normalizedRequested || normalizedRequested === currentTransactionNo) {
      return currentTransactionNo;
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CashVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );

    const isDuplicate = await this.isTransactionNoIssued(tx, companyId, branchUnitId, normalizedRequested, sequenceScope.scope, excludedVoucherId);

    if (isDuplicate) {
      throw new ConflictException(`Transaction number "${normalizedRequested}" is already in use.`);
    }

    return normalizedRequested;
  }

  private async isTransactionNoIssued(
    tx: PrismaWriteClient,
    companyId: number,
    branchUnitId: number | null,
    transactionNo: string,
    scope: 'all' | 'branch' = 'branch',
    excludedVoucherId?: bigint,
  ) {
    const existing = await tx.cashVoucher.findFirst({
      where: {
        companyId,
        ...(scope === 'branch' && branchUnitId ? { branchUnitId } : {}),
        transactionNo: transactionNo,
        ...(excludedVoucherId ? { id: { not: excludedVoucherId } } : {}),
      },
      select: { id: true },
    });

    return Boolean(existing);
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number | null): Promise<number> {
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(requestedBranchUnitId ? { id: requestedBranchUnitId } : {}),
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

  private normalizeStatus(statusInput?: string): CashVoucherStatus {
    if (!statusInput?.trim()) {
      return CashVoucherStatus.DRAFT;
    }

    const normalized = statusInput
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (normalized === 'FOR_APPROVAL' || normalized === 'FORAPPROVAL') return CashVoucherStatus.FOR_APPROVAL;
    if (normalized === 'APPROVED') return CashVoucherStatus.POSTED;
    if (normalized === 'POSTED') return CashVoucherStatus.POSTED;
    if (normalized === 'DISAPPROVED') return CashVoucherStatus.DISAPPROVED;
    if (normalized === 'CANCELLED' || normalized === 'CANCELED') return CashVoucherStatus.CANCELLED;
    return CashVoucherStatus.DRAFT;
  }

  private requiresSubmissionValidation(status: CashVoucherStatus) {
    return status !== CashVoucherStatus.DRAFT && status !== CashVoucherStatus.CANCELLED && status !== CashVoucherStatus.DISAPPROVED;
  }

  /** Submitting (For Approval or Posted) follows the approval rule matching the voucher total debit; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: CashVoucherStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== CashVoucherStatus.FOR_APPROVAL && requestedStatus !== CashVoucherStatus.POSTED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, CashVoucherModuleCode, amount);
    return path.length ? CashVoucherStatus.FOR_APPROVAL : CashVoucherStatus.POSTED;
  }

  /** Approval amount: total debit of the voucher's accounting entries (the journal the approval inbox reads). */
  private getApprovalAmount(journalEntries: Array<{ debit?: unknown }> | undefined, fallback: unknown) {
    const debit = (journalEntries ?? []).reduce((sum, entry) => sum + Number(entry.debit || 0), 0);
    return debit > 0 ? debit : Number(fallback || 0);
  }

  private async applySubmissionAuditData(tx: Prisma.TransactionClient, voucherId: bigint, status: CashVoucherStatus, userId: number | null) {
    if (status !== CashVoucherStatus.POSTED) {
      return;
    }

    const now = new Date();

    await tx.cashVoucher.update({
      where: {
        id: voucherId,
      },
      data: {
        approvedByUserId: userId,
        approvedAt: now,
        postedByUserId: userId,
        postedAt: now,
      },
    });
  }

  private async updateJournalEntryHeaderStatus(tx: Prisma.TransactionClient, companyId: number, voucherId: bigint, status: CashVoucherStatus) {
    await tx.journalEntryHeader.updateMany({
      where: {
        companyId,
        referenceId: voucherId,
        referenceType: CashVoucherReferenceType,
      },
      data: {
        status: this.getJournalEntryStatus(status),
      },
    });
  }

  private getJournalEntryStatus(status: CashVoucherStatus) {
    switch (status) {
      case CashVoucherStatus.FOR_APPROVAL:
        return 'For Approval';
      case CashVoucherStatus.POSTED:
        return 'Posted';
      case CashVoucherStatus.DISAPPROVED:
        return 'Disapproved';
      case CashVoucherStatus.CANCELLED:
        return 'Cancelled';
      default:
        return 'Draft';
    }
  }

  private validateSubmittedHeader(dto: Pick<Partial<CreateCashVoucherDto>, 'partyCode' | 'partyName'>) {
    if (!dto.partyCode?.trim()) {
      throw new BadRequestException('Party code is required before submission.');
    }

    if (!dto.partyName?.trim()) {
      throw new BadRequestException('Party name is required before submission.');
    }
  }

  private getPartyName(
    party: {
      classification?: string | null;
      firstName?: string | null;
      lastName?: string | null;
      middleName?: string | null;
      partyName?: string | null;
      suffixName?: string | null;
      tradeName?: string | null;
    },
    fallback?: string | null,
  ) {
    if (party.tradeName?.trim()) return party.tradeName.trim();
    if (party.partyName?.trim()) return party.partyName.trim();

    const parts = [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).map((p) => p!.trim());
    if (parts.length > 0) return parts.join(' ');

    return fallback?.trim() || 'Unnamed Party';
  }

  private getActiveCompanyId(user: AuthUser): number {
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

    if (user.companyId === companyId && user.permissions.includes(`${CashVoucherModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage cash vouchers.');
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

    return user.companyId === companyId && user.permissions.includes(`${CashVoucherModuleCode}:${action}`);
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

  private throwFriendlyPrismaError(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new ConflictException('A Cash Voucher with this transaction number already exists.');
      }
    }
  }

  private async writeAuditEvent(
    inputOrUser: ServiceAuditInput | AuthUser,
    companyId?: number,
    recordId?: bigint | string | number,
    transNo?: string,
    action?: string,
    description?: string,
    details?: AuditLogDetails,
    client: Prisma.TransactionClient | BooksPrismaService['persistence'] = this.prisma,
  ) {
    if ('user' in inputOrUser) {
      return writeModuleAuditEvent(this.core, { module: 'Cash Voucher', entityType: 'CashVoucher' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Cash Voucher', entityType: 'CashVoucher' },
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

type StatusRecord = { status: CashVoucherStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<CashVoucherStatus, readonly CashVoucherStatus[]> = {
  [CashVoucherStatus.DRAFT]: [CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED],
  [CashVoucherStatus.FOR_APPROVAL]: [CashVoucherStatus.DRAFT, CashVoucherStatus.POSTED, CashVoucherStatus.DISAPPROVED, CashVoucherStatus.CANCELLED],
  [CashVoucherStatus.POSTED]: [CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.CANCELLED],
  [CashVoucherStatus.DISAPPROVED]: [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.CANCELLED],
  [CashVoucherStatus.CANCELLED]: [],
  [CashVoucherStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: CashVoucherStatus): void {
  if (record.status === target) return;
  if (record.status === CashVoucherStatus.POSTED || record.postedAt) {
    throw new BadRequestException(
      target === CashVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === CashVoucherStatus.CANCELLED && record.status === CashVoucherStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === CashVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== CashVoucherStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
