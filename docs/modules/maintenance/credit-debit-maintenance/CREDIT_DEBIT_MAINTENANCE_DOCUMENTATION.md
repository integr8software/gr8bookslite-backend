# Credit & Debit Maintenance Documentation

## Purpose

Credit & Debit Maintenance manages standard reason categories, memo kinds, and posting accounts for Credit Memos and Debit Memos. It ensures sales returns, purchase adjustments, price corrections, and tax adjustments are consistently categorized and posted.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Module | `credit-debit-maintenance.module.ts` | Registers Prisma, access control, auth, and service. |
| Controller | `credit-debit-maintenance.controller.ts` | Exposes REST endpoints under `maintenance/financial-management/credit-debit-maintenance`. |
| Service | `credit-debit-maintenance.service.ts` | Handles list, detail, create, update, status update, duplicate checking, and validation. |
| DTOs | `dto/*` | Defines create/update/status and response contracts. |
| Seed | `seed/*` | Defines standard default memo types (Returns, Damaged Goods, Rebates, Adjustments). |

---

## API Surface

Base path:

```text
/api/v1/maintenance/financial-management/credit-debit-maintenance
```

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Returns all credit and debit memo types for the company. |
| `GET` | `/:id` | Returns one credit or debit memo type by ID. |
| `POST` | `/` | Creates a new credit or debit memo type. |
| `PATCH` | `/:id` | Updates an existing credit or debit memo type. |
| `PATCH` | `/:id/status` | Updates the status of a memo type (`Active` / `Inactive`). |

---

## Data Model And Fields

Core fields:

- `id`, `companyId`
- `seedKey`: Optional system seed identifier
- `memoKind`: `'Credit'` | `'Debit'`
- `memoType`: Human-readable name (e.g. *Sales Return*, *Price Adjustment*, *Damaged Goods*)
- `purpose`: Description of the adjustment reason
- `defaultAccount`: Recommended or default account title
- `normalizedName`: Normalized lowercase string for duplicate prevention
- `status`: `'Active'` | `'Inactive'`
- Audit fields: `createdAt`, `updatedAt`, `deletedAt`

List/Container response:

```json
{
  "data": [
    {
      "id": "1",
      "memoKind": "Credit",
      "memoType": "Sales Return",
      "purpose": "Customer returned goods",
      "defaultAccount": "Sales Returns and Allowances",
      "status": "Active"
    }
  ]
}
```

---

## Main Workflows

### List
Returns all memo types for the user's company, ordered by creation and kind.

### Create and Update
Validates memo kind (`Credit` vs `Debit`), checks normalized name uniqueness per memo kind, and saves the record.

### Status Update
Toggles active status so outdated memo reasons can be retired without breaking historical references.

---

## Validation And Business Rules

- `memoKind` must be either `Credit` or `Debit`.
- `memoType` must be unique per company and memo kind.
- Normalized names are indexed to prevent duplicate variations with different casing.

---

## Permissions And Security

- Protected by `JwtAuthGuard`.
- Company scoped through `@CurrentUser().companyId`.
- Restricted to administrative and financial management users.

---

## Extension Notes

- Default records are defined in `seed/credit-debit-maintenance.seed.ts`.
- When integrating with Sales/Purchasing modules, filter by `memoKind` and `status: 'Active'`.
