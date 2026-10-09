import { Prisma } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../prisma/prisma.service';
import { SalesInvoiceService } from './sales-invoice.service';

describe('SalesInvoiceService', () => {
  it('creates an invoice and its audit event atomically using normalized header values', async () => {
    const now = new Date('2026-10-05T00:00:00.000Z');
    const createdRecord = {
      id: 21n,
      transactionNo: 'SI-000021',
      customerName: 'Acme Ltd.',
      invoiceDate: now,
      dueDate: now,
      grossAmount: new Prisma.Decimal(1250),
      status: 'Draft',
      formValues: { remarks: 'Test' },
      attachments: [],
      createdAt: now,
      updatedAt: now,
    };
    const salesInvoiceCreate = jest.fn().mockResolvedValue(createdRecord);
    const auditLogCreate = jest.fn().mockResolvedValue({});
    const transactionClient = {
      salesInvoice: { create: salesInvoiceCreate },
      auditLog: { create: auditLogCreate },
    };
    const transaction = jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient));
    const prisma = {
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 7 }) },
      $transaction: transaction,
    } as unknown as PrismaService;
    const service = new SalesInvoiceService(prisma);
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
        transactionNo: 'SI-000021',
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
    expect(result).toMatchObject({ message: 'Sales invoice created.', invoice: { id: '21', transactionNo: 'SI-000021' } });
  });
});
