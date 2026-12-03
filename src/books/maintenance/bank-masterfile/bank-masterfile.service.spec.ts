import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { assertBankCheckNumbersAvailable, assertVoucherBankCheckNumbersAvailable, BankMasterfileService } from './bank-masterfile.service';

describe('BankMasterfileService bank options', () => {
  function createService() {
    const prisma = {
      bankAccount: {
        findMany: jest.fn(),
      },
    };

    return {
      prisma,
      service: new BankMasterfileService(...booksPersistence(prisma), {} as never, {} as never),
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

describe('BankMasterfileService create', () => {
  it('returns a concise success message when the saved code differs from the indicated code', async () => {
    const cashInBankParent = { id: 100n, accountCode: '1010000000', accountTitle: 'Cash in Bank' };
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
      findCashInBankParentOrThrow: jest.fn().mockResolvedValue(cashInBankParent),
      isAccountCodeTaken: jest.fn().mockResolvedValue(true),
      generateNextCashInBankAccountCode: jest.fn().mockResolvedValue('1010000002'),
      ensureBankAccountAvailable: jest.fn().mockResolvedValue(undefined),
    };

    const chartAccountBankSyncService = {
      validateLinkedPairOrThrow: jest.fn().mockResolvedValue(undefined),
    };

    const service = new BankMasterfileService(...booksPersistence(prisma), chartAccountBankSyncService as never, support as never);

    const result = await service.create({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN } as never, {
      bankName: 'BDO',
      branch: 'Makati',
      accountNumber: '123456',
      accountCode: '1010000001',
      accountType: 'CHECKING',
      seriesStart: '1',
      seriesEnd: '100',
      seriesDigits: 6,
    });

    expect(support.isAccountCodeTaken).toHaveBeenCalledWith(11, '1010000001', tx);
    expect(support.generateNextCashInBankAccountCode).toHaveBeenCalledWith(11, 100n, '1010000000', tx);
    expect(result.message).toBe('Bank account created successfully.');
  });
});
