import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CustomizedReportsService } from './customized-reports.service';

type CustomizedReportsServiceInternals = {
  normalizeModuleCode: (moduleCode: string) => string;
  validateLayout: (layout: Record<string, unknown>) => void;
  mapPurchaseRequestData: (record: Parameters<CustomizedReportsService['mapPurchaseRequestData']>[0]) => Record<string, unknown>;
};

describe('CustomizedReportsService', () => {
  const service = new CustomizedReportsService({} as PrismaService) as unknown as CustomizedReportsServiceInternals;

  it('normalizes the supported Purchase Request module code and rejects unsupported modules', () => {
    expect(service.normalizeModuleCode(' pr ')).toBe('PR');
    expect(() => service.normalizeModuleCode('APV')).toThrow(BadRequestException);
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
});
