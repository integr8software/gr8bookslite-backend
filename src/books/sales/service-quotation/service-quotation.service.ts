import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getApprovalHistory, getAuditTrail, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveServiceQuotationDto } from './dto/save-service-quotation.dto';

@Injectable()
export class ServiceQuotationService {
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
    const quotations = await this.prisma.serviceQuotation.findMany({
      where: { companyId, deletedAt: null },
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
    return getApprovalHistory(this.prisma, { companyId, moduleScope: 'SQS', referenceNo: record.transactionNo, record }, this.core);
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const result = await getAuditTrail(this.core, { companyId, entityType: 'ServiceQuotation', entityId: record.id, take: 20 });
    return {
      events: result.events.map((event) => ({ action: event.action, description: event.description, actorName: event.actorName, timestamp: event.createdAt })),
      total: result.total,
    };
  }

  async create(user: AuthUser, dto: SaveServiceQuotationDto) {
    const companyId = await this.getCompanyId(user);
    this.assertLinesHaveService(dto);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    let quotation: Prisma.ServiceQuotationGetPayload<object>;
    try {
      quotation = await this.prisma.$transaction(async (tx) => {
        const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
          tx,
          { branchUnitId, companyId, moduleCode: 'SQS' },
          this.core.numberingReferences(),
        );
        const created = await tx.serviceQuotation.create({
          data: {
            branchUnitId,
            companyId,
            createdByUserId: user.id,
            customerName: dto.customerName.trim(),
            formValues: dto.formValues as Prisma.InputJsonValue,
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            quotationDate: new Date(dto.quotationDate),
            status: 'DRAFT',
            temporaryId,
            transactionNo: temporaryId,
          },
        });
        const status = await this.approvalManagement.resolveServiceQuotationSubmissionStatus(tx, created);
        return status === created.status ? created : tx.serviceQuotation.update({ where: { id: created.id }, data: { status } });
      });
    } catch (error) {
      this.throwIfDuplicateTransactionNumber(error);
    }
    await writeModuleAuditEvent(
      this.core,
      { module: 'Service Quotation', entityType: 'ServiceQuotation' },
      {
        user,
        companyId,
        recordId: quotation.id,
        transNo: quotation.transactionNo,
        action: 'CREATE',
        description: `Service Quotation ${quotation.transactionNo} was created.`,
        details: { status: quotation.status },
      },
    );
    return { quotation: this.map(quotation), message: 'Service quotation created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveServiceQuotationDto) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, quotationId);
    if (existing.status === 'Approved') throw new ConflictException('An approved service quotation can no longer be edited.');
    this.assertLinesHaveService(dto);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    const quotation = await this.prisma.$transaction(async (tx) => {
      const temporaryId =
        existing.temporaryId ??
        (await generateTemporaryTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'SQS' }, this.core.numberingReferences()));
      const updated = await tx.serviceQuotation.update({
        where: { id: quotationId },
        data: {
          branchUnitId,
          customerName: dto.customerName.trim(),
          formValues: dto.formValues as Prisma.InputJsonValue,
          grossAmount: new Prisma.Decimal(dto.grossAmount),
          quotationDate: new Date(dto.quotationDate),
          status: 'DRAFT',
          temporaryId,
          transactionNo: temporaryId,
          updatedByUserId: user.id,
        },
      });
      const status = await this.approvalManagement.resolveServiceQuotationSubmissionStatus(tx, updated);
      return status === updated.status ? updated : tx.serviceQuotation.update({ where: { id: updated.id }, data: { status } });
    });
    await writeModuleAuditEvent(
      this.core,
      { module: 'Service Quotation', entityType: 'ServiceQuotation' },
      {
        user,
        companyId,
        recordId: quotation.id,
        transNo: quotation.transactionNo,
        action: 'UPDATE',
        description: `Service Quotation ${quotation.transactionNo} was updated.`,
        details: { fromStatus: existing.status, status: quotation.status },
      },
    );
    return { quotation: this.map(quotation), message: 'Service quotation updated.' };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const quotationId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, quotationId);
    if (existing.status === 'Approved' || existing.status === 'FOR_APPROVAL') {
      throw new ConflictException('A service quotation in approval or already approved cannot be deleted.');
    }
    await this.prisma.serviceQuotation.update({ where: { id: quotationId }, data: { deletedAt: new Date(), updatedByUserId: user.id } });
    await writeModuleAuditEvent(
      this.core,
      { module: 'Service Quotation', entityType: 'ServiceQuotation' },
      {
        user,
        companyId,
        recordId: existing.id,
        transNo: existing.transactionNo,
        action: 'DELETE',
        description: `Service Quotation ${existing.transactionNo} was deleted.`,
        details: { status: existing.status },
      },
    );
    return { message: 'Service quotation deleted.' };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  // A line with a rate must name its service; without one it cannot be invoiced or posted to a revenue account.
  private assertLinesHaveService({ formValues }: SaveServiceQuotationDto) {
    const lines = Array.isArray(formValues.lineEntries) ? (formValues.lineEntries as Array<Record<string, unknown> | null>) : [];
    const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');
    const lineNumbers = lines.flatMap((line, index) =>
      !text(line?.itemName) && !text(line?.itemNo) && Number(text(line?.amount).replace(/,/g, '')) > 0 ? [index + 1] : [],
    );
    if (lineNumbers.length > 0) throw new BadRequestException(`Select a service for line ${lineNumbers.join(', ')}.`);
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select a valid active branch.');
    return branch.id;
  }

  private async findRecord(companyId: number, id: bigint) {
    const quotation = await this.prisma.serviceQuotation.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!quotation) throw new NotFoundException('Service quotation not found.');
    return quotation;
  }

  private map(quotation: Prisma.ServiceQuotationGetPayload<object>) {
    const values = quotation.formValues as Record<string, unknown>;
    return {
      ...values,
      id: quotation.id.toString(),
      transNo: quotation.transactionNo,
      partyName: quotation.customerName,
      prDate: quotation.quotationDate.toISOString().slice(0, 10),
      status: mapServiceQuotationStatus(quotation.status),
      amount: quotation.grossAmount.toNumber(),
      approvedAt: quotation.approvedAt?.toISOString() ?? null,
      temporaryId: quotation.temporaryId,
      branchUnitId: quotation.branchUnitId,
    };
  }

  private throwIfDuplicateTransactionNumber(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That Service Quotation number already exists for this branch.');
    }
    throw error;
  }
}

function mapServiceQuotationStatus(status: string) {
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
