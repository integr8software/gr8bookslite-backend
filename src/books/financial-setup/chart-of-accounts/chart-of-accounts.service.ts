import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountLevel, ChartAccountStatus, ChartAccountType, Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { parseOptionalPositiveBigIntIdOrUndefined, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { RealtimeRooms, RealtimeService } from '../../../core/realtime/realtime.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { CreateChartAccountDto } from './dto/create-chart-account.dto';
import { GetChartAccountListQueryDto } from './dto/get-chart-account-list-query.dto';
import { GetNextChartAccountCodeQueryDto } from './dto/get-next-chart-account-code-query.dto';
import { UpdateChartAccountStatusDto } from './dto/update-chart-account-status.dto';
import { UpdateChartAccountDto } from './dto/update-chart-account.dto';
import { mapChartAccount, mapChartAccountTreeNode, parseChartAccountAuditUserId } from './mappers/chart-account.mapper';
import { ChartAccountInclude } from './prisma/chart-account.include';
import { ChartOfAccountsSettingsService } from './settings/chart-of-accounts-settings.service';
import type { ChartAccountPayload, ChartAccountResponse, ChartAccountTreePayload, ChartAccountTreeResponse } from './types/chart-account.type';
import type { ChartCodeSettings } from './settings/chart-code-settings';
import {
  assertCanCreateAccountLevel,
  generateNextAccountCodeFromSiblings,
  replaceChartAccountCodePrefix,
  validateAccountCode,
  codePatternReason,
  nextSiblingCode,
} from './utils/chart-account-code.util';
import { StandardDefaultAccountMappings } from './seed/chart-of-accounts-system-groups.seed';
import { getAccountRoleIssue, toAccountGroupJson } from './utils/system-account-groups.util';

import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';

const ChartOfAccountsModuleCode = 'COA';
const ChartAccountTreeReaderModuleCodes = [ChartOfAccountsModuleCode, 'CV', 'DV'] as const;
const ChartAccountNextCodeReaderModuleCodes = [ChartOfAccountsModuleCode, 'SM'] as const;
const ChartAccountViewForbiddenMessage = 'You do not have permission to view the chart of accounts.';
const ChartOfAccountsRealtimeScope = 'chart-of-accounts';

@Injectable()
export class ChartOfAccountsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly settings: ChartOfAccountsSettingsService,
    private readonly realtime: RealtimeService,
  ) {}

  private signalChartAccountsChanged(companyId: number) {
    this.realtime.emit(RealtimeRooms.company(companyId), 'data.changed', { scope: ChartOfAccountsRealtimeScope });
  }

  async findAll(user: AuthUser, query: GetChartAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.assertCanViewChartAccounts(user, companyId, [ChartOfAccountsModuleCode]);
    const parentAccountId = parseOptionalPositiveBigIntIdOrUndefined(query.parentAccountId, 'parentAccountId');
    const search = query.search?.trim();

    const accounts = await this.prisma.chartAccount.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...(query.accountLevel ? { accountLevel: query.accountLevel } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.accountType ? { accountType: query.accountType } : {}),
        ...(query.accountNature ? { accountNature: query.accountNature } : {}),
        ...(query.postingOnly === true ? { isPostingAccount: true } : {}),
        ...(parentAccountId !== undefined ? { parentAccountId } : {}),
        ...(search
          ? {
              OR: [
                {
                  accountCode: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  accountTitle: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              ],
            }
          : {}),
      },
      include: ChartAccountInclude,
      orderBy: [{ accountCode: 'asc' }, { orderNo: 'asc' }, { accountTitle: 'asc' }],
    });

    return {
      accounts: await this.mapChartAccountsWithAuditUsers(accounts),
    };
  }

  async findPostingAccountOptions(user: AuthUser, query: GetChartAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      accounts: await this.findAccountOptions({
        companyId,
        query: {
          ...query,
          postingOnly: true,
        },
      }),
    };
  }

  async findAllAccountOptions(user: AuthUser, query: GetChartAccountListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      accounts: await this.findAccountOptions({
        companyId,
        query: {
          ...query,
          postingOnly: undefined,
        },
      }),
    };
  }

  async findTree(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.assertCanViewChartAccounts(user, companyId, ChartAccountTreeReaderModuleCodes);
    const accounts = await this.prisma.chartAccount.findMany({
      where: {
        companyId,
        deletedAt: null,
      },
      include: ChartAccountInclude,
      orderBy: [{ accountCode: 'asc' }, { orderNo: 'asc' }, { accountTitle: 'asc' }],
    });

    return {
      accounts: await this.mapChartAccountTreeWithAuditUsers(accounts),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.assertCanViewChartAccounts(user, companyId, [ChartOfAccountsModuleCode]);
    const account = await this.findAccountOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      account: (await this.mapChartAccountsWithAuditUsers([account]))[0],
    };
  }

  async findNextCode(user: AuthUser, query: GetNextChartAccountCodeQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.assertCanViewChartAccounts(user, companyId, ChartAccountNextCodeReaderModuleCodes);
    const parentAccountId = parseOptionalPositiveBigIntIdOrUndefined(query.parentAccountId, 'parentAccountId');
    const parentAccount = parentAccountId ? await this.findActiveParentAccount(companyId, parentAccountId) : null;

    const settings = await this.settings.getSettings(companyId);
    assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, query.accountLevel, settings.segmentDigits);
    const editable = isCodeEditable(settings);
    const accountType = parentAccount?.accountType ?? query.accountType ?? null;

    if (settings.codeMode === 'CUSTOM') {
      return { accountCode: await this.suggestCustomCode(companyId, parentAccount, query.accountLevel, settings), editable };
    }
    if (query.accountLevel === ChartAccountLevel.MAJOR && !accountType) {
      return { accountCode: '', editable };
    }

    const accountCode = await this.generateNextAccountCode({
      companyId,
      parentAccountId: parentAccount?.id ?? null,
      parentAccountCode: parentAccount?.accountCode ?? null,
      accountLevel: query.accountLevel,
      accountType,
      subGroupName: query.subGroupName,
      settings,
    });

    return {
      accountCode,
      editable,
    };
  }

  private async suggestCustomCode(
    companyId: number,
    parentAccount: { id: bigint; accountCode: string } | null,
    accountLevel: ChartAccountLevel,
    settings: ChartCodeSettings,
  ) {
    if (!parentAccount || !(settings.codePatterns[accountLevel]?.length ?? 0)) return '';
    const accounts = await this.prisma.chartAccount.findMany({ where: { companyId }, select: { accountCode: true, parentAccountId: true } });
    const siblings = accounts.filter((account) => account.parentAccountId === parentAccount.id).map((account) => account.accountCode);
    return nextSiblingCode(
      parentAccount.accountCode,
      siblings,
      new Set(accounts.map((account) => account.accountCode)),
      (code) => !codePatternReason(code, accountLevel, settings.codePatterns),
    );
  }

  private assertCanViewChartAccounts(user: AuthUser, companyId: number, moduleCodes: readonly string[]) {
    if (moduleCodes.some((moduleCode) => canAccessModuleAction(user, companyId, moduleCode, PermissionAction.VIEW))) {
      return;
    }

    throw new ForbiddenException(ChartAccountViewForbiddenMessage);
  }

  async create(user: AuthUser, dto: CreateChartAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.authorizeManage(user, companyId, PermissionAction.CREATE);
    const parentAccountId = parseOptionalPositiveBigIntIdOrUndefined(dto.parentAccountId, 'parentAccountId');
    const settings = await this.settings.getSettings(companyId);
    const customCode = settings.codeMode === 'CUSTOM' ? requireCustomAccountCode(dto.accountCode, dto.accountLevel, settings) : null;
    const typedCode = settings.codeMode === 'STRUCTURED' && settings.allowCodeOverride ? dto.accountCode?.trim() || null : null;

    try {
      const account = await this.prisma.$transaction<ChartAccountPayload>(async (tx) => {
        const parentAccount = parentAccountId ? await this.findActiveParentAccount(companyId, parentAccountId, tx) : null;

        assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, dto.accountLevel, settings.segmentDigits);
        assertTypeMatchesParent(dto.accountType, parentAccount);
        assertPostingOnlySpecific(dto.isPostingAccount, dto.accountLevel);
        if (typedCode) {
          assertCodeFits(typedCode, dto.accountLevel, dto.accountType, parentAccount?.accountCode ?? null, settings);
        }
        await this.assertUniqueAccountTitleUnderParent({
          companyId,
          parentAccountId: parentAccount?.id ?? null,
          accountTitle: dto.accountTitle,
          tx,
        });
        const accountCode =
          customCode ??
          typedCode ??
          (await this.generateNextAccountCode({
            companyId,
            parentAccountId: parentAccount?.id ?? null,
            parentAccountCode: parentAccount?.accountCode ?? null,
            accountLevel: dto.accountLevel,
            accountType: dto.accountType,
            subGroupName: dto.subGroupName,
            settings,
            tx,
          }));

        const requestedStatus = dto.status ?? ChartAccountStatus.ACTIVE;

        return tx.chartAccount.create({
          data: {
            ...this.toChartAccountData(dto),
            accountTitle: dto.accountTitle.trim(),
            accountCode,
            accountLevel: dto.accountLevel,
            companyId,
            parentAccountId: parentAccount?.id ?? null,
            status: requestedStatus,
            whoCreated: String(user.id),
          },
          include: ChartAccountInclude,
        });
      }, MaintenanceTransactionOptions);
      this.signalChartAccountsChanged(companyId);

      return {
        message: 'Chart account created.',
        account: (await this.mapChartAccountsWithAuditUsers([account]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A chart account with this code already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateChartAccountDto) {
    const companyId = getActiveCompanyId(user);
    await this.authorizeManage(user, companyId, PermissionAction.UPDATE);
    const accountId = parsePositiveBigIntId(id);
    const existingAccount = await this.findAccountOrThrow(companyId, accountId);

    if (dto.accountLevel !== undefined && dto.accountLevel !== existingAccount.accountLevel) {
      throw new BadRequestException('Account level cannot be changed after the account is created.');
    }

    const parentAccountId = parseOptionalPositiveBigIntIdOrUndefined(dto.parentAccountId, 'parentAccountId');
    const settings = await this.settings.getSettings(companyId);
    const customCodes = settings.codeMode === 'CUSTOM';

    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const currentAccount = await this.findAccountOrThrow(companyId, accountId, tx);

        if (dto.accountType !== undefined || dto.isPostingAccount !== undefined) {
          await this.assertRequiredRolesStillFit(tx, companyId, [accountId], {
            ...(dto.accountType !== undefined ? { accountType: dto.accountType } : {}),
            ...(dto.isPostingAccount !== undefined ? { isPostingAccount: dto.isPostingAccount } : {}),
          });
        }

        const nextParentAccountId = dto.parentAccountId === undefined ? currentAccount.parentAccountId : (parentAccountId ?? null);
        const isReparented = nextParentAccountId !== currentAccount.parentAccountId;
        const typedCode = dto.accountCode?.trim();
        const isCodeEdited = dto.accountCode !== undefined && typedCode !== currentAccount.accountCode;
        if (isCodeEdited && !isCodeEditable(settings)) {
          throw new BadRequestException('Account codes are set by Books. Allow code override in Module Settings to edit them.');
        }
        if (isCodeEdited && isReparented && !customCodes) {
          throw new BadRequestException('Change the parent and the account code in separate saves.');
        }
        let nextAccountCode =
          customCodes && isCodeEdited ? requireCustomAccountCode(dto.accountCode, currentAccount.accountLevel, settings) : currentAccount.accountCode;
        const nextAccountType = dto.accountType ?? currentAccount.accountType;
        assertPostingOnlySpecific(dto.isPostingAccount, currentAccount.accountLevel);

        if (!isReparented && currentAccount.parentAccountId && dto.accountType !== undefined) {
          assertTypeMatchesParent(nextAccountType, await this.findAccountOrThrow(companyId, currentAccount.parentAccountId, tx));
        }

        if (isCodeEdited && !customCodes) {
          const parent = currentAccount.parentAccountId ? await this.findAccountOrThrow(companyId, currentAccount.parentAccountId, tx) : null;
          nextAccountCode = typedCode ?? '';
          assertCodeFits(nextAccountCode, currentAccount.accountLevel, nextAccountType, parent?.accountCode ?? null, settings);
          for (const descendant of await this.findDescendantAccounts(companyId, accountId, tx)) {
            await tx.chartAccount.update({
              where: { id: descendant.id },
              data: {
                accountCode: replaceChartAccountCodePrefix(descendant.accountCode, nextAccountCode, currentAccount.accountLevel, settings.segmentDigits),
                whoModified: String(user.id),
              },
            });
          }
        }

        if (isReparented) {
          if (nextParentAccountId === accountId) {
            throw new BadRequestException('An account cannot be its own parent.');
          }

          const parentAccount = nextParentAccountId ? await this.findActiveParentAccount(companyId, nextParentAccountId, tx) : null;
          const descendants = await this.findDescendantAccounts(companyId, accountId, tx);

          if (parentAccount && descendants.some((descendant) => descendant.id === parentAccount.id)) {
            throw new BadRequestException('An account cannot be moved under its own child account.');
          }

          assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, currentAccount.accountLevel, settings.segmentDigits);
          assertTypeMatchesParent(nextAccountType, parentAccount);

          if (!customCodes) {
            nextAccountCode = await this.generateNextAccountCode({
              companyId,
              parentAccountId: parentAccount?.id ?? null,
              parentAccountCode: parentAccount?.accountCode ?? null,
              accountLevel: currentAccount.accountLevel,
              accountType: nextAccountType,
              subGroupName: dto.subGroupName,
              excludeAccountId: accountId,
              settings,
              tx,
            });

            for (const descendant of descendants) {
              await tx.chartAccount.update({
                where: { id: descendant.id },
                data: {
                  accountCode: replaceChartAccountCodePrefix(descendant.accountCode, nextAccountCode, currentAccount.accountLevel, settings.segmentDigits),
                  whoModified: String(user.id),
                },
              });
            }
          }
        }

        const nextAccountTitle = dto.accountTitle ?? currentAccount.accountTitle;

        await this.assertUniqueAccountTitleUnderParent({
          companyId,
          parentAccountId: nextParentAccountId,
          accountTitle: nextAccountTitle,
          excludeAccountId: accountId,
          tx,
        });

        await tx.chartAccount.update({
          where: {
            id: accountId,
          },
          data: {
            ...this.toChartAccountData(dto),
            accountCode: nextAccountCode,
            parentAccountId: nextParentAccountId,
            whoModified: String(user.id),
          },
        });

        return this.findAccountOrThrow(companyId, accountId, tx);
      }, MaintenanceTransactionOptions);
      this.signalChartAccountsChanged(companyId);

      return {
        message: 'Chart account updated.',
        account: (await this.mapChartAccountsWithAuditUsers([account]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A chart account with this code already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateChartAccountStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.authorizeManage(user, companyId, PermissionAction.UPDATE);
    const accountId = parsePositiveBigIntId(id);

    const account = await this.prisma.$transaction(async (tx) => {
      const currentAccount = await this.findAccountOrThrow(companyId, accountId, tx);
      if (dto.status === ChartAccountStatus.ACTIVE && currentAccount.parentAccountId) {
        const parentAccount = await this.findAccountOrThrow(companyId, currentAccount.parentAccountId, tx);

        if (parentAccount.status !== ChartAccountStatus.ACTIVE) {
          throw new BadRequestException('Activate the parent account first.');
        }
      }

      if (dto.status === ChartAccountStatus.INACTIVE) {
        const descendantIds = (await this.findDescendantAccounts(companyId, accountId, tx)).map((descendant) => descendant.id);
        const deactivatedIds = [accountId, ...descendantIds];

        await this.assertRequiredRolesStillFit(tx, companyId, deactivatedIds, { status: ChartAccountStatus.INACTIVE });
        await tx.chartAccount.updateMany({
          where: { companyId, id: { in: descendantIds }, status: ChartAccountStatus.ACTIVE },
          data: { status: ChartAccountStatus.INACTIVE, whoModified: String(user.id) },
        });
        await tx.bankAccount.updateMany({
          where: { companyId, coaId: { in: deactivatedIds } },
          data: { status: ChartAccountStatus.INACTIVE },
        });
      }

      return tx.chartAccount.update({
        where: {
          id: accountId,
        },
        data: {
          status: dto.status,
          whoModified: String(user.id),
        },
        include: ChartAccountInclude,
      });
    }, MaintenanceTransactionOptions);
    this.signalChartAccountsChanged(companyId);

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Chart account activated.' : 'Chart account deactivated.',
      account: (await this.mapChartAccountsWithAuditUsers([account]))[0],
    };
  }

  async remove(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.authorizeManage(user, companyId, PermissionAction.UPDATE);
    const accountId = parsePositiveBigIntId(id);

    await this.prisma.$transaction(async (tx) => {
      await this.findAccountOrThrow(companyId, accountId, tx);
      const usage = await tx.chartAccount.findUniqueOrThrow({
        where: { id: accountId },
        select: { _count: { select: ChartAccountUsageCount } },
      });
      const usedBy = Object.entries(usage._count).filter(([, count]) => count > 0);
      if (usedBy.length > 0) {
        throw new BadRequestException(
          `This account cannot be deleted because it is used (${usedBy.map(([relation]) => ChartAccountUsageLabels[relation] ?? relation).join(', ')}). Deactivate it instead.`,
        );
      }

      await tx.chartAccount.update({
        where: { id: accountId },
        data: { status: ChartAccountStatus.INACTIVE, deletedAt: new Date(), whoModified: String(user.id) },
      });
    }, MaintenanceTransactionOptions);

    return { message: 'Chart account deleted.' };
  }

  private async assertRequiredRolesStillFit(
    tx: Prisma.TransactionClient,
    companyId: number,
    accountIds: bigint[],
    next: { status?: ChartAccountStatus; accountType?: ChartAccountType; isPostingAccount?: boolean },
  ) {
    const mappings = await tx.companyAccountMapping.findMany({
      where: { companyId, chartAccountId: { in: accountIds } },
      include: { chartAccount: true },
    });
    const brokenRoles = mappings.flatMap(({ moduleCode, accountRole, chartAccount }) => {
      const role = StandardDefaultAccountMappings.find((entry) => entry.required && entry.moduleCode === moduleCode && entry.accountRole === accountRole);
      const breaks = role && !getAccountRoleIssue(role, chartAccount) && getAccountRoleIssue(role, { ...chartAccount, ...next });
      return breaks ? [`${role.label} (${chartAccount.accountCode} ${chartAccount.accountTitle})`] : [];
    });

    if (brokenRoles.length > 0) {
      throw new BadRequestException(
        `This change would break required default accounts: ${brokenRoles.join(', ')}. Choose another account for them in Default Accounts first.`,
      );
    }
  }

  private async findDescendantAccounts(companyId: number, accountId: bigint, tx: Prisma.TransactionClient) {
    const descendants: { id: bigint; accountCode: string }[] = [];
    let parentIds = [accountId];

    while (parentIds.length > 0) {
      const children = await tx.chartAccount.findMany({
        where: { companyId, parentAccountId: { in: parentIds } },
        select: { id: true, accountCode: true },
      });

      descendants.push(...children);
      parentIds = children.map((child) => child.id);
    }

    return descendants;
  }

  private async mapChartAccountsWithAuditUsers(accounts: ChartAccountPayload[]): Promise<ChartAccountResponse[]> {
    const userNames = await this.getChartAccountAuditUserNames(accounts);

    return accounts.map((account) => mapChartAccount(account, userNames));
  }

  private async findAccountOptions({ companyId, query }: { companyId: number; query: GetChartAccountListQueryDto }) {
    const parentAccountId = parseOptionalPositiveBigIntIdOrUndefined(query.parentAccountId, 'parentAccountId');
    const search = query.search?.trim();
    const accounts = await this.prisma.chartAccount.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
        ...(query.accountLevel ? { accountLevel: query.accountLevel } : {}),
        ...(query.accountType ? { accountType: query.accountType } : {}),
        ...(query.accountNature ? { accountNature: query.accountNature } : {}),
        ...(query.postingOnly === true ? { isPostingAccount: true } : {}),
        ...(parentAccountId !== undefined ? { parentAccountId } : {}),
        ...(search
          ? {
              OR: [{ accountCode: { contains: search, mode: 'insensitive' } }, { accountTitle: { contains: search, mode: 'insensitive' } }],
            }
          : {}),
      },
      select: {
        id: true,
        accountCode: true,
        accountTitle: true,
        accountType: true,
        accountNature: true,
        status: true,
      },
      orderBy: [{ accountCode: 'asc' }, { accountTitle: 'asc' }, { id: 'asc' }],
    });

    return accounts.map((account) => ({
      id: account.id.toString(),
      accountCode: account.accountCode,
      accountTitle: account.accountTitle,
      accountType: account.accountType,
      accountNature: account.accountNature,
      status: account.status,
    }));
  }

  private async mapChartAccountTreeWithAuditUsers(accounts: ChartAccountPayload[]): Promise<ChartAccountTreeResponse[]> {
    const userNames = await this.getChartAccountAuditUserNames(accounts);

    return buildChartAccountTree(accounts).map((account) => mapChartAccountTreeNode(account, userNames));
  }

  private async getChartAccountAuditUserNames(accounts: ChartAccountPayload[]) {
    return resolveAuditUserNames(
      this.core,
      accounts.flatMap((account) => [parseChartAccountAuditUserId(account.whoCreated), parseChartAccountAuditUserId(account.whoModified)]),
    );
  }

  private async generateNextAccountCode({
    companyId,
    parentAccountId,
    parentAccountCode,
    accountLevel,
    accountType,
    subGroupName,
    excludeAccountId,
    settings,
    tx = this.prisma,
  }: {
    companyId: number;
    parentAccountId: bigint | null;
    parentAccountCode: string | null;
    accountLevel: ChartAccountLevel;
    accountType?: ChartAccountType | null;
    subGroupName?: string;
    excludeAccountId?: bigint;
    settings: ChartCodeSettings;
    tx?: Prisma.TransactionClient;
  }) {
    const siblings = await tx.chartAccount.findMany({
      where: {
        companyId,
        parentAccountId,
        accountLevel,
        ...(excludeAccountId
          ? {
              id: {
                not: excludeAccountId,
              },
            }
          : {}),
      },
      select: {
        accountCode: true,
      },
      orderBy: {
        accountCode: 'asc',
      },
    });

    return generateNextAccountCodeFromSiblings({
      parentCode: parentAccountCode,
      accountLevel,
      siblingCodes: siblings.map((sibling) => sibling.accountCode),
      accountType,
      subGroupName,
      settings,
    });
  }

  private async findAccountOrThrow(companyId: number, accountId: bigint, tx: Prisma.TransactionClient = this.prisma) {
    const account = await tx.chartAccount.findFirst({
      where: {
        id: accountId,
        companyId,
        deletedAt: null,
      },
      include: ChartAccountInclude,
    });

    if (!account) {
      throw new NotFoundException('Chart account not found.');
    }

    return account;
  }

  private async findActiveParentAccount(companyId: number, parentAccountId: bigint, tx: Prisma.TransactionClient = this.prisma) {
    const parentAccount = await this.findAccountOrThrow(companyId, parentAccountId, tx);

    if (parentAccount.status !== ChartAccountStatus.ACTIVE) {
      throw new BadRequestException('Select an active parent account.');
    }

    return parentAccount;
  }

  private async authorizeManage(user: AuthUser, companyId: number, action: PermissionAction) {
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ChartOfAccountsModuleCode, action, 'You do not have permission to manage chart accounts.');
  }

  private async assertUniqueAccountTitleUnderParent({
    companyId,
    parentAccountId,
    accountTitle,
    excludeAccountId,
    tx = this.prisma,
  }: {
    companyId: number;
    parentAccountId: bigint | null;
    accountTitle: string;
    excludeAccountId?: bigint;
    tx?: Prisma.TransactionClient;
  }) {
    const normalizedTitle = accountTitle.trim();

    if (!normalizedTitle) {
      throw new BadRequestException('Account title is required.');
    }

    const duplicateAccount = await tx.chartAccount.findFirst({
      where: {
        companyId,
        parentAccountId,
        deletedAt: null,
        accountTitle: {
          equals: normalizedTitle,
          mode: 'insensitive',
        },
        ...(excludeAccountId
          ? {
              id: {
                not: excludeAccountId,
              },
            }
          : {}),
      },
      select: { id: true },
    });

    if (duplicateAccount) {
      throw new ConflictException('An account with this title already exists under the selected parent.');
    }
  }

  private toChartAccountData(dto: CreateChartAccountDto | UpdateChartAccountDto) {
    return {
      ...(dto.accountTitle !== undefined ? { accountTitle: dto.accountTitle.trim() } : {}),
      ...(dto.accountType !== undefined ? { accountType: dto.accountType } : {}),
      ...(dto.accountNature !== undefined ? { accountNature: dto.accountNature } : {}),
      ...(dto.accountGroup !== undefined ? { accountGroup: toAccountGroupJson(dto.accountGroup) } : {}),
      ...(dto.statementSection !== undefined ? { statementSection: cleanOptional(dto.statementSection) } : {}),
      ...(dto.reportAlias !== undefined ? { reportAlias: cleanOptional(dto.reportAlias) } : {}),
      ...(dto.description !== undefined ? { description: cleanOptional(dto.description) } : {}),
      ...(dto.isPostingAccount !== undefined ? { isPostingAccount: dto.isPostingAccount } : {}),
      ...(dto.withSubsidiary !== undefined ? { withSubsidiary: dto.withSubsidiary } : {}),
      ...(dto.contraAccount !== undefined ? { contraAccount: dto.contraAccount } : {}),
      ...(dto.showTotal !== undefined ? { showTotal: dto.showTotal } : {}),
      ...(dto.orderNo !== undefined ? { orderNo: dto.orderNo } : {}),
      ...(dto.currencyCode !== undefined
        ? {
            currencyCode: cleanCurrencyCode(dto.currencyCode),
          }
        : {}),
    };
  }
}

function buildChartAccountTree(accounts: ChartAccountTreePayload[]): ChartAccountTreePayload[] {
  const nodeById = new Map<string, ChartAccountTreePayload>();
  const rootNodes: ChartAccountTreePayload[] = [];

  for (const account of accounts) {
    nodeById.set(account.id.toString(), {
      ...account,
      children: [],
    });
  }

  for (const account of nodeById.values()) {
    if (!account.parentAccountId) {
      rootNodes.push(account);
      continue;
    }

    const parent = nodeById.get(account.parentAccountId.toString());

    if (!parent) {
      rootNodes.push(account);
      continue;
    }

    parent.children?.push(account);
  }

  return rootNodes;
}

function requireCustomAccountCode(code: string | undefined, accountLevel: ChartAccountLevel, settings: ChartCodeSettings) {
  const accountCode = code?.trim() ?? '';
  if (!accountCode) {
    throw new BadRequestException('Enter an Account Code. Module Settings sets Chart of Accounts codes to be typed by users.');
  }
  const reason = codePatternReason(accountCode, accountLevel, settings.codePatterns);
  if (reason) {
    throw new BadRequestException(`Account code ${accountCode} does not fit this company's code pattern. ${reason}`);
  }
  return accountCode;
}

function isCodeEditable(settings: ChartCodeSettings) {
  return settings.codeMode === 'CUSTOM' || settings.allowCodeOverride;
}

function assertCodeFits(
  code: string,
  accountLevel: ChartAccountLevel,
  accountType: ChartAccountType | null | undefined,
  parentCode: string | null,
  settings: ChartCodeSettings,
) {
  const reason = validateAccountCode({ code, accountLevel, accountType, parentCode, settings });
  if (reason) {
    throw new BadRequestException(reason);
  }
}

function assertTypeMatchesParent(accountType: ChartAccountType | null | undefined, parent: { accountType: ChartAccountType | null } | null) {
  if (parent?.accountType && accountType && accountType !== parent.accountType) {
    throw new BadRequestException(`Account type must match the parent account (${parent.accountType}).`);
  }
}

function assertPostingOnlySpecific(isPostingAccount: boolean | undefined, accountLevel: ChartAccountLevel) {
  if (isPostingAccount === true && accountLevel !== ChartAccountLevel.SPECIFIC) {
    throw new BadRequestException('Only a Specific Account can be a posting account.');
  }
}

const ChartAccountUsageCount = {
  childAccounts: { where: { deletedAt: null } },
  bankAccounts: true,
  discounts: true,
  partyDefaultReceivableAccounts: true,
  partyCustomerAdvanceAccounts: true,
  partyDefaultPayableAccounts: true,
  partyVendorAdvanceAccounts: true,
  disbursementTypes: true,
  collectionTypes: true,
  serviceMaintenanceRevenueAccounts: true,
  itemCategoryInventoryAccounts: true,
  itemCategorySalesAccounts: true,
  itemCategoryCostOfSalesAccounts: true,
  itemCategoryExpenseAccounts: true,
  companyAccountMappings: true,
  journalVoucherDetails: true,
  purchaseJournalDetails: true,
  accountsPayableVouchers: true,
  accountsPayableVoucherDetails: true,
  officialReceipts: true,
  serviceInvoices: true,
  collectionReceipts: true,
  bankDepositItems: true,
  billingInvoices: true,
  billings: true,
  billingStatements: true,
  journalEntryDetails: true,
  acknowledgementReceipts: true,
  provisionalReceipts: true,
  cashAdvances: true,
  cashAdvanceTypeAdvanceAccounts: true,
  officialReceiptDetails: true,
  collectionReceiptDetails: true,
  acknowledgementReceiptDetails: true,
  advancesToSuppliers: true,
  cashVouchers: true,
  cashVoucherDetails: true,
  disbursementVouchers: true,
  disbursementVoucherDetails: true,
  pettyCashVoucherExpenseDetails: true,
  requestForPaymentExpenseDetails: true,
  revolvingFundExpenseDetails: true,
  pettyCashReplenishmentExpenseDetails: true,
  revolvingFundReplenishmentExpenseDetails: true,
  funds: true,
  cashShortFunds: true,
  cashOverFunds: true,
} satisfies Prisma.ChartAccountCountOutputTypeSelect;

const ChartAccountUsageLabels: Record<string, string> = {
  childAccounts: 'child accounts',
  bankAccounts: 'Bank Accounts',
  companyAccountMappings: 'Default Accounts',
  discounts: 'Discounts',
  journalEntryDetails: 'journal entries',
  funds: 'Funds',
};
