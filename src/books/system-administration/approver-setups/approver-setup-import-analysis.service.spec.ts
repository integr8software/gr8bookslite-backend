import { suggestApproverSetupImportHeaders } from './approver-setup-import-analysis.service';

describe('approver setup import header mapping', () => {
  it('maps add-form fields without sending row data', () => {
    expect(
      suggestApproverSetupImportHeaders(['Approver Email', 'Approval Condition', 'Type', 'Level Name', 'Level', 'Module Code', 'Valid Until', 'Status']),
    ).toEqual(['approvers', 'condition', 'type', 'levelName', 'level', 'moduleScope', 'validUntil', 'status']);
  });
});
