import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ForbiddenException, NotFoundException, ConflictException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { CreditDebitTypesService } from './credit-debit-types.service';
import { CreditDebitTypesDefaults, seedCompanyCreditDebitTypesDefaults } from './seed/credit-debit-types.seed';
import { MemoKind, MemoTypeStatus } from './dto/credit-debit-types.dto';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AppRole } from '../../../common/enums/app-role.enum';

describe('CreditDebitTypesService', () => {
  const user = {
    id: 7,
    companyId: 12,
    role: AppRole.USER,
    membershipStatus: 'ACTIVE',
    membershipRole: 'MEMBER',
    permissions: ['CDM:view', 'CDM:create', 'CDM:update'],
  } as unknown as AuthUser;

  const dto = {
    memoKind: MemoKind.Credit,
    memoType: 'Sales Return',
    purpose: 'Returned goods',
    defaultAccount: 'Sales Returns and Allowances',
    status: MemoTypeStatus.Active,
  };

  const record = { ...dto, id: 1n, companyId: 12 };

  let prisma: {
    membership: { findUnique: jest.Mock };
    creditDebitMaintenance: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      createMany: jest.Mock;
    };
  };

  let service: CreditDebitTypesService;

  beforeEach(() => {
    prisma = {
      membership: {
        findUnique: jest.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      creditDebitMaintenance: {
        findMany: jest.fn().mockResolvedValue([record]),
        findFirst: jest.fn().mockResolvedValue(record),
        create: jest.fn().mockResolvedValue(record),
        update: jest.fn().mockResolvedValue(record),
        createMany: jest.fn().mockResolvedValue({ count: 20 }),
      },
    };
    service = new CreditDebitTypesService(...booksPersistence(prisma));
  });

  it('returns active memo types for transaction forms without CDM:view', async () => {
    const memoUser: AuthUser = { ...user, permissions: ['CM:create'] };

    await expect(service.findAll(memoUser)).rejects.toBeInstanceOf(ForbiddenException);
    const result = await service.findOptions(memoUser);

    expect(prisma.creditDebitMaintenance.findMany).toHaveBeenCalledWith({
      where: { companyId: 12, status: 'Active' },
      orderBy: [{ memoKind: 'asc' }, { id: 'asc' }],
    });
    expect(result.records[0]).toMatchObject({ id: '1', memoType: 'Sales Return' });
  });

  it('scopes list reads to the active company and serializes IDs', async () => {
    const result = await service.findAll(user);
    expect(prisma.creditDebitMaintenance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 12 } }));
    expect(result.records[0].id).toBe('1');
  });

  it('rejects writes without create permission before accessing records', async () => {
    await expect(service.create({ ...user, permissions: ['CDM:view'] }, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.creditDebitMaintenance.create).not.toHaveBeenCalled();
  });

  it('cannot update a record outside the active company', async () => {
    prisma.creditDebitMaintenance.findFirst.mockResolvedValue(null);
    await expect(service.update(user, '99', dto)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.creditDebitMaintenance.findFirst).toHaveBeenCalledWith({
      where: { id: 99n, companyId: 12 },
    });
    expect(prisma.creditDebitMaintenance.update).not.toHaveBeenCalled();
  });

  it('normalizes duplicate names and reports unique conflicts', async () => {
    prisma.creditDebitMaintenance.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '6',
      }),
    );
    await expect(service.create(user, dto)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.creditDebitMaintenance.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          normalizedName: 'sales return',
          companyId: 12,
          createdByUserId: 7,
        }),
      }),
    );
  });

  it('changes only status and audit metadata', async () => {
    await service.updateStatus(user, '1', { status: MemoTypeStatus.Inactive });
    expect(prisma.creditDebitMaintenance.update).toHaveBeenCalledWith({
      where: { id: 1n, companyId: 12 },
      data: { status: 'Inactive', updatedByUserId: 7 },
    });
  });

  it('seeds all 8 credit and 12 debit defaults without overwriting records', async () => {
    expect(MemoKind.Debit).toBe('Debit');
    expect(CreditDebitTypesDefaults.filter((row) => row.memoKind === 'Credit')).toHaveLength(8);
    expect(CreditDebitTypesDefaults.filter((row) => row.memoKind === 'Debit')).toHaveLength(12);
    expect(new Set(CreditDebitTypesDefaults.map((row) => `${row.memoKind}:${row.normalizedName}`)).size).toBe(20);
    await seedCompanyCreditDebitTypesDefaults(prisma as any, 12);
    expect(prisma.creditDebitMaintenance.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            companyId: 12,
            seedKey: 'credit-sales-return',
          }),
        ]),
        skipDuplicates: true,
      }),
    );
  });
});
