# Add-on purchase and invitation emails to the company owner

## Why
The company owner (the person who pays) gets no email when a paid add-on is bought or when an
invitee accepts. Today purchases send nothing, existing-user acceptances send nothing, and
activation/decline emails go only to the inviter (or all admins when no inviter is recorded).

## Goals
- Owner = `Company.createdByUserId` (the same person billing already uses as `ownerUserId`), emailed at their account email.
- Recipient rule everywhere: **owner, plus the acting/inviting admin if it is a different person**. Deduplicate by email; never email the user who triggered the event about themselves.

## Non-goals
- No email for free add-ons (within plan allowance); no ₱0 billing records.
- No change to PayMongo receipts or the checkout billing email.
- No new settings/opt-outs.

## Emails
1. **Add-on purchased** (new). Sent after the transaction that claims a paid add-on payment
   (`claimAddOnPaymentAttempt`) commits, for added users (new and existing) and added branches/satellites.
   Content: item (Additional user / branch / satellite), company, amount, invoice number, billing period,
   who added it, link to Billing & Subscription. Recipients: owner + the paying admin if different.
2. **Invitation accepted**: reuse the existing "user activated" template.
   - New-user activation (`auth.service.ts` activation notice): recipients change from inviter-or-all-admins to owner + inviter.
   - Existing-user `acceptInvitation`: newly sends this email to owner + inviter.
3. **Invitation declined**: recipients change from inviter-or-all-admins to owner + inviter.

## Approach
Only one approach makes sense: follow the existing `AuthMailService` pattern (template builder in
`auth-mail.template.ts`, queued type, `send…`/`send…Now` pair) and add one shared helper that
resolves the "owner + actor" recipients. Emails stay fire-and-forget after commit (failure is logged and
never rolls back the payment or membership), matching the current invitation emails. Rejected: hooking
the PayMongo webhook (payment is applied there, but the add-on isn't used until the add succeeds) and
emailing the checkout billing email (that is a free-typed field).

## Left to the builder
Exact copy and layout (match existing templates), helper placement, test shape (unit tests for
recipient resolution and that each flow calls the mailer).
