import { domainPrismaClientOptions, type PrismaDomain } from './postgres-url';

/** Deployment remains on the existing DB until an explicit approved cutover. */
export function activePersistenceOptions(domain: PrismaDomain, environment: NodeJS.ProcessEnv = process.env) {
  const mode = environment.PRISMA_PERSISTENCE_MODE ?? 'legacy';
  if (mode === 'domains') return { target: 'domain' as const, options: domainPrismaClientOptions(domain, environment) };
  if (mode !== 'legacy') throw new Error('PRISMA_PERSISTENCE_MODE must be legacy or domains.');
  if (!environment.DATABASE_URL) throw new Error('DATABASE_URL is required for legacy persistence.');
  return { target: 'legacy' as const, options: { datasources: { db: { url: environment.DATABASE_URL } } } };
}
