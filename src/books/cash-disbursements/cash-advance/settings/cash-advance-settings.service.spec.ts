import { ForbiddenException } from '@nestjs/common';
import { validate } from 'class-validator';
import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { EntitlementService } from '../../../../common/access/entitlements/entitlement.service';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { ModuleSettingsService } from '../../../system-administration/module-settings/module-settings.service';
import { CashAdvanceSettingsService, DefaultCashAdvanceSettings, resolveCashAdvanceSettingLayers } from './cash-advance-settings.service';
import { SaveCashAdvanceSettingsDto, type CashAdvanceRefundDocumentType } from './dto/save-cash-advance-settings.dto';

const manager = { id: 9, companyId: 12, permissions: ['CA_SETTINGS:view', 'CA_SETTINGS:update'] } as unknown as AuthUser;

/** In-memory `module_settings` rows keyed by branch (null = company default). */
function createHarness(rows: { company?: Record<string, unknown> | null; branches?: Record<number, Record<string, unknown>> } = {}) {
  const store = new Map<number | null, Record<string, unknown>>();
  if (rows.company) store.set(null, rows.company);
  for (const [branch, settings] of Object.entries(rows.branches ?? {})) store.set(Number(branch), settings);
  const moduleSetting = {
    findFirst: jest.fn(({ where }: { where: { branchUnitId: number | null } }) => {
      const settings = store.get(where.branchUnitId);
      return Promise.resolve(settings ? { id: BigInt((where.branchUnitId ?? 0) + 1), settings } : null);
    }),
    create: jest.fn(({ data }: { data: { branchUnitId: number | null; settings: Record<string, unknown> } }) => {
      store.set(data.branchUnitId, data.settings);
      return Promise.resolve({});
    }),
    update: jest.fn(({ where, data }: { where: { id: bigint }; data: { settings: Record<string, unknown> } }) => {
      const branch = Number(where.id) - 1;
      store.set(branch === 0 ? null : branch, data.settings);
      return Promise.resolve({});
    }),
    deleteMany: jest.fn(({ where }: { where: { branchUnitId: number } }) => {
      store.delete(where.branchUnitId);
      return Promise.resolve({ count: 1 });
    }),
  };
  const party = { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() };
  const chartAccount = { findFirst: jest.fn().mockResolvedValue({ id: 31n }) };
  const books = { persistence: { moduleSetting, party, chartAccount } } as unknown as BooksPrismaService;
  const core = {
    assertCompanyAccess: jest.fn(),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
  } as unknown as CoreLookupService;
  const moduleSettings = new ModuleSettingsService(books, core, {} as EntitlementService);
  const service = new CashAdvanceSettingsService(books, core, moduleSettings);
  return { service, store, moduleSetting, party, chartAccount, core, moduleSettings };
}

describe('CashAdvanceSettingsService effective settings', () => {
  it('returns system defaults when nothing is saved, with BLOCK as the over-limit policy', async () => {
    const { service } = createHarness();
    await expect(service.getCashAdvanceSettings(12)).resolves.toEqual(DefaultCashAdvanceSettings);
    expect(DefaultCashAdvanceSettings.overLimitSubmission).toBe('BLOCK');
  });

  it('resolves each key from branch, then company, then system default', async () => {
    const { service } = createHarness({
      company: { dueOffset: 3, dueOffsetUnit: 'DAYS', requestPolicy: 'BLOCK_OVERDUE' },
      branches: { 4: { requestPolicy: 'BLOCK_ANY', overLimitSubmission: 'ALLOW_WITH_WARNING' } },
    });
    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toEqual({
      ...DefaultCashAdvanceSettings,
      dueOffset: 3,
      dueOffsetUnit: 'DAYS',
      requestPolicy: 'BLOCK_ANY',
      overLimitSubmission: 'ALLOW_WITH_WARNING',
    });
  });

  it('falls back to the company value when a branch value is invalid', async () => {
    const { service } = createHarness({ company: { dueOffset: 5 }, branches: { 4: { dueOffset: -1, overLimitSubmission: 'MAYBE' } } });
    const settings = await service.getCashAdvanceSettings(12, 4);
    expect(settings.dueOffset).toBe(5);
    expect(settings.overLimitSubmission).toBe('BLOCK');
  });

  it('ignores invalid and retired persisted keys, including the removed limit source', async () => {
    const { service } = createHarness({
      company: {
        dueOffset: -2,
        dueOffsetUnit: 'WEEKS',
        defaultLimit: -100,
        limitSource: 'TYPE',
        allowPartyLimitOverride: false,
        allowConcurrentRequests: true,
      },
    });
    const settings = await service.getCashAdvanceSettings(12);
    expect(settings).toEqual(DefaultCashAdvanceSettings);
    expect(settings).not.toHaveProperty('limitSource');
  });

  it('keeps day-based liquidation settings as elapsed hours', () => {
    expect(resolveCashAdvanceSettingLayers({}, null).effective.defaultLiquidationHours).toBe(48);
    expect(resolveCashAdvanceSettingLayers({ defaultLiquidationDueDays: 3 }, null).effective.defaultLiquidationHours).toBe(72);
    expect(resolveCashAdvanceSettingLayers({ defaultLiquidationDueDays: 3, defaultLiquidationHours: 36 }, null).effective.defaultLiquidationHours).toBe(36);
  });

  it.each([[], ['INVALID'], null])('defaults invalid stored return modules (%p)', (allowedRefundDocumentTypes) => {
    expect(resolveCashAdvanceSettingLayers({ allowedRefundDocumentTypes }, null).effective.allowedRefundDocumentTypes).toEqual(['AR']);
  });

  it('reports the source of every key', () => {
    const { sources } = resolveCashAdvanceSettingLayers({ dueOffset: 2 }, { autoCloseEnabled: false });
    expect(sources).toEqual(
      expect.arrayContaining([
        { key: 'dueOffset', source: 'COMPANY' },
        { key: 'autoCloseEnabled', source: 'BRANCH' },
        { key: 'overLimitSubmission', source: 'SYSTEM' },
      ]),
    );
  });
});

describe('CashAdvanceSettingsService saving', () => {
  it('saves a complete company row and keeps omitted fields at their current value', async () => {
    const { service, store } = createHarness({
      company: { allowedRefundDocumentTypes: ['OR'], autoCloseEnabled: false, approvalAmountEnabled: true, defaultLimit: 5000, defaultLiquidationDueDays: 10 },
    });
    const saved = await service.saveCashAdvanceSettings(manager, { overLimitSubmission: 'ALLOW_WITH_WARNING' });
    expect(saved.cashAdvance).toMatchObject({
      overLimitSubmission: 'ALLOW_WITH_WARNING',
      allowedRefundDocumentTypes: ['OR'],
      autoCloseEnabled: false,
      approvalAmountEnabled: true,
      defaultLimit: 5000,
      defaultLiquidationDueDays: 10,
    });
    expect(store.get(null)).toEqual(saved.cashAdvance);
  });

  it('saves a company Employee Payable fallback account after checking it is an active posting account', async () => {
    const { service, chartAccount } = createHarness();
    expect((await service.saveCashAdvanceSettings(manager, { employeePayableAccountId: '31' })).cashAdvance.employeePayableAccountId).toBe('31');
    expect(chartAccount.findFirst).toHaveBeenCalledWith({
      where: { id: 31n, companyId: 12, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
      select: { id: true },
    });
    chartAccount.findFirst.mockResolvedValue(null);
    await expect(service.saveCashAdvanceSettings(manager, { employeePayableAccountId: '32' })).rejects.toThrow('active posting Employee Payable Account');
  });

  it('keeps the Employee Payable fallback account company-level', async () => {
    const { service } = createHarness({ company: { employeePayableAccountId: '31' } });
    await expect(service.saveCashAdvanceSettings(manager, { branchUnitId: 4, employeePayableAccountId: '32' })).rejects.toThrow('company setting');
    // Re-sending the company value from a branch screen is accepted.
    await expect(service.saveCashAdvanceSettings(manager, { branchUnitId: 4, employeePayableAccountId: '31' })).resolves.toBeDefined();
    expect(resolveCashAdvanceSettingLayers({ employeePayableAccountId: 'abc' }, null).effective.employeePayableAccountId).toBeNull();
  });

  it('clears the company default employee limit with an explicit null', async () => {
    const { service } = createHarness({ company: { defaultLimit: 5000 } });
    expect((await service.saveCashAdvanceSettings(manager, { defaultLimit: null })).cashAdvance.defaultLimit).toBeNull();
  });

  it('stores only the keys a branch overrides, so later company changes still reach it', async () => {
    const { service, store } = createHarness({ company: { dueOffset: 3 } });
    await service.saveCashAdvanceSettings(manager, { branchUnitId: 4, dueOffset: 3, requestPolicy: 'BLOCK_ANY' });
    expect(store.get(4)).toEqual({ requestPolicy: 'BLOCK_ANY' });

    await service.saveCashAdvanceSettings(manager, { dueOffset: 6 });
    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toMatchObject({ dueOffset: 6, requestPolicy: 'BLOCK_ANY' });
  });

  it('removes the branch row when nothing differs from the company', async () => {
    const { service, store } = createHarness({ company: { dueOffset: 3 }, branches: { 4: { dueOffset: 9 } } });
    await service.saveCashAdvanceSettings(manager, { branchUnitId: 4, dueOffset: 3 });
    expect(store.has(4)).toBe(false);
  });

  it('resets a branch to the company values', async () => {
    const { service, store } = createHarness({ company: { dueOffset: 3 }, branches: { 4: { dueOffset: 9 } } });
    const reset = await service.resetBranchOverrides(manager, '4');
    expect(store.has(4)).toBe(false);
    expect(reset.cashAdvance.dueOffset).toBe(3);
    expect(reset.layers.sources.find((source) => source.key === 'dueOffset')?.source).toBe('COMPANY');
  });

  it('returns defaults and per-key sources for the settings screen', async () => {
    const { service } = createHarness({ company: { dueOffset: 3 }, branches: { 4: { autoCloseEnabled: false } } });
    const layers = await service.getLayers(manager, '4');
    expect(layers.defaults).toEqual(DefaultCashAdvanceSettings);
    expect(layers.company.dueOffset).toBe(3);
    expect(layers.effective).toMatchObject({ dueOffset: 3, autoCloseEnabled: false });
  });

  it.each(
    [['AR'], ['CR'], ['OR'], ['AR', 'CR'], ['AR', 'CR', 'OR']].map((types) => ({ allowedRefundDocumentTypes: types as CashAdvanceRefundDocumentType[] })),
  )('saves the return module selection $allowedRefundDocumentTypes', async ({ allowedRefundDocumentTypes }) => {
    const { service } = createHarness();
    expect(await validate(Object.assign(new SaveCashAdvanceSettingsDto(), { allowedRefundDocumentTypes }))).toEqual([]);
    expect((await service.saveCashAdvanceSettings(manager, { allowedRefundDocumentTypes })).cashAdvance.allowedRefundDocumentTypes).toEqual(
      allowedRefundDocumentTypes,
    );
  });
});

describe('SaveCashAdvanceSettingsDto', () => {
  it.each(['BLOCK', 'ALLOW_WITH_WARNING'])('accepts the %s over-limit policy', async (overLimitSubmission) => {
    expect(await validate(Object.assign(new SaveCashAdvanceSettingsDto(), { overLimitSubmission }))).toEqual([]);
  });

  it('rejects an unknown over-limit policy', async () => {
    const errors = await validate(Object.assign(new SaveCashAdvanceSettingsDto(), { overLimitSubmission: 'SOMETIMES' }));
    expect(errors.some((error) => error.property === 'overLimitSubmission')).toBe(true);
  });

  it('no longer accepts the removed limit source as a validated property', async () => {
    expect(Object.keys(Object.assign(new SaveCashAdvanceSettingsDto(), DefaultCashAdvanceSettings))).not.toContain('limitSource');
  });

  it.each([[], ['AR', 'AR'], ['CV'], null, 'AR'])('rejects invalid return selections (%p)', async (allowedRefundDocumentTypes) => {
    const errors = await validate(Object.assign(new SaveCashAdvanceSettingsDto(), { allowedRefundDocumentTypes }));
    expect(errors.some((error) => error.property === 'allowedRefundDocumentTypes')).toBe(true);
  });

  it('rejects an invalid JV release mode', async () => {
    const errors = await validate(Object.assign(new SaveCashAdvanceSettingsDto(), { journalVoucherReleaseMode: 'UNKNOWN' }));
    expect(errors.some((error) => error.property === 'journalVoucherReleaseMode')).toBe(true);
  });
});

describe('CashAdvanceSettingsService permissions', () => {
  const denied = /permission to manage Cash Advance Settings/;

  it.each([
    ['ordinary Cash Advance permissions', ['CA:view', 'CA:create', 'CA:update']],
    ['Module Settings permissions', ['MS:view', 'MS:update']],
    ['settings view without update', ['CA_SETTINGS:view']],
  ])('denies users with only %s', async (_label, permissions) => {
    const { service } = createHarness();
    const user = { id: 3, companyId: 12, permissions } as unknown as AuthUser;
    await expect(service.getLayers(user)).rejects.toThrow(denied);
    await expect(service.saveCashAdvanceSettings(user, { dueOffset: 2 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.listEmployeeLimits(user)).rejects.toThrow(denied);
    await expect(service.saveEmployeeLimit(user, '9', 100)).rejects.toThrow(denied);
  });

  it('allows Super Admin through the existing reserved-role bypass', async () => {
    const { service } = createHarness();
    const superAdmin = { id: 1, companyId: 12, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;
    await expect(service.getLayers(superAdmin)).resolves.toMatchObject({ branchUnitId: null });
  });

  it('enforces company membership before the settings permission', async () => {
    const { service, core } = createHarness();
    jest.mocked(core.assertCompanyAccess).mockRejectedValue(new ForbiddenException('No access to this company.'));
    await expect(service.getLayers(manager)).rejects.toThrow('No access to this company.');
    expect(core.assertCompanyAccess).toHaveBeenCalledWith(manager, 12);
  });

  it('rejects a branch outside the company', async () => {
    const { service, core } = createHarness();
    jest.mocked(core.findFirstCompanyUnit).mockResolvedValue(null);
    await expect(service.getLayers(manager, '77')).rejects.toThrow('Select an active branch.');
  });
});

describe('CashAdvanceSettingsService employee limits', () => {
  const employee = {
    id: 9n,
    partyCodeNo: 'EMP-9',
    partyName: '',
    firstName: ' Jane ',
    middleName: null,
    lastName: ' Doe ',
    suffixName: null,
    cashAdvanceLimit: new Prisma.Decimal('1250.50'),
  };

  it('lists active employees with their code and decimal limit', async () => {
    const { service, party } = createHarness();
    party.findMany.mockResolvedValue([
      employee,
      { ...employee, id: 10n, partyCodeNo: 'EMP-10', firstName: null, lastName: null, partyName: 'Business Employee', cashAdvanceLimit: null },
    ]);
    expect((await service.listEmployeeLimits(manager)).records).toEqual([
      { id: '10', code: 'EMP-10', name: 'Business Employee', limit: null },
      { id: '9', code: 'EMP-9', name: 'Jane Doe', limit: 1250.5 },
    ]);
    expect(party.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 12, deletedAt: null, status: 'ACTIVE', partyTypes: { has: 'EMPLOYEE' } } }),
    );
  });

  it.each([2500.75, 0, null])('saves the employee limit %s', async (limit) => {
    const { service, party } = createHarness();
    party.findFirst.mockResolvedValue(employee);
    party.update.mockResolvedValue({ ...employee, cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) });
    expect(await service.saveEmployeeLimit(manager, '9', limit)).toEqual({ record: { id: '9', code: 'EMP-9', name: 'Jane Doe', limit } });
    expect(party.update).toHaveBeenCalledWith({ where: { id: 9n }, data: { cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) } });
  });
});

describe('Module Settings contribution', () => {
  it('registers effective Cash Advance settings in the shared Module Settings response', async () => {
    const { service, moduleSettings, core } = createHarness({ company: { dueOffset: 4 } });
    Object.assign(core, {
      findManyModules: jest.fn().mockResolvedValue([]),
      findManyCompanyUnits: jest.fn().mockResolvedValue([]),
    });
    Object.assign(moduleSettings, { entitlements: { getCompanyAllowedModules: jest.fn().mockResolvedValue([]) } });
    service.onModuleInit();
    const result = (await moduleSettings.list({ id: 1, companyId: 12 } as AuthUser)) as unknown as { cashAdvance: { dueOffset: number } };
    expect(result.cashAdvance.dueOffset).toBe(4);
  });
});
