import { CompanySubscriptionAddOnStatus, MembershipRole, MembershipStatus, Prisma } from '#gr8neo/prisma/core';

type ScheduledAddOnDb = Pick<Prisma.TransactionClient, 'membership' | 'companyUnit' | 'companySubscriptionAddOn' | 'auditLog'>;

/**
 * Ends the add-ons an admin scheduled with cancelAtPeriodEnd. Call it, inside the caller's transaction, only where a new
 * subscription period starts (never for add-on payments): seats become REMOVED, branches/satellites inactive, module grants CANCELED.
 */
export async function applyScheduledAddOnCancellations(db: ScheduledAddOnDb, companyId: number, actorUserId: number | null, now = new Date()) {
  // Admins can be demoted or suspended after scheduling, so re-check here: never leave the company without an ACTIVE admin.
  const keptAdmin = await keepLastAdmin(db, companyId);
  const [members, units, grants] = await Promise.all([
    db.membership.findMany({ where: { companyId, cancelAtPeriodEnd: true, status: { not: MembershipStatus.REMOVED } }, select: { userId: true } }),
    db.companyUnit.findMany({ where: { companyId, cancelAtPeriodEnd: true, isActive: true }, select: { id: true } }),
    db.companySubscriptionAddOn.findMany({
      where: { companySubscription: { companyId }, cancelAtPeriodEnd: true, status: CompanySubscriptionAddOnStatus.ACTIVE },
      select: { id: true },
    }),
  ]);

  const log = (entityType: string, entityId: number, description: string, action = 'DELETE') => ({
    actorUserId,
    action,
    companyId,
    entityType,
    entityId: String(entityId),
    metadata: { description, module: 'Billing & Subscription' },
  });
  const keptAdminLog = keptAdmin
    ? [log('Membership', keptAdmin.userId, 'User add-on cancellation skipped at renewal; kept as the last company admin.', 'UPDATE')]
    : [];

  if (members.length + units.length + grants.length === 0) {
    if (keptAdminLog.length > 0) {
      await db.auditLog.createMany({ data: keptAdminLog });
    }
    return;
  }

  await db.membership.updateMany({ where: { companyId, cancelAtPeriodEnd: true }, data: { status: MembershipStatus.REMOVED, cancelAtPeriodEnd: false } });
  await db.companyUnit.updateMany({ where: { companyId, cancelAtPeriodEnd: true }, data: { isActive: false, cancelAtPeriodEnd: false } });
  if (grants.length > 0) {
    await db.companySubscriptionAddOn.updateMany({
      where: { id: { in: grants.map((grant) => grant.id) } },
      data: { status: CompanySubscriptionAddOnStatus.CANCELED, canceledAt: now },
    });
  }
  await db.companySubscriptionAddOn.updateMany({ where: { companySubscription: { companyId }, cancelAtPeriodEnd: true }, data: { cancelAtPeriodEnd: false } });

  await db.auditLog.createMany({
    data: [
      ...keptAdminLog,
      ...members.map((member) => log('Membership', member.userId, 'User add-on ended at the end of the billing cycle; membership removed.')),
      ...units.map((unit) => log('CompanyUnit', unit.id, 'Branch/satellite add-on ended at the end of the billing cycle; unit deactivated.')),
      ...grants.map((grant) => log('CompanySubscriptionAddOn', grant.id, 'Module add-on ended at the end of the billing cycle; grant canceled.')),
    ],
  });
}

async function keepLastAdmin(db: ScheduledAddOnDb, companyId: number) {
  const remainingAdmins = await db.membership.count({
    where: { companyId, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
  });
  if (remainingAdmins > 0) {
    return null;
  }

  const admin = await db.membership.findFirst({
    where: { companyId, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: true },
    orderBy: { userId: 'asc' },
    select: { userId: true },
  });
  if (admin) {
    await db.membership.update({ where: { userId_companyId: { userId: admin.userId, companyId } }, data: { cancelAtPeriodEnd: false } });
  }
  return admin;
}
