import { Prisma } from '#gr8neo/prisma/books';
import { assertSalesInvoiceEntriesBalanced, salesInvoiceJournalStatus, setSalesInvoiceJournalStatus, syncSalesInvoiceJournal } from './sales-invoice-journal';

describe('Sales Invoice journal', () => {
  const entries = [
    { accountCode: '1010103001', accountTitle: 'Accounts Receivable - Trade', debit: '990.00', credit: '0.00' },
    { accountCode: '4010001002', accountTitle: 'Sales Discount', debit: '100.00', credit: '0.00' },
    { accountCode: '1010104008', accountTitle: 'Creditable Withholding Tax', debit: '18.00', credit: '0.00' },
    { accountCode: '2010002005', accountTitle: 'Output VAT', debit: '0.00', credit: '108.00' },
    { accountCode: '4010001001', accountTitle: 'Sales', debit: '0.00', credit: '1,000.00' },
  ];
  const lineItems = [{ price: '1000', quantity: '1' }];

  it('accepts balanced entries with account codes', () => {
    expect(() => assertSalesInvoiceEntriesBalanced({ lineItems, accountEntries: entries })).not.toThrow();
  });

  it('blocks unbalanced entries, missing account codes and missing entries', () => {
    expect(() =>
      assertSalesInvoiceEntriesBalanced({ lineItems, accountEntries: entries.map((entry, index) => (index === 4 ? { ...entry, credit: '999.00' } : entry)) }),
    ).toThrow('Accounting entries are not balanced: debit 1108.00, credit 1107.00.');
    expect(() =>
      assertSalesInvoiceEntriesBalanced({ lineItems, accountEntries: entries.map((entry, index) => (index === 0 ? { ...entry, accountCode: '' } : entry)) }),
    ).toThrow('Select an account code for every accounting entry with an amount.');
    expect(() => assertSalesInvoiceEntriesBalanced({ lineItems, accountEntries: [] })).toThrow('Add the accounting entries before posting the Sales Invoice.');
    // Nothing to post: no lines with amounts and no entries.
    expect(() => assertSalesInvoiceEntriesBalanced({ lineItems: [], accountEntries: [] })).not.toThrow();
  });

  it('maps invoice statuses to journal statuses', () => {
    expect(salesInvoiceJournalStatus('Draft')).toBe('Draft');
    expect(salesInvoiceJournalStatus('Pending')).toBe('For Approval');
    expect(salesInvoiceJournalStatus('Approved')).toBe('Posted');
    expect(salesInvoiceJournalStatus('Posted')).toBe('Posted');
    expect(salesInvoiceJournalStatus('Cancelled')).toBe('Cancelled');
  });

  it('replaces the journal with resolved accounts and totals', async () => {
    const create = jest.fn().mockResolvedValue({});
    const tx = {
      journalEntryHeader: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        aggregate: jest.fn().mockResolvedValue({ _max: { jeno: 41n } }),
        create,
      },
      chartAccount: {
        findMany: jest
          .fn()
          .mockResolvedValue(entries.map((entry, index) => ({ id: BigInt(index + 1), accountCode: entry.accountCode, accountTitle: entry.accountTitle }))),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    await syncSalesInvoiceJournal(tx as unknown as Prisma.TransactionClient, {
      companyId: 1,
      branchUnitId: 2,
      invoiceId: 21n,
      referenceNo: 'SI000001',
      status: 'Approved',
      invoiceDate: new Date('2026-11-23T00:00:00.000Z'),
      currencyCode: 'PHP',
      exchangeRate: 1,
      formValues: { lineItems, accountEntries: entries, vceCode: 'PM000001', vceName: 'Demon Slayer Corps.' },
    });
    expect(tx.journalEntryHeader.deleteMany).toHaveBeenCalledWith({ where: { companyId: 1, referenceType: 'SI', referenceId: 21n } });
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({ jeno: 42n, referenceType: 'SI', referenceNo: 'SI000001', status: 'Posted', totalDebit: 1108, totalCredit: 1108 });
    expect(data.details.create).toHaveLength(5);
    expect(data.details.create[0]).toMatchObject({
      lineNumber: 1,
      accountId: 1n,
      accountCodeSnapshot: '1010103001',
      debit: 990,
      partyCodeSnapshot: 'PM000001',
    });
  });

  it('updates the journal status and SI No on approval or void', async () => {
    const tx = {
      journalEntryHeader: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue([{ jeno: 42n }]) },
      journalEntryDetail: { updateMany: jest.fn().mockResolvedValue({ count: 5 }) },
    };
    await setSalesInvoiceJournalStatus(tx as unknown as Prisma.TransactionClient, 1, 21n, 'Posted', 'SI000001');
    expect(tx.journalEntryHeader.updateMany).toHaveBeenCalledWith({
      where: { companyId: 1, referenceType: 'SI', referenceId: 21n },
      data: { status: 'Posted', referenceNo: 'SI000001' },
    });
    expect(tx.journalEntryDetail.updateMany).toHaveBeenCalledWith({ where: { companyId: 1, jeno: { in: [42n] } }, data: { refNo: 'SI000001' } });
  });
});
