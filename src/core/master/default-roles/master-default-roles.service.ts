import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyRoleType, MasterDefaultRole, Prisma } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import {
  CreateMasterDefaultRoleDto,
  QueryMasterDefaultRolesDto,
  UpdateMasterDefaultRoleDto,
  UpdateMasterDefaultRoleStatusDto,
} from './dto/master-default-role.dto';
import { applyDefaultRoleToCompany } from './seed/master-default-roles.seed';

export interface MasterRolePermissionJson {
  moduleCode?: string;
  canView?: boolean;
  canCreate?: boolean;
  canUpdate?: boolean;
  canCancel?: boolean;
  canUncancel?: boolean;
  canExport?: boolean;
}

export type MasterDefaultRoleFormatted = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  applicability: string;
  isActive: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  systemCodes: string[];
  systemNames: string[];
  moduleCount: number;
  modules: Array<{
    moduleCode: string;
    canView: boolean;
    canCreate: boolean;
    canUpdate: boolean;
    canCancel: boolean;
    canUncancel: boolean;
    canExport: boolean;
    actions: string[];
  }>;
  selectedCompanyIds: number[];
  selectedCompanyNames: string[];
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class MasterDefaultRolesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async listDefaultRoles(query?: QueryMasterDefaultRolesDto) {
    const roles = await this.prisma.masterDefaultRole.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    const systems = await this.prisma.moduleSystem.findMany({
      select: { code: true, name: true },
    });
    const systemNameMap = new Map(systems.map((s) => [s.code, s.name]));

    const allCompanyIds = Array.from(new Set(roles.flatMap((r) => this.extractNumberArray(r.companyIds))));

    const companies = allCompanyIds.length
      ? await this.prisma.company.findMany({
          where: { id: { in: allCompanyIds } },
          select: { id: true, name: true },
        })
      : [];
    const companyNameMap = new Map(companies.map((c) => [c.id, c.name]));

    const formattedRoles = roles.map((role) => this.formatRole(role, systemNameMap, companyNameMap));

    const filtered = formattedRoles.filter((role) => {
      if (query?.status) {
        if (query.status === 'ACTIVE' && !role.isActive) return false;
        if (query.status === 'INACTIVE' && role.isActive) return false;
      }
      if (query?.applicability && role.applicability !== query.applicability) {
        return false;
      }
      if (query?.system && query.system !== 'ALL') {
        if (!role.systemCodes.includes(query.system)) return false;
      }
      if (query?.search) {
        const term = query.search.trim().toLowerCase();
        const matches =
          role.name.toLowerCase().includes(term) ||
          role.code.toLowerCase().includes(term) ||
          (role.description && role.description.toLowerCase().includes(term)) ||
          role.systemNames.some((n) => n.toLowerCase().includes(term)) ||
          role.selectedCompanyNames.some((n) => n.toLowerCase().includes(term));
        if (!matches) return false;
      }
      return true;
    });

    return { roles: filtered };
  }

  async getDefaultRole(id: number): Promise<{ role: MasterDefaultRoleFormatted }> {
    const role = await this.prisma.masterDefaultRole.findUnique({
      where: { id },
    });
    if (!role) {
      throw new NotFoundException(`Default role with ID ${id} not found.`);
    }

    const systems = await this.prisma.moduleSystem.findMany({
      select: { code: true, name: true },
    });
    const systemNameMap = new Map(systems.map((s) => [s.code, s.name]));

    const companyIds = this.extractNumberArray(role.companyIds);
    const companies = companyIds.length
      ? await this.prisma.company.findMany({
          where: { id: { in: companyIds } },
          select: { id: true, name: true },
        })
      : [];
    const companyNameMap = new Map(companies.map((c) => [c.id, c.name]));

    return { role: this.formatRole(role, systemNameMap, companyNameMap) };
  }

  async getContext() {
    const systems = await this.prisma.moduleSystem.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        modules: {
          where: { isActive: true, module: { isActive: true } },
          include: {
            module: {
              select: {
                id: true,
                code: true,
                name: true,
                description: true,
                icon: true,
              },
            },
          },
          orderBy: [{ sortOrder: 'asc' }, { module: { name: 'asc' } }],
        },
      },
    });

    const companies = await this.prisma.company.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, companyCode: true, slug: true },
      orderBy: [{ name: 'asc' }],
    });

    const mappedCompanies = companies.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.companyCode || c.slug,
    }));

    const mappedSystems = systems.map((sys) => ({
      id: sys.id,
      code: sys.code,
      name: sys.name,
      description: sys.description,
      modules: sys.modules.map((m) => ({
        id: m.module.id,
        code: m.module.code,
        name: m.module.name,
        description: m.module.description,
        icon: m.module.icon,
        systemCode: sys.code,
        supportedActions: ['view', 'create', 'update', 'cancel', 'uncancel', 'export'],
      })),
    }));

    return {
      systems: mappedSystems,
      companies: mappedCompanies,
    };
  }

  async createDefaultRole(dto: CreateMasterDefaultRoleDto) {
    const code = (dto.code || this.slugify(dto.name)).toUpperCase();

    const existing = await this.prisma.masterDefaultRole.findUnique({
      where: { code },
    });
    if (existing) {
      throw new BadRequestException(`Default role with code "${code}" already exists.`);
    }

    const created = await this.prisma.masterDefaultRole.create({
      data: {
        code,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        applicability: dto.applicability,
        isActive: dto.isActive ?? true,
        systemCodes: dto.systemCodes,
        permissions: dto.permissions as unknown as Prisma.InputJsonValue,
        companyIds: dto.companyIds ?? [],
      },
    });

    if (dto.syncToCompanies) {
      await this.propagateRole(created.id);
    }

    return this.getDefaultRole(created.id);
  }

  async updateDefaultRole(id: number, dto: UpdateMasterDefaultRoleDto) {
    const existing = await this.prisma.masterDefaultRole.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Default role with ID ${id} not found.`);
    }

    const data: Prisma.MasterDefaultRoleUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.description !== undefined) data.description = dto.description?.trim() || null;
    if (dto.applicability !== undefined) data.applicability = dto.applicability;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.systemCodes !== undefined) data.systemCodes = dto.systemCodes;
    if (dto.permissions !== undefined) {
      data.permissions = dto.permissions as unknown as Prisma.InputJsonValue;
    }
    if (dto.companyIds !== undefined) {
      data.companyIds = dto.companyIds;
    }

    await this.prisma.masterDefaultRole.update({
      where: { id },
      data,
    });

    // Edits always sync so existing company roles never drift from the master definition.
    await this.propagateRole(id);

    return this.getDefaultRole(id);
  }

  async updateStatus(id: number, dto: UpdateMasterDefaultRoleStatusDto) {
    const existing = await this.prisma.masterDefaultRole.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Default role with ID ${id} not found.`);
    }

    const updated = await this.prisma.masterDefaultRole.update({
      where: { id },
      data: { isActive: dto.isActive },
    });

    // Sync so company roles are activated/deactivated along with the master role.
    await this.propagateRole(updated.id);

    return this.getDefaultRole(updated.id);
  }

  async deleteDefaultRole(id: number) {
    const existing = await this.prisma.masterDefaultRole.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Default role with ID ${id} not found.`);
    }

    // Deactivate (never delete) company copies: holders keep using them, but they can no longer be assigned.
    const { count } = await this.prisma.companyRole.updateMany({
      where: { code: existing.code, roleType: CompanyRoleType.CUSTOM, isSystem: false },
      data: { isActive: false },
    });

    await this.prisma.masterDefaultRole.delete({
      where: { id },
    });

    return { success: true, message: `Default role "${existing.name}" deleted and deactivated in ${count} company roles.` };
  }

  async propagateRole(id: number) {
    const role = await this.prisma.masterDefaultRole.findUnique({
      where: { id },
    });
    if (!role) {
      throw new NotFoundException(`Default role with ID ${id} not found.`);
    }

    let targetCompanies: Array<{ id: number }> = [];
    if (role.applicability === 'ALL' || role.applicability === 'NEW_ONLY') {
      targetCompanies = await this.prisma.company.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true },
      });
    } else if (role.applicability === 'SELECTED') {
      const companyIds = this.extractNumberArray(role.companyIds);
      if (companyIds.length > 0) {
        targetCompanies = await this.prisma.company.findMany({
          where: { id: { in: companyIds }, status: 'ACTIVE' },
          select: { id: true },
        });
      }
    }

    for (const company of targetCompanies) {
      await applyDefaultRoleToCompany(this.prisma, role, company.id);
    }

    return {
      success: true,
      roleId: role.id,
      roleName: role.name,
      propagatedCompanyCount: targetCompanies.length,
      message: `Default role "${role.name}" propagated to ${targetCompanies.length} companies successfully.`,
    };
  }

  private formatRole(role: MasterDefaultRole, systemNameMap: Map<string, string>, companyNameMap: Map<number, string>): MasterDefaultRoleFormatted {
    const systemCodes = this.extractStringArray(role.systemCodes);
    const systemNames = systemCodes.map((code) => systemNameMap.get(code) || code);

    const companyIds = this.extractNumberArray(role.companyIds);
    const selectedCompanyNames = companyIds.map((cid) => companyNameMap.get(cid) || `Company #${cid}`);

    const rawPermissions = Array.isArray(role.permissions) ? (role.permissions as unknown as MasterRolePermissionJson[]) : [];
    const formattedPermissions = rawPermissions.map((p) => {
      const actions: string[] = [];
      if (p.canView) actions.push('view');
      if (p.canCreate) actions.push('create');
      if (p.canUpdate) actions.push('update');
      if (p.canCancel) actions.push('cancel');
      if (p.canUncancel) actions.push('uncancel');
      if (p.canExport) actions.push('export');

      return {
        moduleCode: String(p.moduleCode || ''),
        canView: Boolean(p.canView),
        canCreate: Boolean(p.canCreate),
        canUpdate: Boolean(p.canUpdate),
        canCancel: Boolean(p.canCancel),
        canUncancel: Boolean(p.canUncancel),
        canExport: Boolean(p.canExport),
        actions,
      };
    });

    return {
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      applicability: role.applicability,
      isActive: role.isActive,
      status: role.isActive ? 'ACTIVE' : 'INACTIVE',
      systemCodes,
      systemNames,
      moduleCount: formattedPermissions.length,
      modules: formattedPermissions,
      selectedCompanyIds: companyIds,
      selectedCompanyNames,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  private extractStringArray(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(String);
    return [];
  }

  private extractNumberArray(value: unknown): number[] {
    if (Array.isArray(value)) {
      return value.map((v) => Number(v)).filter((v) => !isNaN(v));
    }
    return [];
  }

  private slugify(text: string): string {
    return text
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }
}
