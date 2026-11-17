import { Prisma } from '#gr8neo/prisma/books';
import { assertQuotationOrderBalances, resolveQuotationOrder } from './sales-order-quotation';

describe('Sales Order quotation balance', () => {
  const line = {
    id: 11n,
    itemId: 'item-1',
    itemCode: 'A1',
    itemName: 'Widget',
    uom: 'PC',
    quantity: new Prisma.Decimal(10),
    discountMaintenanceId: null,
    discountValueType: 'PERCENTAGE',
    discountAmount: new Prisma.Decimal(0),
    discountRate: new Prisma.Decimal(0),
  };
  const quote = {
    id: 4n,
    companyId: 1,
    branchUnitId: 2,
    transactionNo: 'SQ-1',
    status: 'Approved',
    customerName: 'Customer',
    formValues: { partyCode: 'C1' },
    entries: [line],
  };
  const request = (quantity: number) => ({
    branchUnitId: 2,
    customerName: 'Customer',
    orderDate: '2026-11-11',
    grossAmount: 999,
    formValues: {
      sourceQuotationId: '4',
      referenceNo: 'SQ-1',
      items: [{ itemId: 'item-1', itemCode: 'A1', uom: 'PC', quantity, sourceQuotationEntryId: '11' }],
    },
  });

  it('rejects an order that exceeds the unallocated SQ quantity', async () => {
    const tx = {
      salesQuotation: { findFirst: jest.fn().mockResolvedValue(quote) },
      salesOrder: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 5n,
            formValues: { sourceQuotationEntryIds: ['11'] },
            entries: [{ id: 21n, itemId: 'item-1', itemCode: 'A1', uom: 'PC', quantity: new Prisma.Decimal(6) }],
          },
        ]),
      },
    } as unknown as Prisma.TransactionClient;

    await expect(resolveQuotationOrder(tx, 1, 2, request(5))).rejects.toThrow('remaining quotation balance');
    const accepted = await resolveQuotationOrder(tx, 1, 2, request(4));
    expect(accepted.dto.formValues.sourceQuotationEntryIds).toEqual(['11']);
    expect(accepted.dto.customerName).toBe('Customer');
  });

  it('keeps quantities already ordered when the SQ is edited', async () => {
    const tx = {
      salesOrder: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 5n,
            formValues: { sourceQuotationEntryIds: ['11'] },
            entries: [{ id: 21n, itemId: 'item-1', itemCode: 'A1', uom: 'PC', quantity: new Prisma.Decimal(6) }],
          },
        ]),
      },
    } as unknown as Prisma.TransactionClient;

    const existingQuotation = quote as unknown as Parameters<typeof assertQuotationOrderBalances>[1];
    await expect(
      assertQuotationOrderBalances(tx, existingQuotation, [{ id: '11', itemId: 'item-1', itemCode: 'A1', uom: 'PC', quantity: 5 }], 2),
    ).rejects.toThrow('ordered quantity');
    await expect(
      assertQuotationOrderBalances(tx, existingQuotation, [{ id: '11', itemId: 'item-1', itemCode: 'A1', uom: 'PC', quantity: 6 }], 2),
    ).resolves.toBeUndefined();
  });
});
