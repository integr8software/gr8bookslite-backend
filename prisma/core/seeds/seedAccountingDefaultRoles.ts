import { corePrisma } from '../../seeds/prismaClient';
import { AccountingDefaultRoles, toRolePermissions } from './accountingDefaultRoles';

/** Upserts the accounting roles as master default roles applied to every company (see company-bootstrap `default-roles`). */
export async function seedAccountingDefaultRoles() {
  for (const role of AccountingDefaultRoles) {
    const data = {
      name: role.name,
      description: role.description,
      applicability: 'ALL' as const,
      isActive: true,
      systemCodes: ['ACCOUNTING'],
      permissions: toRolePermissions(role.access) as unknown as object[],
    };
    await corePrisma.masterDefaultRole.upsert({ where: { code: role.code }, update: data, create: { code: role.code, ...data } });
  }
}
