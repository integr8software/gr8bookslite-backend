import { BadRequestException, Injectable } from '@nestjs/common';
import { PettyCashReplenishmentStatus, Prisma } from '#gr8neo/prisma/books';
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
} from '../../cash-voucher/utils/voucher-line-consumption.util';
import type { GetPettyCashReplenishmentCopyFromCandidatesQueryDto } from './dto/get-petty-cash-replenishment-copy-from-candidates-query.dto';
import {
  assertOpeningSettlementPayment,
  findPostedFundVoucherIds,
  FundVoucherJournalReferenceTypes,
  isRecognizedSource,
} from '../../../financial-setup/funds/utils/fund-opening-settlement.util';

export const PettyCashReplenishmentCopySourceLabel = 'Petty Cash Replenishment';
const PettyCashReplenishmentModuleCode = 'PCR';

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
export class PettyCashReplenishmentCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetPettyCashReplenishmentCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      PettyCashReplenishmentModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to view PettyCashReplenishment records.',
    );

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const sourceId = query.sourceId ? parsePositiveBigIntId(query.sourceId, 'sourceId') : null;
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const partyName = cleanOptional(query.partyName);
    const branchUnitId = query.branchUnitId;
    const where: Prisma.PettyCashReplenishmentWhereInput = {
      companyId,
      ...(sourceId ? { id: sourceId } : {}),
      deletedAt: null,
      status: PettyCashReplenishmentStatus.APPROVED,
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
      this.prisma.pettyCashReplenishment.findMany({
        where,
        include: {
          project: true,
          fund: { select: { fundAccount: { select: { id: true, accountCode: true, accountTitle: true } } } },
          details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
        },
        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.pettyCashReplenishment.count({ where }),
    ]);
    const consumedAmounts = await this.getVoucherConsumedAmounts(
      this.prisma,
      companyId,
      records.map((record) => record.id),
      query.target,
    );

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
            netPayableAmount: Number(detail.netPayableAmount || detail.grossAmount || 0),
            custodianPartyId: detail.custodianPartyId?.toString() ?? null,
            supplierPartyId: detail.supplierPartyId?.toString() ?? null,
            atcAmount: Number(detail.atcAmount),
            atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? null,
            atcTreatment: detail.atcTreatment,
            atcRate: Number(detail.atcRate),
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            netOfVatAmount: Number(detail.netOfVatAmount),
            disbursementType: detail.disbursementTypeSnapshot,
            disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
            disbursementTypeSnapshot: detail.disbursementTypeSnapshot,
            disbursementAccountId: detail.disbursementAccountId?.toString() ?? null,
            accountCodeSnapshot: detail.accountCodeSnapshot,
            accountTitleSnapshot: detail.accountTitleSnapshot,
            particulars: detail.particulars,
            pettyCashDate: detail.pettyCashDate ? detail.pettyCashDate.toISOString().slice(0, 10) : null,
            pettyCashNo: detail.pettyCashNo,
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
          // A PCR without detail lines is copied as one line to its fund's account.
          fundAccountId: record.fund?.fundAccount?.id.toString() ?? null,
          fundAccountCode: record.fund?.fundAccount?.accountCode ?? null,
          fundAccountTitle: record.fund?.fundAccount?.accountTitle ?? null,
          id: sourceId,
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.partyNameSnapshot,
          projectId: record.projectId?.toString() ?? null,
          projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,
          projectName: record.project?.projectName ?? record.projectNameSnapshot,
          remarks: record.remarks,
          source: PettyCashReplenishmentCopySourceLabel,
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

  async validateCopiedDetails(tx: PrismaWriteClient, input: ValidateCopiedVoucherDetailsInput) {
    const allocations = groupCopiedLinesBySource(input.details, 'pettyCashReplenishmentId');
    if (allocations.length === 0) {
      return;
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Petty Cash Replenishment.');
    }

    const sourceIds = allocations.map((allocation) => allocation.sourceId);
    // Row lock on the replenishments: their own status change (cancel) takes the same lock.
    // Writing the row locks it until commit, so a parallel request waits and then re-reads the committed data.
    await tx.pettyCashReplenishment.updateMany({ where: { id: { in: sourceIds } }, data: { updatedAt: new Date() } });

    const records = await tx.pettyCashReplenishment.findMany({
      where: { id: { in: sourceIds }, companyId: input.companyId, deletedAt: null },
      select: {
        amount: true,
        branchUnitId: true,
        currencyCode: true,
        details: { select: { grossAmount: true, netPayableAmount: true, pettyCashVoucher: { select: { id: true, openingSource: true } } } },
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
      FundVoucherJournalReferenceTypes.PCV,
      records.flatMap((record) => record.details.flatMap((detail) => (detail.pettyCashVoucher ? [detail.pettyCashVoucher.id] : []))),
    );
    assertOpeningSettlementPayment(
      'PCR',
      'pettyCashReplenishmentId',
      input.details,
      records.map((record) => ({
        id: record.id,
        transactionNo: record.transactionNo,
        fundAccount: record.fund?.fundAccount ?? null,
        isOpeningSettlement: record.details.some(
          (detail) =>
            detail.pettyCashVoucher !== null &&
            isRecognizedSource({ ...detail.pettyCashVoucher, expenseRecognized: postedVoucherIds.has(detail.pettyCashVoucher.id.toString()) }),
        ),
      })),
    );
    if (allocations.some((allocation) => !recordsById.has(allocation.sourceId.toString()))) {
      throw new BadRequestException('One or more Petty Cash Replenishments were not found.');
    }

    const consumedAmounts = await this.getVoucherConsumedAmounts(tx, input.companyId, sourceIds, input.target, input.currentTargetId);

    for (const allocation of allocations) {
      const record = recordsById.get(allocation.sourceId.toString())!;
      if (record.status !== PettyCashReplenishmentStatus.APPROVED) {
        throw new BadRequestException(`PCR ${record.transactionNo} is not available for voucher copying.`);
      }
      if (input.branchUnitId && record.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`PCR ${record.transactionNo} belongs to a different branch.`);
      }
      if (input.partyId && record.partyId !== input.partyId) {
        throw new BadRequestException(`PCR ${record.transactionNo} belongs to a different party.`);
      }
      if (!input.partyId && input.partyCode && record.partyCodeSnapshot.trim().toLowerCase() !== input.partyCode.trim().toLowerCase()) {
        throw new BadRequestException(`PCR ${record.transactionNo} belongs to a different party.`);
      }
      if (record.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`PCR ${record.transactionNo} uses ${record.currencyCode}, not ${input.currencyCode}.`);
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
        throw new BadRequestException(`PCR ${record.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.netPayableAmount > availableAmount) {
        throw new BadRequestException(`PCR ${record.transactionNo} only has ${availableAmount.toFixed(2)} disburse amount remaining.`);
      }
    }
  }

  /** Amounts active CV/DV lines consume from each PCR (their pettyCashReplenishmentId), excluding the voucher being saved. */
  getVoucherConsumedAmounts(tx: PrismaWriteClient, companyId: number, sourceIds: bigint[], target?: VoucherTarget, currentTargetId?: bigint) {
    return getVoucherLineConsumption(tx, companyId, 'pettyCashReplenishmentId', sourceIds, target, currentTargetId);
  }
}
