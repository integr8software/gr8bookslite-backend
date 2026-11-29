import { BadRequestException, Injectable } from '@nestjs/common';
import { AdvancesToSuppliers, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { AdvanceToSupplierInclude } from '../prisma/advance-to-supplier.include';
import { getVoucherLineConsumption, groupCopiedLinesBySource, type CopiedVoucherLineInput } from '../../cash-voucher/voucher-line-consumption.util';
import type { AdvanceToSupplierCopyFromTarget } from './dto/get-advance-to-supplier-copy-from-candidates-query.dto';
import { GetAdvanceToSupplierCopyFromCandidatesQueryDto } from './dto/get-advance-to-supplier-copy-from-candidates-query.dto';

export const AdvanceToSupplierCopySourceLabel = 'Advances to Suppliers';
const AdvanceToSupplierAllocationLockNamespace = 7092n;

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

export type ValidateAdvanceToSupplierCopiedDetailsInput = {
  branchUnitId: number | null;
  companyId: number;
  currencyCode: string;
  currentTargetId?: bigint;
  details?: CopiedVoucherLineInput[];
  partyCode: string;
  partyId?: bigint | null;
  target: AdvanceToSupplierCopyFromTarget;
};

@Injectable()
export class AdvanceToSupplierCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetAdvanceToSupplierCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const partyName = cleanOptional(query.partyName);
    const where: Prisma.AdvancesToSupplierWhereInput = {
      companyId,
      deletedAt: null,
      status: AdvancesToSuppliers.POSTED,
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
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
              { poReference: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
              { projectCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { projectNameSnapshot: { contains: search, mode: 'insensitive' } },
              { remarks: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.advancesToSupplier.findMany({
        where,
        include: AdvanceToSupplierInclude,
        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.advancesToSupplier.count({ where }),
    ]);

    const consumedAmounts = await this.getVoucherConsumedAmounts(
      this.prisma,
      companyId,
      records.map((record) => record.id),
      query.target,
    );

    const candidates = records
      .map((record) => {
        const amount = roundMoney(Number(record.amount));
        const consumedGrossAmount = consumedAmounts.gross.get(record.id.toString()) ?? 0;
        const consumedAmount = consumedAmounts.payable.get(record.id.toString()) ?? 0;
        const availableGrossAmount = roundMoney(amount - consumedGrossAmount);
        const availableAmount = roundMoney(amount - consumedAmount);

        return {
          amount,
          availableAmount,
          availableGrossAmount,
          branchUnitId: record.branchUnitId,
          consumedAmount,
          consumedGrossAmount,
          currency: record.currencyCode,
          details: [
            {
              accountCode: record.accountCodeSnapshot,
              accountTitle: record.accountTitleSnapshot ?? 'Advances to Suppliers',
              amount: availableAmount,
              consumptionAmount: availableAmount,
              grossAmount: availableGrossAmount,
              id: record.id.toString(),
              lineNumber: 1,
              particulars: record.remarks,
              referenceNo: record.poReference,
              responsibilityCenter: record.responsibilityCenterSnapshot,
            },
          ],
          documentDate: record.documentDate.toISOString().slice(0, 10),
          exchangeRate: Number(record.exchangeRate),
          grossAmount: amount,
          id: record.id.toString(),
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.partyNameSnapshot,
          poReference: record.poReference,
          projectCode: record.projectCodeSnapshot,
          projectName: record.projectNameSnapshot,
          remarks: record.remarks,
          source: AdvanceToSupplierCopySourceLabel,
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

  async validateCopiedDetails(tx: Prisma.TransactionClient, input: ValidateAdvanceToSupplierCopiedDetailsInput) {
    const allocations = groupCopiedLinesBySource(input.details, 'advancesToSupplierId');
    if (allocations.length === 0) {
      return;
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Advances to Suppliers.');
    }

    const sourceIds = allocations.map((allocation) => allocation.sourceId);
    for (const sourceId of sourceIds) {
      await this.lockAdvanceToSupplierAllocation(tx, sourceId);
    }

    const sources = await tx.advancesToSupplier.findMany({ where: { id: { in: sourceIds }, companyId: input.companyId, deletedAt: null } });
    const sourcesById = new Map(sources.map((source) => [source.id.toString(), source]));
    if (allocations.some((allocation) => !sourcesById.has(allocation.sourceId.toString()))) {
      throw new BadRequestException('One or more Advances to Suppliers records were not found.');
    }

    const consumedAmounts = await this.getVoucherConsumedAmounts(tx, input.companyId, sourceIds, input.target, input.currentTargetId);

    for (const allocation of allocations) {
      const source = sourcesById.get(allocation.sourceId.toString())!;
      if (source.status !== AdvancesToSuppliers.POSTED) {
        throw new BadRequestException(`ATS ${source.transactionNo} is not available for voucher copying.`);
      }

      if (input.branchUnitId && source.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`ATS ${source.transactionNo} belongs to a different branch.`);
      }

      if (input.partyId && source.partyId !== input.partyId) {
        throw new BadRequestException(`ATS ${source.transactionNo} belongs to a different party.`);
      }

      if (!input.partyId && input.partyCode && source.partyCodeSnapshot.trim().toLowerCase() !== input.partyCode.trim().toLowerCase()) {
        throw new BadRequestException(`ATS ${source.transactionNo} belongs to a different party.`);
      }

      if (source.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`ATS ${source.transactionNo} uses ${source.currencyCode}, not ${input.currencyCode}.`);
      }

      const sourceId = source.id.toString();
      const sourceAmount = roundMoney(Number(source.amount));
      const availableGrossAmount = roundMoney(sourceAmount - (consumedAmounts.gross.get(sourceId) ?? 0));
      const availableAmount = roundMoney(sourceAmount - (consumedAmounts.payable.get(sourceId) ?? 0));
      if (allocation.grossAmount > availableGrossAmount) {
        throw new BadRequestException(`ATS ${source.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.netPayableAmount > availableAmount) {
        throw new BadRequestException(`ATS ${source.transactionNo} only has ${availableAmount.toFixed(2)} disbursement amount remaining.`);
      }
    }
  }

  async lockAdvanceToSupplierAllocation(tx: Prisma.TransactionClient, advanceToSupplierId: bigint) {
    const lockKey = (AdvanceToSupplierAllocationLockNamespace << 31n) + advanceToSupplierId;
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
  }

  /** Gross and payable amounts active CV/DV lines consume from each ATS (their advancesToSupplierId), excluding the voucher being saved. */
  async getVoucherConsumedAmounts(
    tx: PrismaWriteClient,
    companyId: number,
    sourceIds: bigint[],
    target?: AdvanceToSupplierCopyFromTarget,
    currentTargetId?: bigint,
  ) {
    const consumed = await getVoucherLineConsumption(tx, companyId, 'advancesToSupplierId', sourceIds, target, currentTargetId);
    return { gross: consumed.gross, payable: consumed.disburse };
  }
}
