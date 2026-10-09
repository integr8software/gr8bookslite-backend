import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveSalesQuotationDto } from './dto/save-sales-quotation.dto';

@Injectable()
export class SalesQuotationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvalManagement: ApprovalManagementService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = await this.getCompanyId(user);
    const quotations = await this.prisma.salesQuotation.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ quotationDate: 'desc' }, { id: 'desc' }],
    });
    return { quotations: quotations.map((quotation) => this.map(quotation)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { quotation: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  async create(user: AuthUser, dto: SaveSalesQuotationDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const formValues = this.toJson(dto.formValues);
    let quotation: Prisma.SalesQuotationGetPayload<Record<string, never>>;
    try {
      quotation = await this.prisma.$transaction(async (tx) => {
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(tx, {
          branchUnitId,
          companyId,
          moduleCode: 'SQ',
        });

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

        return status === created.status ? created : tx.salesQuotation.update({ where: { id: created.id }, data: { status } });
      });
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    return { quotation: this.map(quotation), message: 'Sales quotation created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesQuotationDto) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, quotationId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    let quotation: Prisma.SalesQuotationGetPayload<Record<string, never>>;
    try {
      quotation = await this.prisma.$transaction(async (tx) => {
        const temporaryId =
          existing.temporaryId ??
          (await generateTemporaryTransactionNumberForCompanyBranch(tx, {
            branchUnitId,
            companyId,
            moduleCode: 'SQ',
          }));

        const updated = await tx.salesQuotation.update({
          where: { id: quotationId },
          data: {
            branchUnitId,
            customerName: dto.customerName.trim(),
            formValues: this.toJson(dto.formValues),
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            quotationDate: new Date(dto.quotationDate),
            status: 'DRAFT',
            temporaryId,
            transactionNo: temporaryId,
            updatedByUserId: user.id,
          },
        });
        const status = await this.approvalManagement.resolveSalesQuotationSubmissionStatus(tx, updated);

        return status === updated.status ? updated : tx.salesQuotation.update({ where: { id: updated.id }, data: { status } });
      });
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    return { quotation: this.map(quotation), message: 'Sales quotation updated.' };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    await this.findRecord(companyId, quotationId);
    await this.prisma.salesQuotation.update({
      where: { id: quotationId },
      data: { deletedAt: new Date(), updatedByUserId: user.id },
    });
    return { message: 'Sales quotation deleted.' };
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
    const quotation = await this.prisma.salesQuotation.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!quotation) throw new NotFoundException('Sales quotation not found.');
    return quotation;
  }

  private toJson(values: Record<string, unknown>) {
    return values as Prisma.InputJsonValue;
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Sales Quotation number already exists for this branch.');
    }
    throw error;
  }

  private map(quotation: Prisma.SalesQuotationGetPayload<Record<string, never>>) {
    const values = quotation.formValues as Record<string, unknown>;
    return {
      ...values,
      id: quotation.id.toString(),
      transNo: quotation.transactionNo,
      partyName: quotation.customerName,
      prDate: quotation.quotationDate.toISOString().slice(0, 10),
      status: mapSalesQuotationStatus(quotation.status),
      temporaryId: quotation.temporaryId,
      branchUnitId: quotation.branchUnitId,
      items: Array.isArray(values.items) ? values.items : [],
    };
  }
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
