# Workspace Billing & Subscriptions Documentation

Workspace Billing & Subscriptions (`src/core/workspace/billing-subscriptions/`) exposes company-level subscription billing, add-on usage pricing, renewal status, payment methods, and summary metrics for the Workspace Billing & Subscription module.

## Persistence and API

Reads from the Core Prisma schema (`prisma/core/models/billing.prisma` and `prisma/core/models/company.prisma`):

- `Company` — Company profile, status, active branch/satellite unit counts (`BRANCH` + `SATELLITE`), and active membership counts (non-`REMOVED`).
- `CompanySubscription` — Latest company subscription (`billingCycle`, `billingMode`, `status`, `startsAt`, `nextBillingAt`, `endsAt`, `trialEndsAt`, `cancelAtPeriodEnd`, `externalPaymentMethodId`).
- `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanUsageRule`, `SubscriptionPlanDiscountTier` — Base pricing, included free unit counts, per-unit add-on rates, and progressive volume reduction tiers.
- `SubscriptionInvoice` — All subscription invoices (`OPEN`, `PAID`, `VOID`, `EXPIRED`, `UNCOLLECTIBLE`) used to compute outstanding balances and populate the company Invoices tab.
- `BillingPaymentAttempt` — Manual and automatic payment attempts used to populate the company Payments tab and resolve the latest payment method display (e.g., `GCash (Hosted checkout)`).
- `BillingPaymentMethod` — Saved payment methods attached to the subscription or company.
- `CompanySubscriptionAddOn`, `AddOn`, `AddOnPrice` — Module add-ons granted to the subscription (see `MASTER_ADD_ONS_DOCUMENTATION.md`); active grants are priced as extra lines in the company total.

JWT-protected version 1 API under `/workspace/billing-subscriptions`:

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | `workspace-billing-subscriptions.service.ts` and `workspace-billing-subscription-response.dto.ts`. Returns `summary`, `companies`, and deduplicated `paymentMethods`. `SUPER_ADMIN` receives all companies; other users receive companies where they hold a non-`REMOVED` membership. |
| `PATCH /:companyId/payment-method` | Updates a company subscription's `billingMode` (`AUTO` or `MANUAL`), upserts/sets the default `BillingPaymentMethod` when `AUTO`, and returns the updated `WorkspaceBillingCompanySubscriptionItemResponseDto`. |
| `DELETE /:companyId/payment-method` | Unlinks the default payment method from the company subscription and switches `billingMode` to `MANUAL`. |
| `POST /:companyId/renew` | Renews an `AUTO` company subscription using its attached payment method, advancing `currentPeriodStartAt`, `nextBillingAt`, and `endsAt`. |
| `POST /:companyId/cancel` | Schedules subscription cancellation at period end (`cancelAtPeriodEnd = true`) and switches `billingMode` to `MANUAL`. |
| `POST /:companyId/reactivate` | Clears `cancelAtPeriodEnd` on a company subscription scheduled for cancellation. |

## Business Rules

1. **Effective Subscription Status**: Resolved via `resolveEffectiveSubscriptionStatus` (`ACTIVE`, `TRIALING`, `PAST_DUE`, `INCOMPLETE`, `UNPAID`, `INCOMPLETE_CANCELED`, `EXPIRED`, `CANCELED`), with company status fallback when a company has no subscription record yet.
2. **Company-Level Usage & Add-On Pricing**:
   - **Branches**: Counts active `BRANCH` and `SATELLITE` units on the company and prices overages against the plan's `BRANCH` usage rule and volume discount tiers. Satellites always share the Branch add-on (`satelliteCount` in the response is informational).
   - **Unit price**: an ACTIVE usage add-on in Super Admin Add-Ons (`MASTER_ADD_ONS_DOCUMENTATION.md`) sets the per-unit price for the billing cycle (its monthly or yearly price); otherwise the plan's monthly unit price x cycle multiplier applies.
   - **Users**: Counts non-`REMOVED` company memberships and prices overages against the plan's `USER` usage rule and volume discount tiers.
   - **Module add-ons**: each ACTIVE `CompanySubscriptionAddOn` adds its price for the billing cycle (the granted snapshot while the cycle is unchanged, otherwise the add-on's current cycle price; QUARTERLY = monthly x 3). They are returned as `moduleAddOns[]` and included in `addOnTotalInCents`, `subtotalInCents` and `totalDueInCents`.
   - Each extra unit above `freeCount` applies the highest matching `SubscriptionPlanDiscountTier` (`count >= thresholdCount`) and scales by the subscription's billing cycle multiplier (`MONTHLY = 1`, `QUARTERLY = 3`, `YEARLY = 12`).
3. **Renewal & Summary Calculation**:
   - Renewal state is `OVERDUE` (`daysUntil < 0`), `DUE_TODAY` (`daysUntil === 0`), `DUE_SOON` (`1 <= daysUntil <= 7`), or `SCHEDULED` (`daysUntil > 7` or `cancelAtPeriodEnd`).
   - `upcomingBillingInCents` sums `totalDueInCents` only for companies in `OVERDUE`, `DUE_TODAY`, or `DUE_SOON`.
   - `outstandingInCents` sums open invoice balances across all companies in scope.
   - A manual `RENEWAL` checkout (`POST /billing/checkout-sessions`) charges the plan price **plus** the company's usage and module add-ons for the chosen cycle (`calculateRenewalAddOnsInCents`), so it matches `totalDueInCents`. Onboarding, trial and additional-company checkouts are unchanged.
4. **Prorated Add-On Checkout (Add User / Add Branch)**:
   - Purchases are blocked (`403` `ADDON_UNAVAILABLE`) while the matching usage add-on is INACTIVE; existing units are unaffected.
   - Adding a workspace user (`POST /workspace/users`) or a branch/satellite (`POST /workspace/companies/:companyId/units`) is **always paid first**, even inside the plan's `freeCount`; a plan with no unit price for that metric stays free. The create call must carry the paid attempt (`addOnPayments[]` for users, one per company; `paymentAttemptId` for units). Without it the API returns `402` with code `ADDON_PAYMENT_REQUIRED`.
   - The payment method follows the company's billing mode. `MANUAL` (or `AUTO` without a stored card) pays through a PayMongo manual checkout (`ADDITIONAL_USER` / `ADDITIONAL_BRANCH` / `ADDITIONAL_SATELLITE` purposes). `AUTO` charges the saved card through `POST /billing/add-on-charge` (PayMongo payment intent; returns `PAID`, a 3-D Secure `REDIRECT`, or `FAILED`, after which the UI offers the checkout instead).
   - The charge is for **one additional unit**, from the payment time to the end of the current billing period (`nextBillingAt`, falling back to `endsAt`): `unit cycle price (less the discount tier of the new unit) x (remaining time / period length)`. The unit cycle price is the Add-Ons monthly or yearly price when that usage add-on is ACTIVE, else the plan's monthly unit price x billing-cycle multiplier.
   - Satellites are added with purpose `ADDITIONAL_SATELLITE` (`POST /workspace/companies/:companyId/units` with `type: SATELLITE`); branches keep `ADDITIONAL_BRANCH`.
   - Only `ACTIVE` / `TRIALING` subscriptions are charged; other states keep their existing validation. A positive prorated amount is raised to `MinimumAddOnChargeInCents` (assumed PayMongo minimum, verify).
   - `POST /billing/add-on-quote` also returns `noChargeReason` (why nothing is charged) and `unusedPaymentAttemptId` (a confirmed, unused add-on payment by the same user in the last 24 hours, e.g. when the save failed after paying). The UI reuses that attempt instead of charging again.
   - Paid add-on invoices are listed under Invoices and Payments but never define the subscription period, status or next billing date on the Billing page.
   - `POST /billing/add-on-quote` returns the quote (`requiresPayment`, `amountInCents`, period and days, `billingMode`, saved `paymentMethod`) shown in the form's payment section.
   - Paying an add-on does **not** reset the subscription period or invoice period dates (`applyPaidAttempt` skips them for these purposes). The new unit is picked up by the normal add-on quote at the next renewal.
   - A paid attempt is single-use: it is claimed (`metadata.addon_consumed_at`) in the same transaction that creates the user/unit, and must belong to the paying user, the same company and the same purpose.
   - **AUTO (saved-card) renewals** (approved approach, 2026-11-18): PayMongo bills only the plan amount. When its `subscription.invoice.paid` webhook arrives, `BillingService.chargeRenewalAddOns` invoices the company's usage extras and module add-ons as one `RENEWAL_ADDON` invoice (once per renewal period, keyed by `periodStartAt`; never reuses an older open one; never moves subscription dates) and tries the saved card off-session. PayMongo documents off-session saved-card charges only through Subscriptions and refuses to re-attach an already used payment method, so expect the card attempt to fail in production; the invoice then stays OPEN, is returned as `openAddOnDueInCents`, and the company pays it with **Pay add-ons** on the Billing page (`POST /billing/checkout-sessions` with `purpose: RENEWAL_ADDON`, which checks out exactly that open invoice). Payment intent metadata must be strings (`toPaymentIntentMetadata`).
- Not covered yet: mid-cycle proration and checkout when a module add-on is granted. The add-on is billed at the full cycle price from the next renewal.
- Not covered yet: adding company memberships to an existing user through `PATCH /workspace/users/:userId` is not charged. It is only blocked (`403` `ADDON_UNAVAILABLE`) while the User add-on is INACTIVE.
