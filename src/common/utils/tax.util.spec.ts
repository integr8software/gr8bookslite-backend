import { BadRequestException } from '@nestjs/common';
import { TaxStatus } from '#gr8neo/prisma/books';
import { resolveTaxId } from './tax.util';

describe('resolveTaxId', () => {
  const findMany = jest.fn();
  const db = { tax: { findMany } } as never;
  const vatOptions = { taxTypes: ['INPUT VAT'], label: 'VAT' };

  beforeEach(() => findMany.mockReset());

  it('resolves an ID within the caller-selected tax types', async () => {
    findMany.mockResolvedValue([{ id: 42 }]);
    await expect(resolveTaxId(db, 42, 'OLD-CODE', vatOptions)).resolves.toBe(42);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 42, status: TaxStatus.ACTIVE, taxType: { in: ['INPUT VAT'] } }),
      }),
    );
  });

  it('supports transaction-type filtering for other modules', async () => {
    findMany.mockResolvedValue([{ id: 7 }]);
    await resolveTaxId(db, null, 'OUTPUT-12', { taxTypes: ['OUTPUT VAT'], transactionType: 'Sales' });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ transactionType: 'Sales', taxType: { in: ['OUTPUT VAT'] } }),
      }),
    );
  });

  it('limits legacy VAT codes to Purchases without restricting an explicit ID', async () => {
    findMany.mockResolvedValue([{ id: 7 }]);
    const options = { ...vatOptions, fallbackTransactionType: 'Purchases' };
    await resolveTaxId(db, null, 'VAT12', options);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ transactionType: 'Purchases' }),
      }),
    );
    await resolveTaxId(db, 7, 'VAT12', options);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ transactionType: 'Purchases' }),
      }),
    );
  });

  it('rejects unknown and ambiguous legacy codes', async () => {
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
    await expect(resolveTaxId(db, null, 'WI158', { taxTypes: ['EWT', 'CWT'], label: 'EWT' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(resolveTaxId(db, null, 'WI158', { taxTypes: ['EWT', 'CWT'], label: 'EWT' })).rejects.toThrow('ambiguous');
  });

  it('does not query Tax when nothing was selected', async () => {
    await expect(resolveTaxId(db, null, null, vatOptions)).resolves.toBeNull();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('requires a tax type filter', async () => {
    await expect(resolveTaxId(db, 1, null, { taxTypes: [] })).rejects.toThrow('tax type');
  });
});
