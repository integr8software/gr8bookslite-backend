import path from 'node:path';
import { config as loadEnvironment } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { deriveServerUrl, domainDatabaseUrlVariable, resolveDomainDatabaseUrl, type PrismaDomain } from '../src/prisma/postgres-url';

export function createDomainPrismaConfig(domain: PrismaDomain) {
  loadEnvironment({ path: path.resolve(__dirname, '../.env'), override: false, quiet: true });
  const serverUrl = process.env.POSTGRES_URL ?? deriveServerUrl(process.env.DATABASE_URL);
  const url = resolveDomainDatabaseUrl(serverUrl, domain);
  // Private CLI value, derived from POSTGRES_URL; users never configure this.
  process.env[domainDatabaseUrlVariable(domain)] = url;
  return defineConfig({
    engine: 'classic',
    schema: '.',
    migrations: { path: 'migrations' },
    datasource: { url, directUrl: url },
  });
}
