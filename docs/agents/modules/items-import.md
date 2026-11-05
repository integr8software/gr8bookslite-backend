# Item uploader API

`POST /api/v1/maintenance/items/import` accepts authenticated JSON requests using the active company and item CREATE permission. Files are parsed and reviewed in the frontend before submission.

```json
{
  "branchUnitId": 7,
  "items": [
    { "code": "", "name": "Widget", "categoryId": "1", "unitOfMeasurementId": "2", "description": "", "status": "ACTIVE" }
  ]
}
```

Send 1–500 rows per request. Category, unit, responsibility center, and supplier references use the same active-company validation as individual item creation. Codes may be omitted or blank when automatic numbering is configured; manual numbering requires a code. The backend generates automatic codes inside each item's transaction.

The response contains `items`, `importedCount`, and `failure` (`null` or `{ "row": 2, "message": "..." }`). Row numbers are one-based within the request. Item creation stops at the first row-level save failure. Earlier items remain saved; the failed row and all later rows remain unsaved. Each item and its sequence update commit together. Invalid request structure or field validation rejects the request before importing any rows.

The frontend sends batches of at most 500, removes only the confirmed saved prefix, refreshes the item list, and keeps unsaved rows available for correction. A network failure can leave the outcome of the current batch unknown; refresh the list before retrying that batch.
