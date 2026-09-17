# Maintenance Documentation

## Purpose

The Maintenance module area (`src/modules/maintenance`) is the master data and foundational configuration layer of GR8Books Lite. It defines all company-level reference data, operational catalogues, entity profiles, lookup options, accounting templates, and default records consumed across inventory, purchasing, sales, disbursements, collections, general ledger, and system administration workflows.

---

## Architecture

Every submodule under `src/modules/maintenance` adheres to the standardized NestJS domain architecture:

| Layer | File Pattern | Responsibility |
|---|---|---|
| **Module** | `*.module.ts` | Registers Prisma, access control, auth guards, services, controllers, and lookup services. |
| **Controller** | `*.controller.ts` | Exposes REST endpoints under `/api/v1/maintenance/*` decorated with Swagger and `JwtAuthGuard`. |
| **Service** | `*.service.ts` | Implements core CRUD, pagination, status transitions, business validation, and audit tracking. |
| **Lookup Service** | `lookups/*-lookup.service.ts` | Provides lightweight, performant, company-scoped dropdown/select/autocomplete options (`/options`). |
| **DTOs** | `dto/*.dto.ts` | Enforces request validation via `class-validator`, query filtering, and Swagger schema definitions. |
| **Mapper** | `mappers/*.mapper.ts` | Transforms Prisma database rows into consistent, sanitized API response models. |
| **Prisma Include** | `prisma/*.include.ts` | Centralizes relational query graph definitions (joins, relations, audit users). |
| **Seed** | `seed/*.seed.ts` | Implements idempotent, per-company default bootstrap functions (`seedCompany*Defaults`). |
| **Utilities** | `utils/*.util.ts` | Encapsulates code generation, numbering, hierarchy parsing, and system role calculations. |

### Module Catalogue

The maintenance area comprises 20 specialized submodules:

1. **`bank-masterfile`**: Bank accounts, checking/savings types, currency, and chart-of-accounts linking.
2. **`chart-of-accounts`**: Core general ledger chart of accounts hierarchy, natures, posting flags, and tax mappings.
3. **`collection-type`**: Collection templates mapped to revenue chart accounts for accounts receivable receipts.
4. **`credit-debit-maintenance`**: Credit memo and debit memo reason types and default account mappings.
5. **`disbursement-type`**: Disbursement templates mapped to expense chart accounts and sub-account generators.
6. **`discount-maintenance`**: Sales and purchase discount definitions (percentage/fixed) and discount posting accounts.
7. **`form-signatories`**: Document approval signatories, layout positions, designations, and validity periods.
8. **`item-category`**: Hierarchical category tree with auto-provisioned inventory, sales, COGS, and expense accounts.
9. **`item-variations`**: Dynamic item attributes (Size, Color, Temperature) and discrete attribute values.
10. **`items`**: Inventory item master records, SKUs, barcode tracking, cost/selling pricing, and supplier associations.
11. **`party-maintenance`**: Master entity records for Customers, Suppliers/Vendors, and Other Contacts.
12. **`payment-type-maintenance`**: Payment methods (Cash, Check, Bank Transfer, Online, Card, Memo) and classifications.
13. **`project-maintenance`**: Company project tracking, client associations, contract periods, and status lifecycles.
14. **`responsibility-center`**: Organizational hierarchy (Departments, Divisions, Branches) and financial classifications.
15. **`services-maintenance`**: Service catalogue items mapped to service revenue chart accounts.
16. **`terms-maintenance`**: Payment and credit terms (COD, Due on Receipt, Net Days, Months, Grace Periods).
17. **`unit-of-measurement`**: Measurement units (PCS, BOX, KG, HR, etc.) with integer vs float quantity modes.
18. **`warehouse-access`**: User-to-warehouse operational permissions and branch authorization.
19. **`warehouse-maintenance`**: Storage warehouses, code numbering, status, and head office/branch availability.
20. **`warehouse-storage`**: Physical warehouse storage structures (rooms, aisles, racks, shelves, bins).

---

## API Surface

All routes are prefixed with `/api/v1/maintenance/*` and require a valid Bearer JWT.

### Submodule Endpoint Index

| Submodule | Base Path | Key Endpoints |
|---|---|---|
| **Bank Masterfile** | `/api/v1/maintenance/bank-accounts` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Chart of Accounts** | `/api/v1/maintenance/chart-of-accounts` | `GET /`, `GET /options`, `GET /options/posting-accounts`, `GET /options/all-accounts`, `GET /tree`, `GET /next-code`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Collection Type** | `/api/v1/maintenance/financial-management/collection-types` | `GET /`, `GET /options`, `GET /account-options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Credit & Debit** | `/api/v1/maintenance/financial-management/credit-debit-maintenance` | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Disbursement Type** | `/api/v1/maintenance/financial-management/disbursement-types` | `GET /`, `GET /options`, `GET /expense-parent-options`, `GET /account-options`, `POST /expense-sub-accounts`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Discount** | `/api/v1/maintenance/discount-maintenance` | `GET /`, `GET /options`, `GET /account-options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Form Signatories** | `/api/v1/maintenance/form-signatories` | `GET /forms`, `GET /setups`, `GET /setups/:formId`, `PUT /setups/:formId`, `GET /document/:formId` |
| **Item Category** | `/api/v1/maintenance/item-category` | `GET /`, `GET /options`, `GET /tree`, `GET /next-code`, `GET /accounting-accounts`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Item Variations** | `/api/v1/maintenance/item-variations` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Items** | `/api/v1/maintenance/items` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `GET /:id/pricing`, `PUT /:id/pricing` |
| **Party** | `/api/v1/maintenance/parties` | `GET /`, `GET /options`, `GET /next-code`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Payment Type** | `/api/v1/maintenance/payment-types` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Project** | `/api/v1/maintenance/project-maintenance` | `GET /`, `GET /options`, `GET /next-code`, `GET /:id`, `POST /`, `PATCH /:id` |
| **Responsibility Center** | `/api/v1/maintenance/responsibility-centers` | `GET /`, `GET /options`, `GET /classifications`, `GET /types`, `GET /next-code`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Services** | `/api/v1/maintenance/services` | `GET /`, `GET /options`, `GET /account-options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Terms** | `/api/v1/maintenance/terms` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Unit of Measurement** | `/api/v1/maintenance/unit-of-measurement` | `GET /`, `GET /options`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Warehouse Access** | `/api/v1/maintenance/warehouse-access` | `GET /users`, `GET /users/:userId`, `PUT /users/:userId`, `GET /my-warehouses` |
| **Warehouse** | `/api/v1/maintenance/warehouses` | `GET /`, `GET /options`, `GET /next-code`, `GET /:id`, `POST /`, `PATCH /:id`, `PATCH /:id/status` |
| **Warehouse Storage** | `/api/v1/maintenance/warehouse-storage` | `GET /structure`, `GET /locations`, `GET /options`, `POST /locations`, `PATCH /locations/:id` |

---

## Data Model And Fields

### Common Entity Architecture

Most maintenance records extend a standard tenant-aware base contract:

- **Primary Identity**: `id: BigInt` or `Int` (Database autoincrement sequence).
- **Tenant Boundary**: `companyId: Int` (Indexed, scoped via `@CurrentUser().companyId`).
- **Code & Name**: Unique business identifiers (`code`, `name`) scoped per company.
- **Status Lifecycle**: `status: ACTIVE | INACTIVE` (Preserves referential history; records are deactivated rather than hard-deleted when referenced).
- **Audit Columns**: `createdAt`, `updatedAt`, `deletedAt`, `createdByUserId`, `updatedByUserId`.

### Reusable Lookup Option Shape

All `GET /options` endpoints return a lightweight, optimized payload shaped as a single object wrapping the pluralized resource array:

```json
{
  "terms": [
    {
      "id": "1",
      "name": "30 Days",
      "dateMode": "DAY",
      "period": 30,
      "status": "ACTIVE"
    }
  ]
}
```

---

## Main Workflows

### 1. Masterfile Management
Standard CRUD workflow:
- **List (`GET /`)**: Supports pagination (`page`, `pageSize`, `limit`), text search across codes and titles, status filtering (`ALL`, `ACTIVE`, `INACTIVE`), and audit mapping.
- **Detail (`GET /:id`)**: Returns the complete entity graph including relational links (e.g. assigned COA, branch linkages, child nodes).
- **Create (`POST /`)**: Validates code/name uniqueness per company, sets up default relations, and captures creator audit metadata.
- **Update (`PATCH /:id`)**: Validates entity ownership, prevents editing of locked or system-critical fields, and updates modification timestamps.
- **Status Toggle (`PATCH /:id/status`)**: Toggles between `ACTIVE` and `INACTIVE` state while validating downstream dependencies.

### 2. Reusable Dropdown & Autocomplete Selectors (`/options`)
Every maintenance submodule provides an `/options` endpoint consumed by transaction forms across the ERP:
- Returns only active records (unless specifically requested).
- Emits minimal payload to keep modal popups and tabular dropdowns fast.
- Automatically scoped to the current user's active company.

### 3. Automatic Next Code Suggestion (`/next-code`)
Modules requiring standardized numbering (Chart of Accounts, Item Category, Party, Project, Warehouse, Responsibility Center) expose `GET /next-code`:
- Analyzes existing codes in the company.
- Detects prefixes, delimiters, padding, and parent hierarchies.
- Generates the next recommended sequence number to prevent collisions.

### 4. Hierarchical Navigation (`/tree`)
Tree-based masterfiles (Chart of Accounts, Item Category, Responsibility Center) provide hierarchical tree endpoints:
- Returns parent-child nested nodes.
- Preserves sorting and order numbers.
- Enables frontend tree browsers, indentation pickers, and rollup account navigation.

### 5. Seeding & Tenant Bootstrapping
Maintenance defaults are initialized upon company onboarding, company creation in workspace services, or repair commands:
- Individual seeders live under `src/modules/maintenance/<module>/seed/<module>.seed.ts`.
- Runner scripts live under `prisma/scripts/seed-default-<module>.ts`.
- All-in-one runner: `prisma/scripts/seed-default-maintenance.ts`.
- Command suite in `package.json`: `db:seed:maintenance:<env>` and `db:seed:default-<module>:<env>`.

---

## Validation And Business Rules

1. **Company Isolation**: Every query and mutation must strictly filter by `companyId`. Cross-tenant data leakage is strictly prohibited.
2. **Code & Name Uniqueness**: Business codes and names must be unique within the company (case-insensitive where applicable).
3. **No Hard Deletes of Referenced Records**: If a maintenance record has been referenced by posted transactions, ledger entries, or operational vouchers, hard deletion is blocked; the record must be transitioned to `INACTIVE`.
4. **Hierarchical Integrity**: Parent-child structures (COA, Categories, Responsibility Centers) must prevent circular references (`A -> B -> A`) and ensure child nodes belong to the same company as the parent.
5. **Chart of Accounts Synchronization**: Modules that link or generate GL accounts (Bank Masterfile, Collection Types, Disbursement Types, Discounts, Services, Item Categories) must keep posting flags and currency attributes in sync with the Chart of Accounts.

---

## Permissions And Security

- **Authentication**: All endpoints require `JwtAuthGuard` and valid bearer tokens.
- **Tenant Context**: The `companyId` is derived server-side via `@CurrentUser()`. Endpoints ignore any client-submitted `companyId` in request bodies or query parameters.
- **Role Enforcement**: Maintenance configuration is restricted to users with administrative roles or explicit permission rights in the subscription plan.

---

## Extension Notes

When adding or modifying a maintenance module:

1. **Follow the Standard Structure**: Create `dto/`, `lookups/`, `mappers/`, `prisma/`, and `seed/` directories within the submodule.
2. **Implement the Lookup Service**: Always implement a dedicated `*LookupService` with a `/options` endpoint for ERP-wide reusability.
3. **Ensure Idempotent Seeds**: Use `upsert` or check existence before inserting seed data; never hardcode primary keys.
4. **Register in Combined Runners**: If the module includes defaults, add it to `prisma/scripts/seed-default-maintenance.ts`, `workspace-companies.service.ts`, and `package.json`.
5. **Keep Documentation Updated**: Maintain the corresponding `<MODULE_NAME>_DOCUMENTATION.md` file in `docs/modules/maintenance/<module>/`.
