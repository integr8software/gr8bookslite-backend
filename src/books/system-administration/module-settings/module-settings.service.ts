import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '#gr8neo/prisma/books';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { EntitlementService } from '../../../common/access/entitlements/entitlement.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import {
  CashAdvanceRefundDocumentTypes,
  SaveCashAdvanceSettingsDto,
  type CashAdvanceJvReleaseMode,
  type CashAdvanceRefundDocumentType,
} from './save-cash-advance-settings.dto';

export const DefaultCashAdvanceSettings = {
  approvalAmountEnabled: false,
  autoCloseEnabled: true,
  journalVoucherReleaseMode: 'COMBINED' as const,
  dueOffset: 24,
  dueOffsetUnit: 'HOURS' as const,
  defaultLiquidationDueDays: 7,
  allowLiquidationTermOverride: false,
  defaultLimit: null as number | null,
  allowPartyLimitOverride: true,
  allowConcurrentRequests: false,
  allowMultipleRefundDestinations: false,
  allowedRefundDocumentTypes: ['AR'] as CashAdvanceRefundDocumentType[],
};

export type CashAdvanceSettings = {
  approvalAmountEnabled: boolean;
  autoCloseEnabled: boolean;
  journalVoucherReleaseMode: CashAdvanceJvReleaseMode;
  dueOffset: number;
  dueOffsetUnit: 'HOURS' | 'DAYS';
  defaultLiquidationDueDays: number;
  allowLiquidationTermOverride: boolean;
  defaultLimit: number | null;
  allowPartyLimitOverride: boolean;
  allowConcurrentRequests: boolean;
  allowMultipleRefundDestinations: boolean;
  allowedRefundDocumentTypes: CashAdvanceRefundDocumentType[];
};

@Injectable()
export class ModuleSettingsService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly entitlements: EntitlementService,
  ) {}

  private get companySettings() {
    return this.books.persistence.moduleSetting;
  }

  async list(user: AuthUser, requestedBranchUnitId?: string) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = requestedBranchUnitId ? Number(requestedBranchUnitId) : null;
    if (branchUnitId !== null) await this.assertBranch(companyId, branchUnitId);
    const subscribedModuleCodes = (await this.entitlements.getCompanyAllowedModules(companyId)).map((module) => module.code);
    const modules = await this.core.findManyModules({
      where: { isActive: true, code: { in: subscribedModuleCodes } },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      select: { code: true, name: true, description: true },
    });
    const branches = await this.core.findManyCompanyUnits({
      where: {
        companyId,
        isActive: true,
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, code: true },
    });
    return { modules, branches, cashAdvance: await this.getCashAdvanceSettings(companyId, branchUnitId) };
  }

  async getCashAdvanceSettings(
    companyId: number,
    branchUnitId?: number | null,
    { moduleSetting }: Pick<Prisma.TransactionClient, 'moduleSetting'> = this.books.persistence,
  ): Promise<CashAdvanceSettings> {
    const companyWhere = { companyId, branchUnitId: null, moduleCode: 'CA' };
    const branch = branchUnitId ? await moduleSetting.findFirst({ where: { ...companyWhere, branchUnitId } }) : null;
    const settings = settingValues((branch ?? (await moduleSetting.findFirst({ where: companyWhere })))?.settings);
    const companyFallback =
      branch &&
      (typeof settings.autoCloseEnabled !== 'boolean' ||
        (settings.journalVoucherReleaseMode !== 'COMBINED' && settings.journalVoucherReleaseMode !== 'SEPARATE'))
        ? settingValues((await moduleSetting.findFirst({ where: companyWhere }))?.settings)
        : {};
    const autoClose = branch && typeof settings.autoCloseEnabled !== 'boolean' ? companyFallback.autoCloseEnabled : settings.autoCloseEnabled;
    const journalVoucherReleaseMode =
      branch && settings.journalVoucherReleaseMode !== 'COMBINED' && settings.journalVoucherReleaseMode !== 'SEPARATE'
        ? companyFallback.journalVoucherReleaseMode
        : settings.journalVoucherReleaseMode;
    return {
      approvalAmountEnabled: settings.approvalAmountEnabled === true,
      autoCloseEnabled: typeof autoClose === 'boolean' ? autoClose : DefaultCashAdvanceSettings.autoCloseEnabled,
      journalVoucherReleaseMode: journalVoucherReleaseMode === 'SEPARATE' ? 'SEPARATE' : 'COMBINED',
      dueOffset:
        typeof settings.dueOffset === 'number' && Number.isInteger(settings.dueOffset) && settings.dueOffset > 0 && settings.dueOffset <= 8760
          ? settings.dueOffset
          : DefaultCashAdvanceSettings.dueOffset,
      dueOffsetUnit: settings.dueOffsetUnit === 'DAYS' ? 'DAYS' : 'HOURS',
      defaultLiquidationDueDays:
        typeof settings.defaultLiquidationDueDays === 'number' &&
        Number.isInteger(settings.defaultLiquidationDueDays) &&
        settings.defaultLiquidationDueDays >= 0 &&
        settings.defaultLiquidationDueDays <= 3650
          ? settings.defaultLiquidationDueDays
          : DefaultCashAdvanceSettings.defaultLiquidationDueDays,
      allowLiquidationTermOverride:
        typeof settings.allowLiquidationTermOverride === 'boolean'
          ? settings.allowLiquidationTermOverride
          : DefaultCashAdvanceSettings.allowLiquidationTermOverride,
      defaultLimit:
        typeof settings.defaultLimit === 'number' && Number.isFinite(settings.defaultLimit) && settings.defaultLimit >= 0 ? settings.defaultLimit : null,
      allowPartyLimitOverride: typeof settings.allowPartyLimitOverride === 'boolean' ? settings.allowPartyLimitOverride : true,
      allowConcurrentRequests:
        typeof settings.allowConcurrentRequests === 'boolean' ? settings.allowConcurrentRequests : DefaultCashAdvanceSettings.allowConcurrentRequests,
      allowMultipleRefundDestinations: typeof settings.allowMultipleRefundDestinations === 'boolean' ? settings.allowMultipleRefundDestinations : false,
      allowedRefundDocumentTypes:
        Array.isArray(settings.allowedRefundDocumentTypes) &&
        settings.allowedRefundDocumentTypes.length > 0 &&
        settings.allowedRefundDocumentTypes.every((type) => CashAdvanceRefundDocumentTypes.some((allowed) => allowed === type))
          ? [...new Set(settings.allowedRefundDocumentTypes as CashAdvanceRefundDocumentType[])]
          : [...DefaultCashAdvanceSettings.allowedRefundDocumentTypes],
    };
  }

  async saveCashAdvanceSettings(user: AuthUser, dto: SaveCashAdvanceSettingsDto) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const branchUnitId = dto.branchUnitId ?? null;
    if (branchUnitId !== null) await this.assertBranch(companyId, branchUnitId);
    const current =
      dto.autoCloseEnabled === undefined || dto.allowedRefundDocumentTypes === undefined || dto.journalVoucherReleaseMode === undefined
        ? await this.getCashAdvanceSettings(companyId, branchUnitId)
        : null;
    const settings: CashAdvanceSettings = {
      approvalAmountEnabled: dto.approvalAmountEnabled ?? false,
      autoCloseEnabled: dto.autoCloseEnabled ?? current?.autoCloseEnabled ?? DefaultCashAdvanceSettings.autoCloseEnabled,
      journalVoucherReleaseMode: dto.journalVoucherReleaseMode ?? current?.journalVoucherReleaseMode ?? DefaultCashAdvanceSettings.journalVoucherReleaseMode,
      dueOffset: dto.dueOffset,
      dueOffsetUnit: dto.dueOffsetUnit,
      defaultLiquidationDueDays: dto.defaultLiquidationDueDays ?? DefaultCashAdvanceSettings.defaultLiquidationDueDays,
      allowLiquidationTermOverride: dto.allowLiquidationTermOverride ?? DefaultCashAdvanceSettings.allowLiquidationTermOverride,
      defaultLimit: dto.defaultLimit ?? null,
      allowPartyLimitOverride: dto.allowPartyLimitOverride,
      allowConcurrentRequests: dto.allowConcurrentRequests,
      allowMultipleRefundDestinations: dto.allowMultipleRefundDestinations ?? false,
      allowedRefundDocumentTypes:
        dto.allowedRefundDocumentTypes ?? current?.allowedRefundDocumentTypes ?? DefaultCashAdvanceSettings.allowedRefundDocumentTypes,
    };
    const existing = await this.companySettings.findFirst({ where: { companyId, branchUnitId, moduleCode: 'CA' }, select: { id: true } });
    if (existing) {
      await this.companySettings.update({ where: { id: existing.id }, data: { settings, updatedByUserId: user.id } });
    } else {
      await this.companySettings.create({ data: { companyId, branchUnitId, moduleCode: 'CA', settings, updatedByUserId: user.id } });
    }
    return { cashAdvance: settings };
  }

  private async assertBranch(companyId: number, branchUnitId: number): Promise<void> {
    if (!Number.isSafeInteger(branchUnitId) || branchUnitId < 1) throw new BadRequestException('Select an active branch.');
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        id: branchUnitId,
        companyId,
        isActive: true,
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select an active branch.');
  }

  private getCompanyId(user: AuthUser): number {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    return user.companyId;
  }
}

function settingValues(settings?: Prisma.JsonValue) {
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
}
