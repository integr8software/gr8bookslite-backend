# Access Control Security and Architecture Review

**Review date:** 2026-09-29  
**Review type:** Static, read-only source review  
**Scope:** Frontend route and navigation restrictions, session handling, backend authentication and authorization, tenant and branch scoping, representative API/service paths.  
**User-provided runtime observation:** A normal User account can open `/workspace` and see the workspace UI. This confirms the workspace page-level restriction gap described below; it does not by itself establish that every workspace API returns privileged data.  
**Follow-up implementation:** The frontend now has a centralized route-capability policy and MainLayout redirects for the Master, Workspace, and company dashboard route families. This UX change has not been runtime-verified and does not replace backend API authorization.  
**Code changes:** None.  
**Runtime validation:** Not performed. This review identifies source-level behavior; it does not claim that every endpoint was exercised against a running deployment.

## Follow-up source review — 2026-11-30

**Current Implementation:** The historical findings below are retained as review evidence. This follow-up does not certify the entire access-control system.

- **H3 addressed:** workspace audit-log reads now select only companies where the caller has an ACTIVE ADMIN membership. Super Admin keeps platform-wide read access. Ordinary members and removed administrators receive no logs. Activity recording is unchanged. Regression tests are in `src/core/workspace/audit-logs/workspace-audit-logs.service.spec.ts`.
- **H4 addressed:** an empty enabled-module list no longer admits module-scoped role grants or membership overrides. Permissions without a module relationship retain their existing behavior. Regression coverage is in `src/common/access/permissions/permission.service.spec.ts`.
- **H1/H2 remain open:** Purchase Request and Purchase Order services still rely on company-access checks on reviewed paths; the permission service still flattens branch role grants. Migrating the full purchasing workflow and all branch consumers requires coordinated authorization work and tests.
- **H5 remains unverified in this follow-up:** OCR and tax authorization were not re-audited.

Verification results for this change must come from the current check run; the historical results below are not current validation.

## Executive summary

The backend validates signed bearer tokens and rebuilds the authenticated user context using current database records. Company context switching resolves membership server-side. These controls prevent a client from gaining a new backend identity merely by changing local role state or editing a JWT payload.

Authorization after authentication is inconsistent. Some APIs check module actions and resource scope in services; other APIs stop after confirming active company membership. Branch-level roles are flattened into a single permission list, and several branch IDs are validated only as belonging to the company. This creates plausible direct-API authorization gaps even where the frontend hides routes or actions.

The most important confirmed findings are:

1. Purchase Order and Purchase Request endpoints lack consistent module-action authorization; Purchase Request status changes lack a separate approver/transition authorization check.
2. Branch scope is not consistently preserved when permissions are computed or records are queried.
3. Any non-removed company member can read workspace audit logs.
4. An empty enabled-module set is treated as allowing permission records through entitlement filtering.
5. OCR and tenant-specific tax endpoints have membership authentication but no visible feature permission check on reviewed paths.

No critical authentication bypass was confirmed in this static review. See [Findings](#findings) for severity, impact, scenarios, files, and fixes.

## 1. Current architecture

```mermaid
flowchart LR
    B[Browser]
    N[Next proxy: access-token cookie presence]
    L[Client shared layout: auth-profile UX checks]
    F[Frontend API client / BFF]
    P[Next backend proxy]
    J[Nest JwtAuthGuard + Passport JWT]
    A[AccessControlService]
    S[Controller and service]
    D[(Prisma / database)]

    B --> N
    N --> L
    B --> F --> P
    P -->|Bearer token from HttpOnly cookie or forwarded Authorization| J
    J -->|Verify signature and expiry| A
    A -->|Resolve user, membership, role, permissions, entitlements| S
    S --> D
```

The browser access token is stored in an HttpOnly cookie. The BFF forwards it as a bearer token. The backend validates the token and reconstructs the user context. Frontend route, menu, and action checks are UX controls; the backend must make the final decision for every API request.

## 2. Current authorization flow

### Frontend

- `proxy.ts` delegates route handling to [`AuthProxyGuard.ts`](../../../gr8bookslite-frontend/app/src/services/auth/AuthProxyGuard.ts). For protected paths, the proxy checks whether `gr8booksneo.accessToken` exists. It does not verify the JWT or check the user role in that code path.
- [`useMainLayout.ts`](../../../gr8bookslite-frontend/app/src/hooks/shared/main-layout/useMainLayout.ts) loads the auth profile and identifies Super Admin for master navigation. It redirects authenticated non-Super Admin profiles away from `/master/*`.
- [`MainLayout.tsx`](../../../gr8bookslite-frontend/app/src/ui/shared/main-layout/MainLayout.tsx) prevents master-route content from rendering while the client profile check is unresolved or fails.
- Sidebar, workspace/master switcher, and action visibility are based on frontend profile and permission data. These controls do not authorize API calls.
- Workspace paths can select Workspace navigation scope when a profile exists. No equivalent route-level role check was found in the shared layout path reviewed; authorization depends on the data/API path used by the page.
- The user reports that a normal User account can open `/workspace` and see the workspace UI. This is consistent with the shared-layout implementation: `activeNavigationScope` selects Workspace for an authenticated profile on a workspace path, while the denial render branch checks master routes only. This is a confirmed UI route/access gap; each API’s data authorization remains a separate question.
- Current auth code removes legacy browser-storage JWTs. The access token is held in the HttpOnly cookie; the in-memory app/auth state is not itself an authorization authority.
- Client-side JWT decoding used for fallback redirects is not signature validation. The backend independently verifies the bearer token.

### Backend

- The global NestJS guard is `ThrottlerGuard`, not authentication or authorization ([`app.module.ts`](../../src/app.module.ts)).
- Most protected controllers apply `JwtAuthGuard` explicitly. It delegates JWT verification to Passport and then calls `AccessControlService.resolveAuthUser` ([`jwt-auth.guard.ts`](../../src/core/auth/guards/jwt-auth.guard.ts)).
- Passport validates bearer-token signature and expiration ([`jwt.strategy.ts`](../../src/core/auth/strategies/jwt.strategy.ts)).
- `CompanyAccessResolver` reloads the active user and, for a company-context token, validates the active membership and company. `switchCompanyContext` reloads the user and resolves the company against its memberships ([`auth.service.ts`](../../src/core/auth/auth.service.ts)).
- `AccessControlService` derives the effective role, entitlements, permissions, and sidebar data from database state. The backend does not use a client-submitted role as the trusted role.
- `RolesGuard`, `PermissionsGuard`, `ensureModuleAction`, and company-admin helpers exist, but adoption is uneven. Many business controllers use only JWT authentication and rely on service-level checks.

## 3. Findings

### Critical

**No critical authentication bypass was confirmed in the static source review.** Protected backend routes reviewed use JWT guards, and JWT signature/expiry validation is present. This is not a runtime penetration test and does not rule out deployment/configuration issues.

### High

#### H1 — Purchasing APIs do not consistently enforce feature actions or workflow authority

**Description:** Purchase Order and Purchase Request controllers require a valid JWT, but the reviewed services generally check only active company membership. They do not consistently require the relevant module action. Purchase Request status updates accept workflow statuses including posted, disapproved, and cancelled after the membership check; no separate approver authorization or explicit transition policy was found on this path.

**Risk:** A company member without the intended purchasing permission may read or mutate records, or may advance workflow state through direct API calls.

**Exploitation scenario:** A User role lacks Purchase Request update/approval access in the UI. The user calls `PATCH /api/v1/purchasing/purchase-request/:id/status` directly with a valid session and a status body.

**Affected files:**

- [`purchase-order.controller.ts`](../../src/books/purchasing/purchase-order/purchase-order.controller.ts)
- [`purchase-order.service.ts`](../../src/books/purchasing/purchase-order/purchase-order.service.ts)
- [`purchase-request.controller.ts`](../../src/books/purchasing/purchase-request/purchase-request.controller.ts)
- [`purchase-request.service.ts`](../../src/books/purchasing/purchase-request/purchase-request.service.ts)

**Recommended fix:** Require explicit `VIEW`, `CREATE`, and `UPDATE` actions for ordinary operations. Model approval, posting, disapproval, and cancellation as separate policies. Validate current state, allowed transitions, actor authority, and company/branch ownership before updating.

#### H2 — Branch-level permissions and data scope are not consistently enforced

**Description:** Permission computation unions company-role grants with grants from every branch/unit role into one flat permission array ([`permission.service.ts`](../../src/common/access/permissions/permission.service.ts)). Several services resolve a requested branch by verifying only that it belongs to the company. Some list methods allow an omitted branch filter, which can return company-wide records.

**Risk:** A user limited to one branch may access or mutate another branch’s records within the same company.

**Exploitation scenario:** A branch-limited user calls a list/detail/write API with another branch’s ID or omits the branch filter. The service accepts a branch merely because it belongs to the active company.

**Affected files:**

- [`permission.service.ts`](../../src/common/access/permissions/permission.service.ts)
- [`module-access.util.ts`](../../src/common/utils/module-access.util.ts)
- Representative services include [`purchase-order.service.ts`](../../src/books/purchasing/purchase-order/purchase-order.service.ts), [`purchase-request.service.ts`](../../src/books/purchasing/purchase-request/purchase-request.service.ts), and transaction services with `resolveBranchUnitId` helpers.

**Recommended fix:** Keep branch/unit scope attached to each grant. Validate the requested branch against the caller’s active membership scope. Require explicit company-wide scope for unrestricted list queries and apply allowed branch IDs to list, detail, copy-source, update, and delete queries.

#### H3 — Workspace audit logs are available to any non-removed company member

**Description:** `GET /workspace/audit-logs` scopes results to companies where the caller has a non-removed membership but does not require an Admin role or audit-log permission ([`workspace-audit-logs.service.ts`](../../src/core/workspace/audit-logs/workspace-audit-logs.service.ts)). It can return up to 500 events and includes audit metadata.

**Risk:** Regular users may see actor, entity, IP address, user agent, and event metadata that should be limited to administrators or auditors.

**Exploitation scenario:** A normal company member calls the endpoint directly although the UI does not show audit navigation.

**Affected files:**

- [`workspace-audit-logs.controller.ts`](../../src/core/workspace/audit-logs/workspace-audit-logs.controller.ts)
- [`workspace-audit-logs.service.ts`](../../src/core/workspace/audit-logs/workspace-audit-logs.service.ts)

**Recommended fix:** Require a dedicated audit-view policy and apply any branch scope that the log records support. Keep activity recording separate from audit-log reading.

#### H4 — Empty enabled-module lists do not fail closed

**Description:** `PermissionService.isPermissionWithinEnabledModules` returns true if the module code is missing **or** the enabled-module list is empty ([`permission.service.ts`](../../src/common/access/permissions/permission.service.ts)). An empty entitlement set therefore does not remove module grants during permission computation.

**Risk:** A company with no enabled modules can retain permissions from stored role grants. This may allow module actions through services that rely on those permissions.

**Exploitation scenario:** A company has no usable plan modules (for example, no subscription or an empty module set) but its role still has permission records. A member invokes an API whose service checks only that permission.

**Affected files:**

- [`permission.service.ts`](../../src/common/access/permissions/permission.service.ts)
- [`access-control.service.ts`](../../src/common/access/access-control.service.ts)
- Any service using `canAccessModuleAction` / `ensureModuleAction`.

**Recommended fix:** Treat no enabled modules as deny-by-default. If some permission codes are intentionally independent of plan modules, mark those exceptions explicitly and narrowly. Add regression cases for absent subscription, empty plan, and inactive module.

### Medium

#### M1 — OCR and tenant-specific tax features do not visibly enforce feature permissions

**Description:** The OCR service checks active company access and then processes files through the OCR provider without a visible OCR module-action check on the reviewed path. Tenant-specific tax default-account endpoints use JWT protection and company context but do not visibly require a tax permission. Static/global tax reference endpoints may be intended to be broadly available; tenant mappings are different.

**Risk:** Members without feature access may use billable OCR operations or read company-specific configuration.

**Exploitation scenario:** A member calls the OCR extraction or tax-default-account endpoint directly despite the UI hiding the feature.

**Affected files:** [`ocr.service.ts`](../../src/books/ocr/ocr.service.ts), [`tax.controller.ts`](../../src/books/tax/tax.controller.ts), and [`tax.service.ts`](../../src/books/tax/tax.service.ts).

**Recommended fix:** Add module entitlement and action checks to tenant-specific paths. Add OCR usage limits. Separate global reference data from company-specific settings and protect each according to its sensitivity.

#### M2 — Workspace overview exposes platform-wide company counts to company Admins

**Description:** The route permits Super Admin and Admin. `DashboardService.getWorkspaceOverview` returns global company and active-company counts for both roles ([`dashboard.service.ts`](../../src/core/dashboard/dashboard.service.ts)). Company details are membership-scoped, but the aggregate counts are not.

**Risk:** Company Admins can infer platform-wide tenant volume and status.

**Affected files:** [`dashboard.controller.ts`](../../src/core/dashboard/dashboard.controller.ts), [`dashboard.service.ts`](../../src/core/dashboard/dashboard.service.ts).

**Recommended fix:** Return global aggregates only to Super Admin. Provide company-scoped aggregates to company Admins.

#### M3 — Normal Users can open Workspace routes; page-level role restrictions are missing

**Status:** A centralized frontend route-capability guard has since been implemented in `app/src/services/auth/AuthRouteAccess.ts` and wired through the shared MainLayout. It redirects Users away from `/workspace/*`, redirects Super Admin away from Workspace/company dashboard routes to Master, and allows company Admins and Users into company dashboard routes according to their active company context. This is a frontend UX mitigation and has not been runtime-verified; backend authorization remains separately required.

The route-family-to-capability mapping is centralized so pages do not each contain role checks. Current capability grants are still derived in frontend code from the trusted auth profile. To make those grants administrator-configurable without a frontend deployment, the backend would need to publish explicit route capabilities from a managed permission catalog and enforce the same capabilities on APIs.

**Original observation:** A normal User account opened `/workspace` and saw the workspace UI. At that point, `AuthProxyGuard` only checked access-token cookie presence, the shared layout selected Workspace scope for any authenticated profile on a workspace path, and the render guard denied Master routes only.

**Risk:** If Workspace is intended for company Admins only, normal Users can reach pages and trigger their client logic by entering URLs directly. This is a confirmed UI access-control gap. It does not by itself prove a backend authorization bypass: each workspace API still requires its own role, permission, and resource-scope checks. Some workspace APIs have separate gaps listed above.

**Affected files:** [`AuthProxyGuard.ts`](../../../gr8bookslite-frontend/app/src/services/auth/AuthProxyGuard.ts), [`useMainLayout.ts`](../../../gr8bookslite-frontend/app/src/hooks/shared/main-layout/useMainLayout.ts), [`MainLayout.tsx`](../../../gr8bookslite-frontend/app/src/ui/shared/main-layout/MainLayout.tsx), and [`app/master/layout.tsx`](../../../gr8bookslite-frontend/app/master/layout.tsx).

**Recommended follow-up:** Runtime-verify the frontend redirects and add route-capability regression coverage. Independently enforce the Admin policy on workspace APIs. If some workspace pages are intended for Users, declare their capability in the central route policy instead of adding one-off role checks to pages.

#### M4 — Frontend session endpoint stores a token without validating it

**Description:** `POST /api/auth/session` accepts any non-empty `accessToken` string and writes it to the HttpOnly cookie. `GET /api/auth/session` reports authenticated when a cookie exists ([frontend session route](../../../gr8bookslite-frontend/app/api/auth/session/route.ts)). Backend calls should still reject an invalid token.

**Risk:** Session-state confusion and avoidable protected-shell/API attempts. No backend identity takeover was confirmed from this behavior alone.

**Recommended fix:** Validate the token with the backend before setting the cookie, or limit cookie creation to trusted login and one-time handoff server flows.

#### M5 — Some lookup endpoints may disclose fields beyond the caller’s feature permissions

**Description:** Several company-scoped lookup handlers validate active membership but not a module `VIEW` permission. This can be intentional for shared form dependencies, but some lookup payloads include sensitive company data such as item cost or selling-price fields.

**Risk:** A member with access to another feature may use direct lookup endpoints to retrieve data beyond the intended module grant.

**Recommended fix:** Define a narrow lookup permission or return only fields required by the consuming feature. Review each lookup endpoint’s payload and consuming modules; do not assume that company scoping alone is sufficient.

### Low

#### L1 — Authentication is not global default-deny

**Description:** The global `APP_GUARD` is `ThrottlerGuard` only ([`app.module.ts`](../../src/app.module.ts)). Protected controllers generally declare `JwtAuthGuard` themselves, while public and custom-auth routes are handled individually.

**Risk:** A newly added controller can accidentally be exposed if its author omits the authentication guard.

**Recommended fix:** Use a global default-deny authentication guard with explicit public-route metadata. Keep per-route authorization policies separate.

#### L2 — Auth architecture documentation does not match current session behavior

**Description:** [`auth-architecture.md`](../agents/domains/auth/auth-architecture.md) describes browser storage and proxy profile behavior that differs from the inspected HttpOnly-cookie and cookie-presence proxy implementation.

**Risk:** Future changes and reviews may follow stale assumptions.

**Recommended fix:** Update the auth domain documentation to describe the current cookie, BFF forwarding, server validation, client profile guard, and remaining route UX gaps.

## 4. Role-access matrix

The matrix summarizes the reviewed feature families. `Admin` and `User` refer to company membership roles; Super Admin is the platform role. “Frontend protected” describes UX behavior, not API security.

| Module / route family | Super Admin | Company Admin | Company User | Frontend protected | Backend protected |
|---|---|---|---|---|---|
| Public auth, landing, static reference data | Public flows | Public flows | Public flows | Public routes | Public by design; auth flows have throttling and verification controls |
| `/master/*` UI | Intended access | Client redirect after profile load | Client redirect after profile load | Yes, shared client layout | Two reviewed Master API controllers explicitly require Super Admin; other pages may use mocks or non-Master APIs |
| `/workspace/*` UI | Master route is canonical | Workspace navigation intended | Centralized frontend policy redirects User | Menus plus route-family policy | Service-dependent; membership/admin checks vary |
| Workspace company/user management | Reserved-role access | Company-admin scope | Restricted in intended UX | Menus/actions are role-shaped | Service checks exist; each target-company operation needs route-level verification |
| Workspace audit logs | All companies | Membership’s companies | Membership’s companies | Navigation may hide it | JWT and company filter only; no audit-read permission found |
| Company maintenance and lookups | Broad reserved-role access | Broad reserved-role access | Varies by module | Permission-driven menus/forms | Mixed: CRUD often has module checks; some lookup routes use membership only |
| Purchase Orders / Purchase Requests | Broad reserved-role access | Broad reserved-role access | Membership-only API paths found | UI may hide actions | JWT and active company access; feature/workflow authorization is incomplete |
| Cash Advance / Advances to Suppliers | Broad reserved-role access | Broad reserved-role access | Membership-only paths found | UI may hide actions | JWT and company access in reviewed paths; audit other methods and status routes |
| Other transaction families: Sales, Journals, Cash Receipt, Cash Disbursement, AP | Broad reserved-role access | Broad reserved-role access | Often service-level module checks | Permission-shaped navigation/actions | Mixed; branch-scope consistency remains a concern |
| OCR and company tax configuration | Broad reserved-role access | Company context | Membership-only feature paths found | UI may gate feature | JWT and company context; feature permission checks not evident on reviewed paths |
| User self-profile/password | Own account | Own account | Own account | Signed-in experience | JWT; methods use authenticated user identity |
| Health, payment webhook, internal storage | Not role-based | Not role-based | Not role-based | Not applicable | Public health/reference; webhook signature and internal shared-secret controls are custom-auth paths |

### Backend endpoint inventory reviewed

The controller scan covered 70 controller files under backend `src`, including the following route families:

- Authentication and users
- Dashboard
- Master plan/package and module-system administration
- Workspace companies, users, and audit logs
- Company branch roles and branch users
- Maintenance modules and lookup APIs
- Purchasing, Sales, Cash Receipt, Cash Disbursement, Accounts Payable, and General Journal
- System Administration, approval management, reports, OCR maintenance, and transaction numbering
- Billing, Tax, OCR, AI assistant, and table preferences
- Address/reference, health, payment webhook, and internal storage

Most business controllers explicitly apply `JwtAuthGuard`. Public/custom paths include static address/reference data, health, the PayMongo webhook (signature verification), internal storage (shared-secret verification), and public methods within auth flows. A class-level JWT guard confirms authentication only; service and policy checks still determine authorization.

## 5. Tenant, ownership, and client-state observations

### JWT and role source

- JWTs are extracted from the Authorization bearer header and validated for signature and expiry.
- `AccessControlService` reloads active user and membership records. It does not accept the frontend’s role as the trusted backend role.
- Client-side JWT decoding used for redirect selection is not a server authorization mechanism.
- Changing a role string in local storage does not alter the role rebuilt by the backend.

### Company/resource ownership

- Company context switching reloads the account and resolves the requested company through current membership data.
- Many business queries use the active company ID derived from `AuthUser` and constrain Prisma queries by `companyId`; this is a positive baseline.
- Each `findOne`, nested resource, update, delete, copy-source, and export endpoint still needs ownership verification. A company filter on the parent alone may be insufficient if related IDs are accepted independently.

### Branch/resource scope

- The backend resolves active membership and branch/unit role data, and the sidebar builder can expose branch-specific navigation.
- Permission calculation unions company and all unit permissions into one flat `permissions` list.
- Multiple branch resolvers validate that an ID belongs to the company without checking caller access to that unit.
- Branch-limited users can be at risk when a list omits branch scope or when a caller supplies a same-company branch ID.

### Frontend state and sessions

- The access token is held in an HttpOnly cookie, not local/session storage.
- In-memory profile or permission state is for UX and must not be considered server authority.
- The Next proxy’s cookie-presence check is not JWT verification.
- `POST /api/auth/session` accepts a token string without validation before cookie creation; backend API authentication should still reject invalid tokens.

## 6. Recommended dual-layer authorization architecture

```mermaid
sequenceDiagram
    participant U as Browser
    participant UX as Frontend UX guard
    participant BFF as Next BFF
    participant JWT as Nest JWT guard
    participant P as Authorization policy
    participant S as Service / scoped query
    participant DB as Database

    U->>UX: Open page or choose action
    UX->>UX: Load profile; show or hide route/action
    U->>BFF: API request with HttpOnly session cookie
    BFF->>JWT: Forward bearer token
    JWT->>JWT: Verify signature, expiry, and active account
    JWT->>DB: Resolve current company membership and entitlements
    DB-->>JWT: Trusted identity and context
    JWT->>P: Check role, permission, action, company, branch
    P->>S: Authorized request with resolved scope
    S->>DB: Query constrained by company, branch, and resource ownership
    DB-->>U: Authorized response only
```

### Layer 1 — Frontend UX

- Use the auth profile to guard routes, hide unavailable navigation, disable unavailable actions, and show access-denied feedback.
- Treat client permission state as cached display data only.
- Clear session state on `401`; show an access-denied state on `403`.
- Do not infer authorization from URL segments, mutable client role state, or decoded JWT claims.

### Layer 2 — Backend enforcement

Every request should pass these checks:

1. **Authentication:** A valid signed, non-expired token represents an active user.
2. **Membership:** The active company membership is current and usable.
3. **Entitlement:** The active company plan includes the requested module; no entitlement means deny.
4. **Action:** The role or permission allows this exact action (view, create, update, export, approve/post/cancel, etc.).
5. **Branch scope:** The requested branch/unit is in the caller’s granted scope.
6. **Ownership:** The target record and related IDs belong to the active company and allowed branch.
7. **Workflow:** The operation is a permitted transition from the record’s current state for this actor.

Controllers should declare required policies. Services should enforce ownership, scope, and state transitions using server-resolved identity/context, never a caller-submitted role or company authority claim.

## 7. Recommended implementation plan

### Phase 1 — Audit existing authorization

- Generate an endpoint inventory from Nest route metadata/OpenAPI.
- For each HTTP verb, record authentication, role, permission, entitlement, company, branch, ownership, and workflow checks.
- Mark public and custom-auth routes explicitly.
- Keep this review’s confirmed gaps as regression cases.

### Phase 2 — Introduce centralized authorization middleware/guards

- Add a global default-deny authentication guard with explicit `@Public()` metadata.
- Add a policy decorator/guard for role, permission, action, and module entitlement.
- Keep record ownership and workflow checks in a service/policy with loaded resource context rather than trying to decide them in generic middleware.

### Phase 3 — Standardize role checking

- Define a single documented distinction between platform roles and company membership roles.
- Document the intended Admin bypass behavior and least-privilege implications.
- Replace implicit duplicated reserved-role rules with explicit policy behavior.
- Preserve branch/unit scope with each grant rather than unioning all branch grants.

### Phase 4 — Protect all API endpoints

- Apply an explicit policy to each route.
- Scope all reads/writes by authenticated company and allowed branch IDs.
- Separate view/create/update/export from approval, posting, disapproval, and cancellation.
- Validate ownership for every target and nested ID.
- Deny when a module entitlement is absent.

### Phase 5 — Add automated authorization tests

- Cover unauthenticated, wrong-role, missing-permission, wrong-company, wrong-branch, wrong-owner, invalid-transition, and empty-entitlement cases.
- Assert both denial and intended access for each role.
- Include direct controller/API tests, not only frontend rendering tests.

### Phase 6 — Add security QA validation

- Run tests using at least two companies and two branches with Admin and User memberships.
- Exercise requests directly against the API.
- Verify denial status and response body do not disclose protected records.
- Keep the role/API matrix as a release checklist and regression artifact.

## 8. Security testing checklist

- [ ] **Manual protected URL entry:** Non-Super Admin opens `/master/*`; confirm client redirect. Call corresponding APIs directly; confirm backend `403`.
- [ ] **Local role modification:** Change role strings in browser storage/state; confirm backend profile and API decisions are unchanged.
- [ ] **JWT payload modification:** Change the payload without a valid signature; confirm `401`.
- [ ] **Postman/curl direct API calls:** Repeat UI-blocked reads/writes outside the browser; confirm backend authorization rejects them.
- [ ] **Cross-company record access:** Use another company’s IDs and attempt context changes; confirm no data is returned or changed.
- [ ] **Cross-branch record access:** Supply a branch ID outside the user’s scope, omit branch filters, and exercise copy-source/nested-resource paths.
- [ ] **Horizontal privilege escalation:** As User, read/update another member’s or same-company user’s restricted resources.
- [ ] **Vertical privilege escalation:** As Admin/User, call Super-Admin APIs and privileged approval/status operations.
- [ ] **Missing entitlements:** Use a company with no active module entitlements; confirm module APIs deny by default.
- [ ] **Stale membership:** Remove/deactivate membership after token issuance; confirm subsequent backend requests fail.
- [ ] **Audit-log access:** As a regular User, call workspace audit APIs; confirm denial unless an explicit audit permission is granted.
- [ ] **OCR/tax access:** Call tenant-specific endpoints without feature permissions; confirm denial and no unmetered OCR processing.

## 9. File-by-file recommendations

| File | Recommendation |
|---|---|
| [`app.module.ts`](../../src/app.module.ts) | Add global default-deny authentication guard with explicit public-route metadata. |
| [`jwt-auth.guard.ts`](../../src/core/auth/guards/jwt-auth.guard.ts) | Keep this guard focused on authentication/current identity; pair it with consistent policy enforcement. |
| [`access-control.service.ts`](../../src/common/access/access-control.service.ts) | Keep canonical auth-context assembly here; document and test reserved-role behavior. |
| [`permission.service.ts`](../../src/common/access/permissions/permission.service.ts) | Deny when enabled modules are empty; preserve branch scope instead of flattening all grants. |
| [`module-permissions.util.ts`](../../src/common/utils/module-permissions.util.ts) | Standardize module action checks and extend policy input with company/branch scope. |
| [`purchase-order.service.ts`](../../src/books/purchasing/purchase-order/purchase-order.service.ts) | Add action checks and branch ownership to reads, writes, and copy-source methods. |
| [`purchase-request.service.ts`](../../src/books/purchasing/purchase-request/purchase-request.service.ts) | Add action and approval-transition policies; scope queries by company and allowed branches. |
| Cash Advance and Advances to Suppliers services | Add module/action checks and branch/ownership validation to all methods, including status and copy-source paths. |
| [`workspace-audit-logs.service.ts`](../../src/core/workspace/audit-logs/workspace-audit-logs.service.ts) | Require an explicit audit-read policy and scope logs by company/branch. |
| [`dashboard.service.ts`](../../src/core/dashboard/dashboard.service.ts) | Return global aggregates only to Super Admin; scope Admin summaries to their companies. |
| [`ocr.service.ts`](../../src/books/ocr/ocr.service.ts) | Require OCR entitlement/permission and enforce provider usage limits. |
| [`tax.controller.ts`](../../src/books/tax/tax.controller.ts) and TaxService | Protect tenant-specific tax mappings; separate global tax reference APIs from company configuration. |
| Frontend [`AuthProxyGuard.ts`](../../../gr8bookslite-frontend/app/src/services/auth/AuthProxyGuard.ts) | Keep as route UX; do not treat cookie presence or client JWT decoding as authorization. |
| Frontend [`useMainLayout.ts`](../../../gr8bookslite-frontend/app/src/hooks/shared/main-layout/useMainLayout.ts) and [`MainLayout.tsx`](../../../gr8bookslite-frontend/app/src/ui/shared/main-layout/MainLayout.tsx) | Add the intended workspace role check; currently only master-route denial is rendered. Retain backend enforcement. |
| Frontend [`app/api/auth/session/route.ts`](../../../gr8bookslite-frontend/app/api/auth/session/route.ts) | Validate token before cookie creation or restrict cookie creation to trusted auth server flows. |
| [`auth-architecture.md`](../agents/domains/auth/auth-architecture.md) | Update documentation for current HttpOnly cookie and proxy behavior. |

## 10. Review limitations

- This is a static review; no live service, database, browser, Postman, or curl attack tests were run.
- The report names representative transaction paths where the source pattern was clear. Other service methods in the listed route families require endpoint-by-endpoint verification before remediation is considered complete.
- Public health/reference routes, payment webhooks, and internal storage use different access models and should retain explicit threat models and regression tests.
- Severity can change after confirming deployment configuration, enabled plans, seeded role grants, and intended Admin/User business policies.
