import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { withoutAttachmentFileData } from '../../../common/utils/attachment.util';
import { writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveDeliveryReceiptDto } from './dto/save-delivery-receipt.dto';
import { UpdateDeliveryReceiptStatusDto } from './dto/update-delivery-receipt-status.dto';
import { assertFirstOrderForReceipt } from '../../sales/sales-flow-fifo';
import { assertDateWithinNumberNeighbors, isOfficialNumber } from '../../sales/sales-document-number-order';
import {
  assertOnlyNewestSalesOrderPartial,
  assertReceiptLinesTagged,
  assertReceiptReadyForPosting,
  assertSalesOrderDeliveryBalance,
  compareSalesOrders,
  receiptSalesOrderIds,
  sumReceiptQuantitiesBySalesOrderLine,
} from './delivery-receipt-sales-order-balance';
import { ReverseDeliveryReceiptDto } from './dto/reverse-delivery-receipt.dto';

@Injectable()
export class DeliveryReceiptService {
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
    const receipts = await this.prisma.deliveryReceipt.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    });
    return { receipts: receipts.map((receipt) => this.map({ ...receipt, formValues: withoutFileData(receipt.formValues) })) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { receipt: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async create(user: AuthUser, dto: SaveDeliveryReceiptDto) {
    const companyId = await this.getCompanyId(user);
    ensureModuleAction(user, companyId, 'DR', PermissionAction.CREATE, 'You do not have permission to create delivery receipts.');
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const { salesOrderIds, ...headerFields } = await this.resolveHeaderFields(companyId, branchUnitId, dto.formValues);
    try {
      const receipt = await this.prisma.$transaction(
        async (tx) => {
          await this.assertSalesOrderLines(tx, companyId, headerFields.salesOrderId, salesOrderIds, dto.formValues);
          const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: 'DR',
            },
            this.core.numberingReferences(),
          );
          const formValues = { ...dto.formValues, transactionNo: temporaryId, status: 'Draft' };
          const created = await tx.deliveryReceipt.create({
            data: {
              branchUnitId,
              companyId,
              createdByUserId: user.id,
              customerName: dto.customerName.trim() || 'Customer',
              deliveryDate: new Date(dto.deliveryDate),
              documentDate: new Date(dto.documentDate),
              ...headerFields,
              formValues: this.toJson(formValues),
              status: 'Draft',
              temporaryId,
              totalQuantity: new Prisma.Decimal(dto.totalQuantity),
              transactionNo: temporaryId,
            },
          });
          await this.syncSalesOrderLinks(tx, created.id, salesOrderIds);
          const status = await this.resolveSubmissionStatus(tx, companyId, salesOrderIds);
          if (status === created.status) return created;
          const createdFormValues = created.formValues as Record<string, unknown>;
          return tx.deliveryReceipt.update({
            where: { id: created.id },
            data: { status, formValues: this.toJson({ ...createdFormValues, status }) },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      await writeModuleAuditEvent(
        this.core,
        { module: 'Delivery Receipt', entityType: 'DeliveryReceipt' },
        {
          user,
          companyId,
          recordId: receipt.id,
          transNo: receipt.transactionNo,
          action: 'CREATE',
          description: `Delivery Receipt ${receipt.transactionNo} was created.`,
          details: { status: receipt.status },
        },
      );
      return { receipt: this.map(receipt), message: 'Delivery receipt created.' };
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
  }

  async update(user: AuthUser, id: string, dto: SaveDeliveryReceiptDto) {
    const companyId = await this.getCompanyId(user);
    ensureModuleAction(user, companyId, 'DR', PermissionAction.UPDATE, 'You do not have permission to update delivery receipts.');
    const receiptId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, receiptId);
    assertNotReversed(existing);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    try {
      const transactionNo = existing.transactionNo;
      // Editing a posted receipt sends it back to approval; it keeps its official number.
      const isPosted = existing.status === 'Posted';
      const formValues = { ...dto.formValues, transactionNo, status: 'Draft' };
      const { salesOrderIds, ...headerFields } = await this.resolveHeaderFields(companyId, branchUnitId, formValues);
      const receipt = await this.prisma.$transaction(
        async (tx) => {
          await this.assertSalesOrderLines(tx, companyId, headerFields.salesOrderId, salesOrderIds, formValues, receiptId);
          // A numbered DR keeps its number when edited; a changed date must stay between its neighbor numbers.
          if (isOfficialNumber(existing) && existing.documentDate.toISOString().slice(0, 10) !== new Date(dto.documentDate).toISOString().slice(0, 10)) {
            await assertDateWithinNumberNeighbors(tx, {
              kind: 'DR',
              companyId,
              branchUnitId,
              recordId: receiptId,
              transactionNo: existing.transactionNo,
              documentDate: new Date(dto.documentDate),
            });
          }
          const updated = await tx.deliveryReceipt.update({
            where: { id: receiptId },
            data: {
              branchUnitId,
              customerName: dto.customerName.trim() || 'Customer',
              deliveryDate: new Date(dto.deliveryDate),
              documentDate: new Date(dto.documentDate),
              ...headerFields,
              formValues: this.toJson(formValues),
              status: 'Draft',
              ...(isPosted ? { postedAt: null } : {}),
              totalQuantity: new Prisma.Decimal(dto.totalQuantity),
              updatedByUserId: user.id,
            },
          });
          await this.syncSalesOrderLinks(tx, updated.id, salesOrderIds);
          const status = await this.resolveSubmissionStatus(tx, companyId, salesOrderIds);
          if (status === updated.status) return updated;
          const updatedFormValues = updated.formValues as Record<string, unknown>;
          return tx.deliveryReceipt.update({
            where: { id: updated.id },
            data: { status, formValues: this.toJson({ ...updatedFormValues, status }) },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return { receipt: this.map(receipt), message: 'Delivery receipt updated.' };
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateDeliveryReceiptStatusDto) {
    const companyId = await this.getCompanyId(user);
    const receiptId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, receiptId);
    const action = dto.status === 'Cancelled' ? PermissionAction.CANCEL : existing.status === 'Cancelled' ? PermissionAction.UNCANCEL : PermissionAction.UPDATE;
    ensureModuleAction(user, companyId, 'DR', action, `You do not have permission to ${action} delivery receipts.`);
    const values = existing.formValues as Record<string, unknown>;
    assertNotReversed(existing);
    if (existing.status === 'Posted' && dto.status !== 'Posted') {
      // Posted DRs consume SO qty and stock; undoing them must go through the audited, one-time Reverse action.
      throw new BadRequestException('Use Reverse to undo a posted Delivery Receipt.');
    }
    const changeStatus = async (tx: Prisma.TransactionClient) => {
      if (dto.status === 'Posted' && existing.status !== 'Posted') {
        // Accounting-Only DR: delivery quantity controls only, no warehouse/stock check this release.
        await assertReceiptReadyForPosting(tx, companyId, receiptId);
        await assertFirstOrderForReceipt(tx, companyId, receiptId);
      }
      return tx.deliveryReceipt.update({
        where: { id: receiptId },
        data: {
          formValues: this.toJson({ ...values, status: dto.status }),
          status: dto.status,
          ...(dto.status === 'Posted' && existing.status !== 'Posted' ? { postedAt: new Date() } : {}),
          updatedByUserId: user.id,
        },
      });
    };
    const receipt = await this.prisma.$transaction(changeStatus, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { receipt: this.map(receipt), message: 'Delivery receipt status updated.' };
  }

  /**
   * Reverses a posted DR exactly once: Posted -> Cancelled (final). SO delivered qty and stock are
   * computed from Posted DRs only, so the deliverable SO qty and on-hand stock are restored by this change.
   */
  async reverse(user: AuthUser, id: string, dto: ReverseDeliveryReceiptDto) {
    const companyId = await this.getCompanyId(user);
    ensureModuleAction(user, companyId, 'DR', PermissionAction.CANCEL, 'You do not have permission to reverse delivery receipts.');
    const receiptId = parsePositiveBigIntId(id);
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Enter the reason for reversing this Delivery Receipt.');
    const reversedAt = new Date();

    const { receipt, restoredQuantities, salesOrderNo } = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.deliveryReceipt.findFirst({ where: { companyId, id: receiptId, deletedAt: null } });
        if (!existing) throw new NotFoundException('Delivery receipt not found.');
        if (isReversed(existing)) throw new ConflictException(`Delivery Receipt ${existing.transactionNo} was already reversed.`);
        if (existing.status !== 'Posted') throw new BadRequestException('Only a posted Delivery Receipt can be reversed.');

        const invoiceLink = await tx.salesInvoiceDeliveryReceipt.findFirst({
          where: {
            deliveryReceiptId: receiptId,
            salesInvoice: { deletedAt: null, status: { notIn: ['Cancelled', 'CANCELLED', 'Canceled', 'CANCELED'] } },
          },
          select: { salesInvoice: { select: { transactionNo: true } } },
        });
        if (invoiceLink) {
          throw new BadRequestException(`Cancel Sales Invoice ${invoiceLink.salesInvoice.transactionNo} before reversing this Delivery Receipt.`);
        }

        const values = existing.formValues as Record<string, unknown>;
        const reversal = { reason, reversedAt: reversedAt.toISOString(), reversedByUserId: user.id };
        // Conditional update: only one concurrent reversal can move the DR out of Posted.
        const { count } = await tx.deliveryReceipt.updateMany({
          where: { id: receiptId, companyId, status: 'Posted', deletedAt: null },
          data: {
            status: 'Cancelled',
            formValues: this.toJson({ ...values, status: 'Cancelled', reversal }),
            updatedByUserId: user.id,
          },
        });
        if (count !== 1) throw new ConflictException(`Delivery Receipt ${existing.transactionNo} was already reversed.`);

        const restoredQuantities: ReturnType<typeof sumReceiptQuantitiesBySalesOrderLine> = [];
        for (const salesOrderId of receiptSalesOrderIds(existing.formValues, existing.salesOrderId)) {
          const salesOrderLines = await tx.salesOrderEntry.findMany({
            where: { salesOrderId },
            select: { id: true, itemCode: true, uom: true, quantity: true },
          });
          restoredQuantities.push(
            ...sumReceiptQuantitiesBySalesOrderLine(existing.formValues, salesOrderLines, { salesOrderId, headerSalesOrderId: existing.salesOrderId }),
          );
        }
        const updated = await tx.deliveryReceipt.findFirstOrThrow({ where: { id: receiptId } });
        return {
          receipt: updated,
          restoredQuantities,
          salesOrderNo: existing.salesOrderNoSnapshot ?? '',
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await writeModuleAuditEvent(
      this.core,
      { module: 'Delivery Receipt', entityType: 'DeliveryReceipt' },
      {
        user,
        companyId,
        recordId: receipt.id,
        transNo: receipt.transactionNo,
        action: 'REVERSE',
        description: salesOrderNo
          ? `Delivery Receipt ${receipt.transactionNo} was reversed. Deliverable qty restored to Sales Order ${salesOrderNo}.`
          : `Delivery Receipt ${receipt.transactionNo} was reversed.`,
        details: {
          reason,
          previousStatus: 'Posted',
          status: 'Cancelled',
          salesOrderNo: salesOrderNo || null,
          restoredQuantities:
            restoredQuantities.map((line) => `${line.itemCode || line.salesOrderEntryId} ${line.quantity} ${line.uom}`.trim()).join('; ') || null,
          restoredTotalQuantity: restoredQuantities.reduce((total, line) => total + line.quantity, 0),
        },
      },
    );
    return { receipt: this.map(receipt), message: 'Delivery receipt reversed.' };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    ensureModuleAction(user, companyId, 'DR', PermissionAction.CANCEL, 'You do not have permission to delete delivery receipts.');
    const receiptId = parsePositiveBigIntId(id);
    const receipt = await this.findRecord(companyId, receiptId);
    if (receipt.status === 'Posted') throw new BadRequestException('Reverse the posted Delivery Receipt before deleting it.');
    await this.prisma.deliveryReceipt.update({
      where: { id: receiptId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    return { message: 'Delivery receipt deleted.' };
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

  /** Approval amount = total of every Sales Order on the DR. */
  private async resolveSubmissionStatus(tx: Prisma.TransactionClient, companyId: number, salesOrderIds: bigint[]) {
    const salesOrders = salesOrderIds.length
      ? await tx.salesOrder.findMany({ where: { companyId, id: { in: salesOrderIds } }, select: { grossAmount: true } })
      : [];
    return this.approvalManagement.resolveDeliveryReceiptSubmissionStatus(tx, {
      companyId,
      grossAmount: salesOrders.reduce((total, order) => total.plus(order.grossAmount), new Prisma.Decimal(0)),
    });
  }

  /** Per-SO balance, line tags, and the multi-SO rule (only the newest SO on the DR may stay partial). */
  private async assertSalesOrderLines(
    tx: Prisma.TransactionClient,
    companyId: number,
    salesOrderId: bigint | null,
    salesOrderIds: bigint[],
    formValues: Record<string, unknown>,
    excludeReceiptId?: bigint,
  ) {
    assertReceiptLinesTagged(formValues, salesOrderIds);
    await assertSalesOrderDeliveryBalance(tx, { companyId, salesOrderId, formValues, excludeReceiptId });
    await assertOnlyNewestSalesOrderPartial(tx, { companyId, salesOrderId, formValues, excludeReceiptId });
  }

  private async syncSalesOrderLinks(tx: Prisma.TransactionClient, deliveryReceiptId: bigint, salesOrderIds: bigint[]) {
    await tx.deliveryReceiptSalesOrder.deleteMany({ where: { deliveryReceiptId } });
    if (salesOrderIds.length) {
      await tx.deliveryReceiptSalesOrder.createMany({ data: salesOrderIds.map((salesOrderId) => ({ deliveryReceiptId, salesOrderId })) });
    }
  }

  private async resolveHeaderFields(companyId: number, branchUnitId: number, values: Record<string, unknown>) {
    const partyCode = this.readText(values, 'vceCode') || this.readText(values, 'billToCode');
    const projectCode = this.readText(values, 'projectRef');
    const projectName = this.readText(values, 'projectName');
    const salesOrderNo = this.readText(values, 'soNo');
    const warehouseName = this.readText(values, 'branch');
    const termName = this.readText(values, 'terms');
    const responsibilityCenterCode = this.readText(values, 'resCenter');
    const address = this.readText(values, 'address');
    const vehicleTypeValue = this.readText(values, 'vehicleType');

    const party = partyCode
      ? await this.prisma.party.findFirst({
          where: { companyId, partyCodeNo: partyCode, deletedAt: null },
          select: { id: true },
        })
      : null;
    const partyAddress = party?.id && address ? await this.findPartyAddress(party.id, address) : null;
    const project =
      (projectCode
        ? await this.prisma.projectMaintenance.findFirst({
            where: { companyId, projectCode, deletedAt: null },
            select: { id: true, projectCode: true, projectName: true },
          })
        : null) ??
      (projectName
        ? await this.prisma.projectMaintenance.findFirst({
            where: { companyId, projectName, deletedAt: null },
            select: { id: true, projectCode: true, projectName: true },
          })
        : null);
    // A DR can deliver many SOs (soNo = "SO-1, SO-2"). Header salesOrderId = newest SO, the only one allowed to stay partial.
    const salesOrderNos = [
      ...new Set(
        salesOrderNo
          .split(/[,;\r\n]+/)
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    const salesOrders = salesOrderNos.length
      ? await this.prisma.salesOrder.findMany({
          where: { companyId, branchUnitId, transactionNo: { in: salesOrderNos }, deletedAt: null },
          select: { id: true, transactionNo: true, orderDate: true, status: true, customerName: true, formValues: true },
        })
      : [];
    if (salesOrders.length !== salesOrderNos.length) {
      throw new BadRequestException('Select an existing Sales Order from this branch.');
    }
    if (salesOrders.some((order) => order.status !== 'Approved')) {
      throw new BadRequestException('Approve the linked Sales Order before saving a Delivery Receipt.');
    }
    const customerKey = (order: (typeof salesOrders)[number]) => {
      const code = this.readText(order.formValues as Record<string, unknown>, 'partyCode');
      return code ? `code:${code.toLowerCase()}` : `name:${order.customerName.trim().toLowerCase()}`;
    };
    if (new Set(salesOrders.map(customerKey)).size > 1) {
      throw new BadRequestException('All Sales Orders on one Delivery Receipt must belong to the same customer.');
    }
    salesOrders.sort(compareSalesOrders);
    const salesOrder = salesOrders[salesOrders.length - 1] ?? null;
    const unknownLineOrder = receiptSalesOrderIds(values, null).find((id) => !salesOrders.some((order) => order.id === id));
    if (unknownLineOrder) {
      throw new BadRequestException('A Delivery Receipt line refers to a Sales Order that is not listed in SO No.');
    }
    const warehouse = warehouseName
      ? await this.prisma.warehouse.findFirst({
          where: { companyId, deletedAt: null, OR: [{ name: warehouseName }, { code: warehouseName }] },
          select: { id: true, name: true },
        })
      : null;
    const term = termName
      ? await this.prisma.term.findFirst({
          where: { companyId, name: termName, deletedAt: null, dateMode: { not: 'HOUR' } },
          orderBy: { id: 'asc' },
          select: { id: true, name: true },
        })
      : null;
    const responsibilityCenter = responsibilityCenterCode
      ? await this.prisma.responsibilityCenter.findFirst({
          where: {
            companyId,
            deletedAt: null,
            OR: [{ code: responsibilityCenterCode }, { name: responsibilityCenterCode }],
          },
          orderBy: [{ code: 'asc' }],
          select: { id: true, code: true, name: true },
        })
      : null;
    const vehicleType = vehicleTypeValue
      ? await this.prisma.vehicleType.findFirst({
          where: { companyId, deletedAt: null, OR: [{ name: vehicleTypeValue }, { code: vehicleTypeValue }] },
          orderBy: { id: 'asc' },
          select: { id: true, name: true },
        })
      : null;

    const rate = this.readText(values, 'exchangeRate').replace(/,/g, '');
    const exchangeRate = /^\d+(\.\d{1,6})?$/.test(rate) ? new Prisma.Decimal(rate) : new Prisma.Decimal(1);

    return {
      partyId: party?.id ?? null,
      partyAddressId: partyAddress?.id ?? null,
      partyCodeSnapshot: partyCode || null,
      contactPersonSnapshot: this.readText(values, 'contactPerson') || null,
      contactNoSnapshot: this.readText(values, 'contactNo') || null,
      addressSnapshot: address || null,
      projectId: project?.id ?? null,
      projectCodeSnapshot: project?.projectCode ?? (projectCode || null),
      projectNameSnapshot: project?.projectName ?? (projectName || null),
      currencyCode: this.readText(values, 'currency') || 'PHP',
      exchangeRate,
      remarks: this.readText(values, 'remarks') || null,
      salesOrderId: salesOrder?.id ?? null,
      salesOrderIds: salesOrders.map((order) => order.id),
      salesOrderNoSnapshot: salesOrders.length ? salesOrders.map((order) => order.transactionNo).join(', ') : salesOrderNo || null,
      salesOrderDateSnapshot: this.readDate(values, 'soDate') ?? salesOrder?.orderDate ?? null,
      plNo: this.readText(values, 'plNo') || null,
      warehouseId: warehouse?.id ?? null,
      warehouseNameSnapshot: warehouse?.name ?? (warehouseName || null),
      termId: term?.id ?? null,
      termsSnapshot: term?.name ?? (termName || null),
      dueDate: this.readDate(values, 'dueDate'),
      driverName: this.readText(values, 'driverName') || null,
      plateNo: this.readText(values, 'plateNo') || null,
      vehicleTypeId: vehicleType?.id ?? null,
      vehicleTypeSnapshot: vehicleType?.name ?? (vehicleTypeValue || null),
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      responsibilityCenterCodeSnapshot: responsibilityCenter?.code ?? (responsibilityCenterCode || null),
      responsibilityCenterSnapshot: responsibilityCenter?.name ?? null,
    };
  }

  private async findPartyAddress(partyId: bigint, addressValue: string) {
    const addresses = await this.prisma.partyAddress.findMany({
      where: { partyId },
      select: {
        id: true,
        addressLine1: true,
        addressLine2: true,
        barangay: true,
        cityMunicipality: true,
        province: true,
        region: true,
      },
    });
    const normalize = (value: string) => value.toLocaleLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();
    return (
      addresses.find((candidate) => {
        const formattedAddress = [
          candidate.addressLine1,
          candidate.addressLine2,
          candidate.barangay,
          candidate.cityMunicipality,
          candidate.province,
          candidate.region,
        ]
          .map((part) => part?.trim() ?? '')
          .filter(Boolean)
          .join(', ');
        return normalize(formattedAddress) === normalize(addressValue);
      }) ?? null
    );
  }

  private readText(values: Record<string, unknown>, key: string) {
    const value = values[key];
    return typeof value === 'string' ? value.trim() : '';
  }

  private readDate(values: Record<string, unknown>, key: string) {
    const value = this.readText(values, key);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private async findRecord(companyId: number, id: bigint) {
    const receipt = await this.prisma.deliveryReceipt.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!receipt) throw new NotFoundException('Delivery receipt not found.');
    return receipt;
  }

  private toJson(values: Record<string, unknown>) {
    return values as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      throw new ConflictException('Delivery Receipt changed while saving. Please retry.');
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Delivery Receipt number already exists for this branch.');
    }
    throw error;
  }

  private map(receipt: Prisma.DeliveryReceiptGetPayload<Record<string, never>>) {
    const formValues = receipt.formValues as Record<string, unknown>;
    const normalizedFormValues = {
      ...formValues,
      vceCode: receipt.partyCodeSnapshot ?? formValues.vceCode,
      vceName: receipt.customerName || formValues.vceName,
      contactPerson: receipt.contactPersonSnapshot ?? formValues.contactPerson,
      contactNo: receipt.contactNoSnapshot ?? formValues.contactNo,
      address: receipt.addressSnapshot ?? formValues.address,
      projectRef: receipt.projectCodeSnapshot ?? formValues.projectRef,
      projectName: receipt.projectNameSnapshot ?? formValues.projectName,
      currency: receipt.currencyCode || formValues.currency,
      exchangeRate: receipt.exchangeRate.toString(),
      remarks: receipt.remarks ?? formValues.remarks,
      soNo: receipt.salesOrderNoSnapshot ?? formValues.soNo,
      soDate: receipt.salesOrderDateSnapshot?.toISOString().slice(0, 10) ?? formValues.soDate,
      plNo: receipt.plNo ?? formValues.plNo,
      branch: receipt.warehouseNameSnapshot ?? formValues.branch,
      terms: receipt.termsSnapshot ?? formValues.terms,
      dueDate: receipt.dueDate?.toISOString().slice(0, 10) ?? formValues.dueDate,
      driverName: receipt.driverName ?? formValues.driverName,
      plateNo: receipt.plateNo ?? formValues.plateNo,
      vehicleType: receipt.vehicleTypeSnapshot ?? formValues.vehicleType ?? '',
      resCenter: receipt.responsibilityCenterCodeSnapshot ?? formValues.resCenter,
    };
    return {
      ...normalizedFormValues,
      id: receipt.id.toString(),
      customerCode: typeof normalizedFormValues.vceCode === 'string' ? normalizedFormValues.vceCode : '',
      customerName: receipt.customerName,
      deliveryDate: receipt.deliveryDate.toISOString().slice(0, 10),
      documentDate: receipt.documentDate.toISOString().slice(0, 10),
      formValues: { ...normalizedFormValues, status: receipt.status, transactionNo: receipt.transactionNo },
      referenceNo:
        (typeof formValues.soNo === 'string' && formValues.soNo) ||
        (typeof formValues.poNo === 'string' && formValues.poNo) ||
        (typeof formValues.projectRef === 'string' && formValues.projectRef) ||
        '',
      status: receipt.status,
      postedAt: receipt.postedAt?.toISOString() ?? null,
      temporaryId: receipt.temporaryId,
      totalQuantity: Number(receipt.totalQuantity),
      transactionNo: receipt.transactionNo,
      branchUnitId: receipt.branchUnitId,
    };
  }
}

/** Lists keep attachment names and sizes only; the files themselves load with the single record. */
function withoutFileData(formValues: Prisma.JsonValue): Prisma.JsonValue {
  if (typeof formValues !== 'object' || formValues === null || Array.isArray(formValues)) return formValues;
  const result = { ...formValues };
  for (const field of ['attachments', 'proofOfDelivery']) {
    const files = result[field];
    if (files !== undefined) result[field] = withoutAttachmentFileData(files);
  }
  return result;
}

function isReversed(receipt: { status: string; formValues: Prisma.JsonValue }) {
  const values = receipt.formValues;
  return (
    receipt.status === 'Cancelled' &&
    typeof values === 'object' &&
    values !== null &&
    !Array.isArray(values) &&
    typeof values.reversal === 'object' &&
    values.reversal !== null
  );
}

function assertNotReversed(receipt: { status: string; formValues: Prisma.JsonValue }) {
  if (isReversed(receipt)) throw new BadRequestException('A reversed Delivery Receipt cannot be changed.');
}
