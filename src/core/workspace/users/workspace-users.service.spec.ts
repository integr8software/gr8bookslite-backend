import { BadRequestException, ForbiddenException, HttpException, HttpStatus } from '@nestjs/common';
import {
  AccessScopeLevel,
  BillingPaymentPurpose,
  CompanyStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  SubscriptionStatus,
  UserStatus,
} from '#gr8neo/prisma/core';
import { PartyType, TransactionNumberInputMode } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { CreateWorkspaceUserDto } from './dto/create-workspace-user.dto';
import { WorkspaceUsersService } from './workspace-users.service';
import { BooksCompanyProvisioningService } from '../../../books/company-provisioning/books-company-provisioning.service';

describe('WorkspaceUsersService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    {
      company: buildCompany({ isActive: false }),
      expectedMessage: 'Cannot assign users to company Acme because it is inactive.',
    },
    {
      company: buildCompany({ status: CompanyStatus.SUSPENDED }),
      expectedMessage: 'Cannot assign users to company Acme because it is inactive.',
    },
  ])('rejects assignments to an inactive company', async ({ company, expectedMessage }) => {
    const { prisma, service } = createService();
    prisma.company.findMany.mockResolvedValue([company]);

    await expect(service.create(buildActor(), buildCreateDto())).rejects.toThrow(new BadRequestException(expectedMessage));
    expect(prisma.companyUnit.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects assignments when the latest company subscription is unusable', async () => {
    const { prisma, service } = createService();
    prisma.company.findMany.mockResolvedValue([
      buildCompany({
        subscriptions: [{ status: SubscriptionStatus.PAST_DUE }],
      }),
    ]);

    await expect(service.create(buildActor(), buildCreateDto())).rejects.toThrow(
      new BadRequestException('Cannot assign users to company Acme because its subscription is past due.'),
    );
    expect(prisma.companyUnit.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('persists membership and per-unit roles for a trialing company', async () => {
    const assignmentTimestamp = new Date('2026-01-01T00:00:00.000Z');
    jest.useFakeTimers().setSystemTime(assignmentTimestamp);
    const { prisma, service, tx } = createService();
    prisma.company.findMany
      .mockResolvedValueOnce([
        buildCompany({
          subscriptions: [{ status: SubscriptionStatus.TRIALING }],
        }),
      ])
      .mockResolvedValueOnce([{ id: 20 }]);
    prisma.companyUnit.findMany
      .mockResolvedValueOnce([
        { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE },
        { id: 11, companyId: 20, type: CompanyUnitType.BRANCH },
      ])
      .mockResolvedValueOnce([
        { id: 10, name: 'Head Office' },
        { id: 11, name: 'North Branch' },
      ]);
    prisma.user.findUnique.mockResolvedValueOnce({ email: 'admin@example.com', name: 'Admin User' }).mockResolvedValueOnce(null);
    prisma.membership.findMany.mockResolvedValue([]);
    tx.user.create.mockResolvedValue({
      id: 50,
      email: 'new.user@example.com',
      name: 'New User',
      status: UserStatus.ACTIVE,
    });

    await service.create(buildActor(), buildCreateDto());

    expect(tx.membership.upsert).toHaveBeenCalledWith({
      where: {
        userId_companyId: {
          userId: 50,
          companyId: 20,
        },
      },
      update: {
        role: MembershipRole.ADMIN,
        companyRoleId: 100,
        status: MembershipStatus.ACTIVE,
        accessScope: AccessScopeLevel.BRANCH,
        invitedByUserId: 7,
        invitedAt: assignmentTimestamp,
      },
      create: {
        userId: 50,
        companyId: 20,
        role: MembershipRole.ADMIN,
        companyRoleId: 100,
        status: MembershipStatus.ACTIVE,
        accessScope: AccessScopeLevel.BRANCH,
        invitedByUserId: 7,
        invitedAt: assignmentTimestamp,
      },
    });
    expect(tx.membershipUnitAccess.createMany).toHaveBeenCalledWith({
      data: [
        { userId: 50, companyId: 20, unitId: 10, companyRoleId: 100 },
        { userId: 50, companyId: 20, unitId: 11, companyRoleId: 200 },
      ],
      skipDuplicates: true,
    });
    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 20,
        userId: 50,
        partyCodeNo: 'PM-00051',
      }),
    });
  });

  describe('prorated add-on payment', () => {
    function arrangeCreate(ctx: ReturnType<typeof createService>) {
      ctx.prisma.company.findMany
        .mockResolvedValueOnce([buildCompany({ subscriptions: [{ status: SubscriptionStatus.ACTIVE }] })])
        .mockResolvedValueOnce([{ id: 20 }]);
      ctx.prisma.companyUnit.findMany
        .mockResolvedValueOnce([
          { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE },
          { id: 11, companyId: 20, type: CompanyUnitType.BRANCH },
        ])
        .mockResolvedValueOnce([
          { id: 10, name: 'Head Office' },
          { id: 11, name: 'North Branch' },
        ]);
      ctx.prisma.user.findUnique.mockResolvedValueOnce({ email: 'admin@example.com', name: 'Admin User' }).mockResolvedValueOnce(null);
      ctx.prisma.membership.findMany.mockResolvedValue([]);
      ctx.tx.user.create.mockResolvedValue({ id: 50, email: 'new.user@example.com', name: 'New User', status: UserStatus.ACTIVE });
    }

    it('consumes the paid attempt in the same transaction that creates the user', async () => {
      const ctx = createService();
      arrangeCreate(ctx);
      ctx.billingService.requireAddOnPayment.mockResolvedValue(77);

      await ctx.service.create(buildActor(), { ...buildCreateDto(), addOnPayments: [{ companyId: 20, paymentAttemptId: 77 }] });

      expect(ctx.billingService.requireAddOnPayment).toHaveBeenCalledWith(expect.anything(), {
        companyId: 20,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        paymentAttemptId: 77,
      });
      expect(ctx.billingService.claimAddOnPaymentAttempt).toHaveBeenCalledWith(ctx.tx, 77);
    });

    it('does not create the user when payment is required but missing', async () => {
      const ctx = createService();
      arrangeCreate(ctx);
      ctx.billingService.requireAddOnPayment.mockRejectedValue(new HttpException('Payment required', HttpStatus.PAYMENT_REQUIRED));

      await expect(ctx.service.create(buildActor(), buildCreateDto())).rejects.toThrow('Payment required');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('does not add an existing user to another company while the User add-on is inactive', async () => {
      const ctx = createService();
      arrangeCreate(ctx);
      ctx.prisma.user.findUnique.mockReset().mockResolvedValue({ id: 50, email: 'new.user@example.com', status: UserStatus.ACTIVE });
      ctx.billingService.getUsageAddOnAvailability.mockResolvedValue({ branch: true, user: false });

      await expect(ctx.service.update(buildActor(), 50, buildCreateDto())).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('links a selected unlinked party and adds the Employee type', async () => {
    const { service, tx } = createService();
    tx.party.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 99n,
      companyId: 20,
      userId: null,
      partyTypes: [PartyType.CUSTOMER],
    });
    const dto = { ...buildCreateDto(), partyAssignments: [{ companyId: 20, partyId: '99' }] };

    await syncEmployeeParties(service, tx, dto);

    expect(tx.party.updateMany).toHaveBeenCalledWith({
      where: { id: 99n, companyId: 20, deletedAt: null, OR: [{ userId: null }, { userId: 50 }] },
      data: {
        userId: 50,
        partyTypes: [PartyType.CUSTOMER, PartyType.EMPLOYEE],
        employeePayableDisbursementTypeId: null,
      },
    });
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('rejects a party already linked to another user', async () => {
    const { service, tx } = createService();
    const dto = { ...buildCreateDto(), partyAssignments: [{ companyId: 20, partyId: '99' }] };

    await expect(syncEmployeeParties(service, tx, dto)).rejects.toThrow('Selected party is unavailable or already linked to another user.');
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('applies the Parties employee defaults to a new user party', async () => {
    const { service, tx } = createService();
    tx.chartAccount.findMany.mockResolvedValue([
      { id: 81n, accountCode: '1010103004', accountGroup: null },
      { id: 82n, accountCode: '2010004005', accountGroup: null },
    ]);
    tx.disbursementType.findMany.mockResolvedValue([
      { id: 901n, name: 'Advances To Employees', description: null, expenseCoa: { id: 81n, accountType: 'ASSET', isPostingAccount: true } },
      { id: 903n, name: 'Employee Reimbursement Payable', description: null, expenseCoa: { id: 82n, accountType: 'LIABILITY', isPostingAccount: true } },
    ]);

    await syncEmployeeParties(service, tx, buildCreateDto());

    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        employeePayableDisbursementTypeId: 903n,
      }),
    });
  });

  it('keeps a newly invited user party pending until verification', async () => {
    const { tx } = createService();
    const result = await new BooksCompanyProvisioningService().syncWorkspaceUserParties(tx, {
      userId: 50,
      name: 'New User',
      email: 'new.user@example.com',
      assignments: [{ companyId: 20, unitIds: [10, 11] }],
      pendingVerification: true,
    });

    expect(result).toEqual({ success: true });
    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'INACTIVE', pendingUserVerification: true }),
    });
  });

  it('fills missing employee defaults when linking an existing party without replacing its account', async () => {
    const { service, tx } = createService();
    tx.chartAccount.findMany.mockResolvedValue([{ id: 82n, accountCode: '2010004005', accountGroup: null }]);
    tx.disbursementType.findMany.mockResolvedValue([
      { id: 901n, name: 'Advances To Employees', description: null, expenseCoa: { id: 81n, accountType: 'ASSET', isPostingAccount: true } },
      { id: 903n, name: 'Employee Reimbursement Payable', description: null, expenseCoa: { id: 82n, accountType: 'LIABILITY', isPostingAccount: true } },
    ]);
    tx.party.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 99n,
      companyId: 20,
      userId: null,
      partyTypes: [PartyType.CUSTOMER],
      employeePayableDisbursementTypeId: null,
    });

    await syncEmployeeParties(service, tx, { ...buildCreateDto(), partyAssignments: [{ companyId: 20, partyId: '99' }] });

    expect(tx.party.updateMany).toHaveBeenCalledWith({
      where: expect.anything(),
      data: expect.objectContaining({ employeePayableDisbursementTypeId: 903n }),
    });
  });

  it('uses the default PM numbering fallback when no setup exists', async () => {
    const { service, tx } = createService();
    const fallback = { ...buildNumberSetup(), currentNumber: 1, padding: 6, prefix: 'PM' };
    let activeSetup: typeof fallback | null = null;
    tx.transactionNumberSequence.findFirst.mockImplementation(async () => activeSetup);
    tx.transactionNumberSequence.findUnique.mockResolvedValue(fallback);
    tx.transactionNumberSequence.findMany.mockResolvedValue([fallback]);
    tx.transactionNumberSequence.createMany.mockImplementation(async () => {
      activeSetup = fallback;
      return { count: 1 };
    });

    await syncEmployeeParties(service, tx, buildCreateDto());

    expect(tx.transactionNumberSequence.createMany).toHaveBeenCalled();
    expect(tx.transactionNumberSequence.createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([expect.objectContaining({ prefix: 'PM' })]),
      skipDuplicates: true,
    });
    expect(tx.party.create).toHaveBeenCalledWith({ data: expect.objectContaining({ partyCodeNo: 'PM000001' }) });
  });

  it('uses a manually configured party code when setup is manual', async () => {
    const { service, tx } = createService();
    tx.transactionNumberSequence.findFirst.mockResolvedValue({ ...buildNumberSetup(), inputMode: TransactionNumberInputMode.MANUAL });

    await syncEmployeeParties(service, tx, {
      ...buildCreateDto(),
      partyAssignments: [{ companyId: 20, partyCodeNo: 'STAFF-42' }],
    });

    expect(tx.party.create).toHaveBeenCalledWith({ data: expect.objectContaining({ partyCodeNo: 'STAFF-42' }) });
    expect(tx.transactionNumberSequence.updateMany).not.toHaveBeenCalled();
  });

  it('requires a party code when the PM setup is manual', async () => {
    const { service, tx } = createService();
    tx.transactionNumberSequence.findFirst.mockResolvedValue({ ...buildNumberSetup(), inputMode: TransactionNumberInputMode.MANUAL });

    await expect(syncEmployeeParties(service, tx, buildCreateDto())).rejects.toThrow('Transaction number is required for manual PM numbering.');
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('uses an existing company PM setup when the selected branch has none', async () => {
    const { service, tx } = createService();
    const otherBranchSetup = { ...buildNumberSetup(), branchUnitId: 11, prefix: 'STAFF-' };
    tx.transactionNumberSequence.findFirst.mockResolvedValueOnce(null).mockResolvedValue(otherBranchSetup);
    tx.transactionNumberSequence.findMany.mockResolvedValue([otherBranchSetup]);

    await syncEmployeeParties(service, tx, buildCreateDto());

    expect(tx.party.create).toHaveBeenCalledWith({ data: expect.objectContaining({ partyCodeNo: 'STAFF-00051' }) });
    expect(tx.transactionNumberSequence.createMany).not.toHaveBeenCalled();
  });
});

function syncEmployeeParties(service: WorkspaceUsersService, tx: unknown, dto: CreateWorkspaceUserDto) {
  void service;
  return new BooksCompanyProvisioningService()
    .syncWorkspaceUserParties(tx as never, {
      userId: 50,
      name: dto.name,
      email: dto.email,
      contactNumber: dto.contactNumber,
      assignments: [{ companyId: 20, unitIds: [10, 11] }],
      partySelections: dto.partyAssignments,
    })
    .then((result) => {
      if (!result.success) throw result.error;
    });
}

function buildNumberSetup() {
  return {
    id: 1,
    branchUnitId: 10,
    currentNumber: 51,
    inputMode: TransactionNumberInputMode.AUTO,
    module: { code: 'PM' },
    padding: 5,
    prefix: 'PM-',
    suffix: '',
    temporaryCurrentNumber: 1,
  };
}

function createService() {
  const tx = {
    companyUnit: {
      findFirst: jest.fn().mockResolvedValue({ id: 10 }),
      findMany: jest.fn().mockResolvedValue([{ id: 10 }]),
    },
    module: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    transactionNumberSequence: {
      findFirst: jest.fn().mockResolvedValue(buildNumberSetup()),
      findMany: jest.fn().mockResolvedValue([buildNumberSetup()]),
      findUnique: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      createMany: jest.fn(),
      updateMany: jest.fn(),
    },
    party: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    chartAccount: { findMany: jest.fn().mockResolvedValue([]) },
    companyAccountMapping: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementType: { findMany: jest.fn().mockResolvedValue([]) },
    user: {
      create: jest.fn(),
    },
    membership: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      upsert: jest.fn(),
    },
    membershipUnitAccess: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    company: {
      findMany: jest.fn(),
    },
    companyUnit: {
      findMany: jest.fn(),
    },
    membership: {
      findMany: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const auditLogsService = {
    record: jest.fn().mockResolvedValue(undefined),
  };
  const billingService = {
    requireAddOnPayment: jest.fn().mockResolvedValue(null),
    claimAddOnPaymentAttempt: jest.fn().mockResolvedValue(undefined),
    getUsageAddOnAvailability: jest.fn().mockResolvedValue({ branch: true, user: true }),
  };
  const service = new WorkspaceUsersService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    auditLogsService as never,
    new BooksCompanyProvisioningService(),
    billingService as never,
  );

  return { billingService, prisma, service, tx };
}

function buildActor() {
  return {
    id: 7,
    role: AppRole.SUPER_ADMIN,
  } as AuthUser;
}

function buildCreateDto(): CreateWorkspaceUserDto {
  return {
    name: ' New User ',
    email: 'NEW.USER@EXAMPLE.COM',
    companyAssignments: [
      {
        companyId: 20,
        unitIds: [10, 11],
        unitAssignments: [
          { unitId: 10, companyRoleId: 100 },
          { unitId: 11, companyRoleId: 200 },
        ],
        role: MembershipRole.ADMIN,
        companyRoleId: 999,
      },
    ],
  };
}

function buildCompany({
  isActive = true,
  status = CompanyStatus.ACTIVE,
  subscriptions = [],
}: {
  isActive?: boolean;
  status?: CompanyStatus;
  subscriptions?: Array<{ status: SubscriptionStatus }>;
} = {}) {
  return {
    id: 20,
    name: 'Acme',
    isActive,
    status,
    subscriptions,
  };
}
