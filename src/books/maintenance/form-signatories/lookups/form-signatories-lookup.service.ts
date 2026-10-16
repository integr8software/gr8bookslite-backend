import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { EntitlementService } from '../../../../common/access/entitlements/entitlement.service';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';

@Injectable()
export class FormSignatoriesLookupService {
  constructor(
    private readonly core: CoreLookupService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly entitlementService: EntitlementService,
  ) {}

  async findOptionsForCompanyUser(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return this.findOptionsForCompany(companyId);
  }

  async findOptionsForCompany(companyId: number) {
    return this.cacheManager.wrap(
      `form-signatories:options:${companyId}`,
      async () => {
        const [units, modules] = await Promise.all([this.core.activeCompanyUnits(companyId), this.entitlementService.getCompanyAllowedModules(companyId)]);
        const sortedModules = [...modules].sort((left, right) => left.name.localeCompare(right.name) || left.code.localeCompare(right.code));

        return {
          branches: units.map((unit) => ({
            id: unit.id,
            companyId: unit.companyId,
            code: unit.code,
            name: unit.name,
            displayName: unit.name,
            type: unit.type,
          })),
          modules: sortedModules.map((module) => ({
            id: module.id,
            code: module.code,
            name: module.name,
          })),
        };
      },
      60 * 1000,
    );
  }
}
