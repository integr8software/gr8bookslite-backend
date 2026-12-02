const assert = require('node:assert/strict');
const fs = require('node:fs');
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

  for (const name of ['User', 'Company', 'Membership', 'AuditLog', 'Permission']) {
    assert.equal(core.get(name)?.kind, 'model', `${name} must remain Core-owned`);
  }
  for (const name of ['PurchaseRequest', 'PurchaseOrder', 'JournalVoucher', 'Party', 'Tax']) {
    assert.equal(books.get(name)?.kind, 'model', `${name} must remain Books-owned`);
  }
  assert.equal(core.get('MembershipRole')?.kind, 'enum');
  assert.equal(books.get('PurchaseRequestStatus')?.kind, 'enum');

  // Catalogs may grow; enforce ownership and relation boundaries instead of
  // freezing model/enum counts from the initial migration.
  for (const [domain, own, other] of [
    ['core', core, books],
    ['books', books, core],
  ]) {
    for (const [name, declaration] of own) {
      if (declaration.kind !== 'model') continue;
      assert.notEqual(other.get(name)?.kind, 'model', `${name} cannot belong to both domains`);
      for (const field of declaration.text.matchAll(/^\s+\w+\s+(\w+)[?[\]]*/gm)) {
        assert.notEqual(other.get(field[1])?.kind, 'model', `${domain}.${name} cannot relate to ${field[1]} across databases`);
      }
    }
  }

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
