import { describe, expect, it, jest } from '@jest/globals';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { PrismaService } from '../../../prisma/prisma.service';
import { TransactionNumberSequencesService } from './transaction-number-sequences.service';

describe('TransactionNumberSequencesService', () => {
  it('reports a configured starting number as unavailable when a PO already uses it', async () => {
    const moduleFindFirst = jest.fn<() => Promise<{ code: string }>>().mockResolvedValue({ code: 'PO' });
    const branchFindMany = jest.fn<() => Promise<Array<{ id: number }>>>().mockResolvedValue([{ id: 1 }]);
    const purchaseOrderCount = jest.fn<() => Promise<number>>().mockResolvedValue(1);
    const prisma = {
      module: {
        findFirst: moduleFindFirst,
      },
      companyUnit: {
        findMany: branchFindMany,
      },
      purchaseOrder: {
        count: purchaseOrderCount,
      },
    } as unknown as PrismaService;
    const service = new TransactionNumberSequencesService(prisma);
    const user = { companyId: 7, id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;

    await expect(
      service.validateStartingNumber(user, 10, {
        branchUnitIds: [1],
        currentNumber: 1,
        inputMode: 'Auto',
        moduleCode: 'PO',
        moduleName: 'Purchase Order',
        padding: 7,
        prefix: 'PO-',
        scope: 'branch',
        startingNumber: 1,
        status: 'Active',
      }),
    ).resolves.toEqual({
      available: false,
      candidate: 'PO-0000001',
      message: 'Starting transaction number PO-0000001 already exists.',
    });
    expect(purchaseOrderCount).toHaveBeenCalled();
  });

  it('checks a Collection Receipt number before allowing a reset', async () => {
    const collectionReceiptCount = jest.fn<(args: { where: Record<string, unknown> }) => Promise<number>>().mockResolvedValue(1);
    const prisma = {
      collectionReceipt: { count: collectionReceiptCount },
    } as unknown as PrismaService;
    const service = new TransactionNumberSequencesService(prisma);

    const serviceWithCounter = service as unknown as {
      countIssuedNumber: (client: PrismaService, companyId: number, moduleCode: string, branchUnitIds: number[], candidate: string) => Promise<number>;
    };
    await expect(serviceWithCounter.countIssuedNumber(prisma, 7, 'CR', [3], 'CR-000001')).resolves.toBe(1);
    expect(collectionReceiptCount).toHaveBeenCalledWith({
      where: {
        branchUnitId: { in: [3] },
        companyId: 7,
        transactionNo: 'CR-000001',
      },
    });
  });
});
