import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import {
  AccessScopeLevel,
  BillingPaymentPurpose,
  CompanyStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  SubscriptionStatus,
  SystemRole,
  UserStatus,
} from '#gr8neo/prisma/core';
import { PartyType, TransactionNumberInputMode } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { AddExistingWorkspaceUserDto } from './dto/add-existing-workspace-user.dto';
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

  describe('company role assignment', () => {
    const assignments = [{ companyId: 20, companyRoleId: null, unitAssignments: [{ companyRoleId: 300 }] }];
    const check = (service: WorkspaceUsersService, userId?: number) =>
      (service as unknown as { ensureAssignableCompanyRoles: (a: unknown, u?: number) => Promise<void> }).ensureAssignableCompanyRoles(assignments, userId);

    it('rejects an inactive role the user does not already hold', async () => {
      const { prisma, service } = createService();
      prisma.companyRole.findMany.mockResolvedValueOnce([{ id: 300, companyId: 20, name: 'Clerk', isActive: false, memberships: [], unitAccess: [] }]);

      await expect(check(service, 50)).rejects.toThrow('Role "Clerk" is inactive and can no longer be assigned.');
    });

    it('keeps an inactive role for a user who already holds it', async () => {
      const { prisma, service } = createService();
      prisma.companyRole.findMany.mockResolvedValueOnce([
        { id: 300, companyId: 20, name: 'Clerk', isActive: false, memberships: [], unitAccess: [{ userId: 50 }] },
      ] as never);

      await expect(check(service, 50)).resolves.toBeUndefined();
    });

    it("rejects another company's role", async () => {
      const { prisma, service } = createService();
      prisma.companyRole.findMany.mockResolvedValueOnce([{ id: 300, companyId: 99, name: 'Clerk', isActive: true, memberships: [], unitAccess: [] }]);

      await expect(check(service)).rejects.toThrow('Selected role is not available for this company.');
    });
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
      expect(ctx.billingService.notifyAddOnPurchased).toHaveBeenCalledWith(7, [77]);
    });

    it('records a free add-on in the create transaction when no payment is due', async () => {
      const ctx = createService();
      arrangeCreate(ctx);

      await ctx.service.create(buildActor(), buildCreateDto());

      expect(ctx.billingService.recordFreeAddOn).toHaveBeenCalledWith(ctx.tx, {
        companyId: 20,
        ownerUserId: 7,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        itemName: 'New User',
      });
      expect(ctx.billingService.claimAddOnPaymentAttempt).not.toHaveBeenCalled();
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
      ctx.prisma.membership.findFirst.mockResolvedValue({ companyId: 20 });
      ctx.billingService.getUsageAddOnAvailability.mockResolvedValue({ branch: true, user: false });

      await expect(ctx.service.update(buildActor(), 50, buildCreateDto())).rejects.toBeInstanceOf(ForbiddenException);
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('tells the admin to use Add existing account when the email already has an account', async () => {
    const ctx = createService();
    ctx.prisma.company.findMany.mockResolvedValueOnce([buildCompany()]).mockResolvedValueOnce([{ id: 20 }]);
    ctx.prisma.companyUnit.findMany.mockResolvedValueOnce([
      { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE },
      { id: 11, companyId: 20, type: CompanyUnitType.BRANCH },
    ]);
    ctx.prisma.user.findUnique.mockResolvedValueOnce({ email: 'admin@example.com', name: 'Admin User' }).mockResolvedValueOnce({ id: 60 });

    await expect(ctx.service.create(buildActor(), buildCreateDto())).rejects.toThrow(
      new ConflictException('This email already has a Gr8Books account. Choose Add existing account instead.'),
    );
  });

  describe('shared accounts', () => {
    const adminActor = { id: 7, role: AppRole.ADMIN } as AuthUser;

    function buildMembershipRecord(userId: number) {
      return {
        userId,
        companyId: 20,
        role: MembershipRole.USER,
        companyRoleId: null,
        lastAccessedAt: null,
        unitAccess: [],
        user: {
          id: userId,
          name: 'Shared Person',
          email: 'shared@example.com',
          contactNumber: '+63 912 345 6789',
          status: UserStatus.ACTIVE,
          avatarPublicUrl: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: null,
        },
      };
    }

    // Answers each membership query by its shape: the admin's own companies, other workspaces, or the scoped list.
    function arrangeMemberships(ctx: ReturnType<typeof createService>, sharedUserIds: number[]) {
      ctx.prisma.membership.findMany.mockImplementation(async (args: { where: Record<string, any>; include?: unknown }) => {
        if (args.where.userId === 7) return [{ companyId: 20 }];
        if (args.where.companyId?.notIn) return sharedUserIds.map((userId) => ({ userId }));
        if (!args.include) return [{ companyId: 20 }];
        return [buildMembershipRecord(50)];
      });
    }

    function arrangeUpdate(ctx: ReturnType<typeof createService>, sharedUserIds: number[]) {
      ctx.prisma.company.findMany.mockResolvedValueOnce([buildCompany({ subscriptions: [{ status: SubscriptionStatus.ACTIVE }] })]);
      ctx.prisma.companyUnit.findMany
        .mockResolvedValueOnce([
          { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE },
          { id: 11, companyId: 20, type: CompanyUnitType.BRANCH },
        ])
        .mockResolvedValueOnce([{ id: 10, name: 'Head Office' }]);
      ctx.prisma.user.findUnique.mockResolvedValue({
        id: 50,
        email: 'shared@example.com',
        name: 'Shared Person',
        contactNumber: '+63 912 345 6789',
        status: UserStatus.ACTIVE,
      });
      ctx.tx.user.update.mockResolvedValue({ id: 50, email: 'shared@example.com', name: 'Shared Person', status: UserStatus.ACTIVE });
      arrangeMemberships(ctx, sharedUserIds);
      ctx.prisma.membership.findFirst.mockResolvedValue({ companyId: 20 });
    }

    function buildUpdateDto() {
      return { ...buildCreateDto(), name: 'Renamed', email: 'shared@example.com', contactNumber: '+63 900 000 0000' };
    }

    it('returns only memberships in the actor workspace after update', async () => {
      const ctx = createService();
      arrangeUpdate(ctx, []);

      await ctx.service.update(adminActor, 50, buildUpdateDto());

      expect(ctx.prisma.membership.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: 50, companyId: { in: [20] } }) }),
      );
    });

    it('does not change name or contact for a shared account', async () => {
      const ctx = createService();
      arrangeUpdate(ctx, [50]);

      const result = await ctx.service.update(adminActor, 50, buildUpdateDto());

      const data = ctx.tx.user.update.mock.calls[0][0].data;
      expect(data.name).toBeUndefined();
      expect(data.contactNumber).toBeUndefined();
      expect(ctx.tx.membership.upsert).toHaveBeenCalled();
      expect(result.isSharedAccount).toBe(true);
    });

    it('still lets the admin rename an account that only belongs to this workspace', async () => {
      const ctx = createService();
      arrangeUpdate(ctx, []);

      await ctx.service.update(adminActor, 50, buildUpdateDto());

      expect(ctx.tx.user.update.mock.calls[0][0].data.name).toBe('Renamed');
    });

    it('rejects an email change on a shared pending account', async () => {
      const ctx = createService();
      arrangeUpdate(ctx, [50]);
      ctx.prisma.user.findUnique
        .mockReset()
        .mockResolvedValue({ id: 50, email: 'shared@example.com', name: 'Shared Person', contactNumber: null, status: UserStatus.PENDING_VERIFICATION });

      await expect(ctx.service.update(adminActor, 50, { ...buildUpdateDto(), email: 'attacker@example.com' })).rejects.toThrow(
        new BadRequestException("This account also belongs to another workspace, so its email can't be changed here."),
      );
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects updating a user with no access in the admin workspace', async () => {
      const ctx = createService();
      arrangeUpdate(ctx, [50]);
      ctx.prisma.membership.findFirst.mockResolvedValue(null);

      await expect(ctx.service.update(adminActor, 50, buildUpdateDto())).rejects.toThrow(new NotFoundException('Workspace user not found.'));
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('marks shared accounts in findAll', async () => {
      const ctx = createService();
      arrangeMemberships(ctx, [50]);

      const [listed] = await ctx.service.findAll(adminActor);

      expect(listed.isSharedAccount).toBe(true);
    });
  });

  describe('addExisting', () => {
    function arrangeAddExisting(ctx: ReturnType<typeof createService>, target: Record<string, unknown> | null) {
      ctx.prisma.company.findMany
        .mockResolvedValueOnce([buildCompany({ subscriptions: [{ status: SubscriptionStatus.ACTIVE }] })])
        .mockResolvedValueOnce([{ id: 20 }])
        .mockResolvedValueOnce([{ name: 'Acme' }]);
      ctx.prisma.companyUnit.findMany
        .mockResolvedValueOnce([
          { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE },
          { id: 11, companyId: 20, type: CompanyUnitType.BRANCH },
        ])
        .mockResolvedValueOnce([
          { id: 10, name: 'Head Office' },
          { id: 11, name: 'North Branch' },
        ]);
      ctx.prisma.user.findUnique.mockResolvedValueOnce({ email: 'admin@example.com', name: 'Admin User' }).mockResolvedValueOnce(target);
      ctx.prisma.membership.findMany.mockResolvedValue([]);
    }

    function buildTarget(overrides: Record<string, unknown> = {}) {
      return {
        id: 60,
        email: 'shared@example.com',
        name: 'Shared Person',
        contactNumber: null,
        status: UserStatus.ACTIVE,
        systemRole: SystemRole.STANDARD,
        ...overrides,
      };
    }

    function buildAddExistingDto(): AddExistingWorkspaceUserDto {
      const { companyAssignments } = buildCreateDto();
      return { email: '  Shared@Example.com ', companyAssignments };
    }

    it('adds an active existing account without touching the user row and sends the added email', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());

      await ctx.service.addExisting(buildActor(), buildAddExistingDto());

      expect(ctx.prisma.user.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { email: 'shared@example.com' } }));
      expect(ctx.tx.user.create).not.toHaveBeenCalled();
      expect(ctx.tx.membership.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ userId: 60, companyId: 20 }) }));
      expect(ctx.authMailService.sendWorkspaceUserAddedToCompany).toHaveBeenCalledWith(
        'shared@example.com',
        'Shared Person',
        'Admin User',
        ['Acme'],
        expect.stringContaining('/login'),
      );
      expect(ctx.authMailService.sendWorkspaceUserInvitation).not.toHaveBeenCalled();
    });

    it('sends the activation invite when the existing account is still pending', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget({ status: UserStatus.PENDING_VERIFICATION }));

      await ctx.service.addExisting(buildActor(), buildAddExistingDto());

      expect(ctx.authMailService.sendWorkspaceUserInvitation).toHaveBeenCalled();
      expect(ctx.authMailService.sendWorkspaceUserAddedToCompany).not.toHaveBeenCalled();
    });

    it.each([
      { name: 'an unknown email', target: null, error: new NotFoundException('No Gr8Books account uses this email. Choose New user account instead.') },
      { name: 'the acting admin', target: buildTarget({ id: 7 }), error: new BadRequestException('You already have access to this workspace.') },
      {
        name: 'a super admin account',
        target: buildTarget({ systemRole: SystemRole.SUPER_ADMIN }),
        error: new BadRequestException("This account can't be added to a workspace."),
      },
      {
        name: 'a suspended account',
        target: buildTarget({ status: UserStatus.SUSPENDED }),
        error: new BadRequestException("This account is suspended and can't be added."),
      },
    ])('rejects $name before charging', async ({ target, error }) => {
      const ctx = createService();
      arrangeAddExisting(ctx, target);

      await expect(ctx.service.addExisting(buildActor(), buildAddExistingDto())).rejects.toThrow(error);
      expect(ctx.billingService.requireAddOnPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects an account that has not finished setting up before charging', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());
      ctx.prisma.membership.count.mockResolvedValue(0);

      await expect(ctx.service.addExisting(buildActor(), buildAddExistingDto())).rejects.toThrow(
        new BadRequestException("This person hasn't finished setting up their Gr8Books account yet. Ask them to finish, or add them after."),
      );
      expect(ctx.prisma.membership.count).toHaveBeenCalledWith({ where: { userId: 60 } });
      expect(ctx.billingService.requireAddOnPayment).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects an account that already has access in this workspace', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());
      ctx.prisma.membership.findFirst.mockResolvedValue({ companyId: 20 });

      await expect(ctx.service.addExisting(buildActor(), buildAddExistingDto())).rejects.toThrow(
        new ConflictException('This person already has access in this workspace. Edit them instead.'),
      );
      expect(ctx.prisma.membership.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 60, companyId: { in: [20] }, status: { not: MembershipStatus.REMOVED } },
        }),
      );
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('claims add-on payments in the same transaction', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());
      ctx.billingService.requireAddOnPayment.mockResolvedValue(77);

      await ctx.service.addExisting(buildActor(), { ...buildAddExistingDto(), addOnPayments: [{ companyId: 20, paymentAttemptId: 77 }] });

      expect(ctx.billingService.claimAddOnPaymentAttempt).toHaveBeenCalledWith(ctx.tx, 77);
      expect(ctx.billingService.notifyAddOnPurchased).toHaveBeenCalledWith(7, [77]);
      expect(ctx.billingService.recordFreeAddOn).not.toHaveBeenCalled();
    });

    it('records a free add-on when adding an existing account costs nothing', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());

      await ctx.service.addExisting(buildActor(), buildAddExistingDto());

      expect(ctx.billingService.recordFreeAddOn).toHaveBeenCalledWith(
        ctx.tx,
        expect.objectContaining({ companyId: 20, ownerUserId: 7, purpose: BillingPaymentPurpose.ADDITIONAL_USER }),
      );
    });

    it('records the audit description for the existing account', async () => {
      const ctx = createService();
      arrangeAddExisting(ctx, buildTarget());

      await ctx.service.addExisting(buildActor(), buildAddExistingDto());

      expect(ctx.auditLogsService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREATE', metadata: expect.objectContaining({ description: 'Existing account shared@example.com was added.' }) }),
      );
    });
  });

  describe('invitations that must be accepted', () => {
    const invitedTarget = {
      id: 60,
      email: 'shared@example.com',
      name: 'Shared Person',
      contactNumber: null,
      status: UserStatus.ACTIVE,
      systemRole: SystemRole.STANDARD,
    };

    function arrange(target: Record<string, unknown> = invitedTarget) {
      const ctx = createService();
      ctx.prisma.company.findMany.mockResolvedValue([buildCompany({ subscriptions: [{ status: SubscriptionStatus.ACTIVE }] })]);
      ctx.prisma.companyUnit.findMany.mockResolvedValue([
        { id: 10, companyId: 20, type: CompanyUnitType.HEAD_OFFICE, name: 'Head Office' },
        { id: 11, companyId: 20, type: CompanyUnitType.BRANCH, name: 'North Branch' },
      ]);
      ctx.prisma.user.findUnique.mockImplementation(async ({ where }: { where: { id?: number } }) =>
        where.id === 7 ? { email: 'admin@example.com', name: 'Admin User' } : target,
      );
      ctx.prisma.membership.findMany.mockResolvedValue([]);
      return ctx;
    }

    const inviteDto = (): AddExistingWorkspaceUserDto => ({
      email: 'shared@example.com',
      companyAssignments: buildCreateDto().companyAssignments,
      requireAcceptance: true,
    });

    it('creates an invited membership, keeps the party pending, and notifies the person', async () => {
      const ctx = arrange();

      await ctx.service.addExisting(buildActor(), inviteDto());

      expect(ctx.tx.membership.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ status: MembershipStatus.INVITED }),
          update: expect.objectContaining({ status: MembershipStatus.INVITED }),
        }),
      );
      expect(ctx.tx.party.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: 'INACTIVE', pendingUserVerification: true }) });
      expect(ctx.authMailService.sendWorkspaceCompanyInvitation).toHaveBeenCalledWith(
        'shared@example.com',
        'Shared Person',
        'Admin User',
        ['Acme'],
        expect.stringContaining('/account/profile'),
      );
      expect(ctx.authMailService.sendWorkspaceUserAddedToCompany).not.toHaveBeenCalled();
      expect(ctx.realtime.emit).toHaveBeenCalledWith('user:60', 'notifications.changed', { source: 'invitation' });
    });

    it('uses account activation as the acceptance for a never-activated account', async () => {
      const ctx = arrange({ ...invitedTarget, status: UserStatus.PENDING_VERIFICATION });

      await ctx.service.addExisting(buildActor(), inviteDto());

      expect(ctx.tx.membership.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ status: MembershipStatus.ACTIVE }) }));
      expect(ctx.authMailService.sendWorkspaceUserInvitation).toHaveBeenCalled();
      expect(ctx.authMailService.sendWorkspaceCompanyInvitation).not.toHaveBeenCalled();
    });

    it.each([
      ['keeps an unanswered invitation', [{ companyId: 20, status: MembershipStatus.INVITED }], MembershipStatus.INVITED],
      ['invites to a company added before the person has joined any', [{ companyId: 21, status: MembershipStatus.INVITED }], MembershipStatus.INVITED],
      ['adds directly once the person has joined', [{ companyId: 21, status: MembershipStatus.ACTIVE }], MembershipStatus.ACTIVE],
      [
        'ignores memberships of another workspace',
        [
          { companyId: 21, status: MembershipStatus.INVITED },
          { companyId: 99, status: MembershipStatus.ACTIVE },
        ],
        MembershipStatus.INVITED,
      ],
    ])('on edit, %s', async (_name, current, expected) => {
      const ctx = arrange();
      ctx.prisma.company.findMany.mockResolvedValue([buildCompany(), { ...buildCompany(), id: 21 }]);
      ctx.prisma.membership.findFirst.mockResolvedValue({ companyId: 20 });
      ctx.prisma.membership.findMany.mockImplementation(async ({ select }: { select?: { status?: boolean } }) => (select?.status ? current : []));
      ctx.tx.user.update.mockResolvedValue(invitedTarget);

      await ctx.service.update(buildActor(), 60, { ...buildCreateDto(), email: invitedTarget.email });

      expect(ctx.tx.membership.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ status: expected }) }));
    });

    it('lists only the invitations of the signed-in user', async () => {
      const ctx = createService();
      const invitedAt = new Date('2026-12-21T00:00:00.000Z');
      ctx.prisma.membership.findMany.mockResolvedValue([
        { companyId: 20, invitedAt, createdAt: invitedAt, company: { name: 'Acme' }, invitedBy: { name: 'Ana' } },
      ]);

      await expect(ctx.service.findMyInvitations(buildInvitee())).resolves.toEqual([{ companyId: 20, companyName: 'Acme', invitedByName: 'Ana', invitedAt }]);
      expect(ctx.prisma.membership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 60, status: MembershipStatus.INVITED } }));
    });

    it('accepts: activates the membership and its party', async () => {
      const ctx = createService();
      ctx.prisma.membership.findFirst.mockResolvedValue({ company: { name: 'Acme' } });

      await ctx.service.acceptInvitation(buildInvitee(), 20);

      expect(ctx.tx.membership.updateMany).toHaveBeenCalledWith({
        where: { userId: 60, companyId: 20, status: MembershipStatus.INVITED },
        data: { status: MembershipStatus.ACTIVE, joinedAt: expect.any(Date) },
      });
      expect(ctx.provisioning.activateWorkspaceUserParties).toHaveBeenCalledWith(60, [20]);
      expect(ctx.auditLogsService.record).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 60, companyId: 20 }));
    });

    it('declines: removes the membership and its pending party', async () => {
      const ctx = createService();
      ctx.prisma.membership.findFirst.mockResolvedValue({ company: { name: 'Acme' }, user: { name: 'Shared Person', email: 'shared@example.com' } });
      ctx.prisma.membership.findMany.mockResolvedValue([]);

      await ctx.service.declineInvitation(buildInvitee(), 20);

      expect(ctx.tx.membership.deleteMany).toHaveBeenCalledWith({ where: { userId: 60, companyId: { in: [20] }, status: MembershipStatus.INVITED } });
      expect(ctx.provisioning.deletePendingWorkspaceUserParties).toHaveBeenCalledWith(60, [20]);
    });

    describe('telling the owner and the inviter about an answer', () => {
      const inviter = { id: 7, name: 'Ana', email: 'ana@example.com' };
      const otherAdmin = { id: 8, name: 'Ben', email: 'ben@example.com' };
      const owner = { id: 9, name: 'Olive', email: 'olive@example.com' };

      function arrangeDecline(admins: (typeof inviter)[], companyOwner: typeof owner | null = null) {
        const ctx = createService();
        ctx.prisma.membership.findFirst.mockResolvedValue({
          invitedByUserId: 7,
          company: { name: 'Acme', createdByUser: companyOwner },
          user: { name: 'Shared Person', email: 'shared@example.com' },
        });
        ctx.prisma.membership.findMany.mockResolvedValue(admins.map((user) => ({ user })));
        return ctx;
      }

      it('emails the company owner and the inviter when an invitation is declined', async () => {
        const ctx = arrangeDecline([owner, inviter, otherAdmin], owner);

        await ctx.service.declineInvitation(buildInvitee(), 20);

        expect(ctx.authMailService.sendWorkspaceInvitationDeclined.mock.calls.map(([email]) => email)).toEqual(['olive@example.com', 'ana@example.com']);
        expect(ctx.booksPrisma.userNotification.createMany).toHaveBeenCalledWith({
          data: [expect.objectContaining({ userId: 9 }), expect.objectContaining({ userId: 7 })],
        });
      });

      it('skips an owner who is no longer an active admin of the company', async () => {
        const ctx = arrangeDecline([inviter], owner);

        await ctx.service.declineInvitation(buildInvitee(), 20);

        expect(ctx.authMailService.sendWorkspaceInvitationDeclined.mock.calls.map(([email]) => email)).toEqual(['ana@example.com']);
        expect(ctx.booksPrisma.userNotification.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ userId: 7 })] });
      });

      it('emails the company owner and the inviter when an existing account accepts', async () => {
        const ctx = arrangeDecline([owner, inviter], owner);

        await ctx.service.acceptInvitation(buildInvitee(), 20);

        expect(ctx.authMailService.sendWorkspaceUserActivated).toHaveBeenCalledTimes(2);
        expect(ctx.authMailService.sendWorkspaceUserActivated).toHaveBeenCalledWith('olive@example.com', 'Olive', 'Shared Person', 'shared@example.com', [
          'Acme',
        ]);
        expect(ctx.authMailService.sendWorkspaceUserActivated).toHaveBeenCalledWith('ana@example.com', 'Ana', 'Shared Person', 'shared@example.com', ['Acme']);
      });

      it('still accepts when the email cannot be queued', async () => {
        const ctx = arrangeDecline([inviter], owner);
        ctx.authMailService.sendWorkspaceUserActivated.mockRejectedValue(new Error('queue down'));

        await expect(ctx.service.acceptInvitation(buildInvitee(), 20)).resolves.toEqual({ message: 'You joined Acme.' });
      });

      it('notifies and emails only the admin who sent the invitation when the company has no owner', async () => {
        const ctx = arrangeDecline([inviter, otherAdmin]);

        await ctx.service.declineInvitation(buildInvitee(), 20);

        expect(ctx.prisma.membership.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ where: { companyId: 20, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE } }),
        );
        expect(ctx.booksPrisma.userNotification.createMany).toHaveBeenCalledWith({
          data: [
            expect.objectContaining({ companyId: 20, userId: 7, moduleScope: 'WORKSPACE_USER', body: 'Shared Person declined the invitation to join Acme.' }),
          ],
        });
        expect(ctx.realtime.emit).toHaveBeenCalledWith('user:7', 'notifications.changed', { source: 'invitation' });
        expect(ctx.authMailService.sendWorkspaceInvitationDeclined).toHaveBeenCalledTimes(1);
        expect(ctx.authMailService.sendWorkspaceInvitationDeclined).toHaveBeenCalledWith(
          'ana@example.com',
          'Ana',
          'Shared Person',
          'shared@example.com',
          'Acme',
          expect.stringContaining('/workspace/users-management'),
        );
      });

      it('tells the current admins when the inviter no longer manages the company', async () => {
        const ctx = arrangeDecline([otherAdmin]);

        await ctx.service.declineInvitation(buildInvitee(), 20);

        expect(ctx.authMailService.sendWorkspaceInvitationDeclined).toHaveBeenCalledWith(
          'ben@example.com',
          'Ben',
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.anything(),
        );
      });

      it('still declines, and still emails, when the notification cannot be saved', async () => {
        const ctx = arrangeDecline([inviter]);
        ctx.booksPrisma.userNotification.createMany.mockRejectedValue(new Error('books down'));

        await expect(ctx.service.declineInvitation(buildInvitee(), 20)).resolves.toEqual({ message: 'You declined the invitation to Acme.' });
        expect(ctx.authMailService.sendWorkspaceInvitationDeclined).toHaveBeenCalled();
      });

      it('sends nothing when an admin cancels the invitation', async () => {
        const ctx = arrange({ ...invitedTarget, memberships: [{ companyId: 20, status: MembershipStatus.INVITED }] });

        await ctx.service.cancelInvitation(buildActor(), 60);

        expect(ctx.booksPrisma.userNotification.createMany).not.toHaveBeenCalled();
        expect(ctx.authMailService.sendWorkspaceInvitationDeclined).not.toHaveBeenCalled();
      });
    });

    it.each(['acceptInvitation', 'declineInvitation'] as const)('%s rejects when there is no open invitation', async (method) => {
      const ctx = createService();

      await expect(ctx.service[method](buildInvitee(), 20)).rejects.toThrow(new NotFoundException('This invitation is no longer available.'));
      expect(ctx.tx.membership.updateMany).not.toHaveBeenCalled();
      expect(ctx.tx.membership.deleteMany).not.toHaveBeenCalled();
      expect(ctx.provisioning.deletePendingWorkspaceUserParties).not.toHaveBeenCalled();
    });

    it('does not activate the party when the invitation was cancelled at the same moment', async () => {
      const ctx = createService();
      ctx.prisma.membership.findFirst.mockResolvedValue({ company: { name: 'Acme' } });
      ctx.tx.membership.updateMany.mockResolvedValue({ count: 0 });

      await expect(ctx.service.acceptInvitation(buildInvitee(), 20)).rejects.toThrow(NotFoundException);
      expect(ctx.provisioning.activateWorkspaceUserParties).not.toHaveBeenCalled();
    });

    it('cancelling withdraws the invitation without deleting the active account', async () => {
      const ctx = arrange({
        ...invitedTarget,
        memberships: [
          { companyId: 20, status: MembershipStatus.INVITED },
          { companyId: 99, status: MembershipStatus.ACTIVE },
        ],
      });

      await ctx.service.cancelInvitation(buildActor(), 60);

      expect(ctx.prisma.user.delete).not.toHaveBeenCalled();
      expect(ctx.tx.membership.deleteMany).toHaveBeenCalledWith({ where: { userId: 60, companyId: { in: [20] }, status: MembershipStatus.INVITED } });
      expect(ctx.provisioning.deletePendingWorkspaceUserParties).toHaveBeenCalledWith(60, [20]);
    });

    it('resends the company invitation to an active account', async () => {
      const ctx = arrange({ ...invitedTarget, memberships: [{ companyId: 20, status: MembershipStatus.INVITED, company: { name: 'Acme' } }] });

      await ctx.service.resendInvitation(buildActor(), 60);

      expect(ctx.authMailService.sendWorkspaceCompanyInvitation).toHaveBeenCalled();
      expect(ctx.authMailService.sendWorkspaceUserInvitation).not.toHaveBeenCalled();
    });

    it('refuses to resend to someone who already joined', async () => {
      const ctx = arrange({ ...invitedTarget, memberships: [{ companyId: 20, status: MembershipStatus.ACTIVE, company: { name: 'Acme' } }] });

      await expect(ctx.service.resendInvitation(buildActor(), 60)).rejects.toThrow('Invitation can only be resent to pending users.');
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
      update: jest.fn(),
    },
    membership: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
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
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(1),
    },
    user: {
      findUnique: jest.fn(),
      delete: jest.fn(),
    },
    companyRole: {
      findMany: jest.fn(async ({ where }: { where: { id: { in: number[] } } }) =>
        where.id.in.map((id) => ({ id, companyId: 20, name: `Role ${id}`, isActive: true, memberships: [], unitAccess: [] })),
      ),
    },
    $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const auditLogsService = {
    record: jest.fn().mockResolvedValue(undefined),
  };
  const billingService = {
    requireAddOnPayment: jest.fn().mockResolvedValue(null),
    claimAddOnPaymentAttempt: jest.fn().mockResolvedValue(undefined),
    recordFreeAddOn: jest.fn().mockResolvedValue(undefined),
    notifyAddOnPurchased: jest.fn().mockResolvedValue(undefined),
    getUsageAddOnAvailability: jest.fn().mockResolvedValue({ branch: true, user: true }),
  };
  const configService = { get: jest.fn((_key: string, fallback?: unknown) => fallback) };
  const authService = { createWorkspaceInviteToken: jest.fn().mockResolvedValue({ rawToken: 'invite-token' }) };
  const authMailService = {
    sendWorkspaceUserInvitation: jest.fn().mockResolvedValue(undefined),
    sendWorkspaceUserAddedToCompany: jest.fn().mockResolvedValue(undefined),
    sendWorkspaceCompanyInvitation: jest.fn().mockResolvedValue(undefined),
    sendWorkspaceInvitationDeclined: jest.fn().mockResolvedValue(undefined),
    sendWorkspaceUserActivated: jest.fn().mockResolvedValue(undefined),
  };
  const realtime = { emit: jest.fn() };
  const booksPrisma = { userNotification: { createMany: jest.fn().mockResolvedValue({ count: 1 }) } };
  const provisioning = new BooksCompanyProvisioningService();
  jest.spyOn(provisioning, 'activateWorkspaceUserParties').mockResolvedValue({ success: true });
  jest.spyOn(provisioning, 'deletePendingWorkspaceUserParties').mockResolvedValue({ success: true });
  const service = new WorkspaceUsersService(
    prisma as never,
    configService as never,
    authService as never,
    authMailService as never,
    auditLogsService as never,
    provisioning,
    billingService as never,
    realtime as never,
    { persistence: booksPrisma } as never,
  );

  return { auditLogsService, authMailService, billingService, booksPrisma, prisma, provisioning, realtime, service, tx };
}

function buildInvitee() {
  return { id: 60, role: AppRole.USER } as AuthUser;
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
