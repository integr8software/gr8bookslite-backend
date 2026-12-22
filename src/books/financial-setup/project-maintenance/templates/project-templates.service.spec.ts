import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Prisma, ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import { UpdateProjectTemplateDto } from './dto/update-project-template.dto';
import { ProjectTemplatesService } from './project-templates.service';

const stored = {
  id: 7n,
  companyId: 11,
  templateName: 'Office Fit-out',
  projectName: null,
  projectBudget: new Prisma.Decimal('1500.50'),
  address: null,
  projectDescription: 'Standard scope',
  status: ProjectMaintenanceStatus.ACTIVE,
  createdByUserId: 1,
  updatedByUserId: null,
  createdAt: new Date('2026-12-22T00:00:00.000Z'),
  updatedAt: null,
};

function setup(permissions: string[] = ['PJM:view', 'PJM:create', 'PJM:update']) {
  const projectTemplate = {
    findMany: jest.fn().mockResolvedValue([stored]),
    findFirst: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(stored),
    update: jest.fn().mockResolvedValue(stored),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const core = { assertCompanyAccess: jest.fn(), auditUserNames: jest.fn().mockResolvedValue(new Map([[1, 'Bay']])) };
  const service = new ProjectTemplatesService({ persistence: { projectTemplate } } as never, core as never);
  const user = { id: 1, companyId: 11, role: 'USER', permissions } as never;
  return { service, user, projectTemplate, core };
}

describe('ProjectTemplatesService', () => {
  it('lists only templates of the active company', async () => {
    const { service, user, projectTemplate, core } = setup();
    const result = await service.findAll(user);

    expect(core.assertCompanyAccess).toHaveBeenCalledWith(user, 11);
    expect(projectTemplate.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 11 } }));
    expect(result.templates[0]).toMatchObject({ id: '7', projectName: '', projectBudget: 1500.5, address: '', createdBy: 'Bay' });
    expect(result.permissions.canImport).toBe(true);
  });

  it('requires the matching permission for each action', async () => {
    const none = setup([]);
    await expect(none.service.findAll(none.user)).rejects.toBeInstanceOf(ForbiddenException);

    const viewer = setup(['PJM:view']);
    await expect(viewer.service.create(viewer.user, { templateName: 'A' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(viewer.service.update(viewer.user, '7', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(viewer.service.remove(viewer.user, '7')).rejects.toBeInstanceOf(ForbiddenException);
    expect(viewer.projectTemplate.create).not.toHaveBeenCalled();
    expect(viewer.projectTemplate.update).not.toHaveBeenCalled();
    expect(viewer.projectTemplate.deleteMany).not.toHaveBeenCalled();
  });

  it('creates a template with blank defaults stored as null', async () => {
    const { service, user, projectTemplate } = setup();
    await service.create(user, { templateName: ' Office ', projectName: ' ', address: '' });

    expect(projectTemplate.create).toHaveBeenCalledWith({
      data: { companyId: 11, templateName: 'Office', projectName: null, address: null, status: 'ACTIVE', createdByUserId: 1 },
    });
  });

  it('rejects blank and duplicate names, ignoring case', async () => {
    const { service, user, projectTemplate } = setup();
    await expect(service.create(user, { templateName: ' ' })).rejects.toBeInstanceOf(BadRequestException);

    projectTemplate.findFirst.mockResolvedValue({ id: 7n });
    await expect(service.create(user, { templateName: 'office fit-out' })).rejects.toBeInstanceOf(ConflictException);
    expect(projectTemplate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 11, templateName: { equals: 'office fit-out', mode: 'insensitive' } } }),
    );
  });

  it('turns a concurrent duplicate into a conflict', async () => {
    const { service, user, projectTemplate } = setup();
    projectTemplate.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.create(user, { templateName: 'Office' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('clears a budget sent as null and keeps omitted fields', async () => {
    const { service, user, projectTemplate } = setup();
    projectTemplate.findFirst.mockResolvedValue({ id: 7n });
    const dto = plainToInstance(UpdateProjectTemplateDto, { projectBudget: null });

    expect(await validate(dto)).toEqual([]);
    await service.update(user, '7', dto);
    expect(projectTemplate.update).toHaveBeenCalledWith({ where: { id: 7n, companyId: 11 }, data: { projectBudget: null, updatedByUserId: 1 } });
  });

  it('does not update or delete templates of another company', async () => {
    const { service, user, projectTemplate } = setup();
    projectTemplate.deleteMany.mockResolvedValue({ count: 0 });

    await expect(service.update(user, '7', { templateName: 'A' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(user, '7')).rejects.toBeInstanceOf(NotFoundException);
    expect(projectTemplate.deleteMany).toHaveBeenCalledWith({ where: { id: 7n, companyId: 11 } });
    expect(projectTemplate.update).not.toHaveBeenCalled();
  });
});
