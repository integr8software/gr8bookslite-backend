# Realtime Notifications + System Announcements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an authenticated Socket.IO channel that pushes "something changed" signals, deliver approval outcomes in realtime with it, and build super admin announcements (targeting, severity, lifecycle) on top.

**Architecture:** A backend `RealtimeModule` (gateway plus emit service) accepts only 60 s tickets signed with a derived secret, and puts each socket in user, company, admin and platform rooms. Modules emit invalidation events after commit. The frontend keeps one socket per tab and invalidates React Query keys when events arrive. Announcements live in Core. Who can see one is worked out when someone reads, from targeting plus the session's membership.

**Tech Stack:** NestJS 11, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, Prisma (Core domain), Jest; Next.js 16 / React 19, `socket.io-client`, TanStack Query, Orval.

**Spec:** `gr8bookslite-backend/docs/superpowers/specs/2026-11-26-realtime-notifications-announcements-design.md` — read it before starting any task.

## Global Constraints

- Branch `feature/realtime-announcements` in **both** repos, created from `develop`. Never commit to `develop`.
- Backend commands use `corepack pnpm`. Verify with `corepack pnpm test -- <spec>`, `corepack pnpm run typecheck`, and `corepack pnpm run lint:check`. Never run `lint`, because it applies `--fix`.
- Frontend verification is `pnpm lint` and `pnpm build`. There is no frontend test runner.
- Announcements use `CorePrismaService` (`src/prisma/core-prisma.service.ts`). Never use the legacy `PrismaService`.
- Socket payloads carry ids or scope only, never records.
- Ticket: secret `createHmac('sha256', getJwtSecret(config)).update('realtime-ticket').digest('hex')`, `audience: 'realtime'`, `expiresIn: 60`.
- Gateway namespace is `/realtime` on the default path `/socket.io`. CORS comes from `CORS_ALLOWED_ORIGINS`, parsed the way `src/app.setup.ts` parses it.
- Rooms are `user:{userId}`, `company:{companyId}`, `company:{companyId}:admins` and `platform`.
- Events are `notifications.changed`, `approvals.changed`, `announcements.changed` and `data.changed`.
- Announcement fields:
  - `title` up to 160 characters.
  - `body` up to 2000 characters, plain text.
  - `expiresAt` is required and must be after both `publishAt` and now when publishing.
  - `SELECTED` needs at least one existing company.
- ARCHIVED is final. Only a scheduled announcement (PUBLISHED with `publishAt` in the future) can be unpublished.
- Super admins never receive announcements.
- Frontend routes are `/master/announcements`, `/add`, `/edit/[recordId]` and `/view/[recordId]`. Follow the `AGENTS.md` placement rules: no hooks, constants or validation in `ui/`.
- Regenerate `openapi.json` (backend) and the Orval client (frontend) together. Afterwards, check for dropped `WarehouseStock*ResponseDto` types and restore them if needed.

## Review Focus

1. **A ticket used as a REST Bearer token** must get 401. Test it in Task 1.
2. **A user in companies A and B, announcement targeted at A**, must not see it while in company B. Test it in Task 5.
3. **INVITED or SUSPENDED members, and expired announcements still stored as PUBLISHED**, are invisible, and read/acknowledge returns 404 for them. Test it in Task 5.
4. **Switching company with the socket open** must reconnect with a new ticket and move the socket to the new company's rooms. This is a manual check in Task 6.
5. **An approval decision that rolls back** must not emit `notifications.changed`. Test it in Task 2.

---

### Task 1: Realtime module (ticket, gateway, emit service)

**Files:**
- Create: `src/core/realtime/realtime.module.ts`, `realtime.controller.ts`, `realtime.gateway.ts`, `realtime.service.ts`, `utils/realtime-ticket.util.ts`, `dto/realtime-ticket-response.dto.ts`
- Create tests: `src/core/realtime/utils/realtime-ticket.util.spec.ts`, `src/core/realtime/realtime.gateway.spec.ts`
- Modify: `src/core/core.module.ts` to import `RealtimeModule`; `package.json` to add `@nestjs/websockets`, `@nestjs/platform-socket.io` and `socket.io`, using the versions matching `@nestjs/core` ^11.
- Modify: `src/app.setup.ts` to export the CORS origin parser as `parseCorsAllowedOrigins(config: ConfigService): string[]`, so the gateway can reuse it.

**Interfaces:**
- Produces:
  - `deriveRealtimeTicketSecret(baseSecret: string): string`
  - `RealtimeAudience = 'realtime'`
  - `RealtimeRooms`: `{ user(id: number): string; company(id: number): string; companyAdmins(id: number): string; platform: 'platform' }`
  - `RealtimeEvent = 'notifications.changed' | 'approvals.changed' | 'announcements.changed' | 'data.changed'`
  - `RealtimeService.emit(room: string | string[], event: RealtimeEvent, payload?: Record<string, unknown>): void`
  - `RealtimeModule` exports `RealtimeService`
  - `POST /api/v1/realtime/ticket` returns `{ ticket: string; expiresIn: 60 }`

- [ ] **Step 1: Branch both repos.** Run `git switch -c feature/realtime-announcements` in each repo.
- [ ] **Step 2: Write the failing ticket util spec:**
  - `deriveRealtimeTicketSecret('s')` is stable across calls and `!== 's'`.
  - A token signed by `JwtService` with the derived secret and `audience: 'realtime'` **fails** `verifyAsync(token, { secret: 's' })`. This is Review Focus #1: the REST strategy uses the base secret.
- [ ] **Step 3: Write the failing gateway spec.** Mock `JwtService`, `AccessControlService` and `ConfigService`:
  - `handleConnection` with no ticket → `socket.disconnect(true)`.
  - A ticket without `aud: 'realtime'` → disconnect.
  - When `resolveAuthUser` throws → disconnect.
  - A valid ADMIN in company 7, user 3 → joins `['user:3','company:7','company:7:admins','platform']`.
  - A valid USER → no `:admins` room.
  - `companyId: null` → only `user:3` and `platform`.
- [ ] **Step 4: Run it and confirm it fails.** `corepack pnpm test -- src/core/realtime`. Expected: FAIL (modules missing).
- [ ] **Step 5: Install dependencies and implement.**
  - The gateway uses `@WebSocketGateway({ namespace: '/realtime', cors: { origin: <parsed list>, credentials: true } })` with `OnGatewayConnection`. It reads `socket.handshake.auth.ticket` and verifies with the derived secret and `audience`.
  - Rooms are joined from `resolveAuthUser`'s `membershipRole`. Errors are logged, and the socket gets `emit('unauthorized')` then `disconnect(true)`.
  - `RealtimeService` holds the server through `@WebSocketServer()` on the gateway and does `server.to(room).emit(event, payload ?? {})`.
  - The controller uses `@UseGuards(JwtAuthGuard)` with `@CurrentUser()`. It signs the JWT payload fields `sub, companyId, role, systemRole, membershipRole, companyRoleId`.
  - The module imports `AuthModule` (for `JwtModule`) and `AccessControlModule`.
- [ ] **Step 6: Run the tests and confirm they pass.** `corepack pnpm test -- src/core/realtime`, then `corepack pnpm run typecheck`.
- [ ] **Step 7: Smoke test.** Run `corepack pnpm run dev`. Call `POST /api/v1/realtime/ticket` with a Bearer token and expect 201 with a ticket. Call any guarded GET using the *ticket* as Bearer and expect 401.
- [ ] **Step 8: Commit.** `feat(realtime): add socket.io gateway with short-lived tickets`

### Task 2: Approval decisions emit after commit

**Files:**
- Modify: `src/books/system-administration/approval-management/approval-management.service.ts`. This covers `notifyRequesterOfDecision` (~974) and its three callers: approve (~821), disapprove (~900) and return (~968).
- Modify: the approval-management module, to import `RealtimeModule`.
- Test: `src/books/system-administration/approval-management/approval-management.service.spec.ts`. Extend it if it exists, otherwise create a focused spec.

**Interfaces:**
- Consumes: `RealtimeService.emit`, `RealtimeRooms`
- Produces: `notifyRequesterOfDecision(...)` now returns `Promise<number | null>`, the requester user id it notified.

- [ ] **Step 1: Write failing tests.**
  - After a completing approve, `realtime.emit` is called with `('user:<requesterId>','notifications.changed',{ source: 'approval' })` and `('company:<companyId>','approvals.changed',{ moduleScope })`. The emit happens only after `$transaction` resolves.
  - When `$transaction` rejects, `emit` is not called (Review Focus #5).
  - A non-completing approve emits only `approvals.changed`.
- [ ] **Step 2: Run them and confirm they fail.** `corepack pnpm test -- approval-management.service`
- [ ] **Step 3: Implement.** Each `$transaction` callback returns the requester id from `notifyRequesterOfDecision`, or `null`. After `await`, emit `notifications.changed` when the id is non-null, and always emit `approvals.changed`. Do not change what the transaction writes.
- [ ] **Step 4: Run them and confirm they pass.** Rerun the spec and typecheck.
- [ ] **Step 5: Commit.** `feat(approvals): emit realtime signals after decision commits`

### Task 3: Announcement schema and migration (Core)

**Files:**
- Create: `prisma/core/models/announcement.prisma`. Check how `prisma/core/prisma.config.ts` picks up model files. If it uses a fixed list rather than the folder, add the file to it.
- Create: `prisma/core/migrations/20261126090000_add_announcements/migration.sql`, hand-written. `--name` is rejected locally.

**Interfaces:**
- Produces:
  - Prisma models `Announcement`, `AnnouncementCompany` and `AnnouncementReceipt`, with the enums exactly as in spec §3.
  - Tables `announcements`, `announcement_companies` and `announcement_receipts`, with snake_case columns.
  - `announcement_companies.announcement_id` and `announcement_receipts.announcement_id` use FK `ON DELETE CASCADE`.

- [ ] **Step 1: Write the models.** Copy spec §3 and add `@map`/`@@map` to snake_case. There are no FKs to `User`/`Company` relations beyond plain `Int` columns: keep `createdById`, `companyId` and `userId` as plain ints with indexes, matching the `user_notifications` style.
- [ ] **Step 2: Write the migration SQL** to match: `CREATE TYPE` for each enum, three tables, the primary keys, the indexes `announcements_status_publish_at_expires_at_idx` and `announcement_companies_company_id_idx`, and the cascading FKs.
- [ ] **Step 3: Apply and validate.**
  ```
  corepack pnpm run db:migrate:core:local
  corepack pnpm run db:validate:local
  corepack pnpm run db:verify-migrations:local
  corepack pnpm run db:generate:local
  ```
  Expected: the migration applies and verify reports no drift.
- [ ] **Step 4: Commit.** `feat(core): add announcements schema`

### Task 4: Master announcements API (super admin)

**Files:**
- Create: `src/core/master/announcements/` containing:
  - `master-announcements.module.ts`, `master-announcements.controller.ts` and `master-announcements.service.ts`
  - `dto/create-master-announcement.dto.ts`, `dto/update-master-announcement.dto.ts`, `dto/publish-master-announcement.dto.ts` and `dto/master-announcement-response.dto.ts`
  - `mappers/MasterAnnouncement.mapper.ts`
  - `utils/announcement-state.util.ts`
- Create tests: `utils/announcement-state.util.spec.ts` and `master-announcements.service.spec.ts`
- Modify: `src/core/core.module.ts`

**Interfaces:**
- Consumes: `RealtimeService.emit`, `RealtimeRooms`, `CorePrismaService`
- Produces:
  - `AnnouncementDerivedState = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'EXPIRED' | 'ARCHIVED'`
  - `deriveAnnouncementState(a: { status; publishAt: Date | null; expiresAt: Date }, now: Date): AnnouncementDerivedState`
  - `buildAnnouncementStateWhere(state: AnnouncementDerivedState, now: Date): Prisma.AnnouncementWhereInput`
  - `getAnnouncementRooms(a: { companyScope; companyIds: number[] }): string[]`. This returns `['platform']` for ALL, otherwise `company:{id}` for each company.
  - Routes, all `@UseGuards(JwtAuthGuard, RolesGuard) @Roles(AppRole.SUPER_ADMIN)` under `master/announcements`:
    - `GET /`, with `?state=`
    - `GET /:id`
    - `POST /`, which creates a DRAFT
    - `PATCH /:id`
    - `POST /:id/publish`, with body `{ publishAt?: string }` (ISO; defaults to now)
    - `POST /:id/unpublish`
    - `POST /:id/archive`
  - The response item is `{ id, title, body, severity, companyScope, recipientScope, companyIds: number[], status, state: AnnouncementDerivedState, publishAt, expiresAt, createdAt, updatedAt }`.

- [ ] **Step 1: Write the failing util spec.**
  - `deriveAnnouncementState` covers all five states, including PUBLISHED with `expiresAt <= now` → `EXPIRED` and future `publishAt` → `SCHEDULED`.
  - `getAnnouncementRooms` returns `['platform']` for ALL and `['company:1','company:2']` for SELECTED [1, 2].
- [ ] **Step 2: Write the failing service spec** with a mocked `CorePrismaService` and `RealtimeService`:
  - `publish` with `expiresAt <= publishAt` → `BadRequestException`.
  - `publish` with `expiresAt <= now` → `BadRequestException`.
  - Create or update with `companyScope: SELECTED` and `[]` → `BadRequestException`.
  - Unknown company ids → `BadRequestException`.
  - `update` on ARCHIVED → `BadRequestException`.
  - `unpublish` on LIVE → `BadRequestException`.
  - `unpublish` on SCHEDULED → status DRAFT, `publishAt` null.
  - Publish, update of a PUBLISHED one, unpublish and archive each call `realtime.emit(getAnnouncementRooms(a), 'announcements.changed')`. Draft edits do not emit.
  - Each mutation calls `createAuditLog` with `entityType: 'ANNOUNCEMENT'` and actions `CREATE | UPDATE | PUBLISH | UNPUBLISH | ARCHIVE`.
- [ ] **Step 3: Run them and confirm they fail.** `corepack pnpm test -- src/core/master/announcements`
- [ ] **Step 4: Implement.**
  - DTOs use `class-validator`: `@MaxLength(160)` for title, `@MaxLength(2000)` for body, `@IsEnum` for the enums, `@IsISO8601` for dates, and `@IsInt({ each: true })` for `companyIds`. `UpdateDto` is a `PartialType` of `CreateDto`.
  - Replace the company set inside one `$transaction`.
  - For the audit log, follow how `master-add-ons.service.ts` or `default-roles` writes Core audit logs. Use the same Core helper, with `companyId: null`.
- [ ] **Step 5: Run them and confirm they pass.** Rerun the specs, then run typecheck and `lint:check`.
- [ ] **Step 6: Commit.** `feat(master): announcements CRUD, publish lifecycle and realtime emit`

### Task 5: Recipient announcements API

**Files:**
- Create: `src/core/announcements/` containing:
  - `announcements.module.ts`, `announcements.controller.ts` and `announcements.service.ts`
  - `dto/active-announcement-response.dto.ts`
  - `utils/announcement-visibility.util.ts`
- Create tests: `utils/announcement-visibility.util.spec.ts` and `announcements.service.spec.ts`
- Modify: `src/core/core.module.ts`

**Interfaces:**
- Consumes: `AuthUser` (`companyId`, `systemRole`, `membershipRole`, `membershipStatus`), `RealtimeService`
- Produces:
  - `buildVisibleAnnouncementWhere(user: AuthUser, now: Date): Prisma.AnnouncementWhereInput | null`. It returns `null` when the user is a SUPER_ADMIN, has no `companyId`, or has a `membershipStatus` other than `ACTIVE`.
  - Routes under `announcements` with `JwtAuthGuard`:
    - `GET /active` returns `{ announcements: { id, title, body, severity, publishAt, expiresAt, isRead, isAcknowledged }[] }`, newest `publishAt` first.
    - `PATCH /:id/read`
    - `PATCH /:id/acknowledge`. This is CRITICAL only, and it also sets `readAt`.

- [ ] **Step 1: Write the failing visibility spec.**
  - `null` for SUPER_ADMIN, for `companyId` null, for INVITED and for SUSPENDED (Review Focus #3).
  - An ACTIVE USER in company 7 gets a where clause with `status: 'PUBLISHED'`, `publishAt: { lte: now }`, `expiresAt: { gt: now }`, `OR: [{ companyScope: 'ALL' }, { companies: { some: { companyId: 7 } } }]` and `recipientScope: 'ALL_ACCOUNTS'`.
  - An ADMIN gets the same but with no `recipientScope` filter.
  - The same user in company 8 gets `companyId: 8` in the OR (Review Focus #2).
- [ ] **Step 2: Write the failing service spec.**
  - `read` or `acknowledge` on an id outside the visibility where → `NotFoundException` (Review Focus #3).
  - `acknowledge` on INFO or WARNING → `BadRequestException`.
  - `read` upserts the `(announcementId, userId)` receipt with `readAt`.
  - `read` and `acknowledge` emit `('user:<id>','announcements.changed')`.
  - `findActive` maps `isRead` and `isAcknowledged` from the user's receipt.
- [ ] **Step 3: Run them and confirm they fail.** `corepack pnpm test -- src/core/announcements`
- [ ] **Step 4: Implement.** `findActive` returns `[]` when the where is `null`. Load receipts with `include: { receipts: { where: { userId } } }`. Validate ids as UUIDs using the same regex as `markUserNotificationRead`, and return 400 for bad ones.
- [ ] **Step 5: Run them and confirm they pass.** Rerun the specs, then run typecheck and `lint:check`.
- [ ] **Step 6: Regenerate OpenAPI and write docs.**
  - Run `corepack pnpm run openapi:generate`.
  - Create `docs/modules/realtime/README.md` covering the ticket flow, the rooms, the event table from spec §2, and the rule that emits happen after commit.
  - Create `docs/modules/announcements/README.md` covering the lifecycle, visibility rule, time handling and super admin exclusion.
  - Add a **staging deploy note** to the realtime doc:
    - Install the IIS "WebSocket Protocol" Windows feature.
    - Confirm the ARR rule forwards `/socket.io/*` to port 3002.
    - PM2 stays single-instance; the Redis adapter is needed before scaling out.
  - Link both docs from `docs/README.md`.
- [ ] **Step 7: Run the full backend test suite.** Run `corepack pnpm test` and `corepack pnpm run build`. Expected: all pass.
- [ ] **Step 8: Commit.** `feat(announcements): recipient visibility, read/acknowledge, docs and openapi`

### Task 6: Frontend realtime client and approval invalidation (frontend repo)

**Files:**
- Modify: `packages/package.json` to add `socket.io-client`; `.env.example` and `.env.local` to add `NEXT_PUBLIC_REALTIME_URL=http://localhost:3000`.
- Run `pnpm api:generate`. Restore the `WarehouseStock*ResponseDto` types if the diff drops them.
- Create:
  - `packages/src/platform/services/realtime/RealtimeSocket.ts`
  - `packages/src/platform/services/realtime/RealtimeApi.ts`
  - `packages/src/platform/constants/realtime/RealtimeConstants.ts`
  - `packages/src/platform/types/realtime/RealtimeTypes.ts`
  - `packages/src/platform/hooks/realtime/useRealtimeConnection.ts`
  - `packages/src/platform/hooks/realtime/useRealtimeInvalidate.ts`
- Modify: `packages/src/platform/hooks/app-shell/useMainLayout.ts` (~210–222)

**Interfaces:**
- Produces:
  - `RealtimeEvents`, a const with the four event names.
  - `GetRealtimeTicket(): Promise<string>`, which POSTs `/realtime/ticket` through `ApiClient`.
  - `useRealtimeConnection(companyId: number | null, enabled: boolean): void`
  - `useRealtimeInvalidate(event: RealtimeEventName, queryKey: QueryKey): void`
  - `RealtimeSocket`, a module singleton with `connect(): void`, `disconnect(): void`, `on(event, handler): () => void` (returns unsubscribe).

- [ ] **Step 1: Implement `RealtimeSocket`.** Use `io(\`${NEXT_PUBLIC_REALTIME_URL}/realtime\`, { autoConnect: false, auth: (cb) => GetRealtimeTicket().then((ticket) => cb({ ticket })) })`. The `auth` function form fetches a fresh ticket on every (re)connect.
- [ ] **Step 2: Implement `useRealtimeConnection`.** It connects when `enabled`. When `companyId` changes it does a `disconnect()` followed by `connect()` (Review Focus #4), and it disconnects on unmount or logout.
- [ ] **Step 3: Implement `useRealtimeInvalidate`.** It subscribes on mount and calls `queryClient.invalidateQueries({ queryKey })`.
- [ ] **Step 4: Wire it into `useMainLayout`.**
  - Call `useRealtimeConnection(storedActiveCompanyId, Boolean(accessToken) && isAuthSessionReady)`.
  - `notifications.changed` invalidates `ApprovalManagementQueryKeys.notifications(...)`.
  - `approvals.changed` invalidates `ApprovalManagementQueryKeys.transactions(...)`.
  - Change the notifications query's `refetchInterval` to `300_000`. Keep the transactions query at `60_000`.
- [ ] **Step 5: Verify.** `pnpm lint && pnpm build` must pass. Manual check with backend and frontend both running and two browsers logged in as requester and approver:
  - Approving shows the requester's bell update within about a second.
  - Switching company in one tab moves the socket: check the network tab for a new handshake with a new ticket.
- [ ] **Step 6: Commit.** `feat(realtime): socket client and approval notification invalidation`

### Task 7: Announcements for recipients (bell, banner, critical modal)

**Files:**
- Create:
  - `packages/src/platform/services/announcements/AnnouncementApi.ts`, which wraps the generated client: `GetActiveAnnouncements`, `MarkAnnouncementRead` and `AcknowledgeAnnouncement`.
  - `packages/src/platform/services/announcements/AnnouncementQueryKeys.ts`, with `active(companyId)`.
  - `packages/src/platform/hooks/app-shell/useActiveAnnouncements.ts`
  - `packages/src/platform/ui/app-shell/announcements/AnnouncementBanner.tsx`
  - `packages/src/platform/ui/app-shell/announcements/AnnouncementCriticalModal.tsx`
- Modify:
  - `packages/src/platform/data/app-shell/main-layout/NotificationData.ts`, to add `getAnnouncementNotifications(records): MainNotification[]`.
  - `packages/src/platform/types/app-shell/MainLayoutDomainTypes.ts`, to add optional `tag?: 'Announcement'` and `severity?` on `MainNotification`.
  - `useMainLayout.ts` to merge announcements and route reads to `MarkAnnouncementRead`.
  - `NotificationList.tsx` to render the tag and severity.
  - `AppShell.tsx` to render the banner and modal.

**Interfaces:**
- Consumes: `useRealtimeInvalidate`, `RealtimeEvents.announcementsChanged`
- Produces: `useActiveAnnouncements(companyId)` returns `{ announcements, bannerAnnouncements, criticalAnnouncement, markRead(id), acknowledge(id) }`.
  - `bannerAnnouncements` are the unread WARNING ones.
  - `criticalAnnouncement` is the oldest unacknowledged CRITICAL one, or `null`.
  - The query refetches every 5 minutes and on window focus, so scheduled announcements show up without a scheduler.
  - `announcements.changed` invalidates it.

- [ ] **Step 1: Implement the service, query keys and hook.**
- [ ] **Step 2: Add the bell items.** Announcement notifications get id `announcement-${id}`, `href` set to `undefined`, and the tag. Clicking marks them read.
- [ ] **Step 3: Build the banner.** It sits at the top of the content area inside `AppShell`, shows the WARNING title and body, and has a close button that calls `markRead`. Use the `coralpink` or `citron` tokens. Give it `role="status"`.
- [ ] **Step 4: Build the critical modal.** It shows `criticalAnnouncement` and has no close button, no Esc dismissal and no backdrop click. The single "Acknowledge" button calls `acknowledge`. It uses `role="alertdialog"` with focus trapped on the button.
- [ ] **Step 5: Verify.** `pnpm lint && pnpm build` must pass. Then manual checks:
  - Publish INFO, WARNING and CRITICAL announcements through Swagger. Each one appears immediately in an open tab.
  - A company admin sees ADMINS_ONLY announcements; a regular user doesn't.
  - Acknowledging CRITICAL in one tab clears it in the other tab.
- [ ] **Step 6: Commit.** `feat(announcements): bell, warning banner and critical modal`

### Task 8: Master announcements screens (frontend repo)

**Files:**
- Create `types`, `constants`, `services`, `hooks`, `validations` and `ui` under `packages/src/platform/*/master/announcements/`, mirroring `master/default-roles`:
  - `MasterAnnouncementTypes.ts`
  - `MasterAnnouncementConstants.ts`, with severity, scope and state labels
  - `MasterAnnouncementApi.ts`
  - `useMasterAnnouncementListPage.ts` and `useMasterAnnouncementFormPage.ts`
  - `MasterAnnouncementValidation.ts` (Zod)
  - `MasterAnnouncementListPage.tsx`, `MasterAnnouncementTable.tsx` and `MasterAnnouncementFormPage.tsx`
- Create routes: `app/(platform)/master/announcements/add/page.tsx`, `edit/[recordId]/page.tsx` and `view/[recordId]/page.tsx`.
- Modify: `app/(platform)/master/announcements/page.tsx` to render `MasterAnnouncementListPage`. Remove the `announcements` entry from `ModulePreviewData.ts` if nothing else references it. Update `FRONTEND_MAP.md`.

**Interfaces:**
- Consumes:
  - The Task 4 routes, through the generated client.
  - Company options from `fetchMasterDefaultRoleContext()` (`companies`).
  - The `MasterDefaultRoleCompanySelector` component, reused as-is.
- Produces: none for later tasks.

- [ ] **Step 1: Write the Zod schema.** Title 1–160 characters, body 1–2000. `expiresAt` is required and must be after `publishAt` (or after now when publishing now). `companyIds.length >= 1` when `companyScope = 'SELECTED'`.
- [ ] **Step 2: Build the list page.**
  - `ModuleHeader` plus `ModuleStatisticCards`, with counts for Live, Scheduled, Draft and Expired.
  - Table columns: title, severity badge, audience summary ("All companies · All accounts" or "3 companies · Admins only"), state, publish and expiry.
  - A state filter that maps to `?state=`.
- [ ] **Step 3: Build the form page** in add, edit and view modes.
  - Fields follow spec §6, with datetime-local inputs shown in Asia/Manila time and sent as ISO UTC.
  - Buttons depend on state:
    - Draft: Save, Publish.
    - Scheduled: Save, Unpublish, Archive.
    - Live and Expired: Save, Archive.
    - Archived: read-only.
- [ ] **Step 4: Verify.** `pnpm lint && pnpm build`, then run the route-shape check: `rg '/add/new|add/\[recordId\]' app packages -g '*.ts*'` should print nothing. End-to-end manual run:
  - Create SELECTED + ADMINS_ONLY + WARNING and publish now. Only that company's admins get the banner.
  - Add a new admin to that company. They see it on next load (late joiner).
  - Archive it. The banner disappears live.
- [ ] **Step 5: Commit.** `feat(master): announcements management screens`

---

## Self-review notes

- **Spec coverage:**
  - §1 → Task 1
  - §2 → Tasks 1, 2 and 6
  - §3 → Task 3
  - §4 and §5 → Tasks 4 and 5
  - §6 → Tasks 6, 7 and 8
  - §7 and §9 → Task 5, Step 6
  - §8 → the tests in each task
- **Out of scope per spec:** the module submit-path emitters, the Redis adapter, and pushing scheduled announcements at `publishAt`.
