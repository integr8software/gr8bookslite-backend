# GR8 NEO — Phase 1.5 Script and Provisioning Organization

**Assessment date:** 2026-10-13
**Repository baseline:** `develop` at `d9af6f634ecda9cbcd19bb3d2981c73d19ac0cc7`
**Scope:** Structural relocation of clearly owned scripts and seed implementations. The current single NestJS application, Prisma schema, and PostgreSQL database remain unchanged.

## 1. Executive Summary

Database command-line scripts and seed implementations are now grouped by current Core and Books ownership. Shared environment guards and guarded launchers are under `scripts/shared/`. Existing feature-level seed functions remain beside their Books/Core features.

The existing root command names and the guarded command behavior were preserved. The root `package.json` still has 166 scripts, including the same 142 `db:*` command names present before this change. Script targets now point to their relocated files. The platform provisioning runner, company-bootstrap registry, full local seed entry point, and mixed reference/demo commands remain in their current shared locations because splitting them would change or risk changing orchestration semantics.

No database behavior, schema, migration, onboarding flow, or company activation behavior was changed. No seed, provisioning, migration, repair, reset, or database-write command was run.

## 2. Previous Folder Structure

Before this phase, domain seed implementations were together under `prisma/seeds/`, Core and Books database CLIs were together under `prisma/scripts/`, and shared environment guards and wrappers were directly under `scripts/` and `scripts/env/`.

The repository still has one root `package.json`, one pnpm lockfile, one Prisma schema/client, and one database. This phase did not establish per-domain databases or Prisma clients.

## 3. New Folder Structure

```text
prisma/
  schema.prisma
  migrations/
  core/seeds/                 # Core-owned seed implementations
  books/seeds/                # Books-owned seed implementations
  seeds/                      # Shared client and deferred mixed seeders
  provisioning/               # Existing shared ordered platform runner
  company-bootstrap/          # Existing shared company audit/repair registry
  scripts/                    # Shared/mixed CLI orchestration and utilities

scripts/
  core/                       # Core database CLIs
  books/                      # Books database CLIs
  shared/                     # Environment guards and guarded launchers
```

No empty `prisma/core/provisioning`, `prisma/books/provisioning`, Payroll, or CRM directories were created. Current provisioning remains one ordered mixed workflow. Domain-specific provisioning directories should be added when the routines can be separated without changing behavior.

## 4. Core Scripts and Seeders

Core-owned standalone CLIs now live in `scripts/core/`: platform admin bootstrap, SaaS access audit/backfill, subscription repair/renewal, head-office backfill, local user-data cleanup, and the address/PSGC seed entry point.

Core-owned seed implementations now live in `prisma/core/seeds/`: the module and module-system catalogs, module/system/plan seeders, super-admin seed, default-role catalog/seeder, and address reference seeder. The module catalog and plan seed implementations continue to contain the same catalog data and reconciliation behavior; only their paths and imports changed.

## 5. Books Scripts and Seeders

Books-owned standalone CLIs now live in `scripts/books/`: default maintenance runners for bank accounts, chart of accounts, collection/disbursement types, credit/debit maintenance, discounts, item categories/variations, payment types, responsibility centers, services, terms, units of measurement, warehouses, plus the Books supplier verification utility.

Books-owned database seed implementations now live in `prisma/books/seeds/`: credit/debit maintenance defaults, party entity types, and tax catalog data. The existing feature-level functions under `src/books/**/seed/` were not moved or copied.

Address and tax CSV files remain under `prisma/seed-data/` because the directory contains both Core address reference CSVs and Books tax data. The relocated seeders use paths that continue to resolve to this existing directory.

## 6. Shared Orchestration

These components remain together to preserve their current ordering, transaction, filtering, and error behavior:

| Component | Current location | Reason retained |
|---|---|---|
| Full local seed entry point | `prisma/seed.ts` | Orders Core, Books, shared, and fixture seed work and retains `assertLocalDatabase()`. Its imports now point to the domain seed folders. |
| Platform provisioning runner and CLI | `prisma/provisioning/provisioning.runner.ts`, `prisma/scripts/provision-platform.ts` | One fixed sequence provisions module catalogs, systems, party entity types, plans, taxes, and tax posting rules before updating `PlatformVersion`. Only the imported seed implementation paths changed. |
| Company bootstrap registry and CLI | `prisma/company-bootstrap/`, `prisma/scripts/repair-company-bootstrap.ts` | The registry mixes Core readiness checks with Books defaults, and its ordered inspect/backup/apply/error behavior is intentionally unchanged. It still filters to active companies. |
| Reference seed command | `prisma/scripts/seed-reference.ts` | It combines Core address data, Books party/tax data, Books tax-posting rules, and Core subscription plans. It retains one guarded command and the same order. |
| Accounting/Inventory demo admin seed | `prisma/scripts/seed-accounting-inventory-admin.ts` | It creates Core user/company/subscription records together with Books demo data. It remains a mixed command; only imports to relocated Core catalogs changed. |
| Shared seed utilities and deferred seeds | `prisma/seeds/prismaClient.ts`, `seedLocalFixtures.ts`, `seedModuleFields.ts` | The Prisma client is shared infrastructure; local fixtures span domains; dynamic module fields depend on the current cross-product catalog/UI assumptions. |
| Shared provisioning utilities | `prisma/scripts/assertLocalDatabase.ts`, `runSeedTask.ts`, `permissionArchitectureMetrics.ts`, migration verification/repair scripts | They implement shared safety, lifecycle, or mixed catalog behavior and have not been duplicated. |

The provisioning step order remains: `seedModules` → `seedModuleSystems` → `seedPartyEntityTypes` → `seedSubscriptionPlans` → `seedTaxes` → `seedTaxPostingRules` → `PlatformVersion.upsert`. The runner’s checksum, version, catalog reconciliation, logging, and failure behavior were not intentionally changed.

## 7. Files Moved

### Core seed implementations

| Previous path | New path |
|---|---|
| `prisma/seeds/masterDefaultRoleCatalog.ts` | `prisma/core/seeds/masterDefaultRoleCatalog.ts` |
| `prisma/seeds/moduleCatalog.ts` | `prisma/core/seeds/moduleCatalog.ts` |
| `prisma/seeds/moduleSystemCatalog.ts` | `prisma/core/seeds/moduleSystemCatalog.ts` |
| `prisma/seeds/seedAddressReferences.ts` | `prisma/core/seeds/seedAddressReferences.ts` |
| `prisma/seeds/seedMasterDefaultRoles.ts` | `prisma/core/seeds/seedMasterDefaultRoles.ts` |
| `prisma/seeds/seedModules.ts` | `prisma/core/seeds/seedModules.ts` |
| `prisma/seeds/seedModuleSystems.ts` | `prisma/core/seeds/seedModuleSystems.ts` |
| `prisma/seeds/seedSubscriptionPlans.ts` | `prisma/core/seeds/seedSubscriptionPlans.ts` |
| `prisma/seeds/seedSuperAdmin.ts` | `prisma/core/seeds/seedSuperAdmin.ts` |

### Books seed implementations

| Previous path | New path |
|---|---|
| `prisma/seeds/seedCreditDebitMaintenance.ts` | `prisma/books/seeds/seedCreditDebitMaintenance.ts` |
| `prisma/seeds/seedPartyEntityTypes.ts` | `prisma/books/seeds/seedPartyEntityTypes.ts` |
| `prisma/seeds/seedTaxes.ts` | `prisma/books/seeds/seedTaxes.ts` |

### Core database CLIs

| Previous path | New path |
|---|---|
| `prisma/scripts/audit-legacy-saas-access.ts` | `scripts/core/audit-legacy-saas-access.ts` |
| `prisma/scripts/backfill-legacy-saas-access.ts` | `scripts/core/backfill-legacy-saas-access.ts` |
| `prisma/scripts/backfillCompanyHeadOffices.ts` | `scripts/core/backfillCompanyHeadOffices.ts` |
| `prisma/scripts/bootstrap-admin.ts` | `scripts/core/bootstrap-admin.ts` |
| `prisma/scripts/deleteUserOwnedData.ts` | `scripts/core/deleteUserOwnedData.ts` |
| `prisma/scripts/legacySaasAccessBackfill.ts` | `scripts/core/legacySaasAccessBackfill.ts` |
| `prisma/scripts/renew-company-subscription.ts` | `scripts/core/renew-company-subscription.ts` |
| `prisma/scripts/repair-legacy-company-subscriptions.ts` | `scripts/core/repair-legacy-company-subscriptions.ts` |
| `prisma/scripts/seed-psgc.ts` | `scripts/core/seed-psgc.ts` |

### Books database CLIs

| Previous path | New path |
|---|---|
| `prisma/scripts/seed-default-bank-accounts.ts` | `scripts/books/seed-default-bank-accounts.ts` |
| `prisma/scripts/seed-default-chart-of-accounts.ts` | `scripts/books/seed-default-chart-of-accounts.ts` |
| `prisma/scripts/seed-default-collection-types.ts` | `scripts/books/seed-default-collection-types.ts` |
| `prisma/scripts/seed-default-credit-debit-maintenance.ts` | `scripts/books/seed-default-credit-debit-maintenance.ts` |
| `prisma/scripts/seed-default-disbursement-types.ts` | `scripts/books/seed-default-disbursement-types.ts` |
| `prisma/scripts/seed-default-discounts.ts` | `scripts/books/seed-default-discounts.ts` |
| `prisma/scripts/seed-default-item-categories.ts` | `scripts/books/seed-default-item-categories.ts` |
| `prisma/scripts/seed-default-item-variations.ts` | `scripts/books/seed-default-item-variations.ts` |
| `prisma/scripts/seed-default-maintenance.ts` | `scripts/books/seed-default-maintenance.ts` |
| `prisma/scripts/seed-default-payment-types.ts` | `scripts/books/seed-default-payment-types.ts` |
| `prisma/scripts/seed-default-responsibility-centers.ts` | `scripts/books/seed-default-responsibility-centers.ts` |
| `prisma/scripts/seed-default-services.ts` | `scripts/books/seed-default-services.ts` |
| `prisma/scripts/seed-default-terms.ts` | `scripts/books/seed-default-terms.ts` |
| `prisma/scripts/seed-default-units-of-measurement.ts` | `scripts/books/seed-default-units-of-measurement.ts` |
| `prisma/scripts/seed-default-warehouses.ts` | `scripts/books/seed-default-warehouses.ts` |
| `prisma/scripts/verify-item-suppliers.ts` | `scripts/books/verify-item-suppliers.ts` |

### Shared guard and launcher paths

| Previous path | New path |
|---|---|
| `scripts/env/command-resolver.cjs` and its test | `scripts/shared/env/command-resolver.cjs` and its test |
| `scripts/env/database-guard.cjs` and its test | `scripts/shared/env/database-guard.cjs` and its test |
| `scripts/env/env-loader.cjs` and its test | `scripts/shared/env/env-loader.cjs` and its test |
| `scripts/env/environment-rules.cjs` | `scripts/shared/env/environment-rules.cjs` |
| `scripts/env/package-scripts.test.cjs` | `scripts/shared/env/package-scripts.test.cjs` |
| `scripts/run-with-env.cjs` | `scripts/shared/run-with-env.cjs` |
| `scripts/run-with-process-env.cjs` | `scripts/shared/run-with-process-env.cjs` |

No file implementation was duplicated. The old paths are gone; the file contents were relocated and imports adjusted.

## 8. Files Deferred

| File or group | Classification | Reason deferred |
|---|---|---|
| `prisma/provisioning/provisioning.runner.ts` and `prisma/scripts/provision-platform.ts` | MIXED / shared orchestration | One ordered workflow writes both Core and Books catalog data and updates the shared version record. Splitting its entry point could change ordering or partial-failure behavior. |
| `prisma/company-bootstrap/company-bootstrap.registry.ts`, `.types.ts`, `prisma/scripts/repair-company-bootstrap.ts` | MIXED | Handlers combine Core readiness/access with Books defaults under one ordered audit/backup/apply framework. Keep the registry and active-company filter intact. |
| `prisma/scripts/seed-reference.ts` | MIXED | Combines address, party-type, tax, tax-posting, and plan seeds; retain one command and its order. |
| `prisma/scripts/seed-accounting-inventory-admin.ts` | MIXED | Creates Core identities/company/subscription alongside Books demo defaults. |
| `prisma/seed.ts`, `prisma/scripts/seed-local-fixtures.ts`, `prisma/seeds/seedLocalFixtures.ts` | MIXED / local-only | Existing root seed sequence and local fixture safety checks remain. |
| `prisma/seeds/seedModuleFields.ts` | REQUIRES DECISION | Dynamic field configuration is coupled to current product module codes and frontend-derived field metadata. |
| `prisma/scripts/verifyPermissionArchitecture.ts`, `permissionArchitectureMetrics.ts` | MIXED | Checks a permission/module catalog used by both platform access and Books features. |
| `prisma/scripts/verifyMigrationHistory.ts`, `repairLocalMigrationChecksum.ts`, `assertLocalDatabase.ts`, `runSeedTask.ts` | SHARED | Migration integrity, local environment checks, and Prisma lifecycle helpers are not domain-specific. |
| `prisma/seed-data/` | SHARED / mixed reference data | Address CSVs and the Books tax CSV share the directory; no data file was moved. |
| Root backup and Prisma client-generation helpers | SHARED | They operate on the current single schema/client and remain root-level until per-domain client workflows exist. |

No inactive-company retry behavior was added. The company-bootstrap repair command still has its existing active-company selection and existing apply/backup/error semantics.

## 9. Updated Package Commands

The single root `package.json` remains the command interface. The 142 original `db:*` script names are unchanged, including compatibility aliases such as `db:seed:default-coa:*` and `db:seed:default-uom:*`. Only script file paths and shared guard launcher paths changed. All 166 current root script names remain present.

Examples:

```bash
pnpm run db:bootstrap-admin:local
pnpm run db:seed:default-chart-of-accounts:local
pnpm run db:provision:current
pnpm run db:repair:company-bootstrap:local
```

Each command remains routed through `scripts/shared/run-with-env.cjs` or `scripts/shared/run-with-process-env.cjs` as before. The database command names, environment selection, target database, and operation policy were not changed.

## 10. Environment Safety Guard Compatibility

The guard implementation moved intact from `scripts/env/` to `scripts/shared/env/`; launchers moved to `scripts/shared/`. Their internal relative imports still resolve. The `APP_ENV`, PostgreSQL URL, host/database allowlist, operation allowlist, production confirmations, and local-only `assertLocalDatabase()` checks were not loosened.

The guard classifies sensitive operations by command and script basename. The relocated Core/Books scripts retain their basenames, and guard tests now exercise representative paths in their new locations. Package aliases and the staging workflow use the new guarded launcher path. No direct unguarded seed/provision command was added.

## 11. Platform Provisioning Compatibility

The runner still invokes the same six steps in the same order and performs the same `PlatformVersion.upsert` before its final metrics pass. Core seed imports now resolve from `prisma/core/seeds/`; Books seed imports resolve from `prisma/books/seeds/`. The `PlatformVersion` fields, checksum input, logs, metrics, reconciliation calls, and `runSeedTask` error/disconnect behavior were not changed by this organization.

The existing command aliases `db:provision`, `db:provision:current`, `db:provision:local`, `db:provision:shared`, `db:provision:staging`, and `db:provision:production` still invoke the same guarded shared entry point.

## 12. Company Bootstrap Compatibility

No company-bootstrap registry or handler file moved. Registry order, inspect/apply capabilities, backup snapshots, per-handler transactions, error capture, and active-company filtering are unchanged. The same `db:audit:company-bootstrap:*` and `db:repair:company-bootstrap:*` aliases remain mapped to the existing guarded repair CLI.

The registry still contains mixed Core and Books responsibilities and still is not a retry runner for inactive `PROVISIONING` companies. That boundary is Phase 1.6 work, not part of this phase.

## 13. Validation Results

| Check | Result |
|---|---|
| Git baseline | Branch `develop`; HEAD `d9af6f634ecda9cbcd19bb3d2981c73d19ac0cc7`. The worktree already contained extensive unrelated changes before this phase; they were not reset. |
| Root scripts | 166 names present; all 142 prior `db:*` names retained. A target-path scan found zero missing script targets. |
| `corepack pnpm run build` | Passed. |
| `corepack pnpm run typecheck` | Passed. |
| `corepack pnpm test --runInBand` | Passed: 199 suites, 935 tests. |
| `corepack pnpm run lint:check` | Passed. |
| Guard/command tests | Passed: 30 tests across database guard, command resolver, environment loader, and package scripts. |
| `corepack pnpm run db:validate:local` | Passed; guard approved `prisma:validate`, and the existing single Prisma schema validated. No database write was performed. |
| Provision order review | The six calls and `PlatformVersion.upsert` remain in the same order. |
| `git diff --check` | Passed for tracked changes; new report and moved content also passed a trailing-whitespace scan. |

An initial test command included an extra `--` and caused Jest to treat the option as a test-name pattern. The corrected command above ran the complete suite successfully. No migration, seed, provisioning, repair, reset, or other data-changing command was run.

## 14. Remaining Risks

- `seed-reference`, platform provisioning, demo admin setup, and company bootstrap remain mixed workflows. Their future split needs explicit order, transaction, and failure-semantics review.
- Domain seeders still use the shared Prisma client and current `DATABASE_URL`; this phase does not create database ownership boundaries.
- Address and tax CSVs remain co-located until a data-file organization can preserve their runtime paths.
- Some older phase documents intentionally describe historical paths. Current operational maintenance-seed documentation and current command references were updated; historical phase reports remain as records of their earlier state.
- Existing feature-level seed functions have mixed idempotency characteristics; this phase did not change or claim to improve those guarantees.

## 15. Next Phase Recommendation

Proceed to Phase 1.6 only after reviewing the Core/Books ownership and mixed-workflow notes in the Phase 1.4 assessment. Phase 1.6 should introduce a Books-owned in-process provisioning operation while preserving the existing single database initially, then define retry and compensation semantics around Core company activation, onboarding, and employee-party synchronization. Keep the current provisioning and company-bootstrap frameworks unless implementation evidence shows they cannot support the approved boundary.

Database/schema separation should remain a later approved phase. This Phase 1.5 change does not split databases, Prisma clients, migrations, or ownership of the shared schema.
