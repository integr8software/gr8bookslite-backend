import { pickCashAdvanceNotifications } from './cash-advance-reminder.service';
import { resolveCashAdvanceSettlementPolicy } from '../cash-advance-settlement-policy.util';

describe('pickCashAdvanceNotifications', () => {
  const due = new Date('2026-12-10T09:00:00.000Z');
  const on = { reminderEnabled: true, reminderDaysBefore: 2, overdueAlertsEnabled: true };
  const fresh = { liquidationDueAt: due, liquidationReminderSentAt: null, overdueAlertSentAt: null };

  it('reminds inside the window before the due date only', () => {
    expect(pickCashAdvanceNotifications(fresh, on, new Date('2026-12-08T09:00:00.000Z'))).toEqual({ reminder: true, overdue: false });
    expect(pickCashAdvanceNotifications(fresh, on, new Date('2026-12-08T08:59:59.000Z'))).toEqual({ reminder: false, overdue: false });
  });

  it('alerts once overdue and never reminds after the due date', () => {
    expect(pickCashAdvanceNotifications(fresh, on, due)).toEqual({ reminder: false, overdue: true });
  });

  it('sends nothing already sent or disabled', () => {
    const sent = { ...fresh, liquidationReminderSentAt: due, overdueAlertSentAt: due };
    expect(pickCashAdvanceNotifications(sent, on, new Date('2026-12-09T00:00:00.000Z')).reminder).toBe(false);
    expect(pickCashAdvanceNotifications(sent, on, new Date('2026-12-11T00:00:00.000Z')).overdue).toBe(false);
    const off = { reminderEnabled: false, reminderDaysBefore: 2, overdueAlertsEnabled: false };
    expect(pickCashAdvanceNotifications(fresh, off, new Date('2026-12-09T00:00:00.000Z')).reminder).toBe(false);
    expect(pickCashAdvanceNotifications(fresh, off, new Date('2026-12-11T00:00:00.000Z')).overdue).toBe(false);
  });
});

describe('resolveCashAdvanceSettlementPolicy', () => {
  const settings = { allowPartialReturns: true, allowExcessReimbursement: true };

  it('uses the saved type snapshot before live settings', () => {
    expect(resolveCashAdvanceSettlementPolicy({ allowPartialReturns: false, allowExcessReimbursement: false }, settings)).toEqual({
      allowPartialReturns: false,
      allowExcessReimbursement: false,
    });
  });

  it('falls back to live settings when the snapshot has no flag', () => {
    expect(resolveCashAdvanceSettlementPolicy({ term: 48 }, { allowPartialReturns: false, allowExcessReimbursement: true })).toEqual({
      allowPartialReturns: false,
      allowExcessReimbursement: true,
    });
    expect(resolveCashAdvanceSettlementPolicy(null, null)).toEqual({ allowPartialReturns: undefined, allowExcessReimbursement: undefined });
  });
});
