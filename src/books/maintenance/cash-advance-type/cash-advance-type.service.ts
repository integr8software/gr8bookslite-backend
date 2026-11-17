import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { canAccessModuleAction, ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SaveCashAdvanceTypeDto } from './dto/save-cash-advance-type.dto';
import { SystemGeneratedAuditLabel } from '../../../common/utils/audit-user.util';
import { resolveTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

const CashAdvanceTypeInclude = { liquidationTerm: true, defaultPaymentType: true } satisfies Prisma.CashAdvanceTypeInclude;
type CashAdvanceTypeRecord = Prisma.CashAdvanceTypeGetPayload<{ include: typeof CashAdvanceTypeInclude }>;

@Injectable()
export class CashAdvanceTypeService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async list(user: AuthUser) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    if (!canAccessModuleAction(user, companyId, 'CATM', PermissionAction.VIEW) && !canAccessModuleAction(user, companyId, 'CA', PermissionAction.VIEW)) {
      throw new ForbiddenException('You do not have permission to view Cash Advance Types.');
    }
    const records = await this.books.persistence.cashAdvanceType.findMany({
      where: { companyId },
      include: CashAdvanceTypeInclude,
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    return { records: await this.responses(records) };
  }

  async save(user: AuthUser, dto: SaveCashAdvanceTypeDto, id?: string) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'CATM', PermissionAction.UPDATE, 'You do not have permission to update Cash Advance Types.');
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Enter a Cash Advance Type name.');
    const liquidationTerm = dto.liquidationTermId
      ? await this.books.persistence.term.findFirst({
          where: { id: parsePositiveBigIntId(dto.liquidationTermId, 'Liquidation Term ID'), companyId, deletedAt: null, status: 'ACTIVE' },
        })
      : null;
    if (dto.liquidationTermId && !liquidationTerm) throw new BadRequestException('Select an active Liquidation Term from this company.');
    const defaultPaymentType = dto.defaultPaymentTypeId
      ? await this.books.persistence.paymentType.findFirst({
          where: { id: parsePositiveBigIntId(dto.defaultPaymentTypeId, 'Default Payment Method ID'), companyId, deletedAt: null, status: 'ACTIVE' },
        })
      : null;
    if (dto.defaultPaymentTypeId && !defaultPaymentType) throw new BadRequestException('Select an active Default Payment Method from this company.');
    const existing = id
      ? await this.books.persistence.cashAdvanceType.findFirst({ where: { id: parsePositiveBigIntId(id, 'Cash Advance Type ID'), companyId } })
      : null;
    if (id && !existing) throw new BadRequestException('Cash Advance Type was not found.');
    const duplicate = await this.books.persistence.cashAdvanceType.findFirst({
      where: { companyId, name: { equals: name, mode: 'insensitive' }, ...(existing ? { id: { not: existing.id } } : {}) },
    });
    if (duplicate) throw new BadRequestException('A Cash Advance Type with this name already exists.');
    const data = {
      name,
      description: dto.description?.trim() || null,
      liquidationTermId: liquidationTerm?.id ?? null,
      limit: dto.limit == null ? null : new Prisma.Decimal(dto.limit),
      // Omitted fields from older clients keep the stored value.
      ...(dto.dueDateBasis !== undefined ? { dueDateBasis: dto.dueDateBasis } : {}),
      ...(dto.defaultPaymentTypeId !== undefined ? { defaultPaymentTypeId: defaultPaymentType?.id ?? null } : {}),
      updatedByUserId: user.id,
    };
    const record = existing
      ? await this.books.persistence.cashAdvanceType.update({ where: { id: existing.id }, data, include: CashAdvanceTypeInclude })
      : await this.books.persistence.$transaction(async (tx) => {
          const units = await this.core.numberingReferences().units(companyId, true);
          const branchUnitId = units[0]?.id;
          if (!branchUnitId) throw new BadRequestException('Set up an active company branch before adding Cash Advance Types.');
          const code = await resolveTransactionNumberForCompanyBranch(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: 'CATM',
              requestedTransactionNumber: dto.code,
              isIssued: async (candidate) =>
                Boolean(
                  await tx.cashAdvanceType.findFirst({
                    where: { companyId, code: { equals: candidate, mode: 'insensitive' } },
                    select: { id: true },
                  }),
                ),
            },
            this.core.numberingReferences(),
          );
          return tx.cashAdvanceType.create({ data: { companyId, ...data, code, createdByUserId: user.id }, include: CashAdvanceTypeInclude });
        });
    const [response] = await this.responses([record]);
    return { record: response };
  }

  async setStatus(user: AuthUser, id: string, status: 'ACTIVE' | 'INACTIVE') {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'CATM', PermissionAction.UPDATE, 'You do not have permission to update Cash Advance Types.');
    const existing = await this.books.persistence.cashAdvanceType.findFirst({ where: { id: parsePositiveBigIntId(id, 'Cash Advance Type ID'), companyId } });
    if (!existing) throw new BadRequestException('Cash Advance Type was not found.');
    const record = await this.books.persistence.cashAdvanceType.update({
      where: { id: existing.id },
      data: { status, updatedByUserId: user.id },
      include: CashAdvanceTypeInclude,
    });
    const [response] = await this.responses([record]);
    return { record: response };
  }

  /** Maps records for the API, resolving audit user ids to display names in one lookup. */
  private async responses(records: CashAdvanceTypeRecord[]) {
    const userNames = await this.core.auditUserNames(records.flatMap((record) => [record.createdByUserId, record.updatedByUserId]));
    return records.map((record) => this.response(record, userNames));
  }

  private response(record: CashAdvanceTypeRecord, userNames: Map<number, string>) {
    return {
      ...record,
      liquidationTerm: undefined,
      defaultPaymentType: undefined,
      id: record.id.toString(),
      liquidationTermId: record.liquidationTermId?.toString() ?? null,
      liquidationTermName: record.liquidationTerm?.name ?? null,
      term: record.liquidationTerm?.period ?? null,
      termUnit: record.liquidationTerm?.dateMode ?? null,
      limit: record.limit?.toNumber() ?? null,
      dueDateBasis: record.dueDateBasis === 'CASH_RELEASE' || record.dueDateBasis === 'ACTUAL_ARRIVAL' ? record.dueDateBasis : null,
      defaultPaymentTypeId: record.defaultPaymentTypeId?.toString() ?? null,
      defaultPaymentTypeName: record.defaultPaymentType?.name ?? null,
      createdBy: record.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(record.createdByUserId) ?? null),
      updatedBy: (record.updatedByUserId && userNames.get(record.updatedByUserId)) ?? null,
    };
  }

  private getCompanyId(user: AuthUser): number {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    return user.companyId;
  }
}
