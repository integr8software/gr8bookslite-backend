import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, type Prisma } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { CreditDebitTypesStatusDto, MemoTypeStatus, SaveCreditDebitTypesDto } from './dto/credit-debit-types.dto';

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
    const records = await this.prisma.creditDebitType.findMany({ where: { companyId }, include: RecordInclude, orderBy: [{ memoKind: 'asc' }, { id: 'asc' }] });
    return { records: records.map(mapRecord), permissions: getModulePermissions(user, companyId, 'CDM') };
  }

  // Memo forms need active types without CDM:view, so options need company access only.
  async findOptions(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const records = await this.prisma.creditDebitType.findMany({
      where: { companyId, status: ChartAccountStatus.ACTIVE },
      include: RecordInclude,
      orderBy: [{ memoKind: 'asc' }, { id: 'asc' }],
    });
    return { records: records.map(mapRecord) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    return { record: mapRecord(await this.findRecord(companyId, id)) };
  }

  private async findRecord(companyId: number, id: string) {
    const record = await this.prisma.creditDebitType.findFirst({ where: { id: parsePositiveBigIntId(id), companyId }, include: RecordInclude });
    if (!record) throw new NotFoundException('Memo type not found.');
    return record;
  }

  /** The default account must be an active posting account of the company. */
  private async resolveAccount(companyId: number, accountId: bigint | null) {
    const account = accountId
      ? await this.prisma.chartAccount.findFirst({
          where: { id: accountId, companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null, isPostingAccount: true },
          select: { id: true },
        })
      : null;
    if (!account) throw new BadRequestException('Select an active posting account from the Chart of Accounts as the Default Account.');
    return account.id;
  }

  private async toData(companyId: number, dto: SaveCreditDebitTypesDto, excludedId?: bigint) {
    const { defaultCoaId, ...fields } = dto;
    await this.ensureNameAvailable(companyId, dto, excludedId);
    return {
      ...fields,
      defaultCoaId: await this.resolveAccount(companyId, parsePositiveBigIntId(defaultCoaId, 'Default Account ID')),
    };
  }

  /** A memo type name is unique per category ignoring case; the DB unique is case-sensitive and only backs up races. */
  private async ensureNameAvailable(companyId: number, dto: SaveCreditDebitTypesDto, excludedId?: bigint) {
    const duplicate = await this.prisma.creditDebitType.findFirst({
      where: { companyId, memoKind: dto.memoKind, name: { equals: dto.name.trim(), mode: 'insensitive' }, ...(excludedId ? { id: { not: excludedId } } : {}) },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException(DuplicateNameMessage);
  }

  async create(user: AuthUser, dto: SaveCreditDebitTypesDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const data = await this.toData(companyId, dto);
    try {
      const record = await this.prisma.creditDebitType.create({ data: { ...data, companyId, createdByUserId: user.id }, include: RecordInclude });
      return { record: mapRecord(record) };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateNameMessage);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: SaveCreditDebitTypesDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    const data = await this.toData(companyId, dto, existing.id);
    try {
      const record = await this.prisma.creditDebitType.update({
        where: { id: existing.id, companyId },
        data: { ...data, updatedByUserId: user.id },
        include: RecordInclude,
      });
      return { record: mapRecord(record) };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateNameMessage);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: CreditDebitTypesStatusDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const existing = await this.findRecord(companyId, id);
    // A type without a valid account cannot be offered on memos.
    if (dto.status === MemoTypeStatus.ACTIVE) await this.resolveAccount(companyId, existing.defaultCoaId);
    const record = await this.prisma.creditDebitType.update({
      where: { id: existing.id, companyId },
      data: { status: dto.status, updatedByUserId: user.id },
      include: RecordInclude,
    });
    return { record: mapRecord(record) };
  }
}

const DuplicateNameMessage = 'This memo type already exists for the selected Memo Category.';

const RecordInclude = { defaultCoa: { select: { accountCode: true, accountTitle: true } } } satisfies Prisma.CreditDebitTypeInclude;

function mapRecord(record: Prisma.CreditDebitTypeGetPayload<{ include: typeof RecordInclude }>) {
  return {
    id: record.id.toString(),
    memoKind: record.memoKind,
    name: record.name,
    description: record.description,
    defaultCoaId: record.defaultCoaId?.toString() ?? null,
    defaultCoaCode: record.defaultCoa?.accountCode ?? null,
    defaultCoaTitle: record.defaultCoa?.accountTitle ?? null,
    status: record.status,
  };
}
