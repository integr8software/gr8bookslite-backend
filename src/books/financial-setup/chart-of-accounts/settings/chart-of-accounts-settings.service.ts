import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { ModuleSettingsService } from '../../../system-administration/module-settings/module-settings.service';
import { codePatternReason, validateAccountCode } from '../utils/chart-account-code.util';
import {
  assertValidCodeSettings,
  ChartOfAccountsSettingsModuleCode,
  toChartCodeSettings,
  type ChartAccountCodeMode,
  type ChartCodeSettings,
} from './chart-code-settings';
import type { SaveChartOfAccountsSettingsDto } from './dto/chart-of-accounts-settings.dto';

export { ChartOfAccountsSettingsModuleCode } from './chart-code-settings';

@Injectable()
export class ChartOfAccountsSettingsService implements OnModuleInit {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  onModuleInit() {
    this.moduleSettings.registerContributor('chartOfAccounts', (companyId) => this.getSettings(companyId));
  }

  async getSettings(companyId: number): Promise<ChartCodeSettings> {
    const { company } = await this.moduleSettings.readLayers(companyId, null, ChartOfAccountsSettingsModuleCode);
    return toChartCodeSettings(company);
  }

  async getCodeMode(companyId: number): Promise<ChartAccountCodeMode> {
    return (await this.getSettings(companyId)).codeMode;
  }

  async save(user: AuthUser, dto: SaveChartOfAccountsSettingsDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');

    const settings = toChartCodeSettings({ ...dto, subGroups: dto.subGroups.map((group) => ({ ...group, name: group.name.trim() })) });
    assertValidCodeSettings(settings);
    if (settings.codeMode === 'STRUCTURED' || Object.keys(settings.codePatterns).length > 0) {
      await this.assertExistingCodesFit(companyId, settings);
    }

    await this.moduleSettings.writeLayer(companyId, null, ChartOfAccountsSettingsModuleCode, settings, user.id);
    return { chartOfAccounts: settings };
  }

  private async assertExistingCodesFit(companyId: number, settings: ChartCodeSettings) {
    const accounts = await this.prismaProvider.persistence.chartAccount.findMany({
      where: { companyId, deletedAt: null },
      select: { id: true, parentAccountId: true, accountCode: true, accountLevel: true, accountType: true },
    });
    const codeById = new Map(accounts.map((account) => [account.id, account.accountCode]));
    const problems = accounts.flatMap((account) => {
      const reason =
        settings.codeMode === 'CUSTOM'
          ? codePatternReason(account.accountCode, account.accountLevel, settings.codePatterns)
          : validateAccountCode({
              code: account.accountCode,
              accountLevel: account.accountLevel,
              accountType: account.accountType,
              parentCode: account.parentAccountId ? (codeById.get(account.parentAccountId) ?? null) : null,
              settings,
            });
      return reason ? [{ code: account.accountCode, reason }] : [];
    });

    if (problems.length > 0) {
      throw new BadRequestException(`${problems.length} account(s) do not match the new code format, for example ${problems[0].code}: ${problems[0].reason}`);
    }
  }
}
