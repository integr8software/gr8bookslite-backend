import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { describe, expect, it, jest } from '@jest/globals';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { TransactionNumberSequencesService } from './transaction-number-sequences.service';

describe('TransactionNumberSequencesService', () => {
  it.each([
    ['CATM', 'Cash Advance Types'],
    ['CA', 'Cash Advance'],
    ['PM', 'Parties'],
  ])('rejects branch-specific numbering for %s', async (moduleCode, moduleName) => {
    const core = {
      findFirstModule: jest.fn<() => Promise<{ id: number; code: string; name: string }>>().mockResolvedValue({
        id: 20,
        code: moduleCode,
        name: moduleName,
      }),
      findManyCompanyUnits: jest.fn<() => Promise<Array<{ id: number }>>>().mockResolvedValue([{ id: 1 }]),
    };
    const service = new TransactionNumberSequencesService({ persistence: {} } as any, core as any);
    const user = { companyId: 7, id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;
    const dto = {
      branchUnitIds: [1],
      currentNumber: 1,
      inputMode: 'Auto',
      moduleCode,
      moduleName,
      padding: 6,
      prefix: moduleCode,
      scope: 'branch',
      startingNumber: 1,
      status: 'Active',
    } as const;
    await expect(service.update(user, 20, { ...dto, branchUnitIds: [1] })).rejects.toThrow('all branches');
    await expect(service.validateStartingNumber(user, 20, { ...dto, branchUnitIds: [1] })).rejects.toThrow('all branches');
  });

  it('checks existing Cash Advance Type codes when validating a starting number', async () => {
    const count = jest.fn<(args: { where: Record<string, unknown> }) => Promise<number>>().mockResolvedValue(1);
    const service = new TransactionNumberSequencesService(...booksPersistence({ cashAdvanceType: { count } }));
    const counter = service as unknown as {
      countIssuedNumber: (client: unknown, companyId: number, moduleCode: string, branchUnitIds: number[], candidate: string) => Promise<number>;
    };
    await expect(counter.countIssuedNumber({ cashAdvanceType: { count } }, 3, 'CATM', [9], 'CATM000001')).resolves.toBe(1);
    expect(count).toHaveBeenCalledWith({ where: { companyId: 3, code: 'CATM000001' } });
  });
  it('creates a missing receipt setup when previewing its temporary number', async () => {
    const branch = { id: 1 };
    const sequence = {
      branchUnitId: branch.id,
      currentNumber: 1,
      id: 4,
      inputMode: 'AUTO',
      moduleId: 42,
      padding: 6,
      prefix: 'CR',
      startingNumber: 1,
      status: 'ACTIVE',
      suffix: '',
      temporaryCurrentNumber: 1,
    };
    const createMany = jest.fn<() => Promise<{ count: number }>>().mockResolvedValue({ count: 1 });
    const updateMany = jest.fn();
    const tx = {
      $executeRaw: jest.fn<() => Promise<number>>().mockResolvedValue(0),
      transactionNumberSequence: {
        count: jest.fn<() => Promise<number>>().mockResolvedValue(0),
        createMany,
        findFirst: jest.fn<() => Promise<null>>().mockResolvedValue(null),
        findMany: jest.fn<() => Promise<(typeof sequence)[]>>().mockResolvedValue([sequence]),
        findUnique: jest.fn<() => Promise<typeof sequence>>().mockResolvedValue(sequence),
        updateMany,
      },
    };
    const prisma = {
      $transaction: (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
    };
    const references = {
      branch: jest.fn<() => Promise<typeof branch>>().mockResolvedValue(branch),
      module: jest.fn<() => Promise<{ id: number }>>().mockResolvedValue({ id: 42 }),
      units: jest.fn<() => Promise<(typeof branch)[]>>().mockResolvedValue([branch]),
    };
    const core = {
      findFirstModule: jest.fn<() => Promise<{ code: string }>>().mockResolvedValue({ code: 'CR' }),
      numberingReferences: () => references,
    };
    const service = new TransactionNumberSequencesService({ persistence: prisma } as any, core as any);
    const user = { companyId: 7, id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;

    await expect(service.previewTemporary(user, 42, branch.id)).resolves.toEqual({ temporaryId: 'CRTMP-000001' });
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(updateMany).not.toHaveBeenCalled();
  });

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
    } as any;
    const service = new TransactionNumberSequencesService(...booksPersistence(prisma));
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

  it.each([
    ['CR', 'collectionReceipt', 'transactionNo'],
    ['PDCW', 'postDatedCheckRegistry', 'registryNo'],
  ])('checks issued %s numbers of the branch before allowing a reset', async (moduleCode, delegate, numberField) => {
    const count = jest.fn<(args: { where: Record<string, unknown> }) => Promise<number>>().mockResolvedValue(1);
    const prisma = { [delegate]: { count } } as any;
    const service = new TransactionNumberSequencesService(...booksPersistence(prisma));

    const serviceWithCounter = service as unknown as {
      countIssuedNumber: (client: any, companyId: number, moduleCode: string, branchUnitIds: number[], candidate: string) => Promise<number>;
    };
    const candidate = `${moduleCode}-000001`;
    await expect(serviceWithCounter.countIssuedNumber(prisma, 7, moduleCode, [3], candidate)).resolves.toBe(1);
    expect(count).toHaveBeenCalledWith({ where: { branchUnitId: { in: [3] }, companyId: 7, [numberField]: candidate } });
  });

  it('preserves the highest temporary counter when updating a shared receipt setup', async () => {
    const branches = [{ id: 3 }, { id: 4 }];
    const sequences = branches.map((branch, index) => ({
      branchUnitId: branch.id,
      currentNumber: index + 2,
      id: index + 1,
      inputMode: 'AUTO',
      moduleId: 10,
      padding: 6,
      prefix: 'CR',
      startingNumber: 1,
      status: 'ACTIVE',
      suffix: '',
      temporaryCurrentNumber: index === 0 ? 5 : 8,
    }));
    const upsert = jest.fn<(args: unknown) => Promise<unknown>>().mockResolvedValue({});
    const tx = {
      $executeRaw: jest.fn<() => Promise<number>>().mockResolvedValue(0),
      transactionNumberSequence: {
        deleteMany: jest.fn<() => Promise<unknown>>().mockResolvedValue({ count: 0 }),
        findMany: jest.fn<() => Promise<typeof sequences>>().mockResolvedValue(sequences),
        upsert,
      },
    };
    const prisma = {
      $transaction: (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
      collectionReceipt: { count: jest.fn<() => Promise<number>>().mockResolvedValue(0) },
      transactionNumberSequence: { findMany: jest.fn<() => Promise<typeof sequences>>().mockResolvedValue(sequences) },
    };
    const core = {
      findFirstModule: jest
        .fn<() => Promise<{ code: string; id: number; name: string }>>()
        .mockResolvedValue({ code: 'CR', id: 10, name: 'Collection Receipt' }),
      findManyCompanyUnits: jest.fn<() => Promise<typeof branches>>().mockResolvedValue(branches),
      units: jest.fn<() => Promise<typeof branches>>().mockResolvedValue(branches),
    };
    const service = new TransactionNumberSequencesService({ persistence: prisma } as any, core as any);
    const user = { companyId: 7, id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;

    await service.update(user, 10, {
      branchUnitIds: [3, 4],
      currentNumber: 3,
      inputMode: 'Auto',
      moduleCode: 'CR',
      moduleName: 'Collection Receipt',
      padding: 6,
      prefix: 'CR',
      scope: 'all',
      startingNumber: 1,
      status: 'Active',
    });

    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ temporaryCurrentNumber: 8 }) }));
  });
});
