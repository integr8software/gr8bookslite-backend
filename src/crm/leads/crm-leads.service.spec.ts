import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CrmLeadsService } from './crm-leads.service';
import { LeadSource, LeadStatus, OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

describe('CrmLeadsService', () => {
  let service: CrmLeadsService;

  const mockUser: AuthUser = {
    id: 1,
    companyId: 10,
    role: 'ADMIN' as any,
    systemRole: 'STANDARD' as any,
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

  const mockLeadRecord = {
    id: 1n,
    companyId: 10,
    branchUnitId: null,
    leadNo: 'LD-2026-00001',
    companyName: 'Acme Corp',
    contactPerson: 'John Doe',
    position: 'CEO',
    email: 'john@acme.com',
    contactNo: '+63 912 345 6789',
    address: '123 Test St',
    status: LeadStatus.NEW,
    source: LeadSource.WEBSITE,
    customSource: null,
    estimatedValue: 10000,
    assignedToUserId: null,
    assignedToName: null,
    qualificationNotes: null,
    disqualificationReason: null,
    convertedAt: null,
    convertedAccountId: null,
    convertedContactId: null,
    convertedOpportunityId: null,
    notes: 'Initial test inquiry',
    createdByUserId: 1,
    updatedByUserId: null,
    deletedAt: null,
    createdAt: new Date('2026-10-29T06:00:00.000Z'),
    updatedAt: new Date('2026-10-29T06:00:00.000Z'),
  };

  const mockOpportunityRecord = {
    id: 50n,
    companyId: 10,
    branchUnitId: null,
    opportunityNo: 'OPP-2026-00001',
    title: 'Acme Corp - Deal',
    description: 'Initial test inquiry',
    stage: OpportunityStage.QUALIFICATION,
    type: OpportunityType.NEW_BUSINESS,
    amount: 10000,
    probability: 30,
    expectedCloseDate: null,
    actualCloseDate: null,
    accountName: 'Acme Corp',
    contactPerson: 'John Doe',
    contactEmail: 'john@acme.com',
    contactPhone: '+63 912 345 6789',
    leadId: 1n,
    assignedToUserId: 1,
    assignedToName: null,
    winLossReason: null,
    competitionNotes: null,
    notes: null,
    createdByUserId: 1,
    updatedByUserId: 1,
    deletedAt: null,
    createdAt: new Date('2026-10-29T06:00:00.000Z'),
    updatedAt: new Date('2026-10-29T06:00:00.000Z'),
  };

  const mockPrisma = {
    crmLead: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      aggregate: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    crmOpportunity: {
      findFirst: jest.fn(),
      create: jest.fn(),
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
        CrmLeadsService,
        {
          provide: CrmPrismaService,
          useValue: mockCrmPrismaService,
        },
      ],
    }).compile();

    service = module.get<CrmLeadsService>(CrmLeadsService);

    mockPrisma.crmLead.findMany.mockResolvedValue([mockLeadRecord]);
    mockPrisma.crmLead.findFirst.mockResolvedValue(mockLeadRecord);
    mockPrisma.crmLead.count.mockResolvedValue(1);
    mockPrisma.crmLead.aggregate.mockResolvedValue({ _sum: { estimatedValue: 10000 } });
    mockPrisma.crmLead.create.mockResolvedValue(mockLeadRecord);
    mockPrisma.crmLead.update.mockResolvedValue({
      ...mockLeadRecord,
      status: LeadStatus.QUALIFIED,
    });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should list leads and return summary counts', async () => {
    const result = await service.findAll(mockUser, { page: 1, limit: 10 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0].leadNo).toBe('LD-2026-00001');
    expect(result.summary.totalLeads).toBe(1);
    expect(result.summary.totalEstimatedPipelineValue).toBe(10000);
  });

  it('should throw an error if companyId is missing', async () => {
    const invalidUser = { ...mockUser, companyId: null };

    await expect(service.findAll(invalidUser, {})).rejects.toThrow(BadRequestException);
  });

  it('should find lead by ID', async () => {
    const result = await service.findById(mockUser, '1');

    expect(result.lead.id).toBe('1');
    expect(result.lead.companyName).toBe('Acme Corp');
  });

  it('should throw NotFoundException if lead not found', async () => {
    mockPrisma.crmLead.findFirst.mockResolvedValue(null);

    await expect(service.findById(mockUser, '999')).rejects.toThrow(NotFoundException);
  });

  it('should create a lead with auto-generated leadNo', async () => {
    mockPrisma.crmLead.findFirst.mockResolvedValueOnce(null); // for generateNextLeadNumber
    mockPrisma.crmLead.create.mockResolvedValueOnce({
      ...mockLeadRecord,
      companyName: 'New Corp',
      contactPerson: 'Jane Smith',
      leadNo: 'LD-2026-00001',
    });

    const result = await service.create(mockUser, {
      companyName: 'New Corp',
      contactPerson: 'Jane Smith',
    });

    expect(result.lead.companyName).toBe('New Corp');
    expect(result.lead.leadNo).toBe('LD-2026-00001');
  });

  it('should bulk create leads with sequential lead numbers', async () => {
    mockPrisma.crmLead.findFirst.mockResolvedValueOnce(null);
    mockPrisma.crmLead.create
      .mockResolvedValueOnce({
        ...mockLeadRecord,
        id: 101n,
        leadNo: 'LD-2026-00001',
        companyName: 'Bulk Corp 1',
      })
      .mockResolvedValueOnce({
        ...mockLeadRecord,
        id: 102n,
        leadNo: 'LD-2026-00002',
        companyName: 'Bulk Corp 2',
      });

    const result = await service.bulkCreate(mockUser, {
      leads: [
        { companyName: 'Bulk Corp 1', contactPerson: 'Contact 1' },
        { companyName: 'Bulk Corp 2', contactPerson: 'Contact 2' },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.count).toBe(2);
    expect(result.items[0].leadNo).toBe('LD-2026-00001');
    expect(result.items[1].leadNo).toBe('LD-2026-00002');
  });

  it('should update a lead', async () => {
    const result = await service.update(mockUser, '1', {
      status: LeadStatus.QUALIFIED,
    });

    expect(result.lead.status).toBe(LeadStatus.QUALIFIED);
  });

  it('should convert lead into opportunity deal', async () => {
    mockPrisma.crmLead.findFirst.mockResolvedValueOnce(mockLeadRecord);
    mockPrisma.crmOpportunity.findFirst.mockResolvedValueOnce(null);
    mockPrisma.crmOpportunity.create.mockResolvedValueOnce(mockOpportunityRecord);
    mockPrisma.crmLead.update.mockResolvedValueOnce({
      ...mockLeadRecord,
      status: LeadStatus.CONVERTED,
      convertedAt: new Date(),
      convertedOpportunityId: 50n,
    });

    const result = await service.convertLead(mockUser, '1', {
      opportunityTitle: 'Acme Corp - Enterprise Expansion',
      amount: 50000,
    });

    expect(result.lead.status).toBe(LeadStatus.CONVERTED);
    expect(result.opportunity.id).toBe('50');
    expect(mockPrisma.crmOpportunity.create).toHaveBeenCalled();
  });

  it('should soft delete a lead', async () => {
    const result = await service.remove(mockUser, '1');

    expect(result.success).toBe(true);
    expect(mockPrisma.crmLead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
        }),
      }),
    );
  });
});
