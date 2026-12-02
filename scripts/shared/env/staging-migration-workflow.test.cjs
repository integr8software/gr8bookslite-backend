const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const packageJson = require('../../../package.json');
const { assertDatabaseEnvironment, classifyOperation, detectCommandDomain } = require('./database-guard.cjs');
const { resolveCommand } = require('./command-resolver.cjs');

const scripts = packageJson.scripts;
const projectRoot = path.resolve(__dirname, '../../..');

test('staging environment loads automatically from .env when APP_ENV is missing in process', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'staging-env-test-'));
  const tempEnvPath = path.join(tempDir, '.env');
  fs.writeFileSync(
    tempEnvPath,
    'APP_ENV=staging\nPOSTGRES_URL="postgresql://user:pass@localhost:5432"\nDATABASE_GUARD_HOSTS="localhost"\nDATABASE_GUARD_NAME="gr8neo_core,gr8neo_books"\n',
    'utf8',
  );

  const cleanEnv = { ...process.env };
  delete cleanEnv.APP_ENV;

  const result = spawnSync(
    process.execPath,
    [path.resolve(__dirname, '..', 'run-with-process-env.cjs'), 'staging', 'node', 'dist/src/main.js'],
    {
      cwd: tempDir,
      encoding: 'utf8',
      env: cleanEnv,
    },
  );

  fs.rmSync(tempDir, { recursive: true, force: true });

  assert.match(result.stdout, /Database guard approved app:start for APP_ENV=staging/);
});

test('hosted runner fails safely on explicitly conflicting APP_ENV', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'staging-conflict-test-'));
  const tempEnvPath = path.join(tempDir, '.env');
  fs.writeFileSync(tempEnvPath, 'APP_ENV=production\n', 'utf8');

  // Process has APP_ENV=staging, but .env has APP_ENV=production
  const result = spawnSync(
    process.execPath,
    [path.resolve(__dirname, '..', 'run-with-process-env.cjs'), 'staging', 'node', 'dist/src/main.js'],
    {
      cwd: tempDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        APP_ENV: 'staging',
      },
    },
  );

  fs.rmSync(tempDir, { recursive: true, force: true });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /conflicting APP_ENV: process environment is "staging" but \.env specifies "production"/);
});

test('hosted runner rejects process environment mismatch when calling staging script', () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(__dirname, '..', 'run-with-process-env.cjs'), 'staging', 'node', 'dist/src/main.js'],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        APP_ENV: 'production',
      },
    },
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /expected APP_ENV=staging, received APP_ENV=production/);
});

test('database guard classifies and validates domain Prisma operations correctly', () => {
  const stagingEnv = {
    APP_ENV: 'staging',
    DATABASE_GUARD_HOSTS: 'localhost,127.0.0.1',
    DATABASE_GUARD_NAME: 'gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm',
    POSTGRES_URL: 'postgresql://postgres:secret@localhost:5432',
  };

  const domainRunnerPath = 'scripts/shared/run-domain-prisma.ts';

  // Allowed staging operations
  const deployParts = ['ts-node', domainRunnerPath, 'core', 'migrate-deploy'];
  assert.equal(classifyOperation(deployParts), 'prisma:migrate:deploy');
  assert.equal(detectCommandDomain(deployParts), 'core');
  const deployResult = assertDatabaseEnvironment(stagingEnv, deployParts);
  assert.equal(deployResult.operation, 'prisma:migrate:deploy');

  const statusParts = ['ts-node', domainRunnerPath, 'books', 'status'];
  assert.equal(classifyOperation(statusParts), 'prisma:migrate:status');
  assert.equal(detectCommandDomain(statusParts), 'books');
  const statusResult = assertDatabaseEnvironment(stagingEnv, statusParts);
  assert.equal(statusResult.operation, 'prisma:migrate:status');

  // Staging reset (db:rebuild:staging) needs an explicit opt-in.
  const resetParts = ['ts-node', domainRunnerPath, 'books', 'reset'];
  assert.equal(classifyOperation(resetParts), 'prisma:migrate:reset');
  assert.throws(() => assertDatabaseEnvironment(stagingEnv, resetParts), /CONFIRM_STAGING_REBUILD=true is required for prisma:migrate:reset/);
  assert.equal(assertDatabaseEnvironment({ ...stagingEnv, CONFIRM_STAGING_REBUILD: 'true' }, resetParts).operation, 'prisma:migrate:reset');

  // Blocked destructive staging operations

  const devParts = ['ts-node', domainRunnerPath, 'books', 'migrate-dev'];
  assert.equal(classifyOperation(devParts), 'prisma:migrate:dev');
  assert.throws(
    () => assertDatabaseEnvironment(stagingEnv, devParts),
    /Operation "prisma:migrate:dev" is forbidden when APP_ENV=staging/,
  );
});

test('staging migration workflow preserves strict execution order: verify -> core -> books -> status', () => {
  const stagingMigrateScript = scripts['db:migrate:staging'];
  assert.ok(stagingMigrateScript, 'db:migrate:staging script must be defined');

  const steps = stagingMigrateScript.split('&&').map((step) => step.trim());

  assert.equal(steps.length, 4, 'Workflow must have exactly 4 chained steps');
  assert.match(steps[0], /pnpm run db:verify-migrations:staging/, 'Step 1 must verify migrations');
  assert.match(steps[1], /run-domain-prisma\.ts core migrate-deploy/, 'Step 2 must deploy core migrations');
  assert.match(steps[2], /run-domain-prisma\.ts books migrate-deploy/, 'Step 3 must deploy books migrations');
  assert.match(steps[3], /pnpm run db:status:staging/, 'Step 4 must verify final migration status');
});

test('failure in verification or core deployment prevents subsequent execution', () => {
  const stagingMigrateScript = scripts['db:migrate:staging'];
  assert.ok(!stagingMigrateScript.includes(';'), 'Must not use semicolon which ignores failures');
  assert.ok(!stagingMigrateScript.includes('||'), 'Must not use || fallback');

  // Verify that failure of step 1 stops execution (&& semantics)
  const falseCmd = process.platform === 'win32' ? 'cmd /c exit 1' : 'false';
  const testChain = `${falseCmd} && ${process.execPath} -e "console.log('UNREACHABLE')"`;
  const result = spawnSync(testChain, { shell: true, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /UNREACHABLE/);
});

test('domain Prisma configurations exist with explicit schema and migrations paths', () => {
  for (const domain of ['core', 'books', 'payroll', 'crm']) {
    const configPath = path.join(projectRoot, 'prisma', domain, 'prisma.config.ts');
    assert.ok(fs.existsSync(configPath), `Prisma config missing for domain: ${domain}`);
    const content = fs.readFileSync(configPath, 'utf8');
    assert.match(content, new RegExp(`createDomainPrismaConfig\\(['"]${domain}['"]\\)`));

    const schemaPath = path.join(projectRoot, 'prisma', domain, 'schema.prisma');
    assert.ok(fs.existsSync(schemaPath), `Schema missing for domain: ${domain}`);
  }
});

test('Windows PowerShell compatibility: command resolver resolves ts-node without cmd shims', () => {
  const resolved = resolveCommand('ts-node', ['scripts/shared/run-domain-prisma.ts', 'core', 'status']);
  assert.equal(resolved.command, process.execPath);
  assert.ok(resolved.args[0].endsWith(path.join('ts-node', 'dist', 'bin.js')));
});

test('production environment isolation: production migrations require explicit confirmation', () => {
  const runner = resolveCommand('ts-node', [
    path.join(projectRoot, 'scripts/shared/run-domain-prisma.ts'),
    'core',
    'migrate-deploy',
  ]);

  const prodResult = spawnSync(runner.command, runner.args, {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      APP_ENV: 'production',
      POSTGRES_URL: 'postgresql://postgres:secret@localhost:5432',
      DATABASE_GUARD_HOSTS: 'localhost',
      DATABASE_GUARD_NAME: 'gr8neo_core,gr8neo_books',
    },
  });

  assert.equal(prodResult.status, 1);
  assert.match(
    prodResult.stderr,
    /CONFIRM_PRODUCTION_MIGRATION=true is required for domain production migrations/,
  );
});

test('payroll and crm migrations are safely blocked until an approved baseline exists', () => {
  const runner = resolveCommand('ts-node', [
    path.join(projectRoot, 'scripts/shared/run-domain-prisma.ts'),
    'payroll',
    'migrate-deploy',
  ]);

  const result = spawnSync(runner.command, runner.args, {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      APP_ENV: 'staging',
      POSTGRES_URL: 'postgresql://postgres:secret@localhost:5432',
      DATABASE_GUARD_HOSTS: 'localhost',
      DATABASE_GUARD_NAME: 'gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm',
    },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Domain migrations are blocked until an approved baseline exists/);
});
