import { BadRequestException } from '@nestjs/common';
import { FormSignatoriesService } from './form-signatories.service';

describe('FormSignatoriesService permission catalog ownership', () => {
  function createService() {
    const prisma = {};
    const core = { findUniqueModule: jest.fn(), findManyCompanyUnits: jest.fn(), findManyModules: jest.fn() };
    const cacheManager = {
      wrap: jest.fn(),
    };
    const auditLogsService = {
      recordActivity: jest.fn(),
    };

    return {
      prisma,
      core,
      service: new FormSignatoriesService({ persistence: prisma } as never, core as never, cacheManager as never, auditLogsService as never, {} as never),
    };
  }

  it('resolves an existing active module without trusting its submitted name', async () => {
    const { core, service } = createService();
    core.findUniqueModule.mockResolvedValue({
      id: 40,
      code: 'cash-disbursements',
      name: 'Cash Disbursement',
      isActive: true,
    });

    const module = await (
      service as unknown as {
        resolveModule: (dto: { moduleCode: string; moduleName: string }) => Promise<Record<string, unknown>>;
      }
    ).resolveModule({
      moduleCode: ' cash-disbursements ',
      moduleName: 'Client-controlled name',
    });

    expect(core.findUniqueModule).toHaveBeenCalledWith({
      where: {
        code: 'cash-disbursements',
      },
      select: {
        id: true,
        code: true,
        name: true,
        isActive: true,
      },
    });
    expect(module).toEqual({
      id: 40,
      code: 'cash-disbursements',
      name: 'Cash Disbursement',
      isActive: true,
    });
  });

  it.each([
    null,
    {
      id: 40,
      code: 'cash-disbursements',
      name: 'Cash Disbursement',
      isActive: false,
    },
  ])('rejects a module outside the active backend catalog', async (module) => {
    const { core, service } = createService();
    core.findUniqueModule.mockResolvedValue(module);

    await expect(
      (
        service as unknown as {
          resolveModule: (dto: { moduleCode: string; moduleName: string }) => Promise<unknown>;
        }
      ).resolveModule({
        moduleCode: 'cash-disbursements',
        moduleName: 'Cash Disbursement',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hydrates Books setup rows from batched, company-scoped Core unit and module lookups', async () => {
    const { core, service } = createService();
    core.findManyCompanyUnits.mockResolvedValue([{ id: 9, companyId: 7, code: 'HQ', name: 'Head Office', type: 'HEAD_OFFICE' }]);
    core.findManyModules.mockResolvedValue([{ id: 40, code: 'APV', name: 'Accounts Payable Voucher' }]);
    const setup = {
      id: 1,
      companyId: 7,
      unitId: 9,
      moduleId: 40,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: null,
      rows: [],
    };

    const result = await (
      service as unknown as {
        enrichSetups: (companyId: number, setups: (typeof setup)[]) => Promise<{ setups: Array<Record<string, unknown>> }>;
      }
    ).enrichSetups(7, [setup]);

    expect(core.findManyCompanyUnits).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 7, id: { in: [9] } } }));
    expect(core.findManyModules).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [40] } } }));
    expect(result.setups[0]).toMatchObject({ unit: { id: 9, name: 'Head Office' }, module: { id: 40, name: 'Accounts Payable Voucher' } });
  });

  it('fails closed when a Books setup points to a unit outside its company', async () => {
    const { core, service } = createService();
    core.findManyCompanyUnits.mockResolvedValue([]);
    core.findManyModules.mockResolvedValue([{ id: 40, code: 'APV', name: 'Accounts Payable Voucher' }]);
    const setup = { id: 1, companyId: 7, unitId: 9, moduleId: 40, createdAt: new Date(), updatedAt: null, rows: [] };

    await expect(
      (
        service as unknown as {
          enrichSetups: (companyId: number, setups: (typeof setup)[]) => Promise<unknown>;
        }
      ).enrichSetups(7, [setup]),
    ).rejects.toThrow('references unavailable Core data');
  });
});
