import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CrmOpportunitiesService } from './crm-opportunities.service';
import { OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

describe('CrmOpportunitiesService', () => {
  let service: CrmOpportunitiesService;

  const mockUser: AuthUser = {
    id: 1,
    email: 'user@test.com',
    name: 'Sales Rep',
    companyId: 10,
    branchUnitId: 5,
    role: 'ADMIN',
    systemRole: 'STANDARD',
  } as unknown as AuthUser;

  const mockDate = new Date();
  const mockOpportunityRecord = {
    id: 100n,
    companyId: 10,
    branchUnitId: 5,
    opportunityNo: 'OPP-2026-00001',
    title: 'Enterprise Software Contract',
    description: 'Annual renewal plus add-on licenses',
    stage: OpportunityStage.DISCOVERY,
    type: OpportunityType.NEW_BUSINESS,
    amount: 150000,
    probability: 20,
    expectedCloseDate: mockDate,
    actualCloseDate: null,
    accountName: 'Acme Corp',
    contactPerson: 'Jane Doe',
    contactEmail: 'jane@acme.com',
    contactPhone: '+63 912 345 6789',
    leadId: null,
    assignedToUserId: 1,
    assignedToName: 'Sales Rep',
    winLossReason: null,
    competitionNotes: null,
    notes: null,
    createdByUserId: 1,
    updatedByUserId: 1,
    deletedAt: null,
    createdAt: mockDate,
    updatedAt: mockDate,
  };

  const mockPrisma = {
    crmOpportunity: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    crmPipelineStage: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const mockCrmPrismaService = {
    persistence: mockPrisma,
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrmOpportunitiesService,
        {
          provide: CrmPrismaService,
          useValue: mockCrmPrismaService,
        },
      ],
    }).compile();

    service = module.get<CrmOpportunitiesService>(CrmOpportunitiesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should list opportunities and compute stage/pipeline summaries', async () => {
    mockPrisma.crmOpportunity.findMany
      .mockResolvedValueOnce([mockOpportunityRecord])
      .mockResolvedValueOnce([
        { stage: OpportunityStage.DISCOVERY, amount: 150000, probability: 20 },
        { stage: OpportunityStage.CLOSED_WON, amount: 200000, probability: 100 },
      ]);
    mockPrisma.crmOpportunity.count.mockResolvedValueOnce(1);

    const result = await service.findAll(mockUser, { page: 1, limit: 10 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].opportunityNo).toBe('OPP-2026-00001');
    expect(result.meta.total).toBe(1);
    expect(result.summary.discovery).toBe(1);
    expect(result.summary.closedWon).toBe(1);
    expect(result.summary.pipelineTotalAmount).toBe(350000);
    expect(result.summary.weightedForecastAmount).toBe(30000 + 200000);
  });

  it('should throw an error if companyId is missing in context', async () => {
    const invalidUser = { ...mockUser, companyId: undefined } as unknown as AuthUser;
    await expect(service.findAll(invalidUser, {})).rejects.toThrow(BadRequestException);
  });

  it('should find opportunity by ID', async () => {
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(mockOpportunityRecord);

    const result = await service.findById(mockUser, '100');
    expect(result.item.id).toBe('100');
    expect(result.item.title).toBe('Enterprise Software Contract');
  });

  it('should throw NotFoundException when opportunity is missing', async () => {
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(null);

    await expect(service.findById(mockUser, '999')).rejects.toThrow(NotFoundException);
  });

  it('should create an opportunity with auto-generated opportunity number', async () => {
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(null);
    mockPrisma.crmOpportunity.create.mockResolvedValueOnce(mockOpportunityRecord);

    const result = await service.create(mockUser, {
      title: 'Enterprise Software Contract',
      accountName: 'Acme Corp',
      amount: 150000,
    });

    expect(result.item.opportunityNo).toBe('OPP-2026-00001');
    expect(mockPrisma.crmOpportunity.create).toHaveBeenCalled();
  });

  it('should update an opportunity', async () => {
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(mockOpportunityRecord);
    mockPrisma.crmOpportunity.update.mockResolvedValueOnce({
      ...mockOpportunityRecord,
      stage: OpportunityStage.PROPOSAL,
      probability: 60,
    });

    const result = await service.update(mockUser, '100', {
      stage: OpportunityStage.PROPOSAL,
      probability: 60,
    });

    expect(result.item.stage).toBe(OpportunityStage.PROPOSAL);
    expect(result.item.probability).toBe(60);
  });

  it('should soft delete an opportunity', async () => {
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(mockOpportunityRecord);
    mockPrisma.crmOpportunity.update.mockResolvedValueOnce({
      ...mockOpportunityRecord,
      deletedAt: new Date(),
    });

    const result = await service.remove(mockUser, '100');
    expect(result.success).toBe(true);
    expect(mockPrisma.crmOpportunity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 100n },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      }),
    );
  });
});
