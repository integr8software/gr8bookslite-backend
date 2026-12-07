import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberSequenceForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SalesInvoiceService } from './sales-invoice.service';
import type { SalesInvoiceSettingsService } from './settings/sales-invoice-settings.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
  // Default: an AUTO series, so drafts keep the temporary number.
  resolveTransactionNumberSequenceForCompanyBranch: jest.fn().mockResolvedValue({ inputMode: 'AUTO', prefix: 'SI', suffix: '', padding: 6 }),
  formatTransactionNumber: (sequence: { prefix: string; suffix: string; padding: number }, value: number) =>
    `${sequence.prefix}${String(value).padStart(sequence.padding, '0')}${sequence.suffix}`,
}));

// Journal persistence is covered in sales-invoice-journal.spec.ts; the balance check stays real.
jest.mock('./sales-invoice-journal', () => ({
  ...jest.requireActual('./sales-invoice-journal'),
  syncSalesInvoiceJournal: jest.fn(),
  setSalesInvoiceJournalStatus: jest.fn(),
}));

describe('SalesInvoiceService', () => {
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('SI-TMP-000021');
  });

  it('creates an invoice and its audit event atomically using normalized header values', async () => {
    const now = new Date('2026-10-05T00:00:00.000Z');
    const createdRecord = {
      id: 21n,
      transactionNo: 'SI-TMP-000021',
      customerName: 'Acme Ltd.',
      invoiceDate: now,
      dueDate: now,
      grossAmount: new Prisma.Decimal(1250),
      partyId: null,
      partyAddressId: null,
      contactPersonSnapshot: null,
      contactNoSnapshot: null,
      addressSnapshot: null,
      projectId: null,
      termId: null,
      responsibilityCenterId: null,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      salesPersonnel: null,
      remarks: 'Test',
      status: 'Draft',
      formValues: { remarks: 'Test', invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' },
      attachments: [],
      createdAt: now,
      updatedAt: now,
    };
    const salesInvoiceCreate = jest.fn().mockResolvedValue(createdRecord);
    const auditLogCreate = jest.fn().mockResolvedValue({});
    const transactionClient = {
      salesInvoice: { create: salesInvoiceCreate },
    };
    const transaction = jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient));
    const prisma = {
      persistence: {
        $transaction: transaction,
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
      createAuditLog: auditLogCreate,
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const service = new SalesInvoiceService(prisma, core, {} as SalesInvoiceSettingsService);
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;

    const result = await service.create(user, {
      branchUnitId: 7,
      transactionNo: ' SI-000021 ',
      customerName: ' Acme Ltd. ',
      invoiceDate: now.toISOString(),
      dueDate: now.toISOString(),
      grossAmount: 1250,
      status: 'Draft',
      formValues: { remarks: 'Test' },
      attachments: [],
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(salesInvoiceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 3,
        branchUnitId: 7,
        transactionNo: 'SI-TMP-000021',
        formValues: { remarks: 'Test', invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' },
        customerName: 'Acme Ltd.',
        status: 'Draft',
      }),
    });
    expect(auditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 3,
        entityType: 'SalesInvoice',
        entityId: '21',
        action: 'CREATE',
      }),
    });
    expect(generateTemporaryNumber).toHaveBeenCalledWith(transactionClient, { branchUnitId: 7, companyId: 3, moduleCode: 'SI' }, expect.anything());
    expect(result).toMatchObject({ message: 'Sales invoice created.', invoice: { id: '21', transactionNo: 'SI-TMP-000021' } });
    expect(result.invoice.formValues).toMatchObject({ invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' });
  });

  it('rejects creating an invoice that references a delivery receipt which is not posted', async () => {
    const deliveryReceiptFindMany = jest.fn().mockResolvedValue([{ transactionNo: 'DR-000021', status: 'Draft' }]);
    const salesInvoiceCreate = jest.fn();
    const transactionClient = {
      deliveryReceipt: { findMany: deliveryReceiptFindMany },
      salesInvoice: { create: salesInvoiceCreate },
    };
    const prisma = {
      persistence: {
        $transaction: jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const service = new SalesInvoiceService(prisma, core, {} as SalesInvoiceSettingsService);
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;

    await expect(
      service.create(user, {
        branchUnitId: 7,
        transactionNo: 'SI-000021',
        customerName: 'Acme Ltd.',
        invoiceDate: '2026-10-05T00:00:00.000Z',
        dueDate: '2026-10-05T00:00:00.000Z',
        grossAmount: 1250,
        status: 'Draft',
        formValues: { drNo: 'DR-000021' },
      }),
    ).rejects.toThrow('Approve the Delivery Receipt before proceeding to Sales Invoice: DR-000021.');

    expect(deliveryReceiptFindMany).toHaveBeenCalledWith({
      where: {
        branchUnitId: 7,
        companyId: 3,
        deletedAt: null,
        transactionNo: { in: ['DR-000021'] },
      },
      select: { id: true, status: true, transactionNo: true, termsSnapshot: true },
    });
    expect(salesInvoiceCreate).not.toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
  });

  describe('payment terms', () => {
    const now = '2026-11-23T00:00:00.000Z';
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;

    function setup({
      allowTermsOverride = false,
      receipts = [] as { termsSnapshot: string | null; formValues?: Record<string, unknown> }[],
      partyTerm = '30 Days',
      priorInvoices = [] as { formValues: Record<string, unknown> }[],
    } = {}) {
      const salesInvoiceCreate = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 21n,
        transactionNo: 'SI-TMP-000021',
        customerName: 'Acme Ltd.',
        invoiceDate: new Date(now),
        dueDate: new Date(now),
        grossAmount: new Prisma.Decimal(0),
        currencyCode: 'PHP',
        exchangeRate: new Prisma.Decimal(1),
        status: 'Draft',
        attachments: [],
        createdAt: new Date(now),
        updatedAt: new Date(now),
        ...data,
      }));
      const transactionClient = {
        deliveryReceipt: {
          findMany: jest
            .fn()
            .mockResolvedValue(
              receipts.map((receipt, index) => ({ id: BigInt(index + 1), status: 'Posted', transactionNo: `DR-00000${index + 1}`, ...receipt })),
            ),
        },
        party: { findFirst: jest.fn().mockResolvedValue({ id: 8n, term: partyTerm ? { name: partyTerm } : null }) },
        partyAddress: { findMany: jest.fn().mockResolvedValue([]) },
        term: {
          findFirst: jest.fn(async ({ where }: { where: { name: string } }) => ({
            id: 4n,
            name: where.name,
            dateMode: 'DAY',
            period: Number.parseInt(where.name, 10) || 0,
          })),
        },
        salesInvoice: {
          create: salesInvoiceCreate,
          // The receipt balance check reads the invoice just created and the other approved invoices.
          findFirst: jest.fn(async () => ({ branchUnitId: 7, formValues: salesInvoiceCreate.mock.calls.at(-1)?.[0].data.formValues })),
          findMany: jest.fn().mockResolvedValue(priorInvoices),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
        salesInvoiceDeliveryReceipt: { createMany: jest.fn() },
        // Discount Maintenance: id 7 = 10% Sales discount.
        discount: { findMany: jest.fn().mockResolvedValue([{ id: 7n, valueType: 'PERCENTAGE', value: 10 }]) },
      };
      const prisma = {
        persistence: { $transaction: jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient)) },
      } as unknown as BooksPrismaService;
      const core = {
        assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
        findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
        createAuditLog: jest.fn().mockResolvedValue({}),
        numberingReferences: jest.fn().mockReturnValue({}),
      } as unknown as CoreLookupService;
      const moduleSettings = { getSalesInvoiceSettings: jest.fn().mockResolvedValue({ allowTermsOverride }) } as unknown as SalesInvoiceSettingsService;
      return { service: new SalesInvoiceService(prisma, core, moduleSettings), salesInvoiceCreate };
    }

    const save = (service: SalesInvoiceService, formValues: Record<string, unknown>, dates = { invoiceDate: now, dueDate: now }) =>
      service.create(user, {
        branchUnitId: 7,
        transactionNo: 'SI-000021',
        customerName: 'Acme Ltd.',
        ...dates,
        grossAmount: 0,
        status: 'Draft',
        formValues: { vceCode: 'C-001', ...formValues },
      });

    it('accepts and snapshots the customer default terms', async () => {
      const { service, salesInvoiceCreate } = setup();
      const result = await save(service, { terms: '30 Days' });
      expect(salesInvoiceCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ termId: 4n, termsSnapshot: '30 Days' }) });
      expect(result.invoice.formValues).toMatchObject({ terms: '30 Days' });
    });

    it('uses the first linked Delivery Receipt terms before the customer terms', async () => {
      const { service } = setup({ receipts: [{ termsSnapshot: '60 Days' }] });
      await expect(save(service, { drNo: 'DR-000001', terms: '60 Days' })).resolves.toBeDefined();
      await expect(save(service, { drNo: 'DR-000001', terms: '30 Days' })).rejects.toThrow('Payment terms must follow the linked Delivery Receipt (60 Days).');
    });

    it('rejects changed terms when the override setting is off', async () => {
      const { service, salesInvoiceCreate } = setup();
      await expect(save(service, { terms: 'COD' })).rejects.toThrow('Payment terms must follow the customer (30 Days).');
      expect(salesInvoiceCreate).not.toHaveBeenCalled();
    });

    it('accepts changed terms when the override setting is on', async () => {
      const { service } = setup({ allowTermsOverride: true });
      await expect(save(service, { terms: 'COD' })).resolves.toBeDefined();
    });

    it('rejects a draft that invoices more than the Unserved DR Qty', async () => {
      const receiptLine = { id: 'L1', itemCode: 'A', uom: 'PC', quantity: '10' };
      const line = (quantity: string) => ({ refNo: 'DR-000001', sourceDeliveryReceiptLineId: 'L1', itemCode: 'A', uom: 'PC', quantity });
      const { service } = setup({
        receipts: [{ termsSnapshot: '30 Days', formValues: { lineEntries: [receiptLine] } }],
        priorInvoices: [{ formValues: { drNo: 'DR-000001', lineItems: [line('4')] } }],
      });
      const base = { drNo: 'DR-000001', terms: '30 Days' };
      await expect(save(service, { ...base, lineItems: [line('6')] })).resolves.toBeDefined();
      await expect(save(service, { ...base, lineItems: [line('7')] })).rejects.toThrow(
        'Invoiced quantity cannot exceed the remaining Delivery Receipt quantity.',
      );
      // A zero-qty draft line is still allowed while editing.
      await expect(save(service, { ...base, lineItems: [line('0')] })).resolves.toBeDefined();
    });

    it('rejects VAT lines when the company is Non-VAT', async () => {
      const { service } = setup();
      const moduleSettings = (service as unknown as { moduleSettings: { getSalesInvoiceSettings: jest.Mock } }).moduleSettings;
      moduleSettings.getSalesInvoiceSettings.mockResolvedValue({ allowTermsOverride: false, vatRegistered: false });
      await expect(save(service, { terms: '30 Days', lineItems: [{ itemCode: 'A', quantity: '1', vatType: 'VATable', vatAmount: '12.00' }] })).rejects.toThrow(
        'This company is set as Non-VAT in Module Settings; remove VAT from the invoice lines.',
      );
      await expect(save(service, { terms: '30 Days', lineItems: [{ itemCode: 'A', quantity: '1', vatType: '', vatAmount: '0.00' }] })).resolves.toBeDefined();
    });

    it('enforces the line discount settings', async () => {
      const { service } = setup();
      const moduleSettings = (service as unknown as { moduleSettings: { getSalesInvoiceSettings: jest.Mock } }).moduleSettings;
      const settings = (overrides: Record<string, unknown>) =>
        moduleSettings.getSalesInvoiceSettings.mockResolvedValue({
          allowTermsOverride: false,
          vatRegistered: true,
          allowManualDiscounts: false,
          maxLineDiscountPercent: 0,
          ...overrides,
        });
      const line = (discount: string, extra: Record<string, unknown> = {}) => ({ id: 'l1', name: 'Item A', price: '1000', quantity: '1', discount, ...extra });

      settings({});
      await expect(save(service, { terms: '30 Days', lineItems: [line('100', { discountMaintenanceId: '7' })] })).resolves.toBeDefined();
      await expect(save(service, { terms: '30 Days', lineItems: [line('150')] })).rejects.toThrow(
        'Item A has a manual discount; choose a discount from Discount Maintenance.',
      );
      // Copied from a DR: the Sales Order discount is not a manual discount.
      await expect(save(service, { terms: '30 Days', lineItems: [line('150', { sourceDeliveryReceiptLineId: 'dr-1' })] })).resolves.toBeDefined();

      settings({ allowManualDiscounts: true, maxLineDiscountPercent: 15 });
      await expect(save(service, { terms: '30 Days', lineItems: [line('150')] })).resolves.toBeDefined();
      await expect(save(service, { terms: '30 Days', lineItems: [line('200')] })).rejects.toThrow(
        'Discount on Item A exceeds the maximum line discount of 15%.',
      );
    });

    it('computes Due Date = SI Date + terms (17 Nov 2026 + 120 days = 17 Mar 2027)', async () => {
      const { service, salesInvoiceCreate } = setup({ partyTerm: '120 Days' });
      const result = await save(service, { terms: '120 Days' }, { invoiceDate: '2026-11-17', dueDate: '2026-11-17' });
      expect(salesInvoiceCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ dueDate: new Date('2027-03-17T00:00:00.000Z') }) });
      expect(result.invoice.dueDate).toBe('2027-03-17T00:00:00.000Z');
    });

    it('keeps the submitted due date when no term is set', async () => {
      const { service, salesInvoiceCreate } = setup();
      await save(service, { terms: '' }, { invoiceDate: '2026-11-17', dueDate: '2026-11-30' });
      expect(salesInvoiceCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ dueDate: new Date('2026-11-30') }) });
    });
  });

  describe('reactivating a cancelled invoice', () => {
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;
    const line = (quantity: string) => ({ refNo: 'DR-000001', sourceDeliveryReceiptLineId: 'L1', itemCode: 'A', uom: 'PC', quantity });

    function setup(otherInvoicedQuantity: string) {
      const now = new Date('2026-11-23T00:00:00.000Z');
      const cancelled = {
        id: 21n,
        companyId: 3,
        branchUnitId: 7,
        transactionNo: 'SI-000021',
        customerName: 'Acme Ltd.',
        invoiceDate: now,
        dueDate: now,
        grossAmount: new Prisma.Decimal(0),
        currencyCode: 'PHP',
        exchangeRate: new Prisma.Decimal(1),
        termsSnapshot: null,
        formValues: { drNo: 'DR-000001', lineItems: [line('4')] },
        status: 'Cancelled',
        attachments: [],
        createdAt: now,
        updatedAt: now,
      };
      const salesInvoiceUpdate = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...cancelled, ...data }));
      const transactionClient = {
        deliveryReceipt: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 1n,
              status: 'Posted',
              transactionNo: 'DR-000001',
              termsSnapshot: null,
              formValues: { lineEntries: [{ id: 'L1', itemCode: 'A', uom: 'PC', quantity: '10' }] },
            },
          ]),
        },
        salesInvoice: {
          findFirst: jest.fn().mockResolvedValue({ branchUnitId: 7, formValues: cancelled.formValues }),
          // Another invoice took DR qty while this one was cancelled.
          findMany: jest.fn().mockResolvedValue([{ formValues: { drNo: 'DR-000001', lineItems: [line(otherInvoicedQuantity)] } }]),
          update: salesInvoiceUpdate,
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
      };
      const prisma = {
        persistence: {
          salesInvoice: { findFirst: jest.fn().mockResolvedValue(cancelled) },
          $transaction: jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient)),
        },
      } as unknown as BooksPrismaService;
      const core = {
        assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
        createAuditLog: jest.fn().mockResolvedValue({}),
      } as unknown as CoreLookupService;
      const moduleSettings = { getSalesInvoiceSettings: jest.fn() } as unknown as SalesInvoiceSettingsService;
      return { service: new SalesInvoiceService(prisma, core, moduleSettings), salesInvoiceUpdate };
    }

    it('rejects reactivation when another invoice already used the released DR qty', async () => {
      const { service, salesInvoiceUpdate } = setup('7');
      await expect(service.updateStatus(user, '21', 'Active')).rejects.toThrow('Invoiced quantity cannot exceed the remaining Delivery Receipt quantity.');
      expect(salesInvoiceUpdate).not.toHaveBeenCalled();
    });

    it('reactivates when the DR still has the qty', async () => {
      const { service, salesInvoiceUpdate } = setup('6');
      await expect(service.updateStatus(user, '21', 'Active')).resolves.toBeDefined();
      expect(salesInvoiceUpdate).toHaveBeenCalled();
    });
  });

  describe('numbering controls', () => {
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;
    const now = new Date('2026-11-23T00:00:00.000Z');
    const baseRecord = {
      id: 21n,
      companyId: 3,
      branchUnitId: 7,
      transactionNo: 'SI000001',
      customerName: 'Acme Ltd.',
      invoiceDate: now,
      dueDate: now,
      grossAmount: new Prisma.Decimal(0),
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      termsSnapshot: null,
      formValues: {},
      status: 'Posted',
      approvedAt: now,
      attachments: [],
      createdAt: now,
      updatedAt: now,
    };

    function setup({
      inputMode = 'AUTO',
      numberTaken = false,
      numbered = [],
      existing = {},
    }: {
      inputMode?: 'AUTO' | 'MANUAL';
      numberTaken?: boolean;
      /** Numbered SIs of the series, read by the no-backdate and neighbor-date checks. */
      numbered?: { id: bigint; transactionNo: string; invoiceDate: Date }[];
      existing?: Partial<typeof baseRecord>;
    } = {}) {
      jest.mocked(resolveTransactionNumberSequenceForCompanyBranch).mockResolvedValue({
        inputMode,
        prefix: 'SI',
        suffix: '',
        padding: 6,
      } as unknown as Awaited<ReturnType<typeof resolveTransactionNumberSequenceForCompanyBranch>>);
      jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValue('SI000001');
      const salesInvoiceCreate = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...baseRecord, ...data }));
      const persistenceUpdate = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...baseRecord, ...data }));
      const transactionClient = {
        deliveryReceipt: { findMany: jest.fn().mockResolvedValue([]) },
        party: { findFirst: jest.fn().mockResolvedValue(null) },
        partyAddress: { findMany: jest.fn().mockResolvedValue([]) },
        term: { findFirst: jest.fn().mockResolvedValue(null) },
        discount: { findMany: jest.fn().mockResolvedValue([]) },
        salesInvoice: {
          create: salesInvoiceCreate,
          // Number lookups answer the duplicate check; the posting balance check reads the invoice itself.
          findFirst: jest.fn(async ({ where }: { where: { transactionNo?: string } }) =>
            where.transactionNo ? (numberTaken ? { id: 99n } : null) : { branchUnitId: 7, formValues: {} },
          ),
          findMany: jest.fn().mockResolvedValue(numbered),
          update: persistenceUpdate,
        },
        salesInvoiceDeliveryReceipt: { createMany: jest.fn(), deleteMany: jest.fn() },
      };
      const prisma = {
        persistence: {
          $transaction: jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient)),
          salesInvoice: {
            findFirst: jest.fn().mockResolvedValue({ ...baseRecord, ...existing }),
            update: persistenceUpdate,
            findMany: jest.fn().mockResolvedValue([
              { ...baseRecord, id: 1n, transactionNo: 'SI000001', formValues: {} },
              {
                ...baseRecord,
                id: 2n,
                transactionNo: 'SI000002',
                status: 'Cancelled',
                formValues: { void: { reason: 'Wrong customer', voidedAt: '2026-11-23T01:00:00.000Z', voidedByName: 'Ana' } },
              },
              { ...baseRecord, id: 5n, transactionNo: 'SI000005', formValues: {} },
            ]),
          },
        },
      } as unknown as BooksPrismaService;
      const createAuditLog = jest.fn().mockResolvedValue({});
      const core = {
        assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
        findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
        createAuditLog,
        numberingReferences: jest.fn().mockReturnValue({}),
      } as unknown as CoreLookupService;
      const moduleSettings = {
        getSalesInvoiceSettings: jest.fn().mockResolvedValue({
          allowTermsOverride: true,
          vatRegistered: true,
          allowManualDiscounts: true,
          maxLineDiscountPercent: 0,
        }),
      } as unknown as SalesInvoiceSettingsService;
      return {
        service: new SalesInvoiceService(prisma, core, moduleSettings),
        salesInvoiceCreate,
        persistenceUpdate,
        createAuditLog,
        numberedLookup: transactionClient.salesInvoice.findMany,
      };
    }

    const save = (service: SalesInvoiceService, status: string, transNo = '') =>
      service.create(user, {
        branchUnitId: 7,
        transactionNo: transNo,
        customerName: 'Acme Ltd.',
        invoiceDate: '2026-11-23',
        dueDate: '2026-11-23',
        grossAmount: 0,
        status,
        formValues: { vceCode: 'C-001', transNo },
      });

    it('uses the typed SI No for a manual series and blocks duplicates', async () => {
      const manual = setup({ inputMode: 'MANUAL' });
      await save(manual.service, 'Draft', 'SI000010');
      expect(manual.salesInvoiceCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ transactionNo: 'SI000010' }) });

      await expect(save(setup({ inputMode: 'MANUAL', numberTaken: true }).service, 'Draft', 'SI000010')).rejects.toThrow(
        'SI No SI000010 is already used in this branch.',
      );
      await expect(save(setup({ inputMode: 'MANUAL' }).service, 'Draft', '')).rejects.toThrow(
        'Enter the SI No; the Sales Invoice series is set to manual numbering.',
      );
    });

    it('issues the official number from the configured series on direct posting and audits it', async () => {
      const { service, salesInvoiceCreate, createAuditLog } = setup();
      await save(service, 'Posted');
      expect(salesInvoiceCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ transactionNo: 'SI000001' }) });
      expect(createAuditLog).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'NUMBER_ISSUED' }) });
    });

    describe('SI number order = date order', () => {
      const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

      it('blocks direct posting dated before the last numbered SI', async () => {
        const { service, salesInvoiceCreate } = setup({ numbered: [{ id: 4n, transactionNo: 'SI000004', invoiceDate: day('2026-11-24') }] });
        await expect(save(service, 'Posted')).rejects.toThrow('SI date cannot be earlier than the last posted Sales Invoice SI000004 (2026-11-24).');
        expect(salesInvoiceCreate).not.toHaveBeenCalled();
      });

      it('blocks approving (status Posted) a backdated temporary-number SI', async () => {
        const { service, persistenceUpdate } = setup({
          existing: { transactionNo: 'SI-TMP-000003', status: 'Draft', approvedAt: null as unknown as Date },
          numbered: [{ id: 4n, transactionNo: 'SI000004', invoiceDate: day('2026-11-24') }],
        });
        await expect(service.updateStatus(user, '21', 'Posted')).rejects.toThrow(
          'SI date cannot be earlier than the last posted Sales Invoice SI000004 (2026-11-24).',
        );
        expect(persistenceUpdate).not.toHaveBeenCalled();
      });

      it('allows posting on the same date as the last numbered SI', async () => {
        const { service, salesInvoiceCreate } = setup({ numbered: [{ id: 4n, transactionNo: 'SI000004', invoiceDate: day('2026-11-23') }] });
        await save(service, 'Posted');
        expect(salesInvoiceCreate).toHaveBeenCalled();
      });

      const edit = (service: SalesInvoiceService, invoiceDate: string) =>
        service.update(user, '21', {
          branchUnitId: 7,
          transactionNo: 'SI000001',
          customerName: 'Acme Ltd.',
          invoiceDate,
          dueDate: invoiceDate,
          grossAmount: 0,
          status: 'Posted',
          formValues: { vceCode: 'C-001', transNo: 'SI000001' },
        });

      it('keeps an edited numbered SI between the dates of its neighbor numbers', async () => {
        const { service } = setup({ numbered: [{ id: 2n, transactionNo: 'SI000002', invoiceDate: day('2026-11-25') }] });
        await expect(edit(service, '2026-11-26')).rejects.toThrow('SI date must be on or before SI000002 (2026-11-25).');
      });

      it('does not re-check the date of an edited numbered SI when the date is unchanged', async () => {
        // The next number SI000002 is dated before this SI (a neighbor check would fail), but the date did not change.
        const { service, numberedLookup } = setup({ numbered: [{ id: 2n, transactionNo: 'SI000002', invoiceDate: day('2026-11-20') }] });
        await expect(edit(service, '2026-11-23')).resolves.toBeDefined();
        expect(numberedLookup).not.toHaveBeenCalledWith(
          expect.objectContaining({ where: expect.objectContaining({ status: { notIn: ['Draft', 'Active'] } }) }),
        );
      });
    });

    it('voids with a reason and blocks plain cancellation of an issued number', async () => {
      const { service, persistenceUpdate, createAuditLog } = setup();
      await expect(service.voidInvoice(user, '21', 'x')).rejects.toThrow('Enter a void reason of 3 to 500 characters.');
      await service.voidInvoice(user, '21', 'Wrong customer');
      expect(persistenceUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'Cancelled',
            formValues: expect.objectContaining({ void: expect.objectContaining({ reason: 'Wrong customer' }) }),
          }),
        }),
      );
      expect(createAuditLog).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'VOID' }) });
      await expect(service.updateStatus(user, '21', 'Cancelled')).rejects.toThrow('Void the Sales Invoice with a reason instead.');
    });

    it('blocks posting unbalanced accounting entries but allows a draft', async () => {
      const { service } = setup();
      const formValues = {
        vceCode: 'C-001',
        lineItems: [{ price: '1000', quantity: '1' }],
        accountEntries: [
          { accountCode: '1010103001', accountTitle: 'Accounts Receivable - Trade', debit: '1120.00', credit: '0.00' },
          { accountCode: '4010001001', accountTitle: 'Sales', debit: '0.00', credit: '1000.00' },
        ],
      };
      const submit = (status: string) =>
        service.create(user, {
          branchUnitId: 7,
          transactionNo: '',
          customerName: 'Acme Ltd.',
          invoiceDate: '2026-11-23',
          dueDate: '2026-11-23',
          grossAmount: 1000,
          status,
          formValues,
        });
      await expect(submit('Posted')).rejects.toThrow('Accounting entries are not balanced: debit 1120.00, credit 1000.00.');
      await expect(submit('Draft')).resolves.toBeDefined();
    });

    it('lists issued and voided numbers with gaps in the series', async () => {
      const { service } = setup();
      const register = await service.getNumberRegister(user, 7);
      expect(register.rows.map((row) => [row.transactionNo, row.status])).toEqual([
        ['SI000001', 'Issued'],
        ['SI000002', 'Voided'],
        ['SI000005', 'Issued'],
      ]);
      expect(register.rows[1].voidReason).toBe('Wrong customer');
      expect(register.gaps).toEqual(['SI000003', 'SI000004']);
    });
  });
});
