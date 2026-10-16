import { AccessScopeLevel, CompanyRoleType, Prisma, type CompanyRole, type MasterDefaultRole } from '#gr8neo/prisma/core';

type RoleFlags = { canView: boolean; canCreate: boolean; canUpdate: boolean; canCancel: boolean; canUncancel: boolean; canExport: boolean };
/** Only Core scalar operations: usable by Core clients and existing legacy transactions. */
export interface DefaultRoleSeedClient {
  masterDefaultRole?: {
    findMany(args: { where: { isActive: true; OR: Array<{ applicability: 'ALL' | 'NEW_ONLY' }> }; orderBy: { id: 'asc' } }): Promise<MasterDefaultRole[]>;
  };
  companyUnit: { findMany(args: { where: { companyId: number }; select: { id: true } }): Promise<Array<{ id: number }>> };
  companyRole: {
    findFirst(args: { where: { companyId: number; unitId: number | null; code: string } }): Promise<CompanyRole | null>;
    create(args: {
      data: {
        companyId: number;
        unitId: number | null;
        code: string;
        name: string;
        description: string | null;
        roleType: CompanyRoleType;
        scopeLevel: AccessScopeLevel;
        isSystem: boolean;
        isActive: boolean;
      };
    }): Promise<CompanyRole>;
    update(args: { where: { id: number }; data: { name: string; description: string | null; isActive: boolean } }): Promise<CompanyRole>;
  };
  permission: { findMany(args: { where: { code: { in: string[] } }; select: { id: true; code: true } }): Promise<Array<{ id: number; code: string }>> };
  companyRolePermission: {
    upsert(args: {
      where: { companyRoleId_permissionId: { companyRoleId: number; permissionId: number } };
      update: RoleFlags;
      create: RoleFlags & { companyRoleId: number; permissionId: number };
    }): Promise<unknown>;
  };
}

export interface MasterRoleSeedPermissionItem {
  moduleCode: string;
  canView?: boolean;
  canCreate?: boolean;
  canUpdate?: boolean;
  canCancel?: boolean;
  canUncancel?: boolean;
  canExport?: boolean;
}

export interface MasterRoleSeedInput {
  code: string;
  name: string;
  description: string | null;
  permissions?: Prisma.JsonValue | MasterRoleSeedPermissionItem[];
  isActive?: boolean;
}

export async function seedCompanyDefaultRoles(tx: DefaultRoleSeedClient, companyId: number) {
  const client = tx;
  if (!client.masterDefaultRole?.findMany) return;

  const defaultRoles = await client.masterDefaultRole.findMany({
    where: {
      isActive: true,
      OR: [{ applicability: 'ALL' }, { applicability: 'NEW_ONLY' }],
    },
    orderBy: { id: 'asc' },
  });

  for (const role of defaultRoles) {
    await applyDefaultRoleToCompany(tx, role, companyId);
  }
}

export async function seedUnitDefaultRoles(tx: DefaultRoleSeedClient, companyId: number, unitId: number) {
  const client = tx;
  if (!client.masterDefaultRole?.findMany) return;

  const defaultRoles = await client.masterDefaultRole.findMany({
    where: {
      isActive: true,
      OR: [{ applicability: 'ALL' }, { applicability: 'NEW_ONLY' }],
    },
    orderBy: { id: 'asc' },
  });

  for (const role of defaultRoles) {
    await applyRoleToUnit(tx, role, companyId, unitId);
  }
}

export async function applyDefaultRoleToCompany(tx: DefaultRoleSeedClient, role: MasterRoleSeedInput, companyId: number) {
  // Find all units/branches of the company
  const units = await tx.companyUnit.findMany({
    where: { companyId },
    select: { id: true },
  });

  if (units.length > 0) {
    // Apply to all branch units so branch admins and users see the role in their branch
    for (const unit of units) {
      await applyRoleToUnit(tx, role, companyId, unit.id);
    }
  } else {
    // If company has no units yet, keep base role at company level
    await applyRoleToUnit(tx, role, companyId, null);
  }
}

async function applyRoleToUnit(tx: DefaultRoleSeedClient, role: MasterRoleSeedInput, companyId: number, unitId: number | null) {
  let companyRole = await tx.companyRole.findFirst({
    where: {
      companyId,
      unitId,
      code: role.code,
    },
  });

  const isActive = role.isActive !== undefined ? role.isActive : true;

  if (!companyRole) {
    companyRole = await tx.companyRole.create({
      data: {
        companyId,
        unitId,
        code: role.code,
        name: role.name,
        description: role.description,
        roleType: CompanyRoleType.CUSTOM,
        scopeLevel: unitId ? AccessScopeLevel.BRANCH : AccessScopeLevel.COMPANY,
        isSystem: false,
        isActive,
      },
    });
  } else {
    companyRole = await tx.companyRole.update({
      where: { id: companyRole.id },
      data: {
        name: role.name,
        description: role.description,
        isActive,
      },
    });
  }

  const rawPermissions = Array.isArray(role.permissions) ? (role.permissions as unknown as MasterRoleSeedPermissionItem[]) : [];
  if (rawPermissions.length === 0) return companyRole;

  const moduleCodes = rawPermissions.map((p) => String(p.moduleCode));
  const permissions = await tx.permission.findMany({
    where: { code: { in: moduleCodes } },
    select: { id: true, code: true },
  });
  const permissionMap = new Map(permissions.map((p) => [p.code, p.id]));

  for (const item of rawPermissions) {
    const permissionId = permissionMap.get(item.moduleCode);
    if (!permissionId) continue;

    await tx.companyRolePermission.upsert({
      where: {
        companyRoleId_permissionId: {
          companyRoleId: companyRole.id,
          permissionId,
        },
      },
      update: {
        canView: Boolean(item.canView),
        canCreate: Boolean(item.canCreate),
        canUpdate: Boolean(item.canUpdate),
        canCancel: Boolean(item.canCancel),
        canUncancel: Boolean(item.canUncancel),
        canExport: Boolean(item.canExport),
      },
      create: {
        companyRoleId: companyRole.id,
        permissionId,
        canView: Boolean(item.canView),
        canCreate: Boolean(item.canCreate),
        canUpdate: Boolean(item.canUpdate),
        canCancel: Boolean(item.canCancel),
        canUncancel: Boolean(item.canUncancel),
        canExport: Boolean(item.canExport),
      },
    });
  }

  return companyRole;
}
