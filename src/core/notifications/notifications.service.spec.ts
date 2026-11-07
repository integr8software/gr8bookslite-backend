import { MembershipRole, NotificationAudienceScope, NotificationCategory } from '#gr8neo/prisma/core';
import { NotificationsService } from './notifications.service';
import type { NotificationsGateway } from './notifications.gateway';
import type { CorePrismaService } from '../../prisma/core-prisma.service';
import { NOTIFICATION_SOCKET_EVENTS } from './types/notification.types';

describe('NotificationsService', () => {
  function createMockSetup() {
    const emitToRooms = jest.fn();
    const emitToUser = jest.fn();

    const gateway = {
      emitToRooms,
      emitToUser,
    } as unknown as NotificationsGateway;

    const persistence = {
      notification: {
        findUnique: jest.fn(),
        create: jest.fn(),
      },
      notificationRecipient: {
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        createMany: jest.fn(),
      },
      user: {
        findMany: jest.fn(),
      },
      membership: {
        findMany: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    persistence.$transaction.mockImplementation(async (callback: (tx: typeof persistence) => unknown) => callback(persistence));

    const prisma = { persistence } as unknown as CorePrismaService;
    const service = new NotificationsService(prisma, gateway);

    return {
      service,
      persistence,
      emitToRooms,
      emitToUser,
    };
  }

  it('dispatches EVERYONE announcement notifications to global:all and creates recipient rows for active users', async () => {
    const { service, persistence, emitToRooms } = createMockSetup();

    persistence.user.findMany.mockResolvedValue([{ id: 10 }, { id: 20 }]);
    persistence.notification.create.mockResolvedValue({
      id: 99n,
      category: NotificationCategory.ANNOUNCEMENT,
      type: 'ANNOUNCEMENT_PUBLISHED',
      title: 'Platform Update',
      body: 'New features are live.',
      href: '/workspace/dashboard',
      companyId: null,
      branchUnitId: null,
      actorUserId: 1,
      audienceScope: NotificationAudienceScope.EVERYONE,
      targetMembershipRole: null,
      idempotencyKey: null,
      metadata: null,
      createdAt: new Date('2026-11-07T05:00:00.000Z'),
    });

    const result = await service.dispatch({
      category: NotificationCategory.ANNOUNCEMENT,
      type: 'ANNOUNCEMENT_PUBLISHED',
      title: 'Platform Update',
      body: 'New features are live.',
      href: '/workspace/dashboard',
      audienceScope: NotificationAudienceScope.EVERYONE,
      actorUserId: 1,
    });

    expect(result).toEqual({
      notificationId: '99',
      recipientCount: 2,
      deduplicated: false,
    });
    expect(persistence.notificationRecipient.createMany).toHaveBeenCalledWith({
      data: [
        { notificationId: 99n, userId: 10, companyId: null },
        { notificationId: 99n, userId: 20, companyId: null },
      ],
      skipDuplicates: true,
    });
    expect(emitToRooms).toHaveBeenCalledWith(
      ['global:all'],
      NOTIFICATION_SOCKET_EVENTS.NOTIFICATION_NEW,
      expect.objectContaining({
        notificationId: '99',
        title: 'Platform Update',
        audienceScope: NotificationAudienceScope.EVERYONE,
      }),
    );
  });

  it('dispatches SPECIFIC_COMPANIES_ROLE notifications only to matching role rooms and members', async () => {
    const { service, persistence, emitToRooms } = createMockSetup();

    persistence.membership.findMany.mockResolvedValue([
      { userId: 5, companyId: 12 },
      { userId: 8, companyId: 15 },
    ]);
    persistence.notification.create.mockResolvedValue({
      id: 105n,
      category: NotificationCategory.ANNOUNCEMENT,
      type: 'ANNOUNCEMENT_PUBLISHED',
      title: 'Admin Advisory',
      body: 'Billing cycle update for Company Admins.',
      href: '/workspace/billing-and-subscription',
      companyId: null,
      branchUnitId: null,
      actorUserId: 1,
      audienceScope: NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE,
      targetMembershipRole: MembershipRole.ADMIN,
      idempotencyKey: null,
      metadata: null,
      createdAt: new Date('2026-11-07T05:00:00.000Z'),
    });

    const result = await service.dispatch({
      category: NotificationCategory.ANNOUNCEMENT,
      type: 'ANNOUNCEMENT_PUBLISHED',
      title: 'Admin Advisory',
      body: 'Billing cycle update for Company Admins.',
      href: '/workspace/billing-and-subscription',
      audienceScope: NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE,
      targetCompanyIds: [12, 15],
      targetMembershipRole: MembershipRole.ADMIN,
      actorUserId: 1,
    });

    expect(result.recipientCount).toBe(2);
    expect(persistence.membership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: { in: [12, 15] },
          role: MembershipRole.ADMIN,
        }),
      }),
    );
    expect(emitToRooms).toHaveBeenCalledWith(
      ['company:12:role:ADMIN', 'company:15:role:ADMIN'],
      NOTIFICATION_SOCKET_EVENTS.NOTIFICATION_NEW,
      expect.objectContaining({
        notificationId: '105',
        targetMembershipRole: MembershipRole.ADMIN,
      }),
    );
  });

  it('deduplicates notifications when idempotencyKey already exists', async () => {
    const { service, persistence, emitToRooms } = createMockSetup();

    persistence.notification.findUnique.mockResolvedValue({
      id: 77n,
      _count: { recipients: 1 },
    });

    const result = await service.dispatch({
      category: NotificationCategory.APPROVAL,
      type: 'APPROVAL_REQUESTED',
      title: 'Approval required',
      body: 'PR-0001 needs approval',
      href: '/books/system-administration/approval-management/approval-transactions',
      companyId: 3,
      recipientUserIds: [42],
      idempotencyKey: 'approval:req:3:tx1:seq:1',
    });

    expect(result).toEqual({
      notificationId: '77',
      recipientCount: 1,
      deduplicated: true,
    });
    expect(persistence.notification.create).not.toHaveBeenCalled();
    expect(emitToRooms).not.toHaveBeenCalled();
  });
});
