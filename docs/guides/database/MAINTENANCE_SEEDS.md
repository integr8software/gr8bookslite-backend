# Maintenance Defaults Seeding Guide

This guide explains how maintenance default seeders work in GR8Books Lite, how they handle existing records and IDs, the available npm commands across environments, and the architecture for adding or extending maintenance seeders.

---

## 1. Overview & Purpose

When a new company is created or provisioned, or when an existing company needs default reference records, GR8Books Lite populates baseline maintenance records (Chart of Accounts, Warehouses, Payment Types, etc.).

Each maintenance seeder:
- Operates per company (`companyId: number`).
- Resolves foreign keys dynamically from existing records (e.g. COA account IDs, parent category IDs).
- Is **idempotent**: it can be safely re-run multiple times against an existing database without crashing or duplicating data.

---

## 2. Existing ID & Idempotency Support

All maintenance seeders support existing records and existing IDs:

| Maintenance Module | Strategy for Existing Data | How Existing IDs are Handled |
|---|---|---|
| **Chart of Accounts** | `upsert` | Upserts by `[companyId, accountCode]`. Returns the existing `savedAccount.id` and maps it in memory so child accounts and tax mappings link to existing parent account IDs. |
| **Bank Masterfile** | `findFirst` + update/skip | Looks up `tx.bankAccount.findFirst({ where: { companyId, coaId: account.id } })`. If an existing bank record is found, it reuses its existing `id` to sync/update instead of creating duplicates. |
| **Collection Types** | `upsert` | Upserts by `[companyId, type, name]`. Resolves `revenueCoaId` dynamically from the company's existing chart of accounts. |
| **Disbursement Types** | `upsert` | Upserts by `[companyId, type, name]`. Resolves `expenseCoaId` dynamically from the company's existing chart of accounts. |
| **Discounts** | Query filter + `skipDuplicates` | Queries existing discounts by name, filters them out, resolves existing chart account ID, and inserts missing with `skipDuplicates: true`. |
| **Item Categories** | Recursive `findFirst` + update | Queries by `[companyId, parentId, name]`. If found, reuses `existingCategory.id`, updates accounting links if missing, and passes that existing `id` as `parentId` to child categories. |
| **Item Variations** | Query filter + skip | Queries `tx.itemAttribute.findMany()` by code/name, filters out existing variations and values, and only inserts missing records. |
| **Payment Types** | Query filter + `skipDuplicates` | Queries existing payment types by name, skips existing ones, and uses `createMany` with `skipDuplicates: true`. |
| **Responsibility Centers** | Map lookup + `upsert` | Upserts classifications. Fetches all existing centers with `{ id, code }` into a map. When seeding children, resolves existing parent center's `id` from the map via `parentCode`. |
| **Services** | `upsert` | Upserts by `[companyId, serviceName]`. Re-links `revenueCoaId` to the company's existing chart of account `id`. |
| **Terms** | Query filter + `skipDuplicates` | Queries existing terms by name, filters out existing records, and uses `createMany` with `skipDuplicates: true`. |
| **Units of Measurement** | Query filter + `skipDuplicates` | Queries existing units by name/symbol, filters out existing records, and uses `createMany` with `skipDuplicates: true`. |
| **Warehouses** | `findFirst` + `upsert` | Checks if a warehouse with code/name exists. If so, reuses `existingWarehouse.id`. Then performs `warehouseBranch.upsert` using existing `warehouse.id` and head office `unitId`. |

### Key Invariants
1. **No hardcoded primary keys**: Primary keys always rely on database `autoincrement()`.
2. **Foreign key integrity**: Relational references (`chartAccountId`, `parentId`, `typeId`, `unitId`) resolve the existing database ID at runtime rather than assuming pre-set IDs.
3. **Safe re-runs**: Running any maintenance seed command against an active database will update or skip cleanly without throwing unique constraint violations.

---

## 3. Environments & Execution Modes

Every maintenance command is provided across 4 standard environments:

| Suffix | Environment File / Context | Script Runner |
|---|---|---|
| `:local` | `.env` | `node scripts/shared/run-with-env.cjs .env` |
| `:shared` | `.env.shared-dev` | `node scripts/shared/run-with-env.cjs .env.shared-dev` |
| `:staging` | Staging process environment | `node scripts/shared/run-with-process-env.cjs staging` |
| `:production` | Production process environment | `node scripts/shared/run-with-process-env.cjs production` |

---

## 4. Command Reference

### All-in-One Maintenance Runner
To seed all maintenance defaults for all companies in a single database transaction pass:

```bash
# Local
pnpm run db:seed:maintenance:local
# or alias
pnpm run db:seed:default-maintenance:local

# Shared Dev
pnpm run db:seed:maintenance:shared

# Staging
pnpm run db:seed:maintenance:staging

# Production
pnpm run db:seed:maintenance:production
```

Script: `scripts/books/seed-default-maintenance.ts`

### Individual Maintenance Modules

| Module | pnpm command (`:local`, `:shared`, `:staging`, `:production`) | Runner Script | Books Seeder Function |
|---|---|---|---|
| **Banks** | `pnpm run db:seed:default-banks:<env>` | `scripts/books/seed-default-bank-accounts.ts` | `seedCompanyBankAccountDefaults` |
| **Chart of Accounts** | `pnpm run db:seed:default-chart-of-accounts:<env>`<br>*(alias: `db:seed:default-coa:<env>`)* | `scripts/books/seed-default-chart-of-accounts.ts` | `seedCompanyChartAccountDefaults` |
| **Collection Types** | `pnpm run db:seed:default-collection-types:<env>` | `scripts/books/seed-default-collection-types.ts` | `seedCompanyCollectionTypes` |
| **Disbursement Types** | `pnpm run db:seed:default-disbursement-types:<env>` | `scripts/books/seed-default-disbursement-types.ts` | `seedCompanyDisbursementTypes` |
| **Discounts** | `pnpm run db:seed:default-discounts:<env>` | `scripts/books/seed-default-discounts.ts` | `seedCompanyDiscountMaintenanceDefaults` |
| **Item Categories** | `pnpm run db:seed:default-item-categories:<env>` | `scripts/books/seed-default-item-categories.ts` | `seedCompanyItemCategoryDefaults` |
| **Item Variations** | `pnpm run db:seed:default-item-variations:<env>` | `scripts/books/seed-default-item-variations.ts` | `seedCompanyItemVariationDefaults` |
| **Payment Types** | `pnpm run db:seed:default-payment-types:<env>` | `scripts/books/seed-default-payment-types.ts` | `seedCompanyPaymentTypeMaintenanceDefaults` |
| **Responsibility Centers** | `pnpm run db:seed:default-responsibility-centers:<env>` | `scripts/books/seed-default-responsibility-centers.ts` | `seedCompanyResponsibilityCenterDefaults` |
| **Services** | `pnpm run db:seed:default-services:<env>` | `scripts/books/seed-default-services.ts` | `seedCompanyServicesMaintenanceDefaults` |
| **Terms** | `pnpm run db:seed:default-terms:<env>` | `scripts/books/seed-default-terms.ts` | `seedCompanyTermsMaintenanceDefaults` |
| **Units of Measurement** | `pnpm run db:seed:default-units-of-measurement:<env>`<br>*(alias: `db:seed:default-uom:<env>`)* | `scripts/books/seed-default-units-of-measurement.ts` | `seedCompanyUnitOfMeasurementDefaults` |
| **Warehouses** | `pnpm run db:seed:default-warehouses:<env>` | `scripts/books/seed-default-warehouses.ts` | `seedCompanyWarehouseMaintenanceDefaults` |

---

## 5. Dependency & Execution Order

Some maintenance modules depend on other records existing:

```mermaid
flowchart TD
    COA[Chart of Accounts] --> Banks[Bank Masterfile]
    COA --> CT[Collection Types]
    COA --> DT[Disbursement Types]
    COA --> Disc[Discounts]
    COA --> Svc[Services Maintenance]
    COA --> IC[Item Categories]
    HO[Head Office Unit] --> WH[Warehouse Maintenance]
    Standalone[Independent Seeders: Terms, Variations, Payment Types, RC, UOM]
```

When running individual scripts, scripts that depend on Chart of Accounts (Collection Types, Disbursement Types, Discounts, Services, Item Categories) automatically invoke `seedCompanyChartAccountDefaults(tx, company.id)` inside the transaction first to ensure required accounts exist.

---

## 6. How to Add a New Maintenance Seeder

When adding seeders for a new maintenance module:

### Step 1: Create the Seeder Function
In `src/books/maintenance/<module>/seed/<module>.seed.ts`:
- Accept `tx: Prisma.TransactionClient | PrismaService` and `companyId: number`.
- Ensure idempotency using `upsert` or by querying existing records first.
- Resolve any prerequisite IDs dynamically.

```ts
export async function seedCompanyExampleDefaults(
  tx: Prisma.TransactionClient | PrismaService,
  companyId: number,
) {
  // Query existing, filter missing, or use upsert
}
```

### Step 2: Create the Runner Script
In `scripts/books/seed-default-<module>.ts`:
```ts
import { seedCompanyExampleDefaults } from '../../src/books/maintenance/example/seed/example.seed';
import { prisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default example seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const count = await prisma.$transaction((tx) =>
      seedCompanyExampleDefaults(tx, company.id),
    );
    console.log(`Seeded default example for ${company.name} (${company.id}).`);
  }
});
```

### Step 3: Register in `package.json`
Add the 4 environment scripts under the maintenance block in `package.json`:
```json
"db:seed:default-example:local": "node scripts/shared/run-with-env.cjs .env ts-node scripts/books/seed-default-example.ts",
"db:seed:default-example:shared": "node scripts/shared/run-with-env.cjs .env.shared-dev ts-node scripts/books/seed-default-example.ts",
"db:seed:default-example:staging": "node scripts/shared/run-with-process-env.cjs staging ts-node scripts/books/seed-default-example.ts",
"db:seed:default-example:production": "node scripts/shared/run-with-process-env.cjs production ts-node scripts/books/seed-default-example.ts",
```

### Step 4: Include in Combined Seeder
Import and call `seedCompanyExampleDefaults(tx, company.id)` inside:
1. `scripts/books/seed-default-maintenance.ts`
2. `src/core/workspace/companies/workspace-companies.service.ts` (company creation hook)
3. `src/core/onboarding/onboarding.service.ts` (onboarding hook)
