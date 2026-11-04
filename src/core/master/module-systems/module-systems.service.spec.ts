import { ModuleSystemsService } from './module-systems.service';

describe('ModuleSystemsService', () => {
  let service: ModuleSystemsService;
  let prisma: {
    moduleSystem: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      findMany: jest.Mock;
    };
    module: {
      findMany: jest.Mock;
    };
  };

  beforeEach(() => {
    prisma = {
      moduleSystem: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
      },
      module: {
        findMany: jest.fn(),
      },
    };
    service = new ModuleSystemsService({ persistence: prisma as never } as never);
  });

  it('autogenerates system code from name when code is omitted during creation', async () => {
    prisma.moduleSystem.findUnique.mockResolvedValue(null);
    prisma.moduleSystem.create.mockImplementation((args) => ({
      id: 5,
      code: args.data.code,
      name: args.data.name,
      description: args.data.description,
      sortOrder: args.data.sortOrder,
      isActive: args.data.isActive,
      modules: [],
      sidebarItems: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const result = await service.createSystem({
      name: 'Inventory and POS',
      description: 'POS modules',
      sortOrder: 1,
      isActive: true,
    });

    expect(prisma.moduleSystem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'INVENTORY_AND_POS',
          name: 'Inventory and POS',
        }),
      }),
    );
    expect(result.system.code).toBe('INVENTORY_AND_POS');
  });

  it('retains existing system code when code is not updated', async () => {
    prisma.moduleSystem.findUnique.mockResolvedValue({
      id: 5,
      code: 'EXISTING_CODE',
      name: 'Old Name',
      description: null,
      sortOrder: 0,
      isActive: true,
      modules: [],
      sidebarItems: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.moduleSystem.update.mockImplementation((args) => ({
      id: 5,
      code: args.data.code,
      name: args.data.name,
      description: args.data.description,
      sortOrder: args.data.sortOrder,
      isActive: args.data.isActive,
      modules: [],
      sidebarItems: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const result = await service.updateSystem(5, {
      name: 'Updated Name',
      description: 'Updated Description',
    });

    expect(prisma.moduleSystem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'EXISTING_CODE',
          name: 'Updated Name',
        }),
      }),
    );
    expect(result.system.code).toBe('EXISTING_CODE');
  });

  it('lists available modules ordered by system, name, and code', async () => {
    prisma.module.findMany.mockResolvedValue([
      { id: 1, code: 'COA', name: 'Chart of Accounts', description: null, icon: 'scale', system: 'BOOKS', isActive: true },
      { id: 2, code: 'PRD', name: 'Payroll Dashboard', description: null, icon: 'dashboard', system: 'PAYROLL', isActive: true },
      { id: 3, code: 'CRMD', name: 'CRM Dashboard', description: null, icon: 'dashboard', system: 'CRM', isActive: true },
    ]);

    const result = await service.listAvailableModules();

    expect(prisma.module.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: [{ system: 'asc' }, { name: 'asc' }, { code: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        icon: true,
        system: true,
        isActive: true,
      },
    });
    expect(result.modules).toHaveLength(3);
    expect(result.modules[0].system).toBe('BOOKS');
  });

  it('filters available modules by system when specified', async () => {
    prisma.module.findMany.mockResolvedValue([
      { id: 2, code: 'PRD', name: 'Payroll Dashboard', description: null, icon: 'dashboard', system: 'PAYROLL', isActive: true },
    ]);

    const result = await service.listAvailableModules('PAYROLL');

    expect(prisma.module.findMany).toHaveBeenCalledWith({
      where: { isActive: true, system: 'PAYROLL' },
      orderBy: [{ system: 'asc' }, { name: 'asc' }, { code: 'asc' }],
      select: expect.objectContaining({ system: true }),
    });
    expect(result.modules).toHaveLength(1);
    expect(result.modules[0].code).toBe('PRD');
  });
});
