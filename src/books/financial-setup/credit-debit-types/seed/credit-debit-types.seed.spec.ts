import { ChartAccountStatus, CreditDebitMemoKind } from '#gr8neo/prisma/books';
import { CreditDebitTypesDefaults, seedCompanyCreditDebitTypesDefaults } from './credit-debit-types.seed';

type SeededRow = { memoKind: string; name: string; defaultCoaId: bigint | null; status: ChartAccountStatus };

function createTx(accounts: Array<{ id: bigint; accountCode: string }>) {
  const createMany = jest.fn();
  const tx = { chartAccount: { findMany: jest.fn().mockResolvedValue(accounts) }, creditDebitType: { findMany: jest.fn().mockResolvedValue([]), createMany } };
  return { tx, rows: () => createMany.mock.calls[0][0].data as SeededRow[] };
}

describe('seedCompanyCreditDebitTypesDefaults', () => {
  it('leaves out the types the user unticked, by name and kind', async () => {
    const { tx, rows } = createTx([]);

    await seedCompanyCreditDebitTypesDefaults(tx as never, 3, new Set(['Price Adjustment (Debit)']));

    expect(rows()).toHaveLength(CreditDebitTypesDefaults.length - 1);
    expect(rows().some((row) => row.name === 'Price Adjustment' && row.memoKind === CreditDebitMemoKind.DEBIT)).toBe(false);
    expect(rows().some((row) => row.name === 'Price Adjustment' && row.memoKind === CreditDebitMemoKind.CREDIT)).toBe(true);
  });

  it('links each type to its chart account, and leaves a type without one inactive', async () => {
    const { tx, rows } = createTx([{ id: 41n, accountCode: '4010000004' }]);

    await seedCompanyCreditDebitTypesDefaults(tx as never, 3);

    const salesReturn = rows().find((row) => row.name === 'Sales Return');
    const outputVat = rows().find((row) => row.name === 'Tax Adjustment');
    expect(salesReturn).toEqual(expect.objectContaining({ defaultCoaId: 41n, status: ChartAccountStatus.ACTIVE }));
    expect(outputVat).toEqual(expect.objectContaining({ defaultCoaId: null, status: ChartAccountStatus.INACTIVE }));
  });
});
