import { BadRequestException } from '@nestjs/common';
import {
  ChartAccountStatus,
  ChartAccountType,
  FundAccountingMethod,
  FundClassification,
  FundStatus,
  PartyStatus,
  PartyType,
  ResponsibilityCenterStatus,
} from '#gr8neo/prisma/books';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { AppRole } from '../../../common/enums/app-role.enum';
import { FundsService } from './funds.service';

const admin = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

const employee = {
  id: 21n,
  partyCodeNo: 'EMP-1',
  partyName: 'Ana Reyes',
  firstName: null,
  lastName: null,
  status: PartyStatus.ACTIVE,
  partyTypes: [PartyType.EMPLOYEE],
  defaultResponsibilityCenterId: 31n,
};

function fundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    companyId: 11,
    branchUnitId: 5,
    fundCode: 'PCF000001',
    fundName: 'Head Office Petty Cash',
    classification: FundClassification.PETTY_CASH,
    accountingMethod: FundAccountingMethod.IMPREST,
    custodianPartyId: 21n,
    responsibilityCenterId: 31n,
    projectId: null,
    currencyCode: 'PHP',
    fundAccountId: 41n,
    remarks: null,
    status: FundStatus.PENDING,
    activatedAt: null,
    createdByUserId: 7,
    createdAt: new Date('2026-11-27T00:00:00Z'),
    updatedByUserId: null,
    updatedAt: new Date('2026-11-27T00:00:00Z'),
    deletedAt: null,
    custodianParty: { id: 21n, partyCodeNo: 'EMP-1', partyName: 'Ana Reyes', firstName: null, lastName: null },
    responsibilityCenter: { id: 31n, code: 'ACCT', name: 'Accounting' },
    project: null,
    fundAccount: { id: 41n, accountCode: '1010', accountTitle: 'Petty Cash Fund' },
    authorizedLimitAmount: null,
    limitRequests: [],
    ...overrides,
  };
}

function createService() {
  const prisma: Record<string, any> = {
    fund: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn().mockResolvedValue(0), groupBy: jest.fn(), create: jest.fn(), update: jest.fn() },
    party: { findFirst: jest.fn().mockResolvedValue(employee) },
    responsibilityCenter: { findFirst: jest.fn().mockResolvedValue({ status: ResponsibilityCenterStatus.ACTIVE }) },
    projectMaintenance: { findFirst: jest.fn() },
    chartAccount: {
      findFirst: jest.fn().mockResolvedValue({ status: ChartAccountStatus.ACTIVE, isPostingAccount: true, accountType: ChartAccountType.ASSET }),
    },
    companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 5 }) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    fundCustodianAssignment: { create: jest.fn(), updateMany: jest.fn(), count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    pcfRfCountSheet: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    pettyCashReplenishment: { count: jest.fn().mockResolvedValue(0) },
    revolvingFundReplenishment: { count: jest.fn().mockResolvedValue(0) },
    pettyCashVoucher: { count: jest.fn().mockResolvedValue(0) },
    revolvingFund: { count: jest.fn().mockResolvedValue(0) },
    officialReceipt: { count: jest.fn().mockResolvedValue(0) },
    collectionReceipt: { count: jest.fn().mockResolvedValue(0) },
    acknowledgementReceipt: { count: jest.fn().mockResolvedValue(0) },
  };
  prisma.$transaction = jest.fn((callback: (tx: unknown) => unknown) => callback(prisma));
  const currency = { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') };
  const [books, core] = booksPersistence(prisma);
  jest.spyOn(core, 'numberingReferences').mockReturnValue({} as never);
  const balance = { getBalance: jest.fn().mockResolvedValue({ authorizedAmount: 0, availableAmount: 0 }), lockFund: jest.fn(), getMovements: jest.fn() };
  const lifecycle = {
    hasLiveFundSetup: jest.fn().mockResolvedValue(false),
    getCountSheetSettlement: jest.fn().mockResolvedValue({ status: 'NOT_REQUIRED', settledAmount: 0, varianceAmount: 0, documents: [] }),
  };
  const fundLimit = { request: jest.fn().mockResolvedValue(null) };
  const service = new FundsService(books, core, currency as never, balance as never, lifecycle as never, fundLimit as never);
  return { prisma, service, balance, lifecycle, fundLimit };
}

jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  resolveTransactionNumberForCompanyBranch: jest.fn().mockResolvedValue('PCF000001'),
}));

const createDto = {
  classification: FundClassification.PETTY_CASH,
  fundName: '  Head Office   Petty Cash ',
  custodianPartyId: '21',
  responsibilityCenterId: '31',
  fundAccountId: '41',
};

describe('FundsService', () => {
  it('saves and returns separate revenue and expense variance accounts', async () => {
    const { service, prisma } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.chartAccount.findFirst.mockImplementation(async ({ where }: { where: { id: bigint; companyId: number } }) => ({
      status: ChartAccountStatus.ACTIVE,
      isPostingAccount: true,
      accountType: where.id === 51n ? ChartAccountType.REVENUE : where.id === 61n ? ChartAccountType.EXPENSE : ChartAccountType.ASSET,
    }));
    prisma.fund.create.mockResolvedValue(
      fundRow({
        cashOverAccountId: 51n,
        cashShortAccountId: 61n,
        cashOverAccount: { id: 51n, accountCode: '4010', accountTitle: 'Cash Over' },
        cashShortAccount: { id: 61n, accountCode: '6010', accountTitle: 'Cash Short' },
      }),
    );
    const result = await service.create(admin, { ...createDto, cashOverAccountId: '51', cashShortAccountId: '61' });
    expect(prisma.fund.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cashOverAccountId: 51n, cashShortAccountId: 61n }) }),
    );
    expect(result.fund).toMatchObject({ cashOverAccount: { id: '51', code: '4010' }, cashShortAccount: { id: '61', code: '6010' } });
    expect(prisma.chartAccount.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 61n, companyId: 11, deletedAt: null } }));
  });

  it.each([
    ['cashOverAccountId', ChartAccountType.EXPENSE],
    ['cashShortAccountId', ChartAccountType.ASSET],
  ])('accepts any posting account type for %s', async (key, accountType) => {
    const { service, prisma } = createService();
    prisma.chartAccount.findFirst.mockImplementation(async ({ where }: { where: { id: bigint } }) => ({
      status: ChartAccountStatus.ACTIVE,
      isPostingAccount: true,
      accountType: where.id === 41n ? ChartAccountType.ASSET : accountType,
    }));
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow());
    await service.create(admin, { ...createDto, [key]: '51' });
    expect(prisma.fund.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ [key]: 51n }) }));
  });

  it('still rejects a non-posting Cash Over account', async () => {
    const { service, prisma } = createService();
    prisma.chartAccount.findFirst.mockImplementation(async ({ where }: { where: { id: bigint } }) => ({
      status: ChartAccountStatus.ACTIVE,
      isPostingAccount: where.id === 41n,
      accountType: ChartAccountType.ASSET,
    }));
    await expect(service.create(admin, { ...createDto, cashOverAccountId: '51' })).rejects.toThrow('Cash Over account must be a posting account');
    expect(prisma.fund.create).not.toHaveBeenCalled();
  });

  it('keeps an unchanged legacy overage account and clears each setting independently', async () => {
    const { service, prisma } = createService();
    prisma.fund.findFirst.mockResolvedValue(fundRow({ cashOverAccountId: 51n, cashShortAccountId: 61n }));
    prisma.fund.update.mockResolvedValue(fundRow());
    await service.update(admin, '1', { cashOverAccountId: '51', cashShortAccountId: null });
    expect(prisma.chartAccount.findFirst).not.toHaveBeenCalled();
    expect(prisma.fund.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cashShortAccountId: null }) }));
    expect(prisma.fund.update.mock.calls[0][0].data).not.toHaveProperty('cashOverAccountId');
    await service.update(admin, '1', { cashOverAccountId: null });
    expect(prisma.fund.update.mock.calls[1][0].data).toMatchObject({ cashOverAccountId: null });
    expect(prisma.fund.update.mock.calls[1][0].data).not.toHaveProperty('cashShortAccountId');
  });

  it('retains the carried balance across history date filters and pages', async () => {
    const { service, prisma, balance } = createService();
    prisma.fund.findFirst.mockResolvedValue(fundRow());
    balance.getMovements.mockResolvedValue([
      { type: 'FUNDING', at: new Date('2026-11-01T00:00:00Z'), cashIn: 10000, cashOut: 0 },
      { type: 'SPEND', at: new Date('2026-11-02T00:00:00Z'), cashIn: 0, cashOut: 1000 },
      { type: 'SPEND', at: new Date('2026-11-03T00:00:00Z'), cashIn: 0, cashOut: 2000 },
    ]);
    const result = await service.getHistory(admin, '1', { from: '2026-11-02T00:00:00Z', to: '2026-11-04T00:00:00Z', page: 2, limit: 1 });
    expect(result.openingBalance).toBe(9000);
    expect(result.movements).toEqual([expect.objectContaining({ cashOut: 2000, runningBalance: 7000 })]);
    expect(result.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(balance.getMovements).toHaveBeenCalledWith(11, 1n, { asOf: new Date('2026-11-04T00:00:00Z') });
  });

  it('rejects a reversed history range before reading movements', async () => {
    const { service, prisma, balance } = createService();
    prisma.fund.findFirst.mockResolvedValue(fundRow());
    await expect(service.getHistory(admin, '1', { from: '2026-11-04', to: '2026-11-02' })).rejects.toThrow('History start');
    expect(balance.getMovements).not.toHaveBeenCalled();
  });
  it('creates a pending-funding fund with an employee custodian', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow());

    const result = await service.create(admin, createDto);

    expect(prisma.fund.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fundCode: 'PCF000001',
          fundName: 'Head Office Petty Cash',
          custodianPartyId: 21n,
          responsibilityCenterId: 31n,
          fundAccountId: 41n,
          currencyCode: 'PHP',
          status: FundStatus.PENDING,
          accountingMethod: FundAccountingMethod.IMPREST,
        }),
      }),
    );
    expect(result.fund).toEqual(expect.objectContaining({ fundCode: 'PCF000001', custodian: { id: '21', code: 'EMP-1', name: 'Ana Reyes' } }));
  });

  it.each([
    ['a non-employee party', { ...employee, partyTypes: [PartyType.VENDOR] }, 'The Custodian must be an Employee party.'],
    ['an inactive employee', { ...employee, status: PartyStatus.INACTIVE }, 'The Custodian is inactive.'],
    ['a party of another company', null, 'Select a Custodian from this company.'],
  ])('rejects %s as custodian', async (_label, party, message) => {
    const { prisma, service } = createService();
    prisma.party.findFirst.mockResolvedValue(party);

    await expect(service.create(admin, createDto)).rejects.toThrow(new BadRequestException(message));
    expect(prisma.party.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 21n, companyId: 11, deletedAt: null } }));
    expect(prisma.fund.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive responsibility center and a non-posting fund account', async () => {
    const inactiveCenter = createService();
    inactiveCenter.prisma.responsibilityCenter.findFirst.mockResolvedValue({ status: ResponsibilityCenterStatus.INACTIVE });
    await expect(inactiveCenter.service.create(admin, createDto)).rejects.toThrow('The Responsibility Center is inactive.');

    const headerAccount = createService();
    headerAccount.prisma.chartAccount.findFirst.mockResolvedValue({ status: ChartAccountStatus.ACTIVE, isPostingAccount: false });
    await expect(headerAccount.service.create(admin, createDto)).rejects.toThrow('The Fund Account must be a posting account.');

    const expenseAccount = createService();
    expenseAccount.prisma.chartAccount.findFirst.mockResolvedValue({
      status: ChartAccountStatus.ACTIVE,
      isPostingAccount: true,
      accountType: ChartAccountType.EXPENSE,
    });
    await expect(expenseAccount.service.create(admin, createDto)).rejects.toThrow('The Fund Account must be an asset account.');
  });

  it('lets one employee hold several funds', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow({ id: 2n, fundName: 'IT Petty Cash' }));

    await expect(service.create(admin, { ...createDto, fundName: 'IT Petty Cash' })).resolves.toBeDefined();
    expect(prisma.fund.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.not.objectContaining({ custodianPartyId: expect.anything() }) }),
    );
  });

  it('changes the custodian of a pending-funding fund', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow());
    prisma.party.findFirst.mockResolvedValue({ ...employee, id: 22n, partyCodeNo: 'EMP-2' });
    prisma.fund.update.mockResolvedValue(fundRow({ custodianPartyId: 22n }));

    await service.update(admin, '1', { custodianPartyId: '22' });

    expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ custodianPartyId: 22n }) }));
  });

  it.each([
    ['custodian', { custodianPartyId: '22' }, 'The Custodian of a active fund cannot be changed directly.'],
    ['currency', { currencyCode: 'USD' }, 'The Currency of a active fund cannot be changed directly.'],
    ['responsibility center without a reason', { responsibilityCenterId: '32' }, 'Enter the reason for changing the Responsibility Center.'],
  ])('locks the %s once the fund is active', async (_label, dto, message) => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE }));

    await expect(service.update(admin, '1', dto)).rejects.toThrow(new BadRequestException(message));
    expect(prisma.fund.update).not.toHaveBeenCalled();
  });

  it('changes the responsibility center of an active fund with a reason and audits it', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE }));
    prisma.fund.update.mockResolvedValue(
      fundRow({ status: FundStatus.ACTIVE, responsibilityCenterId: 32n, responsibilityCenter: { id: 32n, code: 'ADMIN', name: 'Admin' } }),
    );

    await service.update(admin, '1', { responsibilityCenterId: '32', responsibilityCenterReason: 'Moved to Admin' });

    expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ responsibilityCenterId: 32n }) }));
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'REASSIGN_RESPONSIBILITY_CENTER' }) }),
    );
  });

  describe('accounting method (decision 2026-12-01)', () => {
    it('creates a fluctuating fund when chosen', async () => {
      const { prisma, service } = createService();
      prisma.fund.findFirst.mockResolvedValue(null);
      prisma.fund.create.mockResolvedValue(fundRow({ accountingMethod: FundAccountingMethod.FLUCTUATING }));

      const result = await service.create(admin, { ...createDto, accountingMethod: FundAccountingMethod.FLUCTUATING });

      expect(prisma.fund.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ accountingMethod: FundAccountingMethod.FLUCTUATING }) }),
      );
      expect(result.fund).toEqual(expect.objectContaining({ accountingMethod: FundAccountingMethod.FLUCTUATING }));
    });

    it('lets a pending fund with no opening or establishment payment switch method, under the fund lock', async () => {
      const { prisma, service, balance, lifecycle } = createService();
      prisma.fund.findFirst.mockResolvedValueOnce(fundRow());
      prisma.fund.update.mockResolvedValue(fundRow({ accountingMethod: FundAccountingMethod.FLUCTUATING }));

      await service.update(admin, '1', { accountingMethod: FundAccountingMethod.FLUCTUATING });

      expect(balance.lockFund).toHaveBeenCalled();
      expect(balance.lockFund.mock.invocationCallOrder[0]).toBeLessThan(lifecycle.hasLiveFundSetup.mock.invocationCallOrder[0]);
      expect(prisma.fund.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ accountingMethod: FundAccountingMethod.FLUCTUATING }) }),
      );
    });

    it('rejects a switch while an opening or establishment payment is live', async () => {
      const { prisma, service, lifecycle } = createService();
      prisma.fund.findFirst.mockResolvedValueOnce(fundRow());
      lifecycle.hasLiveFundSetup.mockResolvedValue(true);

      await expect(service.update(admin, '1', { accountingMethod: FundAccountingMethod.FLUCTUATING })).rejects.toThrow('cancel it before changing');
      expect(prisma.fund.update).not.toHaveBeenCalled();
    });

    it.each([FundStatus.ACTIVE, FundStatus.SUSPENDED, FundStatus.FOR_CLOSURE])('rejects a switch on a %s fund', async (status) => {
      const { prisma, service } = createService();
      prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status }));

      await expect(service.update(admin, '1', { accountingMethod: FundAccountingMethod.FLUCTUATING })).rejects.toThrow('cannot be changed');
      expect(prisma.fund.update).not.toHaveBeenCalled();
    });

    it('rejects any edit of a closed fund', async () => {
      const { prisma, service } = createService();
      prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.CLOSED }));
      await expect(service.update(admin, '1', { accountingMethod: FundAccountingMethod.FLUCTUATING })).rejects.toThrow('closed fund');
    });

    it('lets an active fund resend its unchanged method', async () => {
      const { prisma, service, lifecycle } = createService();
      prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE })).mockResolvedValueOnce(null);
      prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE }));

      await service.update(admin, '1', { accountingMethod: FundAccountingMethod.IMPREST, fundName: 'Head Office Petty Cash' });
      expect(lifecycle.hasLiveFundSetup).not.toHaveBeenCalled();
    });
  });

  it('still lets an active fund rename itself', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE })).mockResolvedValueOnce(null);
    prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE, fundName: 'Main Petty Cash' }));

    await service.update(admin, '1', { fundName: 'Main Petty Cash', custodianPartyId: '21' });

    expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fundName: 'Main Petty Cash' }) }));
  });

  it('suspends an active fund and reactivates a suspended one only', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE }));
    prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.SUSPENDED }));
    await expect(service.updateStatus(admin, '1', { status: FundStatus.SUSPENDED })).resolves.toEqual(
      expect.objectContaining({ message: 'Fund suspended successfully.' }),
    );

    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.PENDING }));
    await expect(service.updateStatus(admin, '1', { status: FundStatus.ACTIVE })).rejects.toThrow('A pending fund cannot be set to active.');
  });

  it('records the open custodian assignment when a fund is created', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow());
    await service.create(admin, createDto);
    expect(prisma.fundCustodianAssignment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ fundId: 1n, custodianPartyId: 21n, custodianCodeSnapshot: 'EMP-1', custodianNameSnapshot: 'Ana Reyes' }),
    });
  });

  it('initiates a closure and cancels it only while no closure return is live', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.SUSPENDED }));
    prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.FOR_CLOSURE }));
    await expect(service.updateStatus(admin, '1', { status: FundStatus.FOR_CLOSURE })).resolves.toEqual(
      expect.objectContaining({ message: 'Fund closure initiated successfully.' }),
    );

    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.FOR_CLOSURE }));
    prisma.acknowledgementReceipt.count.mockResolvedValueOnce(1);
    await expect(service.updateStatus(admin, '1', { status: FundStatus.ACTIVE })).rejects.toThrow('Cancel the closure return');
  });

  describe('turnover', () => {
    const turnoverSheet = {
      id: 9n,
      sheetNo: 'PCCS-9',
      status: 'APPROVED',
      countPurpose: 'TURNOVER',
      countedAt: new Date('2026-11-27T02:00:00Z'),
      countResult: 'BALANCED',
      overShortAmount: 0,
      incomingCustodianPartyId: 22n,
      fund: { fundAccountId: 41n },
    };
    const settled = { authorizedAmount: 10000, pendingFundingAmount: 0, pendingReplenishmentAmount: 0, pendingReturnAmount: 0, reservedAmount: 0 };

    function turnoverService(balance: Record<string, number> = {}) {
      const ctx = createService();
      ctx.prisma.fund.findFirst.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE }));
      ctx.prisma.pcfRfCountSheet.findFirst.mockResolvedValueOnce(turnoverSheet).mockResolvedValueOnce({ id: 9n });
      ctx.prisma.party.findFirst.mockResolvedValue({ ...employee, id: 22n, partyCodeNo: 'EMP-2', partyName: 'Ben Cruz' });
      ctx.prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE, custodianPartyId: 22n }));
      ctx.balance.getBalance.mockResolvedValue({ ...settled, ...balance });
      return ctx;
    }

    it('hands the fund to the incoming custodian and keeps one open assignment', async () => {
      const { prisma, service } = turnoverService();
      await service.turnover(admin, '1', { countSheetId: '9' });
      expect(prisma.fundCustodianAssignment.updateMany).toHaveBeenCalledWith({
        where: { fundId: 1n, effectiveTo: null },
        data: { effectiveTo: expect.any(Date) },
      });
      expect(prisma.fundCustodianAssignment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ fundId: 1n, custodianPartyId: 22n, turnoverCountSheetId: 9n }),
      });
      expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ custodianPartyId: 22n }) }));
    });

    it.each([
      ['a pending replenishment', { pendingReplenishmentAmount: 4000 }, 'Receive or cancel every pending'],
      ['an approved, unreleased voucher', { reservedAmount: 500 }, 'Release or cancel the approved vouchers'],
    ])('is blocked by %s', async (_label, balance, message) => {
      const { prisma, service } = turnoverService(balance);
      await expect(service.turnover(admin, '1', { countSheetId: '9' })).rejects.toThrow(message);
      expect(prisma.fundCustodianAssignment.create).not.toHaveBeenCalled();
    });

    it('is blocked by an unsettled shortage', async () => {
      const ctx = turnoverService();
      ctx.lifecycle.getCountSheetSettlement.mockResolvedValue({ status: 'PARTIAL', settledAmount: 200, varianceAmount: 500, documents: [] });
      await expect(ctx.service.turnover(admin, '1', { countSheetId: '9' })).rejects.toThrow('200.00 of 500.00 settled');
    });

    it('is blocked by cash released after the count', async () => {
      const ctx = turnoverService();
      ctx.prisma.pettyCashVoucher.count.mockResolvedValue(1);
      await expect(ctx.service.turnover(admin, '1', { countSheetId: '9' })).rejects.toThrow('Count the fund again');
    });

    it('needs the latest approved count of any purpose (a newer regular count supersedes the turnover count)', async () => {
      const ctx = createService();
      ctx.prisma.fund.findFirst.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE }));
      ctx.prisma.pcfRfCountSheet.findFirst.mockResolvedValueOnce(turnoverSheet).mockResolvedValueOnce({ id: 10n, sheetNo: 'PCCS-10' });
      await expect(ctx.service.turnover(admin, '1', { countSheetId: '9' })).rejects.toThrow('superseded by count sheet PCCS-10');
      expect(ctx.prisma.pcfRfCountSheet.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: expect.not.objectContaining({ countPurpose: expect.anything() }) }),
      );
    });
  });

  describe('close', () => {
    const closureSheet = {
      id: 11n,
      sheetNo: 'PCCS-11',
      status: 'APPROVED',
      countPurpose: 'CLOSURE',
      countedAt: new Date('2026-11-27T02:00:00Z'),
      countResult: 'BALANCED',
      overShortAmount: 0,
      totalCashOnHand: 6000,
      incomingCustodianPartyId: null,
      fund: { fundAccountId: 41n },
    };
    const cleared = {
      authorizedAmount: 0,
      expectedCashAmount: 0,
      outstandingPaidAmount: 0,
      pendingReplenishmentAmount: 0,
      reservedAmount: 0,
      pendingFundingAmount: 0,
      pendingReturnAmount: 0,
    };

    function closeService(
      balance: Record<string, number> = {},
      postedClosureReturns = 1,
      sheet: Record<string, unknown> = {},
      fund: Record<string, unknown> = {},
    ) {
      const ctx = createService();
      ctx.prisma.fund.findFirst.mockResolvedValue(fundRow({ status: FundStatus.FOR_CLOSURE, ...fund }));
      ctx.prisma.pcfRfCountSheet.findFirst.mockResolvedValueOnce({ ...closureSheet, ...sheet }).mockResolvedValueOnce({ id: 11n, sheetNo: 'PCCS-11' });
      ctx.prisma.acknowledgementReceipt.count.mockResolvedValue(postedClosureReturns);
      ctx.prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.CLOSED }));
      ctx.balance.getBalance.mockResolvedValue({ ...cleared, ...balance });
      return ctx;
    }

    it('closes a fund whose cash was returned and ends the custodian assignment', async () => {
      const { prisma, service } = closeService();
      await service.close(admin, '1', {});
      expect(prisma.fund.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: FundStatus.CLOSED, closedAt: expect.any(Date) }) }),
      );
      expect(prisma.fundCustodianAssignment.updateMany).toHaveBeenCalledWith({
        where: { fundId: 1n, effectiveTo: null },
        data: { effectiveTo: expect.any(Date) },
      });
    });

    it.each([
      ['outstanding vouchers', { outstandingPaidAmount: 300 }, 1, 'Replenish or cancel every outstanding voucher'],
      ['cash not yet returned', { authorizedAmount: 6000, expectedCashAmount: 6000 }, 0, 'closure return receipt'],
      ['a pending return', { pendingReturnAmount: 6000 }, 0, 'Post or cancel the pending payments'],
    ])('is blocked by %s', async (_label, balance, posted, message) => {
      const { service } = closeService(balance, posted);
      await expect(service.close(admin, '1', {})).rejects.toThrow(message);
    });

    it('links the closure count sheet to the closed fund', async () => {
      const { prisma, service } = closeService();
      await service.close(admin, '1', {});
      expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ closureCountSheetId: 11n }) }));
    });

    it('rejects a closure count counted before the current closure was initiated', async () => {
      const { service } = closeService({}, 1, {}, { closureInitiatedAt: new Date('2026-11-28T00:00:00Z') });
      await expect(service.close(admin, '1', {})).rejects.toThrow('counted before this closure was initiated');
    });

    it('needs a posted closure return when the final count found cash', async () => {
      const { service } = closeService({}, 0);
      await expect(service.close(admin, '1', {})).rejects.toThrow('post its closure return receipt');
    });

    it('closes without a return receipt when the final count found no cash and a posted write-off cleared the allocation', async () => {
      const { service, prisma } = closeService({ authorizedAmount: 500, settlementAdjustmentAmount: -500 }, 0, { totalCashOnHand: 0 });
      await service.close(admin, '1', {});
      expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: FundStatus.CLOSED }) }));
    });

    it('is blocked by a newer approved count of another purpose', async () => {
      const ctx = createService();
      ctx.prisma.fund.findFirst.mockResolvedValue(fundRow({ status: FundStatus.FOR_CLOSURE }));
      ctx.prisma.pcfRfCountSheet.findFirst.mockResolvedValueOnce(closureSheet).mockResolvedValueOnce({ id: 12n, sheetNo: 'PCCS-12' });
      await expect(ctx.service.close(admin, '1', {})).rejects.toThrow('superseded by count sheet PCCS-12');
    });

    it('needs an approved closure count', async () => {
      const ctx = createService();
      ctx.prisma.fund.findFirst.mockResolvedValue(fundRow({ status: FundStatus.FOR_CLOSURE }));
      ctx.prisma.pcfRfCountSheet.findFirst.mockResolvedValue(null);
      await expect(ctx.service.close(admin, '1', {})).rejects.toThrow('Approve the closure count');
    });

    it.each([-500, 500])('closes after a posted %s settlement and return of the actual remaining cash', async (adjustment) => {
      const { service, lifecycle, prisma } = closeService({ authorizedAmount: -adjustment, settlementAdjustmentAmount: adjustment });
      lifecycle.getCountSheetSettlement.mockResolvedValue({
        status: 'SETTLED',
        settledAmount: Math.abs(adjustment),
        varianceAmount: Math.abs(adjustment),
        documents: [],
      });
      await service.close(admin, '1', {});
      expect(prisma.fund.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: FundStatus.CLOSED, authorizedAmount: expect.anything() }) }),
      );
    });

    it('rejects an unexplained allocation remainder even when expected cash is zero', async () => {
      const { service } = closeService({ authorizedAmount: 500, settlementAdjustmentAmount: 0 });
      await expect(service.close(admin, '1', {})).rejects.toThrow('Post the closure return');
    });
  });
});

// Decision 2026-12-15: a new fund starts from the Petty Cash Fund or Revolving Fund default account.
describe('funding options', () => {
  it('lists only funds with an approved limit and a remaining balance, with the remaining amount', async () => {
    const { service, prisma, balance } = createService();
    prisma.fund.findMany.mockResolvedValue([
      fundRow({ id: 1n, authorizedLimitAmount: 10000 }),
      fundRow({ id: 2n, fundCode: 'PCF000002', authorizedLimitAmount: 5000 }),
      fundRow({ id: 3n, fundCode: 'PCF000003', authorizedLimitAmount: null }),
    ]);
    balance.getBalance.mockImplementation(async (_companyId: number, fundId: bigint) =>
      fundId === 1n ? { authorizedAmount: 6000, pendingFundingAmount: 1000 } : { authorizedAmount: 5000, pendingFundingAmount: 0 },
    );

    const result = await service.findOptions(admin, { statuses: [FundStatus.PENDING, FundStatus.ACTIVE], forFunding: true });

    expect(result.funds).toEqual([expect.objectContaining({ id: '1', remainingFundingAmount: 3000 })]);
  });
});

describe('default fund accounts', () => {
  const account = (id: bigint, overrides: Record<string, unknown> = {}) => ({
    id,
    accountCode: `C${id}`,
    accountTitle: `Account ${id}`,
    status: ChartAccountStatus.ACTIVE,
    deletedAt: null,
    accountType: ChartAccountType.ASSET,
    isPostingAccount: true,
    ...overrides,
  });

  it('reads both roles from Default Accounts and drops an account that no longer fits', async () => {
    const { service, prisma } = createService();
    prisma.companyAccountMapping = {
      findUnique: jest.fn(({ where }: { where: { companyId_moduleCode_accountRole: { accountRole: string } } }) => {
        const role = where.companyId_moduleCode_accountRole.accountRole;
        if (role === 'PETTY_CASH_FUND') return { chartAccount: account(51n) };
        if (role === 'CASH_OVER') return { chartAccount: account(53n, { accountType: ChartAccountType.REVENUE }) };
        if (role === 'CASH_SHORT') return null;
        return { chartAccount: account(52n, { isPostingAccount: false }) };
      }),
    };

    await expect(service.findDefaultAccounts(admin)).resolves.toEqual({
      PETTY_CASH: { accountId: '51', accountCode: 'C51', accountTitle: 'Account 51' },
      REVOLVING_FUND: null,
      cashOver: { accountId: '53', accountCode: 'C53', accountTitle: 'Account 53' },
      cashShort: null,
    });
  });
});

describe('authorized fund amount on save', () => {
  it('requests the limit for a new fund and returns the reloaded fund', async () => {
    const { service, prisma, fundLimit } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(null).mockResolvedValue(fundRow({ authorizedLimitAmount: 10000 }));
    prisma.fund.create.mockResolvedValue(fundRow());
    fundLimit.request.mockResolvedValue({ id: 1n });

    const result = await service.create(admin, { ...createDto, authorizedLimitAmount: 10000 });

    expect(fundLimit.request).toHaveBeenCalledWith(prisma, admin, expect.objectContaining({ id: 1n }), 10000);
    expect(result.fund).toMatchObject({ authorizedLimitAmount: 10000, pendingLimitRequest: null });
  });

  it('does not request a limit when none is entered', async () => {
    const { service, prisma, fundLimit } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow());

    await service.create(admin, createDto);

    expect(fundLimit.request).not.toHaveBeenCalled();
  });
});
