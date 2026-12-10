# GR8 NEO — Phase 2.4B Final Persistence Migration

> Historical implementation/discovery report. Paths, migration status, and test results below describe that review, not the current checkout. Consult `AGENTS.md`, the repository README, and current source before using these instructions.

## Implementation Group 1: Cash Disbursement

**Status: not complete.** This run verified the current baseline and validation commands, but did not retain Cash Disbursement persistence changes. A mechanical client substitution exposed cross-domain access and audit dependencies that require service-specific refactoring; retaining that substitution would have broken type safety and transactional audit behavior. The 14 requested consumers remain on the legacy client.

## 1. Starting and final consumer inventory

Current source recount before and after this run:

| Domain | Starting | Final |
| --- | ---: | ---: |
| Books business services using `PrismaService` | 32 | 32 |
| Core business services using `PrismaService` | 3 | 3 |
| **Total** | **35** | **35** |

The requested target of 21 total consumers was not achieved. All 14 Cash Disbursement paths below remain active legacy consumers:

| Workflow | Path |
| --- | --- |
| Advances to Suppliers | `src/books/cash-disbursements/advances-to-suppliers/advances-to-suppliers.service.ts` |
| Advances to Suppliers copy source | `src/books/cash-disbursements/advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service.ts` |
| Cash Advance settlement | `src/books/cash-disbursements/cash-advance/cash-advance-settlement.service.ts` |
| Cash Advance | `src/books/cash-disbursements/cash-advance/cash-advance.service.ts` |
| Cash Advance copy source | `src/books/cash-disbursements/cash-advance/copy-from/cash-advance-copy-source.service.ts` |
| Cash Voucher | `src/books/cash-disbursements/cash-voucher/cash-voucher.service.ts` |
| Disbursement Voucher | `src/books/cash-disbursements/disbursement-voucher/disbursement-voucher.service.ts` |
| Petty Cash Replenishment copy source | `src/books/cash-disbursements/petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service.ts` |
| Petty Cash Replenishment | `src/books/cash-disbursements/petty-cash-replenishment/petty-cash-replenishment.service.ts` |
| Petty Cash Voucher | `src/books/cash-disbursements/petty-cash-voucher/petty-cash-voucher.service.ts` |
| Request for Payment | `src/books/cash-disbursements/request-for-payment/request-for-payment.service.ts` |
| Revolving Fund Replenishment copy source | `src/books/cash-disbursements/revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service.ts` |
| Revolving Fund Replenishment | `src/books/cash-disbursements/revolving-fund-replenishment/revolving-fund-replenishment.service.ts` |
| Revolving Fund | `src/books/cash-disbursements/revolving-fund/revolving-fund.service.ts` |

The three remaining Core consumers are still `src/core/onboarding/onboarding.service.ts`, `src/core/workspace/companies/workspace-companies.service.ts`, and `src/core/workspace/users/workspace-users.service.ts`.

## 2. Boundary findings and blockers

- The current Books domain client intentionally has no Core `Membership`, `CompanyUnit`, or `AuditLog` delegates. These services call legacy access helpers with their Prisma client and perform branch resolution against `companyUnit`; those calls must move to `CoreLookupService` while preserving the existing Super Admin and branch access rules.
- `CashAdvanceSettlementService` writes `tx.auditLog` directly inside a Books transaction. `AuditLog` is Core-owned in the domain schemas, so this path cannot run against the Books client. It needs conversion to the existing `BooksAuditTransactionService` capture/outbox contract while preserving settlement transaction integrity.
- The other financial services write audit events through their existing helpers. Their write transactions have not yet been adopted by `BooksAuditTransactionService`; the audit capture must be registered inside each same Books transaction before an outbox event can be delivered after commit.
- None of these 10 financial services has been verified to use the approved `BooksAuditTransactionService.create()` flow. Therefore this group has **0/10 verified financial audit integrations and 0/10 verified CREATE idempotency integrations**. Read-only copy-source lookups do not require idempotency keys.
- Existing copy-source methods accept legacy generated transaction types and are invoked from financial workflows. Their transaction-client contracts must be changed together with their callers so copy validation and allocation locks continue to execute against the caller's Books transaction.
- Generated Books types also differ from the legacy generated types (including Core enum ownership and JSON input types). Service-level helpers, test construction, and audit-history/user enrichment need explicit domain types and Core lookups; a constructor-only replacement is insufficient.

These are implementation requirements, not evidence that the workflows have been migrated. No business logic was changed in this run.

## 3. Audit and idempotency coverage

No Cash Disbursement service was integrated with the outbox or financial CREATE idempotency in this run. Existing Phase 2.4A infrastructure remains as documented in `GR8_NEO_PHASE_2_4A_DATABASE_BOUNDARY_FOUNDATION.md`; this group does not change that infrastructure.

Before enabling domain mode, each applicable financial CREATE must use the existing idempotent audited executor, allocate its transaction number after its idempotency claim, persist financial rows and outbox events in the same Books transaction, and replay the original result on retry. UPDATE and status workflows that require a financial audit must use the audited transaction executor. Outbox delivery failure must only retry delivery, never the financial callback.

## 4. Validation

Checks were run against the preserved source baseline. No PostgreSQL connection or database write was used.

| Check | Result |
| --- | --- |
| Legacy Prisma schema validation | PASS (`db:validate:local`, environment guard approved `prisma validate`) |
| Core, Books, Payroll, CRM schema validation | PASS, each with a process-only placeholder `POSTGRES_URL`; no database connection |
| Legacy and four domain Prisma Client generation | PASS, Prisma 6.19.3 |
| Backend build | PASS (`corepack pnpm run build`) |
| TypeScript typecheck | PASS (`corepack pnpm run typecheck`) |
| ESLint | PASS (`corepack pnpm run lint:check`) |
| Full Jest suite | PASS, 214 suites / 1,080 tests |
| Prisma foundation, schema parity, and database guard tests | PASS, 34 tests |
| `git diff --check` | PASS |

The full suite exercises existing Cash Disbursement tests in legacy mode. No new Cash Disbursement migration tests were added, and no domain database financial correctness was established. A temporary client-substitution typecheck was used to identify incompatibilities; those temporary edits were restored and are not part of the result.

## 5. Next implementation group

Group 1 remains open and must be completed before moving to Cash Receipt. The implementation should migrate the 10 business services and four copy-source services together, replace Core-owned queries with `CoreLookupService`, preserve Books transaction scopes, adopt the existing audited executor and CREATE idempotency where applicable, update focused tests and dependency injection, and verify the existing API behavior. Keep independent database mode disabled until the outbox migration and database cutover are separately approved.
