import { BadRequestException } from '@nestjs/common';
import { PcfRfCountSheetStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePcfRfCountSheetDto } from './dto/create-pcf-rf-count-sheet.dto';
import { PcfRfCountSheetMapper } from './mappers/pcf-rf-count-sheet.mapper';
import {
  assertCountedAtNotFuture,
  buildDenominationRows,
  computeCountSheetTotals,
  normalizeCountTime,
  PcfRfCountSheetService,
  resolveStatusAction,
  toCountedAt,
} from './pcf-rf-count-sheet.service';

jest.mock('../../../common/utils/module-access.util', () => ({
  getActiveCompanyId: jest.fn(() => 7),
}));
jest.mock('../../../common/utils/module-permissions.util', () => ({
  ensureModuleAction: jest.fn(),
}));
jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
  suggestTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  suggestTransactionNumberForCompanyBranch: jest.fn(),
}));

const custodian = { id: 12n, partyCodeNo: 'EMP-0012', partyName: 'Ana Custodian', firstName: null, lastName: null };
const fundRow = {
  id: 1n,
  fundCode: 'PCF000001',
  fundName: 'Head Office Petty Cash',
  classification: 'PETTY_CASH',
  status: 'ACTIVE',
  currencyCode: 'PHP',
  custodianPartyId: 12n,
  custodianParty: custodian,
  responsibilityCenter: { id: 3n, code: 'RC-ADM', name: 'Administration' },
};

function core() {
  return {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findManyCompanyUnits: jest.fn().mockResolvedValue([{ id: 3 }]),
    users: jest.fn().mockResolvedValue([{ id: 5, name: 'Bea Preparer' }]),
    numberingReferences: jest.fn(() => ({ modules: [], companyUnits: [], branches: [] })),
    createAuditLog: jest.fn().mockResolvedValue(undefined),
  };
}

/** Fund sources at the cutoff: authorized 10,000; one released 4,000 PCV; one unreleased and one released check. */
function sources(overrides: Record<string, unknown> = {}) {
  return {
    pullForFund: jest.fn().mockResolvedValue({
      authorizedAmount: 10000,
      checks: [
        {
          key: '41:000123',
          dvId: '41',
          dvNo: 'DV000041',
          date: '2026-11-20',
          bankName: 'BDO',
          checkNo: '000123',
          payee: 'Ana Custodian',
          amount: 4000,
          status: 'UNRELEASED',
        },
        {
          key: '42:000124',
          dvId: '42',
          dvNo: 'DV000042',
          date: '2026-11-21',
          bankName: 'BDO',
          checkNo: '000124',
          payee: 'Ana Custodian',
          amount: 500,
          status: 'RELEASED',
        },
      ],
      vouchers: [{ sourceModule: 'PCV', id: '9', voucherNo: 'PCV000009', date: '2026-11-18', payee: 'Office Depot', particulars: 'Bond paper', amount: 4000 }],
      unreleasedCheckTotal: 4000,
      outstandingVoucherTotal: 4000,
      ...overrides,
    }),
  };
}

const baseDto = {
  fundType: 'PETTY_CASH',
  countDate: '2026-11-22',
  countTime: '14:00',
  fundId: '1',
  denominations: [
    { denomination: 1000, kind: 'BILL', quantity: 6 },
    { denomination: 20, kind: 'COIN', quantity: 0 },
  ],
} as CreatePcfRfCountSheetDto;

/** Builds the service with a transaction client; approvalRule decides whether a submit goes to FOR_APPROVAL or APPROVED. */
function setup(
  options: {
    party?: object | null;
    fund?: object | null;
    approvalRule?: boolean;
    existing?: object | null;
    issuedCount?: number;
    pulled?: ReturnType<typeof sources>;
    turnoverCount?: number;
  } = {},
) {
  const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...data, id: 1n }));
  const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...(options.existing ?? {}), ...data }));
  const count = jest.fn().mockResolvedValue(options.issuedCount ?? 0);
  const tx = {
    pcfRfCountSheet: {
      create,
      update,
      count,
      findUniqueOrThrow: jest.fn().mockResolvedValue({ status: (options.existing as { status?: string } | null | undefined)?.status }),
    },
    fundCustodianAssignment: { count: jest.fn().mockResolvedValue(options.turnoverCount ?? 0) },
    party: { findFirst: jest.fn().mockResolvedValue(options.party === undefined ? custodian : options.party) },
    fund: { findFirst: jest.fn().mockResolvedValue(options.fund === undefined ? fundRow : options.fund), update: jest.fn() },
    pcfRfCountSheetCheck: { deleteMany: jest.fn(), createMany: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    pcfRfCountSheetVoucher: { deleteMany: jest.fn(), createMany: jest.fn() },
    pcfRfCountSheetDenomination: { deleteMany: jest.fn(), createMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback) => callback(tx)),
    approvalRule: {
      findMany: jest.fn().mockResolvedValue(
        (options.approvalRule ? { id: 'rule-1' } : null)
          ? [
              {
                ruleType: 'default',
                routeName: 'Default',
                amount: '',
                amountRule: 'greaterThan',
                approverSetup: { type: 'Approver-based', approvers: [{ userId: 1, sequence: 1 }] },
              },
            ]
          : [],
      ),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    party: tx.party,
    fundCustodianAssignment: { count: jest.fn().mockResolvedValue(options.turnoverCount ?? 0) },
    pcfRfCountSheet: {
      findFirst: jest.fn().mockResolvedValue(options.existing ?? null),
      findMany: jest.fn().mockResolvedValue([]),
      update,
    },
  };
  const pulled = options.pulled ?? sources();
  const coreLookup = core();
  const service = new PcfRfCountSheetService({ persistence: prisma } as never, coreLookup as never, pulled as never);
  return { service, tx, prisma, create, update, count, pulled, coreLookup };
}

describe('PcfRfCountSheetService', () => {
  const user = { id: 5 } as AuthUser;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(suggestTransactionNumberForCompanyBranch).mockResolvedValue({
      inputMode: 'AUTO',
      transactionNumber: 'PCCS000001',
    } as Awaited<ReturnType<typeof suggestTransactionNumberForCompanyBranch>>);
    jest.mocked(suggestTemporaryTransactionNumberForCompanyBranch).mockResolvedValue('PCCSTMP-000001');
    jest.mocked(generateTemporaryTransactionNumberForCompanyBranch).mockResolvedValue('PCCSTMP-000001');
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValue('PCCS000001');
    jest.spyOn(PcfRfCountSheetMapper, 'toResponseDto').mockImplementation((record) => record as never);
  });

  afterEach(() => jest.restoreAllMocks());

  it('snapshots prior settlements from the server-side source pull', async () => {
    const { service, create } = setup({ pulled: sources({ settlementAdjustmentAmount: -500 }) });
    await service.create(user, { ...baseDto });
    expect(Number(create.mock.calls[0][0].data.settlementAdjustmentAmount)).toBe(-500);
  });

  it.each([-500, 500])('does not recognize a previously posted %s settlement a second time in a later count', (adjustment) => {
    const totals = computeCountSheetTotals({
      cash: 10000 + adjustment,
      outstandingVouchers: 0,
      checksOnHand: 0,
      authorizedFund: 10000,
      settlementAdjustmentAmount: adjustment,
    });
    expect(totals).toMatchObject({ countResult: 'BALANCED', overShortAmount: 0 });
    expect(
      computeCountSheetTotals({
        cash: 9900 + adjustment,
        outstandingVouchers: 0,
        checksOnHand: 0,
        authorizedFund: 10000,
        settlementAdjustmentAmount: adjustment,
      }),
    ).toMatchObject({ countResult: 'SHORTAGE', overShortAmount: -100 });
  });

  // Decision 2026-12-01: expected cash = authorized + settlements - outstanding, so the imprest variance equals the
  // fluctuating physical-position variance (cash + checks on hand - expected cash); one stored amount serves both methods.
  it.each([
    ['balanced', 8000, 0, 'BALANCED'],
    ['short 100', 7900, -100, 'SHORTAGE'],
    ['over 100', 8100, 100, 'OVERAGE'],
  ])('gives the same variance in the imprest and fluctuating views (%s)', (_label, cash, variance, result) => {
    const authorizedFund = 10000;
    const outstandingVouchers = 2000;
    const settlementAdjustmentAmount = 0;
    const expectedCash = authorizedFund + settlementAdjustmentAmount - outstandingVouchers;
    const totals = computeCountSheetTotals({ cash, outstandingVouchers, checksOnHand: 0, authorizedFund, settlementAdjustmentAmount });
    expect(totals).toMatchObject({ overShortAmount: variance, countResult: result });
    expect(cash + 0 - expectedCash).toBe(totals.overShortAmount);
  });

  it('filters derived settlement status before pagination and keeps the saved count result', async () => {
    const ctx = setup();
    const records = [1n, 2n, 3n].map((id) => ({
      id,
      sheetNo: `CS-${id}`,
      status: 'APPROVED',
      countResult: 'SHORTAGE',
      countTime: '08:00',
      overShortAmount: -500,
      createdByUserId: null,
      updatedByUserId: null,
      approvedByUserId: null,
    }));
    const persistence = {
      ...ctx.prisma,
      pcfRfCountSheet: { ...ctx.prisma.pcfRfCountSheet, findMany: jest.fn().mockResolvedValue(records), count: jest.fn().mockResolvedValue(records.length) },
    };
    const lifecycle = {
      getCountSheetSettlement: jest.fn(async (_client: unknown, _company: number, sheet: { id: bigint }) => ({
        status: sheet.id === 1n ? 'SETTLED' : 'UNSETTLED',
        settledAmount: sheet.id === 1n ? 500 : 0,
        documents: [],
      })),
    };
    const service = new PcfRfCountSheetService({ persistence } as never, ctx.coreLookup as never, ctx.pulled as never, lifecycle as never);
    const result = await service.findAll(user, { settlementStatus: 'UNSETTLED', page: 2, limit: 1 });
    expect(persistence.pcfRfCountSheet.findMany.mock.calls[0][0]).not.toHaveProperty('skip');
    expect(result.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(result.records).toEqual([expect.objectContaining({ id: 3n, countResult: 'SHORTAGE', overShortAmount: -500 })]);
  });

  it.each([
    ['PETTY_CASH', 'PCCS'],
    ['REVOLVING_FUND', 'RFCS'],
  ])('suggests the %s sheet number from the %s sequence', async (fundType, moduleCode) => {
    const { service } = setup();
    await expect(service.suggestSheetNumber(user, fundType)).resolves.toMatchObject({ branchUnitId: 3, inputMode: 'AUTO', sheetNo: 'PCCSTMP-000001' });
    expect(jest.mocked(suggestTemporaryTransactionNumberForCompanyBranch).mock.calls[0][1]).toMatchObject({ moduleCode, companyId: 7, branchUnitId: 3 });
  });

  it('rejects an unknown fund type for the sheet number', async () => {
    const { service } = setup();
    await expect(service.suggestSheetNumber(user, 'OTHER')).rejects.toThrow('Select Petty Cash or Revolving Fund.');
  });

  it.each([
    ['DRAFT', false, 'DRAFT', 'PCCSTMP-000001', 'PCCSTMP-000001'],
    ['FOR_APPROVAL', true, 'FOR_APPROVAL', 'PCCS000001', null],
    ['FOR_APPROVAL', false, 'APPROVED', 'PCCS000001', null],
  ] as const)('saves %s (approval rule: %s) as %s with the correct sheet number', async (requested, approvalRule, status, sheetNo, temporarySheetNo) => {
    const { service, create } = setup({ approvalRule });

    await service.create(user, { ...baseDto, status: requested });

    expect(create.mock.calls[0][0].data).toMatchObject({ sheetNo, temporarySheetNo, status });
  });

  it.each([
    ['PETTY_CASH', 'PCCS'],
    ['REVOLVING_FUND', 'RFCS'],
  ] as const)('numbers a submitted %s sheet from the %s sequence and skips numbers either type already used', async (fundType, moduleCode) => {
    const { service, count } = setup({ issuedCount: 1, fund: { ...fundRow, classification: fundType } });

    await service.create(user, { ...baseDto, fundType, status: 'FOR_APPROVAL' });

    const options = jest.mocked(resolveTransactionNumberForCompanyBranch).mock.calls[0][1];
    expect(options).toMatchObject({ moduleCode, companyId: 7, branchUnitId: 3 });
    // The issued check spans both fund types: the sheet number is unique per company.
    await expect(options.isIssued?.('PCCS000001', {} as never)).resolves.toBe(true);
    expect(count).toHaveBeenCalledWith({ where: { companyId: 7, sheetNo: 'PCCS000001' } });
  });

  it('gives a draft a temporary number from its fund type sequence', async () => {
    const { service } = setup({ fund: { ...fundRow, classification: 'REVOLVING_FUND' } });

    await service.create(user, { ...baseDto, fundType: 'REVOLVING_FUND' });

    expect(jest.mocked(generateTemporaryTransactionNumberForCompanyBranch).mock.calls[0][1]).toMatchObject({ moduleCode: 'RFCS' });
  });

  it('records the submitter as approver when no approval rule applies', async () => {
    const { service, create } = setup({ approvalRule: false });

    await service.create(user, { ...baseDto, status: 'FOR_APPROVAL' });

    expect(create.mock.calls[0][0].data).toMatchObject({ status: 'APPROVED', approvedByUserId: 5 });
    expect(create.mock.calls[0][0].data.approvedAt).toBeInstanceOf(Date);
  });

  it('submits checks on hand only when confirmed held and only checks released and not encashed at the count (decision 2026-12-02)', async () => {
    const { service } = setup({ approvalRule: false });
    await expect(service.create(user, { ...baseDto, status: 'FOR_APPROVAL', onHandCheckKeys: ['42:000124'] })).rejects.toThrow(
      'Confirm that the checks marked on hand are physically held',
    );
    await expect(
      service.create(user, { ...baseDto, status: 'FOR_APPROVAL', onHandCheckKeys: ['42:000124'], onHandChecksConfirmed: true }),
    ).resolves.toBeDefined();
    // The unreleased check (41) cannot be counted on hand, even in a draft.
    await expect(service.create(user, { ...baseDto, onHandCheckKeys: ['41:000123'] })).rejects.toThrow('was not released, or was already encashed');
  });

  it('takes the custodian, responsibility center, currency and authorized amount from the fund at the count cutoff', async () => {
    const { service, create, pulled, tx } = setup();
    const attachments = [{ id: 'att-1', name: 'count.pdf', purpose: 'ocr' }];

    await service.create(user, { ...baseDto, attachments, custodianPartyId: '99', authorizedFundAmount: 1, onHandCheckKeys: ['42:000124'] });

    expect(tx.fund.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1n, companyId: 7, deletedAt: null } }));
    // Date and Time of Count in Manila time is the cutoff.
    expect(pulled.pullForFund).toHaveBeenCalledWith(7, fundRow, new Date('2026-11-22T14:00:59.999+08:00'), tx);
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      fundId: 1n,
      fundCodeSnapshot: 'PCF000001',
      currencyCode: 'PHP',
      custodianPartyId: 12n,
      custodianNameSnapshot: 'Ana Custodian',
      responsibilityCenterId: 3n,
      responsibilityCenterSnapshot: 'Administration',
      attachments,
    });
    expect(data).not.toHaveProperty('location');
    expect(data).not.toHaveProperty('countedBy');
    // Cash 6,000 + outstanding PCVs 4,000 + released check on hand 500 = 10,500 against the received 10,000: overage 500.
    // The unreleased 4,000 check is shown only (requirement §20: no 14,000).
    expect(Number(data.authorizedFundAmount)).toBe(10000);
    expect(Number(data.totalCashOnHand)).toBe(6000);
    expect(Number(data.totalEligibleItems)).toBe(500);
    expect(Number(data.totalUnreleasedChecks)).toBe(4000);
    expect(Number(data.totalFundAccountedFor)).toBe(10500);
    expect(Number(data.overShortAmount)).toBe(500);
    expect(data.countResult).toBe('OVERAGE');
    expect(data.checks.create).toEqual([
      expect.objectContaining({ dvId: 41n, checkNo: '000123', isOnHand: false, checkStatusSnapshot: 'UNRELEASED' }),
      expect.objectContaining({ dvId: 42n, checkNo: '000124', isOnHand: true, checkStatusSnapshot: 'RELEASED' }),
    ]);
    expect(data.vouchers.create[0]).toMatchObject({ pettyCashVoucherId: 9n, revolvingFundId: null, pcvNo: 'PCV000009' });
  });

  it.each([
    ['no fund', { fundId: '' }, null, 'Select the fund to count.'],
    ['a fund of another company', {}, null, 'Select a valid fund.'],
    ['a revolving fund on a petty cash sheet', {}, { ...fundRow, classification: 'REVOLVING_FUND' }, 'Select a Petty Cash fund.'],
    ['a fund that was never funded', {}, { ...fundRow, status: 'PENDING' }, 'has not been funded yet'],
  ])('rejects %s', async (_label, dto, fund, message) => {
    const { service, create } = setup({ fund });
    await expect(service.create(user, { ...baseDto, ...dto })).rejects.toThrow(message);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not submit a count of a fund without received funding at the cutoff', async () => {
    const { service } = setup({ pulled: sources({ authorizedAmount: 0 }) });
    await expect(service.create(user, { ...baseDto, status: 'FOR_APPROVAL' })).rejects.toThrow('no received funding');
  });

  it('writes a create audit event for the transaction audit trail', async () => {
    const { service, coreLookup } = setup();

    await service.create(user, baseDto);

    expect(coreLookup.createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 5,
        companyId: 7,
        action: 'CREATE',
        entityType: 'PcfRfCountSheet',
        entityId: '1',
        metadata: expect.objectContaining({ module: 'PCF/RF Count Sheet', referenceNo: 'PCCSTMP-000001' }),
      }),
    });
  });

  const draft = {
    id: 1n,
    status: 'DRAFT',
    fundType: 'PETTY_CASH',
    sheetNo: 'PCCSTMP-000001',
    temporarySheetNo: 'PCCSTMP-000001',
    branchUnitId: 3,
    countTime: '14:00',
    countDate: new Date('2026-11-22'),
    fundId: 1n,
    custodianPartyId: 12n,
    custodianCodeSnapshot: 'EMP-0012',
    custodianNameSnapshot: 'Ana Custodian',
    responsibilityCenterId: null,
    totalCashOnHand: 6000,
    totalUnreleasedChecks: 0,
    totalOutstandingPcvs: 0,
    authorizedFundAmount: 5000,
    createdByUserId: 5,
    updatedByUserId: null,
    approvedByUserId: null,
  };

  describe('retainExcess (decision 2026-12-02)', () => {
    const overageSheet = {
      ...draft,
      status: 'APPROVED',
      countResult: 'OVERAGE',
      overShortAmount: 500,
      retainedExcessAmount: 0,
      denominations: [],
      checks: [],
      vouchers: [],
      fund: { fundAccountId: 77n },
    };
    function retainSetup(sheet: object = overageSheet) {
      const ctx = setup({ existing: sheet });
      (ctx.tx.pcfRfCountSheet as Record<string, unknown>).findFirst = jest.fn().mockResolvedValue(sheet);
      // Recognized 500, returned 200 (posted), 100 more being returned (draft): 200 can still be kept.
      const lifecycle = {
        getCountSheetSettlement: jest.fn().mockResolvedValue({
          documents: [{ type: 'AR', id: '3', status: 'DRAFT', amount: -100 }],
          settledAmount: 500,
          restoredAmount: 200,
          retainedAmount: 0,
          remainingExcessAmount: 300,
          varianceAmount: 500,
          status: 'SETTLED',
        }),
        syncFund: jest.fn(),
      };
      const service = new PcfRfCountSheetService({ persistence: ctx.prisma } as never, ctx.coreLookup as never, ctx.pulled as never, lifecycle as never);
      return { ...ctx, service, lifecycle };
    }

    it('keeps excess up to the recognized amount not returned or being returned, as a Fund Maintenance update', async () => {
      const { service, update, lifecycle } = retainSetup();
      await expect(service.retainExcess(user, '1', { amount: 250 })).rejects.toThrow('Only 200.00 of the recognized overage');
      await service.retainExcess(user, '1', { amount: 200, remarks: 'Memo 12' });
      expect(jest.mocked(ensureModuleAction)).toHaveBeenCalledWith(user, 7, 'FUND', PermissionAction.UPDATE, expect.any(String));
      expect(update.mock.calls.at(-1)[0].data).toMatchObject({ retainedByUserId: 5, retentionRemarks: 'Memo 12' });
      expect(Number(update.mock.calls.at(-1)[0].data.retainedExcessAmount)).toBe(200);
      expect(lifecycle.syncFund).toHaveBeenCalled();
    });

    it('reverses with 0 and refuses a sheet without an approved overage', async () => {
      const { service, update } = retainSetup({ ...overageSheet, retainedExcessAmount: 200 });
      await service.retainExcess(user, '1', { amount: 0 });
      expect(update.mock.calls.at(-1)[0].data).toMatchObject({ retainedAt: null, retainedByUserId: null, retentionRemarks: null });
      const shortage = retainSetup({ ...overageSheet, countResult: 'SHORTAGE', overShortAmount: -500 });
      await expect(shortage.service.retainExcess(user, '1', { amount: 100 })).rejects.toThrow('Only the overage of an approved count sheet');
    });
  });

  it.each(['FOR_APPROVAL', 'APPROVED', 'CANCELLED'])('refuses to edit a %s sheet', async (status) => {
    const { service, update } = setup({ existing: { ...draft, status } });
    await expect(service.update(user, '1', { remarks: 'Changed' })).rejects.toThrow('Only Draft or Disapproved PCF/RF Count Sheets can be edited.');
    expect(update).not.toHaveBeenCalled();
  });

  it('re-pulls the fund sources on every draft save and keeps the checks marked on hand', async () => {
    const { service, tx, pulled } = setup({ existing: draft });
    tx.pcfRfCountSheetCheck.findMany.mockResolvedValue([{ dvId: 42n, checkNo: '000124' }]);

    await service.update(user, '1', { remarks: 'Recount' });

    expect(pulled.pullForFund).toHaveBeenCalledWith(7, fundRow, new Date('2026-11-22T14:00:59.999+08:00'), tx);
    expect(tx.pcfRfCountSheetCheck.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ checkNo: '000123', isOnHand: false }),
      expect.objectContaining({ checkNo: '000124', isOnHand: true }),
    ]);
    const data = tx.pcfRfCountSheet.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: 'DRAFT', sheetNo: 'PCCSTMP-000001', countResult: 'OVERAGE' });
    expect(Number(data.authorizedFundAmount)).toBe(10000);
  });

  it('asks a legacy sheet without a fund to pick one on its next edit', async () => {
    const { service } = setup({ existing: { ...draft, fundId: null } });
    await expect(service.update(user, '1', { remarks: 'Recount' })).rejects.toThrow('Select the fund to count.');
  });

  it('assigns the final number when a draft is submitted', async () => {
    const { service, tx } = setup({ existing: draft, approvalRule: true });

    await service.update(user, '1', { status: 'FOR_APPROVAL' });

    expect(jest.mocked(resolveTransactionNumberForCompanyBranch).mock.calls[0][1]).toMatchObject({ moduleCode: 'PCCS' });
    expect(tx.pcfRfCountSheet.update.mock.calls[0][0].data).toMatchObject({ status: 'FOR_APPROVAL', sheetNo: 'PCCS000001', temporarySheetNo: null });
  });

  it('keeps the final number when a disapproved sheet is resubmitted', async () => {
    const disapproved = { ...draft, status: 'DISAPPROVED', sheetNo: 'PCCS000001', temporarySheetNo: null };
    const { service, tx } = setup({ existing: disapproved, approvalRule: true });

    await service.update(user, '1', { status: 'FOR_APPROVAL' });

    expect(resolveTransactionNumberForCompanyBranch).not.toHaveBeenCalled();
    expect(tx.pcfRfCountSheet.update.mock.calls[0][0].data).toMatchObject({ status: 'FOR_APPROVAL', sheetNo: 'PCCS000001' });
  });

  it.each(['FOR_APPROVAL', 'APPROVED'])('refuses to delete a %s sheet', async (status) => {
    const { service, prisma } = setup({ existing: { ...draft, status } });
    await expect(service.delete(user, '1')).rejects.toThrow('Only Draft PCF/RF Count Sheets can be deleted.');
    expect(prisma.pcfRfCountSheet.update).not.toHaveBeenCalled();
  });

  it('rejects a count time in the future', async () => {
    const { service } = setup();
    await expect(service.create(user, { ...baseDto, countDate: '2999-01-01' })).rejects.toThrow('cannot be in the future');
  });

  it('keeps the stored branch on edit, whatever branch the client sends', async () => {
    const { service, update } = setup({ existing: { ...draft, branchUnitId: 3 } });
    await service.update(user, '1', { remarks: 'Recount', branchUnitId: 99 });
    expect(update.mock.calls[0][0].data).toMatchObject({ branchUnitId: 3 });
  });

  it('cancels an approved sheet with the cancel permission and audits it', async () => {
    const { service, update, coreLookup } = setup({ existing: { ...draft, status: 'APPROVED' } });

    await service.updateStatus(user, '1', { status: 'CANCELLED' });

    expect(ensureModuleAction).toHaveBeenLastCalledWith(user, 7, 'PRCS', PermissionAction.CANCEL, expect.any(String));
    expect(update.mock.calls[0][0].data).toMatchObject({ status: 'CANCELLED', cancelledByUserId: 5 });
    expect(coreLookup.createAuditLog).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'CANCEL', entityType: 'PcfRfCountSheet' }) });
  });

  it('refuses to cancel an approved sheet that completed a custodian turnover', async () => {
    const { service, update } = setup({ existing: { ...draft, status: 'APPROVED' }, turnoverCount: 1 });
    await expect(service.updateStatus(user, '1', { status: 'CANCELLED' })).rejects.toThrow('completed a custodian turnover');
    expect(update).not.toHaveBeenCalled();
  });

  describe('count purpose (round 2)', () => {
    const incoming = { ...custodian, id: 15n, partyCodeNo: 'EMP-0015', partyName: 'Ben Incoming', status: 'ACTIVE', partyTypes: ['EMPLOYEE'] };

    it('needs the incoming custodian for a turnover count', async () => {
      const { service, create } = setup({ party: incoming });
      await expect(service.create(user, { ...baseDto, countPurpose: 'TURNOVER' })).rejects.toThrow('Select the incoming custodian');
      expect(create).not.toHaveBeenCalled();
    });

    it('rejects the current custodian as the incoming custodian', async () => {
      const { service } = setup({ party: { ...incoming, id: 12n } });
      await expect(service.create(user, { ...baseDto, countPurpose: 'TURNOVER', incomingCustodianPartyId: '12' })).rejects.toThrow(
        'must differ from the current custodian',
      );
    });

    it('stores the turnover purpose and incoming custodian', async () => {
      const { service, create } = setup({ party: incoming });
      await service.create(user, { ...baseDto, countPurpose: 'TURNOVER', incomingCustodianPartyId: '15' });
      expect(create.mock.calls[0][0].data).toMatchObject({ countPurpose: 'TURNOVER', incomingCustodianPartyId: 15n });
    });

    it('allows a closure count only for a fund being closed', async () => {
      const { service } = setup();
      await expect(service.create(user, { ...baseDto, countPurpose: 'CLOSURE' })).rejects.toThrow('Initiate the closure');
      const closing = setup({ fund: { ...fundRow, status: 'FOR_CLOSURE' } });
      await closing.service.create(user, { ...baseDto, countPurpose: 'CLOSURE' });
      expect(closing.create.mock.calls[0][0].data).toMatchObject({ countPurpose: 'CLOSURE', incomingCustodianPartyId: null });
    });
  });

  it('lists only submitted sheets of the same fund type, fund and date as duplicates (one custodian can hold several funds)', async () => {
    const { service, prisma } = setup();
    prisma.pcfRfCountSheet.findMany.mockResolvedValue([{ id: 2n, sheetNo: 'PCCS000002', countTime: '9:30 AM', status: 'APPROVED' }]);

    const result = await service.findDuplicates(user, { fundType: 'PETTY_CASH', fundId: '12', countDate: '2026-11-22', excludeId: '1' });

    expect(prisma.pcfRfCountSheet.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: 7,
      fundType: 'PETTY_CASH',
      fundId: 12n,
      countDate: new Date('2026-11-22'),
      status: { in: ['FOR_APPROVAL', 'APPROVED'] },
      id: { not: 1n },
    });
    expect(result.records).toEqual([{ id: '2', sheetNo: 'PCCS000002', countTime: '09:30', status: 'APPROVED' }]);
  });
});

describe('resolveStatusAction', () => {
  const { DRAFT, FOR_APPROVAL, APPROVED, DISAPPROVED, CANCELLED } = PcfRfCountSheetStatus;

  it.each([
    [FOR_APPROVAL, DRAFT, PermissionAction.UPDATE],
    [DISAPPROVED, DRAFT, PermissionAction.UPDATE],
    [APPROVED, CANCELLED, PermissionAction.CANCEL],
    [FOR_APPROVAL, CANCELLED, PermissionAction.CANCEL],
    // Uncancel goes back to Draft so the sheet must be approved again.
    [CANCELLED, DRAFT, PermissionAction.UNCANCEL],
  ])('%s -> %s needs %s', (current, target, permission) => {
    expect(resolveStatusAction(current, target)).toBe(permission);
  });

  it.each([
    [APPROVED, DRAFT, 'Cannot change status from APPROVED to DRAFT.'],
    [CANCELLED, APPROVED, 'Cannot change status from CANCELLED to APPROVED.'],
    [DRAFT, CANCELLED, 'Cannot cancel a draft. Use Delete Draft instead.'],
    [DRAFT, APPROVED, 'Cannot change status from DRAFT to APPROVED.'],
    [FOR_APPROVAL, APPROVED, 'Cannot change status from FOR_APPROVAL to APPROVED.'],
  ])('refuses %s -> %s', (current, target, message) => {
    expect(() => resolveStatusAction(current, target)).toThrow(message);
  });
});

describe('PCF/RF Count Sheet calculations', () => {
  it('computes denomination amounts from whole-number quantities', () => {
    const result = buildDenominationRows([
      { denomination: 0.25, kind: 'COIN', quantity: 7 },
      { denomination: 500, kind: 'BILL', quantity: 0 },
    ]);
    expect(result.total).toBe(1.75);
    expect(result.rows.map((row) => [Number(row.amount), row.kind, row.sortOrder])).toEqual([
      [1.75, 'COIN', 0],
      [0, 'BILL', 1],
    ]);
  });

  it('rejects fractional or negative quantities', () => {
    expect(() => buildDenominationRows([{ denomination: 100, quantity: 1.5 }])).toThrow(BadRequestException);
    expect(() => buildDenominationRows([{ denomination: 100, quantity: -1 }])).toThrow(BadRequestException);
  });

  it.each([
    ['balanced', 6000, 0, 'BALANCED', 0],
    ['short', 5500, 0, 'SHORTAGE', -500],
    ['over', 6500, 0, 'OVERAGE', 500],
    ['balanced with a released check on hand', 5500, 500, 'BALANCED', 0],
  ])('reconciles an imprest fund (requirement §19): %s', (_label, cash, checksOnHand, countResult, overShortAmount) => {
    // Authorized 10,000; outstanding released PCVs 4,000.
    expect(computeCountSheetTotals({ cash, outstandingVouchers: 4000, checksOnHand, authorizedFund: 10000 })).toEqual({
      totalFundAccountedFor: 10000 + overShortAmount,
      overShortAmount,
      countResult,
    });
  });

  it.each([
    ['2:00 PM', '14:00'],
    ['12:00 PM', '12:00'],
    ['12:15 am', '00:15'],
    ['9:05', '09:05'],
    ['14:30', '14:30'],
    ['after lunch', 'after lunch'],
  ])('normalizes the count time %s to %s', (input, expected) => {
    expect(normalizeCountTime(input)).toBe(expected);
  });
});

describe('Count cutoff (decision 2026-12-02: the count minute is inclusive)', () => {
  afterEach(() => jest.useRealTimers());

  it('includes a document posted later in the same minute as the count', () => {
    const cutoff = toCountedAt('2026-12-02', '07:46');
    expect(cutoff.toISOString()).toBe('2026-12-01T23:46:59.999Z');
    expect(new Date('2026-12-02T07:46:12+08:00').getTime() <= cutoff.getTime()).toBe(true);
    expect(new Date('2026-12-02T07:47:00+08:00').getTime() <= cutoff.getTime()).toBe(false);
  });

  it('accepts a count in the current minute but rejects the next minute', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-02T07:46:05+08:00'));
    expect(() => assertCountedAtNotFuture(toCountedAt('2026-12-02', '07:46'))).not.toThrow();
    expect(() => assertCountedAtNotFuture(toCountedAt('2026-12-02', '07:47'))).toThrow('cannot be in the future');
  });
});
