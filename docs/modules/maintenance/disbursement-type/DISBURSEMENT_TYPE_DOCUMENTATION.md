# Disbursement Type Documentation

## Purpose

Disbursement Type Maintenance manages expense account templates and sub-account provisioning for payment, check, and cash disbursement transactions. It bridges operational payout categories with general ledger expense accounts.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Module | `disbursement-type.module.ts` | Registers Prisma, access control, auth, main service, and lookup service. |
| Controller | `disbursement-type.controller.ts` | Exposes REST endpoints under `maintenance/financial-management/disbursement-types`. |
| Service | `disbursement-type.service.ts` | Handles list, detail, options, create, update, status update, sub-account generation, and validation. |
| Lookup service | `lookups/disbursement-type-lookup.service.ts` | Returns disbursement type options, expense accounts, and parent account options. |
| DTOs | `dto/*` | Defines template create/update/status/list/options and response contracts. |
| Mapper | `mappers/disbursement-type.mapper.ts` | Maps disbursement default accounts and expense relations to API responses. |
| Prisma include | `prisma/disbursement-type.include.ts` | Centralizes expense chart account relation includes. |
| Seed | `seed/*` | Seeds standard default disbursement types for companies. |

---

## API Surface

Base path:

```text
/api/v1/maintenance/financial-management/disbursement-types
```

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Returns paginated list of disbursement type records. |
| `GET` | `/options` | Returns disbursement type options for payment selectors. |
| `GET` | `/expense-parent-options` | Returns allowed parent accounts for expense sub-account generation. |
| `GET` | `/account-options` | Returns allowed expense account options for direct mapping. |
| `POST` | `/expense-sub-accounts` | Creates a new expense chart sub-account under an allowed parent. |
| `GET` | `/:id` | Returns one disbursement type by ID. |
| `POST` | `/` | Creates a new disbursement type record. |
| `PATCH` | `/:id` | Updates an existing disbursement type record. |
| `PATCH` | `/:id/status` | Updates disbursement type active/inactive status. |

---

## Data Model And Fields

Core fields:

- `id`, `companyId`
- `type`: `EXPENSE` (`DefaultAccountTemplateType`)
- `name`: Unique disbursement type title (e.g. *Office Supplies*, *Utilities Expense*, *Rent Expense*)
- `description`
- `status`: `ACTIVE` | `INACTIVE`
- `expenseCoaId`: Foreign key to `chart_accounts.id`
- `expenseAccount`: Mapped chart account (`id`, `accountCode`, `accountTitle`, `accountType`, `accountNature`)
- Audit fields: `createdAt`, `updatedAt`, `deletedAt`, `createdByUserId`, `updatedByUserId`

Option response:

```json
{
  "disbursementTypes": [
    {
      "id": "1",
      "name": "Office Supplies",
      "status": "ACTIVE",
      "expenseCoaId": "25",
      "accountCode": "5010000001",
      "accountTitle": "Office Supplies Expense"
    }
  ]
}
```

---

## Main Workflows

### List
`DisbursementTypeService.findAll` provides paginated listing with search across names/descriptions, status filters, and author metadata.

### Options
`DisbursementTypeLookupService.findExpenseOptionsForCompanyUser` returns active disbursement types for voucher and check preparation forms.

### Expense Sub-Account Creation
Enables users to create an expense account directly from disbursement maintenance under an approved parent account without leaving the maintenance screen.

### Create and Update
Validates name uniqueness and ensures the mapped `expenseCoaId` is an active posting account within the active company.

### Status Update
Updates availability without affecting historical disbursement vouchers.

---

## Validation And Business Rules

- Names must be unique per company (case-insensitive).
- Linked expense accounts must be active posting accounts belonging to the company.
- Sub-account creation must target valid expense group parents.

---

## Permissions And Security

- All routes require bearer token authentication via `JwtAuthGuard`.
- Company isolation is strictly enforced via `@CurrentUser().companyId`.
- Restricted to users with financial management maintenance permissions.

---

## Extension Notes

- Keep expense sub-account creation aligned with Chart of Accounts hierarchy rules.
- Seeding defaults requires the Chart of Accounts to be seeded first.
