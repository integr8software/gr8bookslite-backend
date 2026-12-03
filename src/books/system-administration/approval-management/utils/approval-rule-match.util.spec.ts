import { resolveSubmissionApproval } from './approval-rule-match.util';

const rule = (ruleType: string, amountRule: string, amount: string, userIds: number[], type = 'Level-based') => ({
  ruleType,
  routeName: 'Route 1',
  amountRule,
  amount,
  approverSetup: { type, approvers: userIds.map((userId, index) => ({ userId, sequence: index + 1 })) },
});

const db = (rules: unknown[], setup: unknown = null, anyRule: unknown = null) =>
  ({
    approvalRule: { findMany: jest.fn().mockResolvedValue(rules), findFirst: jest.fn().mockResolvedValue(anyRule) },
    approverSetup: { findFirst: jest.fn().mockResolvedValue(setup) },
  }) as never;

describe('resolveSubmissionApproval', () => {
  it('matches amount rules by amount and falls back to the default rule', async () => {
    const rules = [rule('amount', 'greaterThan', '10000', [5, 6]), rule('default', 'greaterThan', '', [7], 'Approver-based')];
    await expect(resolveSubmissionApproval(db(rules), 1, 'CA', 20000)).resolves.toEqual({
      path: [
        { sequence: 1, userId: 5 },
        { sequence: 2, userId: 6 },
      ],
      isSequential: true,
    });
    await expect(resolveSubmissionApproval(db(rules), 1, 'CA', 500)).resolves.toEqual({ path: [{ sequence: 1, userId: 7 }], isSequential: false });
  });

  it('needs no approval when only a non-matching amount rule exists', async () => {
    await expect(resolveSubmissionApproval(db([rule('amount', 'greaterThan', '10000', [5])]), 1, 'RFP', 500)).resolves.toEqual({
      path: [],
      isSequential: false,
    });
  });

  it('uses the active approver setup when the module has no rule, like the approval inbox', async () => {
    const setup = {
      type: 'Level-based',
      approvers: [
        { userId: 9, sequence: 2 },
        { userId: 8, sequence: 1 },
      ],
    };
    await expect(resolveSubmissionApproval(db([], setup), 1, 'PCV', 100)).resolves.toEqual({
      path: [
        { sequence: 1, userId: 8 },
        { sequence: 2, userId: 9 },
      ],
      isSequential: true,
    });
    await expect(resolveSubmissionApproval(db([], null), 1, 'PCV', 100)).resolves.toEqual({ path: [], isSequential: false });
  });
  it('needs no approval when the module workflow was inactivated, even with an active approver setup', async () => {
    const setup = { type: 'Level-based', approvers: [{ userId: 8, sequence: 1 }] };
    await expect(resolveSubmissionApproval(db([], setup, { id: 'inactive-rule' }), 1, 'PCV', 100)).resolves.toEqual({ path: [], isSequential: false });
  });
});
