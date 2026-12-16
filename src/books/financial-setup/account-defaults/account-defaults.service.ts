import { BadRequestException, Injectable } from '@nestjs/common';
import { DefaultAccountUsageType } from '#gr8neo/prisma/books';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CashVoucherSettingsPermissionCode } from '../../../common/constants/module-permission-catalog.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { StandardDefaultAccountMappings, type AccountRoleDefinition } from '../chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getAccountRoleIssue } from '../chart-of-accounts/utils/system-account-groups.util';
import type { AccountDefaultMappingDto, UpdateAccountDefaultsDto } from './dto/account-defaults.dto';

// Cash on Hand roles are edited in Cash Voucher Settings (decision 2026-12-11).
const isCashVoucherRole = (role: AccountRoleDefinition) =>
  (role.moduleCode === 'CV' && role.accountRole === 'CASH_ON_HAND') || (role.moduleCode === 'BM' && role.accountRole === 'CASH_ON_HAND_PARENT');

// The supplier payments AP group repeats Parties' Accounts Payable Group; the setup wizard hides it and keeps its saved mapping (decision 2026-12-15).
const isHiddenInSetup = (role: AccountRoleDefinition) => role.moduleCode === 'CD' && role.accountRole === 'ACCOUNTS_PAYABLE_PARENT';

type ScopePermission = { moduleCode: string; action: PermissionAction };

/**
 * Who edits which roles. Default Accounts (DFA, tax roles included) uses view/update;
 * Cash Voucher Settings need CV_SETTINGS:update to view and save; the setup wizard needs COA:create.
 */
export const AccountDefaultsScopes: Record<
  'general' | 'cashVoucher' | 'setup',
  { name: string; view: ScopePermission; update: ScopePermission; includes: (role: AccountRoleDefinition) => boolean }
> = {
  general: {
    name: 'Default Accounts',
    view: { moduleCode: 'DFA', action: PermissionAction.VIEW },
    update: { moduleCode: 'DFA', action: PermissionAction.UPDATE },
    includes: (role) => !isCashVoucherRole(role),
  },
  cashVoucher: {
    name: 'Cash Voucher Settings',
    view: { moduleCode: CashVoucherSettingsPermissionCode, action: PermissionAction.UPDATE },
    update: { moduleCode: CashVoucherSettingsPermissionCode, action: PermissionAction.UPDATE },
    includes: isCashVoucherRole,
  },
  setup: {
    name: 'Default Accounts',
    view: { moduleCode: 'COA', action: PermissionAction.CREATE },
    update: { moduleCode: 'COA', action: PermissionAction.CREATE },
    includes: (role) => !isHiddenInSetup(role),
  },
};

export type AccountDefaultsScope = keyof typeof AccountDefaultsScopes;

@Injectable()
export class AccountDefaultsService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser, scope: AccountDefaultsScope) {
    const companyId = getActiveCompanyId(user);
    await this.authorize(user, companyId, scope, 'view');

    return { roles: await this.findRoles(companyId, scope) };
  }

  async update(user: AuthUser, scope: AccountDefaultsScope, dto: UpdateAccountDefaultsDto) {
    const companyId = getActiveCompanyId(user);
    await this.authorize(user, companyId, scope, 'update');
    await this.saveMappings(companyId, user.id, dto.mappings, getScopeRoles(scope));

    return { message: `${AccountDefaultsScopes[scope].name} saved.`, roles: await this.findRoles(companyId, scope) };
  }

  /** Validates every mapping against its role, then saves them all in one transaction. Callers check permissions. */
  async saveMappings(
    companyId: number,
    userId: number,
    mappings: AccountDefaultMappingDto[],
    allowedRoles: readonly AccountRoleDefinition[] = StandardDefaultAccountMappings,
  ) {
    const rows = mappings.map((mapping) => {
      const definition = allowedRoles.find((role) => role.moduleCode === mapping.moduleCode && role.accountRole === mapping.accountRole);
      if (!definition) {
        throw new BadRequestException(`Unknown account role ${mapping.moduleCode}:${mapping.accountRole}.`);
      }
      return { definition, chartAccountId: BigInt(mapping.chartAccountId) };
    });

    const accounts = await this.prisma.chartAccount.findMany({
      where: { companyId, id: { in: rows.map((row) => row.chartAccountId) } },
    });
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const problems = rows.flatMap(({ definition, chartAccountId }) => {
      const account = accountById.get(chartAccountId);
      const issue = account ? getAccountRoleIssue(definition, account) : 'was not found in this company';
      return issue ? [`${definition.label} ${issue}.`] : [];
    });

    if (problems.length > 0) {
      throw new BadRequestException(problems.join(' '));
    }

    await this.prisma.$transaction(
      rows.map(({ definition, chartAccountId }) =>
        this.prisma.companyAccountMapping.upsert({
          where: {
            companyId_moduleCode_accountRole: { companyId, moduleCode: definition.moduleCode, accountRole: definition.accountRole },
          },
          create: {
            companyId,
            moduleCode: definition.moduleCode,
            accountRole: definition.accountRole,
            chartAccountId,
            createdByUserId: userId,
            updatedByUserId: userId,
          },
          update: { chartAccountId, updatedByUserId: userId, updatedAt: new Date() },
        }),
      ),
    );
  }

  /** Required Default Accounts roles (tax roles included) that are unset or no longer fit. */
  async findMissingRequiredRoles(companyId: number) {
    const roles = await this.findRoles(companyId, 'general');
    return roles.filter((role) => role.required && role.issue).map((role) => role.label);
  }

  async findRoles(companyId: number, scope: AccountDefaultsScope) {
    const roles = getScopeRoles(scope);
    const mappings = await this.prisma.companyAccountMapping.findMany({
      where: { companyId, moduleCode: { in: [...new Set(roles.map((role) => role.moduleCode))] } },
      include: { chartAccount: true },
    });
    const mappingByKey = new Map(mappings.map((mapping) => [`${mapping.moduleCode}:${mapping.accountRole}`, mapping]));

    return roles.map((role) => {
      const account = mappingByKey.get(`${role.moduleCode}:${role.accountRole}`)?.chartAccount ?? null;

      return {
        moduleCode: role.moduleCode,
        accountRole: role.accountRole,
        label: role.label,
        section: role.section,
        description: role.description,
        required: role.required,
        accountType: role.accountType,
        postingAccount: role.usageType === DefaultAccountUsageType.POSTING,
        account: account ? { id: account.id.toString(), accountCode: account.accountCode, accountTitle: account.accountTitle } : null,
        issue: account ? getAccountRoleIssue(role, account) : role.required ? 'is not set' : null,
      };
    });
  }

  private async authorize(user: AuthUser, companyId: number, scope: AccountDefaultsScope, access: 'view' | 'update') {
    await this.core.assertCompanyAccess(user, companyId);
    const { name, [access]: permission } = AccountDefaultsScopes[scope];
    ensureModuleAction(
      user,
      companyId,
      permission.moduleCode,
      permission.action,
      `You do not have permission to ${access === 'view' ? 'view' : 'manage'} ${name}.`,
    );
  }
}

function getScopeRoles(scope: AccountDefaultsScope): AccountRoleDefinition[] {
  return StandardDefaultAccountMappings.filter((role) => AccountDefaultsScopes[scope].includes(role));
}
