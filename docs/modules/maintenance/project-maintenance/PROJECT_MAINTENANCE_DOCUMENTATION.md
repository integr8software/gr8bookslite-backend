# Project Maintenance

Project Maintenance stores company project records. The current API exposes project name, budget, address, description, status, and a server-generated yearly project code. The persisted statuses are `ACTIVE` and `INACTIVE`.

## API

All routes require JWT authentication and company access. The base path is `/api/v1/maintenance/project-maintenance`.

| Method | Path | Purpose | Permission |
| --- | --- | --- | --- |
| GET | `/` | Paginated project list, statistics, and permissions | PJM view |
| GET | `/options` | Project selector options | PJM view |
| GET | `/next-code` | Preview the next yearly code | PJM create |
| GET | `/:id` | Project details | PJM view |
| POST | `/` | Create one project | PJM create |
| PATCH | `/:id` | Update one project | PJM update |
| POST | `/import/analyze` | Suggest file column mappings without saving records | PJM create |

## Frontend Placement And Sidebar

The frontend lives at `/books/financial-maintenance/project-maintenance`, with source files under the corresponding Financial Maintenance concern folders. The backend remains under `src/books/maintenance/project-maintenance` and retains its existing API and permissions.

In the Books and Accounting and Inventory sidebar templates, Project Maintenance is a child of Financial Maintenance. Its item key remains `project-maintenance` so saved sidebar preferences continue to apply. Accounting-only availability is unchanged.

Rollout requires refreshing module-system sidebar metadata through the existing platform provisioning workflow. No schema migration is needed. Provisioning writes database metadata and must be run as an approved deployment step.

## Architecture

The list response includes `canImport`, derived from the create permission. The importer still calls `POST /` for each reviewed row, so normal project validation and code generation remain authoritative.

## Smart import analysis

`POST /import/analyze` accepts `{ "headers": ["Project Title", "Funding"] }` with 1–100 headers of at most 120 characters each. It returns `{ "assistance": "ai" | "rules", "mapping": ["projectName", "projectBudget"] }`. A mapping entry may be `null`. Entries correspond to the input columns in order.

The service maps known header aliases first. When `GEMINI_API_KEY` is configured and some headers remain unmatched, it asks the existing Gemini model for additional suggestions. Only header names are sent, never project row values. The result is limited to `projectName`, `projectBudget`, `address`, `description`, and `status`; duplicate or unknown suggestions are discarded. On provider error, timeout, malformed response, or missing key, the service returns rule-based suggestions. The frontend allows the user to review and change every mapping before importing. Analysis makes no database writes.

## Validation and persistence

Project names must be present, at most 150 characters, and unique within the company. Budgets must be nonnegative with at most two decimal places. Address and description may each be at most 500 characters. Create generates a code of the form `PRJ-<year>-<sequence>` and records the creating user. Project records are scoped to the active company; list and detail queries exclude soft-deleted rows.
