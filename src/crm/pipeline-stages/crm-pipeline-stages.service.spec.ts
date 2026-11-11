import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CrmPipelineStagesService, DefaultPipelineStages } from './crm-pipeline-stages.service';

describe('CrmPipelineStagesService', () => {
  let service: CrmPipelineStagesService;

  const mockUser: AuthUser = {
    id: 1,
    email: 'user@test.com',
    companyId: 10,
    role: 'ADMIN',
  } as unknown as AuthUser;

  const mockDate = new Date();
  const mockStage = {
    id: 1n,
    companyId: 10,
    code: 'demo-assessment',
    name: 'Demo / Assessment',
    description: null,
    defaultProbability: 40,
    sortOrder: 1,
    color: 'teal',
    isWon: false,
    isLost: false,
    isActive: true,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const mockPrisma = {
    crmPipelineStage: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrmPipelineStagesService,
        {
          provide: CrmPrismaService,
          useValue: { persistence: mockPrisma },
        },
      ],
    }).compile();

    service = module.get<CrmPipelineStagesService>(CrmPipelineStagesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('returns existing stages if found', async () => {
      mockPrisma.crmPipelineStage.findMany.mockResolvedValueOnce([mockStage]);
      const result = await service.findAll(mockUser);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('Demo / Assessment');
    });

    it('auto-seeds default stages if none exist for company', async () => {
      mockPrisma.crmPipelineStage.findMany
        .mockResolvedValueOnce([]) // initial check
        .mockResolvedValueOnce([mockStage]); // check after auto-seed
      mockPrisma.crmPipelineStage.create.mockResolvedValue(mockStage);

      const result = await service.findAll(mockUser);
      expect(mockPrisma.crmPipelineStage.create).toHaveBeenCalledTimes(DefaultPipelineStages.length);
      expect(result.items).toBeDefined();
    });
  });

  describe('create', () => {
    it('creates a new stage with generated code and next sort order', async () => {
      mockPrisma.crmPipelineStage.count.mockResolvedValueOnce(5);
      mockPrisma.crmPipelineStage.create.mockResolvedValueOnce({
        ...mockStage,
        id: 2n,
        name: 'Technical Review',
        defaultProbability: 50,
      });

      const result = await service.create(mockUser, {
        name: 'Technical Review',
        defaultProbability: 50,
      });

      expect(result.item.name).toBe('Technical Review');
      expect(mockPrisma.crmPipelineStage.create).toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('updates stage properties successfully', async () => {
      mockPrisma.crmPipelineStage.findFirst.mockResolvedValueOnce(mockStage);
      mockPrisma.crmPipelineStage.update.mockResolvedValueOnce({
        ...mockStage,
        name: 'Updated Stage',
        defaultProbability: 60,
      });

      const result = await service.update(mockUser, '1', {
        name: 'Updated Stage',
        defaultProbability: 60,
      });

      expect(result.item.name).toBe('Updated Stage');
      expect(result.item.defaultProbability).toBe(60);
    });

    it('throws NotFoundException if stage does not exist', async () => {
      mockPrisma.crmPipelineStage.findFirst.mockResolvedValueOnce(null);
      await expect(service.update(mockUser, '999', { name: 'Invalid' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('reorder', () => {
    it('updates sortOrder for list of stages', async () => {
      mockPrisma.crmPipelineStage.updateMany.mockResolvedValue({ count: 1 });
      const result = await service.reorder(mockUser, { stageIds: ['2', '1'] });
      expect(result.success).toBe(true);
      expect(mockPrisma.crmPipelineStage.updateMany).toHaveBeenCalledTimes(2);
    });
  });
});
