import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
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

@Injectable()
export class ApproverSetupsService {
  constructor(
    private readonly prisma: BooksPrismaService,
    private readonly core: CoreLookupService,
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
    const approverUserIds = await this.getValidApproverUserIds(companyId, dto.approverUserIds);
    const moduleScope = dto.moduleScope.trim();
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
    const approverUserIds = await this.getValidApproverUserIds(companyId, dto.approverUserIds);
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

    return {
      items: await Promise.all(items.map((item) => this.mapSetup(item))),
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
    const users = await this.core.findManyUsers({
      where: {
        memberships: {
          some: {
            companyId,
          },
        },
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

  private async getValidApproverUserIds(companyId: number, userIds: number[]) {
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

    return approverUserIds;
  }

  private async mapSetup(setup: ApproverSetupWithApprovers) {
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
