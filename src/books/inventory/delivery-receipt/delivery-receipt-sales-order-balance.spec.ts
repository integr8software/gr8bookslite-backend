import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { assertReceiptReadyForPosting, assertSalesOrderDeliveryBalance } from './delivery-receipt-sales-order-balance';

describe('assertSalesOrderDeliveryBalance', () => {
  const order = {
    transactionNo: 'SO-0001',
    entries: [{ id: 501n, itemCode: 'ITEM-A', uom: 'PC', quantity: new Prisma.Decimal(4) }],
  };

  function createDb(otherReceipts: { formValues: unknown }[]) {
    const findMany = jest.fn().mockResolvedValue(otherReceipts);
    const db = {
      salesOrder: { findFirst: jest.fn().mockResolvedValue(order) },
      deliveryReceipt: { findMany },
    } as unknown as Prisma.TransactionClient;
    return { db, findMany };
  }

  const lines = (quantity: string, sourceSalesOrderEntryId = '501') => ({
    lineEntries: [{ itemCode: 'ITEM-A', uom: 'PC', quantity, sourceSalesOrderEntryId }],
  });

  it('allows a partial delivery within the remaining SO qty', async () => {
    const { db } = createDb([{ formValues: lines('2') }]);

    await expect(assertSalesOrderDeliveryBalance(db, { companyId: 12, salesOrderId: 7n, formValues: lines('2') })).resolves.toBeUndefined();
  });

  it('blocks a DR qty above the remaining SO qty (SO 4, DR 2, next DR 3)', async () => {
    const { db } = createDb([{ formValues: lines('2') }]);

    await expect(assertSalesOrderDeliveryBalance(db, { companyId: 12, salesOrderId: 7n, formValues: lines('3') })).rejects.toThrow(
      new BadRequestException('DR qty for ITEM-A (3) exceeds the remaining Sales Order SO-0001 qty (2).'),
    );
  });

  it('adds up several rows of the same SO line, including fallback matches by item code and UOM', async () => {
    const { db } = createDb([]);
    const formValues = {
      lineEntries: [
        { itemCode: 'ITEM-A', uom: 'PC', quantity: '3', sourceSalesOrderEntryId: '501' },
        { itemCode: 'ITEM-A', uom: 'PC', quantity: '2' },
      ],
    };

    await expect(assertSalesOrderDeliveryBalance(db, { companyId: 12, salesOrderId: 7n, formValues })).rejects.toThrow(BadRequestException);
  });

  it('only counts reserving statuses and excludes the receipt being edited', async () => {
    const { db, findMany } = createDb([]);

    await assertSalesOrderDeliveryBalance(db, { companyId: 12, salesOrderId: 7n, formValues: lines('4'), excludeReceiptId: 31n });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          salesOrderId: 7n,
          deletedAt: null,
          status: { in: ['Draft', 'For Approval', 'Posted'] },
          id: { not: 31n },
        }),
      }),
    );
  });

  it('skips receipts without a Sales Order', async () => {
    const { db, findMany } = createDb([]);

    await assertSalesOrderDeliveryBalance(db, { companyId: 12, salesOrderId: null, formValues: lines('99') });

    expect(findMany).not.toHaveBeenCalled();
  });
});

// Accounting-Only DR: posting checks are delivery quantity controls only (no warehouse or stock check).
describe('assertReceiptReadyForPosting', () => {
  const orderEntries = [{ id: 501n, itemId: '7', itemCode: 'ITEM-A', uom: 'PC', quantity: new Prisma.Decimal(4) }];

  function createDb(options: { receiptQuantity?: string; postedQuantity?: string; salesOrderId?: bigint | null; approved?: boolean; itemCode?: string } = {}) {
    const line = { itemId: '7', itemCode: options.itemCode ?? 'ITEM-A', uom: 'PC', quantity: options.receiptQuantity ?? '2', sourceSalesOrderEntryId: '' };
    const posted = options.postedQuantity
      ? [{ formValues: { lineEntries: [{ itemId: '7', itemCode: 'ITEM-A', uom: 'PC', quantity: options.postedQuantity }] } }]
      : [];
    const db = {
      deliveryReceipt: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 31n, salesOrderId: options.salesOrderId === undefined ? 7n : options.salesOrderId, formValues: { lineEntries: [line] } }),
        findMany: jest.fn().mockResolvedValue(posted),
      },
      salesOrder: {
        findFirst: jest.fn().mockResolvedValue(options.approved === false ? null : { transactionNo: 'SO-0001', entries: orderEntries }),
      },
      warehouseStockOpening: { findUnique: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    return db as unknown as Prisma.TransactionClient & { warehouseStockOpening: { findUnique: jest.Mock } };
  }

  it('passes without any warehouse or opening stock', async () => {
    const db = createDb();
    await expect(assertReceiptReadyForPosting(db, 12, 31n)).resolves.toBeUndefined();
    expect(db.warehouseStockOpening.findUnique).not.toHaveBeenCalled();
  });

  it('requires at least one positive quantity', async () => {
    await expect(assertReceiptReadyForPosting(createDb({ receiptQuantity: '0' }), 12, 31n)).rejects.toThrow('Enter at least one item quantity');
  });

  it('requires an approved Sales Order', async () => {
    await expect(assertReceiptReadyForPosting(createDb({ approved: false }), 12, 31n)).rejects.toThrow('must be approved before posting');
  });

  it('rejects a line that matches no Sales Order line', async () => {
    await expect(assertReceiptReadyForPosting(createDb({ itemCode: 'OTHER' }), 12, 31n)).rejects.toThrow();
  });

  it('rejects posted qty above the Sales Order line qty', async () => {
    await expect(assertReceiptReadyForPosting(createDb({ receiptQuantity: '3', postedQuantity: '2' }), 12, 31n)).rejects.toThrow(
      'Delivery quantity cannot exceed the linked Sales Order quantity.',
    );
  });

  it('skips Sales Order checks for a receipt without a Sales Order', async () => {
    await expect(assertReceiptReadyForPosting(createDb({ salesOrderId: null }), 12, 31n)).resolves.toBeUndefined();
  });
});
