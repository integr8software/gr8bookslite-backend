const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const projectRoot = path.resolve(__dirname, '../..');
const { assertDomainDatabaseEnvironment } = require('./env/database-guard.cjs');

function declarations(directory) {
  const result = new Map();
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) for (const [key, value] of declarations(file)) result.set(key, value);
    else if (file.endsWith('.prisma')) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(/^(model|enum)\s+(\w+)\s*\{[\s\S]*?^\}/gm)) {
        assert(!result.has(match[2]), `duplicate declaration ${match[2]}`);
        result.set(match[2], { kind: match[1], text: match[0] });
      }
    }
  }
  return result;
}

test('domain schemas contain all required model and enum definitions without cross-domain relations', () => {
  const core = declarations(path.join(projectRoot, 'prisma/core/models'));
  const books = declarations(path.join(projectRoot, 'prisma/books/models'));

  const coreModels = [...core.values()].filter((v) => v.kind === 'model');
  const coreEnums = [...core.values()].filter((v) => v.kind === 'enum');
  const booksModels = [...books.values()].filter((v) => v.kind === 'model');
  const booksEnums = [...books.values()].filter((v) => v.kind === 'enum');

  assert.equal(coreModels.length, 37);
  assert.equal(coreEnums.length, 27);
  assert.equal(booksModels.length, 99);
  assert.equal(booksEnums.length, 74);
  assert.equal(core.get('AuditLog')?.kind, 'model');

  for (const domain of ['payroll', 'crm']) {
    assert.equal(declarations(path.join(projectRoot, 'prisma', domain)).size, 0);
  }
});

test('domain migrations have verified baselines for core and books', () => {
  const coreMigrations = path.join(projectRoot, 'prisma/core/migrations');
  const booksMigrations = path.join(projectRoot, 'prisma/books/migrations');

  const coreHasBaseline = fs
    .readdirSync(coreMigrations, { withFileTypes: true })
    .some((entry) => entry.isDirectory() && fs.existsSync(path.join(coreMigrations, entry.name, 'migration.sql')));
  const booksHasBaseline = fs
    .readdirSync(booksMigrations, { withFileTypes: true })
    .some((entry) => entry.isDirectory() && fs.existsSync(path.join(booksMigrations, entry.name, 'migration.sql')));

  assert.equal(coreHasBaseline, true);
  assert.equal(booksHasBaseline, true);
});

test('domain guard rejects a mismatched target and retains legacy host policies', () => {
  assert.throws(
    () => assertDomainDatabaseEnvironment({ APP_ENV: 'local' }, 'core', 'postgresql://localhost/gr8neo_books', ['prisma', 'generate']),
    /does not match/,
  );
  assert.throws(
    () => assertDomainDatabaseEnvironment({ APP_ENV: 'local' }, 'core', 'postgresql://remote.example/gr8neo_core', ['prisma', 'generate']),
    /not allowed/,
  );
  assert.equal(
    assertDomainDatabaseEnvironment({ APP_ENV: 'local' }, 'core', 'postgresql://localhost/gr8neo_core', ['prisma', 'generate']).operation,
    'prisma:generate',
  );
});
