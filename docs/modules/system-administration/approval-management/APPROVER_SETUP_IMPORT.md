# Approver Setup import header analysis

`POST /approver-setups/import/analyze` accepts `{ "headers": string[] }` for a signed-in user with an active company context. It checks company access and returns a field mapping in header order, along with `assistance: "ai" | "rules"`. Known aliases map deterministically. When `GEMINI_API_KEY` is configured, unresolved headers may be sent to Gemini for additional suggestions. Only header strings are sent; approver rows and company user data are never sent to the model. A failed or unavailable AI request falls back to the rule mapping.

The client validates imported rows against company users, available modules, and existing approver setups. Each accepted row uses the normal `POST /approver-setups` create endpoint, which enforces company user membership and uniqueness of module scope plus assignment type. The create DTO persists `validUntil` but has no `effectiveFrom`; the import template follows the persisted model.
