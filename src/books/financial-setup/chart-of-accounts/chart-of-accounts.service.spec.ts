import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { RealtimeService } from '../../../core/realtime/realtime.service';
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
      service: new ChartOfAccountsService(...booksPersistence(prisma), realtime),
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

  function createService(accounts: Record<string, ReturnType<typeof account>>) {
    const realtime = { emit: jest.fn() } as unknown as RealtimeService;
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => unknown) => callback(prisma)),
      chartAccount: {
        findFirst: jest.fn(({ where }: { where: { id?: bigint } }) => Promise.resolve(where.id ? (accounts[String(where.id)] ?? null) : null)),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue(account()),
        update: jest.fn().mockResolvedValue(account()),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      bankAccount: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const service = new ChartOfAccountsService(...booksPersistence(prisma), realtime);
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

    expect(prisma.chartAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'ACTIVE', deletedAt: null }) }));
    expect(prisma.bankAccount.create).not.toHaveBeenCalled();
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
    const service = new ChartOfAccountsService(...booksPersistence(prisma), realtime);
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
