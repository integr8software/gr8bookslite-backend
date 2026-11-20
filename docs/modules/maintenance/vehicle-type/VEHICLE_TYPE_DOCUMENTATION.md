# Vehicle Type Maintenance

Module code: `DVT` (seeded in `prisma/core/seeds/moduleCatalog.ts`). Source: `src/books/maintenance/vehicle-type/`.

## Data

Table `vehicle_types` (Prisma model `VehicleType`, `prisma/books/models/maintenance.prisma`).

| Field | Rule |
|---|---|
| `code` | Required, max 50, stored trimmed and uppercased. Unique per company (case-insensitive check plus `vehicle_types_company_code_key`). |
| `name` | Required, max 150, whitespace collapsed. Unique per company (case-insensitive check plus `vehicle_types_company_name_key`). |
| `description` | Optional, max 500. Blank is stored as `NULL`. |
| `status` | `ACTIVE` (default) or `INACTIVE`. |

Rows are soft-deletable through `deleted_at`, but there is no delete endpoint. Use deactivation instead.

## Endpoints (`/api/v1/maintenance/vehicle-types`)

| Method | Path | Permission |
|---|---|---|
| GET | `/` | `DVT:VIEW`. Returns the list, statistics, and permissions. |
| GET | `/options` | Company access only. Returns active `{id, code, name}` for transaction dropdowns. |
| GET | `/:id` | `DVT:VIEW` |
| POST | `/` | `DVT:CREATE` |
| PATCH | `/:id` | `DVT:UPDATE` |
| PATCH | `/:id/status` | `DVT:CANCEL` to deactivate, `DVT:UPDATE` to activate. |

## Delivery Receipt link

The DR form value `vehicleType` holds the vehicle type name. On save, `DeliveryReceiptService.resolveHeaderFields` looks it up by name or code and writes these columns:
- `delivery_receipts.vehicle_type_id` (FK, `ON DELETE SET NULL`)
- `vehicle_type_snapshot` (the name at save time)

Reads return the snapshot, so a DR keeps its vehicle type text after the type is renamed or deactivated.
