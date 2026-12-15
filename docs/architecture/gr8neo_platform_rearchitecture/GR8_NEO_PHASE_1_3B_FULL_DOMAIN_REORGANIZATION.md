# GR8 NEO — Phase 1.3B Full Domain Reorganization

## 1. Executive Summary

The existing NestJS application has been reorganized into Core and Books source domains. All clearly classified feature trees previously under `src/modules/` now live under `src/core/` or `src/books/`. The one existing bootstrap, root `AppModule`, HTTP port, Prisma service, Prisma schema, API controller metadata, and deployment setup remain in place.

The moves were structural. Business logic, DTOs, controller decorators, transaction behavior, and Prisma models were not intentionally changed. Core/Books composition modules now register their respective feature modules, while `AppModule` retains shared infrastructure and the domain modules. Payroll and CRM remain minimal placeholders because there are no existing business features to move into them.

## 2. Architecture Decisions

- One NestJS application and one `src/main.ts` bootstrap remain in use.
- Core owns identity, workspace, company, SaaS billing, onboarding, catalog, and generic user-facing platform features.
- Books owns accounting and inventory workflows, including tax, OCR, and the current Gr8Books-specific AI assistant.
- Shared contains the operational health feature. Existing `src/common/`, `src/prisma/`, and `src/storage/` remain shared infrastructure.
- The current Prisma implementation is unchanged. No independent database, schema, or Prisma client was introduced.
- Historical phase documents remain historical; active development guidance and current source-path documentation were updated where they described the old `src/modules/` layout.

## 3. Previous Source Structure

Before the moves, most features were organized as `src/modules/<feature>/`. Phase 1.3A had already moved the Core dashboard, Books form signatories, and shared health endpoint. Phase 1.3B moved the remaining clear Core and Books feature trees and assembled them in `CoreModule` and `BooksModule`.

## 4. New Source Structure

```text
src/
  main.ts
  app.module.ts
  app.setup.ts
  core/
    core.module.ts
    address/
    auth/
    billing/
    company/
    dashboard/
    master/
    onboarding/
    reference/
    table-preferences/
    users/
    workspace/
  books/
    books.module.ts
    accounts-payable/
    ai-assistant/
    cash-disbursements/
    cash-receipts/
    general-journal/
    inventory/
    maintenance/
    ocr/
    purchasing/
    sales/
    system-administration/
    tax/
  payroll/payroll.module.ts
  crm/crm.module.ts
  shared/health/
  common/
  prisma/
  storage/
```

## 5. Core Modules Moved

The following complete feature trees moved from `src/modules/` to `src/core/`:

| Previous path | Current path | Ownership basis |
|---|---|---|
| `src/modules/auth/` | `src/core/auth/` | Authentication, JWT strategy, login and identity flows. |
| `src/modules/users/` | `src/core/users/` | Platform user profile and avatar handling. |
| `src/modules/workspace/` | `src/core/workspace/` | Workspace company/unit, workspace user, and audit features. |
| `src/modules/company/` | `src/core/company/` | Company branch roles and branch users. |
| `src/modules/billing/` | `src/core/billing/` | SaaS subscriptions, payment attempts, PayMongo, and webhooks. |
| `src/modules/onboarding/` | `src/core/onboarding/` | Platform/company onboarding and plan selection. |
| `src/modules/master/` | `src/core/master/` | Platform catalog, package, system, and default-role administration. |
| `src/modules/address/` | `src/core/address/` | Shared address lookup used in platform/company workflows. |
| `src/modules/reference/` | `src/core/reference/` | Shared reference catalogs, including country/currency setup. |
| `src/modules/table-preferences/` | `src/core/table-preferences/` | User/company view preferences keyed by feature identifier. |

`src/core/dashboard/` had already been created in Phase 1.3A and remains in Core.

## 6. Books Modules Moved

The following complete feature trees moved from `src/modules/` to `src/books/`:

| Previous path | Current path | Ownership basis |
|---|---|---|
| `src/modules/maintenance/` | `src/books/maintenance/` | Books master data and accounting setup, including the Phase 1.3A form-signatory feature. |
| `src/modules/purchasing/` | `src/books/purchasing/` | Purchase requests, orders, and receipts. |
| `src/modules/accounts-payable/` | `src/books/accounts-payable/` | AP vouchers and accounting services. |
| `src/modules/cash-disbursements/` | `src/books/cash-disbursements/` | Cash disbursement and payment workflows. |
| `src/modules/cash-receipts/` | `src/books/cash-receipts/` | Receipts and collection workflows. |
| `src/modules/general-journal/` | `src/books/general-journal/` | General journal and posting workflows. |
| `src/modules/sales/` | `src/books/sales/` | Sales documents and accounting invoices. |
| `src/modules/inventory/` | `src/books/inventory/` | Inventory and delivery receipt workflows. |
| `src/modules/system-administration/` | `src/books/system-administration/` | Books approval, field, OCR, reporting, and transaction-number configuration. |
| `src/modules/ocr/` | `src/books/ocr/` | Current OCR processing is tied to accounting documents and Books normalizers. |
| `src/modules/tax/` | `src/books/tax/` | Tax codes and tax posting/account mapping are accounting behavior. |
| `src/modules/ai-assistant/` | `src/books/ai-assistant/` | Current profiles, tools, and operations are Gr8Books/accounting-specific. |

Each directory mapping above includes the full subtree: controllers, services, DTOs, mappers, types, tests, and feature-specific utilities that were present. The old `src/modules/` tree is no longer present.

## 7. Shared Modules Moved

Phase 1.3A had moved health to `src/shared/health/`; it remains there. No additional business module was put in Shared during this phase. General infrastructure remains in `src/common/`, `src/prisma/`, and `src/storage/`.

## 8. Modules Deferred and Why

No clearly classified feature tree was left under `src/modules/`; the directory is removed. Some responsibilities still span domains and need later design work rather than more path moves:

- Workspace company creation and onboarding still invoke Books default-provisioning/seed routines through the current single Prisma client.
- Workspace user management includes employee-party integration and Books transaction-number helpers. Its primary identity and workspace responsibility justified keeping it in Core, but the Books calls remain a cross-domain seam.
- Core address/reference modules are consumed by Books features. This is an accepted code-level dependency for now; product data ownership and future database ownership still need review.
- OCR currently belongs to Books because its flows and normalizers process accounting documents. Reusing OCR for future Payroll/CRM would require a separate capability boundary later.
- The AI assistant currently lives in Books because its profiles and tools are Books-specific. A broader cross-product assistant is a future decision.

These are deferred boundary decisions, not unclassified source trees.

## 9. Complete File Move Inventory

All tracked files under the following old directory roots were relocated, preserving their relative paths beneath the new root:

```text
src/modules/auth/**                     -> src/core/auth/**
src/modules/users/**                    -> src/core/users/**
src/modules/workspace/**                -> src/core/workspace/**
src/modules/company/**                  -> src/core/company/**
src/modules/billing/**                  -> src/core/billing/**
src/modules/onboarding/**               -> src/core/onboarding/**
src/modules/master/**                   -> src/core/master/**
src/modules/address/**                  -> src/core/address/**
src/modules/reference/**                -> src/core/reference/**
src/modules/table-preferences/**        -> src/core/table-preferences/**
src/modules/accounts-payable/**         -> src/books/accounts-payable/**
src/modules/cash-disbursements/**        -> src/books/cash-disbursements/**
src/modules/cash-receipts/**             -> src/books/cash-receipts/**
src/modules/general-journal/**          -> src/books/general-journal/**
src/modules/inventory/**                -> src/books/inventory/**
src/modules/maintenance/**              -> src/books/maintenance/**
src/modules/ocr/**                      -> src/books/ocr/**
src/modules/purchasing/**               -> src/books/purchasing/**
src/modules/sales/**                    -> src/books/sales/**
src/modules/system-administration/**    -> src/books/system-administration/**
src/modules/tax/**                      -> src/books/tax/**
src/modules/ai-assistant/**             -> src/books/ai-assistant/**
```

The `**` mappings mean every file path below the source directory is preserved relative to the target directory; they include test files and implementation documentation stored inside feature trees. Phase 1.3A move inventory remains documented in `GR8_NEO_PHASE_1_3A_DOMAIN_STRUCTURE_IMPLEMENTATION.md` for dashboard, form signatories, and health.

## 10. Updated Imports and References

- Relative imports in moved feature files were rebased to the new directories, including static and dynamic imports, test imports, seed imports, and script/provisioning references.
- No TypeScript path alias was required; the repository uses relative feature imports.
- Repository searches found no remaining code, scripts, or Prisma references to the old `src/modules/` paths. Historical Phase 0/1.2/1.3A assessments retain old paths where they describe the architecture at that time.
- Active development guides and non-historical source references were updated to point at the current domain layout.
- `CoreModule` and `BooksModule` now compose their corresponding features. `AppModule` imports the two domain modules, Payroll/CRM placeholders, and shared/global infrastructure.

## 11. NestJS Module Composition

`src/app.module.ts` imports global Config, Cache, Throttler, Prisma, Storage, Core, Books, Payroll, CRM, and Health modules. The global throttler guard remains registered once at the root.

`src/core/core.module.ts` composes authentication, users, workspace companies/users/audit logs, company branch roles/users, billing, onboarding, master catalogs, dashboard, address/reference catalogs, and table preferences. It exports Auth, Users, and Billing modules for existing consumers.

`src/books/books.module.ts` composes Books maintenance subfeatures, purchasing, AP, cash disbursement/receipt, general journal, sales, inventory receipt, Books system administration, OCR, tax, and AI assistant modules.

An AST-based comparison of the prior module registration found 53 previously registered feature module references. They are all accounted for by the new domain composition, with no duplicate feature module registration detected. Payroll and CRM contain no moved business features.

## 12. Cross-Domain Dependencies

The move did not remove existing cross-domain service calls. The most material current seams are:

| Core feature | Books dependency | Current treatment |
|---|---|---|
| Workspace company creation/onboarding | Accounting defaults and Books seed helpers | Imports now point to `src/books/maintenance/**`; the existing provisioning sequence and shared Prisma transaction behavior remain unchanged. |
| Workspace users | Employee-party integration and transaction number helpers | Imports now point to Books modules; no logic or API behavior changed. |
| Company onboarding/address setup | Address/reference catalogs also used by Books party features | Address/reference modules are currently composed in Core and imported where needed. |

These seams should be revisited before database separation. This phase did not add internal HTTP calls or new abstraction layers.

## 13. Prisma Compatibility

The existing `src/prisma/PrismaService` remains the only Prisma service. `prisma/schema.prisma`, migration history, generated-client configuration, database URLs, and schema models were not moved or edited as part of domain separation. No migration, seed, provisioning, reset, or repair command was run.

## 14. Scripts and Seed References

The directories `scripts/`, `prisma/seeds/`, `prisma/scripts/`, and feature seed directories were not reorganized. Imports referring to moved feature seeders were updated to the new `src/core/` or `src/books/` paths. Existing environment/database safety guards were preserved.

Future ownership is expected to place platform-level setup (plans, roles, users, subscriptions) with Core and accounting defaults (chart of accounts, warehouses, terms, payment types, units, transaction defaults) with Books. The current company bootstrap still coordinates both through the existing framework; splitting that transaction is a later database/provisioning phase.

## 15. Provisioning Compatibility

Existing provisioning and company bootstrap remain under `prisma/provisioning/` and `prisma/company-bootstrap/`. Registry handlers and their order were preserved. Imports into moved Books defaults were updated. No duplicate provisioning framework was introduced and no provisioning command was executed.

## 16. Validation Per Batch

| Batch | Scope | TypeScript | Targeted tests |
|---|---|---|---|
| 1–2 | Core features, including auth, workspace, billing, onboarding, master, address/reference, and preferences | Passed after Core moves and Books dependencies were available. | Core targeted suites were run with later Core-focused validation. |
| 3 | Books maintenance and related low-risk setup | Passed. | 58 suites, 189 tests passed. |
| 4 | Purchasing, inventory, OCR, and dependent system-administration features | Passed after moving approval-management and OCR-maintenance with their Books dependencies. | 10 suites, 93 tests passed. |
| 5 | AP, cash disbursement, cash receipt, general journal, and sales | Passed. | 79 suites, 338 tests passed. |
| 6 | Remaining Books system administration, tax, and AI assistant | Passed. | 32 suites, 205 tests passed. |

During intermediate batches, typecheck identified imports whose dependencies were scheduled for later batches. Those dependency trees were then moved into Books and the checks passed. No unresolved relocation failure remains.

## 17. Final Validation Results

| Check | Result |
|---|---|
| `corepack pnpm run build` | Passed (`nest build`, exit 0). |
| `corepack pnpm run typecheck` | Passed (exit 0). |
| `corepack pnpm test --runInBand` | Passed: 199 suites and 935 tests. |
| `corepack pnpm run lint:check` | Passed (exit 0). |
| `corepack pnpm run db:validate:local` | Passed; local safety guard approved schema validation and Prisma reported `prisma/schema.prisma` valid. No database connection or mutation was performed. |
| `git diff --check` | Passed before final documentation write; rerun after this report. |
| API route source review | Controller route decorators and paths were not edited as part of the moves. `openapi.json` has no diff. No live HTTP smoke test was run. |

## 18. API Compatibility Review

The moved controllers retain their decorators and route strings; only import paths and module composition changed. `openapi.json` is unchanged. This supports source-level API compatibility, but does not substitute for an HTTP runtime test against a configured application/database.

## 19. Known Issues

- Core provisioning still calls Books seed/default services in-process through the legacy shared Prisma client.
- Core workspace-user workflows still depend on Books employee-party and transaction-number functionality.
- Address/reference catalogs are composed in Core while also consumed by Books features.
- Payroll and CRM are intentionally placeholders without business modules.
- The source move does not yet create separate Prisma clients, schemas, database URLs, migrations, or provisioning ownership.

## 20. Remaining Work

- Review and decouple Core-to-Books provisioning and workspace-user integration before persistence is split.
- Define ownership of address/reference data and cross-domain IDs before independent database migrations.
- Extract Core and Books Prisma schemas/clients only in a separately approved database phase with data-preserving migration and rollback plans.
- Add Payroll and CRM business features when their product requirements are ready.
- Plan deployment compatibility only after the modular monolith and persistence boundaries are validated.

## 21. Recommended Next Phase

The next safe step is a focused dependency-boundary assessment for company provisioning, workspace-user/employee-party integration, and Core-owned reference data. Preserve the current single-database behavior until that work defines how to maintain atomicity and recovery across future domain-owned persistence. Do not begin schema splitting until those cross-domain workflows have an approved migration and rollback design.
