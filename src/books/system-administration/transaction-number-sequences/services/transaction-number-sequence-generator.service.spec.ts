import { TransactionNumberInputMode, TransactionNumberStatus } from '#gr8neo/prisma/books';
import { generateTemporaryTransactionNumberForCompanyBranch } from './transaction-number-sequence-generator.service';

describe('generateTemporaryTransactionNumberForCompanyBranch', () => {
  it('persists the default module setup and generates a temporary number using its displayed prefix', async () => {
    const branch = { id: 5 };
    const sequence = {
      id: 9,
      branchUnitId: branch.id,
      moduleId: 3,
      currentNumber: 1,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: 'SO',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 1,
      module: { code: 'SO' },
    };
    const txMock = {
      companyUnit: {
        findFirst: jest.fn().mockResolvedValue(branch),
        findMany: jest.fn().mockResolvedValue([branch]),
      },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(sequence),
        findMany: jest.fn().mockResolvedValue([sequence]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const tx = txMock as unknown as Parameters<typeof generateTemporaryTransactionNumberForCompanyBranch>[0];

    const temporaryNumber = await generateTemporaryTransactionNumberForCompanyBranch(tx, {
      branchUnitId: branch.id,
      companyId: 1,
      moduleCode: 'SO',
    });

    expect(temporaryNumber).toBe('SOTMP-000001');
    expect(txMock.transactionNumberSequence.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          branchUnitId: branch.id,
          moduleId: sequence.moduleId,
          prefix: 'SO',
          startingNumber: 1,
          temporaryCurrentNumber: 1,
          padding: 6,
        }),
      ],
      skipDuplicates: true,
    });
  });
});
