import type { TransactionNumberReferences } from '../../books/system-administration/transaction-number-sequences/types/transaction-number-sequence-runtime.types';
import { CompanyUnitType } from '#gr8neo/prisma/core';
const NumberingUnitTypes = [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE];
import { Prisma, Company, CompanyUnit, User, Module } from '#gr8neo/prisma/core';
import { AppRole } from '../../common/enums/app-role.enum';
import { getVerifiedCompanyContext } from '../../common/access/verified-company-context';
import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { resolveAuditUserNames } from '../../common/utils/audit-user.util';
import { BooksContextService } from './books-context.service';

/** Core owns these lookups; consumers pass IDs obtained from tenant-scoped Books queries. */
@Injectable()
export class CoreLookupService {
  constructor(
    private readonly prisma: CorePrismaService,
    private readonly context: BooksContextService,
  ) {}

  /** Core-owned read queries preserve SQL filtering, ordering and pagination at the owner. */
  findFirstCompany<T extends Prisma.CompanyFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyFindFirstArgs>) {
    return this.prisma.persistence.company.findFirst(args);
  }
  findManyCompanys<T extends Prisma.CompanyFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyFindManyArgs>) {
    return this.prisma.persistence.company.findMany(args);
  }
  findUniqueCompany<T extends Prisma.CompanyFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyFindUniqueArgs>) {
    return this.prisma.persistence.company.findUnique(args);
  }
  countCompany<T extends Prisma.CompanyCountArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyCountArgs>) {
    return this.prisma.persistence.company.count(args);
  }
  findFirstCompanyUnit<T extends Prisma.CompanyUnitFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyUnitFindFirstArgs>) {
    return this.prisma.persistence.companyUnit.findFirst(args);
  }
  findManyCompanyUnits<T extends Prisma.CompanyUnitFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyUnitFindManyArgs>) {
    return this.prisma.persistence.companyUnit.findMany(args);
  }
  findUniqueCompanyUnit<T extends Prisma.CompanyUnitFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyUnitFindUniqueArgs>) {
    return this.prisma.persistence.companyUnit.findUnique(args);
  }
  countCompanyUnit<T extends Prisma.CompanyUnitCountArgs>(args: Prisma.SelectSubset<T, Prisma.CompanyUnitCountArgs>) {
    return this.prisma.persistence.companyUnit.count(args);
  }
  findFirstUser<T extends Prisma.UserFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.UserFindFirstArgs>) {
    return this.prisma.persistence.user.findFirst(args);
  }
  findManyUsers<T extends Prisma.UserFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.UserFindManyArgs>) {
    return this.prisma.persistence.user.findMany(args);
  }
  findUniqueUser<T extends Prisma.UserFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.UserFindUniqueArgs>) {
    return this.prisma.persistence.user.findUnique(args);
  }
  countUser<T extends Prisma.UserCountArgs>(args: Prisma.SelectSubset<T, Prisma.UserCountArgs>) {
    return this.prisma.persistence.user.count(args);
  }
  findFirstModule<T extends Prisma.ModuleFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.ModuleFindFirstArgs>) {
    return this.prisma.persistence.module.findFirst(args);
  }
  findManyModules<T extends Prisma.ModuleFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.ModuleFindManyArgs>) {
    return this.prisma.persistence.module.findMany(args);
  }
  findUniqueModule<T extends Prisma.ModuleFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.ModuleFindUniqueArgs>) {
    return this.prisma.persistence.module.findUnique(args);
  }
  countModule<T extends Prisma.ModuleCountArgs>(args: Prisma.SelectSubset<T, Prisma.ModuleCountArgs>) {
    return this.prisma.persistence.module.count(args);
  }
  findFirstMembership<T extends Prisma.MembershipFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.MembershipFindFirstArgs>) {
    return this.prisma.persistence.membership.findFirst(args);
  }
  findManyMemberships<T extends Prisma.MembershipFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.MembershipFindManyArgs>) {
    return this.prisma.persistence.membership.findMany(args);
  }
  findUniqueMembership<T extends Prisma.MembershipFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.MembershipFindUniqueArgs>) {
    return this.prisma.persistence.membership.findUnique(args);
  }
  countMembership<T extends Prisma.MembershipCountArgs>(args: Prisma.SelectSubset<T, Prisma.MembershipCountArgs>) {
    return this.prisma.persistence.membership.count(args);
  }
  findFirstAuditLog<T extends Prisma.AuditLogFindFirstArgs>(args: Prisma.SelectSubset<T, Prisma.AuditLogFindFirstArgs>) {
    return this.prisma.persistence.auditLog.findFirst(args);
  }
  findManyAuditLogs<T extends Prisma.AuditLogFindManyArgs>(args: Prisma.SelectSubset<T, Prisma.AuditLogFindManyArgs>) {
    return this.prisma.persistence.auditLog.findMany(args);
  }
  findUniqueAuditLog<T extends Prisma.AuditLogFindUniqueArgs>(args: Prisma.SelectSubset<T, Prisma.AuditLogFindUniqueArgs>) {
    return this.prisma.persistence.auditLog.findUnique(args);
  }
  countAuditLog<T extends Prisma.AuditLogCountArgs>(args: Prisma.SelectSubset<T, Prisma.AuditLogCountArgs>) {
    return this.prisma.persistence.auditLog.count(args);
  }
  createAuditLog<T extends Prisma.AuditLogCreateArgs>(args: Prisma.SelectSubset<T, Prisma.AuditLogCreateArgs>) {
    return this.prisma.persistence.auditLog.create(args);
  }

  /** PostgreSQL itself ranks names, preserving database collation and equal-name ties. */
  async userNameRanks(ids: readonly number[], direction: 'asc' | 'desc') {
    if (!ids.length) return new Map<number, bigint>();
    const order = direction === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const rows = await this.prisma.persistence.$queryRaw<Array<{ id: number; rank: bigint }>>`
      SELECT id, DENSE_RANK() OVER (ORDER BY name ${order}) AS rank
      FROM users WHERE id IN (${Prisma.join([...new Set(ids)])})
    `;
    return new Map(rows.map((row) => [row.id, row.rank]));
  }

  numberingReferences(): TransactionNumberReferences {
    return {
      module: (code) => this.prisma.persistence.module.findFirst({ where: { code, isActive: true }, select: { id: true } }),
      units: (companyId, activeOnly) =>
        this.prisma.persistence.companyUnit.findMany({
          where: { companyId, ...(activeOnly ? { isActive: true, type: { in: NumberingUnitTypes } } : {}) },
          select: { id: true },
          ...(activeOnly ? { orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }] } : {}),
        }),
      branch: (companyId, id) =>
        this.prisma.persistence.companyUnit.findFirst({ where: { companyId, id, isActive: true, type: { in: NumberingUnitTypes } }, select: { id: true } }),
    };
  }

  async assertCompanyAccess(user: AuthUser, companyId: number) {
    await this.context.assertCompanyAccess(user, companyId);
  }

  /** Legacy tax access permits any membership except REMOVED and unaccepted invitations; do not silently tighten it. */
  async assertNotRemovedCompanyMembership(user: AuthUser, companyId: number) {
    const verified = getVerifiedCompanyContext(user);
    if (verified) return this.context.assertCompanyAccess(user, companyId);
    if (user.role === AppRole.SUPER_ADMIN) return;
    const membership = await this.prisma.persistence.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId } },
      select: { status: true },
    });
    if (!membership || membership.status === 'REMOVED' || membership.status === 'INVITED') throw new NotFoundException('Company not found.');
  }

  async assertCompanyAdminAccess(user: AuthUser, companyId: number, message: string) {
    const access = getVerifiedCompanyContext(user);
    if (access) {
      if (access.user.systemRole === 'SUPER_ADMIN') return;
      if (access.membership?.companyId === companyId && access.membership.status === 'ACTIVE' && access.membership.role === 'ADMIN') return;
      throw new ForbiddenException(message);
    }
    if (user.role === AppRole.SUPER_ADMIN) return;
    const membership = await this.prisma.persistence.membership.findUnique({
      where: { userId_companyId: { userId: user.id, companyId } },
      select: { role: true, status: true },
    });
    if (!membership || membership.status !== 'ACTIVE' || membership.role !== 'ADMIN') throw new ForbiddenException(message);
  }

  async auditUserNames(ids: Array<number | null | undefined>) {
    return resolveAuditUserNames(this.prisma.persistence, ids);
  }

  async companies(ids: readonly number[]): Promise<Company[]> {
    return ids.length ? this.prisma.persistence.company.findMany({ where: { id: { in: [...new Set(ids)] } } }) : [];
  }

  async units(companyId: number, ids?: readonly number[]): Promise<CompanyUnit[]> {
    return this.prisma.persistence.companyUnit.findMany({ where: { companyId, ...(ids ? { id: { in: [...new Set(ids)] } } : {}) } });
  }

  async activeCompanyUnits(companyId: number): Promise<CompanyUnit[]> {
    return this.prisma.persistence.companyUnit.findMany({ where: { companyId, isActive: true }, orderBy: [{ type: 'asc' }, { name: 'asc' }] });
  }

  async users(ids: readonly number[]): Promise<Array<Pick<User, 'id' | 'name' | 'email'>>> {
    return ids.length ? this.prisma.persistence.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, email: true } }) : [];
  }

  async modules(ids: readonly number[]): Promise<Module[]> {
    return ids.length ? this.prisma.persistence.module.findMany({ where: { id: { in: [...new Set(ids)] } } }) : [];
  }

  /** Enrichment preserves input order/cardinality; never use it for filtering/pagination. */
  async transactionProfiles<T extends { companyId: number; branchUnitId?: number | null }>(rows: readonly T[]) {
    const companyIds = [...new Set(rows.map((row) => row.companyId))];
    const [companies, units]: [Company[], CompanyUnit[]] = await Promise.all([
      this.companies(companyIds),
      rows.some((row) => row.branchUnitId != null)
        ? this.prisma.persistence.companyUnit.findMany({
            where: { companyId: { in: companyIds }, id: { in: [...new Set(rows.flatMap((row) => (row.branchUnitId == null ? [] : [row.branchUnitId])))] } },
          })
        : [],
    ]);
    const companyById = new Map(companies.map((row) => [row.id, row] as const));
    const unitById = new Map(units.map((row) => [row.id, row] as const));
    return rows.map((row) => {
      const unit = row.branchUnitId == null ? null : (unitById.get(row.branchUnitId) ?? null);
      return { ...row, company: companyById.get(row.companyId) ?? null, branchUnit: unit?.companyId === row.companyId ? unit : null };
    });
  }
}
