import { rememberVerifiedCompanyContext } from '../../common/access/verified-company-context';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { BooksContextService, BooksAccessRequirement } from './books-context.service';
import { CompanyAccessResolver } from '../../common/access/company-access/company-access-resolver.service';
import { EntitlementService } from '../../common/access/entitlements/entitlement.service';
import { PermissionService } from '../../common/access/permissions/permission.service';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { CompanyAccessContext } from '../../common/access/company-access/company-access-resolver.types';
import type { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

describe('Core-verified Books context (not active in controllers)', () => {
  const payload = { sub: 7, companyId: 11 } as JwtPayload;
  const requirement: BooksAccessRequirement = { moduleCode: 'APV', permissionCode: 'accounts-payable', action: PermissionAction.VIEW };
  const resolve = jest.fn();
  const entitlements = new EntitlementService();
  const permissions = new PermissionService();
  const companyLookup = jest.fn().mockResolvedValue(null);
  const service = new BooksContextService({ resolve } as unknown as CompanyAccessResolver, entitlements, permissions, {
    persistence: { company: { findUnique: companyLookup } },
  } as never);
  let context: CompanyAccessContext;

  beforeEach(() => {
    jest.clearAllMocks();
    companyLookup.mockResolvedValue(null);
    context = {
      user: { id: 7, systemRole: 'STANDARD' },
      membership: {
        companyId: 11,
        role: 'USER',
        accessScope: 'BRANCH',
        unitAccess: [{ unitId: 22 }, { unitId: 999 }],
        companyRole: { permissions: [{ permission: { code: 'accounts-payable', module: { code: 'APV' } }, canView: true }] },
        permissionOverrides: [],
        company: {
          units: [{ id: 22 }, { id: 23 }],
          subscriptions: [
            {
              plan: {
                systems: [
                  { system: { modules: [{ moduleId: 1, module: { id: 1, code: 'APV', isActive: true, permissions: [{ code: 'accounts-payable' }] } }] } },
                ],
              },
            },
          ],
        },
      },
    } as unknown as CompanyAccessContext;
    resolve.mockResolvedValue(context);
  });

  it('derives IDs and permissions from Core, excludes stale/foreign units, and freezes the contract', async () => {
    const result = await service.resolve(payload, { ...requirement, companyId: 11, companyUnitId: 22 });
    expect(result).toMatchObject({ userId: 7, companyId: 11, companyUnitIds: [22], moduleCode: 'APV', permission: 'accounts-payable:view' });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.companyUnitIds)).toBe(true);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith(payload);
  });

  it.each([
    { companyId: 12 },
    { companyUnitId: 23 },
    { companyUnitId: 999 },
    { moduleCode: 'OTHER' },
    { permissionCode: 'other' },
    { action: PermissionAction.CREATE },
  ])('rejects unauthorized requirement %j', async (override) => {
    await expect(service.resolve(payload, { ...requirement, ...override })).rejects.toThrow();
  });

  it('propagates Core subscription, membership, and company denial without producing context', async () => {
    const error = new Error('subscription access denied');
    resolve.mockRejectedValue(error);
    await expect(service.resolve(payload, requirement)).rejects.toBe(error);
  });

  it('rejects missing company membership and unverified super-admin company context', async () => {
    context.membership = null;
    await expect(service.resolve(payload, requirement)).rejects.toThrow('verified company membership');
    context.user.systemRole = 'SUPER_ADMIN';
    await expect(service.resolve(payload, requirement)).rejects.toThrow('Company not found');
  });

  it('retains admin action access but still requires an entitled module and a valid unit', async () => {
    context.membership!.role = 'ADMIN';
    const result = await service.resolve(payload, { ...requirement, action: PermissionAction.CREATE, companyUnitId: 23 });
    expect(result.companyUnitIds).toEqual([22, 23]);
    await expect(service.resolve(payload, { ...requirement, moduleCode: 'OTHER' })).rejects.toThrow();
  });

  it('fails closed when subscription module entitlements are absent', async () => {
    context.membership!.company.subscriptions = [];
    await expect(service.resolve(payload, requirement)).rejects.toThrow('module or permission');
  });

  it('preserves company scope and honors permission overrides', async () => {
    context.membership!.accessScope = 'COMPANY';
    expect((await service.resolve(payload, requirement)).companyUnitIds).toEqual([22, 23]);
    context.membership!.permissionOverrides = [{ permission: { code: 'accounts-payable', module: { code: 'APV' } }, canView: false }] as any;
    await expect(service.resolve(payload, requirement)).rejects.toThrow();
  });
  it('supports Super Admin without a subscription/membership while validating company and unit identity', async () => {
    context.user.systemRole = 'SUPER_ADMIN';
    context.membership = null;
    companyLookup.mockResolvedValue({ id: 11, units: [{ id: 22 }] });
    const result = await service.resolve(payload, { ...requirement, companyUnitId: 22 });
    expect(result.companyId).toBe(11);
    await expect(service.resolve(payload, { ...requirement, companyUnitId: 999 })).rejects.toThrow('outside');
    await expect(service.resolve(payload, { ...requirement, companyId: 12 })).rejects.toThrow('valid company');
  });

  it('reuses the Core guard context without another resolver query and rejects forged copies', async () => {
    const user = { id: 7, companyId: 11 } as AuthUser;
    rememberVerifiedCompanyContext(user, context);
    const result = await service.resolveForUser(user, requirement);
    expect(result.companyId).toBe(11);
    expect(resolve).not.toHaveBeenCalled();
    await service.assertCompanyAccess(user, 11);
    await expect(service.assertCompanyAccess(user, 12)).rejects.toThrow('does not match');
    await expect(service.resolveForUser({ ...user }, requirement)).rejects.toThrow('Core-verified');
    user.companyId = 12;
    await expect(service.resolveForUser(user, requirement)).rejects.toThrow('Core-verified');
  });
  it('keeps legacy identity derivation independent of future product entitlement checks', () => {
    const user = { id: 7, companyId: 11 } as AuthUser;
    context.membership!.company.subscriptions = [];
    rememberVerifiedCompanyContext(user, context);
    expect(service.legacyFinancialIdentity(user)).toEqual({ companyId: 11, userId: 7 });
    expect(resolve).not.toHaveBeenCalled();
    expect(() => service.legacyFinancialIdentity({ ...user })).toThrow('Core-verified');
    user.companyId = 99;
    expect(() => service.legacyFinancialIdentity(user)).toThrow('Core-verified');
  });

  it('enforces the exact financial CREATE action and branch only in the independent authorization contract', async () => {
    const member = context.membership!;
    member.company.subscriptions[0].plan.systems[0].system.modules[0].module.permissions[0].code = 'APV';
    member.companyRole!.permissions[0].permission.code = 'APV';
    member.companyRole!.permissions[0].canCreate = true;
    const user = { id: 7, companyId: 11 } as AuthUser;
    rememberVerifiedCompanyContext(user, context);
    await expect(service.resolveForAuthorizedOperation(user, 'APV', PermissionAction.CREATE, 22)).resolves.toMatchObject({
      userId: 7,
      companyUnitIds: [22],
      permission: 'APV:create',
    });
    await expect(service.resolveForAuthorizedOperation(user, 'APV', PermissionAction.CREATE, 23)).rejects.toThrow('outside');
    member.companyRole!.permissions[0].canCreate = false;
    await expect(service.resolveForAuthorizedOperation(user, 'APV', PermissionAction.CREATE, 22)).rejects.toThrow('unavailable');
    expect(resolve).not.toHaveBeenCalled();
  });
});
