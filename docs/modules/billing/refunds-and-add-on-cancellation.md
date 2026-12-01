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
- Event names and payload shapes were not verified against live PayMongo docs when this was written. Confirm them against a real webhook delivery before relying on them.

## Response fields

Per payment: `refundedInCents`, `refundableInCents` (always 0 for paid-invoice fallback rows, whose id is an invoice id), and status `REFUNDED`. Per company: `billableUnits` (active branches and satellites) and `members` (non-removed members with role). Root: `canRefund` (true for SUPER_ADMIN).
