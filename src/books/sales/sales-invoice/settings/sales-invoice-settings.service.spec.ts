import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { ModuleSettingsService } from '../../../system-administration/module-settings/module-settings.service';
import { DefaultSalesInvoiceSettings, SalesInvoiceSettingsModuleCode, SalesInvoiceSettingsService } from './sales-invoice-settings.service';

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
  const service = new SalesInvoiceSettingsService(core as unknown as CoreLookupService, moduleSettings as unknown as ModuleSettingsService);
  return { service, core, moduleSettings };
}

describe('SalesInvoiceSettingsService', () => {
  it('locks payment terms by default', async () => {
    const { service, moduleSettings } = createHarness();
    await expect(service.getSalesInvoiceSettings(12)).resolves.toEqual({
      allowTermsOverride: false,
      vatRegistered: true,
      pricesVatInclusive: false,
      allowManualDiscounts: false,
      maxLineDiscountPercent: 0,
    });
    expect(moduleSettings.readLayers).toHaveBeenCalledWith(12, undefined, SalesInvoiceSettingsModuleCode, undefined);
  });

  it('uses a branch override before the company default', async () => {
    const { service } = createHarness({ company: { allowTermsOverride: true, vatRegistered: false }, branch: { allowTermsOverride: false } });
    await expect(service.getSalesInvoiceSettings(12, 4)).resolves.toEqual({
      ...DefaultSalesInvoiceSettings,
      allowTermsOverride: false,
      vatRegistered: false,
    });
  });

  it('contributes the effective settings to Module Settings as salesInvoice', async () => {
    const { service, moduleSettings } = createHarness({ company: { allowTermsOverride: true } });
    service.onModuleInit();
    expect(moduleSettings.registerContributor).toHaveBeenCalledWith('salesInvoice', expect.any(Function));
    const contributor = moduleSettings.registerContributor.mock.calls[0][1] as (companyId: number, branchUnitId: number | null) => Promise<unknown>;
    await expect(contributor(12, null)).resolves.toEqual({ ...DefaultSalesInvoiceSettings, allowTermsOverride: true });
  });

  it('saves the terms override setting', async () => {
    const { service, moduleSettings } = createHarness();
    const settings = { allowTermsOverride: true, vatRegistered: true, pricesVatInclusive: true, allowManualDiscounts: false, maxLineDiscountPercent: 15 };
    await expect(
      service.saveSalesInvoiceSettings(manager, { allowTermsOverride: true, pricesVatInclusive: true, maxLineDiscountPercent: 15 }),
    ).resolves.toEqual({ salesInvoice: settings });
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(12, null, SalesInvoiceSettingsModuleCode, settings, 9);
  });
});
