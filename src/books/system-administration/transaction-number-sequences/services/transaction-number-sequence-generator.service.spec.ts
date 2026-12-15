import { TransactionNumberInputMode, TransactionNumberStatus } from '#gr8neo/prisma/books';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  generateTransactionNumberForCompanyBranch,
  pickRequestedTransactionNumber,
  resolveUnissuedTransactionNumber,
  suggestTemporaryTransactionNumberForCompanyBranch,
} from './transaction-number-sequence-generator.service';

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
      $executeRaw: jest.fn().mockResolvedValue(0),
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
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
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

describe('generateTransactionNumberForCompanyBranch', () => {
  it('skips seeded Cash Advance Type codes across the company', async () => {
    const branches = [{ id: 5 }, { id: 6 }];
    const sequence = {
      id: 9,
      branchUnitId: 5,
      moduleId: 3,
      currentNumber: 1,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: 'CATM',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 1,
      module: { code: 'CATM' },
    };
    const txMock = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      companyUnit: {
        findFirst: jest.fn().mockResolvedValue(branches[0]),
        findMany: jest.fn().mockResolvedValue(branches),
      },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: {
        findFirst: jest.fn().mockResolvedValue(sequence),
        findMany: jest.fn().mockResolvedValue([sequence, { ...sequence, id: 10, branchUnitId: 6 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const isIssued = jest.fn(async (code: string) => Number(code.slice('CATM'.length)) <= 15);
    const tx = txMock as unknown as Parameters<typeof generateTransactionNumberForCompanyBranch>[0];

    await expect(
      generateTransactionNumberForCompanyBranch(tx, {
        branchUnitId: 5,
        companyId: 1,
        moduleCode: 'CATM',
        isIssued,
      }),
    ).resolves.toMatchObject({ transactionNumber: 'CATM000016' });
    expect(txMock.transactionNumberSequence.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [9, 10] } },
      data: { currentNumber: 17 },
    });
  });

  it('skips an occupied actual number in branch scope while holding the sequence lock', async () => {
    const branch = { id: 5 };
    const sequence = {
      id: 9,
      branchUnitId: branch.id,
      moduleId: 3,
      currentNumber: 3,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: 'CR',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 7,
      module: { code: 'CR' },
    };
    const txMock = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      companyUnit: {
        findFirst: jest.fn().mockResolvedValue(branch),
        findMany: jest.fn().mockResolvedValue([branch, { id: 6 }]),
      },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: {
        findFirst: jest.fn().mockResolvedValue(sequence),
        findMany: jest.fn().mockResolvedValue([sequence]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const isIssued = jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const tx = txMock as unknown as Parameters<typeof generateTransactionNumberForCompanyBranch>[0];

    await expect(
      generateTransactionNumberForCompanyBranch(tx, {
        branchUnitId: branch.id,
        companyId: 1,
        isIssued,
        moduleCode: 'CR',
      }),
    ).resolves.toMatchObject({ transactionNumber: 'CR000004' });
    expect(isIssued).toHaveBeenCalledWith('CR000003', expect.objectContaining({ branchUnitId: 5, scope: 'branch' }));
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
    expect(txMock.transactionNumberSequence.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [sequence.id] } },
      data: { currentNumber: 5 },
    });
  });
});

describe('temporary number collision handling', () => {
  it('skips an existing temporary number in the selected branch', async () => {
    const branch = { id: 5 };
    const sequence = {
      id: 9,
      branchUnitId: branch.id,
      moduleId: 3,
      currentNumber: 1,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: 'CR',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 2,
      module: { code: 'CR' },
    };
    const txMock = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      companyUnit: {
        findFirst: jest.fn().mockResolvedValue(branch),
        findMany: jest.fn().mockResolvedValue([branch, { id: 6 }]),
      },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: {
        findFirst: jest.fn().mockResolvedValue(sequence),
        findMany: jest.fn().mockResolvedValue([sequence]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const isUsed = jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const tx = txMock as unknown as Parameters<typeof generateTemporaryTransactionNumberForCompanyBranch>[0];

    await expect(
      generateTemporaryTransactionNumberForCompanyBranch(tx, {
        branchUnitId: branch.id,
        companyId: 1,
        isUsed,
        moduleCode: 'CR',
      }),
    ).resolves.toBe('CRTMP-000003');
    expect(isUsed).toHaveBeenCalledWith('CRTMP-000002', expect.objectContaining({ branchUnitId: 5, scope: 'branch' }));
    expect(txMock.transactionNumberSequence.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [sequence.id] } },
      data: { temporaryCurrentNumber: 4 },
    });
  });
});

describe('suggestTemporaryTransactionNumberForCompanyBranch', () => {
  it.each(['CR', 'AR', 'OR', 'PVR'])('creates the default Auto setup for %s without consuming a number', async (moduleCode) => {
    const branch = { id: 5 };
    const sequence = {
      id: 9,
      branchUnitId: branch.id,
      moduleId: 3,
      currentNumber: 1,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: moduleCode,
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 1,
      module: { code: moduleCode },
    };
    const txMock = {
      $executeRaw: jest.fn().mockResolvedValue(0),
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
        updateMany: jest.fn(),
      },
    };
    const tx = txMock as unknown as Parameters<typeof suggestTemporaryTransactionNumberForCompanyBranch>[0];

    await expect(
      suggestTemporaryTransactionNumberForCompanyBranch(tx, {
        branchUnitId: branch.id,
        companyId: 1,
        createDefaultIfMissing: true,
        moduleCode,
      }),
    ).resolves.toBe(`${moduleCode}TMP-000001`);
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(1);
    expect(txMock.transactionNumberSequence.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ inputMode: TransactionNumberInputMode.AUTO, prefix: moduleCode })],
      skipDuplicates: true,
    });
    expect(txMock.transactionNumberSequence.updateMany).not.toHaveBeenCalled();
  });

  it('previews the shared counter without advancing it', async () => {
    const branches = [{ id: 5 }, { id: 6 }];
    const sequence = {
      id: 9,
      branchUnitId: 5,
      moduleId: 3,
      currentNumber: 1,
      inputMode: TransactionNumberInputMode.AUTO,
      padding: 6,
      prefix: 'CR',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 2,
      module: { code: 'CR' },
    };
    const txMock = {
      companyUnit: {
        findFirst: jest.fn().mockResolvedValue(branches[0]),
        findMany: jest.fn().mockResolvedValue(branches),
      },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: {
        findFirst: jest.fn().mockResolvedValue(sequence),
        findMany: jest.fn().mockResolvedValue([sequence, { ...sequence, id: 10, branchUnitId: 6, temporaryCurrentNumber: 4 }]),
        updateMany: jest.fn(),
      },
    };
    const tx = txMock as unknown as Parameters<typeof suggestTemporaryTransactionNumberForCompanyBranch>[0];

    await expect(
      suggestTemporaryTransactionNumberForCompanyBranch(tx, {
        branchUnitId: 5,
        companyId: 1,
        moduleCode: 'CR',
      }),
    ).resolves.toBe('CRTMP-000004');
    expect(txMock.transactionNumberSequence.updateMany).not.toHaveBeenCalled();
  });
});

describe('pickRequestedTransactionNumber', () => {
  it('skips blanks and the temporary ID, keeping the first typed number', () => {
    expect(pickRequestedTransactionNumber('CVTMP-000003', ' ', 'CVTMP-000003', ' CV-777 ', 'CV-888')).toBe('CV-777');
    expect(pickRequestedTransactionNumber('CVTMP-000003', null, 'CVTMP-000003')).toBeNull();
    expect(pickRequestedTransactionNumber('CVTMP-000003', 'CVTMP-000009', 'CV-1')).toBe('CV-1');
  });

  it('resolves a receipt number: a distinct typed number wins, a mirror or blank falls back to the transaction number', () => {
    expect(pickRequestedTransactionNumber('OR-000001', ' CUSTOMER-7 ') ?? 'OR-2026-000001').toBe('CUSTOMER-7');
    expect(pickRequestedTransactionNumber('OR-000001', ' OR-000001 ') ?? 'OR-2026-000001').toBe('OR-2026-000001');
    expect(pickRequestedTransactionNumber(null, '   ') ?? 'OR-2026-000001').toBe('OR-2026-000001');
  });
});

describe('resolveUnissuedTransactionNumber', () => {
  function createTx(inputMode: TransactionNumberInputMode) {
    const branch = { id: 5 };
    const sequence = {
      id: 9,
      branchUnitId: branch.id,
      moduleId: 3,
      currentNumber: 1,
      inputMode,
      padding: 6,
      prefix: 'CV',
      startingNumber: 1,
      status: TransactionNumberStatus.ACTIVE,
      suffix: '',
      temporaryCurrentNumber: 4,
      module: { code: 'CV' },
    };
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      companyUnit: { findFirst: jest.fn().mockResolvedValue(branch), findMany: jest.fn().mockResolvedValue([branch]) },
      module: { findFirst: jest.fn().mockResolvedValue({ id: sequence.moduleId }) },
      transactionNumberSequence: { findFirst: jest.fn().mockResolvedValue(sequence), findMany: jest.fn().mockResolvedValue([sequence]) },
    };
    return tx as unknown as Parameters<typeof resolveUnissuedTransactionNumber>[0];
  }
  const context = { branchUnitId: 5, companyId: 1, moduleCode: 'CV', temporaryTransactionNumber: 'CVTMP-000003' };

  it('keeps the temporary ID under AUTO even when a number is typed', async () => {
    await expect(
      resolveUnissuedTransactionNumber(createTx(TransactionNumberInputMode.AUTO), { ...context, requestedTransactionNumber: 'CV-777' }),
    ).resolves.toBe('CVTMP-000003');
  });

  it('stores the typed number under MANUAL and rejects a duplicate', async () => {
    const tx = createTx(TransactionNumberInputMode.MANUAL);
    await expect(resolveUnissuedTransactionNumber(tx, { ...context, requestedTransactionNumber: ' CV-777 ' })).resolves.toBe('CV-777');
    await expect(resolveUnissuedTransactionNumber(tx, { ...context, requestedTransactionNumber: '' })).resolves.toBe('CVTMP-000003');
    await expect(
      resolveUnissuedTransactionNumber(tx, { ...context, requestedTransactionNumber: 'CV-777', isIssued: jest.fn().mockResolvedValue(true) }),
    ).rejects.toThrow('Transaction number CV-777 has already been issued for CV.');
  });
});
