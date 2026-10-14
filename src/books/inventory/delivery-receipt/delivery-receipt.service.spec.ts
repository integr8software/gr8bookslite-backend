import { Prisma } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../prisma/prisma.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { DeliveryReceiptService } from './delivery-receipt.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('DeliveryReceiptService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('DR-TMP-000001');
  });

  it('creates a draft receipt with a generated number and maps its persisted form values', async () => {
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 31n, ...data }));
    const tx = { deliveryReceipt: { create } };
    const prisma = {
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 4 }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const approvalManagement = {
      resolveDeliveryReceiptSubmissionStatus: jest.fn().mockResolvedValue('Draft'),
    } as unknown as ApprovalManagementService;
    const service = new DeliveryReceiptService(prisma, approvalManagement);

    const result = await service.create(user, {
      branchUnitId: 4,
      customerName: '  Acme Trading  ',
      documentDate: '2026-10-08',
      deliveryDate: '2026-10-09',
      totalQuantity: 12,
      formValues: { referenceNo: 'REF-8' },
    });

    expect(generateTemporaryNumber).toHaveBeenCalledWith(tx, { branchUnitId: 4, companyId: 12, moduleCode: 'DR' });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchUnitId: 4,
        companyId: 12,
        createdByUserId: 9,
        customerName: 'Acme Trading',
        status: 'Draft',
        temporaryId: 'DR-TMP-000001',
        transactionNo: 'DR-TMP-000001',
        formValues: { referenceNo: 'REF-8', status: 'Draft', transactionNo: 'DR-TMP-000001' },
      }),
    });
    const persistedData = create.mock.calls[0][0].data;
    expect(persistedData.totalQuantity).toEqual(new Prisma.Decimal(12));
    expect(result.receipt).toMatchObject({
      id: '31',
      customerName: 'Acme Trading',
      deliveryDate: '2026-10-09',
      documentDate: '2026-10-08',
      status: 'Draft',
      transactionNo: 'DR-TMP-000001',
      totalQuantity: 12,
    });
    expect(result.receipt.formValues).toMatchObject({
      referenceNo: 'REF-8',
      status: 'Draft',
      transactionNo: 'DR-TMP-000001',
      vceName: 'Acme Trading',
      currency: 'PHP',
      exchangeRate: '1',
    });
  });
});
