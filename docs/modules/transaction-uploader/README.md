# Transaction Uploader

`TU` is registered in the Books module catalog and the Others sidebar seed. The existing Import History service recognizes the `transaction-uploader` key and requires `TU` view/create permission for reading or recording upload summaries.

The frontend sends each complete transaction to its destination module's existing create endpoint. The destination controller and service remain responsible for DTO validation, permissions, numbering, approval rules, and persistence. Transaction Uploader adds no direct database write path for those transactions. The batch is not atomic: each successful create is committed independently.

The shared Import History audit entry contains the source file name, attempted and created counts, created references, actor, and a short failure reason. It does not store raw uploaded payloads. Existing catalog and sidebar seeds must be applied for the new module and permissions to appear in an environment.

Header analysis is available at `POST /api/v1/maintenance/import-history/transaction-uploader/analyze`. It requires `TU` create permission and sends only header labels, the selected module code, and allowed destination field names to the configured Gemini service. Results are restricted to the supplied fields with no duplicate mappings. Exact-name rules are returned when AI is unavailable. No uploaded transaction values are sent to the AI service.
