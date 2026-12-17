# Import History

The Books import-history API records a company-scoped audit event after an uploader finishes a save attempt. `GET /api/v1/maintenance/import-history/:moduleKey` returns the newest 100 events for a module. `POST` at the same path records the source file, selection mode, attempted count, acknowledged record labels, and failure reason. The server uses the authenticated user ID to load and snapshot the uploader's name and login email. The audit event also retains the actor relation for older records.

`src/books/import-history/import-history.constants.ts` is the allowlist of supported module keys, labels, and permission codes. Reading requires the module's view permission; recording requires create permission. Events are held in core `audit_logs` with `entityType = ModuleImport` and `entityId = moduleKey`.

The source records are saved by their existing module APIs. The frontend reports rows acknowledged by those APIs; the generic audit endpoint does not independently verify each row in its module table. Material Request's item uploader adds rows to the current draft, so its history describes a draft import rather than a posted request. Responsibility Center keeps its existing module-specific upload history endpoint, which verifies created center IDs.

## Master data header suggestions

`POST /api/v1/maintenance/import-history/master-data/analyze` accepts an allowed module key, source header names, and destination column labels. It checks company access and the module's create permission before suggesting one destination per source column. Employee Cash Advance Limit uses the Parties update permission because its import updates employee records. No data rows are sent to this endpoint or the AI provider. Exact normalized label matches are returned when no AI key is configured or the provider fails. AI suggestions are limited to the supplied destination labels, and duplicate suggestions are ignored. The frontend still requires users to review mappings and uses each module's existing validation and save API.
