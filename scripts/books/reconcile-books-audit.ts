import 'reflect-metadata';
import path from 'node:path';
import { config as loadEnvironment } from 'dotenv';
// Existing CommonJS guard has no TypeScript declaration.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { assertDomainDatabaseEnvironment } = require('../shared/env/database-guard.cjs') as {
  assertDomainDatabaseEnvironment: (environment: NodeJS.ProcessEnv, domain: string, url: string, command: string[]) => void;
};
import { resolveDomainDatabaseUrl } from '../../src/prisma/postgres-url';
import { BooksPrismaService } from '../../src/prisma/books-prisma.service';
import { CorePrismaService } from '../../src/prisma/core-prisma.service';
import { BooksAuditDeliveryService } from '../../src/core/workspace/audit-logs/books-audit-delivery.service';
import { BooksAuditTransactionService } from '../../src/books/audit/books-audit-transaction.service';

/** Pure preflight: no clients or database access. Both targets must pass existing guards. */
export function booksAuditReconciliationPlan(argv: string[], environment: NodeJS.ProcessEnv) {
  const values: Record<string, string> = {};
  let apply = false;
  for (let index = 0; index < argv.length; index++) {
    const key = argv[index];
    if (key === '--apply' && !apply) {
      apply = true;
    } else if (
      ['--company-id', '--module-code', '--limit'].includes(key) &&
      values[key] === undefined &&
      argv[index + 1] &&
      !argv[index + 1].startsWith('--')
    ) {
      values[key] = argv[++index];
    } else {
      throw new Error('Usage: --company-id <id> --module-code <code> [--limit <1..1000>] [--apply]');
    }
  }
  const companyId = Number(values['--company-id']);
  const moduleCode = values['--module-code'];
  const limit = Number(values['--limit'] ?? 100);
  if (
    !Number.isSafeInteger(companyId) ||
    companyId <= 0 ||
    !moduleCode?.trim() ||
    moduleCode !== moduleCode.trim() ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 1000
  ) {
    throw new Error('Explicit company/module scope and a limit from 1 to 1000 are required.');
  }
  const command = ['ts-node', 'scripts/books/reconcile-books-audit.ts', ...(apply ? ['--apply'] : [])];
  for (const domain of ['core', 'books'] as const) {
    assertDomainDatabaseEnvironment(environment, domain, resolveDomainDatabaseUrl(environment.POSTGRES_URL, domain), command);
  }
  if (apply && environment.CONFIRM_BOOKS_AUDIT_RECONCILIATION !== 'true') {
    throw new Error('CONFIRM_BOOKS_AUDIT_RECONCILIATION=true is required for delivery.');
  }
  return { scope: { companyId, moduleCode, limit }, apply };
}

export async function reconcileBooksAudit(argv = process.argv.slice(2)) {
  // Production/staging use injected process configuration only. Local values never override it.
  if (!['staging', 'production'].includes(process.env.APP_ENV ?? '')) {
    loadEnvironment({ path: path.resolve(__dirname, '../../.env'), override: false, quiet: true });
  }
  const plan = booksAuditReconciliationPlan(argv, process.env);
  const books = new BooksPrismaService();
  const core = new CorePrismaService();
  try {
    const service = new BooksAuditTransactionService(books, new BooksAuditDeliveryService(core));
    const events = await service.reconcilePending(plan.scope, plan.apply);
    console.log(JSON.stringify({ mode: plan.apply ? 'delivered' : 'inspect', events, limit: plan.scope.limit }));
  } finally {
    await Promise.allSettled([books.onModuleDestroy(), core.onModuleDestroy()]);
  }
}

if (require.main === module) {
  reconcileBooksAudit().catch(() => {
    // Database/provider errors can contain credentials or sensitive audit metadata.
    console.error('Audit reconciliation failed. Check scope, environment allowlists and confirmations; pending events remain retryable.');
    process.exitCode = 1;
  });
}
