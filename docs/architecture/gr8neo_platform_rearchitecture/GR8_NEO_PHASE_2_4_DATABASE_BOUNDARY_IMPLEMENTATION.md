# Phase 2.4 — Database Boundary Implementation

> Historical implementation/discovery report. Paths, migration status, and test results below describe that review, not the current checkout. Consult `AGENTS.md`, the repository README, and current source before using these instructions.

## 1. Summary

**Status: partially implemented. The requested zero-legacy-consumer completion has not been reached. Independent database mode remains blocked.** This report supersedes the earlier partial Phase 2.4 status and records the approved financial CREATE idempotency work plus additional Books service migrations.

Baseline: branch `gr8neoplatform-refactor`, HEAD `dcd2709a8b876aebf2ea808786ff30c307178c7a`; existing dirty work and relocated documentation were preserved. One NestJS application, root package, bootstrap, port and deployment remain. No PostgreSQL connection, migration, seed, provisioning, repair, database creation, commit or push was performed.

## 2. Files changed

Key new or extended boundary files:

- `src/books/audit/books-audit.module.ts`, `books-audit-transaction.service.ts`, `books-audit-transaction.service.spec.ts`, `books-audit-reconciliation.spec.ts`
- `src/books/audit/financial-request-context.ts` and `.spec.ts`
- `src/books/audit/financial-replay-value.ts`
- `src/books/audit/financial-create-idempotency.spec.ts`
- `src/common/audit/transaction-audit-context.ts`
- `src/common/utils/audit-trail.util.ts` and `.spec.ts` — Books transaction writes now enter the active audit capture; legacy audit clients retain their existing direct write behavior.
- `src/core/workspace/audit-logs/books-audit-delivery.service.ts` and `.spec.ts`
- `src/core/access/core-lookup.service.ts`, `books-context.service.ts`, existing context/directory tests and modules
- `prisma/books/models/audit-outbox.prisma`
- `src/prisma/books-seed-client.ts` — type-only legacy seed compatibility; no client construction
- `src/books/general-journal/journal-voucher/copy-from/journal-voucher-allocation-client.ts`
- `scripts/books/reconcile-books-audit.ts`, existing root command and environment guards
- `scripts/books/verify-item-suppliers.ts` — existing local rollback fixture adapted to Books DI; **not executed**
- `scripts/shared/prisma-foundation.test.cjs`, `test/helpers/books-persistence.ts`

Persistence/type/query/test changes span APV; Credit Memo, Debit Memo and Journal Voucher; bank/chart/collection/disbursement/services/discount/item-category/items/party/warehouse maintenance; warehouse access; field management; and transaction numbering. Existing simple maintenance, tax, OCR and Core service migrations from the earlier revision remain. The empty Journal Voucher Prisma include file was removed because the independent model has no local relations; actual callers now use its generated scalar model type. Controller/DTO edits only change imports, as statically verified below.

This continuation also migrated Count Sheet and Form Signatories to Books persistence with company-scoped Core lookups, and this pass migrated Approver Setups in `src/books/system-administration/approver-setups/approver-setups.service.ts` with its focused spec and DI usage. Approver Setups now reads and writes only Books-owned setup/rule/approver records through BooksPrismaService. Core module catalog and user membership/name data are obtained through CoreLookupService. User lookup preserves the existing membership predicate, search, name sort and SQL-side pagination; Books setup responses batch-load approver names and emails by ID, preserving the existing response shape and approver sequence. Its focused suite passes (13 tests). No financial posting or provisioning workflow was changed in this continuation.

## 3. Core persistence migration status

Core-owned auth, users, address/reference, billing/payment application, company branch roles/users, dashboard, catalogs/default roles/plans, table preferences, audit logs, access and currency use Core-generated persistence. Core authentication reads employee-party information through the existing Books-owned lookup operation.

**Not completed:** `OnboardingService`, `WorkspaceCompaniesService`, `WorkspaceUsersService`. Their mixed transactions remain intact. No payment, trial, checkout, webhook, onboarding activation or company activation rule was rewritten to hide this incomplete work.

`CorePrismaService.persistence` and `BooksPrismaService.persistence` retain unchanged `DATABASE_URL` in legacy mode, using their own generated clients. Explicit `.client` uses the existing `POSTGRES_URL` domain resolver. A provider caches one pool and refuses target switching. The application rejects `PRISMA_PERSISTENCE_MODE=domains`; leave it unset or `legacy`. Three transitional pools may exist, including the legacy provider; deployment pool sizing remains a review item.

## 4. Books persistence migration status

**Implemented in this continuation:**

| Area                                                                | Persistence and query changes                                                                                                                   |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| APV                                                                 | Books main/lookup/accounting types; Core branch/membership/name lookups; Books-local includes; audited CREATE/update/status transactions        |
| Credit Memo, Debit Memo, Journal Voucher                            | Books main/lookup/accounting types; explicit Core numbering references; audited CREATE/update/status transactions; exact CREATE response replay |
| Journal Voucher copy-source allocation                              | Books persistence; concrete allocation read/lock contracts compatible with remaining legacy callers                                             |
| Chart of Accounts / Bank Accounts                                 | Books mutations and local relations; Core access, currency and actor names; Books-native transaction helpers                                    |
| Collection/disbursement types, services, discounts, item categories | Books persistence/types and local accounting queries; Core access/name helpers; lookup services resolved through DI                             |
| Items                                                               | Books item/pricing/supplier operations; Core-selected module and company-unit IDs in numbering queries                                          |
| Parties / lookup                                           | Books parties, addresses and accounting defaults; Core access, branch selection and actor enrichment                                            |
| Warehouse maintenance / lookup                                      | Books warehouses/branches/defaults; Core branch validation, branch-name filtering and enrichment                                                |
| Warehouse access                                                    | Books grants; Core membership/user directory, pre-pagination user-name ordering and batched response enrichment                                 |
| Approver Setups                                                     | Books setup/rule/approver persistence; Core module catalog and tenant user validation/enrichment; original user directory query semantics retained |
| Field management                                                    | Core module catalogs plus batched Books ModuleField lookup; existing response layout retained                                                   |
| Transaction numbering                                               | Books sequences with explicit Core reference reader; existing guarded legacy callers retain an isolated compatibility path                      |

**Not completed:** the remaining financial, sales, purchasing, inventory, approval/reporting consumers listed in section 9. Compilation and mocks do not establish database-backed financial correctness.

## 5. Cross-domain query replacements

- Core-owned lookup operations preserve SQL filtering and ordering at Core. Books queries receive scalar module/company/unit/user IDs; Books-local relations remain native.
- Warehouse branch-name search selects matching Core unit IDs **before** Books count/filter/pagination. Core branch profiles are loaded in one batch, scoped to the matching company and ordered by Core's database name collation. Missing or cross-company references fail closed. The branch selected for warehouse code-update policy is still selected by Core unit name, rather than new Books row order. Equal-name ties had no secondary ordering in the original query and remain unspecified.
- Warehouse-access user search is translated to matching Core IDs before pagination. User sorting obtains the complete filtered Books identifier set, Core SQL `DENSE_RANK` name ranks, and Books ID tie ordering, then selects the requested page. This avoids filtering an already paginated result, but materializes the filtered identifier set; production-scale performance and concurrent-change behavior need integration review.
- APV and general-journal generated payload types omit unused Core relations; existing mappers keep their response fields. Actor names are batched through Core.
- Books numbering retains existing algorithms, scope rules, maxima and advisory locks. Explicit Core lookup contracts replace branch/module relation predicates. Still-legacy CLI/business callers retain the original native relation path; independent Books callers cannot silently fall back to nonexistent Core delegates.

## 6. Authorization and Super Admin compatibility

Existing guard-owned WeakMap context is reused. Request body fields or JSON lookalikes cannot create verified context. Super Admin verification retains its established membership/entitlement bypass while checking Core company/unit identity. Normal membership, subscription, entitlement and permission behavior remains.

`BooksContextService.resolveForAuthorizedOperation` requires guard-verified identity. Independent-mode CREATE requires the exact module CREATE action. Legacy writes derive verified actor/company identity without introducing the future entitlement requirements; their existing guard and feature permission checks remain authoritative. Financial service methods retain their operation-specific checks. Existing controllers were not replaced or given new required legacy headers.

## 7. Provisioning and workspace user synchronization

**Deferred, not independent yet:** Core onboarding/workspace creation and Books initialization still share legacy transactions. Company activation, abandoned checkout behavior and payment prerequisites remain as before. Employee-party creation and user/membership assignment still share their legacy transaction.

Existing seed implementations now accept native Books transactions as well as the guarded legacy seed transaction through type-only compatibility. Native query functions are instantiated against concrete argument types without casting a whole Prisma client. Core company/user/head-office inputs and numbering references can be supplied explicitly. Missing independent-client Core inputs fail closed; legacy callers retain their existing lookups and ordering. Prisma JSON-null sentinel selection respects each generated runtime. Existing-record checks prevent re-creating linked user parties/default warehouses in the tested repeated-call cases; this does not prove every seeder is concurrency-safe.

The existing company-bootstrap registry, platform runner, active-company repair restrictions, safety guards and seed orchestration were not replaced or executed. The Books provisioning service remains on its legacy transaction API. Independent transaction orchestration, authorized retries, activation recovery and employee-party reconciliation still need implementation.

## 8. Shared AuditLog and financial CREATE consistency

### Implemented durable audit boundary

AuditLog remains Core-owned. Exactly one new Books model/table is approved: `BooksAuditOutbox` / `books_audit_outbox`. Financial writes and required outbox events commit together in a Books transaction. Core delivery is awaited **after** Books commit; acknowledgment is written only after Core succeeds. Delivery is never fire-and-forget. Core failure cannot roll back committed Books work: **there is no cross-database atomicity**.

In current legacy mode the audited executor uses a Core-owned, parameterized audit INSERT on the caller's existing single-database Books transaction, preserving financial/audit rollback without requiring the new table. It refuses that SQL path in independent mode. Transaction isolation, timeout and max-wait options are forwarded. APV, CM, DM and JV use the executor; required outbox adoption in remaining workflows is not complete. CM/DM/JV now also capture CREATE/update/status events; those services previously lacked these audit writes.

The common `writeAuditEvent` helper now recognizes a Books generated transaction and registers the event with the active transaction capture. Writes outside the audited executor fail closed. Its legacy client path is unchanged. This prepares the shared helper for the remaining transaction migrations; it does not itself migrate those services.

Core delivery uses a UUID-based transaction advisory lock at ReadCommitted, an AuditLog JSON delivery marker and canonical payload digest. Identical delivery reuses the Core audit row; altered reuse is rejected. This Core guarantee depends on every delivery writer following the locking protocol, **not** a new Core unique constraint. Original actor, company, entity/number references, module metadata and timestamps are preserved. Existing public audit mapping does not expose the internal marker. Cross-database delivery can interleave different transactions; a global cross-database commit order is not promised.

### Approved Idempotency-Key implementation

- Required only for adopted financial CREATE operations **after independent mode is enabled at coordinated cutover**. Legacy CREATE remains header-free and does not access the outbox.
- Scope: verified company, authenticated actor, module CREATE operation and normalized UUID. A canonical SHA-256 request fingerprint rejects changed-payload reuse with HTTP 409.
- A PostgreSQL advisory transaction lock serializes matching requests. A **database UNIQUE constraint** on `(companyId, actorUserId, operation, idempotencyKey)` claims the key before any financial callback or independent-mode number allocation.
- The uncommitted claim becomes the first **real audit event** in the same Books transaction; it stores the exact response snapshot and batch event count. Additional events share `operationId`. No second table or separate synthetic receipt event is introduced. Financial failure rolls back both the claim and financial changes.
- The first audit also records its verified branch in reserved metadata. A replay checks the original branch against current authorized scope, rather than accepting a newly resolved default branch. Adopted independent CREATE/update/status transactions pass their actual branch into authorization.
- The replay codec preserves BigInts, exact Decimal values, Dates, arrays, objects, null and undefined. Payload key ordering does not affect its fingerprint. Replay returns the original transaction number and original response snapshot, rather than re-querying a changed transaction.
- A matching committed receipt skips the entire financial callback, retries only audit delivery and returns the original response. Serializable stale-snapshot/unique-claim failure and uncertain commit acknowledgment trigger a fresh receipt lookup, **never an automatic repeat of financial work**.
- Post-commit delivery failure returns HTTP 503 with `committed: true` and durable event IDs. Retry the same CREATE/key, or use scoped audit reconciliation. An incomplete receipt/batch fails closed. Acknowledging the first audit does not mean sibling audits succeeded.
- Repeated status requests in the four adopted services drain pending entity audits before returning an already-up-to-date success. This does not make arbitrary UPDATE replays idempotent.

New nullable fields on the **same outbox**: `operationId` UUID, `operation`, `idempotencyKey` UUID, `requestFingerprint`, `replayResult` JSON, `eventCount`; plus the scoped unique constraint and operation lookup index. Original delivery identity, sequence, actor/company/module/entity/action, metadata, timestamps and pending-delivery index remain. Ordinary events and sibling rows have nullable key fields, so they do not conflict with PostgreSQL's nullable composite uniqueness semantics.

**Required Phase 2.5 migration:** create the sole Books outbox table with all final fields, sequence, indexes and database uniqueness in the approved Books baseline/migration. No migration has been generated or applied. An immediate CHECK requiring a finalized response at initial claim INSERT would be incompatible with the within-transaction claim lifecycle. Do not purge receipt rows or Core delivery markers: removing either can invalidate replay/deduplication guarantees. Retention/archival policy needs approval before cleanup is added.

### Retry command

Future inspect example (not executed): `corepack pnpm run db:audit:books-outbox --company-id 11 --module-code APV --limit 100`. Delivery adds `--apply` and requires securely injected `CONFIRM_BOOKS_AUDIT_RECONCILIATION=true`, plus the existing environment allowlists/confirmations. This command targets independent databases and must wait for their approved creation/migration.

Existing `db:audit:books-outbox` remains guarded, inspect-only by default, explicitly scoped by company/module/limit, with apply and environment confirmations. It replays stored audit events, not payments, number allocation or financial CREATEs. Both database allowlists and production safeguards remain. It was tested with mocks and **not executed**.

### Frontend coordination required before cutover

1. Generate one UUID per logical CREATE attempt and retain it while that attempt is pending.
2. Send it as `Idempotency-Key`; reuse it for network retries, repeated Save clicks and committed-but-audit-pending responses.
3. Generate a new UUID only for a genuinely new transaction. Do not silently replace the key on retry, changed-payload conflict or an uncertain result.
4. Handle missing-key 400, changed-payload 409 and committed/audit-pending 503 explicitly. A 503 is not evidence of financial rollback.
5. Coordinate this requirement with enabling domain mode. Current frontend requests and legacy mode have no new header requirement.

## 9. Remaining legacy Prisma consumers

Static constructor inventory at the start of this continuation: **36 active business consumers (3 Core, 33 Books)**. After migrating Approver Setups, **35 active business consumers remain (3 Core, 32 Books)**, plus the intentional legacy health controller. Zero has **not** been achieved. The source scan finds 35 service files importing the legacy `PrismaService`; the health controller is a separate retained consumer. These counts exclude tests and do not count transitive helper imports as migrated services.

| Ownership      | Exact path                                                                                                               | Remaining work / compatibility reason                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Books          | `src/books/accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service.ts`          | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-disbursements/advances-to-suppliers/advances-to-suppliers.service.ts`                                     | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service.ts`                 | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-disbursements/cash-advance/cash-advance-settlement.service.ts`                                            | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/cash-advance/cash-advance.service.ts`                                                       | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/cash-advance/copy-from/cash-advance-copy-source.service.ts`                                 | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-disbursements/cash-voucher/cash-voucher.service.ts`                                                       | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/disbursement-voucher/disbursement-voucher.service.ts`                                       | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service.ts`         | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-disbursements/petty-cash-replenishment/petty-cash-replenishment.service.ts`                               | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/petty-cash-voucher/petty-cash-voucher.service.ts`                                           | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/request-for-payment/request-for-payment.service.ts`                                         | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/revolving-fund/revolving-fund.service.ts`                                                   | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-disbursements/revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service.ts` | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-disbursements/revolving-fund-replenishment/revolving-fund-replenishment.service.ts`                       | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-receipts/acknowledgement-receipt/acknowledgement-receipt.service.ts`                                      | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-receipts/collection-receipt/collection-receipt.service.ts`                                                | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-receipts/collection-receipt/copy-from/collection-receipt-copy-source.service.ts`                          | Source/allocation validation still accepts legacy transaction/query types and requires migration alongside all financial callers.                        |
| Books          | `src/books/cash-receipts/official-receipt/official-receipt.service.ts`                                                    | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/cash-receipts/provisional-receipt/provisional-receipt.service.ts`                                              | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/inventory/delivery-receipt/delivery-receipt.service.ts`                                                       | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/purchasing/purchase-order/purchase-order.service.ts`                                                          | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/purchasing/purchase-request/purchase-request.service.ts`                                                      | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/billing/billing.service.ts`                                                                             | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/billing-invoice/billing-invoice.service.ts`                                                             | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/billing-statement/billing-statement.service.ts`                                                         | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/sales-invoice/sales-invoice.service.ts`                                                                 | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/sales-order/sales-order.service.ts`                                                                     | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/sales-quotation/sales-quotation.service.ts`                                                             | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/sales/service-invoice/service-invoice.service.ts`                                                             | Financial reads/writes, legacy audit helpers, copy-source validation and Core relation enrichment still require per-workflow migration and parity tests. |
| Books          | `src/books/system-administration/approval-management/approval-management.service.ts`                                     | Approval/catalog/user relations and shared transactional audit access still require domain query/transaction changes.                                    |
| Books          | `src/books/system-administration/customized-reports/customized-reports.service.ts`                                       | Core-dependent reporting joins, filtering and pagination still require equivalent owner-side query replacements.                                         |
| Core           | `src/core/onboarding/onboarding.service.ts`                                                                              | Mixed Core identity, billing/activation and Books setup transaction; recoverable independent orchestration is not implemented.                           |
| Core           | `src/core/workspace/companies/workspace-companies.service.ts`                                                            | Mixed Core identity, billing/activation and Books setup transaction; recoverable independent orchestration is not implemented.                           |
| Core           | `src/core/workspace/users/workspace-users.service.ts`                                                                    | User/membership writes and employee-party linking still share a transaction; authorized partial-failure recovery is not implemented.                     |
| Infrastructure | `src/shared/health/health.controller.ts`                                                                                 | Legacy database health check intentionally retained until cutover.                                                                                       |

Additional legacy compatibility remains in `src/common/utils/audit-trail.util.ts`, the mixed Books provisioning service transaction types, existing platform/company-bootstrap/seed commands, `src/prisma/books-seed-client.ts`, and the JSON-null branch in the chart-account seeder. `@prisma/client` imports in tests or those compatibility paths are not evidence of active independent persistence. Legacy schema/client/infrastructure must remain until verified cutover.

## 10. Validation results

All checks below are offline or mocked; no PostgreSQL database was contacted. Prisma validate/generate used explicit dummy process-only URLs, never changed environment files, and did not execute migrations. The first four domain validation attempts could not resolve `POSTGRES_URL` from the local environment and exited before Prisma validation; reruns with a process-only placeholder URL all passed. No connection was attempted.

| Check                                           | Result                                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Legacy/Core/Books/Payroll/CRM schema validation | PASS, all five                                                                                                    |
| Legacy/Core/Books client generation             | PASS, Prisma 6.19.3                                                                                               |
| Payroll/CRM generation                          | PASS, model-free foundations retained                                                                             |
| Backend build                                   | PASS after Approver Setups implementation                                                                        |
| TypeScript typecheck                            | PASS after Approver Setups implementation                                                                        |
| Full Jest suite                                 | PASS: 214 suites, 1,080 tests after the Approver Setups migration                                                  |
| Focused financial idempotency suite             | PASS: 16 tests, including actual public CreditMemoService orchestration with mocked accounting/database internals |
| Count Sheet, Form Signatory and audit-capture tests | PASS: 11 focused tests; Core lookup scoping, missing-unit fail-closed and transaction capture covered |
| Approver Setups focused suite                    | PASS: 13 tests; Books persistence, Core module/user lookups, company membership filtering, search, order and pagination covered |
| Schema parity and database guard suite          | PASS: 34 tests                                                                                                    |
| ESLint                                          | PASS after Approver Setups implementation                                                                        |
| Mock root NestJS dependency composition         | PASS; zero network connection attempts; no app initialization/listen/E2E claim                                    |
| API static comparison                           | 71 changed controller/DTO files: zero declaration changes beyond imports versus HEAD                              |
| Existing migration inventory                    | 168 directories; no existing migration changes                                                                    |
| Model/enum parity                               | Legacy 136/101; Core 37/27; Books 99 original models + one outbox = 100/74; Payroll/CRM zero models               |
| `git diff --check`                              | PASS after implementation and report update                                                                        |

Tests cover duplicate/concurrent mocked submissions, changed payloads, scoped keys, Serializable stale snapshots, atomic claim/result rollback, audit/acknowledgment failure, multi-event delivery, replay without repeated numbering/financial work, legacy header compatibility, async request-context isolation, exact replay types, warehouse pre-pagination branch search/order/isolation, Core profile inputs for Books seed helpers, company-scoped Form Signatory Core hydration, and Books audit capture/fail-closed behavior. Core audit SQL parameter binding and independent-mode rejection are tested. Accounting internals are mocked in the public-service orchestration test; this is not accounting reconciliation or database-backed rollback/concurrency verification.

Initial type errors from generated-client generic differences and DI fixture changes were corrected. Initial lint failures were formatting and a redundant test type assertion; final lint/typecheck reruns passed. The approver setup change was checked with typecheck and its 13-test focused suite. The checked-in OpenAPI snapshot was not overwritten; its pre-existing source drift remains documented in earlier phase reports. Native extracted seed delegate construction was also checked for both legacy and Books clients: lazy Prisma promises were constructed, zero queries executed and zero network attempts observed. No runtime API or real financial behavior is claimed solely from compilation/mocks.

## 11. Exact work remaining before Phase 2.5

1. Migrate the 35 business consumers above and their legacy audit/approval/copy-source helpers; preserve Core-dependent filtering, sorting, pagination and response parity. This is unfinished implementation, not completed work awaiting only database creation.
2. Adopt the audited executor and financial CREATE replay in every remaining required workflow, preserving transaction options and moving domain-mode number allocation after the atomic key claim. Do not activate unconverted paths.
3. Implement recoverable independent Core/Books company and employee-party commits using existing persisted identity/status/eligibility, with authorized retry and no payment replay. Keep company activation ineligible until all prerequisites and Books setup succeed.
4. Rehearse native PostgreSQL uniqueness/advisory locks, Serializable snapshots, commit/ack loss, financial rollback, tenant/branch isolation, concurrent reference changes, report parity and accounting reconciliation in an approved disposable environment.
5. Approve migration baselines/data extraction, the final outbox migration, backup/restore and ID/sequence reconciliation; coordinate frontend idempotency and deployment pool/client generation. Remove the domain-mode gate only in an approved cutover change after these gates pass.

No database, environment credential, deployment workflow or existing migration was changed. No commit/push. The project is **not ready for independent database cutover**.
