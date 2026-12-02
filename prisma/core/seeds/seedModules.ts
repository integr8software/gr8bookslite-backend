import { ModuleCategory } from '#gr8neo/prisma/core';
import { corePrisma } from '../../seeds/prismaClient';
import { ModuleCatalog } from './moduleCatalog';

const ExcludedModuleCodes = ['TXM'];

/**
 * The migration preserves every former submodule ID and establishes the canonical
 * leaf catalog. Reseeding then normalizes that catalog before any dependent rows.
 */
export async function seedModules() {
  const activeModuleCodes = ModuleCatalog.map((module) => module.code);
  const activePermissionCodes = ModuleCatalog.flatMap((module) => [
    ...(module.numberingOnly ? [] : [module.code]),
    ...(module.extraPermissions ?? []).map((permission) => permission.code),
  ]);
  const inactiveModuleCodes = [...new Set([...ExcludedModuleCodes])];

  await corePrisma.permission.updateMany({
    where: {
      OR: [{ code: { in: inactiveModuleCodes } }, { code: { notIn: activePermissionCodes } }],
    },
    data: { isActive: false },
  });
  await corePrisma.module.updateMany({
    where: {
      OR: [{ code: { in: inactiveModuleCodes } }, { code: { notIn: activeModuleCodes } }],
    },
    data: { isActive: false },
  });

  for (const catalogModule of ModuleCatalog) {
    const module = await corePrisma.module.upsert({
      where: { code: catalogModule.code },
      update: {
        name: catalogModule.name,
        icon: catalogModule.icon ?? null,
        category: catalogModule.category ?? ModuleCategory.STANDARD,
        type: catalogModule.type ?? [],
        system: catalogModule.system ?? 'BOOKS',
        isActive: true,
      },
      create: {
        code: catalogModule.code,
        name: catalogModule.name,
        icon: catalogModule.icon ?? null,
        category: catalogModule.category ?? ModuleCategory.STANDARD,
        type: catalogModule.type ?? [],
        system: catalogModule.system ?? 'BOOKS',
        isActive: true,
      },
    });

    // A numbering-only module keys a number sequence; it never grants access.
    if (catalogModule.numberingOnly) continue;

    await corePrisma.permission.upsert({
      where: { code: catalogModule.code },
      update: {
        moduleId: module.id,
        name: catalogModule.name,
        scopeLevel: 'BRANCH',
        requiresCompanyContext: true,
        isActive: true,
      },
      create: {
        moduleId: module.id,
        code: catalogModule.code,
        name: catalogModule.name,
        scopeLevel: 'BRANCH',
        requiresCompanyContext: true,
        isActive: true,
      },
    });

    // Upserted after the primary permission so it keeps the lower id within the module.
    for (const extraPermission of catalogModule.extraPermissions ?? []) {
      await corePrisma.permission.upsert({
        where: { code: extraPermission.code },
        update: {
          moduleId: module.id,
          name: extraPermission.name,
          scopeLevel: 'BRANCH',
          requiresCompanyContext: true,
          isActive: true,
        },
        create: {
          moduleId: module.id,
          code: extraPermission.code,
          name: extraPermission.name,
          scopeLevel: 'BRANCH',
          requiresCompanyContext: true,
          isActive: true,
        },
      });
    }
  }
}
