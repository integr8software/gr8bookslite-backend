# Company Subscription Renewal & Extension Guide

Guide for using the subscription renewal script in `gr8bookslite-backend`.

Script source: [`scripts/core/renew-company-subscription.ts`](../../../scripts/core/renew-company-subscription.ts)

---

## Overview

When a company's subscription expires, users lose access to company modules. This script:
- Extends or renews the latest subscription period (`currentPeriodStartAt`, `nextBillingAt`, `endsAt`).
- Resets subscription status to `ACTIVE`, enabling auto-renew and clearing trial/cancellation/failure flags.
- Reactivates the company record (`isActive: true`, `status: ACTIVE`).
- Generates an automatic pre-change JSON backup in `tmp/backups/`.
- Protects against accidental execution on remote databases (guarded by local host check).

---

## Command

Run all commands from the `gr8bookslite-backend` directory:

```bash
cd gr8bookslite-backend
pnpm run db:renew-company-subscription:local -- <selectors> [options]
```

> **Note:** Omit `--apply` to perform a safe **dry-run**. Changes are only written to the database when `--apply` is explicitly included.

---

## Company Selectors (Choose Exactly One)

| Selector | Example | Description |
|---|---|---|
| `--company-id <id>` | `--company-id 4` | Renew by company ID |
| `--company-slug <slug>` | `--company-slug acme-corp` | Renew by company slug |
| `--company-name "<name>"` | `--company-name "Acme Corp"` | Renew by company name (case-insensitive) |
| `--user-email <email>` | `--user-email admin@acme.com` | Renew company where the user is a member |
| `--expired` | `--expired` | Select all companies with expired or past-due subscriptions |

---

## Options & Flags

| Flag | Default | Description |
|---|---|---|
| `--months <number>` | `1` | Number of months to extend/renew from the current date |
| `--apply` | *false* | Applies database changes. Defaults to **dry-run** if omitted |
| `--all` | *false* | Required if a selector (such as `--expired`) matches multiple companies |

---

## Common Examples

### 1. Dry-run (Preview changes without updating DB)

```bash
# Preview renewing company ID 5 for default 1 month
pnpm run db:renew-company-subscription:local -- --company-id 5

# Preview renewing by company slug
pnpm run db:renew-company-subscription:local -- --company-slug acme-inc

# Preview renewing all currently expired companies
pnpm run db:renew-company-subscription:local -- --expired --all
```

### 2. Renew / Extend a Single Company

```bash
# Renew company ID 5 for 1 month
pnpm run db:renew-company-subscription:local -- --company-id 5 --apply

# Extend company ID 5 for 12 months (1 year)
pnpm run db:renew-company-subscription:local -- --company-id 5 --months 12 --apply

# Renew by company slug for 3 months
pnpm run db:renew-company-subscription:local -- --company-slug acme-inc --months 3 --apply

# Renew by user email for 1 month
pnpm run db:renew-company-subscription:local -- --user-email owner@example.com --apply
```

### 3. Renew All Expired Companies

```bash
# Renew all expired subscriptions across the database for 1 month
pnpm run db:renew-company-subscription:local -- --expired --all --apply
```

---

## What Changes in the Database

When executed with `--apply`, the script updates:

### 1. `CompanySubscription` Table
- `status`: Sets to `ACTIVE`
- `autoRenew`: Sets to `true`
- `cancelAtPeriodEnd`: Sets to `false`
- `currentPeriodStartAt`: Sets to current timestamp (`now`)
- `nextBillingAt`: Sets to `now + months`
- `endsAt`: Sets to `now + months`
- `trialEndsAt`: Cleared (`null`)
- `canceledAt`: Cleared (`null`)
- `failureCode` & `failureMessage`: Cleared (`null`)

### 2. `Company` Table
- `isActive`: Sets to `true`
- `status`: Sets to `ACTIVE`

---

## Backups & Safety

- **Dry-run by default**: No database writes happen unless `--apply` is present.
- **Pre-execution Snapshot**: Before updating records, a JSON backup of the original state is saved to:
  ```text
  gr8bookslite-backend/tmp/backups/company-subscription-renewal-<timestamp>.json
  ```
- **Local Host Guard**: The script asserts `localhost` / `127.0.0.1` via `assertLocalDatabase()` to prevent unauthorized runs against remote staging or production databases.
