import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveSalesOrderDto } from './dto/save-sales-order.dto';

@Injectable()
export class SalesOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvalManagement: ApprovalManagementService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = await this.getCompanyId(user);
    const orders = await this.prisma.salesOrder.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
    });
    return { orders: orders.map((order) => this.map(order)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { order: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async create(user: AuthUser, dto: SaveSalesOrderDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    try {
      const order = await this.prisma.$transaction(async (tx) => {
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(tx, {
          branchUnitId,
          companyId,
          moduleCode: 'SO',
        });
        const created = await tx.salesOrder.create({
          data: {
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            customerName: dto.customerName.trim() || 'Customer',
            formValues: this.toJson(dto.formValues),
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            orderDate: new Date(dto.orderDate),
            status: 'DRAFT',
            temporaryId,
            transactionNo: temporaryId,
          },
        });
        const status = await this.approvalManagement.resolveSalesOrderSubmissionStatus(tx, created);
        return status === created.status ? created : tx.salesOrder.update({ where: { id: created.id }, data: { status } });
      });
      return { order: this.map(order), message: 'Sales order created.' };
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
  }

  async update(user: AuthUser, id: string, dto: SaveSalesOrderDto) {
    const companyId = await this.getCompanyId(user);
    const orderId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, orderId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    try {
      const order = await this.prisma.$transaction(async (tx) => {
        const temporaryId =
          existing.temporaryId ??
          (await generateTemporaryTransactionNumberForCompanyBranch(tx, {
            branchUnitId,
            companyId,
            moduleCode: 'SO',
          }));
        const updated = await tx.salesOrder.update({
          where: { id: orderId },
          data: {
            branchUnitId,
            customerName: dto.customerName.trim() || 'Customer',
            formValues: this.toJson(dto.formValues),
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            orderDate: new Date(dto.orderDate),
            status: 'DRAFT',
            temporaryId,
            transactionNo: temporaryId,
            updatedByUserId: user.id,
          },
        });
        const status = await this.approvalManagement.resolveSalesOrderSubmissionStatus(tx, updated);
        return status === updated.status ? updated : tx.salesOrder.update({ where: { id: updated.id }, data: { status } });
      });
      return { order: this.map(order), message: 'Sales order updated.' };
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const orderId = parsePositiveBigIntId(id);
    await this.findRecord(companyId, orderId);
    await this.prisma.salesOrder.update({
      where: { id: orderId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    return { message: 'Sales order deleted.' };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    return companyId;
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.prisma.companyUnit.findFirst({
      where: { id: branchUnitId, companyId, isActive: true },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select a valid active branch.');
    return branch.id;
  }

  private async findRecord(companyId: number, id: bigint) {
    const order = await this.prisma.salesOrder.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!order) throw new NotFoundException('Sales order not found.');
    return order;
  }

  private toJson(values: Record<string, unknown>) {
    return values as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Sales Order number already exists for this branch.');
    }
    throw error;
  }

  private map(order: Prisma.SalesOrderGetPayload<Record<string, never>>) {
    const values = order.formValues as Record<string, unknown>;
    return {
      ...values,
      id: order.id.toString(),
      transNo: order.transactionNo,
      partyName: order.customerName,
      prDate: order.orderDate.toISOString().slice(0, 10),
      status: mapSalesOrderStatus(order.status),
      temporaryId: order.temporaryId,
      branchUnitId: order.branchUnitId,
      items: Array.isArray(values.items) ? values.items : [],
    };
  }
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
