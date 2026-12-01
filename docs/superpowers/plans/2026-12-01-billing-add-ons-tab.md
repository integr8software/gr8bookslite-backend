# Billing Add-ons Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the admin Billing & Subscription page an **Add-ons** tab where each added branch, satellite, and user can be **Returned** (deactivated) and, when its add-on payment is known, **Refunded**. Older add-on payments that are not linked to a user or branch are listed separately so they can still be refunded.

**Architecture:**
- From now on, when an add-on payment is used, `claimAddOnPaymentAttempt` records which user or unit it paid for in the attempt's `metadata` (`addon_target_type`, `addon_target_id`).
- The billing mapper exposes `addOnPurpose` and `addOnTargetId` on each payment row.
- The frontend derives everything else from those two fields. It reuses the existing endpoints: `.../add-ons/units/:unitId/cancel`, `.../add-ons/users/:userId/cancel`, and `.../payments/:paymentAttemptId/refund`. It also reuses the existing `WorkspaceBillingRefundDialog`.
- There is no new endpoint and no migration.

**Tech Stack:** NestJS + Prisma (core domain), Jest; Next.js 16 / React 19, Orval client, TanStack Query.

**Spec:** No separate spec doc. These user decisions, made 2026-12-01, are binding:
- (a) Add a new 5th tab named "Add-ons", between Payments and Subscription. The Billable add-ons box moves out of Overview and into it.
- (b) Return and Refund are separate actions. Return is today's Cancel (deactivate now). Refund opens the existing refund dialog for that add-on's payment.
- (c) Add-ons created before this change are not linked to a payment. Their payments appear in an "Older add-on payments" list with Refund. Nothing is backfilled or guessed.
- This plan builds on `docs/superpowers/plans/2026-12-01-billing-refund-and-add-on-cancel.md`, which is already implemented on `feature/billing-refund-addon-cancel`.

**Branch:** Continue on `feature/billing-refund-addon-cancel` in both repos. That branch has not been merged yet.

## Global Constraints

- Permissions are unchanged. Refund is SUPER_ADMIN only (`canRefund`). Return follows the existing cancel rule (super admin, or the company ADMIN), enforced by the backend.
- Metadata values are strings: `addon_target_type` is `'USER'` or `'UNIT'`, and `addon_target_id` is the numeric id as a string.
- Only purposes `ADDITIONAL_USER`, `ADDITIONAL_BRANCH`, and `ADDITIONAL_SATELLITE` count as per-item add-on payments.
  - `RENEWAL_ADDON` covers all add-ons in one charge, so it is not per item. It stays refundable only from the Payments tab.
- UI copy (exact):
  - Tab label: `Add-ons`
  - Section titles: `Branches & Satellites`, `Users`, `Older add-on payments`
  - Row buttons: `Refund` and `Return`
  - Unlinked row status: `No add-on payment linked`
  - Return dialog title: `Return {name}?`, confirm label `Return`, pending label `Returning...`
  - Older-payments helper text: `Paid before add-ons were linked to a user or branch.`
- Backend verification: `pnpm test`, `pnpm typecheck`, and `pnpm lint:check` (corepack is unavailable, so use `pnpm` directly).
- Frontend verification: `pnpm lint`, `pnpm exec tsc --noEmit -p .`, and `pnpm build`. The frontend has no test runner.

## Review Focus

1. A user added to several companies at once gets one claimed attempt per company, all with the same `addon_target_id`. Each company's tab must show only its own payment, because the payments list is already scoped per company.
2. If one target has more than one linked PAID attempt (for example, a unit is returned and later re-created under the same id), the row shows the most recent PAID one. Older ones stay refundable from Payments.
3. A row whose linked payment is fully refunded shows its status, and its Refund button is hidden because `refundableAmount` is 0.
4. A failed create must roll the claim back. The claim now runs after the entity insert, inside the same transaction, so a claim conflict still aborts the create.
5. Refund dialog error handling: the open F1 defect means a 4xx error is shown as "status unknown". Task 3 fixes it, because the new tab is a second entry point into the same dialog.

---

### Task 1: Record the add-on target when a payment is claimed (backend)

**Files:**
- Modify: `src/core/billing/billing.service.ts:1216-1225` (`claimAddOnPaymentAttempt`)
- Modify: `src/core/workspace/users/workspace-users.service.ts:~130-150` (`create` transaction)
- Modify: `src/core/workspace/companies/workspace-companies.service.ts:~520-545` (unit create transaction)
- Test: `src/core/billing/billing.service.spec.ts:~437`, `src/core/workspace/users/workspace-users.service.spec.ts:~161`, `src/core/workspace/companies/workspace-companies.service.spec.ts:~227`

**Interfaces:**
- Produces: `claimAddOnPaymentAttempt(tx: Prisma.TransactionClient, paymentAttemptId: number, target: { type: 'USER' | 'UNIT'; id: number }): Promise<void>`

- [ ] **Step 1: Update the three failing expectations.**
  - In `billing.service.spec.ts`, call the claim with `{ type: 'UNIT', id: 9 }`. Assert that the `$executeRaw` template values include `'UNIT'` and `'9'`.
  - In `workspace-users.service.spec.ts`, expect `claimAddOnPaymentAttempt` to be called with `(ctx.tx, 77, { type: 'USER', id: <created user id from the tx.user.create mock> })`.
  - In `workspace-companies.service.spec.ts`, expect it to be called with `(prisma, 88, { type: 'UNIT', id: <created unit id from the companyUnit.create mock> })`.
- [ ] **Step 2: Run the three specs and watch them fail.**
  - Run `pnpm test -- billing.service.spec workspace-users.service.spec workspace-companies.service.spec`.
  - Expected: FAIL on the three changed expectations.
- [ ] **Step 3: Implement.**
  - Extend the `jsonb_build_object` in `claimAddOnPaymentAttempt` with `'addon_target_type', ${target.type}, 'addon_target_id', ${String(target.id)}`. Keep the `addon_consumed_at IS NULL` guard and the `ConflictException`.
  - In both callers, move the claim call so it runs after the `tx.user.create` / `tx.companyUnit.create` that produces the id, still inside the same `$transaction`.
  - Update the two "consumed with the create" comments.
- [ ] **Step 4: Run the specs again and the whole backend suite.**
  - Run the Step 2 command, then `pnpm test`.
  - Expected: PASS.
- [ ] **Step 5: Commit.** Use the message `feat(billing): link claimed add-on payments to the user or unit they bought`.

### Task 2: Expose add-on purpose and target on payment rows (backend)

**Files:**
- Modify: `src/core/workspace/billing-subscriptions/dto/workspace-billing-subscription-response.dto.ts:209-248` (`WorkspaceBillingPaymentItemResponseDto`)
- Modify: `src/core/workspace/billing-subscriptions/mappers/workspace-billing-subscription.mapper.ts:~502-545` (attempt rows) and `~560-575` (fallback invoice rows)
- Modify: `docs/modules/billing/refunds-and-add-on-cancellation.md` (add an "Add-ons tab" section)
- Modify: `openapi.json` (regenerated)
- Test: `src/core/workspace/billing-subscriptions/mappers/workspace-billing-subscription.mapper.spec.ts`

**Interfaces:**
- Consumes: the metadata keys from Task 1.
- Produces the following new fields on each payment item. The Orval generator turns them into `addOnPurpose` / `addOnTargetId` on the generated payment type.
  - `addOnPurpose: 'ADDITIONAL_USER' | 'ADDITIONAL_BRANCH' | 'ADDITIONAL_SATELLITE' | null`
  - `addOnTargetId: number | null`

- [ ] **Step 1: Write failing tests** in the mapper spec, using `buildRefundCompany`:
  - `it('exposes the add-on target of a linked add-on payment')`: the attempt has purpose `ADDITIONAL_USER` and `metadata: { addon_purpose: 'ADDITIONAL_USER', addon_consumed_at: '2026-06-01T00:00:00Z', addon_target_type: 'USER', addon_target_id: '42' }`. Expect `payments[0]` to match `{ addOnPurpose: 'ADDITIONAL_USER', addOnTargetId: 42 }`.
  - `it('leaves addOnTargetId null for an add-on payment claimed before linking')`: the metadata has no `addon_target_*` keys. Expect `{ addOnPurpose: 'ADDITIONAL_USER', addOnTargetId: null }`.
  - `it('does not treat renewal add-on charges as per-item add-ons')`: purpose `RENEWAL_ADDON`. Expect `{ addOnPurpose: null, addOnTargetId: null }`.
  - Extend `'paid-invoice fallback rows are not refundable'` to also expect `addOnPurpose: null` and `addOnTargetId: null`.
- [ ] **Step 2: Run** `pnpm test -- workspace-billing-subscription.mapper.spec`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add the two `@ApiProperty({ nullable: true, ... })` fields to the DTO. Give `addOnPurpose` an enum of exactly the three purposes.
  - In the mapper, add a small helper `readAddOnTarget(attempt): { addOnPurpose; addOnTargetId }`.
    - It returns a purpose only for the three per-item purposes.
    - It returns `addOnTargetId` as `Number(metadata.addon_target_id)` only when the metadata is a plain object and the value parses to a finite integer. Otherwise it returns `null`.
  - Fallback invoice rows return `null` for both fields.
- [ ] **Step 4: Run** the mapper spec, then `pnpm test`, `pnpm typecheck`, and `pnpm lint:check`. Expected: all pass.
- [ ] **Step 5: Regenerate and document.**
  - Run `pnpm run openapi:generate`.
  - In the module doc, add an "Add-ons tab" section covering the linking rule, the null-for-legacy behavior, and why `RENEWAL_ADDON` is excluded.
- [ ] **Step 6: Commit.** Use the message `feat(billing): expose add-on purpose and target on billing payments`.

### Task 3: Frontend data, types, and the refund error fix

**Files (all under `gr8bookslite-frontend/`):**
- Regenerate: `packages/src/shared/generated/api/**` (`pnpm api:generate`)
- Modify: `packages/src/platform/types/workspace/billing-and-subscription/WorkspaceBillingSubscriptionTypes.ts:3` (the tab union) and `:55-69` (`WorkspaceBillingPaymentRecord`)
- Modify: `packages/src/platform/data/workspace/billing-and-subscription/WorkspaceBillingSubscriptionData.ts:~244` (payment mapping)
- Modify: `packages/src/shared/utils/error.util.ts` (`isUnknownApiOutcome`)
- Modify: `packages/src/platform/hooks/workspace/billing-and-subscription/useWorkspaceBillingSubscriptionPage.ts:~345-368` (refund catch)

**Interfaces:**
- Produces:
  - `WorkspaceBillingCompanyTab = "overview" | "invoices" | "payments" | "add-ons" | "subscription"`
  - `WorkspaceBillingPaymentRecord.addOnPurpose: "ADDITIONAL_USER" | "ADDITIONAL_BRANCH" | "ADDITIONAL_SATELLITE" | null`
  - `WorkspaceBillingPaymentRecord.addOnTargetId: string | null` (stringified like the other ids)

- [ ] **Step 1: Regenerate the client.**
  - Run `pnpm api:generate`.
  - Check the drift memory: restore the 4 `WarehouseStock*ResponseDto` types if they drop, and revert any unrelated `canMonitorAll` churn.
- [ ] **Step 2: Add the type and data fields.**
  - Add the two type fields and map them: `addOnTargetId: payment.addOnTargetId == null ? null : String(payment.addOnTargetId)`.
  - Add `"add-ons"` to the tab union.
- [ ] **Step 3: Fix F1.**
  - Change `isUnknownApiOutcome` to read the status as `error instanceof ApiClientError ? error.status : axios.isAxiosError(error) ? error.response?.status : undefined`. `ApiClientError` comes from `shared/services/api/ApiClient.ts`.
  - In the hook's refund catch, a 4xx is rethrown so the dialog stays open and shows the message.
  - For an unknown outcome (5xx or no status), close the dialog and toast `error instanceof Error ? error.message : REFUND_UNKNOWN_MESSAGE`. Keep the `finally` invalidation.
- [ ] **Step 4: Run** `pnpm lint` and `pnpm exec tsc --noEmit -p .`. Expected: clean. Any type error must come only from places that build `WorkspaceBillingPaymentRecord` literals; fix those.
- [ ] **Step 5: Commit.** Use the message `feat(billing): map add-on payment links; fix refund 4xx handling`.

### Task 4: Add-ons tab UI

**Files (frontend):**
- Create: `packages/src/platform/ui/workspace/billing-and-subscription/WorkspaceBillingAddOnsTab.tsx`
- Modify: `packages/src/platform/ui/workspace/billing-and-subscription/WorkspaceBillingSubscriptionCompanyPage.tsx`
  - Add the tab to `tabs` (~226) and render it (~254-300).
  - Remove the "Billable add-ons" section, its `AppDialog`, `addOnToCancel` state, `adminCount`, `BillableAddOnList`, and the `onCancel*AddOn` props from `CompanyOverviewTab` (~465-565).

**Interfaces:**
- Consumes:
  - `WorkspaceBillingPaymentRecord.addOnPurpose/addOnTargetId` (Task 3).
  - Existing `account.billableUnits` and `account.members`.
  - Existing `canRefund`, `onRefundPayment(paymentId, input)`, `onCancelUnitAddOn(unitId)`, and `onCancelUserAddOn(userId)` props already passed into `ExpandedCompanyBilling`.
- Produces: `export function CompanyAddOnsTab(props: { account; payments: WorkspaceBillingPaymentRecord[]; canRefund: boolean; onRefundPayment; onCancelUnitAddOn; onCancelUserAddOn })`. Copy the prop types exactly from `ExpandedCompanyBillingProps`.

- [ ] **Step 1: Build `CompanyAddOnsTab`.**
  - Move `BillableAddOnList`, the Return `AppDialog`, and the last-admin `canCancel` rule out of Overview unchanged, except for the label changes below.
  - Find each row's payment with `payments.filter(p => p.addOnTargetId === row.id && p.addOnPurpose matches the row kind)`, sorted by `date` descending, taking the first PAID or REFUNDED one.
    - For a user row, the matching purpose is `ADDITIONAL_USER`.
    - For a unit row, it is `ADDITIONAL_BRANCH` or `ADDITIONAL_SATELLITE`.
  - What each row shows:
    - The detail line is either `Paid {formatWorkspaceBillingExactAmount(amount)} · {date}` (with `· Refunded {refundedAmount}` when `refundedAmount > 0`) or `No add-on payment linked`.
    - Show `Refund` only when `canRefund && payment && payment.refundableAmount > 0`. It opens `WorkspaceBillingRefundDialog` with that payment.
    - Show `Return` with the existing cancel visibility rule.
  - Below the two lists, add an "Older add-on payments" list. It shows payments with `addOnPurpose !== null && addOnTargetId === null` and status PAID or REFUNDED, with columns label, amount, date, status, and Refund under the same rule. Labels: `Additional user` / `Additional branch` / `Additional satellite`. Hide the whole section when it is empty.
  - Copy the refund-dialog open/close/submit wiring from `CompanyPaymentsTab` (~680-720). Do not write a second version of it.
- [ ] **Step 2: Wire the tab and clean up Overview.**
  - Add `{ id: "add-ons", label: "Add-ons", badge: account.billableUnits.length + account.members.length }` after Payments.
  - Render `CompanyAddOnsTab` when `activeTab === "add-ons"`.
  - Delete the moved code from Overview and stop passing the cancel props to it.
- [ ] **Step 3: Run** `pnpm lint`, `pnpm exec tsc --noEmit -p .`, and `pnpm build`. Expected: all clean, and no unused imports are left in `WorkspaceBillingSubscriptionCompanyPage.tsx`.
- [ ] **Step 4: Manual check (owner: user).** Run backend and frontend locally, then on a company:
  1. Open Add-ons and confirm both lists render.
  2. Add a user with a paid seat (PayMongo test mode). The row shows `Paid ₱… · date` and a Refund button. Refund part of it, and the detail line shows `Refunded`.
  3. Return a branch. It disappears and Payments is unchanged.
  4. An older user paid before this change appears under "Older add-on payments".
- [ ] **Step 5: Commit.** Use the message `feat(billing): add Add-ons tab with per-item Return and Refund`.
