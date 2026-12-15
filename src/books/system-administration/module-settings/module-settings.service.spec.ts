import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { EntitlementService } from '../../../common/access/entitlements/entitlement.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ModuleSettingsService } from './module-settings.service';

// Cash Advance rules, defaults and permissions are covered by
// src/books/cash-disbursements/cash-advance/settings/cash-advance-settings.service.spec.ts.

describe('ModuleSettingsService layered persistence', () => {
  function createService(findFirst = jest.fn()) {
    const moduleSetting = { findFirst, create: jest.fn(), update: jest.fn(), deleteMany: jest.fn() };
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting } } as unknown as BooksPrismaService,
      { findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    return { service, moduleSetting };
  }

  it('reads the company row and the branch row for a module', async () => {
    const findFirst = jest.fn(({ where }: { where: { branchUnitId: number | null } }) =>
      Promise.resolve(where.branchUnitId === null ? { settings: { a: 1 } } : { settings: { b: 2 } }),
    );
    const { service } = createService(findFirst);
    await expect(service.readLayers(12, 4, 'CA')).resolves.toEqual({ company: { a: 1 }, branch: { b: 2 } });
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 12, branchUnitId: null, moduleCode: 'CA' } }));
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 12, branchUnitId: 4, moduleCode: 'CA' } }));
  });

  it('treats missing or malformed rows as empty layers', async () => {
    const { service } = createService(jest.fn().mockResolvedValue({ settings: ['not', 'an', 'object'] }));
    await expect(service.readLayers(12, null, 'CA')).resolves.toEqual({ company: {}, branch: null });
  });

  it('updates an existing row or creates one', async () => {
    const { service, moduleSetting } = createService(jest.fn().mockResolvedValueOnce({ id: 5n }).mockResolvedValueOnce(null));
    await service.writeLayer(12, null, 'CA', { a: 1 }, 9);
    await service.writeLayer(12, 4, 'CA', { b: 2 }, 9);
    expect(moduleSetting.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { settings: { a: 1 }, updatedByUserId: 9 } });
    expect(moduleSetting.create).toHaveBeenCalledWith({ data: { companyId: 12, branchUnitId: 4, moduleCode: 'CA', settings: { b: 2 }, updatedByUserId: 9 } });
  });

  it('removes only the requested branch override', async () => {
    const { service, moduleSetting } = createService();
    await service.removeBranchLayer(12, 4, 'CA');
    expect(moduleSetting.deleteMany).toHaveBeenCalledWith({ where: { companyId: 12, branchUnitId: 4, moduleCode: 'CA' } });
  });
});

describe('ModuleSettingsService available modules', () => {
  it('lists only active modules from the selected company subscription and adds registered module settings', async () => {
    const findManyModules = jest.fn().mockResolvedValue([{ code: 'CA', name: 'Cash Advance', description: null }]);
    const findManyCompanyUnits = jest.fn().mockResolvedValue([]);
    const getCompanyAllowedModules = jest.fn().mockResolvedValue([{ code: 'CA' }, { code: 'PCV' }]);
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null) } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn(), findManyModules, findManyCompanyUnits } as unknown as CoreLookupService,
      { getCompanyAllowedModules } as unknown as EntitlementService,
    );
    const contributor = jest.fn().mockResolvedValue({ dueOffset: 24 });
    service.registerContributor('cashAdvance', contributor);

    const result = await service.list({ id: 9, companyId: 12 } as AuthUser);

    expect(getCompanyAllowedModules).toHaveBeenCalledWith(12);
    expect(findManyModules).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true, code: { in: ['CA', 'PCV'] } } }));
    expect(result.modules).toEqual([{ code: 'CA', name: 'Cash Advance', description: null }]);
    expect(contributor).toHaveBeenCalledWith(12, null);
    expect(result).toMatchObject({ cashAdvance: { dueOffset: 24 } });
  });
});
