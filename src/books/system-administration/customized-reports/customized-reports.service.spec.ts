import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CustomizedReportsService } from './customized-reports.service';

function createService(prisma: unknown = {}, core: unknown = {}) {
  const booksPrisma = (prisma && typeof prisma === 'object' && 'persistence' in prisma ? prisma : { persistence: prisma }) as BooksPrismaService;
  const coreLookup = (core ?? {}) as CoreLookupService;
  return new CustomizedReportsService(booksPrisma, coreLookup);
}

type CustomizedReportsServiceInternals = {
  normalizeModuleCode: (moduleCode: string) => string;
  validateLayout: (layout: Record<string, unknown>) => void;
  mapPurchaseRequestData: (record: Parameters<CustomizedReportsService['mapPurchaseRequestData']>[0]) => Record<string, unknown>;
  mapPurchaseOrderData: (record: Parameters<CustomizedReportsService['mapPurchaseOrderData']>[0]) => Record<string, unknown>;
  mapPcfRfCountSheetData: (record: Record<string, unknown>) => Record<string, unknown>;
  getPettyCashReplenishmentPreview: (
    companyId: number,
    moduleCode: string,
    dto: { pettyCashReplenishmentId: string; branchUnitId: number },
  ) => Promise<{ data: Record<string, unknown> }>;
  getSalesQuotationPreview: (
    companyId: number,
    moduleCode: string,
    dto: { branchUnitId: number; salesQuotationData?: Record<string, unknown> },
  ) => Promise<{ moduleCode: string; data: Record<string, unknown> }>;
};

describe('CustomizedReportsService', () => {
  const service = createService() as unknown as CustomizedReportsServiceInternals;

  it('normalizes supported report module codes and rejects unsupported modules', () => {
    expect(service.normalizeModuleCode(' pr ')).toBe('PR');
    expect(service.normalizeModuleCode(' po ')).toBe('PO');
    expect(service.normalizeModuleCode(' apv ')).toBe('APV');
    expect(service.normalizeModuleCode(' cv ')).toBe('CV');
    expect(service.normalizeModuleCode(' pcr ')).toBe('PCR');
    expect(service.normalizeModuleCode(' sq ')).toBe('SQ');
    expect(service.normalizeModuleCode(' dv ')).toBe('DV');
    expect(service.normalizeModuleCode(' pccs ')).toBe('PCCS');
    expect(service.normalizeModuleCode(' rfcs ')).toBe('RFCS');
    expect(() => service.normalizeModuleCode('PRCS')).toThrow(BadRequestException);
    expect(() => service.normalizeModuleCode('unsupported')).toThrow(BadRequestException);
  });

  it('returns an empty PCR layout on first load while preserving missing-layout errors for existing modules', async () => {
    const prisma = { customizedReportLayout: { findUnique: jest.fn().mockResolvedValue(null) } };
    const lookupService = createService(prisma) as unknown as {
      findLayout: CustomizedReportsService['findLayout'];
      authorizeRead: jest.Mock;
      resolveBranchUnitId: jest.Mock;
    };
    lookupService.authorizeRead = jest.fn().mockResolvedValue(2);
    lookupService.resolveBranchUnitId = jest.fn().mockResolvedValue(3);
    const user = {} as Parameters<CustomizedReportsService['findLayout']>[0];

    await expect(lookupService.findLayout(user, 'PCR', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'SQ', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'PCV', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'PCCS', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'RFCS', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'PR', 3)).rejects.toThrow(NotFoundException);
  });

  it('uses the saved SQ branch layout with browser-local report data', async () => {
    const prisma = {
      customizedReportLayout: {
        findUnique: jest.fn().mockResolvedValue({
          id: 9n,
          companyId: 2,
          branchUnitId: 3,
          moduleCode: 'SQ',
          layout: { fields: [], lines: [] },
          version: 1,
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
          updatedAt: new Date('2026-10-01T00:00:00.000Z'),
        }),
      },
    };
    const sqService = createService(prisma) as unknown as CustomizedReportsServiceInternals & {
      resolveBranchUnitId: jest.Mock;
    };
    sqService.resolveBranchUnitId = jest.fn().mockResolvedValue(3);
    const data = { reportTitle: 'SALES QUOTATION', documentNo: 'SQ-9', items: [{ itemCode: 'A' }] };

    await expect(sqService.getSalesQuotationPreview(2, 'SQ', { branchUnitId: 3, salesQuotationData: data })).resolves.toEqual(
      expect.objectContaining({ moduleCode: 'SQ', data }),
    );
    expect(prisma.customizedReportLayout.findUnique).toHaveBeenCalledWith({
      where: { companyId_branchUnitId_moduleCode: { companyId: 2, branchUnitId: 3, moduleCode: 'SQ' } },
    });
    await expect(sqService.getSalesQuotationPreview(2, 'SQ', { branchUnitId: 3 })).rejects.toThrow(BadRequestException);
  });

  it('builds a PCR preview from its saved branch layout and voucher detail amounts', async () => {
    const prisma = {
      pettyCashReplenishment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 12n,
          branchUnitId: 3,
          transactionNo: 'PCR-12',
          documentDate: new Date('2026-10-01T00:00:00.000Z'),
          partyNameSnapshot: 'Custodian',
          accountTitleSnapshot: 'Petty Cash Fund',
          remarks: null,
          status: 'APPROVED',
          currencyCode: 'PHP',
          company: { name: 'Company', address: null, tin: null, contactNumber: null, email: null, logoPublicUrl: null },
          details: [
            {
              pettyCashDate: new Date('2026-09-30T00:00:00.000Z'),
              pettyCashNo: 'PCV-7',
              supplierNameSnapshot: 'Supplier',
              accountTitleSnapshot: 'Petty Cash Fund',
              disbursementTypeSnapshot: 'Transport',
              particulars: 'Delivery',
              grossAmount: new Prisma.Decimal(112),
              netOfVatAmount: new Prisma.Decimal(100),
              vatAmount: new Prisma.Decimal(12),
              atcAmount: new Prisma.Decimal(2),
              netPayableAmount: new Prisma.Decimal(110),
            },
          ],
        }),
      },
      customizedReportLayout: {
        findUnique: jest.fn().mockResolvedValue({
          id: 4n,
          companyId: 2,
          branchUnitId: 3,
          moduleCode: 'PCR',
          layout: { fields: [], lines: [] },
          version: 1,
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
          updatedAt: new Date('2026-10-01T00:00:00.000Z'),
        }),
      },
    };
    const pcrService = createService(prisma) as unknown as CustomizedReportsServiceInternals;
    const result = await pcrService.getPettyCashReplenishmentPreview(2, 'PCR', { pettyCashReplenishmentId: '12', branchUnitId: 3 });

    expect(prisma.customizedReportLayout.findUnique).toHaveBeenCalledWith({
      where: { companyId_branchUnitId_moduleCode: { companyId: 2, branchUnitId: 3, moduleCode: 'PCR' } },
    });
    expect(result.data).toEqual(
      expect.objectContaining({
        documentNo: 'PCR-12',
        custodianName: 'Custodian',
        grossAmount: 112,
        netAmount: 100,
        vatAmount: 12,
        ewtAmount: 2,
        replenishmentAmount: 110,
      }),
    );
    expect(result.data.items).toEqual([expect.objectContaining({ pcvNo: 'PCV-7', particulars: 'Delivery', grossAmount: 112 })]);
  });

  it('loads PCV preview rows from the voucher and its branch layout', async () => {
    const findVoucher = jest.fn().mockResolvedValue({
      id: 9n,
      branchUnitId: 3,
      transactionNo: 'PCV-9',
      documentDate: new Date('2026-10-01T00:00:00.000Z'),
      status: 'APPROVED',
      projectNameSnapshot: 'Project',
      projectCodeSnapshot: null,
      partyNameSnapshot: 'Claimant',
      responsibilityCenterSnapshot: 'Finance',
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      remarks: 'Site visit',
      company: { name: 'Company', address: null, tin: null, contactNumber: null, email: null, logoPublicUrl: null },
      details: [
        {
          lineNumber: 1,
          date: new Date('2026-10-01T00:00:00.000Z'),
          partyNameSnapshot: 'Supplier',
          accountTitleSnapshot: 'Petty Cash Fund',
          particulars: 'Transport',
          grossAmount: new Prisma.Decimal(112),
          vatTypeTax: { taxCode: 'VAT' },
          vatPercent: new Prisma.Decimal(12),
          vatAmount: new Prisma.Decimal(12),
          atcTax: { officialAtcCode: 'EWT', taxCode: 'EWT' },
          atcRate: new Prisma.Decimal(2),
          atcAmount: new Prisma.Decimal(2),
          netOfVatAmount: new Prisma.Decimal(100),
          netPayableAmount: new Prisma.Decimal(110),
        },
      ],
    });
    const findLayout = jest.fn().mockResolvedValue({
      id: 4n,
      companyId: 2,
      branchUnitId: 3,
      moduleCode: 'PCV',
      layout: { fields: [], lines: [] },
      version: 1,
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
      updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    });
    const reportService = createService({
      pettyCashVoucher: { findFirst: findVoucher },
      customizedReportLayout: { findUnique: findLayout },
    });
    const internals = reportService as unknown as { authorizeRead: jest.Mock };
    internals.authorizeRead = jest.fn().mockResolvedValue(2);

    const result = await reportService.getPreview({} as AuthUser, 'pcv', { pettyCashVoucherId: '9', branchUnitId: 3 });

    expect(findVoucher).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 9n, companyId: 2, deletedAt: null } }));
    expect(findLayout).toHaveBeenCalledWith({ where: { companyId_branchUnitId_moduleCode: { companyId: 2, branchUnitId: 3, moduleCode: 'PCV' } } });
    expect(result.data).toEqual(
      expect.objectContaining({
        documentNo: 'PCV-9',
        partyName: 'Claimant',
        pettyCashFund: 'Petty Cash Fund',
        grossAmount: 112,
        vatAmount: 12,
        ewtAmount: 2,
        netAmount: 110,
      }),
    );
    expect(result.data.items).toEqual([expect.objectContaining({ supplierName: 'Supplier', particulars: 'Transport', netOfVat: 100 })]);
  });

  it('upserts a DV layout under the active company and selected branch', async () => {
    const upsert = jest.fn().mockResolvedValue({
      id: 12n,
      companyId: 7,
      branchUnitId: 3,
      moduleCode: 'DV',
      layout: { fields: [], lines: [] },
      version: 1,
      createdAt: new Date('2026-10-05T00:00:00.000Z'),
      updatedAt: new Date('2026-10-05T00:00:00.000Z'),
    });
    const reportService = createService({ customizedReportLayout: { upsert } });
    const internals = reportService as unknown as { authorizeWrite: jest.Mock; resolveBranchUnitId: jest.Mock };
    internals.authorizeWrite = jest.fn().mockResolvedValue(7);
    internals.resolveBranchUnitId = jest.fn().mockResolvedValue(3);
    const layout = { fields: [], lines: [] };

    const result = await reportService.saveLayout({} as AuthUser, ' dv ', { branchUnitId: 3, layout });

    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId_branchUnitId_moduleCode: { companyId: 7, branchUnitId: 3, moduleCode: 'DV' } },
        create: expect.objectContaining({ companyId: 7, branchUnitId: 3, moduleCode: 'DV', layout }),
        update: { layout, version: { increment: 1 } },
      }),
    );
    expect(result.report).toEqual(expect.objectContaining({ moduleCode: 'DV', branchUnitId: 3, layout }));
  });

  it('loads a DV preview from the voucher and its branch-specific saved layout', async () => {
    const findVoucher = jest.fn().mockResolvedValue({
      id: 42n,
      companyId: 7,
      branchUnitId: 3,
      company: { name: 'Test Company', address: null, tin: null, contactNumber: null, website: null, logoPublicUrl: null },
      party: { classification: 'NON_INDIVIDUAL', partyName: 'Party YEY!', tradeName: null },
      details: [
        {
          lineNumber: 1,
          disbursementTypeSnapshot: 'Supplier Payment',
          accountCodeSnapshot: '100',
          accountTitleSnapshot: 'Cash',
          particulars: 'Payment',
          responsibilityCenterSnapshot: null,
          partyNameSnapshot: null,
          debit: new Prisma.Decimal(150),
          credit: new Prisma.Decimal(0),
        },
      ],
      paymentDetails: { checkNo: 'CHK-1', bankName: 'Test Bank' },
      transactionNo: 'DV-42',
      temporaryTransactionNo: null,
      documentDate: new Date('2026-10-05T00:00:00.000Z'),
      status: 'DRAFT',
      partyNameSnapshot: 'testing lang',
      referenceModule: null,
      voucherReferenceNoSnapshot: null,
      invoiceReferenceNoSnapshot: null,
      paymentMethod: 'CHECK',
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      projectNameSnapshot: null,
      preparedBy: 'Test User',
      remarks: null,
    });
    const findLayout = jest.fn().mockResolvedValue({
      id: 12n,
      companyId: 7,
      branchUnitId: 3,
      moduleCode: 'DV',
      layout: { fields: [], lines: [] },
      version: 1,
      createdAt: new Date('2026-10-05T00:00:00.000Z'),
      updatedAt: new Date('2026-10-05T00:00:00.000Z'),
    });
    const reportService = createService({
      disbursementVoucher: { findFirst: findVoucher },
      customizedReportLayout: { findUnique: findLayout },
    });
    const internals = reportService as unknown as { authorizeRead: jest.Mock; resolveBranchUnitId: jest.Mock };
    internals.authorizeRead = jest.fn().mockResolvedValue(7);
    internals.resolveBranchUnitId = jest.fn().mockResolvedValue(3);

    const result = await reportService.getPreview({} as AuthUser, 'dv', { disbursementVoucherId: '42', branchUnitId: 3 });

    expect(findVoucher).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 42n, companyId: 7, deletedAt: null } }));
    expect(findLayout).toHaveBeenCalledWith({ where: { companyId_branchUnitId_moduleCode: { companyId: 7, branchUnitId: 3, moduleCode: 'DV' } } });
    expect(result).toEqual(
      expect.objectContaining({
        moduleCode: 'DV',
        data: expect.objectContaining({ documentNo: 'DV-42', partyName: 'Party YEY!', totalDebit: '150.00', checkDmNo: 'CHK-1' }),
      }),
    );
  });

  it('binds the PCF/RF Count Sheet header to fund type, custodian and responsibility center, not the removed fund fields', () => {
    const data = service.mapPcfRfCountSheetData({
      company: { name: 'Acme', baseCurrencyCode: 'PHP' },
      fundType: 'REVOLVING_FUND',
      sheetNo: 'RFCS000003',
      countDate: new Date('2026-11-22T00:00:00.000Z'),
      countTime: '14:00',
      custodianCodeSnapshot: 'EMP-0012',
      custodianNameSnapshot: 'Ana Custodian',
      responsibilityCenterSnapshot: 'Administration',
      responsibilityCenterCodeSnapshot: 'RC-ADM',
      remarks: null,
      totalCashOnHand: 100,
      totalUnreleasedChecks: 0,
      totalCashAndChecks: 100,
      totalOutstandingPcvs: 0,
      actualPettyCashOnHand: 100,
      authorizedFundAmount: 100,
      overShortAmount: 0,
      preparedByName: 'Bea',
      approvedByName: '',
      status: 'APPROVED',
      denominations: [],
      checks: [],
      vouchers: [],
    });

    expect(data).toMatchObject({
      reportTitle: 'REVOLVING FUND COUNT SHEET',
      fundTypeLabel: 'Revolving Fund',
      documentNo: 'RFCS000003',
      custodianName: 'Ana Custodian',
      custodianCode: 'EMP-0012',
      responsibilityCenter: 'Administration',
      responsibilityCenterCode: 'RC-ADM',
    });
    for (const removed of ['fundCode', 'pettyCashFundName', 'location', 'countedBy']) expect(data).not.toHaveProperty(removed);
  });

  it('requires the layout fields needed to render a customized report', () => {
    expect(() => service.validateLayout({ fields: [], lines: [] })).not.toThrow();
    expect(() => service.validateLayout({ fields: [] })).toThrow(BadRequestException);
  });

  it('maps Purchase Request entries into preview rows and calculates the total', () => {
    const result = service.mapPurchaseRequestData({
      transNo: 'PR-0001',
      prDate: new Date('2026-09-21T00:00:00.000Z'),
      partyCodeSnapshot: 'SUP-001',
      partyNameSnapshot: 'Supplier A',
      vendorAddress: 'Main Street',
      projectCodeSnapshot: null,
      projectNameSnapshot: null,
      purchaseType: 'GOODS',
      forDepartment: 'Corporate Office',
      remarks: null,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      branchUnit: { name: 'Main Branch' },
      company: { name: 'Gr8Books', address: null, contactNumber: null, tin: null, logoPublicUrl: null },
      entries: [
        {
          itemCode: 'ITEM-001',
          barcode: '123',
          description: 'Office supplies',
          uom: 'BOX',
          qty: new Prisma.Decimal(2),
          cost: new Prisma.Decimal(150),
          responsibilityCenterName: null,
          responsibilityCenter: { name: 'Finance' },
        },
      ],
    });

    expect(result.totalAmount).toBe(300);
    expect(result.items).toEqual([
      expect.objectContaining({
        itemCode: 'ITEM-001',
        particulars: 'Office supplies',
        costCenter: 'Finance',
        qty: 2,
        unitCost: 150,
        amount: 300,
      }),
    ]);
  });

  it('maps Purchase Order entries into preview rows and calculates report totals', () => {
    const result = service.mapPurchaseOrderData({
      transNo: 'PO-0001',
      poDate: new Date('2026-09-22T00:00:00.000Z'),
      dateNeeded: new Date('2026-09-30T00:00:00.000Z'),
      partyCodeSnapshot: 'SUP-001',
      partyNameSnapshot: 'Supplier A',
      addressSnapshot: 'Main Street',
      contactNoSnapshot: '555-0100',
      contactPersonSnapshot: 'Jane Doe',
      projectCodeSnapshot: 'PROJECT-1',
      projectNameSnapshot: 'Head Office',
      termNameSnapshot: 'Net 30',
      purchaseType: ['Goods'],
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      remarks: 'Deliver to receiving',
      branchUnit: { name: 'Main Branch' },
      company: { name: 'Gr8Books', address: null, contactNumber: null, tin: null, logoPublicUrl: null },
      purchaseRequest: { transNo: 'PR-0001' },
      entries: [
        {
          itemCode: 'ITEM-001',
          barcode: '123',
          description: 'Office chair',
          uom: 'PC',
          poQty: new Prisma.Decimal(2),
          price: new Prisma.Decimal(500),
          grossAmount: new Prisma.Decimal(1000),
          discountAmount: new Prisma.Decimal(100),
          vatAmount: new Prisma.Decimal(108),
          netOfVatAmount: new Prisma.Decimal(1008),
          prNoSnapshot: 'PR-0001',
          canvassNoSnapshot: 'CF-0001',
          responsibilityCenterName: null,
          responsibilityCenter: { name: 'Administration' },
        },
      ],
    });

    expect(result).toEqual(
      expect.objectContaining({
        reportTitle: 'PURCHASE ORDER',
        documentNo: 'PO-0001',
        deliveryDate: '2026-09-30',
        termsOfPayment: 'Net 30',
        totalAmount: 1008,
        totalGrossAmount: 1000,
        totalVatAmount: 108,
      }),
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        itemCode: 'ITEM-001',
        particulars: 'Office chair',
        costCenter: 'Administration',
        quantity: 2,
        unitCost: 500,
        amount: 1008,
      }),
    ]);
  });
});
