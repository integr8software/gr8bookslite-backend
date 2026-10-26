# GR8 NEO Phase 1.3A Domain Structure Implementation

## 1. Executive Summary

The backend remains one NestJS application with one `main.ts`, one root
`AppModule`, one listener, and the existing Prisma client. `AppModule` now
registers Core, Books, Payroll, and CRM composition modules. The existing
feature implementations remain in `src/modules/` except for one small Core
feature, one Books maintenance feature, and the shared health endpoint, which
were physically relocated.

The current dashboard source showed that the Phase 0 ownership label needed a
correction: it reads `Company`, `CompanyUnit`, and `Membership` data and does
not query accounting records. It now belongs to Core. No business behavior or
HTTP route changed during these moves.

## 2. Previous Folder Structure

The single application used `src/main.ts` and `src/app.module.ts`, with all
feature modules registered individually from `src/modules/`. Shared Nest
infrastructure lived in `src/common`, `src/prisma`, and `src/storage`. There
were no domain composition modules under `src/core`, `src/books`, `src/payroll`,
or `src/crm`.

## 3. New Folder Structure

```text
src/
  main.ts
  app.module.ts
  core/
    core.module.ts
    dashboard/
      dashboard.controller.ts
      dashboard.module.ts
      dashboard.service.ts
  books/
    books.module.ts
    maintenance/
      form-signatories/       # Existing Books feature moved as one unit
  payroll/
    payroll.module.ts
  crm/
    crm.module.ts
  shared/
    health/
      health.controller.ts
      health.module.ts
  modules/                  # Existing business features, transitional
  prisma/                   # Existing PrismaService, unchanged
```

The target `src/core/<feature>` and `src/books/<feature>` layout will be filled
incrementally. This change does not relocate every existing feature.

## 4. CoreModule Implementation

`src/core/core.module.ts` groups authentication, users, workspace and company
management, membership/unit access, billing, onboarding, platform catalogs,
default roles, audit logs, and the workspace dashboard. It exports the existing
`AuthModule`, `UsersModule`, and `BillingModule` as the initial Core-facing Nest
providers. Their implementations and provider definitions remain in their
existing locations under `src/modules/`.

The dashboard was moved to `src/core/dashboard/` because its current service
only queries company/workspace identity data. The Phase 0 assessment had
classified it as Accounting based on a broader assumption; the actual service
does not support that classification. The dashboard controller's route remains
`/api/v1/dashboard/workspace-overview`.

## 5. BooksModule Implementation

`src/books/books.module.ts` composes the existing Books features: maintenance
catalogs, purchasing, accounts payable, cash disbursement and receipt, sales,
general journal, inventory delivery receipt, tax, OCR, approvals, transaction
numbering, Books reports, and accounting administration. Form Signatories was
moved as a self-contained Books maintenance feature; the other module source
remains under `src/modules/` during this first composition step.

The root `AppModule` no longer lists those Books feature modules individually;
it imports `BooksModule` once. Existing controllers and route metadata are
unchanged.

## 6. PayrollModule Implementation

`src/payroll/payroll.module.ts` is a minimal empty Nest module. No Payroll
business features or models were found in the current implementation, so none
were invented or copied.

## 7. CrmModule Implementation

`src/crm/crm.module.ts` is a minimal empty Nest module. No CRM business
features or models were found in the current implementation.

## 8. Modules Physically Moved

| Previous path | New path | Reason |
|---|---|---|
| `src/modules/maintenance/form-signatories/dto/form-signatory-response.dto.ts` | `src/books/maintenance/form-signatories/dto/form-signatory-response.dto.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/dto/form-signatory-row.dto.ts` | `src/books/maintenance/form-signatories/dto/form-signatory-row.dto.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/dto/save-form-signatory.dto.ts` | `src/books/maintenance/form-signatories/dto/save-form-signatory.dto.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/form-signatories.controller.ts` | `src/books/maintenance/form-signatories/form-signatories.controller.ts` | Controller route metadata is unchanged. |
| `src/modules/maintenance/form-signatories/form-signatories.module.ts` | `src/books/maintenance/form-signatories/form-signatories.module.ts` | Registered by `BooksModule`. |
| `src/modules/maintenance/form-signatories/form-signatories.service.spec.ts` | `src/books/maintenance/form-signatories/form-signatories.service.spec.ts` | Keeps the feature's test with its implementation. |
| `src/modules/maintenance/form-signatories/form-signatories.service.ts` | `src/books/maintenance/form-signatories/form-signatories.service.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/lookups/form-signatories-lookup.service.spec.ts` | `src/books/maintenance/form-signatories/lookups/form-signatories-lookup.service.spec.ts` | Keeps the lookup test with its implementation. |
| `src/modules/maintenance/form-signatories/lookups/form-signatories-lookup.service.ts` | `src/books/maintenance/form-signatories/lookups/form-signatories-lookup.service.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/mappers/form-signatory.mapper.ts` | `src/books/maintenance/form-signatories/mappers/form-signatory.mapper.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/prisma/form-signatory.include.ts` | `src/books/maintenance/form-signatories/prisma/form-signatory.include.ts` | Part of the relocated Books feature. |
| `src/modules/maintenance/form-signatories/types/form-signatory.type.ts` | `src/books/maintenance/form-signatories/types/form-signatory.type.ts` | Part of the relocated Books feature. |
| `src/modules/dashboard/dashboard.controller.ts` | `src/core/dashboard/dashboard.controller.ts` | Company/workspace overview uses Core-owned identity data. |
| `src/modules/dashboard/dashboard.module.ts` | `src/core/dashboard/dashboard.module.ts` | Keeps the controller and service in one feature boundary. |
| `src/modules/dashboard/dashboard.service.ts` | `src/core/dashboard/dashboard.service.ts` | Queries Company, CompanyUnit, and Membership only. |
| `src/modules/health/health.controller.ts` | `src/shared/health/health.controller.ts` | Shared operational health endpoint, not product business logic. |
| `src/modules/health/health.module.ts` | `src/shared/health/health.module.ts` | Keeps the health controller registered in the shared area. |

No other Books business feature was physically moved in this batch. The
remaining candidate maintenance modules have broader model, workflow,
provisioning, or cross-feature coupling; they remain under `src/modules/` until
a similarly bounded move is identified.

## 9. Modules Not Yet Moved

All existing authentication, user, workspace, billing, onboarding, inventory,
accounting, and administration implementations other than the moved dashboard
and Form Signatories modules remain under `src/modules/`. This includes company
provisioning and accounting defaults.
Payroll and CRM have only their minimal composition modules.

Address/reference, AI assistant, and table preferences remain registered at
the root `AppModule` because Phase 0 marked their ownership as unresolved or
cross-domain. They were not assigned to Core or Books by folder placement
alone. Global configuration, cache, throttling, Prisma, storage, and the APP
guard remain configured at the root.

## 10. Updated Imports

- `src/app.module.ts` imports `CoreModule`, `BooksModule`, `PayrollModule`,
  `CrmModule`, and the relocated `HealthModule`.
- Core and Books feature modules are registered through their composition
  modules rather than repeated in `AppModule`.
- `BooksModule` now imports Form Signatories from
  `src/books/maintenance/form-signatories/`.
- The moved Form Signatories module/controller/service now import Auth and
  workspace audit features from their existing `src/modules/` locations.
- `src/core/dashboard/dashboard.module.ts` and its controller now refer to the
  existing AuthModule/JWT guard under `src/modules/auth/`.
- Dashboard imports of `src/common` and `src/prisma` remain valid from the new
  directory depth.
- The security review's dashboard source links now point at `src/core/dashboard/`.
- Health's controller continues to use the same common decorator and
  `PrismaService` imports; moving it does not alter its route or response.

No TypeScript path aliases or Jest configuration needed changes. Tests located
inside the moved dashboard feature were not present. The two existing
Form Signatories unit test files moved with that feature and were discovered by
the unchanged root Jest configuration.

## 11. Dependency Issues

The composition modules do not register providers directly, so existing
provider scopes remain owned by the original feature modules. The existing
global `PrismaModule`, configuration, storage, and throttler guard remain
configured once at the application root.

Core features continue to have dependencies on reference data, shared access,
storage, and Books-owned company defaults in the current implementation.
Books features continue to import Auth/access infrastructure and the global
Prisma module directly. These existing dependencies are preserved and are not
yet clean persistence boundaries. No import from a feature module points back
to `CoreModule` or `BooksModule`, so the new composition layer does not create
a module cycle.

## 12. Existing Prisma Compatibility

All features continue using the existing global `PrismaService` and generated
`@prisma/client`. `prisma/schema.prisma`, `prisma.config.ts`, migrations,
database URLs, and transaction code were not changed. No database operation,
migration, seed, or provisioning command was run.

## 13. Scripts/Seeds/Provisioning Assessment

The existing mechanisms remain at their current locations:

| Current location | Current purpose |
|---|---|
| `scripts/env/` and `scripts/run-with-env.cjs` / `run-with-process-env.cjs` | Environment loading and database safety guards. |
| `prisma/seeds/` and `prisma/seed.ts` | Seed orchestration and shared/platform reference data. |
| `prisma/provisioning/` | Existing platform catalog provisioning runner and tasks. |
| `prisma/company-bootstrap/` | Existing company defaults registry and repair flow. |
| `prisma/scripts/` | Seed, verify, audit, repair, migration-history, and administrative CLIs. |
| `src/modules/**/seed/` | Feature defaults used by company provisioning and maintenance. |

These are separate current responsibilities, not duplicate frameworks. A
future ownership move should update every importer, preserve each guard, and
keep retries and transaction behavior explicit. This phase does not reorganize
or copy any script, seed, or provisioning file.

## 14. Validation Results

Validation results are recorded here after running the commands for this
change:

| Check | Result |
|---|---|
| `corepack pnpm run build` | Passed. |
| `corepack pnpm run typecheck` | Passed. |
| `corepack pnpm test` | Passed: 199 suites and 935 tests. |
| `corepack pnpm run lint:check` | Passed. |
| `corepack pnpm run db:validate:local` | Passed; the existing schema is valid. The guarded command did not run a migration or modify database contents. |
| `git diff --check` | Passed. |
| One bootstrap / one port / module registration | Verified: only `src/main.ts` and `src/app.module.ts` bootstrap the application; `main.ts` reads `PORT` with fallback `3000`. The 53 feature modules imported by the prior root module are all accounted for under Core, Books, or retained root imports; no module is directly registered twice across `AppModule`, `CoreModule`, and `BooksModule`. |
| API route metadata unchanged | Verified in source for the moved dashboard and health controllers: `/api/v1/dashboard/workspace-overview` and `/api/v1/health` retain their existing controller metadata. No HTTP listener smoke check was run. |

No database migration, seed, provisioning, reset, or repair command was run.

## 15. Next Migration Batch

Keep the new composition modules stable first. Then select one Books feature by
tracing its module imports, external service imports, seed/provisioning
references, route metadata, tests, and Prisma transaction use. Update those
references in the same small change and verify the generated OpenAPI routes
remain stable. Avoid moving a maintenance feature whose defaults are imported
by onboarding or multiple provisioning commands until those call sites have a
reviewed transition plan.
