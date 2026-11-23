import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PcfRfFundService } from './pcf-rf-fund.service';

jest.mock('../../../common/utils/module-access.util', () => ({
  getActiveCompanyId: jest.fn(() => 7),
  hasReservedRoleAccess: jest.fn(() => false),
}));

const custodian = { id: 12n, partyCodeNo: 'EMP-0012', partyName: 'Ana Custodian', firstName: null, lastName: null };
const fundRow = {
  id: 4n,
  companyId: 7,
  branchUnitId: null,
  fundType: 'PETTY_CASH',
  fundCode: 'PCF-001',
  fundName: 'Petty Cash Fund',
  custodianPartyId: 12n,
  custodianParty: custodian,
  authorizedAmount: new Prisma.Decimal(5000),
  location: 'Head Office',
  isActive: true,
  remarks: null,
  createdAt: new Date('2026-11-23T00:00:00.000Z'),
  updatedAt: new Date('2026-11-23T00:00:00.000Z'),
};

function setup(permissions: string[]) {
  const prisma = {
    party: { findFirst: jest.fn().mockResolvedValue(custodian) },
    pcfRfFund: {
      findMany: jest.fn().mockResolvedValue([fundRow]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue(fundRow),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...fundRow, ...data, custodianParty: custodian })),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...fundRow, ...data })),
    },
  };
  const core = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findManyCompanyUnits: jest.fn().mockResolvedValue([{ id: 3 }]),
  };
  const service = new PcfRfFundService({ persistence: prisma } as never, core as never);
  const user = { id: 5, companyId: 7, permissions } as unknown as AuthUser;
  return { service, prisma, user };
}

describe('PcfRfFundService', () => {
  it('lets PCF/RF Count Sheet users read funds without fund maintenance access', async () => {
    const { service, user, prisma } = setup(['PRCS:view']);

    const result = await service.findAll(user, { fundType: 'PETTY_CASH', isActive: true });

    expect(prisma.pcfRfFund.findMany.mock.calls[0][0].where).toMatchObject({ companyId: 7, deletedAt: null, fundType: 'PETTY_CASH', isActive: true });
    expect(result.records[0]).toMatchObject({ id: '4', fundCode: 'PCF-001', custodianName: 'Ana Custodian', authorizedAmount: 5000 });
    expect(result.permissions).toEqual({ canView: true, canCreate: false, canUpdate: false });
  });

  it('refuses to list funds without PRFM or PRCS view', async () => {
    const { service, user } = setup([]);
    await expect(service.findAll(user, {})).rejects.toThrow(ForbiddenException);
  });

  it('creates a fund with a company custodian', async () => {
    const { service, user, prisma } = setup(['PRFM:create']);

    await service.create(user, {
      fundType: 'REVOLVING_FUND',
      fundCode: 'RF-001',
      fundName: 'Revolving Fund',
      custodianPartyId: '12',
      authorizedAmount: 10000.555,
    });

    expect(prisma.party.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 12n, companyId: 7, deletedAt: null } }));
    const data = prisma.pcfRfFund.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ companyId: 7, fundType: 'REVOLVING_FUND', fundCode: 'RF-001', custodianPartyId: 12n, isActive: true, createdByUserId: 5 });
    expect(Number(data.authorizedAmount)).toBe(10000.56);
  });

  it('reports a duplicate fund code as a conflict', async () => {
    const { service, user, prisma } = setup(['PRFM:create']);
    prisma.pcfRfFund.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }));

    await expect(service.create(user, { fundType: 'PETTY_CASH', fundCode: 'PCF-001', fundName: 'Duplicate', authorizedAmount: 1 })).rejects.toThrow(
      ConflictException,
    );
  });

  it('deactivates a fund with update permission', async () => {
    const { service, user, prisma } = setup(['PRFM:update']);

    await service.updateStatus(user, '4', { isActive: false });

    expect(prisma.pcfRfFund.update.mock.calls[0][0]).toMatchObject({ where: { id: 4n }, data: { isActive: false, updatedByUserId: 5 } });
  });
});
