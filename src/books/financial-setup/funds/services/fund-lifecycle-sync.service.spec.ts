import { BadRequestException } from '@nestjs/common';
import { FundSourcePurpose, FundStatus } from '#gr8neo/prisma/books';
import { FundLifecycleSyncService } from './fund-lifecycle-sync.service';

const user = { id: 5 } as never;
const fund = {
  id: 1n,
  fundCode: 'PCF000001',
  status: FundStatus.PENDING as FundStatus,
  custodianPartyId: 9n,
  currencyCode: 'PHP',
  fundAccountId: 77n,
  authorizedLimitAmount: 10000 as number | null,
};

function setup(
  options: {
    fundRow?: Partial<typeof fund>;
    liveEstablishments?: number;
    authorizedAmount?: number;
    released?: number;
    liveOpening?: { transactionNo: string } | null;
    committed?: { authorizedAmount: number; pendingFundingAmount: number };
    selfAmount?: number | null;
  } = {},
) {
  const row = { ...fund, ...options.fundRow };
  const tx = {
    fundOpening: { findFirst: jest.fn().mockResolvedValue(options.liveOpening ?? null) },
    fund: { findFirst: jest.fn().mockResolvedValue(row), findUniqueOrThrow: jest.fn().mockResolvedValue(row), update: jest.fn() },
    cashVoucher: { count: jest.fn().mockResolvedValue(options.liveEstablishments ?? 0), findUnique: jest.fn(), findFirst: jest.fn() },
    disbursementVoucher: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(options.selfAmount == null ? null : { amount: options.selfAmount }),
      findUnique: jest.fn().mockResolvedValue({ companyId: 7, fundId: 1n, transactionNo: 'DV-1', details: [] }),
    },
    pettyCashVoucher: { count: jest.fn().mockResolvedValue(options.released ?? 0) },
    revolvingFund: { count: jest.fn().mockResolvedValue(0) },
    auditLog: { create: jest.fn() },
  };
  const balance = {
    lockFund: jest.fn(),
    refreshSnapshot: jest.fn().mockResolvedValue({ authorizedAmount: options.authorizedAmount ?? 0 }),
    getBalance: jest.fn().mockResolvedValue(options.committed ?? { authorizedAmount: 0, pendingFundingAmount: 0 }),
  };
  const core = { createAuditLog: jest.fn() };
  const service = new FundLifecycleSyncService(balance as never, core as never);
  return { tx, service, balance };
}

const input = {
  companyId: 7,
  target: 'DV' as const,
  fundId: 1n,
  purpose: FundSourcePurpose.ESTABLISHMENT,
  partyId: 9n,
  currencyCode: 'PHP',
  lines: [{ accountId: 77n, debit: 10000 }],
  isSubmission: true,
};

describe('FundLifecycleSyncService.validateFundSource', () => {
  it('accepts an establishment paid to the custodian and debiting the fund account', async () => {
    const { tx, service } = setup();
    await expect(service.validateFundSource(tx as never, input)).resolves.toBeUndefined();
  });

  it('locks the fund before counting establishments, so parallel payments are serialized', async () => {
    const { tx, service, balance } = setup();
    await service.validateFundSource(tx as never, input);
    expect(balance.lockFund).toHaveBeenCalledWith(tx, 1n);
    expect(balance.lockFund.mock.invocationCallOrder[0]).toBeLessThan(tx.cashVoucher.count.mock.invocationCallOrder[0]);
  });

  it.each([
    ['a second live establishment', { liveEstablishments: 1 }, input, 'already has an establishment payment'],
    [
      'an establishment of a fund being opened as an existing fund',
      { liveOpening: { transactionNo: 'PCF000001-OPN1' } },
      input,
      'being set up as an existing fund',
    ],
    ['an establishment of an active fund', { fundRow: { status: FundStatus.ACTIVE } }, input, 'already established'],
    ['an increase of a pending fund', {}, { ...input, purpose: FundSourcePurpose.INCREASE }, 'must be active'],
    ['a payee other than the custodian', {}, { ...input, partyId: 10n }, 'must be the fund custodian'],
    ['another currency', {}, { ...input, currencyCode: 'USD' }, 'fund currency'],
    ['a debit to another account', {}, { ...input, lines: [{ accountId: 78n, debit: 10000 }] }, 'debit the fund account only'],
  ])('rejects %s', async (_label, options, request, message) => {
    const { tx, service } = setup(options);
    await expect(service.validateFundSource(tx as never, request)).rejects.toThrow(message);
  });
});

describe('FundLifecycleSyncService Authorized Fund Amount cap', () => {
  it('rejects funding of a fund without an approved Authorized Fund Amount', async () => {
    const { tx, service } = setup({ fundRow: { authorizedLimitAmount: null } });
    await expect(service.validateFundSource(tx as never, input)).rejects.toThrow('Set and approve the Authorized Fund Amount');
  });

  it('rejects an increase above the limit and names what can still be added', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.ACTIVE }, committed: { authorizedAmount: 6000, pendingFundingAmount: 1000 } });
    await expect(
      service.validateFundSource(tx as never, { ...input, purpose: FundSourcePurpose.INCREASE, lines: [{ accountId: 77n, debit: 3500 }] }),
    ).rejects.toThrow('The amount entered exceeds the remaining authorized amount of 3,000.00.');
  });

  it('accepts an increase that reaches the limit exactly', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.ACTIVE }, committed: { authorizedAmount: 6000, pendingFundingAmount: 1000 } });
    await expect(
      service.validateFundSource(tx as never, { ...input, purpose: FundSourcePurpose.INCREASE, lines: [{ accountId: 77n, debit: 3000 }] }),
    ).resolves.toBeUndefined();
  });

  it('replaces the saved amount of the voucher being edited instead of counting it twice', async () => {
    const { tx, service } = setup({ committed: { authorizedAmount: 0, pendingFundingAmount: 10000 }, selfAmount: 10000 });
    await expect(service.validateFundSource(tx as never, { ...input, voucherId: 3n })).resolves.toBeUndefined();
  });

  it('does not check the cap while the voucher is only saved as draft', async () => {
    const { tx, service, balance } = setup({ fundRow: { authorizedLimitAmount: null } });
    await expect(service.validateFundSource(tx as never, { ...input, isSubmission: false })).resolves.toBeUndefined();
    expect(balance.getBalance).not.toHaveBeenCalled();
  });
});

describe('FundLifecycleSyncService.syncForVoucher', () => {
  it('activates a pending fund once funding is received', async () => {
    const { tx, service } = setup({ authorizedAmount: 10000 });
    await service.syncForVoucher(tx as never, user, 'DV', 3n);
    expect(tx.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: FundStatus.ACTIVE }) }));
  });

  it('refreshes the balance snapshot on every funding change, even when the status stays', async () => {
    const { tx, service, balance } = setup({ fundRow: { status: FundStatus.ACTIVE }, authorizedAmount: 15000 });
    await service.syncForVoucher(tx as never, user, 'DV', 3n);
    expect(balance.refreshSnapshot).toHaveBeenCalledWith(tx, 7, 1n);
    expect(tx.fund.update).not.toHaveBeenCalled();
  });

  it('keeps a pending fund pending while the funding check is unreleased', async () => {
    const { tx, service } = setup({ authorizedAmount: 0 });
    await service.syncForVoucher(tx as never, user, 'DV', 3n);
    expect(tx.fund.update).not.toHaveBeenCalled();
  });

  it('refuses to undo the funding of a fund that already released cash', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.ACTIVE }, authorizedAmount: 0, released: 1 });
    await expect(service.syncForVoucher(tx as never, user, 'DV', 3n)).rejects.toThrow(BadRequestException);
  });

  it('returns an active fund to pending when its only funding is undone before any release', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.ACTIVE }, authorizedAmount: 0 });
    await service.syncForVoucher(tx as never, user, 'DV', 3n);
    expect(tx.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: FundStatus.PENDING, activatedAt: null }) }));
  });
});

describe('FundLifecycleSyncService spending funds', () => {
  const active = { fundRow: { status: FundStatus.ACTIVE } };
  const request = { companyId: 7, fundId: 1n, classification: 'PETTY_CASH' as const, branchUnitId: 3, currencyCode: 'PHP' };
  const withCustodian = (tx: ReturnType<typeof setup>['tx'], row: Record<string, unknown>) =>
    tx.fund.findFirst.mockResolvedValue({
      ...fund,
      classification: 'PETTY_CASH',
      branchUnitId: 3,
      fundName: 'Head Office',
      ...row,
      custodianParty: { partyCodeNo: 'EMP-1', partyName: 'Ana' },
    });

  it('returns the fund and custodian snapshot of an active fund', async () => {
    const { tx, service } = setup(active);
    withCustodian(tx, { status: FundStatus.ACTIVE });
    await expect(service.resolveSpendingFund(tx as never, request)).resolves.toMatchObject({
      fundId: 1n,
      fundCodeSnapshot: 'PCF000001',
      custodianPartyId: 9n,
      custodianCodeSnapshot: 'EMP-1',
    });
  });

  it.each([
    ['a pending fund', { status: FundStatus.PENDING }, 'only an active fund'],
    ['a revolving fund on a petty cash voucher', { status: FundStatus.ACTIVE, classification: 'REVOLVING_FUND' }, 'Select a Petty Cash fund'],
    ['another branch', { status: FundStatus.ACTIVE, branchUnitId: 4 }, 'another branch'],
    ['another currency', { status: FundStatus.ACTIVE, currencyCode: 'USD' }, 'fund currency'],
  ])('rejects %s', async (_label, row, message) => {
    const { tx, service } = setup();
    withCustodian(tx, row);
    await expect(service.resolveSpendingFund(tx as never, request)).rejects.toThrow(message);
  });

  it('rejects a release larger than the cash on hand and locks the fund first', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.ACTIVE } });
    const balance = { lockFund: jest.fn(), getBalance: jest.fn().mockResolvedValue({ expectedCashAmount: 500, unencashedCheckAmount: 0 }) };
    const releasing = new FundLifecycleSyncService(balance as never, { createAuditLog: jest.fn() } as never);
    await expect(releasing.assertCashAvailable(tx as never, 7, 1n, 600)).rejects.toThrow('only 500.00 cash on hand');
    await expect(releasing.assertCashAvailable(tx as never, 7, 1n, 500)).resolves.toBeUndefined();
    expect(balance.lockFund).toHaveBeenCalledWith(tx, 1n);
    expect(service).toBeDefined();
  });

  it('never releases cash still held as an unencashed check (decision 2026-12-02)', async () => {
    const { tx } = setup({ fundRow: { status: FundStatus.ACTIVE } });
    const balance = { lockFund: jest.fn(), getBalance: jest.fn().mockResolvedValue({ expectedCashAmount: 10000, unencashedCheckAmount: 10000 }) };
    const service = new FundLifecycleSyncService(balance as never, {} as never);
    await expect(service.assertCashAvailable(tx as never, 7, 1n, 1)).rejects.toThrow('10,000.00 is still in checks not yet encashed');
  });

  it('rejects approving a voucher larger than the available amount (QA DEF-09) and locks the fund first', async () => {
    const balance = { lockFund: jest.fn(), getBalance: jest.fn().mockResolvedValue({ availableAmount: 10000 }) };
    const service = new FundLifecycleSyncService(balance as never, {} as never);
    const tx = {};
    await expect(service.assertReservationAvailable(tx as never, 7, 1n, 10000.01, 'PCV PCV000013')).rejects.toThrow(
      'The fund has only 10,000.00 available; PCV PCV000013 needs 10,000.01.',
    );
    await expect(service.assertReservationAvailable(tx as never, 7, 1n, 10000, 'PCV PCV000013')).resolves.toBeUndefined();
    expect(balance.lockFund).toHaveBeenCalledWith(tx, 1n);
  });

  it('says how much of the fund is held in checks not yet cleared when approval is refused (decision 2026-12-02)', async () => {
    const balance = { lockFund: jest.fn(), getBalance: jest.fn().mockResolvedValue({ availableAmount: 0, unencashedCheckAmount: 2000 }) };
    const service = new FundLifecycleSyncService(balance as never, {} as never);
    await expect(service.assertReservationAvailable({} as never, 7, 1n, 1000, 'RF RF000001')).rejects.toThrow(
      'The fund has only 0.00 available; RF RF000001 needs 1,000.00. 2,000.00 is still in checks not yet encashed; mark them Cleared in Cash and Check Release to make it available.',
    );
  });

  it.each([FundStatus.SUSPENDED, FundStatus.FOR_CLOSURE, FundStatus.CLOSED, FundStatus.PENDING])('blocks cash release from a %s fund', async (status) => {
    const { tx } = setup({ fundRow: { status } });
    const balance = { lockFund: jest.fn(), getBalance: jest.fn() };
    const service = new FundLifecycleSyncService(balance as never, {} as never);
    await expect(service.assertCashAvailable(tx as never, 7, 1n, 100)).rejects.toThrow('no new cash');
    expect(balance.getBalance).not.toHaveBeenCalled();
  });

  it('waits for the fund lock before reading cash for a competing release', async () => {
    const { tx } = setup({ fundRow: { status: FundStatus.ACTIVE } });
    let unlock!: () => void;
    const lock = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const balance = { lockFund: jest.fn(() => lock), getBalance: jest.fn().mockResolvedValue({ expectedCashAmount: 100, unencashedCheckAmount: 0 }) };
    const service = new FundLifecycleSyncService(balance as never, {} as never);
    const release = service.assertCashAvailable(tx as never, 7, 1n, 100);
    expect(balance.getBalance).not.toHaveBeenCalled();
    unlock();
    await release;
    expect(balance.getBalance).toHaveBeenCalledWith(7, 1n, { client: tx });
  });
});

describe('FundLifecycleSyncService replenishment closing', () => {
  function closing(options: { received: number; pcrStatus: string; pcvStatus: string; covered: number }) {
    const receivedAt = new Date('2026-11-27T06:00:00Z');
    const tx = {
      fund: { findUniqueOrThrow: jest.fn().mockResolvedValue({ ...fund, status: FundStatus.ACTIVE }), update: jest.fn() },
      disbursementVoucher: {
        findUnique: jest.fn().mockResolvedValue({
          companyId: 7,
          fundId: null,
          transactionNo: 'DV-9',
          details: [{ pettyCashReplenishmentId: 40n, revolvingFundReplenishmentId: null }],
        }),
      },
      pettyCashReplenishment: {
        findMany: jest.fn().mockResolvedValue([{ id: 40n, amount: 4000, status: options.pcrStatus, fundId: 1n, transactionNo: 'PCR-1' }]),
        update: jest.fn(),
      },
      pettyCashReplenishmentDetail: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ pettyCashVoucherId: 30n }])
          .mockResolvedValueOnce(options.covered ? [{ netPayableAmount: options.covered, replenishment: { closedAt: receivedAt } }] : []),
      },
      pettyCashVoucher: { findUnique: jest.fn().mockResolvedValue({ amount: 4000, status: options.pcvStatus }), update: jest.fn() },
      auditLog: { create: jest.fn() },
    };
    const balance = {
      refreshSnapshot: jest.fn().mockResolvedValue({ authorizedAmount: 10000 }),
      findReplenishmentReceipts: jest.fn().mockResolvedValue(options.received ? [{ amount: options.received, receivedAt, sourceId: '40' }] : []),
    };
    const service = new FundLifecycleSyncService(balance as never, { createAuditLog: jest.fn() } as never);
    return { tx, service, balance, receivedAt };
  }

  it('closes a fully received replenishment and the voucher it covers, at the receipt time, and refreshes the fund', async () => {
    const { tx, service, balance, receivedAt } = closing({ received: 4000, pcrStatus: 'APPROVED', pcvStatus: 'APPROVED', covered: 4000 });
    await service.syncForVoucher(tx as never, user, 'DV', 9n);
    expect(tx.pettyCashReplenishment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CLOSED', closedAt: receivedAt }) }),
    );
    expect(tx.pettyCashVoucher.update).toHaveBeenCalledWith({ where: { id: 30n }, data: { status: 'CLOSED', closedAt: receivedAt } });
    expect(balance.refreshSnapshot).toHaveBeenCalledWith(tx, 7, 1n);
  });

  it('keeps a partly received replenishment open', async () => {
    const { tx, service } = closing({ received: 2000, pcrStatus: 'APPROVED', pcvStatus: 'APPROVED', covered: 0 });
    await service.syncForVoucher(tx as never, user, 'DV', 9n);
    expect(tx.pettyCashReplenishment.update).not.toHaveBeenCalled();
    expect(tx.pettyCashVoucher.update).not.toHaveBeenCalled();
  });

  it('reopens a closed replenishment and its voucher when the payment is undone', async () => {
    const { tx, service } = closing({ received: 0, pcrStatus: 'CLOSED', pcvStatus: 'CLOSED', covered: 0 });
    await service.syncForVoucher(tx as never, user, 'DV', 9n);
    expect(tx.pettyCashReplenishment.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'APPROVED', closedAt: null }) }),
    );
    expect(tx.pettyCashVoucher.update).toHaveBeenCalledWith({ where: { id: 30n }, data: { status: 'APPROVED', closedAt: null } });
  });
});

describe('FundLifecycleSyncService fund documents', () => {
  const activeFund = { ...fund, status: FundStatus.ACTIVE as FundStatus };
  const baseBalance = {
    authorizedAmount: 10000,
    expectedCashAmount: 6000,
    availableAmount: 6000,
    reservedAmount: 0,
    outstandingPaidAmount: 4000,
    pendingReplenishmentAmount: 0,
    pendingReturnAmount: 0,
    pendingFundingAmount: 0,
  };
  const receipt = {
    companyId: 7,
    transactionNo: 'AR-1',
    status: 'DRAFT',
    currencyCode: 'PHP',
    partyId: 9n,
    fundId: 1n,
    fundReturnPurpose: 'DECREASE',
    pcfRfCountSheetId: null,
  };
  const shortageSheet = {
    id: 9n,
    sheetNo: 'PCCS-9',
    status: 'APPROVED',
    fundId: 1n,
    countResult: 'SHORTAGE',
    overShortAmount: -500,
    currencyCode: 'PHP',
    fund: { fundAccountId: 77n },
  };

  function documents(
    options: {
      fundRow?: object;
      receiptRow?: object;
      effect?: number;
      balance?: object;
      sheet?: object | null;
      newerSheet?: { sheetNo: string } | null;
      settlementEffects?: Record<string, number>;
      liveClosures?: number;
    } = {},
  ) {
    const receiptRow = { ...receipt, ...options.receiptRow };
    const tx = {
      fund: { findFirst: jest.fn().mockResolvedValue({ ...activeFund, ...options.fundRow }) },
      acknowledgementReceipt: {
        findUnique: jest.fn().mockResolvedValue(receiptRow),
        count: jest.fn().mockResolvedValue(options.liveClosures ?? 0),
        findMany: jest.fn().mockResolvedValue([{ id: 3n, transactionNo: 'AR-1', status: receiptRow.status }]),
      },
      officialReceipt: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      collectionReceipt: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      pcfRfCountSheet: {
        findFirst: jest.fn(async (args: { where: { id?: { not?: bigint } } }) =>
          args.where.id?.not !== undefined ? (options.newerSheet ?? null) : options.sheet === undefined ? shortageSheet : options.sheet,
        ),
      },
    };
    const effects = options.settlementEffects ?? { 'AR:3': options.effect ?? -2000 };
    const balance = {
      lockFund: jest.fn(),
      getBalance: jest.fn().mockResolvedValue({ ...baseBalance, ...options.balance }),
      documentAccountEffects: jest.fn().mockResolvedValue(new Map(Object.entries(effects))),
    };
    const service = new FundLifecycleSyncService(balance as never, { createAuditLog: jest.fn() } as never);
    return { tx, service };
  }
  const check = (ctx: ReturnType<typeof documents>, isSubmission = true) => ctx.service.checkFundDocumentLink(ctx.tx as never, 'AR', 3n, { isSubmission });

  it('accepts a decrease that credits the fund account within the available cash', async () => {
    await expect(check(documents({ balance: { pendingReturnAmount: 2000 } }))).resolves.toBeUndefined();
  });

  it.each([
    ['more than the available cash', { effect: -7000, balance: { pendingReturnAmount: 7000 } }, 'has only 6,000.00 available'],
    ['the whole allocation', { effect: -6000, balance: { authorizedAmount: 6000, pendingReturnAmount: 6000 } }, 'Close the fund instead'],
    ['no credit to the fund account', { effect: 0 }, 'must credit the fund account'],
    ['a payer other than the custodian', { receiptRow: { partyId: 10n } }, 'must be the fund custodian'],
    ['a pending fund', { fundRow: { status: FundStatus.PENDING } }, 'only an active or suspended fund can be decreased'],
  ])('rejects a decrease with %s', async (_label, options, message) => {
    await expect(check(documents(options))).rejects.toThrow(message);
  });

  it('judges a posted return against the balance before it (approval re-check)', async () => {
    const posted = documents({ receiptRow: { status: 'POSTED' }, balance: { authorizedAmount: 8000, expectedCashAmount: 4000, availableAmount: 4000 } });
    await expect(check(posted)).resolves.toBeUndefined();
  });

  it('requires a closure return of the full expected cash after replenishment', async () => {
    const closing = { fundRow: { status: FundStatus.FOR_CLOSURE }, receiptRow: { fundReturnPurpose: 'CLOSURE' } };
    await expect(check(documents({ ...closing, effect: -6000, balance: { pendingReturnAmount: 6000 } }))).rejects.toThrow('Replenish or cancel');
    await expect(check(documents({ ...closing, effect: -1000, balance: { outstandingPaidAmount: 0, pendingReturnAmount: 1000 } }))).rejects.toThrow(
      'full expected cash (6,000.00)',
    );
    await expect(check(documents({ ...closing, effect: -6000, balance: { outstandingPaidAmount: 0, pendingReturnAmount: 6000 } }))).resolves.toBeUndefined();
  });

  it('allows only one live closure return and needs a fund being closed', async () => {
    const second = documents({ fundRow: { status: FundStatus.FOR_CLOSURE }, receiptRow: { fundReturnPurpose: 'CLOSURE' }, liveClosures: 1 });
    await expect(check(second, false)).rejects.toThrow('already has a closure return');
    await expect(check(documents({ receiptRow: { fundReturnPurpose: 'CLOSURE' } }), false)).rejects.toThrow('Initiate the closure');
  });

  describe('count sheet settlement', () => {
    const settlementRow = { fundId: null, fundReturnPurpose: null, pcfRfCountSheetId: 9n };

    it('accepts a write-off up to the shortage', async () => {
      await expect(check(documents({ receiptRow: settlementRow, settlementEffects: { 'AR:3': -500 } }))).resolves.toBeUndefined();
    });

    it('requires a write-off to debit Cash Short when configured, independently of Cash Over', async () => {
      const ctx = documents({
        receiptRow: settlementRow,
        sheet: { ...shortageSheet, fund: { fundAccountId: 77n, cashOverAccountId: 55n, cashShortAccountId: 66n } },
        settlementEffects: { 'AR:3': -500 },
      });
      const balance = (ctx.service as unknown as { fundBalance: { documentAccountEffects: jest.Mock } }).fundBalance;
      balance.documentAccountEffects.mockImplementation(
        async (_tx: unknown, _companyId: number, accountId: bigint) => new Map([['AR:3', accountId === 66n ? 500 : -500]]),
      );
      await expect(check(ctx)).resolves.toBeUndefined();
      balance.documentAccountEffects.mockImplementation(
        async (_tx: unknown, _companyId: number, accountId: bigint) => new Map([['AR:3', accountId === 66n ? 0 : -500]]),
      );
      await expect(check(ctx)).rejects.toThrow("must debit the fund's Cash Short account");
    });

    it('rejects a write-off on a count superseded by a newer approved count, but still accepts a repayment', async () => {
      const newerSheet = { sheetNo: 'PCCS-10' };
      await expect(check(documents({ receiptRow: settlementRow, newerSheet, settlementEffects: { 'AR:3': -500 } }))).rejects.toThrow(
        'superseded by count sheet PCCS-10',
      );
      const repayment = documents({ receiptRow: settlementRow, newerSheet, settlementEffects: { 'AR:3': 500, 'JV:4': -500 } });
      repayment.tx.journalVoucher.findMany.mockResolvedValue([{ id: 4n, transactionNo: 'JV-4', status: 'POSTED' }] as never);
      await expect(check(repayment)).resolves.toBeUndefined();
    });

    it('does not restore a shortage against a write-off that is still awaiting posting', async () => {
      const ctx = documents({ receiptRow: settlementRow, settlementEffects: { 'AR:3': 500, 'JV:4': -500 } });
      ctx.tx.journalVoucher.findMany.mockResolvedValue([{ id: 4n, transactionNo: 'JV-4', status: 'FOR_APPROVAL' }] as never);
      await expect(check(ctx)).rejects.toThrow('cannot exceed the 0.00 shortage already settled');
      ctx.tx.journalVoucher.findMany.mockResolvedValue([{ id: 4n, transactionNo: 'JV-4', status: 'POSTED' }] as never);
      await expect(check(ctx)).resolves.toBeUndefined();
    });

    it.each([
      ['more than the shortage', { settlementEffects: { 'AR:3': -600 } }, 'exceed its 500.00 shortage'],
      ['a restoration before any write-off', { settlementEffects: { 'AR:3': 500 } }, 'cannot exceed the 0.00 shortage already settled'],
      ['a document that does not touch the fund account', { settlementEffects: { 'AR:3': 0 } }, 'must debit or credit the fund account'],
      ['an unapproved sheet', { sheet: { ...shortageSheet, status: 'FOR_APPROVAL' } }, 'must be approved'],
      ['a balanced sheet', { sheet: { ...shortageSheet, countResult: 'BALANCED', overShortAmount: 0 } }, 'nothing to settle'],
    ])('rejects %s', async (_label, options, message) => {
      await expect(check(documents({ receiptRow: settlementRow, ...options }))).rejects.toThrow(message);
    });

    describe('overage (decision 2026-12-02)', () => {
      const overageSheet = {
        ...shortageSheet,
        countResult: 'OVERAGE',
        overShortAmount: 500,
        fund: { fundAccountId: 77n, fundCode: 'PCF-1', cashOverAccountId: 55n },
      };
      function overage(fundEffects: Record<string, number>, options: { overShortCredit?: number; sheet?: object } = {}) {
        const ctx = documents({ receiptRow: settlementRow, sheet: { ...overageSheet, ...options.sheet }, settlementEffects: fundEffects });
        const balance = (ctx.service as unknown as { fundBalance: { documentAccountEffects: jest.Mock } }).fundBalance;
        balance.documentAccountEffects.mockImplementation(async (_client: unknown, _companyId: number, accountId: bigint) =>
          accountId === 55n ? new Map([['AR:3', -(options.overShortCredit ?? 0)]]) : new Map(Object.entries(fundEffects)),
        );
        return ctx;
      }

      it('recognizes an overage only as Dr Fund / Cr the configured Cash Over account', async () => {
        await expect(check(overage({ 'AR:3': 500 }, { overShortCredit: 500 }))).resolves.toBeUndefined();
        await expect(check(overage({ 'AR:3': 500 }))).rejects.toThrow("must credit the fund's Cash Over account");
        const unset = overage({ 'AR:3': 500 }, { sheet: { fund: { fundAccountId: 77n, fundCode: 'PCF-1', cashOverAccountId: null } } });
        await expect(check(unset)).rejects.toThrow('Set the Cash Over account of fund PCF-1');
      });

      it('returns excess only up to the posted recognition less the amount kept in the fund', async () => {
        const recognized = (ctx: ReturnType<typeof overage>) =>
          ctx.tx.journalVoucher.findMany.mockResolvedValue([{ id: 4n, transactionNo: 'JV-4', status: 'POSTED' }] as never);
        const partial = overage({ 'AR:3': -200, 'JV:4': 500 });
        recognized(partial);
        await expect(check(partial)).resolves.toBeUndefined();
        const kept = overage({ 'AR:3': -200, 'JV:4': 500 }, { sheet: { retainedExcessAmount: 400 } });
        recognized(kept);
        await expect(check(kept)).rejects.toThrow('cannot exceed the 100.00 overage already recognized and not retained');
      });

      it('tracks returned, kept and pending excess', async () => {
        const ctx = overage({ 'AR:3': -200, 'JV:4': 500 }, { sheet: { retainedExcessAmount: 100 } });
        ctx.tx.acknowledgementReceipt.findMany.mockResolvedValue([{ id: 3n, transactionNo: 'AR-1', status: 'POSTED' }] as never);
        ctx.tx.journalVoucher.findMany.mockResolvedValue([{ id: 4n, transactionNo: 'JV-4', status: 'POSTED' }] as never);
        await expect(ctx.service.getCountSheetSettlement(ctx.tx as never, 7, { ...overageSheet, retainedExcessAmount: 100 })).resolves.toMatchObject({
          status: 'SETTLED',
          settledAmount: 500,
          restoredAmount: 200,
          retainedAmount: 100,
          remainingExcessAmount: 200,
        });
      });
    });

    it('derives SETTLED from posted write-offs only', async () => {
      const posted = documents({ receiptRow: { ...settlementRow, status: 'POSTED' }, settlementEffects: { 'AR:3': -500 } });
      await expect(posted.service.getCountSheetSettlement(posted.tx as never, 7, shortageSheet)).resolves.toMatchObject({
        status: 'SETTLED',
        settledAmount: 500,
      });
      const draft = documents({ receiptRow: settlementRow, settlementEffects: { 'AR:3': -500 } });
      await expect(draft.service.getCountSheetSettlement(draft.tx as never, 7, shortageSheet)).resolves.toMatchObject({
        status: 'UNSETTLED',
        settledAmount: 0,
      });
    });
  });
});

describe('FundLifecycleSyncService closing and closed funds', () => {
  it('refuses a cash change to a closed fund', async () => {
    const { tx, service } = setup({ fundRow: { status: FundStatus.CLOSED }, authorizedAmount: 500 });
    await expect(service.syncForVoucher(tx as never, user, 'DV', 3n)).rejects.toThrow('is closed');
  });

  it('lets a closing fund be replenished but not pay new vouchers', async () => {
    const { tx, service } = setup();
    tx.fund.findFirst.mockResolvedValue({
      ...fund,
      status: FundStatus.FOR_CLOSURE,
      classification: 'PETTY_CASH',
      branchUnitId: null,
      fundName: 'Head Office Petty Cash',
      custodianParty: { partyCodeNo: 'EMP-9', partyName: 'Ana' },
    });
    const request = { companyId: 7, fundId: 1n, classification: 'PETTY_CASH' as never, branchUnitId: null, currencyCode: 'PHP' };
    await expect(service.resolveSpendingFund(tx as never, request)).rejects.toThrow('only an active fund can pay new vouchers');
    await expect(service.resolveSpendingFund(tx as never, { ...request, isReplenishment: true })).resolves.toMatchObject({ fundId: 1n });
  });
});
