import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveSalesInvoiceDto } from './dto/save-sales-invoice.dto';
import { assertSalesInvoiceReceiptBalance } from './sales-invoice-receipt-balance';
import { assertFirstReceiptForInvoice } from '../sales-flow-fifo';

const SalesInvoiceStatuses = new Set(['Active', 'Posted', 'Cancelled', 'Closed', 'Disapproved', 'Draft', 'Pending']);

@Injectable()
export class SalesInvoiceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = await this.getCompanyId(user);
    const rows = await this.prisma.salesInvoice.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    });
    return { invoices: rows.map((row) => this.map(row)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { invoice: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async create(user: AuthUser, dto: SaveSalesInvoiceDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    this.validateStatus(dto.status);
    const record = await this.prisma.$transaction(
      async (tx) => {
        const deliveryReceipts = await this.validateReferencedDeliveryReceipts(tx, companyId, branchUnitId, dto.formValues);
        const headerReferences = await this.resolveHeaderReferences(tx, companyId, dto.formValues);
        const temporaryNumber = await generateTemporaryTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: 'SI',
          },
          this.core.numberingReferences(),
        );
        const formValues = {
          ...dto.formValues,
          invoiceNo: temporaryNumber,
          transNo: temporaryNumber,
        } as Prisma.InputJsonValue;
        const created = await tx.salesInvoice.create({
          data: {
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            customerName: dto.customerName.trim(),
            ...headerReferences,
            dueDate: new Date(dto.dueDate),
            formValues,
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            invoiceDate: new Date(dto.invoiceDate),
            status: dto.status,
            ...(dto.status === 'Posted' ? { approvedAt: new Date() } : {}),
            transactionNo: temporaryNumber,
            attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
          },
        });
        if (deliveryReceipts.length > 0) {
          await tx.salesInvoiceDeliveryReceipt.createMany({
            data: deliveryReceipts.map((receipt) => ({ deliveryReceiptId: receipt.id, salesInvoiceId: created.id })),
            skipDuplicates: true,
          });
        }
        if (dto.status === 'Posted') {
          await assertSalesInvoiceReceiptBalance(tx, companyId, created.id);
          await assertFirstReceiptForInvoice(tx, companyId, created.id);
        }
        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.writeAudit(user, companyId, record.id, record.transactionNo, 'CREATE', `${record.transactionNo} was created.`, record.status);
    return { invoice: this.map(record), message: 'Sales invoice created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesInvoiceDto) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    this.validateStatus(dto.status);
    const status = existing.status === 'Approved' || existing.status === 'Posted' ? existing.status : dto.status;
    if (
      (existing.status === 'Approved' || existing.status === 'Posted' || existing.status === 'Closed') &&
      !isDeepStrictEqual(this.receiptAllocations(existing.formValues), this.receiptAllocations(dto.formValues))
    ) {
      throw new BadRequestException('Delivery Receipt references and invoiced quantities cannot change after approval.');
    }
    const record = await this.prisma.$transaction(
      async (tx) => {
        const deliveryReceipts = await this.validateReferencedDeliveryReceipts(tx, companyId, branchUnitId, dto.formValues);
        const headerReferences = await this.resolveHeaderReferences(tx, companyId, dto.formValues);
        const saved = await tx.salesInvoice.update({
          where: { id: recordId },
          data: {
            branchUnitId,
            customerName: dto.customerName.trim(),
            ...headerReferences,
            dueDate: new Date(dto.dueDate),
            formValues: { ...dto.formValues, invoiceNo: existing.transactionNo, transNo: existing.transactionNo, status },
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            invoiceDate: new Date(dto.invoiceDate),
            status,
            ...(status === 'Posted' && existing.status !== 'Posted' ? { approvedAt: new Date() } : {}),
            transactionNo: existing.transactionNo,
            attachments: (dto.attachments ?? existing.attachments) as Prisma.InputJsonValue,
            updatedByUserId: user.id,
          },
        });
        await tx.salesInvoiceDeliveryReceipt.deleteMany({ where: { salesInvoiceId: saved.id } });
        if (deliveryReceipts.length > 0) {
          await tx.salesInvoiceDeliveryReceipt.createMany({
            data: deliveryReceipts.map((receipt) => ({ deliveryReceiptId: receipt.id, salesInvoiceId: saved.id })),
            skipDuplicates: true,
          });
        }
        if (status === 'Approved' || status === 'Posted') {
          await assertSalesInvoiceReceiptBalance(tx, companyId, saved.id);
          await assertFirstReceiptForInvoice(tx, companyId, saved.id);
        }
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.writeAudit(user, companyId, record.id, record.transactionNo, 'UPDATE', `${record.transactionNo} was updated.`, record.status);
    return { invoice: this.map(record), message: 'Sales invoice updated.' };
  }

  async updateStatus(user: AuthUser, id: string, status: string) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    this.validateStatus(status);
    const saved = await this.prisma.$transaction(
      async (tx) => {
        if (status === 'Active' || status === 'Posted') {
          await this.validateReferencedDeliveryReceipts(tx, companyId, existing.branchUnitId, existing.formValues as Record<string, unknown>);
        }
        if (status === 'Posted') {
          await assertSalesInvoiceReceiptBalance(tx, companyId, recordId);
          await assertFirstReceiptForInvoice(tx, companyId, recordId);
        }
        return tx.salesInvoice.update({
          where: { id: recordId },
          data: {
            formValues: { ...(existing.formValues as Record<string, unknown>), status },
            status,
            ...(status === 'Posted' && existing.status !== 'Posted' ? { approvedAt: new Date() } : {}),
            updatedByUserId: user.id,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.writeAudit(
      user,
      companyId,
      saved.id,
      saved.transactionNo,
      'STATUS_CHANGE',
      `${saved.transactionNo} status changed from ${existing.status} to ${status}.`,
      status,
    );
    return { invoice: this.map(saved), message: 'Sales invoice status updated.' };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: {
        companyId,
        moduleScope: { in: ['SI', 'SALE'] },
        OR: [{ referenceNo: `SALE-${record.id.toString()}` }, { referenceNo: record.transactionNo }],
      },
      include: { approvers: { orderBy: { sequence: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const approverUserIds = approval?.approvers.map((item) => item.userId).filter((uid): uid is number => typeof uid === 'number') ?? [];
    const userMap = await this.core.auditUserNames(approverUserIds);
    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt: approval?.createdAt.toISOString() ?? null,
        status: record.status,
        postedAt: record.status === 'Posted' ? record.updatedAt.toISOString() : null,
        disapprovedAt: record.status === 'Disapproved' ? record.updatedAt.toISOString() : null,
        approvers:
          approval?.approvers.map((item) => ({
            name: (item.userId ? userMap.get(item.userId) : null) ?? 'Unknown user',
            sequence: item.sequence,
            status: item.status,
            approvedAt: item.approvedAt?.toISOString() ?? null,
            remarks: item.remarks,
          })) ?? [],
      },
    };
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const events = await this.core.findManyAuditLogs({
      where: { companyId, entityType: 'SalesInvoice', entityId: record.id.toString() },
      orderBy: { createdAt: 'desc' },
    });
    const actorUserIds = events.map((e) => e.actorUserId).filter((uid): uid is number => typeof uid === 'number');
    const userMap = await this.core.auditUserNames(actorUserIds);
    return {
      events: events.map((event) => ({
        action: event.action,
        description: this.getDescription(event.metadata) ?? event.action,
        actorName: (event.actorUserId ? userMap.get(event.actorUserId) : null) ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select a valid active branch.');
    return branch.id;
  }

  private async findRecord(companyId: number, id: bigint) {
    const record = await this.prisma.salesInvoice.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!record) throw new NotFoundException('Sales invoice not found.');
    return record;
  }

  private validateStatus(status: string) {
    if (!SalesInvoiceStatuses.has(status)) throw new BadRequestException('Select a valid sales invoice status.');
  }

  private receiptAllocations(value: unknown) {
    const values = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const references =
      typeof values.drNo === 'string'
        ? values.drNo
            .split(/[,;\r\n]+/)
            .map((item) => item.trim())
            .filter(Boolean)
            .sort()
        : [];
    const items = Array.isArray(values.lineItems) ? values.lineItems : [];
    const lines = items
      .flatMap((raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
        const item = raw as Record<string, unknown>;
        const refNo = typeof item.refNo === 'string' ? item.refNo.trim() : '';
        if (!references.includes(refNo)) return [];
        return [
          { refNo, sourceId: item.sourceDeliveryReceiptLineId ?? '', itemCode: item.itemCode ?? '', uom: item.uom ?? '', quantity: Number(item.quantity) },
        ];
      })
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return { references, lines };
  }

  private async validateReferencedDeliveryReceipts(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, formValues: Record<string, unknown>) {
    const deliveryReceiptNumbers =
      typeof formValues.drNo === 'string'
        ? Array.from(
            new Set(
              formValues.drNo
                .split(/[,;\r\n]+/)
                .map((value) => value.trim())
                .filter(Boolean),
            ),
          )
        : [];
    if (deliveryReceiptNumbers.length === 0) return [];

    const receipts = await tx.deliveryReceipt.findMany({
      where: {
        branchUnitId,
        companyId,
        deletedAt: null,
        transactionNo: { in: deliveryReceiptNumbers },
      },
      select: { id: true, status: true, transactionNo: true },
    });
    const postedNumbers = new Set(receipts.filter((receipt) => receipt.status === 'Posted').map((receipt) => receipt.transactionNo));
    const unapprovedNumbers = deliveryReceiptNumbers.filter((transactionNo) => !postedNumbers.has(transactionNo));
    if (unapprovedNumbers.length > 0) {
      throw new BadRequestException(
        `Approve the Delivery Receipt${unapprovedNumbers.length > 1 ? 's' : ''} before proceeding to Sales Invoice: ${unapprovedNumbers.join(', ')}.`,
      );
    }
    return receipts;
  }

  private async resolveHeaderReferences(tx: Prisma.TransactionClient, companyId: number, formValues: Record<string, unknown>) {
    const partyCode = this.getText(formValues, 'vceCode') || this.getText(formValues, 'billToCode');
    const address = this.getText(formValues, 'address');
    const party = partyCode ? await tx.party.findFirst({ where: { companyId, partyCodeNo: partyCode, deletedAt: null }, select: { id: true } }) : null;

    let partyAddressId: bigint | null = null;
    if (party && address) {
      const addresses = await tx.partyAddress.findMany({
        where: { partyId: party.id },
        select: {
          id: true,
          addressLine1: true,
          addressLine2: true,
          barangay: true,
          cityMunicipality: true,
          province: true,
          region: true,
          isBilling: true,
          isDefault: true,
        },
      });
      const normalizedAddress = this.normalizeAddress(address);
      const match = addresses
        .filter(
          (item) =>
            this.normalizeAddress(
              [item.addressLine1, item.addressLine2, item.barangay, item.cityMunicipality, item.province, item.region].filter(Boolean).join(', '),
            ) === normalizedAddress,
        )
        .sort((left, right) => Number(right.isBilling) - Number(left.isBilling) || Number(right.isDefault) - Number(left.isDefault))[0];
      partyAddressId = match?.id ?? null;
    }

    const projectCode = this.getText(formValues, 'projectRef');
    const projectName = this.getText(formValues, 'projectName');
    const project = projectCode
      ? await tx.projectMaintenance.findFirst({ where: { companyId, projectCode, deletedAt: null }, select: { id: true } })
      : projectName
        ? await tx.projectMaintenance.findFirst({ where: { companyId, projectName, deletedAt: null }, select: { id: true } })
        : null;

    const termName = this.getText(formValues, 'terms');
    const term = termName
      ? await tx.term.findFirst({ where: { companyId, name: termName, deletedAt: null, dateMode: { not: 'HOUR' } }, select: { id: true } })
      : null;

    const responsibilityCenterCode = this.getText(formValues, 'resCenter');
    const responsibilityCenter = responsibilityCenterCode
      ? await tx.responsibilityCenter.findFirst({
          where: { companyId, OR: [{ code: responsibilityCenterCode }, { name: responsibilityCenterCode }], deletedAt: null },
          orderBy: { code: 'asc' },
          select: { id: true },
        })
      : null;

    const exchangeRateValue = this.getText(formValues, 'exchangeRate');
    const exchangeRate = /^\d+(\.\d+)?$/.test(exchangeRateValue) && Number(exchangeRateValue) > 0 ? exchangeRateValue : '1';

    return {
      partyId: party?.id ?? null,
      partyAddressId,
      contactPersonSnapshot: this.getText(formValues, 'contactPerson').slice(0, 255) || null,
      contactNoSnapshot: this.getText(formValues, 'contactNo').slice(0, 40) || null,
      addressSnapshot: address.slice(0, 500) || null,
      projectId: project?.id ?? null,
      termId: term?.id ?? null,
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      currencyCode: (this.getText(formValues, 'currency') || 'PHP').slice(0, 10),
      exchangeRate: new Prisma.Decimal(exchangeRate),
      salesPersonnel: this.getText(formValues, 'salesPersonnel').slice(0, 255) || null,
      remarks: this.getText(formValues, 'remarks').slice(0, 500) || null,
    };
  }

  private getText(values: Record<string, unknown>, key: string) {
    const value = values[key];
    return typeof value === 'string' ? value.trim() : '';
  }

  private normalizeAddress(value: string) {
    return value
      .toLocaleLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*/g, ', ')
      .trim();
  }

  private async writeAudit(user: AuthUser, companyId: number, id: bigint, transactionNo: string, action: string, description: string, status: string) {
    await this.core.createAuditLog({
      data: {
        actorUserId: user.id,
        companyId,
        action,
        entityType: 'SalesInvoice',
        entityId: id.toString(),
        metadata: { description, module: 'Sales Invoice', referenceNo: transactionNo, status },
      },
    });
  }

  private map(record: Prisma.SalesInvoiceGetPayload<Record<string, never>>) {
    const values = {
      ...(record.formValues as Record<string, unknown>),
      address: record.addressSnapshot ?? (record.formValues as Record<string, unknown>).address ?? '',
      contactPerson: record.contactPersonSnapshot ?? (record.formValues as Record<string, unknown>).contactPerson ?? '',
      contactNo: record.contactNoSnapshot ?? (record.formValues as Record<string, unknown>).contactNo ?? '',
      currency: record.currencyCode ?? 'PHP',
      exchangeRate: record.exchangeRate?.toString() ?? '1',
      salesPersonnel: record.salesPersonnel ?? (record.formValues as Record<string, unknown>).salesPersonnel ?? '',
      remarks: record.remarks ?? (record.formValues as Record<string, unknown>).remarks ?? '',
      invoiceNo: record.transactionNo,
      transNo: record.transactionNo,
    };
    return {
      ...values,
      id: record.id.toString(),
      transactionNo: record.transactionNo,
      customerName: record.customerName,
      invoiceDate: record.invoiceDate.toISOString(),
      dueDate: record.dueDate.toISOString(),
      grossAmount: Number(record.grossAmount),
      status: record.status,
      approvedAt: record.approvedAt?.toISOString() ?? null,
      formValues: values,
      attachments: record.attachments,
    };
  }

  private getDescription(metadata: Prisma.JsonValue | null) {
    if (metadata && !Array.isArray(metadata) && typeof metadata === 'object' && 'description' in metadata && typeof metadata.description === 'string') {
      return metadata.description;
    }
    return null;
  }
}
