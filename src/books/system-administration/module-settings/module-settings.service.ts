import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { EntitlementService } from '../../../common/access/entitlements/entitlement.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';

export type ModuleSettingValues = Record<string, unknown>;

/** The persisted layers for one module: the company default row and an optional branch override row. */
export type ModuleSettingLayers = {
  company: ModuleSettingValues;
  branch: ModuleSettingValues | null;
};

export type ModuleSettingClient = Pick<Prisma.TransactionClient, 'moduleSetting'>;

/** Supplies a module's effective settings for the shared Module Settings response. */
export type ModuleSettingsContributor = (companyId: number, branchUnitId: number | null) => Promise<unknown>;

/**
 * Shared Module Settings infrastructure: module discovery, branch scope, layered JSON
 * persistence, and contributor registration. Module-specific rules, defaults, validation
 * and permissions belong to the owning module (e.g. Cash Advance `settings/`).
 */
@Injectable()
export class ModuleSettingsService {
  private readonly contributors = new Map<string, ModuleSettingsContributor>();

  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly entitlements: EntitlementService,
  ) {}

  /** Registers a module's effective settings under `key` in `GET /module-settings`. */
  registerContributor(key: string, contributor: ModuleSettingsContributor) {
    this.contributors.set(key, contributor);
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
    const contributed = await Promise.all(
      [...this.contributors.entries()].map(async ([key, contributor]) => [key, await contributor(companyId, branchUnitId)] as const),
    );
    return { modules, branches, ...Object.fromEntries(contributed) };
  }

  async readLayers(
    companyId: number,
    branchUnitId: number | null | undefined,
    moduleCode: string,
    { moduleSetting }: ModuleSettingClient = this.books.persistence,
  ): Promise<ModuleSettingLayers> {
    const companyWhere = { companyId, branchUnitId: null, moduleCode };
    const [company, branch] = await Promise.all([
      moduleSetting.findFirst({ where: companyWhere, orderBy: { id: 'asc' } }),
      branchUnitId ? moduleSetting.findFirst({ where: { ...companyWhere, branchUnitId }, orderBy: { id: 'asc' } }) : null,
    ]);
    return { company: settingValues(company?.settings), branch: branch ? settingValues(branch.settings) : null };
  }

  async writeLayer(companyId: number, branchUnitId: number | null, moduleCode: string, settings: Prisma.InputJsonObject, userId: number) {
    const moduleSetting = this.books.persistence.moduleSetting;
    const existing = await moduleSetting.findFirst({ where: { companyId, branchUnitId, moduleCode }, orderBy: { id: 'asc' }, select: { id: true } });
    if (existing) {
      await moduleSetting.update({ where: { id: existing.id }, data: { settings, updatedByUserId: userId } });
    } else {
      await moduleSetting.create({ data: { companyId, branchUnitId, moduleCode, settings, updatedByUserId: userId } });
    }
  }

  /** Removes a branch override so the branch inherits the company values again. */
  async removeBranchLayer(companyId: number, branchUnitId: number, moduleCode: string) {
    await this.books.persistence.moduleSetting.deleteMany({ where: { companyId, branchUnitId, moduleCode } });
  }

  async assertBranch(companyId: number, branchUnitId: number): Promise<void> {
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

function settingValues(settings?: Prisma.JsonValue | null): ModuleSettingValues {
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
}
