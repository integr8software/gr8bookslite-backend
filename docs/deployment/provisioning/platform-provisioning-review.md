# Platform Provisioning Review

# Overview

Platform provisioning is the backend-owned workflow that prepares required
platform infrastructure data after migrations.

The final implementation is intentionally direct:

```ts
await seedModules();
await seedModuleSystems();
await seedPartyEntityTypes();
await seedSubscriptionPlans();
await seedTaxes();
await seedTaxPostingRules(prisma);
```

This provisions module and permission catalog data, module systems, sidebar
templates, party entity types, subscription plans, taxes, and tax posting rules. Sidebar defaults are derived at runtime; personal changes are preference deltas. It does not run
local fixtures, reset data, delete user-owned records, or overwrite customized
sidebars.

The provision runner records a singleton `platform_versions` row after a
successful run. This is kept because it gives operations a simple way to confirm
which platform provision version was applied without adding a larger version
engine.

---

# Final Deployment Flow

Recommended shared-dev/staging deployment:

```cmd
pnpm install --frozen-lockfile
pnpm run db:migrate:shared
pnpm run db:provision:current
pnpm run db:verify-permissions:current
pnpm run build
pm2 restart gr8booksneo-backend-shared-dev --update-env
pm2 save
```

Use the matching environment-specific migration command when deploying staging
or production.

---

# Safe Provision Workflow

Migrations deploy committed schema changes only:

```cmd
pnpm run db:migrate:shared
```

Provisioning applies idempotent platform infrastructure data:

```cmd
pnpm run db:provision:current
```

Verification checks meaningful deployment requirements:

- platform provision version exists and is applied
- modules exist
- permissions exist
- module sidebar templates exist
- entitled modules have valid runtime sidebar templates
- orphaned permission/company module rows are absent
- legacy catalog tables are absent

```cmd
pnpm run db:verify-permissions:current
```

---

# Environment Matrix

| Environment | Migrate | Safe Provision       | Full Seed | Verification |
| ----------- | ------- | -------------------- | --------- | ------------ |
| Local       | Yes     | Yes                  | Yes       | Yes          |
| Shared Dev  | Yes     | Yes                  | No        | Yes          |
| Staging     | Yes     | Yes                  | No        | Yes          |
| Production  | Yes     | Yes, explicit opt-in | No        | Yes          |

Production provisioning requires:

```env
ALLOW_PRODUCTION_SAFE_SEED=true
```

---

# Commands

`db:provision`

Runs `db:provision:current`. Use this on the currently configured local `.env`.

`db:provision:current`

Runs platform provisioning using `.env`. This is the preferred command for the
current checked-out deployment environment on the VPS.

`db:provision:shared`

Runs platform provisioning using `.env.shared-dev`.

`db:provision:staging`

Runs platform provisioning using process environment variables with
`APP_ENV=staging`.

`db:provision:production`

Runs platform provisioning using process environment variables with
`APP_ENV=production`. Requires `ALLOW_PRODUCTION_SAFE_SEED=true`.

`db:verify-permissions:current`

Verifies permission and sidebar deployment health using `.env`.

`db:verify-permissions:shared`

Verifies permission and sidebar deployment health using `.env.shared-dev`.

`db:verify-permissions:staging`

Verifies permission and sidebar deployment health using staging process env.

`db:verify-permissions:production`

Verifies permission and sidebar deployment health using production process env.

---

# CI/CD

Shared-dev example:

```cmd
pnpm install --frozen-lockfile
pnpm run db:migrate:shared
pnpm run db:provision:current
pnpm run db:verify-permissions:current
pnpm run build
pm2 restart gr8booksneo-backend-shared-dev --update-env
pm2 save
```

Staging example:

```cmd
pnpm install --frozen-lockfile
pnpm run db:migrate:staging
pnpm run db:provision:staging
pnpm run db:verify-permissions:staging
pnpm run build
pm2 restart gr8booksneo-backend-staging --update-env
pm2 save
```

Production example:

```cmd
pnpm install --frozen-lockfile
pnpm run db:migrate:production
ALLOW_PRODUCTION_SAFE_SEED=true pnpm run db:provision:production
pnpm run db:verify-permissions:production
pnpm run build
pm2 restart gr8booksneo-backend-production --update-env
pm2 save
```

---

# Architecture Decisions

The implementation intentionally avoids registry frameworks, plugin systems,
event-driven provisioning, generic execution pipelines, and task factories.

Those patterns are not justified yet. The project currently needs a small
number of ordered, idempotent platform steps. A direct runner is easier to read,
easier to debug, and easier for new developers to understand within minutes.

`PlatformVersion` is kept because it provides operational value with low
maintenance cost. It answers a practical deployment question: did this
environment run the expected platform provision version?

The health endpoint reports only deployment diagnostics: database status,
storage configuration status, platform provision status/version, and basic
catalog counts. It does not expose administrative controls.

---

# Future Expansion

Future infrastructure data can be added as additional explicit provision steps:

- localization catalogs
- feature provisioning
- workflow templates
- report templates

Each new step should remain idempotent and should avoid deleting user-owned
data. Keep adding explicit ordered steps until the workflow becomes difficult to
maintain. Only then should the project consider a registry or larger
provisioning framework.
