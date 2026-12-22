import { BadRequestException } from '@nestjs/common';
import {
  BillingCycle,
  BillingMode,
  BillingProvider,
  CompanyStatus,
  SubscriptionPlanScope,
  SubscriptionPlanStatus,
  SubscriptionStatus,
  TaxpayerType,
} from '#gr8neo/prisma/core';
import { rememberVerifiedCompanyContext } from '../../common/access/verified-company-context';
import { AppRole } from '../../common/enums/app-role.enum';
import { OnboardingService } from './onboarding.service';
import { BooksCompanyProvisioningService } from '../../books/company-provisioning/books-company-provisioning.service';

const completedAt = new Date('2026-07-03T00:00:00.000Z');

describe('OnboardingService plan-derived module entitlements', () => {
  const user = {
    id: 7,
    companyId: null,
    role: AppRole.USER,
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
  } as never;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(completedAt);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('completes onboarding using subscription plan entitlements', async () => {
    const { service, tx } = createService();

    await service.complete(user);

    expect(tx.company.update).toHaveBeenCalled();
    const updateCompany = tx.company.update as jest.MockedFunction<(input: { where: { id: number }; data: { status: CompanyStatus } }) => Promise<unknown>>;
    const updateArgs = updateCompany.mock.calls[0]?.[0];

    expect(updateArgs).toBeDefined();
    if (!updateArgs) return;
    expect(updateArgs.where).toEqual({ id: 57 });
    expect(updateArgs.data.status).toBe(CompanyStatus.ACTIVE);
    expect(tx.companyUnit.findFirst).not.toHaveBeenCalled();
  });

  it('keeps the login session id in the completed onboarding token', async () => {
    const { service, jwtService } = createService();
    rememberVerifiedCompanyContext(user, { user: { id: 7, systemRole: 'STANDARD' }, membership: null, sessionId: 'current-session' });

    await service.complete(user);

    expect(jwtService.sign).toHaveBeenCalledWith(expect.objectContaining({ sub: 7, companyId: 57, sid: 'current-session' }));
  });

  it('fails clearly when the selected plan has no enabled modules configured', async () => {
    const { service } = createService({
      draft: buildDraft({
        subscriptionPlan: buildPlan({
          systems: [],
        }),
      }),
    });

    await expect(service.complete(user)).rejects.toThrow(BadRequestException);
  });

  it('saves manual billing preference for free trial and creates a trialing subscription', async () => {
    const { service, prisma } = createService();

    const response = await service.saveBilling(user, {
      billingMode: BillingMode.MANUAL,
    });

    expect(response.billing.billingMode).toBe(BillingMode.MANUAL);
    expect(response.nextStep).toBe('REVIEW_DETAILS');
    expect(prisma.companySubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: 57,
          billingMode: BillingMode.MANUAL,
          autoRenew: false,
          status: SubscriptionStatus.TRIALING,
        }),
      }),
    );
    expect(prisma.userOnboardingDraft.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentMethodReference: 'MANUAL',
          billingCompletedAt: expect.any(Date),
        }),
      }),
    );
  });
});

function createService({
  draft = buildDraft(),
}: {
  draft?: ReturnType<typeof buildDraft>;
} = {}) {
  const tx = {
    company: {
      update: jest.fn().mockResolvedValue(buildCompany()),
    },
    membership: {
      upsert: jest.fn().mockResolvedValue({}),
    },
    companySubscription: {
      findFirst: jest.fn().mockResolvedValue(buildSubscription(draft)),
    },
    companyUnit: {
      findFirst: jest.fn().mockResolvedValue({ id: 70 }),
    },
    userOnboardingDraft: {
      delete: jest.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    userOnboardingDraft: {
      findUnique: jest.fn().mockResolvedValue(draft),
      update: jest.fn().mockImplementation(({ data }) => ({
        ...draft,
        ...data,
      })),
    },
    companySubscription: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 12 }),
      update: jest.fn().mockResolvedValue({ id: 12 }),
    },
    $transaction: jest.fn((callback: (txClient: typeof tx) => Promise<unknown>) => callback(tx)),
    user: {
      findUnique: jest.fn().mockResolvedValue({
        email: 'owner@example.com',
        name: 'Owner User',
      }),
    },
  };

  const billingService = {
    addBillingInterval: jest.fn().mockImplementation((start, { intervalCount }) => new Date(start.getTime() + intervalCount * 86400000)),
  };

  const jwtService = { sign: jest.fn().mockReturnValue('signed-token') };

  const service = new OnboardingService(
    prisma as never,
    billingService as never,
    {
      moveLogo: jest.fn(),
    } as never,
    jwtService as never,
    {
      sendOnboardingCongratulations: jest.fn().mockResolvedValue(undefined),
    } as never,
    {
      validateCompanyCurrency: jest.fn().mockReturnValue({
        countryCode: 'PH',
        baseCurrencyCode: 'PHP',
      }),
    } as never,
    new BooksCompanyProvisioningService(),
  );

  return { service, tx, prisma, jwtService };
}

function buildDraft({
  subscriptionPlan = buildPlan(),
}: {
  subscriptionPlan?: ReturnType<typeof buildPlan>;
} = {}) {
  return {
    userId: 7,
    subscriptionPlanId: subscriptionPlan.id,
    subscriptionPlan,
    billingCycle: BillingCycle.MONTHLY,
    billingCompletedAt: completedAt,
    companyDetailsCompletedAt: completedAt,
    taxpayerType: TaxpayerType.NON_INDIVIDUAL,
    provisionedCompanyId: 57,
    logoStoragePath: null,
  };
}

function buildPlan({
  systems = [
    buildPlanSystem({
      systemId: 1,
      modules: [buildSystemModule(10), buildSystemModule(11)],
    }),
    buildPlanSystem({
      systemId: 2,
      isEnabled: false,
      modules: [buildSystemModule(99)],
    }),
  ],
}: {
  systems?: ReturnType<typeof buildPlanSystem>[];
} = {}) {
  return {
    id: 3,
    code: 'ACCOUNTING',
    name: 'Accounting',
    description: 'Accounting plan',
    currency: 'PHP',
    billingProvider: BillingProvider.PAYMONGO,
    billingMetadata: null,
    scope: SubscriptionPlanScope.ONBOARDING,
    status: SubscriptionPlanStatus.ACTIVE,
    trialDays: 15,
    isActive: true,
    createdAt: completedAt,
    updatedAt: completedAt,
    prices: [],
    usageRules: [],
    discountTiers: [],
    modules: [],
    systems,
  };
}

function buildPlanSystem({ systemId, isEnabled = true, modules }: { systemId: number; isEnabled?: boolean; modules: ReturnType<typeof buildSystemModule>[] }) {
  return {
    id: systemId,
    subscriptionPlanId: 3,
    systemId,
    isEnabled,
    createdAt: completedAt,
    updatedAt: completedAt,
    system: {
      id: systemId,
      code: `SYSTEM_${systemId}`,
      name: `System ${systemId}`,
      description: null,
      sortOrder: systemId,
      isActive: true,
      createdAt: completedAt,
      updatedAt: completedAt,
      modules,
    },
  };
}

function buildSystemModule(moduleId: number) {
  return {
    id: moduleId,
    systemId: 1,
    moduleId,
    sortOrder: moduleId,
    isActive: true,
    createdAt: completedAt,
    updatedAt: completedAt,
    module: {
      id: moduleId,
      code: `MODULE_${moduleId}`,
      name: `Module ${moduleId}`,
      description: null,
      icon: null,
      category: 'STANDARD',
      type: [],
      isActive: true,
      createdAt: completedAt,
      updatedAt: completedAt,
    },
  };
}

function buildCompany() {
  return {
    id: 57,
    name: 'New Company',
    slug: 'new-company',
    status: CompanyStatus.ACTIVE,
  };
}

function buildSubscription(draft: ReturnType<typeof buildDraft>) {
  return {
    id: 12,
    companyId: 57,
    subscriptionPlanId: draft.subscriptionPlanId,
    billingCycle: draft.billingCycle,
    status: SubscriptionStatus.TRIALING,
    startsAt: completedAt,
    trialEndsAt: completedAt,
    plan: draft.subscriptionPlan,
  };
}
