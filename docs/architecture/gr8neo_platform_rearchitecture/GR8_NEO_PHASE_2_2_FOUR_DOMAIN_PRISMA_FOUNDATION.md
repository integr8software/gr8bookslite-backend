# GR8 NEO Phase 2.2 — Four-Domain Prisma Foundation

## 1. Executive summary

Prepared four independent Prisma schema/configuration foundations alongside the active legacy schema. All use the existing Prisma 6.19.3 dependencies, one root package manifest and lockfile, and a single future `POSTGRES_URL` server configuration. No database was created or contacted.

| Schema | Models | Enums | Future database | Client output |
|---|---:|---:|---|---|
| Active legacy | 136 | 101 | Existing `DATABASE_URL` / `DIRECT_URL` target | Existing `@prisma/client` |
| Core | 37 | 27 | `gr8neo_core` | `generated/prisma/core` |
| Books | 99 | 74 | `gr8neo_books` | `generated/prisma/books` |
| Payroll | 0 | 0 | `gr8neo_payroll` | `generated/prisma/payroll` |
| CRM | 0 | 0 | `gr8neo_crm` | `generated/prisma/crm` |

The approved AuditLog decision supersedes Phase 2.1's recommendation to split audit persistence: `AuditLog` is Core-owned in this foundation. The four reference/address models also belong in Core. Books keeps all original scalar identifiers and local relations; only its 136 Core relation fields are omitted from the independent schema. Core omits the corresponding 136 inverse Books relation fields. The active schema sources retain every original relation.

No new client is registered with NestJS or used by a business service. `PrismaService`, onboarding, billing, Books provisioning, API controllers, and deployment remain on the legacy client. Moving their persistence and transaction boundaries remains future work.

Baseline: branch `gr8neoplatform-refactor`, HEAD `dcd2709a8b876aebf2ea808786ff30c307178c7a`. Existing Phase 2.0 schema/config/helper changes and Phase 2.0/2.1 reports were already uncommitted at the start and were preserved.

## 2. Files created and modified

### Created source/configuration/test files

```text
prisma/domain-prisma.config.ts
prisma/core/schema.prisma
prisma/core/prisma.config.ts
prisma/core/models/auth.prisma
prisma/core/models/billing.prisma
prisma/core/models/company.prisma
prisma/core/models/platform.prisma
prisma/core/models/reference.prisma
prisma/core/models/workspace.prisma
prisma/core/migrations/.gitkeep
prisma/core/seeds/README.md
prisma/books/schema.prisma
prisma/books/prisma.config.ts
prisma/books/models/accounting.prisma
prisma/books/models/inventory.prisma
prisma/books/models/maintenance.prisma
prisma/books/models/purchasing.prisma
prisma/books/models/sales.prisma
prisma/books/migrations/.gitkeep
prisma/books/seeds/README.md
prisma/payroll/schema.prisma
prisma/payroll/prisma.config.ts
prisma/payroll/migrations/.gitkeep
prisma/payroll/seeds/README.md
prisma/crm/schema.prisma
prisma/crm/prisma.config.ts
prisma/crm/migrations/.gitkeep
prisma/crm/seeds/README.md
scripts/shared/legacy-prisma-schema.cjs
scripts/shared/format-legacy-prisma.cjs
scripts/shared/run-domain-prisma.ts
scripts/shared/prisma-foundation.test.cjs
src/prisma/postgres-url.ts
src/prisma/postgres-url.spec.ts
src/prisma/domain-prisma-command.spec.ts
docs/architecture/GR8_NEO_PHASE_2_2_FOUR_DOMAIN_PRISMA_FOUNDATION.md
```

Modified:

| File | Change |
|---|---|
| `prisma.config.ts` | Isolates active legacy schema discovery; retains the original migration path, seed command, and datasource URL behavior. |
| `scripts/generate-prisma-if-needed.cjs` | Freshness checks inspect only the active root schema and `prisma/models/`; independent schemas no longer trigger legacy regeneration. |
| `scripts/shared/env/database-guard.cjs` | Adds explicit domain target checking while reusing existing host, operation, environment, and confirmation policies; legacy guard behavior is unchanged. |
| `package.json` | Adds four domains' validate/generate/future migration aliases and foundation tests. Retains every existing command name. Only the existing `db:format` implementation changes to preserve source formatting through the isolated legacy projection. |
| `.env.example` | Documents one placeholder `POSTGRES_URL`; retains legacy variables. Actual `.env` and credentials were not modified. |
| `.gitignore` | Allows future domain migration SQL to be tracked; generated clients and the legacy projection are already ignored. |

Generated, ignored artifacts: `generated/prisma/{core,books,payroll,crm}/` and `.temp/prisma-legacy/`. The existing legacy generated client was refreshed under its original pnpm installation path. No dependencies or lockfile changes were made.

## 3. Four-domain folder structure

```text
prisma/
  schema.prisma                 # unchanged active source
  models/{core,books}/           # unchanged active source
  migrations/                   # all 168 legacy migration directories
  domain-prisma.config.ts        # shared domain config factory
  core/
    schema.prisma
    prisma.config.ts
    models/
    migrations/                 # .gitkeep only, no migration SQL
    seeds/                      # existing seed code retained; README added
  books/
    schema.prisma
    prisma.config.ts
    models/
    migrations/                 # .gitkeep only, no migration SQL
    seeds/                      # existing seed code retained; README added
  payroll/
    schema.prisma
    prisma.config.ts
    migrations/
    seeds/README.md
  crm/
    schema.prisma
    prisma.config.ts
    migrations/
    seeds/README.md
```

Existing feature-level seeds and the Phase 1.6 Books company-provisioning service are not duplicated or retargeted. The current platform runner and company-bootstrap registry still use the shared legacy client/transaction. No independent seed command is enabled.

## 4. Core model ownership

| File below `prisma/core/models/` | Models | Enums | Responsibility |
|---|---:|---:|---|
| `auth.prisma` | 4 | 4 | Identity/authentication |
| `billing.prisma` | 13 | 13 | SaaS billing, subscriptions, onboarding |
| `company.prisma` | 2 | 3 | Company and company-unit identity |
| `platform.prisma` | 6 | 2 | Product/module/permission catalogs and platform version |
| `reference.prisma` | 4 | 0 | Region, Province, CityMunicipality, Barangay |
| `workspace.prisma` | 8 | 5 | Memberships, roles, preferences, AuditLog |
| **Total** | **37** | **27** | |

The independent Core declarations retain all non-Books fields, Core-local relations, original model/table/column mappings, native types, defaults, indexes, unique constraints, and enum tokens/mappings. All 136 inverse fields whose types are Books models are removed only in these new copies. `AuditLog.companyId` and `actorUserId` remain Core-local relations. No domain-specific AuditLog model is added.

## 5. Books model ownership

| File below `prisma/books/models/` | Models | Enums |
|---|---:|---:|
| `accounting.prisma` | 34 | 11 |
| `inventory.prisma` | 9 | 1 |
| `maintenance.prisma` | 29 | 44 |
| `purchasing.prisma` | 10 | 10 |
| `sales.prisma` | 17 | 8 |
| **Total** | **99** | **74** |

The new Books schema excludes 136 Core relation fields: 75 target `Company`, 54 `CompanyUnit`, 4 `User`, and 3 `Module`. Every FK scalar remains, including `companyId`, `branchUnitId`/`unitId`, `userId`, and `moduleId`, with the same type, nullability, column mapping, index, and unique constraint. Books-local relation fields and referential actions are retained. There are no duplicate Core models in Books.

The parity tests compare each new declaration byte-for-byte with its active source after removing only relation field lines whose type belongs to the other domain. All 136 models and 101 enums are accounted for exactly once across the two new schemas. Enums are copied unchanged, including database enum mappings such as `AdvancesToSuppliers` → `AdvanceToSupplierStatus`.

Logical identity checks, tenant authorization across clients, replacement of Core relation includes, Core module lookup, and Books-to-Core audit writes remain future service changes. Removing relations in an unused foundation does not implement those behaviors.

## 6. Payroll and CRM foundations

Each has a PostgreSQL datasource, explicit generated-client output, its own config/migration directory, and seed ownership README. There are no business models or enums, and no fake tables.

Prisma 6.19.3 validates and generates both model-free clients successfully. They expose a Prisma client class but have no business model delegates. They are not instantiated or registered in NestJS. Future product features can add models to their own schema without modifying Books.

## 7. Database URL resolver

`src/prisma/postgres-url.ts` provides:

- `resolveDomainDatabaseUrl(baseUrl, domain)` — derives a database URL using the standard `URL` parser.
- `domainPrismaClientOptions(domain, environment)` — supplies explicit datasource options for future generated-client initialization, without connecting or mutating the environment.
- `isPrismaDomain` and the fixed domain/database-name mapping.

Input is one `POSTGRES_URL` with server, optional port/credentials, and optional query parameters. It must omit a database path (a trailing `/` is accepted). The resolver selects exactly `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, or `gr8neo_crm`.

Credentials, encoded special characters, IPv6, protocol (`postgres:` or `postgresql:`), port, repeated query parameters, SSL settings, and other PostgreSQL/Prisma connection parameters are preserved. Reserved password characters such as `@`, `/`, `#`, `%`, and `?` should be percent-encoded in a URL. Invalid percent escapes, malformed URLs, unsupported domains/protocols, fragments, and database paths are rejected with errors that omit the input value. Query keys capable of replacing host, database, port, or credentials are rejected rather than allowing the requested domain to be bypassed.

Domain CLI/config code loads only the root `.env`, relative to the repository rather than the caller's directory. Injected process variables take precedence. Only `POSTGRES_URL` is required as user server configuration. Prisma's env-based schema parser receives a domain-specific **internally derived** variable (`PRISMA_CORE_DATABASE_URL`, etc.) in the CLI process; users do not supply these or any per-domain direct URL. Distinct internal names prevent one generated client's default datasource from accidentally consuming another domain's derived URL. Future runtime clients should use explicit `domainPrismaClientOptions()`.

The existing app continues using `DATABASE_URL` and `DIRECT_URL`. One server base URL also means one host/user/SSL mode for domain commands; separate pooler/direct hosts are not selectable through this configuration. Use a migration-capable server endpoint when domain migrations are later enabled.

## 8. Prisma Client configuration

All four generators retain `provider = "prisma-client-js"` and use unique outputs `../../generated/prisma/<domain>` relative to their schema files. The root `.gitignore` already excludes `/generated/prisma`. Defaults generate the native engine on the platform running the command, as with the existing client.

Each `prisma/<domain>/prisma.config.ts` uses the factory in `prisma/domain-prisma.config.ts`. Its schema is the domain directory, its migration path is that directory's `migrations/`, and URL/direct URL are both derived from the one base URL. No independent seed command is configured until the existing seed functions are adapted to the appropriate client.

Runtime import smoke checks loaded all four generated modules and verified every Core/Books model and enum export. No `$connect`, query, or client registration was performed. Generated runtime artifact packaging, Windows deployment generation, and future Core/Books Nest providers remain deferred; the current deployment does not use these new clients.

## 9. Prisma CLI commands

Run from the backend root after configuring root `.env` with `APP_ENV=local` and `POSTGRES_URL`:

| Domain | Validate | Generate |
|---|---|---|
| Core | `corepack pnpm run db:validate:core` | `corepack pnpm run db:generate:core` |
| Books | `corepack pnpm run db:validate:books` | `corepack pnpm run db:generate:books` |
| Payroll | `corepack pnpm run db:validate:payroll` | `corepack pnpm run db:generate:payroll` |
| CRM | `corepack pnpm run db:validate:crm` | `corepack pnpm run db:generate:crm` |

`scripts/shared/run-domain-prisma.ts` accepts only an explicit domain and an allowlisted action. It invokes the local Prisma CLI through `process.execPath`, with an absolute `--config` path and repository working directory. No shell command interpolation is used.

Prepared migration aliases (not executed): `db:migrate:<domain>:local` and `db:migrate:<domain>:deploy`. They refuse to invoke Prisma until a domain migration SQL/baseline exists. Migration planning is tested without spawning a child process. Production additionally requires `CONFIRM_PRODUCTION_MIGRATION=true`.

The domain guard reuses existing `APP_ENV`, host allowlists, operation restrictions, and confirmations. Local/shared rules substitute only the selected fixed domain database name; the legacy guard still accepts only its original names. Staging/production still require `DATABASE_GUARD_HOSTS` and `DATABASE_GUARD_NAME` to allow the target explicitly. No global host/database restrictions were widened.

All original package command names remain. The only changed existing alias is `db:format`, now using `scripts/shared/format-legacy-prisma.cjs`; it still runs the original guarded local Prisma formatting command and copies successful formatting back to the original schema source files. Use this alias for persistent legacy formatting; direct `prisma format` formats only the generated projection.

## 10. Migration history preservation

All 168 legacy migration directories remain in `prisma/migrations/`. File hashes were captured before Phase 2.2 and compared afterward, including the migration lock file; none changed. Root Prisma config still explicitly selects `prisma/migrations` and `ts-node prisma/seed.ts`.

Domain migration directories contain only `.gitkeep`, not baselines or copied history. `.gitignore` now permits their future `migration.sql` files. No migration creation, migration deployment/status, database push, seeding, provisioning, repair, or reset command was run.

## 11. Legacy application compatibility

Prisma 6.19.3 recursively loads all `.prisma` files under a schema directory. Keeping `schema: 'prisma'` after adding the four siblings would combine their datasources/declarations and break legacy commands. A temporary fixture reproduced that duplicate-datasource validation failure before implementation.

The root config now calls `prepareLegacySchema()` in `scripts/shared/legacy-prisma-schema.cjs`. It projects only `prisma/schema.prisma` and `prisma/models/**/*.prisma` into ignored `.temp/prisma-legacy`, preserving bytes and relative file grouping. It removes stale generated schema files. The CLI uses that isolated folder while migration and seed paths still point to the original locations. The original schema sources are unchanged. The source remains authoritative; do not edit the projection.

Legacy validation and client generation succeed through existing aliases. `@prisma/client` still exports all 136 models and 101 enums. A schema-to-schema `prisma migrate diff` between Git HEAD's pre-Phase-2.0 schema and the generated legacy projection reported `-- This is an empty migration.` That command used only schema sources and disposable URL placeholders; it did not access a database.

The existing `PrismaService`, `BooksCompanyProvisioningService`, Core onboarding/workspace services, transaction handling, AuditLog callers, controller routes, AppModule, bootstrap, PM2/IIS, and GitHub workflows were not changed. API compatibility is supported by the unchanged business/controller sources and passing unit suite; no runtime endpoint or live-database behavior is claimed.

## 12. Validation results

| Check | Final result |
|---|---|
| Existing Prisma schema validation | Passed through `db:validate:local`; isolated legacy schema valid. |
| Core, Books, Payroll, CRM validation | All passed through the four new aliases. |
| Existing client generation | Passed; Prisma 6.19.3 regenerated the original pnpm `@prisma/client`. |
| Four domain client generations | All passed, including zero-model Payroll/CRM schemas. |
| Generated exports | Core 37 models/27 enums; Books 99/74; Payroll 0/0; CRM 0/0; legacy 136/101. No missing model or enum exports. |
| Source-schema parity and legacy history | Active schema/model/migration hashes unchanged; 136 original models and 101 enums accounted for; only 136 cross-domain relation lines per side omitted in the new copies. |
| Legacy schema-to-schema diff | Empty migration. No database source or shadow database used. |
| Build | Passed. |
| TypeScript typecheck | Passed after correcting the new command planner's environment return type. |
| Full Jest suite | 202 suites / 981 tests passed. |
| Foundation and existing database-guard tests | 33 Node tests passed. |
| ESLint | Passed after replacing an unsafe `hasOwnProperty.call` return with `Object.hasOwn`. |
| CLI working-directory check | Core validation passed when invoking the runner from `/tmp`. |
| Package aliases | No original alias removed; only `db:format` retargeted to preserve source-format behavior. |
| `git diff --check` | Passed; new-file whitespace checked separately. |

Domain validation/generation used disposable localhost URL placeholders supplied to the child environment rather than adding credentials to `.env`. The first test-runner attempt used a directory argument unsupported by this Node version; the alias now lists test files explicitly and all tests pass. Windows runtime execution was not available; the commands use Node paths, `path` APIs, and shell-free child invocation for platform compatibility.

## 13. Known limitations

- These are unused foundations. No domain database exists from this work, and no application service has switched clients.
- Core-owned shared AuditLog is the approved current decision. Books transactional audit writes cannot remain atomic with Core audit writes once databases separate; that consistency policy must be designed before service cutover.
- Core/Books provisioning and workspace-user/party synchronization still share legacy transactions, as implemented in Phase 1.6. Cross-database commit/recovery, tenant lookup and query rewriting remain unresolved implementation work.
- Existing Core/Books seed implementations still import/use the legacy client. Their placement expresses ownership, not readiness to execute on independent databases.
- Empty migration histories do not include custom SQL, views, timestamp triggers, or data migration. Independent baselines require separate review.
- Root schema source and independent copies coexist temporarily. Parity tests enforce intentional differences now; future feature/schema divergence needs an approved test and ownership update.
- The generated legacy projection needs a writable ignored `.temp` directory. Persistent schema formatting goes through `db:format`, which reflects successful formatting back to original source files.
- A shared server URL uses one configured credential set across the four future databases. Database grants and production secret policy must be decided before connection/cutover.

## 14. Next implementation phase

Review this foundation and approve the next scoped service-boundary phase: domain-owned Nest Prisma providers, Core-verified Books context, removal of cross-client relation joins, Core-owned audit write consistency, and independent provisioning/user-party transactions with explicit failure recovery. Adapt domain seed entry points only when their client ownership is correct. Baselines, database creation, restore-tested migration/reconciliation tooling, generated runtime packaging, and staging cutover each require later approval. No database cutover is authorized by this implementation.
