import { AccountsPayableVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { AccountsPayableVoucherWithDetails } from '../types/accounts-payable-voucher-with-details.type';
import { mapAccountsPayableVoucher } from './accounts-payable-voucher.mapper';

function createVoucherFixture(overrides: Partial<AccountsPayableVoucherWithDetails> = {}): AccountsPayableVoucherWithDetails {
  const baseDate = new Date('2026-10-24T08:30:00.000Z');

  return {
    apvId: 101n,
    companyId: 1,
    branchUnitId: 2,
    transactionNo: 'APV-2026-0001',
    temporaryId: null,
    documentDate: new Date('2026-10-20T00:00:00.000Z'),
    supplierInvoiceNo: 'SI-9001',
    supplierInvoiceDate: new Date('2026-10-19T00:00:00.000Z'),
    partyId: 55n,
    partyCodeSnapshot: 'SUP-001',
    partyNameSnapshot: 'Acme Supplies Inc.',
    addressSnapshot: '123 Business Rd.',
    contactPersonSnapshot: 'Jane Doe',
    contactNoSnapshot: '09171234567',
    projectCode: 'PRJ-01',
    projectName: 'HQ Renovation',
    responsibilityCenterId: 9n,
    responsibilityCenterSnapshot: 'Operations',
    currencyCode: 'PHP',
    exchangeRate: new Prisma.Decimal(1),
    amount: new Prisma.Decimal(11200),
    termId: 3n,
    term: {
      id: 3n,
      companyId: 1,
      code: 'NET30',
      name: 'Net 30 Days',
      days: 30,
      description: null,
      isActive: true,
      createdByUserId: 1,
      updatedByUserId: null,
      deletedAt: null,
      createdAt: baseDate,
      updatedAt: baseDate,
    },
    dueDate: new Date('2026-11-19T00:00:00.000Z'),
    paymentSchedules: [],
    referenceNo: 'REF-100',
    creditAccountId: 200n,
    creditAccount: {
      id: 200n,
      companyId: 1,
      accountCode: '2000-01',
      accountTitle: 'Accounts Payable - Trade',
    } as AccountsPayableVoucherWithDetails['creditAccount'],
    payableType: 'Trade',
    remarks: 'Monthly office supplies',
    status: AccountsPayableVoucherStatus.POSTED,
    createdByUserId: 7,
    updatedByUserId: 8,
    deletedAt: null,
    createdAt: baseDate,
    updatedAt: baseDate,
    details: [],
    journalEntries: [],
    ...overrides,
  } as AccountsPayableVoucherWithDetails;
}

describe('mapAccountsPayableVoucher', () => {
  it('cleans generated Input VAT and EWT particulars when tax codes are selected while preserving custom particulars', () => {
    const voucher = createVoucherFixture({
      details: [
        {
          id: 1n,
          apvId: 101n,
          companyId: 1,
          branchUnitId: 2,
          partyId: 55n,
          lineNumber: 1,
          expenseAccountId: 500n,
          expenseAccountCodeSnapshot: '5000-01',
          expenseTypeSnapshot: 'Office Supplies',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          amount: new Prisma.Decimal(10000),
          netAmount: new Prisma.Decimal(10000),
          vat: 'VAT12',
          vatPercent: new Prisma.Decimal(12),
          vatAmount: new Prisma.Decimal(1200),
          atc: 'WC158',
          atcTreatment: 'Inclusive',
          atcPercent: new Prisma.Decimal(2),
          atcAmount: new Prisma.Decimal(200),
          totalAmountDue: new Prisma.Decimal(11000),
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Acme Supplies Inc.',
          particulars: '  Input VAT - 12% Domestic  ',
          responsibilityCenterId: 9n,
          responsibilityCenterSnapshot: 'Operations',
          referenceNo: 'INV-1',
          createdAt: new Date('2026-10-24T08:30:00.000Z'),
          updatedAt: new Date('2026-10-24T08:30:00.000Z'),
        },
        {
          id: 2n,
          apvId: 101n,
          companyId: 1,
          branchUnitId: 2,
          partyId: null,
          lineNumber: 2,
          expenseAccountId: 501n,
          expenseAccountCodeSnapshot: '5000-02',
          expenseTypeSnapshot: 'Utilities',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          amount: new Prisma.Decimal(5000),
          netAmount: new Prisma.Decimal(5000),
          vat: null,
          vatPercent: new Prisma.Decimal(0),
          vatAmount: new Prisma.Decimal(0),
          atc: null,
          atcTreatment: 'None',
          atcPercent: new Prisma.Decimal(0),
          atcAmount: new Prisma.Decimal(0),
          totalAmountDue: new Prisma.Decimal(5000),
          partyCodeSnapshot: null,
          partyNameSnapshot: null,
          particulars: 'Input VAT - manual note without selected tax',
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: null,
          referenceNo: null,
          createdAt: new Date('2026-10-24T08:30:00.000Z'),
          updatedAt: new Date('2026-10-24T08:30:00.000Z'),
        },
      ] as AccountsPayableVoucherWithDetails['details'],
      journalEntries: [
        {
          id: 11n,
          referenceType: 'APV',
          referenceId: 101n,
          referenceNo: 'APV-2026-0001',
          lineNumber: 1,
          accountId: 150n,
          accountCodeSnapshot: '1150-01',
          accountTitleSnapshot: 'Input Tax',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          particulars: 'Input VAT',
          debit: new Prisma.Decimal(1200),
          credit: new Prisma.Decimal(0),
          vatType: 'VAT12',
          atcCode: null,
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Acme Supplies Inc.',
          responsibilityCenterId: 9n,
          responsibilityCenterSnapshot: 'Operations',
          refNo: 'INV-1',
        },
        {
          id: 12n,
          referenceType: 'APV',
          referenceId: 101n,
          referenceNo: 'APV-2026-0001',
          lineNumber: 2,
          accountId: 210n,
          accountCodeSnapshot: '2100-01',
          accountTitleSnapshot: 'Expanded Withholding Tax Payable',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          particulars: 'ewt - WC158 (2%)',
          debit: new Prisma.Decimal(0),
          credit: new Prisma.Decimal(200),
          vatType: null,
          atcCode: 'WC158',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Acme Supplies Inc.',
          responsibilityCenterId: 9n,
          responsibilityCenterSnapshot: 'Operations',
          refNo: 'INV-1',
        },
        {
          id: 13n,
          referenceType: 'APV',
          referenceId: 101n,
          referenceNo: 'APV-2026-0001',
          lineNumber: 3,
          accountId: 500n,
          accountCodeSnapshot: '5000-01',
          accountTitleSnapshot: 'Office Supplies',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          particulars: '  Printer toner purchase  ',
          debit: new Prisma.Decimal(10000),
          credit: new Prisma.Decimal(0),
          vatType: 'VAT12',
          atcCode: 'WC158',
          partyCodeSnapshot: 'SUP-001',
          partyNameSnapshot: 'Acme Supplies Inc.',
          responsibilityCenterId: 9n,
          responsibilityCenterSnapshot: 'Operations',
          refNo: 'INV-1',
        },
      ] as AccountsPayableVoucherWithDetails['journalEntries'],
    });

    const userNames = new Map<number, string>([
      [7, 'Alice Creator'],
      [8, 'Bob Updater'],
    ]);

    const result = mapAccountsPayableVoucher(voucher, userNames);

    expect(result.details[0].particulars).toBeNull();
    expect(result.details[1].particulars).toBe('Input VAT - manual note without selected tax');
    expect(result.journalEntries[0].particulars).toBeNull();
    expect(result.journalEntries[1].particulars).toBeNull();
    expect(result.journalEntries[2].particulars).toBe('Printer toner purchase');
    expect(result.documentDate).toBe('2026-10-20');
    expect(result.supplierInvoiceDate).toBe('2026-10-19');
    expect(result.dueDate).toBe('2026-11-19');
    expect(result.createdBy).toBe('Alice Creator');
    expect(result.updatedBy).toBe('Bob Updater');
  });

  it('uses SystemGeneratedAuditLabel when createdByUserId is null and normalizes blank particulars to null', () => {
    const voucher = createVoucherFixture({
      createdByUserId: null,
      updatedByUserId: null,
      supplierInvoiceDate: null,
      paymentSchedules: null,
      details: [
        {
          id: 3n,
          apvId: 101n,
          companyId: 1,
          branchUnitId: 2,
          partyId: null,
          lineNumber: 1,
          expenseAccountId: 500n,
          expenseAccountCodeSnapshot: '5000-01',
          expenseTypeSnapshot: 'Office Supplies',
          currencyCode: 'PHP',
          exchangeRate: new Prisma.Decimal(1),
          amount: new Prisma.Decimal(1000),
          netAmount: new Prisma.Decimal(1000),
          vat: null,
          vatPercent: new Prisma.Decimal(0),
          vatAmount: new Prisma.Decimal(0),
          atc: null,
          atcTreatment: 'None',
          atcPercent: new Prisma.Decimal(0),
          atcAmount: new Prisma.Decimal(0),
          totalAmountDue: new Prisma.Decimal(1000),
          partyCodeSnapshot: null,
          partyNameSnapshot: null,
          particulars: '   ',
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: null,
          referenceNo: null,
          createdAt: new Date('2026-10-24T08:30:00.000Z'),
          updatedAt: new Date('2026-10-24T08:30:00.000Z'),
        },
      ] as AccountsPayableVoucherWithDetails['details'],
    });

    const result = mapAccountsPayableVoucher(voucher, new Map());

    expect(result.createdBy).toBe(SystemGeneratedAuditLabel);
    expect(result.updatedBy).toBeNull();
    expect(result.supplierInvoiceDate).toBeNull();
    expect(result.paymentSchedules).toEqual([]);
    expect(result.details[0].particulars).toBeNull();
  });
});
