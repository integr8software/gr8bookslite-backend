const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const packageJson = require('../../../package.json');

const scripts = packageJson.scripts;

test('database scripts use explicit environment names and guarded runners', () => {
  assert.equal(scripts['db:migrate:deploy'], undefined);
  assert.equal(scripts['start:prod'], undefined);
  assert.match(scripts['dev:local'], /generate-prisma-if-needed\.cjs \.env/);
  assert.match(scripts['dev:local'], /run-with-env\.cjs \.env /);
  assert.match(scripts['dev:shared'], /generate-prisma-if-needed\.cjs \.env\.shared-dev/);
  assert.match(scripts['dev:shared'], /run-with-env\.cjs \.env\.shared-dev /);
  assert.match(scripts['db:migrate:shared'], /run-with-env\.cjs \.env\.shared-dev prisma migrate deploy/);
  assert.match(scripts['db:migrate:staging'], /run-with-process-env\.cjs staging ts-node scripts\/shared\/run-domain-prisma\.ts core migrate-deploy/);
  assert.match(scripts['db:migrate:staging'], /run-with-process-env\.cjs staging ts-node scripts\/shared\/run-domain-prisma\.ts books migrate-deploy/);
  assert.match(scripts['db:migrate:staging'], /db:status:staging/);
  assert.match(scripts['db:migrate:production'], /run-with-process-env\.cjs production ts-node scripts\/shared\/run-domain-prisma\.ts core migrate-deploy/);
  assert.match(scripts['db:migrate:production'], /run-with-process-env\.cjs production ts-node scripts\/shared\/run-domain-prisma\.ts books migrate-deploy/);
  assert.match(scripts['db:migrate:production'], /db:status:production/);

  for (const environment of ['shared', 'staging', 'production']) {
    assert.match(scripts[`db:migrate:${environment}`], new RegExp(`db:verify-migrations:${environment}`));
  }
});

test('hosted application startup is explicit, guarded, and migration-free', () => {
  assert.match(scripts['start:staging'], /run-with-process-env\.cjs staging node dist\/src\/main\.js/);
  assert.match(scripts['start:production'], /run-with-process-env\.cjs production node dist\/src\/main\.js/);

  for (const scriptName of ['start', 'start:staging', 'start:production']) {
    assert.doesNotMatch(scripts[scriptName], /migrate|prisma/);
  }
});

test('database verification checks migrations and permission architecture', () => {
  const expectedRunners = {
    local: 'run-with-env.cjs .env',
    shared: 'run-with-env.cjs .env.shared-dev',
    staging: 'run-with-process-env.cjs staging',
    production: 'run-with-process-env.cjs production',
  };

  for (const [environment, runner] of Object.entries(expectedRunners)) {
    const script = scripts[`db:verify:${environment}`];

    assert.match(script, new RegExp(`db:status:${environment}`));
    assert.match(script, new RegExp(`db:verify-migrations:${environment}`));
    assert.match(script, new RegExp(runner.replaceAll('.', '\\.')));
    assert.match(script, /verifyPermissionArchitecture\.ts/);
    assert.doesNotMatch(script, /migrate deploy|migrate reset|migrate dev|db push/);
  }
});

test('full staging rebuild resets Core and Books, then restores defaults in order and verifies', () => {
  assert.match(scripts['db:reset:core:staging'], /run-with-process-env\.cjs staging ts-node scripts\/shared\/run-domain-prisma\.ts core reset/);
  assert.deepEqual(scripts['db:rebuild:all:staging'].split(' && '), [
    'pnpm run db:reset:core:staging',
    'pnpm run db:reset:books:staging',
    'pnpm run db:provision:staging',
    'pnpm run db:seed:reference:staging',
    'pnpm run db:bootstrap-admin:staging',
    'pnpm run db:verify:staging',
  ]);
});

test('staging rebuild resets only the Books database, then repairs and verifies', () => {
  const reset = scripts['db:reset:books:staging'];
  assert.match(reset, /run-with-process-env\.cjs staging ts-node scripts\/shared\/run-domain-prisma\.ts books reset/);

  const rebuild = scripts['db:rebuild:staging'];
  assert.match(rebuild, /db:reset:books:staging/);
  assert.match(rebuild, /db:repair:company-bootstrap:staging -- --apply/);
  assert.match(rebuild, /db:verify:staging/);
  assert.doesNotMatch(rebuild, /core reset|db:reset:local|seed:local/);
});

test('migration history verification is available for every environment', () => {
  for (const environment of ['local', 'shared', 'staging', 'production']) {
    assert.match(scripts[`db:verify-migrations:${environment}`], /verifyMigrationHistory\.ts/);
  }
});

test('sync scripts automate shared push and local pull workflows', () => {
  assert.match(
    scripts['sync:push'],
    /^(?:corepack )?pnpm run db:verify-migrations:shared && (?:corepack )?pnpm run db:migrate:shared && (?:corepack )?pnpm run db:verify:shared$/,
  );

  assert.match(
    scripts['sync:pull'],
    /^git pull && (?:corepack )?pnpm install --frozen-lockfile --prod=false && (?:corepack )?pnpm run db:migrate:local && (?:corepack )?pnpm run db:verify:local && (?:corepack )?pnpm run typecheck && (?:corepack )?pnpm test && (?:corepack )?pnpm run dev$/,
  );
});

test('seed scripts separate reference data, fixtures, and admin bootstrap', () => {
  for (const environment of ['local', 'shared', 'staging', 'production']) {
    assert.match(scripts[`db:seed:reference:${environment}`], /seed-reference\.ts/);
    assert.match(scripts[`db:bootstrap-admin:${environment}`], /bootstrap-admin\.ts/);
  }

  assert.match(scripts['db:bootstrap-admin:current'], /bootstrap-admin\.ts/);
  assert.match(scripts['db:seed:fixtures:local'], /seed-local-fixtures\.ts/);
  assert.equal(scripts['db:seed:fixtures:shared'], undefined);
});

test('safe provisioning scripts are available without full db seed aliases', () => {
  const expectedRunners = {
    current: 'run-with-env.cjs .env',
    shared: 'run-with-env.cjs .env.shared-dev',
    staging: 'run-with-process-env.cjs staging',
    production: 'run-with-process-env.cjs production',
  };

  for (const [environment, runner] of Object.entries(expectedRunners)) {
    assert.match(scripts[`db:provision:${environment}`], new RegExp(`${runner.replaceAll('.', '\\.')} ts-node prisma/scripts/provision-platform\\.ts`));
    assert.match(scripts[`db:audit-legacy-saas-access:${environment}`], /audit-legacy-saas-access\.ts/);
    assert.match(scripts[`db:backfill-legacy-saas-access:${environment}`], /backfill-legacy-saas-access\.ts/);
  }

  assert.match(scripts['db:provision'], /^(?:corepack )?pnpm run db:provision:current$/);

  for (const scriptName of [
    'db:update:modules',
    'db:update:modules:current',
    'db:update:modules:local',
    'db:update:modules:shared',
    'db:update:modules:staging',
    'db:update:modules:production',
    'db:seed:safe:current',
    'db:seed:safe:shared',
    'db:seed:safe:staging',
    'db:seed:safe:production',
    'db:seed:platform-catalog:current',
    'db:seed:platform-catalog:shared',
    'db:seed:platform-catalog:staging',
    'db:seed:platform-catalog:production',
    'db:seed:module-systems:current',
    'db:seed:module-systems:shared',
    'db:seed:module-systems:staging',
    'db:seed:module-systems:production',
  ]) {
    assert.equal(scripts[scriptName], undefined);
  }

  for (const scriptName of ['db:provision:shared', 'db:provision:staging', 'db:provision:production']) {
    assert.doesNotMatch(scripts[scriptName], /prisma db seed/);
  }
});

test('company bootstrap repair is global and replaces one-off company data repair scripts', () => {
  const expectedRunners = {
    local: 'run-with-env.cjs .env',
    shared: 'run-with-env.cjs .env.shared-dev',
    staging: 'run-with-process-env.cjs staging',
  };

  for (const [environment, runner] of Object.entries(expectedRunners)) {
    for (const action of ['audit', 'repair']) {
      assert.match(
        scripts[`db:${action}:company-bootstrap:${environment}`],
        new RegExp(`${runner.replaceAll('.', '\\.')} ts-node prisma/scripts/repair-company-bootstrap\\.ts`),
      );
    }
  }

  assert.deepEqual(
    Object.keys(scripts).filter((scriptName) => /missing-company-coa/.test(scriptName)),
    [],
  );
});

test('legacy company module compatibility commands are retired', () => {
  assert.deepEqual(
    Object.keys(scripts).filter((scriptName) => /company-module|company-modules/.test(scriptName)),
    [],
  );
});

test('hosted runner rejects a mismatched APP_ENV before executing a command', () => {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'run-with-process-env.cjs'), 'staging', 'prisma', 'migrate', 'status'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      APP_ENV: 'production',
    },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /expected APP_ENV=staging, received APP_ENV=production/);
});
