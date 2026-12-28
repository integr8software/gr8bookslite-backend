import { MembershipRole, MembershipStatus, SystemRole } from '#gr8neo/prisma/core';
import { TransactionNumberSequencesService } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CoreLookupService } from '../../access/core-lookup.service';
import { AuthService } from '../../auth/auth.service';
import { BillingService } from '../../billing/billing.service';
import { WorkspaceBillingSubscriptionsService } from '../billing-subscriptions/workspace-billing-subscriptions.service';
import { WorkspaceCompaniesService } from '../companies/workspace-companies.service';

type Check = (user: unknown, companyId: number) => Promise<unknown>;

const user = { id: 60, role: AppRole.USER };

function bind(service: { prototype: object }, method: string, status: MembershipStatus): Check {
  const findUnique = jest.fn().mockResolvedValue({ status, role: MembershipRole.ADMIN, unitAccess: [] });
  const persistence = { membership: { findUnique } };
  const instance = Object.create(service.prototype) as Record<string, Check>;
  Object.assign(instance, { prismaProvider: { persistence }, core: { findUniqueMembership: findUnique } });
  return instance[method].bind(instance);
}

describe('access of a person who has not accepted an invitation', () => {
  const checks: [string, (status: MembershipStatus) => Check][] = [
    ['company details', (status) => bind(WorkspaceCompaniesService, 'ensureCompanyAccess', status)],
    ['workspace billing', (status) => bind(WorkspaceBillingSubscriptionsService, 'assertCanManageCompanyBilling', status)],
    ['billing', (status) => bind(BillingService, 'assertCanManageCompanyBilling', status)],
    ['transaction numbering', (status) => bind(TransactionNumberSequencesService, 'ensureCompanyAccess', status)],
    [
      'tax',
      (status) => {
        const findUnique = jest.fn().mockResolvedValue({ status });
        const service = new CoreLookupService({ persistence: { membership: { findUnique } } } as never, {} as never);
        return (actor, companyId) => service.assertNotRemovedCompanyMembership(actor as never, companyId);
      },
    ],
  ];

  it.each(checks)('refuses %s until accepted', async (_name, check) => {
    await expect(check(MembershipStatus.INVITED)(user, 20)).rejects.toThrow();
    await expect(check(MembershipStatus.ACTIVE)(user, 20)).resolves.toBeUndefined();
  });

  it('hides the company from the profile without sending the person to company setup', async () => {
    const service = Object.create(AuthService.prototype) as AuthService;
    Object.assign(service, {
      prismaProvider: { persistence: { membership: { findMany: jest.fn().mockResolvedValue([{ companyId: 20, status: MembershipStatus.INVITED }]) } } },
      usersService: { findById: jest.fn().mockResolvedValue({ id: 60, name: 'Shared Person' }) },
    });

    const profile = await service.getProfile({ id: 60, companyId: null, systemRole: SystemRole.STANDARD } as never);

    expect(profile.companies).toEqual([]);
    expect(profile.onboarding).toMatchObject({ requiresCompanySetup: false, hasActiveCompany: false });
  });
});
