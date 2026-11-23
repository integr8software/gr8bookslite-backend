import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { roundMoney } from '../../../common/utils/money.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreatePcfRfFundDto } from './dto/create-pcf-rf-fund.dto';
import { GetPcfRfFundListQueryDto } from './dto/get-pcf-rf-fund-list-query.dto';
import { UpdatePcfRfFundDto, UpdatePcfRfFundStatusDto } from './dto/update-pcf-rf-fund.dto';
import { PcfRfFundInclude, PcfRfFundMapper } from './mappers/pcf-rf-fund.mapper';
import { resolveCustodianParty } from './utils/pcf-rf-custodian.util';

export const PcfRfFundModuleCode = 'PRFM';
/** PCF/RF Count Sheet users pick a fund, so they may read the fund list without fund maintenance access. */
const CountSheetModuleCode = 'PRCS';
const DuplicateCodeMessage = 'A PCF/RF fund with this Fund Code already exists.';

@Injectable()
export class PcfRfFundService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetPcfRfFundListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.ensureCanView(user, companyId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const search = cleanOptional(query.search);
    const where: Prisma.PcfRfFundWhereInput = {
      companyId,
      deletedAt: null,
      ...(query.fundType ? { fundType: query.fundType } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(search
        ? {
            OR: [
              { fundCode: { contains: search, mode: 'insensitive' } },
              { fundName: { contains: search, mode: 'insensitive' } },
              { location: { contains: search, mode: 'insensitive' } },
              { custodianParty: { partyName: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const sortBy = query.sortBy ?? 'fundCode';
    const orderBy = { [sortBy]: query.sortOrder === 'desc' ? 'desc' : 'asc' } as Prisma.PcfRfFundOrderByWithRelationInput;

    const [records, total] = await Promise.all([
      this.prisma.pcfRfFund.findMany({ where, include: PcfRfFundInclude, orderBy: [orderBy, { id: 'asc' }], skip: (page - 1) * limit, take: limit }),
      this.prisma.pcfRfFund.count({ where }),
    ]);
    const permissions = getModulePermissions(user, companyId, PcfRfFundModuleCode);
    return {
      records: records.map((record) => PcfRfFundMapper.toResponseDto(record)),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      permissions: { canView: true, canCreate: permissions.canCreate, canUpdate: permissions.canUpdate },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.ensureCanView(user, companyId);
    return PcfRfFundMapper.toResponseDto(await this.findFundOrThrow(companyId, id));
  }

  async create(user: AuthUser, dto: CreatePcfRfFundDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfFundModuleCode, PermissionAction.CREATE, 'You do not have permission to create PCF/RF funds.');
    const custodian = dto.custodianPartyId ? await resolveCustodianParty(this.prisma, companyId, dto.custodianPartyId) : null;
    const branchUnitId = dto.branchUnitId !== undefined ? await this.assertBranchUnit(companyId, dto.branchUnitId) : null;

    try {
      const created = await this.prisma.pcfRfFund.create({
        data: {
          companyId,
          branchUnitId,
          fundType: dto.fundType,
          fundCode: dto.fundCode,
          fundName: dto.fundName,
          custodianPartyId: custodian?.id ?? null,
          authorizedAmount: new Prisma.Decimal(roundMoney(dto.authorizedAmount)),
          location: dto.location ?? '',
          isActive: dto.isActive ?? true,
          remarks: dto.remarks || null,
          createdByUserId: user.id,
        },
        include: PcfRfFundInclude,
      });
      return PcfRfFundMapper.toResponseDto(created);
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateCodeMessage);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdatePcfRfFundDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfFundModuleCode, PermissionAction.UPDATE, 'You do not have permission to update PCF/RF funds.');
    const existing = await this.findFundOrThrow(companyId, id);
    const custodian =
      dto.custodianPartyId !== undefined
        ? dto.custodianPartyId
          ? await resolveCustodianParty(this.prisma, companyId, dto.custodianPartyId)
          : null
        : undefined;
    const branchUnitId = dto.branchUnitId !== undefined ? await this.assertBranchUnit(companyId, dto.branchUnitId) : undefined;

    try {
      const updated = await this.prisma.pcfRfFund.update({
        where: { id: existing.id },
        data: {
          ...(dto.fundCode !== undefined ? { fundCode: dto.fundCode } : {}),
          ...(dto.fundName !== undefined ? { fundName: dto.fundName } : {}),
          ...(custodian !== undefined ? { custodianPartyId: custodian?.id ?? null } : {}),
          ...(dto.authorizedAmount !== undefined ? { authorizedAmount: new Prisma.Decimal(roundMoney(dto.authorizedAmount)) } : {}),
          ...(dto.location !== undefined ? { location: dto.location } : {}),
          ...(branchUnitId !== undefined ? { branchUnitId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.remarks !== undefined ? { remarks: dto.remarks || null } : {}),
          updatedByUserId: user.id,
        },
        include: PcfRfFundInclude,
      });
      return PcfRfFundMapper.toResponseDto(updated);
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateCodeMessage);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePcfRfFundStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PcfRfFundModuleCode, PermissionAction.UPDATE, 'You do not have permission to update PCF/RF funds.');
    const existing = await this.findFundOrThrow(companyId, id);
    const updated = await this.prisma.pcfRfFund.update({
      where: { id: existing.id },
      data: { isActive: dto.isActive, updatedByUserId: user.id },
      include: PcfRfFundInclude,
    });
    return PcfRfFundMapper.toResponseDto(updated);
  }

  private ensureCanView(user: AuthUser, companyId: number) {
    if (
      !canAccessModuleAction(user, companyId, PcfRfFundModuleCode, PermissionAction.VIEW) &&
      !canAccessModuleAction(user, companyId, CountSheetModuleCode, PermissionAction.VIEW)
    ) {
      ensureModuleAction(user, companyId, PcfRfFundModuleCode, PermissionAction.VIEW, 'You do not have permission to view PCF/RF funds.');
    }
  }

  private async findFundOrThrow(companyId: number, id: string) {
    const fund = await this.prisma.pcfRfFund.findFirst({
      where: { id: parsePositiveBigIntId(id, 'PCF/RF Fund ID'), companyId, deletedAt: null },
      include: PcfRfFundInclude,
    });
    if (!fund) throw new NotFoundException('PCF/RF fund not found.');
    return fund;
  }

  private async assertBranchUnit(companyId: number, branchUnitId: number) {
    const [unit] = await this.core.findManyCompanyUnits({
      where: {
        companyId,
        id: branchUnitId,
        isActive: true,
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      select: { id: true },
    });
    if (!unit) throw new BadRequestException('Select an active branch.');
    return unit.id;
  }
}
