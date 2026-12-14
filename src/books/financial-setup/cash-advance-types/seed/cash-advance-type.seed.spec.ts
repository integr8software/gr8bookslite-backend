import { CashAdvanceTypeSeedNames, seedCompanyCashAdvanceTypeDefaults } from './cash-advance-type.seed';

describe('Cash Advance Type defaults', () => {
  it('adds missing names in order and leaves existing names untouched on repeat seeding', async () => {
    const records = [{ companyId: 3, code: 'CATM000001', name: 'Business Travel', status: 'INACTIVE' }];
    const tx = {
      disbursementType: { findMany: jest.fn().mockResolvedValue([{ expenseCoaId: 8n }]) },
      cashAdvanceType: {
        findMany: jest.fn(async () => records.map(({ name, code }) => ({ name, code }))),
        create: jest.fn(async ({ data }: { data: (typeof records)[number] }) => {
          records.push(data);
          return data;
        }),
      },
    };

    expect(await seedCompanyCashAdvanceTypeDefaults(tx as never, 3)).toBe(13);
    expect(records.map((record) => record.name)).toEqual([...CashAdvanceTypeSeedNames]);
    expect(records[0]).toMatchObject({ code: 'CATM000001', status: 'INACTIVE' });
    expect(records[13]).toMatchObject({ code: 'CATM000014', status: 'ACTIVE', advanceAccountId: 8n });
    expect(await seedCompanyCashAdvanceTypeDefaults(tx as never, 3)).toBe(0);
    expect(tx.cashAdvanceType.create).toHaveBeenCalledTimes(13);
  });

  it('seeds types as inactive when no single valid Advances To Employees account exists', async () => {
    const created: { status: string; advanceAccountId: bigint | null }[] = [];
    const tx = {
      disbursementType: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvanceType: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(async ({ data }: { data: (typeof created)[number] }) => created.push(data)),
      },
    };

    await seedCompanyCashAdvanceTypeDefaults(tx as never, 3);

    expect(created).toHaveLength(CashAdvanceTypeSeedNames.length);
    expect(created.every((record) => record.status === 'INACTIVE' && record.advanceAccountId === null)).toBe(true);
  });
});
