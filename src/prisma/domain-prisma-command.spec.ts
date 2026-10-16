import { buildDomainPrismaCommand } from '../../scripts/shared/run-domain-prisma';

describe('domain Prisma command planning (no child process or database)', () => {
  const environment = { APP_ENV: 'local', POSTGRES_URL: 'postgresql://user:secret@localhost:5432?sslmode=require' };

  it.each(['core', 'books', 'payroll', 'crm'])('selects only the explicit %s config', (domain) => {
    const command = buildDomainPrismaCommand(domain, 'validate', environment);
    expect(command.args[0]).toBe('validate');
    expect(command.args[1]).toBe('--config');
    expect(command.args[2].replaceAll('\\', '/')).toContain(`/prisma/${domain}/prisma.config.ts`);
    expect(command.environment[`PRISMA_${domain.toUpperCase()}_DATABASE_URL`]).toContain(`/gr8neo_${domain}?sslmode=require`);
  });

  it('preserves legacy URLs when deriving the child configuration', () => {
    const env = { ...environment, DATABASE_URL: 'legacy-runtime', DIRECT_URL: 'legacy-direct' };
    const command = buildDomainPrismaCommand('core', 'generate', env);
    expect(command.environment.DATABASE_URL).toBe('legacy-runtime');
    expect(command.environment.DIRECT_URL).toBe('legacy-direct');
    expect(env).not.toHaveProperty('PRISMA_CORE_DATABASE_URL');
  });

  it.each(['db-push', '--schema', 'seed', 'migrate-reset'])('rejects unsupported action %s', (action) => {
    expect(() => buildDomainPrismaCommand('core', action, environment)).toThrow(/Unsupported/);
  });

  it('blocks migration planning before a baseline exists', () => {
    expect(() => buildDomainPrismaCommand('payroll', 'migrate-dev', environment)).toThrow(/approved baseline/);
  });

  it('allows migration planning once an approved baseline exists', () => {
    const command = buildDomainPrismaCommand('core', 'migrate-dev', environment);
    expect(command.args[0]).toBe('migrate');
    expect(command.args[1]).toBe('dev');
    expect(command.args[2]).toBe('--config');
  });

  it('retains the environment host restriction', () => {
    expect(() => buildDomainPrismaCommand('core', 'validate', { ...environment, POSTGRES_URL: 'postgresql://remote.example' })).toThrow(/not allowed/);
  });

  it('requires staging host and database allowlists', () => {
    const staging = { ...environment, APP_ENV: 'staging' };
    expect(() => buildDomainPrismaCommand('core', 'generate', staging)).toThrow(/DATABASE_GUARD_HOSTS/);
    expect(() => buildDomainPrismaCommand('core', 'generate', { ...staging, DATABASE_GUARD_HOSTS: 'localhost', DATABASE_GUARD_NAME: 'gr8neo_books' })).toThrow(
      /not allowed/,
    );
  });
});
