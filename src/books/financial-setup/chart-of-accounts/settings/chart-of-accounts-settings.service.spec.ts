import { ChartOfAccountsSettingsService } from './chart-of-accounts-settings.service';
import { assertValidCodeSettings, DefaultChartCodeSettings, toChartCodeSettings } from './chart-code-settings';

describe('assertValidCodeSettings', () => {
  const valid = (overrides: Record<string, unknown>) => () => assertValidCodeSettings(toChartCodeSettings(overrides));

  it('accepts the defaults', () => {
    expect(valid({})).not.toThrow();
  });

  it('rejects digits outside each level limit', () => {
    expect(valid({ segmentDigits: { MAJOR: 2, SUB1: 4, SUB2: 4, SUB3: 4, SPECIFIC: 5 } })).not.toThrow();
    expect(valid({ segmentDigits: { MAJOR: 1, SUB1: 0, SUB2: 2, SUB3: 2, SPECIFIC: 3 } })).toThrow('Sub Account 1 must have 1 to 4 digits.');
  });

  it('rejects a prefix used by two types or too big for the Major digits', () => {
    expect(valid({ typePrefixes: { ...DefaultChartCodeSettings.typePrefixes, REVENUE: [5] } })).toThrow(
      'Major Account number 5 is used by both REVENUE and EXPENSE.',
    );
    expect(valid({ typePrefixes: { ...DefaultChartCodeSettings.typePrefixes, ASSET: [10] } })).toThrow('from 1 to 9');
  });

  it('rejects overlapping sub-groups and ranges outside Sub Account 1', () => {
    expect(
      valid({
        subGroups: [
          { accountType: 'ASSET', name: 'Current', from: 1, to: 10 },
          { accountType: 'ASSET', name: 'Non-current', from: 10, to: 19 },
        ],
      }),
    ).toThrow('overlap');
    expect(valid({ subGroups: [{ accountType: 'ASSET', name: 'Big', from: 1, to: 100 }] })).toThrow('from 1 to 99');
  });
});

describe('ChartOfAccountsSettingsService.save', () => {
  const user = { id: 7, companyId: 11, permissions: ['MS:update'] } as never;

  function createService(accounts: unknown[]) {
    const prisma = { persistence: { chartAccount: { findMany: jest.fn().mockResolvedValue(accounts) } } };
    const moduleSettings = { readLayers: jest.fn(), writeLayer: jest.fn(), registerContributor: jest.fn() };
    const core = { assertCompanyAccess: jest.fn() };
    const service = new ChartOfAccountsSettingsService(prisma as never, core as never, moduleSettings as never);
    return { service, moduleSettings };
  }

  const dto = (overrides: Record<string, unknown> = {}) => ({ ...DefaultChartCodeSettings, ...overrides }) as never;

  it('blocks a format that existing accounts break', async () => {
    const { service, moduleSettings } = createService([
      { id: 1n, parentAccountId: null, accountCode: '1000000000', accountLevel: 'MAJOR', accountType: 'ASSET' },
    ]);

    await expect(service.save(user, dto({ segmentDigits: { MAJOR: 1, SUB1: 2, SUB2: 0, SUB3: 0, SPECIFIC: 3 } }))).rejects.toThrow(
      '1 account(s) do not match the new code format, for example 1000000000: Account code must be a 6-digit number.',
    );
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('saves a format the existing accounts fit, and CUSTOM without checking codes', async () => {
    const { service, moduleSettings } = createService([
      { id: 1n, parentAccountId: null, accountCode: '1000000000', accountLevel: 'MAJOR', accountType: 'ASSET' },
      { id: 2n, parentAccountId: 1n, accountCode: '1010000000', accountLevel: 'SUB1', accountType: 'ASSET' },
    ]);

    await service.save(user, dto({ allowCodeOverride: true }));
    await service.save(user, dto({ codeMode: 'CUSTOM', segmentDigits: { MAJOR: 1, SUB1: 2, SUB2: 0, SUB3: 0, SPECIFIC: 3 } }));

    expect(moduleSettings.writeLayer).toHaveBeenCalledTimes(2);
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(11, null, 'COA', expect.objectContaining({ allowCodeOverride: true }), 7);
  });
});
