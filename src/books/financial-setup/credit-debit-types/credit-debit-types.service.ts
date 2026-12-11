import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { Injectable, NotFoundException } from '@nestjs/common';
import { CreditDebitMemoStatus, type CreditDebitMaintenance } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { CreditDebitTypesStatusDto, SaveCreditDebitTypesDto } from './dto/credit-debit-types.dto';

@Injectable()
export class CreditDebitTypesService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'CDM', action, 'You do not have permission to manage credit and debit memo types.');
    return companyId;
  }

  async findAll(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const records = await this.prisma.creditDebitMaintenance.findMany({ where: { companyId }, orderBy: [{ memoKind: 'asc' }, { id: 'asc' }] });
    return { records: records.map(mapRecord), permissions: getModulePermissions(user, companyId, 'CDM') };
  }

  // Memo forms need active types without CDM:view, so options need company access only.
  async findOptions(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const records = await this.prisma.creditDebitMaintenance.findMany({
      where: { companyId, status: CreditDebitMemoStatus.Active },
      orderBy: [{ memoKind: 'asc' }, { id: 'asc' }],
    });
    return { records: records.map(mapRecord) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    return { record: mapRecord(await this.findRecord(companyId, id)) };
  }

  private async findRecord(companyId: number, id: string) {
    const record = await this.prisma.creditDebitMaintenance.findFirst({ where: { id: parsePositiveBigIntId(id), companyId } });
    if (!record) throw new NotFoundException('Memo type not found.');
    return record;
  }

  async create(user: AuthUser, dto: SaveCreditDebitTypesDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    try {
      const record = await this.prisma.creditDebitMaintenance.create({
        data: { ...dto, companyId, normalizedName: dto.memoType.trim().toLowerCase(), createdByUserId: user.id },
      });
      return { record: mapRecord(record) };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This memo type already exists for the selected Credit / Debit category.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: SaveCreditDebitTypesDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    try {
      const record = await this.prisma.creditDebitMaintenance.update({
        where: { id: existing.id, companyId },
        data: { ...dto, normalizedName: dto.memoType.trim().toLowerCase(), updatedByUserId: user.id },
      });
      return { record: mapRecord(record) };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This memo type already exists for the selected Credit / Debit category.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: CreditDebitTypesStatusDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    const record = await this.prisma.creditDebitMaintenance.update({
      where: { id: existing.id, companyId },
      data: { status: dto.status, updatedByUserId: user.id },
    });
    return { record: mapRecord(record) };
  }
}

function mapRecord(record: CreditDebitMaintenance) {
  return {
    id: record.id.toString(),
    memoKind: record.memoKind,
    memoType: record.memoType,
    purpose: record.purpose,
    defaultAccount: record.defaultAccount,
    status: record.status,
  };
}
