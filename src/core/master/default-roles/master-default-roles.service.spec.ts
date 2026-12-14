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
    companyRole: {
      updateMany: jest.Mock;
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
      companyRole: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    service = new MasterDefaultRolesService({ persistence: prisma as never } as never);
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
        permissions: [{ moduleCode: 'COA', canView: true, canCreate: true, canUpdate: true, canCancel: false, canUncancel: false, canExport: true }],
        companyIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    prisma.moduleSystem.findMany.mockResolvedValue([{ code: 'ACCOUNTING', name: 'Accounting' }]);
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
    prisma.moduleSystem.findMany.mockResolvedValue([{ code: 'OPERATIONS', name: 'Operations' }]);
    prisma.company.findMany.mockResolvedValue([]);

    const result = await service.createDefaultRole({
      name: 'Branch Manager',
      applicability: 'ALL',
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

  it.each([
    ['updateDefaultRole', (svc: MasterDefaultRolesService) => svc.updateDefaultRole(3, { name: 'Clerk', syncToCompanies: true })],
    ['updateStatus', (svc: MasterDefaultRolesService) => svc.updateStatus(3, { isActive: false })],
  ])('%s always syncs the role to companies', async (_name, act) => {
    prisma.masterDefaultRole.findUnique.mockResolvedValue({ id: 3 });
    prisma.masterDefaultRole.update.mockResolvedValue({ id: 3 });
    const propagate = jest.spyOn(service, 'propagateRole').mockResolvedValue({} as never);
    jest.spyOn(service, 'getDefaultRole').mockResolvedValue({} as never);

    await act(service);

    expect(propagate).toHaveBeenCalledWith(3);
  });

  it('deactivates company copies of the role before deleting the master role', async () => {
    prisma.masterDefaultRole.findUnique.mockResolvedValue({ id: 4, code: 'CLERK', name: 'Clerk' });

    await service.deleteDefaultRole(4);

    expect(prisma.companyRole.updateMany).toHaveBeenCalledWith({
      where: { code: 'CLERK', roleType: 'CUSTOM', isSystem: false },
      data: { isActive: false },
    });
    expect(prisma.masterDefaultRole.delete).toHaveBeenCalledWith({ where: { id: 4 } });
  });

  it('does not sync an edited role unless asked to', async () => {
    prisma.masterDefaultRole.findUnique.mockResolvedValue({ id: 3 });
    const propagate = jest.spyOn(service, 'propagateRole').mockResolvedValue({} as never);
    jest.spyOn(service, 'getDefaultRole').mockResolvedValue({} as never);

    await service.updateDefaultRole(3, { name: 'Clerk', syncToCompanies: false });

    expect(propagate).not.toHaveBeenCalled();
  });
});
