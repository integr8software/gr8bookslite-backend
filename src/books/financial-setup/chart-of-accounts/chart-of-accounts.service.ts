import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountLevel, ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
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
import type { ChartAccountPayload, ChartAccountResponse, ChartAccountTreePayload, ChartAccountTreeResponse } from './types/chart-account.type';
import { assertCanCreateAccountLevel, generateNextAccountCodeFromSiblings, replaceChartAccountCodePrefix } from './utils/chart-account-code.util';
import { toAccountGroupJson } from './utils/system-account-groups.util';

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

    assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, query.accountLevel);
    const accountCode = await this.generateNextAccountCode({
      companyId,
      parentAccountId: parentAccount?.id ?? null,
      parentAccountCode: parentAccount?.accountCode ?? null,
      accountLevel: query.accountLevel,
    });

    return {
      accountCode,
    };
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

    try {
      const account = await this.prisma.$transaction<ChartAccountPayload>(async (tx) => {
        const parentAccount = parentAccountId ? await this.findActiveParentAccount(companyId, parentAccountId, tx) : null;

        assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, dto.accountLevel);
        await this.assertUniqueAccountTitleUnderParent({
          companyId,
          parentAccountId: parentAccount?.id ?? null,
          accountTitle: dto.accountTitle,
          tx,
        });
        const accountCode = await this.generateNextAccountCode({
          companyId,
          parentAccountId: parentAccount?.id ?? null,
          parentAccountCode: parentAccount?.accountCode ?? null,
          accountLevel: dto.accountLevel,
          tx,
        });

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
            deletedAt: requestedStatus === ChartAccountStatus.INACTIVE ? new Date() : null,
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

    try {
      const account = await this.prisma.$transaction(async (tx) => {
        const currentAccount = await this.findAccountOrThrow(companyId, accountId, tx);
        const nextParentAccountId = dto.parentAccountId === undefined ? currentAccount.parentAccountId : (parentAccountId ?? null);
        const isReparented = nextParentAccountId !== currentAccount.parentAccountId;
        let nextAccountCode = currentAccount.accountCode;

        if (isReparented) {
          if (nextParentAccountId === accountId) {
            throw new BadRequestException('An account cannot be its own parent.');
          }

          const parentAccount = nextParentAccountId ? await this.findActiveParentAccount(companyId, nextParentAccountId, tx) : null;
          const descendants = await this.findDescendantAccounts(companyId, accountId, tx);

          if (parentAccount && descendants.some((descendant) => descendant.id === parentAccount.id)) {
            throw new BadRequestException('An account cannot be moved under its own child account.');
          }

          assertCanCreateAccountLevel(parentAccount?.accountLevel ?? null, currentAccount.accountLevel);
          nextAccountCode = await this.generateNextAccountCode({
            companyId,
            parentAccountId: parentAccount?.id ?? null,
            parentAccountCode: parentAccount?.accountCode ?? null,
            accountLevel: currentAccount.accountLevel,
            excludeAccountId: accountId,
            tx,
          });

          for (const descendant of descendants) {
            await tx.chartAccount.update({
              where: { id: descendant.id },
              data: {
                accountCode: replaceChartAccountCodePrefix(descendant.accountCode, nextAccountCode, currentAccount.accountLevel),
                whoModified: String(user.id),
              },
            });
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

        await tx.chartAccount.updateMany({
          where: { companyId, id: { in: descendantIds }, status: ChartAccountStatus.ACTIVE },
          data: { status: ChartAccountStatus.INACTIVE, deletedAt: new Date(), whoModified: String(user.id) },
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
          deletedAt: dto.status === ChartAccountStatus.INACTIVE ? new Date() : null,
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
    excludeAccountId,
    tx = this.prisma,
  }: {
    companyId: number;
    parentAccountId: bigint | null;
    parentAccountCode: string | null;
    accountLevel: ChartAccountLevel;
    excludeAccountId?: bigint;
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
    });
  }

  private async findAccountOrThrow(companyId: number, accountId: bigint, tx: Prisma.TransactionClient = this.prisma) {
    const account = await tx.chartAccount.findFirst({
      where: {
        id: accountId,
        companyId,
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
