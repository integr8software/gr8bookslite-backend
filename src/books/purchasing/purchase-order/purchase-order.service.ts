import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AdvancesToSuppliers, Party, PartyStatus, Prisma, PurchaseOrderStatus, ProjectMaintenanceStatus, PurchaseRequestStatus } from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { GetPurchaseOrderCopyFromCandidatesQueryDto } from './copy-from/dto/get-purchase-order-copy-from-candidates-query.dto';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { GetPurchaseOrderListQueryDto } from './dto/get-purchase-order-list-query.dto';
import { PurchaseOrderItemDto } from './dto/purchase-order-item.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';

export function normalizePurchaseOrderTypes(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.replace(/goods & services/gi, 'Goods, Services').split(',') : [];
  const options = ['Goods', 'Services', 'Assets'];
  const result = raw.map((entry: unknown) =>
    typeof entry === 'string' ? options.find((option) => option.toLowerCase() === entry.trim().toLowerCase()) : undefined,
  );
  if (!result.length || result.some((entry) => !entry)) throw new BadRequestException('Select one or more purchase types: Goods, Services, or Assets.');
  return [...new Set(result as string[])];
}
export const PurchaseOrderCopySourceLabel = 'Purchase Order';
export const UnapprovedPurchaseRequestMessage = 'Only approved Purchase Requests can be copied to a Purchase Order.';
const ActiveAdvanceToSupplierStatuses = [AdvancesToSuppliers.DRAFT, AdvancesToSuppliers.FOR_APPROVAL, AdvancesToSuppliers.POSTED];

@Injectable()
export class PurchaseOrderService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetPurchaseOrderListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where: Prisma.PurchaseOrderWhereInput = {
      companyId,
      deletedAt: null,
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { transNo: { contains: query.search.trim(), mode: 'insensitive' } },
              { partyNameSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
              { projectNameSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [records, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        include: this.include(),
        orderBy: [{ poDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    const branchMap = await this.resolveBranchNames(records.map((record) => record.branchUnitId));
    return {
      purchaseOrders: records.map((record) => this.map(record, branchMap.get(record.branchUnitId))),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async findCopyFromCandidates(user: AuthUser, query: GetPurchaseOrderCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const partyCode = cleanOptional(query.partyCode);
    const where: Prisma.PurchaseOrderWhereInput = {
      companyId,
      deletedAt: null,
      status: PurchaseOrderStatus.POSTED,
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(partyId ? { partyId } : partyCode ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { transNo: { contains: search, mode: 'insensitive' } },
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
      this.prisma.purchaseOrder.findMany({
        where,
        include: this.include(),
        orderBy: [{ poDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    const consumedAmounts = await this.getAdvanceToSupplierConsumedAmounts(
      companyId,
      records.map((record) => record.transNo),
    );
    const candidates = records
      .map((record) => {
        const amount = roundMoney(record.entries.reduce((sum, entry) => sum + Number(entry.netAmount), 0));
        const consumedAmount = consumedAmounts.get(record.transNo) ?? 0;
        const availableAmount = roundMoney(amount - consumedAmount);

        return {
          amount,
          availableAmount,
          availableGrossAmount: availableAmount,
          branchUnitId: record.branchUnitId,
          consumedAmount,
          consumedGrossAmount: consumedAmount,
          currency: record.currencyCode,
          details: record.entries.map((entry) => ({
            amount: Number(entry.netAmount),
            description: entry.description,
            grossAmount: Number(entry.grossAmount),
            id: entry.id.toString(),
            itemCode: entry.itemCode,
            itemId: entry.itemId,
            lineNumber: entry.lineNo,
            price: Number(entry.price),
            quantity: Number(entry.poQty),
            responsibilityCenter: entry.responsibilityCenterName,
            responsibilityCenterId: entry.responsibilityCenterId?.toString() ?? null,
            uom: entry.uom,
          })),
          documentDate: record.poDate.toISOString().slice(0, 10),
          exchangeRate: Number(record.exchangeRate),
          grossAmount: amount,
          id: record.id.toString(),
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId.toString(),
          partyName: record.partyNameSnapshot,
          projectCode: record.projectCodeSnapshot,
          projectName: record.projectNameSnapshot,
          remarks: record.remarks,
          source: PurchaseOrderCopySourceLabel,
          sourceNo: record.transNo,
          transactionNo: record.transNo,
        };
      })
      .filter((record) => record.availableAmount > 0);

    return {
      records: candidates,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findOrThrow(companyId, parsePositiveBigIntId(id));
    const branchName = await this.resolveBranchName(record.branchUnitId);
    return { purchaseOrder: this.map(record, branchName) };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findOrThrow(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: 'PO', referenceNo: record.transNo },
      include: {
        approvers: {
          orderBy: { sequence: 'asc' },
        },
      },
    });
    const approverUserIds = approval?.approvers.map((approver) => approver.userId) ?? [];
    const userNames = await this.core.auditUserNames(approverUserIds);

    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt:
          approval?.createdAt.toISOString() ??
          (record.status === PurchaseOrderStatus.DRAFT ? null : (record.updatedAt?.toISOString() ?? record.createdAt.toISOString())),
        status: record.status,
        postedAt: record.postedAt?.toISOString() ?? null,
        disapprovedAt: record.disapprovedAt?.toISOString() ?? null,
        approvers:
          approval?.approvers.map((approver) => ({
            name: userNames.get(approver.userId) ?? 'System',
            sequence: approver.sequence,
            status: approver.status,
            approvedAt: approver.approvedAt?.toISOString() ?? null,
            remarks: approver.remarks,
          })) ?? [],
      },
    };
  }

  async create(user: AuthUser, dto: CreatePurchaseOrderDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const refs = await this.resolveReferences(companyId, dto);
    const entries = await this.entries(companyId, branchUnitId, dto.items, refs.purchaseType, refs.purchaseRequest?.id, dto.saveAsDraft === true);
    const status = dto.saveAsDraft ? PurchaseOrderStatus.DRAFT : await this.resolveApprovalAwareSubmissionStatus(companyId, this.entriesAmount(entries));
    const temporaryId = [PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.FOR_APPROVAL].includes(status)
      ? await generateTemporaryTransactionNumberForCompanyBranch(this.prisma, { branchUnitId, companyId, moduleCode: 'PO' }, this.core.numberingReferences())
      : null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const record = await this.prisma.$transaction(
          async (tx) => {
            await this.validatePurchaseRequestQuantities(companyId, dto.items, undefined, tx);
            const transNo =
              temporaryId ??
              (await resolveTransactionNumberForCompanyBranch(
                tx,
                {
                  companyId,
                  branchUnitId,
                  moduleCode: 'PO',
                  requestedTransactionNumber: dto.transNo,
                  isIssued: (number, context) => this.isNumberIssued(tx, companyId, branchUnitId, number, context.scope),
                },
                this.core.numberingReferences(),
              ));
            const created = await tx.purchaseOrder.create({
              data: {
                ...this.header(companyId, branchUnitId, { ...dto, transNo }, refs, user.id, status, temporaryId),
                entries: { create: entries },
              },
              include: this.include(),
            });
            await this.writeAuditEvent(
              tx,
              user.id,
              companyId,
              created.id,
              created.transNo,
              'CREATE',
              `Purchase Order ${created.transNo} was created.`,
              created.status,
            );
            return created;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        const branchName = await this.resolveBranchName(record.branchUnitId);
        return { purchaseOrder: this.map(record, branchName) };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
          if (attempt < 2) continue;
          throw new ConflictException('The purchase order number was used by another save. Please try saving again.');
        }
        throw error;
      }
    }
    throw new ConflictException('Could not reserve a purchase order number. Please try saving again.');
  }

  async suggestNumber(user: AuthUser, requestedBranchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranch(companyId, requestedBranchUnitId);
    const result = await suggestTransactionNumberForCompanyBranch(
      this.prisma,
      {
        companyId,
        branchUnitId,
        moduleCode: 'PO',
        isIssued: (number, context) => this.isNumberIssued(this.prisma, companyId, branchUnitId, number, context.scope),
      },
      this.core.numberingReferences(),
    );
    return { transactionNo: result.transactionNumber, inputMode: result.inputMode, branchUnitId };
  }

  private async isNumberIssued(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, transNo: string, scope: 'all' | 'branch') {
    return Boolean(
      await tx.purchaseOrder.findFirst({
        where: { companyId, ...(scope === 'branch' ? { branchUnitId } : {}), transNo },
        select: { id: true },
      }),
    );
  }

  async update(user: AuthUser, id: string, dto: UpdatePurchaseOrderDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    const old = await this.findOrThrow(companyId, recordId);
    const merged: CreatePurchaseOrderDto = {
      branchUnitId: dto.branchUnitId ?? old.branchUnitId,
      transNo: dto.transNo ?? old.transNo,
      poDate: dto.poDate ?? old.poDate.toISOString(),
      dateNeeded: dto.dateNeeded ?? old.dateNeeded?.toISOString(),
      partyId: dto.partyId ?? old.partyId.toString(),
      partyCode: dto.partyCode ?? old.partyCodeSnapshot,
      purchaseType: dto.purchaseType ?? normalizePurchaseOrderTypes(old.purchaseType),
      vatInclusiveMode: dto.vatInclusiveMode ?? (old.vatInclusive ? 'VAT Inc' : 'VAT Ex'),
      address: dto.address ?? old.addressSnapshot,
      deliveryAddress: dto.deliveryAddress !== undefined ? dto.deliveryAddress : old.deliveryAddress,
      deliveryLocation: dto.deliveryLocation !== undefined ? dto.deliveryLocation : old.deliveryLocation,
      partialDelivery: dto.partialDelivery ?? old.partialDelivery,
      emailAddress: dto.emailAddress ?? old.emailSnapshot,
      contactNo: dto.contactNo ?? old.contactNoSnapshot,
      contactPerson: dto.contactPerson ?? old.contactPersonSnapshot,
      projectResponsibilityCenterId: dto.projectResponsibilityCenterId ?? old.projectId?.toString(),
      projectCode: dto.projectCode ?? old.projectCodeSnapshot,
      projectName: dto.projectName ?? old.projectNameSnapshot,
      termId: dto.termId ?? old.termId?.toString(),
      termsOfPayment: dto.termsOfPayment ?? old.termNameSnapshot,
      paymentSchedules:
        dto.paymentSchedules ?? (Array.isArray(old.paymentSchedules) ? (old.paymentSchedules as unknown as Array<Record<string, unknown>>) : []),
      purchaseRequestId: dto.purchaseRequestId ?? old.purchaseRequestId?.toString(),
      prNo: dto.prNo ?? old.purchaseRequest?.transNo,
      currency: dto.currency ?? old.currencyCode,
      exchangeRate: dto.exchangeRate ?? Number(old.exchangeRate),
      remarks: dto.remarks ?? old.remarks,
      items:
        dto.items ??
        old.entries.map((x) => ({
          purchaseRequestEntryId: x.purchaseRequestEntryId?.toString(),
          responsibilityCenterId: x.responsibilityCenterId?.toString(),
          serviceMaintenanceId: x.serviceMaintenanceId?.toString(),
          itemId: x.itemId,
          itemCode: x.itemCode,
          barcode: x.barcode,
          description: x.description,
          color: x.color,
          brand: x.brand,
          size: x.size,
          model: x.model,
          uom: x.uom,
          lotNo: x.lotNo,
          prQty: Number(x.prQty),
          poQty: Number(x.poQty),
          price: Number(x.price),
          discountRate: Number(x.discountRate),
          discountAmount: Number(x.discountAmount),
          vatAmount: Number(x.vatAmount),
          vatable: x.vatable,
          vatInclusive: x.vatInclusive,
          atcCode: x.atcCode,
          ewt: x.ewt,
          prNo: x.prNoSnapshot,
          canvassNo: x.canvassNoSnapshot,
          responsibilityCenter: x.responsibilityCenterName,
        })),
    };
    const branchUnitId = await this.resolveBranch(companyId, merged.branchUnitId);
    const refs = await this.resolveReferences(companyId, merged);
    await this.ensureTransNo(companyId, branchUnitId, merged.transNo, recordId);
    const entries = await this.entries(companyId, branchUnitId, merged.items, refs.purchaseType, refs.purchaseRequest?.id, dto.saveAsDraft === true);
    const status =
      old.status === PurchaseOrderStatus.POSTED
        ? PurchaseOrderStatus.POSTED
        : dto.saveAsDraft
          ? PurchaseOrderStatus.DRAFT
          : await this.resolveApprovalAwareSubmissionStatus(companyId, this.entriesAmount(entries));
    const temporaryId =
      status === PurchaseOrderStatus.DRAFT || status === PurchaseOrderStatus.FOR_APPROVAL
        ? (old.temporaryId ??
          (await generateTemporaryTransactionNumberForCompanyBranch(
            this.prisma,
            { branchUnitId, companyId, moduleCode: 'PO' },
            this.core.numberingReferences(),
          )))
        : null;
    const updated = await this.prisma.$transaction(
      async (tx) => {
        await this.validatePurchaseRequestQuantities(companyId, merged.items, recordId, tx);
        await tx.purchaseOrderEntry.deleteMany({ where: { purchaseOrderId: recordId } });
        const saved = await tx.purchaseOrder.update({
          where: { id: recordId },
          data: {
            ...this.header(companyId, branchUnitId, { ...merged, transNo: temporaryId ?? merged.transNo }, refs, user.id, status, temporaryId),
            entries: {
              create: entries,
            },
          },
          include: this.include(),
        });
        await this.writeAuditEvent(tx, user.id, companyId, saved.id, saved.transNo, 'UPDATE', `Purchase Order ${saved.transNo} was updated.`, saved.status);
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    const branchName = await this.resolveBranchName(updated.branchUnitId);
    return { purchaseOrder: this.map(updated, branchName) };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const old = await this.findOrThrow(companyId, parsePositiveBigIntId(id));
    const record = await this.prisma.$transaction(async (tx) => {
      await this.writeAuditEvent(tx, user.id, companyId, old.id, old.transNo, 'DELETE', `Purchase Order ${old.transNo} was deleted.`, old.status);
      await tx.purchaseOrderEntry.deleteMany({ where: { purchaseOrderId: old.id } });
      // An unapproved PO may still have a pending approval request; remove it so it does not linger in the approval queue.
      if (old.status !== PurchaseOrderStatus.POSTED) {
        await tx.approvalTransaction.deleteMany({ where: { companyId, moduleScope: 'PO', referenceNo: old.transNo } });
      }
      return tx.purchaseOrder.delete({
        where: { id: old.id },
        include: this.include(),
      });
    });
    const branchName = await this.resolveBranchName(record.branchUnitId);
    return { purchaseOrder: this.map(record, branchName) };
  }

  private async writeAuditEvent(
    client: Prisma.TransactionClient | BooksPrismaService['persistence'],
    actorUserId: number,
    companyId: number,
    recordId: bigint,
    referenceNo: string,
    action: string,
    description: string,
    status: PurchaseOrderStatus,
  ) {
    void client;
    await this.core.createAuditLog({
      data: {
        actorUserId,
        companyId,
        action,
        entityType: 'PurchaseOrder',
        entityId: recordId.toString(),
        metadata: { description, module: 'Purchase Order', referenceNo, status },
      },
    });
  }

  /**
   * Appends lines added to an approved Purchase Request to its linked Draft / For Approval Purchase Orders.
   * Existing PO lines keep their PO edits; each new line is ordered at the PR line's remaining quantity and cost,
   * and copies its tax setup (VAT / ATC / EWT) from the PO's existing lines. Returns the updated PO numbers.
   */
  async appendNewPurchaseRequestLines(tx: Prisma.TransactionClient, companyId: number, purchaseRequestId: bigint, userId: number) {
    const requestEntries = await tx.purchaseRequestEntry.findMany({
      where: { companyId, purchaseRequestId },
      orderBy: { lineNo: 'asc' },
      include: { purchaseRequest: { select: { transNo: true } } },
    });
    if (requestEntries.length === 0) return [];

    const orders = await tx.purchaseOrder.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: [PurchaseOrderStatus.DRAFT, PurchaseOrderStatus.FOR_APPROVAL] },
        OR: [{ purchaseRequestId }, { entries: { some: { purchaseRequestEntry: { purchaseRequestId } } } }],
      },
      include: { entries: { orderBy: { lineNo: 'asc' } } },
      orderBy: { id: 'asc' },
    });
    if (orders.length === 0) return [];

    // Quantity already ordered per PR line (For Approval / Closed POs), so new lines never exceed the PR quantity.
    const orderedByEntry = new Map<bigint, number>();
    const existingOrderEntries = await tx.purchaseOrderEntry.findMany({
      where: {
        companyId,
        purchaseRequestEntryId: { in: requestEntries.map((entry) => entry.id) },
        purchaseOrder: { is: { deletedAt: null, status: { in: [PurchaseOrderStatus.FOR_APPROVAL, PurchaseOrderStatus.POSTED] } } },
      },
      select: { purchaseRequestEntryId: true, poQty: true },
    });
    for (const orderEntry of existingOrderEntries) {
      if (!orderEntry.purchaseRequestEntryId) continue;
      orderedByEntry.set(orderEntry.purchaseRequestEntryId, (orderedByEntry.get(orderEntry.purchaseRequestEntryId) ?? 0) + Number(orderEntry.poQty));
    }

    const requestNo = requestEntries[0].purchaseRequest.transNo;
    const requestEntryIds = new Set(requestEntries.map((entry) => entry.id));
    const updatedOrderNos: string[] = [];
    for (const order of orders) {
      const presentEntryIds = new Set(order.entries.flatMap((entry) => (entry.purchaseRequestEntryId ? [entry.purchaseRequestEntryId] : [])));
      const taxSource = order.entries.find((entry) => entry.purchaseRequestEntryId && requestEntryIds.has(entry.purchaseRequestEntryId)) ?? order.entries[0];
      const types = normalizePurchaseOrderTypes(order.purchaseType);
      const items: PurchaseOrderItemDto[] = [];
      for (const entry of requestEntries) {
        if (presentEntryIds.has(entry.id)) continue;
        // A PO whose Purchase Type has no Services cannot hold service lines.
        if (entry.serviceMaintenanceId && !types.includes('Services')) continue;
        const remaining = Number(entry.qty) - (orderedByEntry.get(entry.id) ?? 0);
        if (remaining <= 0.000001) continue;
        orderedByEntry.set(entry.id, (orderedByEntry.get(entry.id) ?? 0) + remaining);
        items.push({
          purchaseRequestEntryId: entry.id.toString(),
          responsibilityCenterId: entry.responsibilityCenterId?.toString() ?? null,
          serviceMaintenanceId: entry.serviceMaintenanceId?.toString() ?? null,
          itemId: entry.itemId,
          itemCode: entry.itemCode,
          barcode: entry.barcode,
          description: entry.description,
          uom: entry.uom,
          lotNo: entry.lotNo,
          prQty: Number(entry.qty),
          poQty: remaining,
          price: Number(entry.cost),
          vatable: taxSource?.vatable ?? false,
          vatInclusive: taxSource?.vatInclusive ?? entry.vatInclusive,
          atcCode: taxSource?.atcCode ?? null,
          ewt: taxSource?.ewt ?? null,
          prNo: requestNo,
          responsibilityCenter: entry.responsibilityCenterName,
        });
      }
      if (items.length === 0) continue;

      const built = await this.entries(companyId, order.branchUnitId, items, order.purchaseType as string[], undefined, true, tx);
      const lastLineNo = order.entries.reduce((maximum, entry) => Math.max(maximum, entry.lineNo), 0);
      await tx.purchaseOrderEntry.createMany({
        data: built.map((entry, index) => ({ ...entry, purchaseOrderId: order.id, lineNo: lastLineNo + index + 1 })),
      });
      await tx.purchaseOrder.update({ where: { id: order.id }, data: { updatedByUserId: userId, updatedAt: new Date() } });
      await this.writeAuditEvent(
        tx,
        userId,
        companyId,
        order.id,
        order.transNo,
        'UPDATE',
        `Purchase Order ${order.transNo} received ${items.length} new line(s) from Purchase Request ${requestNo}.`,
        order.status,
      );
      updatedOrderNos.push(order.transNo);
    }
    return updatedOrderNos;
  }

  private async validatePurchaseRequestQuantities(
    companyId: number,
    items: PurchaseOrderItemDto[],
    excludedPurchaseOrderId?: bigint,
    client: Prisma.TransactionClient | BooksPrismaService['persistence'] = this.prisma,
  ) {
    const requestedByEntry = new Map<bigint, number>();
    for (const item of items) {
      const entryId = parseOptionalPositiveBigIntId(item.purchaseRequestEntryId, 'purchaseRequestEntryId');
      if (entryId) requestedByEntry.set(entryId, (requestedByEntry.get(entryId) ?? 0) + Number(item.poQty || 0));
    }
    const entryIds = [...requestedByEntry.keys()];
    if (entryIds.length === 0) return;

    const [requestEntries, existingOrders] = await Promise.all([
      client.purchaseRequestEntry.findMany({
        where: { companyId, id: { in: entryIds } },
        select: { id: true, qty: true, purchaseRequest: { select: { transNo: true } } },
      }),
      client.purchaseOrderEntry.findMany({
        where: {
          companyId,
          purchaseRequestEntryId: { in: entryIds },
          purchaseOrder: {
            is: {
              companyId,
              deletedAt: null,
              status: { in: [PurchaseOrderStatus.FOR_APPROVAL, PurchaseOrderStatus.POSTED] },
              ...(excludedPurchaseOrderId ? { id: { not: excludedPurchaseOrderId } } : {}),
            },
          },
        },
        select: { purchaseRequestEntryId: true, poQty: true },
      }),
    ]);
    const remainingByEntry = new Map(requestEntries.map((entry) => [entry.id, Number(entry.qty)]));
    for (const orderEntry of existingOrders) {
      if (!orderEntry.purchaseRequestEntryId) continue;
      remainingByEntry.set(orderEntry.purchaseRequestEntryId, (remainingByEntry.get(orderEntry.purchaseRequestEntryId) ?? 0) - Number(orderEntry.poQty));
    }

    const requestNumberByEntry = new Map(requestEntries.map((entry) => [entry.id, entry.purchaseRequest.transNo]));
    for (const [entryId, requestedQty] of requestedByEntry) {
      const remaining = Math.max(remainingByEntry.get(entryId) ?? 0, 0);
      if (requestedQty - remaining > 0.000001) {
        const requestNo = requestNumberByEntry.get(entryId) ?? 'Purchase Request';
        throw new BadRequestException(`PO quantity exceeds the remaining quantity of ${requestNo} (${remaining}).`);
      }
    }
  }

  private async resolveReferences(companyId: number, dto: CreatePurchaseOrderDto) {
    const purchaseType = normalizePurchaseOrderTypes(dto.purchaseType);
    const partyId = parseOptionalPositiveBigIntId(dto.partyId, 'partyId');
    const party = await this.prisma.party.findFirst({
      where: { companyId, deletedAt: null, status: PartyStatus.ACTIVE, ...(partyId ? { id: partyId } : { partyCodeNo: dto.partyCode?.trim() }) },
    });
    if (!party) throw new BadRequestException('Select a valid Party Name from maintenance.');
    const projectId = parseOptionalPositiveBigIntId(dto.projectResponsibilityCenterId, 'projectResponsibilityCenterId');
    const project =
      projectId || dto.projectCode || dto.projectName
        ? await this.prisma.projectMaintenance.findFirst({
            where: {
              companyId,
              deletedAt: null,
              status: ProjectMaintenanceStatus.ACTIVE,
              ...(projectId
                ? { id: projectId }
                : { OR: [{ projectCode: dto.projectCode?.trim() }, { projectName: { equals: dto.projectName?.trim(), mode: 'insensitive' } }] }),
            },
          })
        : null;
    if ((projectId || dto.projectCode || dto.projectName) && !project) throw new BadRequestException('Select a valid Project from project maintenance.');
    const termId = parseOptionalPositiveBigIntId(dto.termId, 'termId');
    const term =
      termId || dto.termsOfPayment
        ? await this.prisma.term.findFirst({
            where: {
              companyId,
              deletedAt: null,
              dateMode: { not: 'HOUR' },
              ...(termId ? { id: termId } : { name: { equals: dto.termsOfPayment?.trim(), mode: 'insensitive' } }),
            },
          })
        : null;
    if (termId && !term) throw new BadRequestException('Select valid Terms of Payment from maintenance.');
    const prId = parseOptionalPositiveBigIntId(dto.purchaseRequestId, 'purchaseRequestId');
    const purchaseRequest =
      prId || dto.prNo
        ? await this.prisma.purchaseRequest.findFirst({ where: { companyId, deletedAt: null, ...(prId ? { id: prId } : { transNo: dto.prNo?.trim() }) } })
        : null;
    if ((prId || dto.prNo) && !purchaseRequest) throw new BadRequestException('Select a valid Purchase Request.');
    // Only an approved (POSTED) Purchase Request can be copied into a Purchase Order, even as a draft.
    if (purchaseRequest && purchaseRequest.status !== PurchaseRequestStatus.POSTED) {
      throw new BadRequestException(`${purchaseRequest.transNo} is not approved yet. ${UnapprovedPurchaseRequestMessage}`);
    }
    return { purchaseType, party, project, term, purchaseRequest };
  }

  private async entries(
    companyId: number,
    branchUnitId: number,
    items: PurchaseOrderItemDto[],
    purchaseType: string | string[],
    headerPrId?: bigint,
    allowIncomplete = false,
    client: Prisma.TransactionClient | BooksPrismaService['persistence'] = this.prisma,
  ) {
    const types = normalizePurchaseOrderTypes(purchaseType);
    const isServices = types.length === 1 && types.includes('Services');
    const isGoodsAndServices = types.includes('Services') && types.length > 1;
    return Promise.all(
      items.map(async (item, index) => {
        const prEntryId = parseOptionalPositiveBigIntId(item.purchaseRequestEntryId, 'purchaseRequestEntryId');
        const prEntry = prEntryId
          ? await client.purchaseRequestEntry.findFirst({
              where: { id: prEntryId, companyId, ...(headerPrId ? { purchaseRequestId: headerPrId } : {}) },
              include: { purchaseRequest: { select: { status: true, transNo: true } } },
            })
          : null;
        if (prEntryId && !prEntry) throw new BadRequestException('Select a valid Purchase Request entry.');
        if (prEntry && prEntry.purchaseRequest.status !== PurchaseRequestStatus.POSTED) {
          throw new BadRequestException(`${prEntry.purchaseRequest.transNo} is not approved yet. ${UnapprovedPurchaseRequestMessage}`);
        }
        const rcId = parseOptionalPositiveBigIntId(item.responsibilityCenterId, 'responsibilityCenterId');
        const rc =
          rcId || item.responsibilityCenter
            ? await client.responsibilityCenter.findFirst({
                where: { companyId, deletedAt: null, ...(rcId ? { id: rcId } : { name: { equals: item.responsibilityCenter?.trim(), mode: 'insensitive' } }) },
              })
            : null;
        if ((rcId || item.responsibilityCenter) && !rc) throw new BadRequestException('Select a valid Responsibility Center.');
        const serviceId = parseOptionalPositiveBigIntId(item.serviceMaintenanceId, 'serviceMaintenanceId');
        if (serviceId && !types.includes('Services')) throw new BadRequestException('Select Services in Purchase Type for service entries.');
        const itemIsService = isServices || (isGoodsAndServices && Boolean(serviceId));
        if (isServices && !serviceId && !allowIncomplete) {
          throw new BadRequestException('Select a valid service from Service Maintenance.');
        }
        const service = serviceId ? await client.serviceMaintenance.findFirst({ where: { id: serviceId, companyId, deletedAt: null } }) : null;
        if (serviceId && !service) throw new BadRequestException('Select a valid service from Service Maintenance.');
        const description = item.description?.trim() ?? '';
        if (!description && !allowIncomplete) throw new BadRequestException('Each purchase order line needs a description.');
        const gross = item.poQty * item.price;
        const rate = item.discountRate ?? 0;
        const discount = rate > 0 ? (gross * rate) / 100 : Math.min(item.discountAmount ?? 0, gross);
        const after = gross - discount;
        const vatable = item.vatable ?? false;
        const vatInclusive = item.vatInclusive ?? false;
        const vat = item.vatAmount != null ? item.vatAmount : vatable ? (vatInclusive ? roundMoney(after - after / 1.12) : roundMoney(after * 0.12)) : 0;
        const netOfVat = vatInclusive ? after - vat : after;
        const ewtRate = Math.max(
          Number(
            String(item.ewt ?? '')
              .replace('%', '')
              .trim(),
          ) || 0,
          0,
        );
        const ewtAmount = roundMoney(netOfVat * (ewtRate / 100));
        return {
          companyId,
          branchUnitId,
          lineNo: index + 1,
          purchaseRequestEntryId: prEntry?.id ?? null,
          responsibilityCenterId: rc?.id ?? null,
          serviceMaintenanceId: service?.id ?? null,
          itemId: itemIsService ? null : cleanOptional(item.itemId),
          itemCode: itemIsService ? null : cleanOptional(item.itemCode),
          barcode: itemIsService ? null : cleanOptional(item.barcode),
          description,
          color: itemIsService ? null : cleanOptional(item.color),
          brand: itemIsService ? null : cleanOptional(item.brand),
          size: itemIsService ? null : cleanOptional(item.size),
          model: itemIsService ? null : cleanOptional(item.model),
          uom: itemIsService ? null : cleanOptional(item.uom),
          lotNo: itemIsService ? null : cleanOptional(item.lotNo),
          prQty: new Prisma.Decimal(item.prQty),
          poQty: new Prisma.Decimal(item.poQty),
          price: new Prisma.Decimal(item.price),
          grossAmount: new Prisma.Decimal(gross),
          discountRate: new Prisma.Decimal(rate),
          discountAmount: new Prisma.Decimal(discount),
          grossAfterDiscount: new Prisma.Decimal(after),
          vatAmount: new Prisma.Decimal(vat),
          vatable,
          vatInclusive,
          atcCode: cleanOptional(item.atcCode),
          ewt: cleanOptional(item.ewt),
          netOfVatAmount: new Prisma.Decimal(netOfVat),
          netAmount: new Prisma.Decimal((vatInclusive ? after : after + vat) - ewtAmount),
          prNoSnapshot: cleanOptional(item.prNo),
          canvassNoSnapshot: cleanOptional(item.canvassNo),
          responsibilityCenterName: rc?.name ?? cleanOptional(item.responsibilityCenter),
        };
      }),
    );
  }

  private header(
    companyId: number,
    branchUnitId: number,
    dto: CreatePurchaseOrderDto,
    refs: Awaited<ReturnType<PurchaseOrderService['resolveReferences']>>,
    userId: number,
    status: PurchaseOrderStatus = PurchaseOrderStatus.POSTED,
    temporaryId: string | null = null,
  ) {
    return {
      companyId,
      branchUnitId,
      partyId: refs.party.id,
      projectId: refs.project?.id ?? null,
      termId: refs.term?.id ?? null,
      purchaseRequestId: refs.purchaseRequest?.id ?? null,
      purchaseType: refs.purchaseType,
      vatInclusive: dto.vatInclusiveMode !== 'VAT Ex',
      transNo: dto.transNo.trim(),
      poDate: new Date(dto.poDate),
      dateNeeded: dto.dateNeeded ? new Date(dto.dateNeeded) : null,
      partyCodeSnapshot: refs.party.partyCodeNo,
      partyNameSnapshot: this.partyName(refs.party),
      addressSnapshot: cleanOptional(dto.address),
      deliveryAddress: cleanOptional(dto.deliveryAddress),
      deliveryLocation: cleanOptional(dto.deliveryLocation),
      partialDelivery: dto.partialDelivery ?? false,
      emailSnapshot: cleanOptional(dto.emailAddress),
      contactNoSnapshot: cleanOptional(dto.contactNo),
      contactPersonSnapshot: cleanOptional(dto.contactPerson),
      projectCodeSnapshot: refs.project?.projectCode ?? null,
      projectNameSnapshot: refs.project?.projectName ?? null,
      termNameSnapshot: refs.term?.name ?? cleanOptional(dto.termsOfPayment),
      paymentSchedules: dto.paymentSchedules == null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(dto.paymentSchedules)) as Prisma.InputJsonValue),
      currencyCode: cleanCurrencyCode(dto.currency) ?? 'PHP',
      exchangeRate: new Prisma.Decimal(dto.exchangeRate ?? 1),
      remarks: cleanOptional(dto.remarks),
      status,
      temporaryId,
      ...(status === PurchaseOrderStatus.POSTED ? { postedByUserId: userId, postedAt: new Date() } : {}),
      updatedByUserId: userId,
      updatedAt: new Date(),
    };
  }

  /** For Approval when the PO approval rule matching the order amount has approvers (same lookup as the approval inbox); otherwise Draft. */
  private async resolveApprovalAwareSubmissionStatus(companyId: number, amount: number) {
    const { path } = await resolveSubmissionApproval(this.prisma, companyId, 'PO', amount);
    return path.length ? PurchaseOrderStatus.FOR_APPROVAL : PurchaseOrderStatus.DRAFT;
  }

  /** Order amount the approval inbox reads: the sum of entry net amounts. */
  private entriesAmount(entries: Array<{ netAmount: Prisma.Decimal.Value }>) {
    return roundMoney(entries.reduce((sum, entry) => sum + Number(entry.netAmount), 0));
  }

  private async resolveBranch(companyId: number, id?: number) {
    const branch = await this.core.findFirstCompanyUnit({ where: { companyId, id, isActive: true } });
    if (!branch) throw new BadRequestException('Select a valid branch for this purchase order.');
    return branch.id;
  }

  private async resolveBranchNames(branchUnitIds: number[]) {
    const uniqueIds = [...new Set(branchUnitIds)];
    if (!uniqueIds.length) return new Map<number, string>();
    const branches = await this.core.findManyCompanyUnits({
      where: { id: { in: uniqueIds } },
      select: { id: true, name: true },
    });
    return new Map(branches.map((b) => [b.id, b.name]));
  }

  private async resolveBranchName(branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({
      where: { id: branchUnitId },
      select: { name: true },
    });
    return branch?.name ?? 'Main Branch';
  }

  private async ensureTransNo(companyId: number, branchUnitId: number, transNo: string, currentId?: bigint) {
    const found = await this.prisma.purchaseOrder.findFirst({
      where: { companyId, branchUnitId, transNo: transNo.trim(), ...(currentId ? { NOT: { id: currentId } } : {}) },
    });
    if (found) throw new ConflictException('Purchase order number already exists for this branch.');
  }
  private async findOrThrow(companyId: number, id: bigint) {
    const row = await this.prisma.purchaseOrder.findFirst({ where: { id, companyId, deletedAt: null }, include: this.include() });
    if (!row) throw new NotFoundException('Purchase order not found.');
    return row;
  }
  private include() {
    return {
      project: true,
      term: true,
      purchaseRequest: true,
      entries: { orderBy: { lineNo: 'asc' } },
    } as const satisfies Prisma.PurchaseOrderInclude;
  }
  private map(r: Prisma.PurchaseOrderGetPayload<{ include: ReturnType<PurchaseOrderService['include']> }>, branchName?: string) {
    return {
      id: r.id.toString(),
      branchUnitId: r.branchUnitId,
      branchName: branchName ?? 'Main Branch',
      partyId: r.partyId.toString(),
      partyCode: r.partyCodeSnapshot,
      partyName: r.partyNameSnapshot,
      purchaseType: normalizePurchaseOrderTypes(r.purchaseType),
      vatInclusiveMode: r.vatInclusive ? 'VAT Inc' : 'VAT Ex',
      transNo: r.transNo,
      temporaryId: r.temporaryId,
      poDate: r.poDate.toISOString(),
      dateNeeded: r.dateNeeded?.toISOString() ?? null,
      address: r.addressSnapshot,
      deliveryAddress: r.deliveryAddress,
      deliveryLocation: r.deliveryLocation,
      partialDelivery: r.partialDelivery,
      emailAddress: r.emailSnapshot,
      contactNo: r.contactNoSnapshot,
      contactPerson: r.contactPersonSnapshot,
      projectResponsibilityCenterId: r.projectId?.toString() ?? null,
      projectCode: r.projectCodeSnapshot,
      projectName: r.projectNameSnapshot,
      termId: r.termId?.toString() ?? null,
      termsOfPayment: r.termNameSnapshot,
      paymentSchedules: normalizePaymentSchedules(r.paymentSchedules),
      purchaseRequestId: r.purchaseRequestId?.toString() ?? null,
      prNo: r.purchaseRequest?.transNo ?? null,
      currency: r.currencyCode,
      exchangeRate: Number(r.exchangeRate),
      remarks: r.remarks,
      status: r.status,
      items: r.entries.map((x) => ({
        id: x.id.toString(),
        purchaseRequestEntryId: x.purchaseRequestEntryId?.toString() ?? null,
        responsibilityCenterId: x.responsibilityCenterId?.toString() ?? null,
        serviceMaintenanceId: x.serviceMaintenanceId?.toString() ?? null,
        itemId: x.itemId,
        itemCode: x.itemCode,
        barcode: x.barcode,
        description: x.description,
        color: x.color,
        brand: x.brand,
        size: x.size,
        model: x.model,
        uom: x.uom,
        lotNo: x.lotNo,
        prQty: Number(x.prQty),
        poQty: Number(x.poQty),
        price: Number(x.price),
        grossAmount: Number(x.grossAmount),
        discountRate: Number(x.discountRate),
        discountAmount: Number(x.discountAmount),
        grossAfterDiscount: Number(x.grossAfterDiscount),
        vatAmount: Number(x.vatAmount),
        vatable: x.vatable,
        vatInclusive: x.vatInclusive,
        atcCode: x.atcCode ?? null,
        ewt: x.ewt ?? null,
        netOfVatAmount: Number(x.netOfVatAmount),
        netAmount: Number(x.netAmount),
        prNo: x.prNoSnapshot,
        canvassNo: x.canvassNoSnapshot,
        responsibilityCenter: x.responsibilityCenterName,
      })),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt?.toISOString() ?? null,
    };
  }
  private partyName(p: Party) {
    return p.partyName || p.tradeName || [p.firstName, p.middleName, p.lastName, p.suffixName].filter(Boolean).join(' ') || p.partyCodeNo;
  }

  private async getAdvanceToSupplierConsumedAmounts(companyId: number, transactionNos: string[]) {
    const consumedAmounts = new Map<string, number>();
    if (transactionNos.length === 0) {
      return consumedAmounts;
    }

    const poByReference = new Map<string, string>();
    for (const transactionNo of transactionNos) {
      poByReference.set(transactionNo, transactionNo);
      poByReference.set(formatPurchaseOrderReference(transactionNo), transactionNo);
    }

    const rows = await this.prisma.advancesToSupplier.groupBy({
      by: ['poReference'],
      where: {
        companyId,
        deletedAt: null,
        poReference: { in: [...poByReference.keys()] },
        status: { in: ActiveAdvanceToSupplierStatuses },
      },
      _sum: { amount: true },
    });

    for (const row of rows) {
      const transactionNo = poByReference.get(row.poReference);
      if (!transactionNo) {
        continue;
      }

      consumedAmounts.set(transactionNo, roundMoney((consumedAmounts.get(transactionNo) ?? 0) + Number(row._sum.amount ?? 0)));
    }

    return consumedAmounts;
  }
}

function normalizePaymentSchedules(value: Prisma.JsonValue | null): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Prisma.JsonObject => item !== null && typeof item === 'object' && !Array.isArray(item));
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatPurchaseOrderReference(transactionNo: string) {
  return `PO:${transactionNo.trim()}`;
}
