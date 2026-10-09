import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveDeliveryReceiptDto } from './dto/save-delivery-receipt.dto';
import { UpdateDeliveryReceiptStatusDto } from './dto/update-delivery-receipt-status.dto';

@Injectable()
export class DeliveryReceiptService {
  constructor(private readonly prisma: PrismaService) {}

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
    try {
      const receipt = await this.prisma.$transaction(async (tx) => {
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(tx, {
          branchUnitId,
          companyId,
          moduleCode: 'DR',
        });
        const formValues = { ...dto.formValues, transactionNo: temporaryId, status: 'Draft' };
        return tx.deliveryReceipt.create({
          data: {
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            customerName: dto.customerName.trim() || 'Customer',
            deliveryDate: new Date(dto.deliveryDate),
            documentDate: new Date(dto.documentDate),
            formValues: this.toJson(formValues),
            status: 'Draft',
            temporaryId,
            totalQuantity: new Prisma.Decimal(dto.totalQuantity),
            transactionNo: temporaryId,
          },
        });
      });
      return { receipt: this.map(receipt), message: 'Delivery receipt created.' };
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
  }

  async update(user: AuthUser, id: string, dto: SaveDeliveryReceiptDto) {
    const companyId = await this.getCompanyId(user);
    const receiptId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, receiptId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    try {
      const transactionNo = existing.transactionNo;
      const formValues = { ...dto.formValues, transactionNo, status: existing.status };
      const receipt = await this.prisma.deliveryReceipt.update({
        where: { id: receiptId },
        data: {
          branchUnitId,
          customerName: dto.customerName.trim() || 'Customer',
          deliveryDate: new Date(dto.deliveryDate),
          documentDate: new Date(dto.documentDate),
          formValues: this.toJson(formValues),
          totalQuantity: new Prisma.Decimal(dto.totalQuantity),
          updatedByUserId: user.id,
        },
      });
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
    const receipt = await this.prisma.deliveryReceipt.update({
      where: { id: receiptId },
      data: {
        formValues: this.toJson({ ...values, status: dto.status }),
        status: dto.status,
        updatedByUserId: user.id,
      },
    });
    return { receipt: this.map(receipt), message: 'Delivery receipt status updated.' };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const receiptId = parsePositiveBigIntId(id);
    await this.findRecord(companyId, receiptId);
    await this.prisma.deliveryReceipt.update({
      where: { id: receiptId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    return { message: 'Delivery receipt deleted.' };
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
    const receipt = await this.prisma.deliveryReceipt.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!receipt) throw new NotFoundException('Delivery receipt not found.');
    return receipt;
  }

  private toJson(values: Record<string, unknown>) {
    return values as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Delivery Receipt number already exists for this branch.');
    }
    throw error;
  }

  private map(receipt: Prisma.DeliveryReceiptGetPayload<Record<string, never>>) {
    const formValues = receipt.formValues as Record<string, unknown>;
    return {
      ...formValues,
      id: receipt.id.toString(),
      customerCode: typeof formValues.vceCode === 'string' ? formValues.vceCode : '',
      customerName: receipt.customerName,
      deliveryDate: receipt.deliveryDate.toISOString().slice(0, 10),
      documentDate: receipt.documentDate.toISOString().slice(0, 10),
      formValues: { ...formValues, status: receipt.status, transactionNo: receipt.transactionNo },
      referenceNo:
        (typeof formValues.soNo === 'string' && formValues.soNo) ||
        (typeof formValues.poNo === 'string' && formValues.poNo) ||
        (typeof formValues.projectRef === 'string' && formValues.projectRef) ||
        '',
      status: receipt.status,
      temporaryId: receipt.temporaryId,
      totalQuantity: Number(receipt.totalQuantity),
      transactionNo: receipt.transactionNo,
      branchUnitId: receipt.branchUnitId,
    };
  }
}
