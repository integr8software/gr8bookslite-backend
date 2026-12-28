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

## Copy From to Purchase Order (2026-11-25, confirmed by user)

- Only an approved Purchase Request (`POSTED`, shown as "Closed" in the UI) can be copied into a Purchase Order. Draft, For Approval, Returned for Revision, Disapproved and Cancelled requests (including any `PRTMP-` number) are rejected.
- The rule applies on Purchase Order create and update, including Save as Draft, so an unapproved request cannot be held on a draft PO either.
- Enforced in `PurchaseOrderService.resolveReferences` (header `purchaseRequestId` / `prNo`) and `PurchaseOrderService.entries` (line `purchaseRequestEntryId`). The API returns 400 `"<PR No.> is not approved yet. Only approved Purchase Requests can be copied to a Purchase Order."`
- The frontend Copy From list shows only approved requests; the backend check is the source of truth.

## Copy From in the Purchase Request form (2026-12-21)

- The form can copy existing Purchase Requests in any status, except the one being edited. The copy is a new request with new lines and has no saved link to the original.
- Entered header values are kept; only blank ones are filled. Requests with different Purchase Types cannot be combined.

## Edit Lock and PR No. on Edit (2026-11-25, confirmed by user)

- A Purchase Request cannot be edited when it is `POSTED` (shown as "Closed") or when a non-deleted Purchase Order links it (header `purchaseRequestId` or any line `purchaseRequestEntryId`). `update()` returns 400 with the reason.
- Saving a request keeps its final PR No. (the number assigned on approval). Only a request still on its temporary number (`transNo === temporaryId`, or a `TMP-` number) is saved with the temporary number.
- Frontend mirrors the lock: the Edit action is hidden on the list and the view page, and `/edit/<id>` redirects to the view page with the reason.
