import { TermDateMode, TermStatus, TermType } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import { TermsMaintenanceService } from './terms-maintenance.service';

describe('TermsMaintenanceService term options', () => {
  function createService() {
    const prisma = {
      term: {
        findMany: jest.fn(),
      },
    };

    return { prisma, service: new TermsMaintenanceService(prisma as never) };
  }

  it('returns active day-based payment terms scoped to the company', async () => {
    const { prisma, service } = createService();
    prisma.term.findMany.mockResolvedValue([
      { id: 3n, name: 'Net 30', termType: TermType.CREDIT, dateMode: TermDateMode.DAY, period: 30, status: TermStatus.ACTIVE },
    ]);

    const result = await service.findOptions({ companyId: 11, role: AppRole.SUPER_ADMIN } as never, {
      search: ' net ',
      termType: TermType.CREDIT,
      dateMode: TermDateMode.DAY,
    });

    expect(prisma.term.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 11,
          deletedAt: null,
          status: TermStatus.ACTIVE,
          termType: TermType.CREDIT,
          dateMode: TermDateMode.DAY,
          name: { contains: 'net', mode: 'insensitive' },
        },
      }),
    );
    expect(result).toEqual({
      terms: [{ id: '3', name: 'Net 30', termType: TermType.CREDIT, dateMode: TermDateMode.DAY, period: 30, status: TermStatus.ACTIVE }],
    });
  });

  it('filters by termType and sorts by termType in findAll', async () => {
    const prisma = {
      term: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 1n,
            name: 'Net 30',
            termType: TermType.CREDIT,
            dateMode: TermDateMode.DAY,
            period: 30,
            status: TermStatus.ACTIVE,
            description: '',
            createdByUserId: null,
            createdAt: new Date(),
            updatedByUserId: null,
            updatedAt: new Date(),
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
        groupBy: jest.fn().mockResolvedValue([
          {
            status: TermStatus.ACTIVE,
            termType: TermType.CREDIT,
            dateMode: TermDateMode.DAY,
            _count: { _all: 1 },
          },
        ]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const service = new TermsMaintenanceService(prisma as never);

    const result = await service.findAll({ companyId: 11, role: AppRole.SUPER_ADMIN, permissions: [] } as never, {
      termType: TermType.CREDIT,
      sortBy: 'termType',
      sortDirection: 'asc',
    });

    expect(prisma.term.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- Jest asymmetric matchers are typed as any.
        where: expect.objectContaining({
          companyId: 11,
          deletedAt: null,
          termType: TermType.CREDIT,
        }),
        orderBy: [{ termType: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(result.terms).toHaveLength(1);
    expect(result.terms[0].termType).toBe(TermType.CREDIT);
  });
});
