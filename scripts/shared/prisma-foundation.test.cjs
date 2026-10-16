const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { legacySchemaFiles, prepareLegacySchema, applyLegacyFormatting, projectRoot } = require('./legacy-prisma-schema.cjs');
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

test('domain schemas preserve all scalar/index/enum definitions and remove only cross-domain relation fields', () => {
  const owners = new Map();
  const original = {};
  for (const domain of ['core', 'books']) {
    original[domain] = declarations(path.join(projectRoot, 'prisma/models', domain));
    for (const [name, block] of original[domain]) if (block.kind === 'model') owners.set(name, domain);
  }
  const removed = { core: 0, books: 0 };
  for (const domain of ['core', 'books']) {
    const independent = declarations(path.join(projectRoot, 'prisma', domain, 'models'));
    const approvedAddition = domain === 'books' ? 1 : 0;
    assert.equal(independent.size, original[domain].size + approvedAddition);
    if (domain === 'books') {
      assert.equal(independent.get('BooksAuditOutbox')?.kind, 'model');
      assert(!independent.get('BooksAuditOutbox').text.includes('@relation'));
    }
    for (const [name, block] of original[domain]) {
      const expected = block.text
        .split('\n')
        .filter((line) => {
          const field = line.match(/^\s*(\w+)\s+(\w+)(?:\[\])?\??(?:\s|$)/);
          if (block.kind === 'model' && field && owners.has(field[2]) && owners.get(field[2]) !== domain) {
            removed[domain]++;
            return false;
          }
          return true;
        })
        .join('\n');
      assert.equal(independent.get(name)?.text, expected, name);
    }
  }
  assert.deepEqual(removed, { core: 136, books: 136 });
  assert.equal([...owners.values()].filter((value) => value === 'core').length, 37);
  assert.equal([...owners.values()].filter((value) => value === 'books').length, 99);
  assert.equal([...original.core.values()].filter((value) => value.kind === 'enum').length, 27);
  assert.equal([...original.books.values()].filter((value) => value.kind === 'enum').length, 74);
  assert.equal(original.core.get('AuditLog').kind, 'model');
  for (const domain of ['payroll', 'crm']) assert.equal(declarations(path.join(projectRoot, 'prisma', domain)).size, 0);
});

test('legacy projection excludes all independent schemas, removes stale copies and round-trips formatting', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gr8neo-legacy-schema-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'prisma/models'), { recursive: true });
  fs.mkdirSync(path.join(root, 'prisma/core'), { recursive: true });
  fs.writeFileSync(path.join(root, 'prisma/schema.prisma'), 'root config');
  fs.writeFileSync(path.join(root, 'prisma/models/example.prisma'), 'legacy model');
  fs.writeFileSync(path.join(root, 'prisma/core/schema.prisma'), 'must not be copied');
  const destination = path.join(root, '.temp/prisma-legacy');
  prepareLegacySchema(root, destination);
  assert.equal(legacySchemaFiles(root).length, 2);
  assert.equal(fs.readFileSync(path.join(destination, 'models/example.prisma'), 'utf8'), 'legacy model');
  assert(!fs.existsSync(path.join(destination, 'core/schema.prisma')));
  fs.writeFileSync(path.join(destination, 'stale.prisma'), 'stale');
  prepareLegacySchema(root, destination);
  assert(!fs.existsSync(path.join(destination, 'stale.prisma')));
  fs.writeFileSync(path.join(destination, 'models/example.prisma'), 'formatted model');
  applyLegacyFormatting(root, destination);
  assert.equal(fs.readFileSync(path.join(root, 'prisma/models/example.prisma'), 'utf8'), 'formatted model');
  assert.equal(fs.readFileSync(path.join(root, 'prisma/core/schema.prisma'), 'utf8'), 'must not be copied');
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


test('the sole Books audit outbox also enforces the approved scoped CREATE uniqueness', () => {
  const model = declarations(path.join(projectRoot, 'prisma/books/models')).get('BooksAuditOutbox').text;
  assert.match(model, /@@unique\(\[companyId, actorUserId, operation, idempotencyKey\], map: "books_audit_outbox_create_key"\)/);
  for (const field of ['operationId', 'operation', 'idempotencyKey', 'requestFingerprint', 'replayResult', 'eventCount']) assert.match(model, new RegExp('\\b' + field + '\\s+'));
});
