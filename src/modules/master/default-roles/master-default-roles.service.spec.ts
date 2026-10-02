import { MasterDefaultRolesService } from './master-default-roles.service';

describe('MasterDefaultRolesService', () => {
  let service: MasterDefaultRolesService;
  let prisma: {
    masterDefaultRole: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    moduleSystem: {
      findMany: jest.Mock;
    };
    company: {
      findMany: jest.Mock;
    };
  };

  beforeEach(() => {
    prisma = {
      masterDefaultRole: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      moduleSystem: {
        findMany: jest.fn(),
      },
      company: {
        findMany: jest.fn(),
      },
    };
    service = new MasterDefaultRolesService(prisma as never);
  });

  it('lists default roles with system names and company names mapped', async () => {
    prisma.masterDefaultRole.findMany.mockResolvedValue([
      {
        id: 1,
        code: 'ACCOUNTANT',
        name: 'Accountant',
        description: 'Accounting role',
        applicability: 'ALL',
        isActive: true,
        systemCodes: ['ACCOUNTING'],
        permissions: [
          { moduleCode: 'COA', canView: true, canCreate: true, canUpdate: true, canCancel: false, canUncancel: false, canExport: true },
        ],
        companyIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    prisma.moduleSystem.findMany.mockResolvedValue([
      { code: 'ACCOUNTING', name: 'Accounting' },
    ]);
    prisma.company.findMany.mockResolvedValue([]);

    const result = await service.listDefaultRoles();

    expect(result.roles).toHaveLength(1);
    expect(result.roles[0].code).toBe('ACCOUNTANT');
    expect(result.roles[0].systemNames).toEqual(['Accounting']);
    expect(result.roles[0].moduleCount).toBe(1);
  });

  it('creates a default role with auto-generated code when code is omitted', async () => {
    prisma.masterDefaultRole.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 2,
      code: 'BRANCH_MANAGER',
      name: 'Branch Manager',
      description: null,
      applicability: 'ALL',
      isActive: true,
      systemCodes: ['OPERATIONS'],
      permissions: [],
      companyIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.masterDefaultRole.create.mockResolvedValue({
      id: 2,
    });
    prisma.moduleSystem.findMany.mockResolvedValue([
      { code: 'OPERATIONS', name: 'Operations' },
    ]);
    prisma.company.findMany.mockResolvedValue([]);

    const result = await service.createDefaultRole({
      name: 'Branch Manager',
      applicability: 'ALL' as never,
      systemCodes: ['OPERATIONS'],
      permissions: [],
    });

    expect(prisma.masterDefaultRole.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'BRANCH_MANAGER',
          name: 'Branch Manager',
        }),
      }),
    );
    expect(result.role.code).toBe('BRANCH_MANAGER');
  });
});
