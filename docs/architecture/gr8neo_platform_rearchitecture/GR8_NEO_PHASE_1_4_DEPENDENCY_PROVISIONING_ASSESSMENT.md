# GR8 NEO — Phase 1.4 Dependency and Provisioning Assessment

**Assessment date:** 2026-10-13
**Repository baseline:** branch `develop`, HEAD `d9af6f634ecda9cbcd19bb3d2981c73d19ac0cc7`
**Evidence rule:** current source is authoritative. Statements below are labeled as verified behavior, proposed target, risk, or decision where the distinction matters.

## 1. Executive Summary

### Verified current behavior

The repository is one pnpm-managed NestJS modular monolith with one `src/main.ts`, one root `AppModule`, one `PORT`, one global `PrismaService`, one PostgreSQL datasource, one Prisma schema, and one migration history. Core and Books source folders are now physically organized, but persistence and many workflows still use one generated Prisma client.

The current schema contains **136 models and 101 enums**. `prisma/migrations/` contains **168 migration directories**. Static inspection found **136 direct relation fields from Books-owned models to Core-owned models**: 75 to `Company`, 54 to `CompanyUnit`, four to `User`, and three to `Module` after assigning `ModuleField` to Books for assessment purposes. This count excludes the mixed `AuditLog` model, whose two relations point to Core identities. These relations are real database constraints today, not just typed references.

The largest implementation blocker to independent databases is company/workspace provisioning. `OnboardingService.saveCompanyDetails` and `WorkspaceCompaniesService.create` pass one `Prisma.TransactionClient` through Core writes and Books seeders. `WorkspaceUsersService.create/update` similarly writes Core users/memberships and Books employee parties inside one transaction. Other cross-domain calls include company profile synchronization to a Books party and Books queries from workspace-user management for party defaults and transaction numbering.

Billing and PayMongo are currently Core-owned and their payment webhook/application transactions stay within the same Core-oriented records. Onboarding currently stages companies as `PROVISIONING`; the completion path activates the company and creates an active membership only after the onboarding draft and a matching subscription pass their checks. The exact billing callback and completion gates must be preserved and verified during later work.

### Recommendation

Keep the existing company-bootstrap and platform-provisioning mechanisms. First make the ownership and retry boundaries explicit, then separate the Core and Books work currently hidden inside shared transactions. Do not start schema extraction until those cross-domain transactions, the mixed audit log, module catalog ownership, and company/user/unit ID references have approved handling.

## 2. Current Architecture

### Verified structure

| Concern | Current implementation |
|---|---|
| Application | One Nest application; `src/main.ts` bootstraps `AppModule`; existing `PORT` is the only HTTP port. |
| Domain composition | `src/core/core.module.ts`, `src/books/books.module.ts`, minimal `src/payroll/payroll.module.ts` and `src/crm/crm.module.ts`. |
| Prisma | One `PrismaService` in `src/prisma/prisma.service.ts`, exported through `src/prisma/prisma.module.ts`; generated `@prisma/client`. |
| Datasource | One PostgreSQL datasource using `DATABASE_URL` in `prisma/schema.prisma`; `prisma.config.ts` is the root Prisma configuration. |
| Migrations | One ordered history under `prisma/migrations/`, 168 directories at this checkout. The migrations contain both platform and Books changes. |
| Runtime authorization | Shared request/access code in `src/common/access/`; Books controllers use Core auth guards and the common permission/entitlement path. |
| Local and deployment config | Root `.env` / `.env.example`; guarded scripts distinguish local, shared-dev, staging, and production environments. |

The Phase 0, 1.2, 1.3A, and 1.3B documents were read. Phase 0 and 1.3A describe earlier folder states; the 1.3B assessment is consistent with the current Core/Books source layout. Some prior phase documents remain historical rather than describing current source paths.

## 3. Core-to-Books Dependency Inventory

Cross-domain code use is not automatically a problem in a modular monolith. The database transaction and ownership boundary is the concern. Books consuming Core authentication and access context in-process is an appropriate dependency direction. Core directly invoking Books persistence work is the more difficult direction to preserve once databases are independent.

| Calling feature and source | Target and source | Purpose / models involved | Keep? | Separate-database concern and future boundary |
|---|---|---|---|---|
| `OnboardingService.saveCompanyDetails` in `src/core/onboarding/onboarding.service.ts` | Books seed functions in `src/books/maintenance/**/seed/*.ts`; `syncCompanyParty` and `ensureUserParty` in `party-maintenance/seed/` | Creates/updates `Company`, upserts `CompanyUnit`, then seeds `Party`, `ChartAccount`, `DefaultAccount`, `Term`, `ItemAttribute`, `UnitOfMeasurement`, `PaymentType`, item categories, service, tax-independent Books defaults, and related tables. Also writes `UserOnboardingDraft` and Core default roles. | Keep onboarding orchestration in Core; Books may expose an in-process provisioning operation. | **Critical:** all writes currently receive the same `tx`. A Core transaction cannot include the Books database. Preserve the company as `PROVISIONING` until required Books setup and billing gates succeed; make the Books operation safe to rerun. |
| `WorkspaceCompaniesService.create` in `src/core/workspace/companies/workspace-companies.service.ts` | Same Books default seeders, `syncCompanyParty`, `ensureUserParty`; Core `seedCompanyDefaultRoles` | Creates `Company`, head office `CompanyUnit`, Books company/employee parties and defaults, Core role defaults, and possibly Core `Membership` inside `WorkspaceCompanyProvisioningTransactionOptions` (120-second timeout). | Keep the user-facing use case in Core; move Books writes behind Books-owned application service/provisioning routine. | **Critical:** current company, unit, membership, Books seeds, and party links either all commit or roll back together. Future orchestration needs explicit partial-failure behavior. |
| `WorkspaceCompaniesService.update` in the same file | Books `syncCompanyParty` | Mirrors company name/profile data into a Books `Party`; current update transaction includes Core `Company` and Books `Party`. | Company profile stays Core-owned; whether Books needs a company-party projection is a Books decision. | **High:** use a retryable Books synchronization after Core commit. Preserve old/new values and ensure party synchronization is idempotent. |
| `WorkspaceCompaniesService.createUnit` | Core `seedUnitDefaultRoles` in `src/core/master/default-roles/seed/master-default-roles.seed.ts` | Creates Core `CompanyUnit` and company/unit role permissions. | Keep in Core. | This step is Core-only today. Books operations must validate the new unit ID in Core before using it; Books sequence/default setup is currently not created here. |
| `WorkspaceUsersService.create/update` in `src/core/workspace/users/workspace-users.service.ts` | Books `syncEmployeeParties`, `findPartyAccountingAccountOptions`, `PartyTransactionModuleCode`, and `resolveTransactionNumberForCompanyBranch` | In one tx, changes Core `User`, `Membership`, unit access, then links/creates Books `Party` (`userId`, EMPLOYEE type), obtains Books default accounts and allocates a party number. | Core owns user and membership lifecycle. Books owns employee-party and Books number/account rules. | **Critical:** multi-database transaction currently guarantees both sides. Future flow should commit Core identity/assignments, then idempotently sync the Books party; define how a failed employee-party sync is surfaced/retried before user activation or employee use. |
| `WorkspaceUsersService.findAvailableEmployeeParties` | Books `Party` and `TransactionNumberSequence` | Lists available employee parties and resolves party-code input mode. | The party lookup belongs to Books; company/unit eligibility belongs to Core. | Core should resolve/authorize company and unit context; Books should read its own party and numbering data. Avoid giving Core raw Books persistence. |
| `WorkspaceCompaniesService.cleanupProvisionedCompany` | Core Company/billing/membership/unit plus Books company defaults | Deletes billing entities, membership/units, Books chart/default accounts, banks, centers, warehouses, categories, discounts, terms, services, and related data after billing setup fails. | Preserve the failure cleanup outcome, but replace cross-database rollback with an explicit compensation policy. | **Critical:** today cleanup is one Prisma transaction. After separation it cannot atomically erase both databases; policy must distinguish cleanup-safe setup data from any user-entered data and log/retry failed cleanup. |
| Books feature modules/controllers (for example `src/books/accounts-payable/**`, `src/books/ocr/**`) | `AuthModule`, `JwtAuthGuard`, Core identity/context and `src/common/access/**` | JWT identity, active company/membership, branch access, role permissions, subscription entitlements, module permissions. Core models include `User`, `Company`, `Membership`, `CompanyUnit`, `CompanyRole`, permissions and subscriptions. | **Yes.** Books should consume shared Core authorization in-process. | The current access resolver queries the monolith's `PrismaService`; after split, this code must use Core-owned persistence or a Core service facade. Books must still scope every Books query by the authorized company and unit context. No internal HTTP is needed. |
| `src/books/maintenance/party-maintenance/party-maintenance.service.ts` | Core `AddressService` and `AddressModule` | Address autocomplete/name resolution uses `Region`, `Province`, `CityMunicipality`, and `Barangay` reference data. | Reasonable in-process Core/reference dependency if Core owns the common reference catalog. | No cross-database foreign key is needed. Keep lookup APIs stable or inject a Core reference provider. Confirm reference data ownership before splitting. |
| Books cash-disbursement/count-sheet and voucher modules | Core `TablePreferencesModule` / `UserTablePreference` | Stores user/company table layout preferences. | Likely Core-owned generic user preference; Books consumes it. | Current `UserTablePreference` has FKs to Core User and Company. Keep it Core-side or make preferences Books-owned per product; choose one before moving its data. |
| Books transaction services, approval management, and Core workspace audit service | Shared `AuditLog` model and `src/common/utils/audit-trail.util.ts` | Core workspace events and Books approval/document events write/query a single audit table. | Shared semantics may remain, but shared persistence is not established by the source layout. | **Critical decision:** Books posting/approval transactions can write `AuditLog` in the same transaction. A Core-owned audit service would break atomicity; splitting logs requires preserving the current workspace audit API and ordering/pagination. |
| Books transaction-number/form-signatory features | Core-owned module catalog candidates (`Module`, `ModuleSystem`) | `TransactionNumberSequence.moduleId` and `FormSignatorySetup.moduleId` identify the module code. | Keep stable module codes as shared product contracts. | These are direct FK fields today. Prefer a stable logical `moduleCode` at the persistence boundary, or explicitly define a catalog projection; do not rely on cross-database numeric IDs. |

### Directional conclusion

Static import review found many Books-to-Core references to auth guards and context, plus Core-to-Books references concentrated in onboarding/company creation and workspace employee management. The latter are not reasons to introduce HTTP, queues, or a shared repository. They are reasons to move the Books-owned work behind an in-process Books application service and define commit/retry semantics at the Core use-case boundary.

## 4. Company Creation Workflow

### A. Registration and verification

1. `AuthService.register` in `src/core/auth/auth.service.ts` normalizes email, hashes the password, then in one Core transaction checks uniqueness and creates `User` plus a `SIGNUP` `EmailVerificationCode`.
2. Verification email is sent after commit. Registration does **not** create a company.
3. Email verification updates the identity/verification state; onboarding remains a later flow.

### B. Onboarding workflow

| Step | Current code and behavior | Ownership today |
|---|---|---|
| Plan selection | `OnboardingService.getPlans/selectPlan` reads `SubscriptionPlan`, prices, usage rules, discounts, systems, modules. A changed plan can supersede prior onboarding subscription state through `BillingService`. | Core plans and entitlement catalog. |
| Draft company details | `saveCompanyDetails` validates country/currency and name, then starts a 120-second Prisma transaction. It creates or updates a `Company` with `isActive: false`, `status: PROVISIONING`, and `createdByUserId`; upserts the `HEAD-OFFICE` `CompanyUnit`; writes Books company/employee parties; runs 14 Books default seeding functions and Core company-role defaults; updates `UserOnboardingDraft.provisionedCompanyId` and completion marker. | Mixed Core + Books in one database transaction. |
| Billing choice: free manual trial | `saveBilling` rejects manual billing when the plan has a positive `trialPriceInCents`. For a zero-price trial it creates/updates a `TRIALING` `CompanySubscription`, records manual mode and trial expiry, and marks the draft billing complete. | Core. |
| Billing choice: paid manual trial/checkout | `BillingService.createManualCheckoutSession` creates/ensures invoice and `BillingPaymentAttempt`, creates a PayMongo checkout session, and records provider IDs/status. The onboarding company already exists but stays in `PROVISIONING` and inactive. Reusable checkout attempts may be returned. | Core. |
| Paid webhook | `PaymongoWebhookService` verifies/records the provider event, prevents applying a second unrelated paid attempt to the same invoice, marks invoice and attempt paid in a transaction, then calls `BillingPaymentApplicationService.applyPaidAttempt`. For onboarding this updates the subscription and `UserOnboardingDraft` billing completion/reference. | Core. |
| Automatic subscription setup | `saveBilling` calls `prepareCompanySubscription` and `attachPaymentMethodForCompany`; PayMongo subscription/payment intent IDs and local invoice/subscription state are stored. It then saves billing details on the onboarding draft and returns payment intent/setup state. `prepareCompanySubscription` explicitly reports that a payment-method attachment/webhook confirmation is needed before paid access. | Core. |
| Finalization | `complete` verifies plan/billing/company draft fields, then in one Core transaction activates the existing company, upserts the admin `Membership`, requires a matching subscription in the accepted status set, validates selected plan module metadata, and deletes the draft. Logo promotion and congratulations email happen after commit and are warning-only on failure. | Core. |

`complete` checks `billingCompletedAt` and accepts a matching company subscription whose status is one of `INCOMPLETE`, `TRIALING`, `ACTIVE`, `PAST_DUE`, or `UNPAID`; it does not directly query a paid invoice inside the finalizer. Manual paid-onboarding completion relies on payment-application state setting the draft's billing marker. Automatic setup marks billing details complete when saved and relies on the current subscription/entitlement checks to withhold paid access until provider confirmation. Treat this as a behavior that must be explicitly tested and preserved; do not infer a stronger or weaker payment gate from the UI alone.

### C. Additional workspace company

`WorkspaceCompaniesService.create` checks workspace administration, company-name/slug uniqueness, currency, and (for manual additional-company billing) confirms the payment attempt before creating the company. It creates the company, head office, parties, Books defaults, roles, and possibly membership in one Prisma transaction. Automatic billing setup happens afterward. If it fails, `cleanupProvisionedCompany` deletes Core and Books rows in another transaction. A paid additional-company attempt is linked to the new company/subscription/invoice only after company creation. This means the pre-payment rule for additional companies differs from onboarding's inactive `PROVISIONING` company shell.

### D. Future separated-database sequence (proposed)

1. Keep user registration, verification, plan selection, billing, company IDs, membership, and onboarding draft in Core.
2. Preserve the current onboarding state transition: an unready company remains inactive/`PROVISIONING`; do not expose it as an active tenant or issue usable product access early.
3. After Core has the company and head-office IDs, call a Books-owned provisioning method **in process** with stable logical IDs and the required company profile. Books commits only its own defaults and party projection.
4. Make Books provisioning safe to re-run. Reuse the existing seeders/company-bootstrap inspections after auditing their unique keys and `create` behavior; do not create a new generic framework by default.
5. Only run the current Core completion/activation transition after the required Books setup and existing billing checks pass. Keep payment and webhook processing Core-only.
6. On failure, leave an observable non-active state and provide a retry/reconciliation path. Use existing `CompanyStatus` and onboarding draft where that is sufficient; a new provisioning table is a decision only if current state cannot record the necessary recovery data.
7. Define what happens if Books setup succeeds but Core finalization fails; retries must not duplicate Books defaults or parties.

This is an orchestration across two local database transactions, not a distributed transaction. No queue or internal HTTP call is required for the current single-process target.

## 5. Onboarding and Billing Dependencies

`src/core/billing/` is platform billing; `src/books/sales/billing/`, `billing-invoice/`, and `billing-statement/` are customer accounting documents. They have different owners despite similar names.

PayMongo webhook receipt, event state, local subscription invoices, payment attempts, subscription state, and Core company activation currently share one database. Webhook processing uses idempotent event/payment-attempt state and a separate payment-application transaction. Preserve raw-body/signature validation, provider event idempotency, retry endpoint behavior, manual versus auto billing semantics, trial-price handling, and the point at which paid access is granted.

**Future boundary:** all plan, company subscription, invoice-for-platform-billing, payment attempt, customer, method, webhook, and onboarding models belong in Core. Books customer invoices remain in Books. Do not share billing tables/Prisma models between them.

## 6. Platform Provisioning Architecture

### Verified runner

`prisma/provisioning/provisioning.runner.ts` is a fixed ordered runner called by `prisma/scripts/provision-platform.ts` through `runSeedTask`. It has six steps:

| Order | Current function | Current data | Proposed owner |
|---:|---|---|---|
| 1 | `seedModules()` | `Module`, `Permission`; disables catalog entries absent from configured catalog, then upserts configured entries. | Core product/permission catalog, with product-specific permission definitions reviewed. |
| 2 | `seedModuleSystems()` | `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`; deactivates missing systems, removes stale module links, recreates sidebar rows. | Core product/system entitlement and navigation catalog. |
| 3 | `seedPartyEntityTypes()` | `PartyEntityType`. | Books party maintenance. |
| 4 | `seedSubscriptionPlans()` | Plans, prices, plan/system links; deactivates non-listed plans and reconciles links. | Core subscription catalog; linked product/system codes are stable contracts. |
| 5 | `seedTaxes()` | Global `Tax` catalog. | Books for current use; revisit if future products need a shared tax catalogue. |
| 6 | `seedTaxPostingRules(prisma)` | Books tax posting rules. | Books. |

The runner calculates a checksum from the version and the ordered step-name list, prints permission-architecture metrics before/after, then upserts one `PlatformVersion` record after all steps complete. It does not have a per-step registry, status row, encompassing transaction, lock, or automatic retry loop. Most catalog functions use `upsert`/`updateMany`, but sidebar rows are deleted and recreated, and partial state can remain if a later step fails. A rerun is the current practical recovery mechanism; confirm every side effect remains safe before relying on that after splitting databases.

### Environment controls

`scripts/run-with-env.cjs`, `scripts/run-with-process-env.cjs`, `scripts/env/database-guard.cjs`, and `scripts/env/environment-rules.cjs` classify commands, check `APP_ENV`, validate PostgreSQL URLs/host/database names, and restrict allowed operations. Production provisioning/repair/backfill requires `ALLOW_PRODUCTION_SAFE_SEED=true`; production reference seeding requires `CONFIRM_PRODUCTION_REFERENCE_SEED=true`. The regular Prisma seed is not allowed on staging/production. Local-only code paths also call `assertLocalDatabase()` where present. Do not bypass these wrappers in any future command move.

## 7. Company Provisioning Architecture

### Existing company-bootstrap registry

`prisma/company-bootstrap/company-bootstrap.registry.ts` defines 20 ordered handlers. `prisma/scripts/repair-company-bootstrap.ts` runs them sequentially against active companies (`CompanyStatus.ACTIVE` and `isActive: true`). Each inspection, apply, and backup is a separate Prisma transaction. In apply mode it writes a JSON backup under `tmp/backups/`, applies only when inspection is `missing`, actions exist, and the handler has an `apply`, then inspects again. Handler failures are recorded and processing continues. The file backup is not an automatic restore/rollback mechanism.

| Handler key | Responsibility | Owner |
|---|---|---|
| `subscription-plan` | Check usable subscription and plan runtime modules/sidebar. | Core. |
| `head-office` | Ensure head-office unit exists. | Core. |
| `admin-access` | Check admin membership and branch access/roles. | Core. |
| `warehouses` | Company warehouse defaults and unit availability. | Books. |
| `coa` | Chart of Accounts/default accounts. | Books. |
| `disbursement-types` | Disbursement type defaults. | Books. |
| `collection-types` | Collection type defaults. | Books. |
| `services-maintenance` | Service defaults. | Books. |
| `credit-debit-maintenance` | Credit/debit defaults. | Books. |
| `terms` | Payment terms. | Books. |
| `item-variations` | Item variation defaults. | Books. |
| `item-categories` | Item category tree and accounting defaults. | Books. |
| `unit-of-measurements` | UOM defaults. | Books. |
| `payment-types` | Payment type defaults. | Books. |
| `discounts` | Discount defaults. | Books. |
| `responsibility-centers` | Responsibility center hierarchy/defaults. | Books. |
| `bank-defaults` | Bank masterfile defaults. | Books. |
| `transaction-number-sequences` | Sequence readiness audit. | Books; references Core unit and module IDs. |
| `form-signatories` | Form-signatory readiness audit. | Books; references Core module catalog. |
| `sidebar-runtime` | Runtime entitlement/sidebar check. | Core. |

Fifteen handlers have an `apply`; subscription-plan, admin-access, transaction-number-sequences, form-signatories, and sidebar-runtime are inspection-only in this registry. Sequence inspection reports a warning rather than inventing a safe default when no sequence exists.

**Retry limitation:** the repair command only selects active companies. It does not process the `PROVISIONING` company created during onboarding. It is useful for repair of active companies, but it is not currently a general retry runner for the new-company activation path. Its backups are evidence/snapshots, and its per-handler transactions mean a failed company repair can be partially applied.

### Feature-level default seeders

Company-specific Books seeders live beside the Books features in `src/books/**/seed/`. Core role defaults live in `src/core/master/default-roles/seed/`. Many routines accept a `Prisma.TransactionClient`, which is why they participate in current company transactions. Several use upserts; others use existence checks followed by `create`. For future partial retries, inspect the unique key and concurrent retry behavior of each create-based function—do not label the whole batch idempotent solely because some routines use upsert.

## 8. Script and Seeder Inventory

### Root command surface

The current `package.json` has **166 scripts**, including **142 `db:*` aliases**. Environment variants mostly share one implementation; keep the command aliases stable while moving implementation files. The current package is `pnpm@10.33.4`.

| Command family (actual aliases in `package.json`) | Implementation | Purpose / writes | Ownership and future target |
|---|---|---|---|
| `build`, `start`, `start:staging`, `start:production`, `dev`, `dev:local`, `dev:shared`, `dev:debug` | Nest CLI and `scripts/run-with-*.cjs` | Build/start application; env wrappers guard database access. | Shared application scripts; preserve existing commands. |
| `db:generate:{local,shared}`, `db:validate:local`, `db:format`, `db:prepare:local` | Prisma CLI/config | Generate or validate schema; format changes schema text, generate changes client output. | Split to per-schema commands only after schema/client foundations; retain old aliases during transition. |
| `db:migrate:{local,create:local,shared,staging,production}`, `db:status:{local,shared,staging,production}`, `db:reset:local`, `db:rebuild:local`, `db:verify-migrations:*`, `db:verify:*` | Prisma CLI and migration/verification scripts | Status/verification read; migrations/reset/rebuild mutate. | Domain-specific migration commands later, guarded per database. Root migration orchestration should remain explicit. |
| `db:seed:local`, `db:seed:reference:*`, `db:seed:maintenance:*`, `db:seed:default-{banks,chart-of-accounts,collection-types,credit-debit,disbursement-types,discounts,item-categories,item-variations,payment-types,responsibility-centers,services,terms,units-of-measurement,warehouses}:*`, `db:seed:fixtures:local`, `db:seed:accounting-inventory-admin:local`, plus aliases `default-maintenance`, `default-coa`, and `default-uom` | `prisma/seed.ts`, `prisma/scripts/seed-*.ts`, feature seeders | Write global catalogs or per-company Books defaults; fixtures are local-only. Env suffixes are local/shared/staging/production where defined, but the guard permits different operation sets by environment. | Books for accounting defaults; Core for user/roles/plans/entitlements; Shared/Reference for PSGC/reference data; classify mixed reference command before moving. |
| `db:provision`, `db:provision:{current,local,shared,staging,production}` | `prisma/scripts/provision-platform.ts` and `prisma/provisioning/provisioning.runner.ts` | Mutates catalogs/plans/taxes and PlatformVersion. | Split seed ownership between Core and Books while retaining an explicit ordered wrapper; no duplicate runner. |
| `db:audit-legacy-saas-access:*`, `db:backfill-legacy-saas-access:*` | `audit-legacy-saas-access.ts`, `backfill-legacy-saas-access.ts`, `legacySaasAccessBackfill.ts` | Audit is read-only; backfill writes legacy SaaS access. | Core. Production backfill is gated by `ALLOW_PRODUCTION_SAFE_SEED=true`. |
| `db:repair:legacy-company-subscriptions:*`, `db:renew-company-subscription:local` | Repair/renew scripts | Mutates Core subscription/billing records; local renewal is guarded. | Core. Keep separate from Books repairs. |
| `db:audit:company-bootstrap:*`, `db:repair:company-bootstrap:*` | `prisma/scripts/repair-company-bootstrap.ts` | Audit is dry-run by default; `--apply` writes handler repairs and a JSON backup. | One orchestration with Core/Books-owned handlers or explicitly split invocations; maintain order and per-domain rollback clarity. |
| `db:bootstrap-admin:*` | `prisma/scripts/bootstrap-admin.ts` | Creates/updates platform admin access. | Core; environment guard and production confirmation remain. |
| `db:delete-user-owned-data:local`, `db:backfill-head-offices:local` | `deleteUserOwnedData.ts`, `backfillCompanyHeadOffices.ts` | Destructive data deletion and Core company/unit backfill. | Core; local-only guard; do not expose wider env aliases without review. |
| `db:verify-permissions:*` | `verifyPermissionArchitecture.ts` | Read-only architecture metrics/checks. | Core catalog/access verification; after split, verify Core plus Books module codes. |
| `db:studio:{local,shared}` | Prisma Studio | Interactive database access. | Keep explicit per-database target; do not leave a generic cross-database client. |

Suffix variants use `.env` via `run-with-env.cjs` for local/current, `.env.shared-dev` for shared-dev, and process-injected `APP_ENV` via `run-with-process-env.cjs` for staging/production. The wrappers check both `DATABASE_URL` and `DIRECT_URL`. Local guard permits localhost and the configured local database names; shared-dev pins a host/name; staging/production require configured host/name allowlists. Production write operations also require operation-specific confirmation variables.

### Script files, seed modules, and recommended destination

| Current files | Current purpose / data effect | Current DB | Proposed ownership/location |
|---|---|---|---|
| `prisma/seed.ts`, `prisma/scripts/runSeedTask.ts`, `prisma/seeds/prismaClient.ts` | Ordered full local seed; task wrapper disconnects client and sets failure exit code. Full seed calls `assertLocalDatabase()`. | Monolith `DATABASE_URL`. | Keep one root orchestrator initially under `scripts/shared/` or `prisma/` until Core/Books split. Split explicit Core and Books seed entrypoints later; do not duplicate client cleanup/error wrapper. |
| `prisma/seeds/seedSuperAdmin.ts`, `seedMasterDefaultRoles.ts`, `masterDefaultRoleCatalog.ts` | Super-admin and default-role catalog. Super-admin uses create behavior; roles upsert. | Monolith. | Core. |
| `prisma/seeds/moduleCatalog.ts`, `seedModules.ts`, `moduleSystemCatalog.ts`, `seedModuleSystems.ts`, `seedModuleFields.ts`, `seedSubscriptionPlans.ts` | Product/module permissions, systems/sidebar, dynamic fields, plans/prices/entitlements. Some update/deactivate/delete stale catalog rows. `seedModuleFields` reads frontend files if present and preserves customized required flags. | Monolith. | Core owns plans/products/entitlement framework; Books ownership of module/field definitions remains a decision. `seedModuleFields` currently discovers Books UI fields and should not be treated as an automatic Core seed. |
| `prisma/seeds/seedAddressReferences.ts`, `prisma/scripts/seed-reference.ts`, `seed-psgc.ts`, `prisma/seed-data/{region,province,citymunicipality,barangay}.csv` | Address/PSGC reference data; `seed-reference.ts` also runs Books tax posting rules. | Monolith. | Split the current mixed reference command into Core address reference and Books tax posting seed; retain one wrapper/guard. |
| `prisma/seeds/seedTaxes.ts`, `seedPartyEntityTypes.ts`, `seedCreditDebitMaintenance.ts`, `seedLocalFixtures.ts` | Tax catalog, Books party types, company credit/debit defaults, local fixtures. | Monolith. | Tax, party types and credit/debit are Books; fixtures local-only; address lookup remains Shared/Reference hosted with Core. |
| `prisma/provisioning/provisioning.runner.ts`, `prisma/scripts/provision-platform.ts`, `prisma/scripts/permissionArchitectureMetrics.ts` | Six-step platform runner plus metrics/version record. | Monolith. | Keep one top-level command; domain-owned seed routines under Core/Books, with the runner calling them in approved dependency order. |
| `prisma/company-bootstrap/company-bootstrap.registry.ts`, `company-bootstrap.types.ts`, `prisma/scripts/repair-company-bootstrap.ts` | Ordered inspect/backup/apply framework for existing active companies. | Monolith. | Preserve framework; classify handlers and pass domain-specific clients or split Core/Books handler lists without duplicating the framework. |
| `prisma/scripts/seed-default-maintenance.ts`, `seed-default-{bank-accounts,chart-of-accounts,collection-types,credit-debit-maintenance,disbursement-types,discounts,item-categories,item-variations,payment-types,responsibility-centers,services,terms,units-of-measurement,warehouses}.ts`, `seed-accounting-inventory-admin.ts` | Books default maintenance seeding for companies or admin setup. Some files call feature-level `seedCompany*Defaults`; transaction scope varies by script. | Monolith. | Books; eventually `scripts/books/` wrappers and Books Prisma seed imports. Preserve command aliases and local/remote guard decisions. |
| `prisma/scripts/audit-legacy-saas-access.ts`, `backfill-legacy-saas-access.ts`, `legacySaasAccessBackfill.ts`, `repair-legacy-company-subscriptions.ts`, `renew-company-subscription.ts`, `bootstrap-admin.ts` | Core access audits/backfills, subscriptions, admin bootstrap. | Monolith. | Core scripts/provisioning. Backfills/repairs require backups and production approval. |
| `prisma/scripts/backfillCompanyHeadOffices.ts`, `deleteUserOwnedData.ts`, `repairLocalMigrationChecksum.ts`, `verifyMigrationHistory.ts`, `verifyPermissionArchitecture.ts`, `verify-item-suppliers.ts`, `seed-local-fixtures.ts`, `assertLocalDatabase.ts` | Core backfill/destructive cleanup; migration metadata repair/verification; Books supplier verification; local fixtures and guard. | Monolith. | Split by actual model ownership, not filename. `repairLocalMigrationChecksum.ts` and data deletion require special review; keep local-only until explicit approval. |
| `scripts/env/{command-resolver,database-guard,env-loader,environment-rules}.cjs`, tests, `scripts/run-with-{env,process-env}.cjs` | Environment parsing, command allowlist, database target guard, process launch; unit tests cover policy. | N/A; wraps Prisma/script commands. | `scripts/shared/`; retain one guard implementation. Extend allowlists deliberately for each future schema/database. |
| `scripts/{backup-local-database.cjs,generate-prisma-client.cjs,generate-prisma-if-needed.cjs}` | Local backup and generated-client lifecycle. | Current monolith. | Shared/root tooling until per-domain clients exist; backup command must become explicit about which databases it covers. |
| `src/core/master/default-roles/seed/master-default-roles.seed.ts` | Creates company/unit role and permission defaults in a caller-supplied transaction. | Monolith transaction. | Core company provisioning. |
| `src/books/**/seed/*.ts`, including chart, bank, terms, payment, item, party, warehouse, service, tax posting | Feature-owned company defaults and party projection. Some upsert, some existence-check/create. | Monolith transaction in onboarding/company workflow. | Keep beside Books feature; have Books-owned provision operation call them with Books client. Do not copy into `prisma/seeds/`. |

### Inventory completeness note

The table covers each distinct database script/seed entry point and command family. `package.json` expands many canonical entries into local/shared/staging/production aliases; the full exact alias list remains in the root manifest. There is no separate package-level seeder per domain today.

## 9. Prisma Model Ownership

### Verified schema facts

`prisma/schema.prisma` has a single `client` generator, one PostgreSQL datasource (`DATABASE_URL`), **136 models**, and **101 enums**. There are 168 migration folders. One migration creates `address_autocomplete_view`; source also uses parameterized `$queryRaw` for address view reads and `$executeRaw` advisory transaction locks for receipt numbering. The schema contains many explicit `@@unique`, `@@index`, enum, JSON, Decimal, BigInt, and relational constraints. Model ownership cannot be inferred from filenames or migration names alone.

### Proposed ownership inventory

This is a planning classification based on current feature behavior. `AuditLog` is marked unresolved because both domains write it. `ModuleField` is classified under Books for its current field-management behavior, while `Module`/`ModuleSystem` and subscription entitlements are Core platform catalogs.

| Classification | Models |
|---|---|
| **CORE (32)** | `User`, `UserAuthIdentity`, `AuthSessionHandoff`, `EmailVerificationCode`, `Company`, `CompanyUnit`, `Membership`, `MembershipUnitAccess`, `CompanyRole`, `UserTablePreference`, `Module`, `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`, `PlatformVersion`, `Permission`, `CompanyRolePermission`, `MembershipPermission`, `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanUsageRule`, `SubscriptionPlanDiscountTier`, `SubscriptionPlanModule`, `SubscriptionPlanSystem`, `UserOnboardingDraft`, `CompanySubscription`, `BillingPaymentAttempt`, `BillingCustomer`, `SubscriptionInvoice`, `BillingPaymentMethod`, `BillingWebhookEvent`, `MasterDefaultRole`. |
| **BOOKS (99)** | `ApproverSetup`, `ApproverSetupUser`, `ApprovalRule`, `ApprovalTransaction`, `ApprovalTransactionApprover`, `Tax`, `ModuleField`, `FormSignatorySetup`, `FormSignatoryRow`, `TransactionNumberSequence`, `ChartAccount`, `CompanyAccountMapping`, `DefaultAccount`, `BankAccount`, `ServiceMaintenance`, `Term`, `ProjectMaintenance`, `ItemAttribute`, `ItemAttributeValue`, `ItemCategory`, `Warehouse`, `WarehouseBranch`, `WarehouseAccess`, `UnitOfMeasurement`, `PaymentType`, `Discount`, `ResponsibilityCenter`, `ResponsibilityCenterClassification`, `ResponsibilityCenterType`, `Party`, `PartyEntityType`, `PartyAddress`, `ItemBasicInfo`, `ItemPricing`, `PurchaseRequest`, `PurchaseRequestEntry`, `PurchaseOrder`, `PurchaseOrderEntry`, `AccountsPayableVoucher`, `AccountsPayableVoucherDetails`, `CashVoucher`, `CashVoucherDetail`, `CashVoucherSourceAllocation`, `DisbursementVoucher`, `DisbursementVoucherDetail`, `DisbursementVoucherSourceAllocation`, `CashAdvance`, `CashAdvanceLiquidationBatch`, `CashAdvanceLiquidationLine`, `CashAdvanceSettlementDocument`, `CashAdvanceDetail`, `PettyCashVoucher`, `PettyCashVoucherDetail`, `PettyCashReplenishment`, `PettyCashReplenishmentDetail`, `PettyCashCountSheet`, `PettyCashCountDenomination`, `PettyCashCountCheck`, `PettyCashCountVoucher`, `RevolvingFund`, `RevolvingFundDetail`, `RevolvingFundReplenishment`, `RevolvingFundReplenishmentDetail`, `RequestForPayment`, `RequestForPaymentDetail`, `AdvancesToSupplier`, `ServiceInvoice`, `ServiceInvoiceDetails`, `OfficialReceipt`, `OfficialReceiptDetails`, `CollectionReceipt`, `CollectionReceiptDetails`, `AcknowledgementReceipt`, `AcknowledgementReceiptDetails`, `ProvisionalReceipt`, `ProvisionalReceiptDetails`, `BillingInvoice`, `BillingInvoiceDetails`, `Billing`, `BillingDetails`, `BillingStatement`, `BillingStatementDetails`, `JournalVoucher`, `JournalEntryHeader`, `JournalEntryDetail`, `TaxPostingRule`, `ItemSupplier`, `CreditMemo`, `DebitMemo`, `CreditDebitMaintenance`, `CustomizedReportLayout`, `OcrModuleConfig`, `SalesInvoice`, `SalesInvoiceDeliveryReceipt`, `SalesQuotation`, `SalesQuotationEntry`, `SalesOrder`, `SalesOrderEntry`, `DeliveryReceipt`. |
| **SHARED / REFERENCE (4)** | `Region`, `Province`, `CityMunicipality`, `Barangay`. Proposed Core-hosted reference data, accessed through in-process reference service; no product FK should target another database. |
| **REQUIRES DECISION (1)** | `AuditLog`. It stores workspace/Core actions and Books approval/document events. A central Core table complicates atomic Books transaction logging; separate Core and Books logs affect the existing workspace audit view. |

The model counts sum to 136. `Tax` stays in Books for this plan because current tax maintenance and posting behavior is Books-owned. If Payroll/CRM later require tax data, decide whether Core offers shared reference data or each product owns an appropriate catalog before those models are created.

### Enum ownership

The 101 enums follow their owning model families: 27 Core enums include `SystemRole`, membership/company access states, `CompanyUnitType`, `CompanyStatus`, billing/subscription/payment/webhook states, plan scope/status, verification purpose, and `MasterDefaultRoleApplicability`. The remaining 74 Books enums cover cash/petty/revolving fund status, transaction numbering, accounting and maintenance statuses/types, party/tax behavior, purchase/AP/sales/receipt/journal states, and disbursement. Avoid copying enum declarations into multiple generated clients; keep each enum defined in one owning schema and use stable string codes in cross-domain contracts.

## 10. Cross-Database Relationship Risks

### Direct foreign keys

The relation inventory found 136 Books-to-Core FK fields:

| Core target | Current field examples | Count | Future treatment |
|---|---|---:|---|
| `Company.id` | `companyId` on Books configuration, party, inventory, purchasing, cash documents, sales, and accounting tables. | 75 | Keep same value as logical tenant key; remove cross-db FK only in approved DB migration. Books must validate current company status/access via Core. |
| `CompanyUnit.id` | `unitId`, `branchUnitId` across Books transactions, warehouse availability, form signatories and sequences. | 54 | Keep same ID and branch scope as logical reference. Validate unit belongs to the authorized company before writes. |
| `User.id` | `ApproverSetupUser.userId`, `ApprovalTransactionApprover.userId`, `WarehouseAccess.userId`, `Party.userId`. | 4 | Preserve numeric IDs. Define behavior for deleted/deactivated Core users; do not silently cascade away approvals/employee-party history. |
| `Module.id` | `FormSignatorySetup.moduleId`, `TransactionNumberSequence.moduleId`, `ModuleField.moduleId`. | 3 | Replace with stable module code or an approved local catalog projection; numeric Core IDs are not FK-valid in Books DB. |
| `AuditLog` | `companyId`, `actorUserId`; Core and Books both use the table. | 2 relations | Decide table ownership/split and transaction behavior before extraction. |

Current cross-FK actions include `CASCADE` (for example many company-scoped defaults and approval records), `RESTRICT` (many required company-unit transaction links), and `SET NULL` (optional party/user/approval associations). Those semantics disappear when the referenced row is in another database. In particular, Core company deletion currently has the ability to cascade into Books financial history; a future lifecycle API/soft deactivation policy must replace that safety/behavior deliberately.

### Cross-domain query/transaction constraints

- Books currently `include`s Core company/unit/user relations in tenant queries, approval histories, actor labels, and workspace context. Removing an FK does not remove those API/query needs; resolve authorized identity/context via Core and keep Books transaction reads local.
- Company, user, unit, module, permission, and subscription numeric IDs are stored or consumed in Books. Preserve their values; define stable codes or read-only projections where a Books operation needs a Core catalog row.
- Books posting and receipt transactions should remain atomic entirely in Books, including Books-owned audit rows. Do not move a row out to Core mid-transaction.
- Core billing/payment transactions can remain atomic in Core. PayMongo remains centralized in Core; never place provider secrets or direct DB credentials in cross-domain contracts.
- Address reference data is joined by PostgreSQL view/functions today; the `address_autocomplete_view` and `AddressService` raw queries must be assigned with the reference tables or rewritten to a Core-owned query.

## 11. Shared Platform Services

| Current location | Current responsibility | Proposed ownership |
|---|---|---|
| `src/common/access/company-access/**` | Resolves company membership, active company/status, usable subscription, unit access, role permissions and permission overrides using `PrismaService`. | Core-owned authorization/context service, callable in-process from Books. Its persistence must be Core Prisma. |
| `src/common/access/entitlements/**`, `permission/**`, `sidebar/**` | Resolves plan/system/module entitlements, applies permission actions, builds navigation. Some service logic is pure; entitlement lookup queries subscription/module graph. | Core owns subscription/entitlement decisions. Pure permission serialization/types can remain shared only if multiple domains truly consume them. |
| `src/common/decorators`, `interfaces`, `enums`, `guards` | Request user, route permission metadata, role/public decorators and guards. | Auth/company-context enforcement is Core policy; generic Nest metadata/types can remain shared. Avoid duplicating guards per product. |
| `src/common/utils/audit-trail.util.ts`, `src/core/workspace/audit-logs/**` | Shared AuditLog serialization and Core audit API; Books services also query/write same model. | Audit persistence is unresolved; keep pure formatting shared, decide Core vs Books storage and aggregate API. |
| `src/common/currency/company-currency.*`, `src/core/reference/**`, `src/core/address/**` | Currency/country validation and geographic lookup. | Core reference capability unless a product-owned catalog requirement emerges. Books can call in process. |
| `src/storage/**` | Storage provider abstraction and Supabase/VPS providers. | Shared infrastructure. Credentials remain server-side; future product use should be granted through scoped storage services. |
| `src/common/filters/**`, DTO/pagination, pure utils/constants | Exception formatting, shared DTO helpers and pure normalization/money/date functions. | Keep in common only when genuinely framework/domain-neutral. Do not move business seed or accounting logic here. |
| `src/prisma/**` | Current global Prisma module/service. | Transitional only. Replace with explicit Core/Books/Payroll/CRM Prisma services/modules; do not keep one shared client with access to all DBs. |

The principal current tenant isolation protection is Core access resolution plus Books’ company/branch-scoped queries. After the split, Core must still check active membership/company, subscription entitlements and unit permissions; Books must independently constrain every Books query to the trusted company and unit context. A valid JWT alone is not sufficient company authorization.

## 12. Proposed Folder Organization

The requested future tree is practical, with one adjustment: keep each Books feature seeder beside its feature (`src/books/**/seed/`) and let `prisma/books/` contain the Books Prisma schema, migrations, and database-level seed entrypoint. Do not duplicate its seed implementation under `seeds/` and `prisma/`.

```text
prisma/
  core/{schema.prisma,migrations/,seeds/,provisioning/}
  books/{schema.prisma,migrations/,seeds/,provisioning/}
  payroll/{schema.prisma,migrations/,seeds/,provisioning/}
  crm/{schema.prisma,migrations/,seeds/,provisioning/}
scripts/
  core/
  books/
  payroll/
  crm/
  shared/     # env guard, launch helpers, backups, top-level orchestration
```

There is no need to add `seeds/` and `provisioning/` repository-root trees if their contents have one clear home under `prisma/<domain>/`. Keep shared command safety tooling under root `scripts/shared/`. Maintain thin root package aliases for compatibility. The platform/company orchestration can remain singular; tasks and persistence adapters are domain-owned.

## 13. Multi-Database Migration Strategy

This is a proposed future plan; no database/schema changes were performed.

1. **Decide ownership and stable contracts.** Finalize `AuditLog`, `Module`/`ModuleField`/`ModuleSystem`, reference catalog, party-user links, and Core company/unit/user IDs. Enumerate all `companyId`, `branchUnitId`, `userId`, `moduleId` fields and all raw SQL/views. Keep existing IDs and use logical references; no cross-database FK.
2. **Separate transaction workflows before data cutover.** Make Core company/user operations and Books seeding callable as independent local transactions. Add idempotency and repair tests. Preserve company activation, billing, webhook, access, and API behavior. No queue is required for the single application; use an in-process Books provisioning service and durable existing `PROVISIONING`/draft state where sufficient.
3. **Add isolated Prisma foundations without replacing the live client.** Create four schema/client outputs and explicit Nest modules/services using `CORE_DATABASE_URL`, `BOOKS_DATABASE_URL`, `PAYROLL_DATABASE_URL`, and `CRM_DATABASE_URL`. Generate each client independently. Keep the legacy client usable until all app queries have moved. Avoid duplicate model ownership and enum declarations.
4. **Choose migration-history handling explicitly.** The existing 168 migrations are interleaved and cannot simply be copied by filename into four databases: migrations alter tables from both domains, and some have ordering dependencies. Preserve the entire old history unchanged as provenance. For each new database, create a reviewed baseline schema/migration representing its extracted current schema, record the baseline as applied on the new target, and continue with domain-only migrations. Prove baseline checksums/schema and `migrate status` behavior against disposable staging databases before approval. Do not erase the old history or pretend the new histories are continuations of only selected files.
5. **Prepare staging snapshots.** Back up the full monolith and verify restore. Import Core-owned and Books-owned rows into separate staging databases with original IDs; preserve UUID/BigInt/Decimal values, unique constraints, enum values, JSON, views, and migration provenance. Remove only cross-database FKs in the new schemas. Reconcile every old FK target, company/branch/user/module reference, and `onDelete` behavior.
6. **Validate data and tenant invariants.** Compare row counts by table, checksums or canonical key aggregates, duplicate/null checks, balances and posting totals, latest sequence values, role/permission/entitlement results, subscription/payment state, audit logs, and company/unit ownership. Set PostgreSQL sequences after importing explicit integer IDs. Validate tenant isolation and all API paths in staging.
7. **Cut over with one coordinated deployment.** Prefer a controlled write pause and one-time snapshot/copy rather than dual writes or distributed transactions. Update the one Nest deployment to instantiate four clients. Keep the old database intact/read-only for rollback. Run schema/status/data/API checks before reopening writes.
8. **Rollback.** Before reopening writes, switch the same app configuration back to the old database/client and redeploy the previous artifact. If any writes occur after cutover, rollback requires reverse-delta reconciliation; a raw pointer switch would lose those writes. Define the rollback window and write-stop gate before migration approval.
9. **Staging gates.** Test database permissions, backups/restores, cold start, all four generated clients, connection pool limits, health/readiness, existing endpoints, PayMongo webhooks, company switching, branch permissions, accounting posting, seed/repair commands, and deployment restart/rollback with non-production credentials.

### Target ownership order

Core should own identity/company/subscription/access and platform catalog state. Books should own Books accounting data and Books-specific configuration. Logical references from Books to Core (`Company`, `CompanyUnit`, `User`, module code) remain intact as values, but integrity is checked by Core in-process and by Books tenant invariants. Payroll and CRM receive no copied Books/Core models; their database foundations should wait for actual product requirements.

## 14. Risk Assessment

| Severity | Risk | Mitigation / validation |
|---|---|---|
| **CRITICAL** | Onboarding/company creation currently combines Core and Books writes in one transaction; separate DBs cannot preserve that transaction. | Extract explicit in-process Books provisioning; persist `PROVISIONING`; make retry safe; test failure between every stage and verify no premature active company or access. |
| **CRITICAL** | 136 Books-to-Core FK fields plus `Company` cascade actions underpin tenant data, branch checks, actor history, and module configuration. | Preserve IDs, inventory all columns/actions, replace cross-FKs only in new DBs, validate company/unit ownership in Core and Books, run reconciliation before cutover. |
| **CRITICAL** | `WorkspaceUsersService` transaction couples Core user/membership to Books employee party and numbering/default-account reads. | Define staged identity/party sync, retry/error UX, and employee eligibility behavior; preserve the company-user ID link without FK. |
| **CRITICAL** | Company failure cleanup deletes Core and Books records in one transaction today. | Define compensation and retention policy; never auto-delete Books data after any user activity; test retries and manual recovery. |
| **CRITICAL** | Tenant isolation and subscription/permission checks currently join Core and Books data through one Prisma client. | Centralize Core access resolution and keep Books company/unit scoping mandatory; run cross-tenant negative tests for every Books module. |
| **HIGH** | `AuditLog` is shared and Books writes it within transaction flows; Core-only audit ownership can break atomicity and audit route results. | Decide split/centralization; preserve route ordering/filter/pagination and event reliability; add transaction failure tests. |
| **HIGH** | Platform `Module`, permission, system, plan and sidebar catalogs mix product modules; Books FK fields point into that catalog. | Decide stable product/module codes, Core entitlement ownership, Books permission-definition ownership, and migration mapping. |
| **HIGH** | Auto/manual billing and onboarding state transitions are multi-step; `complete` status set and payment-application state are separate checks. | Capture existing success/failure behavior in tests; do not change PayMongo, trial, paid trial, webhook idempotency or access gating during database work. |
| **HIGH** | Migration history is one interleaved 168-step sequence and has one PostgreSQL view/raw SQL assumptions. | Keep legacy history; establish per-domain baselines only after generated schema and data reconciliation; test view, advisory locks, enums, constraints and sequences. |
| **HIGH** | Company bootstrap repair only targets active companies and is not a retry runner for `PROVISIONING`; only 15/20 handlers apply repairs. | Keep it for active-company repair; add/approve a retry path for in-progress new-company provisioning and explicit recovery state. |
| **MEDIUM** | Seeders have mixed idempotency: upserts plus create/existence-check logic and side-effecting catalog deactivation. | Audit each natural key, concurrency, and destructive update; test reruns against fixtures before per-domain release. |
| **MEDIUM** | Environment guard policies are defined around one `DATABASE_URL`/`DIRECT_URL`; future DB scripts need per-domain targets. | Extend guard tests for every domain/environment, refuse ambiguous target selection, require explicit production confirmation. |
| **MEDIUM** | Reference data and `Tax` may be mistaken for Core solely because they are shared lookups. | Keep current Books tax ownership; decide address and future tax use from actual product contracts. |
| **LOW** | Root script aliases and older docs reference prior layout/names. | Keep command aliases; update active docs as implementation lands; keep phase reports historical. |

## 15. Recommended Implementation Roadmap

| Phase | Objective and likely files | Dependencies / risks | Validation and rollback | Approval gate |
|---|---|---|---|---|
| **1.5 — Organize scripts and provisioning ownership** | Group standalone command wrappers and database seeds under `prisma/core`, `prisma/books`, `scripts/core`, `scripts/books`, `scripts/shared`; keep company-bootstrap orchestration singular. Update root package aliases and script tests. No schema changes. | First approve model/handler ownership and decide how to treat mixed `seed-reference`, platform catalogs, and `AuditLog`. Main risk is losing database safety guards or command compatibility. | Package command mapping tests; env/database guard tests; diff old/new command resolution; run local schema validate and dry-run-only inspections. Rollback is path/script move revert while aliases remain stable. | Approve exact folder map and ownership of mixed catalog/reference entries. |
| **1.6 — Decouple Core/Books provisioning transactions** | Add a Books-owned company-provisioning application service around existing `src/books/**/seed/` functions; change onboarding/company/workspace-user orchestration only after approval. Preserve one database initially. Review `WorkspaceCompaniesService` cleanup and Books employee-party sync. | Depends on Phase 1.5 inventory. Highest risk is behavior around company status, payment, membership, cleanup, and employee assignment. No queue or new table by default. | Failure-injection tests at each stage; seed rerun/idempotency tests; onboarding manual/free/paid/auto flow tests; company-access/tenant tests. Rollback to existing monolithic transaction implementation. | Approve provisioning state transitions and partial-failure/retry UX before implementation. |
| **2.0 — Independent Prisma schema/client foundations** | Add domain schemas/generators and `CorePrismaService`, `BooksPrismaService`, `PayrollPrismaService`, `CrmPrismaService`; likely `prisma.config.ts`, `src/prisma/**`, env templates, root scripts. Do not switch live features yet. | Requires approved model/enum ownership and FK map. Risk is duplicate/missing models, enum ownership, generated type imports and build artifacts. | Generate all clients from schemas; schema validation; ensure no app feature uses new clients prematurely; no DB mutations. Rollback by restoring old config/client path. | Approve per-model schema ownership and migration-baseline strategy. |
| **2.1 — Prepare Core/Books database migration** | Provision disposable local/staging databases and baseline migrations; write reviewed export/import/reconciliation scripts and backups. | Requires Phase 2.0 and production-like schema/data copy. Risk: old migration history cannot be sliced directly; raw SQL/view and enum dependencies. | Restore-tested backup; schema diff; `migrate status`; row/FK mapping dry run; exact ID/sequence plan. Rollback by dropping only disposable targets; production remains unchanged. | Approve database names, baseline histories, and migration/cutover window. |
| **2.2 — Migrate and cut over Core/Books data** | Copy existing Core and Books rows with IDs preserved; remove cross-db FKs only in target schemas; configure one Nest app to use independent clients. | Requires approved workflow changes, backups, tenant test plan and cutover owner. Highest risk: loss/corruption, API incompatibility, split transactions. | Row counts, aggregates, FK/logical-reference reconciliation, accounting balance/posting checks, full tests and endpoint tests on staging; write pause and rollback gate. Rollback to untouched old DB before accepting new writes; otherwise reconcile delta. | Separate explicit approval after staging evidence; not implied by this assessment. |
| **2.3 — Payroll and CRM database foundations** | Create only domain schemas and clients needed for approved Payroll/CRM scope. | Depends on actual product requirements and Core identity/entitlement contracts. Do not copy Books models. | Domain-specific tests/schema checks and tenant-context tests. Roll back isolated schema/client without affecting Core/Books. | Approve models and data ownership per product. |

The Phase 1.5 script move alone does not make a multi-database cutover safe. Phase 1.6 is the key prerequisite because the current monolithic provisioning transaction cannot exist after the split.

## 16. Validation Results

Read-only checks executed for this assessment:

| Check | Result |
|---|---|
| `corepack pnpm run typecheck` | Passed. |
| `corepack pnpm test --runInBand` | Passed: 199 suites, 935 tests. |
| `corepack pnpm run lint:check` | Passed. |
| `corepack pnpm run db:validate:local` | Passed; guard approved `prisma:validate`, and Prisma validated `prisma/schema.prisma`. No connection or database mutation occurred. |
| Source/schema inspection | One datasource/client and 136 models/101 enums observed; 168 migration folders; shared transaction and FK inventory documented above. |

No migrations, database seeds, provisioning, resets, repairs, database creation, or data-changing commands were run. No source, Prisma schema, migration, script, environment, or deployment file was modified for this assessment.

## 17. Decisions Requiring Approval

1. **AuditLog:** keep a single Core audit store with an explicit transaction/failure policy, or split Core and Books audit records and preserve the current workspace audit API through in-process aggregation.
2. **Module catalog ownership:** Core product/system/entitlement catalog versus Books-owned feature/permission/field catalog; choose stable cross-domain codes and decide whether `ModuleField` stays Books-owned.
3. **Reference ownership:** confirm Core owns address/PSGC reference tables and the autocomplete view; confirm `Tax` remains Books-owned until Payroll/CRM requirements exist.
4. **Company provisioning retry contract:** confirm `CompanyStatus.PROVISIONING` remains non-active; decide retry visibility, operator/user recovery, and whether all existing seeders can be safely rerun.
5. **Payment completion behavior:** lock tests for free trial, paid manual trial, manual renewal, automatic subscription setup, webhook retries, and exact paid-access gates before changing orchestration.
6. **Employee identity link:** preserve `Party.userId` as a logical Core user ID; decide whether failed Books party synchronization blocks invitations/employee use or remains a repairable projection.
7. **Core company/user/unit lifecycle:** replace current FK cascade/restrict/set-null behavior with explicit deactivate/delete rules; preserve Books financial records and history.
8. **Migration history:** approve per-domain baseline migrations while retaining the existing 168-file history as immutable provenance; confirm the new databases start from current-state baselines rather than partial subsets of the old chain.
9. **Data cutover mode:** approve write-pause snapshot/copy and rollback window; dual-write is not recommended for the single-developer scope without a demonstrated need.
10. **Phase order:** approve Phase 1.5 script organization followed by Phase 1.6 provisioning-boundary work before Prisma client/database implementation.
