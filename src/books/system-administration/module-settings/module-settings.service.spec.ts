import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { DefaultCashAdvanceSettings, ModuleSettingsService } from './module-settings.service';

describe('ModuleSettingsService cash advance settings', () => {
  const findFirst = jest.fn();
  const service = new ModuleSettingsService({ persistence: { moduleSetting: { findFirst } } } as unknown as BooksPrismaService, {} as CoreLookupService);

  beforeEach(() => findFirst.mockReset());

  it('uses a branch override before the company default', async () => {
    const settings = {
      dueOffset: 3,
      dueOffsetUnit: 'DAYS',
      defaultLimit: 5000,
      allowPartyLimitOverride: false,
      allowConcurrentRequests: false,
    };
    findFirst.mockResolvedValueOnce({ settings });

    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toEqual(settings);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 12, branchUnitId: 4, moduleCode: 'CA' } });
  });

  it('falls back to the company default when no branch override exists', async () => {
    findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ settings: { dueOffset: 2, dueOffsetUnit: 'DAYS' } });

    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toEqual({
      ...DefaultCashAdvanceSettings,
      dueOffset: 2,
      dueOffsetUnit: 'DAYS',
    });
    expect(findFirst).toHaveBeenNthCalledWith(2, { where: { companyId: 12, branchUnitId: null, moduleCode: 'CA' } });
  });

  it('ignores invalid persisted values and returns safe defaults', async () => {
    findFirst.mockResolvedValueOnce({
      settings: {
        dueOffset: -2,
        dueOffsetUnit: 'WEEKS',
        defaultLimit: -100,
        allowPartyLimitOverride: 'false',
        allowConcurrentRequests: null,
      },
    });

    await expect(service.getCashAdvanceSettings(12)).resolves.toEqual(DefaultCashAdvanceSettings);
  });

  it('returns defaults when no company settings are saved', async () => {
    findFirst.mockResolvedValueOnce(null);

    await expect(service.getCashAdvanceSettings(12)).resolves.toEqual(DefaultCashAdvanceSettings);
  });
});
