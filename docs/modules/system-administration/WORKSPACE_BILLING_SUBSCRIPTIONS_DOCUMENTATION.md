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
   - **Branches**: Counts active `BRANCH` and `SATELLITE` units on the company and prices overages against the plan's `BRANCH` usage rule and volume discount tiers.
   - **Users**: Counts non-`REMOVED` company memberships and prices overages against the plan's `USER` usage rule and volume discount tiers.
   - Each extra unit above `freeCount` applies the highest matching `SubscriptionPlanDiscountTier` (`count >= thresholdCount`) and scales by the subscription's billing cycle multiplier (`MONTHLY = 1`, `QUARTERLY = 3`, `YEARLY = 12`).
3. **Renewal & Summary Calculation**:
   - Renewal state is `OVERDUE` (`daysUntil < 0`), `DUE_TODAY` (`daysUntil === 0`), `DUE_SOON` (`1 <= daysUntil <= 7`), or `SCHEDULED` (`daysUntil > 7` or `cancelAtPeriodEnd`).
   - `upcomingBillingInCents` sums `totalDueInCents` only for companies in `OVERDUE`, `DUE_TODAY`, or `DUE_SOON`.
   - `outstandingInCents` sums open invoice balances across all companies in scope.
