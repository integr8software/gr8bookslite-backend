import { CreditDebitTypesDefaults, seedCompanyCreditDebitTypesDefaults } from './credit-debit-types.seed';

describe('seedCompanyCreditDebitTypesDefaults', () => {
  it('leaves out the types the user unticked, by name and kind', async () => {
    const createMany = jest.fn();

    await seedCompanyCreditDebitTypesDefaults({ creditDebitMaintenance: { createMany } } as never, 3, new Set(['Price Adjustment (Debit)']));

    const rows = createMany.mock.calls[0][0].data as Array<{ memoKind: string; memoType: string }>;
    expect(rows).toHaveLength(CreditDebitTypesDefaults.length - 1);
    expect(rows.some((row) => row.memoType === 'Price Adjustment' && row.memoKind === 'Debit')).toBe(false);
    expect(rows.some((row) => row.memoType === 'Price Adjustment' && row.memoKind === 'Credit')).toBe(true);
  });
});
