# Workspace Users: Add Existing Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a workspace admin add an existing Gr8Books account (by email) to their companies, alongside the current "create new user" flow.

**Architecture:** New backend endpoint `POST /api/v1/workspace/users/existing` reuses the existing create path's assignment validation, billing, `replaceAssignments`, party sync and audit, but never creates or edits the user row. All workspace-user responses are scoped to the actor's manageable companies and carry `isSharedAccount`. The frontend Add User drawer gets a New / Existing choice; Existing shows only Email plus Company & Branch Access.

**Tech Stack:** NestJS 11 + Prisma (core client) + Jest; Next.js 16 / React 19 + Orval + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-11-workspace-add-existing-account-design.md`

## Global Constraints

- Branches: backend `feature/workspace-add-existing-account` off `develop`; frontend: same name, off the frontend's current base branch (`jason-concerns-dec11` has unrelated uncommitted onboarding work — branch from `develop`, never carry it over).
- Backend checks: `corepack pnpm test -- src/core/workspace/users`, `corepack pnpm run typecheck`, `corepack pnpm run lint:check`. Never `pnpm lint` (it fixes).
- Frontend checks: `pnpm lint`, `pnpm build`. No frontend test runner exists.
- Regenerate `openapi.json` (`corepack pnpm run openapi:generate`) and the frontend client (`pnpm api:generate`) together; if the 4 `WarehouseStock*ResponseDto` types drop from the generated output, restore them.
- Exact copy:
  - New-mode conflict: `This email already has a Gr8Books account. Choose Add existing account instead.`
  - Not found: `No Gr8Books account uses this email. Choose New user account instead.`
  - Self: `You already have access to this workspace.`
  - Super admin: `This account can't be added to a workspace.`
  - Suspended: `This account is suspended and can't be added.`
  - Already here: `This person already has access in this workspace. Edit them instead.`
  - Drawer helper: `They'll keep their own name and contact details, and get an email saying they've been added.`
  - Shared read-only note: `Managed by the account owner`
  - Audit description: `Existing account <email> was added.`
  - Success toast: `Existing account added.`
- Every query stays scoped to `getManageableCompanyIds(user)`; never return or modify memberships outside it.

## Review Focus

1. Email typed with different case/whitespace than stored → must still match (use `normalizeEmail`). Test in Task 1.
2. Existing account that is `PENDING_VERIFICATION` (invited elsewhere, never activated) → gets the normal activation invite, not the "added" email. Test in Task 1.
3. Existing account with a `REMOVED` membership in this workspace (previously removed) → allowed to be re-added. Test in Task 1.
4. Admin edits a shared account and submits a changed name → name in DB unchanged, assignments still saved. Test in Task 2.
5. Existing-mode add that requires an add-on payment → after checkout, the draft must call the existing endpoint, not create. Manual check in Task 3.

---

### Task 1: Backend — add existing account endpoint

**Files:**
- Create: `src/core/workspace/users/dto/add-existing-workspace-user.dto.ts`
- Modify: `src/core/workspace/users/workspace-users.service.ts` (`create` conflict copy, new `addExisting`, `syncEmployeeParties` param type)
- Modify: `src/core/workspace/users/workspace-users.controller.ts`
- Modify: `src/core/auth/services/auth-mail.service.ts` (new job type + method)
- Test: `src/core/workspace/users/workspace-users.service.spec.ts`

**Interfaces:**
- Produces: `AddExistingWorkspaceUserDto { email: string; companyAssignments: WorkspaceUserAssignmentDto[]; partyAssignments?: WorkspaceUserPartyAssignmentDto[]; addOnPayments?: WorkspaceUserAddOnPaymentDto[] }` (same decorators as the matching fields in `CreateWorkspaceUserDto`).
- Produces: `WorkspaceUsersService.addExisting(user: AuthUser, dto: AddExistingWorkspaceUserDto): Promise<WorkspaceUserResponse>`.
- Produces: controller `@Post('existing')` → `addExisting`, `@ApiCreatedResponse({ type: WorkspaceUserResponseDto })`. Declare it before `@Post(':userId/...')` routes.
- Produces: `AuthMailService.sendWorkspaceUserAddedToCompany(email: string, recipientName: string, addedByName: string, companyNames: string[], signInUrl: string): Promise<void>` with queue job `'workspace-user-added'`, same queue/now pattern and layout as `sendWorkspaceUserInvitation`. `signInUrl` = `${resolveFrontendUrl()}/login`.

- [ ] **Step 1: Create the branch**

`git switch develop && git pull --ff-only && git switch -c feature/workspace-add-existing-account`

- [ ] **Step 2: Write the failing tests** in a new `describe('addExisting', ...)` block (reuse `createService`, `buildActor`, `buildCompany`; extend mocks with `prisma.user.findUnique` returning the target and `prisma.membership.findMany`):

```ts
it('adds an active existing account without touching the user row and sends the added email', async () => {
  // target { id: 60, email: 'shared@example.com', name: 'Shared Person', contactNumber: null, status: ACTIVE, systemRole: STANDARD }
  await service.addExisting(buildActor(), { email: '  Shared@Example.com ', companyAssignments: [...] });
  expect(tx.user.create).not.toHaveBeenCalled();
  expect(tx.membership.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ userId: 60, companyId: 20 }) }));
  expect(authMailService.sendWorkspaceUserAddedToCompany).toHaveBeenCalledWith('shared@example.com', 'Shared Person', 'Admin User', ['Acme'], expect.stringContaining('/login'));
  expect(authMailService.sendWorkspaceUserInvitation).not.toHaveBeenCalled();
});
it('sends the activation invite when the existing account is still pending', ...);   // status PENDING_VERIFICATION → sendWorkspaceUserInvitation called, added email not
it('rejects an unknown email', ...);            // NotFoundException, exact "Not found" copy, no $transaction
it('rejects the acting admin', ...);            // target.id === actor.id → BadRequestException, "Self" copy
it('rejects a super admin account', ...);       // systemRole SUPER_ADMIN → BadRequestException, "Super admin" copy
it('rejects a suspended account before charging', ...); // BadRequestException, "Suspended" copy, requireAddOnPayment not called
it('rejects an account that already has access in this workspace', ...); // non-REMOVED membership in manageable company → ConflictException, "Already here" copy
it('re-adds an account whose membership here was REMOVED', ...); // membership lookup filters status not REMOVED → succeeds
it('claims add-on payments in the same transaction', ...); // mirrors the existing create test
```

And update the existing create conflict assertion (if any) / add: `create` with an existing email throws `ConflictException` with the "New-mode conflict" copy.

- [ ] **Step 3: Run tests to verify they fail**

Run: `corepack pnpm test -- src/core/workspace/users/workspace-users.service.spec.ts`
Expected: FAIL (`addExisting` is not a function / wrong conflict message)

- [ ] **Step 4: Implement**

`addExisting` order: `validateAssignments` (widen its param to accept the new DTO) → `getActor` → find target by `normalizeEmail(dto.email)` selecting `id, email, name, contactNumber, status, systemRole` → rejections in the order Not found, Self, Super admin, Suspended, Already here (membership `findFirst` where `userId`, `companyId in manageableCompanyIds`, `status not REMOVED`) → `requireAddOnPayment` loop as in `create` → `$transaction`: claim payments, `replaceAssignments`, `syncEmployeeParties(tx, target.id, { ...dto, name: target.name, contactNumber: target.contactNumber ?? undefined }, assignments, target.status === PENDING_VERIFICATION)` → `recordUserAssignmentLogs` with action `'CREATE'` and the audit copy → email per status → return `mapWorkspaceUserMemberships(await this.findUserMemberships(target.id))[0]` (Task 2 scopes this). Change `syncEmployeeParties`' `dto` param type to `{ name: string; email: string; contactNumber?: string; partyAssignments?: CreateWorkspaceUserDto['partyAssignments'] }`. Change `create`'s conflict copy only (leave `update`'s email-change conflict as `Email is already in use.`).

- [ ] **Step 5: Run tests, typecheck, lint**

Run: `corepack pnpm test -- src/core/workspace/users && corepack pnpm run typecheck && corepack pnpm run lint:check`
Expected: all pass

- [ ] **Step 6: Commit**

`git add src/core/workspace/users src/core/auth/services/auth-mail.service.ts docs/superpowers && git commit -m "feat(workspace-users): add existing account to workspace companies"`

---

### Task 2: Backend — scope responses and protect shared accounts

**Files:**
- Modify: `src/core/workspace/users/workspace-users.service.ts` (`findAll`, `create`, `addExisting`, `update`, `findUserMemberships`)
- Modify: `src/core/workspace/users/mappers/workspace-user.mapper.ts`, `interfaces/workspace-user-response.interface.ts`, `dto/workspace-user-response.dto.ts`
- Test: `src/core/workspace/users/workspace-users.service.spec.ts`

**Interfaces:**
- Consumes: Task 1's `addExisting`.
- Produces: `findUserMemberships(userId: number, companyIds: number[])` — adds `companyId: { in: companyIds }`.
- Produces: `private async findSharedUserIds(userIds: number[], manageableCompanyIds: number[]): Promise<Set<number>>` — users with a non-`REMOVED` membership whose `companyId` is `notIn` manageable.
- Produces: `mapWorkspaceUserMemberships(memberships, sharedUserIds: Set<number> = new Set())`; response gains `isSharedAccount: boolean` (`@ApiProperty({ type: Boolean })` on the DTO).

- [ ] **Step 1: Write the failing tests**

```ts
it('returns only memberships in the actor workspace after update', ...);
  // expect(prisma.membership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 50, companyId: { in: [20] } }) }))
it('does not change name or contact for a shared account', ...);
  // findSharedUserIds → {50}; update with name 'Renamed'; expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.not.objectContaining({ name: 'Renamed' }) }))
  // and replaceAssignments still upserts the membership
it('marks shared accounts in findAll', ...);  // result[0].isSharedAccount === true
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm test -- src/core/workspace/users/workspace-users.service.spec.ts`
Expected: FAIL

- [ ] **Step 3: Implement** — `create`/`update`/`addExisting` call `findUserMemberships(id, manageableCompanyIds)` and pass `findSharedUserIds`; `findAll` computes shared ids for the listed users. In `update`, when the target is shared, omit `name` and `contactNumber` from `tx.user.update` data and pass the stored name/contact to `syncEmployeeParties`.

- [ ] **Step 4: Run tests, typecheck, lint** (same command as Task 1 Step 5). Expected: all pass.

- [ ] **Step 5: Regenerate OpenAPI and commit**

Run: `corepack pnpm run openapi:generate` — expected: `openapi.json` contains `/api/v1/workspace/users/existing` and `isSharedAccount`.
`git add -A src/core/workspace/users openapi.json && git commit -m "feat(workspace-users): scope responses to workspace and protect shared accounts"`

---

### Task 3: Frontend — New / Existing choice in Add User

**Files:**
- Modify (generated): `packages/src/shared/generated/api/**` via `pnpm api:generate`
- Modify: `packages/src/platform/types/workspace/WorkspaceCompanyTypes.ts` (`WorkspaceCompanyUserFormValues.accountType: "new" | "existing"`; user record `isSharedAccount: boolean`)
- Modify: `packages/src/platform/validations/workspace/companies/WorkspaceCompanyValidation.ts`
- Modify: `packages/src/platform/services/workspace/users/WorkspaceUserApi.ts`
- Modify: `packages/src/platform/services/billing/AddOnBillingApi.ts`
- Modify: `packages/src/platform/hooks/workspace/users-management/useWorkspaceUserActionForm.ts`
- Modify: `packages/src/platform/ui/workspace/users-management/WorkspaceUserDrawer.tsx`, `WorkspaceUserDetailsSection.tsx`
- Modify: `packages/src/platform/hooks/workspace/companies/useWorkspaceCompanyManagementStore.ts` (route existing adds)

**Interfaces:**
- Consumes: `POST /workspace/users/existing` (Orval: `workspaceUsersControllerAddExistingV1`), `isSharedAccount` on responses.
- Produces: `AddExistingWorkspaceUser(values: WorkspaceCompanyUserFormValues, addOnPayments?)` in `WorkspaceUserApi.ts`, mapping only `email`, `companyAssignments`, `partyAssignments`, `addOnPayments`.

- [ ] **Step 1: Branch and regenerate client**

`git switch develop && git switch -c feature/workspace-add-existing-account` (stash or leave the `jason-concerns-dec11` changes on their branch first), then `pnpm api:generate`; restore `WarehouseStock*ResponseDto` types if dropped.

- [ ] **Step 2: Implement**
  - Default `accountType: "new"`. Zod: when `existing`, `name` not required.
  - Drawer (add mode only): two-option segmented control `New user account` / `Add existing account` above User Details; switching clears field errors.
  - Details section, existing mode: only the Email field + the helper copy. Edit mode with `isSharedAccount`: Full Name and Contact No. `readOnly` with the shared note under them.
  - Submit: existing → `AddExistingWorkspaceUser`; add-on draft keeps `values.accountType` and `AddOnBillingApi` calls `AddExistingWorkspaceUser` when it is `"existing"`.
  - Errors: map the backend copies for New-mode conflict, Not found, Self, Super admin, Suspended, Already here onto the email field (match on message text, like `isWorkspaceUserEmailTakenError`). Success toast for existing: `Existing account added.`
  - Local duplicate check in `validate()` applies to both modes (an email already in the list → Already here copy in existing mode).

- [ ] **Step 3: Verify**

Run: `pnpm lint && pnpm build` — expected: both pass.
Manual (backend `pnpm run dev`, frontend `pnpm dev`): add an account that exists in another workspace → appears in the list with only this workspace's companies; its name is read-only on edit; unknown email shows the Not found copy; New mode with that email shows the New-mode conflict copy; an add requiring an add-on payment completes through checkout.

- [ ] **Step 4: Commit**

`git add -A packages && git commit -m "feat(workspace-users): add existing account option in Add User"`
