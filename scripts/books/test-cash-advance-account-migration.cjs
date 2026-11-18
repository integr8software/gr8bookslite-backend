// Runs against a disposable PostgreSQL cluster, never the configured application DB.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const pgBin = process.env.PG_BIN || (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '');
const executable = (name) => pgBin ? path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : '')) : name;
const testRoot = path.join(root, '.test-temp');
fs.mkdirSync(testRoot, { recursive: true });
const work = fs.mkdtempSync(path.join(testRoot, 'gr8-ca-migration-'));
const port = String(55400 + Math.floor(Math.random() * 200));
const environment = { ...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: 'postgres', PGDATABASE: 'postgres', PGOPTIONS: '', PGPASSWORD: '' };
function run(name, args, input) {
  const result = spawnSync(executable(name), args, { input, stdio: name === 'pg_ctl' ? 'ignore' : 'pipe', encoding: 'utf8', env: environment, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  return result;
}
function sql(database, query, succeeds = true) {
  const result = run('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-d', database], query);
  if (succeeds && result.status !== 0) throw new Error(result.stderr);
  if (!succeeds) assert.notEqual(result.status, 0, 'expected migration to abort');
  return result;
}
const migrationName = '20261117160000_cash_advance_type_accounts_and_dev_cleanup';
const migrations = path.join(root, 'prisma/books/migrations');
const cutover = fs.readFileSync(path.join(migrations, migrationName, 'migration.sql'), 'utf8');
// Supply only required fixture values. PostgreSQL defaults still execute normally.
const fixtureHelper = `
CREATE FUNCTION fixture_insert(target regclass, data jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE c record; value jsonb; columns text; expressions text;
BEGIN
  FOR c IN SELECT a.attname, a.atttypid, t.typcategory, t.typtype
    FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
    WHERE a.attrelid=target AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull
      AND NOT a.atthasdef AND NOT data ? a.attname LOOP
    value = CASE c.typcategory WHEN 'N' THEN '0'::jsonb WHEN 'B' THEN 'false'::jsonb
      WHEN 'D' THEN to_jsonb('2026-11-17'::text) WHEN 'A' THEN '[]'::jsonb
      ELSE to_jsonb('fixture'::text) END;
    IF c.typtype='e' THEN SELECT to_jsonb(enumlabel::text) INTO value FROM pg_enum WHERE enumtypid=c.atttypid ORDER BY enumsortorder LIMIT 1; END IF;
    data = data || jsonb_build_object(c.attname,value);
  END LOOP;
  SELECT string_agg(quote_ident(key),','), string_agg('r.'||quote_ident(key),',') INTO columns,expressions FROM jsonb_each(data);
  EXECUTE format('INSERT INTO %s (%s) SELECT %s FROM jsonb_populate_record(NULL::%s, $1) r',target,columns,expressions,target) USING data;
END $$;
`;
const insert = (table, data) => `SELECT fixture_insert('${table}', '${JSON.stringify(data).replaceAll("'", "''")}');\n`;
const company = { company_id: 1, branch_unit_id: 2 };
const masters = insert('chart_accounts', { id: 8, company_id: 1, account_code: '1130', account_title: 'Advances', account_type: 'ASSET', is_posting_account: true, status: 'ACTIVE' })
  + insert('default_accounts', { id: 6, company_id: 1, name: 'Advances To Employees', type: 'EXPENSE', status: 'ACTIVE', expense_coa_id: 8 })
  + insert('cash_advance_types', { id: 4, company_id: 1, code: 'CATM000001', name: 'Travel' })
  + insert('cash_advance_types', { id: 5, company_id: 9, code: 'CATM000001', name: 'Travel' })
  + insert('parties', { id: 9, company_id: 1, party_code_no: 'EMP1', party_types: ['EMPLOYEE'], employee_advance_disbursement_type_id: 6 });
const advance = (id = 1, overrides = {}) => insert('cash_advances', { ...company, id, transaction_no: `CA${id}`, party_id: 9, status: 'POSTED', ...overrides })
  + insert('cash_advance_details', { ...company, id, cash_advance_id: id, line_number: 1, party_id: 9, disbursement_account_id: 8, account_code_snapshot: '1130' });
const voucher = (kind, id, ref, overrides = {}) => {
  const table = kind === 'CV' ? 'cash_vouchers' : 'disbursement_vouchers';
  const foreign = kind === 'CV' ? 'cv_id' : 'dv_id';
  return insert(table, { ...company, id, transaction_no: `${kind}${id}`, reference_module: 'Employee Advance', reference_id: 1, ...overrides })
    + insert(table.slice(0, -1) + '_details', { ...company, id, [foreign]: id, line_number: 1, reference_id: ref, debit: 100, gross_amount: 100, account_code_snapshot: '1130', account_title_snapshot: 'Advances' });
};
const journal = (kind, id, jeno) => insert('journal_entry_header', { ...company, reference_type: kind, reference_id: id, jeno })
  + insert('journal_entry_detail', { company_id: 1, jeno, line_number: 1, account_code_snapshot: '1130' });
function database(name, fixture = '') {
  sql('postgres', `CREATE DATABASE ${name} TEMPLATE ca_base;`);
  sql(name, fixtureHelper + masters + fixture);
}
const optIn = "SET gr8books.allow_development_ca_cleanup='on';\n";
let started = false;
try {
  let result = run('initdb', ['-D', path.join(work, 'data'), '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
  if (result.status !== 0) throw new Error(result.stderr);
  result = run('pg_ctl', ['-D', path.join(work, 'data'), '-l', path.join(work, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start']);
  if (result.status !== 0) throw new Error(result.stderr);
  started = true;
  sql('postgres', 'CREATE DATABASE ca_base;');
  for (const name of fs.readdirSync(migrations).filter((name) => name < migrationName && fs.existsSync(path.join(migrations, name, 'migration.sql'))).sort()) {
    sql('ca_base', fs.readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8'));
  }
  console.log('Prior migration history applied to disposable cluster.');
  // Prisma uses its own PostgreSQL connector; verify the URL opt-in independently of libpq PGOPTIONS.
  const prismaProbe = spawnSync(process.execPath, ['-e', `
    const { PrismaClient } = require(${JSON.stringify(path.join(root, 'generated/prisma/books'))});
    const p = new PrismaClient({ datasources: { db: { url: 'postgresql://postgres@127.0.0.1:${port}/ca_base?options=-c%20gr8books.allow_development_ca_cleanup%3Don' } } });
    (async () => { try { console.log(JSON.stringify(await p.$queryRawUnsafe("SELECT current_setting('gr8books.allow_development_ca_cleanup', true) value"))); }
      finally { await p.$disconnect(); } })().catch((error) => { console.error(error.message); process.exitCode=1; });
  `], { encoding: 'utf8', env: environment, windowsHide: true });
  assert.equal(prismaProbe.status, 0, prismaProbe.stderr);
  assert.match(prismaProbe.stdout, /"value":"on"/);
  console.log('PASS Prisma connection URL opt-in');


  database('ca_empty');
  sql('ca_empty', cutover);
  assert.equal(sql('ca_empty', 'SELECT advance_disbursement_type_id FROM cash_advance_types WHERE id=4').stdout.trim(), '6');
  assert.equal(sql('ca_empty', 'SELECT advance_disbursement_type_id IS NULL FROM cash_advance_types WHERE id=5').stdout.trim(), 't');
  console.log('PASS empty database, company default backfill and unconfigured company');
  database('ca_ambiguous_default', insert('default_accounts', { id: 7, company_id: 1, name: 'ADVANCES TO EMPLOYEES', type: 'EXPENSE', status: 'ACTIVE', expense_coa_id: 8 }));
  sql('ca_ambiguous_default', cutover);
  assert.equal(sql('ca_ambiguous_default', 'SELECT advance_disbursement_type_id IS NULL FROM cash_advance_types WHERE id=4').stdout.trim(), 't');
  console.log('PASS ambiguous default stays unconfigured');

  database('ca_guard', advance());
  assert.match(sql('ca_guard', cutover, false).stderr, /requires PGOPTIONS/);
  assert.equal(sql('ca_guard', 'SELECT count(*) FROM cash_advances').stdout.trim(), '1');
  console.log('PASS cleanup opt-in and rollback');

  const chain = advance() + advance(2, { status: 'CANCELLED', deleted_at: '2026-11-17' })
    + voucher('CV', 10, 'CA-DETAIL:1') + voucher('DV', 11, 'CA:CA1')
    + insert('cash_voucher_source_allocations', { cash_voucher_detail_id: 10, cash_advance_detail_id: 1, amount_applied: 100 })
    + insert('journal_vouchers', { ...company, id: 20, transaction_no: 'JV20', cv_id: 10, draft_lines: [{ source: 'DV', voucherNo: 'DV11' }] })
    + insert('journal_voucher_details', { ...company, id: 20, jv_id: 20, line_number: 1, source: 'CV', voucher_no: 'CV10' })
    + voucher('CV', 12, 'JV:JV20', { reference_module: 'Cash Advance Reimbursement', reference_id: 20, voucher_reference_no_snapshot: 'JV:JV20' })
    + insert('cash_advance_settlement_documents', { company_id: 1, cash_advance_id: 1, document_type: 'CV', document_id: 10, cash_voucher_id: 10, purpose: 'ADVANCE_RELEASE' })
    + insert('cash_advance_release_confirmations', { company_id: 1, cash_advance_id: 1, document_type: 'DV', document_id: 11, reason: 'Installment release', existing_documents: [] })
    + ['AR', 'CR', 'OR'].map((kind, index) => {
      const table = { AR: 'acknowledgement_receipts', CR: 'collection_receipts', OR: 'official_receipts' }[kind];
      return insert(table, { ...company, id: 30 + index, transaction_no: `${kind}${index}`, party_id: 9, receivable_account_id: 8, reference_no: 'CA1' })
        + insert(table.slice(0, -1) + '_details', { ...company, [table.slice(0, -1) + '_id']: 30 + index, line_number: 1, reference_no: 'CA:CA1' })
        + journal(kind, 30 + index, 130 + index);
    }).join('')
    + journal('CV', 10, 110) + journal('DV', 11, 111) + journal('JV', 20, 120) + journal('CV', 12, 112)
    + insert('cash_vouchers', { ...company, id: 99, transaction_no: 'UNRELATED' }) + journal('CV', 99, 199)
    + insert('cash_vouchers', { company_id: 9, branch_unit_id: 8, id: 100, transaction_no: 'CV10' })
    + insert('journal_vouchers', { company_id: 1, branch_unit_id: 3, id: 99, transaction_no: 'JV_OTHER_BRANCH', draft_lines: [{ source: 'CV', voucherNo: 'CV10' }] })
    + insert('transaction_number_sequences', { branch_unit_id: 2, module_id: 1, current_number: 50 })
    + insert('approver_setups', { id: '11111111-1111-1111-1111-111111111111', company_id: 1, module_scope: 'CA' })
    + insert('approval_rules', { id: '22222222-2222-2222-2222-222222222222', company_id: 1, module_scope: 'CA', approver_setup_id: '11111111-1111-1111-1111-111111111111' })
    + insert('approval_transactions', { id: '33333333-3333-3333-3333-333333333333', company_id: 1, module_scope: 'CA', reference_no: 'CA1', rule_id: '22222222-2222-2222-2222-222222222222' })
    + insert('approval_transaction_approvers', { transaction_id: '33333333-3333-3333-3333-333333333333', user_id: 7, sequence: 1 });
  database('ca_chain', chain);
  sql('ca_chain', optIn + cutover);
  for (const table of ['cash_advances', 'cash_advance_details', 'disbursement_vouchers', 'cash_voucher_source_allocations', 'cash_advance_release_confirmations', 'cash_advance_settlement_documents', 'official_receipts', 'collection_receipts', 'acknowledgement_receipts', 'approval_transactions', 'approval_transaction_approvers']) {
    assert.equal(sql('ca_chain', `SELECT count(*) FROM ${table}`).stdout.trim(), '0', table);
  }
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM cash_vouchers').stdout.trim(), '2');
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM journal_vouchers WHERE id=99').stdout.trim(), '1');
  assert.equal(sql('ca_chain', 'SELECT current_number FROM transaction_number_sequences').stdout.trim(), '50');
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM journal_entry_header').stdout.trim(), '1');
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM journal_entry_detail').stdout.trim(), '1');
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM parties').stdout.trim(), '1');
  assert.equal(sql('ca_chain', 'SELECT count(*) FROM approval_rules').stdout.trim(), '1');
  console.log('PASS complete chain, cancelled CA, drafts, journals, approvals and unrelated company data');

  database('ca_mixed', advance() + voucher('CV', 10, 'CA:CA1')
    + insert('cash_voucher_details', { ...company, id: 11, cv_id: 10, line_number: 2, reference_id: 'APV:UNRELATED', debit: 50, gross_amount: 50, account_code_snapshot: '2000', account_title_snapshot: 'Payable' }));
  assert.match(sql('ca_mixed', optIn + cutover, false).stderr, /Mixed or ambiguous payment/);
  assert.equal(sql('ca_mixed', 'SELECT count(*) FROM cash_voucher_details').stdout.trim(), '2');
  assert.equal(sql('ca_mixed', "SELECT count(*) FROM information_schema.columns WHERE table_name='parties' AND column_name='employee_advance_disbursement_type_id'").stdout.trim(), '1');
  console.log('PASS mixed document abort preserves data and old schema');

  database('ca_mixed_jv', advance() + voucher('CV', 10, 'CA:CA1')
    + insert('journal_vouchers', { ...company, id: 20, transaction_no: 'JV20', cv_id: 10, draft_lines: [{ source: 'DV', voucherNo: 'UNRELATED' }] }));
  assert.match(sql('ca_mixed_jv', optIn + cutover, false).stderr, /Mixed liquidation/);
  console.log('PASS mixed draft liquidation source abort');

  database('ca_bad_journal', advance() + voucher('CV', 10, 'CA:CA1')
    + insert('journal_entry_header', { company_id: 1, branch_unit_id: 3, reference_type: 'CV', reference_id: 10, jeno: 10 }));
  assert.match(sql('ca_bad_journal', optIn + cutover, false).stderr, /Ambiguous journal branches/);
  assert.equal(sql('ca_bad_journal', 'SELECT count(*) FROM cash_vouchers').stdout.trim(), '1');
  console.log('PASS inconsistent journal branch abort');

  database('ca_mixed_refund', advance()
    + insert('official_receipts', { ...company, id: 30, transaction_no: 'OR30', party_id: 9, receivable_account_id: 8, reference_no: 'CA1' })
    + insert('official_receipt_details', { ...company, official_receipt_id: 30, line_number: 1, reference_no: 'SI:UNRELATED' }));
  assert.match(sql('ca_mixed_refund', optIn + cutover, false).stderr, /Mixed or ambiguous refund/);
  assert.equal(sql('ca_mixed_refund', 'SELECT count(*) FROM official_receipts').stdout.trim(), '1');
  console.log('PASS mixed refund abort');

} finally {
  if (started) run('pg_ctl', ['-D', path.join(work, 'data'), '-m', 'immediate', '-w', 'stop']);
  console.log(`Disposable PostgreSQL logs: ${work}`);
}
