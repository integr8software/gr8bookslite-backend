import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import {
  FundAccountingMethod,
  FundClassification,
  Party,
  PartyAddress,
  PettyCashVoucherStatus,
  PettyCashReplenishmentStatus,
  Prisma,
  ProjectMaintenance,
  ResponsibilityCenter,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { stringifyAuditMetadataValue } from '../../../common/utils/audit-metadata.util';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { parseManilaDateTime } from '../../../common/utils/date.util';
import { FundLifecycleSyncService } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { ReleaseFundVoucherDto, UndoFundVoucherReleaseDto } from './fund-voucher-release.dto';
import { RequestForPaymentCopySourceService } from '../request-for-payment/copy-from/request-for-payment-copy-source.service';
import {
  getAccountsPayableVoucherConsumedAmounts,
  lockAccountsPayableVoucherAllocation,
} from '../../accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { resolveTaxId } from '../../../common/utils/tax.util';
import {
  resolveTransactionNumberForCompanyBranch,
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePettyCashVoucherDto } from './dto/create-petty-cash-voucher.dto';
import { GetPettyCashVoucherCopyFromCandidatesQueryDto } from './copy-from/dto/get-petty-cash-voucher-copy-from-candidates-query.dto';
import { GetPettyCashVoucherListQueryDto } from './dto/get-petty-cash-voucher-list-query.dto';
import { PettyCashVoucherDetailDto } from './dto/petty-cash-voucher-detail.dto';
import { UpdatePettyCashVoucherDto } from './dto/update-petty-cash-voucher.dto';
import { UpdatePettyCashVoucherStatusDto } from './dto/update-petty-cash-voucher-status.dto';
import { PettyCashVoucherMapper } from './mappers/petty-cash-voucher.mapper';
import { PettyCashVoucherInclude } from './prisma/petty-cash-voucher.include';
import {
  findPostedFundVoucherIds,
  FundVoucherJournalReferenceTypes,
  isRecognizedSource,
} from '../../maintenance/fund-maintenance/utils/fund-opening-settlement.util';
import { cancelFundVoucherReleaseJournal, postFundVoucherReleaseJournal } from '../../maintenance/fund-maintenance/utils/fund-voucher-journal.util';
export const PettyCashVoucherModuleCode = 'PCV';

/** Copy line of an already-booked voucher: only its released cash is replenished, to the fund account, with no tax. */
function toRecognizedCopyLine(netPayableAmount: number, fundAccountId: bigint | null) {
  return {
    grossAmount: netPayableAmount,
    netOfVatAmount: netPayableAmount,
    netPayableAmount,
    vatTypeId: null,
    vatType: null,
    vatPercent: 0,
    vatAmount: 0,
    atcId: null,
    atcCode: null,
    atcTreatment: 'None',
    atcRate: 0,
    atcAmount: 0,
    disbursementType: null,
    disbursementTypeId: null,
    disbursementAccountId: fundAccountId?.toString() ?? null,
  };
}

// A Closed replenishment keeps consuming its vouchers (same list as the replenishment service).
const ActivePettyCashReplenishmentStatuses = [
  PettyCashReplenishmentStatus.DRAFT,
  PettyCashReplenishmentStatus.FOR_APPROVAL,
  PettyCashReplenishmentStatus.APPROVED,
  PettyCashReplenishmentStatus.CLOSED,
];
const ProtectedPettyCashVoucherStatuses: PettyCashVoucherStatus[] = [
  PettyCashVoucherStatus.DRAFT,
  PettyCashVoucherStatus.FOR_APPROVAL,
  PettyCashVoucherStatus.APPROVED,
  PettyCashVoucherStatus.CANCELLED,
];

type PartyWithAddresses = Party & { addresses: PartyAddress[] };

/** Clears the fund link when a draft removes its fund. */
const EmptySpendingFund = {
  fundId: null,
  fundCodeSnapshot: null,
  fundNameSnapshot: null,
  custodianPartyId: null,
  custodianCodeSnapshot: null,
  custodianNameSnapshot: null,
};

@Injectable()
export class PettyCashVoucherService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly requestForPaymentCopySourceService: RequestForPaymentCopySourceService,
    private readonly fundLifecycle: FundLifecycleSyncService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetPettyCashVoucherListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view PettyCashVoucher records.');
    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const hasGrossAmountFilter = query.amountFrom !== undefined || query.amountTo !== undefined;
    const where = this.buildListWhere(companyId, branchUnitId, hasGrossAmountFilter ? { ...query, amountFrom: undefined, amountTo: undefined } : query);
    const orderBy = this.buildOrderBy(query);

    const [loadedRecords, totalCount] = await Promise.all([
      this.prisma.pettyCashVoucher.findMany({
        where,
        include: PettyCashVoucherInclude,
        orderBy,
        ...(hasGrossAmountFilter ? {} : { skip, take: limit }),
      }),
      hasGrossAmountFilter ? Promise.resolve(0) : this.prisma.pettyCashVoucher.count({ where }),
    ]);
    const grossFilteredRecords = hasGrossAmountFilter
      ? loadedRecords.filter((record) => {
          const grossAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
          return (query.amountFrom === undefined || grossAmount >= query.amountFrom) && (query.amountTo === undefined || grossAmount <= query.amountTo);
        })
      : loadedRecords;
    const records = hasGrossAmountFilter ? grossFilteredRecords.slice(skip, skip + limit) : grossFilteredRecords;
    const total = hasGrossAmountFilter ? grossFilteredRecords.length : totalCount;

    const totalPages = Math.ceil(total / limit);

    return {
      items: records.map((record) => PettyCashVoucherMapper.toResponseDto(record)),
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
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view PettyCashVoucher records.');

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!record) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    const releaseJournal = await this.prisma.journalEntryHeader.findFirst({
      where: { companyId, referenceType: FundVoucherJournalReferenceTypes.PCV, referenceId: record.id },
      select: { jeno: true, status: true },
    });
    return {
      ...PettyCashVoucherMapper.toResponseDto(record),
      releaseJournal: releaseJournal ? { jeno: releaseJournal.jeno.toString(), status: releaseJournal.status } : null,
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: PettyCashVoucherModuleCode,
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    return getAuditTrail(this.core, {
      companyId,
      entityType: ['PettyCashVoucher', 'Transaction:PCV'],
      entityId: recordId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Petty Cash Voucher ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Petty cash voucher view recorded.' };
  }

  async findAuditTrail(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view PettyCashVoucher records.');
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const record = await this.prisma.pettyCashVoucher.findFirst({ where: { id: recordId, companyId }, select: { id: true, transactionNo: true } });
    if (!record) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);

    const logs = await this.core.findManyAuditLogs({
      where: { companyId, entityType: { in: ['PettyCashVoucher', 'Transaction:PCV'] }, entityId: recordId.toString() },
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

  async findCopyFromCandidates(user: AuthUser, query: GetPettyCashVoucherCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    // Copy From is part of creating a Petty Cash Replenishment, so authorize it
    // with PCR Add instead of requiring a separate PCV View permission.
    ensureModuleAction(user, companyId, 'PCR', PermissionAction.CREATE, 'You do not have permission to add PettyCashReplenishment records.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const sourceId = query.sourceId ? parsePositiveBigIntId(query.sourceId, 'sourceId') : null;
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const branchUnitId = query.branchUnitId;
    const partyFilter: Prisma.PettyCashVoucherWhereInput | null = partyId
      ? { partyId }
      : partyCode
        ? {
            OR: [{ partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } }, { party: { partyCodeNo: { equals: partyCode, mode: 'insensitive' } } }],
          }
        : null;
    const searchFilter: Prisma.PettyCashVoucherWhereInput | null = search
      ? {
          OR: [
            { transactionNo: { contains: search, mode: 'insensitive' } },
            { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
            { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
            { remarks: { contains: search, mode: 'insensitive' } },
          ],
        }
      : null;
    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      ...(sourceId ? { id: sourceId } : {}),
      deletedAt: null,
      status: PettyCashVoucherStatus.APPROVED,
      // Only cash already handed out can be replenished, from the replenishment's own fund (decision 2026-11-28).
      releasedAt: { not: null },
      ...(query.fundId ? { fundId: parsePositiveBigIntId(query.fundId, 'fundId') } : {}),
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(partyFilter || searchFilter ? { AND: [partyFilter, searchFilter].filter(Boolean) as Prisma.PettyCashVoucherWhereInput[] } : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.pettyCashVoucher.findMany({
        where,
        include: {
          party: true,
          project: true,
          fund: { select: { fundAccountId: true } },
          details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
        },
        orderBy: [{ transactionNo: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.pettyCashVoucher.count({ where }),
    ]);
    const consumedDetails = records.length
      ? await this.prisma.pettyCashReplenishmentDetail.findMany({
          where: {
            companyId,
            // Consumption is read from the source link, not from the reference text.
            pettyCashVoucherId: { in: records.map((record) => record.id) },
            replenishment: { deletedAt: null, status: { in: ActivePettyCashReplenishmentStatuses } },
          },
          select: { grossAmount: true, netPayableAmount: true, pettyCashNo: true, supplierCodeSnapshot: true, supplierNameSnapshot: true },
        })
      : [];
    const postedVoucherIds = await findPostedFundVoucherIds(
      this.prisma,
      FundVoucherJournalReferenceTypes.PCV,
      records.map((record) => record.id),
    );

    return {
      records: records.map((record) => ({
        id: record.id.toString(),
        expenseRecognized: isRecognizedSource({ ...record, expenseRecognized: postedVoucherIds.has(record.id.toString()) }),
        transactionNo: record.transactionNo,
        documentDate: record.documentDate.toISOString().slice(0, 10),
        // Lets the replenishment take its fund from the copied voucher.
        fundId: record.fundId?.toString() ?? null,
        partyId: record.partyId?.toString() ?? null,
        partyCode: record.party?.partyCodeNo ?? record.partyCodeSnapshot,
        partyName: record.party?.partyName ?? record.partyNameSnapshot,
        currency: record.currencyCode,
        exchangeRate: Number(record.exchangeRate),
        responsibilityCenter: record.responsibilityCenterSnapshot,
        responsibilityCenterCode: record.responsibilityCenterCodeSnapshot,
        projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,
        projectId: record.projectId?.toString() ?? null,
        projectName: record.project?.projectName ?? record.projectNameSnapshot,
        remarks: record.remarks,
        details: record.details.map((detail) => ({
          id: detail.id.toString(),
          lineNumber: detail.lineNumber,
          date: detail.date?.toISOString().slice(0, 10) ?? null,
          supplierCode: detail.partyCodeSnapshot,
          supplierPartyId: detail.partyId?.toString() ?? null,
          supplierName: detail.partyNameSnapshot,
          grossAmount: Number(detail.grossAmount),
          netOfVatAmount: Number(detail.netOfVatAmount),
          vatTypeId: detail.vatTypeId,
          atcId: detail.atcId,
          atcTreatment: detail.atcTreatment,
          vatType: detail.vatTypeTax?.taxCode ?? null,
          vatPercent: Number(detail.vatPercent),
          vatAmount: Number(detail.vatAmount),
          atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? null,
          atcRate: Number(detail.atcRate),
          atcAmount: Number(detail.atcAmount),
          netPayableAmount: Number(detail.netPayableAmount),
          particulars: detail.particulars,
          responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
          responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,
          responsibilityCenter: detail.responsibilityCenterSnapshot,
          disbursementType: detail.disbursementTypeSnapshot ?? null,
          disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
          disbursementAccountId: detail.disbursementAccountId?.toString() ?? null,
          // An already-booked voucher is replenished as cash only: fund account, no expense type, no tax (decision 2026-12-01).
          ...(isRecognizedSource({ ...record, expenseRecognized: postedVoucherIds.has(record.id.toString()) })
            ? toRecognizedCopyLine(Number(detail.netPayableAmount), record.fund?.fundAccountId ?? null)
            : {}),
        })),
      })),
      consumedDetails: consumedDetails.map((detail) => ({
        pettyCashNo: detail.pettyCashNo,
        supplierCode: detail.supplierCodeSnapshot,
        supplierName: detail.supplierNameSnapshot,
        grossAmount: Number(detail.grossAmount),
        netPayableAmount: Number(detail.netPayableAmount ?? detail.grossAmount),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(user: AuthUser, dto: CreatePettyCashVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.CREATE, 'You do not have permission to create PettyCashVoucher records.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const resolvedReferences = await this.resolveReferences(companyId, dto);
    const calculatedAmount = (dto.details ?? []).reduce(
      (sum, detail) => sum + (detail.netPayableAmount ?? (detail.grossAmount ?? 0) - (detail.atcAmount ?? 0)),
      0,
    );
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? PettyCashVoucherStatus.DRAFT, calculatedAmount);

    const result = await this.prisma.$transaction(async (tx) => {
      const inputNo = cleanOptional(dto.transactionNo);
      const temporaryTransactionNo =
        targetStatus === PettyCashVoucherStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: PettyCashVoucherModuleCode },
              this.core.numberingReferences(),
            )
          : null;
      const isIssued = (value: string) => this.isTransactionNoIssued(tx, companyId, value);
      const assignedNo = temporaryTransactionNo
        ? await resolveUnissuedTransactionNumber(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: PettyCashVoucherModuleCode,
              requestedTransactionNumber: inputNo,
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
              moduleCode: PettyCashVoucherModuleCode,
              requestedTransactionNumber: inputNo,
              isIssued,
            },
            this.core.numberingReferences(),
          );

      const existing = await tx.pettyCashVoucher.findFirst({
        where: { companyId, transactionNo: assignedNo, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException(`PettyCashVoucher number "${assignedNo}" already exists.`);
      }

      const currencyCode = cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? 'PHP';
      const fund = dto.fundId
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(dto.fundId, 'Fund ID'),
            classification: FundClassification.PETTY_CASH,
            branchUnitId,
            currencyCode,
          })
        : null;
      if (fund && targetStatus === PettyCashVoucherStatus.APPROVED) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, fund.fundId, calculatedAmount, `PCV ${assignedNo}`);
      }

      const postedAuditData = this.getPostedAuditData(targetStatus, user.id);

      const created = await tx.pettyCashVoucher.create({
        data: {
          companyId,
          branchUnitId,
          transactionNo: assignedNo,
          temporaryTransactionNo,
          documentDate: new Date(dto.documentDate),
          partyId: resolvedReferences.party?.id ?? null,
          partyCodeSnapshot: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? '',
          partyNameSnapshot: resolvedReferences.party?.partyName ?? dto.partyName ?? '',
          responsibilityCenterId: resolvedReferences.responsibilityCenter?.id ?? null,
          responsibilityCenterCodeSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.code
            : (cleanOptional(dto.responsibilityCenterCode) ?? undefined),
          responsibilityCenterSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.name
            : (cleanOptional(dto.responsibilityCenter) ?? undefined),
          projectId: resolvedReferences.project?.id ?? null,
          projectCodeSnapshot: resolvedReferences.project?.projectCode ?? null,
          projectNameSnapshot: resolvedReferences.project?.projectName ?? null,
          currencyCode,
          exchangeRate: dto.exchangeRate ?? 1.0,
          amount: calculatedAmount,
          ...(fund ?? {}),
          remarks: cleanOptional(dto.remarks) ?? undefined,
          status: targetStatus,
          createdByUserId: user.id,
          ...postedAuditData,
        },
      });
      if (dto.details && dto.details.length > 0) {
        await this.createDetails(tx, companyId, branchUnitId, created.id, dto.details);
      }
      await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'PCV', created.id);
      // An approved voucher reserves fund cash, so the fund's balance snapshot is refreshed.
      if (fund) await this.fundLifecycle.syncFund(tx, user, companyId, fund.fundId, `PCV ${assignedNo}`);

      const reloaded = await tx.pettyCashVoucher.findUniqueOrThrow({
        where: { id: created.id },
        include: PettyCashVoucherInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashVoucherReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'CREATE',
        `Petty Cash Voucher ${reloaded.transactionNo} was created${targetStatus === PettyCashVoucherStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: reloaded.status },
        tx,
      );

      return PettyCashVoucherMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashVoucherModuleCode, result.status);
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdatePettyCashVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to update PettyCashVoucher records.');

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    if (existing.status !== PettyCashVoucherStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a PettyCashVoucher in ${existing.status} status.`);
    }

    const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;

    const resolvedReferences = await this.resolveReferences(companyId, dto as CreatePettyCashVoucherDto);
    const calculatedAmount =
      dto.details === undefined
        ? Number(existing.amount)
        : dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? (detail.grossAmount ?? 0) - (detail.atcAmount ?? 0)), 0);
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? existing.status, calculatedAmount);

    if (targetStatus !== existing.status) {
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const currencyCode =
        dto.currencyCode || dto.currency ? (cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? existing.currencyCode) : existing.currencyCode;

      // The fund is re-validated on every save: its status, branch or currency may have changed.
      const fundIdText = dto.fundId !== undefined ? dto.fundId : existing.fundId?.toString();
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.PETTY_CASH,
            branchUnitId: branchUnitId ?? null,
            currencyCode,
          })
        : EmptySpendingFund;
      if (fund.fundId && targetStatus === PettyCashVoucherStatus.APPROVED) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, fund.fundId, calculatedAmount, `PCV ${existing.transactionNo}`);
      }
      const postedAuditData = targetStatus === existing.status ? {} : this.getPostedAuditData(targetStatus, user.id);
      const numberingBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId ?? undefined);
      const temporaryTransactionNo =
        targetStatus === PettyCashVoucherStatus.DRAFT
          ? (existing.temporaryTransactionNo ??
            (await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              {
                branchUnitId: numberingBranchUnitId,
                companyId,
                moduleCode: PettyCashVoucherModuleCode,
              },
              this.core.numberingReferences(),
            )))
          : null;
      const requestedTransactionNo = dto.transactionNo ?? existing.transactionNo;
      const isIssued = (value: string) => this.isTransactionNoIssued(tx, companyId, value, recordId);
      // An issued number never changes on edit; only an unissued record gets (or keeps) its MANUAL/AUTO number here.
      const transactionNo =
        targetStatus === PettyCashVoucherStatus.DRAFT
          ? await resolveUnissuedTransactionNumber(
              tx,
              {
                branchUnitId: numberingBranchUnitId,
                companyId,
                moduleCode: PettyCashVoucherModuleCode,
                requestedTransactionNumber: requestedTransactionNo,
                temporaryTransactionNumber: temporaryTransactionNo!,
                isIssued,
              },
              this.core.numberingReferences(),
            )
          : existing.temporaryTransactionNo
            ? await resolveTransactionNumberForCompanyBranch(
                tx,
                {
                  branchUnitId: numberingBranchUnitId,
                  companyId,
                  moduleCode: PettyCashVoucherModuleCode,
                  requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, requestedTransactionNo),
                  isIssued,
                },
                this.core.numberingReferences(),
              )
            : existing.transactionNo;

      await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: {
          branchUnitId,
          transactionNo,
          temporaryTransactionNo,
          documentDate: dto.documentDate ? new Date(dto.documentDate) : existing.documentDate,
          partyId: resolvedReferences.party ? resolvedReferences.party.id : existing.partyId,
          partyCodeSnapshot: resolvedReferences.party?.partyCodeNo ?? dto.partyCode ?? existing.partyCodeSnapshot,
          partyNameSnapshot: resolvedReferences.party?.partyName ?? dto.partyName ?? existing.partyNameSnapshot,
          responsibilityCenterId: resolvedReferences.responsibilityCenter ? resolvedReferences.responsibilityCenter.id : existing.responsibilityCenterId,
          responsibilityCenterCodeSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.code
            : dto.responsibilityCenterCode !== undefined
              ? (cleanOptional(dto.responsibilityCenterCode) ?? undefined)
              : (existing.responsibilityCenterCodeSnapshot ?? undefined),
          responsibilityCenterSnapshot: resolvedReferences.responsibilityCenter
            ? resolvedReferences.responsibilityCenter.name
            : dto.responsibilityCenter !== undefined
              ? (cleanOptional(dto.responsibilityCenter) ?? undefined)
              : (existing.responsibilityCenterSnapshot ?? undefined),
          projectId: dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.id ?? null) : existing.projectId,
          projectCodeSnapshot:
            dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.projectCode ?? null) : existing.projectCodeSnapshot,
          projectNameSnapshot:
            dto.projectId !== undefined || dto.projectCode !== undefined ? (resolvedReferences.project?.projectName ?? null) : existing.projectNameSnapshot,
          currencyCode,
          exchangeRate: dto.exchangeRate ?? existing.exchangeRate,
          amount: calculatedAmount,
          ...fund,
          remarks: dto.remarks !== undefined ? (cleanOptional(dto.remarks) ?? undefined) : (existing.remarks ?? undefined),
          status: targetStatus,
          updatedByUserId: user.id,
          ...postedAuditData,
        },
      });
      const previousRequestIds = await this.requestForPaymentCopySourceService.findRequestIdsForVoucher(tx, 'PCV', recordId);
      if (dto.details !== undefined) {
        await tx.pettyCashVoucherDetail.deleteMany({ where: { pcvId: recordId } });
        if (dto.details.length > 0) {
          await this.createDetails(tx, companyId, branchUnitId, recordId, dto.details);
        }
      }
      await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'PCV', recordId, previousRequestIds);
      if (fund.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, fund.fundId, `PCV ${transactionNo}`);

      const reloaded = await tx.pettyCashVoucher.findUniqueOrThrow({
        where: { id: recordId },
        include: PettyCashVoucherInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertPettyCashVoucherReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'UPDATE',
        `Petty Cash Voucher ${reloaded.transactionNo} was saved.`,
        { fromStatus: existing.status, status: reloaded.status },
        tx,
      );

      return PettyCashVoucherMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashVoucherModuleCode, result.status);
    return result;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePettyCashVoucherStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const requestedStatus = dto.status;
    ensureModuleAction(
      user,
      companyId,
      PettyCashVoucherModuleCode,
      requestedStatus === PettyCashVoucherStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change PettyCashVoucher status.',
    );
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
      include: PettyCashVoucherInclude,
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }
    if (existing.openingSource) throw new BadRequestException('This voucher belongs to a fund opening: cancel the opening instead.');

    const isUncancel = existing.status === PettyCashVoucherStatus.CANCELLED;
    if (isUncancel) {
      ensureModuleAction(
        user,
        companyId,
        PettyCashVoucherModuleCode,
        PermissionAction.UNCANCEL,
        'You do not have permission to uncancel Petty Cash Voucher records.',
      );
    }
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, existing.amount);
    if (existing.status === targetStatus) return PettyCashVoucherMapper.toResponseDto(existing);
    assertTransactionStatusChange(existing, targetStatus);
    await this.assertNotDecidedOutsideApproval(companyId, existing, targetStatus);

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertPettyCashVoucherReady(existing);
    }

    const now = new Date();
    const statusData: Prisma.PettyCashVoucherUncheckedUpdateInput = {
      status: targetStatus,
      updatedByUserId: user.id,
    };

    if (existing.status === PettyCashVoucherStatus.APPROVED && targetStatus !== PettyCashVoucherStatus.APPROVED) {
      statusData.postedByUserId = null;
      statusData.postedAt = null;
    }
    // Uncancel returns the voucher to Draft so it must be approved again.
    if (existing.status === PettyCashVoucherStatus.CANCELLED && targetStatus === PettyCashVoucherStatus.DRAFT) {
      statusData.cancelledByUserId = null;
      statusData.cancelledAt = null;
      statusData.approvedByUserId = null;
      statusData.approvedAt = null;
    }

    if (targetStatus === PettyCashVoucherStatus.APPROVED) {
      statusData.approvedByUserId = user.id;
      statusData.approvedAt = now;
    } else if (targetStatus === PettyCashVoucherStatus.DISAPPROVED) {
      statusData.disapprovedByUserId = user.id;
      statusData.disapprovedAt = now;
    } else if (targetStatus === PettyCashVoucherStatus.CANCELLED) {
      statusData.cancelledByUserId = user.id;
      statusData.cancelledAt = now;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Same lock as release, undo release and the replenishments that copy this voucher: the guards below cannot go stale.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.pettyCashVoucher.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.pettyCashVoucher.findUniqueOrThrow({ where: { id: recordId }, select: { status: true, releasedAt: true } });
      if (latest.status !== existing.status) throw new ConflictException(`Petty Cash Voucher ${existing.transactionNo} changed. Refresh and try again.`);
      if (latest.releasedAt && targetStatus === PettyCashVoucherStatus.CANCELLED) {
        throw new BadRequestException('Cannot cancel: the cash was already released. Undo the release first.');
      }
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus, tx);
      if (targetStatus === PettyCashVoucherStatus.APPROVED && existing.fundId) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, existing.fundId, Number(existing.amount), `PCV ${existing.transactionNo}`);
      }
      // Uncancel needs a fund that can still pay new vouchers.
      if (isUncancel && existing.fundId) {
        try {
          await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: existing.fundId,
            classification: FundClassification.PETTY_CASH,
            branchUnitId: existing.branchUnitId,
            currencyCode: existing.currencyCode,
          });
        } catch (error) {
          if (error instanceof BadRequestException) throw new BadRequestException(`Cannot uncancel ${existing.transactionNo}: ${error.message}`);
          throw error;
        }
      }
      // A draft leaving DRAFT gets its final number here (an approval with no approver never reaches Approval Management).
      if (targetStatus !== PettyCashVoucherStatus.DRAFT && targetStatus !== PettyCashVoucherStatus.CANCELLED && existing.temporaryTransactionNo) {
        statusData.transactionNo = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: PettyCashVoucherModuleCode,
            requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, existing.transactionNo),
            isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value, recordId),
          },
          this.core.numberingReferences(),
        );
        statusData.temporaryTransactionNo = null;
      }
      const result = await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: statusData,
        include: PettyCashVoucherInclude,
      });
      // Saving closes a fully paid Request for Payment; cancelling or disapproving reopens it.
      await this.requestForPaymentCopySourceService.syncForVoucher(tx, 'PCV', recordId);
      if (result.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, result.fundId, `PCV ${result.transactionNo}`);

      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'STATUS_CHANGE',
        `Petty Cash Voucher ${result.transactionNo} status changed from ${existing.status} to ${result.status}.`,
        { fromStatus: existing.status, status: result.status },
        tx,
      );

      return result;
    });
    this.realtime.signalApprovalSubmitted(companyId, PettyCashVoucherModuleCode, updated.status);

    return PettyCashVoucherMapper.toResponseDto(updated);
  }

  /** Release Cash (decision 2026-11-28): the custodian hands out the cash of an approved voucher. Only released vouchers reduce the fund. */
  async release(user: AuthUser, id: string, dto: ReleaseFundVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to release Petty Cash Voucher cash.');
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({ where: { id: recordId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    if (existing.status !== PettyCashVoucherStatus.APPROVED) throw new BadRequestException('Only an approved Petty Cash Voucher can release cash.');
    if (existing.releasedAt) throw new BadRequestException('The cash of this voucher is already released.');
    const fundId = existing.fundId;
    if (!fundId) throw new BadRequestException('Select the Petty Cash Fund this voucher is paid from.');
    const releasedAt = dto.releasedAt ? parseManilaDateTime(dto.releasedAt, 'releasedAt') : new Date();
    if (releasedAt.getTime() > Date.now()) throw new BadRequestException('The release time cannot be in the future.');

    const updated = await this.prisma.$transaction(async (tx) => {
      // Serialized with cancel and undo release of the same voucher: re-read its state under the lock.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.pettyCashVoucher.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.pettyCashVoucher.findUniqueOrThrow({ where: { id: recordId }, select: { status: true, releasedAt: true } });
      if (latest.status !== PettyCashVoucherStatus.APPROVED) throw new BadRequestException('Only an approved Petty Cash Voucher can release cash.');
      if (latest.releasedAt) throw new BadRequestException('The cash of this voucher is already released.');
      await this.fundLifecycle.assertCashAvailable(tx, companyId, fundId, Number(existing.amount), releasedAt);
      const result = await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: { releasedAt, releasedByUserId: user.id, updatedByUserId: user.id },
        include: PettyCashVoucherInclude,
      });
      // Fluctuating fund: the expense posts with the cash movement, in the same transaction (decision 2026-12-01).
      await this.postFluctuatingReleaseJournal(tx, companyId, recordId, releasedAt);
      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'RELEASE',
        `Petty Cash Voucher ${result.transactionNo} cash was released.`,
        { releasedAt: releasedAt.toISOString() },
        tx,
      );
      await this.fundLifecycle.syncFund(tx, user, companyId, fundId, `PCV ${result.transactionNo}`);
      return result;
    });
    return PettyCashVoucherMapper.toResponseDto(updated);
  }

  /** Posts the release journal of a voucher paid from a fluctuating fund; an imprest fund stays memo only. */
  private async postFluctuatingReleaseJournal(tx: Prisma.TransactionClient, companyId: number, voucherId: bigint, releasedAt: Date) {
    const voucher = await tx.pettyCashVoucher.findUniqueOrThrow({
      where: { id: voucherId },
      select: {
        transactionNo: true,
        branchUnitId: true,
        currencyCode: true,
        exchangeRate: true,
        remarks: true,
        custodianCodeSnapshot: true,
        custodianNameSnapshot: true,
        responsibilityCenterId: true,
        responsibilityCenterSnapshot: true,
        fund: { select: { accountingMethod: true, fundAccount: { select: { id: true, accountCode: true, accountTitle: true } } } },
        details: {
          orderBy: { lineNumber: 'asc' },
          select: {
            lineNumber: true,
            grossAmount: true,
            netOfVatAmount: true,
            vatAmount: true,
            atcAmount: true,
            netPayableAmount: true,
            disbursementAccountId: true,
            vatTypeId: true,
            atcId: true,
            particulars: true,
            partyCodeSnapshot: true,
            partyNameSnapshot: true,
            responsibilityCenterId: true,
            responsibilityCenterSnapshot: true,
          },
        },
      },
    });
    if (voucher.fund?.accountingMethod !== FundAccountingMethod.FLUCTUATING) return;
    await postFundVoucherReleaseJournal(tx, {
      companyId,
      branchUnitId: voucher.branchUnitId,
      label: 'PCV',
      referenceType: FundVoucherJournalReferenceTypes.PCV,
      voucherId,
      transactionNo: voucher.transactionNo,
      currencyCode: voucher.currencyCode,
      exchangeRate: voucher.exchangeRate,
      releasedAt,
      remarks: voucher.remarks,
      custodianCode: voucher.custodianCodeSnapshot,
      custodianName: voucher.custodianNameSnapshot,
      responsibilityCenterId: voucher.responsibilityCenterId,
      responsibilityCenterSnapshot: voucher.responsibilityCenterSnapshot,
      fundAccount: voucher.fund.fundAccount,
      details: voucher.details,
    });
  }

  /** Undoes a Release Cash entered by mistake; blocked once the voucher is in a replenishment. */
  async undoRelease(user: AuthUser, id: string, dto: UndoFundVoucherReleaseDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PettyCashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to release Petty Cash Voucher cash.');
    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({ where: { id: recordId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    const previousReleasedAt = existing.releasedAt;
    if (!previousReleasedAt) throw new BadRequestException('The cash of this voucher is not released.');
    // An opening voucher was paid before the fund was set up; it changes only through the fund opening (decision 2026-12-01).
    if (existing.openingSource) throw new BadRequestException('This voucher belongs to a fund opening: cancel the opening instead.');

    const updated = await this.prisma.$transaction(async (tx) => {
      // The replenishment that copies this voucher takes the same lock, so "not in a replenishment" holds until commit.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.pettyCashVoucher.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.pettyCashVoucher.findUniqueOrThrow({ where: { id: recordId }, select: { releasedAt: true } });
      if (!latest.releasedAt) throw new BadRequestException('The cash of this voucher is not released.');
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, PettyCashVoucherStatus.DRAFT, tx);
      const result = await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: { releasedAt: null, releasedByUserId: null, updatedByUserId: user.id },
        include: PettyCashVoucherInclude,
      });
      await cancelFundVoucherReleaseJournal(tx, companyId, FundVoucherJournalReferenceTypes.PCV, recordId);
      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'RELEASE_UNDONE',
        `Petty Cash Voucher ${result.transactionNo} cash release was undone.`,
        { reason: dto.reason, previousReleasedAt: previousReleasedAt.toISOString() },
        tx,
      );
      if (result.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, result.fundId, `PCV ${result.transactionNo}`);
      return result;
    });
    return PettyCashVoucherMapper.toResponseDto(updated);
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashVoucherModuleCode,
      PermissionAction.CANCEL,
      'You do not have permission to cancel/delete PettyCashVoucher records.',
    );

    const recordId = parsePositiveBigIntId(id, 'PettyCashVoucher ID');
    const existing = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`PettyCashVoucher #${id} not found.`);
    }

    assertDraftCanBeDeleted(existing);
    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, PettyCashVoucherStatus.CANCELLED);

    if (existing.status === PettyCashVoucherStatus.APPROVED) {
      throw new BadRequestException('Cannot delete a saved record.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.pettyCashVoucher.update({
        where: { id: recordId },
        data: { deletedAt: new Date(), updatedByUserId: user.id },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Petty Cash Voucher ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { success: true, message: `PettyCashVoucher #${id} deleted successfully.` };
  }

  /**
   * Lines copied from a Request for Payment or an APV consume that source's balance, the same way
   * Cash and Disbursement Vouchers do. This voucher's own earlier lines are not counted against it.
   */
  private async assertCopiedSourceBalances(tx: Prisma.TransactionClient, companyId: number, voucherId: bigint, details: PettyCashVoucherDetailDto[]) {
    const lineAmount = (line: PettyCashVoucherDetailDto) => Number(line.netPayableAmount ?? (line.grossAmount ?? 0) - (line.atcAmount ?? 0));
    const requestLines = details.flatMap((line, index) => {
      const id = cleanOptional(line.requestForPaymentDetailId);
      return id
        ? [
            {
              requestForPaymentDetailId: parsePositiveBigIntId(id, 'Request for Payment line ID'),
              amount: lineAmount(line),
              lineNumber: line.lineNumber ?? index + 1,
            },
          ]
        : [];
    });
    if (requestLines.length) {
      await this.requestForPaymentCopySourceService.validateLines(tx, { companyId, voucherType: 'PCV', currentTargetId: voucherId, lines: requestLines });
    }

    const requestedByApv = new Map<string, number>();
    for (const line of details) {
      const apvId = cleanOptional(line.accountsPayableVoucherId);
      if (!apvId) continue;
      const key = parsePositiveBigIntId(apvId, 'Accounts Payable Voucher ID').toString();
      requestedByApv.set(key, Math.round(((requestedByApv.get(key) ?? 0) + lineAmount(line)) * 100) / 100);
    }
    if (requestedByApv.size === 0) return;
    const apvIds = [...requestedByApv.keys()].map((id) => BigInt(id)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const apvId of apvIds) await lockAccountsPayableVoucherAllocation(tx, apvId);
    const [consumed, apvs] = await Promise.all([
      getAccountsPayableVoucherConsumedAmounts(tx, companyId, apvIds, { target: 'petty-cash-voucher', id: voucherId }),
      tx.accountsPayableVoucher.findMany({
        where: { apvId: { in: apvIds }, companyId },
        select: { apvId: true, transactionNo: true, amount: true, details: { select: { totalAmountDue: true } } },
      }),
    ]);
    for (const apv of apvs) {
      const linePayable = apv.details.reduce((sum, detail) => sum + Number(detail.totalAmountDue), 0);
      const payable = linePayable > 0 ? linePayable : Number(apv.amount);
      const available = Math.round((payable - (consumed.payable.get(apv.apvId.toString()) ?? 0)) * 100) / 100;
      if ((requestedByApv.get(apv.apvId.toString()) ?? 0) > available) {
        throw new BadRequestException(`APV ${apv.transactionNo} only has ${Math.max(0, available).toFixed(2)} payable amount remaining.`);
      }
    }
  }

  /** Copy From links by id: each source document and line must exist in this company and belong together. */
  private async resolveCopySourceIds(tx: Prisma.TransactionClient, companyId: number, line: PettyCashVoucherDetailDto, lineNumber: number) {
    const parseId = (value: string | undefined, label: string) => (cleanOptional(value) ? parsePositiveBigIntId(value!, label) : null);
    const requestForPaymentId = parseId(line.requestForPaymentId, 'Request for Payment ID');
    const requestForPaymentDetailId = parseId(line.requestForPaymentDetailId, 'Request for Payment line ID');
    const accountsPayableVoucherId = parseId(line.accountsPayableVoucherId, 'Accounts Payable Voucher ID');
    const accountsPayableVoucherDetailId = parseId(line.accountsPayableVoucherDetailId, 'Accounts Payable Voucher line ID');

    if (requestForPaymentId) {
      const request = await tx.requestForPayment.findFirst({ where: { id: requestForPaymentId, companyId, deletedAt: null }, select: { id: true } });
      if (!request) throw new BadRequestException(`Line ${lineNumber}: the copied Request for Payment was not found.`);
    }
    if (requestForPaymentDetailId) {
      const detail = await tx.requestForPaymentDetail.findFirst({ where: { id: requestForPaymentDetailId, companyId }, select: { requestForPaymentId: true } });
      if (!detail || (requestForPaymentId && detail.requestForPaymentId !== requestForPaymentId)) {
        throw new BadRequestException(`Line ${lineNumber}: the copied Request for Payment line was not found.`);
      }
    }
    if (accountsPayableVoucherId) {
      const voucher = await tx.accountsPayableVoucher.findFirst({
        where: { apvId: accountsPayableVoucherId, companyId, deletedAt: null },
        select: { apvId: true },
      });
      if (!voucher) throw new BadRequestException(`Line ${lineNumber}: the copied Accounts Payable Voucher was not found.`);
    }
    if (accountsPayableVoucherDetailId) {
      const detail = await tx.accountsPayableVoucherDetails.findFirst({ where: { id: accountsPayableVoucherDetailId, companyId }, select: { apvId: true } });
      if (!detail || (accountsPayableVoucherId && detail.apvId !== accountsPayableVoucherId)) {
        throw new BadRequestException(`Line ${lineNumber}: the copied Accounts Payable Voucher line was not found.`);
      }
    }
    return { requestForPaymentId, requestForPaymentDetailId, accountsPayableVoucherId, accountsPayableVoucherDetailId };
  }

  private async createDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    voucherId: bigint,
    details: PettyCashVoucherDetailDto[],
  ) {
    await this.assertCopiedSourceBalances(tx, companyId, voucherId, details);
    for (let i = 0; i < details.length; i++) {
      const line = details[i];
      const lineNumber = line.lineNumber ?? i + 1;
      const grossAmount = line.grossAmount ?? 0;
      const vatAmount = line.vatAmount ?? 0;
      const atcAmount = line.atcAmount ?? 0;
      const netOfVatAmount = line.netOfVatAmount ?? grossAmount - vatAmount;
      const netPayableAmount = line.netPayableAmount ?? grossAmount - atcAmount;

      const detailPartyId = line.partyId ? parsePositiveBigIntId(line.partyId, 'Detail Party ID') : null;
      const detailParty = detailPartyId
        ? await tx.party.findFirst({ where: { id: detailPartyId, companyId, deletedAt: null } })
        : line.supplierCode
          ? await tx.party.findFirst({ where: { partyCodeNo: line.supplierCode, companyId, deletedAt: null } })
          : null;
      if (detailPartyId && !detailParty) throw new BadRequestException('Detail Party ID does not belong to this company.');

      const selectedDisbursementTypeId = line.disbursementTypeId ? parsePositiveBigIntId(line.disbursementTypeId, 'Disbursement Type ID') : null;
      const disbursementType = selectedDisbursementTypeId
        ? await tx.defaultAccount.findFirst({
            where: { id: selectedDisbursementTypeId, companyId, type: 'EXPENSE', deletedAt: null },
            include: { expenseCoa: true },
          })
        : line.disbursementType
          ? await tx.defaultAccount.findFirst({
              where: { name: line.disbursementType, companyId, type: 'EXPENSE', deletedAt: null },
              include: { expenseCoa: true },
            })
          : null;
      if ((selectedDisbursementTypeId || line.disbursementType) && !disbursementType) {
        throw new BadRequestException('Disbursement Type does not belong to this company.');
      }

      let detailRcId: bigint | null = null;
      if (line.responsibilityCenterId) {
        detailRcId = parsePositiveBigIntId(line.responsibilityCenterId, 'Detail RC ID');
      }
      const copySource = await this.resolveCopySourceIds(tx, companyId, line, lineNumber);

      await tx.pettyCashVoucherDetail.create({
        data: {
          pcvId: voucherId,
          companyId,
          branchUnitId,
          lineNumber,
          ...copySource,
          date: line.date || line.itemDate ? new Date(line.date ?? line.itemDate!) : null,
          partyId: detailParty?.id ?? null,
          partyCodeSnapshot: detailParty?.partyCodeNo ?? line.partyCodeSnapshot ?? line.supplierCode ?? null,
          partyNameSnapshot: detailParty?.partyName ?? line.partyNameSnapshot ?? line.supplierName ?? null,
          particulars: cleanOptional(line.particulars) ?? undefined,
          disbursementTypeId: disbursementType?.id ?? null,
          disbursementTypeSnapshot: disbursementType?.name ?? null,
          disbursementAccountId: disbursementType?.expenseCoaId ?? null,
          accountCodeSnapshot: disbursementType?.expenseCoa?.accountCode ?? null,
          accountTitleSnapshot: disbursementType?.expenseCoa?.accountTitle ?? null,
          grossAmount,
          netOfVatAmount,
          netPayableAmount,
          vatTypeId: await resolveTaxId(tx, line.vatTypeId, line.vatType, { taxTypes: ['INPUT VAT'], label: 'VAT' }),
          vatPercent: line.vatPercent ?? 0,
          vatAmount,
          atcId: await resolveTaxId(tx, line.atcId, line.atcCode, {
            taxTypes: ['EWT'],
            label: `Line ${lineNumber} EWT (ATC ID: ${line.atcId ?? 'none'}, code: ${line.atcCode?.trim() || 'none'})`,
          }),
          atcTreatment: line.atcTreatment ?? 'None',
          atcRate: line.atcRate ?? 0,
          atcAmount,
          responsibilityCenterId: detailRcId,
          responsibilityCenterCodeSnapshot: cleanOptional(line.responsibilityCenterCodeSnapshot ?? line.responsibilityCenterCode) ?? undefined,
          responsibilityCenterSnapshot: cleanOptional(line.responsibilityCenterSnapshot ?? line.responsibilityCenter) ?? undefined,
        },
      });
    }
  }

  private async getReplenishmentConsumedAmounts(sources: Array<{ id: string; transactionNo: string }>, companyId: number) {
    const consumed = {
      disburse: new Map<string, number>(),
      gross: new Map<string, number>(),
    };
    if (sources.length === 0) {
      return consumed;
    }

    const details = await this.prisma.pettyCashReplenishmentDetail.findMany({
      where: {
        companyId,
        pettyCashVoucherId: { in: sources.map((source) => BigInt(source.id)) },
        replenishment: {
          deletedAt: null,
          status: {
            in: [PettyCashReplenishmentStatus.DRAFT, PettyCashReplenishmentStatus.FOR_APPROVAL, PettyCashReplenishmentStatus.APPROVED],
          },
        },
      },
      select: { grossAmount: true, netPayableAmount: true, pettyCashVoucherId: true },
    });

    for (const detail of details) {
      const sourceId = detail.pettyCashVoucherId?.toString();
      if (!sourceId) {
        continue;
      }

      consumed.gross.set(sourceId, roundMoney((consumed.gross.get(sourceId) ?? 0) + Number(detail.grossAmount || 0)));
      consumed.disburse.set(sourceId, roundMoney((consumed.disburse.get(sourceId) ?? 0) + Number(detail.netPayableAmount || detail.grossAmount || 0)));
    }

    return consumed;
  }

  /** Approve and Disapprove of a submitted voucher belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { status: PettyCashVoucherStatus; transactionNo: string },
    targetStatus: PettyCashVoucherStatus,
  ) {
    if (current.status !== PettyCashVoucherStatus.FOR_APPROVAL) return;
    if (targetStatus !== PettyCashVoucherStatus.APPROVED && targetStatus !== PettyCashVoucherStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: PettyCashVoucherModuleCode, referenceNo: current.transactionNo },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this Petty Cash Voucher through Approval Management.');
  }

  private async assertStatusChangeAllowedWhenUsed(
    companyId: number,
    recordId: bigint,
    transactionNo: string,
    targetStatus: PettyCashVoucherStatus,
    client: Pick<Prisma.TransactionClient, 'pettyCashReplenishmentDetail'> = this.prisma,
  ) {
    if (!ProtectedPettyCashVoucherStatuses.includes(targetStatus)) {
      return;
    }

    const usage = await client.pettyCashReplenishmentDetail.findFirst({
      where: {
        companyId,
        pettyCashVoucherId: recordId,
        replenishment: {
          deletedAt: null,
          status: { not: PettyCashReplenishmentStatus.CANCELLED },
        },
      },
      select: {
        id: true,
        replenishment: {
          select: { transactionNo: true },
        },
      },
    });

    if (usage) {
      const usedBy = usage.replenishment?.transactionNo;
      if (targetStatus === PettyCashVoucherStatus.CANCELLED) {
        throw new BadRequestException(
          usedBy ? `Cannot cancel: this transaction is used by ${usedBy}.` : `Cannot cancel: this transaction is used by a replenishment.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change PettyCashVoucher ${transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change PettyCashVoucher ${transactionNo} because it is already used in a Petty Cash Replenishment.`,
      );
    }
  }

  private isSubmittedStatus(status: PettyCashVoucherStatus) {
    return status === PettyCashVoucherStatus.FOR_APPROVAL || status === PettyCashVoucherStatus.APPROVED;
  }

  private assertStatusTransitionAllowed(currentStatus: PettyCashVoucherStatus, targetStatus: PettyCashVoucherStatus) {
    if (currentStatus === targetStatus) return;
  }

  /** Submitting (For Approval or Approved) follows the approval rule matching the amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: PettyCashVoucherStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== PettyCashVoucherStatus.FOR_APPROVAL && requestedStatus !== PettyCashVoucherStatus.APPROVED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, PettyCashVoucherModuleCode, amount);
    return path.length ? PettyCashVoucherStatus.FOR_APPROVAL : PettyCashVoucherStatus.APPROVED;
  }

  private getPostedAuditData(status: PettyCashVoucherStatus, userId: number) {
    if (status !== PettyCashVoucherStatus.APPROVED) {
      return {};
    }

    const now = new Date();

    return {
      approvedAt: now,
      approvedByUserId: userId,
    };
  }

  private assertPettyCashVoucherReady(record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      partyNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) {
    if (!record.fundId) throw new BadRequestException('Select the Petty Cash Fund this voucher is paid from.');
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a party before submitting this Petty Cash Voucher.');
    }
    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter a gross amount greater than zero before submitting this Petty Cash Voucher.');
    }

    const details = record.details ?? [];
    const validDetails = details.filter((detail) => detail.partyNameSnapshot?.trim() && Number(detail.grossAmount) > 0);
    if (validDetails.length === 0) {
      throw new BadRequestException('Add at least one detail row with a supplier and non-zero gross amount before submitting this Petty Cash Voucher.');
    }
  }

  private buildListWhere(companyId: number, branchUnitId: number | null, query: GetPettyCashVoucherListQueryDto): Prisma.PettyCashVoucherWhereInput {
    const where: Prisma.PettyCashVoucherWhereInput = {
      companyId,
      deletedAt: null,
    };

    if (branchUnitId !== null) {
      where.branchUnitId = branchUnitId;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.partyCode) {
      where.partyCodeSnapshot = { contains: query.partyCode, mode: 'insensitive' };
    }

    if (query.startDate || query.endDate) {
      where.documentDate = {};
      if (query.startDate) {
        where.documentDate.gte = new Date(query.startDate);
      }
      if (query.endDate) {
        where.documentDate.lte = new Date(query.endDate);
      }
    }

    if (query.amountFrom !== undefined || query.amountTo !== undefined) {
      where.amount = {};
      if (query.amountFrom !== undefined) {
        where.amount.gte = query.amountFrom;
      }
      if (query.amountTo !== undefined) {
        where.amount.lte = query.amountTo;
      }
    }

    if (query.search && query.search.trim()) {
      const search = query.search.trim();
      where.OR = [
        { transactionNo: { contains: search, mode: 'insensitive' } },
        { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
        { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
        { remarks: { contains: search, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  private buildOrderBy(query: GetPettyCashVoucherListQueryDto): Prisma.PettyCashVoucherOrderByWithRelationInput[] {
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';
    const sortBy = query.sortBy ?? 'createdAt';

    switch (sortBy) {
      case 'transactionNo':
      case 'voucherNo':
        return [{ transactionNo: sortOrder }, { id: 'desc' }];
      case 'documentDate':
        return [{ documentDate: sortOrder }, { id: 'desc' }];
      case 'partyName':
      case 'partyNameSnapshot':
        return [{ partyNameSnapshot: sortOrder }, { id: 'desc' }];
      case 'amount':
        return [{ amount: sortOrder }, { id: 'desc' }];
      case 'status':
        return [{ status: sortOrder }, { id: 'desc' }];
      default:
        return [{ createdAt: 'desc' }, { id: 'desc' }];
    }
  }

  private async resolveReferences(companyId: number, dto: CreatePettyCashVoucherDto) {
    let party: PartyWithAddresses | null = null;
    let project: ProjectMaintenance | null = null;
    let responsibilityCenter: ResponsibilityCenter | null = null;

    if (dto.partyId) {
      const partyId = parsePositiveBigIntId(dto.partyId, 'Party ID');
      party = await this.prisma.party.findFirst({
        where: { id: partyId, companyId, deletedAt: null },
        include: { addresses: true },
      });
    } else if (dto.partyCode) {
      party = await this.prisma.party.findFirst({
        where: { partyCodeNo: dto.partyCode, companyId, deletedAt: null },
        include: { addresses: true },
      });
    }

    if (dto.projectId) {
      project = await this.prisma.projectMaintenance.findFirst({
        where: { id: parsePositiveBigIntId(dto.projectId, 'Project ID'), companyId, deletedAt: null },
      });
      if (!project) throw new BadRequestException('Project ID does not belong to this company or is inactive.');
    } else if (dto.projectCode) {
      project = await this.prisma.projectMaintenance.findFirst({
        where: { projectCode: dto.projectCode, companyId, deletedAt: null },
      });
      if (!project) throw new BadRequestException('Project code was not found for this company.');
    }

    if (dto.responsibilityCenterId) {
      const rcId = parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID');
      responsibilityCenter = await this.prisma.responsibilityCenter.findFirst({
        where: { id: rcId, companyId, deletedAt: null },
      });
    } else if (dto.responsibilityCenterCode) {
      responsibilityCenter = await this.prisma.responsibilityCenter.findFirst({
        where: { code: dto.responsibilityCenterCode, companyId, deletedAt: null },
      });
    }

    return { party, project, responsibilityCenter };
  }

  private async isTransactionNoIssued(tx: Prisma.TransactionClient, companyId: number, transactionNo: string, excludedId?: bigint) {
    const count = await tx.pettyCashVoucher.count({ where: { companyId, transactionNo, ...(excludedId ? { id: { not: excludedId } } : {}) } });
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
    if (!unit) {
      throw new BadRequestException('Select an active branch.');
    }

    return unit.id;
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
      return writeModuleAuditEvent(this.core, { module: 'Petty Cash Voucher', entityType: 'PettyCashVoucher' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Petty Cash Voucher', entityType: 'PettyCashVoucher' },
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

type StatusRecord = { status: PettyCashVoucherStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<PettyCashVoucherStatus, readonly PettyCashVoucherStatus[]> = {
  [PettyCashVoucherStatus.DRAFT]: [PettyCashVoucherStatus.FOR_APPROVAL, PettyCashVoucherStatus.APPROVED],
  [PettyCashVoucherStatus.FOR_APPROVAL]: [
    PettyCashVoucherStatus.DRAFT,
    PettyCashVoucherStatus.APPROVED,
    PettyCashVoucherStatus.DISAPPROVED,
    PettyCashVoucherStatus.CANCELLED,
  ],
  // An approved voucher can only be cancelled; uncancel returns to Draft for re-approval. CLOSED is set by the system.
  [PettyCashVoucherStatus.APPROVED]: [PettyCashVoucherStatus.CANCELLED],
  [PettyCashVoucherStatus.DISAPPROVED]: [PettyCashVoucherStatus.DRAFT, PettyCashVoucherStatus.FOR_APPROVAL, PettyCashVoucherStatus.CANCELLED],
  [PettyCashVoucherStatus.CANCELLED]: [PettyCashVoucherStatus.DRAFT],
  [PettyCashVoucherStatus.CLOSED]: [],
};

export function assertTransactionStatusChange(record: StatusRecord, target: PettyCashVoucherStatus): void {
  if (record.status === target) return;
  if (record.postedAt && !(record.status === PettyCashVoucherStatus.APPROVED && target === PettyCashVoucherStatus.CANCELLED)) {
    throw new BadRequestException(
      target === PettyCashVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === PettyCashVoucherStatus.CANCELLED && record.status === PettyCashVoucherStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === PettyCashVoucherStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

export function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== PettyCashVoucherStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
