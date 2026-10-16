import { CoreLookupService } from './core-lookup.service';

describe('Core-owned batched lookups', () => {
  it('batches profiles and preserves result order, cardinality, nulls, and tenant/unit pairing', async () => {
    const company = { findMany: jest.fn().mockResolvedValue([{ id: 11, name: 'Company' }]) };
    const companyUnit = {
      findMany: jest.fn().mockResolvedValue([
        { id: 22, companyId: 11 },
        { id: 23, companyId: 99 },
      ]),
    };
    const service = new CoreLookupService({ persistence: { company, companyUnit } } as never, {} as never);
    const rows = [
      { id: 2, companyId: 11, branchUnitId: 23 },
      { id: 1, companyId: 11, branchUnitId: 22 },
      { id: 3, companyId: 12, branchUnitId: null },
    ];
    const result = await service.transactionProfiles(rows);
    expect(result.map((row) => row.id)).toEqual([2, 1, 3]);
    expect(result[0].branchUnit).toBeNull();
    expect(result[1].branchUnit).toMatchObject({ id: 22 });
    expect(result[2].company).toBeNull();
    expect(company.findMany).toHaveBeenCalledTimes(1);
    expect(companyUnit.findMany).toHaveBeenCalledTimes(1);
    expect(company.findMany).toHaveBeenCalledWith({ where: { id: { in: [11, 12] } } });
  });

  it('does not issue empty batch queries', async () => {
    const findMany = jest.fn();
    const service = new CoreLookupService(
      { persistence: { company: { findMany }, companyUnit: { findMany }, user: { findMany }, module: { findMany } } } as never,
      {} as never,
    );
    await expect(service.transactionProfiles([])).resolves.toEqual([]);
    await expect(service.users([])).resolves.toEqual([]);
    await expect(service.modules([])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });
});
