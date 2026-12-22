import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import {
  assertBankCheckNumbersAvailable,
  assertVoucherBankCheckNumbersAvailable,
  findUsedBankCheckNumbers,
  BankAccountsService,
} from './bank-accounts.service';
import { BankAccountsSupportService } from './services/bank-accounts-support.service';

describe('BankAccountsService bank options', () => {
  function createService() {
    const prisma = {
      bankAccount: {
        findMany: jest.fn(),
      },
    };

    return {
      prisma,
      service: new BankAccountsService(...booksPersistence(prisma), {} as never, {} as never),
    };
  }

  it('returns active company banks with normalized filters and masked account numbers', async () => {
    const { prisma, service } = createService();
    prisma.bankAccount.findMany.mockResolvedValue([
      {
        id: 41n,
        bankName: 'Bank of the Philippines',
        accountName: 'Operating Account',
        accountNumber: '1234567890',
        currencyCode: 'PHP',
        status: ChartAccountStatus.ACTIVE,
      },
    ]);

    const result = await service.findOptions({ companyId: 11, role: AppRole.SUPER_ADMIN } as never, { search: ' operating ', currencyCode: ' php ' });

    expect(prisma.bankAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 11,
          status: ChartAccountStatus.ACTIVE,
          currencyCode: { equals: 'PHP', mode: 'insensitive' },
          OR: expect.arrayContaining([{ accountName: { contains: 'operating', mode: 'insensitive' } }]),
        }),
      }),
    );
    expect(result).toEqual({
      banks: [
        {
          id: '41',
          bankName: 'Bank of the Philippines',
          accountName: 'Operating Account',
          maskedAccountNumber: '******7890',
          currencyCode: 'PHP',
          status: ChartAccountStatus.ACTIVE,
        },
      ],
    });
  });
});

describe('bank check number availability', () => {
  function createTransaction() {
    return {
      bankAccount: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest.fn().mockResolvedValue({ coa: { id: 10n, accountCode: '1010000001' } }),
      },
      collectionReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      officialReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      provisionalReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    };
  }

  it('ignores cancelled records but still counts drafts when checking a check number', async () => {
    const tx = createTransaction();
    await assertBankCheckNumbersAvailable(tx as never, { companyId: 11, bankId: 5n, checkNumbers: ['000001'], document: 'OR', documentId: 9n });
    expect(tx.officialReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { not: 'CANCELLED' }, id: { not: 9n } }) }),
    );
    expect(tx.collectionReceipt.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { not: 'CANCELLED' } }) }));
  });
  it('rejects a number already used by a different receipt for the same bank', async () => {
    const tx = createTransaction();
    tx.officialReceipt.findMany.mockResolvedValue([{ transactionNo: 'OR-100', details: [{ checkNo: '000123' }] }]);
    await expect(
      assertBankCheckNumbersAvailable(tx as never, {
        companyId: 11,
        bankId: 5n,
        checkNumbers: ['123'],
        document: 'CR',
      }),
    ).rejects.toThrow('Check No. 123 is already used for this bank in OR OR-100.');
    expect(tx.bankAccount.updateMany).toHaveBeenCalledWith({
      where: { id: 5n, companyId: 11 },
      data: { seriesDigits: { increment: 0 } },
    });
  });

  it('checks voucher header numbers and excludes the current draft on update', async () => {
    const tx = createTransaction();
    tx.disbursementVoucher.findMany.mockResolvedValue([{ transactionNo: 'DV-200', paymentDetails: { checkNo: '000124' }, details: [] }]);
    await expect(
      assertBankCheckNumbersAvailable(tx as never, {
        companyId: 11,
        bankId: 5n,
        checkNumbers: ['124'],
        document: 'CV',
      }),
    ).rejects.toThrow('DV DV-200');
    await assertBankCheckNumbersAvailable(tx as never, {
      companyId: 11,
      bankId: 5n,
      checkNumbers: ['125'],
      document: 'DV',
      documentId: 99n,
    });
    expect(tx.disbursementVoucher.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: 99n } }),
      }),
    );
  });

  it('does not compare a received check with checks issued from the deposit bank', async () => {
    const tx = createTransaction();
    tx.disbursementVoucher.findMany.mockResolvedValue([{ transactionNo: 'DV000001', paymentDetails: { checkNo: '000001' }, details: [] }]);
    tx.cashVoucher.findMany.mockResolvedValue([{ transactionNo: 'CV000001', details: [{ checkNo: '000001' }] }]);
    await expect(
      assertBankCheckNumbersAvailable(tx as never, { companyId: 11, bankId: 5n, checkNumbers: ['000001'], document: 'AR' }),
    ).resolves.toBeUndefined();
    tx.acknowledgementReceipt.findMany.mockResolvedValue([{ transactionNo: 'AR-1', details: [{ checkNo: '000002' }] }]);
    await expect(
      assertBankCheckNumbersAvailable(tx as never, { companyId: 11, bankId: 5n, checkNumbers: ['000002'], document: 'DV' }),
    ).resolves.toBeUndefined();
    expect(tx.disbursementVoucher.findMany).toHaveBeenCalledTimes(1);
    expect(tx.acknowledgementReceipt.findMany).toHaveBeenCalledTimes(1);
  });

  it('rejects repeated numbers within a submitted transaction', async () => {
    const tx = createTransaction();
    await expect(
      assertBankCheckNumbersAvailable(tx as never, {
        companyId: 11,
        bankId: 5n,
        checkNumbers: ['000126', '126'],
        document: 'DV',
      }),
    ).rejects.toThrow('Check No. 126 is repeated in this transaction.');
    expect(tx.bankAccount.updateMany).not.toHaveBeenCalled();
  });

  it('allows a voucher header to repeat its own detail check number', async () => {
    const tx = createTransaction();
    tx.bankAccount.findFirst.mockResolvedValue({ id: 5n, coa: { id: 10n, accountCode: '1010000001' } });
    await assertVoucherBankCheckNumbersAvailable(tx as never, {
      companyId: 11,
      paymentDetails: { bankAccountCode: '1010000001', checkNo: '000127' },
      details: [{ checkNo: '127' }],
      document: 'DV',
    });
    expect(tx.bankAccount.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('BankAccountsService create', () => {
  it('links the selected chart account instead of creating one', async () => {
    const selectedAccount = { id: 101n, accountCode: '1010000002', accountTitle: 'Cash in Bank - BDO', status: ChartAccountStatus.ACTIVE };
    const tx = {
      chartAccount: {
        create: jest.fn().mockResolvedValue({ id: 101n, accountCode: '1010000002', accountTitle: 'Cash in Bank - BDO - Makati - 123456' }),
        update: jest.fn().mockResolvedValue({}),
      },
      bankAccount: {
        updateMany: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({
          id: 50n,
          companyId: 11,
          coaId: 101n,
          bankName: 'BDO',
          accountName: 'Cash in Bank - BDO - Makati - 123456',
          accountNumber: '123456',
          status: ChartAccountStatus.ACTIVE,
          createdByUserId: 1,
          updatedByUserId: null,
          createdAt: new Date(),
          updatedAt: null,
          coa: {
            id: 101n,
            accountCode: '1010000002',
            accountTitle: 'Cash in Bank - BDO - Makati - 123456',
            accountGroup: [],
            status: ChartAccountStatus.ACTIVE,
          },
        }),
        update: jest.fn().mockResolvedValue({
          id: 50n,
          companyId: 11,
          coaId: 101n,
          bankName: 'BDO',
          accountName: 'Cash in Bank - BDO - Makati - 123456',
          accountNumber: '123456',
          status: ChartAccountStatus.ACTIVE,
          createdByUserId: 1,
          updatedByUserId: null,
          createdAt: new Date(),
          updatedAt: null,
          coa: {
            id: 101n,
            accountCode: '1010000002',
            accountTitle: 'Cash in Bank - BDO - Makati - 123456',
            accountGroup: [],
            status: ChartAccountStatus.ACTIVE,
          },
        }),
      },
    };

    const prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]) },
      companyUser: { findFirst: jest.fn().mockResolvedValue({ role: AppRole.SUPER_ADMIN, status: 'ACTIVE' }) },
      $transaction: jest.fn((callback: (client: unknown) => unknown) => callback(tx)),
    };

    const support = {
      findLinkableChartAccountOrThrow: jest.fn().mockResolvedValue(selectedAccount),
      ensureBankAccountAvailable: jest.fn().mockResolvedValue(undefined),
      resolveExchangeRates: jest.fn().mockResolvedValue([1]),
    };

    const chartAccountBankSyncService = {
      validateLinkedPairOrThrow: jest.fn().mockResolvedValue(undefined),
    };

    const service = new BankAccountsService(...booksPersistence(prisma), chartAccountBankSyncService as never, support as never);

    const result = await service.create({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN } as never, {
      bankName: 'BDO',
      branch: 'Makati',
      accountNumber: '123456',
      currencyCode: 'PHP',
      coaId: '101',
      accountType: 'CHECKING',
      seriesStart: '1',
      seriesEnd: '100',
      seriesDigits: 6,
    });

    expect(support.findLinkableChartAccountOrThrow).toHaveBeenCalledWith(11, expect.objectContaining({ coaId: '101' }), tx);
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
    expect(tx.chartAccount.update).not.toHaveBeenCalled();
    expect(tx.bankAccount.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ coaId: 101n }) }));
    expect(result.message).toBe('Bank account created successfully.');
  });
});

describe('BankAccountsSupportService linkable chart account', () => {
  it('accepts only an active posting account and needs a selection', async () => {
    const tx = { chartAccount: { findFirst: jest.fn().mockResolvedValue(null) } };
    const support = new BankAccountsSupportService({ persistence: tx } as never, {} as never);

    await expect(support.findLinkableChartAccountOrThrow(11, {}, tx as never)).rejects.toThrow('Select an account title.');
    await expect(support.findLinkableChartAccountOrThrow(11, { coaId: '101' }, tx as never)).rejects.toThrow('Select an active posting account.');
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith({
      where: { companyId: 11, id: 101n, isPostingAccount: true, status: ChartAccountStatus.ACTIVE, deletedAt: null },
    });
  });
});

describe('BankAccountsService update', () => {
  it('checks duplicates against the stored bank name and account number when only the branch changes', async () => {
    const prisma = { companyUser: { findFirst: jest.fn().mockResolvedValue({ role: AppRole.SUPER_ADMIN, status: 'ACTIVE' }) } };
    const conflict = new Error('duplicate');
    const support = {
      findBankAccountOrThrow: jest.fn().mockResolvedValue({
        bankName: 'BDO',
        branch: 'Makati',
        accountNumber: '123456',
        accountName: 'BDO - Makati - 123456',
        accountType: 'CHECKING',
        seriesStart: '1',
        seriesEnd: '100',
        seriesDigits: 6,
        currencyCode: 'PHP',
        isDefault: false,
        status: ChartAccountStatus.ACTIVE,
      }),
      ensureBankAccountAvailable: jest.fn().mockRejectedValue(conflict),
    };
    const service = new BankAccountsService(...booksPersistence(prisma), {} as never, support as never);

    await expect(service.update({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN } as never, '5', { branch: 'Ortigas' })).rejects.toBe(conflict);
    expect(support.ensureBankAccountAvailable).toHaveBeenCalledWith(
      11,
      expect.objectContaining({ bankName: 'BDO', branch: 'Ortigas', accountNumber: '123456' }),
      5n,
    );
  });
});

describe('BankAccountsSupportService exchange rate', () => {
  const support = new BankAccountsSupportService({ persistence: {} } as never, { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') } as never);

  it('saves 1 for the base currency and the given rate for a foreign currency', async () => {
    const rates = await support.resolveExchangeRates(11, [
      { currencyCode: 'php', currencyExchangeRate: 3 },
      { currencyCode: 'USD', currencyExchangeRate: 56.25 },
    ]);

    expect(rates.map(Number)).toEqual([1, 56.25]);
  });

  it('requires a rate above 0 for a foreign currency', async () => {
    await expect(support.resolveExchangeRates(11, [{ currencyCode: 'USD' }])).rejects.toThrow('Exchange rate is required for a foreign currency bank account.');
  });
});

describe('used bank check numbers', () => {
  function createDb() {
    return {
      bankAccount: {
        findMany: jest.fn().mockResolvedValue([
          { id: 5n, coa: { id: 10n, accountCode: '1010000001' } },
          { id: 6n, coa: { id: 11n, accountCode: '1010000002' } },
        ]),
      },
      collectionReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      officialReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      provisionalReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    };
  }

  it('collects issued checks from Cash and Disbursement Vouchers of every branch, per bank', async () => {
    const db = createDb();
    db.cashVoucher.findMany.mockResolvedValue([{ creditAccountId: 10n, details: [{ checkNo: '000101' }] }]);
    db.disbursementVoucher.findMany.mockResolvedValue([
      { paymentDetails: { bankAccountCode: '1010000001', checkNo: '000102' }, details: [{ checkNo: '000103' }] },
      { paymentDetails: { bankAccountCode: '1010000002', checkNo: '000500' }, details: [] },
    ]);

    const result = await findUsedBankCheckNumbers(db as never, { companyId: 11, side: 'ISSUED' });

    expect(result).toEqual([
      { bankId: '5', accountCode: '1010000001', checkNumbers: ['101', '102', '103'] },
      { bankId: '6', accountCode: '1010000002', checkNumbers: ['500'] },
    ]);
    expect(db.disbursementVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.not.objectContaining({ branchUnitId: expect.anything() }) }),
    );
    expect(db.officialReceipt.findMany).not.toHaveBeenCalled();
  });

  it('skips cancelled vouchers and receipts, so cancel frees the check number', async () => {
    const issued = createDb();
    await findUsedBankCheckNumbers(issued as never, { companyId: 11, side: 'ISSUED' });
    for (const model of [issued.disbursementVoucher]) {
      expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { not: 'CANCELLED' } }) }));
    }
    const received = createDb();
    await findUsedBankCheckNumbers(received as never, { companyId: 11, side: 'RECEIVED' });
    for (const model of [received.collectionReceipt, received.acknowledgementReceipt, received.officialReceipt, received.provisionalReceipt]) {
      expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: { not: 'CANCELLED' } }) }));
    }
  });

  it('collects received checks from all four receipt types, per deposit bank', async () => {
    const db = createDb();
    db.officialReceipt.findMany.mockResolvedValue([{ fromBankId: 5n, details: [{ checkNo: '000201' }] }]);
    db.collectionReceipt.findMany.mockResolvedValue([{ fromBankId: 5n, details: [{ checkNo: 'A-1' }] }]);
    db.provisionalReceipt.findMany.mockResolvedValue([{ fromBankId: 6n, details: [{ checkNo: '000202' }] }]);

    const result = await findUsedBankCheckNumbers(db as never, { companyId: 11, side: 'RECEIVED' });

    expect(result).toEqual([
      { bankId: '5', accountCode: '1010000001', checkNumbers: ['a-1', '201'] },
      { bankId: '6', accountCode: '1010000002', checkNumbers: ['202'] },
    ]);
    expect(db.disbursementVoucher.findMany).not.toHaveBeenCalled();
  });
});
