# Existing User Invitation Acceptance Plan

Spec: `docs/superpowers/specs/2026-12-21-existing-user-invitation-acceptance-design.md`

1. **Access:** `INVITED` is refused by every company, billing, numbering, and tax check that allowed any non-`REMOVED` member.
2. **Employee parties:** pending per company; activate and remove can be limited to one user's given companies.
3. **Invite:** `requireAcceptance`, preserved on edit; resend and cancel support active accounts.
4. **Respond:** list, accept, and decline endpoints; audit log; realtime signal to the invitee.
5. **Email:** `workspace-company-invitation` template and mail job.
6. **Contract:** regenerate `openapi.json` and the Orval client.
7. **Frontend:** acceptance checkbox, Accept and Decline in the bell, cancel dialog copy.
8. **Verify:** Jest, typecheck, ESLint, build in both repos; review both diffs.
