import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BankReconciliationService } from './bank-reconciliation.service';

describe('BankReconciliationService statement save', () => {
  const user = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

  it('recomputes exact matches from posted deposits and records auto-clear events atomically', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ id: 9n }) },
      bankDeposit: {
        findMany: jest.fn().mockResolvedValue([
          { id: 11n, depositNo: 'BD000001', depositSlipNo: 'SLIP-101', totalAmount: 20000 },
          { id: 12n, depositNo: 'BD000002', depositSlipNo: 'SLIP-102', totalAmount: 20000 },
        ]),
      },
      bankReconciliation: { create: jest.fn().mockResolvedValue({ id: 30n }) },
      bankReconciliationLine: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            { id: 41n, bankDepositId: 11n },
            { id: 42n, bankDepositId: null },
          ]),
        createMany: jest.fn(),
      },
      bankReconciliationEvent: { createMany: jest.fn() },
    };
    const provider = {
      persistence: {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
        bankReconciliation: {
          findFirst: jest.fn().mockResolvedValue({
            id: 30n,
            companyId: 3,
            branchUnitId: 4,
            bankAccountId: 9n,
            endingDate: new Date('2026-12-21'),
            statementFileName: 'statement.csv',
            statementEndingBalance: 500,
            createdAt: new Date('2026-12-21'),
            bankAccount: { bankName: 'AUB', accountNumber: '123' },
            lines: [],
            events: [],
          }),
        },
      },
    };
    const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) };
    const service = new BankReconciliationService(provider as never, core as never, {} as never);

    await service.saveStatement(user, {
      branchUnitId: 4,
      bankAccountId: '9',
      endingDate: '2026-12-21',
      statementFileName: 'statement.csv',
      statementEndingBalance: 500,
      lines: [
        { row: 2, date: '2026-12-21', reference: 'SLIP-101', description: 'Credit', debit: 0, credit: 20000 },
        { row: 3, date: '2026-12-21', reference: 'OTHER', description: 'Credit', debit: 0, credit: 20000 },
      ],
    });

    expect(tx.bankDeposit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: 3, branchUnitId: 4, bankAccountId: 9n, status: 'POSTED' }),
      }),
    );
    expect(tx.bankReconciliation.create.mock.calls[0][0].data.statementEndingBalance.toString()).toBe('500');
    expect(tx.bankReconciliationLine.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ rowNo: 2, status: 'CLEARED', bankDepositId: 11n, clearedByUserId: 7 }),
        expect.objectContaining({ rowNo: 3, status: 'UNMATCHED', bankDepositId: null }),
      ],
    });
    expect(tx.bankReconciliationEvent.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ action: 'IMPORT' }), expect.objectContaining({ action: 'AUTO_CLEAR', lineId: 41n, bankDepositId: 11n })],
    });
  });

  it('rejects a manual clear when the selected deposit is not eligible', async () => {
    const tx = {
      bankReconciliation: {
        findFirst: jest.fn().mockResolvedValue({ id: 30n, companyId: 3, branchUnitId: 4, bankAccountId: 9n, endingDate: new Date('2026-12-21') }),
      },
      bankReconciliationLine: {
        findFirst: jest.fn().mockResolvedValue({ id: 41n, reconciliationId: 30n, bankDepositId: null, status: 'UNMATCHED', credit: 20000 }),
        updateMany: jest.fn(),
      },
      bankDeposit: { findFirst: jest.fn().mockResolvedValue(null) },
      bankReconciliationEvent: { create: jest.fn() },
    };
    const provider = { persistence: { $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)) } };
    const core = { assertCompanyAccess: jest.fn() };
    const service = new BankReconciliationService(provider as never, core as never, {} as never);

    await expect(service.clear(user, '30', '41', { bankDepositId: '99' })).rejects.toThrow('Choose a posted deposit');
    expect(tx.bankDeposit.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 99n,
        companyId: 3,
        branchUnitId: 4,
        bankAccountId: 9n,
        status: 'POSTED',
      }),
    });
    expect(tx.bankReconciliationLine.updateMany).not.toHaveBeenCalled();
    expect(tx.bankReconciliationEvent.create).not.toHaveBeenCalled();
  });

  it('derives the book balance only from posted journal lines in the selected branch', async () => {
    const aggregate = jest.fn().mockResolvedValue({ _sum: { debit: 1500, credit: 400 } });
    const provider = {
      persistence: {
        bankAccount: { findFirst: jest.fn().mockResolvedValue({ coaId: 17n, currencyCode: 'PHP' }) },
        journalEntryDetail: { aggregate },
      },
    };
    const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) };
    const service = new BankReconciliationService(provider as never, core as never, {} as never);

    await expect(service.bookBalance(user, 4, '9', '2026-12-21')).resolves.toMatchObject({ bookBalance: 1100, totalDebit: 1500, totalCredit: 400 });
    expect(aggregate).toHaveBeenCalledWith({
      where: {
        companyId: 3,
        accountId: 17n,
        journalEntryHeader: {
          companyId: 3,
          branchUnitId: 4,
          status: 'Posted',
          transactionDate: { lt: new Date('2026-12-22T00:00:00.000Z') },
        },
      },
      _sum: { debit: true, credit: true },
    });
  });

  it('lists only released DV checks for the selected bank and cutoff', async () => {
    const voucherRows = [
      {
        id: 20n,
        transactionNo: 'DV000020',
        amount: 500,
        documentDate: new Date('2026-12-20'),
        creditAccountId: 17n,
        partyNameSnapshot: 'Vendor',
        paymentDetails: { checkNo: 'CHK-10', checkDate: '2026-12-21' },
        details: [],
        checkReleases: [{ checkNo: 'CHK-10', status: 'RELEASED', releasedAt: new Date('2026-12-20T03:00:00.000Z') }],
      },
    ];
    const findMany = jest.fn().mockResolvedValue(voucherRows);
    const provider = {
      persistence: {
        bankAccount: { findFirst: jest.fn().mockResolvedValue({ coaId: 17n, coa: { accountCode: 'BANK-COA' } }) },
        disbursementVoucher: { findMany },
      },
    };
    const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) };
    const service = new BankReconciliationService(provider as never, core as never, {} as never);

    await expect(service.releasedCheckCandidates(user, 4, '9', '2026-12-21')).resolves.toMatchObject([{ id: 'DV:20:CHK-10', checkNo: 'CHK-10', amount: 500 }]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 3,
          branchUnitId: 4,
          OR: expect.arrayContaining([{ creditAccountId: 17n }, { paymentDetails: { path: ['bankAccountCode'], equals: 'BANK-COA' } }]),
        }),
      }),
    );
  });

  it('includes a released check when an older DV stores its bank account only in payment details', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 21n,
        transactionNo: 'DV000021',
        amount: 2000,
        documentDate: new Date('2026-12-23'),
        creditAccountId: null,
        partyNameSnapshot: 'Test Payee',
        paymentDetails: { bankAccountCode: 'BANK-COA', checkNo: 'TEST-SBR-0001', checkDate: '2026-12-23' },
        details: [],
        checkReleases: [{ checkNo: 'TEST-SBR-0001', status: 'RELEASED', releasedAt: new Date('2026-12-23T08:02:00.000Z') }],
      },
    ]);
    const provider = {
      persistence: {
        bankAccount: { findFirst: jest.fn().mockResolvedValue({ coaId: 17n, coa: { accountCode: 'BANK-COA' } }) },
        disbursementVoucher: { findMany },
      },
    };
    const core = { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }) };
    const service = new BankReconciliationService(provider as never, core as never, {} as never);

    await expect(service.releasedCheckCandidates(user, 4, '9', '2026-12-23')).resolves.toMatchObject([
      { id: 'DV:21:TEST-SBR-0001', voucherNo: 'DV000021', checkNo: 'TEST-SBR-0001', amount: 2000 },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([{ creditAccountId: 17n }, { paymentDetails: { path: ['bankAccountCode'], equals: 'BANK-COA' } }]),
        }),
      }),
    );
  });

  it('confirms a unique released check and records its final clearance in the same transaction', async () => {
    const tx = {
      $executeRaw: jest.fn(),
      bankReconciliation: { findFirst: jest.fn().mockResolvedValue({ id: 30n, companyId: 3, branchUnitId: 4, bankAccountId: 9n }) },
      bankReconciliationLine: {
        findFirst: jest.fn().mockResolvedValue({
          id: 41n,
          reconciliationId: 30n,
          bankDepositId: null,
          checkVoucherId: null,
          status: 'UNSUPPORTED',
          debit: 500,
          reference: 'CHK-10',
          statementDate: new Date('2026-12-21'),
          rowNo: 2,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ coaId: 17n }) },
      disbursementVoucher: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 20n,
            amount: 500,
            documentDate: new Date('2026-12-20'),
            creditAccountId: 17n,
            partyNameSnapshot: 'Vendor',
            paymentDetails: { checkNo: 'CHK-10', checkDate: '2026-12-20' },
            details: [],
            checkReleases: [{ checkNo: 'CHK-10', status: 'RELEASED', releasedAt: new Date('2026-12-20T03:00:00Z') }],
          },
        ]),
      },
      bankReconciliationEvent: { create: jest.fn() },
    };
    const provider = {
      persistence: {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
        bankReconciliation: {
          findFirst: jest.fn().mockResolvedValue({
            id: 30n,
            companyId: 3,
            branchUnitId: 4,
            bankAccountId: 9n,
            endingDate: new Date('2026-12-21'),
            statementFileName: 'statement.csv',
            statementEndingBalance: 500,
            createdAt: new Date('2026-12-21'),
            bankAccount: { bankName: 'AUB', accountNumber: '123' },
            lines: [],
            events: [],
          }),
        },
      },
    };
    const checkRelease = { applyStatus: jest.fn() };
    const core = { assertCompanyAccess: jest.fn() };
    const service = new BankReconciliationService(provider as never, core as never, checkRelease as never);

    await service.confirmCheck(user, '30', '41', { voucherId: '20', checkNo: 'CHK-10' });

    expect(checkRelease.applyStatus).toHaveBeenCalledWith(user, 3, 20n, expect.objectContaining({ checkNo: 'CHK-10', status: 'CLEARED' }), tx);
    expect(tx.bankReconciliationLine.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CLEARED', checkVoucherId: 20n, checkNo: 'CHK-10', clearedByUserId: 7 }),
      }),
    );
    expect(tx.bankReconciliationEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'CONFIRM_CHECK_CLEAR', checkVoucherId: 20n }) });
  });

  it('rejects an ambiguous check match before changing the voucher', async () => {
    const voucher = {
      id: 20n,
      amount: 500,
      documentDate: new Date('2026-12-20'),
      creditAccountId: 17n,
      partyNameSnapshot: 'Vendor',
      paymentDetails: { checkNo: 'CHK-10' },
      details: [],
      checkReleases: [{ checkNo: 'CHK-10', status: 'RELEASED', releasedAt: new Date('2026-12-20T03:00:00Z') }],
    };
    const tx = {
      bankReconciliation: { findFirst: jest.fn().mockResolvedValue({ id: 30n, companyId: 3, branchUnitId: 4, bankAccountId: 9n }) },
      bankReconciliationLine: {
        findFirst: jest.fn().mockResolvedValue({
          id: 41n,
          reconciliationId: 30n,
          bankDepositId: null,
          checkVoucherId: null,
          status: 'UNSUPPORTED',
          debit: 500,
          reference: 'CHK-10',
          statementDate: new Date('2026-12-21'),
          rowNo: 2,
        }),
        updateMany: jest.fn(),
      },
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ coaId: 17n }) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([voucher, { ...voucher, id: 21n }]) },
    };
    const provider = { persistence: { $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)) } };
    const checkRelease = { applyStatus: jest.fn() };
    const service = new BankReconciliationService(provider as never, { assertCompanyAccess: jest.fn() } as never, checkRelease as never);

    await expect(service.confirmCheck(user, '30', '41', { voucherId: '20', checkNo: 'CHK-10' })).rejects.toThrow('ambiguous');
    expect(checkRelease.applyStatus).not.toHaveBeenCalled();
    expect(tx.bankReconciliationLine.updateMany).not.toHaveBeenCalled();
  });
});
