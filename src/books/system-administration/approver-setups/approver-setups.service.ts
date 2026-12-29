import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { PermissionService } from '../../../common/access/permissions/permission.service';
import { CreateApproverSetupDto } from './dto/create-approver-setup.dto';
import {
  ApproverSetupModulesResponse,
  ApproverSetupsPaginatedResponse,
  ApproverSetupUserResponse,
  CreateApproverSetupResponse,
} from './types/approver-setup-response.type';
import { GetApproverSetupsQueryDto, GetApproverSetupUsersQueryDto } from './dto/get-approver-setups-query.dto';
import { mapApproverSetup } from './mappers/approver-setup.mapper';

const ApproverSetupInclude = {
  approvers: {
    orderBy: {
      sequence: 'asc',
    },
  },
} satisfies Prisma.ApproverSetupInclude;
type ApproverSetupWithApprovers = Prisma.ApproverSetupGetPayload<{ include: typeof ApproverSetupInclude }>;

/** The Approval Management module and its primary permission share this code. */
const ApprovalManagementPermissionCode = 'AM';
const ApproverPermissionActionsSelect = {
  canView: true,
  canCreate: true,
  canUpdate: true,
  canCancel: true,
  canUncancel: true,
  canExport: true,
  permission: { select: { code: true, module: { select: { code: true } } } },
} as const;

/** The AM permission, plus every permission of the approver setup's transaction module when one is given. */
function approverPermissionWhere(moduleCode?: string): CorePrisma.PermissionWhereInput {
  return {
    isActive: true,
    OR: [{ code: ApprovalManagementPermissionCode }, ...(moduleCode ? [{ module: { code: moduleCode } }] : [])],
  };
}

function approverRolePermissionsSelect(moduleCode?: string) {
  return {
    permissions: { where: { permission: approverPermissionWhere(moduleCode) }, select: ApproverPermissionActionsSelect },
  } satisfies CorePrisma.CompanyRoleSelect;
}

@Injectable()
export class ApproverSetupsService {
  constructor(
    private readonly prisma: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly permissions: PermissionService,
  ) {}

  async findModules(): Promise<ApproverSetupModulesResponse> {
    const modules = await this.core.findManyModules({
      where: {
        OR: ApproverSetupModuleTypeWhere,
        isActive: true,
      },
      select: {
        code: true,
        id: true,
        name: true,
      },
      orderBy: {
        name: 'asc',
      },
    });

    return { modules };
  }

  async create(user: AuthUser, dto: CreateApproverSetupDto): Promise<CreateApproverSetupResponse> {
    const companyId = this.getCompanyContext(user);
    const moduleScope = dto.moduleScope.trim();
    const approverUserIds = await this.getValidApproverUserIds(companyId, dto.approverUserIds, moduleScope);
    const type = dto.type.trim();
    const moduleInfo = await this.core.findFirstModule({
      where: { code: moduleScope },
      select: { name: true },
    });

    const existing = await this.prisma.persistence.approverSetup.findFirst({
      where: {
        companyId,
        moduleScope,
        type,
      },
    });

    if (existing) {
      throw new BadRequestException(`Approver setup for module "${moduleScope}" with type "${type}" already exists.`);
    }

    const setup = await this.prisma.persistence.$transaction(async (tx) => {
      const createdSetup = await tx.approverSetup.create({
        data: {
          companyId,
          approverCondition: dto.approverCondition.trim(),
          levelName: dto.levelName.trim(),
          type,
          status: dto.status.trim(),
          level: dto.level ?? null,
          moduleScope,
          validUntil: getApproverSetupValidUntil(dto),
          approvers: {
            create: approverUserIds.map((userId, index) => ({
              userId,
              sequence: index + 1,
              moduleScope,
            })),
          },
        },
        include: ApproverSetupInclude,
      });

      const existingRule = await tx.approvalRule.findFirst({
        where: {
          companyId,
          moduleScope,
          status: 'Active',
        },
      });

      if (!existingRule) {
        await tx.approvalRule.create({
          data: {
            amount: '',
            amountRule: 'greaterThan',
            approverSetupId: createdSetup.id,
            companyId,
            description: 'Default approval rule from approver setup',
            moduleName: moduleInfo?.name ?? moduleScope,
            moduleScope,
            routeName: createdSetup.levelName || 'Default Route',
            ruleType: 'default',
            status: 'Active',
          },
        });
      }

      return createdSetup;
    });

    return {
      message: 'Approver setup created.',
      setup: await this.mapSetup(setup),
    };
  }

  async update(user: AuthUser, setupId: string, dto: CreateApproverSetupDto): Promise<CreateApproverSetupResponse> {
    const companyId = this.getCompanyContext(user);
    const approverUserIds = await this.getValidApproverUserIds(companyId, dto.approverUserIds, dto.moduleScope.trim());
    await this.assertSetupBelongsToCompany(companyId, setupId);
    const moduleScope = dto.moduleScope.trim();
    const type = dto.type.trim();

    const duplicate = await this.prisma.persistence.approverSetup.findFirst({
      where: {
        companyId,
        moduleScope,
        type,
        id: { not: setupId },
      },
    });

    if (duplicate) {
      throw new BadRequestException(`Approver setup for module "${moduleScope}" with type "${type}" already exists.`);
    }

    const setup = await this.prisma.persistence.$transaction(async (tx) => {
      await tx.approverSetupUser.deleteMany({
        where: {
          approverSetupId: setupId,
        },
      });

      return tx.approverSetup.update({
        where: {
          id: setupId,
        },
        data: {
          approverCondition: dto.approverCondition.trim(),
          levelName: dto.levelName.trim(),
          type,
          status: dto.status.trim(),
          level: dto.level ?? null,
          moduleScope,
          validUntil: getApproverSetupValidUntil(dto),
          approvers: {
            create: approverUserIds.map((userId, index) => ({
              userId,
              sequence: index + 1,
              moduleScope,
            })),
          },
        },
        include: ApproverSetupInclude,
      });
    });

    return {
      message: 'Approver setup updated.',
      setup: await this.mapSetup(setup),
    };
  }

  async updateStatus(user: AuthUser, setupId: string, status: string): Promise<CreateApproverSetupResponse> {
    const companyId = this.getCompanyContext(user);
    await this.assertSetupBelongsToCompany(companyId, setupId);

    const setup = await this.prisma.persistence.approverSetup.update({
      where: {
        id: setupId,
      },
      data: {
        status: status.trim(),
      },
      include: ApproverSetupInclude,
    });

    return {
      message: 'Approver setup status updated.',
      setup: await this.mapSetup(setup),
    };
  }

  async remove(user: AuthUser, setupId: string) {
    const companyId = this.getCompanyContext(user);
    await this.assertSetupBelongsToCompany(companyId, setupId);

    await this.prisma.persistence.approverSetup.delete({
      where: {
        id: setupId,
      },
    });

    return {
      message: 'Approver setup deleted.',
      id: setupId,
    };
  }

  async findAll(user: AuthUser, query: GetApproverSetupsQueryDto): Promise<ApproverSetupsPaginatedResponse> {
    const companyId = this.getCompanyContext(user);
    const page = Math.max(query.page, 1);
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const where: Prisma.ApproverSetupWhereInput = {
      companyId,
    };

    const [items, total] = await this.prisma.persistence.$transaction([
      this.prisma.persistence.approverSetup.findMany({
        where,
        include: ApproverSetupInclude,
        orderBy: {
          createdAt: 'desc',
        },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.persistence.approverSetup.count({ where }),
    ]);

    // Roles can change after a setup is saved; flag approvers who would now be refused at decision time.
    const eligibleByScope = new Map<string, Set<number>>();
    for (const moduleScope of new Set(items.map((item) => item.moduleScope))) {
      const userIds = [
        ...new Set(items.filter((item) => item.moduleScope === moduleScope).flatMap((item) => item.approvers.map((approver) => approver.userId))),
      ];
      eligibleByScope.set(moduleScope, new Set(await this.findApprovalManagementUserIds(companyId, userIds, moduleScope)));
    }

    return {
      items: await Promise.all(items.map((item) => this.mapSetup(item, eligibleByScope.get(item.moduleScope)))),
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    };
  }

  async findCompanyUsers(user: AuthUser, query: GetApproverSetupUsersQueryDto): Promise<ApproverSetupUserResponse[]> {
    const companyId = this.getCompanyContext(user);
    const page = Math.max(query.page, 1);
    const limit = Math.min(Math.max(query.limit, 1), 100);
    const search = query.search?.trim();
    const approvalManagementUserIds = await this.findApprovalManagementUserIds(companyId, undefined, query.moduleCode?.trim() || undefined);
    const users = await this.core.findManyUsers({
      where: {
        id: { in: approvalManagementUserIds },
        ...(search
          ? {
              OR: [
                {
                  name: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
                {
                  email: {
                    contains: search,
                    mode: 'insensitive',
                  },
                },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
      orderBy: {
        name: 'asc',
      },
      skip: (page - 1) * limit,
      take: limit,
    });

    return users;
  }

  private getCompanyContext(user: AuthUser) {
    if (!user.companyId) {
      throw new ForbiddenException('An active company context is required.');
    }

    return user.companyId;
  }

  private async assertSetupBelongsToCompany(companyId: number, setupId: string) {
    const setup = await this.prisma.persistence.approverSetup.findFirst({
      where: {
        id: setupId,
        companyId,
      },
      select: {
        id: true,
      },
    });

    if (!setup) {
      throw new NotFoundException('Approver setup not found.');
    }
  }

  private async getValidApproverUserIds(companyId: number, userIds: number[], moduleCode: string) {
    const approverUserIds = [...new Set(userIds)];
    const existingUsers = await this.core.findManyUsers({
      where: {
        id: { in: approverUserIds },
        memberships: { some: { companyId } },
      },
      select: {
        id: true,
      },
    });

    if (existingUsers.length !== approverUserIds.length) {
      const existingUserIds = new Set(existingUsers.map((user) => user.id));
      const missingIds = approverUserIds.filter((userId) => !existingUserIds.has(userId));
      throw new BadRequestException(`Approver user ids do not belong to this company: ${missingIds.join(', ')}`);
    }

    const approvalManagementUserIds = new Set(await this.findApprovalManagementUserIds(companyId, approverUserIds));
    const usersWithoutAccess = approverUserIds.filter((userId) => !approvalManagementUserIds.has(userId));

    if (usersWithoutAccess.length > 0) {
      throw new BadRequestException(`Approver user ids have no access to Approval Management: ${usersWithoutAccess.join(', ')}`);
    }

    const moduleUserIds = new Set(await this.findApprovalManagementUserIds(companyId, approverUserIds, moduleCode));
    const usersWithoutModuleAccess = approverUserIds.filter((userId) => !moduleUserIds.has(userId));

    if (usersWithoutModuleAccess.length > 0) {
      throw new BadRequestException(`Approver user ids have no access to module ${moduleCode}: ${usersWithoutModuleAccess.join(', ')}`);
    }

    return approverUserIds;
  }

  /**
   * Active members who can open Approval Management: company admins, or members whose roles and
   * overrides grant any action on its primary permission (the same rule that shows it in the sidebar).
   * With a module code, non-admins must also hold any action on a permission of that transaction module.
   */
  private async findApprovalManagementUserIds(companyId: number, userIds?: number[], moduleCode?: string): Promise<number[]> {
    const memberships = await this.core.findManyMemberships({
      where: {
        companyId,
        status: 'ACTIVE',
        ...(userIds ? { userId: { in: userIds } } : {}),
      },
      select: {
        userId: true,
        role: true,
        companyRole: { select: approverRolePermissionsSelect(moduleCode) },
        unitAccess: { select: { companyRole: { select: approverRolePermissionsSelect(moduleCode) } } },
        permissionOverrides: { where: { permission: approverPermissionWhere(moduleCode) }, select: ApproverPermissionActionsSelect },
      },
    });

    return memberships
      .filter(
        (membership) =>
          membership.role === 'ADMIN' ||
          (this.permissions
            .computePermissions(membership, [ApprovalManagementPermissionCode])
            .some((key) => key.startsWith(`${ApprovalManagementPermissionCode}:`)) &&
            (!moduleCode || this.permissions.computePermissions(membership, [moduleCode]).length > 0)),
      )
      .map((membership) => membership.userId);
  }

  private async mapSetup(setup: ApproverSetupWithApprovers, eligibleUserIds?: Set<number>) {
    const userIds = setup.approvers.map((approver) => approver.userId);
    const users = await this.core.findManyUsers({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const userById = new Map(users.map((user) => [user.id, user] as const));
    const missingIds = userIds.filter((id) => !userById.has(id));
    if (missingIds.length) {
      throw new NotFoundException(`Approver user records are unavailable: ${missingIds.join(', ')}`);
    }

    return mapApproverSetup({
      ...setup,
      approversWithoutAccess: eligibleUserIds ? userIds.filter((id) => !eligibleUserIds.has(id)) : [],
      approvers: setup.approvers.map((approver) => ({
        user: userById.get(approver.userId)!,
      })),
    });
  }
}

const ApproverSetupModuleTypeWhere = [
  { type: { array_contains: ['transaction'] } },
  { type: { array_contains: ['Transaction'] } },
] satisfies CorePrisma.ModuleWhereInput[];

function getApproverSetupValidUntil(dto: CreateApproverSetupDto) {
  if (dto.type.trim() !== 'Temporary') {
    return null;
  }

  if (!dto.validUntil?.trim()) {
    throw new BadRequestException('Enter a valid until date.');
  }

  const validUntil = new Date(`${dto.validUntil.trim().slice(0, 10)}T00:00:00.000Z`);

  if (Number.isNaN(validUntil.getTime())) {
    throw new BadRequestException('Enter a valid until date.');
  }

  return validUntil;
}
