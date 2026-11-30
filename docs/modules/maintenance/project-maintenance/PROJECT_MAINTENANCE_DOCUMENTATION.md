# Project Maintenance Documentation

## Purpose

Project Maintenance manages company projects, jobs, cost centers, and engagements. It enables tracking of revenues, costs, project managers, client associations, contract timelines, and project statuses across billing, procurement, and financial reporting.

---

## Frontend Placement And Sidebar

The frontend lives at `/books/financial-maintenance/project-maintenance`, with source files under the corresponding Financial Maintenance concern folders. The backend remains under `src/books/maintenance/project-maintenance` and retains its existing API and permissions.

In the Books and Accounting and Inventory sidebar templates, Project Maintenance is a child of Financial Maintenance. Its item key remains `project-maintenance` so saved sidebar preferences continue to apply. Accounting-only availability is unchanged.

Rollout requires refreshing module-system sidebar metadata through the existing platform provisioning workflow. No schema migration is needed. Provisioning writes database metadata and must be run as an approved deployment step.

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Module | `project-maintenance.module.ts` | Registers Prisma, access control, auth, main service, and lookup service. |
| Controller | `project-maintenance.controller.ts` | Exposes REST endpoints under `maintenance/project-maintenance`. |
| Service | `project-maintenance.service.ts` | Handles list, detail, create, update, next-code generation, and project validation. |
| Lookup service | `lookups/project-maintenance-lookup.service.ts` | Returns lightweight project options for transaction and reporting selectors. |
| DTOs | `dto/*` | Defines create/update, query filters, next-code, and response contracts. |
| Mapper | `mappers/project-maintenance.mapper.ts` | Transforms project database records into consistent API responses. |

---

## API Surface

Base path:

```text
/api/v1/maintenance/project-maintenance
```

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Returns paginated list of project records. |
| `GET` | `/options` | Returns project options for transaction selectors. |
| `GET` | `/next-code` | Returns the next automatic project code. |
| `GET` | `/:id` | Returns one project record by ID. |
| `POST` | `/` | Creates a new project record. |
| `PATCH` | `/:id` | Updates an existing project record. |

---

## Data Model And Fields

Core fields:

- `id`, `companyId`
- `projectCode`: Unique project code (e.g. *PRJ-000001*)
- `projectName`: Descriptive project title
- `description`: Detailed scope or remarks
- `clientId`: Optional party foreign key linking to a customer
- `projectManager`: Name or user reference of the project manager
- `startDate`, `targetCompletionDate`, `actualCompletionDate`: Timeline milestones
- `contractAmount`: Total agreed project contract value
- `status`: Project lifecycle status (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `ON_HOLD`)
- Audit fields: `createdAt`, `updatedAt`, `deletedAt`, `createdByUserId`, `updatedByUserId`

Option response:

```json
{
  "projects": [
    {
      "id": "1",
      "projectCode": "PRJ-000001",
      "projectName": "ERP Implementation Phase 1",
      "status": "IN_PROGRESS"
    }
  ]
}
```

---

## Main Workflows

### List
`ProjectMaintenanceService.findAll` supports paginated listing, keyword filtering across project codes and names, status filtering, and client relation population.

### Options
`ProjectMaintenanceLookupService.findOptionsForCompanyUser` emits lightweight project options for sales orders, invoices, disbursement vouchers, and journal entries tagged to projects.

### Automatic Next Code
`getNextCode` inspects existing project codes for the company and increments the sequence prefix (e.g. `PRJ-000001`, `PRJ-000002`).

### Create and Update
Validates code uniqueness, validates start and target dates, verifies client entity ownership if linked, and writes project data.

---

## Validation And Business Rules

- `projectCode` must be unique per company.
- `targetCompletionDate` must not precede `startDate` when both are provided.
- If `clientId` is provided, the referenced party must exist and belong to the same company.
- Deletion is soft-delete (`deletedAt`) to preserve accounting and operational project associations.

---

## Permissions And Security

- All routes require bearer token authentication via `JwtAuthGuard`.
- Company isolation is strictly enforced via `@CurrentUser().companyId`.
- Access controlled by project management and administrative permissions.

---

## Extension Notes

- To tag transactions to projects, use the `/options` endpoint for selectors and store `projectId` on line items or document headers.
