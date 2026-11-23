import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { EntitlementService } from '../../../common/access/entitlements/entitlement.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { DefaultCashAdvanceSettings, ModuleSettingsService } from './module-settings.service';
import { validate } from 'class-validator';
import { Prisma } from '#gr8neo/prisma/books';
import { SaveCashAdvanceSettingsDto, type CashAdvanceRefundDocumentType } from './save-cash-advance-settings.dto';

describe('ModuleSettingsService cash advance settings', () => {
  const findFirst = jest.fn();
  const service = new ModuleSettingsService(
    { persistence: { moduleSetting: { findFirst } } } as unknown as BooksPrismaService,
    {} as CoreLookupService,
    {} as EntitlementService,
  );

  beforeEach(() => findFirst.mockReset());

  it('uses a branch override before the company default', async () => {
    const settings = {
      approvalAmountEnabled: true,
      autoCloseEnabled: false,
      journalVoucherReleaseMode: 'SEPARATE',
      dueOffset: 3,
      dueOffsetUnit: 'DAYS',
      defaultLimit: 5000,
      allowPartyLimitOverride: false,
      allowConcurrentRequests: false,
      defaultLiquidationDueDays: 10,
      allowLiquidationTermOverride: true,
      allowMultipleRefundDestinations: true,
      allowedRefundDocumentTypes: ['CR', 'OR'],
    };
    findFirst.mockResolvedValueOnce({ settings });

    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toMatchObject(settings);
    expect(findFirst).toHaveBeenCalledTimes(2);
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 12, branchUnitId: 4, moduleCode: 'CA' } });
  });

  it('inherits company settings that a branch has not overridden', async () => {
    findFirst
      .mockResolvedValueOnce({ settings: { dueOffset: 3, dueOffsetUnit: 'DAYS' } })
      .mockResolvedValueOnce({ settings: { requestPolicy: 'BLOCK_OVERDUE', reminderEnabled: true, dueOffset: 24 } });

    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toMatchObject({
      requestPolicy: 'BLOCK_OVERDUE',
      reminderEnabled: true,
      dueOffset: 3,
      dueOffsetUnit: 'DAYS',
    });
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

    await expect(service.getCashAdvanceSettings(12)).resolves.toMatchObject({
      dueOffset: 24,
      dueOffsetUnit: 'HOURS',
      defaultLiquidationDueDays: 7,
      allowLiquidationTermOverride: false,
      approvalAmountEnabled: false,
      autoCloseEnabled: true,
      journalVoucherReleaseMode: 'COMBINED',
      defaultLimit: null,
      allowPartyLimitOverride: true,
      allowConcurrentRequests: false,
      allowMultipleRefundDestinations: false,
      allowedRefundDocumentTypes: ['AR'],
    });
  });

  it('defaults liquidation to 48 elapsed hours and keeps older day-based settings as hours', async () => {
    findFirst.mockResolvedValueOnce(null);
    expect((await service.getCashAdvanceSettings(12)).defaultLiquidationHours).toBe(48);
    findFirst.mockResolvedValueOnce({ settings: { defaultLiquidationDueDays: 3 } });
    expect((await service.getCashAdvanceSettings(12)).defaultLiquidationHours).toBe(72);
    findFirst.mockResolvedValueOnce({ settings: { defaultLiquidationDueDays: 3, defaultLiquidationHours: 36 } });
    expect((await service.getCashAdvanceSettings(12)).defaultLiquidationHours).toBe(36);
    findFirst.mockResolvedValueOnce({ settings: { defaultLiquidationHours: 0 } });
    expect((await service.getCashAdvanceSettings(12)).defaultLiquidationHours).toBe(48);
  });

  it.each(['TYPE', 'EMPLOYEE'] as const)('reads the configured %s limit source', async (limitSource) => {
    findFirst.mockResolvedValueOnce({ settings: { limitSource } });
    expect((await service.getCashAdvanceSettings(12)).limitSource).toBe(limitSource);
  });

  it('preserves existing limit rules for missing or invalid stored sources', async () => {
    findFirst.mockResolvedValueOnce({ settings: { limitSource: 'OTHER' } });
    expect((await service.getCashAdvanceSettings(12)).limitSource).toBeNull();
  });

  it.each(['TYPE', 'EMPLOYEE'] as const)('validates and persists the %s limit source', async (limitSource) => {
    const create = jest.fn();
    const settingsService = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null), create } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const settings = { ...DefaultCashAdvanceSettings, limitSource };
    expect(await validate(Object.assign(new SaveCashAdvanceSettingsDto(), settings))).toEqual([]);
    expect(
      (await settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, settings)).cashAdvance.limitSource,
    ).toBe(limitSource);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ settings }) }));
  });

  it('preserves the selected source when an older client omits it', async () => {
    const settingsService = new ModuleSettingsService(
      {
        persistence: {
          moduleSetting: {
            findFirst: jest
              .fn()
              .mockResolvedValueOnce({ settings: { limitSource: 'EMPLOYEE' } })
              .mockResolvedValueOnce(null),
            create: jest.fn(),
          },
        },
      } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const dto = { ...DefaultCashAdvanceSettings, limitSource: undefined };
    expect((await settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, dto)).cashAdvance.limitSource).toBe(
      'EMPLOYEE',
    );
  });

  it('rejects an unknown limit source', async () => {
    const dto = Object.assign(new SaveCashAdvanceSettingsDto(), DefaultCashAdvanceSettings, { limitSource: 'OTHER' });
    expect((await validate(dto)).some((error) => error.property === 'limitSource')).toBe(true);
  });

  it.each([undefined, false, 'true'])('keeps Approval of Amount disabled for a missing or invalid value (%s)', async (approvalAmountEnabled) => {
    findFirst.mockResolvedValueOnce({ settings: { approvalAmountEnabled } });
    expect((await service.getCashAdvanceSettings(12)).approvalAmountEnabled).toBe(false);
  });

  it('inherits company Auto Close when older branch settings omit it', async () => {
    findFirst.mockResolvedValueOnce({ settings: { dueOffset: 2 } }).mockResolvedValueOnce({ settings: { autoCloseEnabled: false } });
    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toMatchObject({ dueOffset: 2, autoCloseEnabled: false });
  });

  it('inherits the company JV release mode for older branch settings', async () => {
    findFirst.mockResolvedValueOnce({ settings: { autoCloseEnabled: true } }).mockResolvedValueOnce({ settings: { journalVoucherReleaseMode: 'SEPARATE' } });
    await expect(service.getCashAdvanceSettings(12, 4)).resolves.toMatchObject({ journalVoucherReleaseMode: 'SEPARATE' });
  });

  it('defaults invalid JV release modes to combined', async () => {
    findFirst.mockResolvedValueOnce({ settings: { journalVoucherReleaseMode: 'UNKNOWN' } });
    await expect(service.getCashAdvanceSettings(12)).resolves.toMatchObject({ journalVoucherReleaseMode: 'COMBINED' });
  });

  it('rejects an invalid JV release mode in the settings API', async () => {
    const dto = Object.assign(new SaveCashAdvanceSettingsDto(), DefaultCashAdvanceSettings, { journalVoucherReleaseMode: 'UNKNOWN' });
    expect((await validate(dto)).some((error) => error.property === 'journalVoucherReleaseMode')).toBe(true);
  });

  it.each([[], ['INVALID'], null].map((allowedRefundDocumentTypes) => ({ allowedRefundDocumentTypes })))(
    'defaults invalid stored return modules ($allowedRefundDocumentTypes)',
    async ({ allowedRefundDocumentTypes }) => {
      findFirst.mockResolvedValueOnce({ settings: { allowedRefundDocumentTypes } });
      expect((await service.getCashAdvanceSettings(12)).allowedRefundDocumentTypes).toEqual(['AR']);
    },
  );

  it.each(
    [['AR'], ['CR'], ['OR'], ['AR', 'CR'], ['AR', 'OR'], ['CR', 'OR'], ['AR', 'CR', 'OR']].map((types) => ({
      allowedRefundDocumentTypes: types as CashAdvanceRefundDocumentType[],
    })),
  )('saves the return module selection $allowedRefundDocumentTypes', async ({ allowedRefundDocumentTypes }) => {
    const create = jest.fn();
    const settingsService = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null), create } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const settings = { ...DefaultCashAdvanceSettings, allowedRefundDocumentTypes };
    expect(await validate(Object.assign(new SaveCashAdvanceSettingsDto(), settings))).toEqual([]);
    expect(await settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, settings)).toEqual({
      cashAdvance: settings,
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ settings }) }));
  });

  it('preserves restricted return modules and disabled Auto Close when an older client omits the settings', async () => {
    const create = jest.fn();
    const settingsService = new ModuleSettingsService(
      {
        persistence: {
          moduleSetting: {
            findFirst: jest
              .fn()
              .mockResolvedValueOnce({ settings: { allowedRefundDocumentTypes: ['OR'], autoCloseEnabled: false, journalVoucherReleaseMode: 'SEPARATE' } })
              .mockResolvedValueOnce(null),
            create,
          },
        },
      } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const legacySettings = {
      ...DefaultCashAdvanceSettings,
      allowedRefundDocumentTypes: undefined,
      autoCloseEnabled: undefined,
      journalVoucherReleaseMode: undefined,
    };
    const saved = await settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, legacySettings);
    expect(saved.cashAdvance.allowedRefundDocumentTypes).toEqual(['OR']);
    expect(saved.cashAdvance.autoCloseEnabled).toBe(false);
    expect(saved.cashAdvance.journalVoucherReleaseMode).toBe('SEPARATE');
  });

  it.each([[], ['AR', 'AR'], ['CV'], null, 'AR'].map((allowedRefundDocumentTypes) => ({ allowedRefundDocumentTypes })))(
    'rejects invalid return selections in the API DTO ($allowedRefundDocumentTypes)',
    async ({ allowedRefundDocumentTypes }) => {
      const dto = Object.assign(new SaveCashAdvanceSettingsDto(), DefaultCashAdvanceSettings, { allowedRefundDocumentTypes });
      expect((await validate(dto)).some((error) => error.property === 'allowedRefundDocumentTypes')).toBe(true);
    },
  );

  it.each([false, true])('persists Approval of Amount as %s', async (approvalAmountEnabled) => {
    const create = jest.fn();
    const settingsService = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null), create } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const settings = { ...DefaultCashAdvanceSettings, approvalAmountEnabled };
    expect(await settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, settings)).toEqual({
      cashAdvance: settings,
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ companyId: 12, settings }) }));
  });

  it('persists Separate JV release handling', async () => {
    const create = jest.fn();
    const settingsService = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null), create } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    const settings = { ...DefaultCashAdvanceSettings, journalVoucherReleaseMode: 'SEPARATE' as const };
    expect(await validate(Object.assign(new SaveCashAdvanceSettingsDto(), settings))).toEqual([]);
    await expect(settingsService.saveCashAdvanceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, settings)).resolves.toEqual({
      cashAdvance: settings,
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ settings }) }));
  });
});

describe('ModuleSettingsService employee Cash Advance limits', () => {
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
    const findMany = jest
      .fn()
      .mockResolvedValue([
        employee,
        { ...employee, id: 10n, partyCodeNo: 'EMP-10', firstName: null, lastName: null, partyName: 'Business Employee', cashAdvanceLimit: null },
      ]);
    const service = new ModuleSettingsService(
      { persistence: { party: { findMany } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    expect((await service.listEmployeeLimits({ id: 1, companyId: 12 } as AuthUser)).records).toEqual([
      { id: '10', code: 'EMP-10', name: 'Business Employee', limit: null },
      { id: '9', code: 'EMP-9', name: 'Jane Doe', limit: 1250.5 },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 12, deletedAt: null, status: 'ACTIVE', partyTypes: { has: 'EMPLOYEE' } } }),
    );
  });

  it.each([2500.75, 0, null])('saves the employee limit %s without losing the name', async (limit) => {
    const update = jest.fn().mockResolvedValue({ ...employee, cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) });
    const service = new ModuleSettingsService(
      { persistence: { party: { findFirst: jest.fn().mockResolvedValue(employee), update } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );
    expect(await service.saveEmployeeLimit({ id: 1, companyId: 12, permissions: ['MS:update'] } as AuthUser, '9', limit)).toEqual({
      record: { id: '9', code: 'EMP-9', name: 'Jane Doe', limit },
    });
    expect(update).toHaveBeenCalledWith({ where: { id: 9n }, data: { cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) } });
  });
});

describe('ModuleSettingsService available modules', () => {
  it('lists only active modules from the selected company subscription', async () => {
    const findManyModules = jest.fn().mockResolvedValue([{ code: 'CA', name: 'Cash Advance', description: null }]);
    const findManyCompanyUnits = jest.fn().mockResolvedValue([]);
    const getCompanyAllowedModules = jest.fn().mockResolvedValue([{ code: 'CA' }, { code: 'PCV' }]);
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null) } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn(), findManyModules, findManyCompanyUnits } as unknown as CoreLookupService,
      { getCompanyAllowedModules } as unknown as EntitlementService,
    );

    const result = await service.list({ id: 9, companyId: 12 } as AuthUser);

    expect(getCompanyAllowedModules).toHaveBeenCalledWith(12);
    expect(findManyModules).toHaveBeenCalledWith(expect.objectContaining({ where: { isActive: true, code: { in: ['CA', 'PCV'] } } }));
    expect(result.modules).toEqual([{ code: 'CA', name: 'Cash Advance', description: null }]);
  });
});

describe('ModuleSettingsService sales invoice settings', () => {
  it('locks payment terms by default', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst } } } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {} as EntitlementService,
    );

    await expect(service.getSalesInvoiceSettings(12)).resolves.toEqual({
      allowTermsOverride: false,
      vatRegistered: true,
      pricesVatInclusive: false,
      allowManualDiscounts: false,
      maxLineDiscountPercent: 0,
    });
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 12, branchUnitId: null, moduleCode: 'SI' } });
  });

  it('uses a branch override before the company default', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ settings: { allowTermsOverride: true, vatRegistered: false } })
      .mockResolvedValueOnce({ settings: { allowTermsOverride: false } });
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst } } } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {} as EntitlementService,
    );

    await expect(service.getSalesInvoiceSettings(12, 4)).resolves.toEqual({
      allowTermsOverride: true,
      vatRegistered: false,
      pricesVatInclusive: false,
      allowManualDiscounts: false,
      maxLineDiscountPercent: 0,
    });
  });

  it('saves the terms override setting', async () => {
    const create = jest.fn();
    const service = new ModuleSettingsService(
      { persistence: { moduleSetting: { findFirst: jest.fn().mockResolvedValue(null), create } } } as unknown as BooksPrismaService,
      { assertCompanyAccess: jest.fn() } as unknown as CoreLookupService,
      {} as EntitlementService,
    );

    await expect(
      service.saveSalesInvoiceSettings({ id: 9, companyId: 12, permissions: ['MS:update'] } as AuthUser, {
        allowTermsOverride: true,
        pricesVatInclusive: true,
        maxLineDiscountPercent: 15,
      }),
    ).resolves.toEqual({
      salesInvoice: { allowTermsOverride: true, vatRegistered: true, pricesVatInclusive: true, allowManualDiscounts: false, maxLineDiscountPercent: 15 },
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        companyId: 12,
        branchUnitId: null,
        moduleCode: 'SI',
        settings: { allowTermsOverride: true, vatRegistered: true, pricesVatInclusive: true, allowManualDiscounts: false, maxLineDiscountPercent: 15 },
        updatedByUserId: 9,
      },
    });
  });
});
