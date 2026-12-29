import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { RealtimeService } from '../../../core/realtime/realtime.service';
import { toChartCodeSettings } from './settings/chart-code-settings';
import { ChartOfAccountsService } from './chart-of-accounts.service';

describe('ChartOfAccountsService account title ownership', () => {
  function createService() {
    const realtime = { emit: jest.fn() } as unknown as RealtimeService;
    const prisma = {
      chartAccount: {
        findFirst: jest.fn(),
      },
    };

    return {
      prisma,
      service: new ChartOfAccountsService(...booksPersistence(prisma), codeSettings('STRUCTURED'), realtime),
    };
  }

  it('checks a normalized account title under the selected company parent', async () => {
    const { prisma, service } = createService();
    prisma.chartAccount.findFirst.mockResolvedValue(null);

    await expect(
      callPrivate(service, 'assertUniqueAccountTitleUnderParent', {
        companyId: 11,
        parentAccountId: 100n,
        accountTitle: '  Office Supplies  ',
        excludeAccountId: 205n,
      }),
    ).resolves.toBeUndefined();

    expect(prisma.chartAccount.findFirst).toHaveBeenCalledWith({
      where: {
        companyId: 11,
        parentAccountId: 100n,
        deletedAt: null,
        accountTitle: { equals: 'Office Supplies', mode: 'insensitive' },
        id: { not: 205n },
      },
      select: { id: true },
    });
  });

  it('rejects a duplicate account title under the same parent', async () => {
    const { prisma, service } = createService();
    prisma.chartAccount.findFirst.mockResolvedValue({ id: 206n });

    await expect(
      callPrivate(service, 'assertUniqueAccountTitleUnderParent', {
        companyId: 11,
        parentAccountId: 100n,
        accountTitle: 'Office Supplies',
      }),
    ).rejects.toThrow(ConflictException);
  });
});

describe('ChartOfAccountsService update and status', () => {
  const user = { id: 7, companyId: 11 } as never;

  const specificInput = {
    parentAccountId: '300',
    accountTitle: 'Trade Receivable',
    accountLevel: 'SPECIFIC',
    accountType: 'ASSET',
    accountNature: 'DEBIT',
    statementSection: 'Current Assets',
  };

  function account(overrides: Record<string, unknown> = {}) {
    return {
      id: 300n,
      companyId: 11,
      parentAccountId: 200n,
      accountCode: '1010200000',
      accountTitle: 'Receivables',
      accountLevel: 'SUB2',
      status: 'ACTIVE',
      whoCreated: null,
      bankAccounts: [],
      ...overrides,
    };
  }

  function createService(accounts: Record<string, ReturnType<typeof account>>, codeMode: 'STRUCTURED' | 'CUSTOM' | Record<string, unknown> = 'STRUCTURED') {
    const realtime = { emit: jest.fn() } as unknown as RealtimeService;
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => unknown) => callback(prisma)),
      chartAccount: {
        findFirst: jest.fn(({ where }: { where: { id?: bigint } }) => Promise.resolve(where.id ? (accounts[String(where.id)] ?? null) : null)),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue(account()),
        update: jest.fn().mockResolvedValue(account()),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ _count: {} }),
      },
      bankAccount: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      companyAccountMapping: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new ChartOfAccountsService(...booksPersistence(prisma), codeSettings(codeMode), realtime);
    const internals = service as unknown as { authorizeManage: () => Promise<void>; mapChartAccountsWithAuditUsers: () => Promise<unknown[]> };
    jest.spyOn(internals, 'authorizeManage').mockResolvedValue();
    jest.spyOn(internals, 'mapChartAccountsWithAuditUsers').mockResolvedValue([{}]);

    return { prisma, realtime, service };
  }

  it('lets a seeded account (no creator) be edited', async () => {
    const { prisma, service } = createService({ '300': account() });

    await service.update(user, '300', { accountTitle: 'Trade Receivables' });

    expect(prisma.chartAccount.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 300n } }));
  });

  it('moves an account and rewrites its own and its descendants codes', async () => {
    const { prisma, service } = createService({
      '300': account(),
      '400': account({ id: 400n, parentAccountId: 100n, accountCode: '1030000000', accountLevel: 'SUB1' }),
    });
    prisma.chartAccount.findMany
      .mockResolvedValueOnce([{ id: 301n, accountCode: '1010201000' }])
      .mockResolvedValueOnce([{ id: 302n, accountCode: '1010201005' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await service.update(user, '300', { parentAccountId: '400' });

    expect(prisma.chartAccount.update).toHaveBeenCalledWith({ where: { id: 301n }, data: { accountCode: '1030101000', whoModified: '7' } });
    expect(prisma.chartAccount.update).toHaveBeenCalledWith({ where: { id: 302n }, data: { accountCode: '1030101005', whoModified: '7' } });
    expect(prisma.chartAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 300n }, data: expect.objectContaining({ accountCode: '1030100000', parentAccountId: 400n }) }),
    );
  });

  it('creates a plain active account under any parent without a bank record', async () => {
    const { prisma, service } = createService({ '300': account() });

    await service.create(user, {
      parentAccountId: '300',
      accountTitle: 'BDO Savings',
      accountLevel: 'SPECIFIC',
      accountType: 'ASSET',
      accountNature: 'DEBIT',
      isPostingAccount: true,
    } as never);

    expect(prisma.chartAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ACTIVE' }) }));
    expect(prisma.bankAccount.create).not.toHaveBeenCalled();
  });

  it('saves the typed code when Module Settings sets codes to CUSTOM', async () => {
    const { prisma, service } = createService({ '300': account() }, 'CUSTOM');

    await service.create(user, { parentAccountId: '300', accountCode: ' AR-TRADE ', accountTitle: 'Trade', accountLevel: 'SPECIFIC' } as never);
    await expect(service.create(user, { parentAccountId: '300', accountTitle: 'No code', accountLevel: 'SPECIFIC' } as never)).rejects.toThrow(
      'Enter an Account Code.',
    );

    expect(prisma.chartAccount.create).toHaveBeenCalledTimes(1);
    expect(prisma.chartAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accountCode: 'AR-TRADE' }) }));
  });

  it('rejects a CUSTOM code that fits none of its level code patterns', async () => {
    const { prisma, service } = createService({ '300': account() }, { codeMode: 'CUSTOM', codePatterns: { SPECIFIC: ['9999-999'] } });

    await service.create(user, { parentAccountId: '300', accountCode: '1150-001', accountTitle: 'Fits', accountLevel: 'SPECIFIC' } as never);
    await expect(
      service.create(user, { parentAccountId: '300', accountCode: '1150X', accountTitle: 'Breaks', accountLevel: 'SPECIFIC' } as never),
    ).rejects.toThrow("does not fit this company's code pattern");

    expect(prisma.chartAccount.create).toHaveBeenCalledTimes(1);
  });

  it('keeps CUSTOM codes when an account moves', async () => {
    const { prisma, service } = createService(
      { '300': account({ accountCode: 'AR' }), '400': account({ id: 400n, parentAccountId: 100n, accountCode: 'ASSETS-2', accountLevel: 'SUB1' }) },
      'CUSTOM',
    );

    await service.update(user, '300', { parentAccountId: '400' });

    expect(prisma.chartAccount.update).toHaveBeenCalledTimes(1);
    expect(prisma.chartAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 300n }, data: expect.objectContaining({ accountCode: 'AR', parentAccountId: 400n }) }),
    );
  });

  it('signals company members to refetch after a committed create, and not after a failed one', async () => {
    const { prisma, realtime, service } = createService({ '300': account() });
    const dto = {
      parentAccountId: '300',
      accountTitle: 'BDO Savings',
      accountLevel: 'SPECIFIC',
      accountType: 'ASSET',
      accountNature: 'DEBIT',
      isPostingAccount: true,
    } as never;

    await service.create(user, dto);

    expect(realtime.emit).toHaveBeenCalledTimes(1);
    expect(realtime.emit).toHaveBeenCalledWith('company:11', 'data.changed', { scope: 'chart-of-accounts' });

    prisma.$transaction.mockRejectedValueOnce(new Error('rolled back'));
    await expect(service.create(user, dto)).rejects.toThrow('rolled back');
    expect(realtime.emit).toHaveBeenCalledTimes(1);
  });

  it('activates an account without needing a linked bank', async () => {
    const { prisma, service } = createService({ '300': account({ accountLevel: 'SPECIFIC', status: 'INACTIVE' }) });
    prisma.chartAccount.findFirst.mockImplementation(({ where }: { where: { id?: bigint } }) =>
      Promise.resolve(
        where.id === 200n ? account({ id: 200n, parentAccountId: null }) : where.id === 300n ? account({ accountLevel: 'SPECIFIC', status: 'INACTIVE' }) : null,
      ),
    );

    await service.updateStatus(user, '300', { status: 'ACTIVE' } as never);

    expect(prisma.chartAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 300n }, data: expect.objectContaining({ status: 'ACTIVE' }) }),
    );
    expect(prisma.bankAccount.update).not.toHaveBeenCalled();
  });

  it('deactivates every descendant with the parent', async () => {
    const { prisma, service } = createService({ '300': account() });
    prisma.chartAccount.findMany.mockResolvedValueOnce([{ id: 301n, accountCode: '1010201000' }]).mockResolvedValueOnce([]);

    await service.updateStatus(user, '300', { status: 'INACTIVE' } as never);

    expect(prisma.chartAccount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 11, id: { in: [301n] }, status: 'ACTIVE' }, data: expect.objectContaining({ status: 'INACTIVE' }) }),
    );
    expect(prisma.bankAccount.updateMany).toHaveBeenCalledWith({ where: { companyId: 11, coaId: { in: [300n, 301n] } }, data: { status: 'INACTIVE' } });
  });

  function mappedAccount(overrides: Record<string, unknown> = {}) {
    return {
      id: 301n,
      accountCode: '2010103',
      accountTitle: 'Due to Employees',
      accountType: 'LIABILITY',
      isPostingAccount: true,
      status: 'ACTIVE',
      deletedAt: null,
      ...overrides,
    };
  }

  it('blocks deactivating a parent whose descendant fills a required default account', async () => {
    const { prisma, service } = createService({ '300': account() });
    prisma.chartAccount.findMany.mockResolvedValueOnce([{ id: 301n, accountCode: '2010103' }]).mockResolvedValueOnce([]);
    prisma.companyAccountMapping.findMany.mockResolvedValue([{ moduleCode: 'PM', accountRole: 'EMPLOYEE_PAYABLE_ACCOUNT', chartAccount: mappedAccount() }]);

    await expect(service.updateStatus(user, '300', { status: 'INACTIVE' } as never)).rejects.toThrow(
      'This change would break required default accounts: Employee Payable (2010103 Due to Employees).',
    );

    expect(prisma.companyAccountMapping.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 11, chartAccountId: { in: [300n, 301n] } } }),
    );
    expect(prisma.chartAccount.updateMany).not.toHaveBeenCalled();
    expect(prisma.chartAccount.update).not.toHaveBeenCalled();
  });

  it('allows deactivating an account mapped only to an optional role', async () => {
    const { prisma, service } = createService({ '300': account() });
    prisma.companyAccountMapping.findMany.mockResolvedValue([
      { moduleCode: 'CD', accountRole: 'ACCOUNTS_PAYABLE_PARENT', chartAccount: mappedAccount({ accountTitle: 'Accounts Payable' }) },
    ]);

    await service.updateStatus(user, '300', { status: 'INACTIVE' } as never);

    expect(prisma.chartAccount.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'INACTIVE' }) }));
  });

  it('blocks turning off posting on a required posting account but allows other edits', async () => {
    const { prisma, service } = createService({ '300': account({ accountLevel: 'SPECIFIC' }) });
    prisma.companyAccountMapping.findMany.mockResolvedValue([
      { moduleCode: 'PM', accountRole: 'EMPLOYEE_PAYABLE_ACCOUNT', chartAccount: mappedAccount({ id: 300n }) },
    ]);

    await expect(service.update(user, '300', { isPostingAccount: false })).rejects.toThrow('Employee Payable');
    await service.update(user, '300', { accountTitle: 'Employee Payables', isPostingAccount: true });

    expect(prisma.chartAccount.update).toHaveBeenCalledTimes(1);
  });

  it('uses the suggested code and ignores a typed one while override is off', async () => {
    const { prisma, service } = createService({ '300': account({ accountType: 'ASSET' }) });

    await service.create(user, { ...specificInput, accountCode: '1010299999' } as never);

    expect(prisma.chartAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accountCode: '1010200001' }) }));
  });

  it('validates a typed code when override is on', async () => {
    const { prisma, service } = createService({ '300': account({ accountType: 'ASSET' }) }, { allowCodeOverride: true });

    await expect(service.create(user, { ...specificInput, accountCode: '1030200005' } as never)).rejects.toThrow('must start with the parent code 10102');
    await service.create(user, { ...specificInput, accountCode: '1010200005' } as never);

    expect(prisma.chartAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ accountCode: '1010200005' }) }));
  });

  it('refuses a code edit while override is off', async () => {
    const { prisma, service } = createService({ '300': account() });

    await expect(service.update(user, '300', { accountCode: '1010300000' })).rejects.toThrow('Allow code override in Module Settings');
    await service.update(user, '300', { accountCode: '1010200000', accountTitle: 'Same code' });

    expect(prisma.chartAccount.update).toHaveBeenCalledTimes(1);
  });

  it('refuses a child whose type differs from its parent', async () => {
    const { service } = createService({ '300': account({ accountType: 'ASSET' }) });

    await expect(service.create(user, { ...specificInput, accountType: 'EXPENSE' } as never)).rejects.toThrow(
      'Account type must match the parent account (ASSET).',
    );
  });

  it('refuses posting on a non-Specific account', async () => {
    const { service } = createService({ '300': account({ accountType: 'ASSET' }) });

    await expect(service.create(user, { ...specificInput, accountLevel: 'SUB3', isPostingAccount: true } as never)).rejects.toThrow(
      'Only a Specific Account can be a posting account.',
    );
  });

  it('soft deletes an unused account and refuses one that is used', async () => {
    const { prisma, service } = createService({ '300': account() });
    prisma.chartAccount.findUniqueOrThrow.mockResolvedValueOnce({ _count: { childAccounts: 0, companyAccountMappings: 1, journalEntryDetails: 2 } });

    await expect(service.remove(user, '300')).rejects.toThrow('used (Default Accounts, journal entries)');
    expect(prisma.chartAccount.update).not.toHaveBeenCalled();

    await expect(service.remove(user, '300')).resolves.toEqual({ message: 'Chart account deleted.' });
    expect(prisma.chartAccount.update).toHaveBeenCalledWith({
      where: { id: 300n },
      data: expect.objectContaining({ status: 'INACTIVE', deletedAt: expect.any(Date), whoModified: '7' }),
    });
  });

  it('activates only the parent and blocks a child under an inactive parent', async () => {
    const { prisma, service } = createService({
      '200': account({ id: 200n, parentAccountId: null, status: 'INACTIVE' }),
      '300': account({ status: 'INACTIVE' }),
    });

    await expect(service.updateStatus(user, '300', { status: 'ACTIVE' } as never)).rejects.toThrow('Activate the parent account first.');
    await service.updateStatus(user, '200', { status: 'ACTIVE' } as never);

    expect(prisma.chartAccount.updateMany).not.toHaveBeenCalled();
  });
});

describe('ChartOfAccountsService module permission on reads', () => {
  function createService() {
    const realtime = { emit: jest.fn() } as unknown as RealtimeService;
    const prisma = {
      chartAccount: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new ChartOfAccountsService(...booksPersistence(prisma), codeSettings('STRUCTURED'), realtime);
    jest.spyOn(service['core'], 'assertCompanyAccess').mockResolvedValue(undefined);

    return { prisma, service };
  }

  function companyUser(permissions: string[], membershipRole: MembershipRole = MembershipRole.USER): AuthUser {
    return {
      id: 7,
      companyId: 11,
      role: AppRole.USER,
      membershipRole,
      membershipStatus: MembershipStatus.ACTIVE,
      permissions,
    } as AuthUser;
  }

  it('rejects the tree for a member without any reader module permission', async () => {
    const { prisma, service } = createService();

    await expect(service.findTree(companyUser([]))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.chartAccount.findMany).not.toHaveBeenCalled();
  });

  it('allows the tree with Chart of Accounts view or a voucher module view', async () => {
    const { service } = createService();

    await expect(service.findTree(companyUser(['COA:view']))).resolves.toEqual({ accounts: [] });
    await expect(service.findTree(companyUser(['DV:view']))).resolves.toEqual({ accounts: [] });
  });

  it('does not let a voucher permission read the account list', async () => {
    const { service } = createService();

    await expect(service.findAll(companyUser(['CV:view']), {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows company admins without explicit module permissions', async () => {
    const { service } = createService();

    await expect(service.findTree(companyUser([], MembershipRole.ADMIN))).resolves.toEqual({ accounts: [] });
  });
});

function callPrivate(service: ChartOfAccountsService, methodName: string, ...args: unknown[]) {
  return (service as never as Record<string, (...values: unknown[]) => Promise<unknown>>)[methodName](...args);
}

function codeSettings(settings: 'STRUCTURED' | 'CUSTOM' | Record<string, unknown>) {
  const stored = typeof settings === 'string' ? { codeMode: settings } : settings;
  return { getSettings: jest.fn().mockResolvedValue(toChartCodeSettings(stored)) } as never;
}
