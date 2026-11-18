import { CashAdvanceTypeSeedNames, seedCompanyCashAdvanceTypeDefaults } from './cash-advance-type.seed';

describe('Cash Advance Type defaults', () => {
  it('adds missing names in order and leaves existing names untouched on repeat seeding', async () => {
    const records = [{ companyId: 3, code: 'CATM000001', name: 'Business Travel', status: 'INACTIVE' }];
    const tx = {
      defaultAccount: { findMany: jest.fn().mockResolvedValue([{ id: 6n }]) },
      cashAdvanceType: {
        findMany: jest.fn(async () => records.map(({ name, code }) => ({ name, code }))),
        create: jest.fn(async ({ data }: { data: (typeof records)[number] }) => {
          records.push(data);
          return data;
        }),
      },
    };

    expect(await seedCompanyCashAdvanceTypeDefaults(tx as never, 3)).toBe(14);
    expect(records.map((record) => record.name)).toEqual([...CashAdvanceTypeSeedNames]);
    expect(records[0]).toMatchObject({ code: 'CATM000001', status: 'INACTIVE' });
    expect(records[14]).toMatchObject({ code: 'CATM000015', status: 'ACTIVE', advanceDisbursementTypeId: 6n });
    expect(await seedCompanyCashAdvanceTypeDefaults(tx as never, 3)).toBe(0);
    expect(tx.cashAdvanceType.create).toHaveBeenCalledTimes(14);
  });
});
