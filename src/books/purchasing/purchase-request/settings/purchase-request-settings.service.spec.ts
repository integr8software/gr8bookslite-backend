import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { ModuleSettingsService } from '../../../system-administration/module-settings/module-settings.service';
import { DefaultPurchaseRequestSettings, PurchaseRequestSettingsModuleCode, PurchaseRequestSettingsService } from './purchase-request-settings.service';

const manager = { id: 9, companyId: 12, permissions: ['MS:update'] } as unknown as AuthUser;

type Layer = Record<string, unknown> | null;

function createHarness(layers: { company?: Layer; branch?: Layer } = {}) {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
  const moduleSettings = {
    registerContributor: jest.fn(),
    readLayers: jest.fn().mockResolvedValue({ company: layers.company ?? {}, branch: layers.branch ?? null }),
    writeLayer: jest.fn().mockResolvedValue(undefined),
    assertBranch: jest.fn().mockResolvedValue(undefined),
  };
  const service = new PurchaseRequestSettingsService(core as unknown as CoreLookupService, moduleSettings as unknown as ModuleSettingsService);
  return { service, core, moduleSettings };
}

describe('PurchaseRequestSettingsService effective settings', () => {
  it('defaults to the signed-in user as Requestor when nothing is saved', async () => {
    const { service, moduleSettings } = createHarness();
    await expect(service.getPurchaseRequestSettings(12)).resolves.toEqual(DefaultPurchaseRequestSettings);
    expect(DefaultPurchaseRequestSettings.allowRequestorOverride).toBe(false);
    expect(moduleSettings.readLayers).toHaveBeenCalledWith(12, undefined, PurchaseRequestSettingsModuleCode, undefined);
  });

  it('applies the company value when the branch has no override', async () => {
    const { service } = createHarness({ company: { allowRequestorOverride: true } });
    await expect(service.getPurchaseRequestSettings(12, 4)).resolves.toEqual({ allowRequestorOverride: true });
  });

  it('lets a branch override the company value', async () => {
    const { service } = createHarness({ company: { allowRequestorOverride: true }, branch: { allowRequestorOverride: false } });
    await expect(service.getPurchaseRequestSettings(12, 4)).resolves.toEqual({ allowRequestorOverride: false });
  });

  it('falls back to the default when a stored value is not a boolean', async () => {
    const { service } = createHarness({ company: { allowRequestorOverride: 'yes' } });
    await expect(service.getPurchaseRequestSettings(12)).resolves.toEqual(DefaultPurchaseRequestSettings);
  });

  it('contributes the effective settings to Module Settings as purchaseRequest', async () => {
    const { service, moduleSettings } = createHarness({ company: { allowRequestorOverride: true } });
    service.onModuleInit();
    expect(moduleSettings.registerContributor).toHaveBeenCalledWith('purchaseRequest', expect.any(Function));
    const contributor = moduleSettings.registerContributor.mock.calls[0][1] as (companyId: number, branchUnitId: number | null) => Promise<unknown>;
    await expect(contributor(12, null)).resolves.toEqual({ allowRequestorOverride: true });
  });
});

describe('PurchaseRequestSettingsService save', () => {
  it('requires an active company', async () => {
    const { service, moduleSettings } = createHarness();
    await expect(service.savePurchaseRequestSettings({ ...manager, companyId: null }, { allowRequestorOverride: true })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('requires the Module Settings update permission and writes nothing without it', async () => {
    const { service, moduleSettings } = createHarness();
    const viewer: AuthUser = { ...manager, permissions: ['MS:view'] };
    await expect(service.savePurchaseRequestSettings(viewer, { allowRequestorOverride: true })).rejects.toBeInstanceOf(ForbiddenException);
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('saves the company default when no branch is given', async () => {
    const { service, core, moduleSettings } = createHarness();
    await expect(service.savePurchaseRequestSettings(manager, { allowRequestorOverride: true })).resolves.toEqual({
      purchaseRequest: { allowRequestorOverride: true },
    });
    expect(core.assertCompanyAccess).toHaveBeenCalledWith(manager, 12);
    expect(moduleSettings.assertBranch).not.toHaveBeenCalled();
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(12, null, PurchaseRequestSettingsModuleCode, { allowRequestorOverride: true }, 9);
  });

  it('validates the branch before saving a branch override', async () => {
    const { service, moduleSettings } = createHarness();
    await service.savePurchaseRequestSettings(manager, { allowRequestorOverride: false, branchUnitId: 4 });
    expect(moduleSettings.assertBranch).toHaveBeenCalledWith(12, 4);
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(12, 4, PurchaseRequestSettingsModuleCode, { allowRequestorOverride: false }, 9);
  });

  it('does not write when the branch does not belong to the company', async () => {
    const { service, moduleSettings } = createHarness();
    moduleSettings.assertBranch.mockRejectedValueOnce(new BadRequestException('Select an active branch.'));
    await expect(service.savePurchaseRequestSettings(manager, { allowRequestorOverride: true, branchUnitId: 99 })).rejects.toBeInstanceOf(BadRequestException);
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });
});
