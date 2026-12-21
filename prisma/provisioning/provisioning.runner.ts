import { createHash } from 'node:crypto';
import { collectPermissionArchitectureMetrics, printPermissionArchitectureMetrics } from '../scripts/permissionArchitectureMetrics';
import { prisma } from '../seeds/prismaClient';
import { seedModules } from '../core/seeds/seedModules';
import { seedModuleSystems } from '../core/seeds/seedModuleSystems';
import { seedPartyEntityTypes } from '../books/seeds/seedPartyEntityTypes';
import { seedSubscriptionPlans } from '../core/seeds/seedSubscriptionPlans';
import { seedAccountingDefaultRoles } from '../core/seeds/seedAccountingDefaultRoles';
import { seedTaxes } from '../books/seeds/seedTaxes';
import { seedTaxPostingRules } from '../../src/books/tax/seed/tax.seed';

export type ProvisionResult = {
  checksum: string;
  stepCount: number;
  version: string;
};

export const PlatformProvisionVersion = '2026.12.21.0';

const ProvisionSteps = [
  'platform-catalog',
  'module-systems',
  'party-entity-types',
  'subscription-plans',
  'accounting-default-roles',
  'taxes',
  'tax-posting-rules',
] as const;

export function buildProvisionChecksum() {
  return createHash('sha256')
    .update(
      JSON.stringify({
        steps: ProvisionSteps,
        version: PlatformProvisionVersion,
      }),
    )
    .digest('hex');
}

export async function runPlatformProvision(): Promise<ProvisionResult> {
  const checksum = buildProvisionChecksum();
  const appliedBy = process.env.PLATFORM_PROVISION_APPLIED_BY || process.env.APP_ENV || 'manual';

  const before = await collectPermissionArchitectureMetrics(prisma);
  printPermissionArchitectureMetrics('Before platform provision:', before);

  console.log('Provisioning platform catalog.');
  await seedModules();

  console.log('Provisioning module systems and sidebar templates.');
  await seedModuleSystems();

  console.log('Provisioning party entity types.');
  await seedPartyEntityTypes();

  console.log('Provisioning subscription plan system links.');
  await seedSubscriptionPlans();

  console.log('Provisioning accounting default roles.');
  await seedAccountingDefaultRoles();

  console.log('Provisioning taxes.');
  await seedTaxes();

  console.log('Provisioning tax posting rules.');
  await seedTaxPostingRules(prisma);

  await prisma.platformVersion.upsert({
    where: { id: 1 },
    update: {
      appliedAt: new Date(),
      appliedBy,
      checksum,
      currentVersion: PlatformProvisionVersion,
      status: 'APPLIED',
    },
    create: {
      id: 1,
      appliedBy,
      checksum,
      currentVersion: PlatformProvisionVersion,
      status: 'APPLIED',
    },
  });

  const after = await collectPermissionArchitectureMetrics(prisma);
  printPermissionArchitectureMetrics('After platform provision:', after);

  console.log(`Platform provision complete: version=${PlatformProvisionVersion} checksum=${checksum}`);

  return {
    checksum,
    stepCount: ProvisionSteps.length,
    version: PlatformProvisionVersion,
  };
}
