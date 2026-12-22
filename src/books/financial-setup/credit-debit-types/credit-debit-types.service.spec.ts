import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException, ForbiddenException, NotFoundException, ConflictException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { CreditDebitTypesService } from './credit-debit-types.service';
import { CreditDebitTypesDefaults, creditDebitTypeNameKey, seedCompanyCreditDebitTypesDefaults } from './seed/credit-debit-types.seed';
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
    memoKind: MemoKind.CREDIT,
    name: 'Sales Return',
    description: 'Returned goods',
    defaultCoaId: '41',
    status: MemoTypeStatus.ACTIVE,
  };

  const record = { ...dto, id: 1n, companyId: 12, defaultCoaId: 41n, defaultCoa: { accountCode: '4010000004', accountTitle: 'Sales Returns' } };

  let prisma: {
    membership: { findUnique: jest.Mock };
    chartAccount: { findFirst: jest.Mock };
    creditDebitType: {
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
      chartAccount: { findFirst: jest.fn().mockResolvedValue({ id: 41n }) },
      creditDebitType: {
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

    expect(prisma.creditDebitType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 12, status: 'ACTIVE' }, orderBy: [{ memoKind: 'asc' }, { id: 'asc' }] }),
    );
    expect(result.records[0]).toMatchObject({
      id: '1',
      name: 'Sales Return',
      defaultCoaId: '41',
      defaultCoaCode: '4010000004',
      defaultCoaTitle: 'Sales Returns',
    });
  });

  it('scopes list reads to the active company and serializes IDs', async () => {
    const result = await service.findAll(user);
    expect(prisma.creditDebitType.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 12 } }));
    expect(result.records[0].id).toBe('1');
  });

  it('allows import only for users who can create memo types', async () => {
    expect((await service.findAll(user)).permissions.canImport).toBe(true);
    expect((await service.findAll({ ...user, permissions: ['CDM:view'] })).permissions.canImport).toBe(false);
  });

  it('rejects writes without create permission before accessing records', async () => {
    await expect(service.create({ ...user, permissions: ['CDM:view'] }, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.creditDebitType.create).not.toHaveBeenCalled();
  });

  it('cannot update a record outside the active company', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValue(null);
    await expect(service.update(user, '99', dto)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.creditDebitType.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 99n, companyId: 12 } }));
    expect(prisma.creditDebitType.update).not.toHaveBeenCalled();
  });

  it('rejects a name already used in the same category, ignoring case', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValue({ id: 2n });
    await expect(service.create(user, { ...dto, name: 'SALES RETURN' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.creditDebitType.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 12, memoKind: 'CREDIT', name: { equals: 'SALES RETURN', mode: 'insensitive' } } }),
    );
    expect(prisma.creditDebitType.create).not.toHaveBeenCalled();
  });

  it('excludes the record itself from the duplicate name check on update', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValueOnce(record).mockResolvedValueOnce(null);
    await service.update(user, '1', dto);
    expect(prisma.creditDebitType.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ memoKind: 'CREDIT', id: { not: 1n } }) }),
    );
    expect(prisma.creditDebitType.update).toHaveBeenCalled();
  });

  it('reports unique conflicts from concurrent saves', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValue(null);
    prisma.creditDebitType.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '6',
      }),
    );
    await expect(service.create(user, dto)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.creditDebitType.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          defaultCoaId: 41n,
          companyId: 12,
          createdByUserId: 7,
        }),
      }),
    );
  });

  it('rejects a default account that is not an active posting account of the company', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValue(null);
    prisma.chartAccount.findFirst.mockResolvedValue(null);
    await expect(service.create(user, dto)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.chartAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 41n, companyId: 12, status: 'ACTIVE', isPostingAccount: true }) }),
    );
    expect(prisma.creditDebitType.create).not.toHaveBeenCalled();
  });

  it('changes only status and audit metadata', async () => {
    await service.updateStatus(user, '1', { status: MemoTypeStatus.INACTIVE });
    expect(prisma.creditDebitType.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1n, companyId: 12 }, data: { status: 'INACTIVE', updatedByUserId: 7 } }),
    );
  });

  it('does not activate a type without a default account', async () => {
    prisma.creditDebitType.findFirst.mockResolvedValue({ ...record, defaultCoaId: null, defaultCoa: null });
    await expect(service.updateStatus(user, '1', { status: MemoTypeStatus.ACTIVE })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.creditDebitType.update).not.toHaveBeenCalled();
  });

  it('seeds all 8 credit and 12 debit defaults without overwriting records', async () => {
    expect(CreditDebitTypesDefaults.filter((row) => row.memoKind === 'CREDIT')).toHaveLength(8);
    expect(CreditDebitTypesDefaults.filter((row) => row.memoKind === 'DEBIT')).toHaveLength(12);
    expect(new Set(CreditDebitTypesDefaults.map((row) => creditDebitTypeNameKey(row))).size).toBe(20);
    // A company that renamed the case of a default keeps it; only the other 19 are added.
    prisma.creditDebitType.findMany.mockResolvedValue([{ memoKind: 'CREDIT', name: 'SALES RETURN' }]);
    await seedCompanyCreditDebitTypesDefaults({ ...prisma, chartAccount: { findMany: jest.fn().mockResolvedValue([]) } } as any, 12);
    const { data } = prisma.creditDebitType.createMany.mock.calls[0][0];
    expect(data).toHaveLength(19);
    expect(data).not.toContainEqual(expect.objectContaining({ memoKind: 'CREDIT', name: 'Sales Return' }));
    expect(data[0]).toMatchObject({ companyId: 12, defaultCoaId: null, status: 'INACTIVE' });
  });
});
