# Add-on purchase and invitation answer emails

Decided 2026-12-22 (spec: `docs/superpowers/specs/2026-12-22-addon-owner-email-design.md`).

## Recipient rule
Owner (`Company.createdByUserId`) plus the acting/inviting admin when that is a different person, one email
per address, never the person who triggered the event. Only when neither owner nor inviter is known do all
active company admins get it. For invitation answers, the owner and inviter count only while they are still an active admin of that company; the purchase email always goes to the owner. Implemented by `resolveOwnerRecipients` (`src/common/utils/owner-recipients.util.ts`).

## Emails
| Event | Email | Sent from |
|---|---|---|
| Paid add-on used (user, existing user, branch, satellite) | `addon-purchased`: amount, invoice no., invoice description (includes the prorated period), link to `/workspace/billing-and-subscription/<companyId>` | `BillingService.notifyAddOnPurchased`, called after the create transaction commits |
| New user activates an invite | `workspace-user-activated` | `AuthService.notifyWorkspaceUserActivated` |
| Existing user accepts a company invitation | `workspace-user-activated` | `WorkspaceUsersService.acceptInvitation` |
| Invitation declined | `workspace-invitation-declined` (+ in-app notification) | `WorkspaceUsersService.declineInvitation` |

Free add-ons (within plan allowance) send nothing and create no billing record. Delivery failures are logged
and never roll back or fail the payment, membership, branch, or account activation.
