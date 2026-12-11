# Gr8 Neo Backend Architecture Discovery

**Repository:** `gr8bookslite-backend`  
**Discovery date:** 2026-10-07  
**Scope:** Observed current backend only. This report does not design the future Gr8 Neo monorepo or multi-database architecture.

## 1. Executive Summary

The backend is one NestJS application (`erp-backend`) backed by one Prisma Client and one PostgreSQL datasource. Code is organized in feature modules, but the modules share one schema, generated client, process, migration history, and runtime database connection. There are no separate backend applications or independently deployed product services in this repository.

Current product functionality is chiefly Accounting & Inventory: purchasing, payables, sales, cash receipts/disbursement, general journal, maintenance catalogs, approvals, and OCR. The product catalog seeds `ACCOUNTING` and `ACCOUNTING_AND_INVENTORY`; no Payroll or CRM application modules, schema model groups, or product catalog records were found.

Platform/shared functionality includes authentication, users, companies, company units, memberships, roles, permissions, subscription plans and subscriptions, SaaS billing, onboarding, storage, audit logs, product/module catalogs, and reference data. These concerns are not separated from accounting persistence. `Company` is the relational parent of many accounting records; platform access loads product catalogs, subscription entitlements, roles, permissions, and navigation together.

Tenant isolation is application-level. A JWT-selected `companyId` is revalidated against user, membership, company, and subscription state on guarded requests. Feature services scope queries by company and commonly by an operation-specific branch/unit. There is no request-wide active-branch JWT claim, database routing, or Prisma tenant extension/RLS found.

The highest separation risks are the single relational schema/client/migration history, broad Company and CompanyUnit relations, accounting posting dependencies, and a subscription/system/module/permission graph used by runtime authorization. Company provisioning currently creates accounting defaults and platform/billing state through one Prisma client and database.

## 2. Current Repository Structure

```text
gr8bookslite-backend/
├── src/
│   ├── common/                 # Access control, decorators, guards, DTOs, mappers, utilities
│   ├── config/                 # Runtime environment validation
│   ├── modules/                # Platform and Accounting & Inventory feature modules
│   ├── prisma/                 # Global Prisma service/module
│   ├── scripts/                # OpenAPI generation entrypoint
│   ├── storage/                # Storage abstraction and VPS/Supabase providers
│   ├── app.module.ts           # Root composition
│   ├── app.setup.ts            # HTTP setup, middleware, validation and filters
│   ├── main.ts                 # Nest bootstrap
│   └── openapi.ts              # Swagger setup
├── prisma/
│   ├── schema.prisma           # All 118 models and 98 enums
│   ├── migrations/             # One PostgreSQL migration history (120 folders)
│   ├── provisioning/           # Platform provisioning runner
│   ├── company-bootstrap/      # Company-default audit/repair registry
│   ├── seeds/                  # Product/module/plan/reference seeders
│   ├── scripts/                # Seed, verify, repair and maintenance CLIs
│   ├── seed-data/              # Address/tax reference CSVs
│   └── seed.ts                 # Local Prisma seed orchestration
├── scripts/shared/env/                # Env loading, command resolution, database guards
├── docs/                       # Architecture, modules, integrations, ops/deploy guides
├── test/                       # Jest e2e config and one e2e spec
├── .github/workflows/          # Quality/security, staging deploy/health, review workflows
├── package.json                # npm scripts and dependencies
├── prisma.config.ts            # Prisma CLI schema, seed and datasource URLs
├── nest-cli*.json, tsconfig*.json
├── ecosystem.config.cjs        # PM2 staging process
├── web.config                  # IIS reverse proxy
└── openapi.json                # Generated API snapshot
```

`src/modules` is a feature-oriented monolith. Some areas aggregate nested features; many maintenance and transaction modules are directly registered in `AppModule`. The Prisma schema is not divided into domain files. The repository uses npm (`package-lock.json`); no workspace/monorepo tool configuration was found.

## 3. Current NestJS Architecture

### Bootstrap and global behavior

- `src/main.ts` creates `AppModule` with raw-body capture (needed for webhook signatures), calls app and Swagger setup, then listens on `PORT` or 3000.
- `AppModule` loads global `ConfigModule` with `validateEnvironment`, in-memory global `CacheModule` (60,000 TTL), global `ThrottlerModule` (300 requests/60 seconds), global Prisma, storage, and feature modules. `ThrottlerGuard` is installed via `APP_GUARD`.
- `app.setup.ts` enables conditional VPS static file serving, credentialed CORS, security headers, favicon/root-health middleware, `/api` prefix, URI versioning, a global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`), and `GlobalExceptionFilter`.
- Controllers commonly use URI version `1`, yielding `/api/v1/...`. Swagger uses `/api/docs` and `/api/docs-json`; it is enabled outside production by default and can be enabled in production with `OPENAPI_ENABLED=true`. `openapi:generate` builds and writes `openapi.json`.

### Module composition and dependency flow

There are 83 `*.module.ts` files under `src`. Root composition is explicit in `AppModule`. Aggregate modules include AP, cash disbursement, cash receipt, general journal, sales, and purchasing; they import their workflow modules. `PrismaModule` is `@Global()` and exports one `PrismaService`, extending one generated `PrismaClient` and connecting on module initialization. Persistence boundaries therefore remain shared even where Nest features have module boundaries.

Typical flow is controller → service/orchestration → Prisma and feature helpers/mappers. DTOs validate requests; local Prisma include files type relation payloads; mappers shape responses. Cross-module imports include workspace companies → billing, reference, storage, workspace audit/users; onboarding → billing, auth, storage, reference; OCR → auth/access and OCR maintenance; auth → users/access. Most accounting modules use global Prisma and shared access helpers directly.

Controllers/services, DTOs, and mappers are primarily colocated by feature. Guards/decorators live under `auth` and `common`; multipart endpoints use Nest `FileInterceptor`. No general custom interceptor layer was found. Middleware is inline in `app.setup.ts`, with storage also exposed through an internal controller. No Nest scheduler or cron decorators were found. Mail and voice transcription optionally start BullMQ queues and workers inside API-process providers; otherwise those jobs run inline. No separate worker application is represented.

## 4. Module Inventory

| Current module area | Observed responsibility / classification |
|---|---|
| `auth`, `users`, `workspace`, `company` | Platform identity, users, workspaces/companies, memberships, company units, role/access administration and workspace audit. |
| `billing`, `onboarding`, `master/plan-and-packages`, `master/module-systems` | SaaS billing/subscriptions, company onboarding and product/module catalogs. |
| `address`, `reference`, `health`, `dashboard`, `table-preferences` | Address/reference APIs, health, summary data and user/company preferences. Dashboard queries current business data. |
| `maintenance`, `tax`, `system-administration` | Primarily Accounting & Inventory setup, approval, transaction numbering, report layouts and OCR configuration. These are not generic platform folders. |
| `accounts-payable`, `purchasing` | AP vouchers, purchase requests and purchase orders. |
| `cash-disbursements`, `cash-receipts` | Advances, vouchers, petty/revolving funds, requests for payment, and receipt workflows. |
| `sales`, `general-journal` | Customer invoices/billings/statements/receipts and journal vouchers/credit/debit memos. |
| `ocr` | Accounting-document extraction, normalization, validation and company OCR policies. |
| `ai-assistant` | AI chat/tool execution and optional voice transcription; tool profiles cover current ERP domains. |

Maintenance features include chart of accounts, bank accounts, party, items, categories/variations, units of measure, warehouses/access/storage, services, terms, projects, payment/collection/disbursement types, discounts, responsibility centers, and signatories. Inventory master data is present, but the inspected Prisma model list has no stock ledger or inventory transaction family; no broader inventory scope is inferred from catalog names alone.

No Payroll or CRM Nest module was found. `src/modules/billing` is platform subscription billing; similarly named `src/modules/sales/billing*` features are customer invoicing/accounting.

## 5. Current Database Architecture

- **Provider:** PostgreSQL.
- **ORM/client:** Prisma Client JS; Prisma CLI/client are declared as 6.x in `package.json`; classic engine is selected in `prisma.config.ts`.
- **Schema/config:** One `prisma/schema.prisma`, one generator/client, one datasource. Prisma config supplies `DATABASE_URL` and `DIRECT_URL`; the latter is a direct connection URL for CLI/admin tasks, not another logical database.
- **Scale:** 118 models, 98 enums, 120 migration directories at inspection time.
- **Runtime:** One global Prisma service. No per-domain clients, tenant DB router, multiple Prisma schemas, database-per-company strategy, or RLS policies were found.
- **Relations:** Platform and product data are defined in the same schema with relational foreign keys. Many accounting models point to Company and CompanyUnit and to shared accounting setup or transaction parents.

`migration_lock.toml` identifies PostgreSQL. `DATABASE_URL` is the schema datasource; `DIRECT_URL` is configured separately for Prisma CLI use. The environment guards validate both configured URLs for guarded operations. Pooled versus direct URLs are connection modes, not separate database ownership.

## 6. Database Domain Classification

This classifies current model ownership by observed names and relations; it is not a persistence boundary.

| Current ownership group | Models in the single schema |
|---|---|
| Identity/authentication | `User`, `UserAuthIdentity`, `AuthSessionHandoff`, `EmailVerificationCode`, `UserOnboardingDraft`. |
| Company/tenant/access | `Company`, `CompanyUnit`, `Membership`, `MembershipUnitAccess`, `CompanyRole`, `CompanyRolePermission`, `MembershipPermission`, `UserTablePreference`, `AuditLog`. |
| Product catalog/authorization metadata | `Module`, `ModuleField`, `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`, `Permission`, `PlatformVersion`. |
| SaaS subscription/billing | `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanUsageRule`, `SubscriptionPlanDiscountTier`, `SubscriptionPlanModule`, `SubscriptionPlanSystem`, `CompanySubscription`, `BillingPaymentAttempt`, `BillingCustomer`, `SubscriptionInvoice`, `BillingPaymentMethod`, `BillingWebhookEvent`. `UserOnboardingDraft` temporarily references plan and billing state. |
| Shared/reference catalog | `Region`, `Province`, `CityMunicipality`, `Barangay`, `Tax`, `PartyEntityType` (tax and party types are used in accounting; provisioning seeds these globally). |
| Accounting controls/setup | `ApproverSetup`, `ApproverSetupUser`, `ApprovalRule`, `ApprovalTransaction`, `ApprovalTransactionApprover`, `FormSignatorySetup`, `FormSignatoryRow`, `TransactionNumberSequence`, `ChartAccount`, `CompanyAccountMapping`, `DefaultAccount`, `BankAccount`, `ServiceMaintenance`, `Term`, `ProjectMaintenance`, `ItemAttribute`, `ItemAttributeValue`, `ItemCategory`, `Warehouse`, `WarehouseBranch`, `WarehouseAccess`, `UnitOfMeasurement`, `PaymentType`, `Discount`, `ResponsibilityCenter`, `ResponsibilityCenterClassification`, `ResponsibilityCenterType`, `CreditDebitMaintenance`, `CustomizedReportLayout`, `OcrModuleConfig`. |
| Party/item/procurement | `Party`, `PartyAddress`, `ItemBasicInfo`, `ItemPricing`, `ItemSupplier`, `PurchaseRequest`, `PurchaseRequestEntry`, `PurchaseOrder`, `PurchaseOrderEntry`. |
| AP/disbursement | `AccountsPayableVoucher`, `AccountsPayableVoucherDetails`, `CashAdvance`, `AdvanceToSupplier`, `CashVoucher`, `CashVoucherDetail`, `DisbursementVoucher`, `DisbursementVoucherDetail`, `PettyCashVoucher`, `PettyCashVoucherDetail`, `PettyCashReplenishment`, `PettyCashReplenishmentDetail`, `RevolvingFund`, `RevolvingFundDetail`, `RevolvingFundReplenishment`, `RevolvingFundReplenishmentDetail`, `RequestForPayment`, `RequestForPaymentDetail`. |
| Sales/receipts/journal | `ServiceInvoice`, `ServiceInvoiceDetails`, `OfficialReceipt`, `OfficialReceiptDetails`, `CollectionReceipt`, `CollectionReceiptDetails`, `AcknowledgementReceipt`, `AcknowledgementReceiptDetails`, `ProvisionalReceipt`, `ProvisionalReceiptDetails`, `BillingInvoice`, `BillingInvoiceDetails`, `Billing`, `BillingDetails`, `BillingStatement`, `BillingStatementDetails`, `JournalVoucher`, `JournalEntryHeader`, `JournalEntryDetail`, `CreditMemo`, `DebitMemo`. |
| Tax posting | `TaxPostingRule` (references `Tax`, with transaction scopes, posting events, account roles and entry sides). |

Important enum families include identity/tenant (`SystemRole`, `MembershipRole`, `MembershipStatus`, `CompanyStatus`, `CompanyUnitType`, `UserStatus`, `AuthProvider`), access/navigation (`AccessScopeLevel`, `SidebarItemType`, `ModuleCategory`), subscriptions/billing (cycle, interval, provider, mode, payment, application, invoice, subscription, plan and webhook statuses/scopes), and many accounting/product statuses and classifications (account/chart, tax, party, purchasing, warehouse/access, UOM, payment/bank/discount, vouchers, receipts, invoices, funds and memos). The enums compile into the same generated client, mixing platform and product semantics.

`Company` has reverse relations to platform access and billing plus approvals, roles, chart accounts, maintenance catalogs, parties, purchasing documents, vouchers, receipts, invoices, journals, warehouses, OCR and report layouts. `CompanyUnit` is also referenced by access, warehouse availability, sequences and many accounting transaction headers/details. `User` appears in identity, membership, billing, approval, audit, company creation, and business actor fields. Product/system/module/permission metadata connects plan entitlements to runtime navigation and authorization.

## 7. Tenant / Company Architecture

### Tenant entities

- `Company` is the tenant root. It stores identity/legal/tax/contact data, status, country and base currency, reporting dates, logo metadata, creator, and relations to platform billing/access and company-owned product records.
- `CompanyUnit` is a hierarchical company-owned unit with `HEAD_OFFICE`, `BRANCH`, or `SATELLITE` type, optional `parentUnitId`, contact/profile fields, active state, and capability flags such as `canTransactSales` and `canHoldInventory`.
- `Membership` links User to Company through composite key `(userId, companyId)` and stores membership role/status, access scope, optional company role, inviter and access timestamps.
- `MembershipUnitAccess` links a membership to a unit and may assign a unit-scoped company role. `CompanyRole`, `CompanyRolePermission`, and `MembershipPermission` hold scoped grants and overrides.

### Request context and scoping

```text
Bearer JWT
  └─ sub (user id), companyId (selected company or null), role metadata
       └─ JwtAuthGuard / Passport JWT strategy verifies token
            └─ CurrentUser resolves AccessControlService AuthUser
                 ├─ CompanyAccessResolver reloads active user
                 ├─ validates membership/company and usable subscription state
                 ├─ loads units, unit access, company/unit roles and permissions
                 ├─ EntitlementService derives modules from plan → systems → modules
                 └─ PermissionService + SidebarBuilder produce permissions/navigation
                      └─ feature service scopes queries using AuthUser.companyId
```

Login resolves a default company using memberships/last access where possible; otherwise it can require company selection. `switchCompanyContext` checks that the user can access the requested company and returns a token for that selection. JWT payload contains `sub`, `companyId`, role/system role, membership role and company role id. The strategy validates signature and expiry; access resolution reloads user/membership rather than relying on role claims alone.

There is no request-wide active branch/unit claim in `JwtPayload` or `AuthUser`. Branch-aware services accept a `branchUnitId` in a query/body, resolve it under the current company, and use company-scoped queries; membership `unitAccess` and branch roles are available to limit branch capabilities. Workspace APIs enumerate accessible units. Thus the chain is user → selected company context → operation-specific branch/unit → authorized company/branch query. Company context is enforced via shared access helpers/guards and again in feature services. Purchasing and sales services show predicates such as `{ companyId, branchUnitId }` and validate requested units against the company. No database tenant predicate injection or RLS was found.

### Provisioning and defaults

Two company creation paths exist. `WorkspaceCompaniesService.create` creates Company and head office, seeds many Accounting & Inventory defaults, and (for non-super-admin workspace users) creates the owner’s admin membership inside a Prisma transaction. Billing setup follows after commit; on failure, cleanup transactionally deletes the provisioned company and its selected setup/billing records. Onboarding stores a `UserOnboardingDraft`, can hold a staged company, and `OnboardingService.complete` activates Company, establishes admin membership, confirms a usable subscription, and deletes the draft transactionally. Logo promotion and congratulatory mail are post-commit work.

Company defaults include chart of accounts/default accounts, terms, item variations/categories, UOM, payment types, services, credit/debit setup, disbursement/collection types, discounts, responsibility centers, bank accounts and warehouses. `prisma/company-bootstrap` audits/repairs defaults, head office, admin access, subscription plan/sidebar readiness and related tenant initialization.

## 8. Authentication Architecture

`AuthModule` uses Passport JWT, `@nestjs/jwt`, bcrypt, `AuthService`, `JwtStrategy`, and `JwtAuthGuard`. The controller provides registration, email verification, login/logout, password recovery/change, workspace invitation activation, Google OAuth, Google session handoff exchange, and company-context switching. `EmailVerificationCode` stores verification state; `UserAuthIdentity` stores provider identities; `AuthSessionHandoff` supports short-lived one-time Google handoffs.

Google OAuth is implemented as explicit authorization URL, signed state, authorization-code exchange and profile lookup calls, not a Passport Google strategy. `AuthService` links/creates the shared User record. `AuthMailService` uses Resend when configured and logs emails as a local fallback. JWT, reset/invite/verification tokens use configured secret/lifetime values. Bearer access tokens are used; no general persistent server-side login session store was found apart from handoff/verification data.

Reusable platform-shaped pieces include identity, password/OAuth binding, JWT validation/issuance, verification/reset, invitation and company selection. The runtime `AuthUser` also embeds entitlements, module permission keys and navigation, so context assembly is product-catalog-dependent.

## 9. Authorization / Permissions Architecture

There are two role levels: `SystemRole` (`SUPER_ADMIN`, `STANDARD`) and company `MembershipRole` (`ADMIN`, `USER`). Normal company admin maps to application `ADMIN`; system super-admin maps to `SUPER_ADMIN`. `CompanyRole` adds configurable company/unit-scoped roles and `CompanyRolePermission` action grants. `MembershipPermission` stores nullable per-membership overrides. Actions include view, create, update, cancel, uncancel and export.

`@Roles`/`RolesGuard` enforce application roles; `@Permissions`/`PermissionsGuard` delegate action checks to access control. `AccessControlService.hasPermission` treats `SUPER_ADMIN` and company `ADMIN` as permission bypass roles. `@Public` marks unauthenticated routes. `AccessControlService` assembles `AuthUser` after resolving tenant access, plan entitlements, permission grants and sidebar. Super-admin context is separate and supports a master workspace. Product access is represented by enabled module codes; permissions serialize as `CODE:ACTION`. Module and permission catalogs are global rows, while grants live at company, membership and unit scope.

The access/role mechanisms are platform capabilities. Permission codes, module scopes, plans and navigation currently encode the existing ERP product; `AuthUser.enabledModules` and `userModules` make that coupling visible in the auth response.

## 10. Product/System/Module Architecture

The schema represents `ModuleSystem` (system catalog), `Module` (module catalog with code/name/category/type), `ModuleSystemModule` (system-to-module links/order), `ModuleSystemSidebar` (hierarchical navigation, optionally linked to a module), `Permission` (permission code/action metadata), `SubscriptionPlanSystem`, and `SubscriptionPlanModule`.

`prisma/core/seeds/moduleSystemCatalog.ts` seeds `ACCOUNTING` and `ACCOUNTING_AND_INVENTORY` with sidebar trees; `moduleCatalog.ts` provides module codes, labels, categories/types and icons. `seedModuleSystems` upserts system-module links and rebuilds sidebar rows. `seedModules` upserts modules and corresponding permission catalog rows. Plan seeds map plans to system codes. Access resolution follows company subscription → plan systems → active systems/modules, then permission/sidebar building uses that result.

The checked-in plan catalog contains Accounting and Accounting & Inventory trial/additional-company plans. These tables are runtime platform metadata that control current ERP navigation and entitlement, not evidence of separately running products. Sidebar entries can exist as metadata without a matching implemented backend feature; catalog presence alone is not proof of a controller.

## 11. Subscription Architecture

Company owns its subscription. `CompanySubscription` references Company, `SubscriptionPlan`, optional plan price and billing customer, and stores cycle/mode/provider, renewal, external provider identifiers, period dates, cancellation/failure and lifecycle status. Plans have price, usage, discount, system and module relations. Onboarding plans are temporarily held by a user draft before company ownership.

Runtime loads the latest usable company subscription and computes enabled modules from enabled plan-system links, active systems and active system-module links. Subscription state checks can deny company access. Permission and sidebar results are then filtered through entitlements. There is no separate product-specific subscription aggregate: present plan seeds map Accounting products only.

```text
Company → CompanySubscription → SubscriptionPlan
        → SubscriptionPlanSystem → ModuleSystem
        → ModuleSystemModule → Module
        → permissions and sidebar metadata
```

`SubscriptionPlanModule` also exists and is maintained by seed logic; the runtime entitlement path inspected primarily traverses plan systems and system-module links. Plan/system/module catalogs, subscription lifecycle, navigation and authorization are coupled.

## 12. Billing Architecture

`src/modules/billing` is SaaS billing and is distinct from customer invoices under `src/modules/sales`. `BillingService` handles plan listing, subscription setup/current state, payment methods, subscription lifecycle, manual checkout attempts, invoices/payment applications, payment method attachment and cancellation. `PaymongoService` calls PayMongo. `PaymongoWebhookController` is public and receives raw request body; `PaymongoWebhookService` validates signature/tolerance, records idempotent webhook events, updates subscription/invoice/payment state, and delegates payment application. Payment application has retry/status tracking.

Schema records include `BillingCustomer`, `BillingPaymentMethod`, `BillingPaymentAttempt`, `SubscriptionInvoice`, `BillingWebhookEvent`, and `CompanySubscription`, with external identifiers/payload snapshots and lifecycle fields. `UserOnboardingDraft` includes billing progress fields. Company creation/onboarding calls billing setup; extra-company payment attempts can be associated with a target company. Billing depends on Company, User, plans and onboarding; entitlement resolution depends on subscription/plan state back in access control. PayMongo is the active provider found in code and the configured enum default.

## 13. Prisma Migration Architecture

One `prisma/migrations` directory contains 120 timestamped folders and a PostgreSQL lock file. Names use timestamp plus descriptive snake_case; there is an initial baseline and subsequent accounting, access/tenant, billing and catalog migrations. Several timestamp prefixes are shared by distinct migration folders, differentiated by complete folder names. `custom-migration-sql-audit.txt` and `old-migration-list-before-baseline.txt` document migration history reconciliation.

Local workflows use `prisma migrate dev`, reset, generate, validate and seed. Shared/staging/production scripts use `migrate deploy`, status and verification. `verifyMigrationHistory.ts` compares applied `_prisma_migrations` rows against repository file hashes and contains accepted legacy checksum exceptions. `scripts/shared/env/database-guard.cjs`, `environment-rules.cjs`, `run-with-env.cjs`, and `run-with-process-env.cjs` classify commands, validate `APP_ENV`, both PostgreSQL URLs, host/database allowlists and operation confirmations. `assertLocalDatabase` separately limits full Prisma seeding to local hosts.

The staging GitHub workflow invokes the file-based wrapper with deployment `.env` for generation/migration/provisioning, then checks migration status. Production-safe seed/provision/repair tasks have confirmation variables in the environment rules. Scripts assume one schema/history/client; there is no multi-database migration coordinator or cross-database rollout process.

## 14. Seed / Provisioning Architecture

### Platform metadata and global catalogs

`prisma/seed.ts` asserts a local DB then seeds super-admin, geographic references, party entity types, taxes, modules, module fields, module systems/sidebar templates, tax posting rules, subscription plans, local fixtures and credit/debit maintenance. Most catalog flows are idempotent upserts/updates.

`prisma/provisioning/provisioning.runner.ts` handles platform-owned module catalog, system/sidebar catalog, party entity types, plans/system links, taxes and tax posting rules; it records version/checksum in `PlatformVersion`. `prisma/scripts/provision-platform.ts` is the CLI entrypoint. Other scripts seed references, super-admin, local fixtures, accounting defaults and verification/repair state.

### Company-owned defaults and repair

Workspace company creation seeds company-owned defaults inside the company transaction using seed helpers under `src/modules/maintenance/*/seed`. Onboarding uses a staged company/finalization flow. `company-bootstrap.registry.ts` defines inspection, backup and apply handlers for subscription-plan validity, head office, admin access, warehouse defaults, COA, disbursement/collection types, services, credit/debit maintenance, terms, item variations/categories, UOM, payment types, discounts, responsibility centers, bank defaults, transaction sequence audit, form signatories and sidebar runtime readiness. `repair-company-bootstrap.ts` supports audit/repair operations and wraps individual actions in transactions.

Platform-owned metadata and company-owned defaults are separated by runner/seed ownership, not database/client boundary: both are stored through the same Prisma client. Company defaults make accounting assumptions, including COA dependencies used by bank/discount defaults. Other scripts cover admin bootstrap, head-office backfill, legacy subscription/access audit/backfill/repair, subscription renewal, user-data deletion, checksum repair and permission/migration verification. Production write-like maintenance tasks require configured confirmations.

## 15. External Integrations

| Integration | Current code owner/use | Other observed dependencies |
|---|---|---|
| PostgreSQL / Prisma | Global persistence for every platform and product module. Templates use PostgreSQL; staging template describes Neon endpoints. | All domains share one client and migration path. |
| PayMongo | `modules/billing`: subscriptions/manual checkout, payment methods and webhooks. | Company onboarding/creation and subscription entitlement state. |
| Google OAuth | `modules/auth/services/google-oauth.service.ts`; Google authorization, token and userinfo endpoints. | Creates or links shared User identity. |
| Resend | `AuthMailService`: verification, password, invitations, onboarding/company notices; log fallback for local development. | Auth, workspace and onboarding workflows. |
| Redis/BullMQ | Optional in-process mail and AI voice transcription queues/workers; inline fallback supported. | Mail is platform auth/workspace; transcription is AI assistant. No separate worker deploy is shown. |
| Supabase Storage | `SupabaseStorageProvider` calls Supabase Storage REST with service key/bucket. | Shared `StorageService` is used by logos, avatars and files. |
| VPS storage/filesystem | `VpsStorageProvider`, internal storage controller and optional static `/storage`. | Same shared storage abstraction. |
| AWS Textract | `modules/ocr/providers/aws-textract.service.ts` calls `AnalyzeExpense`; region defaults to `ap-southeast-1`. AWS SDK credential chain is used. | OCR is company-configured and oriented to accounting documents. |
| Gemini API | `ai-assistant` calls Gemini 2.5 Flash for assistant and voice transcription. | Tool profiles/executor cover current ERP modules. |
| Render / Vercel / Neon | Referenced in environment templates and older docs as hosting/frontend/database context. | Active checked-in staging deploy is Windows self-hosted + PM2 + IIS; production topology is not established here. |

No Supabase Auth, Redis-backed shared app cache, general event bus, or generic scheduled-job runner was found. Nest cache is in-memory. No standalone S3 client was found. The VPS internal storage endpoint is a storage integration contract; this repository does not establish deployment of the separate storage service.

## 16. Shared/Common Architecture

`src/common/access` contains shared runtime authorization and entitlement orchestration: company access resolver, `AuthUser` assembly, permission/entitlement services and sidebar builder. Decorators, guards, auth/JWT interfaces, exception filter, user mapper, pagination DTO, and general date/money/ID/JSON/normalization/error utilities are plausible cross-product platform foundations.

Some `common` files are not generic despite their location: `SubscriptionPlanPricing.util`, `subscription-access.util`, `module-access.util`, `module-permissions.util`, transaction constants/number DTOs, active permission action constants, and sidebar/module types embody current product/plan semantics. Currency helpers depend on company base currency and accounting conventions. The shared access API embeds ERP entitlements/navigation in `AuthUser`.

`PrismaService` is global infrastructure but exports every generated model to every feature. `src/storage` has a provider-neutral API and two providers; its actual consumers/folders are logos, avatars, attachments and exports. OCR is product functionality, not common. `common/mappers/user.mapper.ts` is identity-facing; most other mappers are feature-owned.

## 17. Cross-Domain Dependency Map

```text
Platform Identity (User/Auth)
 ├── Company / Membership / CompanyUnit
 │    ├── Roles, unit access, permission overrides
 │    ├── Audit logs and user/company preferences
 │    ├── Accounting setup and transaction records
 │    └── Billing customer, subscription, invoice and payment records
 ├── Auth mail and Google OAuth
 ├── User/company image storage
 └── Approval actors, billing owners and business actor fields

Platform Product Catalog
 ├── Module ↔ Permission
 ├── ModuleSystem ↔ ModuleSystemModule ↔ Module
 ├── ModuleSystemSidebar → Module
 └── SubscriptionPlan → systems/modules
      └── CompanySubscription → runtime entitlements

Accounting & Inventory
 ├── Company + CompanyUnit + User actor IDs
 ├── ChartAccount / CompanyAccountMapping / DefaultAccount
 │    ├── AP vouchers, cash disbursement, sales and journals
 │    └── Bank/discount/service/tax setup
 ├── Party → purchasing, payables, receipts, sales and memos
 ├── Item/category/variation/UOM/warehouse → purchasing and inventory setup
 ├── PurchaseRequest → PurchaseOrder entries
 ├── approval setup/rules/transactions → moduleScope strings + User approvers
 ├── tax catalog + TaxPostingRule → accounting posting behavior
 └── OCR config → OCR → Textract + accounting field normalization

AI Assistant
 ├── AccessControl/AuthUser and company context
 ├── ERP tool catalog/executor and current product data
 └── Gemini API + optional Redis/BullMQ transcription
```

Specific code evidence: purchasing resolves company units and company-owned party/project/item/service/responsibility-center records; AP lookup resolves company chart accounts, terms and responsibility centers; sales billing resolves company parties, accounts, terms, tax and journal entries; transaction services use journal and approval data; OCR reads company OCR config and maps output to configured module fields. Journal headers/details relate to Company, CompanyUnit, ChartAccount and responsibility centers. PayMongo webhooks update subscription/payment records that feed access entitlement calculation.

## 18. Deployment / Environment Architecture

### Configuration

`APP_ENV` is validated as `local`, `shared-dev`, `staging`, or `production`. Runtime validation requires a frontend origin outside local and validates storage configuration. Examples enumerate app/CORS, pooled/direct database URLs, database guard identity, JWT/OTP, Resend, Redis/BullMQ, Google OAuth, admin bootstrap, storage, PayMongo and Gemini. `.env.example` and `env.staging.example` are templates. Ignored local `.env` files exist in the checkout but were not read for this discovery.

### Checked-in deployment evidence

- `.github/workflows/deploy-staging.yml` deploys pushes to `staging` on a self-hosted Windows/X64 runner. It uses a fixed checkout at `I:\Gr8BooksNeo\apps\backend-shared-dev`, checks out the workflow SHA, runs `npm ci`, Prisma generation/build/migration, platform provisioning, company-bootstrap repair and migration status, then restarts PM2.
- `ecosystem.config.cjs` defines process `gr8booksneo-backend-shared-dev`, entry `dist\src\main.js`, `APP_ENV=staging`, `NODE_ENV=production`, and port 3002; other values come from deployment environment.
- `web.config` rewrites IIS requests to `http://localhost:3002`.
- `staging-post-deploy-health.yml` checks local port 3002 and a configured public staging health endpoint on self-hosted Windows/X64. Failure diagnostics and advisory/security/weekly review workflows also exist.
- `env.staging.example` mentions Render-style Neon URLs and Vercel frontend URLs; README/docs mention Render/Neon. Active staging workflow instead documents self-hosted Windows + PM2 + IIS. No active production deployment workflow or infrastructure-as-code establishing production hosting was found.
- Development scripts target local `.env` or `.env.shared-dev`; README/database docs discuss local/shared development and Neon staging. The actual ignored `.env.shared-dev` was not inspected for secrets.

The repository supports local PostgreSQL and guarded shared/staging/production command modes. It does not prove actual production host, database provider, or runtime topology.

## 19. Domain Ownership Matrix

| Existing Area | Current Location | Likely Domain | Dependencies | Separation Difficulty |
|---|---|---|---|---|
| Auth / identities | `src/modules/auth`, `src/modules/users`; User/auth models | Platform | User, memberships, company context, mail, Google, JWT, Prisma | MEDIUM |
| Company/workspace/units | `src/modules/workspace`, `src/modules/company`; Company/Membership/CompanyUnit | Platform | User, roles, plans/subscription, accounting defaults, reference, storage, audit | CRITICAL |
| Roles/permissions/access | `src/common/access`, `src/common/guards`, company role modules | Platform capability with product catalog inputs | Membership, CompanyRole, Permission, Module, entitlements, sidebar | HIGH |
| Subscription plans/entitlements | `src/modules/master/plan-and-packages`, `src/common/access/entitlements` | Platform | Systems/modules/permissions; CompanySubscription | HIGH |
| SaaS billing/PayMongo | `src/modules/billing`; billing schema models | Platform | Company, User, onboarding, plans, webhook lifecycle | HIGH |
| Onboarding/provisioning | `src/modules/onboarding`, `prisma/provisioning`, `prisma/company-bootstrap` | Platform flow plus product-owned defaults | User, Company, Billing, plans, units, accounting seeds, storage | CRITICAL |
| Address/reference/tax | `src/modules/address`, `reference`, `tax`; catalog models | Shared reference plus accounting tax policy | Company country/currency; TaxPostingRule and accounting | MEDIUM |
| Accounting maintenance | `src/modules/maintenance`, `tax`, system administration | Accounting & Inventory | Company, CompanyUnit, chart, party, tax, permissions, plans | HIGH |
| Purchasing/AP | `src/modules/purchasing`, `accounts-payable` | Accounting & Inventory | Company, units, users, party, item/service, terms, chart, project, approvals, journals | HIGH |
| Cash/receipts/sales/journal | `cash-disbursements`, `cash-receipts`, `sales`, `general-journal` | Accounting & Inventory | Company/unit/user, party, tax, chart, defaults, sequences, approvals, cross-posting | CRITICAL |
| OCR | `src/modules/ocr`, system-administration OCR config | Accounting & Inventory integration | Company, modules/fields, access, AWS Textract, accounting normalizers | HIGH |
| AI assistant | `src/modules/ai-assistant` | Cross-product capability, currently ERP-coupled | Auth/access, ERP profiles/executor, Gemini, Redis/BullMQ | HIGH |
| File storage | `src/storage` | Shared platform infrastructure | Config, VPS/filesystem or Supabase; logos/avatars/files consumers | LOW–MEDIUM |
| Payroll | Not found | Not present | — | — |
| CRM | Not found | Not present | — | — |

“Likely Domain” is a discovery classification for later ownership discussion, not an implemented boundary.

## 20. Refactoring Risks

| Risk area | Rating | Evidence and reason |
|---|---|---|
| Company as platform root of product tables | **CRITICAL** | Company has relations to platform billing/access and many product records. Moving product rows removes cross-database foreign keys and complicates lifecycle/provisioning. |
| CompanyUnit as shared tenant structure and accounting anchor | **CRITICAL** | Units are shared structure but referenced by many transaction tables, roles, sequences and warehouse links. |
| One Prisma client/schema/migration history | **CRITICAL** | All models/enums compile together and deploy under one history. No cross-database migration coordination exists. |
| Platform access depends on product catalog | **HIGH** | Auth context builds enabled modules, role permissions and sidebar from system/module/permission/plan links. |
| Company provisioning and billing transactions | **CRITICAL** | Company creation seeds accounting defaults in a transaction and does billing afterward; onboarding finalizes company/membership/subscription transactionally. |
| Accounting posting/cross-feature operations | **CRITICAL** | AP/cash/sales workflows resolve shared charts, parties, tax, defaults, approvals and journals; some writes rely on one Prisma transaction. |
| User foreign keys/actor history | **HIGH** | User is referenced by memberships, approvals, billing, audit, company creation and some transaction actors; some actor IDs are scalar fields. |
| Shared Prisma enums/types | **HIGH** | 98 enums and model types are generated centrally and imported across features, mixing platform/accounting semantics. |
| Plan/system/module/sidebar seeding | **HIGH** | Provisioning establishes a runtime graph for entitlements/navigation/permissions; present plan catalog only represents Accounting systems. |
| Company defaults assume accounting | **HIGH** | Company creation provisions COA, bank, warehouse, UOM, payment/disbursement/collection and other accounting defaults. |
| Shared party/item/setup records | **HIGH** | Procurement, AP and sales resolve overlapping company-owned party, item/service, term, project, tax and account records. |
| Approval workflow | **MEDIUM–HIGH** | Models are cross-cutting in shape but reference company/users and `moduleScope` strings; states and routes are current-product-specific. |
| OCR and AI profiles/tools | **HIGH** | OCR maps current module fields; AI profiles/executor target existing ERP modules/data. |
| Deployment/migration assumptions | **HIGH** | Guards, seed/provision scripts, checksums, staging deploy and PM2 operate on one schema/database identity. |
| Module boundaries/cycles | **MEDIUM** | Root imports many modules; features import auth/access/workspace concerns. No automated dependency graph/cycle policy found; code layout alone does not prove isolated buildability. |

## 21. Areas That Can Be Extracted Cleanly

These have comparatively clear application/provider boundaries; that does not mean their current records can be moved without identity or data decisions.

- Storage API/providers (`src/storage`) have a narrow abstraction and two implementations; consumers are discoverable.
- Google OAuth, email delivery and JWT mechanics are concentrated under auth, though they read/write shared User data and other workflows call mail.
- Address lookup and geographic reference APIs have a narrow surface.
- PayMongo protocol code is concentrated in billing services; billing state still depends on Company, plans and entitlements.
- Pure utilities, DTO validation, response mappers and calculation helpers are often already feature-local.
- Product catalog files and provisioning runners are separate code paths, though their records still share the database and current product codes.

## 22. Areas Requiring Careful Migration

- `Company`, `CompanyUnit`, memberships, roles, permissions and every foreign-keyed company-owned setup/transaction table.
- User identity references, membership lifecycle, super-admin workflows, audit actors and transaction actor history.
- Subscription plan/system/module graph, dynamic authorization, sidebar and company subscription lifecycle.
- Onboarding, workspace company creation, payment verification, defaults, cleanup/repair and logo movement.
- Posting chains among procurement, AP, sales, cash workflows, taxes, chart accounts, approval and journal entries.
- Child/detail rows with company/unit and parent transaction relations, including uniqueness and deletion semantics.
- Provisioning idempotency, seed ordering, default COA dependencies and production command guards.
- Prisma migration baseline/checksum continuity and the current one-client/one-schema release workflow.
- AI tool authorization/data access and OCR module configuration/normalizers, which map to the existing product catalog.

## 23. Unknowns / Questions Requiring Decisions

This discovery intentionally does not resolve future architecture questions. The repository does not answer:

1. Whether Company remains the universal tenant/customer for all products, and whether company units/branches are shared.
2. Where User identity/auth/membership will be owned, and how product applications will validate identity and membership.
3. Whether Payroll/CRM use the same company/unit, role grants, audit, currency/reference and invitation concepts.
4. Whether subscriptions are company-wide bundles or product-specific; current plans cover Accounting systems only.
5. Whether platform builds a combined permissions/sidebar context or delegates product authorization to applications/services.
6. Which records are shared reference data versus Accounting-owned, especially Party, Tax, item/service catalogs, address and company profile.
7. How cross-product transactions behave across logical databases; current code relies on foreign keys and Prisma transactions.
8. Whether inventory functionality exists outside this repository; inspected schema/modules show master data but no stock transaction model family.
9. The actual production host/database/deployment approval path and whether Render/Vercel/Neon references are current or stale. Checked-in deployment details are strongest for staging.
10. Whether Redis queues are enabled in each deployed environment and whether workers remain inside API processes; code supports both queued and inline modes.

## 24. Files Reviewed

The repository root and file inventory were inspected; representative implementation and architecture files were read across these areas (not every endpoint or every migration body):

- **Repository/config:** `README.md`, `package.json`, `nest-cli.json`, `nest-cli.dev.json`, `tsconfig.json`, `tsconfig.build.json`, `eslint.config.mjs`, `.gitignore`, `prisma.config.ts`, `.env.example`, `env.staging.example`, `ecosystem.config.cjs`, `web.config`.
- **Nest bootstrap/access:** `src/main.ts`, `src/app.module.ts`, `src/app.setup.ts`, `src/openapi.ts`, `src/scripts/generate-openapi.ts`, `src/config/environment.ts`, `src/prisma/prisma.module.ts`, `src/prisma/prisma.service.ts`; representative auth, billing, onboarding, workspace, OCR, AI assistant, purchasing, AP, sales, cash, maintenance and system-administration modules/controllers/services.
- **Shared code:** `src/common/access/access-control.service.ts`, company access resolver/types, entitlement and permission services, sidebar builder, guards, decorators, `AuthUser`/JWT interfaces, mapper and utilities.
- **Persistence/provisioning:** `prisma/schema.prisma`, `prisma/migrations/migration_lock.toml`, migration directory inventory, `prisma/seed.ts`, `prisma/core/seeds/moduleCatalog.ts`, `moduleSystemCatalog.ts`, module/system/plan/super-admin seeders, `prisma/provisioning/provisioning.runner.ts`, company bootstrap registry/types and `prisma/scripts` verification/repair/provisioning entrypoints.
- **Environment/migration tooling:** `scripts/shared/env/environment-rules.cjs`, `database-guard.cjs`, `env-loader.cjs`, `command-resolver.cjs`, `run-with-env.cjs`, `run-with-process-env.cjs`, `prisma/scripts/assertLocalDatabase.ts`, `verifyMigrationHistory.ts`.
- **Integrations:** Google OAuth, AuthMail/Resend and BullMQ, PayMongo billing/webhook services, storage service and VPS/Supabase providers, AWS Textract, Gemini/BullMQ AI assistant.
- **Deployment/CI/docs:** all `.github/workflows/*.yml`, `test/jest-e2e.json`, `test/app.e2e-spec.ts`, selected `docs/architecture`, `docs/deployment`, `docs/integrations`, database and platform provisioning references; `openapi.json` role/existence.

**Working tree note:** `openapi.json` was already modified before discovery. It was not regenerated or edited. No application code, Prisma schema, migrations, environment files, scripts, CI files, dependencies or deployment configuration were changed. Tests and builds were not run.
