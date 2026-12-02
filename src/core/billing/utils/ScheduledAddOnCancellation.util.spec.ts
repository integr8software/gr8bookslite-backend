import { CompanySubscriptionAddOnStatus, MembershipStatus } from '#gr8neo/prisma/core';
import { applyScheduledAddOnCancellations } from './ScheduledAddOnCancellation.util';

describe('applyScheduledAddOnCancellations', () => {
  function createDb() {
    return {
      membership: {
        findMany: jest.fn().mockResolvedValue([{ userId: 3 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      companyUnit: {
        findMany: jest.fn().mockResolvedValue([{ id: 4 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      companySubscriptionAddOn: {
        findMany: jest.fn().mockResolvedValue([{ id: 5 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditLog: { createMany: jest.fn().mockResolvedValue({ count: 3 }) },
    };
  }

  it('removes every scheduled item of the company, clears the flags, and audit-logs each removal', async () => {
    const db = createDb();
    const now = new Date('2026-12-02T00:00:00.000Z');

    await applyScheduledAddOnCancellations(db as never, 10, 7, now);

    expect(db.membership.findMany).toHaveBeenCalledWith({
      where: { companyId: 10, cancelAtPeriodEnd: true, status: { not: MembershipStatus.REMOVED } },
      select: { userId: true },
    });
    expect(db.membership.updateMany).toHaveBeenCalledWith({
      where: { companyId: 10, cancelAtPeriodEnd: true },
      data: { status: MembershipStatus.REMOVED, cancelAtPeriodEnd: false },
    });
    expect(db.companyUnit.updateMany).toHaveBeenCalledWith({
      where: { companyId: 10, cancelAtPeriodEnd: true },
      data: { isActive: false, cancelAtPeriodEnd: false },
    });
    expect(db.companySubscriptionAddOn.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [5] } },
      data: { status: CompanySubscriptionAddOnStatus.CANCELED, canceledAt: now },
    });
    expect(db.companySubscriptionAddOn.updateMany).toHaveBeenCalledWith({
      where: { companySubscription: { companyId: 10 }, cancelAtPeriodEnd: true },
      data: { cancelAtPeriodEnd: false },
    });
    const logs = db.auditLog.createMany.mock.calls[0][0].data as { entityType: string; entityId: string; actorUserId: number | null; companyId: number }[];
    expect(logs.map((log) => [log.entityType, log.entityId])).toEqual([
      ['Membership', '3'],
      ['CompanyUnit', '4'],
      ['CompanySubscriptionAddOn', '5'],
    ]);
    expect(logs.every((log) => log.actorUserId === 7 && log.companyId === 10)).toBe(true);
  });

  it('writes nothing when nothing is scheduled', async () => {
    const db = createDb();
    db.membership.findMany.mockResolvedValue([]);
    db.companyUnit.findMany.mockResolvedValue([]);
    db.companySubscriptionAddOn.findMany.mockResolvedValue([]);

    await applyScheduledAddOnCancellations(db as never, 10, null);

    expect(db.auditLog.createMany).not.toHaveBeenCalled();
    expect(db.membership.updateMany).not.toHaveBeenCalled();
    expect(db.companyUnit.updateMany).not.toHaveBeenCalled();
    expect(db.companySubscriptionAddOn.updateMany).not.toHaveBeenCalled();
  });
});
