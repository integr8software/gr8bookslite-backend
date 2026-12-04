import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getApprovalHistory, getAuditTrail, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../../books/system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveSalesQuotationDto } from './dto/save-sales-quotation.dto';
import { reservedDeliveryQuantitiesBySalesOrderLine } from '../../inventory/delivery-receipt/delivery-receipt-sales-order-balance';

const salesQuotationInclude = { entries: { orderBy: { lineNo: 'asc' as const } } } satisfies Prisma.SalesQuotationInclude;
type SalesQuotationWithEntries = Prisma.SalesQuotationGetPayload<{ include: typeof salesQuotationInclude }>;

@Injectable()
export class SalesQuotationService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly approvalManagement: ApprovalManagementService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = await this.getCompanyId(user);
    const quotations = await this.prisma.salesQuotation.findMany({
      where: { companyId, deletedAt: null },
      include: salesQuotationInclude,
      orderBy: [{ quotationDate: 'desc' }, { id: 'desc' }],
    });
    return { quotations: quotations.map((quotation) => this.map(quotation)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { quotation: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: 'SQ',
        referenceNo: record.transactionNo,
        record,
      },
      this.core,
    );
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const result = await getAuditTrail(this.core, {
      companyId,
      entityType: 'SalesQuotation',
      entityId: record.id,
      take: 20,
    });
    return {
      events: result.events.map((event) => ({
        action: event.action,
        description: event.description,
        actorName: event.actorName,
        timestamp: event.createdAt,
      })),
      total: result.total,
    };
  }

  async create(user: AuthUser, dto: SaveSalesQuotationDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const formValues = this.toJson(dto.formValues);
    let quotation: SalesQuotationWithEntries;
    try {
      quotation = await this.prisma.$transaction(async (tx) => {
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: 'SQ',
          },
          this.core.numberingReferences(),
        );

        const created = await tx.salesQuotation.create({
          data: {
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            customerName: dto.customerName.trim(),
            formValues,
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            quotationDate: new Date(dto.quotationDate),
            status: 'DRAFT',
            temporaryId,
            transactionNo: temporaryId,
          },
        });
        const status = await this.approvalManagement.resolveSalesQuotationSubmissionStatus(tx, created);
        const saved = status === created.status ? created : await tx.salesQuotation.update({ where: { id: created.id }, data: { status } });
        await this.replaceEntries(tx, companyId, branchUnitId, saved.id, dto.formValues.items);
        return tx.salesQuotation.findUniqueOrThrow({ where: { id: saved.id }, include: salesQuotationInclude });
      });
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Quotation', entityType: 'SalesQuotation' },
      {
        user,
        companyId,
        recordId: quotation.id,
        transNo: quotation.transactionNo,
        action: 'CREATE',
        description: `Sales Quotation ${quotation.transactionNo} was created.`,
        details: { status: quotation.status },
      },
    );
    return { quotation: this.map(quotation), message: 'Sales quotation created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesQuotationDto) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, quotationId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    if (!hasSalesQuotationChanges(existing, dto, branchUnitId)) {
      // No quotation change, but a linked Sales Order may still be behind the saved lines (e.g. edited before the sync existed).
      const synced = await this.prisma.$transaction((tx) => this.syncLinkedSalesOrder(tx, existing, user.id));
      if (!synced) return { quotation: this.map(existing), message: 'Sales quotation has no changes.' };
      await this.writeSyncedOrderAudit(user, companyId, synced, existing.transactionNo);
      return { quotation: this.map(existing), message: `Sales Order ${synced.transactionNo} was updated from this quotation and sent back to approval.` };
    }
    let quotation: SalesQuotationWithEntries;
    let syncedOrder = null as { id: bigint; transactionNo: string } | null;
    try {
      quotation = await this.prisma.$transaction(async (tx) => {
        // Editing an approved quotation sends it back to approval; it keeps its official number.
        const isApproved = existing.status === 'Approved';
        const temporaryId = isApproved
          ? undefined
          : (existing.temporaryId ??
            (await generateTemporaryTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'SQ' }, this.core.numberingReferences())));
        const updated = await tx.salesQuotation.update({
          where: { id: quotationId },
          data: {
            branchUnitId,
            customerName: dto.customerName.trim(),
            formValues: this.toJson(dto.formValues),
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            quotationDate: new Date(dto.quotationDate),
            status: 'DRAFT',
            ...(isApproved ? { approvedAt: null } : {}),
            ...(temporaryId === undefined ? { transactionNo: existing.transactionNo } : { temporaryId, transactionNo: temporaryId }),
            updatedByUserId: user.id,
          },
        });
        const status = await this.approvalManagement.resolveSalesQuotationSubmissionStatus(tx, updated);
        const saved = status === updated.status ? updated : await tx.salesQuotation.update({ where: { id: updated.id }, data: { status } });
        await this.replaceEntries(tx, companyId, branchUnitId, saved.id, dto.formValues.items);
        syncedOrder = await this.syncLinkedSalesOrder(tx, saved, user.id);
        return tx.salesQuotation.findUniqueOrThrow({ where: { id: saved.id }, include: salesQuotationInclude });
      });
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    if (syncedOrder) await this.writeSyncedOrderAudit(user, companyId, syncedOrder, quotation.transactionNo);
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Quotation', entityType: 'SalesQuotation' },
      {
        user,
        companyId,
        recordId: quotation.id,
        transNo: quotation.transactionNo,
        action: 'UPDATE',
        description: `Sales Quotation ${quotation.transactionNo} was updated.`,
        details: { fromStatus: existing.status, status: quotation.status },
      },
    );
    return {
      quotation: this.map(quotation),
      message: syncedOrder
        ? `Sales quotation updated. Sales Order ${syncedOrder.transactionNo} was updated and sent back to approval.`
        : 'Sales quotation updated.',
    };
  }

  private async writeSyncedOrderAudit(user: AuthUser, companyId: number, order: { id: bigint; transactionNo: string }, quotationNo: string) {
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Order', entityType: 'SalesOrder' },
      {
        user,
        companyId,
        recordId: order.id,
        transNo: order.transactionNo,
        action: 'UPDATE',
        description: `Sales Order ${order.transactionNo} lines were updated from Sales Quotation ${quotationNo} and sent back to approval.`,
        details: { salesQuotationNo: quotationNo },
      },
    );
  }

  /**
   * The Sales Order copied from this quotation follows the edited quotation lines (full quoted quantities)
   * and goes back to approval. Existing order lines keep their ids, so Delivery Receipts that use them stay
   * linked. A line already on a Delivery Receipt cannot be removed or reduced below its delivered qty.
   * Not possible when several orders split the quotation. Returns the synced Sales Order, or null when
   * its lines already match.
   */
  private async syncLinkedSalesOrder(
    tx: Prisma.TransactionClient,
    quotation: { id: bigint; companyId: number; branchUnitId: number; transactionNo: string; customerName: string; grossAmount: Prisma.Decimal },
    userId: number,
  ) {
    const orders = await tx.salesOrder.findMany({
      where: {
        companyId: quotation.companyId,
        deletedAt: null,
        status: { notIn: ['Cancelled', 'CANCELLED', 'Canceled', 'CANCELED', 'Disapproved', 'DISAPPROVED'] },
        OR: [
          { formValues: { path: ['sourceQuotationId'], equals: quotation.id.toString() } },
          { formValues: { path: ['referenceNo'], equals: quotation.transactionNo } },
        ],
      },
      include: { entries: { orderBy: { lineNo: 'asc' } } },
    });
    if (!orders.length) return null;
    if (orders.length > 1) {
      throw new BadRequestException(
        `Sales Quotation ${quotation.transactionNo} is split across Sales Orders ${orders.map((order) => order.transactionNo).join(', ')}. Update those Sales Orders instead.`,
      );
    }
    const [order] = orders;
    if (order.branchUnitId !== quotation.branchUnitId) {
      throw new BadRequestException('A Sales Quotation with a linked Sales Order cannot change branches.');
    }
    const quoteEntries = await tx.salesQuotationEntry.findMany({ where: { salesQuotationId: quotation.id }, orderBy: { lineNo: 'asc' } });
    if (isDeepStrictEqual(order.entries.map(comparableEntryLine), quoteEntries.map(comparableEntryLine))) return null;

    // Match each order line to its quotation line: stored source entry id first, else the single same item.
    const values = order.formValues && typeof order.formValues === 'object' && !Array.isArray(order.formValues) ? order.formValues : {};
    const sourceIds = Array.isArray(values.sourceQuotationEntryIds) ? values.sourceQuotationEntryIds : [];
    const orderLineBySource = new Map<string, (typeof order.entries)[number]>();
    const unmatched: (typeof order.entries)[number][] = [];
    for (const [index, entry] of order.entries.entries()) {
      const sourceId = sourceIds[index];
      const source =
        quoteEntries.find((quoteEntry) => typeof sourceId === 'string' && quoteEntry.id.toString() === sourceId) ??
        (() => {
          const candidates = quoteEntries.filter((quoteEntry) => !orderLineBySource.has(quoteEntry.id.toString()) && sameEntryItem(quoteEntry, entry));
          return candidates.length === 1 ? candidates[0] : undefined;
        })();
      if (source && !orderLineBySource.has(source.id.toString())) orderLineBySource.set(source.id.toString(), entry);
      else unmatched.push(entry);
    }

    const reserved = await reservedDeliveryQuantitiesBySalesOrderLine(tx, {
      companyId: quotation.companyId,
      salesOrderId: order.id,
      orderLines: order.entries,
    });
    for (const entry of unmatched) {
      if ((reserved.get(entry.id.toString()) ?? 0) > 0) {
        throw new BadRequestException(
          `${entry.itemName} is already on a Delivery Receipt for Sales Order ${order.transactionNo}, so it cannot be removed from this quotation.`,
        );
      }
    }
    for (const quoteEntry of quoteEntries) {
      const orderLine = orderLineBySource.get(quoteEntry.id.toString());
      const delivered = orderLine ? (reserved.get(orderLine.id.toString()) ?? 0) : 0;
      if (orderLine && quoteEntry.quantity.lt(delivered)) {
        throw new BadRequestException(
          `${quoteEntry.itemName} qty cannot go below the ${delivered} already on Delivery Receipts for Sales Order ${order.transactionNo}.`,
        );
      }
    }

    if (unmatched.length) await tx.salesOrderEntry.deleteMany({ where: { id: { in: unmatched.map((entry) => entry.id) } } });
    // Free the line numbers first: (sales_order_id, line_no) is unique.
    for (const [index, entry] of [...orderLineBySource.values()].entries()) {
      await tx.salesOrderEntry.update({ where: { id: entry.id }, data: { lineNo: -(index + 1) } });
    }
    for (const quoteEntry of quoteEntries) {
      const orderLine = orderLineBySource.get(quoteEntry.id.toString());
      if (orderLine) {
        await tx.salesOrderEntry.update({ where: { id: orderLine.id }, data: entryLine(quoteEntry) });
      } else {
        await tx.salesOrderEntry.create({
          data: { ...entryLine(quoteEntry), branchUnitId: quoteEntry.branchUnitId, companyId: quoteEntry.companyId, salesOrderId: order.id },
        });
      }
    }
    const updated = await tx.salesOrder.update({
      where: { id: order.id },
      data: {
        approvedAt: null,
        customerName: quotation.customerName,
        formValues: {
          ...values,
          referenceNo: quotation.transactionNo,
          sourceQuotationId: quotation.id.toString(),
          sourceQuotationEntryIds: quoteEntries.map((entry) => entry.id.toString()),
        },
        grossAmount: quotation.grossAmount,
        status: 'DRAFT',
        updatedByUserId: userId,
      },
    });
    const status = await this.approvalManagement.resolveSalesOrderSubmissionStatus(tx, updated);
    if (status !== updated.status) await tx.salesOrder.update({ where: { id: order.id }, data: { status } });
    return { id: order.id, transactionNo: order.transactionNo };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, quotationId);
    await this.prisma.salesQuotation.update({
      where: { id: quotationId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Quotation', entityType: 'SalesQuotation' },
      {
        user,
        companyId,
        recordId: existing.id,
        transNo: existing.transactionNo,
        action: 'DELETE',
        description: `Draft Sales Quotation ${existing.transactionNo} was deleted.`,
        details: { status: existing.status },
      },
    );
    return { message: 'Sales quotation deleted.' };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({
      where: { id: branchUnitId, companyId, isActive: true },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select a valid active branch.');
    return branch.id;
  }

  private async findRecord(companyId: number, id: bigint) {
    const quotation = await this.prisma.salesQuotation.findFirst({
      where: { id, companyId, deletedAt: null },
      include: salesQuotationInclude,
    });
    if (!quotation) throw new NotFoundException('Sales quotation not found.');
    return quotation;
  }

  private toJson(values: Record<string, unknown>) {
    const headerValues = { ...values };
    delete headerValues.items;
    return headerValues as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Sales Quotation number already exists for this branch.');
    }
    throw error;
  }

  private map(quotation: SalesQuotationWithEntries) {
    const values = quotation.formValues as Record<string, unknown>;
    return {
      ...values,
      id: quotation.id.toString(),
      transNo: quotation.transactionNo,
      partyName: quotation.customerName,
      prDate: quotation.quotationDate.toISOString().slice(0, 10),
      status: mapSalesQuotationStatus(quotation.status),
      approvedAt: quotation.approvedAt?.toISOString() ?? null,
      temporaryId: quotation.temporaryId,
      branchUnitId: quotation.branchUnitId,
      items: quotation.entries.length > 0 ? quotation.entries.map(mapSalesQuotationEntry) : Array.isArray(values.items) ? values.items : [],
    };
  }

  private async replaceEntries(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, salesQuotationId: bigint, rawItems: unknown) {
    // Keep existing entry IDs so linked Sales Orders still match their source quotation lines.
    const existingIds = new Set(
      (await tx.salesQuotationEntry.findMany({ where: { salesQuotationId }, select: { id: true } })).map((entry) => entry.id.toString()),
    );
    await tx.salesQuotationEntry.deleteMany({ where: { salesQuotationId } });
    const items = Array.isArray(rawItems) ? rawItems.filter(isRecord) : [];
    const keptIds = new Set<string>();
    const entries: Prisma.SalesQuotationEntryCreateManyInput[] = [];

    for (const [index, item] of items.entries()) {
      const discountMaintenanceId = parseOptionalPositiveBigIntId(
        typeof item.discountMaintenanceId === 'string' ? item.discountMaintenanceId : null,
        'discountMaintenanceId',
      );
      const maintenanceDiscount = discountMaintenanceId
        ? await tx.discount.findFirst({
            where: { id: discountMaintenanceId, companyId, type: 'SALES', deletedAt: null },
            select: { id: true, valueType: true, value: true },
          })
        : null;
      if (discountMaintenanceId && !maintenanceDiscount) {
        throw new BadRequestException('Select a valid Sales discount from Discount Maintenance.');
      }

      const quantity = toNonNegativeNumber(item.quantity, 'Quantity');
      const itemPrice = toNonNegativeNumber(item.itemPrice, 'Item price');
      const grossAmount = quantity * itemPrice;
      const requestedDiscountValueType = typeof item.discountValueType === 'string' ? item.discountValueType.toLowerCase() : '';
      const discountValueType = maintenanceDiscount ? maintenanceDiscount.valueType : requestedDiscountValueType === 'fixed' ? 'FIXED' : 'PERCENTAGE';
      const discountRate =
        discountValueType === 'PERCENTAGE'
          ? maintenanceDiscount
            ? Number(maintenanceDiscount.value)
            : toNonNegativeNumber(item.discountPercent, 'Discount percentage')
          : 0;
      if (discountRate > 100) throw new BadRequestException('Discount percentage cannot exceed 100%.');
      const fixedDiscount =
        discountValueType === 'FIXED'
          ? maintenanceDiscount
            ? Number(maintenanceDiscount.value)
            : toNonNegativeNumber(item.discountAmount, 'Discount amount')
          : 0;
      const discountAmount = discountRate > 0 ? (grossAmount * discountRate) / 100 : Math.min(fixedDiscount, grossAmount);
      const grossAfterDiscount = Math.max(grossAmount - discountAmount, 0);
      const vatable = isTrue(item.vatable);
      const vatInclusive = isTrue(item.vatInclusive);
      const vatAmount =
        item.vatAmount != null
          ? toNonNegativeNumber(item.vatAmount, 'VAT amount')
          : vatable
            ? roundSalesQuotationMoney(vatInclusive ? grossAfterDiscount - grossAfterDiscount / 1.12 : grossAfterDiscount * 0.12)
            : 0;
      const netOfVatAmount = vatInclusive ? grossAfterDiscount - vatAmount : grossAfterDiscount;
      const legacyEwtAmount = toNonNegativeNumber(item.ewtAmount, 'EWT amount');
      const ewtRate =
        item.ewtRate == null ? (netOfVatAmount > 0 ? (legacyEwtAmount * 100) / netOfVatAmount : 0) : toNonNegativeNumber(item.ewtRate, 'EWT rate');
      const ewtAmount = roundSalesQuotationMoney(netOfVatAmount * (ewtRate / 100));
      const netAmount = (vatInclusive ? grossAfterDiscount : grossAfterDiscount + vatAmount) - ewtAmount;

      const entryId = typeof item.id === 'string' && existingIds.has(item.id) && !keptIds.has(item.id) ? item.id : undefined;
      if (entryId) keptIds.add(entryId);

      entries.push({
        ...(entryId ? { id: BigInt(entryId) } : {}),
        salesQuotationId,
        companyId,
        branchUnitId,
        lineNo: index + 1,
        itemId: cleanEntryText(item.itemId, 100),
        itemCode: cleanEntryText(item.itemCode, 80),
        barcode: cleanEntryText(item.barcode, 80),
        itemName: cleanEntryText(item.itemName ?? item.description, 255) ?? '',
        itemCategory: cleanEntryText(item.itemCategory, 150),
        quantity: new Prisma.Decimal(quantity),
        uom: cleanEntryText(item.uom, 40),
        itemPrice: new Prisma.Decimal(itemPrice),
        grossAmount: new Prisma.Decimal(grossAmount),
        discountMaintenanceId: maintenanceDiscount?.id ?? null,
        discountValueType,
        discountRate: new Prisma.Decimal(discountRate),
        discountAmount: new Prisma.Decimal(discountAmount),
        grossAfterDiscount: new Prisma.Decimal(grossAfterDiscount),
        vatable,
        vatInclusive,
        vatType: cleanEntryText(item.vatType, 80),
        vatAmount: new Prisma.Decimal(vatAmount),
        ewtRate: new Prisma.Decimal(ewtRate),
        ewtAmount: new Prisma.Decimal(ewtAmount),
        netOfVatAmount: new Prisma.Decimal(netOfVatAmount),
        netAmount: new Prisma.Decimal(netAmount),
        responsibilityCenter: cleanEntryText(item.responsibilityCenter, 150),
      });
    }

    if (entries.length > 0) await tx.salesQuotationEntry.createMany({ data: entries });
  }
}

function hasSalesQuotationChanges(existing: SalesQuotationWithEntries, dto: SaveSalesQuotationDto, branchUnitId: number) {
  if (existing.branchUnitId !== branchUnitId || existing.customerName !== dto.customerName.trim()) return true;
  if (existing.quotationDate.toISOString().slice(0, 10) !== dto.quotationDate.slice(0, 10)) return true;
  if (Number(existing.grossAmount) !== dto.grossAmount) return true;

  const ignoredHeaderKeys = new Set(['items', 'id', 'branchUnitId', 'transNo', 'temporaryId', 'status', 'partyName', 'prDate']);
  const comparableHeader = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).filter(([key, value]) => !ignoredHeaderKeys.has(key) && value !== undefined));
  if (!isDeepStrictEqual(comparableHeader(existing.formValues as Record<string, unknown>), comparableHeader(dto.formValues))) return true;

  const submittedItems = Array.isArray(dto.formValues.items) ? dto.formValues.items.filter(isRecord) : [];
  if (existing.entries.length !== submittedItems.length) return true;
  return existing.entries.some(
    (entry, index) => !isDeepStrictEqual(comparableSalesQuotationItem(mapSalesQuotationEntry(entry)), comparableSalesQuotationItem(submittedItems[index])),
  );
}

function comparableSalesQuotationItem(item: Record<string, unknown>) {
  const text = (key: string) => {
    const value = item[key];
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
    return '';
  };
  const number = (key: string) => Number(item[key] ?? 0);
  const discountValueType = text('discountValueType') || 'Percentage';
  return {
    itemId: text('itemId'),
    itemCode: text('itemCode'),
    barcode: text('barcode'),
    itemName: text('itemName'),
    itemCategory: text('itemCategory'),
    quantity: number('quantity'),
    uom: text('uom'),
    itemPrice: number('itemPrice'),
    discountMaintenanceId: text('discountMaintenanceId'),
    discountValueType,
    discountPercent: discountValueType === 'Fixed' ? 0 : number('discountPercent'),
    discountAmount: discountValueType === 'Fixed' ? number('discountAmount') : 0,
    vatable: text('vatable'),
    vatInclusive: text('vatInclusive'),
    vatType: text('vatType'),
    ewtRate: number('ewtRate'),
    responsibilityCenter: text('responsibilityCenter'),
  };
}

function mapSalesQuotationEntry(entry: SalesQuotationWithEntries['entries'][number]) {
  return {
    id: entry.id.toString(),
    itemId: entry.itemId ?? '',
    itemCode: entry.itemCode ?? '',
    barcode: entry.barcode ?? '',
    itemName: entry.itemName,
    itemCategory: entry.itemCategory ?? '',
    quantity: Number(entry.quantity),
    uom: entry.uom ?? '',
    itemPrice: Number(entry.itemPrice),
    grossAmount: Number(entry.grossAmount),
    discountMaintenanceId: entry.discountMaintenanceId?.toString() ?? '',
    discountValueType: entry.discountValueType === 'FIXED' ? 'Fixed' : 'Percentage',
    discountPercent: Number(entry.discountRate),
    discountAmount: Number(entry.discountAmount),
    grossAfterDiscount: Number(entry.grossAfterDiscount),
    vatable: entry.vatable ? 'True' : 'False',
    vatInclusive: entry.vatInclusive ? 'True' : 'False',
    vatType: entry.vatType ?? '',
    vatAmount: Number(entry.vatAmount),
    ewtRate: Number(entry.ewtRate),
    ewtAmount: Number(entry.ewtAmount),
    netOfVatAmount: Number(entry.netOfVatAmount),
    netAmount: Number(entry.netAmount),
    responsibilityCenter: entry.responsibilityCenter ?? '',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNonNegativeNumber(value: unknown, label: string) {
  const parsed = Number(value ?? 0);
  if (!Number.isFinite(parsed) || parsed < 0) throw new BadRequestException(`${label} must be a non-negative number.`);
  return parsed;
}

function isTrue(value: unknown) {
  return value === true || String(value).toLowerCase() === 'true';
}

function cleanEntryText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().slice(0, maxLength);
  return normalized || null;
}

function roundSalesQuotationMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function mapSalesQuotationStatus(status: string) {
  switch (status) {
    case 'FOR_APPROVAL':
      return 'For Approval';
    case 'DRAFT':
      return 'Draft';
    case 'DISAPPROVED':
      return 'Disapproved';
    default:
      return status;
  }
}

type SalesEntryLine = Prisma.SalesQuotationEntryGetPayload<object> | Prisma.SalesOrderEntryGetPayload<object>;

/** Line values shared by quotation and order entries (both tables have the same line columns). */
function entryLine(entry: SalesEntryLine) {
  return {
    barcode: entry.barcode,
    discountAmount: entry.discountAmount,
    discountMaintenanceId: entry.discountMaintenanceId,
    discountRate: entry.discountRate,
    discountValueType: entry.discountValueType,
    ewtAmount: entry.ewtAmount,
    ewtRate: entry.ewtRate,
    grossAfterDiscount: entry.grossAfterDiscount,
    grossAmount: entry.grossAmount,
    itemCategory: entry.itemCategory,
    itemCode: entry.itemCode,
    itemId: entry.itemId,
    itemName: entry.itemName,
    itemPrice: entry.itemPrice,
    lineNo: entry.lineNo,
    netAmount: entry.netAmount,
    netOfVatAmount: entry.netOfVatAmount,
    quantity: entry.quantity,
    responsibilityCenter: entry.responsibilityCenter,
    uom: entry.uom,
    vatAmount: entry.vatAmount,
    vatInclusive: entry.vatInclusive,
    vatType: entry.vatType,
    vatable: entry.vatable,
  };
}

function sameEntryItem(left: SalesEntryLine, right: SalesEntryLine) {
  return (left.itemId ?? '') === (right.itemId ?? '') && (left.itemCode ?? '') === (right.itemCode ?? '') && (left.uom ?? '') === (right.uom ?? '');
}

function comparableEntryLine(entry: SalesEntryLine) {
  return Object.fromEntries(
    Object.entries(entryLine(entry)).map(([key, value]) => [
      key,
      value instanceof Prisma.Decimal ? value.toString() : typeof value === 'bigint' ? value.toString() : value,
    ]),
  );
}
