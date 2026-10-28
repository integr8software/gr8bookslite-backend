import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SaveCashAdvanceSettingsDto } from './save-cash-advance-settings.dto';

export const DefaultCashAdvanceSettings = {
  dueOffset: 24,
  dueOffsetUnit: 'HOURS' as const,
  defaultLimit: null as number | null,
  allowPartyLimitOverride: true,
  allowConcurrentRequests: true,
};

export type CashAdvanceSettings = {
  dueOffset: number;
  dueOffsetUnit: 'HOURS' | 'DAYS';
  defaultLimit: number | null;
  allowPartyLimitOverride: boolean;
  allowConcurrentRequests: boolean;
};

@Injectable()
export class ModuleSettingsService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get companySettings() {
    return this.books.persistence.moduleSetting;
  }

  async list(user: AuthUser) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const modules = await this.core.findManyModules({
      where: { isActive: true },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      select: { code: true, name: true, description: true },
    });
    return { modules, cashAdvance: await this.getCashAdvanceSettings(companyId) };
  }

  async getCashAdvanceSettings(companyId: number): Promise<CashAdvanceSettings> {
    const row = await this.companySettings.findUnique({ where: { companyId_moduleCode: { companyId, moduleCode: 'CA' } } });
    if (!row || !row.settings || typeof row.settings !== 'object' || Array.isArray(row.settings)) return { ...DefaultCashAdvanceSettings };
    const settings = row.settings as Record<string, unknown>;
    return {
      dueOffset:
        typeof settings.dueOffset === 'number' && Number.isInteger(settings.dueOffset) && settings.dueOffset > 0
          ? settings.dueOffset
          : DefaultCashAdvanceSettings.dueOffset,
      dueOffsetUnit: settings.dueOffsetUnit === 'DAYS' ? 'DAYS' : 'HOURS',
      defaultLimit:
        typeof settings.defaultLimit === 'number' && Number.isFinite(settings.defaultLimit) && settings.defaultLimit >= 0 ? settings.defaultLimit : null,
      allowPartyLimitOverride: typeof settings.allowPartyLimitOverride === 'boolean' ? settings.allowPartyLimitOverride : true,
      allowConcurrentRequests: typeof settings.allowConcurrentRequests === 'boolean' ? settings.allowConcurrentRequests : true,
    };
  }

  async saveCashAdvanceSettings(user: AuthUser, dto: SaveCashAdvanceSettingsDto) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const settings: CashAdvanceSettings = {
      dueOffset: dto.dueOffset,
      dueOffsetUnit: dto.dueOffsetUnit,
      defaultLimit: dto.defaultLimit ?? null,
      allowPartyLimitOverride: dto.allowPartyLimitOverride,
      allowConcurrentRequests: dto.allowConcurrentRequests,
    };
    await this.companySettings.upsert({
      where: { companyId_moduleCode: { companyId, moduleCode: 'CA' } },
      create: { companyId, moduleCode: 'CA', settings: settings, updatedByUserId: user.id },
      update: { settings: settings, updatedByUserId: user.id },
    });
    return { cashAdvance: settings };
  }

  private getCompanyId(user: AuthUser): number {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    return user.companyId;
  }
}
