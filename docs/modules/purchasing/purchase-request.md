# Purchase Request (PR)

Partial module note. It covers the Requestor and delivery fields only.

## Requestor (2026-11-23, confirmed by user)

- Columns `requestor_party_id` (FK `parties`, `ON DELETE SET NULL`), `requestor_code_snapshot`, `requestor_name_snapshot`. Migration `20261123100000_add_purchase_request_requestor`.
- The Requestor is an employee Party (`partyTypes` has `EMPLOYEE`), like the Cash Advance Requestor.
- Default: the signed-in user's employee Party (`parties.user_id`, via `EmployeePartyLookupService`). If the user has no employee Party, only the user name is stored in the name snapshot.
- Override: picking another employee needs the module setting `PR.allowRequestorOverride` (company default or branch override; default `false`). Without it the API returns 403.
- Update: if `requestorPartyId` is omitted, or equals the saved value, the saved Requestor and its snapshots are kept. This holds even when another user saves the request. On update, `null` resets the Requestor to the signed-in user.
- `GET /v1/purchasing/purchase-request/requestor-context?branchUnitId=` returns `allowRequestorOverride` and `defaultRequestor` for the form.
- The list filters by `requestorPartyId` or `requestor` (code/name contains). `search` also matches the Requestor name.
- Settings API: `PUT /v1/system-administration/module-settings/purchase-request` (requires `MS:update`). `GET /v1/system-administration/module-settings` returns `purchaseRequest`.

## Delivery fields (2026-11-23, confirmed by user)

- Delivery Location is removed from the form. The `delivery_location` column and API field stay, so older records keep their value. Purchase Order still copies it from older PRs.
- The frontend defaults Delivery Address from the supplier: its address flagged `isDelivery`, otherwise its main address. A value the user typed is not overwritten when the supplier changes. A saved value is kept on edit.
