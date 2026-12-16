# Gr8 Neo Platform — Staging Prisma Migration Workflow

**Document Version:** 1.0.0  
**Date:** October 26, 2026  
**Status:** Implemented & Verified  
**Target Environments:** Windows VPS Staging (`APP_ENV=staging`, Host: `server1.integr8.com.ph`), Local Development, Production  
**Architecture:** Single PostgreSQL 18 Server (`POSTGRES_URL`), 4 Isolated Domain Databases (`gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`), NestJS Backend (`PORT=3002`).

---

## 1. Overview & Objective

The Gr8 Neo Platform backend operates on four isolated databases partitioned by domain:
- **Core Domain:** `gr8neo_core`
- **Books Domain:** `gr8neo_books`
- **Payroll Domain:** `gr8neo_payroll`
- **CRM Domain:** `gr8neo_crm`

Each domain features its own Prisma schema (`prisma/<domain>/schema.prisma`) and configuration (`prisma/<domain>/prisma.config.ts`).

The objective of this implementation is to provide a single, fully automated, permanent command:
```bash
pnpm run db:migrate:staging
```
that automatically loads `.env`, enforces database guards, verifies migration history, deploys pending migrations sequentially to active platform databases, and verifies the final status on Windows VPS without requiring manual environment variable exports (`$env:APP_ENV`) or custom command-line flags.

---

## 2. Root Cause Analysis

### Problem 1: Missing Environment Variable Loading in `run-with-process-env.cjs`
When running `pnpm run db:migrate:staging` on the Windows VPS, the runner threw:
```
> pnpm run db:verify-migrations:staging
> node scripts/shared/run-with-process-env.cjs staging ts-node prisma/scripts/verifyMigrationHistory.ts
Refusing command: expected APP_ENV=staging, received APP_ENV=(missing).
```
**Cause:** Unlike `run-with-env.cjs`, `run-with-process-env.cjs` inspected `process.env.APP_ENV` directly without loading the root `.env` file. On Windows VPS PowerShell sessions where `$env:APP_ENV` is not manually exported in the shell, `process.env.APP_ENV` was undefined, leading to execution refusal.

### Problem 2: Missing Root Schema in Multi-Database Architecture
When running generic Prisma CLI commands (e.g. `node scripts/shared/run-with-env.cjs .env prisma generate` or `run-with-process-env.cjs staging prisma migrate deploy`):
```
Database guard approved prisma:generate for APP_ENV=staging.
Error: Could not find Prisma Schema that is required for this command.
```
**Cause:** In the Gr8 Neo Platform architecture, the legacy monolithic root `prisma/schema.prisma` was replaced with domain-specific schemas (`prisma/core/`, `prisma/books/`, etc.). Generic Prisma CLI commands executed without `--config prisma/<domain>/prisma.config.ts` fail schema discovery because no schema exists at the root.

### Problem 3: Disconnect in Hosted Package Scripts
While local development scripts had been updated to domain-specific runners (`db:migrate:local` $\rightarrow$ `db:migrate:core:local && db:migrate:books:local`), hosted scripts (`db:migrate:staging`, `db:status:staging`, `db:migrate:production`, `db:status:production`) were left calling the legacy generic single-database `prisma migrate deploy` and `prisma migrate status`.

---

## 3. Files Modified

| File | Changes Made |
| :--- | :--- |
| [`scripts/shared/run-with-process-env.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/run-with-process-env.cjs) | 1. Added automatic safe `.env` loading using `parseEnvFile`.<br>2. Preserves explicit process environment variables without overriding.<br>3. Detects and rejects explicit conflicts between process environment and `.env`.<br>4. Re-validates `APP_ENV` against `expectedEnvironment`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 1. Updated `detectCommandDomain()` to detect `run-domain-prisma.ts <domain>`.<br>2. Updated `classifyOperation()` to map `run-domain-prisma.ts` actions (`status`, `migrate-deploy`, `validate`, `generate`, `reset`, `migrate-dev`) to corresponding Prisma operations. |
| [`package.json`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/package.json) | 1. Added `db:status:core` and `db:status:books`.<br>2. Updated `db:status:staging` and `db:status:production` to check Core and Books.<br>3. Updated `db:migrate:staging` and `db:migrate:production` to execute the complete verification, domain deployment, and status check sequence.<br>4. Added `staging-migration-workflow.test.cjs` to `test:prisma-foundation`. |
| [`scripts/shared/env/package-scripts.test.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/package-scripts.test.cjs) | Updated script assertions to reflect guarded domain migration commands. |
| [`scripts/shared/env/staging-migration-workflow.test.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/staging-migration-workflow.test.cjs) | Added 10 automated test suites verifying environment loading, conflicts, guard enforcement, execution order, PowerShell compatibility, and baseline guards. |

---

## 4. Environment-Loading Behavior

The environment-loading mechanism in `run-with-process-env.cjs` follows strict precedence and safety rules:

```mermaid
flowchart TD
    Start["Execute run-with-process-env.cjs <expected-app-env>"] --> CheckDotEnv{".env exists?"}
    CheckDotEnv -->|Yes| ParseDotEnv["Parse .env via parseEnvFile()"]
    CheckDotEnv -->|No| CheckProcessEnv
    ParseDotEnv --> CheckConflict{"Process APP_ENV explicitly set\nAND conflicts with .env APP_ENV?"}
    CheckConflict -->|Yes| FailConflict["Fail safely: Refusing command: conflicting APP_ENV"]
    CheckConflict -->|No| PopulateProcess["Populate missing process.env keys from .env"]
    PopulateProcess --> CheckProcessEnv{"process.env.APP_ENV == expectedEnvironment?"}
    CheckProcessEnv -->|No| FailMismatch["Fail safely: Refusing command: expected APP_ENV=X, received Y"]
    CheckProcessEnv -->|Yes| GuardValidation["Assert database guard & execute command"]
```

### Safety Guarantees:
1. **No Manual Shell Configuration Required:** If `$env:APP_ENV` is not set in Windows PowerShell, values from root `.env` (`APP_ENV=staging`, `POSTGRES_URL`, etc.) are automatically loaded into `process.env`.
2. **No Silent Overrides:** If the process environment already specifies `APP_ENV=production`, it is never overwritten by a staging `.env`.
3. **Explicit Conflict Protection:** If the calling shell explicitly sets `APP_ENV=staging` but `.env` contains `APP_ENV=production`, the command fails safely with an explicit conflict error.

---

## 5. Migration Execution Sequence

Executing:
```bash
pnpm run db:migrate:staging
```
triggers the following guaranteed sequence:

```
pnpm run db:migrate:staging
    │
    ├── 1. Verify Migration History:
    │      node scripts/shared/run-with-process-env.cjs staging ts-node prisma/scripts/verifyMigrationHistory.ts
    │      - Loads .env (APP_ENV=staging)
    │      - Validates checksums of local SQL files against _prisma_migrations in gr8neo_core & gr8neo_books
    │      - If any failed migrations or checksum discrepancies exist, ABORTS immediately.
    │
    ├── 2. Deploy Core Migrations:
    │      node scripts/shared/run-with-process-env.cjs staging ts-node scripts/shared/run-domain-prisma.ts core migrate-deploy
    │      - Validates APP_ENV=staging against database guard
    │      - Verifies baseline migration exists in prisma/core/migrations
    │      - Deploys pending migrations to gr8neo_core
    │      - If Core deployment fails, ABORTS immediately (Books never runs).
    │
    ├── 3. Deploy Books Migrations:
    │      node scripts/shared/run-with-process-env.cjs staging ts-node scripts/shared/run-domain-prisma.ts books migrate-deploy
    │      - Validates APP_ENV=staging against database guard
    │      - Verifies baseline migration exists in prisma/books/migrations
    │      - Deploys pending migrations to gr8neo_books
    │      - If Books deployment fails, ABORTS immediately.
    │
    └── 4. Verify Final Migration Status:
           pnpm run db:status:staging
           - Runs status checks on gr8neo_core and gr8neo_books
           - Confirms all databases are fully up to date.
```

---

## 6. Supported Staging Commands

| Command | Purpose | Behavior |
| :--- | :--- | :--- |
| `node scripts/generate-prisma-client.cjs` | Client Generation | Generates all 4 domain Prisma clients (`core`, `books`, `payroll`, `crm`) using offline generation URLs. Requires no database access. |
| `pnpm run db:status:staging` | Check Migration Status | Sequentially checks `prisma migrate status` for `core` and `books` under `APP_ENV=staging`. |
| `pnpm run db:verify-migrations:staging` | Verify Migration History | Computes SHA-256 checksums of local migration files and compares against `_prisma_migrations` in `gr8neo_core` and `gr8neo_books`. |
| `pnpm run db:migrate:staging` | Full Staging Migration | Verifies history, deploys `core` migrations, deploys `books` migrations, and checks final status in a single command. |
| `pnpm run db:verify:staging` | Full System Verification | Verifies status, migration history checksums, and permission architecture RBAC configuration. |
| `pnpm run db:rebuild:staging` | Rebuild Books (destructive) | Requires `CONFIRM_STAGING_REBUILD=true`. Resets `gr8neo_books` (drops all Books data and reapplies every Books migration), restores each company's Books defaults with `db:repair:company-bootstrap:staging -- --apply`, then runs `db:verify:staging`. `gr8neo_core` (users, companies, subscriptions) is kept. Use only when staging Books data is disposable, e.g. after a development-data cutover migration blocks deploy. |
| `pnpm run db:rebuild:all:staging` | Rebuild Core and Books (destructive) | Requires `CONFIRM_STAGING_REBUILD=true`. Wipes `gr8neo_core` **and** `gr8neo_books` (all users, companies, subscriptions, and transactions), reapplies every migration, then runs platform provisioning, reference seeds, admin bootstrap, and `db:verify:staging`. Set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` first, or no admin account is created. Back up and stop the backend before running. Payroll and CRM have no migrations yet, so they are not touched. |

---

## 7. Payroll and CRM Safeguards

`payroll` and `crm` are first-class architectural domains of the Gr8 Neo Platform. Currently:
- Their schemas (`prisma/payroll/schema.prisma`, `prisma/crm/schema.prisma`) contain only generator and datasource blocks without models.
- Their migration directories contain only `.gitkeep`.

[`scripts/shared/run-domain-prisma.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/run-domain-prisma.ts) enforces an automated baseline guard:
```ts
if (action === 'reset' || action.startsWith('migrate-')) {
  const migrations = path.join(root, 'prisma', domain, 'migrations');
  const hasBaseline = fs
    .readdirSync(migrations, { withFileTypes: true })
    .some((entry) => entry.isDirectory() && fs.existsSync(path.join(migrations, entry.name, 'migration.sql')));
  if (!hasBaseline) throw new Error('Domain migrations are blocked until an approved baseline exists.');
}
```
Attempting to deploy migrations to `payroll` or `crm` aborts before invoking Prisma CLI. Once models and initial migrations are introduced in the future, the deployment workflow can incorporate them seamlessly.

---

## 8. Production Safeguards

The production migration workflow mirrors staging with additional protections:
1. **Target Isolation:** `db:migrate:production` strictly enforces `APP_ENV=production`. Running it with a staging `.env` aborts immediately.
2. **Explicit Confirmation Required:** `run-domain-prisma.ts` enforces that production migrations require `CONFIRM_PRODUCTION_MIGRATION=true`:
   ```bash
   CONFIRM_PRODUCTION_MIGRATION=true pnpm run db:migrate:production
   ```
3. **No Destructive Operations:** Resets (`prisma:migrate:reset`) and development schema modifications (`prisma:migrate:dev`) are hard-coded as forbidden in `ENVIRONMENT_RULES['production']`. Staging forbids `prisma:migrate:dev`; it allows `prisma:migrate:reset` only with `CONFIRM_STAGING_REBUILD=true` (used by `db:rebuild:staging` and `db:rebuild:all:staging`).

---

## 9. Automated Testing Results

The test suite validates all requirements without connecting to live staging or production databases:

```bash
pnpm run test:prisma-foundation
```

### Test Coverage (51 of 51 passed):
- Staging environment loading automatically from `.env` when `APP_ENV` is missing in process.
- Hosted runner failing safely on explicitly conflicting `APP_ENV`.
- Hosted runner rejecting process environment mismatch when calling staging script.
- Database guard classifying and approving `prisma:migrate:status` and `prisma:migrate:deploy`.
- Database guard blocking destructive operations (`reset`, `migrate-dev`) in staging.
- Staging migration workflow preserving strict execution order (`verify` $\rightarrow$ `core` $\rightarrow$ `books` $\rightarrow$ `status`).
- Failure in verification or core deployment preventing subsequent execution (`&&` chaining).
- Domain Prisma configurations verifying explicit schema and migrations paths.
- Windows PowerShell compatibility resolving `ts-node` through `node` without shell cmd shims.
- Production environment isolation requiring `CONFIRM_PRODUCTION_MIGRATION=true`.
- Payroll and CRM migrations safely blocked until approved baselines exist.

Full backend unit test suite: **212 suites passed, 1045 tests passed**.

---

## 10. Windows VPS Staging Deployment Instructions

Follow these exact steps on Windows VPS `server1.integr8.com.ph` to verify and execute the deployment:

### Step 1: Ensure Root `.env` Configuration
Verify that `.env` in the backend root directory contains:
```ini
APP_ENV=staging
NODE_ENV=production
DATABASE_GUARD_HOSTS="localhost,127.0.0.1"
DATABASE_GUARD_NAME="gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm"
POSTGRES_URL="postgresql://integr8:YOUR_PASSWORD@localhost:5432"
```

### Step 2: Generate All Domain Prisma Clients
In PowerShell:
```powershell
node scripts/generate-prisma-client.cjs
```
*(Generates all 4 domain Prisma clients into `generated/prisma/{core,books,payroll,crm}`)*

### Step 3: Run the Staging Migration Command
In PowerShell:
```powershell
pnpm run db:migrate:staging
```

This single command will:
1. Load `.env` automatically.
2. Approve `verify` operation via Database Guard.
3. Verify migration checksums for Core and Books.
4. Approve `prisma:migrate:deploy` for `core` and deploy migrations to `gr8neo_core`.
5. Approve `prisma:migrate:deploy` for `books` and deploy migrations to `gr8neo_books`.
6. Run `db:status:staging` to confirm all platform databases are up to date.

### Step 4: Verify System Health
In PowerShell:
```powershell
pnpm run db:verify:staging
```
*(Verifies database status, migration history integrity, and system permission architecture)*
