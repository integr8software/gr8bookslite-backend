import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateDisbursementTypeDto } from './dto/create-disbursement-type.dto';
import { DisbursementTypeOptionQueryDto } from './dto/disbursement-type-option-query.dto';
import { GetDisbursementTypeDto } from './dto/get-disbursement-type.dto';
import { UpdateStatusDisbursementTypeDto } from './dto/update-status-disbursement-type.dto';
import { UpdateDisbursementTypeDto } from './dto/update-disbursement-type.dto';
import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { mapDisbursementTypesWithAuditUsers } from './mappers/disbursement-type.mapper';
import { DisbursementTypeInclude } from './prisma/disbursement-type-template.include';
import { findSelectableExpenseAccountOrThrow } from './utils/disbursement-type-account.util';
import {
  buildDisbursementTypeListWhere,
  buildDisbursementTypeOrderBy,
  ensureSupportedDefaultAccountType,
  normalizeTemplateDescription,
  SupportedDisbursementTypeTemplateTypes,
  validateDefaultAccountName,
} from './utils/disbursement-type-data.util';

export const DisbursementTypesModuleCode = 'DTM';

export type DisbursementTypeMaintenanceContext = {
  moduleCode: string;
  type: DefaultAccountTemplateType;
  label: string;
};

@Injectable()
export class DisbursementTypesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly lookupService: DisbursementTypeLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetDisbursementTypeDto, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.VIEW, `You do not have permission to view ${label}.`);
    const scopedQuery = { ...query, ...(context.type ? { type: context.type } : {}) };
    ensureSupportedDefaultAccountType(scopedQuery.type);

    const page = scopedQuery.page ?? DefaultPage;
    const limit = scopedQuery.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = buildDisbursementTypeListWhere(companyId, scopedQuery);
    const orderBy = buildDisbursementTypeOrderBy(scopedQuery);

    const [defaultAccounts, total, statistics] = await Promise.all([
      this.prisma.defaultAccount.findMany({
        where,
        include: DisbursementTypeInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.defaultAccount.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      defaultAccounts: await mapDisbursementTypesWithAuditUsers(this.core, defaultAccounts),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, moduleCode, { includeCancel: true, includeImport: true }),
    };
  }

  async findOne(user: AuthUser, id: string, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.VIEW, `You do not have permission to view ${label}.`);
    const template = await this.findTemplateOrThrow(companyId, parsePositiveBigIntId(id), context.type);

    return {
      defaultAccount: (await mapDisbursementTypesWithAuditUsers(this.core, [template]))[0],
      permissions: getModulePermissions(user, companyId, moduleCode, { includeCancel: true, includeImport: true }),
    };
  }

  async findAccountOptions(user: AuthUser, context: DisbursementTypeMaintenanceContext) {
    return this.lookupService.findAccountOptionsForCompanyUser(user, context);
  }

  async findOptions(user: AuthUser, query: DisbursementTypeOptionQueryDto) {
    return this.lookupService.findOptionsForCompanyUser(user, query);
  }

  async findExpenseOptions(user: AuthUser, query: DisbursementTypeOptionQueryDto) {
    return this.lookupService.findExpenseOptionsForCompanyUser(user, query);
  }

  async create(user: AuthUser, dto: CreateDisbursementTypeDto, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CREATE, `You do not have permission to add ${label}.`);
    const scopedDto = { ...dto, ...(context.type ? { type: context.type } : {}) };
    const defaultAccountName = validateDefaultAccountName(dto.defaultAccountName);
    const description = normalizeTemplateDescription(dto.description);
    ensureSupportedDefaultAccountType(scopedDto.type);
    const expenseCoaId = parseExpenseCoaId(dto.expenseCoaId);
    await this.ensureDefaultAccountNameAvailable(companyId, scopedDto.type, defaultAccountName);

    try {
      const template = await this.prisma.$transaction(async (tx) => {
        const selectedAccount = await findSelectableExpenseAccountOrThrow(companyId, expenseCoaId, tx);

        return tx.defaultAccount.create({
          data: {
            companyId,
            type: scopedDto.type,
            name: defaultAccountName,
            description,
            status: dto.status ?? ChartAccountStatus.ACTIVE,
            accountSetupMode: ServiceAccountSetupMode.EXISTING,
            expenseCoaId: selectedAccount.id,
            createdByUserId: user.id,
          },
          include: DisbursementTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Disbursement Type created successfully.',
        defaultAccount: (await mapDisbursementTypesWithAuditUsers(this.core, [template]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Disbursement Type Name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateDisbursementTypeDto, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.UPDATE, `You do not have permission to edit ${label}.`);
    const templateId = parsePositiveBigIntId(id);
    const currentTemplate = await this.findTemplateOrThrow(companyId, templateId, context.type);
    const scopedDto = { ...dto, ...(context.type ? { type: context.type } : {}) };
    ensureSupportedDefaultAccountType(scopedDto.type);

    if (scopedDto.type !== undefined && scopedDto.type !== currentTemplate.type) {
      throw new BadRequestException('Disbursement type cannot be changed.');
    }

    const defaultAccountName = dto.defaultAccountName === undefined ? currentTemplate.name : validateDefaultAccountName(dto.defaultAccountName);
    const description = dto.description === undefined ? currentTemplate.description : normalizeTemplateDescription(dto.description);

    if (defaultAccountName !== currentTemplate.name) {
      await this.ensureDefaultAccountNameAvailable(companyId, currentTemplate.type, defaultAccountName, templateId);
    }

    if (dto.status !== undefined && dto.status !== currentTemplate.status) {
      ensureModuleAction(user, companyId, moduleCode, PermissionAction.CANCEL, `You do not have permission to inactivate ${label}.`);
    }

    try {
      const template = await this.prisma.$transaction(async (tx) => {
        // A legacy auto-generated type keeps its account until the user picks another one.
        const selectedAccount =
          dto.expenseCoaId !== undefined
            ? await findSelectableExpenseAccountOrThrow(companyId, parseExpenseCoaId(dto.expenseCoaId), tx)
            : await findSelectableExpenseAccountOrThrow(companyId, currentTemplate.expenseCoaId ?? 0n, tx);

        return tx.defaultAccount.update({
          where: { id: templateId },
          data: {
            name: defaultAccountName,
            description,
            status: dto.status,
            accountSetupMode: ServiceAccountSetupMode.EXISTING,
            expenseCoaId: selectedAccount.id,
            updatedByUserId: user.id,
          },
          include: DisbursementTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Disbursement Type updated successfully.',
        defaultAccount: (await mapDisbursementTypesWithAuditUsers(this.core, [template]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Disbursement Type Name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateStatusDisbursementTypeDto, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CANCEL, `You do not have permission to inactivate ${label}.`);
    const templateId = parsePositiveBigIntId(id);
    await this.findTemplateOrThrow(companyId, templateId, context.type);

    // The linked chart account belongs to the Chart of Accounts; its status is not changed here.
    const template = await this.prisma.defaultAccount.update({
      where: { id: templateId },
      data: {
        status: dto.status,
        updatedByUserId: user.id,
      },
      include: DisbursementTypeInclude,
    });

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Disbursement Type activated successfully.' : 'Disbursement Type inactivated successfully.',
      defaultAccount: (await mapDisbursementTypesWithAuditUsers(this.core, [template]))[0],
    };
  }

  private async getStatistics(companyId: number) {
    const groups = await this.prisma.defaultAccount.groupBy({
      by: ['status', 'type'],
      where: { companyId, deletedAt: null },
      _count: { _all: true },
    });

    return {
      totalDefaultAccounts: groups.reduce((total, group) => total + group._count._all, 0),
      activeDefaultAccounts: groups.filter((group) => group.status === ChartAccountStatus.ACTIVE).reduce((total, group) => total + group._count._all, 0),
      inactiveDefaultAccounts: groups.filter((group) => group.status === ChartAccountStatus.INACTIVE).reduce((total, group) => total + group._count._all, 0),
      expenseDefaultAccounts: groups.find((group) => group.type === DefaultAccountTemplateType.EXPENSE)?._count._all ?? 0,
      collectionDefaultAccounts: groups.find((group) => group.type === DefaultAccountTemplateType.COLLECTION)?._count._all ?? 0,
    };
  }

  private async ensureDefaultAccountNameAvailable(companyId: number, type: DefaultAccountTemplateType, description: string, excludedTemplateId?: bigint) {
    const existingTemplate = await this.prisma.defaultAccount.findFirst({
      where: {
        companyId,
        type,
        deletedAt: null,
        id: excludedTemplateId ? { not: excludedTemplateId } : undefined,
        name: { equals: description, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingTemplate) {
      throw new ConflictException('Disbursement Type Name already exists.');
    }
  }

  private async findTemplateOrThrow(companyId: number, templateId: bigint, type?: DefaultAccountTemplateType) {
    const template = await this.prisma.defaultAccount.findFirst({
      where: { id: templateId, companyId, deletedAt: null, type: type ?? { in: [...SupportedDisbursementTypeTemplateTypes] } },
      include: DisbursementTypeInclude,
    });

    if (!template) {
      throw new NotFoundException('Disbursement type not found.');
    }

    return template;
  }
}

function parseExpenseCoaId(value: string | null | undefined) {
  if (!value?.trim()) {
    throw new BadRequestException('Select an Account Title.');
  }

  return parsePositiveBigIntId(value, 'expenseCoaId');
}
