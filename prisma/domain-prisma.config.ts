import path from 'node:path';
import { config as loadEnvironment } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { domainDatabaseUrlVariable, resolveDomainDatabaseUrl, type PrismaDomain } from '../src/prisma/postgres-url';

export function createDomainPrismaConfig(domain: PrismaDomain) {
  loadEnvironment({ path: path.resolve(__dirname, '../.env'), override: false, quiet: true });
  const url = resolveDomainDatabaseUrl(process.env.POSTGRES_URL, domain);
  // Private CLI value, derived from POSTGRES_URL; users never configure this.
  process.env[domainDatabaseUrlVariable(domain)] = url;
  return defineConfig({
    engine: 'classic',
    schema: '.',
    migrations: { path: 'migrations' },
    datasource: { url, directUrl: url },
  });
}
