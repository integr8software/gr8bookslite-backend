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
import { buildDenominationRows, computeCountSheetTotals, normalizeCountTime, PcfRfCountSheetService, resolveStatusAction } from './pcf-rf-count-sheet.service';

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
const activeCenter = { id: 3n, code: 'RC-ADM', name: 'Administration', status: 'ACTIVE' };

function core() {
  return {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    findManyCompanyUnits: jest.fn().mockResolvedValue([{ id: 3 }]),
    users: jest.fn().mockResolvedValue([{ id: 5, name: 'Bea Preparer' }]),
    numberingReferences: jest.fn(() => ({ modules: [], companyUnits: [], branches: [] })),
    createAuditLog: jest.fn().mockResolvedValue(undefined),
  };
}

function sources(checkTotal = 1500, voucherTotal = 350) {
  return {
    findUnreleasedChecks: jest.fn().mockResolvedValue({
      records: [{ dvId: '41', dvNo: 'DV000041', date: '2026-11-20', bankName: 'BDO', checkNo: '000123', payee: 'Ana Custodian', amount: checkTotal }],
      total: checkTotal,
    }),
    findOutstandingVouchers: jest.fn().mockResolvedValue({
      records: [
        { sourceModule: 'PCV', id: '9', voucherNo: 'PCV000009', date: '2026-11-18', payee: 'Office Depot', particulars: 'Bond paper', amount: voucherTotal },
      ],
      total: voucherTotal,
    }),
  };
}

const baseDto = {
  fundType: 'PETTY_CASH',
  countDate: '2026-11-22',
  countTime: '14:00',
  custodianPartyId: '12',
  authorizedFundAmount: 5000,
  denominations: [
    { denomination: 1000, kind: 'BILL', quantity: 3 },
    { denomination: 20, kind: 'COIN', quantity: 5 },
  ],
} as CreatePcfRfCountSheetDto;

/** Builds the service with a transaction client; approvalRule decides whether a submit goes to FOR_APPROVAL or SAVED. */
function setup(
  options: {
    party?: object | null;
    center?: object | null;
    approvalRule?: boolean;
    existing?: object | null;
    issuedCount?: number;
    pulled?: ReturnType<typeof sources>;
  } = {},
) {
  const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...data, id: 1n }));
  const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...(options.existing ?? {}), ...data }));
  const count = jest.fn().mockResolvedValue(options.issuedCount ?? 0);
  const tx = {
    pcfRfCountSheet: { create, update, count },
    party: { findFirst: jest.fn().mockResolvedValue(options.party === undefined ? custodian : options.party) },
    responsibilityCenter: { findFirst: jest.fn().mockResolvedValue(options.center === undefined ? activeCenter : options.center) },
    pcfRfCountSheetCheck: { deleteMany: jest.fn(), createMany: jest.fn() },
    pcfRfCountSheetVoucher: { deleteMany: jest.fn(), createMany: jest.fn() },
    pcfRfCountSheetDenomination: { deleteMany: jest.fn(), createMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn((callback) => callback(tx)),
    approvalRule: { findFirst: jest.fn().mockResolvedValue(options.approvalRule ? { id: 'rule-1' } : null) },
    party: tx.party,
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
    ['FOR_APPROVAL', false, 'SAVED', 'PCCS000001', null],
  ] as const)('saves %s (approval rule: %s) as %s with the correct sheet number', async (requested, approvalRule, status, sheetNo, temporarySheetNo) => {
    const { service, create } = setup({ approvalRule });

    await service.create(user, { ...baseDto, status: requested });

    expect(create.mock.calls[0][0].data).toMatchObject({ sheetNo, temporarySheetNo, status });
  });

  it.each([
    ['PETTY_CASH', 'PCCS'],
    ['REVOLVING_FUND', 'RFCS'],
  ] as const)('numbers a submitted %s sheet from the %s sequence and skips numbers either type already used', async (fundType, moduleCode) => {
    const { service, count } = setup({ issuedCount: 1 });

    await service.create(user, { ...baseDto, fundType, status: 'FOR_APPROVAL' });

    const options = jest.mocked(resolveTransactionNumberForCompanyBranch).mock.calls[0][1];
    expect(options).toMatchObject({ moduleCode, companyId: 7, branchUnitId: 3 });
    // The issued check spans both fund types: the sheet number is unique per company.
    await expect(options.isIssued?.('PCCS000001', {} as never)).resolves.toBe(true);
    expect(count).toHaveBeenCalledWith({ where: { companyId: 7, sheetNo: 'PCCS000001' } });
  });

  it('gives a draft a temporary number from its fund type sequence', async () => {
    const { service } = setup();

    await service.create(user, { ...baseDto, fundType: 'REVOLVING_FUND' });

    expect(jest.mocked(generateTemporaryTransactionNumberForCompanyBranch).mock.calls[0][1]).toMatchObject({ moduleCode: 'RFCS' });
  });

  it('records the submitter as approver when no approval rule applies', async () => {
    const { service, create } = setup({ approvalRule: false });

    await service.create(user, { ...baseDto, status: 'FOR_APPROVAL' });

    expect(create.mock.calls[0][0].data).toMatchObject({ status: 'SAVED', approvedByUserId: 5 });
    expect(create.mock.calls[0][0].data.approvedAt).toBeInstanceOf(Date);
  });

  it('saves the entered authorized amount, the responsibility center snapshot and attachments, and computes totals', async () => {
    const { service, create, pulled, tx } = setup();
    const attachments = [{ id: 'att-1', name: 'count.pdf', purpose: 'ocr' }];

    await service.create(user, { ...baseDto, responsibilityCenterId: '3', attachments });

    expect(tx.party.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 12n, companyId: 7, deletedAt: null } }));
    expect(tx.responsibilityCenter.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 3n, companyId: 7, deletedAt: null } }));
    expect(pulled.findUnreleasedChecks).toHaveBeenCalledWith(7, 12n, tx);
    expect(pulled.findOutstandingVouchers).toHaveBeenCalledWith(7, 'PETTY_CASH', 12n, tx);
    const data = create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      countTime: '14:00',
      custodianPartyId: 12n,
      custodianCodeSnapshot: 'EMP-0012',
      custodianNameSnapshot: 'Ana Custodian',
      responsibilityCenterId: 3n,
      responsibilityCenterCodeSnapshot: 'RC-ADM',
      responsibilityCenterSnapshot: 'Administration',
      attachments,
    });
    // The removed fund and typed fields are no longer written.
    expect(data).not.toHaveProperty('fundCode');
    expect(data).not.toHaveProperty('pettyCashFundName');
    expect(data).not.toHaveProperty('location');
    expect(data).not.toHaveProperty('countedBy');
    // Cash 3,100 + unreleased checks 1,500 - outstanding PCVs 350 = 4,250; over/(short) against the entered 5,000 = -750.
    expect(Number(data.authorizedFundAmount)).toBe(5000);
    expect(Number(data.totalCashOnHand)).toBe(3100);
    expect(Number(data.totalCashAndChecks)).toBe(4600);
    expect(Number(data.actualPettyCashOnHand)).toBe(4250);
    expect(Number(data.overShortAmount)).toBe(-750);
    expect(data.checks.create[0]).toMatchObject({ dvId: 41n, dvNo: 'DV000041', checkNo: '000123' });
    expect(data.vouchers.create[0]).toMatchObject({ pettyCashVoucherId: 9n, revolvingFundId: null, pcvNo: 'PCV000009' });
    expect(data.vouchers.create[0]).not.toHaveProperty('sourceModule');
  });

  it('leaves the responsibility center empty when none is chosen', async () => {
    const { service, create, tx } = setup();

    await service.create(user, baseDto);

    expect(tx.responsibilityCenter.findFirst).not.toHaveBeenCalled();
    expect(create.mock.calls[0][0].data).toMatchObject({ responsibilityCenterId: null, responsibilityCenterSnapshot: null, attachments: [] });
  });

  it('defaults the custodian to the employee party of the logged-in user', async () => {
    const { service, create, tx } = setup();

    await service.create(user, { ...baseDto, custodianPartyId: undefined });

    expect(tx.party.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { companyId: 7, userId: 5, deletedAt: null } }));
    expect(create.mock.calls[0][0].data).toMatchObject({ custodianPartyId: 12n, custodianCodeSnapshot: 'EMP-0012', custodianNameSnapshot: 'Ana Custodian' });
  });

  it('requires a custodian when the logged-in user has no employee party', async () => {
    const { service, create } = setup({ party: null });
    await expect(service.create(user, { ...baseDto, custodianPartyId: undefined })).rejects.toThrow('Select a Custodian.');
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a custodian from another company', async () => {
    const { service, create } = setup({ party: null });
    await expect(service.create(user, { ...baseDto, custodianPartyId: '99' })).rejects.toThrow('Select a Custodian from this company.');
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a responsibility center from another company', async () => {
    const { service, create } = setup({ center: null });
    await expect(service.create(user, { ...baseDto, responsibilityCenterId: '77' })).rejects.toThrow('Select a Responsibility Center from this company.');
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects a newly chosen inactive responsibility center', async () => {
    const { service } = setup({ center: { ...activeCenter, status: 'INACTIVE' } });
    await expect(service.create(user, { ...baseDto, responsibilityCenterId: '3' })).rejects.toThrow('The selected Responsibility Center is inactive.');
  });

  it('allows a draft without an authorized amount but requires one to submit', async () => {
    const { service, create } = setup();

    await service.create(user, { ...baseDto, authorizedFundAmount: undefined });
    expect(Number(create.mock.calls[0][0].data.authorizedFundAmount)).toBe(0);

    await expect(service.create(user, { ...baseDto, authorizedFundAmount: 0, status: 'FOR_APPROVAL' })).rejects.toThrow('Enter the Authorized Fund Amount.');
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
    custodianPartyId: 12n,
    custodianCodeSnapshot: 'EMP-0012',
    custodianNameSnapshot: 'Ana Custodian',
    responsibilityCenterId: null,
    totalCashOnHand: 3100,
    totalUnreleasedChecks: 0,
    totalOutstandingPcvs: 0,
    authorizedFundAmount: 5000,
    createdByUserId: 5,
    updatedByUserId: null,
    approvedByUserId: null,
  };

  it.each(['FOR_APPROVAL', 'SAVED', 'CANCELLED'])('refuses to edit a %s sheet', async (status) => {
    const { service, update } = setup({ existing: { ...draft, status } });
    await expect(service.update(user, '1', { remarks: 'Changed' })).rejects.toThrow('Only Draft or Disapproved PCF/RF Count Sheets can be edited.');
    expect(update).not.toHaveBeenCalled();
  });

  it('re-pulls checks and vouchers on every draft save and keeps the saved authorized amount', async () => {
    const { service, tx, pulled } = setup({ existing: draft });

    await service.update(user, '1', { remarks: 'Recount' });

    expect(pulled.findOutstandingVouchers).toHaveBeenCalledWith(7, 'PETTY_CASH', 12n, tx);
    expect(tx.pcfRfCountSheetCheck.createMany).toHaveBeenCalled();
    expect(tx.pcfRfCountSheetVoucher.createMany).toHaveBeenCalled();
    const data = tx.pcfRfCountSheet.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: 'DRAFT', sheetNo: 'PCCSTMP-000001', temporarySheetNo: 'PCCSTMP-000001' });
    expect(Number(data.authorizedFundAmount)).toBe(5000);
  });

  it('updates a legacy sheet without a custodian link once a custodian is chosen', async () => {
    const legacy = { ...draft, custodianPartyId: null };
    const { service, tx } = setup({ existing: legacy });

    await expect(service.update(user, '1', { remarks: 'Recount' })).rejects.toThrow('Select a Custodian.');
    await service.update(user, '1', { remarks: 'Recount', custodianPartyId: '12' });

    expect(tx.pcfRfCountSheet.update.mock.calls[0][0].data).toMatchObject({ custodianPartyId: 12n, remarks: 'Recount' });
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

  it('keeps an inactive responsibility center the draft already uses', async () => {
    const { service, tx } = setup({ existing: { ...draft, responsibilityCenterId: 3n }, center: { ...activeCenter, status: 'INACTIVE' } });

    await service.update(user, '1', { responsibilityCenterId: '3' });

    expect(tx.pcfRfCountSheet.update.mock.calls[0][0].data).toMatchObject({ responsibilityCenterId: 3n, responsibilityCenterSnapshot: 'Administration' });
  });

  it('clears the responsibility center when the user removes it', async () => {
    const { service, tx } = setup({ existing: { ...draft, responsibilityCenterId: 3n } });

    await service.update(user, '1', { responsibilityCenterId: null });

    expect(tx.pcfRfCountSheet.update.mock.calls[0][0].data).toMatchObject({ responsibilityCenterId: null, responsibilityCenterCodeSnapshot: null });
  });

  it.each(['FOR_APPROVAL', 'SAVED'])('refuses to delete a %s sheet', async (status) => {
    const { service, prisma } = setup({ existing: { ...draft, status } });
    await expect(service.delete(user, '1')).rejects.toThrow('Only Draft PCF/RF Count Sheets can be deleted.');
    expect(prisma.pcfRfCountSheet.update).not.toHaveBeenCalled();
  });

  it('cancels a saved sheet with the cancel permission and audits it', async () => {
    const { service, update, coreLookup } = setup({ existing: { ...draft, status: 'SAVED' } });

    await service.updateStatus(user, '1', { status: 'CANCELLED' });

    expect(ensureModuleAction).toHaveBeenLastCalledWith(user, 7, 'PRCS', PermissionAction.CANCEL, expect.any(String));
    expect(update.mock.calls[0][0].data).toMatchObject({ status: 'CANCELLED', cancelledByUserId: 5 });
    expect(coreLookup.createAuditLog).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'CANCEL', entityType: 'PcfRfCountSheet' }) });
  });

  it('lists only submitted sheets of the same fund type, custodian and date as duplicates', async () => {
    const { service, prisma } = setup();
    prisma.pcfRfCountSheet.findMany.mockResolvedValue([{ id: 2n, sheetNo: 'PCCS000002', countTime: '9:30 AM', status: 'SAVED' }]);

    const result = await service.findDuplicates(user, { fundType: 'PETTY_CASH', custodianPartyId: '12', countDate: '2026-11-22', excludeId: '1' });

    expect(prisma.pcfRfCountSheet.findMany.mock.calls[0][0].where).toMatchObject({
      companyId: 7,
      fundType: 'PETTY_CASH',
      custodianPartyId: 12n,
      countDate: new Date('2026-11-22'),
      status: { in: ['FOR_APPROVAL', 'SAVED'] },
      id: { not: 1n },
    });
    expect(result.records).toEqual([{ id: '2', sheetNo: 'PCCS000002', countTime: '09:30', status: 'SAVED' }]);
  });
});

describe('resolveStatusAction', () => {
  const { DRAFT, FOR_APPROVAL, SAVED, DISAPPROVED, CANCELLED } = PcfRfCountSheetStatus;

  it.each([
    [FOR_APPROVAL, DRAFT, true, PermissionAction.UPDATE],
    [DISAPPROVED, DRAFT, true, PermissionAction.UPDATE],
    [SAVED, DRAFT, false, PermissionAction.UPDATE],
    [SAVED, CANCELLED, true, PermissionAction.CANCEL],
    [FOR_APPROVAL, CANCELLED, true, PermissionAction.CANCEL],
    [CANCELLED, SAVED, false, PermissionAction.UNCANCEL],
  ])('%s -> %s (approval %s) needs %s', (current, target, approvalEnabled, permission) => {
    expect(resolveStatusAction(current, target, approvalEnabled)).toBe(permission);
  });

  it.each([
    [SAVED, DRAFT, true, 'This action is available only when approval is disabled.'],
    [CANCELLED, SAVED, true, 'This action is available only when approval is disabled.'],
    [DRAFT, CANCELLED, false, 'Cannot cancel a draft. Use Delete Draft instead.'],
    [DRAFT, SAVED, false, 'Cannot change status from DRAFT to SAVED.'],
    [CANCELLED, DRAFT, false, 'Cannot change status from CANCELLED to DRAFT.'],
    [FOR_APPROVAL, SAVED, true, 'Cannot change status from FOR_APPROVAL to SAVED.'],
  ])('refuses %s -> %s (approval %s)', (current, target, approvalEnabled, message) => {
    expect(() => resolveStatusAction(current, target, approvalEnabled)).toThrow(message);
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

  it('computes actual fund on hand and over/(short)', () => {
    expect(computeCountSheetTotals({ cash: 3200.5, unreleasedChecks: 1000, outstandingVouchers: 200.5, authorizedFund: 5000 })).toEqual({
      totalCashAndChecks: 4200.5,
      actualPettyCashOnHand: 4000,
      overShortAmount: -1000,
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
