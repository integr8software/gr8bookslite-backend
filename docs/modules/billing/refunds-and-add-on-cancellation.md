# Billing refunds and add-on cancellation

Super admins refund PayMongo payments from Workspace Billing. Company admins (and super admins) cancel per-user and per-branch add-ons. Source: `src/core/billing/services/billing-refund.service.ts`, `src/core/billing/services/paymongo-webhook.service.ts`, and `src/core/workspace/billing-subscriptions/`. Model: `BillingRefund` in `prisma/core/models/billing.prisma`.

## Endpoints

All live under `/api/v1/workspace/billing-subscriptions` and return the refreshed company billing item.

- `POST /:companyId/payments/:paymentAttemptId/refund` with `{ amountInCents, reason, notes? }`. SUPER_ADMIN only. `reason` is `DUPLICATE`, `FRAUDULENT`, `REQUESTED_BY_CUSTOMER` or `OTHERS`; `notes` is at most 255 characters.
- `POST /:companyId/add-ons/units/:unitId/cancel` deactivates a branch or satellite (`isActive = false`). Head office cannot be cancelled.
- `POST /:companyId/add-ons/users/:userId/cancel` sets the membership to `REMOVED` and writes an audit log.

Both cancel routes require the caller to be a SUPER_ADMIN or an active ADMIN of that company.

## Refund rules

- Only a `PAID` payment attempt can be refunded, and it must belong to the company in the URL (404 otherwise).
- The refundable balance is `amountInCents` minus every refund on the payment that is not `FAILED`. PENDING refunds reserve their amount, so concurrent requests cannot over-refund. The reservation is made under a row lock (`SELECT ... FOR UPDATE` on the payment attempt) and committed before PayMongo is called; the lock is never held across the network call.
- Partial refunds are allowed. A payment whose refunds cover the full amount reports status `REFUNDED`.
- The refund metadata sent to PayMongo carries `billing_refund_id` and `company_id`.
- **Only a PayMongo 4xx marks a refund FAILED** (releasing the balance). A 5xx, network failure or unknown error leaves it PENDING with the balance reserved, because PayMongo may have processed it. The webhook settles it later, and the caller gets a 500 saying the status is unknown. Failing to look up the PayMongo payment id before any refund is sent also releases the balance.
- **SUCCEEDED and FAILED are final.** Late or out-of-order webhooks never overwrite them; only PENDING rows change status.
- A refund never changes access (subscription status, entitlements, add-ons, members). Super admins handle that separately.
- A cancellation never triggers a refund. Add-on cancel is immediate and usage-based: the unit or member stops counting toward billed usage from the next renewal calculation, and no money moves.

## Last-admin protection

Cancelling a user add-on for an ADMIN returns 400 (`Cannot remove the last company admin.`) when no other non-removed ADMIN exists in the company.

## Webhook

`POST` PayMongo webhooks go through `PaymongoWebhookService.handleWebhook`, which verifies the `Paymongo-Signature` HMAC (`verifySignature`, with the timestamp tolerance check) before any event is processed. Refund handling runs after that, so the `billing_refund_id` metadata fallback only ever sees authenticated payloads.

- Events `payment.refunded` and `payment.refund.updated` call `BillingRefundService.applyProviderRefundUpdate`.
- The event resource may be a refund, or a payment carrying `attributes.refunds[]`; each refund in the list is applied.
- A local row matches by `externalRefundId`, falling back to the `billing_refund_id` metadata. The event is stored `IGNORED` when nothing matches.
- The event names are documented by PayMongo (https://docs.paymongo.com/docs/webhooks). The payload shape is still unverified: whether refund `metadata` is echoed back and the exact `refunds[]` shape stay unconfirmed until a live test-mode delivery proves them.

### Deployment step: enable refund events on the webhook

Refunds never settle unless the PayMongo webhook is subscribed to refund events. Webhook events are enabled manually in the PayMongo dashboard, not through code or migrations. In every environment (staging and production), enable `payment.refunded` and `payment.refund.updated` on the webhook that points at `/api/v1/webhooks/paymongo`. For the webhook URL and the existing readiness checks, see `docs/integrations/paymongo/paymongo-manual-payment-vps-staging-readiness-audit.md`.

Then verify in PayMongo test mode before enabling the feature for real payments:

1. Do a full refund, a partial refund, and a refund on an intent-only attempt (a payment with no payment id of its own).
2. Confirm each `BillingRefund` row goes from `PENDING` to `SUCCEEDED` once the webhook arrives.
3. Check that the delivered payload matches the assumptions above (refund `metadata` echoed, `refunds[]` shape) and correct the matching code and this doc if it does not.

### Stuck PENDING refunds

A PENDING refund holds its balance until the webhook settles it, so a missed or unsubscribed event leaves the balance locked. There is currently no admin UI to resolve a stuck PENDING row; it needs a manual DB fix after checking the refund in the PayMongo dashboard. Follow-up work: add an admin tool to reconcile or resolve stuck PENDING refunds.

## Response fields

Per payment: `refundedInCents`, `refundableInCents` (always 0 for paid-invoice fallback rows, whose id is an invoice id), and status `REFUNDED`. Per company: `billableUnits` (active branches and satellites) and `members` (non-removed members with role). Root: `canRefund` (true for SUPER_ADMIN).
