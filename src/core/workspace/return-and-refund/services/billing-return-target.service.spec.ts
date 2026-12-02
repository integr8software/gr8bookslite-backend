import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BillingReturnTargetType, CompanyUnitType, MembershipRole, MembershipStatus, SubscriptionStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { BillingReturnTargetService } from './billing-return-target.service';

describe('BillingReturnTargetService', () => {
  const actor = { id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;

  function createService(overrides: { membership?: unknown; otherAdmins?: number; unit?: unknown; subscription?: unknown } = {}) {
    const db = {
      membership: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            overrides.membership === undefined
              ? { role: MembershipRole.USER, status: MembershipStatus.ACTIVE, user: { name: 'Ana' }, company: { name: 'Acme' } }
              : overrides.membership,
          ),
        count: jest.fn().mockResolvedValue(overrides.otherAdmins ?? 1),
        update: jest.fn().mockResolvedValue({}),
      },
      companyUnit: {
        findUnique: jest
          .fn()
          .mockResolvedValue(overrides.unit === undefined ? { companyId: 10, isActive: true, type: CompanyUnitType.BRANCH, name: 'Cebu' } : overrides.unit),
      },
      companySubscription: {
        findFirst: jest.fn().mockResolvedValue(overrides.subscription === undefined ? { id: 5, status: SubscriptionStatus.ACTIVE } : overrides.subscription),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const companies = { deactivateUnit: jest.fn().mockResolvedValue({}) };
    const auditLogs = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new BillingReturnTargetService({ persistence: db } as never, companies as never, auditLogs as never);
    return { service, db, companies, auditLogs };
  }

  const user = { companyId: 10, targetType: BillingReturnTargetType.USER, targetUserId: 3 };
  const branch = { companyId: 10, targetType: BillingReturnTargetType.BRANCH, targetUnitId: 4 };
  const subscription = { companyId: 10, targetType: BillingReturnTargetType.SUBSCRIPTION };

  it('labels a returnable member with their name', async () => {
    const { service, db } = createService();
    await expect(service.assertReturnable(db as never, user)).resolves.toEqual({ label: 'Ana' });
  });

  it('rejects a removed member', async () => {
    const { service, db } = createService({ membership: { role: MembershipRole.USER, status: MembershipStatus.REMOVED, user: { name: 'Ana' } } });
    await expect(service.assertReturnable(db as never, user)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects returning the only ACTIVE admin while another admin is only INVITED', async () => {
    const { service, db } = createService({ membership: { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, user: { name: 'Ana' } } });
    const otherAdmins = [{ userId: 8, role: MembershipRole.ADMIN, status: MembershipStatus.INVITED }];
    db.membership.count.mockImplementation(({ where }: { where: { status: unknown } }) =>
      Promise.resolve(
        otherAdmins.filter((row) =>
          typeof where.status === 'object' && where.status !== null
            ? row.status !== (where.status as { not: MembershipStatus }).not
            : row.status === where.status,
        ).length,
      ),
    );
    await expect(service.assertReturnable(db as never, user)).rejects.toThrow(new BadRequestException('Cannot remove the last company admin.'));
  });

  it('does not count admins already scheduled for cancellation as the remaining admin', async () => {
    const { service, db } = createService({ membership: { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, user: { name: 'Ana' } } });
    await service.assertReturnable(db as never, user);
    expect(db.membership.count).toHaveBeenCalledWith({ where: expect.objectContaining({ status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false }) });
  });

  it('rejects returning the last company admin', async () => {
    const { service, db } = createService({
      membership: { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, user: { name: 'Ana' } },
      otherAdmins: 0,
    });
    await expect(service.assertReturnable(db as never, user)).rejects.toThrow('Cannot remove the last company admin.');
  });

  it("returns 404 for another company's head office", async () => {
    const { service, db } = createService({ unit: { companyId: 99, isActive: true, type: CompanyUnitType.HEAD_OFFICE, name: 'HO' } });
    await expect(service.assertReturnable(db as never, branch)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects the head office', async () => {
    const { service, db } = createService({ unit: { companyId: 10, isActive: true, type: CompanyUnitType.HEAD_OFFICE, name: 'HO' } });
    await expect(service.assertReturnable(db as never, branch)).rejects.toThrow('Head office cannot be returned.');
  });

  it('rejects a unit from another company, an inactive unit, or a unit of the wrong type', async () => {
    for (const unit of [
      { companyId: 99, isActive: true, type: CompanyUnitType.BRANCH, name: 'X' },
      { companyId: 10, isActive: false, type: CompanyUnitType.BRANCH, name: 'X' },
      { companyId: 10, isActive: true, type: CompanyUnitType.SATELLITE, name: 'X' },
    ]) {
      const { service, db } = createService({ unit });
      await expect(service.assertReturnable(db as never, branch)).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('rejects a subscription that is no longer active', async () => {
    const { service, db } = createService({ subscription: { id: 5, status: SubscriptionStatus.CANCELED } });
    await expect(service.assertReturnable(db as never, subscription)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('removes a member by marking the membership REMOVED and auditing it', async () => {
    const { service, db, auditLogs } = createService();
    await service.removeTarget(actor, user);
    expect(db.membership.update).toHaveBeenCalledWith({
      where: { userId_companyId: { userId: 3, companyId: 10 } },
      data: { status: MembershipStatus.REMOVED, cancelAtPeriodEnd: false },
    });
    expect(auditLogs.record).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'Membership', entityId: 3, companyId: 10 }));
  });

  it('removes a branch through the unit deactivation flow', async () => {
    const { service, companies } = createService();
    await service.removeTarget(actor, branch);
    expect(companies.deactivateUnit).toHaveBeenCalledWith(actor, 4);
  });

  it('ends the subscription immediately', async () => {
    const { service, db } = createService();
    await service.removeTarget(actor, subscription);
    expect(db.companySubscription.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: expect.objectContaining({ status: SubscriptionStatus.CANCELED, autoRenew: false, cancelAtPeriodEnd: false }),
    });
  });
});
