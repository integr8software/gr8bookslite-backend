# Workspace Users: Require an Existing User to Accept

Date: 2026-12-21
Repos: `gr8bookslite-backend`, `gr8bookslite-frontend`
Amends: `docs/superpowers/specs/2026-12-11-workspace-add-existing-account-design.md` (its "no accept step" decision).

## Intent

Admins can add an existing Gr8Books account to a company, and today the person joins immediately. Admins need an
option to invite instead, so the person joins only after accepting.

## Decisions (from the user)

- Requiring acceptance is an option on Add existing account. Without it, the person is added immediately, as before.
- The person accepts from the notification bell and is told about the invitation by email.
- The seat is paid when the invitation is sent. Declining frees the seat; the fee is not refunded automatically.

## Behavior

- `AddExistingWorkspaceUserDto.requireAcceptance` (optional, default false) creates the membership as `INVITED`.
- An `INVITED` membership grants nothing: no company details, branches, billing, or tax access, and it is left out
  of the profile's company list. It still counts as a seat.
- The invitee lists, accepts, or declines per company through `workspace/invitations`. Only their own `INVITED`
  memberships are reachable; anything else is 404.
- Accept: membership becomes `ACTIVE`, `joinedAt` is set, and the pending employee party is activated.
  Decline: the membership is deleted, the pending employee party is removed, and a linked party is unlinked.
- The admin sees the user as Pending and can resend or cancel. Cancelling withdraws this workspace's invitations only;
  it never deletes an active account.
- Editing an invited user keeps the invitation. A company added to a user who has not joined any company in the
  workspace is also an invitation.
- The email links to `/account/profile`, which opens for any signed-in user, even one with no active company.

## Defaults chosen by the builder

- The option is off by default.
- An account that has never been activated gets the existing activation email; activating it is its acceptance.
- Invitations do not expire. Accepting notifies nobody, but it is in the audit log.
- Declining notifies and emails the admin who sent the invitation, or the company's current admins when the inviter no
  longer manages it. The notification uses the `WORKSPACE_USER` scope, which shows from any active company. A delivery
  failure never undoes the decline.

## Approaches

1. **Use the existing `INVITED` membership status (chosen).** No migration, seats already count it, and login and
   company switching already require `ACTIVE`. Cost: "not `REMOVED`" access checks must also exclude `INVITED`.
2. Separate invitations table: isolates invitations, but duplicates roles, branches, and seat counting.
3. Store a row in `user_notifications`: that table is scoped to the active company, so the invitee would never see it.
