import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { canAccessModuleAction } from '../../../common/utils/module-permissions.util';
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
import { SaveSalesOrderDto } from './dto/save-sales-order.dto';
import { resolveQuotationOrder } from './sales-order-quotation';
import { receiptLinesForSalesOrder, receiptsForSalesOrderWhere } from '../../inventory/delivery-receipt/delivery-receipt-sales-order-balance';

const salesOrderInclude = {
  entries: { orderBy: { lineNo: 'asc' as const } },
  // Posted DRs that deliver this SO. A DR can cover many SOs, so only its lines tagged with this SO count.
  deliveryReceiptLinks: {
    where: { deliveryReceipt: { status: 'Posted', deletedAt: null } },
    select: { deliveryReceipt: { select: { salesOrderId: true, formValues: true } } },
  },
} satisfies Prisma.SalesOrderInclude;
type SalesOrderWithEntries = Prisma.SalesOrderGetPayload<{ include: typeof salesOrderInclude }>;

@Injectable()
export class SalesOrderService {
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
    const orders = await this.prisma.salesOrder.findMany({
      where: { companyId, deletedAt: null },
      include: salesOrderInclude,
      orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
    });
    return {
      orders: orders.map((order) => this.map(order)),
      canCreateDiscount: canAccessModuleAction(user, companyId, 'SO', PermissionAction.CREATE),
      canEditDiscount: canAccessModuleAction(user, companyId, 'SO', PermissionAction.UPDATE),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { order: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    return getApprovalHistory(
      this.prisma,
      {
        companyId,
        moduleScope: 'SO',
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
      entityType: 'SalesOrder',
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

  async create(user: AuthUser, dto: SaveSalesOrderDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    let order: SalesOrderWithEntries;
    try {
      order = await this.prisma.$transaction(
        async (tx) => {
          const input = (await resolveQuotationOrder(tx, companyId, branchUnitId, dto)).dto;
          const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: 'SO',
            },
            this.core.numberingReferences(),
          );
          const created = await tx.salesOrder.create({
            data: {
              branchUnitId,
              companyId,
              createdByUserId: user.id,
              customerName: input.customerName.trim() || 'Customer',
              formValues: this.toJson(input.formValues),
              grossAmount: new Prisma.Decimal(input.grossAmount),
              orderDate: new Date(input.orderDate),
              status: 'DRAFT',
              temporaryId,
              transactionNo: temporaryId,
            },
          });
          const status = await this.approvalManagement.resolveSalesOrderSubmissionStatus(tx, created);
          const saved = status === created.status ? created : await tx.salesOrder.update({ where: { id: created.id }, data: { status } });
          await this.replaceEntries(tx, companyId, branchUnitId, saved.id, input.formValues.items);
          return tx.salesOrder.findUniqueOrThrow({ where: { id: saved.id }, include: salesOrderInclude });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Order', entityType: 'SalesOrder' },
      {
        user,
        companyId,
        recordId: order.id,
        transNo: order.transactionNo,
        action: 'CREATE',
        description: `Sales Order ${order.transactionNo} was created.`,
        details: { status: order.status },
      },
    );
    return { order: this.map(order), message: 'Sales order created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesOrderDto) {
    const companyId = await this.getCompanyId(user);
    const orderId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, orderId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    if (!hasSalesOrderChanges(existing, dto, branchUnitId)) {
      return { order: this.map(existing), message: 'Sales order has no changes.' };
    }
    const entriesChanged = hasSalesOrderEntryChanges(existing, dto);
    if (entriesChanged && (existing.deliveryReceiptLinks?.length ?? 0) > 0) {
      throw new BadRequestException('Sales Order lines cannot be changed after a Delivery Receipt is posted.');
    }
    let order: SalesOrderWithEntries;
    try {
      order = await this.prisma.$transaction(
        async (tx) => {
          const input = (await resolveQuotationOrder(tx, companyId, branchUnitId, dto, existing)).dto;
          // Editing an approved order sends it back to approval; it keeps its official number.
          const isApproved = existing.status === 'Approved';
          const temporaryId = isApproved
            ? undefined
            : (existing.temporaryId ??
              (await generateTemporaryTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'SO' }, this.core.numberingReferences())));
          const updated = await tx.salesOrder.update({
            where: { id: orderId },
            data: {
              branchUnitId,
              customerName: input.customerName.trim() || 'Customer',
              formValues: this.toJson(input.formValues),
              grossAmount: new Prisma.Decimal(input.grossAmount),
              orderDate: new Date(input.orderDate),
              status: 'DRAFT',
              ...(isApproved ? { approvedAt: null } : {}),
              ...(temporaryId === undefined ? { transactionNo: existing.transactionNo } : { temporaryId, transactionNo: temporaryId }),
              updatedByUserId: user.id,
            },
          });
          const status = await this.approvalManagement.resolveSalesOrderSubmissionStatus(tx, updated);
          const saved = status === updated.status ? updated : await tx.salesOrder.update({ where: { id: updated.id }, data: { status } });
          if (entriesChanged) {
            const postedReceipt = await tx.deliveryReceipt.findFirst({
              where: { companyId, status: 'Posted', deletedAt: null, ...receiptsForSalesOrderWhere(orderId) },
              select: { id: true },
            });
            if (postedReceipt) throw new BadRequestException('Sales Order lines cannot be changed after a Delivery Receipt is posted.');
            await this.replaceEntries(tx, companyId, branchUnitId, saved.id, input.formValues.items);
          }
          return tx.salesOrder.findUniqueOrThrow({ where: { id: saved.id }, include: salesOrderInclude });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Order', entityType: 'SalesOrder' },
      {
        user,
        companyId,
        recordId: order.id,
        transNo: order.transactionNo,
        action: 'UPDATE',
        description: `Sales Order ${order.transactionNo} was updated.`,
        details: { fromStatus: existing.status, status: order.status },
      },
    );
    return { order: this.map(order), message: 'Sales order updated.' };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const orderId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, orderId);
    await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    await writeModuleAuditEvent(
      this.core,
      { module: 'Sales Order', entityType: 'SalesOrder' },
      {
        user,
        companyId,
        recordId: existing.id,
        transNo: existing.transactionNo,
        action: 'DELETE',
        description: `Draft Sales Order ${existing.transactionNo} was deleted.`,
        details: { status: existing.status },
      },
    );
    return { message: 'Sales order deleted.' };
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
    const order = await this.prisma.salesOrder.findFirst({ where: { id, companyId, deletedAt: null }, include: salesOrderInclude });
    if (!order) throw new NotFoundException('Sales order not found.');
    return order;
  }

  private toJson(values: Record<string, unknown>) {
    const headerValues = { ...values };
    delete headerValues.items;
    delete headerValues.hasPostedDeliveryReceipt;
    return headerValues as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Sales Order number already exists for this branch.');
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      throw new ConflictException('Another user updated this quotation balance. Please try again.');
    }
    throw error;
  }

  private map(order: SalesOrderWithEntries) {
    const values = order.formValues as Record<string, unknown>;
    const deliveredQuantities = getDeliveredQuantities(order);
    return {
      ...values,
      id: order.id.toString(),
      transNo: order.transactionNo,
      partyName: order.customerName,
      prDate: order.orderDate.toISOString().slice(0, 10),
      status: mapSalesOrderStatus(order.status),
      approvedAt: order.approvedAt?.toISOString() ?? null,
      temporaryId: order.temporaryId,
      branchUnitId: order.branchUnitId,
      hasPostedDeliveryReceipt: (order.deliveryReceiptLinks?.length ?? 0) > 0,
      items:
        order.entries.length > 0
          ? order.entries.map((entry) => ({
              ...mapSalesOrderEntry(entry),
              deliveredQuantity: deliveredQuantities.get(entry.id.toString()) ?? 0,
            }))
          : Array.isArray(values.items)
            ? values.items
            : [],
    };
  }

  private async replaceEntries(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, salesOrderId: bigint, rawItems: unknown) {
    await tx.salesOrderEntry.deleteMany({ where: { salesOrderId } });
    const items = Array.isArray(rawItems) ? rawItems.filter(isRecord) : [];
    const entries: Prisma.SalesOrderEntryCreateManyInput[] = [];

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
            ? roundSalesOrderMoney(vatInclusive ? grossAfterDiscount - grossAfterDiscount / 1.12 : grossAfterDiscount * 0.12)
            : 0;
      const netOfVatAmount = vatInclusive ? grossAfterDiscount - vatAmount : grossAfterDiscount;
      const legacyEwtAmount = toNonNegativeNumber(item.ewtAmount, 'EWT amount');
      const ewtRate =
        item.ewtRate == null ? (netOfVatAmount > 0 ? (legacyEwtAmount * 100) / netOfVatAmount : 0) : toNonNegativeNumber(item.ewtRate, 'EWT rate');
      const ewtAmount = roundSalesOrderMoney(netOfVatAmount * (ewtRate / 100));
      const netAmount = (vatInclusive ? grossAfterDiscount : grossAfterDiscount + vatAmount) - ewtAmount;

      entries.push({
        salesOrderId,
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

    if (entries.length > 0) await tx.salesOrderEntry.createMany({ data: entries });
  }
}

function getDeliveredQuantities(order: SalesOrderWithEntries) {
  const quantities = new Map<string, number>();
  for (const { deliveryReceipt: receipt } of order.deliveryReceiptLinks ?? []) {
    for (const line of receiptLinesForSalesOrder(receipt.formValues, order.id, receipt.salesOrderId)) {
      const quantity = Number(typeof line.quantity === 'string' ? line.quantity.replace(/,/g, '') : line.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      const sourceId = typeof line.sourceSalesOrderEntryId === 'string' ? line.sourceSalesOrderEntryId : '';
      const byId = order.entries.find((entry) => entry.id.toString() === sourceId);
      const matching = byId ?? findUniqueSalesOrderEntry(order.entries, line);
      if (!matching) continue;
      const key = matching.id.toString();
      quantities.set(key, (quantities.get(key) ?? 0) + quantity);
    }
  }
  return quantities;
}

function findUniqueSalesOrderEntry(entries: SalesOrderWithEntries['entries'], line: Record<string, unknown>) {
  const itemId = typeof line.itemId === 'string' ? line.itemId.trim() : '';
  const itemCode = typeof line.itemCode === 'string' ? line.itemCode.trim() : '';
  const uom = typeof line.uom === 'string' ? line.uom.trim() : '';
  const matches = entries.filter(
    (entry) => (itemId && entry.itemId ? entry.itemId === itemId : itemCode && entry.itemCode === itemCode) && (entry.uom ?? '') === uom,
  );
  return matches.length === 1 ? matches[0] : null;
}

function hasSalesOrderChanges(existing: SalesOrderWithEntries, dto: SaveSalesOrderDto, branchUnitId: number) {
  if (existing.branchUnitId !== branchUnitId || existing.customerName !== (dto.customerName.trim() || 'Customer')) return true;
  if (existing.orderDate.toISOString().slice(0, 10) !== dto.orderDate.slice(0, 10)) return true;
  if (Number(existing.grossAmount) !== dto.grossAmount) return true;

  const ignoredHeaderKeys = new Set(['items', 'id', 'branchUnitId', 'transNo', 'temporaryId', 'status', 'partyName', 'prDate', 'hasPostedDeliveryReceipt']);
  const comparableHeader = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).filter(([key, value]) => !ignoredHeaderKeys.has(key) && value !== undefined));
  if (!isDeepStrictEqual(comparableHeader(existing.formValues as Record<string, unknown>), comparableHeader(dto.formValues))) return true;

  return hasSalesOrderEntryChanges(existing, dto);
}

function hasSalesOrderEntryChanges(existing: SalesOrderWithEntries, dto: SaveSalesOrderDto) {
  const submittedItems = Array.isArray(dto.formValues.items) ? dto.formValues.items.filter(isRecord) : [];
  if (existing.entries.length !== submittedItems.length) return true;
  return existing.entries.some(
    (entry, index) => !isDeepStrictEqual(comparableSalesOrderItem(mapSalesOrderEntry(entry)), comparableSalesOrderItem(submittedItems[index])),
  );
}

function comparableSalesOrderItem(item: Record<string, unknown>) {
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

function mapSalesOrderEntry(entry: SalesOrderWithEntries['entries'][number]) {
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

function roundSalesOrderMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function mapSalesOrderStatus(status: string) {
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
