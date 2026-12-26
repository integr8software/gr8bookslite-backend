import { findDefaultCashPaymentType } from '../../financial-setup/payment-methods/utils/default-cash-payment-type.util';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  ChartAccount,
  ChartAccountStatus,
  Party,
  PartyStatus,
  PartyType,
  PaymentType,
  PaymentTypeStatus,
  Prisma,
  ResponsibilityCenter,
  ResponsibilityCenterStatus,
  CollectionReceiptStatus,
  CashAdvanceSettlementDocumentPurpose,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import {
  assertSubmissionApprovalPath,
  getJournalApprovalAmount,
  resolveSubmissionApproval,
} from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { writeAuditEvent } from '../../../common/utils/audit-trail.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { assertBankCheckNumbersAvailable } from '../../financial-setup/bank-accounts/bank-accounts.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';
import { isFundReceiptLinked, resolveFundReceiptLink } from '../official-receipt/utils/fund-receipt-link';
import { FundLifecycleSyncService } from '../../financial-setup/funds/services/fund-lifecycle-sync.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  findTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  lockNumberSequence,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberScopeForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateCollectionReceiptDto } from './dto/create-collection-receipt.dto';
import { GetCollectionReceiptListQueryDto } from './dto/get-collection-receipt-list-query.dto';
import { CollectionReceiptDetailDto } from './dto/collection-receipt-detail.dto';
import { CollectionReceiptJournalEntryDto } from './dto/collection-receipt-journal-entry.dto';
import { UpdateCollectionReceiptStatusDto } from './dto/update-collection-receipt-status.dto';
import { assertCollectionReceiptInvoiceBalance, findSalesInvoicesWithCwt } from './utils/collection-receipt-invoice-balance';
import { assertFirstInvoiceForCollection } from '../../sales/sales-flow-fifo';
import { UpdateCollectionReceiptDto } from './dto/update-collection-receipt.dto';
import { mapCollectionReceipt } from './mappers/collection-receipt.mapper';
import { CollectionReceiptInclude } from './prisma/collection-receipt.include';
import { CollectionReceiptAccountingService } from './services/collection-receipt-accounting.service';
import type { CollectionReceiptWithDetails } from './types/collection-receipt-with-details.type';

const CollectionReceiptModuleCode = 'CR';
const CollectionReceiptReferenceType = 'CR';
const JournalEntryNumberAdvisoryLockNamespace = 9081;
const CustomerPartyTypes = new Set<PartyType>([PartyType.CUSTOMER, PartyType.MEMBER]);

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

type ResolvedDetailLine = {
  account: { id: bigint; accountCode: string; accountTitle: string } | null;
  input: CollectionReceiptDetailDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

type ResolvedJournalEntry = {
  account: ChartAccount | null;
  input: CollectionReceiptJournalEntryDto;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class CollectionReceiptService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly accountingService: CollectionReceiptAccountingService,
    private readonly cashAdvanceSettlementService: CashAdvanceSettlementService,
    @Optional() private readonly fundLifecycle?: FundLifecycleSyncService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetCollectionReceiptListQueryDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, branchUnitId, query);

    const [receiptRows, total, statistics] = await Promise.all([
      this.prisma.collectionReceipt.findMany({
        where,
        include: CollectionReceiptInclude,
        orderBy: this.buildOrderBy(query),
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.collectionReceipt.count({ where }),
      this.getStatistics(companyId, branchUnitId),
    ]);
    const receipts = await this.attachJournalEntries(receiptRows);

    return {
      receipts: await this.mapReceiptsWithAuditUsers(receipts),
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
    const receipt = await this.findReceiptOrThrow(companyId, parsePositiveBigIntId(id), branchUnitId);
    const references = [...new Set((receipt.details ?? []).map((detail) => detail.referenceNo).filter((value): value is string => Boolean(value)))];
    // Lines collecting a Sales Invoice that already deducted CWT keep the CWT code locked in the form.
    const invoiceCwtReferences = await findSalesInvoicesWithCwt(this.prisma, companyId, receipt.branchUnitId, references);

    return {
      receipt: { ...(await this.mapReceiptsWithAuditUsers([receipt]))[0], invoiceCwtReferences },
      permissions: this.getPermissions(user, companyId),
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const receipt = await this.findReceiptOrThrow(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: CollectionReceiptModuleCode, referenceNo: `${CollectionReceiptReferenceType}-${receipt.id}` },
      include: { approvers: { orderBy: { sequence: 'asc' } } },
    });
    const approverUserIds = approval?.approvers.map((item) => item.userId) ?? [];
    const userNames = await this.core.auditUserNames(approverUserIds);

    return {
      history: {
        createdAt: receipt.createdAt.toISOString(),
        // Receipts submitted before submittedAt was saved show when their approval record was created.
        submittedAt: (receipt.submittedAt ?? (receipt.status === CollectionReceiptStatus.DRAFT ? null : approval?.createdAt))?.toISOString() ?? null,
        status: receipt.status,
        postedAt: receipt.postedAt?.toISOString() ?? null,
        disapprovedAt: receipt.disapprovedAt?.toISOString() ?? null,
        approvers:
          approval?.approvers.map((item) => ({
            name: userNames.get(item.userId) ?? 'System',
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
    this.ensureCan(user, companyId, PermissionAction.VIEW);
    const receipt = await this.findReceiptOrThrow(companyId, parsePositiveBigIntId(id));
    const events = await this.core.findManyAuditLogs({
      where: { companyId, entityType: 'Collection Receipt', entityId: receipt.id.toString() },
      include: { actorUser: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return {
      events: events.map((event) => ({
        action: event.action,
        description:
          event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) && 'description' in event.metadata
            ? ((event.metadata as Record<string, unknown>).description as string)
            : event.action,
        actorName: event.actorUser?.name ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  async create(user: AuthUser, dto: CreateCollectionReceiptDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.CREATE);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const normalized = this.normalizeReceiptInput(dto);

    try {
      const receipt = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveReceiptReferences(tx, companyId, dto);
        const fromBank = await this.resolveFromBank(tx, companyId, dto.fromBank);
        if (fromBank)
          await assertBankCheckNumbersAvailable(tx, {
            companyId,
            bankId: fromBank.id,
            checkNumbers: dto.details.map((detail) => detail.checkNo ?? ''),
            document: 'CR',
          });
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: CollectionReceiptModuleCode,
            isUsed: (number, context) =>
              tx.collectionReceipt
                .findFirst({
                  where: {
                    companyId,
                    ...(context.scope === 'branch' ? { branchUnitId } : {}),
                    OR: [{ temporaryId: { equals: number, mode: 'insensitive' } }, { transactionNo: { equals: number, mode: 'insensitive' } }],
                  },
                  select: { id: true },
                })
                .then(Boolean),
          },
          this.core.numberingReferences(),
        );
        const numbering = await findTransactionNumberForCompanyBranch(
          tx,
          { branchUnitId, companyId, moduleCode: CollectionReceiptModuleCode },
          this.core.numberingReferences(),
        );
        const transactionNo =
          numbering?.inputMode === TransactionNumberInputMode.MANUAL
            ? await resolveTransactionNumberForCompanyBranch(
                tx,
                {
                  branchUnitId,
                  companyId,
                  moduleCode: CollectionReceiptModuleCode,
                  requestedTransactionNumber: dto.transactionNo,
                  isIssued: (number, context) => this.isTransactionNoIssued(tx, companyId, branchUnitId, number, context.scope),
                },
                this.core.numberingReferences(),
              )
            : temporaryId;

        const created = await tx.collectionReceipt.create({
          data: {
            billToNameSnapshot: cleanOptional(dto.billToName),
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            currencyCode: normalized.currencyCode,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: normalized.dueDate,
            ewtAmount: normalized.ewtAmount,
            exchangeRate: normalized.exchangeRate,
            grossAmount: normalized.grossAmount,
            receiptNo: pickRequestedTransactionNumber(cleanOptional(dto.transactionNo), dto.receiptNo) ?? transactionNo,
            netAmount: normalized.netAmount,
            partyCodeSnapshot: references.party?.partyCodeNo ?? cleanOptional(dto.customerCode) ?? '',
            partyId: references.party?.id ?? null,
            partyNameSnapshot:
              (references.party ? this.getPartyName(references.party, dto.customerName) : null) ??
              cleanOptional(dto.customerName) ??
              cleanOptional(dto.billToName) ??
              cleanOptional(dto.customerCode) ??
              '',
            paymentId: references.payment?.id ?? null,
            isMultiCheckNumber: dto.isMultiCheckNumber ?? false,
            fromBankId: fromBank?.id ?? null,
            fromAccountNo: fromBank?.accountNumber ?? null,
            toBank: cleanOptional(dto.toBank),
            toAccountNo: cleanOptional(dto.toAccountNo),
            receivableAccountId: references.receivableAccount?.id ?? null,
            referenceNo: cleanOptional(dto.referenceNo),
            ...resolveFundReceiptLink(dto),
            remarks: cleanOptional(dto.remarks),
            status: CollectionReceiptStatus.DRAFT,
            temporaryId,
            transactionNo,
            vatAmount: normalized.vatAmount,
            wvatAmount: normalized.wvatAmount,
          },
          include: CollectionReceiptInclude,
        });

        const refundAdvance = dto.cashAdvanceRefundNo ? await this.findRefundAdvance(tx, companyId, dto.cashAdvanceRefundNo) : null;
        if (dto.cashAdvanceRefundNo && (!refundAdvance || dto.referenceNo?.trim() !== dto.cashAdvanceRefundNo.trim()))
          throw new BadRequestException('Refund Copy From must reference the selected Cash Advance.');
        if (refundAdvance) await this.cashAdvanceSettlementService.lockAdvanceForSettlement(tx, refundAdvance.id);
        await this.replaceDetails(tx, created.id, companyId, branchUnitId, references.details);
        await this.replaceJournalEntries(tx, created.id, companyId, branchUnitId, normalized.currencyCode, normalized.exchangeRate, references.journalEntries);

        if (refundAdvance) {
          await this.cashAdvanceSettlementService.reserveCopiedSettlement(tx, user, {
            advanceId: refundAdvance.id,
            documentType: 'CR',
            documentId: created.id,
            purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
          });
        }

        await this.fundLifecycle?.checkFundDocumentLink(tx, 'CR', created.id, { isSubmission: false });
        const saved = await tx.collectionReceipt.findUniqueOrThrow({ where: { id: created.id }, include: CollectionReceiptInclude });
        return (await this.attachJournalEntries([saved], tx))[0];
      }, MaintenanceTransactionOptions);
      await this.recordReceiptAudit(user, companyId, receipt, 'CREATE');

      return {
        receipt: (await this.mapReceiptsWithAuditUsers([receipt]))[0],
        message: 'Collection receipt created successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateCollectionReceiptDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    this.ensureCan(user, companyId, PermissionAction.UPDATE);
    const collectionReceiptId = parsePositiveBigIntId(id);
    const current = await this.findReceiptOrThrow(companyId, collectionReceiptId);

    // A posted receipt may be edited, but the edit sends it back to approval.
    const wasPosted = current.status === CollectionReceiptStatus.POSTED;
    if (current.status !== CollectionReceiptStatus.DRAFT && !wasPosted) {
      throw new BadRequestException('Only draft or posted collection receipts can be edited.');
    }

    if (dto.branchUnitId !== undefined && dto.branchUnitId !== current.branchUnitId) {
      throw new BadRequestException('Collection receipt branch cannot be changed after creation.');
    }

    const fullDto = this.requireCompleteUpdateDto(dto);
    const normalized = this.normalizeReceiptInput(fullDto);

    try {
      const receipt = await this.prisma.$transaction(async (tx) => {
        const references = await this.resolveReceiptReferences(tx, companyId, fullDto);
        const fromBank = await this.resolveFromBank(tx, companyId, fullDto.fromBank);
        if (fromBank)
          await assertBankCheckNumbersAvailable(tx, {
            companyId,
            bankId: fromBank.id,
            checkNumbers: fullDto.details.map((detail) => detail.checkNo ?? ''),
            document: 'CR',
            documentId: collectionReceiptId,
          });
        const transactionNo = await this.resolveTransactionNumberForUpdate(tx, {
          branchUnitId: current.branchUnitId,
          companyId,
          currentTransactionNo: current.transactionNo,
          excludedReceiptId: collectionReceiptId,
          // A posted receipt keeps its official number.
          requestedTransactionNo: wasPosted ? current.transactionNo : fullDto.transactionNo,
        });

        await tx.collectionReceipt.update({
          where: {
            id: collectionReceiptId,
            ...(dto.expectedUpdatedAt ? { status: current.status, updatedAt: new Date(dto.expectedUpdatedAt) } : {}),
          },
          data: {
            billToNameSnapshot: cleanOptional(fullDto.billToName),
            currencyCode: normalized.currencyCode,
            discountAmount: normalized.discountAmount,
            documentDate: normalized.documentDate,
            dueDate: normalized.dueDate,
            ewtAmount: normalized.ewtAmount,
            exchangeRate: normalized.exchangeRate,
            grossAmount: normalized.grossAmount,
            receiptNo: pickRequestedTransactionNumber(cleanOptional(fullDto.transactionNo), fullDto.receiptNo) ?? transactionNo,
            netAmount: normalized.netAmount,
            partyCodeSnapshot: references.party?.partyCodeNo ?? cleanOptional(fullDto.customerCode) ?? '',
            partyId: references.party?.id ?? null,
            partyNameSnapshot:
              (references.party ? this.getPartyName(references.party, fullDto.customerName) : null) ??
              cleanOptional(fullDto.customerName) ??
              cleanOptional(fullDto.billToName) ??
              cleanOptional(fullDto.customerCode) ??
              '',
            paymentId: references.payment?.id ?? null,
            isMultiCheckNumber: fullDto.isMultiCheckNumber ?? false,
            fromBankId: fromBank?.id ?? null,
            fromAccountNo: fromBank?.accountNumber ?? null,
            toBank: cleanOptional(fullDto.toBank),
            toAccountNo: cleanOptional(fullDto.toAccountNo),
            receivableAccountId: references.receivableAccount?.id ?? null,
            referenceNo: cleanOptional(fullDto.referenceNo),
            ...resolveFundReceiptLink(fullDto, current),
            remarks: cleanOptional(fullDto.remarks),
            transactionNo,
            updatedByUserId: user.id,
            vatAmount: normalized.vatAmount,
            wvatAmount: normalized.wvatAmount,
          },
        });

        const refundLink = await tx.cashAdvanceSettlementDocument.findUnique({
          where: { collectionReceiptId: collectionReceiptId },
        });
        const refundAdvance = fullDto.cashAdvanceRefundNo ? await this.findRefundAdvance(tx, companyId, fullDto.cashAdvanceRefundNo) : null;
        if (fullDto.cashAdvanceRefundNo && (!refundAdvance || fullDto.referenceNo?.trim() !== fullDto.cashAdvanceRefundNo.trim()))
          throw new BadRequestException('Refund Copy From must reference the selected Cash Advance.');
        const refundAdvanceId = refundLink?.cashAdvanceId ?? refundAdvance?.id;
        if (refundAdvanceId) await this.cashAdvanceSettlementService.lockAdvanceForSettlement(tx, refundAdvanceId);
        await this.replaceDetails(tx, collectionReceiptId, companyId, current.branchUnitId, references.details);
        await this.replaceJournalEntries(
          tx,
          collectionReceiptId,
          companyId,
          current.branchUnitId,
          normalized.currencyCode,
          normalized.exchangeRate,
          references.journalEntries,
        );

        if (refundAdvanceId) {
          await this.cashAdvanceSettlementService.reserveCopiedSettlement(tx, user, {
            advanceId: refundAdvanceId,
            documentType: 'CR',
            documentId: collectionReceiptId,
            purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
          });
        }

        await this.fundLifecycle?.checkFundDocumentLink(tx, 'CR', collectionReceiptId, { isSubmission: false });
        const edited = await tx.collectionReceipt.findUniqueOrThrow({ where: { id: collectionReceiptId }, include: CollectionReceiptInclude });
        const saved = wasPosted ? await this.resubmitEditedPostedReceipt(tx, companyId, edited, user.id) : edited;
        await this.recordReceiptAudit(user, companyId, saved, 'UPDATE');
        return (await this.attachJournalEntries([saved], tx))[0];
      }, MaintenanceTransactionOptions);

      return {
        receipt: (await this.mapReceiptsWithAuditUsers([receipt]))[0],
        message: 'Collection receipt updated successfully.',
        permissions: this.getPermissions(user, companyId),
      };
    } catch (error) {
      if (dto.expectedUpdatedAt && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('The Collection Receipt changed. Reopen it to load the latest version.');
      }
      this.throwFriendlyPrismaError(error);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateCollectionReceiptStatusDto) {
    const companyId = this.getActiveCompanyId(user);
    await this.ensureCompanyAccess(user, companyId);
    const requestedStatus = this.normalizeStatus(dto.status);
    const requiredAction = requestedStatus === CollectionReceiptStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE;

    this.ensureCan(user, companyId, requiredAction);
    const collectionReceiptId = parsePositiveBigIntId(id);
    const current = await this.findReceiptOrThrow(companyId, collectionReceiptId);
    const targetStatus = await this.resolveSubmissionStatus(
      companyId,
      requestedStatus,
      // Only a submission needs the approval amount.
      requestedStatus === CollectionReceiptStatus.FOR_APPROVAL
        ? await getJournalApprovalAmount(this.prisma, companyId, CollectionReceiptReferenceType, collectionReceiptId, current.grossAmount)
        : 0,
    );
    if (current.status === CollectionReceiptStatus.CANCELLED) this.ensureCan(user, companyId, PermissionAction.UNCANCEL);
    await this.assertNotDecidedOutsideApproval(companyId, current, targetStatus);

    if (current.status === targetStatus) {
      return {
        receipt: (await this.mapReceiptsWithAuditUsers([current]))[0],
        message: 'Collection receipt status is already up to date.',
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.ensureStatusTransitionAllowed(current.status, requestedStatus);

    if (targetStatus === CollectionReceiptStatus.FOR_APPROVAL || targetStatus === CollectionReceiptStatus.POSTED) {
      if (!current.partyCodeSnapshot.trim() || current.partyCodeSnapshot === 'MANUAL') {
        throw new BadRequestException('Customer is required before submission.');
      }
      this.accountingService.validatePersistedPayload({
        currencyCode: current.currencyCode,
        details: current.details,
        exchangeRate: Number(current.exchangeRate),
        grossAmount: Number(current.grossAmount),
        journalEntries: current.journalEntries,
      });
    }

    const receipt = await this.prisma.$transaction(async (tx) => {
      await lockNumberSequence(tx, companyId, CollectionReceiptModuleCode);
      const latest = await tx.collectionReceipt.findUniqueOrThrow({ where: { id: collectionReceiptId }, include: CollectionReceiptInclude });
      if (latest.status === targetStatus) return latest;
      if (latest.status !== current.status || latest.transactionNo !== current.transactionNo) {
        throw new ConflictException('Collection receipt changed while updating its status. Refresh and try again.');
      }
      if (current.status === CollectionReceiptStatus.CANCELLED) await this.assertUncancelAvailable(tx, user, latest);
      if (targetStatus === CollectionReceiptStatus.POSTED) {
        await assertCollectionReceiptInvoiceBalance(tx, companyId, collectionReceiptId);
        await assertFirstInvoiceForCollection(tx, companyId, collectionReceiptId);
      }
      const transactionNo =
        targetStatus === CollectionReceiptStatus.POSTED && current.temporaryId && current.transactionNo === current.temporaryId
          ? await resolveTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: current.branchUnitId,
                companyId,
                moduleCode: CollectionReceiptModuleCode,
                isIssued: (number, context) => this.isTransactionNoIssued(tx, companyId, current.branchUnitId, number, context.scope),
              },
              this.core.numberingReferences(),
            )
          : current.transactionNo;
      if (targetStatus === 'FOR_APPROVAL' || targetStatus === 'POSTED')
        await this.fundLifecycle?.checkFundDocumentLink(tx, 'CR', collectionReceiptId, { isSubmission: true });
      const updated = await tx.collectionReceipt.update({
        where: { id: collectionReceiptId },
        data: {
          ...this.getStatusAuditData(targetStatus, user.id),
          ...(current.status === CollectionReceiptStatus.CANCELLED ? { cancelledAt: null, cancelledByUserId: null } : {}),
          status: targetStatus,
          transactionNo,
          ...(transactionNo !== current.transactionNo && current.receiptNo === current.transactionNo ? { receiptNo: transactionNo } : {}),
          updatedByUserId: user.id,
        },
        include: CollectionReceiptInclude,
      });
      await tx.journalEntryHeader.updateMany({
        where: { companyId, referenceId: collectionReceiptId, referenceType: CollectionReceiptReferenceType },
        data: {
          ...(transactionNo !== current.transactionNo ? { referenceNo: transactionNo } : {}),
          status:
            targetStatus === CollectionReceiptStatus.POSTED
              ? 'Posted'
              : targetStatus === CollectionReceiptStatus.FOR_APPROVAL
                ? 'For Approval'
                : targetStatus === CollectionReceiptStatus.DISAPPROVED
                  ? 'Disapproved'
                  : targetStatus === CollectionReceiptStatus.CANCELLED
                    ? 'Cancelled'
                    : 'Draft',
        },
      });
      if (targetStatus === CollectionReceiptStatus.POSTED) {
        const refundLink = await tx.cashAdvanceSettlementDocument.findUnique({
          where: { collectionReceiptId: collectionReceiptId },
        });
        if (refundLink?.purpose === CashAdvanceSettlementDocumentPurpose.REFUND) {
          await this.cashAdvanceSettlementService.reserveCopiedSettlement(tx, user, {
            advanceId: refundLink.cashAdvanceId,
            documentType: 'CR',
            documentId: collectionReceiptId,
            purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
          });
        }
      }
      await this.recordReceiptAudit(user, companyId, updated, 'STATUS_CHANGE');
      await this.fundLifecycle?.syncForFundDocument(tx, user, 'CR', collectionReceiptId);
      return updated;
    }, MaintenanceTransactionOptions);
    this.realtime?.signalApprovalSubmitted(companyId, CollectionReceiptReferenceType, receipt.status);
    const saved = (await this.attachJournalEntries([receipt]))[0];

    return {
      receipt: (await this.mapReceiptsWithAuditUsers([saved]))[0],
      message: 'Collection receipt status updated successfully.',
      permissions: this.getPermissions(user, companyId),
    };
  }

  private buildListWhere(companyId: number, branchUnitId: number, query: GetCollectionReceiptListQueryDto): Prisma.CollectionReceiptWhereInput {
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
              { receiptNo: { contains: search, mode: 'insensitive' } },
              { referenceNo: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(query: GetCollectionReceiptListQueryDto): Prisma.CollectionReceiptOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection = query.sortDirection ?? 'desc';
    const field = sortBy === 'customerName' ? 'partyNameSnapshot' : sortBy;

    return [{ [field]: sortDirection }, { id: 'desc' }];
  }

  private getStatistics(companyId: number, branchUnitId: number) {
    return this.prisma.collectionReceipt
      .groupBy({
        by: ['status'],
        where: { branchUnitId, companyId, deletedAt: null },
        _count: { _all: true },
      })
      .then((groups) => {
        const statistics = {
          cancelledReceipts: 0,
          disapprovedReceipts: 0,
          draftReceipts: 0,
          forApprovalReceipts: 0,
          postedReceipts: 0,
          totalReceipts: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalReceipts += count;
          if (group.status === CollectionReceiptStatus.CANCELLED) statistics.cancelledReceipts += count;
          if (group.status === CollectionReceiptStatus.DISAPPROVED) statistics.disapprovedReceipts += count;
          if (group.status === CollectionReceiptStatus.DRAFT) statistics.draftReceipts += count;
          if (group.status === CollectionReceiptStatus.FOR_APPROVAL) statistics.forApprovalReceipts += count;
          if (group.status === CollectionReceiptStatus.POSTED) statistics.postedReceipts += count;
        }

        return statistics;
      });
  }

  private async mapReceiptsWithAuditUsers(receipts: CollectionReceiptWithDetails[]) {
    const userNames = await this.core.auditUserNames(receipts.flatMap((receipt) => [receipt.createdByUserId, receipt.updatedByUserId]));

    return receipts.map((receipt) => mapCollectionReceipt(receipt, userNames));
  }

  private async findReceiptOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const receipt = await this.prisma.collectionReceipt.findFirst({
      where: {
        ...(branchUnitId ? { branchUnitId } : {}),
        companyId,
        deletedAt: null,
        id,
      },
      include: CollectionReceiptInclude,
    });

    if (!receipt) {
      throw new NotFoundException('Collection receipt not found.');
    }

    return (await this.attachJournalEntries([receipt]))[0];
  }

  private async attachJournalEntries(
    receipts: Prisma.CollectionReceiptGetPayload<{ include: typeof CollectionReceiptInclude }>[],
    tx: PrismaWriteClient = this.prisma,
  ): Promise<CollectionReceiptWithDetails[]> {
    if (receipts.length === 0) {
      return [];
    }

    const journalHeaders = await tx.journalEntryHeader.findMany({
      where: {
        referenceId: { in: receipts.map((receipt) => receipt.id) },
        referenceType: CollectionReceiptReferenceType,
      },
      include: {
        details: {
          orderBy: { lineNumber: 'asc' },
        },
      },
    });
    const entriesByReferenceId = new Map<string, CollectionReceiptWithDetails['journalEntries']>();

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

    return receipts.map((receipt) => ({
      ...receipt,
      journalEntries: entriesByReferenceId.get(receipt.id.toString()) ?? [],
    }));
  }

  private async resolveReceiptReferences(tx: PrismaWriteClient, companyId: number, dto: CreateCollectionReceiptDto) {
    const refundAdvance = await this.findRefundAdvance(tx, companyId, dto.referenceNo);
    const [party, payment, receivableAccount, details, journalEntries] = await Promise.all([
      this.resolveParty(tx, companyId, {
        partyCode: dto.customerCode,
        partyId: dto.partyId,
        allowEmployee: Boolean(refundAdvance) || isFundReceiptLinked(resolveFundReceiptLink(dto)),
      }),
      this.resolvePaymentType(tx, companyId, dto.paymentId),
      this.resolvePostingAccount(tx, companyId, {
        accountCode: dto.receivableAccountCode,
        accountId: dto.receivableAccountId,
        label: 'Receivable account',
      }),
      Promise.all(dto.details.map((input) => this.resolveDetailLine(tx, companyId, input))),
      Promise.all(dto.journalEntries.map((input) => this.resolveJournalEntry(tx, companyId, input))),
    ]);

    return { details, journalEntries, party, payment, receivableAccount };
  }

  private findRefundAdvance(tx: PrismaWriteClient, companyId: number, referenceNo?: string | null) {
    if (!referenceNo?.trim()) return Promise.resolve(null);
    return tx.cashAdvance.findFirst({ where: { companyId, transactionNo: referenceNo.trim(), deletedAt: null }, select: { id: true } });
  }

  private async resolveDetailLine(tx: PrismaWriteClient, companyId: number, input: CollectionReceiptDetailDto): Promise<ResolvedDetailLine> {
    // A line may carry its own account (for example a Cash Advance refund, or the account of its Collection Type).
    const account = await this.resolvePostingAccount(tx, companyId, {
      accountCode: input.accountCode,
      accountId: input.accountId,
      label: `Item line ${input.lineNumber} account`,
    });
    if (input.accountId && !account) throw new BadRequestException(`Item line ${input.lineNumber} account was not found.`);
    return {
      account,
      input,
      responsibilityCenter: await this.resolveResponsibilityCenter(tx, companyId, {
        label: `Item line ${input.lineNumber} responsibility center`,
        responsibilityCenter: input.responsibilityCenter,
        responsibilityCenterId: input.responsibilityCenterId,
      }),
    };
  }

  private async resolveJournalEntry(tx: PrismaWriteClient, companyId: number, input: CollectionReceiptJournalEntryDto): Promise<ResolvedJournalEntry> {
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

  /** Copy From links by id: each copied source document must exist in this company. */
  private async resolveCopySourceLinks(tx: Prisma.TransactionClient, companyId: number, input: CollectionReceiptDetailDto) {
    const parse = (value: string | null | undefined, label: string) => (cleanOptional(value) ? parsePositiveBigIntId(value!, label) : null);
    const links = {
      billingId: parse(input.billingId, 'billingId'),
      billingInvoiceId: parse(input.billingInvoiceId, 'billingInvoiceId'),
      billingStatementId: parse(input.billingStatementId, 'billingStatementId'),
      salesInvoiceId: parse(input.salesInvoiceId, 'salesInvoiceId'),
      serviceInvoiceId: parse(input.serviceInvoiceId, 'serviceInvoiceId'),
    };
    const checks: Array<[bigint | null, () => Promise<unknown>, string]> = [
      [links.billingId, () => tx.billing.findFirst({ where: { companyId, id: links.billingId!, deletedAt: null }, select: { id: true } }), 'Billing'],
      [
        links.billingInvoiceId,
        () => tx.billingInvoice.findFirst({ where: { companyId, id: links.billingInvoiceId!, deletedAt: null }, select: { id: true } }),
        'Billing Invoice',
      ],
      [
        links.billingStatementId,
        () => tx.billingStatement.findFirst({ where: { companyId, id: links.billingStatementId!, deletedAt: null }, select: { id: true } }),
        'Billing Statement',
      ],
      [
        links.salesInvoiceId,
        () => tx.salesInvoice.findFirst({ where: { companyId, id: links.salesInvoiceId!, deletedAt: null }, select: { id: true } }),
        'Sales Invoice',
      ],
      [
        links.serviceInvoiceId,
        () => tx.serviceInvoice.findFirst({ where: { companyId, id: links.serviceInvoiceId!, deletedAt: null }, select: { id: true } }),
        'Service Invoice',
      ],
    ];
    for (const [id, find, label] of checks) {
      if (id && !(await find())) {
        throw new BadRequestException(`Line ${input.lineNumber}: the copied ${label} was not found.`);
      }
    }
    return links;
  }

  private async replaceDetails(
    tx: Prisma.TransactionClient,
    collectionReceiptId: bigint,
    companyId: number,
    branchUnitId: number,
    details: ResolvedDetailLine[],
  ) {
    await tx.collectionReceiptDetails.deleteMany({ where: { collectionReceiptId } });
    const sourceLinks = await Promise.all(details.map(({ input }) => this.resolveCopySourceLinks(tx, companyId, input)));
    await tx.collectionReceiptDetails.createMany({
      data: details.map(({ account, input, responsibilityCenter }, index) => ({
        ...sourceLinks[index],
        accountId: account?.id ?? null,
        accountCodeSnapshot: account?.accountCode ?? cleanOptional(input.accountCode),
        accountTitleSnapshot: account?.accountTitle ?? cleanOptional(input.accountTitle),
        branchUnitId,
        cwtCode: cleanOptional(input.cwtCode),
        cwtPercent: roundToDecimal(input.cwtPercent, 4),
        companyId,
        description: input.description.trim(),
        ewtAmount: roundToDecimal(input.ewtAmount, 2),
        grossAmount: roundToDecimal(input.grossAmount, 2),
        lineNumber: input.lineNumber,
        checkNo: cleanOptional(input.checkNo),
        checkDate: cleanOptional(input.checkDate),
        netAmount: roundToDecimal(input.netAmount, 2),
        particulars: cleanOptional(input.particulars),
        partyCodeSnapshot: cleanOptional(input.partyCode),
        partyNameSnapshot: cleanOptional(input.partyName),
        referenceNo: cleanOptional(input.referenceNo),
        responsibilityCenterId: responsibilityCenter?.id ?? null,
        responsibilityCenterSnapshot: responsibilityCenter?.name ?? cleanOptional(input.responsibilityCenter),
        collectionReceiptId,
        totalReceived: roundToDecimal(input.totalReceived, 2),
        vatAmount: roundToDecimal(input.vatAmount, 2),
        vatPercent: roundToDecimal(input.vatPercent, 4),
        vatType: cleanOptional(input.vatType),
      })),
    });
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    collectionReceiptId: bigint,
    companyId: number,
    branchUnitId: number,
    currencyCode: string,
    exchangeRate: number,
    journalEntries: ResolvedJournalEntry[],
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        referenceId: collectionReceiptId,
        referenceType: CollectionReceiptReferenceType,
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
        referenceId: collectionReceiptId,
        referenceNo: cleanOptional(journalEntries[0]?.input.refNo),
        referenceType: CollectionReceiptReferenceType,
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

  private async resolveTransactionNumberForUpdate(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      currentTransactionNo,
      excludedReceiptId,
      requestedTransactionNo,
    }: {
      branchUnitId: number;
      companyId: number;
      currentTransactionNo: string;
      excludedReceiptId: bigint;
      requestedTransactionNo?: string | null;
    },
  ) {
    const nextTransactionNo = cleanOptional(requestedTransactionNo) ?? currentTransactionNo;

    if (nextTransactionNo === currentTransactionNo) {
      return currentTransactionNo;
    }

    await lockNumberSequence(tx, companyId, CollectionReceiptModuleCode);

    const sequence = await findTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CollectionReceiptModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) {
      throw new BadRequestException('Collection receipt transaction number is auto-generated for this branch and cannot be changed manually.');
    }

    const sequenceScope = await resolveTransactionNumberScopeForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CollectionReceiptModuleCode,
      },
      this.core.numberingReferences(),
    );

    await this.ensureTransactionNoAvailable(tx, companyId, branchUnitId, nextTransactionNo, excludedReceiptId, sequenceScope.scope);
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

  private async resolveParty(
    tx: PrismaWriteClient,
    companyId: number,
    { partyCode, partyId, allowEmployee = false }: { partyCode?: string | null; partyId?: string | null; allowEmployee?: boolean },
  ) {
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

    if (!party.partyTypes.some((partyType) => CustomerPartyTypes.has(partyType) || (allowEmployee && partyType === PartyType.EMPLOYEE))) {
      throw new BadRequestException('Party must be a customer, member, or a Cash Advance refund employee.');
    }

    return party;
  }

  private async resolveFromBank(tx: PrismaWriteClient, companyId: number, fromBank?: string | null) {
    const id = parseOptionalPositiveBigIntId(fromBank, 'fromBank');
    if (!id) return null;

    const bank = await tx.bankAccount.findFirst({
      where: { id, companyId, status: ChartAccountStatus.ACTIVE },
      select: { id: true, accountNumber: true },
    });
    if (!bank) throw new BadRequestException('From Bank must reference an active company Bank Accounts account.');
    return bank;
  }

  private async resolvePaymentType(tx: PrismaWriteClient, companyId: number, paymentId?: string | null): Promise<PaymentType | null> {
    const parsedPaymentId = parseOptionalPositiveBigIntId(paymentId, 'paymentId');

    if (!parsedPaymentId) {
      // No Payment Type sent: the receipt is a cash receipt, linked to the company's Cash Payment Type.
      const cashPaymentType = await findDefaultCashPaymentType(tx, companyId);
      if (!cashPaymentType) throw new BadRequestException('Set up a Payment Type classified as Cash first.');
      return cashPaymentType;
    }

    const paymentType = await tx.paymentType.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: parsedPaymentId,
        status: PaymentTypeStatus.ACTIVE,
      },
    });

    if (!paymentType) {
      throw new BadRequestException('Payment type must reference an active company payment type.');
    }

    return paymentType;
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
    excludedReceiptId?: bigint,
    scope: 'all' | 'branch' = 'branch',
  ) {
    const existing = await tx.collectionReceipt.findFirst({
      where: {
        ...(scope === 'branch' ? { branchUnitId } : {}),
        companyId,
        id: excludedReceiptId ? { not: excludedReceiptId } : undefined,
        OR: [{ transactionNo: { equals: transactionNo, mode: 'insensitive' } }, { temporaryId: { equals: transactionNo, mode: 'insensitive' } }],
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('A Collection Receipt with this transaction number already exists for this branch.');
    }
  }

  private isTransactionNoIssued(tx: PrismaWriteClient, companyId: number, branchUnitId: number, transactionNo: string, scope: 'all' | 'branch' = 'branch') {
    return tx.collectionReceipt
      .findFirst({
        where: {
          ...(scope === 'branch' ? { branchUnitId } : {}),
          companyId,
          OR: [{ transactionNo: { equals: transactionNo, mode: 'insensitive' } }, { temporaryId: { equals: transactionNo, mode: 'insensitive' } }],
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

  /**
   * Uncancel puts the receipt back to Draft, where it holds its check numbers, copied sources and fund link again.
   * It is allowed only while all of them are still available; otherwise the receipt stays cancelled.
   */
  private async assertUncancelAvailable(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    receipt: Prisma.CollectionReceiptGetPayload<{ include: typeof CollectionReceiptInclude }>,
  ) {
    try {
      if (receipt.fromBankId)
        await assertBankCheckNumbersAvailable(tx, {
          companyId: receipt.companyId,
          bankId: receipt.fromBankId,
          checkNumbers: receipt.details.map((detail) => detail.checkNo ?? ''),
          document: 'CR',
          documentId: receipt.id,
        });
      const refundLink = await tx.cashAdvanceSettlementDocument.findUnique({ where: { collectionReceiptId: receipt.id } });
      if (refundLink) {
        await this.cashAdvanceSettlementService.lockAdvanceForSettlement(tx, refundLink.cashAdvanceId);
        await this.cashAdvanceSettlementService.reserveCopiedSettlement(tx, user, {
          advanceId: refundLink.cashAdvanceId,
          documentType: 'CR',
          documentId: receipt.id,
          purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
        });
      }
      await assertCollectionReceiptInvoiceBalance(tx, receipt.companyId, receipt.id);
      await this.fundLifecycle?.checkFundDocumentLink(tx, 'CR', receipt.id, { isSubmission: false });
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ConflictException) {
        throw new BadRequestException(`Cannot uncancel ${receipt.transactionNo}: ${error.message}`);
      }
      throw error;
    }
  }

  /** Approve and Disapprove of a submitted receipt belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { id: bigint; status: CollectionReceiptStatus },
    targetStatus: CollectionReceiptStatus,
  ) {
    if (current.status !== CollectionReceiptStatus.FOR_APPROVAL) return;
    if (targetStatus !== CollectionReceiptStatus.POSTED && targetStatus !== CollectionReceiptStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: CollectionReceiptModuleCode, referenceNo: `${CollectionReceiptReferenceType}-${current.id}` },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this Collection Receipt through Approval Management.');
  }

  private ensureStatusTransitionAllowed(currentStatus: CollectionReceiptStatus, targetStatus: CollectionReceiptStatus) {
    const allowedStatuses: Record<CollectionReceiptStatus, CollectionReceiptStatus[]> = {
      // Uncancel returns the receipt to Draft when it is still available (assertUncancelAvailable).
      [CollectionReceiptStatus.CANCELLED]: [CollectionReceiptStatus.DRAFT],
      [CollectionReceiptStatus.DISAPPROVED]: [CollectionReceiptStatus.DRAFT],
      [CollectionReceiptStatus.DRAFT]: [CollectionReceiptStatus.CANCELLED, CollectionReceiptStatus.FOR_APPROVAL],
      // Posting is performed by Approval Management after its approval workflow succeeds.
      [CollectionReceiptStatus.FOR_APPROVAL]: [CollectionReceiptStatus.CANCELLED, CollectionReceiptStatus.DISAPPROVED],
      [CollectionReceiptStatus.POSTED]: [],
    };

    if (!allowedStatuses[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move Collection Receipt from ${currentStatus} to ${targetStatus}.`);
    }
  }

  private getStatusAuditData(targetStatus: CollectionReceiptStatus, userId: number): Prisma.CollectionReceiptUncheckedUpdateInput {
    const now = new Date();

    if (targetStatus === CollectionReceiptStatus.DRAFT) {
      return { submittedAt: null, submittedByUserId: null };
    }

    if (targetStatus === CollectionReceiptStatus.FOR_APPROVAL) {
      return { submittedAt: now, submittedByUserId: userId };
    }

    if (targetStatus === CollectionReceiptStatus.DISAPPROVED) {
      return { disapprovedAt: now, disapprovedByUserId: userId };
    }

    if (targetStatus === CollectionReceiptStatus.CANCELLED) {
      return { cancelledAt: now, cancelledByUserId: userId };
    }

    if (targetStatus === CollectionReceiptStatus.POSTED) {
      return { postedAt: now, postedByUserId: userId };
    }

    return {};
  }

  private normalizeReceiptInput(dto: CreateCollectionReceiptDto) {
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

  private requireCompleteUpdateDto(dto: UpdateCollectionReceiptDto): CreateCollectionReceiptDto {
    const requiredFields: Array<keyof CreateCollectionReceiptDto> = [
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
        throw new BadRequestException(`Field ${String(field)} is required when updating a Collection Receipt.`);
      }
    }

    return dto as CreateCollectionReceiptDto;
  }

  /**
   * An edited posted receipt goes back to For Approval and its journal is unposted until approval.
   * Without an active CR approval rule there is nobody to approve it, so the edit is rejected and the receipt stays posted as it was.
   * It keeps its official CR number.
   */
  private async resubmitEditedPostedReceipt(
    tx: Prisma.TransactionClient,
    companyId: number,
    receipt: Prisma.CollectionReceiptGetPayload<{ include: typeof CollectionReceiptInclude }>,
    userId: number,
  ) {
    if (!receipt.partyCodeSnapshot.trim() || receipt.partyCodeSnapshot === 'MANUAL') {
      throw new BadRequestException('Customer is required before submission.');
    }
    const [withJournal] = await this.attachJournalEntries([receipt], tx);
    this.accountingService.validatePersistedPayload({
      currencyCode: withJournal.currencyCode,
      details: withJournal.details,
      exchangeRate: Number(withJournal.exchangeRate),
      grossAmount: Number(withJournal.grossAmount),
      journalEntries: withJournal.journalEntries,
    });
    const targetStatus = await this.resolveSubmissionStatus(
      companyId,
      CollectionReceiptStatus.FOR_APPROVAL,
      await getJournalApprovalAmount(tx, companyId, CollectionReceiptReferenceType, receipt.id, receipt.grossAmount),
    );
    await tx.journalEntryHeader.updateMany({
      where: { companyId, referenceId: receipt.id, referenceType: CollectionReceiptReferenceType },
      data: { status: 'For Approval' },
    });
    return tx.collectionReceipt.update({
      where: { id: receipt.id },
      data: {
        status: targetStatus,
        postedAt: null,
        postedByUserId: null,
        submittedAt: new Date(),
        submittedByUserId: userId,
      },
      include: CollectionReceiptInclude,
    });
  }

  /** A receipt is posted, and gets its permanent number, only through approval: without a matching approver it cannot be submitted. */
  private async resolveSubmissionStatus(companyId: number, requestedStatus: CollectionReceiptStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== CollectionReceiptStatus.FOR_APPROVAL) return requestedStatus;
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, CollectionReceiptModuleCode, amount);
    assertSubmissionApprovalPath(path, 'Collection Receipt');
    return CollectionReceiptStatus.FOR_APPROVAL;
  }

  private recordReceiptAudit(user: AuthUser, companyId: number, record: { id: bigint; transactionNo: string; status: string }, action: string) {
    return writeAuditEvent(this.core, {
      user,
      companyId,
      entityType: 'Collection Receipt',
      entityId: record.id,
      action,
      module: 'Collection Receipt',
      referenceNo: record.transactionNo,
      description: `Collection Receipt ${record.transactionNo} ${action.toLowerCase().replaceAll('_', ' ')}.`,
      details: { status: record.status },
    });
  }

  private normalizeStatus(status: string) {
    const normalized = status
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (!Object.values(CollectionReceiptStatus).includes(normalized as CollectionReceiptStatus)) {
      throw new BadRequestException('Invalid Collection Receipt status.');
    }

    return normalized as CollectionReceiptStatus;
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

    if (user.companyId === companyId && user.permissions.includes(`${CollectionReceiptModuleCode}:${action}`)) {
      return;
    }

    throw new ForbiddenException('You do not have permission to manage Collection Receipts.');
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
      canUncancel: this.can(user, companyId, PermissionAction.UNCANCEL),
      canView: this.can(user, companyId, PermissionAction.VIEW),
    };
  }

  private can(user: AuthUser, companyId: number, action: PermissionAction) {
    if (this.hasReservedRoleAccess(user, companyId)) {
      return true;
    }

    return user.companyId === companyId && user.permissions.includes(`${CollectionReceiptModuleCode}:${action}`);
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
      throw new ConflictException('A Collection Receipt with this transaction number already exists for this branch.');
    }
  }
}

function roundToDecimal(value: number, decimalPlaces: number) {
  const multiplier = 10 ** decimalPlaces;

  return Math.round(Number(value || 0) * multiplier) / multiplier;
}
