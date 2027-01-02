# Notification inbox: design

Date: 2027-01-02. Repos: `gr8bookslite-backend`, `gr8bookslite-frontend`. Status: awaiting approval.

## Intent

Give every signed-in user a full-page inbox for the notifications the topbar bell already shows, with actions to organize them: read, star, archive, spam, delete and restore.

## Goals

- One page listing approvals waiting on the user, approval results, company invitations and announcements.
- Folders: Inbox, Unread, Starred, Archive, Spam, Trash. Search, type filter and bulk actions.
- Actions are saved per user and follow them across devices.
- Approvals and invitations stay read after a page reload. Today they turn unread again.

## Non-goals

- New kinds of notifications, email, or push.
- Copying existing notifications into one table.
- Blocking or muting future notifications.
- Mark as unread, automatic Trash cleanup, and a history of expired announcements.

## Anti-goals

- An approver missing a request because an earlier one was deleted or marked as spam.
- Deleting a notification changing the document, approval, invitation or announcement behind it.

## Approaches

- **A. One table of per-user actions over the existing sources. Chosen by the user.** Small change, no backfill. Cost: the sources stay separate, so the page merges them in the browser as the bell does.
- **B. Copy every notification into `user_notifications`.** Simpler history and search, but every approval submit path must write rows per approver, old data needs a backfill, and copies can go stale.
- **Browser storage.** Rejected because actions would not follow the user to another device.

## Behavior

| Action | Result |
|---|---|
| Star / unstar | Flag only. The item stays in its folder. |
| Archive | Moves to Archive. |
| Spam / Not spam | Moves that one item to Spam, or back to Inbox. |
| Delete | Moves to Trash. |
| Restore | Moves from Archive or Trash back to Inbox. |
| Delete forever | Trash only, after a confirmation. Hides the notification permanently. |

- Unread lists unread items in Inbox. Starred lists starred items outside Spam and Trash.
- The bell and its unread count include only Inbox items. The bell gets a "View all" link to the page.
- "Mark all as read" affects only Inbox items, in both the bell and the page.
- A CRITICAL announcement cannot be archived, marked as spam or deleted until acknowledged. Its blocking dialog and the WARNING banner do not depend on inbox actions.
- Hiding an approval notification leaves the document in Approval Transactions.
- A resubmitted document returns to Inbox as unread, even if its earlier notification was hidden. The approval ID and `requestedAt` do not change on resubmission, so the backend must clear the saved actions when it resets the approval.
- A renewed invitation already has a new ID, because the ID includes the invitation time.

## Backend

New Books table `user_notification_states`, with primary key (`user_id`, `item_key`):

- `item_key`: the ID the bell already uses, such as `approval-outcome-<uuid>`, `approval-transaction-<id>`, `announcement-<uuid>` or `invitation-<companyId>-<invitedAt>`.
- `folder`: `INBOX`, `ARCHIVE`, `SPAM`, `TRASH` or `DELETED`. `DELETED` rows are kept so the item stays hidden while its source still exists.
- `is_starred`, `read_at`, `updated_at`.

Endpoints, guarded by `JwtAuthGuard`, always limited to the signed-in user, and usable without an active company:

- `GET notification-states`: the user's saved states.
- `PATCH notification-states`: applies one change (`folder`, `isStarred` or `isRead: true`) to 1 to 100 item keys. Keys must match a known format. Emits `notifications.changed` to the user's room after saving, so other tabs update.

Changes to existing code:

- `ensureApprovalProgress` deletes the saved states for an approval, for all users, in its reset branch and through the same database client.
- The approval results endpoint accepts a cursor so the page can load results older than the latest 100.
- Read status for approval results and announcements stays where it is saved today. The new `read_at` covers only approvals and invitations.

## Frontend

- Route `/account/inbox`. Account pages open for every signed-in user, including someone with only an invitation and no active company.
- The page and the bell share one merged list, so counts always agree.
- Changes show at once and roll back with an error message if saving fails.
- Icon-only buttons get tooltips and accessible names. On small screens the folders become a horizontal row.

```
Inbox              [Search...]  [Type v]  [Mark all read]
Inbox (5)  | [ ] * Purchase Order approval     Pending
Unread     |       PO-0012 needs your approval
Starred    | [ ]   Journal Voucher approved    Jan 2
Archive    |       JV-0044 was approved
Spam       |
Trash      | 2 selected: Read  Archive  Spam  Delete
           |              [Load older]
```

## Known limits

- Like the bell, the page shows the active company's items, plus invitations and workspace user notices.
- Search, folders and counts cover loaded items. Older approval results appear after "Load older".
- An item leaves every folder when its source ends: the approval is decided, the invitation is answered, or the announcement expires.

## Tests

- Backend Jest: states are limited to their owner, bad keys and oversized batches are rejected, a partial change keeps the other fields, resubmission clears states, and the cursor returns the next page without gaps or repeats.
- Frontend: the repo has no test script, so lint, build and a manual check of every action, two-tab updates and small screens.

## Left to the builder

File and DTO names, visual details within the existing Tailwind tokens, and the cursor format.
