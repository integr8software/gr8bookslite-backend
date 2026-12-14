import { Prisma } from '#gr8neo/prisma/books';
import { getStandardChartSeedAccounts } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { DefaultChartCodeSettings, toChartCodeSettings } from '../financial-setup/chart-of-accounts/settings/chart-code-settings';
import { validateAccountCode } from '../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { AccountingSetupService } from './accounting-setup.service';
import { seedCompanyStandardChart, toStandardRecordExclusions } from './utils/standard-accounting.seed';

jest.mock('./utils/standard-accounting.seed', () => ({
  ...jest.requireActual('./utils/standard-accounting.seed'),
  seedCompanyStandardChart: jest.fn(),
}));

// Decision 2026-12-12: Accounting Setup checks the Module Settings code format and never writes it.
describe('AccountingSetupService code format', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;

  function createService(stored: Record<string, unknown>) {
    const prisma = {
      chartAccount: { count: jest.fn().mockResolvedValue(0), createManyAndReturn: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((run: (tx: unknown) => unknown) => run(prisma)),
    };
    const chartSettings = { getSettings: jest.fn().mockResolvedValue(toChartCodeSettings(stored)) };
    const moduleSettings = { writeLayer: jest.fn(), readLayers: jest.fn().mockResolvedValue({ company: {} }) };
    const service = new AccountingSetupService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      chartSettings as never,
      moduleSettings as never,
    );
    (service as unknown as { findStatus: jest.Mock }).findStatus = jest.fn().mockResolvedValue({});
    return { prisma, moduleSettings, service };
  }

  beforeEach(() => jest.mocked(seedCompanyStandardChart).mockClear());

  it('keeps every standard chart row inside the default code format', () => {
    const problems = getStandardChartSeedAccounts().flatMap((account) => {
      const reason = validateAccountCode({
        code: account.accountCode,
        accountLevel: account.accountLevel,
        accountType: account.accountType,
        parentCode: account.parentAccountCode ?? null,
        settings: DefaultChartCodeSettings,
      });
      return reason ? [`${account.accountCode}: ${reason}`] : [];
    });

    expect(problems).toEqual([]);
  });

  it('refuses the standard chart when it does not fit the format', async () => {
    const { service } = createService({ segmentDigits: { MAJOR: 1, SUB1: 3, SUB2: 2, SUB3: 2, SPECIFIC: 3 } });

    await expect(service.useStandardChart(user)).rejects.toThrow('The standard chart does not fit the Chart of Accounts code format in Module Settings');
    expect(seedCompanyStandardChart).not.toHaveBeenCalled();
  });

  it('seeds the standard chart with the default format or typed codes', async () => {
    await createService({}).service.useStandardChart(user);
    await createService({ codeMode: 'CUSTOM', segmentDigits: { MAJOR: 1, SUB1: 3, SUB2: 2, SUB3: 2, SPECIFIC: 3 } }).service.useStandardChart(user);

    expect(seedCompanyStandardChart).toHaveBeenCalledTimes(2);
  });

  it('opens setup before seeding, so a failed flag write never leaves a chart that counts as finished', async () => {
    const { moduleSettings, service } = createService({});

    await service.useStandardChart(user);

    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(11, null, 'ACCOUNTING_SETUP', { inProgress: true, path: 'STANDARD' }, 7);
    expect(moduleSettings.writeLayer.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(seedCompanyStandardChart).mock.invocationCallOrder[0]);
  });

  const rows = [
    { rowNumber: 2, accountCode: 'ASSETS', accountTitle: 'Assets', accountLevel: 'MAJOR', accountType: 'ASSET', accountNature: 'DEBIT' },
    {
      rowNumber: 3,
      accountCode: '1010000000',
      accountTitle: 'Current Assets',
      parentAccountCode: 'ASSETS',
      accountLevel: 'SUB1',
      accountType: 'ASSET',
      accountNature: 'DEBIT',
    },
  ];

  it('returns row failures for codes that break a structured format and saves nothing', async () => {
    const { prisma, service } = createService({});

    const result = await service.importChart(user, { rows });

    expect(result.importedCount).toBe(0);
    expect(result.failures.map((failure) => failure.row)).toEqual([2, 3]);
    expect(result.failures[0].message).toContain('set code mode to typed codes in Module Settings');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('imports any codes when code mode is typed codes', async () => {
    const { prisma, service } = createService({ codeMode: 'CUSTOM' });

    const result = await service.importChart(user, { rows });

    expect(result).toEqual({ importedCount: 2, failures: [] });
    expect(prisma.chartAccount.createManyAndReturn).toHaveBeenCalledTimes(2);
  });
});

// Decision 2026-12-14: setup stays open until the user finishes it; the standard chart's records are chosen at Finish.
describe('AccountingSetupService finish gate', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;

  function createService(layer: Record<string, unknown>, missingRoles: string[] = []) {
    const prisma = {
      chartAccount: { count: jest.fn().mockResolvedValue(120) },
      $transaction: jest.fn((run: (tx: unknown) => unknown) => run(prisma)),
    };
    const moduleSettings = { writeLayer: jest.fn(), readLayers: jest.fn().mockResolvedValue({ company: layer }) };
    const service = new AccountingSetupService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { findMissingRequiredRoles: jest.fn().mockResolvedValue(missingRoles), saveMappings: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      moduleSettings as never,
    );
    return { moduleSettings, service };
  }

  it('keeps setup in progress while it is open, even with every required account set', async () => {
    const status = await createService({ inProgress: true, path: 'STANDARD' }).service.getStatus(user);

    expect(status).toMatchObject({ status: 'IN_PROGRESS', setupPath: 'STANDARD', missingRoles: [] });
  });

  it('treats a company with all required accounts and no setup flag as complete', async () => {
    const status = await createService({}).service.getStatus(user);

    expect(status).toMatchObject({ status: 'COMPLETE', setupPath: null });
  });

  it('refuses Cash Advance Types without Disbursement Types', async () => {
    const { service, moduleSettings } = createService({ inProgress: true, path: 'STANDARD' });

    await expect(
      service.complete(user, {
        mappings: [],
        records: { disbursementTypes: [], collectionTypes: [], services: [] },
        standardRecordGroups: ['CASH_ADVANCE_TYPES'],
      }),
    ).rejects.toThrow('Keep Disbursement Types to add Cash Advance Types');
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  const standardFinish = (excludedStandardRecords: Array<{ group: 'DISBURSEMENT_TYPES' | 'DISCOUNTS'; name: string }>) => ({
    mappings: [],
    records: { disbursementTypes: [], collectionTypes: [], services: [] },
    standardRecordGroups: ['DISBURSEMENT_TYPES', 'CASH_ADVANCE_TYPES', 'DISCOUNTS'] as Array<'DISBURSEMENT_TYPES' | 'CASH_ADVANCE_TYPES' | 'DISCOUNTS'>,
    excludedStandardRecords,
  });

  it('refuses an unticked name that the group does not seed', async () => {
    const { service, moduleSettings } = createService({ inProgress: true, path: 'STANDARD' });

    await expect(service.complete(user, standardFinish([{ group: 'DISCOUNTS', name: 'Not A Discount' }]))).rejects.toThrow(
      'Not A Discount is not a default record of DISCOUNTS',
    );
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('refuses Cash Advance Types without the Advances To Employees disbursement type', async () => {
    const { service } = createService({ inProgress: true, path: 'STANDARD' });

    await expect(service.complete(user, standardFinish([{ group: 'DISBURSEMENT_TYPES', name: 'Advances To Employees' }]))).rejects.toThrow(
      'Keep the Advances To Employees disbursement type to add Cash Advance Types',
    );
  });

  it('groups unticked default records by group', () => {
    const excluded = toStandardRecordExclusions([
      { group: 'DISBURSEMENT_TYPES', name: 'Internet' },
      { group: 'DISCOUNTS', name: 'Prompt Payment' },
    ]);

    expect(excluded.DISBURSEMENT_TYPES).toEqual(new Set(['Internet']));
    expect(excluded.DISCOUNTS).toEqual(new Set(['Prompt Payment']));
    expect(excluded.SERVICES).toBeUndefined();
    // Credit & Debit Types are named with their kind: "Price Adjustment" is both.
    expect(toStandardRecordExclusions([{ group: 'CREDIT_DEBIT_TYPES', name: 'Price Adjustment (Debit)' }]).CREDIT_DEBIT_TYPES).toEqual(
      new Set(['Price Adjustment (Debit)']),
    );
  });

  it('refuses standard record groups on an own chart', async () => {
    const { service } = createService({ inProgress: true, path: 'OWN' });

    await expect(
      service.complete(user, { mappings: [], records: { disbursementTypes: [], collectionTypes: [], services: [] }, standardRecordGroups: ['SERVICES'] }),
    ).rejects.toThrow('only be added when the standard Chart of Accounts is used');
  });
});

// Decision 2026-12-14: going back to "Choose a chart" deletes the unfinished setup's chart.
describe('AccountingSetupService start over', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;

  function createService(layer: Record<string, unknown>, deleteError?: Error) {
    const calls: string[] = [];
    const tx = {
      companyAccountMapping: { deleteMany: jest.fn(() => calls.push('mappings')) },
      chartAccount: {
        updateMany: jest.fn(() => calls.push('parents')),
        deleteMany: jest.fn(() => {
          if (deleteError) throw deleteError;
          calls.push('accounts');
        }),
      },
    };
    const prisma = {
      chartAccount: { count: jest.fn().mockResolvedValue(120) },
      $transaction: jest.fn((run: (client: unknown) => unknown) => run(tx)),
    };
    const moduleSettings = { writeLayer: jest.fn(), readLayers: jest.fn().mockResolvedValue({ company: layer }) };
    const service = new AccountingSetupService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { findMissingRequiredRoles: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      moduleSettings as never,
    );
    return { calls, moduleSettings, service };
  }

  it('deletes the mappings, then the parent links, then the accounts, and closes setup', async () => {
    const { calls, moduleSettings, service } = createService({ inProgress: true, path: 'STANDARD' });

    await service.reset(user);

    expect(calls).toEqual(['mappings', 'parents', 'accounts']);
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(11, null, 'ACCOUNTING_SETUP', { inProgress: false, path: null, draft: null, draftSavedAt: null }, 7);
  });

  it('refuses a finished setup', async () => {
    const { calls, service } = createService({});

    await expect(service.reset(user)).rejects.toThrow('Accounting setup is finished');
    expect(calls).toEqual([]);
  });

  it('explains when other records already use the chart', async () => {
    const inUse = new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', { code: 'P2003', clientVersion: 'test' });
    const { moduleSettings, service } = createService({ inProgress: true, path: 'OWN' }, inUse);

    await expect(service.reset(user)).rejects.toThrow('Some records already use this chart');
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });
});

// Decision 2026-12-14: the wizard draft shares the ACCOUNTING_SETUP row with the open flag.
describe('AccountingSetupService draft', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;

  function createService(layer: Record<string, unknown>, missingRoles: string[] = []) {
    const prisma = { chartAccount: { count: jest.fn().mockResolvedValue(120) } };
    const moduleSettings = { writeLayer: jest.fn(), readLayers: jest.fn().mockResolvedValue({ company: layer }) };
    const service = new AccountingSetupService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { findMissingRequiredRoles: jest.fn().mockResolvedValue(missingRoles) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      moduleSettings as never,
    );
    return { moduleSettings, service };
  }

  it('keeps the open flag and path when the draft is saved', async () => {
    const { moduleSettings, service } = createService({ inProgress: true, path: 'OWN' });

    await service.saveDraft(user, { draft: { step: 3 } });

    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(
      11,
      null,
      'ACCOUNTING_SETUP',
      expect.objectContaining({ inProgress: true, path: 'OWN', draft: { step: 3 }, draftSavedAt: expect.any(String) }),
      7,
    );
  });

  it('keeps the draft when setup opens', async () => {
    const { moduleSettings, service } = createService({ draft: { step: 0 } });
    (service as unknown as { authorize: jest.Mock }).authorize = jest.fn().mockResolvedValue(11);

    await (service as unknown as { openSetup: (user: unknown, companyId: number, path: string) => Promise<void> }).openSetup(user, 11, 'OWN');

    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(11, null, 'ACCOUNTING_SETUP', { draft: { step: 0 }, inProgress: true, path: 'OWN' }, 7);
  });

  it('refuses a draft once setup is finished', async () => {
    const { service } = createService({});

    await expect(service.saveDraft(user, { draft: { step: 1 } })).rejects.toThrow('Accounting setup is finished');
  });

  it('refuses a draft over the size limit', async () => {
    const { service } = createService({ inProgress: true, path: 'OWN' });

    await expect(service.saveDraft(user, { draft: { rows: 'x'.repeat(4 * 1024 * 1024 + 1) } })).rejects.toThrow('The draft is too large');
  });

  it('returns no draft when none is stored', async () => {
    await expect(createService({ inProgress: true, path: 'OWN' }).service.getDraft(user)).resolves.toEqual({ draft: null, savedAt: null });
  });
});
