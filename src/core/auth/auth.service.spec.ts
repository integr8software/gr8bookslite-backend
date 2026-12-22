import { EmployeePartyLookupService } from '../../books/parties/lookups/employee-party-lookup.service';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { CompanyStatus, MembershipRole, MembershipStatus, Prisma, SubscriptionStatus, SystemRole, UserStatus } from '#gr8neo/prisma/core';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

describe('AuthService workspace invitation', () => {
  it('makes the invited user party available after invitation verification', async () => {
    const token = 'invitation-token';
    const partyActivation = jest.fn().mockResolvedValue({ success: true });
    const transaction = jest.fn(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        emailVerificationCode: { update: jest.fn().mockResolvedValue({}) },
        user: { update: jest.fn().mockResolvedValue({}) },
      }),
    );
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service, {
      prismaProvider: { persistence: { $transaction: transaction } },
      usersService: {
        findByEmail: jest.fn().mockResolvedValue({ id: 50, status: UserStatus.PENDING_VERIFICATION, emailVerifiedAt: null }),
      },
      booksCompanyProvisioningService: { activateWorkspaceUserParties: partyActivation },
      getLatestActiveVerification: jest.fn().mockResolvedValue({
        id: 1,
        expiresAt: new Date(Date.now() + 60_000),
        codeHash: await bcrypt.hash(token, 4),
      }),
    });

    await expect(
      service.activateWorkspaceUser({ email: 'new.user@example.com', token, newPassword: 'Valid123!', confirmNewPassword: 'Valid123!' }),
    ).resolves.toMatchObject({ message: expect.stringContaining('Password created') });
    expect(partyActivation).toHaveBeenCalledWith(50);
  });
});

describe('AuthService workspace user activated notice', () => {
  const owner = { email: 'olive@example.com', name: 'Olive' };
  const inviter = { email: 'ana@example.com', name: 'Ana' };
  const otherAdmin = { email: 'ben@example.com', name: 'Ben' };

  function arrange(memberships: unknown[]) {
    const sendWorkspaceUserActivated = jest.fn().mockResolvedValue(undefined);
    const warn = jest.fn();
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service, {
      prismaProvider: { persistence: { membership: { findMany: jest.fn().mockResolvedValue(memberships) } } },
      authMailService: { sendWorkspaceUserActivated },
      logger: { warn },
    });
    const notify = (
      service as unknown as { notifyWorkspaceUserActivated: (id: number, name: string, email: string) => Promise<void> }
    ).notifyWorkspaceUserActivated.bind(service);

    return { notify, sendWorkspaceUserActivated, warn };
  }

  it('emails the company owner and the inviter', async () => {
    const ctx = arrange([{ invitedBy: inviter, company: { name: 'Acme', createdByUser: owner, memberships: [{ user: otherAdmin }] } }]);

    await ctx.notify(50, 'New User', 'new.user@example.com');

    expect(ctx.sendWorkspaceUserActivated.mock.calls.map(([email]) => email)).toEqual(['olive@example.com', 'ana@example.com']);
  });

  it('never fails activation when the email cannot be queued', async () => {
    const ctx = arrange([{ invitedBy: inviter, company: { name: 'Acme', createdByUser: owner, memberships: [] } }]);
    ctx.sendWorkspaceUserActivated.mockRejectedValue(new Error('queue down'));

    await expect(ctx.notify(50, 'New User', 'new.user@example.com')).resolves.toBeUndefined();
    await new Promise(setImmediate);
    expect(ctx.warn).toHaveBeenCalledWith(expect.stringContaining('queue down'));
  });

  it('falls back to every admin when there is no owner or inviter', async () => {
    const ctx = arrange([{ invitedBy: null, company: { name: 'Acme', createdByUser: null, memberships: [{ user: inviter }, { user: otherAdmin }] } }]);

    await ctx.notify(50, 'New User', 'new.user@example.com');

    expect(ctx.sendWorkspaceUserActivated.mock.calls.map(([email]) => email)).toEqual(['ana@example.com', 'ben@example.com']);
  });
});

describe('AuthService active party profile', () => {
  it('returns only the logged-in user party for the active company', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      id: 42n,
      partyCodeNo: 'PM-00042',
      partyName: null,
      firstName: 'Ana',
      middleName: null,
      lastName: 'Santos',
      suffixName: null,
    });
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service, {
      prismaProvider: { persistence: { membership: { findMany: jest.fn().mockResolvedValue([]) } } },
      employeeParties: new EmployeePartyLookupService({ persistence: { party: { findFirst } } } as never),
      usersService: { findById: jest.fn().mockResolvedValue({ id: 7, name: 'Ana Santos' }) },
      buildOnboardingStateFromMemberships: jest.fn().mockReturnValue({}),
    });

    const profile = await service.getProfile({ id: 7, companyId: 12, systemRole: SystemRole.STANDARD } as never);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: 12, userId: 7, deletedAt: null }),
      }),
    );
    expect(profile.activeParty).toEqual({ partyId: '42', partyCode: 'PM-00042', partyName: 'Ana Santos' });
  });
});

type RegistrationFailure = 'user' | 'verification' | 'unique';

type FakeTransaction = {
  user: {
    findUnique: jest.Mock;
    create: jest.Mock;
  };
  emailVerificationCode: {
    create: jest.Mock;
  };
};

function createRegistrationHarness(failure?: RegistrationFailure) {
  const users: Array<Record<string, unknown>> = [];
  const verificationCodes: Array<Record<string, unknown>> = [];
  const sendVerificationCode = jest.fn().mockResolvedValue(undefined);

  const transaction = jest.fn(async (callback: (tx: FakeTransaction) => Promise<unknown>) => {
    const stagedUsers = users.map((user) => ({ ...user }));
    const stagedVerificationCodes = verificationCodes.map((code) => ({ ...code }));
    const tx: FakeTransaction = {
      user: {
        findUnique: jest.fn(({ where }: { where: { email: string } }) => stagedUsers.find((user) => user.email === where.email) ?? null),
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          if (failure === 'user') {
            throw new Error('user creation failed');
          }

          if (failure === 'unique') {
            throw new Prisma.PrismaClientKnownRequestError('unique constraint failed', {
              code: 'P2002',
              clientVersion: '6.19.3',
            });
          }

          const createdUser = {
            id: stagedUsers.length + 1,
            ...data,
          };
          stagedUsers.push(createdUser);
          return createdUser;
        }),
      },
      emailVerificationCode: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          if (failure === 'verification') {
            throw new Error('verification code creation failed');
          }

          stagedVerificationCodes.push({ id: stagedVerificationCodes.length + 1, ...data });
          return stagedVerificationCodes.at(-1);
        }),
      },
    };

    const result = await callback(tx);
    users.splice(0, users.length, ...stagedUsers);
    verificationCodes.splice(0, verificationCodes.length, ...stagedVerificationCodes);
    return result;
  });

  const usersService = {
    findForAuthByEmail: jest.fn(),
  };
  const otpService = {
    generateCode: jest.fn().mockReturnValue('1234'),
    hashCode: jest.fn().mockResolvedValue('hashed-code'),
    maskEmail: jest.fn().mockReturnValue('te***st@example.com'),
  };
  const service = Object.create(AuthService.prototype) as AuthService;

  Object.assign(service, {
    prismaProvider: { persistence: { $transaction: transaction } },
    usersService,
    configService: { get: jest.fn().mockReturnValue(300) },
    authMailService: { sendVerificationCode },
    otpService,
    logger: { warn: jest.fn(), error: jest.fn() },
  });

  return { service, users, verificationCodes, sendVerificationCode, usersService };
}

const validRegistration = {
  fullName: 'Test User',
  email: ' Test.User@Example.com ',
  contactNumber: ' +63 900 000 0000 ',
  password: 'StrongPass1!',
  confirmPassword: 'StrongPass1!',
};

describe('AuthService registration atomicity', () => {
  it('commits the user and verification code together', async () => {
    const harness = createRegistrationHarness();

    await expect(harness.service.register(validRegistration)).resolves.toMatchObject({
      verificationRequired: true,
      email: 'test.user@example.com',
    });

    expect(harness.users).toHaveLength(1);
    expect(harness.verificationCodes).toHaveLength(1);
    expect(harness.verificationCodes[0]).toMatchObject({ userId: 1, email: 'test.user@example.com' });
    expect(harness.sendVerificationCode).toHaveBeenCalledWith('test.user@example.com', '1234');
    expect(await bcrypt.compare('StrongPass1!', String(harness.users[0].passwordHash))).toBe(true);
  });

  it.each([
    ['user creation', 'user'],
    ['verification-code creation', 'verification'],
  ] as const)('rolls back all registration records when %s fails', async (_step, failure) => {
    const harness = createRegistrationHarness(failure);

    await expect(harness.service.register(validRegistration)).rejects.toThrow();

    expect(harness.users).toHaveLength(0);
    expect(harness.verificationCodes).toHaveLength(0);
    expect(harness.sendVerificationCode).not.toHaveBeenCalled();
  });

  it('preserves duplicate-email validation inside the transaction', async () => {
    const harness = createRegistrationHarness();

    await harness.service.register(validRegistration);

    await expect(harness.service.register(validRegistration)).rejects.toBeInstanceOf(ConflictException);
    expect(harness.users).toHaveLength(1);
    expect(harness.verificationCodes).toHaveLength(1);
    expect(harness.sendVerificationCode).toHaveBeenCalledTimes(1);
  });

  it('maps a concurrent database unique-email race to the existing conflict response', async () => {
    const harness = createRegistrationHarness('unique');

    await expect(harness.service.register(validRegistration)).rejects.toBeInstanceOf(ConflictException);

    expect(harness.users).toHaveLength(0);
    expect(harness.verificationCodes).toHaveLength(0);
    expect(harness.sendVerificationCode).not.toHaveBeenCalled();
  });

  it('logs in with the password hash persisted by registration', async () => {
    const harness = createRegistrationHarness();
    await harness.service.register(validRegistration);

    const persistedUser = harness.users[0];
    harness.usersService.findForAuthByEmail.mockResolvedValue({
      id: persistedUser.id,
      email: persistedUser.email,
      name: persistedUser.name,
      passwordHash: persistedUser.passwordHash,
      systemRole: SystemRole.STANDARD,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      memberships: [],
    });
    Object.assign(harness.service, {
      loginActivatedUser: jest.fn().mockResolvedValue({ accessToken: 'token' }),
      recordAuthAudit: jest.fn().mockResolvedValue(undefined),
    });

    await expect(
      harness.service.login({
        email: validRegistration.email,
        password: validRegistration.password,
      }),
    ).resolves.toMatchObject({ accessToken: 'token' });
  });
});

describe('AuthService single active session', () => {
  async function createLoginHarness(activeSessionExpiresAt: Date | null) {
    const harness = createRegistrationHarness();
    await harness.service.register(validRegistration);
    const persistedUser = harness.users[0];
    harness.usersService.findForAuthByEmail.mockResolvedValue({
      id: persistedUser.id,
      email: persistedUser.email,
      name: persistedUser.name,
      passwordHash: persistedUser.passwordHash,
      systemRole: SystemRole.STANDARD,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      activeSessionId: activeSessionExpiresAt ? 'other-device' : null,
      activeSessionExpiresAt,
      memberships: [],
    });
    Object.assign(harness.service, {
      loginActivatedUser: jest.fn().mockResolvedValue({ accessToken: 'token' }),
      recordAuthAudit: jest.fn().mockResolvedValue(undefined),
    });
    return harness;
  }

  it('blocks login while another device holds a live session', async () => {
    const harness = await createLoginHarness(new Date(Date.now() + 60_000));

    await expect(harness.service.login({ email: validRegistration.email, password: validRegistration.password })).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows login when the other session is forced out or expired', async () => {
    const live = await createLoginHarness(new Date(Date.now() + 60_000));
    await expect(live.service.login({ email: validRegistration.email, password: validRegistration.password, forceLogin: true })).resolves.toMatchObject({
      accessToken: 'token',
    });

    const expired = await createLoginHarness(new Date(Date.now() - 60_000));
    await expect(expired.service.login({ email: validRegistration.email, password: validRegistration.password })).resolves.toMatchObject({
      accessToken: 'token',
    });
  });
});

describe('AuthService company context resolution', () => {
  const service = Object.create(AuthService.prototype) as {
    resolveDefaultCompanyContext: (user: { systemRole: string; memberships: unknown[] }, requestedCompanyId: number | null) => number | null;
    isMembershipCompanyUsable: (membership: unknown) => boolean;
    getUsableMemberships: (user: { systemRole: string; memberships: unknown[] }) => unknown[];
  };

  it('skips inactive companies when choosing the default login company', () => {
    const companyId = service.resolveDefaultCompanyContext(
      {
        systemRole: 'STANDARD',
        memberships: [
          createMembership({
            companyId: 1,
            isCompanyActive: false,
            lastAccessedAt: new Date('2026-06-17T08:00:00.000Z'),
          }),
          createMembership({
            companyId: 2,
            isCompanyActive: true,
            lastAccessedAt: new Date('2026-06-16T08:00:00.000Z'),
          }),
        ],
      },
      null,
    );

    expect(companyId).toBe(2);
  });

  it('skips companies with expired subscriptions when choosing the default login company', () => {
    const companyId = service.resolveDefaultCompanyContext(
      {
        systemRole: 'STANDARD',
        memberships: [
          createMembership({
            companyId: 1,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.EXPIRED,
            lastAccessedAt: new Date('2026-06-17T08:00:00.000Z'),
          }),
          createMembership({
            companyId: 2,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.ACTIVE,
            endsAt: new Date(Date.now() + 86400000),
            lastAccessedAt: new Date('2026-06-16T08:00:00.000Z'),
          }),
        ],
      },
      null,
    );

    expect(companyId).toBe(2);
  });

  it('skips companies whose active subscription endsAt is in the past', () => {
    const companyId = service.resolveDefaultCompanyContext(
      {
        systemRole: 'STANDARD',
        memberships: [
          createMembership({
            companyId: 1,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.ACTIVE,
            endsAt: new Date('2026-01-01T00:00:00.000Z'), // in past
            lastAccessedAt: new Date('2026-06-17T08:00:00.000Z'),
          }),
          createMembership({
            companyId: 2,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.ACTIVE,
            endsAt: new Date(Date.now() + 86400000), // in future
            lastAccessedAt: new Date('2026-06-16T08:00:00.000Z'),
          }),
        ],
      },
      null,
    );

    expect(companyId).toBe(2);
  });

  it('returns null if all companies have expired subscriptions', () => {
    const companyId = service.resolveDefaultCompanyContext(
      {
        systemRole: 'STANDARD',
        memberships: [
          createMembership({
            companyId: 1,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.EXPIRED,
          }),
          createMembership({
            companyId: 2,
            isCompanyActive: true,
            subscriptionStatus: SubscriptionStatus.CANCELED,
          }),
        ],
      },
      null,
    );

    expect(companyId).toBeNull();
  });

  it('rejects an explicitly requested inactive company', () => {
    expect(() =>
      service.resolveDefaultCompanyContext(
        {
          systemRole: 'STANDARD',
          memberships: [
            createMembership({
              companyId: 1,
              isCompanyActive: false,
            }),
            createMembership({
              companyId: 2,
              isCompanyActive: true,
            }),
          ],
        },
        1,
      ),
    ).toThrow(UnauthorizedException);
  });

  it('rejects an explicitly requested expired company with specific subscription message', () => {
    expect(() =>
      service.resolveDefaultCompanyContext(
        {
          systemRole: 'STANDARD',
          memberships: [
            createMembership({
              companyId: 1,
              isCompanyActive: true,
              subscriptionStatus: SubscriptionStatus.EXPIRED,
            }),
            createMembership({
              companyId: 2,
              isCompanyActive: true,
              subscriptionStatus: SubscriptionStatus.ACTIVE,
              endsAt: new Date(Date.now() + 86400000),
            }),
          ],
        },
        1,
      ),
    ).toThrow('This company subscription is no longer active.');
  });

  it('maps subscriptionStatus as EXPIRED when an active subscription has endsAt in the past', () => {
    const membership = createMembership({
      companyId: 1,
      isCompanyActive: true,
      subscriptionStatus: SubscriptionStatus.ACTIVE,
      endsAt: new Date('2020-01-01T00:00:00.000Z'),
    });

    const mapped = (service as unknown as AuthServicePrivateTestAccess).mapProfileCompany(membership);
    expect(mapped.subscriptionStatus).toBe(SubscriptionStatus.EXPIRED);
    expect(mapped.isCompanyActive).toBe(false);
  });
});

interface AuthServicePrivateTestAccess {
  mapProfileCompany(membership: ReturnType<typeof createMembership>): {
    subscriptionStatus: SubscriptionStatus | null;
    isCompanyActive: boolean;
  };
}

function createMembership({
  companyId,
  isCompanyActive = true,
  lastAccessedAt = null,
  subscriptionStatus,
  endsAt = null,
  trialEndsAt = null,
}: {
  companyId: number;
  isCompanyActive?: boolean;
  lastAccessedAt?: Date | null;
  subscriptionStatus?: SubscriptionStatus;
  endsAt?: Date | null;
  trialEndsAt?: Date | null;
}) {
  return {
    companyId,
    companyRoleId: null,
    companyRole: null,
    accessScope: 'ALL',
    unitAccess: [],
    lastAccessedAt,
    role: MembershipRole.ADMIN,
    status: MembershipStatus.ACTIVE,
    company: {
      name: `Company ${companyId}`,
      countryCode: 'PH',
      baseCurrencyCode: 'PHP',
      logoPublicUrl: null,
      isActive: isCompanyActive,
      status: isCompanyActive ? CompanyStatus.ACTIVE : CompanyStatus.SUSPENDED,
      subscriptions: subscriptionStatus
        ? [
            {
              status: subscriptionStatus,
              trialEndsAt,
              endsAt,
            },
          ]
        : [],
    },
  };
}
