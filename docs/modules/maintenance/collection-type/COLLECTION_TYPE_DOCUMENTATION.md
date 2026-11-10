# Collection Type Documentation

## Purpose

Collection Type Maintenance manages account templates for customer and operational collections. It defines the revenue and deposit accounts associated with receipt transactions, standardizing how collections are posted to the general ledger.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Module | `collection-type.module.ts` | Registers Prisma, access control, auth, main service, and lookup service. |
| Controller | `collection-type.controller.ts` | Exposes REST endpoints under `maintenance/financial-management/collection-types`. |
| Service | `collection-type.service.ts` | Handles list, detail, options, create, update, status update, account mapping, and validation. |
| Lookup service | `lookups/collection-type-lookup.service.ts` | Returns collection type options and revenue account options for selectors. |
| DTOs | `dto/*` | Defines template create/update/status/list/options and response contracts. |
| Mapper | `mappers/collection-type.mapper.ts` | Maps collection default accounts to API response shapes. |
| Prisma include | `prisma/collection-type.include.ts` | Centralizes revenue chart account relation includes. |
| Seed | `seed/*` | Seeds standard default collection types for companies. |

---

## API Surface

Base path:

```text
/api/v1/maintenance/financial-management/collection-types
```

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Returns paginated list of collection type records. |
| `GET` | `/options` | Returns collection type options for transaction selectors. |
| `GET` | `/account-options` | Returns allowed revenue account options for collection type mapping. |
| `GET` | `/:id` | Returns one collection type by ID. |
| `POST` | `/` | Creates a new collection type record. |
| `PATCH` | `/:id` | Updates an existing collection type record. |
| `PATCH` | `/:id/status` | Updates collection type active/inactive status. |

---

## Data Model And Fields

Core fields:

- `id`, `companyId`
- `type`: `COLLECTION` (`DefaultAccountTemplateType`)
- `name`: Unique collection type title (e.g. *Cash Sales*, *Accounts Receivable Collection*, *Advances from Customers*)
- `description`
- `status`: `ACTIVE` | `INACTIVE`
- `revenueCoaId`: Foreign key to `chart_accounts.id`
- `revenueAccount`: Mapped chart account (`id`, `accountCode`, `accountTitle`, `accountType`, `accountNature`)
- Audit fields: `createdAt`, `updatedAt`, `deletedAt`, `createdByUserId`, `updatedByUserId`

Option response:

```json
{
  "collectionTypes": [
    {
      "id": "1",
      "name": "Cash Sales",
      "status": "ACTIVE",
      "revenueCoaId": "10",
      "accountCode": "4010000001",
      "accountTitle": "Sales Revenue"
    }
  ]
}
```

---

## Main Workflows

### List
`CollectionTypeService.findAll` retrieves collection types with company-scoped filtering, pagination, text search across names and descriptions, status filtering, and audit author mapping.

### Options
`CollectionTypeLookupService.findCollectionOptionsForCompanyUser` provides lightweight active collection type options used by receipt and billing forms.

### Revenue Account Options
`findAccountOptionsForCompanyUser` returns active posting accounts from the Chart of Accounts suitable for revenue recognition.

### Create and Update
The service verifies that:
- The collection type name is unique within the company.
- The linked `revenueCoaId` belongs to the company, is active, and is a valid posting account.

### Status Update
Toggles active/inactive state while preserving historical linkage for previously posted receipts.

---

## Validation And Business Rules

- Names must be unique per company (case-insensitive).
- Linked revenue accounts must be active posting accounts belonging to the same company.
- Deletion is soft-delete via `deletedAt` to preserve receipt audit trails.

---

## Permissions And Security

- All routes require bearer token authentication via `JwtAuthGuard`.
- Company isolation is strictly enforced via `@CurrentUser().companyId`.
- Restricted to users with financial management maintenance permissions.

---

## Extension Notes

- Keep lookup options lightweight; avoid joining heavy transaction counts in `/options`.
- Seeding defaults requires the Chart of Accounts to be seeded first.

## Receipt Collection Type selector

The four receipt forms request `GET /maintenance/financial-management/collection-types/options?includeReceiptTypes=true`. This opt-in lookup includes active Collection Types, Disbursement Types (using their expense/advance posting account), and Sale of Service records (using their revenue posting account). Service option IDs are prefixed with `service:` to avoid collisions with Default Account IDs. Company access, status, soft deletion, and search filters apply to each source. Ordinary collection selectors retain their collection-only default. Receipt rows keep the selected business name and account code/title; the receipt controls the credit direction.

Regression: `src/books/maintenance/collection-type/lookups/collection-type-lookup.service.spec.ts` covers the opt-in sources, account mappings, filters, and unchanged default.
