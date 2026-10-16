import { booksPersistence } from '../../../../test/helpers/books-persistence';
import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { SaveOcrModuleConfigDto } from './dto/save-ocr-module-config.dto';
import { OcrMaintenanceService } from './ocr-maintenance.service';

describe('OcrMaintenanceService', () => {
  const adminUser = {
    id: 5,
    companyId: 10,
    role: AppRole.ADMIN,
    membershipStatus: 'ACTIVE',
    membershipRole: 'ADMIN',
    permissions: [],
  } as unknown as AuthUser;

  const memberUser = {
    id: 6,
    companyId: 10,
    role: AppRole.USER,
    membershipStatus: 'ACTIVE',
    membershipRole: 'MEMBER',
    permissions: [],
  } as unknown as AuthUser;

  const validDto: SaveOcrModuleConfigDto = {
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice / Billing Statement',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    fieldRules: [
      {
        id: 'f-1',
        fieldKey: 'supplierName',
        label: 'Supplier Name',
        dataType: 'text',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 90,
        autoFill: true,
      },
    ],
  };

  const mockRecord = {
    id: '11111111-1111-1111-1111-111111111111',
    companyId: 10,
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice / Billing Statement',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    fieldRules: validDto.fieldRules,
    createdByUserId: 5,
    updatedByUserId: 5,
    createdAt: new Date('2026-09-01T00:00:00.000Z'),
    updatedAt: new Date('2026-09-01T00:00:00.000Z'),
  };

  let prisma: {
    membership: { findUnique: jest.Mock };
    ocrModuleConfig: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      createMany: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      deleteMany: jest.Mock;
    };
  };

  let service: OcrMaintenanceService;

  beforeEach(() => {
    prisma = {
      membership: {
        findUnique: jest.fn().mockImplementation(({ where }: { where: { userId_companyId: { userId: number; companyId: number } } }) => {
          if (where.userId_companyId.userId === 5) {
            return Promise.resolve({ status: 'ACTIVE', role: 'ADMIN' });
          }
          if (where.userId_companyId.userId === 6) {
            return Promise.resolve({ status: 'ACTIVE', role: 'MEMBER' });
          }
          return Promise.resolve(null);
        }),
      },
      ocrModuleConfig: {
        findMany: jest.fn().mockResolvedValue([mockRecord]),
        findFirst: jest.fn().mockResolvedValue(mockRecord),
        create: jest.fn().mockResolvedValue(mockRecord),
        createMany: jest.fn().mockResolvedValue({ count: 5 }),
        update: jest.fn().mockResolvedValue(mockRecord),
        delete: jest.fn().mockResolvedValue(mockRecord),
        deleteMany: jest.fn().mockResolvedValue({ count: 5 }),
      },
    };

    service = new OcrMaintenanceService(...booksPersistence(prisma));
  });

  it('scopes list reads strictly to the active company', async () => {
    const result = await service.findAll(adminUser);
    expect(prisma.ocrModuleConfig.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 10 } }));
    expect(result.records[0].id).toBe(mockRecord.id);
  });

  it('lazily initializes system default configurations when company has 0 records', async () => {
    prisma.ocrModuleConfig.findMany
      .mockResolvedValueOnce([]) // First check returns empty
      .mockResolvedValueOnce([mockRecord]); // Second check after seeding

    const result = await service.findAll(adminUser);
    expect(prisma.ocrModuleConfig.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ companyId: 10, moduleCode: 'APV' }),
          expect.objectContaining({ companyId: 10, moduleCode: 'GR' }),
          expect.objectContaining({ companyId: 10, moduleCode: 'PCV' }),
          expect.objectContaining({ companyId: 10, moduleCode: 'RFP' }),
          expect.objectContaining({ companyId: 10, moduleCode: 'SI' }),
        ]),
      }),
    );
    expect(result.records).toHaveLength(1);
  });

  it('rejects cross-company access when reading a record belonging to another company', async () => {
    prisma.ocrModuleConfig.findFirst.mockResolvedValue(null);
    await expect(service.findOne(adminUser, 'foreign-id')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.ocrModuleConfig.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-id', companyId: 10 },
    });
  });

  it('rejects non-admin members from creating or updating configurations', async () => {
    await expect(service.create(memberUser, validDto)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(memberUser, mockRecord.id, validDto)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.delete(memberUser, mockRecord.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.resetToDefaults(memberUser)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects creating configuration when ocrEnabled is true but no fields are extraction-enabled', async () => {
    const invalidDto = {
      ...validDto,
      fieldRules: [
        {
          ...validDto.fieldRules[0],
          extractionEnabled: false,
        },
      ],
    };

    await expect(service.create(adminUser, invalidDto)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.ocrModuleConfig.create).not.toHaveBeenCalled();
  });

  it('handles duplicate module conflict gracefully (P2002)', async () => {
    prisma.ocrModuleConfig.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
      }),
    );

    await expect(service.create(adminUser, validDto)).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates configuration with valid field rules through the Prisma JSON serializer', async () => {
    const result = await service.create(adminUser, validDto);

    expect(prisma.ocrModuleConfig.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fieldRules: validDto.fieldRules }),
      }),
    );
    expect(result.record.fieldRules).toEqual(validDto.fieldRules);
  });

  it('updates configuration and preserves company scoping', async () => {
    const result = await service.update(adminUser, mockRecord.id, {
      ...validDto,
      defaultConfidenceThreshold: 90,
    });

    expect(prisma.ocrModuleConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: mockRecord.id },
        data: expect.objectContaining({
          defaultConfidenceThreshold: 90,
          updatedByUserId: adminUser.id,
        }),
      }),
    );
    expect(result.record.id).toBe(mockRecord.id);
  });

  it('updates status between Active and Inactive', async () => {
    const result = await service.updateStatus(adminUser, mockRecord.id, { status: 'Inactive' });
    expect(prisma.ocrModuleConfig.update).toHaveBeenCalledWith({
      where: { id: mockRecord.id },
      data: {
        status: 'Inactive',
        updatedByUserId: adminUser.id,
      },
    });
    expect(result.record).toBeDefined();
  });

  it('deletes configuration and scopes to active company', async () => {
    const result = await service.delete(adminUser, mockRecord.id);
    expect(prisma.ocrModuleConfig.delete).toHaveBeenCalledWith({
      where: { id: mockRecord.id },
    });
    expect(result.success).toBe(true);
  });

  it('resets configurations to system defaults in active company', async () => {
    prisma.ocrModuleConfig.findMany.mockResolvedValueOnce([mockRecord]);

    const result = await service.resetToDefaults(adminUser);
    expect(prisma.ocrModuleConfig.deleteMany).toHaveBeenCalledWith({
      where: { companyId: 10 },
    });
    expect(prisma.ocrModuleConfig.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([expect.objectContaining({ companyId: 10, moduleCode: 'APV' })]),
      }),
    );
    expect(result.records).toBeDefined();
  });
});
