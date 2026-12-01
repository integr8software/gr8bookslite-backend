# Admin Billing: Refunds and Add-on Cancellation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Workspace Billing & Subscription admin screens, let admins refund PayMongo payments (company subscription payments and user/branch/satellite add-on payments), and cancel individual user and branch/satellite add-ons. Company-level cancellation already exists.

**Architecture:** The new `BillingRefund` core table records each refund against a `BillingPaymentAttempt`. `BillingRefundService` (core billing module) reserves the refund amount under a row lock, calls PayMongo `POST /refunds`, and stores the result. A PayMongo webhook updates the refund's final status. Add-on cancellation reuses how billing already works: users and branches are billed by usage counts, so cancelling one deactivates it (unit `isActive=false`, or membership `REMOVED`) and the next renewal stops charging for it. Refunds stay independent of cancellation: a refund never changes access, and a cancellation never refunds.

**Tech Stack:** NestJS, Prisma (core domain), PayMongo REST, Jest. Next.js 16 / React 19, TanStack Query, Orval.

**Spec:** The decisions confirmed by the user on 2026-12-01 (listed under Global Constraints). Existing behavior: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/` (admin cancel = `cancelAtPeriodEnd`), `src/core/billing/services/billing-payment-application.service.ts` (add-on payments are usage-based and prorated; claimed via `claimAddOnPaymentAttempt`, not linked to a specific unit or user).

## Global Constraints

- Refunds go through PayMongo for real: `POST /refunds` with `payment_id` (`pay_...`), `amount` in centavos, `reason` ∈ `duplicate | fraudulent | requested_by_customer | others`, and optional `notes`.
- Full or partial refunds are allowed. Several partial refunds are allowed per payment. The sum of non-FAILED refunds must never exceed `attempt.amountInCents`.
- Only `AppRole.SUPER_ADMIN` can refund (`ForbiddenException('Only super admins can issue refunds.')` otherwise).
- Add-on cancel takes effect immediately and stops billing. Permission is the same as today's company cancel: super admin, or company `MembershipRole.ADMIN` (`assertCanManageCompanyBilling`).
- Only `BillingPaymentAttemptStatus.PAID` attempts belonging to the route's `companyId` are refundable.
- A refund does not change subscription status, invoice status, or company access. A cancellation does not trigger a refund.
- Migrations are hand-written SQL at `prisma/core/migrations/<timestamp>_<name>/migration.sql`. `db:migrate:core:local` does not accept `--name`. Local DB only.
- The Books client is not involved. Everything here is in the Core domain (`CorePrismaService`).
- Frontend: the shared `REFUNDED` status already exists in `WorkspaceBillingRecordStatus`; use it for fully refunded payments. Partially refunded payments stay `PAID` and show the refunded amount.

## Review Focus

1. **Double-click or concurrent refunds**: two requests for the remaining balance must not both reach PayMongo. Reserve under `SELECT ... FOR UPDATE` (Task 2 test `rejects a second refund that would exceed the remaining balance`).
2. **PayMongo rejects the refund** (too old, already refunded at provider): the reserved row must become `FAILED` and must not block a retry. The admin sees PayMongo's message as a 400 (Task 2 test `marks refund FAILED and frees the balance when PayMongo errors`).
3. **Attempt has only a payment intent id** (checkout or intent flow without `externalPaymentId`): resolve `pay_...` from the intent. With no payment, return a clear 400 instead of a 500 (Task 2 tests).
4. **Cancelling the last company admin user** locks everyone out of company billing. Block it (Task 3 test `refuses to remove the last active admin`).
5. **Cancelling a unit or user from another company via a forged id** must return 404 (Task 3 tests `rejects a unit from another company`, `rejects a user without membership in the company`).

---

### Task 1: `BillingRefund` schema, migration, and PayMongo client call

**Files:**
- Modify: `gr8bookslite-backend/prisma/core/models/billing.prisma` (new model and enums, back-relations on `BillingPaymentAttempt`)
- Modify: `gr8bookslite-backend/prisma/core/models/company.prisma` (back-relation `billingRefunds BillingRefund[]` on `Company`)
- Create: `gr8bookslite-backend/prisma/core/migrations/20261201090000_add_billing_refunds/migration.sql`
- Modify: `gr8bookslite-backend/src/core/billing/services/paymongo.service.ts`
- Test: `gr8bookslite-backend/src/core/billing/services/paymongo.service.spec.ts`

**Interfaces:**
- Produces:
  - `enum BillingRefundStatus { PENDING SUCCEEDED FAILED }`
  - `enum BillingRefundReason { DUPLICATE FRAUDULENT REQUESTED_BY_CUSTOMER OTHERS }`
  - `model BillingRefund { id Int @id; companyId Int; billingPaymentAttemptId Int; requestedByUserId Int?; billingProvider BillingProvider @default(PAYMONGO); externalRefundId String? @unique; amountInCents Int; currency String @default("PHP"); reason BillingRefundReason; notes String?; status BillingRefundStatus @default(PENDING); failureMessage String?; rawProviderPayload Json?; createdAt; updatedAt }`, mapped to `billing_refunds` with snake_case columns, FK to `billing_payment_attempts` (`onDelete: Restrict`) and `companies` (`onDelete: Cascade`), `@@index([billingPaymentAttemptId])`, `@@index([companyId])`. Relation names: `BillingPaymentAttempt.refunds`, `Company.billingRefunds`, `BillingRefund.paymentAttempt`, `BillingRefund.company`.
  - `PaymongoService.createRefund(input: { paymentId: string; amountInCents: number; reason: 'duplicate' | 'fraudulent' | 'requested_by_customer' | 'others'; notes?: string; metadata?: PaymongoMetadata }): Promise<Record<string, unknown> | null>`

- [ ] **Step 1: Write the failing test.** In `paymongo.service.spec.ts`, follow the file's existing `fetch` mock pattern and add `it('createRefund posts amount, payment_id and reason to /refunds')`. Assert the URL ends with `/refunds`, the method is `POST`, and the body is `{ data: { attributes: { amount: 5000, payment_id: 'pay_123', reason: 'requested_by_customer', notes: 'dup seat' } } }`. Add metadata only when it is given, using `toPaymentIntentMetadata`.
- [ ] **Step 2: Run it and confirm it fails.** Run `corepack pnpm test -- src/core/billing/services/paymongo.service.spec.ts -t createRefund`. Expected: FAIL, `createRefund is not a function`.
- [ ] **Step 3: Implement `createRefund`** using `this.request('POST', '/refunds', ...)`.
- [ ] **Step 4: Add the schema and hand-written migration SQL.** Follow the naming in the init migration (`billing_refunds_pkey`, `billing_refunds_external_refund_id_key`, `billing_refunds_billing_payment_attempt_id_idx`, `billing_refunds_company_id_idx`, `billing_refunds_billing_payment_attempt_id_fkey`, `billing_refunds_company_id_fkey`, and `CREATE TYPE "BillingRefundStatus"` / `"BillingRefundReason"`).
- [ ] **Step 5: Verify.** Run `corepack pnpm run db:migrate:core:local`. Expected: it applies `20261201090000_add_billing_refunds` and reports "Your database is now in sync". Then run `corepack pnpm run db:generate:local && corepack pnpm test -- src/core/billing/services/paymongo.service.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(billing): add BillingRefund model and PayMongo createRefund`.

### Task 2: `BillingRefundService`: reserve, call PayMongo, settle

**Files:**
- Create: `gr8bookslite-backend/src/core/billing/services/billing-refund.service.ts`
- Create: `gr8bookslite-backend/src/core/billing/dto/create-billing-refund.dto.ts`
- Modify: `gr8bookslite-backend/src/core/billing/billing.module.ts` (provide and export `BillingRefundService`)
- Test: `gr8bookslite-backend/src/core/billing/services/billing-refund.service.spec.ts`

**Interfaces:**
- Consumes: `PaymongoService.createRefund`, `PaymongoService.retrievePaymentIntent`, `BillingRefund` model (Task 1).
- Produces:
  - `class CreateBillingRefundDto { amountInCents!: number /* @IsInt @Min(1) */; reason!: BillingRefundReason /* @IsEnum */; notes?: string /* @IsOptional @IsString @MaxLength(255) */ }`
  - `BillingRefundService.refundPayment(user: AuthUser, companyId: number, paymentAttemptId: number, dto: CreateBillingRefundDto): Promise<void>`
  - `BillingRefundService.applyProviderRefundUpdate(refund: { id: string; status: string; payload: Record<string, unknown> }): Promise<boolean>`. It returns whether a local row matched.

Algorithm for `refundPayment`. The order is set here because it is what keeps the money safe:
1. Not `SUPER_ADMIN` → `ForbiddenException('Only super admins can issue refunds.')`.
2. Inside `this.prisma.$transaction`: run `SELECT id FROM billing_payment_attempts WHERE id = ${paymentAttemptId} FOR UPDATE`. Load the attempt with `refunds`. If it is missing or `attempt.companyId !== companyId`, throw `NotFoundException('Payment not found.')`. If `status !== PAID`, throw `BadRequestException('Only paid payments can be refunded.')`. Compute `remaining = amountInCents − sum(refunds where status !== FAILED)`. If `dto.amountInCents > remaining`, throw `BadRequestException(`Refund exceeds the refundable balance of ${remaining} centavos.`)`. Create the row with `status: PENDING`, `requestedByUserId: user.id`, `currency: attempt.currency`.
3. After the commit, resolve `paymentId = attempt.externalPaymentId ?? payments[0].id` from `retrievePaymentIntent(attempt.externalPaymentIntentId)` (`data.attributes.payments`). If there is none, mark the row `FAILED` with `failureMessage` and throw `BadRequestException('No PayMongo payment is linked to this record, so it cannot be refunded here.')`.
4. Call `createRefund` with the reason lower-cased and `metadata: { billing_refund_id: String(row.id), company_id: String(companyId) }`. On success, update `externalRefundId = data.id` and `status = data.attributes.status === 'succeeded' ? SUCCEEDED : data.attributes.status === 'failed' ? FAILED : PENDING`, and set `rawProviderPayload`. On `PaymongoRequestException`, set `FAILED` and `failureMessage = error.message`, then throw `BadRequestException(error.message)`.

- [ ] **Step 1: Write the failing tests.** Build a mock prisma with `$transaction(cb) => cb(tx)`, `$queryRaw`, `billingPaymentAttempt.findUnique`, `billingRefund.create/update`, plus a mock `PaymongoService`. Cases:
  - `refuses non-super-admin`: an `AppRole.ADMIN` user gets `ForbiddenException`, and `createRefund` is not called.
  - `rejects a payment from another company`: attempt `companyId: 2`, route `1`, gives `NotFoundException`.
  - `rejects unpaid payment`: status `FAILED` gives `BadRequestException`.
  - `rejects a second refund that would exceed the remaining balance`: amount 10000, existing refunds `[{amountInCents: 6000, status: PENDING}]`, request 5000. Expect `BadRequestException` and no `billingRefund.create`.
  - `ignores FAILED refunds when computing balance`: existing `[{6000, FAILED}]`, request 10000, gives `createRefund` called with `amountInCents: 10000`.
  - `uses externalPaymentId and stores provider id + SUCCEEDED`: `createRefund` returns `{ data: { id: 'ref_1', attributes: { status: 'succeeded' } } }`. Expect `billingRefund.update` with `{ externalRefundId: 'ref_1', status: 'SUCCEEDED' }`.
  - `resolves payment id from the payment intent`: `externalPaymentId: null`, `externalPaymentIntentId: 'pi_1'`, `retrievePaymentIntent` returns `{ data: { attributes: { payments: [{ id: 'pay_9' }] } } }`. Expect `paymentId: 'pay_9'`.
  - `fails cleanly when no PayMongo payment exists`: no payment or intent ids gives `BadRequestException`, and the row is updated to `FAILED`.
  - `marks refund FAILED and frees the balance when PayMongo errors`: `createRefund` rejects with `new PaymongoRequestException('Payment is no longer refundable', {})`. Expect `BadRequestException('Payment is no longer refundable')` and an update with `status: 'FAILED'`.
  - `applyProviderRefundUpdate maps succeeded/failed by externalRefundId` and returns `false` for an unknown id.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `corepack pnpm test -- src/core/billing/services/billing-refund.service.spec.ts`. Expected: FAIL, cannot find module.
- [ ] **Step 3: Implement the service and DTO** using the algorithm above. Register them in `BillingModule` `providers` and `exports`.
- [ ] **Step 4: Run the tests and confirm they pass** (same command; expected PASS).
- [ ] **Step 5: Commit** `feat(billing): add BillingRefundService with balance reservation`.

### Task 3: Admin endpoints for refund and add-on cancel

**Files:**
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.controller.ts`
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.service.ts`
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.module.ts` (import `BillingModule`, `WorkspaceCompaniesModule`, `WorkspaceAuditLogsModule`)
- Test: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.service.spec.ts`

**Interfaces:**
- Consumes: `BillingRefundService.refundPayment`, `CreateBillingRefundDto` (Task 2); `WorkspaceCompaniesService.deactivateUnit(user, unitId)` (existing; it already checks admin access, blocks HEAD_OFFICE, and writes the audit log); `WorkspaceAuditLogsService.record(...)` (existing).
- Produces (all return `WorkspaceBillingCompanySubscriptionItemResponseDto`, re-read via `findCompanyWithSubscriptionOrThrow`):
  - `POST workspace/billing-subscriptions/:companyId/payments/:paymentAttemptId/refund` with body `CreateBillingRefundDto` → `refundPayment(user, companyId, paymentAttemptId, dto)`
  - `POST workspace/billing-subscriptions/:companyId/add-ons/units/:unitId/cancel` → `cancelUnitAddOn(user, companyId, unitId)`
  - `POST workspace/billing-subscriptions/:companyId/add-ons/users/:userId/cancel` → `cancelUserAddOn(user, companyId, userId)`

Rules:
- `cancelUnitAddOn`: `assertCanManageCompanyBilling`. Load the unit. If it is missing, has a different `companyId`, or is inactive, throw `NotFoundException('Branch or satellite not found.')`. Then call `deactivateUnit`.
- `cancelUserAddOn`: `assertCanManageCompanyBilling`. If the membership `(userId, companyId)` is missing or `REMOVED`, throw `NotFoundException('User is not a member of this company.')`. If it is an `ADMIN` and there is no other non-REMOVED `ADMIN` membership in the company, throw `BadRequestException('Cannot remove the last company admin.')`. Then update the membership status to `MembershipStatus.REMOVED` and record an audit log (`action: 'DELETE'`, `entityType: 'Membership'`, `metadata.module: 'Billing & Subscription'`, `description: '<name> was removed from <company> (user add-on cancelled).'`).

- [ ] **Step 1: Write the failing tests** in the existing spec, adding mocks for the new constructor deps:
  - `refundPayment delegates to BillingRefundService and returns the mapped company`
  - `cancelUnitAddOn deactivates a branch of the company`: `deactivateUnit` called with `(user, 7)`.
  - `rejects a unit from another company`: unit `companyId: 2` gives `NotFoundException`, and `deactivateUnit` is not called.
  - `cancelUserAddOn marks the membership REMOVED and records audit`
  - `rejects a user without membership in the company` → `NotFoundException`
  - `refuses to remove the last active admin` → `BadRequestException`, no update.
  - `non-admin member cannot cancel add-ons`: a non-super-admin whose membership role is not `MembershipRole.ADMIN` gets `ForbiddenException`.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `corepack pnpm test -- src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.service.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the service methods and the three controller routes** with `ParseIntPipe` on every id and `@ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })`. Check that adding the module imports doesn't create a circular import (`WorkspaceCompaniesModule` doesn't import billing-subscriptions). Run `corepack pnpm run build` once to confirm Nest boots the DI graph.
- [ ] **Step 4: Run the tests and confirm they pass**, then run `corepack pnpm run typecheck`.
- [ ] **Step 5: Commit** `feat(workspace-billing): refund payments and cancel user/branch add-ons`.

### Task 4: Expose refund state and add-on items in the billing response

**Files:**
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/prisma/workspace-billing-subscription.include.ts`
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/dto/workspace-billing-subscription-response.dto.ts`
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/mappers/workspace-billing-subscription.mapper.ts`
- Modify: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/workspace-billing-subscriptions.service.ts` (`findAll` sets `canRefund`)
- Test: `gr8bookslite-backend/src/core/workspace/billing-subscriptions/mappers/workspace-billing-subscription.mapper.spec.ts`

**Interfaces:**
- Produces (DTO additions):
  - `WorkspaceBillingPaymentItemResponseDto.refundedInCents: number`: sum of refunds with status `SUCCEEDED` or `PENDING`
  - `WorkspaceBillingPaymentItemResponseDto.refundableInCents: number`: `amountInCents − refundedInCents` for PAID attempt rows. It is `0` for the paid-invoice fallback rows, whose `id` is an invoice id and not an attempt id.
  - `WorkspaceBillingPaymentItemResponseDto.status`: `'REFUNDED'` when `refundedInCents >= amountInCents > 0`, otherwise as today.
  - `WorkspaceBillingCompanySubscriptionItemResponseDto.billableUnits: { id: number; name: string; type: 'BRANCH' | 'SATELLITE' }[]`: active BRANCH and SATELLITE units (new DTO class `WorkspaceBillingBillableUnitResponseDto`).
  - `WorkspaceBillingCompanySubscriptionItemResponseDto.members: { userId: number; name: string; email: string; role: MembershipRole }[]`: non-REMOVED memberships (new DTO class `WorkspaceBillingMemberResponseDto`).
  - `WorkspaceBillingSubscriptionsResponseDto.canRefund: boolean`: `user.role === AppRole.SUPER_ADMIN`.
- Include changes: add `refunds: { select: { amountInCents: true, status: true } }` to both `billingPaymentAttempts` and `subscriptions.invoices.paymentAttempts`. Replace the satellite-only `units` select with `{ where: { isActive: true, type: { in: [BRANCH, SATELLITE] } }, select: { id, name, type }, orderBy: { name: 'asc' } }`. Keep anything that read `units` for satellites working by filtering on `type === SATELLITE`. Add `memberships: { where: { status: { not: REMOVED } }, select: { role: true, user: { select: { id, name, email } } } }`.

- [ ] **Step 1: Write the failing mapper tests**:
  - `reports partial refund on a paid attempt`: amount 10000, refunds `[{3000, SUCCEEDED}, {2000, FAILED}]` gives `refundedInCents 3000`, `refundableInCents 7000`, status `PAID`.
  - `marks a fully refunded payment REFUNDED with zero refundable`
  - `paid-invoice fallback rows are not refundable`
  - `maps billableUnits and members`
- [ ] **Step 2: Run the tests and confirm they fail.** Run `corepack pnpm test -- src/core/workspace/billing-subscriptions`. Expected: FAIL.
- [ ] **Step 3: Implement the include, DTO, mapper, and `canRefund` changes.** Update existing spec fixtures (`buildMockCompany`, mapper fixtures) with `refunds: []`, `memberships: []`, and the new `units` shape so the old tests still pass.
- [ ] **Step 4: Run the tests and confirm they pass**, then run `corepack pnpm run typecheck && corepack pnpm run lint:check`.
- [ ] **Step 5: Commit** `feat(workspace-billing): expose refund balances, billable units and members`.

### Task 5: PayMongo refund webhook, module doc, OpenAPI

**Files:**
- Modify: `gr8bookslite-backend/src/core/billing/services/paymongo-webhook.service.ts` (event switch around line 117)
- Create: `gr8bookslite-backend/docs/modules/billing/refunds-and-add-on-cancellation.md`
- Modify: `gr8bookslite-backend/docs/README.md` (index link)
- Regenerate: `gr8bookslite-backend/openapi.json`
- Test: the existing PayMongo webhook spec, if one exists (`rg -l PaymongoWebhookService src --glob '*.spec.ts'`); otherwise create `src/core/billing/services/paymongo-webhook.service.spec.ts`.

**Interfaces:**
- Consumes: `BillingRefundService.applyProviderRefundUpdate` (Task 2).

- [ ] **Step 1: Write the failing test** `payment.refund.updated updates the local refund status`. Use an event whose `data.attributes.data` is a refund resource `{ id: 'ref_1', attributes: { status: 'succeeded' } }`. Expect `applyProviderRefundUpdate({ id: 'ref_1', status: 'succeeded', payload })`. Also `payment.refunded` follows the same path when the payload carries a refund resource. Check the event names and payload shape against PayMongo's webhook docs before coding. If they differ, use the documented names and note the change in the module doc.
- [ ] **Step 2: Run the test and confirm it fails**, then **implement it** by injecting `BillingRefundService`, adding the cases, and marking the event `IGNORED` when there is no local match (the switch already does this for unmatched events).
- [ ] **Step 3: Write the module doc.** Cover the rules from Global Constraints, the three endpoints, how the refund balance is computed, that a refund does not change access, and that add-on cancel is immediate and usage-based.
- [ ] **Step 4: Verify.** Run `corepack pnpm test && corepack pnpm run typecheck && corepack pnpm run lint:check && corepack pnpm run openapi:generate`. Expected: everything passes, and `openapi.json` contains `/api/v1/workspace/billing-subscriptions/{companyId}/payments/{paymentAttemptId}/refund`.
- [ ] **Step 5: Commit** `feat(billing): handle PayMongo refund webhooks; document refunds and add-on cancel`.

### Task 6: Frontend API, types, and page hook

**Files (repo `gr8bookslite-frontend`):**
- Regenerate: `packages/src/shared/generated/api/**` with `pnpm api:generate`
- Modify: `packages/src/platform/services/workspace/billing-and-subscription/WorkspaceBillingSubscriptionApi.ts`
- Modify: `packages/src/platform/types/workspace/billing-and-subscription/WorkspaceBillingSubscriptionTypes.ts`
- Modify: `packages/src/platform/data/workspace/billing-and-subscription/WorkspaceBillingSubscriptionData.ts`
- Modify: `packages/src/platform/hooks/workspace/billing-and-subscription/useWorkspaceBillingSubscriptionPage.ts`

**Interfaces:**
- Consumes: the generated `workspaceBillingSubscriptionsControllerRefundPaymentV1(companyId, paymentAttemptId, CreateBillingRefundDto)`, `...CancelUnitAddOnV1(companyId, unitId)`, and `...CancelUserAddOnV1(companyId, userId)`. Use the exact names Orval emits.
- Produces:
  - `RefundWorkspaceBillingPayment(companyId: number, paymentId: number, payload: CreateBillingRefundDto)`, `CancelWorkspaceBillingUnitAddOn(companyId: number, unitId: number)`, `CancelWorkspaceBillingUserAddOn(companyId: number, userId: number)`. Each one returns `mapWorkspaceBillingCompanyAccount(response)`, like `CancelWorkspaceBillingSubscription`.
  - `WorkspaceBillingPaymentRecord` gains `refundedAmount: number` and `refundableAmount: number` (pesos, converted the same way as `amount`).
  - `WorkspaceBillingCompanyAccount` gains `billableUnits: { id: string; name: string; type: "BRANCH" | "SATELLITE" }[]` and `members: { userId: string; name: string; email: string; role: string }[]`.
  - The page hook returns `canRefund: boolean`, `refundPayment(companyId: string, paymentId: string, input: { amount: number; reason: CreateBillingRefundDtoReason; notes?: string }): Promise<void>` (converts pesos to centavos with `Math.round(amount * 100)`), `cancelUnitAddOn(companyId: string, unitId: string): Promise<void>`, and `cancelUserAddOn(companyId: string, userId: string): Promise<void>`. Each invalidates `WorkspaceBillingSubscriptionQueryKeys.all` and shows a toast, following the pattern of `cancelSubscription` in the same file. `cancelUnitAddOn` and `cancelUserAddOn` also invalidate the workspace companies and users query keys so those screens refresh.

- [ ] **Step 1: Regenerate the client.** Run `pnpm api:generate`, then `git diff --stat packages/src/shared/generated`. If the four `WarehouseStock*ResponseDto` types were dropped (the backend branch is behind develop), restore them with `git checkout -- <those files>`.
- [ ] **Step 2: Implement the service functions, types, data mapping, and hook actions** described above.
- [ ] **Step 3: Verify.** Run `pnpm lint`. Expected: no new errors.
- [ ] **Step 4: Commit** `feat(billing-ui): refund and add-on cancel API wiring`.

### Task 7: Frontend UI: Refund action and add-on cancel list

**Files (repo `gr8bookslite-frontend`):**
- Modify: `packages/src/platform/ui/workspace/billing-and-subscription/WorkspaceBillingSubscriptionCompanyPage.tsx` (`CompanyPaymentsTab` at about line 556, `CompanyOverviewTab` at about line 282, and the dialogs near line 1179)
- Create: `packages/src/platform/ui/workspace/billing-and-subscription/WorkspaceBillingRefundDialog.tsx`
- Create: `packages/src/platform/validations/workspace/billing-and-subscription/WorkspaceBillingRefundValidation.ts` (Zod; AGENTS.md puts validation only in `validations/`)

**Interfaces:**
- Consumes: the hook API from Task 6, and `AppDialog` (`shared/ui/dialogs/AppDialog.tsx`, with props `isOpen`, `title`, `description`, `content`, `confirmLabel`, `isPending`, `isConfirmDisabled`, `onConfirm`, `onCancel`, `tone`).
- Produces: `WorkspaceBillingRefundDialog({ payment, isOpen, isPending, onClose, onSubmit }: { payment: WorkspaceBillingPaymentRecord | null; isOpen: boolean; isPending: boolean; onClose: () => void; onSubmit: (input: { amount: number; reason: CreateBillingRefundDtoReason; notes?: string }) => Promise<void> })`, and `WorkspaceBillingRefundSchema(maxAmount: number)`: amount > 0 and ≤ maxAmount with at most 2 decimals, reason required, notes ≤ 255 characters.

UI behavior:
- Payments tab: add a "Refunded" column showing `refundedAmount` when it is > 0, and a trailing action column. When `canRefund && refundableAmount > 0`, the action is a "Refund" button. Do the same in the mobile card list. The dialog pre-fills amount = `refundableAmount` and the reason select (Requested by customer / Duplicate / Fraudulent / Others), with optional notes. Confirm label: `Refund ₱<amount>`. Use the danger tone. Description: "This sends a refund to the customer through PayMongo. It does not cancel the subscription or remove access."
- Overview tab: add a "Billable add-ons" section with two lists, Branches & Satellites (`billableUnits`) and Users (`members`). Each row has a "Cancel" action that opens an `AppDialog` confirm: "Deactivate <name>? It stops being billed from the next renewal and loses access immediately. This does not refund any payment; use Payments › Refund for that." Hide the Cancel action on members when `members.filter(m => m.role === "ADMIN").length === 1` and that member is the admin. The backend still enforces this rule.

- [ ] **Step 1: Write the Zod schema**, then build the dialog and the two sections using the house Tailwind tokens and the table markup the page already uses.
- [ ] **Step 2: Verify.** Run `pnpm lint && pnpm build`. Expected: both pass.
- [ ] **Step 3: Manual check against local backend** (`pnpm dev` on :3001, backend `corepack pnpm run dev`). As super admin, open a company's billing page and refund ₱1 of a PayMongo test-mode payment. The Payments row shows ₱1 refunded and the refundable amount drops. Try refunding more than the balance and confirm the error toast. Cancel a branch: it disappears from the list, and the Overview branch count drops. As a company ADMIN (not super admin), confirm the Refund button is hidden.
- [ ] **Step 4: Commit** `feat(billing-ui): refund dialog and add-on cancellation`.
