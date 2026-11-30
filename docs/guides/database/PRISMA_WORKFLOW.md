# Prisma Workflow

Reviewed against the domain configurations and package scripts on 2026-11-30.

## Configuration and ownership

There is no root `prisma/schema.prisma`. Each domain owns `prisma/<domain>/schema.prisma`, `models/`, `prisma.config.ts`, migrations, and generated client output. Domains are Core, Books, Payroll, and CRM. Core and Books have active migration workflows; Payroll and CRM are placeholders.

Configure a server-level `POSTGRES_URL` without a database path. The domain helper derives `gr8neo_core`, `gr8neo_books`, `gr8neo_payroll`, and `gr8neo_crm`. A legacy `DATABASE_URL` can supply the server URL as a compatibility fallback; new setup should use `POSTGRES_URL`. Never configure the private derived `PRISMA_<DOMAIN>_DATABASE_URL` values manually.

The domain CLI loads local `.env` without overriding already-set process values. Environment guards validate the selected domain and host before database actions. Staging and production wrappers use process environment values. Read `scripts/shared/run-domain-prisma.ts` and `scripts/shared/env/database-guard.cjs` for the exact safeguards.

## Local commands

| Command | Purpose |
| --- | --- |
| `pnpm db:generate:local` | Generate all four clients with generation-only placeholder URLs; no database connection |
| `pnpm db:validate:local` | Validate all four domain schemas |
| `pnpm db:format` | Format domain schemas |
| `pnpm db:status:local` | Inspect Core and Books migration status |
| `pnpm db:migrate:core:local` | Create/apply a Core migration locally |
| `pnpm db:migrate:books:local` | Create/apply a Books migration locally |
| `pnpm db:migrate:local` | Run both Core and Books local migration-development commands |
| `pnpm db:reset:local` | Destroy and rebuild Core and Books using committed migrations |
| `pnpm db:rebuild:local` | Reset, regenerate clients, and run local seeds |

Reset and rebuild destroy local data and require explicit approval. Do not run them as verification. The legacy `db:migrate:create:local` still targets the removed root configuration. The domain helper accepts exactly a domain and action; it does not accept extra migration flags. To create a migration without applying it, invoke Prisma with the explicit domain configuration:

```bash
pnpm exec prisma migrate dev --create-only --config prisma/books/prisma.config.ts --name example
```

This direct command requires verified local configuration; it bypasses the helper's environment guard. Do not use it against remote databases.

## Schema changes

1. Read the owning module contract and identify whether the model belongs to Core or Books.
2. Edit that domain's schema/model files.
3. Validate the schemas and generate clients.
4. With approval, create a migration using the explicit domain configuration against local PostgreSQL.
5. Review SQL under `prisma/<domain>/migrations/`. Do not modify migrations already applied to another environment; use a forward migration.
6. Run backend lint, type checks, relevant tests, and a build. Update OpenAPI and regenerate the frontend client when contracts change.

Do not use older instructions that edit `prisma/schema.prisma` or inspect `prisma/migrations`.

## Deployment and provisioning

`db:migrate:staging` and `db:migrate:production` verify migration history, deploy committed Core and Books migrations, and check status. These commands use host-provided configuration, not a local development environment file. Production domain migrations also require `CONFIRM_PRODUCTION_MIGRATION=true`.

Some shared-development scripts still invoke root Prisma commands. Verify and correct their domain configuration before using them; do not assume a command is domain-aware based on its name.

Provisioning and migrations are separate. Provisioning updates catalogs, module systems/sidebar templates, party entity types, subscription plans, taxes, and tax posting rules. It does not create per-user sidebar copies. See `docs/deployment/provisioning/platform-provisioning-framework.md` and `docs/architecture/sidebar/sidebar-preferences-delta-model.md`.

For maintenance defaults, see `docs/guides/database/MAINTENANCE_SEEDS.md`. Full fixture seeds are local-only. Never run `migrate dev`, `migrate reset`, or `db push` against staging or production.
