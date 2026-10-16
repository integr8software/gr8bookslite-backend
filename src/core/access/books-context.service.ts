import { ForbiddenException, Injectable } from '@nestjs/common';
import { MembershipRole, SystemRole } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import type { CompanyAccessContext } from '../../common/access/company-access/company-access-resolver.types';
import { getVerifiedCompanyContext } from '../../common/access/verified-company-context';
import { ensureActiveCompanyAccess } from '../../common/utils/module-access.util';
import { CompanyAccessResolver } from '../../common/access/company-access/company-access-resolver.service';
import { EntitlementService } from '../../common/access/entitlements/entitlement.service';
import { PermissionService } from '../../common/access/permissions/permission.service';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { JwtPayload } from '../../common/interfaces/jwt-payload.interface';

const verifiedBooksContext: unique symbol = Symbol('CoreVerifiedBooksContext');

/** Request-scoped value, not a token to persist, serialize, or accept from an HTTP body. */
export interface CoreVerifiedBooksContext {
  readonly [verifiedBooksContext]: true;
  readonly companyId: number;
  readonly userId: number;
  readonly companyUnitIds: readonly number[];
  readonly moduleCode: string;
  readonly permission: string;
}

/** Reject serialized/request-body lookalikes at in-process persistence boundaries. */
export function assertCoreVerifiedBooksContext(value: unknown): asserts value is CoreVerifiedBooksContext {
  if (!value || typeof value !== 'object' || !(verifiedBooksContext in value) || value[verifiedBooksContext] !== true) {
    throw new ForbiddenException('Core-verified Books context is required.');
  }
}

export interface BooksAccessRequirement {
  readonly moduleCode: string;
  readonly permissionCode: string;
  readonly action: PermissionAction;
  readonly companyId?: number;
  readonly companyUnitId?: number;
}

/** Core-owned authorization with a guard-owned request context and existing controller contracts. */
@Injectable()
export class BooksContextService {
  private readonly administrativeCompanies = new WeakMap<AuthUser, Map<number, Promise<{ id: number; units: Array<{ id: number }> } | null>>>();

  private administrativeCompany(companyId: number, requestUser?: AuthUser) {
    const load = () =>
      this.prisma.persistence.company.findUnique({
        where: { id: companyId },
        select: { id: true, units: { where: { isActive: true }, select: { id: true } } },
      });
    if (!requestUser) return load();
    let companies = this.administrativeCompanies.get(requestUser);
    if (!companies) {
      companies = new Map();
      this.administrativeCompanies.set(requestUser, companies);
    }
    let company = companies.get(companyId);
    if (!company) {
      company = load();
      companies.set(companyId, company);
    }
    return company;
  }

  constructor(
    private readonly companyAccess: CompanyAccessResolver,
    private readonly entitlements: EntitlementService,
    private readonly permissions: PermissionService,
    private readonly prisma: CorePrismaService,
  ) {}

  /** payload must come from verified JWT authentication, never a request body. */
  async resolve(payload: JwtPayload, requirement: BooksAccessRequirement): Promise<CoreVerifiedBooksContext> {
    const { user, membership } = await this.companyAccess.resolve(payload);
    return this.fromResolvedAccess({ user, membership }, payload.companyId, requirement);
  }

  /** Reuse the guard's verified object without another user/membership/subscription query. */
  async resolveForUser(user: AuthUser, requirement: BooksAccessRequirement): Promise<CoreVerifiedBooksContext> {
    const access = getVerifiedCompanyContext(user);
    if (!access) throw new ForbiddenException('Core-verified authentication context is required.');
    return this.fromResolvedAccess(access, user.companyId, requirement, user);
  }

  /** Legacy feature methods retain their existing permission checks. Only derive
   * actor/company identity here; do not activate new entitlement rules before cutover.
   */
  legacyFinancialIdentity(user: AuthUser) {
    const access = getVerifiedCompanyContext(user);
    if (
      !access ||
      !Number.isSafeInteger(user.companyId) ||
      !user.companyId ||
      user.companyId <= 0 ||
      (access.user.systemRole !== SystemRole.SUPER_ADMIN && access.membership?.companyId !== user.companyId)
    ) {
      throw new ForbiddenException('Core-verified company identity is required.');
    }
    return { companyId: user.companyId, userId: access.user.id };
  }

  /** Existing feature methods still authorize the exact requested action before execution.
   * This derives transaction identity from the guard's verified access, never request fields.
   */
  async resolveForAuthorizedOperation(
    user: AuthUser,
    moduleCode: string,
    action?: PermissionAction,
    companyUnitId?: number,
  ): Promise<CoreVerifiedBooksContext> {
    const access = getVerifiedCompanyContext(user);
    if (!access) throw new ForbiddenException('Core-verified authentication context is required.');
    if (action) return this.fromResolvedAccess(access, user.companyId, { moduleCode, permissionCode: moduleCode, action, companyUnitId }, user);
    if (access.user.systemRole === SystemRole.SUPER_ADMIN) {
      return this.fromResolvedAccess(access, user.companyId, { moduleCode, permissionCode: moduleCode, action: PermissionAction.CREATE, companyUnitId }, user);
    }
    if (!access.membership) throw new ForbiddenException('A verified membership is required.');
    const enabled = this.entitlements.getEnabledModules(access.membership);
    const module = enabled.find((item) => item.module.code === moduleCode)?.module;
    if (!module) throw new ForbiddenException('Books module is unavailable.');
    const allowed = this.permissions.computePermissions(
      access.membership,
      enabled.map((item) => item.module.code),
    );
    for (const permission of module.permissions) {
      for (const action of Object.values(PermissionAction)) {
        if (access.membership.role === MembershipRole.ADMIN || allowed.includes(`${permission.code}:${action}`)) {
          return this.fromResolvedAccess(access, user.companyId, { moduleCode, permissionCode: permission.code, action, companyUnitId }, user);
        }
      }
    }
    throw new ForbiddenException('Books module permission is unavailable.');
  }

  async assertCompanyAccess(user: AuthUser, companyId: number): Promise<void> {
    const access = getVerifiedCompanyContext(user);
    if (access) {
      if (access.user.systemRole === SystemRole.SUPER_ADMIN) {
        if (!Number.isSafeInteger(companyId) || companyId <= 0 || !(await this.administrativeCompany(companyId, user)))
          throw new ForbiddenException('Company not found.');
        return;
      }
      if (!access.membership || access.membership.companyId !== companyId) throw new ForbiddenException('Company context does not match.');
      return;
    }
    // Internal callers/tests without a guard-owned object retain the existing
    // membership check. No request-body object can bypass that check.
    await ensureActiveCompanyAccess(this.prisma.persistence, user, companyId);
  }

  private async fromResolvedAccess(
    access: CompanyAccessContext,
    selectedCompanyId: number | null,
    requirement: BooksAccessRequirement,
    requestUser?: AuthUser,
  ): Promise<CoreVerifiedBooksContext> {
    const { user, membership } = access;
    if (user.systemRole === SystemRole.SUPER_ADMIN) {
      if (!selectedCompanyId || (requirement.companyId !== undefined && requirement.companyId !== selectedCompanyId)) {
        throw new ForbiddenException('Select a valid company context.');
      }
      const company = await this.administrativeCompany(selectedCompanyId, requestUser);
      if (!company) throw new ForbiddenException('Company not found.');
      const units = company.units.map((unit) => unit.id);
      if (requirement.companyUnitId !== undefined && !units.includes(requirement.companyUnitId))
        throw new ForbiddenException('Requested company unit is outside the verified scope.');
      if (!Object.values(PermissionAction).includes(requirement.action)) throw new ForbiddenException('Invalid action.');
      // Preserve the existing Super Admin bypass for subscription/permission checks.
      return Object.freeze({
        [verifiedBooksContext]: true as const,
        companyId: company.id,
        userId: user.id,
        companyUnitIds: Object.freeze(units),
        moduleCode: requirement.moduleCode,
        permission: `${requirement.permissionCode}:${requirement.action}`,
      });
    }
    if (!membership) throw new ForbiddenException('A verified company membership is required for Books context.');
    const companyId = membership.companyId;
    if (requirement.companyId !== undefined && requirement.companyId !== companyId) {
      throw new ForbiddenException('Requested company does not match the verified company.');
    }
    const enabled = this.entitlements.getEnabledModules(membership);
    const module = enabled.find((item) => item.module.code === requirement.moduleCode)?.module;
    const permission = `${requirement.permissionCode}:${requirement.action}`;
    const allowedPermissions = this.permissions.computePermissions(
      membership,
      enabled.map((item) => item.module.code),
    );
    if (
      !module ||
      !module.permissions.some((item) => item.code === requirement.permissionCode) ||
      !Object.values(PermissionAction).includes(requirement.action) ||
      (membership.role !== MembershipRole.ADMIN && !allowedPermissions.includes(permission))
    ) {
      throw new ForbiddenException('Books module or permission is unavailable.');
    }
    // Preserve the existing company/admin/no-explicit-unit scope convention, but
    // never grant inactive or foreign units from stale membership unitAccess rows.
    const allUnits = membership.role === MembershipRole.ADMIN || membership.accessScope === 'COMPANY' || membership.unitAccess.length === 0;
    const assigned = new Set(membership.unitAccess.map((item) => item.unitId));
    const companyUnitIds = membership.company.units.filter((unit) => allUnits || assigned.has(unit.id)).map((unit) => unit.id);
    if (requirement.companyUnitId !== undefined && !companyUnitIds.includes(requirement.companyUnitId)) {
      throw new ForbiddenException('Requested company unit is outside the verified scope.');
    }
    return Object.freeze({
      [verifiedBooksContext]: true as const,
      companyId,
      userId: user.id,
      companyUnitIds: Object.freeze([...new Set(companyUnitIds)]),
      moduleCode: requirement.moduleCode,
      permission,
    });
  }
}
