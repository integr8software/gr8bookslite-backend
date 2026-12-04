import { BadRequestException, Injectable } from '@nestjs/common';
import { RevolvingFundReplenishmentStatus, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import {
  getVoucherLineConsumption,
  groupCopiedLinesBySource,
  type CopiedVoucherLineInput,
  type VoucherTarget,
} from '../../cash-voucher/voucher-line-consumption.util';
import type { GetRevolvingFundReplenishmentCopyFromCandidatesQueryDto } from './dto/get-revolving-fund-replenishment-copy-from-candidates-query.dto';
import {
  assertOpeningSettlementPayment,
  findPostedFundVoucherIds,
  FundVoucherJournalReferenceTypes,
  isRecognizedSource,
} from '../../../maintenance/fund-maintenance/utils/fund-opening-settlement.util';

export const RevolvingFundReplenishmentCopySourceLabel = 'Revolving Fund Replenishment';
const RevolvingFundReplenishmentModuleCode = 'RFR';

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

export type ValidateCopiedVoucherDetailsInput = {
  branchUnitId: number | null;
  companyId: number;
  currencyCode: string;
  currentTargetId?: bigint;
  details?: CopiedVoucherLineInput[];
  partyCode: string;
  partyId?: bigint | null;
  target: VoucherTarget;
};

@Injectable()
export class RevolvingFundReplenishmentCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetRevolvingFundReplenishmentCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      RevolvingFundReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view RevolvingFundReplenishment records.',
    );

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const partyName = cleanOptional(query.partyName);
    const branchUnitId = query.branchUnitId;
    const where: Prisma.RevolvingFundReplenishmentWhereInput = {
      companyId,
      deletedAt: null,
      status: RevolvingFundReplenishmentStatus.APPROVED,
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(partyId
        ? { partyId }
        : partyName
          ? { partyNameSnapshot: { equals: partyName, mode: 'insensitive' } }
          : partyCode
            ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } }
            : {}),
      ...(search
        ? {
            OR: [
              { transactionNo: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
              { remarks: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.revolvingFundReplenishment.findMany({
        where,
        include: { project: true, details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } } },
        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.revolvingFundReplenishment.count({ where }),
    ]);
    const consumedAmounts = await getVoucherLineConsumption(
      this.prisma,
      companyId,
      'revolvingFundReplenishmentId',
      records.map((record) => record.id),
      query.target,
    );
    const revolvingFundDisbursementTypeByDetail = await this.getRevolvingFundDisbursementTypeByDetail(companyId, records);

    const candidates = records
      .map((record) => {
        const sourceId = record.id.toString();
        const consumedGrossAmount = consumedAmounts.gross.get(sourceId) ?? 0;
        const consumedAmount = consumedAmounts.disburse.get(sourceId) ?? 0;
        const detailAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
        const detailDisburseAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount || detail.grossAmount || 0), 0));
        const headerAmount = roundMoney(Number(record.amount));
        const amount = detailAmount > 0 ? detailAmount : headerAmount;
        const netPayableAmount = detailDisburseAmount > 0 ? detailDisburseAmount : headerAmount;
        const availableGrossAmount = roundMoney(amount - consumedGrossAmount);
        const availableAmount = roundMoney(netPayableAmount - consumedAmount);

        return {
          amount,
          availableAmount,
          availableGrossAmount,
          consumedAmount,
          consumedGrossAmount,
          currency: record.currencyCode,
          details: record.details.map((detail) => ({
            amount: Number(detail.grossAmount),
            disbursementType:
              detail.disbursementTypeSnapshot ??
              // A recognized line (expense already booked) carries only the fund account: never re-attach the
              // source voucher's expense type, or the payment would book the expense twice (decision 2026-12-01).
              (isRecognizedReplenishmentLine(detail)
                ? null
                : revolvingFundDisbursementTypeByDetail.get(
                    createRevolvingFundDisbursementTypeKey(detail.revolvingFundNo, detail.supplierCodeSnapshot, detail.supplierNameSnapshot),
                  )) ??
              null,
            disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
            disbursementTypeSnapshot: detail.disbursementTypeSnapshot,
            disbursementAccountId: detail.disbursementAccountId?.toString() ?? null,
            accountCodeSnapshot: detail.accountCodeSnapshot,
            accountTitleSnapshot: detail.accountTitleSnapshot,
            disburseAmount: Number(detail.netPayableAmount ?? detail.grossAmount ?? 0),
            atcAmount: Number(detail.atcAmount),
            atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? null,
            atcTreatment: detail.atcTreatment,
            atcRate: Number(detail.atcRate),
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            netOfVatAmount: Number(detail.netOfVatAmount),
            particulars: detail.particulars,
            revolvingFundDate: detail.revolvingFundDate ? detail.revolvingFundDate.toISOString().slice(0, 10) : null,
            revolvingFundNo: detail.revolvingFundNo,
            responsibilityCenter: detail.responsibilityCenterSnapshot,
            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
            supplierCode: detail.supplierCodeSnapshot,
            supplierName: detail.supplierNameSnapshot,
            vatAmount: Number(detail.vatAmount),
            vatPercent: Number(detail.vatPercent),
            vatTypeId: detail.vatTypeId,
            atcId: detail.atcId,
            vatType: detail.vatTypeTax?.taxCode ?? null,
          })),
          documentDate: record.documentDate.toISOString().slice(0, 10),
          exchangeRate: Number(record.exchangeRate),
          id: sourceId,
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.partyNameSnapshot,
          projectId: record.projectId?.toString() ?? null,
          projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,
          projectName: record.project?.projectName ?? record.projectNameSnapshot,
          remarks: record.remarks,
          source: RevolvingFundReplenishmentCopySourceLabel,
          sourceNo: record.transactionNo,
          transactionNo: record.transactionNo,
        };
      })
      .filter((record) => record.availableGrossAmount > 0 && record.availableAmount > 0);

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

  private async getRevolvingFundDisbursementTypeByDetail(
    companyId: number,
    records: Array<{
      details: Array<{
        revolvingFundNo: string | null;
        supplierCodeSnapshot: string | null;
        supplierNameSnapshot: string | null;
      }>;
    }>,
  ) {
    const references = [
      ...new Set(
        records
          .flatMap((record) => record.details)
          .map((detail) => cleanOptional(detail.revolvingFundNo))
          .filter((reference): reference is string => Boolean(reference)),
      ),
    ];

    if (references.length === 0) {
      return new Map<string, string>();
    }

    const transactionNos = [...new Set(references.map(normalizeRevolvingFundReference))];
    const funds = await this.prisma.revolvingFund.findMany({
      where: {
        companyId,
        deletedAt: null,
        transactionNo: { in: transactionNos },
      },
      select: {
        transactionNo: true,
        details: {
          orderBy: { lineNumber: 'asc' },
          select: {
            disbursementTypeSnapshot: true,
            partyCodeSnapshot: true,
            partyNameSnapshot: true,
          },
        },
      },
    });

    const disbursementTypeByDetail = new Map<string, string>();
    for (const fund of funds) {
      for (const detail of fund.details) {
        const disbursementType = cleanOptional(detail.disbursementTypeSnapshot);
        if (!disbursementType) {
          continue;
        }

        [fund.transactionNo, formatRevolvingFundReference(fund.transactionNo)].forEach((reference) => {
          disbursementTypeByDetail.set(createRevolvingFundDisbursementTypeKey(reference, detail.partyCodeSnapshot, detail.partyNameSnapshot), disbursementType);
        });
      }
    }

    return disbursementTypeByDetail;
  }

  async validateCopiedDetails(tx: PrismaWriteClient, input: ValidateCopiedVoucherDetailsInput) {
    const allocations = groupCopiedLinesBySource(input.details, 'revolvingFundReplenishmentId');
    if (allocations.length === 0) {
      return;
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Revolving Fund Replenishment.');
    }

    const sourceIds = allocations.map((allocation) => allocation.sourceId);
    // Row lock on the replenishments: their own status change (cancel) takes the same lock.
    // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
    await tx.revolvingFundReplenishment.updateMany({ where: { id: { in: sourceIds } }, data: { updatedAt: new Date() } });

    const records = await tx.revolvingFundReplenishment.findMany({
      where: { id: { in: sourceIds }, companyId: input.companyId, deletedAt: null },
      select: {
        amount: true,
        branchUnitId: true,
        currencyCode: true,
        details: { select: { grossAmount: true, netPayableAmount: true, revolvingFund: { select: { id: true, openingSource: true } } } },
        fund: { select: { fundAccount: { select: { id: true, accountCode: true } } } },
        id: true,
        partyCodeSnapshot: true,
        partyId: true,
        status: true,
        transactionNo: true,
      },
    });
    const recordsById = new Map(records.map((record) => [record.id.toString(), record]));
    const postedVoucherIds = await findPostedFundVoucherIds(
      tx,
      FundVoucherJournalReferenceTypes.RF,
      records.flatMap((record) => record.details.flatMap((detail) => (detail.revolvingFund ? [detail.revolvingFund.id] : []))),
    );
    assertOpeningSettlementPayment(
      'RFR',
      'revolvingFundReplenishmentId',
      input.details,
      records.map((record) => ({
        id: record.id,
        transactionNo: record.transactionNo,
        fundAccount: record.fund?.fundAccount ?? null,
        isOpeningSettlement: record.details.some(
          (detail) =>
            detail.revolvingFund !== null &&
            isRecognizedSource({ ...detail.revolvingFund, expenseRecognized: postedVoucherIds.has(detail.revolvingFund.id.toString()) }),
        ),
      })),
    );
    if (allocations.some((allocation) => !recordsById.has(allocation.sourceId.toString()))) {
      throw new BadRequestException('One or more Revolving Fund Replenishments were not found.');
    }

    const consumedAmounts = await getVoucherLineConsumption(
      tx,
      input.companyId,
      'revolvingFundReplenishmentId',
      sourceIds,
      input.target,
      input.currentTargetId,
    );

    for (const allocation of allocations) {
      const record = recordsById.get(allocation.sourceId.toString())!;
      if (record.status !== RevolvingFundReplenishmentStatus.APPROVED) {
        throw new BadRequestException(`RFR ${record.transactionNo} is not available for voucher copying.`);
      }
      if (input.branchUnitId && record.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`RFR ${record.transactionNo} belongs to a different branch.`);
      }
      if (input.partyId && record.partyId !== input.partyId) {
        throw new BadRequestException(`RFR ${record.transactionNo} belongs to a different party.`);
      }
      if (!input.partyId && input.partyCode && record.partyCodeSnapshot.trim().toLowerCase() !== input.partyCode.trim().toLowerCase()) {
        throw new BadRequestException(`RFR ${record.transactionNo} belongs to a different party.`);
      }
      if (record.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`RFR ${record.transactionNo} uses ${record.currencyCode}, not ${input.currencyCode}.`);
      }

      const sourceId = record.id.toString();
      const consumedGrossAmount = consumedAmounts.gross.get(sourceId) ?? 0;
      const consumedAmount = consumedAmounts.disburse.get(sourceId) ?? 0;
      const detailGrossAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
      const detailDisburseAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount || detail.grossAmount || 0), 0));
      const headerAmount = roundMoney(Number(record.amount));
      const sourceGrossAmount = detailGrossAmount > 0 ? detailGrossAmount : headerAmount;
      const sourceDisburseAmount = detailDisburseAmount > 0 ? detailDisburseAmount : headerAmount;
      const availableGrossAmount = roundMoney(sourceGrossAmount - consumedGrossAmount);
      const availableAmount = roundMoney(sourceDisburseAmount - consumedAmount);
      if (allocation.grossAmount > availableGrossAmount) {
        throw new BadRequestException(`RFR ${record.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.netPayableAmount > availableAmount) {
        throw new BadRequestException(`RFR ${record.transactionNo} only has ${availableAmount.toFixed(2)} disburse amount remaining.`);
      }
    }
  }
}

function formatRevolvingFundReference(transactionNo: string) {
  return `RF:${transactionNo.trim()}`;
}

function normalizeRevolvingFundReference(reference: string) {
  const trimmedReference = reference.trim();
  return trimmedReference.toUpperCase().startsWith('RF:') ? trimmedReference.slice(3).trim() : trimmedReference;
}

/** A replenishment line of an already-booked (recognized) voucher: no expense type, only the fund account. */
export function isRecognizedReplenishmentLine(detail: { disbursementTypeId: bigint | null; disbursementAccountId: bigint | null }) {
  return detail.disbursementTypeId === null && detail.disbursementAccountId !== null;
}

function createRevolvingFundDisbursementTypeKey(
  reference: string | null | undefined,
  supplierCode: string | null | undefined,
  supplierName: string | null | undefined,
) {
  return [normalizeRevolvingFundReference(reference ?? ''), supplierCode ?? '', supplierName ?? ''].map((value) => value.trim().toLowerCase()).join('|');
}
