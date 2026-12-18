# Purchase Request detail import mapping

`POST /purchasing/purchase-request/import/analyze` accepts up to 100 spreadsheet headers, checks company access and PR create permission, and returns one field or `null` per header. Known header aliases are mapped first. If `GEMINI_API_KEY` is configured and any header remains unmapped, Gemini may suggest remaining fields. Invalid AI output or an unavailable service falls back to the rule mapping. Detail data is not sent to the analyzer or persisted by this endpoint.
