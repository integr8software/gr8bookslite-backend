# Gr8 Neo Platform — Staging Prisma Deployment Workflow Audit

**Document Status:** Complete Audit / Proposed Plan (Read-Only)  
**Date:** October 26, 2026  
**Target Environment:** Windows VPS Staging (`APP_ENV=staging`, Host: `server1.integr8.com.ph`)  
**Architecture:** Single PostgreSQL 18 Server (`POSTGRES_URL`), 4 Isolated Databases (`gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`), NestJS Backend (`PORT=3002`).

---

## Executive Summary

During staging deployment on the Windows VPS, executing the generic Prisma command:
```bash
node scripts/shared/run-with-env.cjs .env prisma generate
```
or executing the staging package scripts:
```bash
pnpm run db:status:staging
pnpm run db:migrate:staging
```
failed with:
```
Database guard approved prisma:generate for APP_ENV=staging.
Error: Could not find Prisma Schema that is required for this command.
```

This audit confirms that:
1. **The failure is expected under the new 4-database architecture:** The project intentionally eliminated the monolithic root `prisma/schema.prisma` in favor of modular domain schemas (`prisma/core/`, `prisma/books/`, `prisma/payroll/`, `prisma/crm/`). Generic Prisma CLI commands (`prisma generate`, `prisma migrate status`, `prisma migrate deploy`) without domain configuration `--config prisma/<domain>/prisma.config.ts` cannot locate a root schema.
2. **Local scripts were updated, but hosted scripts (`staging` / `production`) were left pointing to legacy single-database Prisma CLI invocations.**
3. **The domain Prisma runner (`scripts/shared/run-domain-prisma.ts`) and client generator (`scripts/generate-prisma-client.cjs`) are already fully implemented, tested, and staging-guard compliant.**
4. No structural redesign is needed. Updating the staging package scripts in `package.json` and their corresponding test assertions in `scripts/shared/env/package-scripts.test.cjs` will establish an automated, fully guarded staging deployment workflow.

---

## 1. Current Workflow

### 1.1 Existing Staging Package Scripts in `package.json`
```json
{
  "db:generate:local": "node scripts/generate-prisma-client.cjs",
  "db:status:staging": "node scripts/shared/run-with-process-env.cjs staging prisma migrate status",
  "db:migrate:staging": "pnpm run db:verify-migrations:staging && node scripts/shared/run-with-process-env.cjs staging prisma migrate deploy",
  "db:verify-migrations:staging": "node scripts/shared/run-with-process-env.cjs staging ts-node prisma/scripts/verifyMigrationHistory.ts",
  "db:verify:staging": "pnpm run db:status:staging && pnpm run db:verify-migrations:staging && node scripts/shared/run-with-process-env.cjs staging ts-node prisma/scripts/verifyPermissionArchitecture.ts",
  "db:migrate:core:deploy": "ts-node scripts/shared/run-domain-prisma.ts core migrate-deploy",
  "db:migrate:books:deploy": "ts-node scripts/shared/run-domain-prisma.ts books migrate-deploy",
  "db:migrate:payroll:deploy": "ts-node scripts/shared/run-domain-prisma.ts payroll migrate-deploy",
  "db:migrate:crm:deploy": "ts-node scripts/shared/run-domain-prisma.ts crm migrate-deploy"
}
```

### 1.2 Observed Behavior on Windows VPS Staging
1. **Prisma Client Generation:**
   - Command: `node scripts/generate-prisma-client.cjs`
   - Result: **SUCCESS**. All four clients (`generated/prisma/{core,books,payroll,crm}`) generate without requiring database network access using internal generation-only URLs.
   - Command: `node scripts/shared/run-with-env.cjs .env prisma generate`
   - Result: **FAILS** with `Error: Could not find Prisma Schema that is required for this command.`
2. **Prisma Migration Status Check:**
   - Command: `pnpm run db:status:staging`
   - Result: **FAILS**. `run-with-process-env.cjs` approves `prisma:migrate:status`, then executes `prisma migrate status` at project root with no schema or config argument.
3. **Prisma Migration Deployment:**
   - Command: `pnpm run db:migrate:staging`
   - Result: Verification step (`verifyMigrationHistory.ts`) succeeds (it targets `corePrisma` and `booksPrisma` directly), but deployment fails immediately at `prisma migrate deploy` with schema not found.

---

## 2. Root Causes

### 2.1 Missing Root Schema by Design
The monolithic Gr8Books Neo architecture utilized a single `prisma/schema.prisma` targeting `gr8booksneo_dev` or `gr8booksneo_shared_dev`. In the Gr8 Neo Platform architecture, database concerns are strictly partitioned:
- `prisma/core/schema.prisma` $\rightarrow$ `gr8neo_core`
- `prisma/books/schema.prisma` $\rightarrow$ `gr8neo_books`
- `prisma/payroll/schema.prisma` $\rightarrow$ `gr8neo_payroll`
- `prisma/crm/schema.prisma` $\rightarrow$ `gr8neo_crm`

Each domain possesses its own `prisma/<domain>/prisma.config.ts`, specifying:
```ts
export default createDomainPrismaConfig('<domain>');
```
When generic Prisma commands (`prisma generate`, `prisma migrate status`, `prisma migrate deploy`) are executed without `--config prisma/<domain>/prisma.config.ts`, the Prisma CLI defaults to looking for `./prisma/schema.prisma` or `./schema.prisma`, which do not exist.

### 2.2 Disconnect Between Local and Hosted Scripts
When domain partitioning was implemented:
- Local migration commands were rewritten to domain-specific runners:
  ```json
  "db:migrate:local": "pnpm run db:migrate:core:local && pnpm run db:migrate:books:local",
  "db:status:local": "pnpm run db:status:core:local && pnpm run db:status:books:local"
  ```
- Hosted scripts (`db:status:staging`, `db:migrate:staging`, `db:status:production`, `db:migrate:production`) were not updated to call domain runners; they were left invoking the legacy generic single-database Prisma CLI through `run-with-process-env.cjs`.

### 2.3 `run-with-process-env.cjs` Argument Structure
`run-with-process-env.cjs` parses command parts and validates the operation against `database-guard.cjs`. If passed `ts-node scripts/shared/run-domain-prisma.ts ...`, `classifyOperation()` categorizes it as `'maintenance'`. Because `'maintenance'` is not in `ENVIRONMENT_RULES['staging'].allowedOperations`, wrapping `ts-node scripts/shared/run-domain-prisma.ts` inside `run-with-process-env.cjs` is blocked.
However, `run-domain-prisma.ts` **internally invokes `assertDomainDatabaseEnvironment()`**, which validates `APP_ENV`, host, database name, and operation (`prisma:migrate:status` or `prisma:migrate:deploy`), providing guard enforcement without external wrapping.

---

## 3. Audit of Platform Readiness & Answers to Core Questions

| Question | Assessment | Details |
| :--- | :---: | :--- |
| **Does `db:status:staging` work?** | **NO** | Invokes generic `prisma migrate status` with no schema/config target. |
| **Does `db:migrate:staging` deploy to all required databases?** | **NO** | Invokes generic `prisma migrate deploy` with no schema/config target. |
| **Does `verifyMigrationHistory.ts` inspect all four databases?** | **Core & Books only** | Specifically targets `core` and `books` because `payroll` and `crm` do not yet have migration baselines. Derives URLs from `POSTGRES_URL` correctly. |
| **Can domain runner safely operate with `APP_ENV=staging`?** | **YES** | `run-domain-prisma.ts` enforces staging guard rules. Deploy and status are approved; destructive actions (`reset`, `migrate-dev`) are rejected. |
| **Do domain scripts inherit environment variables?** | **YES** | Loads `.env` (without override) if not already exported; derives domain URLs from `POSTGRES_URL`. |
| **Are Core and Books baselines ready?** | **YES** | `core`: 1 baseline migration (`init_core`). `books`: 6 migrations (`init_books` + 5). Lockfiles present. |
| **Are Payroll and CRM migrations available?** | **NO (By Design)** | Schemas are minimal placeholders; migrations folders contain only `.gitkeep`. Baseline guard prevents execution. |
| **Are any scripts targeting legacy `gr8booksneo_shared_dev`?** | **No runtime scripts** | Legacy scripts (`dev:shared`, `db:*:shared`) still exist in `package.json`, and `.env.shared-dev` targets it, but no active platform runtime scripts depend on it. |

---

## 4. Recommended Commands for Staging

### 4.1 Generating Prisma Clients
To generate all 4 domain Prisma clients on the VPS:
```bash
# Recommended command (generates all 4 clients: core, books, payroll, crm)
node scripts/generate-prisma-client.cjs
```
*Note:* This script requires no active database connection. It sets isolated generation URLs (`postgresql://prisma:generate@127.0.0.1:5432`) and generates TypeScript clients into `generated/prisma/<domain>`.

### 4.2 Checking Migration Status
To check migration status across active platform databases on staging:
```bash
# Check Core database migration status
ts-node scripts/shared/run-domain-prisma.ts core status

# Check Books database migration status
ts-node scripts/shared/run-domain-prisma.ts books status
```
Or via the recommended unified script:
```bash
pnpm run db:status:staging
```
*(When updated to: `pnpm run db:status:core && pnpm run db:status:books`)*

### 4.3 Deploying Migrations
To deploy pending migrations on staging:
```bash
# Verify migration integrity first (validates checksums against database)
pnpm run db:verify-migrations:staging

# Deploy Core migrations to gr8neo_core
pnpm run db:migrate:core:deploy

# Deploy Books migrations to gr8neo_books
pnpm run db:migrate:books:deploy
```
Or via the recommended unified staging command:
```bash
pnpm run db:migrate:staging
```
*(When updated to: `pnpm run db:verify-migrations:staging && pnpm run db:migrate:core:deploy && pnpm run db:migrate:books:deploy`)*

---

## 5. Staging Safety Verification

`scripts/shared/run-domain-prisma.ts` incorporates multi-layered safety mechanisms when running in staging:

### 5.1 Environment Guard Enforcement (`database-guard.cjs`)
When `buildDomainPrismaCommand()` executes:
1. `APP_ENV` is validated against `ENVIRONMENT_RULES['staging']`.
2. Allowed operations:
   - `migrate-deploy` $\rightarrow$ classified as `prisma:migrate:deploy` (**ALLOWED**).
   - `status` $\rightarrow$ classified as `prisma:migrate:status` (**ALLOWED**).
   - `reset` $\rightarrow$ classified as `prisma:migrate:reset` (**REFUSED / BLOCKED**).
   - `migrate-dev` $\rightarrow$ classified as `prisma:migrate:dev` (**REFUSED / BLOCKED**).
3. Host and database verification:
   - `DATABASE_GUARD_HOSTS` must include `localhost`.
   - `DATABASE_GUARD_NAME` must include `gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm`.
   - The derived URL must match `gr8neo_${domain}`.

### 5.2 Baseline Migration Requirement Guard
Lines 30–35 of `run-domain-prisma.ts`:
```ts
if (action === 'reset' || action.startsWith('migrate-')) {
  const migrations = path.join(root, 'prisma', domain, 'migrations');
  const hasBaseline = fs
    .readdirSync(migrations, { withFileTypes: true })
    .some((entry) => entry.isDirectory() && fs.existsSync(path.join(migrations, entry.name, 'migration.sql')));
  if (!hasBaseline) throw new Error('Domain migrations are blocked until an approved baseline exists.');
}
```
If an operator accidentally runs `db:migrate:payroll:deploy` or `db:migrate:crm:deploy`, the runner aborts before calling Prisma, protecting non-baselined domains.

---

## 6. Files Requiring Changes (Proposed)

No application runtime code or database schemas require alteration. Only script definitions and associated unit tests need updating:

| File | Nature of Change |
| :--- | :--- |
| `package.json` | 1. Add domain status scripts (`db:status:core`, `db:status:books`).<br>2. Update `db:status:staging` and `db:status:production` to run domain status commands.<br>3. Update `db:migrate:staging` and `db:migrate:production` to deploy migrations to active domain databases (`core` and `books`).<br>4. Update `db:generate:staging` to run `node scripts/generate-prisma-client.cjs`. |
| `scripts/shared/env/package-scripts.test.cjs` | Update package script assertions for `db:migrate:staging`, `db:status:staging`, and verification workflows to match the domain-based commands. |
| Staging VPS `.env` | Ensure `DATABASE_GUARD_HOSTS=localhost` and `DATABASE_GUARD_NAME=gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm` (per previous investigation). |

---

## 7. Minimal Implementation Plan

### Step 1: Update `package.json` Scripts
```json
// Domain status aliases (environment-agnostic, guarded by runner)
"db:status:core": "ts-node scripts/shared/run-domain-prisma.ts core status",
"db:status:books": "ts-node scripts/shared/run-domain-prisma.ts books status",

// Staging status: checks both active platform domains
"db:status:staging": "pnpm run db:status:core && pnpm run db:status:books",

// Staging deployment: verifies checksums, then deploys core and books sequentially
"db:migrate:staging": "pnpm run db:verify-migrations:staging && pnpm run db:migrate:core:deploy && pnpm run db:migrate:books:deploy",

// Production scripts (matching pattern, guarded with CONFIRM_PRODUCTION_MIGRATION)
"db:status:production": "pnpm run db:status:core && pnpm run db:status:books",
"db:migrate:production": "pnpm run db:verify-migrations:production && pnpm run db:migrate:core:deploy && pnpm run db:migrate:books:deploy"
```

### Step 2: Update Package Script Unit Tests
Update `scripts/shared/env/package-scripts.test.cjs` lines 17–23 and 34–51 to validate the new domain migration commands:
```js
assert.match(scripts['db:migrate:staging'], /db:migrate:core:deploy && (?:corepack )?pnpm run db:migrate:books:deploy/);
```

### Step 3: Verify Test Suite
Run the test suite to ensure 100% compliance:
```bash
pnpm run test:prisma-foundation
```

### Step 4: Staging VPS Deployment Execution
On Windows VPS `server1.integr8.com.ph`:
```bash
# 1. Generate Prisma clients
node scripts/generate-prisma-client.cjs

# 2. Check current migration status
pnpm run db:status:staging

# 3. Deploy pending migrations
pnpm run db:migrate:staging

# 4. Verify migration history and permissions
pnpm run db:verify:staging
```

---

## 8. Summary Conclusion

The error `Could not find Prisma Schema that is required for this command` occurred because generic Prisma commands do not understand multi-schema architectures. 

The domain-specific architecture is robust, sound, and fully guarded. By aligning the hosted `package.json` scripts with the existing `run-domain-prisma.ts` runner, staging deployments will run smoothly, sequentially migrating each platform database while preserving all database protection guards.
