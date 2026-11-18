import { mapModuleTransactionNumberSetup } from './transaction-number-sequence.mapper';

describe('mapModuleTransactionNumberSetup', () => {
  const module = { id: 4, code: 'PO', name: 'Purchase Order' };

  it('returns module defaults when no branch sequences are configured', () => {
    expect(mapModuleTransactionNumberSetup({ activeBranchIds: [10, 20], branchScoped: true, module, sequences: [] })).toEqual({
      id: 4,
      moduleId: 4,
      moduleCode: 'PO',
      moduleName: 'Purchase Order',
      branchScoped: true,
      inputMode: 'Auto',
      prefix: 'PO',
      suffix: '',
      padding: 6,
      startingNumber: 1,
      currentNumber: 1,
      temporaryCurrentNumber: 1,
      scope: 'all',
      branchUnitId: null,
      branchUnitIds: [],
      status: 'Active',
    });
  });

  it('reports when a module cannot use branch-specific numbering', () => {
    const result = mapModuleTransactionNumberSetup({
      activeBranchIds: [10, 20],
      branchScoped: false,
      module: { id: 5, code: 'CATM', name: 'Cash Advance Type Maintenance' },
      sequences: [],
    });

    expect(result.branchScoped).toBe(false);
    expect(result.scope).toBe('all');
  });

  it('limits branch scope to configured active branches and preserves the temporary counter', () => {
    const result = mapModuleTransactionNumberSetup({
      activeBranchIds: [10, 20],
      branchScoped: true,
      module,
      sequences: [
        {
          id: 1,
          branchUnitId: 10,
          currentNumber: 8,
          inputMode: 'MANUAL',
          padding: 5,
          prefix: 'PO-',
          startingNumber: 3,
          status: 'INACTIVE',
          suffix: '-X',
          temporaryCurrentNumber: 12,
        },
      ],
    });

    expect(result).toMatchObject({
      inputMode: 'Manual',
      prefix: 'PO-',
      temporaryCurrentNumber: 12,
      scope: 'branch',
      branchUnitId: 10,
      branchUnitIds: [10],
      status: 'Inactive',
    });
  });

  it('reports all-branch scope when each active branch is configured', () => {
    const result = mapModuleTransactionNumberSetup({
      activeBranchIds: [10, 20],
      branchScoped: true,
      module,
      sequences: [10, 20].map((branchUnitId) => ({
        id: branchUnitId,
        branchUnitId,
        currentNumber: 1,
        inputMode: 'AUTO' as const,
        padding: 6,
        prefix: 'PO',
        startingNumber: 1,
        status: 'ACTIVE' as const,
        suffix: '',
        temporaryCurrentNumber: 1,
      })),
    });

    expect(result.scope).toBe('all');
    expect(result.branchUnitIds).toEqual([10, 20]);
  });
});
