import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CustomizedReportsService } from './customized-reports.service';

type CustomizedReportsServiceInternals = {
  normalizeModuleCode: (moduleCode: string) => string;
  validateLayout: (layout: Record<string, unknown>) => void;
  mapPurchaseRequestData: (record: Parameters<CustomizedReportsService['mapPurchaseRequestData']>[0]) => Record<string, unknown>;
  mapPurchaseOrderData: (record: Parameters<CustomizedReportsService['mapPurchaseOrderData']>[0]) => Record<string, unknown>;
  getPettyCashReplenishmentPreview: (
    companyId: number,
    moduleCode: string,
    dto: { pettyCashReplenishmentId: string; branchUnitId: number },
  ) => Promise<{ data: Record<string, unknown> }>;
};

describe('CustomizedReportsService', () => {
  const service = new CustomizedReportsService({} as PrismaService) as unknown as CustomizedReportsServiceInternals;

  it('normalizes supported report module codes and rejects unsupported modules', () => {
    expect(service.normalizeModuleCode(' pr ')).toBe('PR');
    expect(service.normalizeModuleCode(' po ')).toBe('PO');
    expect(service.normalizeModuleCode(' apv ')).toBe('APV');
    expect(service.normalizeModuleCode(' pcr ')).toBe('PCR');
    expect(() => service.normalizeModuleCode('CV')).toThrow(BadRequestException);
  });

  it('returns an empty PCR layout on first load while preserving missing-layout errors for existing modules', async () => {
    const prisma = { customizedReportLayout: { findUnique: jest.fn().mockResolvedValue(null) } };
    const lookupService = new CustomizedReportsService(prisma as unknown as PrismaService) as unknown as {
      findLayout: CustomizedReportsService['findLayout'];
      authorizeRead: jest.Mock;
      resolveBranchUnitId: jest.Mock;
    };
    lookupService.authorizeRead = jest.fn().mockResolvedValue(2);
    lookupService.resolveBranchUnitId = jest.fn().mockResolvedValue(3);
    const user = {} as Parameters<CustomizedReportsService['findLayout']>[0];

    await expect(lookupService.findLayout(user, 'PCR', 3)).resolves.toEqual({ report: null });
    await expect(lookupService.findLayout(user, 'PR', 3)).rejects.toThrow(NotFoundException);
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
          status: 'SAVED',
          currencyCode: 'PHP',
          company: { name: 'Company', address: null, tin: null, contactNumber: null, email: null, logoPublicUrl: null },
          details: [
            {
              pettyCashDate: new Date('2026-09-30T00:00:00.000Z'),
              pettyCashNo: 'PCV-7',
              supplierNameSnapshot: 'Supplier',
              disbursementType: 'Transport',
              particulars: 'Delivery',
              amount: new Prisma.Decimal(112),
              netAmount: new Prisma.Decimal(100),
              vatAmount: new Prisma.Decimal(12),
              ewtAmount: new Prisma.Decimal(2),
              disburseAmount: new Prisma.Decimal(110),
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
    const pcrService = new CustomizedReportsService(prisma as unknown as PrismaService) as unknown as CustomizedReportsServiceInternals;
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
          netAmount: new Prisma.Decimal(1008),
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
