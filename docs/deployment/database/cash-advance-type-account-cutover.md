# Cash Advance Type account cutover

Migration: `prisma/books/migrations/20261117160000_cash_advance_type_accounts_and_dev_cleanup/migration.sql`.

This is a development-data cutover. It removes all existing Cash Advances in the selected Books database, including cancelled and soft-deleted records, and their identified release, liquidation, refund and reimbursement documents. The migration captures source identities first, checks for mixed or ambiguous documents, and deletes only that set in a single transaction. Failure rolls back both data and schema changes.

The migration preserves unrelated transactions, employees and other master data, approval configuration, Core audit history, and numbering sequences. It does not reset IDs or transaction numbers. Approval history and journals belonging to deleted documents are removed. Existing Cash Advance Types keep their codes, names, limits, terms, payment defaults and status.

## Apply to development

Stop application writes and retain a development database backup before applying the cutover. Do not run the old application against the new schema: both employee advance mapping columns are removed.

When Cash Advances exist, the connection must explicitly enable `gr8books.allow_development_ca_cleanup=on`. Without this setting the migration raises an exception before deleting persistent rows.

For the existing Prisma workflow, add this query parameter to the development `POSTGRES_URL` for the migration command only:

```text
?options=-c%20gr8books.allow_development_ca_cleanup%3Don
```

Use `&options=...` if the URL already has query parameters. Keep its server, credentials and other parameters unchanged. Use an environment override rather than committing this opt-in to an environment file. The Prisma connector's forwarding of this setting is verified by the disposable database regression below; libpq's `PGOPTIONS` environment variable alone is not the Prisma mechanism.

From the backend checkout, use the existing guarded development migration workflow (`pnpm run db:migrate:books:deploy` with the intended development environment). Remove the temporary URL override afterward, generate the Books client, and restart the updated backend and frontend together. No cleanup runs at application startup or request time.

For a SQL client, the equivalent setting is `SET gr8books.allow_development_ca_cleanup='on'` on the same connection as the migration. Do not manually apply the SQL and then run Prisma without reconciling migration history; prefer the standard migration workflow.

If the migration reports mixed payment sources, unrelated refund references, unresolved settlement documents, or inconsistent journal branches, review the listed documents and resolve the ambiguity in development before retrying. It deliberately does not remove individual accounting lines from a mixed document or expand into unrelated transactions.

## Resulting configuration

`cash_advance_types.advance_disbursement_type_id` references `default_accounts` with a restrictive foreign key. A companyâ€™s unique active, non-deleted **Advances To Employees** Disbursement Type is assigned to its existing types only when it links to an active posting asset account in that company. Missing, invalid or ambiguous defaults leave the mapping null. Configure those types through Cash Advance Type maintenance before use.

Employee Payable remains on Party Management. Employees no longer supply advance accounts. New requests derive their account from Cash Advance Type and save it on every detail. Releases, liquidation and refunds use those saved transaction accounts after maintenance changes. There is no runtime employee-account fallback or historical transaction conversion.

## Verification

```text
node scripts/books/test-cash-advance-account-migration.cjs
```

This starts and stops its own disposable PostgreSQL cluster under `.test-temp`, replays the prior Books migrations, and tests the cutover against fixtures. It never reads application connection settings or connects to the application database. Set `PG_BIN` if PostgreSQL tools are not at the Windows default installation path or on PATH. Logs remain under the printed temporary directory.

The fixtures verify empty databases, Prisma URL opt-in, default mapping ambiguity, complete transaction chains including draft JSON references, cancelled records, approval/journal cleanup, preservation of unrelated companies and branches, sequence preservation, and atomic rejection of mixed documents. Service regressions cover saved accounts, maintenance remapping and forged release accounts. Frontend account/import checks run with `node --test scripts/test-cash-advance-type-account.cjs` from the frontend checkout. Browser QA against a migrated application database remains a separate deployment check.

### Verification on 17 November 2026

- Disposable PostgreSQL migration regressions passed, including prior migration replay, opt-in, complete-chain cleanup and ambiguity rollback cases.
- Backend: 42 relevant Jest suites / 408 tests passed; TypeScript, targeted ESLint and Books Prisma validation passed.
- Frontend: 4 account/import regressions and targeted ESLint passed. The production bundle compiled, but full build/type checking is blocked by the existing missing `docx-preview` dependency in `packages/src/shared/ui/modules/attachments/AttachmentPreviewDialog.tsx`.
- Staged and unstaged diff whitespace checks passed. The application database was not migrated; live browser workflow QA was not run against it.
