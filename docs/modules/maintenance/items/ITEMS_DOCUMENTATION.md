# Items Documentation

## Purpose

Items Maintenance manages the company inventory item catalogue. It defines basic item information, SKUs, barcodes, item categories, units of measurement, cost prices, selling prices, and supplier associations.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Module | `items.module.ts` | Registers Prisma, access control, auth, main service, and lookup service. |
| Controller | `items.controller.ts` | Exposes REST endpoints under `maintenance/items`. |
| Service | `items.service.ts` | Handles item CRUD, pagination, search, code generation, pricing management, and supplier linking. |
| Lookup service | `lookups/items-lookup.service.ts` | Returns lightweight item options for sales, purchasing, and inventory forms. |
| DTOs | `dto/*` | Defines basic info, pricing upsert, query filters, and response contracts. |

---

## API Surface

Base path:

```text
/api/v1/maintenance/items
```

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Returns paginated list of item records with category, UOM, and pricing data. |
| `GET` | `/options` | Returns lightweight item options for transaction selectors. |
| `GET` | `/:id` | Returns one item record with full details by ID. |
| `POST` | `/` | Creates an item record with basic info and initial supplier/pricing details. |
| `PATCH` | `/:id` | Updates an item basic info record. |
| `GET` | `/:id/pricing` | Returns pricing configuration for an item. |
| `PUT` | `/:id/pricing` | Upserts pricing details (cost price, selling price, markup) for an item. |

---

## Data Model And Fields

Core fields:

- `id`, `companyId`
- `itemCode`: Unique business code / SKU
- `itemDescription`: Descriptive name
- `itemCategoryId`: Foreign key to `item_categories.id`
- `unitOfMeasurementId`: Foreign key to `units_of_measurement.id`
- `barcode`: Optional barcode string
- `costPrice`: Latest or standard cost price
- `sellingPrice`: Default retail or sales price
- `status`: Active or inactive status
- `suppliers`: Associated vendor/supplier IDs
- Audit fields: `createdAt`, `updatedAt`, `deletedAt`, `createdByUserId`, `updatedByUserId`

Option response:

```json
{
  "items": [
    {
      "id": "1",
      "itemCode": "ITM-000001",
      "itemDescription": "Standard Widget A",
      "unitOfMeasurement": "PCS",
      "sellingPrice": 150.0,
      "costPrice": 100.0,
      "status": "ACTIVE"
    }
  ]
}
```

---

## Main Workflows

### List
`ItemsService.findAll` supports paginated listing, keyword filtering across `itemCode` and `itemDescription`, category filtering, and relational population of category and UOM labels.

### Options
`ItemsLookupService.findOptionsForCompanyUser` emits lightweight item records used by sales invoices, purchase orders, receiving reports, and inventory count forms.

### Create and Update
Validates item code uniqueness within the company, confirms that the referenced category and UOM belong to the company and are active, and creates associated pricing records.

### Pricing Management
The `GET /:id/pricing` and `PUT /:id/pricing` routes provide dedicated pricing maintenance, allowing price updates with effective audit history.

---

## Validation And Business Rules

- `itemCode` must be unique per company.
- `itemCategoryId` and `unitOfMeasurementId` must exist, be active, and belong to the same company.
- Cost and selling prices must be non-negative numeric values.
- Deletion is soft-delete (`deletedAt`) to protect transaction history in sales and inventory ledger tables.

---

## Permissions And Security

- Requires `JwtAuthGuard` and Bearer token.
- Scoped to `@CurrentUser().companyId`.
- Access controlled by inventory and maintenance permissions.

---

## Extension Notes

- Items link directly to `item-category` and `unit-of-measurement`. Ensure both are provisioned before creating items.
- Item stock quantities are managed in inventory transaction modules (stock ledger), not directly in this masterfile.
