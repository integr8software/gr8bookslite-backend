import { Prisma } from '@prisma/client';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../prisma/prisma.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SalesOrderService } from './sales-order.service';

jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('SalesOrderService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('SO-TMP-000001');
  });

  it('creates the order in the resolved approval state and maps it to the client contract', async () => {
    const createdOrder = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { items: [{ itemCode: 'ITM-1' }] },
      grossAmount: new Prisma.Decimal(12500),
      orderDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'DRAFT',
      temporaryId: 'SO-TMP-000001',
      transactionNo: 'SO-TMP-000001',
    };
    const create = jest.fn().mockResolvedValue(createdOrder);
    const update = jest.fn().mockResolvedValue({ ...createdOrder, status: 'FOR_APPROVAL' });
    const tx = { salesOrder: { create, update } };
    const prisma = {
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 4 }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const resolveSubmissionStatus = jest.fn().mockResolvedValue('FOR_APPROVAL');
    const approvalManagement = { resolveSalesOrderSubmissionStatus: resolveSubmissionStatus } as unknown as ApprovalManagementService;
    const service = new SalesOrderService(prisma, approvalManagement);

    const result = await service.create(user, {
      branchUnitId: 4,
      customerName: '  Acme Trading  ',
      orderDate: '2026-10-08',
      grossAmount: 12500,
      formValues: { items: [{ itemCode: 'ITM-1' }] },
    });

    expect(generateTemporaryNumber).toHaveBeenCalledWith(tx, { branchUnitId: 4, companyId: 12, moduleCode: 'SO' });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchUnitId: 4,
        companyId: 12,
        customerName: 'Acme Trading',
        grossAmount: new Prisma.Decimal(12500),
        status: 'DRAFT',
        temporaryId: 'SO-TMP-000001',
        transactionNo: 'SO-TMP-000001',
      }),
    });
    expect(resolveSubmissionStatus).toHaveBeenCalledWith(tx, createdOrder);
    expect(update).toHaveBeenCalledWith({ where: { id: 31n }, data: { status: 'FOR_APPROVAL' } });
    expect(result.order).toMatchObject({
      id: '31',
      partyName: 'Acme Trading',
      transNo: 'SO-TMP-000001',
      status: 'For Approval',
      items: [{ itemCode: 'ITM-1' }],
    });
  });
});
