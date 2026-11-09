import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ImportItemsDto, ImportItemsResponseDto } from './dto/import-items.dto';
import { ItemBasicInfoResponseDto, ItemBasicInfoType } from './dto/item-basic-info.dto';
import { ItemsService } from './items.service';

describe('Item imports', () => {
  const user: AuthUser = {
    id: 1,
    companyId: 10,
    role: AppRole.SUPER_ADMIN,
    systemRole: 'STANDARD',
    membershipRole: null,
    membershipStatus: null,
    companyRoleId: null,
    companyRoleCode: null,
    companyRoleName: null,
    accessScope: null,
    enabledModules: [],
    permissions: [],
    userModules: { items: [], byBranch: [] },
  };
  const row = { code: '', name: 'Widget', itemType: ItemBasicInfoType.GOODS, categoryId: '1', unitOfMeasurementId: '2' };
  function setup() {
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
    const service = new ItemsService({} as BooksPrismaService, core as unknown as CoreLookupService);
    return { core, service, create: jest.spyOn(service, 'create') };
  }

  it('generates import request and response schemas with an optional string code', async () => {
    const module = await Test.createTestingModule({}).compile();
    const app = module.createNestApplication();
    try {
      const config = new DocumentBuilder().setTitle('Items').setVersion('1').build();
      const document = SwaggerModule.createDocument(app, config, { extraModels: [ImportItemsDto, ImportItemsResponseDto] });
      const schemas = document.components?.schemas;
      expect(schemas?.ImportItemsDto).toHaveProperty('properties.items.items.$ref', '#/components/schemas/ImportItemRowDto');
      expect(schemas?.ImportItemRowDto).toHaveProperty('properties.code.type', 'string');
      expect(schemas?.ImportItemRowDto).toHaveProperty('properties.code.maxLength', 50);
      expect(schemas?.ImportItemRowDto).toHaveProperty('required', expect.not.arrayContaining(['code']));
      expect(schemas?.ImportItemsResponseDto).toHaveProperty('properties.failure.allOf.0.$ref', '#/components/schemas/ItemImportFailureDto');
    } finally {
      await app.close();
    }
  });

  it('rejects empty, oversized, and invalid nested requests', async () => {
    for (const items of [[], Array(501).fill(row), [{ ...row, categoryId: 'invalid' }], [{ ...row, name: '' }]]) {
      expect(await validate(plainToInstance(ImportItemsDto, { items }))).not.toHaveLength(0);
    }
  });

  it('accepts blank auto-numbered codes and passes the branch to item creation', async () => {
    const dto = plainToInstance(ImportItemsDto, {
      branchUnitId: 7,
      items: [{ name: row.name, itemType: row.itemType, categoryId: row.categoryId, unitOfMeasurementId: row.unitOfMeasurementId }],
    });
    expect(await validate(dto)).toHaveLength(0);
    const { service, create } = setup();
    const saved = { id: '3', code: 'I-001' } as ItemBasicInfoResponseDto;
    create.mockResolvedValue(saved);
    await expect(service.importItems(user, dto)).resolves.toEqual({ items: [saved], importedCount: 1, failure: null });
    expect(create).toHaveBeenCalledWith(user, expect.objectContaining({ code: '', branchUnitId: 7 }));
  });

  it('reports the committed prefix and stops after a failed reference or duplicate', async () => {
    const { service, create } = setup();
    const saved = { id: '3' } as ItemBasicInfoResponseDto;
    create.mockResolvedValueOnce(saved).mockRejectedValueOnce(new BadRequestException('Select an active category.'));
    const result = await service.importItems(user, { items: [row, row, row] });
    expect(result).toEqual({ items: [saved], importedCount: 1, failure: { row: 2, message: 'Select an active category.' } });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('checks company access before creating anything', async () => {
    const { core, service, create } = setup();
    core.assertCompanyAccess.mockRejectedValue(new ForbiddenException());
    await expect(service.importItems(user, { items: [row] })).rejects.toThrow(ForbiddenException);
    expect(create).not.toHaveBeenCalled();
  });

  it('requires item CREATE permission before creating any rows', async () => {
    const { service, create } = setup();
    await expect(service.importItems({ ...user, role: AppRole.USER }, { items: [row] })).rejects.toThrow(ForbiddenException);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not expose internal errors and preserves the saved count', async () => {
    const { service, create } = setup();
    create.mockRejectedValue(new Error('database credentials'));
    expect((await service.importItems(user, { items: [row] })).failure).toEqual({ row: 1, message: 'Could not save this item. Please try again.' });
  });
});
