import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { SaveSalesInvoiceDto } from './dto/save-sales-invoice.dto';

const SalesInvoiceStatuses = new Set(['Active', 'Approved', 'Cancelled', 'Closed', 'Disapproved', 'Draft', 'Pending']);

@Injectable()
export class SalesInvoiceService {
  constructor(private readonly prisma: PrismaService) {}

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
    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.salesInvoice.create({
        data: {
          branchUnitId,
          companyId,
          createdByUserId: user.id,
          customerName: dto.customerName.trim(),
          dueDate: new Date(dto.dueDate),
          formValues: dto.formValues as Prisma.InputJsonValue,
          grossAmount: new Prisma.Decimal(dto.grossAmount),
          invoiceDate: new Date(dto.invoiceDate),
          status: dto.status,
          transactionNo: dto.transactionNo.trim(),
          attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
        },
      });
      await this.writeAudit(tx, user, companyId, created.id, created.transactionNo, 'CREATE', `${created.transactionNo} was created.`, created.status);
      return created;
    });
    return { invoice: this.map(record), message: 'Sales invoice created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesInvoiceDto) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    this.validateStatus(dto.status);
    const record = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.salesInvoice.update({
        where: { id: recordId },
        data: {
          branchUnitId,
          customerName: dto.customerName.trim(),
          dueDate: new Date(dto.dueDate),
          formValues: dto.formValues as Prisma.InputJsonValue,
          grossAmount: new Prisma.Decimal(dto.grossAmount),
          invoiceDate: new Date(dto.invoiceDate),
          status: dto.status,
          transactionNo: dto.transactionNo.trim(),
          attachments: (dto.attachments ?? existing.attachments) as Prisma.InputJsonValue,
          updatedByUserId: user.id,
        },
      });
      await this.writeAudit(tx, user, companyId, saved.id, saved.transactionNo, 'UPDATE', `${saved.transactionNo} was updated.`, saved.status);
      return saved;
    });
    return { invoice: this.map(record), message: 'Sales invoice updated.' };
  }

  async updateStatus(user: AuthUser, id: string, status: string) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    this.validateStatus(status);
    const saved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.salesInvoice.update({ where: { id: recordId }, data: { status, updatedByUserId: user.id } });
      await this.writeAudit(
        tx,
        user,
        companyId,
        updated.id,
        updated.transactionNo,
        'STATUS_CHANGE',
        `${updated.transactionNo} status changed from ${existing.status} to ${status}.`,
        status,
      );
      return updated;
    });
    return { invoice: this.map(saved), message: 'Sales invoice status updated.' };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: { companyId, moduleScope: 'SALE', referenceNo: record.transactionNo },
      include: { approvers: { include: { user: { select: { name: true } } }, orderBy: { sequence: 'asc' } } },
    });
    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt: approval?.createdAt.toISOString() ?? null,
        status: record.status,
        postedAt: record.status === 'Approved' ? record.updatedAt.toISOString() : null,
        disapprovedAt: record.status === 'Disapproved' ? record.updatedAt.toISOString() : null,
        approvers:
          approval?.approvers.map((item) => ({
            name: item.user.name,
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
    const events = await this.prisma.auditLog.findMany({
      where: { companyId, entityType: 'SalesInvoice', entityId: record.id.toString() },
      include: { actorUser: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      events: events.map((event) => ({
        action: event.action,
        description: this.getDescription(event.metadata) ?? event.action,
        actorName: event.actorUser?.name ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    return companyId;
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.prisma.companyUnit.findFirst({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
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

  private async writeAudit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    companyId: number,
    id: bigint,
    transactionNo: string,
    action: string,
    description: string,
    status: string,
  ) {
    await tx.auditLog.create({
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
    const values = record.formValues as Record<string, unknown>;
    return {
      ...values,
      id: record.id.toString(),
      transactionNo: record.transactionNo,
      customerName: record.customerName,
      invoiceDate: record.invoiceDate.toISOString(),
      dueDate: record.dueDate.toISOString(),
      grossAmount: Number(record.grossAmount),
      status: record.status,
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
