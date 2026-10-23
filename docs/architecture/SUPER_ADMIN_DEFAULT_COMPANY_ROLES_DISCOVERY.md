# Super Admin Default Company Roles: Architecture Discovery

**Status:** inspection report only; no implementation is included.  
**Repositories inspected:** `gr8bookslite-backend` and `gr8bookslite-frontend`.  
**Scope note:** Findings describe the checked-out source. Existing documentation was cross-checked where possible; runtime database contents were not queried.

## 1. Executive Summary

The current architecture separates a platform module catalog, system/sidebar grouping, plan inclusion, company subscription, company/branch role permissions, and user membership reasonably clearly. The runtime access context combines these layers: plan systems determine enabled modules, a role plus membership overrides determine actions, and the sidebar is filtered by both. A Super Admin default-role management capability has no existing equivalent or global default-role catalog to reuse.

The important caveat is that this is not yet a fully dynamic module lifecycle. Modules and their one-per-module permission catalog records are registered by backend seed code (`ModuleCatalog` and `seedModules`), while module systems/sidebar templates are also seed-defined and editable through Super Admin. Plan creation selects systems. A company's entitlement is resolved from the current plan systems, system/module active flags, and active links; there is no company-local entitlement snapshot or role-permission synchronization in the inspected flow.

Company roles are company/unit scoped records. The present role-management UI is specifically branch role management: it loads an entitlement-filtered permission catalog at runtime and edits `CompanyRolePermission` rows. Onboarding creates an `ADMIN` membership, not an `ADMIN` company-role record or a set of seeded default roles. Reserved company admins bypass the ordinary permission action check, while users are evaluated through their assigned role permissions and membership overrides.

Therefore, when a new module and its permission catalog row are seeded and made entitled by the company's plan, existing companies can receive the module in their resolved entitlement/sidebar context without new role-permission rows. Existing custom roles do **not** automatically gain the new module permission. The company admin membership can still pass module access as an admin; other roles may see a new catalog entry available to configure, but their stored grant remains absent. There is no discovered propagation/synchronization mechanism for copying global role templates into existing company roles.

## 2. Current Super Admin Architecture

The inspected “Master” routes are Super Admin only, protected by `JwtAuthGuard` and `RolesGuard` with `@Roles(AppRole.SUPER_ADMIN)`. System Maintenance has APIs for systems, module assignments, status, and sidebar templates. Plan and Packages has list and create APIs in the inspected controller; the frontend exposes list/create/detail routes and related display actions. Module definitions themselves are not created through the System Maintenance API: the available-module endpoint lists active `Module` rows.

Super Admin identity is a platform `User.systemRole` (`SUPER_ADMIN`), distinct from a company's `MembershipRole` and optional `CompanyRole`. `AccessControlService` builds a special Super Admin auth object and its `hasPermission` method grants platform Super Admin and company Admin access without checking the regular permission string list.

## 3. System Maintenance Architecture

### What the area manages

System Maintenance is implemented around `ModuleSystem`, not around defining a module's permission actions. It manages:

- `ModuleSystem`: unique code, name, description, ordering, active flag.
- `ModuleSystemModule`: many-to-many system-to-module assignment with ordering and active flag.
- `ModuleSystemSidebar`: hierarchical section/container/link rows; only link rows reference modules.
- Available modules: active rows from the `Module` catalog, with code, name, description, icon, and active state.

The backend enforces unique system codes, active module codes for assignment, sidebar depth at most three, unique sidebar keys, no duplicate module links, and exactly one sidebar link per actively assigned module when saving the template. Deactivating a system changes the system active flag. Module active state is on `Module`; module assignment active state is on the join. The sidebar has `isVisible` but not its own active field.

`Module` is the canonical module identity here: globally unique `code`, name, icon, category, JSON type tags, active flag. Module permission catalog rows are separate `Permission` records related to the module. `seedModules` currently creates/upserts one permission whose code equals the module code for each catalog module. This row is what role permission records reference; actions are represented as boolean columns on the role permission row, not as distinct action catalog entities.

### Parent/child and navigation

System/module membership is many-to-many. Sidebar parent/child nesting is a self-relation on `ModuleSystemSidebar` with `SECTION`, `CONTAINER`, and `LINK` item types. A module is referenced only at a link. A system can have multiple systems' links to module identities, but the builder deduplicates resolved modules.

This is not a nested module/feature permission hierarchy. “Features” in the plan UI are derived from modules within selected systems. The source catalog does not define independent feature/action records in the inspected schema.

### Source-of-truth assessment

System Maintenance is the operational source for active system groupings and their sidebar templates. It is **not** the full source of truth for all available product modules: the module catalog and its permission row are seeded from code. Module registration requires seed/catalog changes, and frontend route/navigation metadata also exists separately. The existing frontend guide describes the module catalog/system/plan distinction, but its SQL and a few labels are illustrative and were not treated as proof of the live implementation.

## 4. Plan and Packages Architecture

### Frontend and API

The frontend's master area is under `app/src/ui/master/plan-and-packages`, with hooks under `app/src/hooks/master/plan-and-packages`, services/API mappers under `app/src/services/master/plan-and-packages`, types under `app/src/types/master/plan-and-packages`, and routes under `app/(modules)/master/subscription-plans` (including add/detail paths). The form selects systems and pricing/billing/usage/discount fields; its plan-module display is derived from the selected systems' modules.

The backend endpoint is `GET/POST /api/v1/master/plan-and-packages`, guarded for Super Admin. `MasterPlanAndPackagesService.createPlan` validates active system codes, prices, and normalized input, then creates plan rows, prices, usage rules, discount tiers, and enabled `SubscriptionPlanSystem` links. The inspected controller has no plan update/edit endpoint. Confirmed plan creation is system-based; schema also retains `SubscriptionPlanModule` as a legacy/direct plan-module relation. The entitlement service follows enabled plan systems and their active module assignments, not `SubscriptionPlan.modules`.

### Storage and identity

Plans are `SubscriptionPlan` rows identified by unique code. System bundles are `SubscriptionPlanSystem` rows with `isEnabled`. Module inclusion is indirect: plan → system → active `ModuleSystemModule` → active `Module`. `SubscriptionPlanModule` is also present and returned as `legacyModuleKeys` by the plan mapper, but not used in the inspected current entitlement resolver. Prices, usage rules, and discount tiers are separate child tables.

### Subscription and company entitlement

`CompanySubscription` connects a company to a plan and carries status, dates, billing/provider state, and optional price link. Onboarding's selected plan is validated to contain at least one module, but it does not materialize per-company module grants. `EntitlementService` finds the latest usable subscription (statuses `INCOMPLETE`, `TRIALING`, `ACTIVE`, `PAST_DUE`, `UNPAID`), then resolves its active plan systems and active system modules. It further checks active system/module flags and de-duplicates modules.

Thus Plan and Packages is the source of **commercial module entitlements as currently computed**, with qualification: its current implementation means enabled systems and their current active contents. It is not a frozen company entitlement snapshot. The legacy direct plan-module relation exists in schema but is not what current access resolution reads.

### Plan changes

The Super Admin plan controller inspected supports create/list, not editing a plan's included systems. Subscription creation, renewal, and replacement behavior also exists in billing, onboarding, workspace-company, and payment flows. Since access is computed from the latest usable subscription and current plan/system/module relations, changing the selected subscription or the referenced plan's enabled systems/active module links affects subsequent entitlement resolution. Existing role rows are not rewritten by that resolution. No role synchronization was found.

## 5. Current Role & Permission Architecture

### Company and branch roles

`CompanyRole` belongs to a company and optionally a unit. It has code, name, description, `roleType` (`ADMIN`, `USER`, `CUSTOM`), `scopeLevel`, `isSystem`, and active state. Unique identity is company + unit + code. `CompanyRolePermission` joins a role to a global `Permission` row and stores `canView`, `canCreate`, `canUpdate`, `canCancel`, `canUncancel`, and `canExport`. There are no approve/delete action columns in this model. The active backend action list is the source for the permission UI.

The current user-facing Role Management route/API is specifically branch/unit role management (`/company/units/:unitId/roles`). Creating a role writes a `CUSTOM`, branch-scoped, non-system role; updating replaces all its permission rows. The backend resolves each submitted permission code against an active permission and active module and rejects unsupported codes. Roles marked system or admin are protected from editing in the service. Company-wide role records can exist in schema and membership, but this branch role UI is not an editor for an arbitrary global role template.

### Users and overrides

`Membership` connects user and company, has `MembershipRole` (`ADMIN`/`USER`), an optional company role, status, scope, and membership-level permission overrides. `MembershipUnitAccess` can assign an optional role per unit. Runtime combines company-role permissions, unit-role permissions, and nullable per-membership overrides. `MembershipRole.ADMIN` maps to application Admin; ordinary users are evaluated as User. Application Admin is reserved and bypasses ordinary action permission checks.

### Default/system roles

The schema has `roleType` and `isSystem` metadata, but no platform-level role template model. Searches of seed architecture and role creation paths found no company default-role seed or company initialization routine that creates role/permission rows. Onboarding creates/activates a company and an `ADMIN` membership with `companyRoleId` unset. Branch role creation is performed later by company administrators. Therefore a “default role” currently means no centrally managed artifact in the inspected code; it must not be conflated with the reserved Admin membership role.

## 6. Current Database Models and Relationships

| Model/table | Purpose and important relations |
|---|---|
| `Module` / `modules` | Global module catalog; unique code; active/category/type/icon; owns permissions and system/plan links. |
| `Permission` / `permissions` | Global permission catalog row scoped to one module, unique code, active/scope flags. Current seed creates one row per module. |
| `ModuleSystem` / `module_systems` | System grouping with active/order fields. |
| `ModuleSystemModule` / `module_system_modules` | System ↔ module assignment; unique pair, order, active flag. |
| `ModuleSystemSidebar` / `module_system_sidebar` | Hierarchical navigation template; system parent relation; optional module on link. |
| `SubscriptionPlan` / `subscription_plans` | Plan and status/scope/billing metadata; child prices, rules, tiers, system/module links and subscriptions. |
| `SubscriptionPlanSystem` / `subscription_plan_systems` | Plan ↔ system inclusion and enabled flag. Current entitlement path. |
| `SubscriptionPlanModule` / `subscription_plan_modules` | Legacy/direct plan ↔ module relation; exists in schema, not consumed by current entitlement resolver. |
| `CompanySubscription` / `company_subscriptions` | Company ↔ plan with billing/subscription lifecycle state. |
| `Company` / `companies` | Tenant root; owns subscriptions, memberships, roles, units. |
| `CompanyRole` / `company_roles` | Company/unit scoped role; owns role permissions and can be assigned to memberships/unit access. |
| `CompanyRolePermission` / `company_role_permissions` | Role ↔ global permission plus action booleans. Unique role/permission pair. |
| `Membership` / `memberships` | User ↔ company; reserved membership role/status, optional company role, overrides, unit access. |
| `MembershipUnitAccess` / `membership_unit_access` | Membership ↔ unit with optional unit role. |
| `MembershipPermission` / `membership_permissions` | Nullable per-user/company action overrides for a global permission. |
| `CompanyUnit` / `company_units` | Company-owned unit/branch and role/access scope relations. |
| `User` / `users` | Global user with platform `systemRole`; tenant access comes through memberships. |

Relevant schema is in backend `prisma/schema.prisma`; join semantics above are from Prisma relations and uniqueness/index declarations. Historical migrations should be consulted before changing these models; this report did not alter schema or migrations.

## 7. Current Seeder Architecture

`prisma/seed.ts` runs central seed tasks in sequence, including `seedModules`, `seedModuleSystems`, and `seedSubscriptionPlans` (with local database guard/task wrapper). The relevant catalogs and behaviors:

- `prisma/core/seeds/moduleCatalog.ts`: hardcoded module code/name/icon/type/category catalog.
- `prisma/core/seeds/seedModules.ts`: deactivates permission/module codes omitted from catalog (plus explicit exclusions), upserts each module, then upserts one matching-code `Permission` row and activates it. It does not create company role permissions.
- `prisma/core/seeds/moduleSystemCatalog.ts` + `seedModuleSystems.ts`: hardcoded system/module/sidebar catalogs, upserts systems and assignments, removes assignments not in the catalog set, deletes/recreates sidebar rows. This seed can therefore reset the seeded system sidebar contents.
- `prisma/core/seeds/seedSubscriptionPlans.ts`: hardcoded plan/system bundles and prices; deactivates plans absent from catalog and reconciles plan-system links.
- No default company role or role permission seed was found in `prisma/seeds`, `prisma/seed.ts`, or company onboarding setup.

For a newly introduced module the current backend seed path typically requires adding its module metadata to `moduleCatalog.ts`, its system assignment/sidebar link to `moduleSystemCatalog.ts`, and the intended plan inclusion to the plan catalog (`seedSubscriptionPlans.ts`) where seeded plans govern. The seed order matters: module before systems before plans. Also update backend route/action integrations where relevant and frontend module route catalog (`ModuleCatalogData.ts`) and any specific frontend access/navigation adapters. System Maintenance can edit systems/modules/sidebar through its UI, but it cannot create the underlying module or Permission catalog record. The existing module-registration frontend guide also describes this multi-location registration burden.

Seed operations are partly idempotent via code-based upserts, but not wholly additive: absent catalog codes are deactivated, system module links not selected are deleted, sidebar trees are deleted/rebuilt, and plan system links are reconciled. No seed step backfills `CompanyRolePermission` rows for existing tenants.

## 8. Company Creation / Onboarding Role Flow

The onboarding finalization transaction activates the provisioned company, upserts a `Membership` with `role: ADMIN`, and selects/validates an existing company subscription for the selected plan. The returned token carries platform application `ADMIN`, membership `ADMIN`, and `companyRoleId: null`. It does not create CompanyRole or CompanyRolePermission rows. This is distinct from any roles an administrator later creates for branch users.

## 9. Subscription Entitlement Flow

```mermaid
flowchart LR
  MC[Module catalog and Permission rows\nseeded by backend code] --> SM[System Maintenance\nModuleSystem + assignments + sidebar]
  SM --> PP[Plan and Packages\nplan includes enabled systems]
  PP --> CS[CompanySubscription\ncompany references plan]
  CS --> ENT[EntitlementService\nlatest usable subscription]
  ENT --> C[Company / enabled module codes]
  C --> ROLE[CompanyRole + role permission rows]
  ROLE --> U[Membership / unit access / user]
  U --> AUTH[AccessControlService\npermissions and sidebar]
  ENT --> AUTH
```

This is a runtime resolution graph, not a cascading record-copy graph. Entitlements are not copied into company rows by onboarding. Role permissions are stored separately and do not derive automatically from plan inclusion. The entitlement resolver filters the user's computed permissions and sidebar modules against the current enabled-module set.

## 10. Runtime Authorization Flow

1. JWT authentication resolves the user and current company membership/context (`CompanyAccessResolver`).
2. `AccessControlService` returns special Super Admin context if platform system role is Super Admin; otherwise it resolves company context.
3. `EntitlementService` resolves enabled module codes from the latest usable subscription → active plan systems → active system-module links → active modules.
4. `PermissionService` combines company role and unit role action booleans, then applies nullable membership permission overrides; its output is filtered to enabled module codes.
5. `SidebarBuilder` filters entitled modules by permission actions (with an Admin shortcut), uses plan system sidebar templates, and adds fallback links for entitled modules absent from templates.
6. `PermissionsGuard` checks `@Permissions` requirements via `AccessControlService.hasPermission`. Missing action grants lead to HTTP 403. The `RolesGuard` checks application roles where endpoint role metadata is used.

So ordinary users are subject to **entitlement plus role permission** for module/menu visibility. Guarded API methods usually test permission strings generated from role permissions; plan entitlement filtering removes non-entitled permissions from the auth context. There is no global API rule that independently adds a plan check to every `@Permissions` check after context resolution. Application Admin/Super Admin is privileged through explicit bypass logic; endpoint-specific role guards remain applicable. The actual policy can therefore depend on route decorators and reserved-role bypasses.

No separate authorization cache was identified in this path; the auth/access context is resolved from Prisma-backed services. Frontend route guards and sidebar adapters consume backend auth/module output but are not the authoritative API authorization boundary.

## 11. New Module Lifecycle Today

```mermaid
sequenceDiagram
  participant Dev as Developer / code catalog
  participant Seed as Backend seeders
  participant SM as System Maintenance
  participant Plan as Plan and Packages
  participant Sub as Company subscription
  participant Auth as Runtime access resolution
  participant Role as Existing role
  Dev->>Seed: Add ModuleCatalog entry + matching permission
  Seed->>SM: Upsert module; seed system assignment/sidebar
  SM->>Plan: System is selectable for a plan
  Plan->>Sub: Company has a subscription to plan
  Sub->>Auth: Resolve current enabled systems/modules
  Auth->>Role: Filter stored role grants by entitlements
  Note over Role: No role-permission row is inserted by this flow
```

The frontend also needs route/module catalog work. The module may be in the backend entitlement catalog while frontend routing, help, search, permission labels, or access-key mappings still need explicit registration. The inspected adapter includes at least one prototype-specific hardcoded OCR link injection; this demonstrates that dynamic backend sidebar data is not the only navigation source in all cases.

## 12. Existing Company Behavior When New Modules Are Added

For the requested scenario:

1. Company A has a subscription referencing a plan; it has memberships, and users may have branch roles.
2. Developers add and seed a new `Module` and matching `Permission`; module system assignment/sidebar and plan inclusion are configured by seed or Super Admin UI.
3. The company's next runtime access resolution recomputes enabled modules from its latest usable subscription's current plan-system relations. If that plan now includes the system, and the system/module links and module are active, the company is entitled to the module. There is no explicit per-company add operation.
4. Existing role permission rows are **not** backfilled. The new permission catalog entry is available for role configuration through the dynamic catalog, but a custom role with no row for it has no action grant for it. This can produce incomplete permissions for existing roles.
5. The `MembershipRole.ADMIN` user is an exception: the admin shortcut grants entitled module visibility/access without needing ordinary role permission rows. It does not create those rows.

If a module is removed from a plan's system, the newly resolved enabled-module set excludes it; auth permissions/sidebar are filtered accordingly. Stored role permission rows remain in the database. If the module or system is deactivated, entitlement query filters omit it. If a system/module is reactivated or added again, extant role rows (if any) still matter; missing rows are not generated. Plan upgrade/downgrade behavior is based on the latest usable subscription selected by the entitlement query; a new subscription/plan selection can change the enabled set without editing role rows. Plan changes do not alter custom role contents.

The precise visual effect can depend on current auth context refresh and frontend navigation state; data resolution itself is recomputed when backend auth/access data is built. The existing role UI permission catalog is dynamic and entitlement-filtered, so a newly entitled module can be configured manually.

## 13. Default Roles vs Custom Roles

- **Reserved admin:** onboarding assigns `MembershipRole.ADMIN`; authorization recognizes this reserved status and bypasses regular permission checks. It is not a seeded editable role template.
- **Custom branch role:** created by tenant admin; has company/unit identity, `roleType: CUSTOM`, `isSystem: false`; role permission replacement is explicit.
- **System role metadata:** `CompanyRole.isSystem` and `roleType` can mark roles protected/system/admin, but inspected seeds do not populate tenant defaults.
- **Membership overrides:** per-user nullable action overrides can adjust a role result. They are a separate behavior from role templates.
- **Template propagation:** no global template record, version, copy-on-create default definition, or update propagation was found.

## 14. Relevant Frontend Components

**Plan and Packages:** `app/(modules)/master/subscription-plans/**`; `app/src/ui/master/plan-and-packages/**`; `app/src/hooks/master/plan-and-packages/**`; `app/src/services/master/plan-and-packages/**`; `app/src/types/master/plan-and-packages/**`. API client lists and creates plans; inclusion is selected by system codes.

**System Maintenance:** `app/(modules)/master/module-systems/**`; `app/src/ui/master/module-systems/**`; `app/src/hooks/master/module-systems/**`; `app/src/services/master/module-systems/MasterModuleSystemApi.ts`; system/module/sidebar types. Backend drives available module/system/sidebar data.

**Role Management:** `app/(modules)/system-administration/user-management/user-role/**`; `app/src/ui/modules/system-administration/user-management/user-role/**`; associated hook/data/types/validation; `app/src/services/modules/system-administration/user-management/user-role/BranchUserRoleApi.ts`. The form queries permission catalog and renders dynamic section/module/action toggles. The persisted role action values are mapped through API payloads.

The role UI does not define a hardcoded module list for available grants: its catalog comes from `/company/units/:unitId/roles/permission-catalog`. It groups returned modules by backend sidebar sections and exposes dynamic actions. It filters to company-entitled modules through the backend. Frontend still has static module route/access catalogs (`ModuleCatalogData.ts`, sidebar mapping/access-key adapters) and specific compatibility/prototype mappings, so catalog-driven role checkboxes do not imply fully dynamic routing/navigation.

## 15. Relevant Backend Files

- `prisma/schema.prisma`: relevant models above.
- `prisma/core/seeds/moduleCatalog.ts`, `seedModules.ts`: module and permission catalog.
- `prisma/core/seeds/moduleSystemCatalog.ts`, `seedModuleSystems.ts`: systems, assignments, sidebar templates.
- `prisma/core/seeds/seedSubscriptionPlans.ts`, `prisma/seed.ts`: plan bundles and seed order.
- `src/core/master/module-systems/{module-systems.controller.ts,module-systems.service.ts,dto/module-system.dto.ts}`.
- `src/core/master/plan-and-packages/{master-plan-and-packages.controller.ts,master-plan-and-packages.service.ts,dto/**,mappers/MasterPlanAndPackage.mapper.ts}`.
- `src/core/company/branch-roles/{branch-roles.controller.ts,branch-roles.service.ts,dto/**,mappers/**}`.
- `src/core/onboarding/onboarding.service.ts`: company activation, Admin membership, selected subscription validation.
- `src/common/access/{access-control.service.ts,company-access/**,entitlements/entitlement.service.ts,permissions/permission.service.ts,sidebar/sidebar-builder.service.ts}`.
- `src/common/guards/{permissions.guard.ts,roles.guard.ts}` and permission/role decorators/enums.
- `src/core/auth/auth.service.ts`: auth context and membership hydration.

## 16. Existing Reusable Components/Services

- Global `Module` and `Permission` catalog can supply module identities and permission labels/codes.
- `EntitlementService` already resolves the modules available to a company and is reused by the branch-role permission catalog.
- `BranchRolesService.getPermissionCatalog` already composes entitled modules with sidebar grouping and dynamic action definitions.
- `CompanyRole` / `CompanyRolePermission` represent tenant role instances and action grants; branch role editor is an existing dynamic permission editor.
- `PermissionService` and `AccessControlService` are the current authorization resolution path.
- Existing Master UI/API conventions provide Super Admin guarded controllers, service/DTO layers, and frontend master hooks/services/pages.

These are reuse points for planning only; this report does not choose a data model or propagation policy.

## 17. Current Architectural Limitations / Gaps

1. There is no global default-company-role template concept in the inspected database/service/seeder paths.
2. The current platform permission catalog is one permission row per module, and actions are fixed booleans/enums; this does not model arbitrary multiple feature-level permission groups or actions such as approve/delete without code/schema changes.
3. Adding a module is split across backend catalogs, systems/sidebar, plan bundles, route maps, and possible frontend adapters. System Maintenance does not create modules or permission catalog records.
4. New permission catalog entries do not get copied to company role permission rows; role completeness is not guaranteed for existing roles.
5. `SubscriptionPlanModule` direct links coexist with system-based plan entitlement, creating a legacy representation that can confuse maintenance. Runtime currently uses systems.
6. Plan management controller inspected lists/creates, while status/edit flows or subscription changes may live elsewhere. The effective behavior should be checked against the owning billing/company workflows before implementation.
7. Seed reconciliation can deactivate catalog entries and remove system/plan relationships; seed execution can change runtime entitlements and recreate sidebar templates.
8. Role editor is unit/branch scoped and filters to currently entitled modules. It is not a Super Admin template editor and does not expose global defaults.
9. There are static frontend route/access mappings and a prototype OCR navigation injection, so a backend-created catalog entry alone does not ensure complete product UI support.
10. The existing `docs/agents/platform/permissions/PERMISSION_ARCHITECTURE.IMPLEMENTATION.md` describes a `platform_submodules` model and 65-resource catalog that do not match the checked-out Prisma schema (`Module`/`Permission`) and `BranchRolesService` shape inspected here. The report therefore follows current source and schema; reconcile this documentation drift before using the older permission document as an implementation contract.

## 18. Risks and Edge Cases

- A role may have no `CompanyRolePermission` row for a newly active module, while the global Permission row exists. Regular users then lack grants; company admins remain privileged.
- An absent permission row in a role is different from a stored row with all actions false. The UI presents dynamic catalog choices but the backend writes only submitted grants.
- Existing memberships can resolve a company-level role and a unit-level role; action aggregation is additive (OR) before membership overrides. The role template lifecycle would need to account for scope and membership overrides if ever applied.
- Plan-system expansion changes access for every company currently subscribed to that plan because the plan relation is live-resolved. It is not necessarily an isolated update for one company.
- Deactivation/removal hides entitlement but does not delete role grants. Re-enabling can make old grants effective again if present.
- The admin shortcut means role UI/defaults do not constrain reserved Admin users as they constrain normal users.
- System sidebar templates are a navigation structure, while module permission grouping reuses that tree; module/sidebar edits can affect how role options are grouped without changing the permission identity.
- Seed catalogs are authoritative for some lifecycle content but can reconcile/delete links. Running them in production could have broader effects than additive registration.
- Frontend route maps and backend module codes can diverge; unknown backend modules can receive fallback navigation but may not route to a real page.
- There are several subscription lifecycle entry points (onboarding, billing, workspace company management, provider/payment handling); exact upgrade/downgrade timing and status handling is not one Super Admin plan CRUD operation.

## 19. Questions That Must Be Decided Before Implementation

1. What is a default role's scope: platform-wide template, per product/system/plan, company-wide, or branch-level?
2. Which initial reserved/default roles are required, and are they distinct from Membership Admin/User?
3. Should defaults only apply to companies created after a change, or should existing companies be updated? If updated, what happens to local edits and custom roles?
4. Is a role template copied into company roles once, continuously reconciled, or only used as a suggested starting point? How are future template revisions/versioned?
5. Should the permission selection include all active catalog modules or only modules a plan can entitle? Should UI show unentitled permissions as latent defaults?
6. Which actions are in scope? Current persisted actions are view/create/update/cancel/uncancel/export; approve/delete and feature-specific actions are not current `CompanyRolePermission` fields.
7. How should new permission catalog entries interact with existing role rows: absent row, explicit deny, or generated defaults?
8. How should plan downgrade/module deactivation interact with preserved grants and later reactivation?
9. Can one template apply to company-level and branch-level roles, and how do role assignment, `isSystem`, role edit locks, and overrides interact?
10. Are direct `SubscriptionPlanModule` links still supported intentionally, or should system-based inclusion be treated as canonical for this feature's scope?
11. Should Super Admin be allowed to change module permission definitions, or only choose from the existing `Permission` and active action catalog?
12. What is the required import/backfill/audit strategy for companies whose current role grants are incomplete?

## 20. Findings for the Proposed Super Admin Default Company Roles Module

The proposed capability fits the Super Admin area conceptually: existing platform master modules already manage globally defined commercial packaging and module/system availability, while tenant admins manage local role instances. The role template concern would occupy a distinct global-default responsibility. The current architecture has reusable module, permission, entitlement, and role-editing primitives, but not a current store or propagation behavior for role templates.

The current system cannot provide a central default-role UI simply by reusing existing `CompanyRole` records: those records require a company and optionally a unit, and their permissions are tenant-specific. Nor does the module catalog contain role presets. Reuse is strongest in entitlement-filtered permission catalog retrieval, action constants, permission mapping/validation, and tenant role actions. Any template scope/copy/update policy remains undecided and must be resolved before selecting whether current role storage is sufficient.

## Recommended Inputs for Implementation Planning

This is an input summary, not an implementation proposal.

- **Likely reuse:** module and Permission catalogs; `EntitlementService`; backend permission-catalog grouping/action definitions; existing `CompanyRolePermission` action semantics; existing Super Admin controller/UI conventions; role permission UI patterns.
- **Gaps to solve:** no platform default-role record; no role creation from defaults; no update propagation/backfill policy; fixed action set; role template scope and branch/company relationship unresolved; module introduction still spans multiple catalogs.
- **Decisions required:** template scope, which roles are defaults, creation-only vs propagation, edits and custom role handling, action vocabulary, entitlement filtering, plan downgrade/reactivation behavior, migration/backfill/audit policy, and the status of legacy direct plan-module links.
- **Likely affected areas:** backend Prisma/schema/migrations only if chosen scope requires new persistence; backend master API/service/DTO/module registration; onboarding/company or branch role provisioning if templates are applied there; seed catalog strategy; shared permission resolution only if action semantics change; frontend Super Admin navigation/routes/UI/API/types and current branch role permission editor if reusable behavior needs extraction.
- **Do not duplicate:** module identity/catalog, entitlement computation, permission action constants/validation, current permission grouping from system sidebar where suitable, and role action persistence semantics without a demonstrated need.
- **Placement:** based on current responsibility boundaries, a global default-role management module is a natural Super Admin/master-control area, separate from tenant-facing branch Role Management. The exact menu name and relationship to System Maintenance remain product decisions.

## Source Map

Key frontend reference: `gr8bookslite-frontend/docs/module-registration-system-maintenance-and-subscription-plans-guide.md` (used as a discovery aid; verified claims above against current code). Key backend architecture references include `docs/agents/platform/permissions/PERMISSION_ARCHITECTURE.IMPLEMENTATION.md` (known drift as described above), `docs/architecture/saas-entitlements/saas-plan-entitlement-architecture.md`, and `docs/architecture/tenant-bootstrap/legacy-saas-access-backfill.md`; source code and Prisma schema remain the evidence for this report.
