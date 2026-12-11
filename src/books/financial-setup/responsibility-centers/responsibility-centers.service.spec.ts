import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AccessScopeLevel, MembershipRole, MembershipStatus, SystemRole } from '#gr8neo/prisma/core';
import { ResponsibilityCenterCategory, ResponsibilityCenterFinancialType, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ResponsibilityCentersService } from './responsibility-centers.service';

describe('ResponsibilityCenterService', () => {
  it('records an upload with verified company and uploader centers', async () => {
    const findMany = jest.fn().mockResolvedValue([{ id: 10n, code: 'CC-10', name: 'Sales' }]);
    const create = jest.fn().mockResolvedValue({ id: 30n });
    const users = jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith', email: 'ava@example.com' }]);
    const service = createService({ responsibilityCenter: { findMany }, auditLog: { create }, user: { findMany: users } });

    await expect(
      service.recordUpload(createSuperAdmin(), {
        fileName: 'centers.csv',
        mode: 'all-rows',
        attemptedCount: 2,
        centerIds: ['10'],
        failureReason: 'Second row failed',
      }),
    ).resolves.toEqual({ id: '30' });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [10n] }, companyId: 77, createdByUserId: 5, deletedAt: null },
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'UPLOAD_PARTIAL',
          companyId: 77,
          actorUserId: 5,
          metadata: expect.objectContaining({
            attemptedCount: 2,
            actorName: 'Ava Smith',
            actorEmail: 'ava@example.com',
            centers: [{ id: '10', code: 'CC-10', name: 'Sales' }],
          }),
        }),
      }),
    );
  });

  it('shows the logged-in uploader for existing and new history events', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 31n,
        metadata: { fileName: 'centers.csv', centers: [], actorName: 'Ava Smith', actorEmail: 'ava@example.com' },
        actorUser: { name: 'Changed Name', email: 'ava@example.com' },
        createdAt: new Date('2026-11-12T01:00:00.000Z'),
      },
      {
        id: 30n,
        metadata: { fileName: 'older.csv', centers: [] },
        actorUser: { name: 'Ben Jones', email: 'ben@example.com' },
        createdAt: new Date('2026-11-11T01:00:00.000Z'),
      },
    ]);
    const service = createService({ auditLog: { findMany } });

    const result = await service.getUploadHistory(createSuperAdmin());

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 77, entityType: 'ResponsibilityCenterUpload' },
        include: { actorUser: { select: { name: true, email: true } } },
      }),
    );
    expect(result.uploads.map(({ actorName, actorEmail }) => ({ actorName, actorEmail }))).toEqual([
      { actorName: 'Ava Smith', actorEmail: 'ava@example.com' },
      { actorName: 'Ben Jones', actorEmail: 'ben@example.com' },
    ]);
  });

  it('rejects upload history that claims centers belonging to another user or company', async () => {
    const create = jest.fn();
    const service = createService({ responsibilityCenter: { findMany: jest.fn().mockResolvedValue([]) }, auditLog: { create } });
    await expect(
      service.recordUpload(createSuperAdmin(), {
        fileName: 'centers.csv',
        mode: 'all-valid',
        attemptedCount: 1,
        centerIds: ['10'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('generates the next type-scoped code with escaped dynamic prefixes', async () => {
    const service = createService();
    const tx = {
      responsibilityCenter: {
        findMany: jest.fn().mockResolvedValue([{ code: 'CC-D.E-001' }, { code: 'CC-D.E-002' }, { code: 'CC-DXE-999' }, { code: 'CC-D.E-ABC' }]),
      },
    };

    await expect(
      callPrivate<string>(service, 'generateNextCode', tx, 7, {
        codePrefix: 'D.E',
        classification: { code: 'CC' },
      }),
    ).resolves.toBe('CC-D.E-003');

    const [findManyArgs] = tx.responsibilityCenter.findMany.mock.calls[0] as [{ where: { companyId: number; code: { startsWith: string } } }];

    expect(findManyArgs.where).toMatchObject({
      companyId: 7,
      code: { startsWith: 'CC-D.E-' },
    });
  });

  it('checks code uniqueness within the active company only', async () => {
    const service = createService();
    const client = {
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue({ id: 55n }),
      },
    };

    await expect(callPrivate(service, 'ensureCodeAvailable', 9, ' cc-dept-001 ', undefined, client)).rejects.toBeInstanceOf(ConflictException);

    expect(client.responsibilityCenter.findFirst).toHaveBeenCalledWith({
      where: {
        companyId: 9,
        deletedAt: null,
        id: undefined,
        code: { equals: 'CC-DEPT-001', mode: 'insensitive' },
      },
      select: { id: true },
    });
  });

  it('rejects a parent that would create a hierarchy cycle', async () => {
    const service = createService({
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValueOnce({ parentId: 3n }).mockResolvedValueOnce({ parentId: 1n }),
      },
    });

    await expect(callPrivate(service, 'ensureNoHierarchyCycle', 12, 1n, 2n)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('scopes center lookup by company id', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = createService({
      responsibilityCenter: { findFirst },
    });

    await expect(callPrivate(service, 'findCenterOrThrow', 23, 99n)).rejects.toBeInstanceOf(NotFoundException);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 99n, companyId: 23, deletedAt: null },
      }),
    );
  });

  it('inactivates an entire active descendant branch in one status change', async () => {
    const existingCenter = createCenter({ id: 1n });
    const tx = {
      responsibilityCenter: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 2n }])
          .mockResolvedValueOnce([{ id: 3n }])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        findFirstOrThrow: jest.fn().mockResolvedValue(existingCenter),
      },
    };
    const service = createService({
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue(existingCenter),
      },
      $transaction: createTransactionMock(tx),
      user: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const result = await service.updateStatus(createSuperAdmin(), '1', {
      status: ResponsibilityCenterStatus.INACTIVE,
    });

    expect(tx.responsibilityCenter.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: [1n, 2n, 3n] },
        companyId: 77,
        deletedAt: null,
      },
      data: {
        status: ResponsibilityCenterStatus.INACTIVE,
        updatedByUserId: 5,
      },
    });
    expect(result.center.id).toBe('1');
  });

  it('cascades a status change sent through PATCH /:id to descendants', async () => {
    const existingCenter = createCenter({ id: 1n, status: ResponsibilityCenterStatus.ACTIVE });
    const tx = {
      responsibilityCenter: {
        update: jest.fn().mockResolvedValue(existingCenter),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 2n }])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({ ...existingCenter, status: ResponsibilityCenterStatus.INACTIVE }),
      },
    };
    const service = createService({
      responsibilityCenter: { findFirst: jest.fn().mockResolvedValue(existingCenter) },
      $transaction: createTransactionMock(tx),
    });

    await service.update(createSuperAdmin(), '1', { status: ResponsibilityCenterStatus.INACTIVE });

    expect(tx.responsibilityCenter.update.mock.calls[0][0].data).not.toHaveProperty('status');
    expect(tx.responsibilityCenter.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, companyId: 77, deletedAt: null },
      data: { status: ResponsibilityCenterStatus.INACTIVE, updatedByUserId: 5 },
    });
  });

  it('moves a center under an inactive parent and inactivates it with its descendants', async () => {
    const existingCenter = createCenter({ id: 1n });
    const inactiveParent = createCenter({ id: 9n, status: ResponsibilityCenterStatus.INACTIVE });
    const tx = {
      responsibilityCenter: {
        update: jest.fn().mockResolvedValue({ ...existingCenter, parentId: 9n }),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 2n }])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({ ...existingCenter, parentId: 9n, status: ResponsibilityCenterStatus.INACTIVE }),
      },
    };
    const service = createService({
      responsibilityCenter: {
        // existing center, then the parent lookup, then the cycle walk (parent has no parent)
        findFirst: jest.fn().mockResolvedValueOnce(existingCenter).mockResolvedValueOnce(inactiveParent).mockResolvedValueOnce({ parentId: null }),
      },
      $transaction: createTransactionMock(tx),
    });

    const result = await service.update(createSuperAdmin(), '1', { parentId: '9' });

    expect(tx.responsibilityCenter.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1n, 2n] }, companyId: 77, deletedAt: null },
      data: { status: ResponsibilityCenterStatus.INACTIVE, updatedByUserId: 5 },
    });
    expect(result.message).toBe('Responsibility center moved and set to inactive because its parent is inactive.');
  });

  it('still rejects an inactive parent on create', async () => {
    const service = createService({
      responsibilityCenter: { findFirst: jest.fn().mockResolvedValue(createCenter({ id: 9n, status: ResponsibilityCenterStatus.INACTIVE })) },
    });

    await expect(callPrivate(service, 'resolveParentId', 77, '9')).rejects.toThrow('Parent responsibility center is inactive.');
  });

  it('activates an entire descendant branch when the parent is activated', async () => {
    const existingCenter = createCenter({
      id: 1n,
      status: ResponsibilityCenterStatus.INACTIVE,
    });
    const tx = {
      responsibilityCenter: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 2n }])
          .mockResolvedValueOnce([{ id: 3n }])
          .mockResolvedValueOnce([]),
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({
          ...existingCenter,
          status: ResponsibilityCenterStatus.ACTIVE,
        }),
      },
    };
    const service = createService({
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue(existingCenter),
      },
      $transaction: createTransactionMock(tx),
      user: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const result = await service.updateStatus(createSuperAdmin(), '1', {
      status: ResponsibilityCenterStatus.ACTIVE,
    });

    expect(tx.responsibilityCenter.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: [1n, 2n, 3n] },
        companyId: 77,
        deletedAt: null,
      },
      data: {
        status: ResponsibilityCenterStatus.ACTIVE,
        updatedByUserId: 5,
      },
    });
    expect(result.center.id).toBe('1');
  });

  it('activates inactive ancestors and descendants when a sub-parent is activated', async () => {
    const existingCenter = createCenter({
      id: 2n,
      parentId: 1n,
      status: ResponsibilityCenterStatus.INACTIVE,
    });
    const tx = {
      responsibilityCenter: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 3n }])
          .mockResolvedValueOnce([]),
        findFirst: jest.fn().mockResolvedValueOnce({ id: 1n, parentId: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({
          ...existingCenter,
          status: ResponsibilityCenterStatus.ACTIVE,
        }),
      },
    };
    const service = createService({
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue(existingCenter),
      },
      $transaction: createTransactionMock(tx),
      user: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const result = await service.updateStatus(createSuperAdmin(), '2', {
      status: ResponsibilityCenterStatus.ACTIVE,
    });

    expect(tx.responsibilityCenter.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: [1n, 2n, 3n] },
        companyId: 77,
        deletedAt: null,
      },
      data: {
        status: ResponsibilityCenterStatus.ACTIVE,
        updatedByUserId: 5,
      },
    });
    expect(result.center.id).toBe('2');
  });

  it('rejects a type that does not belong to the submitted classification', () => {
    const service = createService();

    expect(() =>
      callPrivate(
        service,
        'ensureTypeMatchesClassification',
        {
          classificationId: 10n,
        },
        '11',
      ),
    ).toThrow(BadRequestException);
  });

  it('does not silently map custom type names to a legacy TEAM category', () => {
    const service = createService();

    expect(() => callPrivate(service, 'categoryFromTypeName', 'Custom Storefront Segment')).toThrow(BadRequestException);
  });
});

function createService(prismaOverrides: Record<string, unknown> = {}) {
  const prisma = {
    responsibilityCenter: {},
    user: { findMany: jest.fn().mockResolvedValue([]) },
    ...prismaOverrides,
  };

  return new ResponsibilityCentersService(...booksPersistence(prisma));
}

function callPrivate<TReturn = unknown>(service: ResponsibilityCentersService, methodName: string, ...args: unknown[]): TReturn {
  return (service as never as Record<string, (...args: unknown[]) => TReturn>)[methodName](...args);
}

function createTransactionMock<TTransaction>(transaction: TTransaction) {
  return jest.fn((callback: (client: TTransaction) => unknown) => callback(transaction));
}

function createSuperAdmin(): AuthUser {
  return {
    id: 5,
    companyId: 77,
    role: AppRole.SUPER_ADMIN,
    systemRole: SystemRole.SUPER_ADMIN,
    membershipRole: MembershipRole.ADMIN,
    membershipStatus: MembershipStatus.ACTIVE,
    companyRoleId: null,
    companyRoleCode: null,
    companyRoleName: null,
    accessScope: AccessScopeLevel.COMPANY,
    enabledModules: [],
    permissions: [],
    userModules: { items: [], byBranch: [] },
  };
}

function createCenter({
  id,
  parentId = null,
  status = ResponsibilityCenterStatus.ACTIVE,
}: {
  id: bigint;
  parentId?: bigint | null;
  status?: ResponsibilityCenterStatus;
}) {
  return {
    id,
    companyId: 77,
    typeId: 4n,
    code: 'CC-DEPT-001',
    name: 'Department',
    category: ResponsibilityCenterCategory.DEPARTMENT,
    financialType: ResponsibilityCenterFinancialType.COST_CENTER,
    manager: null,
    parentId,
    parent: null,
    status,
    description: '',
    createdByUserId: null,
    updatedByUserId: null,
    deletedAt: null,
    createdAt: new Date('2026-07-16T00:00:00.000Z'),
    updatedAt: new Date('2026-07-16T00:00:00.000Z'),
    type: {
      id: 4n,
      companyId: 77,
      classificationId: 8n,
      name: 'Department',
      codePrefix: 'DEPT',
      description: null,
      sortOrder: 0,
      isRequired: true,
      status: ResponsibilityCenterStatus.ACTIVE,
      createdByUserId: null,
      updatedByUserId: null,
      createdAt: new Date('2026-07-16T00:00:00.000Z'),
      updatedAt: new Date('2026-07-16T00:00:00.000Z'),
      classification: {
        id: 8n,
        code: 'CC',
        name: 'Cost Center',
        trackingBehavior: 'EXPENSES',
        isSystem: true,
        status: ResponsibilityCenterStatus.ACTIVE,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
        updatedAt: new Date('2026-07-16T00:00:00.000Z'),
      },
    },
  };
}
