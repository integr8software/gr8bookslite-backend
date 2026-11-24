UPDATE "purchase_request" AS pr
SET "status" = 'RETURNED_FOR_REVISION'
WHERE pr."status" = 'DRAFT'
  AND EXISTS (
    SELECT 1
    FROM "approval_transactions" AS approval
    INNER JOIN "approval_transaction_approvers" AS approver
      ON approver."transaction_id" = approval."id"
    WHERE approval."company_id" = pr."company_id"
      AND approval."module_scope" = 'PR'
      AND approval."reference_no" IN ('PR-' || pr."id"::text, pr."trans_no")
      AND approval."status" = 'Draft'
      AND approver."status" = 'Returned for Revision'
  );
