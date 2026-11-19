# Master Add-Ons Documentation

Master Add-Ons (`src/core/master/add-ons/`) is the Super Admin catalog of everything charged on top of a company's plan and package:

1. **Usage add-ons** — Additional Branch, Additional Satellite and Additional User. Super Admin sets the per-unit monthly and yearly price here; companies pay it prorated when they add a unit and on every renewal for units above the plan's included count.
2. **Module add-ons** — bundles of modules with their own monthly and yearly price, granted to a company subscription.

## Persistence (`prisma/core/models/billing.prisma`)

- `AddOn` — `code` (unique), `name`, `description`, `status`/`isActive`, `usageMetric` (unique; `BRANCH`, `SATELLITE` or `USER` for the three usage add-ons, null for module add-ons). The usage rows (`USAGE_BRANCH`, `USAGE_SATELLITE`, `USAGE_USER`) are seeded INACTIVE with zero prices by migration `20261118120000_usage_add_on_pricing`.
- `AddOnPrice` — one row per `BillingCycle` (`MONTHLY`, `YEARLY`), `priceInCents`.
- `AddOnModule` — modules included in the add-on (`Module.id`).
- `CompanySubscriptionAddOn` — an add-on granted to a company subscription: `status` (`ACTIVE`/`CANCELED`), `billingCycle` and `priceInCents` snapshot taken at grant time.

## API (SUPER_ADMIN only, `v1/master/add-ons`)

| Endpoint | Behavior |
| --- | --- |
| `GET /` | `{ usageAddOns, addOns }`: the three usage add-ons and the module add-ons, same record shape (`usageMetric` tells them apart). |
| `POST /` | Creates an add-on. Requires monthly and yearly prices and at least one active module code. Unknown or inactive module codes are rejected. Code is generated from the name when omitted. |
| `PATCH /:addOnId` | Updates identity, prices and modules (prices and modules are replaced). For usage add-ons the code is fixed and `moduleCodes` is ignored. |
| `PATCH /:addOnId/status` | Activates or deactivates an add-on. |
| `POST /:addOnId/companies/:companyId` | Grants an active module add-on to the company's latest usable subscription. Idempotent while an ACTIVE grant exists. Usage add-ons are rejected (they are charged by count). |
| `DELETE /:addOnId/companies/:companyId` | Cancels the ACTIVE grant (`canceledAt` set, row kept). |

The module list in the form comes from the existing `GET /master/module-systems/modules` (grouped by `Module.system`).

## Business Rules

### Usage add-ons (Branch, Satellite, User)

1. **Price source.** When a usage add-on is ACTIVE, its price is the per-unit price for the company's billing cycle: the monthly price for MONTHLY, the yearly price for YEARLY (not monthly x 12), monthly x 3 for QUARTERLY. When it is INACTIVE, the plan's `SubscriptionPlanUsageRule.unitPriceInCents` x cycle multiplier is used (previous behavior). Resolved by `resolveUsageUnitCyclePriceInCents` in `billing-quote.util.ts`.
2. **Prorated purchase.** Adding a user/branch/satellite is always paid first: `unit cycle price x (1 - discount tier of the new unit) x remaining time / period length`, from payment to `nextBillingAt` (fallback `endsAt`), with the ₱20 minimum (`calculateProratedAddOnCharge`). Purposes: `ADDITIONAL_USER`, `ADDITIONAL_BRANCH`, `ADDITIONAL_SATELLITE`; a paid attempt can only create a unit of its own purpose.
3. **Renewal.** MANUAL renewals charge plan + extras in one checkout; AUTO renewals charge the extras to the saved card right after PayMongo's plan renewal (`RENEWAL_ADDON`, see `WORKSPACE_BILLING_SUBSCRIPTIONS_DOCUMENTATION.md`). Each unit above the plan's included count (`freeCount`) is billed at the same cycle price, less the plan's reduction tiers, on top of the plan (`calculateMetricAddOnQuote`). Included counts and reduction tiers stay on the plan.
4. **Satellites.** While `USAGE_SATELLITE` is INACTIVE, satellites keep the previous behavior: they count and are priced as branches (`ADDITIONAL_SATELLITE` quotes use the branch price). Once it is ACTIVE, satellites are counted separately against the plan's `SATELLITE` usage rule (included count 0 when the plan has none) and the Billing page shows a separate Satellites line.
5. Activating a usage add-on with a zero price makes that unit free; set the price before activating.

### Module add-ons

1. **Add-ons are always extra.** The plan price is never replaced; add-on prices are added to each monthly/yearly bill.
2. **Entitlement.** `EntitlementService` merges modules of ACTIVE grants of ACTIVE add-ons with the plan-system modules and de-duplicates by module id. Add-on modules that have no system sidebar entry appear through the sidebar builder's fallback items.
3. **Billing total.** Active grants are priced per billing cycle and included in `pricing.addOnTotalInCents`/`totalDueInCents` and returned as `moduleAddOns[]` (see `WORKSPACE_BILLING_SUBSCRIPTIONS_DOCUMENTATION.md`). A manual renewal checkout charges the same total.
4. **Price snapshot.** A grant keeps the price of its billing cycle at grant time; if the subscription cycle changes, the add-on's current price for the new cycle is used.

## Not covered yet

- Company-facing purchase UI and mid-cycle proration of a **module** add-on (charged from the next renewal for now). Usage add-ons are already prorated.
- A Super Admin screen to grant/revoke add-ons per company: grants are API-only.
