import { resolveCashAdvanceReleaseAccount } from '../cash-advance/copy-from/cash-advance-release-account';
import {
  getGeneratedLineKind,
  parsePaymentVoucherLineSource,
  pickPaymentVoucherLineSource,
  resolvePaymentVoucherSourceLinks,
  resolvePaymentVoucherSourceModule,
  type PaymentVoucherSourceModule,
} from '../cash-voucher/utils/payment-voucher-source';
import { resolveDisbursementVoucherPaymentType } from '../cash-voucher/utils/payment-voucher-payment-type.util';
import { RequestForPaymentCopySourceService, toPaymentVoucherCopiedLines } from '../request-for-payment/copy-from/request-for-payment-copy-source.service';
import { toStoredSourceLines } from '../cash-voucher/utils/voucher-line-consumption.util';
import { RfpReservingDisbursementVoucherStatuses } from '../request-for-payment/utils/request-for-payment-balance.util';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import {
  DisbursementVoucherStatus,
  ChartAccount,
  ChartAccountStatus,
  ChartAccountType,
  Party,
  PartyAddress,
  PartyStatus,
  Prisma,
  ProjectMaintenance,
  DisbursementType,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { toJsonInput } from '../../../common/utils/prisma-json.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { FundLifecycleSyncService } from '../../financial-setup/funds/services/fund-lifecycle-sync.service';
import { assertVoucherBankCheckNumbersAvailable } from '../../financial-setup/bank-accounts/bank-accounts.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTaxId } from '../../../common/utils/tax.util';
import { AccountsPayableVoucherCopySourceService } from '../../accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service';
import { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { AdvanceToSupplierCopySourceService } from '../advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service';
import { CashAdvanceCopySourceService } from '../cash-advance/copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from '../cash-advance/cash-advance-settlement.service';
import { CashAdvanceSettlementDocumentPurpose, PaymentTypeClassification } from '#gr8neo/prisma/books';
import { listDisbursementVoucherChecks } from './utils/disbursement-voucher-checks.util';
import { PettyCashReplenishmentCopySourceService } from '../petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service';
import { RevolvingFundReplenishmentCopySourceService } from '../revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { DisbursementVoucherDetailDto } from './dto/disbursement-voucher-detail.dto';
import { CreateDisbursementVoucherDto } from './dto/create-disbursement-voucher.dto';
import { GetDisbursementVoucherListQueryDto } from './dto/get-disbursement-voucher-list-query.dto';
import { JournalEntryDto } from './dto/journal-entry.dto';
import { UpdateDisbursementVoucherDto } from './dto/update-disbursement-voucher.dto';
import { UpdateDisbursementVoucherStatusDto } from './dto/update-disbursement-voucher-status.dto';
import { mapDisbursementVoucher } from './mappers/disbursement-voucher.mapper';
import { DisbursementVoucherInclude } from './prisma/disbursement-voucher.include';
import { DisbursementVoucherAccountingService, DisbursementVoucherReferenceType, isSourceDetailRow } from './services/disbursement-voucher-accounting.service';
export const DisbursementVoucherModuleCode = 'DV';
import type { DisbursementVoucherJournalEntry, DisbursementVoucherWithDetails } from './types/disbursement-voucher-with-details.type';
import { roundCurrency } from './utils/disbursement-voucher-totals.util';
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
  input: DisbursementVoucherDetailDto;
  party: PartyWithAddresses | null;
  responsibilityCenter: ResponsibilityCenter | null;
  disbursementType: DisbursementType | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount;
  input: JournalEntryDto;
  party: PartyWithAddresses | null;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class DisbursementVoucherService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly accountingService: DisbursementVoucherAccountingService,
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

  async findAll(user: AuthUser, query: GetDisbursementVoucherListQueryDto) {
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
      this.prisma.disbursementVoucher.findMany({
        where,
        include: DisbursementVoucherInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.disbursementVoucher.count({ where }),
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
        moduleScope: DisbursementVoucherModuleCode,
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
      entityType: 'DisbursementVoucher',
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
      `Disbursement Voucher ${voucher.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: voucher.status },
    );

    return { message: 'Disbursement voucher view recorded.' };
  }

  async create(user: AuthUser, dto: CreateDisbursementVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const requestedStatus = this.normalizeStatus(dto.status || DisbursementVoucherStatus.DRAFT);
    const targetStatus = await this.resolveCreationStatus(companyId, requestedStatus, normalized.amount);
    const temporaryTransactionNo = !this.keepsTemporaryNumber(targetStatus)
      ? null
      : await generateTemporaryTransactionNumberForCompanyBranch(
          this.prisma,
          {
            branchUnitId,
            companyId,
            moduleCode: DisbursementVoucherModuleCode,
          },
          this.core.numberingReferences(),
        );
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
        await assertVoucherBankCheckNumbersAvailable(tx, {
          companyId,
          paymentDetails: effectiveDto.paymentDetails,
          details: effectiveDto.details ?? [],
          document: 'DV',
        });
        const requestedTransactionNo = effectiveDto.voucherNo || effectiveDto.transactionNo;
        const transactionNo = temporaryTransactionNo
          ? await this.resolveUnissuedTransactionNumber(tx, { branchUnitId, companyId, requestedTransactionNo, temporaryTransactionNo })
          : await this.resolveTransactionNumberForCreate(tx, { branchUnitId, companyId, requestedTransactionNo });
        await this.accountsPayableVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'disbursement-voucher',
        });
        await this.advanceToSupplierCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'disbursement-voucher',
        });
        const cashAdvanceReleaseConfirmations = await this.cashAdvanceCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'disbursement-voucher',
          releaseConfirmation: dto.cashAdvanceReleaseConfirmation,
        });
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || dto.partyCode?.trim() || '',
          target: 'disbursement-voucher',
        });
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'disbursement-voucher',
        });
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
          partyId: references.party?.id ?? null,
          target: 'disbursement-voucher',
        });
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'DV',
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || null,
          partyId: references.party?.id ?? null,
        });
        if (fundId) {
          await this.fundLifecycle.validateFundSource(tx, {
            companyId,
            target: 'DV',
            fundId,
            purpose: dto.fundSourcePurpose,
            partyId: references.party?.id ?? null,
            currencyCode: normalized.currencyCode,
            lines: references.details.map((line) => ({ accountId: line.account?.id ?? null, debit: Number(line.input.debit || 0) })),
            isSubmission: this.requiresSubmissionValidation(targetStatus),
          });
        }
        const paymentType = await resolveDisbursementVoucherPaymentType(tx, companyId, {
          paymentTypeId: effectiveDto.paymentTypeId,
          paymentMethod: effectiveDto.paymentMethod,
        });

        const created = await tx.disbursementVoucher.create({
          data: {
            companyId,
            branchUnitId,
            partyId: references.party?.id ?? null,
            creditAccountId: references.creditAccount?.id ?? null,
            transactionNo: transactionNo,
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
            paymentDetails: toJsonInput(effectiveDto.paymentDetails),
            attachments: toJsonInput(effectiveDto.attachments),
            partyCodeSnapshot: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || '',
            partyNameSnapshot: references.party ? this.getPartyName(references.party, effectiveDto.partyName) : effectiveDto.partyName?.trim() || '',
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
            temporaryTransactionNo,
            createdByUserId: user.id ? Number(user.id) : null,
          },
          include: DisbursementVoucherInclude,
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
            documentType: 'DV',
            documentId: created.id,
            purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
          });
        }

        const saved = await tx.disbursementVoucher.findUniqueOrThrow({
          where: { id: created.id },
          include: DisbursementVoucherInclude,
        });
        await this.assertCheckNumbersForSubmission(tx, saved.id, saved.status);
        await this.cashAdvanceCopySourceService.recordReleaseConfirmations(tx, user, cashAdvanceReleaseConfirmations, 'DV', saved.id, saved.transactionNo);
        await this.cashAdvanceSettlementService.stampReleaseDueDates(tx, 'DV', created.id);
        await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'DV', created.id);
        await this.fundLifecycle.syncForVoucher(tx, user, 'DV', created.id);

        await this.writeAuditEvent(
          user,
          companyId,
          created.id,
          created.transactionNo,
          'CREATE',
          `Disbursement Voucher ${created.transactionNo} was created${targetStatus === DisbursementVoucherStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
          { status: created.status },
          tx,
        );

        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime.signalApprovalSubmitted(companyId, DisbursementVoucherReferenceType, voucher.status);

      const mapped = (await this.mapWithAuditUsers([voucher]))[0];
      const permissions = this.getPermissions(user, companyId);

      return {
        message: 'Disbursement Voucher created successfully.',
        data: mapped,
        voucher: mapped,
        permissions,
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateDisbursementVoucherDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);

    if (current.status !== DisbursementVoucherStatus.DRAFT || current.postedAt) {
      throw new BadRequestException('Only an unposted draft disbursement voucher can be edited.');
    }

    const branchUnitId = current.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    const normalized = await this.normalizeVoucherInput(companyId, {
      ...dto,
      partyCode: dto.partyCode ?? current.partyCodeSnapshot,
      partyName: dto.partyName ?? current.partyNameSnapshot,
      documentDate: dto.documentDate ?? current.documentDate.toISOString(),
      details: dto.details ?? [],
    });
    const requestedStatus = this.normalizeStatus(dto.status || current.status);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, normalized.amount);
    const temporaryTransactionNo =
      !this.keepsTemporaryNumber(targetStatus) || (targetStatus !== DisbursementVoucherStatus.DRAFT && !current.temporaryTransactionNo)
        ? null // Posting issues the official number; a resubmitted voucher that already has one keeps it.
        : (current.temporaryTransactionNo ??
          (await generateTemporaryTransactionNumberForCompanyBranch(
            this.prisma,
            {
              branchUnitId,
              companyId,
              moduleCode: DisbursementVoucherModuleCode,
            },
            this.core.numberingReferences(),
          )));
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
        await assertVoucherBankCheckNumbersAvailable(tx, {
          companyId,
          paymentDetails: dto.paymentDetails ?? current.paymentDetails,
          details: dto.details ?? current.details,
          document: 'DV',
          documentId: voucherId,
        });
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
          target: 'disbursement-voucher',
        });
        await this.advanceToSupplierCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'disbursement-voucher',
        });
        const cashAdvanceReleaseConfirmations = await this.cashAdvanceCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'disbursement-voucher',
          releaseConfirmation: dto.cashAdvanceReleaseConfirmation,
        });
        await this.journalVoucherCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currentTargetId: voucherId,
          currencyCode: normalized.currencyCode,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          target: 'disbursement-voucher',
        });
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'disbursement-voucher',
        });
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, {
          branchUnitId,
          companyId,
          currencyCode: normalized.currencyCode,
          currentTargetId: voucherId,
          details,
          partyCode: references.party?.partyCodeNo || effectiveDto.partyCode?.trim() || current.partyCodeSnapshot,
          partyId: references.party?.id ?? current.partyId,
          target: 'disbursement-voucher',
        });
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'DV',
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
            target: 'DV',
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
        const previousRequestIds = await this.requestForPaymentCopySourceService.findRequestIdsForVoucher(tx, 'DV', voucherId);
        const paymentType =
          dto.paymentTypeId !== undefined || dto.paymentMethod !== undefined || !current.paymentTypeId
            ? await resolveDisbursementVoucherPaymentType(tx, companyId, {
                paymentTypeId: dto.paymentTypeId,
                paymentMethod: dto.paymentMethod !== undefined ? dto.paymentMethod : current.paymentMethod,
              })
            : { paymentMethod: current.paymentMethod, paymentTypeId: current.paymentTypeId };

        await tx.disbursementVoucher.update({
          where: { id: voucherId },
          data: {
            partyId: references.party !== undefined ? (references.party?.id ?? null) : current.partyId,
            creditAccountId: references.creditAccount !== undefined ? (references.creditAccount?.id ?? null) : current.creditAccountId,
            transactionNo: transactionNo,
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
            paymentDetails: toJsonInput(dto.paymentDetails !== undefined ? dto.paymentDetails : current.paymentDetails),
            attachments: toJsonInput(dto.attachments !== undefined ? dto.attachments : current.attachments),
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
            temporaryTransactionNo,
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

        if (currentReimbursementId || cashAdvanceReimbursementId) {
          await this.cashAdvanceSettlementService.validateLinkedSettlement(tx, user, 'DV', voucherId, true);
        }

        const saved = await tx.disbursementVoucher.findUniqueOrThrow({
          where: { id: voucherId },
          include: DisbursementVoucherInclude,
        });
        await this.assertCheckNumbersForSubmission(tx, saved.id, saved.status);
        await this.cashAdvanceCopySourceService.recordReleaseConfirmations(tx, user, cashAdvanceReleaseConfirmations, 'DV', saved.id, saved.transactionNo);
        await this.cashAdvanceSettlementService.stampReleaseDueDates(tx, 'DV', voucherId);
        await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'DV', voucherId, previousRequestIds);
        await this.fundLifecycle.syncForVoucher(tx, user, 'DV', voucherId);

        await this.writeAuditEvent(
          user,
          companyId,
          saved.id,
          saved.transactionNo,
          'UPDATE',
          `Disbursement Voucher ${saved.transactionNo} was saved.`,
          { fromStatus: current.status, status: saved.status },
          tx,
        );

        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime.signalApprovalSubmitted(companyId, DisbursementVoucherReferenceType, voucher.status);

      const mapped = (await this.mapWithAuditUsers([voucher]))[0];
      const permissions = this.getPermissions(user, companyId);

      return {
        message: 'Disbursement Voucher updated successfully.',
        data: mapped,
        voucher: mapped,
        permissions,
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateDisbursementVoucherStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const requestedStatus = this.normalizeStatus(dto.status);
    const requiredAction = requestedStatus === DisbursementVoucherStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, current.amount);
    assertTransactionStatusChange(current, targetStatus);

    if (current.status === targetStatus) {
      const mapped = (await this.mapWithAuditUsers([current]))[0];
      return {
        message: 'Disbursement Voucher status is already up to date.',
        data: mapped,
        voucher: mapped,
        permissions: this.getPermissions(user, companyId),
      };
    }

    if (targetStatus === DisbursementVoucherStatus.FOR_APPROVAL || targetStatus === DisbursementVoucherStatus.POSTED) {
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
    const auditData: Prisma.DisbursementVoucherUpdateInput = {
      status: targetStatus,
      updatedByUserId: userId,
    };

    if (targetStatus === DisbursementVoucherStatus.POSTED) {
      auditData.approvedByUserId = userId;
      auditData.approvedAt = now;
      auditData.postedByUserId = userId;
      auditData.postedAt = now;
    } else if (targetStatus === DisbursementVoucherStatus.DISAPPROVED) {
      auditData.disapprovedByUserId = userId;
      auditData.disapprovedAt = now;
    } else if (targetStatus === DisbursementVoucherStatus.CANCELLED) {
      auditData.cancelledByUserId = userId;
      auditData.cancelledAt = now;
    }

    const voucher = await this.prisma.$transaction(async (tx) => {
      // Leaving Disapproved/Cancelled makes the voucher reserve its RFP lines again: re-check them under the lock.
      const reserving: readonly DisbursementVoucherStatus[] = RfpReservingDisbursementVoucherStatuses;
      if (!reserving.includes(current.status) && reserving.includes(targetStatus)) {
        await assertVoucherBankCheckNumbersAvailable(tx, {
          companyId,
          paymentDetails: current.paymentDetails,
          details: current.details,
          document: 'DV',
          documentId: voucherId,
        });
        await this.requestForPaymentCopySourceService.validateCopiedDetails(tx, {
          companyId,
          voucherType: 'DV',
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
          target: 'disbursement-voucher' as const,
        };
        await this.pettyCashReplenishmentCopySourceService.validateCopiedDetails(tx, sourceCheck);
        await this.revolvingFundReplenishmentCopySourceService.validateCopiedDetails(tx, sourceCheck);
        if (current.fundId) {
          await this.fundLifecycle.validateFundSource(tx, {
            companyId,
            target: 'DV',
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
      // A voucher posted through a status change is issued here; For Approval waits for the final approval.
      if (current.temporaryTransactionNo && !this.keepsTemporaryNumber(targetStatus)) {
        const branchUnitId = current.branchUnitId ?? (await this.resolveBranchUnitId(companyId));
        auditData.transactionNo = await this.resolveTransactionNumberForCreate(tx, {
          branchUnitId,
          companyId,
          excludedVoucherId: voucherId,
          requestedTransactionNo: pickRequestedTransactionNumber(current.temporaryTransactionNo, current.transactionNo),
        });
        auditData.temporaryTransactionNo = null;
      }
      const updated = await tx.disbursementVoucher.update({
        where: { id: voucherId },
        data: auditData,
        include: DisbursementVoucherInclude,
      });

      await this.assertCheckNumbersForSubmission(tx, voucherId, targetStatus);
      await this.updateJournalEntryHeaderStatus(tx, companyId, voucherId, targetStatus);
      // Posting closes a fully paid Request for Payment; cancelling or disapproving reopens it.
      await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'DV', voucherId);
      if (targetStatus === DisbursementVoucherStatus.POSTED) await this.cashAdvanceSettlementService.validateLinkedSettlement(tx, user, 'DV', voucherId);
      // A cancelled release no longer releases its Cash Advance.
      else await this.cashAdvanceSettlementService.stampReleaseDueDates(tx, 'DV', voucherId);
      // Posting a check-free fund payment funds the fund; cancelling undoes it.
      await this.fundLifecycle.syncForVoucher(tx, user, 'DV', voucherId);

      await this.writeAuditEvent(
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'STATUS_CHANGE',
        `Disbursement Voucher ${updated.transactionNo} status changed from ${current.status} to ${updated.status}.`,
        { fromStatus: current.status, status: updated.status },
        tx,
      );

      return updated;
    });
    this.realtime.signalApprovalSubmitted(companyId, DisbursementVoucherReferenceType, voucher.status);

    const saved = (await this.attachJournalEntries([voucher]))[0];
    const mapped = (await this.mapWithAuditUsers([saved]))[0];

    return {
      message: 'Disbursement Voucher status updated successfully.',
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

    const existing = await this.prisma.disbursementVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Disbursement Voucher record not found.');
    }
    assertDraftCanBeDeleted(existing);

    const userId = user.id ? Number(user.id) : null;
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.disbursementVoucher.update({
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
        `Draft Disbursement Voucher ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { message: 'Disbursement Voucher draft deleted successfully.' };
  }

  private buildListWhere(companyId: number, branchUnitId?: number, query: GetDisbursementVoucherListQueryDto = {}): Prisma.DisbursementVoucherWhereInput {
    const search = query.search?.trim();
    const startDate = query.documentDateFrom || query.startDate;
    const endDate = query.documentDateTo || query.endDate;
    const dateFrom = startDate ? new Date(startDate) : undefined;
    const dateTo = endDate ? new Date(endDate) : undefined;
    const searchConditions: Prisma.DisbursementVoucherWhereInput[] = [];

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

  private buildOrderBy(query: GetDisbursementVoucherListQueryDto): Prisma.DisbursementVoucherOrderByWithRelationInput[] {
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
    const baseWhere: Prisma.DisbursementVoucherWhereInput = {
      companyId,
      deletedAt: null,
      ...(branchUnitId ? { branchUnitId } : {}),
    };

    const counts = await this.prisma.disbursementVoucher.groupBy({
      by: ['status'],
      where: baseWhere,
      _count: { id: true },
    });

    const countsMap = new Map<DisbursementVoucherStatus, number>();
    for (const item of counts) {
      countsMap.set(item.status, item._count.id);
    }

    const totalVouchers = await this.prisma.disbursementVoucher.count({ where: baseWhere });

    return {
      totalVouchers,
      draftVouchers: countsMap.get(DisbursementVoucherStatus.DRAFT) ?? 0,
      forApprovalVouchers: countsMap.get(DisbursementVoucherStatus.FOR_APPROVAL) ?? 0,
      postedVouchers: countsMap.get(DisbursementVoucherStatus.POSTED) ?? 0,
      disapprovedVouchers: countsMap.get(DisbursementVoucherStatus.DISAPPROVED) ?? 0,
      cancelledVouchers: countsMap.get(DisbursementVoucherStatus.CANCELLED) ?? 0,
    };
  }

  private async mapWithAuditUsers(records: DisbursementVoucherWithDetails[]) {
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
    return records.map((record) => mapDisbursementVoucher(record, userNames));
  }

  private async findVoucherOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const voucher = await this.prisma.disbursementVoucher.findFirst({
      where: {
        id,
        companyId,
        deletedAt: null,
        ...(branchUnitId ? { branchUnitId } : {}),
      },
      include: DisbursementVoucherInclude,
    });

    if (!voucher) {
      throw new NotFoundException('Disbursement Voucher record not found.');
    }

    return (await this.attachJournalEntries([voucher]))[0];
  }

  private async attachJournalEntries<T extends Prisma.DisbursementVoucherGetPayload<{ include: typeof DisbursementVoucherInclude }>>(
    vouchers: T[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<Array<T & { journalEntries: DisbursementVoucherJournalEntry[] }>> {
    if (vouchers.length === 0) {
      return [];
    }

    const journalEntryHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: {
          in: vouchers.map((voucher) => voucher.id),
        },
        referenceType: DisbursementVoucherReferenceType,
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

    const journalEntriesByReferenceId = new Map<string, DisbursementVoucherJournalEntry[]>();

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
    await tx.disbursementVoucherDetail.deleteMany({
      where: { dvId: voucherId },
    });

    if (details.length === 0) {
      return;
    }

    await tx.disbursementVoucherDetail.createMany({
      data: await Promise.all(
        details.map(async (line, index) => ({
          dvId: voucherId,
          companyId,
          branchUnitId,
          lineNumber: line.input.lineNumber || index + 1,
          disbursementTypeId: line.disbursementType?.id ?? null,
          disbursementTypeSnapshot: line.disbursementType?.name ?? cleanOptional(line.input.disbursementTypeSnapshot) ?? null,
          accountId: line.account?.id ?? parseOptionalPositiveBigIntId(line.input.accountId) ?? null,
          accountCodeSnapshot: (line.account?.accountCode || line.input.accountCode || '').trim(),
          accountTitleSnapshot: (line.account?.accountTitle || line.input.accountTitle || '').trim(),
          generatedKind: getGeneratedLineKind(line.input.id),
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
          requestForPaymentScheduleId: line.input.requestForPaymentDetailId ? cleanOptional(line.input.requestForPaymentScheduleId) : null,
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
    status: DisbursementVoucherStatus,
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        companyId,
        referenceId: voucherId,
        referenceType: DisbursementVoucherReferenceType,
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
        referenceType: DisbursementVoucherReferenceType,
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

  private async normalizeVoucherInput(companyId: number, dto: Partial<CreateDisbursementVoucherDto>) {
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
    details: DisbursementVoucherDetailDto[],
    voucherAmount: number,
    sourceModule: PaymentVoucherSourceModule | null,
  ): DisbursementVoucherDetailDto[] {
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

  private isAccountsPayableVoucherCopiedSourceDetail(detail: DisbursementVoucherDetailDto) {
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
    dto: Partial<CreateDisbursementVoucherDto>,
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
            ? await tx.disbursementType.findFirst({
                where: {
                  companyId,
                  status: 'ACTIVE',
                  ...(disbursementTypeId ? { id: disbursementTypeId } : { name: disbursementTypeName! }),
                  ...(isCashAdvanceLine ? {} : { expenseCoa: { accountCode: account?.accountCode } }),
                },
              })
            : null;
        const collectionType =
          !isCashAdvanceLine && !disbursementType && !disbursementTypeId && disbursementTypeName
            ? await tx.collectionType.findFirst({
                where: { companyId, name: disbursementTypeName, status: 'ACTIVE', revenueCoa: { accountCode: account?.accountCode } },
              })
            : null;
        const serviceType =
          !isCashAdvanceLine && !disbursementType && !collectionType && !disbursementTypeId && disbursementTypeName
            ? await tx.serviceMaintenance.findFirst({
                where: {
                  companyId,
                  serviceName: disbursementTypeName,
                  deletedAt: null,
                  status: 'ACTIVE',
                  OR: [{ revenueCoa: { accountCode: account?.accountCode } }, { expenseCoa: { accountCode: account?.accountCode } }],
                },
              })
            : null;
        if ((line.disbursementTypeId || disbursementTypeName) && !disbursementType && !collectionType && !serviceType)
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
        moduleCode: DisbursementVoucherModuleCode,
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
        moduleCode: DisbursementVoucherModuleCode,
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
        moduleCode: DisbursementVoucherModuleCode,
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
    const existing = await tx.disbursementVoucher.findFirst({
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

  private normalizeStatus(statusInput?: string): DisbursementVoucherStatus {
    if (!statusInput?.trim()) {
      return DisbursementVoucherStatus.DRAFT;
    }

    const normalized = statusInput
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (normalized === 'FOR_APPROVAL' || normalized === 'FORAPPROVAL') return DisbursementVoucherStatus.FOR_APPROVAL;
    if (normalized === 'APPROVED') return DisbursementVoucherStatus.POSTED;
    if (normalized === 'POSTED') return DisbursementVoucherStatus.POSTED;
    if (normalized === 'DISAPPROVED') return DisbursementVoucherStatus.DISAPPROVED;
    if (normalized === 'CANCELLED' || normalized === 'CANCELED') return DisbursementVoucherStatus.CANCELLED;
    return DisbursementVoucherStatus.DRAFT;
  }

  private async resolveCreationStatus(companyId: number, requestedStatus: DisbursementVoucherStatus, amount: Prisma.Decimal.Value) {
    return this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, amount);
  }

  /** A voucher keeps its temporary number until it is posted; approval or a direct post issues the official one. */
  private keepsTemporaryNumber(status: DisbursementVoucherStatus) {
    return (
      status === DisbursementVoucherStatus.DRAFT ||
      status === DisbursementVoucherStatus.FOR_APPROVAL ||
      status === DisbursementVoucherStatus.DISAPPROVED ||
      status === DisbursementVoucherStatus.CANCELLED
    );
  }

  private requiresSubmissionValidation(status: DisbursementVoucherStatus) {
    return status !== DisbursementVoucherStatus.DRAFT && status !== DisbursementVoucherStatus.CANCELLED && status !== DisbursementVoucherStatus.DISAPPROVED;
  }

  /** Submitting (For Approval or Posted) follows the approval rule matching the voucher amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: DisbursementVoucherStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== DisbursementVoucherStatus.FOR_APPROVAL && requestedStatus !== DisbursementVoucherStatus.POSTED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, DisbursementVoucherModuleCode, amount);
    return path.length ? DisbursementVoucherStatus.FOR_APPROVAL : DisbursementVoucherStatus.POSTED;
  }

  private async applySubmissionAuditData(tx: Prisma.TransactionClient, voucherId: bigint, status: DisbursementVoucherStatus, userId: number | null) {
    if (status !== DisbursementVoucherStatus.POSTED) {
      return;
    }

    const now = new Date();

    await tx.disbursementVoucher.update({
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

  private async updateJournalEntryHeaderStatus(tx: Prisma.TransactionClient, companyId: number, voucherId: bigint, status: DisbursementVoucherStatus) {
    await tx.journalEntryHeader.updateMany({
      where: {
        companyId,
        referenceId: voucherId,
        referenceType: DisbursementVoucherReferenceType,
      },
      data: {
        status: this.getJournalEntryStatus(status),
      },
    });
  }

  private getJournalEntryStatus(status: DisbursementVoucherStatus) {
    switch (status) {
      case DisbursementVoucherStatus.FOR_APPROVAL:
        return 'For Approval';
      case DisbursementVoucherStatus.POSTED:
        return 'Posted';
      case DisbursementVoucherStatus.DISAPPROVED:
        return 'Disapproved';
      case DisbursementVoucherStatus.CANCELLED:
        return 'Cancelled';
      default:
        return 'Draft';
    }
  }

  /**
   * A check payment (Payment Type classified CHECK) must name its check numbers before it is submitted, so the
   * Cash Advance or reimbursement it pays waits for Cash and Check Release instead of counting as paid on posting.
   */
  private async assertCheckNumbersForSubmission(tx: Prisma.TransactionClient, voucherId: bigint, status: DisbursementVoucherStatus) {
    if (status !== DisbursementVoucherStatus.FOR_APPROVAL && status !== DisbursementVoucherStatus.POSTED) return;
    const voucher = await tx.disbursementVoucher.findUnique({
      where: { id: voucherId },
      select: {
        amount: true,
        documentDate: true,
        creditAccountId: true,
        partyNameSnapshot: true,
        paymentDetails: true,
        paymentType: { select: { classification: true } },
        details: { select: { accountId: true, checkNo: true, checkDate: true, credit: true, debit: true, netPayableAmount: true, partyNameSnapshot: true } },
      },
    });
    if (voucher?.paymentType?.classification !== PaymentTypeClassification.CHECK) return;
    if (!listDisbursementVoucherChecks(voucher).length) {
      throw new BadRequestException('Enter the Check No. before submitting a check payment. Its checks are released in Cash and Check Release.');
    }
  }

  private validateSubmittedHeader(dto: Pick<Partial<CreateDisbursementVoucherDto>, 'partyCode' | 'partyName' | 'paymentMethod'>) {
    if (!dto.partyCode?.trim()) {
      throw new BadRequestException('Party code is required before submission.');
    }

    if (!dto.partyName?.trim()) {
      throw new BadRequestException('Party name is required before submission.');
    }

    if (!dto.paymentMethod?.trim()) {
      throw new BadRequestException('Payment method is required before submission.');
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

    if (user.companyId === companyId && user.permissions.includes(`${DisbursementVoucherModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage disbursement vouchers.');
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

    return user.companyId === companyId && user.permissions.includes(`${DisbursementVoucherModuleCode}:${action}`);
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
        throw new ConflictException('A Disbursement Voucher with this transaction number already exists.');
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
      return writeModuleAuditEvent(this.core, { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' },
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

type StatusRecord = { status: DisbursementVoucherStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<DisbursementVoucherStatus, readonly DisbursementVoucherStatus[]> = {
  [DisbursementVoucherStatus.DRAFT]: [DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED],
  [DisbursementVoucherStatus.FOR_APPROVAL]: [
    DisbursementVoucherStatus.DRAFT,
    DisbursementVoucherStatus.POSTED,
    DisbursementVoucherStatus.DISAPPROVED,
    DisbursementVoucherStatus.CANCELLED,
  ],
  // Posted is final (see assertTransactionStatusChange); undoing it needs Void or Reverse.
  [DisbursementVoucherStatus.POSTED]: [],
  [DisbursementVoucherStatus.DISAPPROVED]: [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.CANCELLED],
  [DisbursementVoucherStatus.CANCELLED]: [],
  [DisbursementVoucherStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: DisbursementVoucherStatus): void {
  if (record.status === target) return;
  if (record.status === DisbursementVoucherStatus.POSTED || record.postedAt) {
    throw new BadRequestException(
      target === DisbursementVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === DisbursementVoucherStatus.CANCELLED && record.status === DisbursementVoucherStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === DisbursementVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== DisbursementVoucherStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
