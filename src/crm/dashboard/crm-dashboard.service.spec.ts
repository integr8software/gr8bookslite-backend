import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CrmDashboardService } from './crm-dashboard.service';
import { LeadSource, LeadStatus, OpportunityStage } from '#gr8neo/prisma/crm';

describe('CrmDashboardService', () => {
  let service: CrmDashboardService;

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

  const mockOpportunities = [
    {
      id: 1n,
      companyId: 10,
      opportunityNo: 'OPP-2026-00001',
      title: 'ERP Implementation',
      accountName: 'ABC Manufacturing',
      amount: 850000,
      probability: 70,
      stage: OpportunityStage.PROPOSAL,
      customStageName: 'Quotation Sent',
      stageId: 4n,
      assignedToName: 'Mark Santos',
      expectedCloseDate: new Date('2026-11-20'),
      createdAt: new Date('2026-11-01'),
    },
    {
      id: 2n,
      companyId: 10,
      opportunityNo: 'OPP-2026-00002',
      title: 'CRM System',
      accountName: 'Metro Distribution',
      amount: 650000,
      probability: 50,
      stage: OpportunityStage.DISCOVERY,
      customStageName: 'Scoping',
      stageId: 3n,
      assignedToName: 'Anna Garcia',
      expectedCloseDate: new Date('2026-12-05'),
      createdAt: new Date('2026-11-02'),
    },
    {
      id: 3n,
      companyId: 10,
      opportunityNo: 'OPP-2026-00003',
      title: 'POS Hardware',
      accountName: 'Northstar Retail',
      amount: 500000,
      probability: 100,
      stage: OpportunityStage.CLOSED_WON,
      customStageName: 'Closed Won',
      stageId: 6n,
      assignedToName: 'Mark Santos',
      expectedCloseDate: new Date('2026-10-15'),
      createdAt: new Date('2026-10-01'),
    },
  ];

  const mockLeads = [
    {
      id: 1n,
      companyId: 10,
      leadNo: 'LD-2026-00001',
      companyName: 'Kundiman Cafe',
      contactPerson: 'John Paul Oyo',
      estimatedValue: 100000,
      status: LeadStatus.NEW,
      source: LeadSource.FACEBOOK,
      createdAt: new Date('2026-11-03'),
    },
    {
      id: 2n,
      companyId: 10,
      leadNo: 'LD-2026-00002',
      companyName: 'Tech Solutions',
      contactPerson: 'Jane Doe',
      estimatedValue: 200000,
      status: LeadStatus.QUALIFIED,
      source: LeadSource.WEBSITE,
      createdAt: new Date('2026-11-04'),
    },
  ];

  const mockStages = [
    {
      id: 3n,
      companyId: 10,
      name: 'Scoping',
      color: 'blue',
      sortOrder: 2,
      defaultProbability: 50,
      isWon: false,
      isLost: false,
      isActive: true,
    },
    {
      id: 4n,
      companyId: 10,
      name: 'Quotation Sent',
      color: 'purple',
      sortOrder: 3,
      defaultProbability: 70,
      isWon: false,
      isLost: false,
      isActive: true,
    },
    {
      id: 6n,
      companyId: 10,
      name: 'Closed Won',
      color: 'emerald',
      sortOrder: 5,
      defaultProbability: 100,
      isWon: true,
      isLost: false,
      isActive: true,
    },
  ];

  const mockPrisma = {
    crmOpportunity: {
      findMany: jest.fn(),
    },
    crmLead: {
      findMany: jest.fn(),
    },
    crmPipelineStage: {
      findMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrmDashboardService,
        {
          provide: CrmPrismaService,
          useValue: { persistence: mockPrisma },
        },
      ],
    }).compile();

    service = module.get<CrmDashboardService>(CrmDashboardService);

    mockPrisma.crmOpportunity.findMany.mockResolvedValue(mockOpportunities);
    mockPrisma.crmLead.findMany.mockResolvedValue(mockLeads);
    mockPrisma.crmPipelineStage.findMany.mockResolvedValue(mockStages);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should aggregate summary metrics accurately', async () => {
    const result = await service.getSummary(mockUser);

    expect(result.kpis.openOpportunitiesCount).toBe(2);
    expect(result.kpis.totalPipelineValue).toBe(1500000); // 850k + 650k
    expect(result.kpis.weightedForecast).toBe(920000); // (850k*0.7) + (650k*0.5) = 595k + 325k = 920k
    expect(result.kpis.wonDealsCount).toBe(1);
    expect(result.kpis.wonDealsValue).toBe(500000);
    expect(result.kpis.totalLeadsCount).toBe(2);
    expect(result.kpis.newLeadsCount).toBe(1);
    expect(result.kpis.qualifiedLeadsCount).toBe(1);

    expect(result.stages).toHaveLength(3);
    expect(result.leadSources).toHaveLength(2);
    expect(result.topClosingDeals).toHaveLength(2);
    expect(result.recentLeads).toHaveLength(2);
  });

  it('should throw BadRequestException if company context missing', async () => {
    const invalidUser = { ...mockUser, companyId: null };
    await expect(service.getSummary(invalidUser)).rejects.toThrow(BadRequestException);
  });
});
