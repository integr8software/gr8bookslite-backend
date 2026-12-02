# Billing return and refund

Company admins ask to return a paid item (a user seat, a branch or satellite, or the company subscription). A super admin reviews the request, refunds the payment through PayMongo and the item is then removed. Workspace Billing & Subscription no longer refunds payments or cancels add-ons itself. Source: `src/core/workspace/return-and-refund/` (company-admin side), `src/core/master/refund-requests/` (super-admin review), `src/core/billing/services/billing-refund.service.ts`, `src/core/billing/services/paymongo-webhook.service.ts`. Models: `BillingReturnRequest` and `BillingRefund` in `prisma/core/models/billing.prisma`.

## Endpoints

Company admin (`/api/v1/workspace/return-and-refund`). Only active ADMIN members of the company can use them; super admins get 403 on writes.

- `GET /` returns `{ requests, returnableItems }` for every company the caller administers. `returnableItems` are paid payments that can still be returned, each with a suggested refund amount and the selectable targets.
- `POST /` with `{ paymentAttemptId, targetType, targetUserId?, targetUnitId?, reason, notes? }` files a request. `targetType` is `USER`, `BRANCH`, `SATELLITE` or `SUBSCRIPTION`. `reason` is a refund reason (`DUPLICATE`, `FRAUDULENT`, `REQUESTED_BY_CUSTOMER` or `OTHERS`); `notes` is at most 255 characters.
- `POST /:requestId/cancel` withdraws a request that is still `PENDING_REVIEW`.

Super admin (`/api/v1/master/refund-requests`, `SUPER_ADMIN` only).

- `GET /?status=` lists requests (newest first, at most 500), optionally filtered by status.
- `POST /:requestId/approve` with `{ amountInCents, reviewNotes? }`.
- `POST /:requestId/reject` with `{ reviewNotes }` (required).
- `POST /:requestId/retry-refund` re-sends the refund of an `APPROVED` request whose refund is `FAILED` (see [Retry a failed refund](#retry-a-failed-refund)).

## Request lifecycle

Statuses: `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `CANCELED`.

1. A company admin files a request. It is created `PENDING_REVIEW` with a suggested amount; nothing is removed or refunded yet.
2. The item stays active until approval. Rejection and withdrawal change nothing about the item or the money.
3. The company admin may withdraw while the request is `PENDING_REVIEW` and no reviewer has claimed it (400 `Only pending return requests can be withdrawn.` otherwise).
4. A super admin acts on a request. Approve and reject first claim it atomically (`reviewedAt` is set only while it is `PENDING_REVIEW`), so two reviewers, or a reviewer and a withdrawal, cannot both act (400 `This request is no longer pending review.`).

### Approval order

1. Claim the request.
2. Re-check the billing period with the same rule as filing (the payment must still be in the current period; see Return rules), then re-validate the target (`BillingReturnTargetService.assertReturnable`). If either fails, the claim is released and the error (400 `This payment is outside the current billing period.`, or the target error) is returned before any money moves.
3. Call `BillingRefundService.refundPayment` with the approved amount. Its `onReserved` hook links the reserved refund to the request and flips it to `APPROVED` with `approvedAmountInCents`, before PayMongo is called.
4. Settle by refund status. A definite failure (a 4xx, or the linked refund is `FAILED`) releases the claim and returns the request to `PENDING_REVIEW`. An unknown outcome (500, refund still `PENDING`) continues like a success, and the webhook settles the refund later.
5. Re-check the target and remove it. If removal fails the refund has already been issued, so the call returns 500 `Refund issued but the item could not be removed; remove it manually.`
6. Write an audit log entry.

Approval removes the target: a member seat becomes `REMOVED`, a branch or satellite is deactivated, and a subscription is ended immediately (`CANCELED`, `endsAt = now`, auto-renew off, manual billing). The last company admin cannot be removed (400 `Cannot remove the last company admin.`) and head office cannot be returned.

## Return rules

- One open request per target, and at most one `PENDING_REVIEW` or `APPROVED` request per payment (409 otherwise).
- Only a `PAID` payment with a refundable balance can be returned, and the payment must match the selected item type.
- Add-on payments (`ADDITIONAL_USER`, `ADDITIONAL_BRANCH`, `ADDITIONAL_SATELLITE`) are returnable only within the current subscription period. Subscription payments (`ONBOARDING`, `RENEWAL`) only for the current subscription while its `periodEndAt` has not passed.
- `ADDITIONAL_COMPANY` and `RENEWAL_ADDON` payments are not returnable.
- For `PENDING_REVIEW` requests, both list endpoints recompute the suggested amount live on every read (other statuses show the value stored when the request was filed), so the reviewer never pre-fills a stale amount.
- Suggested amount = `round(amount x remaining / total)` clamped to `[0, refundable]`, where `remaining` runs from now (or the period start, if later) to the period end and `total` is the whole period (`src/core/workspace/return-and-refund/utils/return-proration.util.ts`). With no period the suggestion is the refundable balance. A super admin may approve a different amount up to the refundable balance.
- An unknown company or non-member gets 404, so other companies' records are not revealed.

## Refund rules

- Only a `PAID` payment attempt can be refunded, and it must belong to the company in the URL (404 otherwise).
- The refundable balance is `amountInCents` minus every refund on the payment that is not `FAILED`. PENDING refunds reserve their amount, so concurrent requests cannot over-refund. The reservation is made under a row lock (`SELECT ... FOR UPDATE` on the payment attempt) and committed before PayMongo is called; the lock is never held across the network call.
- Partial refunds are allowed. A payment whose refunds cover the full amount reports status `REFUNDED`.
- The refund metadata sent to PayMongo carries `billing_refund_id` and `company_id`.
- **Only a PayMongo 4xx marks a refund FAILED** (releasing the balance). A 5xx, network failure or unknown error leaves it PENDING with the balance reserved, because PayMongo may have processed it. The webhook settles it later, and the caller gets a 500 saying the status is unknown. Failing to look up the PayMongo payment id before any refund is sent also releases the balance.
- **SUCCEEDED and FAILED are final.** Late or out-of-order webhooks never overwrite them; only PENDING rows change status.
- A refund by itself never changes access. Removing the returned item is done by the approval step of a return request, not by `BillingRefundService`.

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

### Retry a failed refund

After an unknown outcome the request is `APPROVED` and the item is already removed, but the refund can later turn `FAILED` through the webhook. A super admin then uses `POST /api/v1/master/refund-requests/:requestId/retry-refund` (the "Retry refund" action on the Master Refund Requests page).

- Allowed only when the request is `APPROVED` and its linked refund is `FAILED`; anything else returns 400 `Only approved requests with a failed refund can be retried.`
- The retry claims the request atomically by unlinking the failed refund (`billingRefundId` set to NULL where it still points at the failed refund), so a concurrent retry gets the same 400.
- It refunds `approvedAmountInCents` again with the request's reason and review notes. The new refund is linked as soon as it is reserved. The item is never removed again.
- A failure before reservation re-links the old FAILED refund. A 4xx after reservation leaves the new (FAILED) refund linked, so the request can be retried again. An unknown outcome (500, new refund still `PENDING`) returns 200 with `refundStatus: PENDING`.
- If the process crashes between the claim and the reservation, the request is left `APPROVED` with no linked refund. Check PayMongo and `billing_refunds` for the payment, then set `billing_refund_id` back to the failed refund's id.

The workspace page shows "Refund failed — INTEGR8 will retry" next to such a request.

### Stuck claim

A crash during approval (after the claim, before the refund is linked) leaves a request `PENDING_REVIEW` with `reviewed_at` set. Workspace withdrawal and other reviewers then see it as claimed. To reset it:

1. Check the PayMongo dashboard and `billing_refunds` (by `billing_payment_attempt_id`) for a refund created by this approval. If one exists and is `PENDING` or `SUCCEEDED`, do not reset; link it instead (`status = 'APPROVED'`, `billing_refund_id`, `approved_amount_in_cents`) and remove the item manually.
2. If there is no such refund (or it is `FAILED`), set `reviewed_at` and `reviewed_by_user_id` to NULL on the request. It can then be reviewed again.

### Stuck PENDING refunds

A PENDING refund holds its balance until the webhook settles it, so a missed or unsubscribed event leaves the balance locked. There is currently no admin UI to resolve a stuck PENDING row; it needs a manual DB fix after checking the refund in the PayMongo dashboard. Follow-up work: add an admin tool to reconcile or resolve stuck PENDING refunds.

## Response fields

Workspace Billing & Subscription (`GET /api/v1/workspace/billing-subscriptions`) reports per payment: `refundedInCents`, `refundableInCents` (always 0 for paid-invoice fallback rows, whose id is an invoice id), and status `REFUNDED`. It no longer exposes `canRefund`, `billableUnits` or `members`, and the refund and add-on cancel routes were removed.

## Add-on cancellation (end of cycle)

A company admin (or super admin) can schedule an add-on to end with the current billing cycle from Workspace › Billing & Subscription › [company] › Subscription. No refund is issued; Return & Refund stays the money path. This is not the removed immediate add-on cancel.

Endpoints (each returns the refreshed company billing item):

- `POST /api/v1/workspace/billing-subscriptions/:companyId/add-ons/users/:userId/cancel` and `.../undo-cancel`
- `POST /api/v1/workspace/billing-subscriptions/:companyId/add-ons/units/:unitId/cancel` and `.../undo-cancel`
- `POST /api/v1/workspace/billing-subscriptions/:companyId/add-ons/modules/:grantId/cancel` and `.../undo-cancel` (`grantId` = `CompanySubscriptionAddOn.id`)

Rules:

- Scheduling sets `cancel_at_period_end` on the `Membership`, `CompanyUnit` or `CompanySubscriptionAddOn`. The item stays ACTIVE, so access, entitlements and add-on purchase proration are unchanged until it is removed.
- 404 for an item of another company or one already removed (so an undo after the cycle rolled over is a 404, never a resurrection). 400 `Head office cannot be cancelled.` 400 `Cannot remove the last company admin.` when no other ACTIVE admin that is not itself scheduled remains. The Return & Refund last-admin check also ignores scheduled admins.
- Renewal amounts leave scheduled items out from the moment they are scheduled: the Billing page next-renewal total (`pricing`, `addOns`, `moduleAddOns`), the manual RENEWAL checkout and the AUTO `RENEWAL_ADDON` charge all use the same exclusion. `userCount`/`branchCount` still report current counts.
- Removal happens when the next period starts, not on a fixed date: when a renewal payment is applied (a paid non-add-on attempt in `BillingPaymentApplicationService`, same transaction), when a PayMongo `subscription.invoice.*` paid event arrives for the current or a later period (after the `RENEWAL_ADDON` charge), or on `POST :companyId/renew` once the current period has ended (same transaction as the period update). A manual renewal paid early starts the new period at payment time, so removal can happen before `addOnsEndAt`. An AUTO renew before the period ends only extends the period; the paid invoice for the new period applies the removals. Seats become `REMOVED`, units `is_active = false`, grants `CANCELED` with `canceled_at`; flags are cleared and each removal is audit-logged. Add-on payments never apply removals.
- Removing a member through Return & Refund, or deactivating a unit, clears its flag so a later reactivation is not removed at renewal.
- The response adds `cancellableAddOns { users, units, modules }` and `addOnsEndAt` (the subscription `nextBillingAt`, the due date of the next renewal). In `GET /workspace/billing-subscriptions`, `cancellableAddOns` is filled only for companies the caller can manage billing for (super admin, or a non-removed ADMIN of that company); other members get empty lists, so member emails are not exposed.
