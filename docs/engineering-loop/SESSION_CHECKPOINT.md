# Gr8 Neo Migration — Engineering Session Checkpoint

**Timestamp:** 2026-10-19T08:42:00+08:00  
**Repository Working Directory:** `/Volumes/MacMini4DevSSD/Developer/Projects/Gr8BooksLite/gr8bookslite-backend`  
**Current Status:** **ONBOARDING 500 ERROR RESOLVED — Cross-Domain Provisioning References & Profile Propagation Wired, All 208 Test Suites Passing (1,030 tests), 41/41 Foundation Tests Passing, 0 TypeScript Errors, NestJS Production Build Passing**

---

## 1. Executive Summary

1. **Resolved `POST /api/v1/onboarding/company-details` 500 Error:**
   - **Root Cause:** In the multi-database architecture (`gr8neo_core` and `gr8neo_books`), `CompanyUnit` and `Module` are owned exclusively by `gr8neo_core`. During onboarding, when `OnboardingService.saveCompanyDetails` called `BooksCompanyProvisioningService.initializeCompany(tx, ...)`, the underlying Books party seed helper (`syncCompanyParty` -> `resolveSeedPartyCode`) invoked transaction number sequence generation without the `TransactionNumberReferences` contract. Attempting to query `companyUnit` and `module` on the Books database client threw `Error: Core-owned numbering references are required for Books persistence.`
   - **Implementation:**
     - Updated `src/books/company-provisioning/books-company-provisioning.service.ts` to implement `getNumberingReferences(callerTx)`:
       - If `callerTx` is a Core transaction client (containing `companyUnit` and `module`), it reads from `referenceReader(callerTx as any)` to safely observe uncommitted Core entities.
       - Otherwise, it falls back to `this.core.numberingReferences()` via `CoreLookupService`.
     - Implemented `getUserProfile(callerTx, userId)` on `BooksCompanyProvisioningService` to fetch user contact details for employee party creation either from the active Core transaction or `this.core.findUniqueUser`.
     - Forwarded `references` to `syncCompanyParty`, `ensureUserParty`, and `resolvePartyNumberingSource`.
     - Forwarded `input.headOfficeId` to `seedCompanyWarehouseMaintenanceDefaults(db, input.company.id, input.headOfficeId)` to avoid cross-database warehouse branch queries.
     - Updated `syncCompanyProfile` and `syncWorkspaceUserParties` to propagate `references`.
     - Re-exported `referenceReader` and `TransactionNumberReferences` from `transaction-number-sequence.helper.ts`.
     - Updated `company-party.seed.ts` to allow resolving head office unit ID via `references.units(company.id, true)` if `branchUnitId` is omitted.

2. **Added Unit Tests:**
   - Added 2 new unit tests in `src/books/company-provisioning/books-company-provisioning.service.spec.ts`:
     - Verifying forwarding of `references`, `userProfile`, and `headOfficeId` during company initialization.
     - Verifying extraction of `references` and `userProfile` directly from a Core transaction client.

3. **Plain `pnpm` Compatibility Enabled:**
   - Configured `pnpm` shim in `~/.local/bin/pnpm` so running `pnpm` does not require the `corepack` prefix.
   - Updated all 25 `package.json` scripts to invoke standard `pnpm`.

4. **Quality & Safety Verification:**
   - `pnpm run typecheck`: 0 errors.
   - `pnpm test`: 208/208 test suites passed (1,030 total unit tests).
   - `pnpm run test:prisma-foundation`: 41/41 tests passed.
   - `pnpm run build`: `nest build` exited with code 0.
   - **Strict Safety Honored:** No seeders run against live databases, no database records modified, no migrations applied, no databases dropped or reset, no git commits or pushes executed.

---

## 2. Inventory of Modified Files

1. `src/books/company-provisioning/books-company-provisioning.service.ts`:
   - Added `getNumberingReferences(callerTx)` and `getUserProfile(callerTx, userId)`.
   - Wired `references` to `syncCompanyParty`, `ensureUserParty`, `syncCompanyProfile`, `syncWorkspaceUserParties`, and `resolvePartyNumberingSource`.
   - Passed `input.headOfficeId` to `seedCompanyWarehouseMaintenanceDefaults`.
2. `src/books/maintenance/party-maintenance/seed/company-party.seed.ts`:
   - Supported resolving head office branch unit via `references.units(company.id, true)` when `branchUnitId` is undefined.
3. `src/books/system-administration/transaction-number-sequences/transaction-number-sequence.helper.ts`:
   - Re-exported `referenceReader` and `TransactionNumberReferences`.
4. `src/books/company-provisioning/books-company-provisioning.service.spec.ts`:
   - Added tests asserting `references`, `userProfile`, and `headOfficeId` propagation.

---

## 3. Verification & Quality Assurance Summary

| Check | Command | Status |
| --- | --- | :---: |
| TypeScript Typecheck | `pnpm run typecheck` (`tsc --noEmit`) | **0 Errors** |
| Books Provisioning Specs | `pnpm test src/books/company-provisioning/books-company-provisioning.service.spec.ts` | **6/6 Passing** |
| Party Seed Boundary Specs | `pnpm test src/books/maintenance/party-maintenance/seed/domain-seed-boundary.spec.ts` | **Passing** |
| Full Test Suite | `pnpm test` (`jest`) | **208/208 Suites Passing (1,030 tests)** |
| Prisma Foundation Tests | `pnpm run test:prisma-foundation` | **41/41 Tests Passing** |
| Backend Production Build | `pnpm run build` (`nest build`) | **Success (Exit Code 0)** |

---

## 4. Next Steps

Awaiting user instruction to proceed.
