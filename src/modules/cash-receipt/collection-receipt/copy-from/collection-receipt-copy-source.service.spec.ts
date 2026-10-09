import { BillingInvoiceStatus, BillingStatus, BillingStatementStatus } from '@prisma/client';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../../prisma/prisma.service';
import { CollectionReceiptCopySourceService } from './collection-receipt-copy-source.service';

describe('CollectionReceiptCopySourceService', () => {
  it.each([
    ['billing', [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL, BillingStatus.POSTED]],
    ['billing-invoice', [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.POSTED]],
    ['billing-statement', [BillingStatementStatus.DRAFT, BillingStatementStatus.FOR_APPROVAL, BillingStatementStatus.POSTED]],
  ] as const)('includes draft, for-approval, and posted %s records as copy candidates', async (source, expectedStatuses) => {
    const findMany = jest.fn().mockResolvedValue([]);
    const model = { count: jest.fn().mockResolvedValue(0), findMany };
    const prisma = {
      billing: model,
      billingInvoice: model,
      billingStatement: model,
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
    } as unknown as PrismaService;
    const service = new CollectionReceiptCopySourceService(prisma);
    const user = {
      companyId: 1,
      id: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    await service.findCandidates(user, { source });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: expectedStatuses } }),
      }),
    );
  });

  it('includes approved sales invoices as collection receipt copy candidates', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      salesInvoice: { count: jest.fn().mockResolvedValue(0), findMany },
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
    } as unknown as PrismaService;
    const service = new CollectionReceiptCopySourceService(prisma);
    const user = {
      companyId: 1,
      id: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    await service.findCandidates(user, { source: 'sales-invoice' });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'Approved' }),
      }),
    );
  });
});
