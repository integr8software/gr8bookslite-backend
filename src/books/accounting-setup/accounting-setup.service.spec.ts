import { StandardDefaultAccountMappings } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { Prisma } from '#gr8neo/prisma/books';
import { getStandardChartSeedAccounts } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { DefaultChartCodeSettings, toChartCodeSettings } from '../financial-setup/chart-of-accounts/settings/chart-code-settings';
import { validateAccountCode } from '../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { AccountingSetupService } from './accounting-setup.service';
import { countTreeCategories, getStandardRecordGroupPreviews, seedCompanyStandardChart, toItemCategoryTree } from './utils/standard-accounting.seed';
import { BadRequestException } from '@nestjs/common';

// Finish checks the Employee Payable default through party lookups this suite does not mock; it already exists here.
jest.mock('../parties/utils/party-accounting-account.util', () => ({
  ...jest.requireActual('../parties/utils/party-accounting-account.util'),
  findPartyAccountingAccountOptions: jest.fn().mockResolvedValue({ defaultAccounts: { employeePayableAccount: '1' }, accountOptions: {} }),
}));

jest.mock('./utils/standard-accounting.seed', () => ({
  ...jest.requireActual('./utils/standard-accounting.seed'),
  seedCompanyStandardChart: jest.fn(),
  // Finish assigns the default employee payable through party lookups this suite does not mock.
  assignDefaultEmployeePayable: jest.fn(),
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
      {} as never,
      {} as never,
      {} as never,
      {} as never,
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
    // Flagged so the wizard offers Keep my own codes.
    expect(result.failures.every((failure) => 'codeFormat' in failure && failure.codeFormat === true)).toBe(true);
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
      party: { updateMany: jest.fn() },
      $transaction: jest.fn((run: (tx: unknown) => unknown) => run(prisma)),
    };
    const moduleSettings = { writeLayer: jest.fn(), readLayers: jest.fn().mockResolvedValue({ company: layer }) };
    const cashAdvanceTypes = { save: jest.fn() };
    const discounts = { create: jest.fn().mockRejectedValue(new BadRequestException('A discount with this name already exists.')) };
    const creditDebitTypes = { create: jest.fn() };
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
      cashAdvanceTypes as never,
      discounts as never,
      creditDebitTypes as never,
      {} as never,
    );
    (service as unknown as { authorize: jest.Mock }).authorize = jest.fn().mockResolvedValue(11);
    (service as unknown as { findStatus: jest.Mock }).findStatus = jest.fn().mockResolvedValue({});
    return { moduleSettings, service, cashAdvanceTypes, discounts, creditDebitTypes };
  }

  it('keeps setup in progress while it is open, even with every required account set', async () => {
    const { service } = createService({ inProgress: true, path: 'STANDARD' });
    (service as unknown as { findStatus: unknown }).findStatus = (AccountingSetupService.prototype as unknown as { findStatus: unknown }).findStatus;
    const status = await service.getStatus(user);

    expect(status).toMatchObject({ status: 'IN_PROGRESS', setupPath: 'STANDARD', missingRoles: [] });
  });

  it('treats a company with all required accounts and no setup flag as complete', async () => {
    const { service } = createService({});
    (service as unknown as { findStatus: unknown }).findStatus = (AccountingSetupService.prototype as unknown as { findStatus: unknown }).findStatus;
    const status = await service.getStatus(user);

    expect(status).toMatchObject({ status: 'COMPLETE', setupPath: null });
  });

  it('keeps the approved category tree: a renamed default keeps its seed path, a bad seed path is dropped', () => {
    const tree = toItemCategoryTree({
      name: ' Gadgets ',
      seedPath: [0],
      children: [
        { name: 'Cameras', seedPath: [0, 1] },
        { name: 'Drones', seedPath: [99, 1] },
      ],
    });

    expect(tree).toEqual({
      name: 'Gadgets',
      seedPath: [0],
      children: [
        { name: 'Cameras', seedPath: [0, 1], children: [] },
        { name: 'Drones', seedPath: undefined, children: [] },
      ],
    });
  });

  it('previews Electronics with its whole tree: 3 sub-categories and 9 below them, 13 with the parent', () => {
    const electronics = getStandardRecordGroupPreviews()
      .find((item) => item.group === 'ITEM_CATEGORIES')
      ?.records.find((record) => record.name === 'Electronics');

    expect(electronics?.children).toHaveLength(3);
    expect(electronics?.children?.flatMap((child) => child.children ?? [])).toHaveLength(9);
    expect(countTreeCategories(electronics!)).toBe(13);
  });

  it('starts Cash Advance Types from the Employee Advances account when the company set one', () => {
    const groups = getStandardRecordGroupPreviews(new Map(), { accountCode: 'EA-1', accountTitle: 'Advances - Staff' });

    expect(groups.find((item) => item.group === 'CASH_ADVANCE_TYPES')?.records[0]).toMatchObject({ accountCode: 'EA-1', accountTitle: 'Advances - Staff' });
  });

  it('lists each default record with its details, prefill values and the company account title', () => {
    const groups = getStandardRecordGroupPreviews(new Map([['4020000001', 'Service Revenue']]));
    const recordsOf = (group: string) => groups.find((item) => item.group === group)?.records ?? [];

    expect(recordsOf('SERVICES')[0]).toMatchObject({ name: 'Service Revenue', accountCode: '4020000001', accountTitle: 'Service Revenue', details: 'Sales' });
    expect(recordsOf('DISCOUNTS')[1]).toMatchObject({
      name: 'Trade Discount',
      discountType: 'SALES',
      valueType: 'PERCENTAGE',
      value: 7.5,
      // The Discounts module names the account from the discount.
      accountTitle: 'Sales Discount - Trade Discount',
    });
    expect(recordsOf('CREDIT_DEBIT_TYPES')[0]).toMatchObject({ name: 'Sales Return', memoKind: 'CREDIT', details: 'Credit memo', accountCode: '4010000004' });
    // A code missing from the company's chart keeps its code without a title.
    expect(recordsOf('COLLECTION_TYPES')[0]).toMatchObject({ accountCode: '4010000003', accountTitle: undefined });
  });
});
// Decision 2026-12-14: going back to "Choose a chart" deletes the unfinished setup's chart.
describe('AccountingSetupService start over', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;

  function createService(layer: Record<string, unknown>, deleteError?: Error) {
    const calls: string[] = [];
    const tx = {
      companyAccountMapping: { deleteMany: jest.fn(() => calls.push('mappings')) },
      serviceMaintenance: { deleteMany: jest.fn(() => calls.push('services')) },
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
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { calls, moduleSettings, service };
  }

  it('deletes the mappings, the services, then the parent links, then the accounts, and closes setup', async () => {
    const { calls, moduleSettings, service } = createService({ inProgress: true, path: 'STANDARD' });

    await service.reset(user);

    expect(calls).toEqual(['mappings', 'services', 'parents', 'accounts']);
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(
      11,
      null,
      'ACCOUNTING_SETUP',
      { inProgress: false, path: null, draft: null, draftSavedAt: null, results: null, finishingAt: null },
      7,
    );
  });

  it('refuses a finished setup', async () => {
    const { calls, service } = createService({});

    await expect(service.reset(user)).rejects.toThrow('Accounting setup is finished');
    expect(calls).toEqual([]);
  });

  it('refuses a finished company that only misses a newly required account', async () => {
    const { calls, service } = createService({});
    (service as unknown as { accountDefaults: { findMissingRequiredRoles: jest.Mock } }).accountDefaults.findMissingRequiredRoles.mockResolvedValue([
      'Cash in Bank',
    ]);

    await expect(service.reset(user)).rejects.toThrow('Accounting setup is finished');
    expect(calls).toEqual([]);
  });

  it('explains when other records already use the chart', async () => {
    const inUse = new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', { code: 'P2003', clientVersion: 'test' });
    const { moduleSettings, service } = createService({ inProgress: true, path: 'OWN' }, inUse);

    await expect(service.reset(user)).rejects.toThrow('Some records already use this chart');
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('explains an ON DELETE RESTRICT block (Postgres 23001) instead of failing with a server error', async () => {
    const restricted = new Prisma.PrismaClientUnknownRequestError(
      'PostgresError { code: "23001", message: "update or delete on table \\"chart_accounts\\" violates RESTRICT setting of foreign key constraint \\"services_maintenance_revenue_coa_id_fkey\\"" }',
      { clientVersion: 'test' },
    );
    const { moduleSettings, service } = createService({ inProgress: true, path: 'OWN' }, restricted);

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
      {} as never,
      {} as never,
      {} as never,
      {} as never,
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

  it('refuses a draft while Finish runs, so it cannot reopen a finished setup', async () => {
    const { moduleSettings, service } = createService({ inProgress: true, path: 'OWN', finishingAt: new Date().toISOString() });

    await expect(service.saveDraft(user, { draft: { step: 1 } })).rejects.toThrow('Finish is running');
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('refuses a draft over the size limit', async () => {
    const { service } = createService({ inProgress: true, path: 'OWN' });

    await expect(service.saveDraft(user, { draft: { rows: 'x'.repeat(4 * 1024 * 1024 + 1) } })).rejects.toThrow('The draft is too large');
  });

  it('returns no draft when none is stored', async () => {
    await expect(createService({ inProgress: true, path: 'OWN' }).service.getDraft(user)).resolves.toEqual({ draft: null, savedAt: null, results: {} });
  });
});

// Decision 2026-12-15: Finish keeps a result per row key, so a retry never creates a saved row twice and partial failures keep setup open.
describe('AccountingSetupService retry-safe Finish', () => {
  const user = { id: 7, companyId: 11, permissions: ['COA:create'] } as never;
  const rowsOf = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `k${index + 1}`, name: `Type ${index + 1}`, expenseCoaId: '40' }));
  const recordsWith = (disbursementTypes: ReturnType<typeof rowsOf>, extra: Record<string, unknown> = {}) =>
    ({ disbursementTypes, collectionTypes: [], services: [], ...extra }) as never;

  function createService(initial: Record<string, unknown>, options: { missingRoles?: string[]; status?: string; lockRow?: boolean } = {}) {
    let layer: Record<string, unknown> = { ...initial };
    const failing = new Set<string>();
    const moduleSettings = {
      readLayers: jest.fn(async () => ({ company: layer })),
      writeLayer: jest.fn(async (_company: number, _branch: null, _module: string, settings: Record<string, unknown>) => {
        layer = settings;
      }),
    };
    const prisma = {
      party: { updateMany: jest.fn() },
      disbursementType: { findFirst: jest.fn().mockResolvedValue(null) },
      moduleSetting: {
        findFirst: jest.fn().mockResolvedValue(options.lockRow ? { id: 1n } : null),
        update: jest.fn(async ({ data }: { data: { settings?: Record<string, unknown> } }) => {
          if (data.settings) layer = data.settings;
        }),
      },
      $transaction: jest.fn((run: (tx: unknown) => unknown) => run(prisma)),
    };
    const disbursementTypes = {
      create: jest.fn(async (_user: unknown, dto: { defaultAccountName: string }) => {
        if (failing.has(dto.defaultAccountName)) throw new BadRequestException(`${dto.defaultAccountName} needs an active account.`);
      }),
    };
    const service = new AccountingSetupService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { findMissingRequiredRoles: jest.fn().mockResolvedValue(options.missingRoles ?? []), saveMappings: jest.fn() } as never,
      disbursementTypes as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      moduleSettings as never,
      { save: jest.fn() } as never,
      { create: jest.fn() } as never,
      { create: jest.fn() } as never,
      {} as never,
    );
    (service as unknown as { authorize: jest.Mock }).authorize = jest.fn().mockResolvedValue(11);
    (service as unknown as { findStatus: jest.Mock }).findStatus = jest.fn().mockResolvedValue({ status: options.status ?? 'IN_PROGRESS' });
    return { service, disbursementTypes, failing, prisma, layer: () => layer };
  }

  it('keeps 47 saved rows and setup open when 3 of 50 fail, then saves 2 fixed rows and skips 1 without creating anything twice', async () => {
    const { service, disbursementTypes, failing, layer } = createService({ inProgress: true, path: 'OWN', draft: { stepId: 'review' } });
    ['Type 48', 'Type 49', 'Type 50'].forEach((name) => failing.add(name));

    const first = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(50)) });

    expect(first).toMatchObject({ complete: false, createdCount: 47 });
    expect(first.recordFailures.map((failure) => failure.key)).toEqual(['k48', 'k49', 'k50']);
    expect(first.recordFailures[0].message).toBe('Type 48 needs an active account.');
    expect(layer()).toMatchObject({ inProgress: true, draft: { stepId: 'review' }, finishingAt: null });

    // Reload: the results come back with the draft.
    await expect(service.getDraft(user)).resolves.toMatchObject({ results: { k1: { status: 'SAVED' }, k48: { status: 'FAILED' } } });

    failing.clear();
    disbursementTypes.create.mockClear();
    const retry = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(50)), skipKeys: ['k50'] });

    expect(disbursementTypes.create).toHaveBeenCalledTimes(2);
    expect(retry).toMatchObject({ complete: true, createdCount: 2, recordFailures: [] });
    const statuses = Object.values(retry.results).map((result) => result.status);
    expect(statuses.filter((value) => value === 'SAVED')).toHaveLength(49);
    expect(statuses.filter((value) => value === 'SKIPPED')).toHaveLength(1);
    expect(layer()).toMatchObject({ inProgress: false, path: null, draft: null });
  });

  it('creates nothing when the same Finish is sent again after every row was saved', async () => {
    const { service, disbursementTypes } = createService({ inProgress: true, path: 'OWN' });
    await service.complete(user, { mappings: [], records: recordsWith(rowsOf(3)) });
    disbursementTypes.create.mockClear();

    const repeated = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(3)) });

    expect(disbursementTypes.create).not.toHaveBeenCalled();
    expect(repeated).toMatchObject({ complete: true, createdCount: 0 });
  });

  it('returns the stored results once setup is finished, without creating anything', async () => {
    const { service, disbursementTypes } = createService(
      { results: { k1: { status: 'SAVED', kind: 'disbursementTypes', name: 'Type 1', at: 'x' } } },
      { status: 'COMPLETE' },
    );

    const result = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(1)) });

    expect(disbursementTypes.create).not.toHaveBeenCalled();
    expect(result).toMatchObject({ complete: true, results: { k1: { status: 'SAVED' } } });
  });

  it('refuses Finish while a required account is missing; it cannot be skipped, and the lock is released', async () => {
    const { service, disbursementTypes, layer } = createService({ inProgress: true, path: 'OWN' }, { missingRoles: ['Cash on Hand'] });

    await expect(service.complete(user, { mappings: [], records: recordsWith(rowsOf(2)), skipKeys: ['k1', 'k2'] })).rejects.toThrow(
      'Set these accounts before finishing: Cash on Hand.',
    );
    expect(disbursementTypes.create).not.toHaveBeenCalled();
    expect(layer()).toMatchObject({ inProgress: true, finishingAt: null });
  });

  it('refuses a second Finish while one is running', async () => {
    const { service, disbursementTypes } = createService({ inProgress: true, path: 'OWN', finishingAt: new Date().toISOString() }, { lockRow: true });

    await expect(service.complete(user, { mappings: [], records: recordsWith(rowsOf(1)) })).rejects.toThrow('Finish is already running');
    expect(disbursementTypes.create).not.toHaveBeenCalled();
  });

  it('reports a category branch the user may not create as a failed row, not a crash', async () => {
    const { service } = createService({ inProgress: true, path: 'STANDARD' });

    const result = await service.complete(user, {
      mappings: [],
      records: recordsWith([], { itemCategories: [{ key: 'cat-1', name: 'Gadgets', seedPath: [0], approveNewAccounts: true }] }),
    });

    expect(result).toMatchObject({
      complete: false,
      recordFailures: [{ key: 'cat-1', name: 'Gadgets', message: 'You do not have permission to add item categories.' }],
    });
  });

  it('adopts a row an interrupted Finish left PENDING when its record exists, without creating it again', async () => {
    const pending = { status: 'PENDING', kind: 'disbursementTypes', name: 'Type 1', at: 'x' };
    const { service, disbursementTypes, prisma } = createService({
      inProgress: true,
      path: 'OWN',
      results: { k1: pending, k2: { ...pending, name: 'Type 2' } },
    });
    prisma.disbursementType.findFirst.mockImplementation(async ({ where }: { where: { name: { equals: string } } }) =>
      where.name.equals === 'Type 1' ? { id: 5n } : null,
    );

    const result = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(2)) });

    // Type 1 exists: adopted. Type 2 does not: created now.
    expect(disbursementTypes.create).toHaveBeenCalledTimes(1);
    expect(disbursementTypes.create).toHaveBeenCalledWith(user, expect.objectContaining({ defaultAccountName: 'Type 2' }), expect.anything());
    expect(result).toMatchObject({
      complete: true,
      createdCount: 1,
      results: { k1: { status: 'SAVED', message: 'Found already saved.' }, k2: { status: 'SAVED' } },
    });
  });

  it('never adopts a new row whose name an existing record already uses; the module refuses it', async () => {
    const { service, disbursementTypes, failing, prisma } = createService({ inProgress: true, path: 'OWN' });
    failing.add('Type 1');
    prisma.disbursementType.findFirst.mockResolvedValue({ id: 5n });

    const result = await service.complete(user, { mappings: [], records: recordsWith(rowsOf(1)) });

    expect(prisma.disbursementType.findFirst).not.toHaveBeenCalled();
    expect(disbursementTypes.create).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ complete: false, recordFailures: [{ key: 'k1' }] });
  });
});

describe('AccountingSetupService.resolvePartyAddresses', () => {
  it('splits one-line addresses by the known barangay, city and one- or two-part province', async () => {
    const known = (barangay: string, city: string, province: string) => ({
      barangay: { name: barangay },
      cityMunicipality: { name: city },
      province: { name: province },
    });
    const resolveNames = jest.fn(async ({ barangay, cityMunicipality, province }: Record<string, string>) => {
      if (barangay === 'Sampaloc II' && cityMunicipality === 'CITY OF DASMARIÑAS' && province === 'CAVITE')
        return known('Sampaloc II', 'City Of Dasmariñas', 'Cavite');
      if (barangay === 'Masambong' && cityMunicipality === 'QUEZON CITY' && province === 'NCR, SECOND DISTRICT')
        return known('Masambong', 'Quezon City', 'NCR, Second District');
      return null;
    });
    const args = Array.from({ length: 12 }, () => ({}) as never);
    args[1] = { assertCompanyAccess: jest.fn() } as never;
    const service = new (AccountingSetupService as unknown as new (...values: never[]) => AccountingSetupService)(...args, { resolveNames } as never);
    (service as unknown as { authorize: jest.Mock }).authorize = jest.fn().mockResolvedValue(1);

    const result = await service.resolvePartyAddresses({} as never, {
      addresses: [
        'E104 Ground Floor, SM City,  , Sampaloc II, CITY OF DASMARIÑAS, CAVITE',
        '201 W SFDM, Masambong, QUEZON CITY, NCR, SECOND DISTRICT',
        'Somewhere',
      ],
    });

    expect(result.addresses).toEqual([
      { addressLine1: 'E104 Ground Floor, SM City', barangay: 'Sampaloc II', cityMunicipality: 'City Of Dasmariñas', province: 'Cavite' },
      { addressLine1: '201 W SFDM', barangay: 'Masambong', cityMunicipality: 'Quezon City', province: 'NCR, Second District' },
      null,
    ]);
  });
});

describe('AccountingSetupService AI retry', () => {
  const user = {} as never;
  const ok = (text: string) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
  const failed = (status: number) => ({ ok: false, status });
  const { fetch: realFetch, setTimeout: realSetTimeout } = globalThis;
  let fetchMock: jest.Mock;

  function build() {
    const args = Array.from({ length: 13 }, () => ({}) as never);
    args[0] = { persistence: { chartAccount: { findMany: jest.fn().mockResolvedValue([]) } } } as never;
    args[6] = { get: () => 'key' } as never;
    const service = new (AccountingSetupService as unknown as new (...values: never[]) => AccountingSetupService)(...args);
    (service as unknown as { authorize: jest.Mock }).authorize = jest.fn().mockResolvedValue(1);
    return service;
  }

  beforeEach(() => {
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock;
    // Waits between tries run at once.
    globalThis.setTimeout = ((run: () => void) => run()) as never;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  });

  it('asks again after a busy answer and an unreadable one, then uses the good answer', async () => {
    fetchMock.mockResolvedValueOnce(failed(503)).mockResolvedValueOnce(ok('{"categories": [')).mockResolvedValueOnce(ok('{"categories": []}'));
    expect(await build().suggestItemCategories(user, {})).toMatchObject({ source: 'AI' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops after 3 tries and says AI failed beside the fallback', async () => {
    fetchMock.mockRejectedValue(new Error('timeout'));
    expect(await build().suggestItemCategories(user, {})).toEqual({ source: 'TITLES', categories: [], aiFailed: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not repeat a refused request', async () => {
    fetchMock.mockResolvedValue(failed(400));
    expect(await build().suggestItemCategories(user, {})).toMatchObject({ aiFailed: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a failed new account request instead of an empty list', async () => {
    fetchMock.mockResolvedValue(failed(500));
    const [role] = StandardDefaultAccountMappings;
    await expect(build().suggestNewAccounts(user, { roles: [`${role.moduleCode}:${role.accountRole}`] })).rejects.toThrow('AI did not answer');
  });
});
