# OCR P2 Type Safety and Normalizer Registry

## Purpose

P2 adds a runtime boundary for persisted OCR Maintenance field rules, consolidates the transaction attachment OCR domain values on the frontend, and replaces the normalizer's direct module-specific Textract switch branches with a typed code registry. It does not change OCR providers, maintenance persistence, transaction mapping architecture, or the P1 upload/preprocessing security controls.

## Findings verified

- `mapOcrModuleConfig` previously treated Prisma JSON as `OcrFieldRuleDto[]` with a double cast, parsed legacy JSON strings with an unchecked cast, and silently converted non-array values to an empty rules array.
- OCR Maintenance create/update/seed paths repeated `as unknown as Prisma.InputJsonValue`.
- The persisted review policy was also blindly cast to its response union.
- `OcrNormalizer.resolveSummaryFieldKey` contained module-specific branches for APV, CV/PCV, PR, PO, and existing legacy codes SI, GR, and RFP. The exact legacy behavior is retained by the registry.
- The frontend already had purpose/status unions, but the P1 OCR utility owned duplicate OCR/scanned/review literals. P2 moves the attachment-domain source of truth to the shared attachment type module.
- The upload file is not part of the JSON request DTO: the file is already typed at the controller/service `@UploadedFile()` boundary as `UploadedOcrDocumentFile`. `ExtractOcrUploadDto.file` remains a Swagger-only multipart schema field and is explicitly documented as such; it is not used as runtime request data.
- The PR/PO OCR UOM defaults remain blank as established in P1. P2 does not restore a guessed `PC` value.

## Shared frontend domain constants

`TransactionAttachmentTypes.ts` now owns `TRANSACTION_ATTACHMENT_PURPOSE` (`ocr`, `supporting`) and `TRANSACTION_ATTACHMENT_STATUS` (`pending`, `scanning`, `scanned`, `needs_review`, `failed`) as `as const` objects. The corresponding unions are inferred from those values, preserving the existing API/form wire strings. OCR mapper utilities and their tests consume the canonical constants.

The backend now owns `OCR_EXTRACTION_STATUS` (`SUCCESS`, `WARNING`, `FAILED`) and its inferred union in `ocr-domain.constants.ts`; the response DTO/OpenAPI enum and policy evaluator use the same values.

Values that remain local include module-specific transaction form behavior, normalized field identities, and provider-specific mapping decisions. Frontend and backend remain separate typed boundaries; no cross-application shared package was introduced.

## Persisted `fieldRules` validation

`ocr-field-rules.validation.ts` validates Prisma JSON at the `mapOcrModuleConfig` boundary, before the configuration can reach `OcrService`, `OcrNormalizer`, or `OcrPolicyEvaluator`. It uses the existing `class-transformer` and `class-validator` DTO metadata; no new schema library or dependency was added.

The accepted value is a complete array of rules with:

- non-empty string `id`, `fieldKey`, and `label`;
- `dataType` in `text`, `currency`, `date`, `tin`, `number`, or `table`;
- boolean `extractionEnabled`, `required`, and `autoFill`;
- integer `confidenceThreshold` from 50 through 100; and
- optional boolean `alwaysReview` (if present, `null` is rejected).

Unknown properties, malformed entries, non-arrays, `null`, invalid JSON text, and invalid review-policy values are rejected as a controlled 500 configuration error: “Stored OCR configuration is invalid. Contact an administrator.” The error does not include raw persisted JSON or document content. Validation is all-or-nothing; no malformed value is silently replaced with defaults and no database value is rewritten. An empty array remains a valid persisted shape; the existing OCR-enabled business rule still requires at least one extraction-enabled rule on writes.

Legacy JSON strings remain supported only when they parse to a fully valid array. Normal Prisma JSON arrays follow the same validation. Request DTO validation remains in place; optional `alwaysReview` is now validated only when present, so `null` is rejected instead of being treated as omitted.

## Prisma JSON write boundary

`toPrismaOcrFieldRules` is the single OCR-specific serializer used by create, update, lazy defaults, and company seeding. It converts validated rules to Prisma JSON object/array shapes and omits only an undefined optional value. It contains no type assertion and replaces the repeated double casts.

## Typed normalizer registry

`ocr-normalizer-field-mappings.ts` defines the accepted Textract summary field identities and a code-level registry whose input field keys and normalized output field keys are compile-time constrained. It contains only module-specific mappings. The generic tax-ID aliases (`TAX_PAYER_ID`, `VENDOR_VAT_NUMBER`, `TAX_ID` → `tin`) remain generic in `OcrNormalizer`.

Current registry module codes are APV, CV, PR, PO, plus the existing SI, PCV, GR, and RFP behavior. For a new mapping, extend the registry with a recognized module code, supported Textract field type, and normalized field key, then add a regression case. Unknown provider fields, unsupported modules, and recognized-but-unmapped module/field pairs remain ignored. Label-based fallback heuristics are unchanged and continue to run only for unrecognized provider field types. `NAME` retains its existing vendor/payee/merchant label qualification, with SI's direct customer-name behavior unchanged.

OCR Maintenance continues to own enabled/required rules, confidence, auto-fill, review policy, and active state. The typed registry owns provider-to-normalized-field identity. Transaction mappers continue to own normalized-result-to-form business behavior.

## Cast review and mapper changes

Production casts from persisted JSON and Prisma JSON writes were removed. The remaining `as unknown as` occurrences found by the OCR search are test seams for partial AuthUser/Prisma/provider mocks or intentionally malformed Prisma JSON fixtures. They do not sit on a production domain-data path. `ExtractOcrUploadDto.file: unknown` remains only in the Swagger multipart schema declaration; runtime upload bytes use the separately typed file parameter. No mapper base class, factory, plugin system, or broad APV/CV/PR/PO mapper decomposition was added.

## P1 and transaction compatibility

P1's in-memory file-content detection, MIME/content match, 10 MiB file limit, Sharp width/height/pixel checks, corruption rejection, safe enhancement fallback, PDF bypass, and Textract call path are untouched. OCR uploads still use authenticated active-company context and the AWS SDK provider chain. No AWS credential, provider, deployment, or persistence behavior changed.

APV, CV, PR, and PO mapper logic remains module-specific. Single/multiple document behavior, supporting-document exclusion, confidence and auto-fill rules, manual-value protection, manual-row retention, source traceability, numeric rounding, and blank/unresolved PR/PO UOM behavior remain governed by the existing P1 implementation and regression tests.

## Files created

- `src/modules/ocr/normalizers/ocr-normalizer-field-mappings.ts`
- `src/modules/ocr/ocr-domain.constants.ts`
- `src/modules/system-administration/ocr-maintenance/ocr-field-rules.validation.ts`
- `src/modules/system-administration/ocr-maintenance/ocr-field-rules.prisma.ts`
- `docs/modules/ocr/OCR_P2_TYPE_SAFETY_AND_NORMALIZER_REGISTRY.md`

## Files modified

Backend:

- `src/modules/ocr/normalizers/ocr.normalizer.ts` and `.spec.ts`
- `src/modules/ocr/dto/ocr-result.dto.ts`
- `src/modules/ocr/evaluators/ocr-policy.evaluator.ts`
- `src/modules/ocr/ocr.service.spec.ts`
- `src/modules/ocr/dto/extract-ocr-request.dto.ts` (documents the Swagger-only file schema boundary)
- OCR Maintenance save DTO, mapper/spec, service/spec

Frontend:

- `app/src/types/shared/transaction-setup/TransactionAttachmentTypes.ts`
- `app/src/services/ocr/OcrMapperUtils.ts` and `.test.ts`
- APV, CV, PR, and PO mapper test fixtures (use shared attachment constants)

No dependency was added or removed.

## Tests and verification

Backend verification:

- `NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/ocr src/modules/system-administration/ocr-maintenance --runInBand`: **9 suites, 103 tests passed** (OCR: **6 suites / 66 tests**; OCR Maintenance: **3 suites / 37 tests**).
- Within the OCR group, the normalizer suite passed **15 tests**, the policy evaluator **6 tests**, and the upload/preprocessor security service suites **31 tests**. These are included in the 66 OCR tests above, not additional counts.
- `npm run typecheck`: **passed**.
- `npx eslint 'src/modules/ocr/**/*.ts' 'src/modules/system-administration/ocr-maintenance/**/*.ts'`: **passed**.
- `npm run build`: **passed**.

Frontend verification:

- Existing node:test OCR suites run via the backend-installed `ts-node` and frontend path aliases: shared utilities **4 passed**, APV **11 passed**, CV **6 passed**, PR **7 passed**, PO **7 passed** (35 total).
- `npx eslint 'app/src/services/ocr/**/*.ts' app/src/types/shared/transaction-setup/TransactionAttachmentTypes.ts`: **passed**.
- `npx tsc --noEmit`: **blocked by the existing unrelated unresolved `bwip-js/browser` import** in `app/src/ui/modules/system-administration/customized-reports/utils/CustomizeReportCodeUtils.ts:1`; no OCR type errors were reported before that diagnostic.
- `npm run build`: **blocked by the same unrelated `bwip-js/browser` module-resolution error**. The customized-reports file was not changed.

The OCR mapper test runner command was executed once for each file under `app/src/services/ocr/OcrMapperUtils.test.ts` and the APV, CV, PR, and PO `*OcrMapper.test.ts` files with `TS_NODE_PROJECT=tsconfig.json`, `TS_NODE_TRANSPILE_ONLY=true`, CommonJS module options, and the backend `tsconfig-paths/register` hook. No AWS calls were made.

## QA follow-up

The later full-suite QA run exposed that the default `npm test` script did not enable Node's VM modules, which is required by Jest in this repository to load the ESM-only `file-type` detector through `load-esm`. The backend `test` script now launches Jest with `node --experimental-vm-modules`, avoiding reliance on CI-provided `NODE_OPTIONS` and remaining shell-portable. Plain `npm test` passed **178 suites and 788 tests** (also confirmed with `--runInBand`).

The frontend QA repeated-date warning was also resolved locally in `AccountsPayableVoucherOcrMapper.test.ts` with a test-local ISO-date constant; the APV mapper suite remains **11/11 passing**, and its ESLint check passed. These follow-up changes add no dependencies and do not alter OCR runtime behavior.

## Known limitations and deferred work

Validation is applied when stored OCR configuration is read into the domain; it does not automatically repair or migrate invalid persisted rows. The legacy string representation remains accepted if valid. The generic label-based fallback is not yet represented in the typed provider-field registry because it is label semantics rather than a Textract field-key mapping.

Deferred: DB-driven normalizer mappings, broader mapper decomposition during future module integrations, deeper OCR Maintenance rules/runtime semantics beyond the current DTO contract, additional OCR transaction modules, broader real-AWS integration testing, and the P3 work already listed in the P1 implementation report. No Cash Disbursement, General Journal, Sales, S3/queue, asynchronous Textract, decimal library, fuzzy matching, or automatic posting/approval work is included.
