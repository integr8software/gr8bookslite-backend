import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AccountNature,
  ChartAccountLevel,
  ChartAccountStatus,
  ChartAccountType,
  DefaultAccountTemplateType,
  ServiceAccountSetupMode,
} from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SystemAccountGroupTags } from '../chart-of-accounts/utils/system-account-groups.util';
import { CollectionTypeOptionQueryDto } from './dto/collection-type-option-query.dto';
import { CreateCollectionTypeDto } from './dto/create-collection-type.dto';
import { GetCollectionTypeDto } from './dto/get-collection-type.dto';
import { UpdateStatusCollectionTypeDto } from './dto/update-status-collection-type.dto';
import { UpdateCollectionTypeDto } from './dto/update-collection-type.dto';
import { CollectionTypeLookupService } from './lookups/collection-type-lookup.service';
import { mapCollectionTypesWithAuditUsers } from './mappers/collection-type.mapper';
import { CollectionTypeInclude } from './prisma/collection-type-template.include';
import {
  createGeneratedAccounts,
  createGeneratedChartAccount,
  findSelectableRevenueAccountOrThrow,
  updateChartAccountTitle,
  updateLinkedChartAccountStatus,
} from './utils/collection-type-account.util';
import {
  buildCollectionTypeListWhere,
  buildCollectionTypeOrderBy,
  ensureSupportedDefaultAccountType,
  normalizeTemplateDescription,
  SupportedCollectionTypeTemplateTypes,
  validateAccountSetup,
  validateDefaultAccountName,
} from './utils/collection-type-data.util';

export const CollectionTypesModuleCode = 'CTM';

export type CollectionTypeMaintenanceContext = {
  moduleCode: string;
  type: DefaultAccountTemplateType;
  label: string;
};

@Injectable()
export class CollectionTypesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly lookupService: CollectionTypeLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetCollectionTypeDto, context: CollectionTypeMaintenanceContext) {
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
    const where = buildCollectionTypeListWhere(companyId, scopedQuery);
    const orderBy = buildCollectionTypeOrderBy(scopedQuery);

    const [defaultAccounts, total, statistics] = await Promise.all([
      this.prisma.defaultAccount.findMany({
        where,
        include: CollectionTypeInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.defaultAccount.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      defaultAccounts: await mapCollectionTypesWithAuditUsers(this.core, defaultAccounts),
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

  async findOne(user: AuthUser, id: string, context: CollectionTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.VIEW, `You do not have permission to view ${label}.`);
    const template = await this.findTemplateOrThrow(companyId, parsePositiveBigIntId(id), context.type);

    return {
      defaultAccount: (await mapCollectionTypesWithAuditUsers(this.core, [template]))[0],
      permissions: getModulePermissions(user, companyId, moduleCode, { includeCancel: true, includeImport: true }),
    };
  }

  async findCollectionOptions(user: AuthUser, query: CollectionTypeOptionQueryDto) {
    return this.lookupService.findCollectionOptionsForCompanyUser(user, query);
  }

  async findAccountOptions(user: AuthUser, context: CollectionTypeMaintenanceContext) {
    return this.lookupService.findAccountOptionsForCompanyUser(user, context);
  }

  async create(user: AuthUser, dto: CreateCollectionTypeDto, context: CollectionTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CREATE, `You do not have permission to add ${label}.`);
    const scopedDto = { ...dto, ...(context.type ? { type: context.type } : {}) };
    const defaultAccountName = validateDefaultAccountName(dto.defaultAccountName);
    const description = normalizeTemplateDescription(dto.description);
    const accountSetupMode = dto.accountSetupMode ?? ServiceAccountSetupMode.AUTO;
    ensureSupportedDefaultAccountType(scopedDto.type);
    validateAccountSetup(dto, accountSetupMode, { requireExistingAccount: true });
    await this.ensureDefaultAccountNameAvailable(companyId, scopedDto.type, defaultAccountName);

    try {
      const template = await this.prisma.$transaction(async (tx) => {
        const requestedStatus = dto.status ?? ChartAccountStatus.ACTIVE;
        const generatedAccounts =
          accountSetupMode === ServiceAccountSetupMode.EXISTING
            ? {
                expenseCoaId: undefined,
                revenueCoaId: (await findSelectableRevenueAccountOrThrow(companyId, parsePositiveBigIntId(dto.revenueCoaId ?? '', 'revenueCoaId'), tx)).id,
              }
            : await createGeneratedAccounts({
                companyId,
                description: defaultAccountName,
                type: scopedDto.type,
                status: requestedStatus,
                tx,
                userId: user.id,
              });

        return tx.defaultAccount.create({
          data: {
            companyId,
            type: scopedDto.type,
            name: defaultAccountName,
            description,
            status: requestedStatus,
            accountSetupMode,
            expenseCoaId: generatedAccounts.expenseCoaId,
            revenueCoaId: generatedAccounts.revenueCoaId,
            createdByUserId: user.id,
          },
          include: CollectionTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      const mappedAccount = (await mapCollectionTypesWithAuditUsers(this.core, [template]))[0];
      const firstGenerated = mappedAccount.generatedAccounts?.[0];
      const message = firstGenerated
        ? `Collection type created successfully. Saved with Account Code - Account Title: ${firstGenerated.accountCode} - ${firstGenerated.accountTitle}.`
        : 'Collection type created successfully.';

      return {
        message,
        defaultAccount: mappedAccount,
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Collection Type Name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateCollectionTypeDto, context: CollectionTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.UPDATE, `You do not have permission to edit ${label}.`);
    const templateId = parsePositiveBigIntId(id);
    const currentTemplate = await this.findTemplateOrThrow(companyId, templateId, context.type);
    const scopedDto = { ...dto, ...(context.type ? { type: context.type } : {}) };
    ensureSupportedDefaultAccountType(scopedDto.type);
    const nextSetupMode = dto.accountSetupMode ?? currentTemplate.accountSetupMode;
    validateAccountSetup(dto, nextSetupMode);

    if (scopedDto.type !== undefined && scopedDto.type !== currentTemplate.type) {
      throw new BadRequestException('Collection type cannot be changed.');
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
        let revenueCoaId: bigint | undefined;

        if (nextSetupMode === ServiceAccountSetupMode.EXISTING) {
          if (currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO && dto.revenueCoaId === undefined) {
            throw new BadRequestException('Select an existing account before changing account setup.');
          }

          const revenueAccount =
            dto.revenueCoaId !== undefined
              ? await findSelectableRevenueAccountOrThrow(companyId, parsePositiveBigIntId(dto.revenueCoaId ?? '', 'revenueCoaId'), tx)
              : await findSelectableRevenueAccountOrThrow(companyId, currentTemplate.revenueCoaId ?? 0n, tx);

          revenueCoaId = revenueAccount.id;
        }

        if (nextSetupMode === ServiceAccountSetupMode.AUTO) {
          if (currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO && currentTemplate.revenueCoaId) {
            revenueCoaId = currentTemplate.revenueCoaId;
            await updateChartAccountTitle(currentTemplate.revenueCoaId, defaultAccountName, tx, user.id);
          } else {
            revenueCoaId = (
              await createGeneratedChartAccount({
                companyId,
                role: 'REVENUE_PARENT',
                resultKey: 'revenueCoaId',
                title: defaultAccountName,
                accountLevel: ChartAccountLevel.SPECIFIC,
                accountType: ChartAccountType.REVENUE,
                accountNature: AccountNature.CREDIT,
                accountGroup: [SystemAccountGroupTags.revenue, SystemAccountGroupTags.defaultAccountRevenueParent],
                isPostingAccount: true,
                status: dto.status ?? currentTemplate.status,
                tx,
                userId: user.id,
              })
            ).id;
          }
        }

        if (
          currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO &&
          nextSetupMode === ServiceAccountSetupMode.EXISTING &&
          currentTemplate.revenueCoaId
        ) {
          await tx.chartAccount.update({
            where: { id: currentTemplate.revenueCoaId },
            data: {
              status: ChartAccountStatus.INACTIVE,
              deletedAt: new Date(),
              whoModified: String(user.id),
            },
          });
        }

        if (dto.status !== undefined && dto.status !== currentTemplate.status && nextSetupMode === ServiceAccountSetupMode.AUTO) {
          await updateLinkedChartAccountStatus({ ...currentTemplate, revenueCoaId: revenueCoaId ?? currentTemplate.revenueCoaId }, dto.status, tx, user.id);
        }

        return tx.defaultAccount.update({
          where: { id: templateId },
          data: {
            name: defaultAccountName,
            description,
            status: dto.status,
            accountSetupMode: nextSetupMode,
            revenueCoaId,
            updatedByUserId: user.id,
          },
          include: CollectionTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Collection type updated successfully.',
        defaultAccount: (await mapCollectionTypesWithAuditUsers(this.core, [template]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Collection Type Name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateStatusCollectionTypeDto, context: CollectionTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CANCEL, `You do not have permission to inactivate ${label}.`);
    const templateId = parsePositiveBigIntId(id);
    const currentTemplate = await this.findTemplateOrThrow(companyId, templateId, context.type);

    const template = await this.prisma.$transaction(async (tx) => {
      if (currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO) {
        await updateLinkedChartAccountStatus(currentTemplate, dto.status, tx, user.id);
      }

      return tx.defaultAccount.update({
        where: { id: templateId },
        data: {
          status: dto.status,
          updatedByUserId: user.id,
        },
        include: CollectionTypeInclude,
      });
    }, MaintenanceTransactionOptions);

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Collection type activated successfully.' : 'Collection type inactivated successfully.',
      defaultAccount: (await mapCollectionTypesWithAuditUsers(this.core, [template]))[0],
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
      throw new ConflictException('Collection Type Name already exists.');
    }
  }

  private async findTemplateOrThrow(companyId: number, templateId: bigint, type?: DefaultAccountTemplateType) {
    const template = await this.prisma.defaultAccount.findFirst({
      where: { id: templateId, companyId, deletedAt: null, type: type ?? { in: [...SupportedCollectionTypeTemplateTypes] } },
      include: CollectionTypeInclude,
    });

    if (!template) {
      throw new NotFoundException('Collection type not found.');
    }

    return template;
  }
}
