import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveDeliveryReceiptDto } from './dto/save-delivery-receipt.dto';
import { UpdateDeliveryReceiptStatusDto } from './dto/update-delivery-receipt-status.dto';
import { assertFirstOrderForReceipt } from '../../sales/sales-flow-fifo';
import { assertReceiptReadyForPosting, assertSalesOrderDeliveryBalance, sumReceiptQuantitiesBySalesOrderLine } from './delivery-receipt-sales-order-balance';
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
    return { receipts: receipts.map((receipt) => this.map(receipt)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { receipt: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async create(user: AuthUser, dto: SaveDeliveryReceiptDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const headerFields = await this.resolveHeaderFields(companyId, branchUnitId, dto.formValues);
    try {
      const receipt = await this.prisma.$transaction(
        async (tx) => {
          await assertSalesOrderDeliveryBalance(tx, { companyId, salesOrderId: headerFields.salesOrderId, formValues: dto.formValues });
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
          const status = await this.resolveSubmissionStatus(tx, companyId, created.salesOrderId);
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
    const receiptId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, receiptId);
    assertNotReversed(existing);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    try {
      const transactionNo = existing.transactionNo;
      const isPosted = existing.status === 'Posted';
      const formValues = { ...dto.formValues, transactionNo, status: isPosted ? 'Posted' : 'Draft' };
      const headerFields = await this.resolveHeaderFields(companyId, branchUnitId, formValues);
      if (isPosted && headerFields.salesOrderId !== existing.salesOrderId) {
        throw new BadRequestException('The Sales Order linked to an approved Delivery Receipt cannot be changed.');
      }
      if (isPosted && headerFields.warehouseId !== existing.warehouseId) {
        throw new BadRequestException('The warehouse of a posted Delivery Receipt cannot be changed.');
      }
      if (isPosted && !isDeepStrictEqual(stockAllocationLines(existing.formValues), stockAllocationLines(formValues))) {
        throw new BadRequestException('Delivered items, quantities, and warehouses cannot be changed after posting.');
      }
      const receipt = await this.prisma.$transaction(
        async (tx) => {
          if (!isPosted) {
            await assertSalesOrderDeliveryBalance(tx, { companyId, salesOrderId: headerFields.salesOrderId, formValues, excludeReceiptId: receiptId });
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
              status: isPosted ? 'Posted' : 'Draft',
              totalQuantity: new Prisma.Decimal(dto.totalQuantity),
              updatedByUserId: user.id,
            },
          });
          const status = isPosted ? 'Posted' : await this.resolveSubmissionStatus(tx, companyId, updated.salesOrderId);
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

        const salesOrderLines = existing.salesOrderId
          ? await tx.salesOrderEntry.findMany({
              where: { salesOrderId: existing.salesOrderId },
              select: { id: true, itemCode: true, uom: true, quantity: true },
            })
          : [];
        const updated = await tx.deliveryReceipt.findFirstOrThrow({ where: { id: receiptId } });
        return {
          receipt: updated,
          restoredQuantities: sumReceiptQuantitiesBySalesOrderLine(existing.formValues, salesOrderLines),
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

  private async resolveSubmissionStatus(tx: Prisma.TransactionClient, companyId: number, salesOrderId: bigint | null) {
    const salesOrder = salesOrderId ? await tx.salesOrder.findFirst({ where: { companyId, id: salesOrderId }, select: { grossAmount: true } }) : null;
    return this.approvalManagement.resolveDeliveryReceiptSubmissionStatus(tx, {
      companyId,
      grossAmount: salesOrder?.grossAmount ?? new Prisma.Decimal(0),
    });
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
    const salesOrder = salesOrderNo
      ? await this.prisma.salesOrder.findFirst({
          where: { companyId, branchUnitId, transactionNo: salesOrderNo, deletedAt: null },
          select: { id: true, transactionNo: true, orderDate: true, status: true },
        })
      : null;
    if (salesOrderNo && !salesOrder) {
      throw new BadRequestException('Select an existing Sales Order from this branch.');
    }
    if (salesOrder && salesOrder.status !== 'Approved') {
      throw new BadRequestException('Approve the linked Sales Order before saving a Delivery Receipt.');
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
      salesOrderNoSnapshot: salesOrder?.transactionNo ?? (salesOrderNo || null),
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

function stockAllocationLines(value: Prisma.JsonValue | Record<string, unknown>) {
  const values = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const lines = Array.isArray(values.lineEntries) ? values.lineEntries : [];
  return lines.map((line) => {
    const entry = typeof line === 'object' && line !== null && !Array.isArray(line) ? line : {};
    return {
      itemId: entry.itemId,
      itemCode: entry.itemCode,
      quantity: entry.quantity,
      uom: entry.uom,
      warehouse: entry.warehouse,
      sourceSalesOrderEntryId: entry.sourceSalesOrderEntryId,
    };
  });
}
