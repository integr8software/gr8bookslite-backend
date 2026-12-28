import { BadRequestException } from '@nestjs/common';
import { FundClassification, FundOpeningItemSource, FundOpeningStatus, FundStatus } from '#gr8neo/prisma/books';
import { resolveTransactionNumberForCompanyBranch } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { FundOpeningService } from './fund-opening.service';

jest.mock('../../../../common/utils/module-access.util', () => ({ getActiveCompanyId: jest.fn(() => 7) }));
jest.mock('../../../../common/utils/module-permissions.util', () => ({ ensureModuleAction: jest.fn() }));
jest.mock('../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  resolveTransactionNumberForCompanyBranch: jest.fn(),
}));

const user = { id: 5 } as never;
const fundRow = {
  id: 1n,
  companyId: 7,
  branchUnitId: 3,
  fundCode: 'PCF000001',
  fundName: 'Head Office Petty Cash',
  classification: FundClassification.PETTY_CASH,
  status: FundStatus.PENDING as FundStatus,
  custodianPartyId: 12n,
  custodianParty: { id: 12n, partyCodeNo: 'EMP-0012', partyName: 'Ana Custodian', firstName: null, lastName: null },
  currencyCode: 'PHP',
  fundAccountId: 77n,
  fundAccount: { id: 77n, accountCode: '1010101000', accountTitle: 'Petty Cash Fund' },
  closureInitiatedAt: null,
};
const evidence = [{ fileName: 'pcv-0012.pdf' }];
const external = (overrides: Record<string, unknown> = {}) => ({
  sourceType: FundOpeningItemSource.EXTERNAL,
  externalReferenceNo: 'OLD-PCV-0012',
  voucherDate: '2025-01-20',
  supplierName: 'Office Depot',
  grossAmount: 2240,
  vatAmount: 240,
  atcAmount: 0,
  netPayableAmount: 2240,
  remainingAmount: 2000,
  attachments: evidence,
  ...overrides,
});
const appVoucher = {
  id: 44n,
  companyId: 7,
  branchUnitId: 3,
  transactionNo: 'PCV000044',
  documentDate: new Date('2025-01-10'),
  currencyCode: 'PHP',
  amount: 500,
  status: 'APPROVED',
  fundId: null,
  releasedAt: new Date('2025-01-10T02:00:00Z'),
  deletedAt: null,
  partyNameSnapshot: 'Juan Requestor',
  remarks: 'Courier',
};

type Options = {
  establishments?: number;
  approver?: boolean;
  appVouchers?: (typeof appVoucher)[];
  usedLines?: Array<{ pettyCashVoucherId: bigint }>;
  takenReferences?: Array<{ externalReferenceNo: string }>;
  laterVouchers?: number;
  fund?: Partial<typeof fundRow>;
};

function setup(options: Options = {}) {
  let opening: Record<string, any> | null = null;
  const materialize = (data: Record<string, any>) => {
    const { items, ...rest } = data;
    const created = items?.create ?? opening?.items ?? [];
    opening = {
      id: 30n,
      fundId: 1n,
      companyId: 7,
      status: FundOpeningStatus.DRAFT,
      createdAt: new Date(),
      submittedAt: null,
      approvedAt: null,
      approvedByUserId: null,
      disapprovedAt: null,
      cancelledAt: null,
      cancelReason: null,
      ...opening,
      ...rest,
      items: created.map((item: Record<string, any>, index: number) => ({
        id: BigInt(index + 1),
        pettyCashVoucher: null,
        revolvingFund: null,
        ...item,
      })),
    };
    return opening;
  };
  const isLive = () => opening && [FundOpeningStatus.DRAFT, FundOpeningStatus.FOR_APPROVAL, FundOpeningStatus.APPROVED].includes(opening.status);
  const count = (value = 0) => ({ count: jest.fn().mockResolvedValue(value) });
  const tx = {
    fund: { findFirst: jest.fn().mockResolvedValue({ ...fundRow, ...options.fund }) },
    fundOpening: {
      findFirst: jest.fn(async () => (isLive() ? opening : null)),
      findMany: jest.fn(async () => (opening ? [opening] : [])),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(async ({ data }) => materialize(data)),
      update: jest.fn(async ({ data }) => materialize(data)),
      findUniqueOrThrow: jest.fn(async () => opening),
    },
    fundOpeningItem: { findMany: jest.fn().mockResolvedValue(options.takenReferences ?? []), update: jest.fn() },
    cashVoucher: count(options.establishments),
    disbursementVoucher: count(),
    pettyCashVoucher: {
      updateMany: jest.fn(),
      findMany: jest.fn(async ({ where }) => (where.id ? (options.appVouchers ?? []) : [])),
      create: jest.fn().mockResolvedValue({ id: 501n }),
      update: jest.fn().mockResolvedValue({ transactionNo: 'PCV000044' }),
      count: jest.fn().mockResolvedValue(options.laterVouchers ?? 0),
    },
    pettyCashReplenishmentDetail: { findMany: jest.fn().mockResolvedValue(options.usedLines ?? []) },
    pettyCashReplenishment: count(),
    pcfRfCountSheet: count(),
    officialReceipt: count(),
    collectionReceipt: count(),
    acknowledgementReceipt: count(),
    journalVoucher: count(),
    fundCustodianAssignment: count(1),
    approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
    approverSetup: {
      findFirst: jest.fn().mockResolvedValue(options.approver ? { type: 'Level-based', approvers: [{ sequence: 1, userId: 2 }] } : null),
    },
    auditLog: { create: jest.fn() },
  };
  const prisma = { persistence: { ...tx, $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)) } };
  const core = { assertCompanyAccess: jest.fn(), numberingReferences: jest.fn(), createAuditLog: jest.fn() };
  const fundBalance = { lockFund: jest.fn() };
  const fundLifecycle = { syncFund: jest.fn(), assertWithinAuthorizedLimit: jest.fn() };
  const service = new FundOpeningService(prisma as never, core as never, fundBalance as never, fundLifecycle as never);
  return { service, tx, fundBalance, fundLifecycle, getOpening: () => opening };
}

const draft = (items: unknown[], cashAmount = 8000, authorizedAmount = 10000) => ({
  openingCutoffAt: '2025-01-31T08:00',
  authorizedAmount,
  cashAmount,
  items: items as never,
});

describe('FundOpeningService (Existing Fund opening, decision 2026-12-01)', () => {
  beforeEach(() => jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValue('PCV000501'));

  it('accepts ₱8,000 cash + ₱2,000 outstanding = ₱10,000 and, with no approval rule, approves and activates without payment or journal', async () => {
    const { service, tx, fundLifecycle, getOpening } = setup();
    const result = await service.save(user, '1', { ...draft([external()]), submit: true });

    expect(result.opening.status).toBe(FundOpeningStatus.APPROVED);
    expect(getOpening()!.outstandingAmount.toString()).toBe('2000');
    const created = tx.pettyCashVoucher.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      status: 'APPROVED',
      openingSource: FundOpeningItemSource.EXTERNAL,
      externalReferenceNo: 'OLD-PCV-0012',
      fundId: 1n,
      fundOpeningId: 30n,
      releasedAt: new Date('2025-01-31T00:00:00Z'),
    });
    expect(created.amount.toString()).toBe('2000');
    const line = created.details.create[0];
    expect(line).toMatchObject({ disbursementAccountId: 77n, partyNameSnapshot: 'Office Depot' });
    expect(line.vatAmount).toBeUndefined();
    expect(line.netPayableAmount.toString()).toBe('2000');
    expect(fundLifecycle.syncFund).toHaveBeenCalledTimes(1);
    expect(tx.fundOpeningItem.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { pettyCashVoucherId: 501n } });
  });

  it('supports a cash-only opening', async () => {
    const { service, tx } = setup();
    const result = await service.save(user, '1', { ...draft([], 10000), submit: true });
    expect(result.opening.status).toBe(FundOpeningStatus.APPROVED);
    expect(tx.pettyCashVoucher.create).not.toHaveBeenCalled();
  });

  it('blocks submission when ₱7,900 cash + ₱2,000 outstanding does not equal ₱10,000', async () => {
    const { service, fundLifecycle } = setup();
    await expect(service.save(user, '1', { ...draft([external()], 7900), submit: true })).rejects.toThrow('must equal the authorized allocation 10000.00');
    expect(fundLifecycle.syncFund).not.toHaveBeenCalled();
  });

  it('checks the allocation against the Authorized Fund Amount on submit', async () => {
    const { service, fundLifecycle } = setup();
    fundLifecycle.assertWithinAuthorizedLimit.mockRejectedValue(new BadRequestException('above its Authorized Fund Amount'));
    await expect(service.save(user, '1', { ...draft([external()]), submit: true })).rejects.toThrow('above its Authorized Fund Amount');
    expect(fundLifecycle.assertWithinAuthorizedLimit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 1n }), 10000);
  });

  it('waits For Approval when an approval rule applies: no fund effect until approved', async () => {
    const { service, tx, fundLifecycle } = setup({ approver: true });
    const result = await service.save(user, '1', { ...draft([external()]), submit: true });
    expect(result.opening.status).toBe(FundOpeningStatus.FOR_APPROVAL);
    expect(tx.pettyCashVoucher.create).not.toHaveBeenCalled();
    expect(fundLifecycle.syncFund).not.toHaveBeenCalled();
  });

  it('adopts an eligible app voucher without releasing it again and mixes it with an external voucher', async () => {
    const { service, tx } = setup({ appVouchers: [appVoucher] });
    await service.save(user, '1', {
      ...draft([{ sourceType: FundOpeningItemSource.APP_VOUCHER, voucherId: '44', remainingAmount: 500 }, external({ remainingAmount: 1500 })]),
      submit: true,
    });
    const adoption = tx.pettyCashVoucher.update.mock.calls[0][0];
    expect(adoption).toMatchObject({ where: { id: 44n }, data: { fundId: 1n, openingSource: FundOpeningItemSource.APP_VOUCHER, fundOpeningId: 30n } });
    expect(adoption.data).not.toHaveProperty('releasedAt');
    expect(tx.pettyCashVoucher.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'a partly replenished app voucher',
      { appVouchers: [appVoucher], usedLines: [{ pettyCashVoucherId: 44n }] },
      'partly replenished vouchers cannot be adopted',
    ],
    ['an app voucher in another currency', { appVouchers: [{ ...appVoucher, currencyCode: 'USD' }] }, 'not the fund currency'],
    ['an app voucher of another branch', { appVouchers: [{ ...appVoucher, branchUnitId: 4 }] }, 'belongs to another branch'],
    ['an app voucher already paid from a fund', { appVouchers: [{ ...appVoucher, fundId: 2n as never }] }, 'already paid from a fund'],
    ['an app voucher not released', { appVouchers: [{ ...appVoucher, releasedAt: null as never }] }, 'must be released by the opening cutoff'],
  ])('rejects %s', async (_label, options, message) => {
    const { service } = setup(options);
    await expect(
      service.save(user, '1', draft([{ sourceType: FundOpeningItemSource.APP_VOUCHER, voucherId: '44', remainingAmount: 500 }], 9500)),
    ).rejects.toThrow(message);
  });

  it.each([
    ['an external voucher already recorded', { takenReferences: [{ externalReferenceNo: 'OLD-PCV-0012' }] }, [external()], 'already recorded'],
    ['the same external voucher twice', {}, [external({ remainingAmount: 1000 }), external({ remainingAmount: 1000 })], 'listed only once'],
    ['an external voucher without evidence', {}, [external({ attachments: [] })], 'attach the evidence'],
    ['a remaining amount above the net paid', {}, [external({ netPayableAmount: 0 })], 'exceeds its net paid amount'],
    ['an opening of a fund with an establishment payment', { establishments: 1 }, [external()], 'already has an establishment payment'],
    ['an opening of an active fund', { fund: { status: FundStatus.ACTIVE } }, [external()], 'no longer pending'],
  ])('rejects %s', async (_label, options, items, message) => {
    const { service } = setup(options);
    await expect(service.save(user, '1', draft(items))).rejects.toThrow(message);
  });

  it('blocks cancelling an approved opening once the fund has later spending', async () => {
    const { service, fundLifecycle } = setup({ laterVouchers: 1 });
    await service.save(user, '1', { ...draft([external()]), submit: true });
    await expect(service.updateStatus(user, '1', { action: 'CANCEL', reason: 'Wrong cash count' })).rejects.toThrow('later spending vouchers');
    expect(fundLifecycle.syncFund).toHaveBeenCalledTimes(1);
  });

  it('cancels an approved opening before activity: removes its vouchers, keeps history and returns the fund to Pending', async () => {
    const { service, tx, fundLifecycle, getOpening } = setup();
    await service.save(user, '1', { ...draft([external()]), submit: true });
    getOpening()!.items[0].pettyCashVoucherId = 501n;
    await expect(service.updateStatus(user, '1', { action: 'CANCEL' })).rejects.toThrow('Enter the reason');
    const result = await service.updateStatus(user, '1', { action: 'CANCEL', reason: 'Wrong cash count' });

    expect(result.opening.status).toBe(FundOpeningStatus.CANCELLED);
    expect(tx.pettyCashVoucher.update).toHaveBeenCalledWith({
      where: { id: 501n },
      data: expect.objectContaining({ status: 'CANCELLED', deletedAt: expect.any(Date) }),
    });
    expect(fundLifecycle.syncFund).toHaveBeenCalledTimes(2);
  });
});
