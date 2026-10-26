# Gr8 Neo — Database Seeder Architecture Migration

**Timestamp:** 2026-10-16T14:25:00+08:00  
**Context:** Four-database modular monolith architecture (`gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`) derived from `POSTGRES_URL="postgresql://integr8@localhost:5432"`.

---

## 1. Executive Summary

This document describes the complete inspection, adaptation, and preparation of the Gr8 Neo database seeder architecture for the multi-database design.

All seeders have been cleanly migrated away from the legacy Prisma client proxy to domain-owned clients (`corePrisma` via `#gr8neo/prisma/core` and `booksPrisma` via `#gr8neo/prisma/books`). Cross-database operations have been restructured so that transactions never attempt to cross PostgreSQL database boundaries.

All business rules, seed records, data hierarchies, and idempotency guarantees have been strictly preserved.

---

## 2. Seeder Domain Ownership & Inventory

### A. Core Domain Seeders (`prisma/core/seeds/`)
Owns platform, identity, authentication, subscriptions, billing, and system reference data in `gr8neo_core`.

| Seeder | Target Database | Models Seeded / Managed | Client Used |
| --- | --- | --- | --- |
| `seedSuperAdmin.ts` | `gr8neo_core` | `User` (SystemRole.SUPERADMIN) | `corePrisma` |
| `seedAddressReferences.ts` | `gr8neo_core` | `AddressRegion`, `AddressProvince`, `AddressCityMunicipality`, `AddressBarangay` | `corePrisma` |
| `seedModules.ts` | `gr8neo_core` | `Module` | `corePrisma` |
| `seedModuleSystems.ts` | `gr8neo_core` | `ModuleSystem`, `ModuleSystemItem` | `corePrisma` |
| `seedSubscriptionPlans.ts` | `gr8neo_core` | `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanSystem` | `corePrisma` |
| `seedMasterDefaultRoles.ts` | `gr8neo_core` | `MasterDefaultRole`, `MasterDefaultRolePermission` | `corePrisma` |

### B. Books Domain Seeders (`prisma/books/seeds/` & `scripts/books/`)
Owns general ledger, chart of accounts, maintenance masterfiles, taxes, sales, purchasing, inventory, and warehouse storage in `gr8neo_books`.

| Seeder | Target Database | Models Seeded / Managed | Client Used |
| --- | --- | --- | --- |
| `seedPartyEntityTypes.ts` | `gr8neo_books` | `PartyEntityType` | `booksPrisma` |
| `seedTaxes.ts` | `gr8neo_books` | `Tax` | `booksPrisma` |
| `seedTaxPostingRules` (`src/books/tax/seed/tax.seed.ts`) | `gr8neo_books` | `TaxPostingRule` | `booksPrisma` |
| `seedCreditDebitMaintenance.ts` | `gr8neo_books` (reads `gr8neo_core` companies) | `CreditDebitMemoAccountMapping` | `corePrisma` (read), `booksPrisma` (write) |
| `seed-default-maintenance.ts` | `gr8neo_books` (reads `gr8neo_core` companies & head offices) | All 13 company maintenance defaults | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-bank-accounts.ts` | `gr8neo_books` | `BankMasterfile` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-chart-of-accounts.ts` | `gr8neo_books` | `ChartAccount` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-collection-types.ts` | `gr8neo_books` | `CollectionType` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-disbursement-types.ts` | `gr8neo_books` | `DisbursementType` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-discounts.ts` | `gr8neo_books` | `DiscountMaintenance` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-item-categories.ts` | `gr8neo_books` | `ItemCategory` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-item-variations.ts` | `gr8neo_books` | `ItemVariation` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-payment-types.ts` | `gr8neo_books` | `PaymentTypeMaintenance` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-responsibility-centers.ts` | `gr8neo_books` | `ResponsibilityCenter` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-services.ts` | `gr8neo_books` | `ServiceMaintenance` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-terms.ts` | `gr8neo_books` | `Term` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-units-of-measurement.ts` | `gr8neo_books` | `UnitOfMeasurement` | `corePrisma` (read), `booksPrisma.$transaction` (write) |
| `seed-default-warehouses.ts` | `gr8neo_books` (reads head office unit from `gr8neo_core`) | `Warehouse`, `WarehouseBranch` | `corePrisma` (read), `booksPrisma.$transaction` (write) |

### C. Cross-Domain Seeders (`prisma/seeds/` & `prisma/scripts/`)

1. **`prisma/seeds/seedModuleFields.ts`:**
   - Reads active `Module` records from `corePrisma`.
   - Writes `ModuleField` configurations into `booksPrisma`.

2. **`prisma/scripts/seed-accounting-inventory-admin.ts`:**
   - Pre-seeding: runs `seedModules()`, `seedModuleSystems()`, and `seedSubscriptionPlans()` on `corePrisma`.
   - Step 1 (Core Transaction): Upserts `User`, `Company`, `CompanyUnit` (head office), `Membership`, `MembershipUnitAccess`, and `CompanySubscription` inside `corePrisma.$transaction`.
   - Step 2 (Books Transaction): Using `company.id` and `headOffice.id` from Core, seeds company defaults (`seedCompanyDefaults`), demo parties (`seedCompanyParties`), and assigns warehouse manager access (`WarehouseAccess`) inside `booksPrisma.$transaction`.

### D. Payroll & CRM Domain Seeders
- `prisma/payroll/seeds/seed-payroll.ts`: Domain entrypoint stub; logs that no models or seeders are defined yet.
- `prisma/crm/seeds/seed-crm.ts`: Domain entrypoint stub; logs that no models or seeders are defined yet.

---

## 3. Transaction Boundary Resolution

In a multi-database architecture, a single `prisma.$transaction` cannot span tables across independent databases (`gr8neo_core` and `gr8neo_books`).

The following patterns have been established across all seed routines:
1. **Query Phase:** Read source records (e.g. `corePrisma.company.findMany`, `corePrisma.companyUnit.findFirst`) outside of the write transaction.
2. **Domain Transaction Phase:** Execute domain-specific creates/upserts within that domain's transaction (`booksPrisma.$transaction` or `corePrisma.$transaction`).
3. **Head Office Unit Lookup:** For warehouse branch bindings (`WarehouseBranch`), head office unit IDs are read from `corePrisma.companyUnit` and passed cleanly as `coreHeadOfficeId` to `seedCompanyWarehouseMaintenanceDefaults`, eliminating any cross-database lookup attempts inside the Books transaction.

---

## 4. Domain Seed Entrypoints & CLI Commands

### Domain Entrypoints Created:
- `prisma/core/seeds/seed-core.ts` (`seedCore()`)
- `prisma/books/seeds/seed-books.ts` (`seedBooks()`)
- `prisma/payroll/seeds/seed-payroll.ts` (`seedPayroll()`)
- `prisma/crm/seeds/seed-crm.ts` (`seedCrm()`)
- `prisma/seed.ts` (`seedAll()`, orchestrates `seedCore()` followed by `seedBooks()`)

### NPM Scripts Added in `package.json`:
```json
"db:seed": "corepack pnpm run db:seed:local",
"db:seed:local": "node scripts/shared/run-with-env.cjs .env ts-node prisma/seed.ts",
"db:seed:core": "node scripts/shared/run-with-env.cjs .env ts-node prisma/core/seeds/seed-core.ts",
"db:seed:books": "node scripts/shared/run-with-env.cjs .env ts-node prisma/books/seeds/seed-books.ts",
"db:seed:payroll": "node scripts/shared/run-with-env.cjs .env ts-node prisma/payroll/seeds/seed-payroll.ts",
"db:seed:crm": "node scripts/shared/run-with-env.cjs .env ts-node prisma/crm/seeds/seed-crm.ts"
```

---

## 5. Seeder Environment Validation Fix (`POSTGRES_URL`)

### Root Cause Analysis
Running `corepack pnpm run db:seed:local` previously triggered an immediate failure:
```
DATABASE_URL is required.
```
This occurred because `scripts/shared/run-with-env.cjs` invokes `assertDatabaseEnvironment(process.env, commandParts)` from `scripts/shared/env/database-guard.cjs`. Previously, `assertDatabaseEnvironment` checked `DATABASE_URL_VARIABLES = ['DATABASE_URL', 'DIRECT_URL']` unconditionally via `parseDatabaseUrl()`, failing because `.env` now defines `POSTGRES_URL="postgresql://integr8@localhost:5432"` while the legacy single-database `DATABASE_URL` is commented out.

### Architecture Fix
1. **First-Class `POSTGRES_URL` Support:**
   - Updated `scripts/shared/env/database-guard.cjs` to treat `POSTGRES_URL` as a primary database server URL.
   - Automatically populates `PRISMA_<DOMAIN>_DATABASE_URL` for `core`, `books`, `payroll`, and `crm` via `resolveDomainDatabaseUrl`.
2. **Domain Database Allowlist in Environment Rules:**
   - Updated `scripts/shared/env/environment-rules.cjs` so `allowedDatabaseNames` includes all four domain databases (`gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, `gr8neo_crm`).
   - Added `seed:all`, `seed:core`, `seed:books`, `seed:payroll`, and `seed:crm` to `allowedOperations` for `local`.
3. **Domain Guard Validation & Security:**
   - Validates that `POSTGRES_URL` uses the PostgreSQL protocol (`postgres:` / `postgresql:`).
   - Validates that `POSTGRES_URL` omits database path and fragment.
   - Enforces host allowlists (e.g. only `localhost`, `127.0.0.1`, `[::1]` allowed for `local`).
   - Rejects incorrect database targeting when `DATABASE_URL` is set alongside `POSTGRES_URL` but targets the wrong domain database.
   - Prohibits full multi-domain and domain seeds on remote environments (`shared-dev`, `staging`, `production`).
4. **Focused Test Suite:**
   - Added 8 focused unit tests in `scripts/shared/env/database-guard.test.cjs` covering valid derivation, domain seeding, protocol/host validation, path/fragment rejection, domain mismatch rejection, and remote rejection.

---

## 6. Safety Compliance

In strict compliance with instructions:
- **No seeders were executed against live databases.**
- **No database records were created or modified.**
- **No databases were truncated, dropped, or reset.**
- **No git commits or pushes were performed.**
- **Verification was performed purely via static analysis, compilation, and automated test suites.**

---

## 7. Verification Summary

| Check | Command | Result |
| --- | --- | :---: |
| TypeScript Typecheck | `corepack pnpm run typecheck` | **0 Errors** |
| Production Build | `corepack pnpm run build` | **Exit code 0** |
| Jest Test Suites | `corepack pnpm test` | **208 passed, 208 total (1,028 tests passed)** |
| Domain Prisma Command Specs | `npx jest src/prisma/domain-prisma-command.spec.ts` | **13 passed, 13 total** |
| Prisma Foundation Suite | `corepack pnpm run test:prisma-foundation` | **41 passed, 41 total** |
| Seeder Guard Approval Check | Dry-run via `assertDatabaseEnvironment` | **Approved for all 5 seed commands** |
| Obsolete Client Audit | `grep -rn "@prisma/client" prisma/ scripts/` | **0 References** |

