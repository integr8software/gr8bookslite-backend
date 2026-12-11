import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AccountNature, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateChartAccountDto } from '../chart-of-accounts/dto/create-chart-account.dto';
import { assertCanCreateAccountLevel } from '../chart-of-accounts/utils/chart-account-code.util';
import { mergeAccountGroupTags } from '../chart-of-accounts/utils/system-account-groups.util';
import { CreateDisbursementTypeDto } from './dto/create-disbursement-type.dto';
import { DisbursementTypeOptionQueryDto } from './dto/disbursement-type-option-query.dto';
import { GetDisbursementTypeDto } from './dto/get-disbursement-type.dto';
import { UpdateStatusDisbursementTypeDto } from './dto/update-status-disbursement-type.dto';
import { UpdateDisbursementTypeDto } from './dto/update-disbursement-type.dto';
import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { mapDisbursementTypesWithAuditUsers } from './mappers/disbursement-type.mapper';
import { DisbursementTypeInclude } from './prisma/disbursement-type-template.include';
import {
  createGeneratedAccounts,
  findExpenseParentOptionOrThrow,
  findSelectableExpenseAccountOrThrow,
  generateNextAccountCode,
  updateExpenseGeneratedAccountParent,
  updateGeneratedAccountTitles,
  updateLinkedChartAccountStatus,
} from './utils/disbursement-type-account.util';
import {
  buildDisbursementTypeListWhere,
  buildDisbursementTypeOrderBy,
  ensureSupportedDefaultAccountType,
  normalizeTemplateDescription,
  SupportedDisbursementTypeTemplateTypes,
  validateAccountSetup,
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

  async findExpenseParentOptions(user: AuthUser, context: DisbursementTypeMaintenanceContext) {
    return this.lookupService.findExpenseParentOptionsForCompanyUser(user, context);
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

  async createExpenseSubAccount(user: AuthUser, dto: CreateChartAccountDto, context: DisbursementTypeMaintenanceContext) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const moduleCode = context.moduleCode;
    const label = context.label;
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CREATE, `You do not have permission to add ${label}.`);
    // Creates a chart account, so COA:create applies too (decision 2026-12-09).
    ensureModuleAction(user, companyId, 'COA', PermissionAction.CREATE, 'You do not have permission to add chart accounts.');

    if (!dto.parentAccountId) {
      throw new BadRequestException('Select an expense parent before adding a sub account.');
    }

    const parentAccountId = parsePositiveBigIntId(dto.parentAccountId, 'parentAccountId');
    const parentAccount = await findExpenseParentOptionOrThrow(companyId, parentAccountId, this.prisma);
    assertCanCreateAccountLevel(parentAccount.accountLevel, dto.accountLevel);

    const accountTitle = validateDefaultAccountName(dto.accountTitle);
    await this.ensureChartAccountTitleAvailable(companyId, parentAccount.id, accountTitle);

    try {
      const account = await this.prisma.chartAccount.create({
        data: {
          accountCode: await generateNextAccountCode(companyId, parentAccount.id, parentAccount.accountCode, dto.accountLevel, this.prisma),
          accountGroup: mergeAccountGroupTags(dto.accountGroup ?? 'Expenses'),
          accountLevel: dto.accountLevel,
          accountNature: dto.accountNature ?? AccountNature.DEBIT,
          accountTitle,
          accountType: dto.accountType ?? ChartAccountType.EXPENSE,
          companyId,
          deletedAt: dto.status === ChartAccountStatus.INACTIVE ? new Date() : null,
          description: normalizeTemplateDescription(dto.description),
          isPostingAccount: dto.isPostingAccount ?? false,
          parentAccountId: parentAccount.id,
          reportAlias: dto.reportAlias?.trim() || null,
          showTotal: dto.showTotal ?? false,
          statementSection: dto.statementSection?.trim() || null,
          status: dto.status ?? ChartAccountStatus.ACTIVE,
          whoCreated: String(user.id),
        },
      });

      return {
        message: `Expense sub account created successfully. Saved with Account Code - Account Title: ${account.accountCode} - ${account.accountTitle}.`,
        account: {
          id: account.id.toString(),
          accountCode: account.accountCode,
          accountTitle: account.accountTitle,
        },
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'An expense sub account with this code already exists.');
      throw error;
    }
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
    const accountSetupMode = dto.accountSetupMode ?? ServiceAccountSetupMode.AUTO;
    ensureSupportedDefaultAccountType(scopedDto.type);
    validateAccountSetup(dto, accountSetupMode, { requireExistingAccount: true });
    await this.ensureDefaultAccountNameAvailable(companyId, scopedDto.type, defaultAccountName);

    try {
      const template = await this.prisma.$transaction(async (tx) => {
        const requestedStatus = dto.status ?? ChartAccountStatus.ACTIVE;
        const generatedAccounts = await createGeneratedAccounts({
          companyId,
          description: defaultAccountName,
          expenseCoaId: accountSetupMode === ServiceAccountSetupMode.EXISTING ? (dto.expenseCoaId ?? undefined) : undefined,
          expenseParentCoaId: accountSetupMode === ServiceAccountSetupMode.AUTO ? dto.expenseParentCoaId : undefined,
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
          include: DisbursementTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      const mappedAccount = (await mapDisbursementTypesWithAuditUsers(this.core, [template]))[0];
      const firstGenerated = mappedAccount.generatedAccounts?.[0];
      const message = firstGenerated
        ? `Disbursement type created successfully. Saved with Account Code - Account Title: ${firstGenerated.accountCode} - ${firstGenerated.accountTitle}.`
        : 'Disbursement type created successfully.';

      return {
        message,
        defaultAccount: mappedAccount,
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
    const nextSetupMode = dto.accountSetupMode ?? currentTemplate.accountSetupMode;
    validateAccountSetup(dto, nextSetupMode);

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
        let expenseCoaId: bigint | undefined;

        if (nextSetupMode === ServiceAccountSetupMode.EXISTING) {
          if (currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO && dto.expenseCoaId === undefined) {
            throw new BadRequestException('Select an existing account before changing account setup.');
          }

          const selectedAccount =
            dto.expenseCoaId !== undefined
              ? await findSelectableExpenseAccountOrThrow(companyId, parsePositiveBigIntId(dto.expenseCoaId ?? '', 'expenseCoaId'), tx)
              : await findSelectableExpenseAccountOrThrow(companyId, currentTemplate.expenseCoaId ?? 0n, tx);

          expenseCoaId = selectedAccount.id;
        }

        if (nextSetupMode === ServiceAccountSetupMode.AUTO) {
          if (currentTemplate.accountSetupMode === ServiceAccountSetupMode.AUTO) {
            if (defaultAccountName !== currentTemplate.name) {
              await updateGeneratedAccountTitles({
                description: defaultAccountName,
                template: currentTemplate,
                tx,
                userId: user.id,
              });
            }
          } else {
            const generatedAccounts = await createGeneratedAccounts({
              companyId,
              description: defaultAccountName,
              expenseParentCoaId: dto.expenseParentCoaId,
              type: currentTemplate.type,
              status: dto.status ?? currentTemplate.status,
              tx,
              userId: user.id,
            });

            expenseCoaId = generatedAccounts.expenseCoaId;
          }
        }

        if (dto.status !== undefined && dto.status !== currentTemplate.status && nextSetupMode === ServiceAccountSetupMode.AUTO) {
          await updateLinkedChartAccountStatus(currentTemplate, dto.status, tx, user.id);
        }

        if (currentTemplate.type === DefaultAccountTemplateType.EXPENSE && nextSetupMode === ServiceAccountSetupMode.AUTO && dto.expenseParentCoaId) {
          await updateExpenseGeneratedAccountParent({
            companyId,
            expenseParentCoaId: dto.expenseParentCoaId,
            template: currentTemplate,
            tx,
            userId: user.id,
          });
        }

        return tx.defaultAccount.update({
          where: { id: templateId },
          data: {
            name: defaultAccountName,
            description,
            status: dto.status,
            accountSetupMode: nextSetupMode,
            expenseCoaId,
            updatedByUserId: user.id,
          },
          include: DisbursementTypeInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Disbursement type updated successfully.',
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
        include: DisbursementTypeInclude,
      });
    }, MaintenanceTransactionOptions);

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Disbursement type activated successfully.' : 'Disbursement type inactivated successfully.',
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

  private async ensureChartAccountTitleAvailable(companyId: number, parentAccountId: bigint, accountTitle: string) {
    const existingAccount = await this.prisma.chartAccount.findFirst({
      where: {
        companyId,
        deletedAt: null,
        parentAccountId,
        accountTitle: { equals: accountTitle, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingAccount) {
      throw new ConflictException('Expense Type Name already exists under the selected parent.');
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
