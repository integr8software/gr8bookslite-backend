import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import {
  FundAccountingMethod,
  FundClassification,
  Party,
  PartyAddress,
  RevolvingFundReplenishmentStatus,
  RevolvingFundStatus,
  Prisma,
  ProjectMaintenance,
  ResponsibilityCenter,
} from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyUnitType } from '#gr8neo/prisma/core';

import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { parseManilaDateTime } from '../../../common/utils/date.util';
import { FundLifecycleSyncService } from '../../maintenance/fund-maintenance/services/fund-lifecycle-sync.service';
import { ReleaseFundVoucherDto, UndoFundVoucherReleaseDto } from '../petty-cash-voucher/fund-voucher-release.dto';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { AuditLogDetails, getApprovalHistory, getAuditTrail, ServiceAuditInput, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { resolveTaxId } from '../../../common/utils/tax.util';

import {
  generateTemporaryTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateRevolvingFundDto } from './dto/create-revolving-fund.dto';
import { GetRevolvingFundCopyFromCandidatesQueryDto } from './copy-from/dto/get-revolving-fund-copy-from-candidates-query.dto';
import { GetRevolvingFundListQueryDto } from './dto/get-revolving-fund-list-query.dto';
import { RevolvingFundDetailDto } from './dto/revolving-fund-detail.dto';
import { UpdateRevolvingFundDto } from './dto/update-revolving-fund.dto';
import { UpdateRevolvingFundStatusDto } from './dto/update-revolving-fund-status.dto';
import { RevolvingFundMapper } from './mappers/revolving-fund.mapper';
import { RevolvingFundInclude } from './prisma/revolving-fund.include';
import {
  findPostedFundVoucherIds,
  FundVoucherJournalReferenceTypes,
  isRecognizedSource,
} from '../../maintenance/fund-maintenance/utils/fund-opening-settlement.util';
import { cancelFundVoucherReleaseJournal, postFundVoucherReleaseJournal } from '../../maintenance/fund-maintenance/utils/fund-voucher-journal.util';

export const RevolvingFundModuleCode = 'RF';
export const RevolvingFundCopySourceLabel = 'Revolving Fund';

const ProtectedRevolvingFundStatuses: RevolvingFundStatus[] = [
  RevolvingFundStatus.DRAFT,
  RevolvingFundStatus.FOR_APPROVAL,
  RevolvingFundStatus.APPROVED,
  RevolvingFundStatus.CANCELLED,
];

type PartyWithAddresses = Party & { addresses: PartyAddress[] };

function getRevolvingFundDetailConsumptionKey(sourceId: string, supplierCode?: string | null, supplierName?: string | null) {
  return [sourceId, cleanOptional(supplierCode)?.toLowerCase() ?? '', cleanOptional(supplierName)?.toLowerCase() ?? ''].join(':');
}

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
export class RevolvingFundService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly fundLifecycle: FundLifecycleSyncService,
    private readonly realtime: RealtimeService,
  ) {}

  async findAll(user: AuthUser, query: GetRevolvingFundListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.VIEW, 'You do not have permission to view RevolvingFund records.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);

    const page = query.page ?? DefaultPage;

    const limit = query.limit ?? DefaultLimit;

    const skip = (page - 1) * limit;

    const where = this.buildListWhere(companyId, branchUnitId, query);

    const orderBy = this.buildOrderBy(query);

    const [records, total] = await Promise.all([
      this.prisma.revolvingFund.findMany({
        where,

        include: RevolvingFundInclude,

        orderBy,

        skip,

        take: limit,
      }),

      this.prisma.revolvingFund.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      items: records.map((record) => RevolvingFundMapper.toResponseDto(record)),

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

    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.VIEW, 'You do not have permission to view RevolvingFund records.');

    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');

    const record = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },

      include: RevolvingFundInclude,
    });

    if (!record) {
      throw new NotFoundException(`RevolvingFund #${id} not found.`);
    }

    const releaseJournal = await this.prisma.journalEntryHeader.findFirst({
      where: { companyId, referenceType: FundVoucherJournalReferenceTypes.RF, referenceId: record.id },
      select: { jeno: true, status: true },
    });
    return {
      ...RevolvingFundMapper.toResponseDto(record),
      releaseJournal: releaseJournal ? { jeno: releaseJournal.jeno.toString(), status: releaseJournal.status } : null,
    };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund ID');
    const record = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund record not found.');
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: RevolvingFundModuleCode,
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund ID');
    const record = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund record not found.');
    return getAuditTrail(this.core, {
      companyId,
      entityType: ['RevolvingFund', 'Transaction:RF'],
      entityId: recordId,
      ...(includeAll ? {} : { take: 6 }),
    });
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id, 'Revolving Fund ID');
    const record = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });
    if (!record) throw new NotFoundException('Revolving Fund record not found.');
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transactionNo,
      'VIEW',
      `Revolving Fund ${record.transactionNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );
    return { message: 'Revolving Fund view recorded.' };
  }

  async findCopyFromCandidates(user: AuthUser, query: GetRevolvingFundCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.VIEW, 'You do not have permission to view RevolvingFund records.');

    const page = query.page ?? DefaultPage;

    const limit = query.limit ?? DefaultLimit;

    const skip = (page - 1) * limit;

    const search = cleanOptional(query.search);

    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;

    const partyCode = cleanOptional(query.partyCode);

    const branchUnitId = query.branchUnitId;

    const partyFilter: Prisma.RevolvingFundWhereInput | null = partyId
      ? { partyId }
      : partyCode
        ? {
            OR: [{ partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } }, { party: { partyCodeNo: { equals: partyCode, mode: 'insensitive' } } }],
          }
        : null;

    const searchFilter: Prisma.RevolvingFundWhereInput | null = search
      ? {
          OR: [
            { transactionNo: { contains: search, mode: 'insensitive' } },

            { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },

            { partyNameSnapshot: { contains: search, mode: 'insensitive' } },

            { remarks: { contains: search, mode: 'insensitive' } },
          ],
        }
      : null;

    const where: Prisma.RevolvingFundWhereInput = {
      companyId,

      deletedAt: null,

      status: RevolvingFundStatus.APPROVED,

      // Only cash already handed out can be replenished, from the replenishment's own fund (decision 2026-11-28).
      releasedAt: { not: null },

      ...(query.fundId ? { fundId: parsePositiveBigIntId(query.fundId, 'fundId') } : {}),

      ...(branchUnitId ? { branchUnitId } : {}),

      ...(partyFilter || searchFilter ? { AND: [partyFilter, searchFilter].filter(Boolean) as Prisma.RevolvingFundWhereInput[] } : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.revolvingFund.findMany({
        where,

        include: {
          party: true,
          project: true,
          fund: { select: { fundAccountId: true } },
          details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
        },

        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],

        skip,

        take: limit,
      }),

      this.prisma.revolvingFund.count({ where }),
    ]);

    const consumedDetailAmounts = await this.getReplenishmentConsumedDetailAmounts(
      records.map((record) => ({ id: record.id.toString(), transactionNo: record.transactionNo })),

      companyId,
    );
    const postedVoucherIds = await findPostedFundVoucherIds(
      this.prisma,
      FundVoucherJournalReferenceTypes.RF,
      records.map((record) => record.id),
    );

    const candidates = records

      .map((record) => {
        const sourceId = record.id.toString();
        // An already-booked voucher is replenished as cash only: fund account, no expense type, no tax (decision 2026-12-01).
        const expenseRecognized = isRecognizedSource({ ...record, expenseRecognized: postedVoucherIds.has(sourceId) });

        const allDetails = record.details.map((detail) => {
          const detailDisburseAmount = Number(detail.netPayableAmount || detail.grossAmount || 0);

          const detailGrossAmount = expenseRecognized ? detailDisburseAmount : Number(detail.grossAmount || 0);

          const consumptionKey = getRevolvingFundDetailConsumptionKey(sourceId, detail.partyCodeSnapshot, detail.partyNameSnapshot);

          const remainingConsumedDetail = consumedDetailAmounts.get(consumptionKey) ?? {
            gross: 0,

            disburse: 0,
          };

          const consumedDetail = {
            gross: roundMoney(Math.min(detailGrossAmount, remainingConsumedDetail.gross)),

            disburse: roundMoney(Math.min(detailDisburseAmount, remainingConsumedDetail.disburse)),
          };

          consumedDetailAmounts.set(consumptionKey, {
            gross: roundMoney(remainingConsumedDetail.gross - consumedDetail.gross),

            disburse: roundMoney(remainingConsumedDetail.disburse - consumedDetail.disburse),
          });

          const availableGrossAmount = roundMoney(detailGrossAmount - consumedDetail.gross);

          const availableAmount = roundMoney(detailDisburseAmount - consumedDetail.disburse);

          return {
            date: detail.date ? detail.date.toISOString().slice(0, 10) : null,

            disburseAmount: detailDisburseAmount,

            consumedAmount: consumedDetail.disburse,

            availableAmount,

            ewtAmount: Number(detail.atcAmount),

            ewtCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? null,

            atcTreatment: detail.atcTreatment,

            ewtPercent: Number(detail.atcRate),

            grossAmount: detailGrossAmount,

            consumedGrossAmount: consumedDetail.gross,

            availableGrossAmount,

            id: detail.id.toString(),

            lineNumber: detail.lineNumber,

            netAmount: Number(detail.netOfVatAmount),

            particulars: detail.particulars,

            responsibilityCenter: detail.responsibilityCenterSnapshot,

            responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,

            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,

            supplierCode: detail.partyCodeSnapshot,

            supplierPartyId: detail.partyId?.toString() ?? null,

            supplierName: detail.partyNameSnapshot,

            vatAmount: Number(detail.vatAmount),

            vatPercent: Number(detail.vatPercent),

            vatTypeId: detail.vatTypeId,

            ewtId: detail.atcId,

            vatType: detail.vatTypeTax?.taxCode ?? null,

            disbursementType: detail.disbursementTypeSnapshot ?? null,

            disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,

            disbursementAccountId: detail.disbursementAccountId?.toString() ?? null,

            ...(expenseRecognized
              ? {
                  ewtAmount: 0,
                  ewtCode: null,
                  atcTreatment: 'None',
                  ewtPercent: 0,
                  netAmount: detailDisburseAmount,
                  vatAmount: 0,
                  vatPercent: 0,
                  vatTypeId: null,
                  ewtId: null,
                  vatType: null,
                  disbursementType: null,
                  disbursementTypeId: null,
                  disbursementAccountId: record.fund?.fundAccountId?.toString() ?? null,
                }
              : {}),
          };
        });

        const details = allDetails.filter((detail) => detail.availableGrossAmount > 0 && detail.availableAmount > 0);

        const amount = roundMoney(allDetails.reduce((sum, detail) => sum + detail.grossAmount, 0));

        const disburseAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount || detail.grossAmount || 0), 0));

        const consumedGrossAmount = roundMoney(allDetails.reduce((sum, detail) => sum + detail.consumedGrossAmount, 0));

        const consumedAmount = roundMoney(allDetails.reduce((sum, detail) => sum + detail.consumedAmount, 0));

        const availableGrossAmount = roundMoney(details.reduce((sum, detail) => sum + detail.availableGrossAmount, 0));

        const availableAmount = roundMoney(details.reduce((sum, detail) => sum + detail.availableAmount, 0));

        return {
          amount,

          expenseRecognized,

          availableAmount,

          availableGrossAmount,

          consumedAmount,

          consumedGrossAmount,

          currency: record.currencyCode,

          details,

          disburseAmount,

          documentDate: record.documentDate.toISOString().slice(0, 10),

          exchangeRate: Number(record.exchangeRate),

          // Lets the replenishment take its fund from the copied voucher (as PCV candidates do).
          fundId: record.fundId?.toString() ?? null,

          id: sourceId,

          partyCode: record.party?.partyCodeNo ?? record.partyCodeSnapshot,

          partyId: record.partyId?.toString() ?? null,

          partyName: record.party?.partyName ?? record.partyNameSnapshot,

          projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,

          projectId: record.projectId?.toString() ?? null,

          projectName: record.project?.projectName ?? record.projectNameSnapshot,

          remarks: record.remarks,

          responsibilityCenter: record.responsibilityCenterSnapshot,

          responsibilityCenterCode: record.responsibilityCenterCodeSnapshot,

          responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,

          source: RevolvingFundCopySourceLabel,

          sourceNo: record.transactionNo,

          transactionNo: record.transactionNo,
        };
      })

      .filter((record) => record.availableGrossAmount > 0 && record.availableAmount > 0 && record.details.length > 0);

    return {
      records: candidates,

      pagination: {
        page,

        limit,

        total,

        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(user: AuthUser, dto: CreateRevolvingFundDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.CREATE, 'You do not have permission to create RevolvingFund records.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);

    const resolvedReferences = await this.resolveReferences(companyId, dto);

    const result = await this.prisma.$transaction(async (tx) => {
      const inputNo = cleanOptional(dto.transactionNo);
      let calculatedAmount = dto.amount ?? 0;

      if (dto.details && dto.details.length > 0) {
        calculatedAmount = dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? detail.grossAmount ?? 0), 0);
      }
      const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? RevolvingFundStatus.DRAFT, calculatedAmount);
      const temporaryTransactionNo =
        targetStatus === RevolvingFundStatus.DRAFT
          ? await generateTemporaryTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: RevolvingFundModuleCode },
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
              moduleCode: RevolvingFundModuleCode,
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
              moduleCode: RevolvingFundModuleCode,
              requestedTransactionNumber: inputNo,
              isIssued,
            },
            this.core.numberingReferences(),
          );

      const existing = await tx.revolvingFund.findFirst({
        where: { companyId, transactionNo: assignedNo, deletedAt: null },
      });

      if (existing) {
        throw new ConflictException(`RevolvingFund number "${assignedNo}" already exists.`);
      }

      const currencyCode = cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? 'PHP';
      const fund = dto.fundId
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(dto.fundId, 'Fund ID'),
            classification: FundClassification.REVOLVING_FUND,
            branchUnitId,
            currencyCode,
          })
        : null;
      if (fund && targetStatus === RevolvingFundStatus.APPROVED) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, fund.fundId, calculatedAmount, `RF ${assignedNo}`);
      }

      const created = await tx.revolvingFund.create({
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

          ...this.getPostedAuditData(targetStatus, user.id),
        },
      });

      if (dto.details && dto.details.length > 0) {
        await this.createDetails(tx, companyId, branchUnitId, created.id, dto.details);
      }
      // An approved voucher reserves fund cash, so the fund's balance snapshot is refreshed.
      if (fund) await this.fundLifecycle.syncFund(tx, user, companyId, fund.fundId, `RF ${assignedNo}`);

      const reloaded = await tx.revolvingFund.findUniqueOrThrow({
        where: { id: created.id },

        include: RevolvingFundInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertRevolvingFundReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'CREATE',
        `Revolving Fund ${reloaded.transactionNo} was created${targetStatus === RevolvingFundStatus.DRAFT ? ' as a draft' : ' and submitted'}.`,
        { status: reloaded.status },
        tx,
      );

      return RevolvingFundMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundModuleCode, result.status);
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdateRevolvingFundDto) {
    const companyId = getActiveCompanyId(user);

    await this.core.assertCompanyAccess(user, companyId);

    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.UPDATE, 'You do not have permission to update RevolvingFund records.');

    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');

    const existing = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },

      include: RevolvingFundInclude,
    });

    if (!existing) {
      throw new NotFoundException(`RevolvingFund #${id} not found.`);
    }

    if (existing.status !== RevolvingFundStatus.DRAFT) {
      throw new BadRequestException(`Cannot update a RevolvingFund in ${existing.status} status.`);
    }

    const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;

    const resolvedReferences = await this.resolveReferences(companyId, dto as CreateRevolvingFundDto);

    const result = await this.prisma.$transaction(async (tx) => {
      const currencyCode =
        dto.currencyCode || dto.currency ? (cleanCurrencyCode(dto.currencyCode ?? dto.currency ?? 'PHP') ?? existing.currencyCode) : existing.currencyCode;

      // The fund is re-validated on every save: its status, branch or currency may have changed.
      const fundIdText = dto.fundId !== undefined ? dto.fundId : existing.fundId?.toString();
      const fund = fundIdText
        ? await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: parsePositiveBigIntId(fundIdText, 'Fund ID'),
            classification: FundClassification.REVOLVING_FUND,
            branchUnitId: branchUnitId ?? null,
            currencyCode,
          })
        : EmptySpendingFund;

      let calculatedAmount = dto.amount !== undefined ? dto.amount : Number(existing.amount);

      if (dto.details && dto.details.length > 0) {
        calculatedAmount = dto.details.reduce((sum, detail) => sum + (detail.netPayableAmount ?? detail.grossAmount ?? 0), 0);
      }

      const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, dto.status ?? existing.status, calculatedAmount);

      if (targetStatus !== existing.status) {
        await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus);
      }
      if (fund.fundId && targetStatus === RevolvingFundStatus.APPROVED) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, fund.fundId, calculatedAmount, `RF ${existing.transactionNo}`);
      }

      // An issued number never changes on edit; an unissued one keeps its MANUAL entry or is issued on submit.
      const requestedTransactionNo = dto.transactionNo ?? existing.transactionNo;
      const numberingContext = {
        branchUnitId: branchUnitId ?? existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
        companyId,
        moduleCode: RevolvingFundModuleCode,
        isIssued: (value: string) => this.isTransactionNoIssued(tx, companyId, value, recordId),
      };
      const transactionNo = !existing.temporaryTransactionNo
        ? existing.transactionNo
        : targetStatus === RevolvingFundStatus.DRAFT
          ? await resolveUnissuedTransactionNumber(
              tx,
              { ...numberingContext, requestedTransactionNumber: requestedTransactionNo, temporaryTransactionNumber: existing.temporaryTransactionNo },
              this.core.numberingReferences(),
            )
          : await resolveTransactionNumberForCompanyBranch(
              tx,
              { ...numberingContext, requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, requestedTransactionNo) },
              this.core.numberingReferences(),
            );

      await tx.revolvingFund.update({
        where: { id: recordId },

        data: {
          branchUnitId,

          transactionNo,
          ...(existing.temporaryTransactionNo && targetStatus !== RevolvingFundStatus.DRAFT ? { temporaryTransactionNo: null } : {}),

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

          projectId: dto.projectId !== undefined ? (resolvedReferences.project?.id ?? null) : existing.projectId,

          projectCodeSnapshot: dto.projectId !== undefined ? (resolvedReferences.project?.projectCode ?? null) : existing.projectCodeSnapshot,

          projectNameSnapshot: dto.projectId !== undefined ? (resolvedReferences.project?.projectName ?? null) : existing.projectNameSnapshot,

          currencyCode,

          exchangeRate: dto.exchangeRate ?? existing.exchangeRate,

          amount: calculatedAmount,

          ...fund,

          remarks: dto.remarks !== undefined ? (cleanOptional(dto.remarks) ?? undefined) : (existing.remarks ?? undefined),

          status: targetStatus,

          updatedByUserId: user.id,

          ...this.getPostedAuditData(targetStatus, user.id),
        },
      });

      if (dto.details !== undefined) {
        await tx.revolvingFundDetail.deleteMany({ where: { fundId: recordId } });

        if (dto.details.length > 0) {
          await this.createDetails(tx, companyId, branchUnitId, recordId, dto.details);
        }
      }
      if (fund.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, fund.fundId, `RF ${existing.transactionNo}`);

      const reloaded = await tx.revolvingFund.findUniqueOrThrow({
        where: { id: recordId },

        include: RevolvingFundInclude,
      });

      if (this.isSubmittedStatus(targetStatus)) {
        this.assertRevolvingFundReady(reloaded);
      }

      await this.writeAuditEvent(
        user,
        companyId,
        reloaded.id,
        reloaded.transactionNo,
        'UPDATE',
        `Revolving Fund ${reloaded.transactionNo} was saved.`,
        { fromStatus: existing.status, status: reloaded.status },
        tx,
      );

      return RevolvingFundMapper.toResponseDto(reloaded);
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundModuleCode, result.status);
    return result;
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateRevolvingFundStatusDto) {
    const companyId = getActiveCompanyId(user);

    await this.core.assertCompanyAccess(user, companyId);

    const requestedStatus = dto.status;
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundModuleCode,
      requestedStatus === RevolvingFundStatus.CANCELLED ? PermissionAction.CANCEL : PermissionAction.UPDATE,
      'You do not have permission to change RevolvingFund status.',
    );

    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');

    const existing = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },

      include: RevolvingFundInclude,
    });

    if (!existing) {
      throw new NotFoundException(`RevolvingFund #${id} not found.`);
    }
    if (existing.openingSource) throw new BadRequestException('This voucher belongs to a fund opening: cancel the opening instead.');

    const isUncancel = existing.status === RevolvingFundStatus.CANCELLED;
    if (isUncancel) {
      ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.UNCANCEL, 'You do not have permission to uncancel Revolving Fund records.');
    }
    const targetStatus = await this.resolveApprovalAwareSubmissionStatus(companyId, requestedStatus, existing.amount);
    if (existing.status === targetStatus) return RevolvingFundMapper.toResponseDto(existing);
    assertTransactionStatusChange(existing, targetStatus);
    await this.assertNotDecidedOutsideApproval(companyId, existing, targetStatus);

    if (this.isSubmittedStatus(targetStatus)) {
      this.assertRevolvingFundReady(existing);
    }

    const now = new Date();

    const statusData: Prisma.RevolvingFundUncheckedUpdateInput = {
      status: targetStatus,
      updatedByUserId: user.id,
    };
    // Uncancel returns the revolving fund voucher to Draft so it must be approved again.
    if (existing.status === RevolvingFundStatus.CANCELLED && targetStatus === RevolvingFundStatus.DRAFT) {
      statusData.cancelledByUserId = null;
      statusData.cancelledAt = null;
      statusData.approvedByUserId = null;
      statusData.approvedAt = null;
    }
    if (targetStatus === RevolvingFundStatus.APPROVED) {
      statusData.approvedByUserId = user.id;

      statusData.approvedAt = now;
    } else if (targetStatus === RevolvingFundStatus.DISAPPROVED) {
      statusData.disapprovedByUserId = user.id;

      statusData.disapprovedAt = now;
    } else if (targetStatus === RevolvingFundStatus.CANCELLED) {
      statusData.cancelledByUserId = user.id;

      statusData.cancelledAt = now;
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Same lock as release, undo release and the replenishments that copy this voucher: the guards below cannot go stale.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.revolvingFund.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.revolvingFund.findUniqueOrThrow({ where: { id: recordId }, select: { status: true, releasedAt: true } });
      if (latest.status !== existing.status) throw new ConflictException(`Revolving Fund ${existing.transactionNo} changed. Refresh and try again.`);
      if (latest.releasedAt && targetStatus === RevolvingFundStatus.CANCELLED) {
        throw new BadRequestException('Cannot cancel: the cash was already released. Undo the release first.');
      }
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, targetStatus, tx);
      if (targetStatus === RevolvingFundStatus.APPROVED && existing.fundId) {
        await this.fundLifecycle.assertReservationAvailable(tx, companyId, existing.fundId, Number(existing.amount), `RF ${existing.transactionNo}`);
      }
      // Uncancel needs a fund that can still pay new vouchers.
      if (isUncancel && existing.fundId) {
        try {
          await this.fundLifecycle.resolveSpendingFund(tx, {
            companyId,
            fundId: existing.fundId,
            classification: FundClassification.REVOLVING_FUND,
            branchUnitId: existing.branchUnitId,
            currencyCode: existing.currencyCode,
          });
        } catch (error) {
          if (error instanceof BadRequestException) throw new BadRequestException(`Cannot uncancel ${existing.transactionNo}: ${error.message}`);
          throw error;
        }
      }
      // A draft leaving DRAFT gets its final number here (an approval with no approver never reaches Approval Management).
      if (targetStatus !== RevolvingFundStatus.DRAFT && targetStatus !== RevolvingFundStatus.CANCELLED && existing.temporaryTransactionNo) {
        statusData.transactionNo = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId: existing.branchUnitId ?? (await this.resolveBranchUnitId(companyId)),
            companyId,
            moduleCode: RevolvingFundModuleCode,
            requestedTransactionNumber: pickRequestedTransactionNumber(existing.temporaryTransactionNo, existing.transactionNo),
            isIssued: (value) => this.isTransactionNoIssued(tx, companyId, value, recordId),
          },
          this.core.numberingReferences(),
        );
        statusData.temporaryTransactionNo = null;
      }
      const result = await tx.revolvingFund.update({ where: { id: recordId }, data: statusData, include: RevolvingFundInclude });
      // Approval reserves fund cash and cancelling frees it, so the fund's balance snapshot is refreshed.
      if (result.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, result.fundId, `RF ${result.transactionNo}`);
      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'STATUS_CHANGE',
        `Revolving Fund ${result.transactionNo} status changed from ${existing.status} to ${result.status}.`,
        { fromStatus: existing.status, status: result.status },
        tx,
      );
      return result;
    });
    this.realtime.signalApprovalSubmitted(companyId, RevolvingFundModuleCode, updated.status);

    return RevolvingFundMapper.toResponseDto(updated);
  }

  /** Release Cash (decision 2026-11-28): the custodian hands out the cash of an approved voucher. Only released vouchers reduce the fund. */
  async release(user: AuthUser, id: string, dto: ReleaseFundVoucherDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.UPDATE, 'You do not have permission to release Revolving Fund cash.');
    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');
    const existing = await this.prisma.revolvingFund.findFirst({ where: { id: recordId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException(`RevolvingFund #${id} not found.`);
    if (existing.status !== RevolvingFundStatus.APPROVED) throw new BadRequestException('Only an approved Revolving Fund can release cash.');
    if (existing.releasedAt) throw new BadRequestException('The cash of this voucher is already released.');
    const fundId = existing.fundId;
    if (!fundId) throw new BadRequestException('Select the Revolving Fund this voucher is paid from.');
    const releasedAt = dto.releasedAt ? parseManilaDateTime(dto.releasedAt, 'releasedAt') : new Date();
    if (releasedAt.getTime() > Date.now()) throw new BadRequestException('The release time cannot be in the future.');

    const updated = await this.prisma.$transaction(async (tx) => {
      // Serialized with cancel and undo release of the same voucher: re-read its state under the lock.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.revolvingFund.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.revolvingFund.findUniqueOrThrow({ where: { id: recordId }, select: { status: true, releasedAt: true } });
      if (latest.status !== RevolvingFundStatus.APPROVED) throw new BadRequestException('Only an approved Revolving Fund can release cash.');
      if (latest.releasedAt) throw new BadRequestException('The cash of this voucher is already released.');
      await this.fundLifecycle.assertCashAvailable(tx, companyId, fundId, Number(existing.amount), releasedAt);
      const result = await tx.revolvingFund.update({
        where: { id: recordId },
        data: { releasedAt, releasedByUserId: user.id, updatedByUserId: user.id },
        include: RevolvingFundInclude,
      });
      // Fluctuating fund: the expense posts with the cash movement, in the same transaction (decision 2026-12-01).
      await this.postFluctuatingReleaseJournal(tx, companyId, recordId, releasedAt);
      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'RELEASE',
        `Revolving Fund ${result.transactionNo} cash was released.`,
        { releasedAt: releasedAt.toISOString() },
        tx,
      );
      await this.fundLifecycle.syncFund(tx, user, companyId, fundId, `RF ${result.transactionNo}`);
      return result;
    });
    return RevolvingFundMapper.toResponseDto(updated);
  }

  /** Posts the release journal of a voucher paid from a fluctuating fund; an imprest fund stays memo only. */
  private async postFluctuatingReleaseJournal(tx: Prisma.TransactionClient, companyId: number, voucherId: bigint, releasedAt: Date) {
    const voucher = await tx.revolvingFund.findUniqueOrThrow({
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
      label: 'RF',
      referenceType: FundVoucherJournalReferenceTypes.RF,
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
    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.UPDATE, 'You do not have permission to release Revolving Fund cash.');
    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');
    const existing = await this.prisma.revolvingFund.findFirst({ where: { id: recordId, companyId, deletedAt: null } });
    if (!existing) throw new NotFoundException(`RevolvingFund #${id} not found.`);
    const previousReleasedAt = existing.releasedAt;
    if (!previousReleasedAt) throw new BadRequestException('The cash of this voucher is not released.');
    // An opening voucher was paid before the fund was set up; it changes only through the fund opening (decision 2026-12-01).
    if (existing.openingSource) throw new BadRequestException('This voucher belongs to a fund opening: cancel the opening instead.');

    const updated = await this.prisma.$transaction(async (tx) => {
      // The replenishment that copies this voucher takes the same lock, so "not in a replenishment" holds until commit.
      // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
      await tx.revolvingFund.update({ where: { id: recordId }, data: { updatedAt: new Date() } });
      const latest = await tx.revolvingFund.findUniqueOrThrow({ where: { id: recordId }, select: { releasedAt: true } });
      if (!latest.releasedAt) throw new BadRequestException('The cash of this voucher is not released.');
      await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, RevolvingFundStatus.DRAFT, tx);
      const result = await tx.revolvingFund.update({
        where: { id: recordId },
        data: { releasedAt: null, releasedByUserId: null, updatedByUserId: user.id },
        include: RevolvingFundInclude,
      });
      await cancelFundVoucherReleaseJournal(tx, companyId, FundVoucherJournalReferenceTypes.RF, recordId);
      await this.writeAuditEvent(
        user,
        companyId,
        result.id,
        result.transactionNo,
        'RELEASE_UNDONE',
        `Revolving Fund ${result.transactionNo} cash release was undone.`,
        { reason: dto.reason, previousReleasedAt: previousReleasedAt.toISOString() },
        tx,
      );
      if (result.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, result.fundId, `RF ${result.transactionNo}`);
      return result;
    });
    return RevolvingFundMapper.toResponseDto(updated);
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);

    await this.core.assertCompanyAccess(user, companyId);

    ensureModuleAction(user, companyId, RevolvingFundModuleCode, PermissionAction.CANCEL, 'You do not have permission to cancel/delete RevolvingFund records.');

    const recordId = parsePositiveBigIntId(id, 'RevolvingFund ID');

    const existing = await this.prisma.revolvingFund.findFirst({
      where: { id: recordId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`RevolvingFund #${id} not found.`);
    }

    assertDraftCanBeDeleted(existing);
    if (existing.status === RevolvingFundStatus.APPROVED) {
      throw new BadRequestException('Cannot delete a saved record.');
    }

    await this.assertStatusChangeAllowedWhenUsed(companyId, recordId, existing.transactionNo, RevolvingFundStatus.CANCELLED);

    await this.prisma.$transaction(async (tx) => {
      await tx.revolvingFund.update({
        where: { id: recordId },

        data: { deletedAt: new Date(), updatedByUserId: user.id },
      });

      await this.writeAuditEvent(
        user,
        companyId,
        existing.id,
        existing.transactionNo,
        'DELETE',
        `Draft Revolving Fund ${existing.transactionNo} was deleted.`,
        { status: existing.status },
        tx,
      );
    });

    return { success: true, message: `RevolvingFund #${id} deleted successfully.` };
  }

  private isSubmittedStatus(status: RevolvingFundStatus) {
    return status === RevolvingFundStatus.FOR_APPROVAL || status === RevolvingFundStatus.APPROVED;
  }

  /** Submitting (For Approval or Approved) follows the approval rule matching the amount; the client cannot skip approval. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, requestedStatus: RevolvingFundStatus, amount: Prisma.Decimal.Value) {
    if (requestedStatus !== RevolvingFundStatus.FOR_APPROVAL && requestedStatus !== RevolvingFundStatus.APPROVED) {
      return requestedStatus;
    }
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, RevolvingFundModuleCode, amount);
    return path.length ? RevolvingFundStatus.FOR_APPROVAL : RevolvingFundStatus.APPROVED;
  }

  private getPostedAuditData(status: RevolvingFundStatus, userId: number) {
    if (status !== RevolvingFundStatus.APPROVED) {
      return {};
    }

    const now = new Date();

    return {
      approvedAt: now,

      approvedByUserId: userId,
    };
  }

  private assertRevolvingFundReady(record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;

    partyNameSnapshot: string | null;

    amount: Prisma.Decimal;

    details?: Array<{
      partyNameSnapshot: string | null;

      grossAmount: Prisma.Decimal;
    }>;
  }) {
    if (!record.fundId) throw new BadRequestException('Select the Revolving Fund this voucher is paid from.');
    if (!record.partyCodeSnapshot?.trim() || !record.partyNameSnapshot?.trim()) {
      throw new BadRequestException('Select a party before submitting this Revolving Fund.');
    }

    if (Number(record.amount) <= 0) {
      throw new BadRequestException('Enter a gross amount greater than zero before submitting this Revolving Fund.');
    }

    const details = record.details ?? [];

    const validDetails = details.filter((detail) => detail.partyNameSnapshot?.trim() && Number(detail.grossAmount) > 0);

    if (validDetails.length === 0) {
      throw new BadRequestException('Add at least one detail row with a supplier and non-zero gross amount before submitting this Revolving Fund.');
    }
  }

  private async createDetails(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number | null, fundId: bigint, details: RevolvingFundDetailDto[]) {
    for (let i = 0; i < details.length; i++) {
      const line = details[i];

      const lineNumber = line.lineNumber ?? i + 1;

      const grossAmount = line.grossAmount ?? 0;

      const vatAmount = line.vatAmount ?? 0;

      const atcAmount = line.atcAmount ?? 0;

      const netOfVatAmount = line.netOfVatAmount ?? grossAmount - vatAmount;

      const netPayableAmount = line.netPayableAmount ?? grossAmount - atcAmount;

      let detailPartyId: bigint | null = null;

      if (line.partyId) {
        detailPartyId = parsePositiveBigIntId(line.partyId, 'Detail Party ID');
      }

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

      if ((selectedDisbursementTypeId || line.disbursementType) && !disbursementType)
        throw new BadRequestException('Disbursement Type does not belong to this company.');

      let detailRcId: bigint | null = null;

      if (line.responsibilityCenterId) {
        detailRcId = parsePositiveBigIntId(line.responsibilityCenterId, 'Detail RC ID');
      }

      await tx.revolvingFundDetail.create({
        data: {
          fundId,

          companyId,

          branchUnitId,

          lineNumber,

          date: line.date || line.itemDate ? new Date(line.date ?? line.itemDate!) : null,

          partyId: detailParty?.id ?? null,

          partyCodeSnapshot: detailParty?.partyCodeNo ?? line.partyCodeSnapshot ?? line.supplierCode ?? null,

          partyNameSnapshot: detailParty?.partyName ?? line.partyNameSnapshot ?? line.supplierName ?? null,

          particulars: cleanOptional(line.particulars) ?? undefined,

          grossAmount,

          netOfVatAmount,

          netPayableAmount,

          vatTypeId: await resolveTaxId(tx, line.vatTypeId, line.vatType, { taxTypes: ['INPUT VAT'], label: 'VAT' }),

          vatPercent: line.vatPercent ?? 0,

          vatAmount,

          atcId: await resolveTaxId(tx, line.atcId, line.atcCode, { taxTypes: ['EWT', 'CWT', 'FWT', 'WVAT'], label: 'ATC' }),

          atcTreatment: line.atcTreatment ?? (line.atcCode || line.atcId ? 'Inclusive' : 'None'),

          atcRate: line.atcRate ?? 0,

          atcAmount,

          disbursementTypeId: disbursementType?.id ?? null,

          disbursementTypeSnapshot: disbursementType?.name ?? null,

          disbursementAccountId: disbursementType?.expenseCoaId ?? null,

          accountCodeSnapshot: disbursementType?.expenseCoa?.accountCode ?? null,

          accountTitleSnapshot: disbursementType?.expenseCoa?.accountTitle ?? null,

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

    const details = await this.prisma.revolvingFundReplenishmentDetail.findMany({
      where: {
        companyId,

        revolvingFundId: { in: sources.map((source) => BigInt(source.id)) },

        replenishment: {
          deletedAt: null,

          status: {
            in: [
              RevolvingFundReplenishmentStatus.DRAFT,
              RevolvingFundReplenishmentStatus.FOR_APPROVAL,
              RevolvingFundReplenishmentStatus.APPROVED,
              RevolvingFundReplenishmentStatus.CLOSED,
            ],
          },
        },
      },

      select: { grossAmount: true, netPayableAmount: true, revolvingFundId: true },
    });

    for (const detail of details) {
      const sourceId = detail.revolvingFundId?.toString();
      if (!sourceId) continue;

      consumed.gross.set(sourceId, roundMoney((consumed.gross.get(sourceId) ?? 0) + Number(detail.grossAmount || 0)));

      consumed.disburse.set(sourceId, roundMoney((consumed.disburse.get(sourceId) ?? 0) + Number(detail.netPayableAmount || detail.grossAmount || 0)));
    }

    return consumed;
  }

  /** Approve and Disapprove of a submitted voucher belong to its approver in Approval Management. */
  private async assertNotDecidedOutsideApproval(
    companyId: number,
    current: { status: RevolvingFundStatus; transactionNo: string },
    targetStatus: RevolvingFundStatus,
  ) {
    if (current.status !== RevolvingFundStatus.FOR_APPROVAL) return;
    if (targetStatus !== RevolvingFundStatus.APPROVED && targetStatus !== RevolvingFundStatus.DISAPPROVED) return;
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: RevolvingFundModuleCode, referenceNo: current.transactionNo },
      select: { id: true },
    });
    if (approval) throw new BadRequestException('Approve or disapprove this Revolving Fund through Approval Management.');
  }

  private async assertStatusChangeAllowedWhenUsed(
    companyId: number,
    recordId: bigint,
    transactionNo: string,
    targetStatus: RevolvingFundStatus,
    client: Pick<Prisma.TransactionClient, 'revolvingFundReplenishmentDetail'> = this.prisma,
  ) {
    if (!ProtectedRevolvingFundStatuses.includes(targetStatus)) {
      return;
    }

    const usage = await client.revolvingFundReplenishmentDetail.findFirst({
      where: {
        companyId,

        revolvingFundId: recordId,

        replenishment: {
          deletedAt: null,

          status: { not: RevolvingFundReplenishmentStatus.CANCELLED },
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
      if (targetStatus === RevolvingFundStatus.CANCELLED) {
        throw new BadRequestException(
          usedBy ? `Cannot cancel: this transaction is used by ${usedBy}.` : `Cannot cancel: this transaction is used by a Revolving Fund Replenishment.`,
        );
      }
      throw new BadRequestException(
        usedBy
          ? `Cannot change RevolvingFund ${transactionNo} because it is already used in ${usedBy}.`
          : `Cannot change RevolvingFund ${transactionNo} because it is already used in a Revolving Fund Replenishment.`,
      );
    }
  }

  private async getReplenishmentConsumedDetailAmounts(sources: Array<{ id: string; transactionNo: string }>, companyId: number) {
    const consumed = new Map<string, { gross: number; disburse: number }>();

    if (sources.length === 0) {
      return consumed;
    }

    const sourceIdByReference = new Map<string, string>();

    for (const source of sources) {
      sourceIdByReference.set(source.id, source.id);

      sourceIdByReference.set(formatRevolvingFundReference(source.transactionNo), source.id);

      sourceIdByReference.set(source.transactionNo, source.id);
    }

    const details = await this.prisma.revolvingFundReplenishmentDetail.findMany({
      where: {
        companyId,

        revolvingFundNo: { in: [...sourceIdByReference.keys()] },

        replenishment: {
          deletedAt: null,

          status: {
            in: [
              RevolvingFundReplenishmentStatus.DRAFT,
              RevolvingFundReplenishmentStatus.FOR_APPROVAL,
              RevolvingFundReplenishmentStatus.APPROVED,
              RevolvingFundReplenishmentStatus.CLOSED,
            ],
          },
        },
      },

      select: {
        grossAmount: true,

        netPayableAmount: true,

        revolvingFundNo: true,

        supplierCodeSnapshot: true,

        supplierNameSnapshot: true,
      },
    });

    for (const detail of details) {
      const reference = cleanOptional(detail.revolvingFundNo);

      if (!reference) {
        continue;
      }

      const sourceId = sourceIdByReference.get(reference);

      if (!sourceId) {
        continue;
      }

      const key = getRevolvingFundDetailConsumptionKey(sourceId, detail.supplierCodeSnapshot, detail.supplierNameSnapshot);

      const current = consumed.get(key) ?? { gross: 0, disburse: 0 };

      consumed.set(key, {
        gross: roundMoney(current.gross + Number(detail.grossAmount || 0)),

        disburse: roundMoney(current.disburse + Number(detail.netPayableAmount || detail.grossAmount || 0)),
      });
    }

    return consumed;
  }

  private buildListWhere(companyId: number, branchUnitId: number | null, query: GetRevolvingFundListQueryDto): Prisma.RevolvingFundWhereInput {
    const where: Prisma.RevolvingFundWhereInput = {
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

  private buildOrderBy(query: GetRevolvingFundListQueryDto): Prisma.RevolvingFundOrderByWithRelationInput[] {
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const sortBy = query.sortBy ?? 'createdAt';

    switch (sortBy) {
      case 'transactionNo':
        return [{ transactionNo: sortOrder }, { id: 'desc' }];

      case 'voucherNo':
        return [{ transactionNo: sortOrder }, { id: 'desc' }];

      case 'documentDate':
        return [{ documentDate: sortOrder }, { id: 'desc' }];

      case 'partyName':
        return [{ partyNameSnapshot: sortOrder }, { id: 'desc' }];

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

  private async resolveReferences(companyId: number, dto: CreateRevolvingFundDto) {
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

      if (!project) throw new BadRequestException('Project ID does not belong to this company.');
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
    const count = await tx.revolvingFund.count({ where: { companyId, transactionNo, ...(excludedId ? { id: { not: excludedId } } : {}) } });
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
      return writeModuleAuditEvent(this.core, { module: 'Revolving Fund', entityType: 'RevolvingFund' }, inputOrUser);
    }
    return writeModuleAuditEvent(
      this.core,
      { module: 'Revolving Fund', entityType: 'RevolvingFund' },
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

export function formatRevolvingFundReference(transactionNo: string) {
  return `RF:${transactionNo.trim()}`;
}

type StatusRecord = { status: RevolvingFundStatus; postedAt?: Date | null };

const allowedStatusTransitions: Record<RevolvingFundStatus, readonly RevolvingFundStatus[]> = {
  [RevolvingFundStatus.DRAFT]: [RevolvingFundStatus.FOR_APPROVAL, RevolvingFundStatus.APPROVED],
  [RevolvingFundStatus.FOR_APPROVAL]: [RevolvingFundStatus.DRAFT, RevolvingFundStatus.APPROVED, RevolvingFundStatus.DISAPPROVED, RevolvingFundStatus.CANCELLED],
  // An approved voucher can only be cancelled; uncancel returns to Draft. CLOSED is set by the system.
  [RevolvingFundStatus.APPROVED]: [RevolvingFundStatus.CANCELLED],
  [RevolvingFundStatus.DISAPPROVED]: [RevolvingFundStatus.DRAFT, RevolvingFundStatus.FOR_APPROVAL, RevolvingFundStatus.CANCELLED],
  [RevolvingFundStatus.CANCELLED]: [RevolvingFundStatus.DRAFT],
  [RevolvingFundStatus.CLOSED]: [],
};

function assertTransactionStatusChange(record: StatusRecord, target: RevolvingFundStatus): void {
  if (record.status === target) return;
  if (record.postedAt && !(record.status === RevolvingFundStatus.APPROVED && target === RevolvingFundStatus.CANCELLED)) {
    throw new BadRequestException(
      target === RevolvingFundStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === RevolvingFundStatus.CANCELLED && record.status === RevolvingFundStatus.DRAFT) {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (!allowedStatusTransitions[record.status].includes(target)) {
    throw new BadRequestException(
      target === RevolvingFundStatus.CANCELLED
        ? 'Cannot cancel: this transaction is already posted.'
        : `Cannot change status from ${record.status} to ${target}.`,
    );
  }
}

function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== RevolvingFundStatus.DRAFT || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
