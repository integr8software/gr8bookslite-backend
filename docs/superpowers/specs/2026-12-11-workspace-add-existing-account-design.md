# Workspace Users: Add Existing Account (Multi-Company Access)

Date: 2026-12-11
Repos: `gr8bookslite-backend`, `gr8bookslite-frontend`

## Intent

Workspace admins can only add users by creating a brand-new account. If the email already has a
Gr8Books account (an admin of another workspace, or a user in someone else's company), Add User
fails with "Email is already in use." Admins need to give such existing people access to their
own companies and branches, so one person can work across several workspaces with one login.

## Current state (verified in code)

- One account per email (`User`), and one `Membership` per user per company with role `ADMIN | USER`.
  Multi-company access is already supported by the data model.
- `WorkspaceUsersService.create` (`src/core/workspace/users/workspace-users.service.ts`) rejects any
  existing email with `ConflictException('Email is already in use.')`.
- An admin's workspace = companies where they hold an `ACTIVE` `ADMIN` membership
  (`getManageableCompanyIds`).
- `replaceAssignments` only adds/removes memberships inside the actor's manageable companies, so
  other workspaces' memberships are never touched.
- Gaps that become real once accounts are shared:
  1. `update` lets a workspace admin change the account's name and contact number, which would change
     them in every workspace.
  2. `create`/`update` return `findUserMemberships(userId)`, which includes memberships in companies
     outside the actor's workspace, leaking other workspaces' company names.

## Decisions (from the user)

- The person is added immediately; there is no accept step.
- The Add User drawer starts with a choice: **New user account** or **Add existing account**.
- In **Add existing account**, the admin enters **only the email address**, then the usual
  Company & Branch Access.

## Behavior

### Add User drawer (frontend `WorkspaceUserDrawer.tsx`)

```
Add User
( ● New user account )  ( ○ Add existing account )

New user account     -> Full Name *, Email *, Contact No., Company & Branch Access (unchanged)
Add existing account -> Email *, Company & Branch Access
                        helper: "They'll keep their own name and contact details, and get an
                        email saying they've been added."
```

The choice only appears when adding; editing an existing user has no choice.

### New user account

Unchanged, except the existing-email error now reads:
"This email already has a Gr8Books account. Choose Add existing account instead."

### Add existing account

1. Look up the account by normalized email. If none: 404-style error
   "No Gr8Books account uses this email. Choose New user account instead."
2. Reject (400/409 with a clear message) when the account is:
   - the acting admin themselves;
   - a super admin (`systemRole !== STANDARD`);
   - not finished setting up: no membership rows at all (login treats this as onboarding, e.g. an
     unfinished `UserOnboardingDraft`) — "This person hasn't finished setting up their Gr8Books
     account yet. Ask them to finish, or add them after." (User decision, 2026-12-14);
   - already holding a non-`REMOVED` membership in any company of this workspace
     ("This person already has access in this workspace. Edit them instead.").
3. Charge the additional-user add-on per company exactly as `create` does today
   (`requireAddOnPayment` / `claimAddOnPaymentAttempt`).
4. In one transaction: create memberships via `replaceAssignments`, then employee-party linking via
   `syncEmployeeParties`, using the account's stored name, not form input.
   Do not change the user row (name, contact, status, password).
5. Audit log via `recordUserAssignmentLogs`, description `Existing account <email> was added.`
6. Email:
   - account `ACTIVE`: new "You've been added to <companies>" email (new `AuthMailService` method,
     same layout as the invitation email, with a sign-in link instead of activation).
   - account `PENDING_VERIFICATION`: the existing invitation email (they still need to activate).
   - account `SUSPENDED`: rejected before any charge with "This account is suspended and can't be
     added." (Default ruling: user did not answer; suspended accounts cannot sign in, so a seat
     would be wasted. Flip if the user decides otherwise.)
7. Response: the same `WorkspaceUser` shape, scoped to this workspace's companies.

### Shared accounts in this workspace

"Shared account" = the user has a non-`REMOVED` membership in a company outside the actor's
manageable companies.

- `update`: for a shared account, name and contact number are not changed. The frontend shows them
  read-only with the note "Managed by the account owner". Email edits are already limited to
  pending accounts and stay that way.
- Every response from the workspace-users service (`findAll`, `create`, the new add-existing path,
  `update`) only includes memberships in the actor's manageable companies.
- Removing all of this workspace's access from a shared account removes only this workspace's
  memberships; the account itself stays.

## Approaches considered

1. **Same form, system decides silently:** link the account if the email exists. Smallest change, but
   the admin can't tell which happened, and typed name/contact are silently ignored.
2. **Look up then assign:** a "Find" step shows the account's name. Clearer, but adds a lookup endpoint
   and exposes a stranger's name to anyone who types their email.
3. **Explicit choice first (chosen):** the admin picks New or Existing up front. It's clear to the admin,
   needs no lookup endpoint, and reveals no more than today's "Email is already in use" error
   (whether an account exists, nothing else).

## Goals / non-goals / anti-goals

- Goal: one person, one login, access to companies across workspaces, added by each workspace admin.
- Non-goal: an accept/decline step, invitations that expire, or a self-service "leave workspace".
- Non-goal: granting workspace ADMIN role through this flow beyond what the existing assignment
  role field already allows.
- Anti-goal: one workspace admin being able to see or change anything about another workspace
  (its company names, the person's memberships there, or the person's name/contact).

## Constraints

- Backend: global `ValidationPipe` with `forbidNonWhitelisted`; a dedicated DTO avoids sending
  a required `name` in existing mode.
- Tenancy is application-level: every query stays scoped to the actor's manageable companies.
- `workspace-users.service.ts` still uses the core client (`CorePrismaService`); no persistence
  migration is in scope.
- Regenerate `openapi.json` and the frontend Orval client together (see memory: restore the 4
  `WarehouseStock*ResponseDto` types if they drop).

## Left to the builder

- Endpoint shape. Proposal: `POST /workspace/users/existing` with
  `AddExistingWorkspaceUserDto { email, companyAssignments, partyAssignments?, addOnPayments? }`.
- The exact HTTP status codes for the rejections.
- Where the frontend mode state lives (the drawer's existing hook).
- The copy of the "added" email, following the existing invitation email style.
