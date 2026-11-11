import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { BillingInvoiceStatus, BillingStatus, BillingStatementStatus, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { toDateValue } from '../../../../common/utils/date.util';
import { normalizeNumberStringInput } from '../../../../common/utils/dto-transform.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { CollectionReceiptCopyFromCandidatesResponseDto } from './dto/collection-receipt-copy-from-candidate.dto';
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

type CollectionReceiptSourceReference = {
  moduleCode: 'SQ' | 'SO' | 'DR';
  moduleRefNo: string;
  referenceDate?: string;
  sourceModule: 'Sales Quotation' | 'Sales Order' | 'Delivery Receipt';
  sourceRecordId?: string;
};

@Injectable()
export class CollectionReceiptCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetCollectionReceiptCopyFromCandidatesQueryDto): Promise<CollectionReceiptCopyFromCandidatesResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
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
        status: { in: ['Approved', 'Posted'] },
        ...(query.sourceId ? { id: parsePositiveBigIntId(query.sourceId, 'sourceId') } : {}),
        ...(search ? { OR: [{ transactionNo: { contains: search, mode: 'insensitive' } }, { customerName: { contains: search, mode: 'insensitive' } }] } : {}),
      };
      const [records, total] = await Promise.all([
        this.prisma.salesInvoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }], skip, take: limit }),
        this.prisma.salesInvoice.count({ where }),
      ]);
      const sourceReferencesByInvoiceId = await this.resolveSalesInvoiceSourceReferences(companyId, branchUnitId, records);
      return {
        records: records.map((record) => {
          const values =
            record.formValues && typeof record.formValues === 'object' && !Array.isArray(record.formValues)
              ? (record.formValues as Record<string, unknown>)
              : {};
          const partyCode = typeof values.vceCode === 'string' ? values.vceCode : '';
          const remarks = typeof values.remarks === 'string' ? values.remarks : null;
          const responsibilityCenter = this.getJsonText(record.formValues, 'resCenter') || this.getJsonText(record.formValues, 'responsibilityCenter') || null;
          const accountEntries = (Array.isArray(values.accountEntries) ? values.accountEntries : []).filter(
            (entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null && !Array.isArray(entry),
          );
          const postingAccounts = accountEntries
            .map((entry) => {
              const debit = Number(normalizeNumberStringInput(entry.debit));
              const credit = Number(normalizeNumberStringInput(entry.credit));
              return {
                id: entry.id,
                code: typeof entry.accountCode === 'string' ? entry.accountCode.trim() : '',
                title: typeof entry.accountTitle === 'string' ? entry.accountTitle.trim() : '',
                amount: Number.isFinite(debit) && debit > 0 ? debit : credit,
              };
            })
            .filter((entry) => Number.isFinite(entry.amount) && entry.amount > 0);
          const receivable =
            postingAccounts.find((entry) => entry.id === 'accounts-receivable') ??
            postingAccounts.find((entry) => /^accounts (?:receivable|payable)\b/i.test(entry.title));
          const receivableAmount = receivable?.amount ?? Number(record.grossAmount);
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
            currency: record.currencyCode || this.getJsonText(record.formValues, 'currency') || 'PHP',
            exchangeRate: Number(record.exchangeRate ?? values.exchangeRate) || 1,
            responsibilityCenter,
            amount: receivableAmount,
            grossAmount: receivableAmount,
            accountCode: receivable?.code || undefined,
            accountTitle: receivable?.title || undefined,
            remarks,
            sourceReferences: sourceReferencesByInvoiceId.get(record.id.toString()) ?? [],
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

  private async resolveSalesInvoiceSourceReferences(companyId: number, branchUnitId: number, invoices: Array<{ id: bigint; formValues: Prisma.JsonValue }>) {
    const invoiceReferences = invoices.map((invoice) => ({
      invoiceId: invoice.id.toString(),
      deliveryReceiptNos: this.getReferenceNumbers(this.getJsonText(invoice.formValues, 'drNo')),
      salesOrderNos: this.getReferenceNumbers(this.getJsonText(invoice.formValues, 'soNo')),
    }));
    const deliveryReceiptNos = [...new Set(invoiceReferences.flatMap((reference) => reference.deliveryReceiptNos))];
    const deliveryReceipts = deliveryReceiptNos.length
      ? await this.prisma.deliveryReceipt.findMany({
          where: { companyId, branchUnitId, deletedAt: null, transactionNo: { in: deliveryReceiptNos } },
          select: { id: true, transactionNo: true, documentDate: true, salesOrderNoSnapshot: true },
        })
      : [];
    const salesOrderNos = [
      ...new Set([
        ...invoiceReferences.flatMap((reference) => reference.salesOrderNos),
        ...deliveryReceipts.flatMap((receipt) => this.getReferenceNumbers(receipt.salesOrderNoSnapshot)),
      ]),
    ];
    const salesOrders = salesOrderNos.length
      ? await this.prisma.salesOrder.findMany({
          where: { companyId, branchUnitId, deletedAt: null, transactionNo: { in: salesOrderNos } },
          select: { id: true, transactionNo: true, orderDate: true, formValues: true },
        })
      : [];
    const quotationNos = [...new Set(salesOrders.flatMap((order) => this.getReferenceNumbers(this.getJsonText(order.formValues, 'referenceNo'))))];
    const salesQuotations = quotationNos.length
      ? await this.prisma.salesQuotation.findMany({
          where: { companyId, branchUnitId, deletedAt: null, transactionNo: { in: quotationNos } },
          select: { id: true, transactionNo: true, quotationDate: true },
        })
      : [];

    const receiptByNo = new Map(deliveryReceipts.map((receipt) => [receipt.transactionNo, receipt]));
    const orderByNo = new Map(salesOrders.map((order) => [order.transactionNo, order]));
    const quotationByNo = new Map(salesQuotations.map((quotation) => [quotation.transactionNo, quotation]));
    const referencesByInvoiceId = new Map<string, CollectionReceiptSourceReference[]>();

    for (const reference of invoiceReferences) {
      const linkedReceipts = reference.deliveryReceiptNos.map((transactionNo) => receiptByNo.get(transactionNo)).filter(Boolean);
      const linkedOrderNos = [
        ...new Set([...reference.salesOrderNos, ...linkedReceipts.flatMap((receipt) => this.getReferenceNumbers(receipt?.salesOrderNoSnapshot))]),
      ];
      const linkedOrders = linkedOrderNos.map((transactionNo) => orderByNo.get(transactionNo)).filter(Boolean);
      const linkedQuotationNos = [...new Set(linkedOrders.flatMap((order) => this.getReferenceNumbers(this.getJsonText(order?.formValues, 'referenceNo'))))];
      const sourceReferences: CollectionReceiptSourceReference[] = [
        ...linkedQuotationNos.map((moduleRefNo) => {
          const quotation = quotationByNo.get(moduleRefNo);
          return {
            moduleCode: 'SQ' as const,
            moduleRefNo,
            referenceDate: quotation ? toDateValue(quotation.quotationDate) : undefined,
            sourceModule: 'Sales Quotation' as const,
            sourceRecordId: quotation?.id.toString(),
          };
        }),
        ...linkedOrderNos.map((moduleRefNo) => {
          const order = orderByNo.get(moduleRefNo);
          return {
            moduleCode: 'SO' as const,
            moduleRefNo,
            referenceDate: order ? toDateValue(order.orderDate) : undefined,
            sourceModule: 'Sales Order' as const,
            sourceRecordId: order?.id.toString(),
          };
        }),
        ...reference.deliveryReceiptNos.map((moduleRefNo) => {
          const receipt = receiptByNo.get(moduleRefNo);
          return {
            moduleCode: 'DR' as const,
            moduleRefNo,
            referenceDate: receipt ? toDateValue(receipt.documentDate) : undefined,
            sourceModule: 'Delivery Receipt' as const,
            sourceRecordId: receipt?.id.toString(),
          };
        }),
      ];

      referencesByInvoiceId.set(reference.invoiceId, sourceReferences);
    }

    return referencesByInvoiceId;
  }

  private getJsonText(value: Prisma.JsonValue | undefined, key: string) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' ? field : '';
  }

  private getReferenceNumbers(value: string | null | undefined) {
    return [
      ...new Set(
        (value ?? '')
          .split(/[,;\r\n]+/)
          .map((reference) => reference.trim())
          .filter(Boolean),
      ),
    ];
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
          record.responsibilityCenter?.code ?? record.details.find((detail) => detail.responsibilityCenterSnapshot)?.responsibilityCenterSnapshot ?? null,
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
      const branch = await this.core.findFirstCompanyUnit({
        where: { companyId, isActive: true },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      if (!branch) throw new BadRequestException('Select a valid active branch for Copy From.');
      return branch.id;
    }

    const branch = await this.core.findFirstCompanyUnit({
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
