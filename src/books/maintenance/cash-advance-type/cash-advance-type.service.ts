import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SaveCashAdvanceTypeDto } from './dto/save-cash-advance-type.dto';

@Injectable()
export class CashAdvanceTypeService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async list(user: AuthUser) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const records = await this.books.persistence.cashAdvanceType.findMany({
      where: { companyId },
      include: { liquidationTerm: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return { records: records.map((record) => this.response(record)) };
  }

  async save(user: AuthUser, dto: SaveCashAdvanceTypeDto, id?: string) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Cash Advance Types.');
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Enter a Cash Advance Type name.');
    const liquidationTerm = dto.liquidationTermId
      ? await this.books.persistence.term.findFirst({
          where: { id: parsePositiveBigIntId(dto.liquidationTermId, 'Liquidation Term ID'), companyId, deletedAt: null, status: 'ACTIVE' },
        })
      : null;
    if (dto.liquidationTermId && !liquidationTerm) throw new BadRequestException('Select an active Liquidation Term from this company.');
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
      updatedByUserId: user.id,
    };
    const record = existing
      ? await this.books.persistence.cashAdvanceType.update({ where: { id: existing.id }, data, include: { liquidationTerm: true } })
      : await this.books.persistence.cashAdvanceType.create({ data: { companyId, ...data, createdByUserId: user.id }, include: { liquidationTerm: true } });
    return { record: this.response(record) };
  }

  async setStatus(user: AuthUser, id: string, status: 'ACTIVE' | 'INACTIVE') {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Cash Advance Types.');
    const existing = await this.books.persistence.cashAdvanceType.findFirst({ where: { id: parsePositiveBigIntId(id, 'Cash Advance Type ID'), companyId } });
    if (!existing) throw new BadRequestException('Cash Advance Type was not found.');
    const record = await this.books.persistence.cashAdvanceType.update({
      where: { id: existing.id },
      data: { status, updatedByUserId: user.id },
      include: { liquidationTerm: true },
    });
    return { record: this.response(record) };
  }

  private response(record: Prisma.CashAdvanceTypeGetPayload<{ include: { liquidationTerm: true } }>) {
    return {
      ...record,
      liquidationTerm: undefined,
      id: record.id.toString(),
      liquidationTermId: record.liquidationTermId?.toString() ?? null,
      liquidationTermName: record.liquidationTerm?.name ?? null,
      term: record.liquidationTerm?.period ?? null,
      termUnit: record.liquidationTerm?.dateMode ?? null,
      limit: record.limit?.toNumber() ?? null,
    };
  }

  private getCompanyId(user: AuthUser): number {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    return user.companyId;
  }
}
