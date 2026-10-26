# GR8 Neo Phase 1.6 — Provisioning Boundary Implementation

## 1. Executive Summary

Company setup now crosses an explicit in-process Core-to-Books service boundary. `BooksCompanyProvisioningService` owns the existing Books company defaults, company/user party synchronization, and workspace employee-party synchronization. Core onboarding and workspace company/user services call that operation through NestJS dependency injection.

This is still one NestJS application using the existing `PrismaService`, schema, database, and caller-owned Prisma transactions. The Books service reports success or failure; Core rethrows a returned failure inside its transaction so existing rollback behavior is preserved. No API routes, payment flows, activation rules, database objects, or provisioning frameworks changed.

## 2. Previous Provisioning Flow

`OnboardingService.saveCompanyDetails` and `WorkspaceCompaniesService.create` directly imported and called Books seed functions. Each executed party synchronization and 14 Books default seeders in the same Prisma transaction as Core company and workspace records. Both then created Core default company roles. Workspace company creation also created the initial membership in that transaction.

`WorkspaceUsersService.create` and `.update` created or changed Core users and memberships, then directly created or updated Books employee parties inside the same Prisma transaction. `WorkspaceCompaniesService.update` directly synchronized the Books company party after changing the Core company profile.

## 3. New Core/Books Responsibility Boundary

| Responsibility | Owner | Implementation |
|---|---|---|
| Company identity, workspace, membership, billing, onboarding and activation eligibility | Core | Existing Core services and transactions |
| Company party and creator party synchronization | Books | `BooksCompanyProvisioningService.initializeCompany` |
| Books company defaults | Books | `BooksCompanyProvisioningService.initializeCompany` |
| Company profile synchronization to the Books party | Books | `BooksCompanyProvisioningService.syncCompanyProfile` |
| Employee party assignment, account defaults and numbering | Books | `BooksCompanyProvisioningService.syncWorkspaceUserParties` |

`BooksCompanyProvisioningModule` exports the service and is imported by the Core feature modules that use it. The module has no dependency on Core modules, so it does not introduce a module cycle or require internal HTTP calls.

## 4. Files Changed

Created:

- `src/books/company-provisioning/books-company-provisioning.module.ts`
- `src/books/company-provisioning/books-company-provisioning.service.ts`
- `src/books/company-provisioning/books-company-provisioning.service.spec.ts`
- `docs/architecture/GR8_NEO_PHASE_1_6_PROVISIONING_BOUNDARY_IMPLEMENTATION.md`

Updated:

- `src/books/books.module.ts`
- `src/core/onboarding/onboarding.module.ts`
- `src/core/onboarding/onboarding.service.ts`
- `src/core/onboarding/onboarding.service.spec.ts`
- `src/core/workspace/companies/workspace-companies.module.ts`
- `src/core/workspace/companies/workspace-companies.service.ts`
- `src/core/workspace/companies/workspace-companies.service.spec.ts`
- `src/core/workspace/users/workspace-users.module.ts`
- `src/core/workspace/users/workspace-users.service.ts`
- `src/core/workspace/users/workspace-users.service.spec.ts`

No controllers or route declarations were changed.

## 5. Books Provisioning Service

`src/books/company-provisioning/books-company-provisioning.service.ts` accepts the caller's existing `Prisma.TransactionClient`. Its company setup method runs company party synchronization, creator party setup, and then these existing defaults in their prior order:

1. Terms
2. Item variations
3. Units of measure
4. Payment types
5. Chart of Accounts
6. Services
7. Credit/debit maintenance
8. Disbursement types
9. Collection types
10. Item categories
11. Discounts
12. Responsibility centers
13. Bank accounts
14. Warehouses

The service returns `{ success: true }` or `{ success: false, error }`. The error object is returned unchanged. Core callers throw that error inside their existing transaction so it rejects and rolls back as before.

The workspace-user operation preserves the old selected-party validation, party/account updates, employee type assignment, PM transaction-number generation, and user identity values. The `findAvailableEmployeeParties` path also uses the Books-owned numbering lookup.

## 6. Core Orchestration

- `OnboardingService.saveCompanyDetails` continues to create or update an inactive `PROVISIONING` company and HEAD-OFFICE unit, runs Books setup through the service, creates Core default roles, and updates the onboarding draft in its existing transaction.
- `WorkspaceCompaniesService.create` keeps the manual payment confirmation check before company creation. It retains the existing company `status`/`isActive` values, calls Books setup in its existing transaction, then creates roles and membership as before. Billing setup and its existing cleanup-on-failure behavior remain after that transaction.
- `WorkspaceCompaniesService.update` keeps company and company-party profile synchronization within its current transaction.
- `WorkspaceUsersService.create` and `.update` keep Core user/membership work and Books employee-party synchronization in the same existing transaction.

The Books provisioning service has no company activation operation and does not write Company status or activation fields.

## 7. Transaction Compatibility

All current operations still use the one existing Prisma client and database. The Books service receives the same transaction client already used by Core. A Books failure propagates out of that transaction; company/user/membership and Books writes therefore retain the previous atomic rollback boundary.

Transactions that will need redesign for separate databases include company onboarding, workspace company creation and cleanup, company profile synchronization, and workspace-user plus employee-party synchronization. A single Prisma transaction cannot span the future Core and Books PostgreSQL databases. This phase deliberately does not split those transactions or add a distributed transaction pattern.

## 8. Idempotency Assessment

The service reuses existing seed functions without adding duplicate seed implementations. The inspected seed handlers use existing-record checks, `upsert`, or `createMany` with `skipDuplicates` across the defaults; party synchronization checks for existing company/user parties before creating. Item variation, responsibility center, bank and warehouse setup include existing-record checks before creation.

These safeguards support sequential re-entry. Several handlers use read-before-create, so this does not establish race-safe idempotency for concurrent provisioning. The service adds no automatic retry. Transaction rollback remains the current recovery protection when a setup operation fails before commit.

## 9. Retry Behavior

No new retry endpoint, job, table, or repair command was added. If the current onboarding or workspace creation transaction fails during Books setup, the transaction rolls back its Core and Books records. Callers may restart through their existing workflow. Workspace billing setup retains its current cleanup path if it fails after the company transaction commits.

There is no safe general retry operation here for already committed inactive companies. The existing company-bootstrap framework has its own active-company filtering, and this phase does not broaden it. Cross-database retry needs an explicit persisted workflow and validation policy before implementation.

## 10. Company Activation Requirements

Existing activation behavior is unchanged:

- Onboarding company details are saved with `status: PROVISIONING` and `isActive: false`.
- `OnboardingService.complete` activates the company only as part of the existing completion transaction, which also requires the selected subscription and plan module checks to succeed. A missing subscription throws and rejects that transaction.
- Workspace company creation checks confirmed manual payment before creating a company. Unconfirmed manual billing remains `PROVISIONING` and inactive; automatic billing or a confirmed manual payment follows the existing active path.
- Billing setup errors retain the existing cleanup behavior.

Books setup success alone cannot satisfy or bypass these conditions.

## 11. Workspace User Integration

`WorkspaceUsersService` remains responsible for user identity, memberships, role/unit access, and current transaction orchestration. It delegates Books employee party synchronization to `BooksCompanyProvisioningService` using the same transaction, preserving employee party IDs/links and accounting defaults.

When databases separate, the Core user/membership commit and Books party update cannot be atomic. The system will need a retry/reconciliation rule for partial completion and must preserve the logical Core user ID in Books. Payroll employee records are not introduced here.

## 12. Test Coverage

Added `BooksCompanyProvisioningService` tests for default operation ordering, preserving and returning the original failure, stopping later defaults after failure, re-entering the same ordered handlers on an explicit second call, and ensuring the Books service does not activate companies. Existing workspace-user tests now exercise the Books-owned employee party operation and retain assertions for party selection, defaults, and transaction numbering. Existing onboarding tests verify the completion/activation path; a workspace-company test verifies that an unconfirmed additional-company payment is rejected before company creation can proceed.

The repeat-call test confirms the service delegates in the same sequence; it does not claim concurrency-safe idempotency for read-before-create seed handlers.

## 13. Validation Results

| Command | Result |
|---|---|
| `corepack pnpm run build` | Passed |
| `corepack pnpm run typecheck` | Passed after fixing a test typing issue |
| `corepack pnpm test --runInBand` | Passed: 200 suites, 940 tests |
| `corepack pnpm run lint:check` | Passed after formatting the changed TypeScript files |
| `corepack pnpm run db:validate:local` | Passed; existing `prisma/schema.prisma` validated |
| `git diff --check` | Passed before this report was added; rerun after final documentation update |

The full unit suite emitted its existing OCR and billing test log messages; no test failures remained.

Static checks found one `src/main.ts`, with the existing `PORT ?? 3000` bootstrap and `/api` global prefix. No controller files changed in this phase. No runtime endpoint checks or database writes were performed.

## 14. Remaining Cross-Database Risks

- Company and Books setup will no longer share an atomic transaction after database separation.
- Workspace-user and employee-party writes will also become independently committed.
- Existing seed handlers are not all concurrency-safe despite sequential duplicate checks/upserts.
- Company cleanup currently assumes Core and Books records share the same database transaction.
- A future retry/reconciliation policy must not activate companies or bypass billing and onboarding requirements.
- Stable company, company unit, and user IDs must remain logical references in Books after foreign keys are removed.

## 15. Recommended Next Phase

Review and approve the service boundary and its transaction handoff. Then design the Core/Books Prisma ownership split and a staging-only migration/reconciliation plan. That plan must explicitly replace the current shared transaction assumptions with safe provisioning states and retry rules before any database separation is implemented.

### Implemented behavior

- Books defaults and party operations now have an explicit Books-owned service boundary.
- Core retains company, workspace, billing, onboarding, and activation orchestration.
- Existing database transaction ownership and seed order are preserved.

### Deferred changes

- Independent Core and Books Prisma clients/databases.
- Persistent retry/reconciliation for committed partial provisioning.
- Race-safe idempotency guarantees for all seed handlers.
- Changes to shared provisioning or company-bootstrap frameworks.
