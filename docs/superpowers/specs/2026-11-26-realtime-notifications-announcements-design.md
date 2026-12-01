# Realtime notifications (Socket.IO) + system announcements — design

Date: 2026-11-26 · Repos: `gr8bookslite-backend`, `gr8bookslite-frontend`

## Intent

1. Give the platform a realtime channel so users see notifications the moment they happen instead of on the next 60 s poll. It must be general-purpose: notifications first, but other modules (e.g. dashboards) will reuse it to refresh live data.
2. Turn the super admin **Announcements** screen (today a placeholder, `app/(platform)/master/announcements` → `MasterPreviewPage`) into a real system-notification tool: the super admin writes an announcement, picks who receives it, and recipients get it in realtime.

Ordering: realtime layer first, then announcements on top of it.

## Goals

- One authenticated Socket.IO connection per browser tab, reusable by any module.
- Approval outcome notifications (existing `user_notifications`) arrive in realtime.
- Super admin can create, schedule, publish, edit and archive announcements with targeting and severity.
- Late joiners see an announcement while it is live (see Targeting).

## Non-goals

- Redis adapter / multi-instance fan-out (staging runs a single PM2 fork instance; add `@socket.io/redis-adapter` if instances ever exceed 1).
- Email, SMS, mobile push, per-user targeting, targeting by plan or branch.
- Wiring dashboards to realtime now — only the event contract that lets them do it later.
- Replacing REST: the API stays the source of truth.

## Anti-goals (failure even if it "works")

- Socket messages that carry tenant data, bypassing the REST permission checks.
- A user seeing an announcement or signal for a company they are not an active member of.
- Accepting a normal long-lived access token on the socket handshake (tokens would leak into socket URLs/logs).
- Announcements that never expire.

## Constraints (from the code)

- Auth: the access token is an HttpOnly cookie read only by the Next route handler `app/api/backend/[...path]/route.ts`, which forwards it as a Bearer token. Next route handlers cannot proxy WebSockets, so the browser must talk to the backend directly.
- Backend guard `JwtAuthGuard` re-validates every request via `AccessControlService.resolveAuthUser(payload)` (user, membership, company, subscription). The JWT payload is `{ sub, companyId, role, systemRole, membershipRole, companyRoleId }`.
- CORS: `app.setup.ts` allows origins from `CORS_ALLOWED_ORIGINS`; the socket server must use the same list.
- Membership roles are `ADMIN | USER` (`prisma/core/models/workspace.prisma`); super admin is `User.systemRole = SUPER_ADMIN`, master controllers use `@UseGuards(JwtAuthGuard, RolesGuard) @Roles(AppRole.SUPER_ADMIN)`.
- Announcements are platform-wide → **Core** domain, accessed through the Core Prisma client (`src/prisma/core-prisma.service.ts`), not the legacy global `PrismaService`. `user_notifications` stays in Books.
- Deploy: GitHub Actions → self-hosted Windows, PM2 single instance (`ecosystem.config.cjs`, port 3002) behind IIS reverse proxy (ARR).

## Approaches considered

**Socket auth**
- **A. Short-lived socket ticket — chosen.** Frontend calls `POST /api/backend/realtime/ticket` through the existing proxy; backend returns a 60 s JWT; the browser connects to the backend with it. Works locally unchanged; IIS only needs WebSocket support. Cost: one tiny request per (re)connect.
- B. Same-origin `/socket.io` via IIS rewrite with the cookie. Rejected: extra IIS rule, backend must parse the frontend's cookie, no reliable WS proxy in Next dev.

**Message content**
- **A. Invalidation signals — chosen.** Events say "X changed" (`notifications.changed`, `announcements.changed`, `data.changed`); the client refetches via React Query. Permissions stay in REST; a missed event self-heals on the next fetch; dashboards reuse it.
- B. Full payloads over the socket. Rejected: duplicates permission/shape logic and drifts from the API.

**Display**: severity decides (picked by the user) — INFO → bell, WARNING → bell + dismissible banner, CRITICAL → bell + blocking modal that must be acknowledged.

## Design

### 1. Backend realtime module — `src/core/realtime/`

Dependencies: `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io` (backend); `socket.io-client` (frontend).

- `RealtimeController` — `POST /api/v1/realtime/ticket`, guarded by `JwtAuthGuard`. Returns `{ ticket, expiresIn: 60 }`. The ticket is signed with a **separate secret derived from the JWT secret** (`HMAC-SHA256(JWT_SECRET, 'realtime-ticket')`), `audience: 'realtime'`, `expiresIn: 60`, so `JwtStrategy` rejects tickets on REST routes without any change to existing auth *(builder's call: avoids touching approved global auth behavior)*; payload = the caller's `JwtPayload` fields (so the gateway can call `resolveAuthUser`).
- `RealtimeGateway` — Socket.IO namespace `/realtime`, default path `/socket.io`, CORS from `CORS_ALLOWED_ORIGINS`. On connection: read `handshake.auth.ticket`, verify with `audience: 'realtime'` (reject tokens without it), call `AccessControlService.resolveAuthUser`, then join rooms:
  - `user:{userId}`
  - `company:{companyId}` (when the ticket has a company)
  - `company:{companyId}:admins` (when membership role is `ADMIN`)
  - `platform`
  Failure → `socket.disconnect(true)` with an `unauthorized` error.
- `RealtimeService.emit(room, event, payload)` — the only API other modules use. Injected wherever a change happens; **emit after the DB transaction commits**.
- Long-lived connections: the socket is only re-validated at connect. Acceptable because signals carry no tenant data; a suspended user's next REST fetch fails. The client reconnects (new ticket, new validation) on company switch and logout.

### 2. Event contract (all payloads are ids/scope only, never records)

| Event | Room | Payload | Client reaction |
|---|---|---|---|
| `notifications.changed` | `user:{id}` | `{ source: 'approval' }` | invalidate notifications query |
| `approvals.changed` | `company:{id}` | `{ moduleScope }` | invalidate pending-approvals query |
| `announcements.changed` | `platform` or `company:{id}` | `{}` | invalidate active-announcements query |
| `data.changed` | `company:{id}` | `{ resource: string }` | reserved for dashboards/modules (no emitters in this work) |

Initial emitters *(scope call)*: approval decide in `approval-management.service.ts` → `notifications.changed` to the requester (move the emit out of `notifyRequesterOfDecision`, which runs inside the transaction, to after commit) and `approvals.changed` to the company; announcement publish/update/unpublish/archive → `announcements.changed`; read/acknowledge → `announcements.changed` to `user:{id}` so other tabs sync. The ~15 module submit paths (`resolve*SubmissionStatus` callers in sales, purchasing, cash disbursement) are **not** wired in this work, so the pending-approvals query keeps its 60 s poll; wiring them is a follow-up.

### 3. Announcements data model (Core)

```prisma
enum AnnouncementSeverity       { INFO WARNING CRITICAL }
enum AnnouncementCompanyScope   { ALL SELECTED }
enum AnnouncementRecipientScope { ALL_ACCOUNTS ADMINS_ONLY }
enum AnnouncementStatus         { DRAFT PUBLISHED ARCHIVED }

model Announcement {
  id             String   @id @default(uuid()) @db.Uuid
  title          String   @db.VarChar(160)
  body           String   @db.VarChar(2000)        // plain text, no HTML
  severity       AnnouncementSeverity
  companyScope   AnnouncementCompanyScope
  recipientScope AnnouncementRecipientScope
  status         AnnouncementStatus @default(DRAFT)
  publishAt      DateTime?                          // set on publish; may be future
  expiresAt      DateTime                           // required, must be > publishAt
  createdById    Int
  updatedById    Int?
  createdAt      DateTime @default(now())
  updatedAt      DateTime? @updatedAt
  companies      AnnouncementCompany[]
  receipts       AnnouncementReceipt[]
  @@index([status, publishAt, expiresAt])
}

model AnnouncementCompany {        // only used when companyScope = SELECTED
  announcementId String @db.Uuid
  companyId      Int
  @@id([announcementId, companyId])
  @@index([companyId])
}

model AnnouncementReceipt {        // per user, not per company
  announcementId String @db.Uuid
  userId         Int
  readAt         DateTime?
  acknowledgedAt DateTime?          // CRITICAL only
  @@id([announcementId, userId])
}
```

Migration is hand-written SQL in `prisma/core/migrations/` (the `--name` flag is rejected by `db:migrate:core:local`). Snake_case table/column mapping follows existing Core models.

### 4. Targeting and visibility rule

An announcement is visible to the current user in the active company when **all** hold:

- `status = PUBLISHED` and `publishAt <= now < expiresAt`
- `companyScope = ALL`, or the active company is in `AnnouncementCompany`
- `recipientScope = ALL_ACCOUNTS`, or the user's membership role in the active company is `ADMIN`
- the user's membership in the active company is `ACTIVE`

Evaluated at read time, so users who join a company or are promoted to admin after publishing see it while it is live (the "late joiners" requirement). No per-user rows are written at publish time. One receipt per user: reading it in one company marks it read everywhere.

Super admins see no announcements in any context, because `resolveAuthUser` gives them no membership. They author announcements and check them on the master view page, and the CRITICAL modal never blocks a support session *(builder's call)*.

**Lifecycle** *(builder's call)*:
- DRAFT → PUBLISHED (publish now or at a datetime).
- PUBLISHED with future `publishAt` → DRAFT (unpublish).
- PUBLISHED → ARCHIVED.
- ARCHIVED is final: no edits, no republish.
- DRAFT and PUBLISHED are editable. Editing a PUBLISHED one may change `publishAt`/`expiresAt`, including extending an expired one, as long as `expiresAt > now`.
- The master list shows derived states Draft / Scheduled / Live / Expired / Archived, computed from status + dates, and filters on them.

**Time** *(builder's call)*: `publishAt` and `expiresAt` are full datetimes stored in UTC. The form uses datetime pickers and shows Asia/Manila time.

### 5. Backend API

Master (SUPER_ADMIN, `src/core/master/announcements/`, pattern of `master-add-ons`):
- `GET master/announcements` (list, filter by status), `GET master/announcements/:id`
- `POST master/announcements` (creates DRAFT), `PATCH master/announcements/:id`
- `POST master/announcements/:id/publish` (`publishAt` = given datetime or now), `POST master/announcements/:id/unpublish` (scheduled only), `POST master/announcements/:id/archive`
- Validation: `expiresAt > publishAt` and `> now` on publish; `SELECTED` requires ≥1 existing company id; editing a PUBLISHED announcement is allowed and emits `announcements.changed` (receipts are kept). Every mutation writes a Core audit log entry.

User (`src/core/announcements/`, `JwtAuthGuard`):
- `GET announcements/active` → visible announcements with `severity`, `isRead`, `isAcknowledged`
- `PATCH announcements/:id/read`, `PATCH announcements/:id/acknowledge` (CRITICAL only; also sets `readAt`)
- Both re-check visibility; 404 when not visible.

Regenerate `openapi.json` and the frontend Orval client together.

### 6. Frontend

- **Realtime client** (`packages/src/platform/`): a `RealtimeProvider` mounted in `AppShell` fetches a ticket via `/api/backend/realtime/ticket` and connects to `NEXT_PUBLIC_REALTIME_URL` (backend origin, e.g. `http://localhost:3000`) namespace `/realtime`, fetching a fresh ticket on every reconnect. Reconnects when the active company changes. Hooks: `useRealtimeEvent(event, handler)` and `useRealtimeInvalidate(event, queryKey)`. Placement follows `AGENTS.md` (hooks in `hooks/`, constants in `constants/`, types in `types/`).
- **Bell**: `useMainLayout` merges active announcements into `MainNotification` with an "Announcement" tag and severity; read uses the new endpoint. The notifications query's 60 s `refetchInterval` becomes a 5 min fallback. The pending-approvals query stays at 60 s until submit paths emit.
- **WARNING banner**: strip at the top of `AppShell` for unread WARNING announcements; dismiss = mark read.
- **CRITICAL modal**: blocking modal for unacknowledged CRITICAL announcements, one at a time, "Acknowledge" button; cannot be closed otherwise.
- **Master screen**: replace `MasterPreviewPage` at `master/announcements` with the list pattern (`ModuleHeader` + `ModuleStatisticCards` + table: title, severity, audience summary, status, publish/expiry) and `add`, `edit/[recordId]`, `view/[recordId]` routes like `master/default-roles`. Form: title, body, severity, companies (All / Selected + multi-select of companies), recipients (All accounts / Company admins only), publish now or at date, expiry (required). Actions: Save draft, Publish, Archive. Update `ModulePreviewData`, `FRONTEND_MAP.md`, and help data accordingly.

### 7. Deployment (staging)

- IIS: install the **WebSocket Protocol** Windows feature on the host and confirm the ARR reverse-proxy rule for the backend site forwards `/socket.io/*` (Upgrade headers pass through once the feature is on). Socket.IO's 25 s ping keeps the connection inside ARR idle timeouts. If WebSockets are blocked, Socket.IO falls back to long-polling, so it degrades rather than breaks.
- Backend env: none new (reuses JWT secret and `CORS_ALLOWED_ORIGINS`).
- Frontend env: add `NEXT_PUBLIC_REALTIME_URL` to `.env.example`, `.env.local`, and the staging deploy config.
- PM2 stays single-instance; document that scaling out requires the Redis adapter.
- Write a short deploy note in the backend docs listing the IIS step.

### 8. Tests

- Backend specs: ticket audience/expiry rejection (plain access token refused); room assignment by role; visibility rule (all four conditions incl. late joiner and expired); master validation (expiry, SELECTED with no companies); emit-after-commit in approval outcome.
- Frontend: lint + build; manual check of bell, banner, modal, and two-tab realtime delivery.

### 9. Docs

New `docs/modules/realtime/` and `docs/modules/announcements/` in the backend (event contract, visibility rule, deploy note).

## Left to the builder

- Exact file and DTO names, mapper shapes, and the order of PRs (suggested: realtime module + approval emitters → announcements backend → frontend).
- Banner and modal visual details within existing Tailwind tokens.
- Whether scheduled announcements get pushed at `publishAt` (shortcut accepted: they appear on the next refetch; no scheduler needed now).
