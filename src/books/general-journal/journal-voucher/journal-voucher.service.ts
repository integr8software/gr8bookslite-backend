import { buildJournalVoucherDetails, journalVoucherSourceDetails } from './utils/journal-voucher-details.util';
import { getAuditTrail, writeAuditEvent } from '../../../common/utils/audit-trail.util';
import { CashAdvanceSettlementService } from '../../cash-disbursement/cash-advance/cash-advance-settlement.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { FundLifecycleSyncService } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import {
  ChartAccount,
  ChartAccountStatus,
  CashVoucherStatus,
  DisbursementVoucherStatus,
  JournalVoucherStatus,
  Party,
  PartyClassification,
  PartyStatus,
  Prisma,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { cleanCurrencyCode, cleanOptional, normalizeIdentityValue } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import {
  findTransactionNumberForCompanyBranch,
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateJournalVoucherDto } from './dto/create-journal-voucher.dto';
import { GetJournalVoucherListQueryDto } from './dto/get-journal-voucher-list-query.dto';
import { JournalVoucherLineDto } from './dto/journal-voucher-line.dto';
import { UpdateJournalVoucherStatusDto } from './dto/update-journal-voucher-status.dto';
import { UpdateJournalVoucherDto } from './dto/update-journal-voucher.dto';
import { mapJournalVoucher, mapJournalVoucherListItem } from './mappers/journal-voucher.mapper';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';
import type {
  JournalVoucherBase,
  JournalVoucherJournalEntry,
  JournalVoucherListRow,
  JournalVoucherWithEntries,
} from './types/journal-voucher-with-entries.type';
import { getJournalVoucherTotals, roundCurrency } from './utils/journal-voucher-totals.util';

const JournalVoucherModuleCode = 'JV';
const JournalVoucherReferenceType = 'JV';
const JournalEntryNumberAdvisoryLockNamespace = 7082;
const CashAdvanceLiquidationSourceLockNamespace = 7097n;

type PrismaWriteClient = Prisma.TransactionClient;

type ResolvedJournalVoucherLine = {
  account: ChartAccount;
  input: JournalVoucherLineDto;
  party: Party | null;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class JournalVoucherService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly accountingService: JournalVoucherAccountingService,
    private readonly cashAdvanceSettlement: CashAdvanceSettlementService,
    @Optional() private readonly fundLifecycle?: FundLifecycleSyncService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  private recordFinancialAudit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    companyId: number,
    record: { id: bigint; transactionNo: string; status: string },
    action: string,
  ) {
    const auditClient = 'auditLog' in tx || 'createAuditLog' in tx ? tx : this.core;
    return writeAuditEvent(auditClient, {
      actorUserId: user.id,
      companyId,
      entityType: 'JournalVoucher',
      entityId: record.id.toString(),
      action,
      module: 'Journal Voucher',
      referenceNo: record.transactionNo,
      description: `Journal voucher ${record.transactionNo} ${action.toLowerCase()}.`,
      details: {
        status: record.status,
      },
    });
  }

  async findAll(user: AuthUser, query: GetJournalVoucherListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view journal vouchers.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = await this.buildListWhere(companyId, branchUnitId, query);
    const orderBy = this.buildOrderBy(query);

    const [voucherRows, total, statistics] = await Promise.all([
      this.findListRows(where, orderBy, page, limit, skip),
      this.prisma.journalVoucher.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);
    const userNames = await resolveAuditUserNames(
      this.core,
      voucherRows.flatMap((voucher) => [voucher.createdByUserId, voucher.updatedByUserId]),
    );

    return {
      vouchers: voucherRows.map((voucher) => mapJournalVoucherListItem(voucher, userNames)),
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
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view journal vouchers.');

    const branchUnitId = requestedBranchUnitId ? await this.resolveBranchUnitId(companyId, requestedBranchUnitId) : undefined;
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id), branchUnitId);
    const withEntries = (await this.attachJournalEntries([voucher]))[0];

    return {
      voucher: await this.mapVoucherWithAuditUsers(withEntries),
      permissions: this.getPermissions(user, companyId),
    };
  }

  async findPaymentVoucherUsage(user: AuthUser, requestedBranchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view journal vouchers.');
    const branchUnitId = await this.resolveBranchUnitId(companyId, requestedBranchUnitId);
    const vouchers = await this.prisma.journalVoucher.findMany({
      where: { companyId, branchUnitId, status: { notIn: [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.DISAPPROVED] } },
      select: { id: true, cvId: true, dvId: true, details: { orderBy: { lineNumber: 'asc' } }, status: true },
    });
    // Cash Advance release vouchers: at least one line copies a Cash Advance (line cashAdvanceId).
    const sourceWhere = { companyId, branchUnitId, deletedAt: null, details: { some: { cashAdvanceId: { not: null } } } };
    const [cashVouchers, disbursementVouchers] = await Promise.all([
      this.prisma.cashVoucher.findMany({
        where: { ...sourceWhere, status: CashVoucherStatus.POSTED },
        select: { id: true, transactionNo: true, documentDate: true },
      }),
      this.prisma.disbursementVoucher.findMany({
        where: { ...sourceWhere, status: DisbursementVoucherStatus.POSTED },
        select: { id: true, transactionNo: true, documentDate: true },
      }),
    ]);
    const sourceBalances = await Promise.all(
      [
        ...cashVouchers.map((voucher) => ({ ...voucher, source: 'CV' as const })),
        ...disbursementVouchers.map((voucher) => ({ ...voucher, source: 'DV' as const })),
      ].map(async (voucher) => {
        const availability = await this.cashAdvanceSettlement.getLiquidationSourceAvailability(this.prisma, companyId, voucher.source, voucher.id);
        return {
          id: `source:${voucher.source}:${voucher.id}`,
          status: 'POSTED',
          cvId: voucher.source === 'CV' ? voucher.id.toString() : null,
          dvId: voucher.source === 'DV' ? voucher.id.toString() : null,
          availableAmount: Number(availability?.availableAmount ?? 0),
          releasedAmount: Number(availability?.releasedAmount ?? 0),
          cashAdvanceBalance: Number(availability?.cashAdvanceBalance ?? 0),
          releaseDate: voucher.documentDate?.toISOString().slice(0, 10),
          cashAdvanceId: canAccessModuleAction(user, companyId, voucher.source, PermissionAction.VIEW) ? availability?.cashAdvanceId : undefined,
          cashAdvanceNo: canAccessModuleAction(user, companyId, voucher.source, PermissionAction.VIEW) ? availability?.cashAdvanceNo : undefined,
          cashAdvanceStatus: availability?.cashAdvanceStatus,
          awaitingCheckRelease: availability?.awaitingCheckRelease ?? false,
          sources: [{ source: voucher.source, voucherNo: voucher.transactionNo }],
        };
      }),
    );
    return [
      ...sourceBalances,
      ...vouchers.flatMap((voucher) => {
        const references = [
          ...new Map(
            journalVoucherSourceDetails(voucher)
              .filter((detail) => (detail.source === 'CV' || detail.source === 'DV') && detail.voucherNo)
              .map((detail) => [`${detail.source}:${detail.voucherNo}`, { source: detail.source, voucherNo: detail.voucherNo }] as const),
          ).values(),
        ];
        return (references.length ? references : [null]).map((reference) => {
          const balance = sourceBalances.find((candidate) =>
            reference
              ? candidate.sources[0].source === reference.source && candidate.sources[0].voucherNo === reference.voucherNo
              : candidate.cvId === voucher.cvId?.toString() || candidate.dvId === voucher.dvId?.toString(),
          );
          return {
            id: voucher.id.toString(),
            status: voucher.status,
            cvId: balance?.cvId ?? (reference?.source === 'CV' ? (voucher.cvId?.toString() ?? null) : null),
            dvId: balance?.dvId ?? (reference?.source === 'DV' ? (voucher.dvId?.toString() ?? null) : null),
            availableAmount: balance?.availableAmount ?? 0,
            sources: reference ? [reference] : [],
          };
        });
      }),
    ];
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view journal vouchers.');
    const recordId = parsePositiveBigIntId(id);
    await this.findVoucherOrThrow(companyId, recordId);
    return getAuditTrail(this.core, {
      companyId,
      entityType: 'JournalVoucher',
      entityId: recordId,
      take: includeAll ? undefined : 6,
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view journal vouchers.');
    const voucher = await this.findVoucherOrThrow(companyId, parsePositiveBigIntId(id));
    await writeAuditEvent(this.core, {
      user,
      companyId,
      entityType: 'JournalVoucher',
      entityId: voucher.id,
      action: 'VIEW',
      module: 'Journal Voucher',
      referenceNo: voucher.transactionNo,
      description: `Journal Voucher ${voucher.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      details: { mode: mode === 'edit' ? 'edit' : 'view', status: voucher.status },
    });
    return { message: 'Journal voucher view recorded.' };
  }

  async create(user: AuthUser, dto: CreateJournalVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.CREATE, 'You do not have permission to create journal vouchers.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const requestedStatus = dto.status ?? JournalVoucherStatus.FOR_APPROVAL;
    if (requestedStatus !== JournalVoucherStatus.DRAFT && requestedStatus !== JournalVoucherStatus.FOR_APPROVAL) {
      throw new BadRequestException('A journal voucher can only be saved as draft or for approval.');
    }
    const saveStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, getJournalVoucherTotals(dto.lines ?? []).debit);
    if (saveStatus !== JournalVoucherStatus.DRAFT) {
      this.accountingService.validateSubmittedPayload({
        currencyCode: normalized.currencyCode,
        exchangeRate: normalized.exchangeRate,
        lines: dto.lines,
      });
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const sourceLink = await this.resolveSourceVoucherLink(tx, companyId, branchUnitId, dto.sourceDetails);
        if (saveStatus !== JournalVoucherStatus.DRAFT) this.validateMultiReleaseAccounting(dto.sourceDetails, dto.lines);
        const lines = saveStatus === JournalVoucherStatus.DRAFT ? [] : await this.resolveJournalVoucherLines(tx, companyId, dto.lines);
        const temporaryId =
          saveStatus === JournalVoucherStatus.POSTED
            ? null
            : await generateTemporaryTransactionNumberForCompanyBranch(
                tx,
                { branchUnitId, companyId, moduleCode: JournalVoucherModuleCode },
                this.core.numberingReferences(),
              );
        const numbering = await findTransactionNumberForCompanyBranch(
          tx,
          { branchUnitId, companyId, moduleCode: JournalVoucherModuleCode },
          this.core.numberingReferences(),
        );
        const transactionNo =
          saveStatus === JournalVoucherStatus.POSTED || numbering?.inputMode === TransactionNumberInputMode.MANUAL
            ? await this.resolveTransactionNumberForCreate(tx, {
                branchUnitId,
                companyId,
                requestedTransactionNo: numbering?.inputMode === TransactionNumberInputMode.MANUAL ? dto.transactionNo : null,
              })
            : temporaryId!;

        const project = await this.resolveProjectSnapshot(tx, companyId, dto);
        const created = await tx.journalVoucher.create({
          data: {
            ...project,
            branchUnitId,
            companyId,
            currencyCode: normalized.currencyCode,
            createdByUserId: user.id,
            documentDate: normalized.documentDate,
            exchangeRate: normalized.exchangeRate,
            remarks: normalized.remarks,
            attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
            details: { create: await buildJournalVoucherDetails(tx, companyId, branchUnitId, dto.sourceDetails ?? []) },
            cvId: sourceLink.cvId,
            dvId: sourceLink.dvId,
            pcfRfCountSheetId: parseOptionalPositiveBigIntId(dto.pcfRfCountSheetId ?? null, 'Count Sheet ID'),
            draftLines: (saveStatus === JournalVoucherStatus.DRAFT ? dto.lines : []) as unknown as Prisma.InputJsonValue,
            status: saveStatus,
            submittedAt: saveStatus === JournalVoucherStatus.FOR_APPROVAL ? new Date() : null,
            submittedByUserId: saveStatus === JournalVoucherStatus.FOR_APPROVAL ? user.id : null,
            postedAt: saveStatus === JournalVoucherStatus.POSTED ? new Date() : null,
            postedByUserId: saveStatus === JournalVoucherStatus.POSTED ? user.id : null,
            transactionNo,
            temporaryId,
          },
        });

        if (saveStatus !== JournalVoucherStatus.DRAFT) {
          await this.replaceJournalEntries(tx, {
            branchUnitId,
            companyId,
            currencyCode: normalized.currencyCode,
            documentDate: normalized.documentDate,
            exchangeRate: normalized.exchangeRate,
            lines,
            remarks: normalized.remarks,
            status: saveStatus,
            transactionNo,
            voucherId: created.id,
          });
        }

        const saved = await tx.journalVoucher.findUniqueOrThrow({
          include: { details: { orderBy: { lineNumber: 'asc' } } },
          where: { id: created.id },
        });

        // A JV only has journal lines once it leaves draft, so its settlement amount is checked from then on.
        await this.fundLifecycle?.checkFundDocumentLink(tx, 'JV', saved.id, { isSubmission: saved.status !== JournalVoucherStatus.DRAFT });
        await this.fundLifecycle?.syncForFundDocument(tx, user, 'JV', saved.id);
        if (saved.status === JournalVoucherStatus.POSTED && (saved.cvId || saved.dvId))
          await this.cashAdvanceSettlement.autoCloseAfterLiquidation(tx, user, saved);
        await this.recordFinancialAudit(tx, user, companyId, saved, 'CREATE');
        const voucher = (await this.attachJournalEntries([saved], tx))[0];
        return {
          message: 'Journal voucher created successfully.',
          voucher: await this.mapVoucherWithAuditUsers(voucher),
          permissions: this.getPermissions(user, companyId),
        };
      });
      this.realtime?.signalApprovalSubmitted(companyId, JournalVoucherReferenceType, result.voucher.status);
      return result;
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateJournalVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to update journal vouchers.');

    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);

    if (current.status !== JournalVoucherStatus.DRAFT && current.status !== JournalVoucherStatus.FOR_APPROVAL) {
      throw new BadRequestException('Only draft or for-approval journal vouchers can be edited.');
    }

    if (dto.branchUnitId !== undefined && dto.branchUnitId !== current.branchUnitId) {
      throw new BadRequestException('Journal voucher branch cannot be changed after creation.');
    }

    const normalized = await this.normalizeVoucherInput(companyId, dto);
    const requestedStatus = dto.status ?? JournalVoucherStatus.FOR_APPROVAL;
    if (requestedStatus !== JournalVoucherStatus.DRAFT && requestedStatus !== JournalVoucherStatus.FOR_APPROVAL) {
      throw new BadRequestException('A journal voucher can only be saved as draft or for approval.');
    }
    const saveStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, getJournalVoucherTotals(dto.lines ?? []).debit);
    if (saveStatus === JournalVoucherStatus.DRAFT && current.status !== JournalVoucherStatus.DRAFT) {
      throw new BadRequestException('Only a draft journal voucher can be updated as draft.');
    }
    if (saveStatus !== JournalVoucherStatus.DRAFT) {
      this.accountingService.validateSubmittedPayload({
        currencyCode: normalized.currencyCode,
        exchangeRate: normalized.exchangeRate,
        lines: dto.lines,
      });
    }

    try {
      const voucher = await this.prisma.$transaction(async (tx) => {
        const sourceLink = await this.resolveSourceVoucherLink(
          tx,
          companyId,
          current.branchUnitId,
          dto.sourceDetails ?? journalVoucherSourceDetails(current),
          current.id,
        );
        if (saveStatus !== JournalVoucherStatus.DRAFT)
          this.validateMultiReleaseAccounting(dto.sourceDetails ?? journalVoucherSourceDetails(current), dto.lines);
        const lines = saveStatus === JournalVoucherStatus.DRAFT ? [] : await this.resolveJournalVoucherLines(tx, companyId, dto.lines);
        const transactionNo =
          saveStatus === JournalVoucherStatus.POSTED && current.temporaryId && current.transactionNo === current.temporaryId
            ? await this.resolveTransactionNumberForCreate(tx, { branchUnitId: current.branchUnitId, companyId, requestedTransactionNo: null })
            : await this.resolveTransactionNumberForUpdate(tx, {
                branchUnitId: current.branchUnitId,
                companyId,
                currentTransactionNo: current.transactionNo,
                excludedVoucherId: voucherId,
                requestedTransactionNo: dto.transactionNo,
              });

        const project = await this.resolveProjectSnapshot(tx, companyId, dto);
        await tx.journalVoucher.update({
          where: { id: voucherId },
          data: {
            ...project,
            currencyCode: normalized.currencyCode,
            documentDate: normalized.documentDate,
            exchangeRate: normalized.exchangeRate,
            remarks: normalized.remarks,
            attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
            details: {
              deleteMany: {},
              create: await buildJournalVoucherDetails(tx, companyId, current.branchUnitId, dto.sourceDetails ?? journalVoucherSourceDetails(current)),
            },
            cvId: sourceLink.cvId,
            dvId: sourceLink.dvId,
            pcfRfCountSheetId:
              dto.pcfRfCountSheetId !== undefined ? parseOptionalPositiveBigIntId(dto.pcfRfCountSheetId, 'Count Sheet ID') : current.pcfRfCountSheetId,
            draftLines: (saveStatus === JournalVoucherStatus.DRAFT ? dto.lines : []) as unknown as Prisma.InputJsonValue,
            ...(current.status === saveStatus ? {} : this.getStatusAuditData(saveStatus, user.id)),
            status: saveStatus,
            transactionNo,
            ...(saveStatus === JournalVoucherStatus.POSTED ? { temporaryId: null } : {}),
            updatedByUserId: user.id,
          },
        });

        if (saveStatus !== JournalVoucherStatus.DRAFT) {
          await this.replaceJournalEntries(tx, {
            branchUnitId: current.branchUnitId,
            companyId,
            currencyCode: normalized.currencyCode,
            documentDate: normalized.documentDate,
            exchangeRate: normalized.exchangeRate,
            lines,
            remarks: normalized.remarks,
            status: saveStatus,
            transactionNo,
            voucherId,
          });
        }

        const saved = await tx.journalVoucher.findUniqueOrThrow({
          include: { details: { orderBy: { lineNumber: 'asc' } } },
          where: { id: voucherId },
        });

        // A JV only has journal lines once it leaves draft, so its settlement amount is checked from then on.
        await this.fundLifecycle?.checkFundDocumentLink(tx, 'JV', saved.id, { isSubmission: saved.status !== JournalVoucherStatus.DRAFT });
        await this.fundLifecycle?.syncForFundDocument(tx, user, 'JV', saved.id);
        if (saved.status === JournalVoucherStatus.POSTED && (saved.cvId || saved.dvId))
          await this.cashAdvanceSettlement.autoCloseAfterLiquidation(tx, user, saved);
        await this.recordFinancialAudit(tx, user, companyId, saved, 'UPDATE');
        return (await this.attachJournalEntries([saved], tx))[0];
      });
      this.realtime?.signalApprovalSubmitted(companyId, JournalVoucherReferenceType, voucher.status);

      return {
        message: 'Journal voucher updated successfully.',
        voucher: await this.mapVoucherWithAuditUsers(voucher),
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateJournalVoucherStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const voucherId = parsePositiveBigIntId(id);
    const current = await this.findVoucherOrThrow(companyId, voucherId);
    const [currentTotals] = await this.attachJournalSummaries([current]);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, this.normalizeStatus(dto.status), currentTotals.totalDebit);
    const requiredAction =
      targetStatus === JournalVoucherStatus.CANCELLED
        ? PermissionAction.CANCEL
        : current.status === JournalVoucherStatus.CANCELLED
          ? PermissionAction.UNCANCEL
          : PermissionAction.UPDATE;
    ensureModuleAction(user, companyId, JournalVoucherModuleCode, requiredAction, 'You do not have permission to change journal voucher status.');

    if (current.status === targetStatus) {
      const withEntries = (await this.attachJournalEntries([current]))[0];

      return {
        message: 'Journal voucher status is already up to date.',
        voucher: await this.mapVoucherWithAuditUsers(withEntries),
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.ensureStatusTransitionAllowed(current.status, targetStatus);
    await this.assertNotDecidedOutsideApproval(companyId, current, targetStatus);
    const isUncancel = current.status === JournalVoucherStatus.CANCELLED;

    const voucher = await this.prisma.$transaction(async (tx) => {
      const currentInTransaction = await tx.journalVoucher.findFirst({
        include: { details: { orderBy: { lineNumber: 'asc' } } },
        where: { id: voucherId, companyId },
      });

      if (!currentInTransaction) {
        throw new NotFoundException('Journal voucher not found.');
      }

      try {
        if (targetStatus !== JournalVoucherStatus.CANCELLED && targetStatus !== JournalVoucherStatus.DISAPPROVED) {
          await this.resolveSourceVoucherLink(
            tx,
            companyId,
            currentInTransaction.branchUnitId,
            journalVoucherSourceDetails(currentInTransaction),
            currentInTransaction.id,
          );
        }
        // Uncancel puts the voucher back to Draft only while its fund or count sheet link is still available.
        if (isUncancel) await this.fundLifecycle?.checkFundDocumentLink(tx, 'JV', voucherId, { isSubmission: false });
      } catch (error) {
        if (isUncancel && (error instanceof BadRequestException || error instanceof ConflictException)) {
          throw new BadRequestException(`Cannot uncancel ${currentInTransaction.transactionNo}: ${error.message}`);
        }
        throw error;
      }

      const withEntries = (await this.attachJournalEntries([currentInTransaction], tx))[0];

      if (targetStatus === JournalVoucherStatus.POSTED) {
        this.accountingService.validatePersistedPayload(withEntries.journalEntries);
        this.validateMultiReleaseAccounting(
          journalVoucherSourceDetails(currentInTransaction),
          withEntries.journalEntries.map((line) => ({
            accountCode: line.accountCodeSnapshot,
            refNo: line.refNo,
            debit: line.debit,
            credit: line.credit,
          })),
        );
      }

      const transactionNo =
        targetStatus === JournalVoucherStatus.POSTED &&
        currentInTransaction.temporaryId &&
        currentInTransaction.transactionNo === currentInTransaction.temporaryId
          ? await this.resolveTransactionNumberForCreate(tx, {
              branchUnitId: currentInTransaction.branchUnitId,
              companyId,
              requestedTransactionNo: null,
            })
          : currentInTransaction.transactionNo;

      if (targetStatus === JournalVoucherStatus.POSTED) await this.fundLifecycle?.checkFundDocumentLink(tx, 'JV', voucherId, { isSubmission: true });
      const updated = await tx.journalVoucher.update({
        where: { id: voucherId },
        data: {
          ...this.getStatusAuditData(targetStatus, user.id),
          status: targetStatus,
          transactionNo,
          updatedByUserId: user.id,
        },
      });

      await tx.journalEntryHeader.updateMany({
        where: {
          companyId,
          referenceId: voucherId,
          referenceType: JournalVoucherReferenceType,
        },
        data: { referenceNo: transactionNo, status: this.getJournalEntryStatus(targetStatus) },
      });

      if (updated.status === JournalVoucherStatus.POSTED && (updated.cvId || updated.dvId))
        await this.cashAdvanceSettlement.autoCloseAfterLiquidation(tx, user, updated);
      await this.recordFinancialAudit(tx, user, companyId, updated, 'STATUS_CHANGE');
      await this.fundLifecycle?.syncForFundDocument(tx, user, 'JV', voucherId);
      return (await this.attachJournalEntries([updated], tx))[0];
    });
    this.realtime?.signalApprovalSubmitted(companyId, JournalVoucherReferenceType, voucher.status);

    return {
      message: 'Journal voucher status updated successfully.',
      voucher: await this.mapVoucherWithAuditUsers(voucher),
      permissions: this.getPermissions(user, companyId),
    };
  }

  private async findListRows(
    where: Prisma.JournalVoucherWhereInput,
    orderBy: Prisma.JournalVoucherOrderByWithRelationInput[],
    page: number,
    limit: number,
    skip: number,
  ): Promise<JournalVoucherListRow[]> {
    const totalSort = orderBy.some((item) => 'totalDebit' in item || 'totalCredit' in item);

    if (!totalSort) {
      const rows = await this.prisma.journalVoucher.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      });

      return this.attachJournalSummaries(rows);
    }

    const candidates = await this.prisma.journalVoucher.findMany({
      where,
      select: { id: true, status: true, draftLines: true },
    });
    const candidateIds = candidates.map((candidate) => candidate.id);

    if (candidateIds.length === 0) {
      return [];
    }

    const totalSortField = orderBy.find((item) => 'totalDebit' in item || 'totalCredit' in item);
    const totalSortKey = totalSortField && 'totalCredit' in totalSortField ? 'totalCredit' : 'totalDebit';
    const totalSortDirection: Prisma.SortOrder =
      (totalSortField && 'totalCredit' in totalSortField && totalSortField.totalCredit === 'asc') ||
      (totalSortField && 'totalDebit' in totalSortField && totalSortField.totalDebit === 'asc')
        ? 'asc'
        : 'desc';
    const totalSortItem: Prisma.JournalEntryHeaderOrderByWithRelationInput =
      totalSortKey === 'totalCredit' ? { totalCredit: totalSortDirection } : { totalDebit: totalSortDirection };
    const referenceSort: Prisma.SortOrder = orderBy.find((item) => 'id' in item)?.id === 'asc' ? 'asc' : 'desc';
    const companyId = typeof where.companyId === 'number' ? where.companyId : undefined;
    const branchUnitId = typeof where.branchUnitId === 'number' ? where.branchUnitId : undefined;
    if (candidates.some((candidate) => candidate.status === JournalVoucherStatus.DRAFT)) {
      const totals = await this.prisma.journalEntryHeader.findMany({
        where: {
          ...(companyId !== undefined ? { companyId } : {}),
          ...(branchUnitId !== undefined ? { branchUnitId } : {}),
          referenceId: { in: candidateIds },
          referenceType: JournalVoucherReferenceType,
        },
        select: { referenceId: true, totalCredit: true, totalDebit: true },
      });
      const totalsById = new Map(totals.map((header) => [header.referenceId.toString(), header]));
      const sortedIds = candidates
        .map((candidate) => {
          const header = totalsById.get(candidate.id.toString());
          const draftTotals =
            candidate.status === JournalVoucherStatus.DRAFT && Array.isArray(candidate.draftLines)
              ? getJournalVoucherTotals(candidate.draftLines as unknown as JournalVoucherLineDto[])
              : null;
          return {
            id: candidate.id,
            total: Number(totalSortKey === 'totalCredit' ? (header?.totalCredit ?? draftTotals?.credit ?? 0) : (header?.totalDebit ?? draftTotals?.debit ?? 0)),
          };
        })
        .sort(
          (left, right) =>
            (totalSortDirection === 'asc' ? left.total - right.total : right.total - left.total) ||
            (referenceSort === 'asc' ? Number(left.id - right.id) : Number(right.id - left.id)),
        )
        .slice(skip, skip + limit)
        .map((item) => item.id);
      const rows = await this.prisma.journalVoucher.findMany({ where: { id: { in: sortedIds } } });
      const rowsById = new Map(rows.map((row) => [row.id.toString(), row]));
      return this.attachJournalSummaries(sortedIds.map((id) => rowsById.get(id.toString())).filter((row): row is (typeof rows)[number] => Boolean(row)));
    }
    const headers = await this.prisma.journalEntryHeader.findMany({
      where: {
        ...(companyId !== undefined ? { companyId } : {}),
        ...(branchUnitId !== undefined ? { branchUnitId } : {}),
        referenceId: { in: candidateIds },
        referenceType: JournalVoucherReferenceType,
      },
      orderBy: [totalSortItem, { referenceId: referenceSort }],
      select: { referenceId: true },
      skip,
      take: limit,
    });
    const pageIds = headers.map((header) => header.referenceId);
    const rows = await this.prisma.journalVoucher.findMany({
      where: {
        ...(companyId !== undefined ? { companyId } : {}),
        ...(branchUnitId !== undefined ? { branchUnitId } : {}),
        id: { in: pageIds },
      },
    });
    const rowById = new Map(rows.map((row) => [row.id.toString(), row]));
    const orderedRows = pageIds.map((id) => rowById.get(id.toString())).filter((row): row is (typeof rows)[number] => Boolean(row));

    return this.attachJournalSummaries(orderedRows);
  }

  private async attachJournalSummaries<T extends JournalVoucherBase>(vouchers: T[], client: PrismaWriteClient = this.prisma) {
    if (vouchers.length === 0) {
      return [] as Array<T & { totalDebit: Prisma.Decimal | number; totalCredit: Prisma.Decimal | number }>;
    }

    const headers = await client.journalEntryHeader.findMany({
      where: {
        companyId: vouchers[0].companyId,
        referenceId: { in: vouchers.map((voucher) => voucher.id) },
        referenceType: JournalVoucherReferenceType,
      },
      select: {
        referenceId: true,
        totalCredit: true,
        totalDebit: true,
      },
    });
    const headerByReferenceId = new Map(headers.map((header) => [header.referenceId.toString(), header]));

    return vouchers.map((voucher) => {
      const header = headerByReferenceId.get(voucher.id.toString());
      const draftTotals =
        voucher.status === JournalVoucherStatus.DRAFT && Array.isArray(voucher.draftLines)
          ? getJournalVoucherTotals(voucher.draftLines as unknown as JournalVoucherLineDto[])
          : null;

      return {
        ...voucher,
        totalCredit: header?.totalCredit ?? draftTotals?.credit ?? 0,
        totalDebit: header?.totalDebit ?? draftTotals?.debit ?? 0,
      };
    });
  }

  private async attachJournalEntries<T extends JournalVoucherBase>(
    vouchers: T[],
    client: PrismaWriteClient = this.prisma,
  ): Promise<Array<T & JournalVoucherWithEntries>> {
    if (vouchers.length === 0) {
      return [];
    }

    const headers = await client.journalEntryHeader.findMany({
      where: {
        companyId: vouchers[0].companyId,
        referenceId: { in: vouchers.map((voucher) => voucher.id) },
        referenceType: JournalVoucherReferenceType,
      },
      include: {
        details: {
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    const headerByReferenceId = new Map(headers.map((header) => [header.referenceId.toString(), header]));

    return vouchers.map((voucher) => {
      const header = headerByReferenceId.get(voucher.id.toString());
      const draftTotals =
        voucher.status === JournalVoucherStatus.DRAFT && Array.isArray(voucher.draftLines)
          ? getJournalVoucherTotals(voucher.draftLines as unknown as JournalVoucherLineDto[])
          : null;
      const journalEntries: JournalVoucherJournalEntry[] = header
        ? header.details.map((entry) => ({
            ...entry,
            currencyCode: header.currencyCode,
            exchangeRate: header.exchangeRate,
            particulars: entry.particulars ?? header.remarks,
            referenceId: header.referenceId,
            referenceNo: header.referenceNo,
            referenceType: header.referenceType,
          }))
        : [];

      return {
        ...voucher,
        journalEntries,
        totalCredit: header?.totalCredit ?? draftTotals?.credit ?? 0,
        totalDebit: header?.totalDebit ?? draftTotals?.debit ?? 0,
      };
    });
  }

  private async buildListWhere(companyId: number, branchUnitId: number, query: GetJournalVoucherListQueryDto): Promise<Prisma.JournalVoucherWhereInput> {
    const search = query.search?.trim();
    const documentDateFrom = query.documentDateFrom ? this.parseDate(query.documentDateFrom, 'documentDateFrom') : undefined;
    const documentDateTo = query.documentDateTo ? this.parseDate(query.documentDateTo, 'documentDateTo', true) : undefined;

    if (query.amountFrom !== undefined && query.amountTo !== undefined && query.amountFrom > query.amountTo) {
      throw new BadRequestException('Amount from cannot be greater than amount to.');
    }

    let sourceWhere: Prisma.JournalVoucherWhereInput = {};
    if (query.sourceVoucherKind && query.sourceVoucherId) {
      const sourceId = parsePositiveBigIntId(query.sourceVoucherId);
      const primary = query.sourceVoucherKind === 'CV' ? { cvId: sourceId } : { dvId: sourceId };
      const sourceVoucher =
        query.sourceVoucherKind === 'CV'
          ? await this.prisma.cashVoucher.findFirst({ where: { id: sourceId, companyId, branchUnitId }, select: { transactionNo: true } })
          : await this.prisma.disbursementVoucher.findFirst({ where: { id: sourceId, companyId, branchUnitId }, select: { transactionNo: true } });
      sourceWhere = sourceVoucher
        ? { AND: [{ OR: [primary, { details: { some: { source: query.sourceVoucherKind, voucherNo: sourceVoucher.transactionNo } } }] }] }
        : primary;
    } else if (query.sourceVoucherKind && query.sourceVoucherNo?.trim()) {
      sourceWhere = { details: { some: { source: query.sourceVoucherKind, voucherNo: query.sourceVoucherNo.trim() } } };
    }

    const baseWhere: Prisma.JournalVoucherWhereInput = {
      branchUnitId,
      companyId,
      ...sourceWhere,
      ...(query.status ? { status: this.normalizeStatus(query.status) } : {}),
      ...(documentDateFrom || documentDateTo
        ? {
            documentDate: {
              ...(documentDateFrom ? { gte: documentDateFrom } : {}),
              ...(documentDateTo ? { lte: documentDateTo } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [{ transactionNo: { contains: search, mode: 'insensitive' } }, { remarks: { contains: search, mode: 'insensitive' } }],
          }
        : {}),
    };

    if (query.amountFrom === undefined && query.amountTo === undefined) {
      return baseWhere;
    }

    const headers = await this.prisma.journalEntryHeader.findMany({
      where: {
        branchUnitId,
        companyId,
        referenceType: JournalVoucherReferenceType,
        totalDebit: {
          ...(query.amountFrom !== undefined ? { gte: query.amountFrom } : {}),
          ...(query.amountTo !== undefined ? { lte: query.amountTo } : {}),
        },
      },
      select: { referenceId: true },
    });

    return {
      ...baseWhere,
      id: { in: headers.map((header) => header.referenceId) },
    };
  }

  private buildOrderBy(query: GetJournalVoucherListQueryDto): Prisma.JournalVoucherOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? 'desc';

    if (sortBy === 'totalDebit' || sortBy === 'totalCredit') {
      return [{ [sortBy]: sortDirection }, { id: 'desc' }] as Prisma.JournalVoucherOrderByWithRelationInput[];
    }

    return [{ [sortBy]: sortDirection }, { id: 'desc' }] as Prisma.JournalVoucherOrderByWithRelationInput[];
  }

  private async getStatistics(companyId: number, branchUnitId: number) {
    const groups = await this.prisma.journalVoucher.groupBy({
      by: ['status'],
      where: { branchUnitId, companyId },
      _count: { _all: true },
    });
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

      if (group.status === JournalVoucherStatus.CANCELLED) statistics.cancelledVouchers += count;
      if (group.status === JournalVoucherStatus.DISAPPROVED) statistics.disapprovedVouchers += count;
      if (group.status === JournalVoucherStatus.DRAFT) statistics.draftVouchers += count;
      if (group.status === JournalVoucherStatus.FOR_APPROVAL) statistics.forApprovalVouchers += count;
      if (group.status === JournalVoucherStatus.POSTED) statistics.postedVouchers += count;
    }

    return statistics;
  }

  private async mapVoucherWithAuditUsers(voucher: JournalVoucherWithEntries) {
    const userNames = await resolveAuditUserNames(this.core, [
      voucher.createdByUserId,
      voucher.updatedByUserId,
      voucher.submittedByUserId,
      voucher.postedByUserId,
      voucher.disapprovedByUserId,
      voucher.cancelledByUserId,
    ]);

    return mapJournalVoucher(voucher, userNames);
  }

  private async findVoucherOrThrow(companyId: number, voucherId: bigint, branchUnitId?: number) {
    const voucher = await this.prisma.journalVoucher.findFirst({
      include: { details: { orderBy: { lineNumber: 'asc' } } },
      where: {
        companyId,
        id: voucherId,
        ...(branchUnitId ? { branchUnitId } : {}),
      },
    });

    if (!voucher) {
      throw new NotFoundException('Journal voucher not found.');
    }

    return voucher;
  }

  private async resolveSourceVoucherLink(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    details: CreateJournalVoucherDto['sourceDetails'],
    excludedVoucherId?: bigint,
  ): Promise<{ cvId: bigint | null; dvId: bigint | null }> {
    const references = [
      ...new Map(
        (details ?? [])
          .filter((detail) => detail.source === 'CV' || detail.source === 'DV')
          .map((detail) => [`${detail.source}:${detail.voucherNo.trim().toLowerCase()}`, detail] as const),
      ).values(),
    ];
    if (references.length === 0) return { cvId: null, dvId: null };
    if (references.some((reference) => !reference.voucherNo.trim())) {
      throw new BadRequestException('A copied Cash Voucher or Disbursement Voucher must have a voucher number.');
    }
    const resolved = await Promise.all(
      references.map(async (reference) => {
        const source = reference.source as 'CV' | 'DV';
        const voucher =
          source === 'CV'
            ? await tx.cashVoucher.findFirst({
                where: { companyId, branchUnitId, transactionNo: reference.voucherNo.trim(), status: CashVoucherStatus.POSTED, deletedAt: null },
                select: { id: true, details: { where: { cashAdvanceId: { not: null } }, select: { id: true }, take: 1 } },
              })
            : await tx.disbursementVoucher.findFirst({
                where: { companyId, branchUnitId, transactionNo: reference.voucherNo.trim(), status: DisbursementVoucherStatus.POSTED, deletedAt: null },
                select: { id: true, details: { where: { cashAdvanceId: { not: null } }, select: { id: true }, take: 1 } },
              });
        if (!voucher) throw new BadRequestException(`Referenced ${source === 'CV' ? 'Cash Voucher' : 'Disbursement Voucher'} was not found or is not posted.`);
        return { source, voucher: { id: voucher.id, isCashAdvanceRelease: voucher.details.length > 0 }, voucherNo: reference.voucherNo.trim() };
      }),
    );
    if (resolved.length > 1 && resolved.some(({ voucher }) => !voucher.isCashAdvanceRelease)) {
      throw new BadRequestException('Multiple payment vouchers can be copied only from one Cash Advance.');
    }
    if (resolved.length > 1 && (await this.cashAdvanceSettlement.getJournalVoucherReleaseMode(companyId, branchUnitId, tx)) === 'SEPARATE') {
      throw new BadRequestException('Cash Advance settings require one release per Journal Voucher.');
    }
    const advanceIds = new Set<string>();
    let advanceBalance: Prisma.Decimal | null = null;
    let copiedTotal = new Prisma.Decimal(0);
    // Use the same lock order for concurrent JVs that select overlapping releases.
    for (const { source, voucher, voucherNo } of resolved.sort(
      (a, b) => a.source.localeCompare(b.source) || (a.voucher.id < b.voucher.id ? -1 : a.voucher.id > b.voucher.id ? 1 : 0),
    )) {
      if (!voucher.isCashAdvanceRelease) continue;
      const available = await this.ensureCashAdvanceSourceAvailable(tx, companyId, branchUnitId, source, voucher.id, voucherNo, excludedVoucherId);
      const sourceDetails = (details ?? []).filter((detail) => detail.source === source && detail.voucherNo.trim().toLowerCase() === voucherNo.toLowerCase());
      this.ensureCopiedAdvanceAmount(sourceDetails, available);
      copiedTotal = copiedTotal.plus(sourceDetails.reduce((sum, detail) => sum.plus(detail.debit ?? 0), new Prisma.Decimal(0)));
      if (resolved.length > 1) {
        const availability = await this.cashAdvanceSettlement.getLiquidationSourceAvailability(tx, companyId, source, voucher.id);
        if (!availability?.cashAdvanceId) throw new BadRequestException('The copied release is not linked to an available Cash Advance.');
        advanceIds.add(availability.cashAdvanceId);
        advanceBalance = advanceBalance === null ? availability.cashAdvanceBalance : Prisma.Decimal.min(advanceBalance, availability.cashAdvanceBalance);
      }
    }
    if (advanceIds.size > 1) throw new BadRequestException('All copied releases must belong to the same Cash Advance.');
    if (advanceBalance && copiedTotal.gt(advanceBalance)) {
      throw new BadRequestException(`The Cash Advance has only ${advanceBalance.toFixed(2)} remaining across its releases.`);
    }
    return {
      cvId: resolved.find(({ source }) => source === 'CV')?.voucher.id ?? null,
      dvId: resolved.find(({ source }) => source === 'DV')?.voucher.id ?? null,
    };
  }

  private async ensureCashAdvanceSourceAvailable(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    source: 'CV' | 'DV',
    sourceId: bigint,
    voucherNo: string,
    excludedVoucherId?: bigint,
  ) {
    // Serialize reservations for this release, including concurrent draft saves.
    const lockKey = (CashAdvanceLiquidationSourceLockNamespace << 32n) + sourceId * 2n + (source === 'DV' ? 1n : 0n);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
    const usedBy = await tx.journalVoucher.findFirst({
      where: {
        companyId,
        branchUnitId,
        ...(excludedVoucherId ? { id: { not: excludedVoucherId } } : {}),
        status: { in: [JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL] },
        OR: [source === 'CV' ? { cvId: sourceId } : { dvId: sourceId }, { details: { some: { source, voucherNo } } }],
      },
      select: { transactionNo: true },
    });
    if (usedBy) {
      throw new BadRequestException(`${source} ${voucherNo} is already used by Journal Voucher ${usedBy.transactionNo} for Cash Advance liquidation.`);
    }
    const available = await this.cashAdvanceSettlement.getLiquidationSourceBalance(tx, companyId, source, sourceId, true);
    if (!available.gt(0) && (await this.cashAdvanceSettlement.getLiquidationSourceAvailability(tx, companyId, source, sourceId))?.awaitingCheckRelease) {
      throw new BadRequestException(
        `Cannot liquidate yet: ${source} ${voucherNo} is not released. Release its cash or checks in Cash and Check Release first.`,
      );
    }
    if (!available.gt(0)) throw new BadRequestException(`${source} ${voucherNo} has no remaining Cash Advance balance available for liquidation.`);
    return available;
  }

  private ensureCopiedAdvanceAmount(details: CreateJournalVoucherDto['sourceDetails'], available: Prisma.Decimal) {
    const copiedAmount = (details ?? [])
      .filter((detail) => detail.source === 'CV' || detail.source === 'DV')
      .reduce((sum, detail) => sum.plus(detail.debit ?? 0), new Prisma.Decimal(0));
    if (copiedAmount.gt(available))
      throw new BadRequestException(
        `The Cash Advance has only ${available.toFixed(2)} remaining. Clear the copied entries and copy the available balance again.`,
      );
  }

  private validateMultiReleaseAccounting(
    details: CreateJournalVoucherDto['sourceDetails'],
    lines: Array<{ accountCode: string; refNo?: string | null; debit: Prisma.Decimal.Value; credit: Prisma.Decimal.Value }>,
  ) {
    const sourceAmounts = new Map<string, Prisma.Decimal>();
    const releaseKeys = new Set<string>();
    let missingAdvanceAccount = false;
    for (const detail of details ?? []) {
      if ((detail.source !== 'CV' && detail.source !== 'DV') || !detail.voucherNo) continue;
      releaseKeys.add(`${detail.source}:${detail.voucherNo}`);
      if (!detail.accountCode) {
        missingAdvanceAccount ||= Number(detail.debit ?? 0) > 0;
        continue;
      }
      const key = `${detail.source}:${detail.voucherNo}:${detail.accountCode}`;
      sourceAmounts.set(key, (sourceAmounts.get(key) ?? new Prisma.Decimal(0)).plus(detail.debit ?? 0));
    }
    if (releaseKeys.size <= 1) return;
    if (missingAdvanceAccount) throw new BadRequestException('Copied Cash Advance release details need an advance account.');
    const advanceAccounts = new Set([...sourceAmounts.keys()].map((key) => key.slice(key.lastIndexOf(':') + 1)));
    const clearedAmounts = new Map<string, Prisma.Decimal>();
    for (const line of lines) {
      if (!advanceAccounts.has(line.accountCode)) continue;
      const cleared = new Prisma.Decimal(line.credit).minus(line.debit);
      if (cleared.eq(0)) continue;
      const key = `${line.refNo ?? ''}:${line.accountCode}`;
      if (!sourceAmounts.has(key) || cleared.lt(0))
        throw new BadRequestException('Each Cash Advance clearing entry must identify its copied CV or DV release.');
      clearedAmounts.set(key, (clearedAmounts.get(key) ?? new Prisma.Decimal(0)).plus(cleared));
    }
    if (!clearedAmounts.size || [...clearedAmounts].some(([key, amount]) => amount.gt(sourceAmounts.get(key)!))) {
      throw new BadRequestException('Cash Advance clearing entries exceed their copied release amounts.');
    }
  }

  /** Header Project Name: resolved from the company's Project Maintenance, kept as a snapshot. */
  private async resolveProjectSnapshot(tx: PrismaWriteClient, companyId: number, dto: CreateJournalVoucherDto) {
    const projectId = cleanOptional(dto.projectId);
    const projectCode = cleanOptional(dto.projectCode);
    if (!projectId && !projectCode) {
      return { projectId: null, projectCodeSnapshot: null, projectNameSnapshot: cleanOptional(dto.projectName) };
    }
    const project = await tx.projectMaintenance.findFirst({
      where: { companyId, deletedAt: null, ...(projectId ? { id: parsePositiveBigIntId(projectId, 'Project ID') } : { projectCode }) },
      select: { id: true, projectCode: true, projectName: true },
    });
    if (!project) throw new BadRequestException('Selected project was not found for this company.');
    return { projectId: project.id, projectCodeSnapshot: project.projectCode ?? projectCode, projectNameSnapshot: project.projectName };
  }

  private async normalizeVoucherInput(companyId: number, dto: CreateJournalVoucherDto) {
    const currencyCode = cleanCurrencyCode(dto.currencyCode) ?? (await this.companyCurrencyService.getBaseCurrencyCode(companyId));

    if (!currencyCode || !/^[A-Z0-9]{3,10}$/.test(currencyCode)) {
      throw new BadRequestException('Currency is invalid.');
    }

    const exchangeRate = Number(dto.exchangeRate);

    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      throw new BadRequestException('Exchange rate must be greater than zero.');
    }

    return {
      currencyCode,
      documentDate: this.parseDate(dto.documentDate, 'documentDate'),
      exchangeRate: Number(exchangeRate.toFixed(6)),
      remarks: cleanOptional(dto.remarks),
    };
  }

  private async resolveJournalVoucherLines(
    tx: PrismaWriteClient,
    companyId: number,
    inputLines: JournalVoucherLineDto[],
  ): Promise<ResolvedJournalVoucherLine[]> {
    const lines: ResolvedJournalVoucherLine[] = [];

    for (const input of [...inputLines].sort((left, right) => left.lineNumber - right.lineNumber)) {
      const account = await this.resolvePostingAccount(tx, companyId, input);
      const party = await this.resolveParty(tx, companyId, input);
      const responsibilityCenter = await this.resolveResponsibilityCenter(tx, companyId, input);

      lines.push({ account, input, party, responsibilityCenter });
    }

    return lines;
  }

  private async resolvePostingAccount(tx: PrismaWriteClient, companyId: number, input: JournalVoucherLineDto) {
    const parsedAccountId = parseOptionalPositiveBigIntId(input.accountId, `Journal line ${input.lineNumber} account ID`);
    const normalizedCode = cleanOptional(input.accountCode);

    if (!parsedAccountId && !normalizedCode) {
      throw new BadRequestException(`Journal line ${input.lineNumber} account is required.`);
    }

    const account = await tx.chartAccount.findFirst({
      where: {
        companyId,
        deletedAt: null,
        isPostingAccount: true,
        status: ChartAccountStatus.ACTIVE,
        ...(parsedAccountId ? { id: parsedAccountId } : { accountCode: normalizedCode ?? '' }),
      },
    });

    if (!account) {
      throw new BadRequestException(`Journal line ${input.lineNumber} must use an active posting account from this company.`);
    }

    if (normalizedCode && account.accountCode.toLowerCase() !== normalizedCode.toLowerCase()) {
      throw new BadRequestException(`Journal line ${input.lineNumber} account code does not match the selected account.`);
    }

    return account;
  }

  private async resolveParty(tx: PrismaWriteClient, companyId: number, input: JournalVoucherLineDto) {
    const parsedPartyId = parseOptionalPositiveBigIntId(input.partyId, `Journal line ${input.lineNumber} party ID`);
    const normalizedCode = cleanOptional(input.partyCode);

    if (!parsedPartyId && !normalizedCode) {
      return null;
    }

    const party = await tx.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        ...(parsedPartyId ? { id: parsedPartyId } : { partyCodeNo: normalizedCode ?? '' }),
      },
    });

    if (!party) {
      throw new BadRequestException(`Journal line ${input.lineNumber} party is not active in this company.`);
    }

    if (normalizedCode && party.partyCodeNo.toLowerCase() !== normalizedCode.toLowerCase()) {
      throw new BadRequestException(`Journal line ${input.lineNumber} party code does not match the selected party.`);
    }

    return party;
  }

  private async resolveResponsibilityCenter(tx: PrismaWriteClient, companyId: number, input: JournalVoucherLineDto) {
    const parsedId = parseOptionalPositiveBigIntId(input.responsibilityCenterId, `Journal line ${input.lineNumber} responsibility center ID`);
    const normalizedName = cleanOptional(input.responsibilityCenter);

    if (!parsedId && !normalizedName) {
      return null;
    }

    const responsibilityCenter = await tx.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(parsedId ? { id: parsedId } : { name: normalizedName ?? '' }),
      },
    });

    if (!responsibilityCenter) {
      throw new BadRequestException(`Journal line ${input.lineNumber} responsibility center is not active in this company.`);
    }

    if (normalizedName && normalizeIdentityValue(responsibilityCenter.name) !== normalizeIdentityValue(normalizedName)) {
      throw new BadRequestException(`Journal line ${input.lineNumber} responsibility center does not match the selected center.`);
    }

    return responsibilityCenter;
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      currencyCode,
      documentDate,
      exchangeRate,
      lines,
      remarks,
      status,
      transactionNo,
      voucherId,
    }: {
      branchUnitId: number;
      companyId: number;
      currencyCode: string;
      documentDate: Date;
      exchangeRate: number;
      lines: ResolvedJournalVoucherLine[];
      remarks: string | null;
      status: JournalVoucherStatus;
      transactionNo: string;
      voucherId: bigint;
    },
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        companyId,
        referenceId: voucherId,
        referenceType: JournalVoucherReferenceType,
      },
    });

    const totals = getJournalVoucherTotals(lines.map(({ input }) => input));
    const jeno = await this.resolveNextJournalEntryNo(tx, companyId);

    await tx.journalEntryHeader.create({
      data: {
        branchUnitId,
        companyId,
        currencyCode,
        exchangeRate,
        jeno,
        remarks: remarks,
        referenceId: voucherId,
        referenceNo: transactionNo,
        referenceType: JournalVoucherReferenceType,
        status: this.getJournalEntryStatus(status),
        totalCredit: totals.credit,
        totalDebit: totals.debit,
        transactionDate: documentDate,
        details: {
          create: lines.map(({ account, input, party, responsibilityCenter }) => ({
            accountCodeSnapshot: account.accountCode,
            accountId: account.id,
            accountTitleSnapshot: account.accountTitle,
            atcCode: cleanOptional(input.atcCode),
            credit: roundCurrency(Number(input.credit || 0)),
            debit: roundCurrency(Number(input.debit || 0)),
            lineNumber: input.lineNumber,
            particulars: cleanOptional(input.particulars),
            partyCodeSnapshot: party?.partyCodeNo ?? cleanOptional(input.partyCode),
            partyNameSnapshot: party ? this.getPartyName(party, input.partyName) : cleanOptional(input.partyName),
            refNo: cleanOptional(input.refNo),
            responsibilityCenterId: responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: responsibilityCenter?.name ?? null,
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
        moduleCode: JournalVoucherModuleCode,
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
    }: { branchUnitId: number; companyId: number; currentTransactionNo: string; excludedVoucherId: bigint; requestedTransactionNo?: string | null },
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
        moduleCode: JournalVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) {
      throw new BadRequestException('JV transaction number is auto-generated for this branch and cannot be changed manually.');
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: JournalVoucherModuleCode,
      },
      this.core.numberingReferences(),
    );

    await this.ensureTransactionNoAvailable(tx, companyId, branchUnitId, nextTransactionNo, excludedVoucherId, sequenceScope.scope);
    return nextTransactionNo;
  }

  private async ensureTransactionNoAvailable(
    tx: PrismaWriteClient,
    companyId: number,
    branchUnitId: number,
    transactionNo: string,
    excludedVoucherId?: bigint,
    scope: 'all' | 'branch' = 'branch',
  ) {
    const existing = await tx.journalVoucher.findFirst({
      where: {
        ...(scope === 'branch' ? { branchUnitId } : {}),
        companyId,
        ...(excludedVoucherId ? { id: { not: excludedVoucherId } } : {}),
        transactionNo: { equals: transactionNo, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('A journal voucher with this transaction number already exists for this branch.');
    }
  }

  private isTransactionNoIssued(tx: PrismaWriteClient, companyId: number, branchUnitId: number, transactionNo: string, scope: 'all' | 'branch' = 'branch') {
    return tx.journalVoucher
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

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number) {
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
      select: { id: true },
    });

    if (!branch) {
      throw new BadRequestException('Select an active branch.');
    }

    return branch.id;
  }

  /** For Approval follows the approval rule matching the voucher total debit (same lookup as the approval inbox); otherwise the voucher posts. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: JournalVoucherStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== JournalVoucherStatus.FOR_APPROVAL) return requestedStatus;
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, JournalVoucherModuleCode, amount);
    return path.length ? JournalVoucherStatus.FOR_APPROVAL : JournalVoucherStatus.POSTED;
  }

  /** Approve and Disapprove of a submitted voucher belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { status: JournalVoucherStatus; transactionNo: string },
    targetStatus: JournalVoucherStatus,
  ) {
    if (current.status !== JournalVoucherStatus.FOR_APPROVAL) return;
    if (targetStatus !== JournalVoucherStatus.POSTED && targetStatus !== JournalVoucherStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: JournalVoucherModuleCode, referenceNo: current.transactionNo },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this journal voucher through Approval Management.');
  }

  private ensureStatusTransitionAllowed(currentStatus: JournalVoucherStatus, targetStatus: JournalVoucherStatus) {
    const allowedStatuses: Record<JournalVoucherStatus, JournalVoucherStatus[]> = {
      // Uncancel returns the voucher to Draft so it is submitted and approved again.
      [JournalVoucherStatus.CANCELLED]: [JournalVoucherStatus.DRAFT],
      [JournalVoucherStatus.DISAPPROVED]: [JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.DRAFT]: [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.FOR_APPROVAL]: [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.DISAPPROVED, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.POSTED]: [],
    };

    if (!allowedStatuses[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move JV from ${currentStatus} to ${targetStatus}.`);
    }
  }

  private getStatusAuditData(targetStatus: JournalVoucherStatus, userId: number): Prisma.JournalVoucherUncheckedUpdateInput {
    const now = new Date();
    const cleared = {
      cancelledAt: null,
      cancelledByUserId: null,
      disapprovedAt: null,
      disapprovedByUserId: null,
      postedAt: null,
      postedByUserId: null,
      submittedAt: null,
      submittedByUserId: null,
    } satisfies Prisma.JournalVoucherUncheckedUpdateInput;

    if (targetStatus === JournalVoucherStatus.FOR_APPROVAL) {
      return {
        ...cleared,
        submittedAt: now,
        submittedByUserId: userId,
      };
    }

    if (targetStatus === JournalVoucherStatus.POSTED) {
      return {
        ...cleared,
        postedAt: now,
        postedByUserId: userId,
      };
    }

    if (targetStatus === JournalVoucherStatus.DISAPPROVED) {
      return {
        ...cleared,
        disapprovedAt: now,
        disapprovedByUserId: userId,
      };
    }

    if (targetStatus === JournalVoucherStatus.CANCELLED) {
      return {
        ...cleared,
        cancelledAt: now,
        cancelledByUserId: userId,
      };
    }

    return cleared;
  }

  private normalizeStatus(status: string) {
    const normalized = status
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (!Object.values(JournalVoucherStatus).includes(normalized as JournalVoucherStatus)) {
      throw new BadRequestException('Invalid JV status.');
    }

    return normalized as JournalVoucherStatus;
  }

  private getJournalEntryStatus(status: JournalVoucherStatus) {
    return status.toLowerCase().replace(/(^|_)([a-z])/g, (_, prefix: string, letter: string) => `${prefix ? ' ' : ''}${letter.toUpperCase()}`);
  }

  private getPartyName(party: Party, fallback?: string | null) {
    const individualName = [party.firstName, party.middleName, party.lastName, party.suffixName]
      .map((value) => value?.trim())
      .filter(Boolean)
      .join(' ');

    if (party.classification === PartyClassification.NON_INDIVIDUAL) {
      return cleanOptional(party.tradeName) ?? cleanOptional(party.partyName) ?? cleanOptional(fallback) ?? party.partyCodeNo;
    }

    return cleanOptional(individualName) ?? cleanOptional(party.partyName) ?? cleanOptional(fallback) ?? party.partyCodeNo;
  }

  private getPermissions(user: AuthUser, companyId: number) {
    const permissions = getModulePermissions(user, companyId, JournalVoucherModuleCode, { includeCancel: true });
    const canUpdate = canAccessModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.UPDATE);

    return {
      ...permissions,
      canApprove: canUpdate,
      canDisapprove: canUpdate,
      canPost: canUpdate,
      canSubmitForApproval: canUpdate,
      canUncancel: canAccessModuleAction(user, companyId, JournalVoucherModuleCode, PermissionAction.UNCANCEL),
    };
  }

  private throwFriendlyPrismaError(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('A journal voucher with this transaction number already exists for this branch.');
    }
  }

  private parseDate(value: string, label: string, endOfDay = false) {
    const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${label} must be a valid date.`);
    }

    return date;
  }
}
