# GR8 NEO — Phase 2.4A Database Boundary Foundation

> Historical implementation/discovery report. Paths, migration status, and test results below describe that review, not the current checkout. Consult `AGENTS.md`, the repository README, and current source before using these instructions.

## 1. Phase 2.4A objectives

Phase 2.4A establishes and verifies Core/Books persistence boundaries inside the existing single NestJS application. It does not complete migration of all business services or activate independent databases. Phase 2.4B owns the remaining service migrations.

**Phase 2.4A status: complete as a code and schema foundation.** The independent database mode remains disabled, and this status does not mean that Core/Books database cutover or Phase 2.4 overall is complete.

## 2. Implemented architecture

- One NestJS application, `AppModule`, bootstrap, HTTP port, and deployment remain.
- `PrismaModule` provides the existing `PrismaService` and lazy Core/Books providers.
- `CorePrismaService` uses the Core generated client; `BooksPrismaService` uses the Books generated client. Each provider caches a single client and disconnects it on Nest lifecycle shutdown.
- The providers' `persistence` target stays on `DATABASE_URL` in legacy mode. Explicit domain clients derive their database URLs from the one `POSTGRES_URL` server URL.
- `src/config/environment.ts` rejects `PRISMA_PERSISTENCE_MODE=domains` in this revision. Leave the variable unset or set to `legacy`.
- Payroll and CRM have separate schema/configuration/output foundations, but no business models and no NestJS providers.

## 3. Core and Books Prisma schemas

Each of `prisma/core`, `prisma/books`, `prisma/payroll`, and `prisma/crm` contains its own `schema.prisma`, `prisma.config.ts`, and migration directory. Each domain config uses the shared `prisma/domain-prisma.config.ts` factory and its own migration path. Generated client outputs are separate under `generated/prisma/{core,books,payroll,crm}`. The legacy schema and migration history remain in place.

Current schema inventory, verified against the generated domain schemas:

| Schema | Models | Enums | Notes |
| --- | ---: | ---: | --- |
| Core | 37 | 27 | Platform identity, membership, authorization, billing, catalogs, and shared reference ownership |
| Books | 100 | 74 | 99 existing Books models plus `BooksAuditOutbox` |
| Payroll | 0 | 0 | Empty business-model foundation |
| CRM | 0 | 0 | Empty business-model foundation |
| Legacy combined schema | 136 | 101 | Preserved for the current application and rollback |

Core and Books retain scalar company, unit, user, and module identifiers needed across the future database boundary. Their independent schemas contain no cross-domain Prisma relations. Intra-domain relations remain Prisma relations. `scripts/shared/prisma-foundation.test.cjs` checks domain ownership, scalar/index/enum parity, and removal of cross-domain relation declarations.

The `POSTGRES_URL` resolver in `src/prisma/postgres-url.ts` validates PostgreSQL URL input, preserves encoded credentials and safe connection query parameters, rejects attempts to override the server/database/credentials in query parameters, and derives `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, or `gr8neo_crm`. The legacy `DATABASE_URL`/`DIRECT_URL` behavior is unchanged.

## 4. Cross-domain lookup and tenant architecture

- `CoreLookupService` in `src/core/access/core-lookup.service.ts` owns Core company, unit, user, membership, module, and audit lookup operations used by Books.
- `BooksContextService` resolves guard-verified company/user identity, membership, entitlements, permissions, and authorized company-unit scope. Its context is branded in-process and rejects request-body lookalikes.
- Books consumers migrated so far use Core lookups for Core data instead of Books Prisma relations. Batched lookup/enrichment is used where practical; queries that depend on Core search or ordering keep those operations on Core before Books pagination.
- Existing Super Admin bypass behavior is retained with company and unit verification. Legacy feature guards remain authoritative in legacy mode.

These mechanisms provide the intended in-process boundary; they do not validate every remaining legacy consumer. The remaining consumers listed in section 9 must be migrated and reviewed before independent mode can be enabled.

## 5. Financial audit infrastructure

`AuditLog` remains Core-owned. The sole Books-side addition is the `BooksAuditOutbox` model in `prisma/books/models/audit-outbox.prisma`; no table has been created in a database and no migration has been applied.

`BooksAuditTransactionService` writes the Books financial operation and outbox event(s) in the same Books transaction. In independent mode it waits for `BooksAuditDeliveryService` to persist each event to Core, then marks the outbox delivery. A delivery failure does not roll back the Books transaction and does not imply cross-database atomicity. Retry/reconciliation replays stored audit events only; it does not replay financial or payment work. The legacy path continues to write its audit row inside the existing single-database financial transaction.

The mechanism is adopted in the APV, Credit Memo, Debit Memo, and Journal Voucher audited workflows. Remaining transaction and approval workflows still need applicability review and adoption in Phase 2.4B. The Books outbox table, indexes, sequence, and scoped CREATE-key uniqueness require an approved Books migration before domain mode can run.

## 6. Financial CREATE idempotency foundation

For the adopted CREATE workflows in independent mode, the Books outbox row also stores the request receipt. A database unique constraint scopes the key by company, authenticated actor, and operation. A canonical request fingerprint rejects changed-payload reuse; the stored replay value retains the original response and transaction number. A transaction-scoped advisory lock handles concurrent matching requests. A committed CREATE with failed Core audit delivery is retried as audit delivery and response replay, never as another financial operation.

The `Idempotency-Key` is not mandatory in legacy mode. It becomes required only after a separately coordinated independent-database cutover. The frontend has not been changed. No unique constraint exists in a live database until the Books outbox migration is approved and applied.

## 7. Services already migrated

The Phase 2.4 work recorded in the historical implementation report includes Core authentication, user, address/reference, billing/payment application, branch role/user, dashboard, platform catalog, table preference, audit, access, and currency persistence; and Books APV, Credit Memo, Debit Memo, Journal Voucher, numbering, field management, OCR/tax, multiple Books maintenance features, warehouse access, Count Sheet, Form Signatories, and Approver Setups.

The latest Approver Setups change is in `src/books/system-administration/approver-setups/approver-setups.service.ts`: Books stores setup/rule/approver IDs, while Core supplies module catalog and tenant user information. Its tests verify Core-side membership filtering, search, sort, pagination, and response enrichment. These migrations do not establish database-backed accounting correctness.

## 8. Validation results

All checks were run without connecting to PostgreSQL. The legacy validation and generation used the existing guarded local commands. Domain Prisma commands used a process-only placeholder `POSTGRES_URL`; no environment file was changed.

| Check | Result |
| --- | --- |
| Legacy, Core, Books, Payroll, CRM schema validation | PASS, all five |
| Legacy and four domain Prisma client generation | PASS, Prisma 6.19.3 |
| Backend build | PASS |
| TypeScript typecheck | PASS |
| ESLint | PASS |
| Full Jest suite | PASS, 214 suites / 1,080 tests |
| Prisma foundation, schema parity, and database guard tests | PASS, 34 tests |
| `git diff --check` | PASS |

These results establish static/schema/test compatibility only. No PostgreSQL migration, native database concurrency test, end-to-end API test, data reconciliation, or cutover validation was performed.

## 9. Phase 2.4B handoff: remaining legacy service consumers

The current-source scan finds **35 remaining business service files** importing the legacy `PrismaService`: **32 Books and 3 Core**. The separate legacy health controller remains intentionally on the legacy provider. Counts below are grouped by service path and are mutually exclusive; copy-source files are listed in their own group.

### Cash Disbursement — 10

- `src/books/cash-disbursements/advances-to-suppliers/advances-to-suppliers.service.ts`
- `src/books/cash-disbursements/cash-advance/cash-advance-settlement.service.ts`
- `src/books/cash-disbursements/cash-advance/cash-advance.service.ts`
- `src/books/cash-disbursements/cash-voucher/cash-voucher.service.ts`
- `src/books/cash-disbursements/disbursement-voucher/disbursement-voucher.service.ts`
- `src/books/cash-disbursements/petty-cash-replenishment/petty-cash-replenishment.service.ts`
- `src/books/cash-disbursements/petty-cash-voucher/petty-cash-voucher.service.ts`
- `src/books/cash-disbursements/request-for-payment/request-for-payment.service.ts`
- `src/books/cash-disbursements/revolving-fund-replenishment/revolving-fund-replenishment.service.ts`
- `src/books/cash-disbursements/revolving-fund/revolving-fund.service.ts`

### Cash Receipt — 4

- `src/books/cash-receipts/acknowledgement-receipt/acknowledgement-receipt.service.ts`
- `src/books/cash-receipts/collection-receipt/collection-receipt.service.ts`
- `src/books/cash-receipts/official-receipt/official-receipt.service.ts`
- `src/books/cash-receipts/provisional-receipt/provisional-receipt.service.ts`

### Purchasing — 2

- `src/books/purchasing/purchase-order/purchase-order.service.ts`
- `src/books/purchasing/purchase-request/purchase-request.service.ts`

### Sales — 7

- `src/books/sales/billing-invoice/billing-invoice.service.ts`
- `src/books/sales/billing-statement/billing-statement.service.ts`
- `src/books/sales/billing/billing.service.ts`
- `src/books/sales/sales-invoice/sales-invoice.service.ts`
- `src/books/sales/sales-order/sales-order.service.ts`
- `src/books/sales/sales-quotation/sales-quotation.service.ts`
- `src/books/sales/service-invoice/service-invoice.service.ts`

### Inventory — 1

- `src/books/inventory/delivery-receipt/delivery-receipt.service.ts`

### Approval Management — 1

- `src/books/system-administration/approval-management/approval-management.service.ts`

### Customized Reports — 1

- `src/books/system-administration/customized-reports/customized-reports.service.ts`

### Core Onboarding and Workspace — 3

- `src/core/onboarding/onboarding.service.ts`
- `src/core/workspace/companies/workspace-companies.service.ts`
- `src/core/workspace/users/workspace-users.service.ts`

### Remaining copy-source services — 6

- `src/books/accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service.ts`
- `src/books/cash-disbursements/advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service.ts`
- `src/books/cash-disbursements/cash-advance/copy-from/cash-advance-copy-source.service.ts`
- `src/books/cash-disbursements/petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service.ts`
- `src/books/cash-disbursements/revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service.ts`
- `src/books/cash-receipts/collection-receipt/copy-from/collection-receipt-copy-source.service.ts`

The Cash Disbursement, Cash Receipt, Purchasing, Sales, and Inventory transaction CREATE paths must be reviewed for mandatory independent-mode idempotency, request replay, audit capture, and delivery failure behavior. Approval Management writes and approval transitions need Books persistence and audit coverage appropriate to their writes; they are not automatically financial CREATEs. Customized Reports is read/configuration work and requires Core company/unit enrichment and filter/order/pagination parity, not financial CREATE idempotency. Copy-source services are reads/validation used by financial CREATE flows; migrate them with their callers, but do not assign CREATE keys to the copy-source lookup itself. Core onboarding/workspace changes need recoverable Core and Books transactions, without repeating checkout/payment work or activating an incompletely initialized company.

## 10. Known limitations and blockers

- Independent database mode remains explicitly disabled by `src/config/environment.ts`.
- Core and Books migrations currently contain placeholders; the outbox table and its unique idempotency constraint do not exist in a database yet.
- The remaining 35 services still use legacy persistence and may rely on cross-domain relation includes, relation filters, nested writes, or shared transaction types.
- Financial behavior and outbox semantics have not been tested against PostgreSQL; mocks cannot establish advisory-lock, unique-index, commit-acknowledgment, or rollback behavior.
- Core onboarding and Books company/user initialization still need independent-transaction partial-failure recovery, authorization, and retry tests.
- The legacy schema and 168 migration directories remain required for compatibility and rollback. No data extraction, ID/sequence reconciliation, or frontend Idempotency-Key coordination has occurred.

## 11. Phase 2.4B handoff requirements

1. Migrate the groups in section 9 to their owning domain clients. Replace Core-dependent joins with owner-side lookups while preserving filters, sort order, pagination, authorization, and response contracts.
2. Integrate the audit executor/outbox and CREATE receipts into applicable write transactions. Keep legacy behavior/header compatibility unchanged; do not enable domain mode while a required workflow is unconverted.
3. Separate Core onboarding/workspace writes from Books company and employee-party initialization using recoverable, idempotent domain transactions. Preserve payment, trial, subscription, and activation prerequisites.
4. Add service-level tests for tenant/branch scope, cross-domain enrichment, financial posting, audit failure/retry, changed-payload conflicts, concurrent same-key requests, and provisioning partial failures.
5. Keep the legacy schema and migrations until the separately approved Books outbox migration, independent database creation, staging data migration/reconciliation, frontend key coordination, and E2E cutover checks are complete.

The historical progress and implementation detail remain in `GR8_NEO_PHASE_2_4_DATABASE_BOUNDARY_IMPLEMENTATION.md`.
