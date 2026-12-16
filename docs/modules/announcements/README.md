# Announcements

Super admins write announcements; users in targeted companies receive them in realtime. Source: `src/core/master/announcements/` (super admin authoring) and `src/core/announcements/` (recipient API). Models: `prisma/core/models/announcement.prisma` (Core domain). Design: `docs/superpowers/specs/2026-11-26-realtime-notifications-announcements-design.md`. Realtime signals: `docs/modules/realtime/README.md`.

## Lifecycle

- DRAFT -> PUBLISHED (publish now or at a datetime).
- PUBLISHED with a future `publishAt` -> DRAFT (unpublish).
- PUBLISHED -> ARCHIVED. ARCHIVED is final: no edits, no republish.
- DRAFT and PUBLISHED are editable. A PUBLISHED one may change `publishAt`/`expiresAt`, including extending an expired one, while `expiresAt > now`.
- Any announcement can be permanently deleted (`DELETE /api/v1/master/announcements/:id`, 204). Its company targets and user receipts cascade; an `ANNOUNCEMENT`/`DELETE` audit row keeps the title and status. Deleting a non-draft emits `announcements.changed` so it leaves open screens.
- `expiresAt` is required and must be later than `publishAt`; announcements never live forever.
- The master list derives Draft / Scheduled / Live / Expired / Archived from status and dates.

## Visibility rule

Evaluated at read time by `buildVisibleAnnouncementWhere` (`src/core/announcements/utils/announcement-visibility.util.ts`). An announcement is visible to the user in the active company when all hold:

- `status = PUBLISHED` and `publishAt <= now < expiresAt`
- `companyScope = ALL`, or the active company is in `AnnouncementCompany`
- `recipientScope = ALL_ACCOUNTS`, or the user's membership role in the active company is `ADMIN`
- the user's membership in the active company is `ACTIVE` (INVITED and SUSPENDED see nothing)

No per-user rows are written at publish time, so users who join a company or are promoted to admin while it is live still see it.

## Super admin exclusion

Super admins have no membership, so they never see announcements in any context (the CRITICAL modal never blocks a support session). They check them on the master view page.

## Time handling

`publishAt` and `expiresAt` are full datetimes stored in UTC. The frontend shows Asia/Manila time. Scheduled announcements appear on the next refetch after `publishAt`; no scheduler pushes them.

## Recipient API (`JwtAuthGuard`)

- `GET /api/v1/announcements/active` returns `{ announcements: [{ id, title, body, severity, publishAt, expiresAt, isRead, isAcknowledged }] }`, newest `publishAt` first. Read state comes from the user's own receipt.
- `PATCH /api/v1/announcements/:id/read` upserts the receipt with `readAt`.
- `PATCH /api/v1/announcements/:id/acknowledge` is CRITICAL only (400 otherwise) and also sets `readAt`.
- Both PATCH routes re-check visibility and return 404 when the announcement is not visible, 400 for a malformed id. Each emits `announcements.changed` to `user:{id}` so other tabs sync.
- Receipts are per user, not per company: reading in one company marks it read everywhere.
