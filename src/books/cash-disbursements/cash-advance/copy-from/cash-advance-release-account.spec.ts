import { CashVoucherService } from '../../cash-voucher/cash-voucher.service';
import { DisbursementVoucherService } from '../../disbursement-voucher/disbursement-voucher.service';
import { resolveCashAdvanceReleaseAccount } from './cash-advance-release-account';

describe('Cash Advance saved release accounts', () => {
  const source = {
    id: 10n,
    disbursementAccountId: 8n,
    accountCodeSnapshot: '1130',
    accountTitleSnapshot: 'Advances',
    disbursementTypeId: 6n,
    disbursementTypeSnapshot: 'Employee Advances',
    // Maintenance has since pointed this type at a different chart account.
    disbursementType: { id: 6n, name: 'Employee Advances', expenseCoaId: 99n },
  };
  const line = { referenceNo: 'CA:CA000001', cashAdvanceId: '10', accountId: '8', accountCode: '1130', lineNumber: 1 };

  it.each([CashVoucherService, DisbursementVoucherService])('%p resolves the saved account after maintenance changes', async (Service) => {
    const tx = { cashAdvance: { findFirst: jest.fn().mockResolvedValue(source) }, disbursementType: { findFirst: jest.fn() } };
    const resolvePostingAccount = jest.fn().mockResolvedValue({ id: 8n, accountCode: '1130' });
    const service = Object.assign(Object.create(Service.prototype), { resolvePostingAccount }) as {
      resolveVoucherReferences: (...args: unknown[]) => Promise<{ details: Array<{ account: { id: bigint } }> }>;
    };
    for (const mapping of [source, { ...source, disbursementTypeId: null, disbursementType: null }]) {
      tx.cashAdvance.findFirst.mockResolvedValue(mapping);
      const result = await service.resolveVoucherReferences(tx, 7, { details: [line] });
      expect(result.details[0].account.id).toBe(8n);
    }
    expect(tx.disbursementType.findFirst).not.toHaveBeenCalled();
    expect(resolvePostingAccount).toHaveBeenCalledWith(tx, 7, expect.objectContaining({ accountId: '8', accountCode: '1130' }));
  });

  it.each([CashVoucherService, DisbursementVoucherService])(
    '%p keeps the saved account when a Disbursement Type label with another account is chosen',
    async (Service) => {
      const label = { id: 7n, name: 'Travel Advance', expenseCoaId: 55n };
      const tx = {
        cashAdvance: {
          findFirst: jest.fn().mockResolvedValue({ ...source, disbursementTypeId: null, disbursementTypeSnapshot: null, disbursementType: null }),
        },
        disbursementType: { findFirst: jest.fn().mockResolvedValue(label) },
      };
      const resolvePostingAccount = jest.fn().mockResolvedValue({ id: 8n, accountCode: '1130' });
      const service = Object.assign(Object.create(Service.prototype), { resolvePostingAccount }) as {
        resolveVoucherReferences: (...args: unknown[]) => Promise<{ details: Array<{ account: { id: bigint }; disbursementType: unknown }> }>;
      };
      const result = await service.resolveVoucherReferences(tx, 7, {
        details: [{ ...line, disbursementTypeId: '7', disbursementTypeSnapshot: 'Travel Advance' }],
      });
      expect(result.details[0].account.id).toBe(8n);
      expect(result.details[0].disbursementType).toBe(label);
      // A label on a Cash Advance line is not required to share the line's account.
      expect(tx.disbursementType.findFirst.mock.calls[0][0].where.expenseCoa).toBeUndefined();
    },
  );

  it('leaves generated cash/bank credit rows with their normal posting accounts', async () => {
    const tx = { cashAdvance: { findFirst: jest.fn() } };
    await expect(
      resolveCashAdvanceReleaseAccount(tx as never, 7, { ...line, accountId: '100', accountCode: 'CASH', debit: 0, credit: 100 }),
    ).resolves.toBeNull();
    expect(tx.cashAdvance.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a forged account instead of redirecting a release', async () => {
    const tx = { cashAdvance: { findFirst: jest.fn().mockResolvedValue(source) } };
    await expect(resolveCashAdvanceReleaseAccount(tx as never, 7, { ...line, accountId: '99' })).rejects.toThrow('account saved');
    await expect(resolveCashAdvanceReleaseAccount(tx as never, 7, { ...line, accountCode: '9999' })).rejects.toThrow('account saved');
  });

  it('requires an existing source and leaves lines without a Cash Advance link with their existing rules', async () => {
    const tx = { cashAdvance: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(resolveCashAdvanceReleaseAccount(tx as never, 7, line)).rejects.toThrow('saved Advance Account');
    await expect(resolveCashAdvanceReleaseAccount(tx as never, 7, { ...line, cashAdvanceId: null })).resolves.toBeNull();
  });
});
