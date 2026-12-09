import { BillingInvoiceStatus, CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';
import { assertCollectionReceiptInvoiceBalance, findSalesInvoicesWithCwt, salesInvoiceCwtAmount } from './collection-receipt-invoice-balance';

/** Official, Acknowledgement and Provisional Receipts that collected nothing from the invoice. */
const noOtherReceipts = () => ({
  officialReceipt: { findMany: jest.fn().mockResolvedValue([]) },
  acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
  provisionalReceipt: { findMany: jest.fn().mockResolvedValue([]) },
});

describe('Collection Receipt Sales Invoice balance', () => {
  const createDb = (currentAmount: number) => ({
    collectionReceipt: {
      findFirst: jest.fn().mockResolvedValue({
        branchUnitId: 2,
        details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(currentAmount) }],
      }),
      findMany: jest.fn().mockResolvedValue([{ details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(60) }] }]),
    },
    ...noOtherReceipts(),
    salesInvoice: {
      findMany: jest.fn().mockResolvedValue([{ id: 8n, transactionNo: 'SI-1', formValues: {}, grossAmount: new Prisma.Decimal(100) }]),
    },
    billingInvoice: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: 8n }]),
  });

  describe('Billing Invoice', () => {
    const createBillingDb = (currentAmount: number) => ({
      collectionReceipt: {
        findFirst: jest.fn().mockResolvedValue({
          branchUnitId: 2,
          details: [{ referenceNo: 'BI-1', grossAmount: new Prisma.Decimal(currentAmount) }],
        }),
        findMany: jest.fn().mockResolvedValue([{ details: [{ referenceNo: 'BI-1', grossAmount: new Prisma.Decimal(5000) }] }]),
      },
      ...noOtherReceipts(),
      salesInvoice: { findMany: jest.fn().mockResolvedValue([]) },
      billingInvoice: { findMany: jest.fn().mockResolvedValue([{ id: 4n, transactionNo: 'BI-1', grossAmount: new Prisma.Decimal(11200) }]) },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 4n }]),
    });

    it('allows the unpaid Billing Invoice amount and rejects an excess collection', async () => {
      const remaining = createBillingDb(6200);
      await expect(assertCollectionReceiptInvoiceBalance(remaining as unknown as Prisma.TransactionClient, 1, 9n)).resolves.toBeUndefined();
      expect(remaining.billingInvoice.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: BillingInvoiceStatus.POSTED }) }),
      );
      expect(remaining.$queryRaw).toHaveBeenCalledTimes(1);
      await expect(assertCollectionReceiptInvoiceBalance(createBillingDb(7000) as unknown as Prisma.TransactionClient, 1, 9n)).rejects.toThrow(
        'Collection exceeds the unpaid balance of Billing Invoice BI-1.',
      );
    });
  });

  it('allows the unpaid amount and rejects an excess collection', async () => {
    const remaining = createDb(40);
    await expect(assertCollectionReceiptInvoiceBalance(remaining as unknown as Prisma.TransactionClient, 1, 9n)).resolves.toBeUndefined();
    expect(remaining.collectionReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: CollectionReceiptStatus.POSTED }),
      }),
    );
    const excess = createDb(41);
    await expect(assertCollectionReceiptInvoiceBalance(excess as unknown as Prisma.TransactionClient, 1, 9n)).rejects.toThrow('unpaid balance');
  });

  describe('CWT already deducted on the Sales Invoice', () => {
    const createCwtDb = (detail: { cwtPercent: number; ewtAmount: number }) => ({
      collectionReceipt: {
        findFirst: jest.fn().mockResolvedValue({
          branchUnitId: 2,
          details: [
            {
              referenceNo: 'SI-1',
              grossAmount: new Prisma.Decimal(1100),
              cwtPercent: new Prisma.Decimal(detail.cwtPercent),
              ewtAmount: new Prisma.Decimal(detail.ewtAmount),
            },
          ],
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      ...noOtherReceipts(),
      salesInvoice: {
        findMany: jest.fn().mockResolvedValue([{ id: 8n, transactionNo: 'SI-1', formValues: { ewtAmount: '20.00' }, grossAmount: new Prisma.Decimal(1100) }]),
      },
      billingInvoice: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 8n }]),
    });

    it('rejects withholding CWT again on the collection', async () => {
      await expect(
        assertCollectionReceiptInvoiceBalance(createCwtDb({ cwtPercent: 2, ewtAmount: 22 }) as unknown as Prisma.TransactionClient, 1, 9n),
      ).rejects.toThrow('CWT is already recorded on Sales Invoice SI-1; remove the CWT code from this Collection Receipt line.');
      await expect(
        assertCollectionReceiptInvoiceBalance(createCwtDb({ cwtPercent: 0, ewtAmount: 0 }) as unknown as Prisma.TransactionClient, 1, 9n),
      ).resolves.toBeUndefined();
    });

    it('finds referenced invoices that already deducted CWT', async () => {
      expect(salesInvoiceCwtAmount({ ewtAmount: '1,020.50' })).toBe(1020.5);
      expect(salesInvoiceCwtAmount({})).toBe(0);
      const db = {
        ...noOtherReceipts(),
        salesInvoice: {
          findMany: jest.fn().mockResolvedValue([
            { transactionNo: 'SI-1', formValues: { ewtAmount: '20.00' } },
            { transactionNo: 'SI-2', formValues: { ewtAmount: '0.00' } },
          ]),
        },
      };
      await expect(findSalesInvoicesWithCwt(db as unknown as Prisma.TransactionClient, 1, 2, ['SI-1', 'SI-2'])).resolves.toEqual(['SI-1']);
      await expect(findSalesInvoicesWithCwt(db as unknown as Prisma.TransactionClient, 1, 2, [])).resolves.toEqual([]);
    });
  });
});
