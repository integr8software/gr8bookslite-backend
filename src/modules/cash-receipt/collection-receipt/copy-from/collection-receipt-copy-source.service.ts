import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { BillingInvoiceStatus, BillingStatus, BillingStatementStatus, Prisma } from '@prisma/client';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { toDateValue } from '../../../../common/utils/date.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { PrismaService } from '../../../../prisma/prisma.service';
import type { CollectionReceiptBillingSource } from './dto/get-collection-receipt-copy-from-candidates-query.dto';
import { GetCollectionReceiptCopyFromCandidatesQueryDto } from './dto/get-collection-receipt-copy-from-candidates-query.dto';

const CollectionReceiptModuleCode = 'CR';
const BillingSourceModuleCodes: Record<CollectionReceiptBillingSource, string> = {
  billing: 'B',
  'billing-invoice': 'BI',
  'billing-statement': 'BS',
  'sales-invoice': 'SI',
};
const BillingSourceLabels: Record<CollectionReceiptBillingSource, string> = {
  billing: 'Billing',
  'billing-invoice': 'Billing Invoice',
  'billing-statement': 'Billing Statement',
  'sales-invoice': 'Sales Invoice',
};

type CopyCandidateDetail = {
  amount: Prisma.Decimal;
  description: string;
  ewtAmount: Prisma.Decimal;
  grossAmount: Prisma.Decimal;
  id: bigint;
  lineNumber: number;
  netAmount: Prisma.Decimal;
  particulars: string | null;
  responsibilityCenterSnapshot: string | null;
  vatAmount: Prisma.Decimal;
};

type CopyCandidateRecord = {
  branchUnitId: number;
  currencyCode: string;
  details: CopyCandidateDetail[];
  documentDate: Date;
  exchangeRate: Prisma.Decimal;
  grossAmount: Prisma.Decimal;
  id: bigint;
  invoiceNo: string | null;
  partyCodeSnapshot: string;
  partyId: bigint | null;
  partyNameSnapshot: string;
  remarks: string | null;
  responsibilityCenter?: { code: string; name: string } | null;
  transactionNo: string;
};

@Injectable()
export class CollectionReceiptCopySourceService {
  constructor(private readonly prisma: PrismaService) {}

  async findCandidates(user: AuthUser, query: GetCollectionReceiptCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    this.ensureCanPrepareCollectionReceipt(user, companyId);
    this.ensureCanReadBillingSource(user, companyId, query.source);

    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);

    if (query.source === 'billing') {
      const where: Prisma.BillingWhereInput = {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { in: [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL, BillingStatus.POSTED] },
        ...(partyId ? { partyId } : partyCode ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } } : {}),
        ...(search ? { OR: this.getSearchFilters(search) } : {}),
      };
      const [records, total] = await Promise.all([
        this.prisma.billing.findMany({
          where,
          include: { details: { orderBy: { lineNumber: 'asc' } }, responsibilityCenter: true },
          orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        this.prisma.billing.count({ where }),
      ]);
      return this.mapCandidates(query.source, records, total, page, limit);
    }

    if (query.source === 'billing-invoice') {
      const where: Prisma.BillingInvoiceWhereInput = {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { in: [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.POSTED] },
        ...(partyId ? { partyId } : partyCode ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } } : {}),
        ...(search ? { OR: this.getSearchFilters(search) } : {}),
      };
      const [records, total] = await Promise.all([
        this.prisma.billingInvoice.findMany({
          where,
          include: { details: { orderBy: { lineNumber: 'asc' } } },
          orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        this.prisma.billingInvoice.count({ where }),
      ]);
      return this.mapCandidates(query.source, records, total, page, limit);
    }

    if (query.source === 'sales-invoice') {
      const where: Prisma.SalesInvoiceWhereInput = {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: 'Approved',
        ...(search ? { OR: [
          { transactionNo: { contains: search, mode: 'insensitive' } },
          { customerName: { contains: search, mode: 'insensitive' } },
        ] } : {}),
      };
      const [records, total] = await Promise.all([
        this.prisma.salesInvoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }], skip, take: limit }),
        this.prisma.salesInvoice.count({ where }),
      ]);
      return {
        records: records.map((record) => {
          const values = record.formValues && typeof record.formValues === 'object' && !Array.isArray(record.formValues)
            ? record.formValues as Record<string, unknown>
            : {};
          const partyCode = typeof values.vceCode === 'string' ? values.vceCode : '';
          const remarks = typeof values.remarks === 'string' ? values.remarks : null;
          const responsibilityCenter = typeof values.responsibilityCenter === 'string' ? values.responsibilityCenter : null;
          return {
            id: record.id.toString(),
            source: BillingSourceLabels[query.source],
            sourceNo: record.transactionNo,
            transactionNo: record.transactionNo,
            invoiceNo: record.transactionNo,
            documentDate: toDateValue(record.invoiceDate),
            branchUnitId: record.branchUnitId,
            partyId: null,
            partyCode,
            partyName: record.customerName,
            currency: typeof values.currency === 'string' ? values.currency : 'PHP',
            exchangeRate: Number(values.exchangeRate) || 1,
            responsibilityCenter,
            amount: Number(record.grossAmount),
            grossAmount: Number(record.grossAmount),
            remarks,
            details: [],
          };
        }),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      };
    }

    const where: Prisma.BillingStatementWhereInput = {
      companyId,
      branchUnitId,
      deletedAt: null,
      status: { in: [BillingStatementStatus.DRAFT, BillingStatementStatus.FOR_APPROVAL, BillingStatementStatus.POSTED] },
      ...(partyId ? { partyId } : partyCode ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } } : {}),
      ...(search ? { OR: this.getSearchFilters(search) } : {}),
    };
    const [records, total] = await Promise.all([
      this.prisma.billingStatement.findMany({
        where,
        include: { details: { orderBy: { lineNumber: 'asc' } } },
        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.billingStatement.count({ where }),
    ]);
    return this.mapCandidates(query.source, records, total, page, limit);
  }

  private getSearchFilters(search: string) {
    return [
      { transactionNo: { contains: search, mode: 'insensitive' as const } },
      { invoiceNo: { contains: search, mode: 'insensitive' as const } },
      { referenceNo: { contains: search, mode: 'insensitive' as const } },
      { partyCodeSnapshot: { contains: search, mode: 'insensitive' as const } },
      { partyNameSnapshot: { contains: search, mode: 'insensitive' as const } },
      { remarks: { contains: search, mode: 'insensitive' as const } },
    ];
  }

  private mapCandidates(source: CollectionReceiptBillingSource, records: CopyCandidateRecord[], total: number, page: number, limit: number) {
    return {
      records: records.map((record) => ({
        id: record.id.toString(),
        source: BillingSourceLabels[source],
        sourceNo: record.transactionNo,
        transactionNo: record.transactionNo,
        invoiceNo: record.invoiceNo,
        documentDate: toDateValue(record.documentDate),
        branchUnitId: record.branchUnitId,
        partyId: record.partyId?.toString() ?? null,
        partyCode: record.partyCodeSnapshot,
        partyName: record.partyNameSnapshot,
        currency: record.currencyCode,
        exchangeRate: Number(record.exchangeRate),
        responsibilityCenter:
          record.responsibilityCenter?.code ??
          record.details.find((detail) => detail.responsibilityCenterSnapshot)?.responsibilityCenterSnapshot ??
          null,
        amount: Number(record.grossAmount),
        grossAmount: Number(record.grossAmount),
        remarks: record.remarks,
        details: record.details.map((detail) => ({
          id: detail.id.toString(),
          lineNumber: detail.lineNumber,
          description: detail.description,
          particulars: detail.particulars,
          amount: Number(detail.amount),
          grossAmount: Number(detail.grossAmount),
          netAmount: Number(detail.netAmount),
          vatAmount: Number(detail.vatAmount),
          ewtAmount: Number(detail.ewtAmount),
          responsibilityCenter: detail.responsibilityCenterSnapshot,
        })),
      })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number) {
    if (!requestedBranchUnitId) {
      const branch = await this.prisma.companyUnit.findFirst({
        where: { companyId, isActive: true },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      if (!branch) throw new BadRequestException('Select a valid active branch for Copy From.');
      return branch.id;
    }

    const branch = await this.prisma.companyUnit.findFirst({
      where: { id: requestedBranchUnitId, companyId, isActive: true },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select a valid active branch for Copy From.');
    return branch.id;
  }

  private ensureCanPrepareCollectionReceipt(user: AuthUser, companyId: number) {
    if (!canAccessModuleAction(user, companyId, CollectionReceiptModuleCode, PermissionAction.CREATE)) {
      throw new ForbiddenException('You do not have permission to prepare collection receipts.');
    }
  }

  private ensureCanReadBillingSource(user: AuthUser, companyId: number, source: CollectionReceiptBillingSource) {
    if (!canAccessModuleAction(user, companyId, BillingSourceModuleCodes[source], PermissionAction.VIEW)) {
      throw new ForbiddenException(`You do not have permission to view ${BillingSourceLabels[source]} records.`);
    }
  }
}
