import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config as loadEnvironment } from 'dotenv';
import { deriveServerUrl, domainDatabaseUrlVariable, isPrismaDomain, resolveDomainDatabaseUrl } from '../../src/prisma/postgres-url';
import { assertDomainDatabaseEnvironment } from './env/database-guard.cjs';

const projectRoot = path.resolve(__dirname, '../..');

export function buildDomainPrismaCommand(
  domain: string,
  action: string,
  environment: NodeJS.ProcessEnv,
  root = projectRoot,
): { args: string[]; environment: NodeJS.ProcessEnv } {
  if (!isPrismaDomain(domain)) throw new Error('Unknown Prisma domain.');
  const commands: Record<string, string[]> = {
    validate: ['validate'],
    generate: ['generate'],
    status: ['migrate', 'status'],
    reset: ['migrate', 'reset', '--force', '--skip-seed'],
    'migrate-dev': ['migrate', 'dev'],
    'migrate-deploy': ['migrate', 'deploy'],
  };
  if (!Object.prototype.hasOwnProperty.call(commands, action)) throw new Error('Unsupported domain Prisma action.');
  const serverUrl = environment.POSTGRES_URL ?? deriveServerUrl(environment.DATABASE_URL);
  const url = resolveDomainDatabaseUrl(serverUrl, domain);
  const args = [...commands[action]];
  assertDomainDatabaseEnvironment(environment, domain, url, ['prisma', ...args]);
  if (action === 'reset' || action.startsWith('migrate-')) {
    const migrations = path.join(root, 'prisma', domain, 'migrations');
    const hasBaseline = fs
      .readdirSync(migrations, { withFileTypes: true })
      .some((entry) => entry.isDirectory() && fs.existsSync(path.join(migrations, entry.name, 'migration.sql')));
    if (!hasBaseline) throw new Error('Domain migrations are blocked until an approved baseline exists.');
    if (environment.APP_ENV === 'production' && environment.CONFIRM_PRODUCTION_MIGRATION !== 'true') {
      throw new Error('CONFIRM_PRODUCTION_MIGRATION=true is required for domain production migrations.');
    }
  }
  args.push('--config', path.join(root, 'prisma', domain, 'prisma.config.ts'));
  return { args, environment: { ...environment, [domainDatabaseUrlVariable(domain)]: url } };
}

export function runDomainPrisma(argv = process.argv.slice(2)) {
  if (argv.length !== 2) throw new Error('Usage: run-domain-prisma.ts <core|books|payroll|crm> <validate|generate|status|reset|migrate-dev|migrate-deploy>');
  loadEnvironment({ path: path.join(projectRoot, '.env'), override: false, quiet: true });
  const command = buildDomainPrismaCommand(argv[0], argv[1], process.env);
  const result = spawnSync(process.execPath, [path.join(projectRoot, 'node_modules/prisma/build/index.js'), ...command.args], {
    cwd: projectRoot,
    env: command.environment,
    stdio: 'inherit',
  });
  if (result.error) throw new Error('Unable to start the domain Prisma CLI.');
  return result.status ?? 1;
}

if (require.main === module) {
  try {
    process.exitCode = runDomainPrisma();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Domain Prisma command failed.');
    process.exitCode = 1;
  }
}
