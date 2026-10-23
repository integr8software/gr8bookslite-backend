# GR8 NEO Phase 1.2 Architecture Correction

## 1. Architecture decision

GR8 NEO is a **single NestJS modular monolith**. The backend has one Git
repository, one root `package.json`, one pnpm lockfile, one `main.ts`, one
`AppModule`, one HTTP listener, and one coordinated deployment. Core, Books,
Payroll, and CRM are business domains inside that Nest application. They are not
separate Nest processes or API servers.

The four domains will eventually own four PostgreSQL databases and four Prisma
schemas, generated clients, and migration histories. That persistence split is
future work; this correction does not establish it.

## 2. Why a modular monolith was selected

The existing backend already runs as one Nest application. `src/main.ts`
creates `AppModule`, which composes the existing authentication, workspace,
billing, accounting, inventory, reporting, and infrastructure modules. Those
modules already share in-process Nest providers and a Prisma client.

Keeping one process preserves existing routes, authentication context, request
middleware, webhook raw-body handling, and accounting transaction boundaries.
Internal HTTP calls between modules in the same process would add failure and
deployment paths without creating a useful boundary. Domain ownership should
come from Nest module boundaries and database ownership, not additional servers.

## 3. Changes from Phase 1.1

Phase 1.1 created temporary per-product bootstrap files under `apps/core`,
`apps/books`, `apps/payroll`, and `apps/crm`. This correction removed those
scaffolds and their generated build output. The original backend under `src/`
remains the running application; no business module was moved or deleted.

Removed items included the four placeholder `main.ts`, `AppModule`, and health
controller files; per-app Nest and TypeScript configuration; per-app environment
templates; and the temporary scripts that loaded per-app port settings. The
`CORE_PORT`, `BOOKS_PORT`, `PAYROLL_PORT`, and `CRM_PORT` settings are no longer
used or documented. The existing root `PORT` setting remains authoritative.

The npm lockfile was converted to `pnpm-lock.yaml` and then removed after a
frozen pnpm install succeeded. Existing dependency resolutions were retained.
No app-specific package manifests, `pnpm-workspace.yaml`, Turbo configuration,
or extra shared package were retained. Turbo was assessed as providing no
meaningful task graph with only one package and one Nest application.

## 4. Files removed or refactored

| Area | Result |
|---|---|
| `apps/{core,books,payroll,crm}/` | Removed. These folders contained only the temporary Phase 1.1 foundations and their generated output. |
| `package.json` | Kept as the sole manifest. Removed the per-domain application build/start/dev/typecheck scripts. Kept existing legacy commands and changed nested npm script calls to pinned Corepack pnpm calls. |
| `package-lock.json` | Removed after lock conversion and frozen-install validation. |
| `pnpm-lock.yaml` | Created from the existing npm lockfile and verified with `pnpm install --frozen-lockfile`. |
| `.env.example` | Kept the legacy `PORT`; removed per-domain HTTP ports and hosts. Added commented future per-domain database URL names. The real `.env` was not edited. |
| `README.md` | Updated setup and deployment command examples to Corepack/pnpm. |
| `.github/workflows/backend-advisory.yml` | Updated backend dependency installation and lockfile path filtering for pnpm. |
| `.github/workflows/deploy-staging.yml` | Changed only dependency installation and the build invocation to pnpm; the existing migration/provisioning/restart order is unchanged. `--prod=false` keeps build tools available when `NODE_ENV=production`. |
| `scripts/env/package-scripts.test.cjs` | Updated assertions for the pnpm equivalents of existing scripts. |

The Phase 0 assessment and Phase 1.1 implementation document remain historical
records. This document supersedes the Phase 1.1 recommendation to keep four
application bootstraps.

## 5. Single backend bootstrap

The current application continues to start at:

- `src/main.ts` — creates `AppModule`, calls `configureApp`, sets up OpenAPI,
  and listens on `process.env.PORT` with the existing fallback port `3000`.
- `src/app.module.ts` — imports the existing platform and Books feature
  modules into one Nest application.
- `src/shared/health/health.module.ts` and
  `src/shared/health/health.controller.ts` — health implementation relocated
  during Phase 1.3A without changing the route or behavior.

The current global prefix and URI versioning remain configured by
`src/app.setup.ts`. No new port or domain-specific HTTP listener was added.
Existing endpoints and health behavior were not changed.

The intended domain organization is a future arrangement inside the existing
`src/` tree, for example `src/core/`, `src/books/`, `src/payroll/`,
`src/crm/`, and `src/shared/`. This is an ownership target only: the current
`src/modules/` tree remains in place until each module's imports, providers,
routes, and persistence dependencies have been mapped.

## 6. Shared Core architecture

The target Core domain owns authentication and identity, users, companies and
workspaces, memberships, roles and permissions, administration, product
catalogs, subscriptions, billing, and onboarding. Current implementations are
spread across existing locations such as `src/modules/auth`, `src/modules/users`,
`src/modules/workspace`, `src/modules/billing`, `src/modules/onboarding`,
`src/modules/master`, and `src/common/access`.

These paths have not been moved. A future `CoreModule` can compose Core feature
modules and export narrowly scoped providers such as authentication context,
company access, and entitlements. Books, Payroll, and CRM should consume those
providers in-process. They should not access Core-owned persistence through
shared repositories or issue internal HTTP requests.

The existing `CompanyAccessResolver` rechecks membership and status when
building the request access context. Product modules must continue to enforce
company and unit scope on each operation; receiving a company ID is not
authorization by itself.

## 7. Books, Payroll, and CRM module boundaries

### Books

The Phase 0 source review classified the current accounting and inventory work
as Books-owned. It includes the existing `src/modules` areas for purchasing,
accounts payable, sales, cash receipts and disbursements, general journal,
inventory delivery receipts, accounting maintenance, chart of accounts, Party,
items, warehouses, units of measure, transaction numbering, and accounting
reports. Several workflows also use approvals, OCR, tax rules, storage, and
company context. Their ownership must follow the actual dependencies; reusable
OCR or storage code is not automatically Core-owned.

Those modules remain at their current paths and remain registered in the
existing `AppModule`. Do not make a directory-only move: current services use
the global `PrismaService`, shared access context, imported seed functions, and
transaction clients.

### Payroll and CRM

The source review found no Payroll or CRM business modules or Prisma models.
The removed folders were empty application foundations, not product
implementations. Payroll and CRM module trees should be introduced only when
their feature scope and persistence ownership are designed.

## 8. Central environment configuration

Local development continues to use the root `.env`; `.env.example` documents
the existing configuration. The current backend port is `PORT`, consumed by
`src/main.ts`. No `CORE_PORT`, `BOOKS_PORT`, `PAYROLL_PORT`, `CRM_PORT`, or
per-domain HTTP host variables are configured.

The example includes commented placeholders for future `CORE_DATABASE_URL`,
`BOOKS_DATABASE_URL`, `PAYROLL_DATABASE_URL`, and `CRM_DATABASE_URL` values.
They are not read by the current application and no credentials or real
database values were added. Production and staging continue to receive their
existing values from the deployment environment.

## 9. pnpm setup

`package.json` pins `pnpm@10.33.4` through its `packageManager` field. The
repository has one root manifest and one `pnpm-lock.yaml`; use Corepack to run
commands consistently across developer machines and CI:

```sh
corepack pnpm install --prod=false
corepack pnpm run build
corepack pnpm run dev
corepack pnpm run typecheck
corepack pnpm test
corepack pnpm run lint:check
```

The existing app imports `express` and `dotenv` directly, so they are declared
as root dependencies; test code's direct `@jest/globals` import is declared
among root development dependencies. These declarations make the existing
imports explicit without changing their resolved versions. The lock conversion
also reported the existing `@swc/cli@0.8.1` peer expectation of
`chokidar@^5.0.0` against the resolved `chokidar@4.0.3`; validation passed, so
no forced peer override or upgrade was applied.

Existing database scripts remain available under their existing names. The
guarded runners and their environment checks were not changed. The pnpm
`onlyBuiltDependencies` allowlist is limited to Prisma tooling, bcrypt, and SWC
packages that require install-time native setup. Prisma Client generation is
still performed by the existing root `postinstall` script.

Turborepo is not configured. With one package and one Nest application, root
pnpm scripts already provide the required build, start, test, and validation
commands; Turbo would not provide independent app scheduling or dependency
graph benefits here.

## 10. Future multi-database Prisma strategy

The current database is still defined by `prisma/schema.prisma`,
`prisma.config.ts`, one generated `@prisma/client`, and the existing
`prisma/migrations/` history. The Phase 0 inventory recorded 136 models and 101
enums, with extensive relations across platform and accounting concerns.

The approved future target is one Nest process with distinct persistence
providers and generated clients:

| Domain | Future provider | Future schema/history | Database |
|---|---|---|---|
| Core | `CorePrismaService` | `prisma/core/` | Core database |
| Books | `BooksPrismaService` | `prisma/books/` | Books database |
| Payroll | `PayrollPrismaService` | `prisma/payroll/` | Payroll database |
| CRM | `CrmPrismaService` | `prisma/crm/` | CRM database |

These names and directories describe the target only; none were created here.
Each client must be generated from its own schema and migrations must be run
against that schema's database. No cross-database foreign keys or shared Prisma
models should be introduced. Preserve existing User, Company, CompanyUnit, and
transaction identifier values and validate logical references through Core
services or trusted in-process context.

Transactions remain local to a database. In particular, Books posting must
remain atomic within Books. Current onboarding and company provisioning span
Core-like and Books-like records in the same Prisma transaction; they will need
an explicit retry/partial-failure design before the databases separate.

No database URL behavior, schema, migration, data, generated model, or database
connection was changed for this correction.

## 11. Scripts, seeds, and provisioning organization

The current implementation already has several distinct mechanisms. They were
inspected and left in place:

| Current location | Responsibility |
|---|---|
| `scripts/env/database-guard.cjs`, `env-loader.cjs`, and `command-resolver.cjs` | Environment loading, operation classification, database safety checks, and local command resolution. |
| `scripts/run-with-env.cjs`, `scripts/run-with-process-env.cjs` | Guarded launchers for local files and host-provided environments. |
| `prisma/scripts/` | Existing seed, audit, verify, repair, migration-history, and admin command-line tasks. |
| `prisma/seeds/` and `prisma/seed.ts` | Existing seed client and platform/catalog/reference seed functions and orchestration. |
| `prisma/provisioning/provisioning.runner.ts` and `prisma/provisioning/tasks/` | Existing platform catalog provisioning sequence. |
| `prisma/company-bootstrap/` | Existing company-default inspection/repair registry, separate from platform catalog provisioning. |
| `src/modules/**/seed/` | Feature-owned defaults used by current company bootstrap and maintenance. |

The two provisioning mechanisms serve different purposes; this work does not
replace them with a new framework or duplicate them. Future organization under
`scripts/core`, `scripts/books`, `scripts/payroll`, `scripts/crm`,
`scripts/shared`, and the corresponding seed/provisioning folders should happen
only after each current command is assigned an owner and its guard, import,
transaction, and retry behavior is mapped. Move existing files incrementally;
do not maintain parallel copies.

## 12. Validation results

| Check | Result |
|---|---|
| `corepack pnpm install --frozen-lockfile --prod=false` | Passed with pnpm 10.33.4; the pnpm lockfile was current. The existing root `postinstall` generated Prisma Client 6.19.3. |
| `corepack pnpm run build` | Passed for the legacy Nest application. |
| `corepack pnpm run typecheck` | Passed for the legacy TypeScript project. |
| `corepack pnpm test` | Passed: 199 suites, 935 tests. |
| `corepack pnpm run lint:check` | Passed. |
| `corepack pnpm run db:validate:local` | Passed; the current `prisma/schema.prisma` is valid. This command did not migrate or modify data. |
| `node --test scripts/env/package-scripts.test.cjs` | Passed: 10 checks covering existing guarded command behavior and pnpm script equivalents. |
| One bootstrap / one package / ports | Verified from the source and repository file list: only `src/main.ts` and `src/app.module.ts` remain as the Nest bootstrap, `package.json` is the only project manifest outside `node_modules`, and only `PORT` configures the HTTP listener. |
| `git diff --check` | Passed after the architecture cleanup. |
| HTTP listener smoke check | Not run for the final single-app state. Loopback binding was denied by the sandbox during an earlier Phase 1.1 per-app check; that test became obsolete when the scaffolds were removed. The existing route was not changed. |

The pnpm import reported an existing peer mismatch: `@swc/cli@0.8.1` expects
`chokidar@^5.0.0`, while the lock resolves `chokidar@4.0.3`. The frozen install,
build, tests, and lint passed without forcing or upgrading dependencies. pnpm
also reported deprecated transitive packages from the existing dependency
tree.

## 13. Remaining migration work

- Map each current `src/modules` feature to Core or Books before creating new
  composition modules.
- Resolve the explicitly undecided shared concerns identified in the Phase 0
  assessment, including reference data, tax catalog ownership, table
  preferences, audit records, AI assistant, OCR infrastructure, and employee
  party links.
- Plan how to extract `CoreModule` and `BooksModule` while preserving routes,
  DI provider scope, auth context, and transactions. Payroll and CRM require
  their own business requirements before adding modules.
- Design the four Prisma schemas, generated-client outputs, and histories;
  inventory cross-domain relations, scalar IDs, nested writes, and existing
  transaction boundaries first.
- Plan data copy, identifier preservation, migration baselines, validation,
  cutover, and rollback before connecting the application to additional
  databases.
- Keep production deployment on the current single PM2 process and IIS route
  until a reviewed deployment change is approved.

No migrations, seeders, provisioning commands, or database reset commands were
run.

## 14. Recommended next phase

First produce a source-backed Core/Books module ownership map and extraction
sequence from the current `src/app.module.ts` graph. Then introduce the Core and
Books Nest feature-module composition in small slices without moving persistence
or changing routes. Keep the current single Prisma client until that modular
boundary is stable. Plan database separation as a later, explicitly approved
phase with a reviewed data and rollback procedure.
