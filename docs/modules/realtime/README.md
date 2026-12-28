# Realtime (Socket.IO)

Source: `src/core/realtime/`. Design: `docs/superpowers/specs/2026-11-26-realtime-notifications-announcements-design.md`.

Realtime is an invalidation channel only. Events say "X changed" and carry ids or scope, never records. Clients refetch through the REST API, so permissions stay in REST and a missed event heals on the next fetch.

## Ticket flow

1. The browser calls `POST /api/v1/realtime/ticket` (guarded by `JwtAuthGuard`, through the Next proxy). The response is `{ ticket, expiresIn: 60 }`.
2. The ticket is a 60 s JWT with `audience: 'realtime'`, signed with a secret derived from the JWT secret (`HMAC-SHA256(JWT_SECRET, 'realtime-ticket')`). REST routes reject it, and the socket rejects normal access tokens.
3. The browser connects directly to the backend, namespace `/realtime`, path `/socket.io`, with `handshake.auth.ticket`. CORS uses `CORS_ALLOWED_ORIGINS`.
4. The gateway verifies the ticket, calls `AccessControlService.resolveAuthUser`, and joins rooms. Any failure disconnects with `unauthorized`.
5. A fresh ticket is fetched on every reconnect, on company switch and on logout. The socket is validated only at connect.

## Rooms

| Room | Joined when |
|---|---|
| `user:{userId}` | always |
| `company:{companyId}` | the ticket has a company |
| `company:{companyId}:admins` | the membership role is `ADMIN` |
| `platform` | always |

Helpers: `RealtimeRooms` in `src/core/realtime/realtime.constants.ts`.

## Events

| Event | Room | Payload | Client reaction |
|---|---|---|---|
| `notifications.changed` | `user:{id}` | `{ source: 'approval' }` | invalidate notifications query |
| `approvals.changed` | `company:{id}` | `{ moduleScope }` | invalidate pending-approvals query |
| `announcements.changed` | `platform` or `company:{id}` | `{}` | invalidate active-announcements query |
| `data.changed` | `company:{id}` | `{ resource, actorUserId }` or `{ scope }` | refetch the open page's queries (live module tables) |

Current emitters:

- Approval decisions emit `notifications.changed` and `approvals.changed`.
- Announcement publish, update, unpublish and archive emit `announcements.changed`.
- Announcement read and acknowledge emit `announcements.changed` to `user:{id}`, so the user's other tabs sync.
- Every successful `POST`, `PUT`, `PATCH` or `DELETE` with a company context emits `data.changed` through the global `RealtimeDataChangedInterceptor` (`src/core/realtime/realtime-data-changed.interceptor.ts`). `resource` is the route pattern, such as `/api/v1/cash-vouchers/:id/status`. `/auth` and `/realtime` routes and failed requests emit nothing. The frontend `ModuleTableSyncStatus` (used by every `ModuleTable`) listens and refetches the page's active queries, debounced 500 ms.
- Chart of Accounts also emits its own `data.changed` with `{ scope }`.
- Submitting a document for approval emits `approvals.changed` through `RealtimeService.signalApprovalSubmitted(companyId, moduleScope, status)`.

Rules for `signalApprovalSubmitted`:

- Call it from every save or status-change path of a module that has an approval workflow and can reach `FOR_APPROVAL`.
- It fires only when the saved status is `FOR_APPROVAL`.
- Call it after the submit transaction commits. The approver's "needs your approval" bell item then appears at once instead of on the 60s poll.
- A path that can only save a Draft does not need it.
- A module without an approval workflow is not wired.

## Emitting

Use `RealtimeService.emit(room | rooms[], event, payload?)`. Always emit after the database transaction commits, never inside it, so clients never refetch uncommitted state.

## Staging deploy note

- IIS: install the **WebSocket Protocol** Windows feature on the host.
- Confirm the ARR reverse-proxy rule forwards `/socket.io/*` to the backend on port 3002. Socket.IO falls back to long-polling if WebSockets are blocked, so this degrades rather than breaks.
- PM2 stays single-instance (`ecosystem.config.cjs`). Scaling out requires the Redis adapter (`@socket.io/redis-adapter`), because rooms are in-memory per process.
- No new backend env var names, but `CORS_ALLOWED_ORIGINS` must include the frontend's https origin. Socket.IO's HTTP long-poll handshake comes straight from the browser (REST traffic previously went server-side through the Next proxy), so a missing origin breaks the handshake.
- The frontend needs `NEXT_PUBLIC_REALTIME_URL` (backend https origin, no `/api/v1`) set on the host before the build, because `NEXT_PUBLIC_*` values are baked in at build time.
