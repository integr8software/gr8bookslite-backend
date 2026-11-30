# Gr8Books Neo Backend

Multi-tenant ERP API built with NestJS, Prisma, PostgreSQL, and TypeScript.

## Current architecture

One NestJS application owns the HTTP API. Source is grouped into Core (identity, companies, workspace, billing, and platform administration), Books (accounting and inventory), Payroll, CRM, and shared infrastructure. Payroll and CRM currently have placeholder backend modules.

```text
src/
  core/              auth, users, company, workspace, master, billing, onboarding
  books/             accounting, inventory, maintenance, tax, approvals, OCR
  payroll/           product placeholder
  crm/               product placeholder
  common/            access control, guards, decorators, filters, utilities
  prisma/            Core, Books, Payroll, and CRM Prisma services
  storage/           provider-backed file storage
  shared/health/     health checks
prisma/
  core/              schema.prisma, models/, migrations/, seeds/
  books/             schema.prisma, models/, migrations/, seeds/
  payroll/           domain schema and seeds
  crm/               domain schema and seeds
generated/prisma/    generated domain clients
openapi.json         generated frontend API contract
```

The four domain database names are `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, and `gr8neo_crm`. Domain clients derive their URLs from the server-level `POSTGRES_URL`. There is no root `prisma/schema.prisma` or `src/modules` directory. Older phase reports are historical evidence, not current setup instructions.

Controllers handle HTTP and DTO validation. Services enforce business rules, tenant/branch scope, permissions, and transaction boundaries. Keep response shaping in mappers and reusable pure logic in focused helpers.

## Local setup

Use the pnpm version pinned in `package.json`. Install PostgreSQL and create the domain databases using your approved local database setup. Configure `.env` from `.env.example` and check the current environment rules before running database commands.

```env
APP_ENV=local
POSTGRES_URL=postgresql://postgres:your_password@127.0.0.1:5432
```

`POSTGRES_URL` must omit the database path. URL-encode credentials. See `src/config/environment.ts` and the environment example for the remaining required authentication and provider settings; do not copy staging credentials into local configuration.

```bash
pnpm install --frozen-lockfile
pnpm run db:validate:local
# Applies local Core and Books migrations; inspect the migration plan first.
pnpm run db:migrate:local
pnpm run dev
```

Install generates the four Prisma clients without connecting to a database. Regenerate them after schema changes with `pnpm run db:generate:local`. Database mutation commands require approval and the matching environment guard.

The API defaults to `http://localhost:3000/api/v1`; the frontend defaults to port 3001. Swagger is served at `/api/docs` and JSON at `/api/docs-json` when enabled. Browser requests use the frontend's same-origin BFF, which forwards the HttpOnly session token as a Bearer token.

## Authentication and authorization

JWT authentication rebuilds the current user context from backend records. Global DTO validation rejects unknown fields. Frontend visibility is a UX control; API services must enforce authorization independently.

Users belong to companies through memberships. Subscriptions belong to companies. Module entitlement comes from a usable subscription plan plus active add-on grants; user roles and branch permissions further restrict access. Sidebar defaults come from plan templates and user preference deltas, without materialized per-user sidebar rows.

See `docs/security/access-control-security-review-2026-09.md` for historical findings and the follow-up status. Do not assume a documented security recommendation has already been implemented.

## Verification and API generation

```bash
pnpm run lint:check
pnpm run typecheck
pnpm test --runInBand
pnpm run test:prisma-foundation
pnpm run test:e2e --runInBand
pnpm run build
pnpm run openapi:generate
```

`openapi:generate` builds the backend and exports `openapi.json`. After it succeeds, run `pnpm api:generate` in `gr8bookslite-frontend`, then verify the frontend. Orval reads the sibling backend contract and overwrites its generated API directory. Generated output must not be hand-edited.

## Database and deployment guidance

Read `docs/guides/database/PRISMA_WORKFLOW.md` for domain schema commands and `docs/deployment/` for deployment-specific instructions. Staging and production migration commands use host-provided environment values and apply committed Core and Books migrations. Application startup does not run migrations.

Do not use local reset, migration-development, or full fixture-seed commands against shared, staging, or production databases. Inspect the current scripts before following an older runbook: several historical reports describe a single database or earlier Render/Neon deployment.

## Documentation

- `AGENTS.md`: engineering and regression policy.
- `docs/README.md`: documentation directory map.
- `docs/agents/guides/`: integration and modularity guidance.
- `docs/modules/`: feature contracts, verified decisions, and regressions.
- `docs/architecture/`: system design and historical migration reports.
