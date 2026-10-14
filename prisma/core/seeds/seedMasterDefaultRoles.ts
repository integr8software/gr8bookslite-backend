import { MasterDefaultRoleCatalog } from './masterDefaultRoleCatalog';
import { prisma } from '../../seeds/prismaClient';

export async function seedMasterDefaultRoles() {
  for (const role of MasterDefaultRoleCatalog) {
    await prisma.masterDefaultRole.upsert({
      where: { code: role.code },
      update: {
        name: role.name,
        description: role.description,
        applicability: role.applicability,
        isActive: role.isActive,
        systemCodes: role.systemCodes,
        permissions: role.permissions,
        companyIds: role.companyIds,
      },
      create: {
        code: role.code,
        name: role.name,
        description: role.description,
        applicability: role.applicability,
        isActive: role.isActive,
        systemCodes: role.systemCodes,
        permissions: role.permissions,
        companyIds: role.companyIds,
      },
    });
  }
}
