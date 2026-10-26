# Gr8 Neo Platform Staging Database Configuration Investigation

**Date:** 2026-10-26  
**Document Version:** 1.0.0  
**Target Architecture:** Gr8 Neo Platform (Single PostgreSQL Server, Four Domain Databases)  
**Investigation Mode:** Read-Only Audit  

---

## 1. Executive Summary

This investigation was conducted to determine whether the database guard rejection encountered during staging deployment on the Windows VPS (`server1.integr8.com.ph`):

```text
Refusing prisma:generate: POSTGRES_URL host "localhost" is not allowed for APP_ENV=staging.
```

can be resolved solely through staging Windows VPS `.env` configuration or requires modifications to the NestJS backend codebase.

### Finding
**Outcome: Option A — Windows VPS Configuration Only.**

The backend codebase, domain URL resolvers, and database safety guard **already fully support** the single-`POSTGRES_URL`, four-database architecture on `localhost` for `APP_ENV=staging`. 

The error is caused entirely by an environment variable mismatch on the Windows VPS `.env`:
1. `DATABASE_GUARD_HOSTS` was configured with `server1.integr8.com.ph` (the external VPS hostname from the old shared-dev architecture), while `POSTGRES_URL` targets `localhost`.
2. `DATABASE_GUARD_NAME` was set to the legacy database name `gr8booksneo_shared_dev` instead of the four platform domain databases.
3. `DATABASE_ENV=shared-dev` was present as an obsolete variable that is no longer read anywhere in the codebase.

**No backend code changes, no schema alterations, and no database guard modifications are required.** Updating the staging `.env` file on the Windows VPS resolves the issue completely and safely.

---

## 2. Current Database Architecture

Gr8 Neo Platform operates a single PostgreSQL 18 instance housing four isolated, domain-specific databases:
* `gr8neo_core` — Platform identity, companies, branches, memberships, audit logs, billing, and system configurations.
* `gr8neo_books` — Accounting, cash disbursement, cash receipt, purchasing, sales, general ledger, and inventory.
* `gr8neo_payroll` — Payroll management and compensation records.
* `gr8neo_crm` — Customer relationship management.

```mermaid
flowchart TD
    subgraph Staging Windows VPS ["Windows VPS (server1.integr8.com.ph)"]
        subgraph BackendProcess ["NestJS Application (Port 3002)"]
            CorePrisma["CorePrismaService"]
            BooksPrisma["BooksPrismaService"]
            PayrollPrisma["PayrollPrismaService"]
            CrmPrisma["CrmPrismaService"]
        end
        
        subgraph EnvConfig [".env Configuration"]
            PostgresUrl["POSTGRES_URL=postgresql://integr8:***@localhost:5432"]
            GuardHosts["DATABASE_GUARD_HOSTS=localhost"]
            GuardNames["DATABASE_GUARD_NAME=gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm"]
        end

        subgraph PostgresServer ["PostgreSQL 18 Instance (Port 5432)"]
            DBCore[("gr8neo_core")]
            DBBooks[("gr8neo_books")]
            DBPayroll[("gr8neo_payroll")]
            DBCrm[("gr8neo_crm")]
        end
    end

    PostgresUrl --> CorePrisma & BooksPrisma & PayrollPrisma & CrmPrisma
    CorePrisma -->|"resolveDomainDatabaseUrl('core')"| DBCore
    BooksPrisma -->|"resolveDomainDatabaseUrl('books')"| DBBooks
    PayrollPrisma -->|"resolveDomainDatabaseUrl('payroll')"| DBPayroll
    CrmPrisma -->|"resolveDomainDatabaseUrl('crm')"| DBCrm
```

### Connection Derivation
Both the backend runtime and CLI scripts derive database connections dynamically from a single base connection string:
* User input: `POSTGRES_URL="postgresql://<user>:<password>@localhost:5432"` (omitting the database path).
* Runtime resolver: [`resolveDomainDatabaseUrl()`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/postgres-url.ts#L36-L65) appends `/<domain_database_name>` for each domain.
* Database clients: Each domain service ([`CorePrismaService`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/core-prisma.service.ts), [`BooksPrismaService`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/books-prisma.service.ts), etc.) connects only to its respective database.

---

## 3. Root Cause of the Staging Error

When executing:
```bash
node scripts/shared/run-with-env.cjs .env prisma generate
```

The execution flow is as follows:

1. [`run-with-env.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/run-with-env.cjs#L14-L15) loads `.env` and calls `assertDatabaseEnvironment(process.env, ['prisma', 'generate'])`.
2. `classifyOperation(['prisma', 'generate'])` classifies the command as `prisma:generate`.
3. In [`environment-rules.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/environment-rules.cjs#L50-L63), the rule for `APP_ENV=staging` is loaded:
   ```javascript
   staging: {
     allowedHostsFromEnvironment: true,
     allowedDatabaseNamesFromEnvironment: true,
     allowedOperations: [
       ...COMMON_APPLICATION_OPERATIONS,
       'prisma:generate',
       'prisma:migrate:deploy',
       'prisma:migrate:resolve',
       'prisma:migrate:status',
       ...SAFE_INFRASTRUCTURE_SEED_OPERATIONS,
       'seed:reference',
       'verify',
     ],
   }
   ```
4. Because `allowedHostsFromEnvironment: true`, [`database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs#L122-L133) reads `DATABASE_GUARD_HOSTS` from `process.env`.
   * On the staging VPS, `DATABASE_GUARD_HOSTS="server1.integr8.com.ph"`.
   * `parseList("server1.integr8.com.ph")` produces `['server1.integr8.com.ph']`.
5. The guard parses `POSTGRES_URL`:
   * `POSTGRES_URL="postgresql://integr8:REDACTED_PASSWORD@localhost:5432"`.
   * Parsed `serverUrl.hostname` is `"localhost"`.
6. At line 245 of [`database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs#L245-L247):
   ```javascript
   if (!allowedHosts.includes(serverUrl.hostname)) {
     throw new Error(`Refusing ${operation}: POSTGRES_URL host "${serverUrl.hostname}" is not allowed for APP_ENV=${appEnvironment}.`);
   }
   ```
   Because `['server1.integr8.com.ph'].includes('localhost')` is `false`, the guard refuses the command.

### Secondary Mismatch (Latent Error)
Had the host matched, the command would immediately have failed the next check at line 273:
* The staging `.env` had `DATABASE_GUARD_NAME="gr8booksneo_shared_dev"`.
* For general commands like `prisma:generate`, lines 271–276 verify that at least one of `['gr8neo_core', 'gr8neo_books', 'gr8neo_payroll', 'gr8neo_crm']` is in `allowedDatabaseNames`.
* Because `gr8booksneo_shared_dev` was the old single-database name, the guard would throw:
  `Refusing prisma:generate: domain databases are not allowed for APP_ENV=staging.`

---

## 4. Relevant Code References

| File | Lines | Purpose |
| :--- | :--- | :--- |
| [`scripts/shared/run-with-env.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/run-with-env.cjs) | 13–20 | Loads `.env` file and executes `assertDatabaseEnvironment` guard before spawning child process. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 5–10 | Defines `DOMAIN_DATABASE_NAMES` mapping domains to `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 115–120 | `parseList(value)`: splits comma-delimited strings (`DATABASE_GUARD_HOSTS`, `DATABASE_GUARD_NAME`) into trimmed arrays. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 122–133 | `getExpectedValues()`: retrieves rule values or pulls from environment variables when `*FromEnvironment: true`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 245–247 | Rejects command when `POSTGRES_URL` host is not in `allowedHosts`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 249–254 | Automatically populates `PRISMA_<DOMAIN>_DATABASE_URL` environment variables from `POSTGRES_URL`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 256–276 | Validates target domain database name or general domain database allowlist against `DATABASE_GUARD_NAME`. |
| [`scripts/shared/env/database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs) | 315–331 | `assertDomainDatabaseEnvironment()`: executes domain-level guard checks for `run-domain-prisma.ts`. |
| [`scripts/shared/env/environment-rules.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/environment-rules.cjs) | 1 | Defines allowed `APP_ENV` values: `['local', 'shared-dev', 'staging', 'production']`. |
| [`scripts/shared/env/environment-rules.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/environment-rules.cjs) | 50–63 | Staging environment rules: enforces environment-provided host and database allowlists. |
| [`scripts/shared/run-domain-prisma.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/run-domain-prisma.ts) | 26–42 | Resolves domain database URL from `POSTGRES_URL` and executes domain-scoped Prisma commands. |
| [`src/prisma/postgres-url.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/postgres-url.ts) | 36–65 | Production resolver validating `POSTGRES_URL` structure and appending domain database name. |
| [`prisma/domain-prisma.config.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/prisma/domain-prisma.config.ts) | 6–18 | Factory configuring Prisma CLI per domain (`core`, `books`, `payroll`, `crm`). |

---

## 5. Existing Database Guard Behavior

The database guard ([`database-guard.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/env/database-guard.cjs)) enforces safety policies based on the active `APP_ENV`:

1. **Host Verification:**
   * In `local`: Allowed hosts are strictly hardcoded to `['localhost', '127.0.0.1', '[::1]']`. Remote hosts are rejected.
   * In `shared-dev`: Allowed host is hardcoded to `['server1.integr8.com.ph']`.
   * In `staging` & `production`: Allowed hosts are **not hardcoded**. They are read from `DATABASE_GUARD_HOSTS`. Any host explicitly listed is approved.
2. **Database Name Verification:**
   * In `local` & `shared-dev`: Allowed database names are hardcoded.
   * In `staging` & `production`: Allowed database names are read from `DATABASE_GUARD_NAME`. Multiple names are supported via comma separation.
3. **Operation Classification:**
   Commands are mapped to specific operations (`app:start`, `prisma:generate`, `prisma:migrate:deploy`, `prisma:migrate:status`, `seed:reference`, `seed:all`, etc.).
4. **Operation Restrictions:**
   * Destructive operations (`prisma:migrate:reset`, `prisma:migrate:dev`, `prisma:db:push`, `seed:all`) are **strictly prohibited** in `staging` and `production`.
   * Only non-destructive operations (`app:start`, `prisma:generate`, `prisma:migrate:deploy`, `prisma:migrate:status`, `verify`, and safe infrastructure seeders) are permitted in `staging`.

---

## 6. Supported Environment Variable Values

### Active Variables in Gr8 Neo Platform

| Variable | Supported / Expected Values | Role in Platform |
| :--- | :--- | :--- |
| `APP_ENV` | `local`, `shared-dev`, `staging`, `production` | Primary environment selector. Enforces operation permissions and safety rules. |
| `POSTGRES_URL` | `postgresql://<user>:<password>@<host>:<port>` | Base server connection URL without database path. Must have URL-encoded credentials. |
| `DATABASE_GUARD_HOSTS` | Comma-separated hostnames (e.g., `localhost` or `localhost,127.0.0.1`) | Required when `APP_ENV` is `staging` or `production`. Explicit host allowlist. |
| `DATABASE_GUARD_NAME` | Comma-separated database names (e.g., `gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm`) | Required when `APP_ENV` is `staging` or `production`. Explicit database allowlist. |
| `NODE_ENV` | `development`, `production`, `test` | Node runtime mode. Use `production` on staging VPS. |
| `STORAGE_ENV` | `local`, `shared-dev`, `staging` | Validated by [`environment.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/config/environment.ts#L3) when `STORAGE_PROVIDER="vps"`. |
| `STORAGE_PROVIDER` | `vps`, `supabase` | Storage driver selector. |
| `FRONTEND_URL` / `CORS_ALLOWED_ORIGINS` | Fully qualified URL(s) (e.g., `https://staging.gr8booksneo.integr8.com.ph`) | Required for non-local `APP_ENV`. Cannot point to localhost in staging/production. |

### Obsolete / Inactive Variables

| Variable | Current Status | Notes |
| :--- | :--- | :--- |
| `DATABASE_ENV` | **Obsolete (Not Used)** | Zero occurrences in the backend codebase. Safe to remove completely. |
| `DATABASE_URL` / `DIRECT_URL` | Legacy Fallback | Used only if `POSTGRES_URL` is omitted. When `POSTGRES_URL` is present, `DATABASE_URL` is not required. |

---

## 7. Single POSTGRES_URL Resolution Behavior

The function [`resolveDomainDatabaseUrl(baseUrl, domain)`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/postgres-url.ts#L36-L65) handles connection derivation:

1. **Input Validation:**
   * Requires `postgres:` or `postgresql:` protocol.
   * Ensures `hostname` is present.
   * Enforces that `pathname` is empty (`""` or `"/"`). If a database name is included in `POSTGRES_URL`, it throws an error.
   * Strips/rejects query parameter overrides (`host`, `port`, `dbname`, `user`, etc.).
2. **Domain Resolution:**
   * Reads from constant mapping `DomainDatabaseNames`:
     * `'core'` $\rightarrow$ `/gr8neo_core`
     * `'books'` $\rightarrow$ `/gr8neo_books`
     * `'payroll'` $\rightarrow$ `/gr8neo_payroll`
     * `'crm'` $\rightarrow$ `/gr8neo_crm`
   * Appends the domain database name to the base URL:
     `postgresql://integr8:***@localhost:5432/gr8neo_core`
3. **Environment Injection:**
   * Populates `process.env.PRISMA_CORE_DATABASE_URL`, `PRISMA_BOOKS_DATABASE_URL`, `PRISMA_PAYROLL_DATABASE_URL`, and `PRISMA_CRM_DATABASE_URL`.
   * CLI domain configs ([`domain-prisma.config.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/prisma/domain-prisma.config.ts)) and NestJS providers bind directly to these derived URLs.

The database names are standardized platform constants. Because the four databases on the staging VPS were already created with these exact names (`gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`), the resolver matches the staging database server layout perfectly.

---

## 8. Local versus Staging Configuration Comparison

| Configuration Dimension | Local Development | Windows VPS Staging (Corrected) |
| :--- | :--- | :--- |
| **Operating System** | macOS (Darwin arm64) | Windows Server (win32 x64) |
| **PostgreSQL Location** | Local machine (`localhost:5432`) | Local Windows VPS (`localhost:5432`) |
| **NestJS Backend Port** | 3000 | 3002 (Reverse-proxied via IIS) |
| **Database Architecture** | 4 domain databases on 1 server | 4 domain databases on 1 server |
| **APP_ENV** | `local` | `staging` |
| **NODE_ENV** | `development` | `production` |
| **POSTGRES_URL** | `postgresql://<user>:<pass>@localhost:5432` | `postgresql://integr8:<pass>@localhost:5432` |
| **DATABASE_GUARD_HOSTS** | Not required (defaults to `localhost`) | Required: `"localhost,127.0.0.1"` |
| **DATABASE_GUARD_NAME** | Not required (defaults to local names) | Required: `"gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm"` |
| **DATABASE_ENV** | Not used | Not used (Remove) |
| **Destructive Migrations** | Allowed (`migrate dev`, `migrate reset`) | **Prohibited** by database guard |
| **Client Generation Command**| `node scripts/generate-prisma-client.cjs` | `node scripts/generate-prisma-client.cjs` |
| **App Startup Command** | `pnpm run dev` | `pnpm run start:staging` |

---

## 9. Outcome Classification: Option A — VPS Configuration Only

### Classification: Option A
The problem is **100% resolvable through Windows VPS `.env` configuration alone**.

### Evidence
1. **Host Policy:** The database guard explicitly permits `localhost` for `staging` whenever `localhost` is declared in `DATABASE_GUARD_HOSTS`. There is no code restriction preventing staging from using a local database server.
2. **Multi-Database Support:** The guard's `parseList()` function splits `DATABASE_GUARD_NAME` by comma and verifies all domain database names.
3. **URL Resolution:** `POSTGRES_URL` resolution logic in [`postgres-url.ts`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/postgres-url.ts) is environment-agnostic and functions identically across Windows and macOS.
4. **Automated Test Verification:** All 41 existing test suites in [`prisma-foundation.test.cjs`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/scripts/shared/prisma-foundation.test.cjs) pass with exit code 0.

---

## 10. Recommended Staging `.env` Configuration

On the Windows VPS (`C:\inetpub\wwwroot\gr8neo-backend\.env` or backend deployment directory), update the database configuration section as follows:

```env
# ==============================================================================
# Gr8 Neo Platform - Staging Environment Configuration
# VPS: server1.integr8.com.ph
# ==============================================================================

# Runtime
PORT=3002
NODE_ENV="production"
APP_ENV="staging"

# Frontend Integration
CORS_ALLOWED_ORIGINS="https://staging.gr8booksneo.integr8.com.ph"
FRONTEND_URL="https://staging.gr8booksneo.integr8.com.ph"

# ==============================================================================
# DATABASE CONFIGURATION (Single Server, Four Platform Databases)
# ==============================================================================

# 1. Base PostgreSQL server connection (omit database name, URL-encode password if special characters exist)
POSTGRES_URL="postgresql://integr8:<STAGING_DB_PASSWORD>@localhost:5432"

# 2. Database guard host allowlist (authorizes PostgreSQL listening on localhost)
DATABASE_GUARD_HOSTS="localhost,127.0.0.1"

# 3. Database guard domain database allowlist (authorizes all four platform databases)
DATABASE_GUARD_NAME="gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm"

# Note: Remove DATABASE_ENV (obsolete legacy variable)

# ==============================================================================
# STORAGE & SERVICES
# ==============================================================================
STORAGE_PROVIDER="vps"
STORAGE_ENV="staging"
VPS_STORAGE_API_URL="http://gr8booksneo-storage.integr8.com.ph/api/v1/storage/internal"
VPS_STORAGE_PUBLIC_URL="http://gr8booksneo-storage.integr8.com.ph"
VPS_STORAGE_SECRET="<REPLACE_WITH_VPS_STORAGE_SECRET>"

# Auth & Tokens
JWT_SECRET="<REPLACE_WITH_STAGING_JWT_SECRET>"
JWT_EXPIRES_IN_SECONDS=86400
EMAIL_VERIFICATION_EXPIRES_IN_SECONDS=300
RESET_PASSWORD_TOKEN_EXPIRES_IN_SECONDS=600

# Redis / Queue
MAIL_QUEUE_ENABLED=true
MAIL_QUEUE_CONCURRENCY=2
REDIS_URL="redis://127.0.0.1:6379"
REDIS_HOST="127.0.0.1"
REDIS_PORT=6379
```

> [!NOTE]
> If `<STAGING_DB_PASSWORD>` contains special characters (such as `@`, `:`, `/`, `?`, `#`), they **must** be URL-encoded (e.g. `@` becomes `%40`).

---

## 11. Safe Verification Commands

Execute these verification commands on the Windows VPS in the backend deployment directory. None of these commands modify database data.

### Step 1: Generate All Domain Prisma Clients
In the new 4-database architecture, generating Prisma clients for all domains is handled by:
```powershell
node scripts/generate-prisma-client.cjs
```
*Expected Output:*
```text
✔ Generated Prisma Client (v6.19.3) to ./generated/prisma/core in ...ms
✔ Generated Prisma Client (v6.19.3) to ./generated/prisma/books in ...ms
✔ Generated Prisma Client (v6.19.3) to ./generated/prisma/payroll in ...ms
✔ Generated Prisma Client (v6.19.3) to ./generated/prisma/crm in ...ms
```

### Step 2: Verify Database Guard with `run-with-env.cjs`
Test that `run-with-env.cjs` approves the staging environment:
```powershell
node scripts/shared/run-with-env.cjs .env prisma --version
```
*Expected Output:*
```text
Database guard approved prisma for APP_ENV=staging.
prisma                  : 6.19.3
...
```

### Step 3: Check Domain Migration Status
Verify connection and migration status for Core and Books (read-only):
```powershell
node scripts/shared/run-domain-prisma.ts core status
node scripts/shared/run-domain-prisma.ts books status
```
*Expected Output:*
```text
Database guard approved prisma:migrate:status for APP_ENV=staging.
Status: Database schema is up to date!
```

### Step 4: Verify Migration History Checksums
Execute the automated migration baseline verifier:
```powershell
node scripts/shared/run-with-env.cjs .env ts-node prisma/scripts/verifyMigrationHistory.ts
```
*Expected Output:*
```text
[CORE] Migration status:
┌─────────┬──────────────┬──────────────┬─────────────┬─────────────────┐
│ domain  │ repository   │ applied      │ pending     │ failed          │
├─────────┼──────────────┼──────────────┼─────────────┼─────────────────┤
│ core    │ 1            │ 1            │ 0           │ 0               │
└─────────┴──────────────┴──────────────┴─────────────┴─────────────────┘
[BOOKS] Migration status:
...
```

### Step 5: Start the Staging Backend Application
Start the NestJS application using the guarded staging runner:
```powershell
pnpm run start:staging
```
*Expected Output:*
```text
Database guard approved app:start for APP_ENV=staging.
[Nest] ... LOG [NestApplication] Nest application successfully started
```

---

## 12. Risks and Precautions

1. **Destructive Commands Blocked:**
   The guard protects against accidental execution of `prisma migrate reset`, `prisma migrate dev`, and `prisma db push` on staging. Do not attempt to bypass the guard by changing `APP_ENV=staging` to `APP_ENV=local`.
2. **Password URL-Encoding:**
   [`resolveDomainDatabaseUrl`](file:///Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend/src/prisma/postgres-url.ts#L48-L52) explicitly validates `decodeURIComponent(url.password)`. If a password with special characters is not percent-encoded, the URL constructor or decoder will reject the connection string before reaching PostgreSQL.
3. **Database Permissions:**
   Ensure the `integr8` PostgreSQL role has `CONNECT`, `CREATE`, `SELECT`, `INSERT`, `UPDATE`, and `DELETE` privileges on `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, and `gr8neo_crm`.
4. **IIS Reverse Proxy:**
   Ensure the IIS reverse proxy rewrites incoming requests on `api.staging.gr8booksneo.integr8.com.ph` to `http://localhost:3002`.

---

## 13. Final Recommendation

1. **Update Windows VPS `.env`:**
   * Set `DATABASE_GUARD_HOSTS="localhost,127.0.0.1"`.
   * Set `DATABASE_GUARD_NAME="gr8neo_core,gr8neo_books,gr8neo_payroll,gr8neo_crm"`.
   * Ensure `POSTGRES_URL="postgresql://integr8:<ENCODED_PASSWORD>@localhost:5432"`.
   * Delete or comment out `DATABASE_ENV`.
2. **Execute Verification:**
   Run `node scripts/generate-prisma-client.cjs` followed by `node scripts/shared/run-domain-prisma.ts core status` to confirm full connectivity and guard approval.
3. **Proceed with Deployment:**
   Start the NestJS backend via `pnpm run start:staging`. No repository commits or code alterations are necessary.
