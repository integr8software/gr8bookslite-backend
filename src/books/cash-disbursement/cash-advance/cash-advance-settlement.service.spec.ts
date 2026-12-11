import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CashAdvanceSettlementDocumentPurpose, CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { AccessScopeLevel, MembershipStatus } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CashAdvanceSettingsService, DefaultCashAdvanceSettings } from './settings/cash-advance-settings.service';
import type { CashAdvanceRefundDocumentType } from './settings/dto/save-cash-advance-settings.dto';

const user = { id: 2, companyId: 7, role: AppRole.USER, permissions: ['CA:update', 'CA:view'] } as AuthUser;
const advance = {
  id: 19n,
  companyId: 7,
  branchUnitId: 4,
  partyId: 9n,
  partyCodeSnapshot: 'EMP9',
  partyNameSnapshot: 'Ana Santos',
  currencyCode: 'PHP',
  exchangeRate: new Prisma.Decimal(1),
  amount: new Prisma.Decimal(10000),
  transactionNo: 'CA-0019',
  disbursementAccountId: 12n,
  cancelledReleaseAmount: new Prisma.Decimal(0),
  status: CashAdvanceStatus.POSTED,
  deletedAt: null,
  party: {
    employeePayableDisbursementType: { id: 14n, name: 'Employee Reimbursement', expenseCoaId: 13n },
    partyTypes: ['EMPLOYEE'],
  },
};

function setup() {
  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  } as unknown as CoreLookupService;
  const tx = {
    cashAdvance: {
      findFirst: jest.fn().mockResolvedValue(advance),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    cashAdvanceSettlementDocument: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    cashAdvanceReleaseConfirmation: { findMany: jest.fn().mockResolvedValue([]) },
    cashVoucher: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucher: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    acknowledgementReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    collectionReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    officialReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    chartAccount: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn(),
      findFirst: jest.fn().mockResolvedValue({ accountCode: '1010103004', accountTitle: 'Advances to Employees' }),
    },
    journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), create: jest.fn() },
    journalVoucher: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    paymentType: { findFirst: jest.fn().mockResolvedValue({ id: 1n }) },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1n }) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    ...tx,
    membership: { findUnique: jest.fn().mockResolvedValue({ status: MembershipStatus.ACTIVE }) },
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  // These integration cases explicitly enable every supported receipt module.
  const settings = {
    getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, allowedRefundDocumentTypes: ['AR', 'CR', 'OR'] }),
  } as unknown as CashAdvanceSettingsService;
  return { service: new CashAdvanceSettlementService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore, settings), tx, prisma, settings };
}

// Persisted JV transaction rows, rather than the removed header JSON column.
function detailRows(rows: Array<{ source: string; grossAmount: number; voucherNo?: string; atcAmount?: number }>) {
  return rows.map((row, index) => ({
    id: BigInt(index + 1),
    lineNumber: index + 1,
    source: row.source,
    voucherNo: row.voucherNo ?? '',
    clientRowId: null,
    date: null,
    partyId: null,
    partyCodeSnapshot: null,
    partyNameSnapshot: null,
    responsibilityCenterId: null,
    responsibilityCenterSnapshot: null,
    maintenanceTypeSource: null,
    maintenanceTypeSnapshot: null,
    serviceId: null,
    defaultAccountId: null,
    accountCodeSnapshot: '',
    accountTitleSnapshot: '',
    grossAmount: new Prisma.Decimal(row.grossAmount),
    vatTypeSnapshot: null,
    vatPercent: new Prisma.Decimal(0),
    vatAmount: new Prisma.Decimal(0),
    netOfVatAmount: new Prisma.Decimal(row.grossAmount),
    atcSnapshot: null,
    atcTreatment: 'None',
    atcRate: new Prisma.Decimal(0),
    atcAmount: new Prisma.Decimal(row.atcAmount ?? 0),
    netPayableAmount: new Prisma.Decimal(row.grossAmount),
    particulars: null,
    referenceNo: null,
    debit: new Prisma.Decimal(0),
    credit: new Prisma.Decimal(0),
  }));
}

const settlementFk = (type: string, id: bigint) =>
  ({
    CV: { cashVoucherId: id },
    DV: { disbursementVoucherId: id },
    OR: { officialReceiptId: id },
    AR: { acknowledgementReceiptId: id },
    CR: { collectionReceiptId: id },
  })[type]!;

describe('CashAdvanceSettlementService guards', () => {
  it.each([
    { permissions: ['CA:view', 'CV:create', 'JV:view'], cash: true, check: false },
    { permissions: ['CA:view', 'DV:create', 'JV:view'], cash: false, check: true },
    { permissions: ['CA:view', 'CV:create', 'DV:create'], cash: false, check: false },
  ])('reports reimbursement voucher choices allowed by module and JV permissions', async ({ permissions, cash, check }) => {
    const { service } = setup();
    const summary = await service.summary({ ...user, permissions }, '19');
    expect(summary.permissions.canCreateReimbursementCash).toBe(cash);
    expect(summary.permissions.canCreateReimbursementCheck).toBe(check);
  });

  it.each([CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.POSTED])(
    'does not show a settlement classification warning before any release (%s)',
    async (status) => {
      const { service, tx } = setup();
      tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status, party: { ...advance.party, partyTypes: ['SUPPLIER'] } });
      expect((await service.summary(user, '19')).classificationWarning).toBeNull();
    },
  );

  it('warns after a release when the Advance Recipient is not an employee', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, party: { ...advance.party, partyTypes: ['SUPPLIER'] } });
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'CV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(5000), status: 'POSTED' },
      ] as never);
    expect((await service.summary(user, '19')).classificationWarning).toContain('Advance Recipient to be an employee');
  });

  it('makes a posted DV available to JV and clears it after liquidation', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue(advance);
    tx.cashAdvance.findMany.mockResolvedValue([advance] as never);
    jest.spyOn(service as never, 'documents').mockResolvedValue([
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        number: 'DV-31',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(10000),
        status: 'POSTED',
      },
    ] as never);

    expect((await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 31n))?.availableAmount.toFixed(2)).toBe('10000.00');

    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        documentDate: new Date('2026-11-10'),
        status: 'POSTED',
        dvId: 31n,
        details: detailRows([
          { source: 'DV', voucherNo: 'DV-31', grossAmount: 10000 },
          { source: 'JV', grossAmount: 10000 },
        ]),
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(10000),
      totalCredit: new Prisma.Decimal(10000),
      details: [
        { accountId: 20n, partyCodeSnapshot: 'SUPPLIER', debit: new Prisma.Decimal(10000), credit: new Prisma.Decimal(0) },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', refNo: 'DV:DV-31', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(10000) },
      ],
    });

    const summary = await service.summary(user, '19');
    expect(summary.amounts.liquidated).toBe('10000.00');
    expect(summary.amounts.advanceOutstanding).toBe('0.00');
    expect((await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 31n))?.availableAmount.toFixed(2)).toBe('0.00');
  });

  it.each([
    { enabled: true, canClose: true, updated: 1 },
    { enabled: false, canClose: true, updated: 0 },
    { enabled: true, canClose: false, updated: 0 },
  ])('closes a linked liquidation only when enabled and reconciled ($enabled, $canClose)', async ({ enabled, canClose, updated }) => {
    const { service, tx, settings } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([advance]);
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, autoCloseEnabled: enabled });
    jest.spyOn(service as never, 'state').mockResolvedValue({ canClose, settlementStatus: 'Settled' } as never);

    await service.autoCloseAfterLiquidation(tx as never, user, { branchUnitId: 4, cvId: null, dvId: 31n });

    expect(settings.getCashAdvanceSettings).toHaveBeenCalledWith(7, 4, tx);
    expect(tx.cashAdvance.updateMany).toHaveBeenCalledTimes(updated);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(updated);
    if (updated) {
      expect(tx.cashAdvance.updateMany).toHaveBeenCalledWith({
        where: { id: 19n, companyId: 7, status: CashAdvanceStatus.POSTED, deletedAt: null },
        data: { status: CashAdvanceStatus.CLOSED },
      });
      expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'CLOSED' }) }));
    }
  });

  it('shows a 5000 request approved for 3000 as fully released and settled after spending 3000', async () => {
    const { service, tx, settings } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(5000), approvedAmount: new Prisma.Decimal(3000) });
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'CV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(3000), status: 'POSTED' },
      ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      { id: 71n, cvId: 31n, documentDate: new Date('2026-11-06'), draftLines: [], details: detailRows([]) },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(3000),
      totalCredit: new Prisma.Decimal(3000),
      details: [{ partyCodeSnapshot: 'EMP9', accountId: 12n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(3000) }],
    });
    const summary = await service.summary(user, '19');
    expect(summary.amounts).toMatchObject({ requested: '5000.00', approved: '3000.00', released: '3000.00' });
    expect(summary.releaseStatus).toBe('Fully Released');
    expect(summary.settlementStatus).toBe('Settled');
    expect(summary.canClose).toBe(true);
    expect(summary.canManuallyClose).toBe(false);
    expect(summary.lifecycle).toBe('Open');
    expect(summary.financialStatus).toBe('Liquidated');
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, autoCloseEnabled: false });
    expect((await service.summary(user, '19')).canManuallyClose).toBe(true);
    expect((await service.summary({ ...user, permissions: ['CA:view'] }, '19')).canManuallyClose).toBe(false);
    await expect(service.close(user, '19')).resolves.toEqual({ status: 'CLOSED' });
    expect(tx.cashAdvance.update).toHaveBeenCalledWith({ where: { id: 19n }, data: { status: CashAdvanceStatus.CLOSED } });
    tx.cashAdvance.findFirst.mockResolvedValue({
      ...advance,
      amount: new Prisma.Decimal(5000),
      approvedAmount: new Prisma.Decimal(3000),
      status: CashAdvanceStatus.CLOSED,
    });
    expect(await service.summary(user, '19')).toMatchObject({
      lifecycle: 'Closed',
      financialStatus: 'Closed',
      needsReconciliation: false,
      canManuallyClose: false,
    });
  });

  it.each([
    ['7500', '0', false, '2500.00'],
    ['7500', '1000', false, '1500.00'],
    ['7500', '2500', false, '0.00'],
    ['10000', '0', false, '0.00'],
    ['7500', '0', true, '0.00'],
  ] as const)('allows further JV liquidation after %s expenses and %s refunds, pending receipt = %s', async (liquidated, refunded, pending, expected) => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([advance] as never);
    jest.spyOn(service as never, 'state').mockResolvedValue({
      documents: [
        { type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(10000) },
        ...(pending ? [{ type: 'OR', documentId: '32', purpose: 'REFUND', status: 'DRAFT', effective: false }] : []),
      ],
      liquidatedByRelease: new Map([['DV:31', new Prisma.Decimal(liquidated)]]),
      released: new Prisma.Decimal(10000),
      refunded: new Prisma.Decimal(refunded),
      advanceBalance: new Prisma.Decimal(10000).minus(liquidated).minus(refunded),
    } as never);
    expect((await service.getLiquidationSourceBalance(tx as never, 7, 'DV', 31n)).toFixed(2)).toBe(expected);
    if (!pending) {
      const availability = await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 31n);
      expect(availability?.cashAdvanceId).toBe(advance.id.toString());
      expect(availability?.cashAdvanceNo).toBe(advance.transactionNo);
      expect(availability?.releasedAmount.toFixed(2)).toBe('10000.00');
      expect(availability?.cashAdvanceBalance.toFixed(2)).toBe(new Prisma.Decimal(10000).minus(liquidated).minus(refunded).toFixed(2));
      expect(availability?.availableAmount.toFixed(2)).toBe(expected);
    } else {
      const availability = await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 31n);
      expect(availability?.releasedAmount.toFixed(2)).toBe('10000.00');
      expect(availability?.availableAmount.toFixed(2)).toBe('0.00');
    }
  });

  it('retains the released amount for a closed advance without allowing another liquidation', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ ...advance, status: CashAdvanceStatus.CLOSED }] as never);
    jest.spyOn(service as never, 'state').mockResolvedValue({
      documents: [{ type: 'CV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(5000) }],
      liquidatedByRelease: new Map([['CV:31', new Prisma.Decimal(5000)]]),
      released: new Prisma.Decimal(5000),
      refunded: new Prisma.Decimal(0),
      advanceBalance: new Prisma.Decimal(0),
    } as never);
    const availability = await service.getLiquidationSourceAvailability(tx as never, 7, 'CV', 31n);
    expect(availability).toMatchObject({ cashAdvanceId: advance.id.toString(), cashAdvanceStatus: CashAdvanceStatus.CLOSED });
    expect(availability?.releasedAmount.toFixed(2)).toBe('5000.00');
    expect(availability?.availableAmount.toFixed(2)).toBe('0.00');
  });

  it.each(['OR', 'CR', 'AR'] as const)('keeps %s refunds available only for the outstanding balance without a pending JV', async (documentType) => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }] as never);
    tx.cashAdvance.findFirst.mockResolvedValue({
      ...advance,
      documentDate: new Date('2026-11-04'),
      disbursementTypeId: 15n,
      disbursementTypeSnapshot: 'Old Employee Advance',
      disbursementType: { name: 'Computer Supplies Expense' },
      // The Type's current Advance Account (40) differs from the account saved on this older CA (12).
      cashAdvanceType: { name: 'Employee Cash Advance', advanceAccountId: 40n },
    });
    const state = {
      finalPosted: true,
      pendingLiquidation: false,
      advanceBalance: new Prisma.Decimal(1500),
      payableBalance: new Prisma.Decimal(0),
      // An under-spent liquidation has no employee payable, so there is no reimbursement JV.
      reimbursementJournal: undefined,
      liquidationJournal: { id: '71', number: 'JV000071', remarks: 'Cash Advance for field work\nUnused funds returned' },
      documents: [],
    };
    const stateSpy = jest.spyOn(service as never, 'state').mockResolvedValue(state as never);
    const query = { purpose: 'REFUND' as const, documentType };
    const [candidate] = (await service.findSettlementCandidates(user, query)).records;
    expect(candidate).toMatchObject({
      availableAmount: 1500,
      accountId: '40',
      cashAdvanceTypeName: 'Employee Cash Advance',
      accountCode: '1010103004',
      transactionNo: advance.transactionNo,
      remarks: 'Cash Advance for field work\nUnused funds returned',
    });
    expect(candidate).not.toHaveProperty('disbursementTypeName');
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 40n }) }));
    stateSpy.mockResolvedValue({ ...state, advanceBalance: new Prisma.Decimal(0) } as never);
    expect((await service.findSettlementCandidates(user, query)).records).toEqual([]);
    stateSpy.mockResolvedValue({ ...state, pendingLiquidation: true } as never);
    expect((await service.findSettlementCandidates(user, query)).records).toEqual([]);
  });

  it.each([2500, 3000])('aggregates a second JV of %s against the same release', async (secondExpense) => {
    const { service, tx } = setup();
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(10000), status: 'POSTED' },
      ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      { id: 71n, dvId: 31n, documentDate: new Date('2026-11-04'), details: detailRows([{ source: 'JV', grossAmount: 7500 }]) },
      { id: 72n, dvId: 31n, documentDate: new Date('2026-11-04'), details: detailRows([{ source: 'JV', grossAmount: secondExpense }]) },
    ] as never);
    for (const amount of [7500, secondExpense]) {
      const cleared = amount === 7500 ? amount : Math.min(amount, 2500);
      tx.journalEntryHeader.findFirst.mockResolvedValueOnce({
        status: 'Posted',
        totalDebit: new Prisma.Decimal(amount),
        totalCredit: new Prisma.Decimal(amount),
        details: [
          { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(cleared) },
          { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(amount - cleared) },
        ],
      });
    }
    const result = await service.summary(user, '19');
    expect(result.amounts.liquidated).toBe(new Prisma.Decimal(7500 + secondExpense).toFixed(2));
    expect(result.amounts.advanceOutstanding).toBe('0.00');
    expect(result.amounts.reimbursementOutstanding).toBe(new Prisma.Decimal(Math.max(0, secondExpense - 2500)).toFixed(2));
    expect(result.settlementStatus).toBe(secondExpense === 2500 ? 'Settled' : 'For Reimbursement');
  });

  it('keeps a later release fully available after an earlier liquidation creates employee payable', async () => {
    const { service, tx } = setup();
    const partialAdvance = { ...advance, amount: new Prisma.Decimal(2000) };
    tx.cashAdvance.findFirst.mockResolvedValue(partialAdvance);
    tx.cashAdvance.findMany.mockResolvedValue([partialAdvance]);
    jest.spyOn(service as never, 'documents').mockResolvedValue([
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        number: 'DV-31',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
      {
        id: '2',
        type: 'DV',
        documentId: '32',
        number: 'DV-32',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
    ] as never);
    const voucher = (id: number, releaseId: number, releaseNo: string, amount: number) => ({
      id: BigInt(id),
      transactionNo: `JV-${id}`,
      documentDate: new Date('2026-11-11'),
      remarks: `Liquidation ${id}`,
      status: 'POSTED',
      dvId: BigInt(releaseId),
      cvId: null,
      details: detailRows([
        { source: 'DV', voucherNo: releaseNo, grossAmount: 1000 },
        { source: 'JV', grossAmount: amount },
      ]),
    });
    const first = voucher(71, 31, 'DV-31', 500);
    const second = voucher(72, 31, 'DV-31', 1000);
    const third = voucher(73, 32, 'DV-32', 1000);
    tx.journalVoucher.findMany.mockResolvedValue([second, first] as never);
    const journal = (cleared: number, payable: number, releaseNo: string) => ({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(cleared + payable),
      totalCredit: new Prisma.Decimal(cleared + payable),
      details: [
        { accountId: 20n, debit: new Prisma.Decimal(cleared + payable), credit: new Prisma.Decimal(0) },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', refNo: `DV:${releaseNo}`, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(cleared) },
        ...(payable ? [{ accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(payable) }] : []),
      ],
    });
    const journals = new Map([
      [71n, journal(500, 0, 'DV-31')],
      [72n, journal(500, 500, 'DV-31')],
      [73n, journal(1000, 0, 'DV-32')],
    ]);
    tx.journalEntryHeader.findFirst.mockImplementation(({ where }) => Promise.resolve(journals.get(where.referenceId)));

    const availability = await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 32n);
    expect(availability?.cashAdvanceBalance.toFixed(2)).toBe('1000.00');
    expect(availability?.availableAmount.toFixed(2)).toBe('1000.00');

    tx.journalVoucher.findMany.mockResolvedValue([third, second, first] as never);
    journals.set(73n, journal(500, 500, 'DV-32'));
    const unreconciled = await service.summary(user, '19');
    expect(unreconciled.outcome).toBeNull();
    expect(unreconciled.reimbursementWarning).toContain('Reimbursement is pending final liquidation');
    journals.set(73n, journal(1000, 0, 'DV-32'));
    const summary = await service.summary(user, '19');
    expect(summary.amounts).toMatchObject({ released: '2000.00', liquidated: '2500.00', reimbursementOutstanding: '500.00' });
    expect(summary.outcome).toBe('For Reimbursement');
    expect(summary.reimbursementJournalId).toBe('72');
    expect(
      (await service.findSettlementCandidates({ ...user, permissions: [...user.permissions, 'JV:view'] }, { purpose: 'REIMBURSEMENT', documentType: 'CV' }))
        .records,
    ).toMatchObject([{ availableAmount: 500, journalVoucherId: '72' }]);
  });

  it.each([
    [5000, 5000],
    [3000, 2000],
  ] as const)('attributes one posted JV clearing %s from CV and %s from DV without counting expense twice', async (cvCleared, dvCleared) => {
    const { service, tx } = setup();
    const documents = [
      {
        id: '1',
        type: 'CV',
        documentId: '31',
        number: 'CV-31',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(5000),
        status: 'POSTED',
      },
      {
        id: '2',
        type: 'DV',
        documentId: '32',
        number: 'DV-32',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(5000),
        status: 'POSTED',
      },
    ];
    jest.spyOn(service as never, 'documents').mockResolvedValue(documents as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        documentDate: new Date('2026-11-09'),
        status: 'POSTED',
        cvId: 31n,
        dvId: null,
        details: detailRows([
          { source: 'CV', voucherNo: 'CV-31', grossAmount: 5000 },
          { source: 'DV', voucherNo: 'DV-32', grossAmount: 5000 },
          { source: 'JV', grossAmount: cvCleared + dvCleared },
        ]),
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(cvCleared + dvCleared),
      totalCredit: new Prisma.Decimal(cvCleared + dvCleared),
      details: [
        { accountId: 20n, partyCodeSnapshot: 'SUPPLIER', debit: new Prisma.Decimal(cvCleared + dvCleared), credit: new Prisma.Decimal(0) },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', refNo: 'CV:CV-31', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(cvCleared) },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', refNo: 'DV:DV-32', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(dvCleared) },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.amounts.released).toBe('10000.00');
    expect(summary.amounts.liquidated).toBe(new Prisma.Decimal(cvCleared + dvCleared).toFixed(2));
    expect(summary.amounts.advanceOutstanding).toBe(new Prisma.Decimal(10000 - cvCleared - dvCleared).toFixed(2));
    expect(summary.journalVouchers).toEqual([
      expect.objectContaining({
        number: 'JV-71',
        sources: [
          { type: 'CV', documentId: '31' },
          { type: 'DV', documentId: '32' },
        ],
      }),
    ]);
    tx.cashAdvance.findMany.mockResolvedValue([advance] as never);
    expect((await service.getLiquidationSourceAvailability(tx as never, 7, 'CV', 31n))?.availableAmount.toFixed(2)).toBe(
      new Prisma.Decimal(5000 - cvCleared).toFixed(2),
    );
    expect((await service.getLiquidationSourceAvailability(tx as never, 7, 'DV', 32n))?.availableAmount.toFixed(2)).toBe(
      new Prisma.Decimal(5000 - dvCleared).toFixed(2),
    );
  });

  it.each([
    ['CV', '7500', '0', '2500.00', '0.00'],
    ['DV', '7500', '0', '2500.00', '0.00'],
    ['CV', '7379.47', '0', '2620.53', '0.00'],
    ['DV', '10000', '2000', '0.00', '2000.00'],
  ] as const)('derives %s settlement from net employee postings (%s advance, %s payable)', async (type, cleared, payable, refundDue, reimbursementDue) => {
    const { service, tx } = setup();
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(10000), status: 'POSTED' },
      ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        status: 'POSTED',
        documentDate: new Date('2026-11-04'),
        cvId: type === 'CV' ? 31n : null,
        dvId: type === 'DV' ? 31n : null,
      },
    ] as never);
    const withholding = new Prisma.Decimal(cleared === '7379.47' ? '120.53' : '0');
    const total = new Prisma.Decimal(cleared).plus(payable).plus(withholding);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: total,
      totalCredit: total,
      details: [
        { accountId: 20n, partyCodeSnapshot: 'SUPPLIER', debit: total, credit: new Prisma.Decimal(0) },
        { accountId: 21n, partyCodeSnapshot: 'SUPPLIER', debit: new Prisma.Decimal(0), credit: withholding },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(cleared) },
        { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(payable) },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.amounts.released).toBe('10000.00');
    expect(summary.amounts.advanceOutstanding).toBe(refundDue);
    expect(summary.amounts.reimbursementOutstanding).toBe(reimbursementDue);
    expect(summary.outcome).toBe(reimbursementDue === '0.00' ? 'For Refund' : 'For Reimbursement');
  });
  it('does not count a release from matching reference text without a source allocation', async () => {
    const { service, tx } = setup();
    tx.cashVoucher.findMany.mockResolvedValue([
      {
        id: 31n,
        transactionNo: 'CV-31',
        status: 'POSTED',
        amount: new Prisma.Decimal(10000),
        details: [{ debit: new Prisma.Decimal(10000), referenceId: 'CA:CA-0019', cashAdvanceId: null }],
      },
    ] as never);
    const summary = await service.summary(user, '19');
    expect(summary.amounts.released).toBe('0.00');
    expect(summary.canClose).toBe(false);
  });
  it.each(['OR', 'AR', 'CR'] as const)('resolves %s through its saved link with a customized CA number', async (type) => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ companyId: 7, cashAdvanceId: 19n, purpose: 'REFUND' });
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, transactionNo: 'EMP-ADV/2026/42' });
    await expect(service.findReceiptSource(user, type, '32')).resolves.toEqual({ id: '19', no: 'EMP-ADV/2026/42' });
    const field = type === 'OR' ? 'officialReceiptId' : type === 'AR' ? 'acknowledgementReceiptId' : 'collectionReceiptId';
    expect(tx.cashAdvanceSettlementDocument.findUnique).toHaveBeenCalledWith({ where: { [field]: 32n } });
  });

  it.each(['CV', 'DV', 'JV'] as const)('resolves a saved %s using allocation and voucher foreign keys', async (type) => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ id: 19n }] as never);
    tx.journalVoucher.findFirst.mockResolvedValue({ cvId: 31n, dvId: null });
    await expect(service.findVoucherSource(user, type, '71')).resolves.toEqual({ id: '19', no: advance.transactionNo });
    expect(tx.cashAdvance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 7, OR: expect.any(Array) }) }));
    if (type === 'JV') expect(tx.journalVoucher.findFirst).toHaveBeenCalledWith({ where: { id: 71n, companyId: 7 }, select: { cvId: true, dvId: true } });
  });

  it('does not guess a single CA for a voucher allocated across multiple advances', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ id: 19n }, { id: 20n }] as never);
    await expect(service.findVoucherSource(user, 'CV', '31')).resolves.toBeNull();
  });

  it('does not resolve a receipt linked to another company', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ companyId: 8, cashAdvanceId: 19n, purpose: 'REFUND' });
    await expect(service.findReceiptSource(user, 'OR', '32')).resolves.toBeNull();
    expect(tx.cashAdvance.findFirst).not.toHaveBeenCalled();
  });
  it.each([
    ['CV', 'OR'],
    ['CV', 'AR'],
    ['CV', 'CR'],
    ['DV', 'OR'],
    ['DV', 'AR'],
    ['DV', 'CR'],
  ] as const)('returns the unused 1000 from a 3000 %s advance through %s after 2000 JV expenses', async (type, receiptType) => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(3000) });
    const release = { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(3000), status: 'POSTED' };
    const documents = jest.spyOn(service as never, 'documents').mockResolvedValue([release] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        documentDate: new Date('2026-11-03'),
        status: 'POSTED',
        cvId: type === 'CV' ? 31n : null,
        dvId: type === 'DV' ? 31n : null,
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(2000),
      totalCredit: new Prisma.Decimal(2000),
      details: [
        { accountId: 20n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(2000), credit: new Prisma.Decimal(0), particulars: 'Actual expenses' },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(2000) },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.outcome).toBe('For Refund');
    expect(summary.displayStatus).toBe('Under Liquidation');
    expect(summary.amounts.advanceOutstanding).toBe('1000.00');
    expect(summary.amounts.reimbursementOutstanding).toBe('0.00');
    expect(summary.canClose).toBe(false);
    const receipt = { id: '2', type: receiptType, documentId: '32', purpose: 'REFUND', effective: false, amount: new Prisma.Decimal(1000), status: 'DRAFT' };
    documents.mockResolvedValue([release, receipt] as never);
    expect((await service.summary(user, '19')).amounts.advanceOutstanding).toBe('1000.00');
    documents.mockResolvedValue([release, { ...receipt, effective: true, status: 'POSTED', amount: new Prisma.Decimal(400) }] as never);
    const partial = await service.summary(user, '19');
    expect(partial.settlementStatus).toBe('Partially Refunded');
    expect(partial.amounts.advanceOutstanding).toBe('600.00');
    expect(partial.canClose).toBe(false);
    documents.mockResolvedValue([release, { ...receipt, effective: true, status: 'POSTED' }] as never);
    const returned = await service.summary(user, '19');
    expect(returned.amounts.advanceOutstanding).toBe('0.00');
    expect(returned.settlementStatus).toBe('Settled');
    expect(returned.displayStatus).toBe('Liquidated');
    expect(returned.canClose).toBe(true);
  });
  it.each([
    ['CV', 500],
    ['DV', 500],
    ['CV', 300],
    ['DV', 300],
  ] as const)('settles a %s advance of %s against 500 expenses through the JV', async (type, releasedAmount) => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({
      ...advance,
      amount: new Prisma.Decimal(releasedAmount),
    });
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(releasedAmount), status: 'POSTED' },
      ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        documentDate: new Date('2026-11-03'),
        status: 'POSTED',
        cvId: type === 'CV' ? 31n : null,
        dvId: type === 'DV' ? 31n : null,
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [
        { accountId: 20n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(50), credit: new Prisma.Decimal(0), particulars: 'Toll Fee' },
        { accountId: 21n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(150), credit: new Prisma.Decimal(0), particulars: 'Meals' },
        { accountId: 22n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(300), credit: new Prisma.Decimal(0), particulars: 'Gasoline' },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(releasedAmount) },
        { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(500 - releasedAmount) },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.outcome).toBe(releasedAmount === 500 ? 'Exact' : 'For Reimbursement');
    expect(summary.displayStatus).toBe(releasedAmount === 500 ? 'Liquidated' : 'Over Liquidated');
    expect(summary.amounts.liquidated).toBe('500.00');
    expect(summary.settlementStatus).toBe(releasedAmount === 500 ? 'Settled' : 'For Reimbursement');
    expect(summary.canClose).toBe(releasedAmount === 500);
    if (releasedAmount === 300) {
      expect(summary.amounts.reimbursementOutstanding).toBe('200.00');
      jest.spyOn(service as never, 'documents').mockResolvedValue([
        { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(300), status: 'POSTED' },
        { id: '2', type, documentId: '32', purpose: 'REIMBURSEMENT', effective: false, amount: new Prisma.Decimal(200), status: 'DRAFT' },
      ] as never);
      expect((await service.summary(user, '19')).canClose).toBe(false);
      jest.spyOn(service as never, 'documents').mockResolvedValue([
        { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(300), status: 'POSTED' },
        { id: '2', type, documentId: '32', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal(200), status: 'POSTED' },
      ] as never);
      const paid = await service.summary(user, '19');
      expect(paid.amounts.reimbursementOutstanding).toBe('0.00');
      expect(paid.displayStatus).toBe('Liquidated');
      expect(paid.canClose).toBe(true);
    }
    tx.journalVoucher.findMany.mockResolvedValue([]);
    expect((await service.summary(user, '19')).canClose).toBe(false);
  });
  it.each(
    [['AR'], ['CR'], ['OR'], ['AR', 'CR'], ['AR', 'OR'], ['CR', 'OR'], ['AR', 'CR', 'OR']].map((types) => ({
      allowedRefundDocumentTypes: types as CashAdvanceRefundDocumentType[],
    })),
  )('offers only allowed return modules: $allowedRefundDocumentTypes', async ({ allowedRefundDocumentTypes }) => {
    const { service, tx, settings } = setup();
    jest
      .mocked(settings.getCashAdvanceSettings)
      .mockResolvedValue({ ...DefaultCashAdvanceSettings, allowedRefundDocumentTypes, allowMultipleRefundDestinations: true });
    tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }] as never);
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, documentDate: new Date('2026-11-04') });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      pendingLiquidation: false,
      advanceBalance: new Prisma.Decimal(1500),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    for (const documentType of ['AR', 'CR', 'OR'] as const) {
      const result = await service.findSettlementCandidates(user, { purpose: 'REFUND', documentType });
      expect(result.records).toHaveLength(allowedRefundDocumentTypes.includes(documentType) ? 1 : 0);
    }
    expect(settings.getCashAdvanceSettings).toHaveBeenCalledWith(7, 4);
  });

  it.each(['AR', 'CR', 'OR'] as const)('blocks a disabled %s even when splitting returns is allowed', async (documentType) => {
    const { service, tx, settings } = setup();
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({
      ...DefaultCashAdvanceSettings,
      allowedRefundDocumentTypes: DefaultCashAdvanceSettings.allowedRefundDocumentTypes.filter((type) => type !== documentType),
      allowMultipleRefundDestinations: true,
    });
    jest.spyOn(service as never, 'state').mockResolvedValue({ finalPosted: true, documents: [] } as never);
    const expected = `${documentType} is not enabled for Cash Advance returns in Module Settings.`;
    await expect(
      service.reserveCopiedSettlement(tx as never, user, {
        advanceId: 19n,
        documentType,
        documentId: 77n,
        purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
      }),
    ).rejects.toThrow(expected);
    await expect(
      service.linkDocument(user, '19', {
        documentType,
        documentId: '77',
        purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
      }),
    ).rejects.toThrow(expected);
    expect(tx.cashAdvanceSettlementDocument.create).not.toHaveBeenCalled();
  });

  it('allows an existing return reservation to finish after its module is disabled', async () => {
    const { service, tx, settings } = setup();
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, allowedRefundDocumentTypes: ['OR'] });
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ cashAdvanceId: 19n, purpose: 'REFUND' });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(500),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    tx.collectionReceipt.findFirst.mockResolvedValue({
      id: 77n,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      referenceNo: 'CA-0019',
      grossAmount: new Prisma.Decimal(500),
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [
        { accountId: 21n, debit: new Prisma.Decimal(500), credit: new Prisma.Decimal(0) },
        { accountId: 12n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(500) },
      ],
    });
    await service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: 'CR',
      documentId: 77n,
      purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
    });
    expect(tx.cashAdvanceSettlementDocument.create).not.toHaveBeenCalled();
  });

  it('includes allowed return modules in the settlement summary', async () => {
    const { service, settings } = setup();
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, allowedRefundDocumentTypes: ['AR', 'OR'] });
    expect((await service.summary(user, '19')).allowedRefundDocumentTypes).toEqual(['AR', 'OR']);
  });

  it.each(['CR', 'OR'] as const)('disables %s returns when settings use the AR-only default', async (documentType) => {
    const { service, tx, settings } = setup();
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue(DefaultCashAdvanceSettings);
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(500),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    await expect(service.reserveCopiedSettlement(tx as never, user, { advanceId: 19n, documentType, documentId: 77n, purpose: 'REFUND' })).rejects.toThrow(
      `${documentType} is not enabled for Cash Advance returns in Module Settings.`,
    );
    expect(tx.cashAdvanceSettlementDocument.create).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'DRAFT', canClose: true, updated: 0 },
    { status: 'POSTED', canClose: false, updated: 0 },
    { status: 'POSTED', canClose: true, updated: 1 },
  ])('checks Auto Close after linking a new $status return (reconciled: $canClose)', async ({ status, canClose, updated }) => {
    const { service, tx } = setup();
    const state = jest
      .spyOn(service as never, 'state')
      .mockResolvedValueOnce({ finalPosted: true, advanceBalance: new Prisma.Decimal(500), payableBalance: new Prisma.Decimal(0), documents: [] } as never)
      .mockResolvedValueOnce({ canClose, settlementStatus: 'Settled' } as never);
    tx.officialReceipt.findFirst.mockResolvedValue({
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      referenceNo: 'CA-0019',
      grossAmount: new Prisma.Decimal(500),
      status,
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [
        { accountId: 21n, debit: new Prisma.Decimal(500), credit: new Prisma.Decimal(0) },
        { accountId: 12n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(500) },
      ],
    });

    await service.reserveCopiedSettlement(tx as never, user, { advanceId: 19n, documentType: 'OR', documentId: 77n, purpose: 'REFUND' });

    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledTimes(1);
    expect(tx.cashAdvance.updateMany).toHaveBeenCalledTimes(updated);
    if (status === 'POSTED') expect(tx.cashAdvanceSettlementDocument.create.mock.invocationCallOrder[0]).toBeLessThan(state.mock.invocationCallOrder[1]);
  });

  it.each([false, true])('enforces the refund destination setting (%s)', async (allowMultipleRefundDestinations) => {
    const { service, tx, settings } = setup();
    jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({
      ...DefaultCashAdvanceSettings,
      allowedRefundDocumentTypes: ['AR', 'CR', 'OR'],
      allowMultipleRefundDestinations,
    });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(1000),
      payableBalance: new Prisma.Decimal(0),
      documents: [{ purpose: 'REFUND', type: 'AR', status: 'POSTED', effective: true }],
    } as never);
    const result = service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: 'CR',
      documentId: 77n,
      purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
    });
    await expect(result).rejects.toThrow(allowMultipleRefundDestinations ? 'Settlement document must match' : 'already uses AR for refunds');
  });
  it.each(['CR', 'OR'] as const)('counts a posted %s refund only after its journal is posted', async (documentType) => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findMany.mockResolvedValue([
      { id: 51n, cashAdvanceId: 19n, companyId: 7, ...settlementFk(documentType, 41n), purpose: CashAdvanceSettlementDocumentPurpose.REFUND },
    ] as never);
    (documentType === 'CR' ? tx.collectionReceipt : tx.officialReceipt).findFirst.mockResolvedValue({
      transactionNo: `${documentType}-41`,
      status: 'POSTED',
      grossAmount: new Prisma.Decimal(500),
      partyId: 9n,
      branchUnitId: 4,
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Draft',
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [{}, {}],
    });
    expect((await service['documents'](tx as never, 19n, 7))[0].effective).toBe(false);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [{}, {}],
    });
    expect((await service['documents'](tx as never, 19n, 7))[0]).toEqual(expect.objectContaining({ type: documentType, effective: true }));
  });

  it.each(['CR', 'OR'] as const)('reserves a %s refund only with the employee advance credit and cash debit', async (documentType) => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(2000),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    const receipt = {
      id: 41n,
      companyId: 7,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      referenceNo: 'CA-0019',
      grossAmount: new Prisma.Decimal(500),
    };
    (documentType === 'CR' ? tx.collectionReceipt : tx.officialReceipt).findFirst.mockResolvedValue(receipt);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [
        { accountId: 21n, debit: new Prisma.Decimal(500), credit: new Prisma.Decimal(0) },
        { accountId: 12n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(500) },
      ],
    });
    await service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType,
      documentId: 41n,
      purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
    });
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ ...settlementFk(documentType, 41n), cashAdvanceId: 19n }),
    });
    tx.chartAccount.count.mockResolvedValue(0);
    await expect(
      service.reserveCopiedSettlement(tx as never, user, {
        advanceId: 19n,
        documentType,
        documentId: 42n,
        purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
      }),
    ).rejects.toThrow('Refund receipt must debit a posting cash or bank asset account.');
  });
  it.each(['missing journal', 'wrong employee', 'remaining release JV'])('does not offer settlement with %s', async (reason) => {
    const { service, tx } = setup();
    const releases = [
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(reason === 'remaining release JV' ? 5000 : 10000),
        status: 'POSTED',
      },
    ];
    if (reason === 'remaining release JV') releases.push({ ...releases[0], id: '2', documentId: '32' });
    jest.spyOn(service as never, 'documents').mockResolvedValue(releases as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      { id: 71n, transactionNo: 'JV-71', documentDate: new Date('2026-10-01'), status: 'POSTED', dvId: 31n, cvId: null },
    ] as never);
    if (reason !== 'missing journal')
      tx.journalEntryHeader.findFirst.mockResolvedValue({
        status: 'Posted',
        totalDebit: new Prisma.Decimal(4000),
        totalCredit: new Prisma.Decimal(4000),
        details: [
          {
            accountId: 12n,
            partyCodeSnapshot: reason === 'wrong employee' ? 'EMP_OTHER' : 'EMP9',
            debit: new Prisma.Decimal(0),
            credit: new Prisma.Decimal(4000),
          },
        ],
      });
    const result = await service.summary(user, '19');
    expect(result.outcome).toBeNull();
    expect(result.settlementStatus).toBe('Not Ready');
    expect(result.displayStatus).toBe('Fully Released');
  });

  it.each(['2000', '5000'])('shows the release status for a %s installment', async (amount) => {
    const { service } = setup();
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'CV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(amount), status: 'POSTED' },
      ] as never);
    const result = await service.summary(user, '19');
    expect(result.displayStatus).toBe('Partially Released');
    expect(result.releaseStatus).toBe('Partially Released');
    expect(result.liquidationProgress).toBe('For Liquidation');
    expect(result.financialStatus).toBe('Open');
    expect(result.outcome).toBeNull();
  });

  it('returns each CV/DV Journal Voucher link alongside repeated releases and a refund', async () => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'documents').mockResolvedValue([
      {
        id: '1',
        type: 'CV',
        documentId: '31',
        number: 'CV-31',
        documentDate: new Date('2026-09-29'),
        purpose: 'ADVANCE_RELEASE',
        effective: false,
        amount: new Prisma.Decimal(3000),
        status: 'DRAFT',
      },
      {
        id: '2',
        type: 'DV',
        documentId: '32',
        number: 'DV-32',
        purpose: 'ADVANCE_RELEASE',
        effective: false,
        amount: new Prisma.Decimal(7000),
        status: 'DRAFT',
      },
      { id: '3', type: 'AR', documentId: '33', number: 'AR-33', purpose: 'REFUND', effective: false, amount: new Prisma.Decimal(500), status: 'DRAFT' },
    ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      { id: 71n, transactionNo: 'JV-71', documentDate: new Date('2026-10-01'), status: 'POSTED', cvId: 31n, dvId: null },
      {
        id: 72n,
        transactionNo: 'JV-72',
        documentDate: new Date('2026-10-02'),
        status: 'DRAFT',
        cvId: null,
        dvId: 32n,
        draftLines: [
          { debit: 7000, credit: 0 },
          { debit: 0, credit: 7000 },
        ],
      },
    ] as never);
    tx.journalEntryHeader.findMany.mockImplementation(({ where }: { where: { referenceType: string } }) =>
      Promise.resolve(where.referenceType === 'JV' ? ([{ referenceId: 71n, totalDebit: new Prisma.Decimal(3000) }] as never) : ([] as never)),
    );

    const result = await service.summary(user, '19');

    expect(tx.journalVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 7,
          branchUnitId: 4,
          OR: [
            { cvId: 31n },
            { details: { some: { source: 'CV', voucherNo: 'CV-31' } } },
            { dvId: 32n },
            { details: { some: { source: 'DV', voucherNo: 'DV-32' } } },
          ],
        },
      }),
    );
    expect(result.documents.map((document) => document.type)).toEqual(['CV', 'DV', 'AR']);
    expect(result.documents[0]?.documentDate).toBe('2026-09-29T00:00:00.000Z');
    expect(result.journalVouchers).toEqual([
      expect.objectContaining({ number: 'JV-71', sourceType: 'CV', sourceDocumentId: '31', amount: '3000.00' }),
      expect.objectContaining({ number: 'JV-72', sourceType: 'DV', sourceDocumentId: '32', amount: '7000.00' }),
    ]);
  });

  it('lists every pending Copy From release without counting it as released cash', async () => {
    const { service, tx } = setup();
    tx.cashVoucher.findMany.mockImplementation(({ where }: { where: { status: unknown } }) =>
      typeof where.status === 'object'
        ? Promise.resolve([
            {
              id: 31n,
              transactionNo: 'CV-31',
              documentDate: new Date('2026-10-01'),
              status: 'DRAFT',
              details: [
                {
                  debit: new Prisma.Decimal(3000),
                  referenceId: 'CA:CA-0019',
                  cashAdvanceId: 19n,
                  netPayableAmount: new Prisma.Decimal(3000),
                },
              ],
            },
            {
              id: 32n,
              transactionNo: 'CV-32',
              documentDate: new Date('2026-10-02'),
              status: 'FOR_APPROVAL',
              details: [
                {
                  debit: new Prisma.Decimal(7000),
                  referenceId: 'CA:CA-0019',
                  cashAdvanceId: 19n,
                  netPayableAmount: new Prisma.Decimal(7000),
                },
              ],
            },
          ] as never)
        : Promise.resolve([] as never),
    );

    const result = await service.summary(user, '19');

    expect(result.pendingReleaseDocuments).toEqual([
      expect.objectContaining({ type: 'CV', documentId: '31', number: 'CV-31', status: 'DRAFT', amount: '3000.00' }),
      expect.objectContaining({ type: 'CV', documentId: '32', number: 'CV-32', status: 'FOR_APPROVAL', amount: '7000.00' }),
    ]);
    expect(result.amounts.released).toBe('0.00');
    expect(result.documents).toEqual([]);
    expect(tx.journalVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { cvId: 31n },
            { details: { some: { source: 'CV', voucherNo: 'CV-31' } } },
            { cvId: 32n },
            { details: { some: { source: 'CV', voucherNo: 'CV-32' } } },
          ],
        }),
      }),
    );
  });

  it('lists a posted release DV with an unreleased check, with its amount, without counting it as released', async () => {
    const { service, tx } = setup();
    tx.disbursementVoucher.findMany.mockImplementation(({ where }: { where: { status: unknown } }) =>
      where.status === 'POSTED'
        ? Promise.resolve([
            {
              id: 41n,
              transactionNo: 'DV-41',
              documentDate: new Date('2026-10-03'),
              status: 'POSTED',
              amount: new Prisma.Decimal(5000),
              paymentDetails: { checkNo: '000001', bankName: 'BDO' },
              partyNameSnapshot: 'Payee',
              checkReleases: [],
              details: [{ referenceId: 'CA:CA-0019', cashAdvanceId: 19n, netPayableAmount: new Prisma.Decimal(5000) }],
            },
          ] as never)
        : Promise.resolve([] as never),
    );

    const result = await service.summary(user, '19');

    expect(result.awaitingCheckReleaseDocuments).toEqual([
      { type: 'DV', documentId: '41', number: 'DV-41', documentDate: '2026-10-03T00:00:00.000Z', status: 'POSTED', amount: '5000.00' },
    ]);
    expect(result.amounts.released).toBe('0.00');
  });

  it('lists a posted release CV whose cash is not released, without counting it as released (decision 2026-12-02)', async () => {
    const { service, tx } = setup();
    tx.cashVoucher.findMany.mockImplementation(({ where }: { where: { status: unknown } }) =>
      where.status === 'POSTED'
        ? Promise.resolve([
            {
              id: 51n,
              transactionNo: 'CV-51',
              documentDate: new Date('2026-10-04'),
              status: 'POSTED',
              amount: new Prisma.Decimal(4000),
              releasedAt: null,
              details: [{ referenceId: 'CA:CA-0019', cashAdvanceId: 19n, netPayableAmount: new Prisma.Decimal(4000) }],
            },
          ] as never)
        : Promise.resolve([] as never),
    );

    const result = await service.summary(user, '19');

    expect(result.awaitingCheckReleaseDocuments).toEqual([
      { type: 'CV', documentId: '51', number: 'CV-51', documentDate: '2026-10-04T00:00:00.000Z', status: 'POSTED', amount: '4000.00' },
    ]);
    expect(result.amounts.released).toBe('0.00');
  });

  it.each([
    ['8000', '0', 'For Refund', '2000.00', '0.00', '0', '0'],
    ['10000', '2000', 'For Reimbursement', '0.00', '2000.00', '0', '0'],
    ['10000', '0', 'Settled', '0.00', '0.00', '0', '0'],
    ['8000', '0', 'Partially Refunded', '1000.00', '0.00', '1000', '0'],
    ['8000', '0', 'Settled', '0.00', '0.00', '2000', '0'],
    ['10000', '2000', 'Partially Reimbursed', '0.00', '1000.00', '0', '1000'],
    ['10000', '2000', 'Settled', '0.00', '0.00', '0', '2000'],
  ])('uses a posted release JV with advance credit %s and payable %s', async (cleared, payable, status, refund, reimbursement, refunded, reimbursed) => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'documents').mockResolvedValue([
      { id: '1', type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(10000), status: 'POSTED' },
      { id: '2', type: 'AR', documentId: '32', purpose: 'REFUND', effective: true, amount: new Prisma.Decimal(refunded), status: 'POSTED' },
      { id: '3', type: 'CV', documentId: '33', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal(reimbursed), status: 'POSTED' },
    ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      { id: 71n, transactionNo: 'JV-71', documentDate: new Date('2026-10-01'), status: 'POSTED', dvId: 31n, cvId: null },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(cleared).plus(payable),
      totalCredit: new Prisma.Decimal(cleared).plus(payable),
      details: [
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(cleared) },
        { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(payable) },
      ],
    });
    const result = await service.summary(user, '19');
    expect(result.settlementStatus).toBe(status);
    expect(result.displayStatus).toBe(status === 'Settled' ? 'Liquidated' : new Prisma.Decimal(payable).gt(0) ? 'Over Liquidated' : 'Under Liquidation');
    expect(result.liquidationProgress).toBe(status === 'Settled' ? 'Fully Liquidated' : 'For Settlement');
    expect(result.financialStatus).toBe(status === 'Settled' ? 'Liquidated' : 'Open');
    expect(result.amounts.advanceOutstanding).toBe(refund);
    expect(result.amounts.reimbursementOutstanding).toBe(reimbursement);
    const expense = new Prisma.Decimal(cleared).plus(payable);
    expect(result.outcome).toBe(expense.eq(10000) ? 'Exact' : expense.gt(10000) ? 'For Reimbursement' : 'For Refund');
  });

  it.each([
    [5000, 'For Refund', '80.35', '0.00'],
    [4000, 'For Refund', '1080.35', '0.00'],
    [5080.35, 'Settled', '0.00', '0.00'],
    [6000, 'For Reimbursement', '0.00', '919.65'],
  ] as const)('settles gross spending of %s using the net employee payment after withholding', async (gross, status, refund, reimbursement) => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ ...advance, amount: new Prisma.Decimal(5000) }] as never);
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(5000) });
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(5000), status: 'POSTED' },
      ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        transactionNo: 'JV-71',
        documentDate: new Date('2026-11-04'),
        status: 'POSTED',
        dvId: 31n,
        cvId: null,
        details: detailRows([
          { source: 'DV', grossAmount: 5000 },
          { source: 'JV', grossAmount: gross, atcAmount: 80.35 },
        ]),
      },
    ] as never);
    const net = new Prisma.Decimal(gross).minus('80.35');
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(gross),
      totalCredit: new Prisma.Decimal(gross),
      details: [
        { accountId: 20n, debit: new Prisma.Decimal(gross), credit: new Prisma.Decimal(0) },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: Prisma.Decimal.min(net, 5000) },
        { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: Prisma.Decimal.max(net.minus(5000), 0) },
        { accountId: 30n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal('80.35') },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.amounts.liquidated).toBe(net.toFixed(2));
    expect(summary.amounts.grossLiquidated).toBe(new Prisma.Decimal(gross).toFixed(2));
    expect(summary.amounts.liquidationWithholding).toBe('80.35');
    expect(summary.amounts.advanceOutstanding).toBe(refund);
    expect(summary.amounts.reimbursementOutstanding).toBe(reimbursement);
    expect(summary.settlementStatus).toBe(status);
    expect(summary.canClose).toBe(status === 'Settled');
    expect(summary.displayStatus).toBe(status === 'Settled' ? 'Liquidated' : net.lt(5000) ? 'Under Liquidation' : 'Over Liquidated');
    expect(summary.liquidationProgress).toBe(status === 'Settled' ? 'Fully Liquidated' : 'For Settlement');
    expect((await service.getLiquidationSourceBalance(tx as never, 7, 'DV', 31n)).toFixed(2)).toBe(refund);
  });

  it.each(['CV', 'DV'] as const)('recognizes a posted Copy From %s release without manual linkage', async (type) => {
    const { service, tx } = setup();
    const voucher = {
      id: 31n,
      transactionNo: `${type}-31`,
      status: 'POSTED',
      amount: new Prisma.Decimal(15000),
      details: [
        {
          debit: new Prisma.Decimal(10000),
          referenceId: 'CA:CA-0019',
          cashAdvanceId: 19n,
          netPayableAmount: new Prisma.Decimal(10000),
        },
        {
          debit: new Prisma.Decimal(5000),
          referenceId: 'CA:OTHER',
          cashAdvanceId: 52n,
          netPayableAmount: new Prisma.Decimal(5000),
        },
      ],
    };
    (type === 'CV' ? tx.cashVoucher : tx.disbursementVoucher).findMany.mockResolvedValue([voucher] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(15000),
      totalCredit: new Prisma.Decimal(15000),
      details: [{ accountId: 12n, debit: new Prisma.Decimal(15000), credit: new Prisma.Decimal(0) }],
    });
    const result = await service.summary(user, '19');
    expect(result.amounts.released).toBe('10000.00');
    expect(result.releaseStatus).toBe('Fully Released');
    expect(result.displayStatus).toBe('Fully Released');
    expect(result.historicalWarning).toBeNull();
    expect(result.documents).toEqual([expect.objectContaining({ type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true })]);
    expect(tx.cashAdvanceSettlementDocument.create).not.toHaveBeenCalled();
  });

  it('does not recognize a copied release without a posted journal', async () => {
    const { service, tx } = setup();
    tx.cashVoucher.findMany.mockResolvedValue([
      {
        id: 31n,
        status: 'POSTED',
        amount: new Prisma.Decimal(10000),
        details: [{ debit: new Prisma.Decimal(10000), referenceId: 'CA:CA-0019', cashAdvanceId: null }],
      },
    ] as never);
    const result = await service.summary(user, '19');
    expect(result.amounts.released).toBe('0.00');
    expect(result.historicalWarning).toContain('CV:31');
  });

  it('rejects unauthorized transitions', async () => {
    const { service } = setup();
    await expect(service.close({ ...user, permissions: [] }, '19')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not disclose another company advance', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue(null);
    await expect(service.summary(user, '19')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.cashAdvance.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 7 }) }));
  });

  it('denies a CA in a branch outside the user scope', async () => {
    const { service } = setup();
    await expect(service.summary({ ...user, accessScope: AccessScopeLevel.BRANCH, userModules: { items: [], byBranch: [] } }, '19')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects duplicate source documents before counting cash again', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ id: 1n });
    await expect(
      service.linkDocument(user, '19', {
        documentType: 'CV',
        documentId: '31',
        purpose: 'ADVANCE_RELEASE',
      }),
    ).rejects.toThrow('already linked');
  });

  it('blocks closure until final liquidation and settlement are complete', async () => {
    const { service, tx, prisma } = setup();
    await expect(service.close(user, '19')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.cashAdvance.update).not.toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });

  it('does not release money when a voucher is only approved', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findMany.mockResolvedValue([{ id: 1n, cashAdvanceId: 19n, companyId: 7, cashVoucherId: 31n, purpose: 'ADVANCE_RELEASE' }]);
    tx.cashVoucher.findFirst.mockImplementation(({ where }: { where: { id?: bigint } }) =>
      where.id
        ? Promise.resolve({ transactionNo: 'CV-31', status: 'FOR_APPROVAL', amount: new Prisma.Decimal(10000), partyId: 9n, branchUnitId: 4 })
        : Promise.resolve(null),
    );
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'For Approval',
      totalDebit: new Prisma.Decimal(10000),
      totalCredit: new Prisma.Decimal(10000),
      details: [{ id: 1 }, { id: 2 }],
    });
    const result = await service.summary(user, '19');
    expect(result.amounts.released).toBe('0.00');
    expect(result.releaseStatus).toBe('Not Released');
    expect(result.displayStatus).toBe('For Release');
    expect(result.documents[0].effective).toBe(false);
  });

  it('shows Fully Released once the released amount plus the cancelled remainder covers the approved amount', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, cancelledReleaseAmount: new Prisma.Decimal(4000) });
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'CV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(6000), status: 'POSTED' },
      ] as never);
    const result = await service.summary(user, '19');
    expect(result.releaseStatus).toBe('Fully Released');
  });

  it('rejects a new settlement on a closed Cash Advance with a clear message', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status: CashAdvanceStatus.CLOSED });
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue(null);
    await expect(
      service.reserveCopiedSettlement(tx as never, user, {
        advanceId: 19n,
        documentType: 'DV',
        documentId: 55n,
        purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
      }),
    ).rejects.toThrow('CA-0019 is already closed');
  });

  it('re-validates a document already linked to a Cash Advance that auto-closed after it', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status: CashAdvanceStatus.CLOSED });
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ cashAdvanceId: 19n, purpose: CashAdvanceSettlementDocumentPurpose.REFUND });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(0),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    const error = await service
      .reserveCopiedSettlement(tx as never, user, {
        advanceId: 19n,
        documentType: 'AR',
        documentId: 31n,
        purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
      })
      .then(
        () => null,
        (caught: unknown) => caught as Error,
      );
    expect(error?.message ?? '').not.toMatch(/must be approved|already closed/);
  });

  it('reserves a copied refund and keeps the posted balance validation tied to its journal', async () => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(2000),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue(null);
    tx.acknowledgementReceipt.findFirst.mockResolvedValue({
      id: 31n,
      companyId: 7,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      grossAmount: new Prisma.Decimal(2000),
      referenceNo: 'CA-0019',
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(2000),
      totalCredit: new Prisma.Decimal(2000),
      details: [
        { accountId: 10n, debit: new Prisma.Decimal(2000), credit: new Prisma.Decimal(0) },
        { accountId: 12n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(2000) },
      ],
    });
    await service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: 'AR',
      documentId: 31n,
      purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
    });
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cashAdvanceId: 19n, acknowledgementReceiptId: 31n, purpose: 'REFUND' }),
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(2000),
      totalCredit: new Prisma.Decimal(2000),
      details: [],
    });
    await expect(
      service.reserveCopiedSettlement(tx as never, user, {
        advanceId: 19n,
        documentType: 'AR',
        documentId: 32n,
        purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
      }),
    ).rejects.toThrow('Settlement journal must post');
  });

  it("accepts a copied refund that credits the Cash Advance Type's Advance Account", async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, cashAdvanceType: { name: 'Employee Cash Advance', advanceAccountId: 40n } });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(2000),
      payableBalance: new Prisma.Decimal(0),
      documents: [],
    } as never);
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue(null);
    tx.acknowledgementReceipt.findFirst.mockResolvedValue({
      id: 33n,
      companyId: 7,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      grossAmount: new Prisma.Decimal(2000),
      referenceNo: 'CA-0019',
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(2000),
      totalCredit: new Prisma.Decimal(2000),
      details: [
        { accountId: 10n, debit: new Prisma.Decimal(2000), credit: new Prisma.Decimal(0) },
        { accountId: 40n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(2000) },
      ],
    });
    await service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: 'AR',
      documentId: 33n,
      purpose: CashAdvanceSettlementDocumentPurpose.REFUND,
    });
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cashAdvanceId: 19n, acknowledgementReceiptId: 33n, purpose: 'REFUND' }),
    });
  });

  it.each(['CV', 'DV'] as const)('reimburses the posted 468.75 payable for a %s release without including withholding', async (type) => {
    const { service, tx } = setup();
    tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }] as never);
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(2000), documentDate: new Date('2026-11-06') });
    const release = { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(2000), status: 'POSTED' };
    const documents = jest.spyOn(service as never, 'documents').mockResolvedValue([release] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        cvId: type === 'CV' ? 31n : null,
        dvId: type === 'DV' ? 31n : null,
        documentDate: new Date('2026-11-06'),
        details: detailRows([
          { source: type, grossAmount: 2000 },
          { source: 'JV', grossAmount: 2500, atcAmount: 31.25 },
        ]),
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(2500),
      totalCredit: new Prisma.Decimal(2500),
      details: [
        { accountId: 20n, debit: new Prisma.Decimal(2500), credit: new Prisma.Decimal(0) },
        { accountId: 30n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal('31.25') },
        { accountId: 12n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(2000) },
        { accountId: 13n, partyCodeSnapshot: 'EMP9', debit: new Prisma.Decimal(0), credit: new Prisma.Decimal('468.75') },
      ],
    });
    const summary = await service.summary(user, '19');
    expect(summary.amounts).toMatchObject({
      released: '2000.00',
      liquidated: '2468.75',
      grossLiquidated: '2500.00',
      liquidationWithholding: '31.25',
      reimbursementOutstanding: '468.75',
    });
    expect(summary.reimbursementWarning).toBeNull();
    expect((await service.findSettlementCandidates(user, { purpose: 'REIMBURSEMENT' })).records).toMatchObject([{ availableAmount: 468.75 }]);
    documents.mockResolvedValue([
      release,
      { id: '2', type, documentId: '41', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal('468.75'), status: 'POSTED' },
    ] as never);
    const partiallyReimbursed = await service.summary(user, '19');
    expect(partiallyReimbursed.amounts).toMatchObject({ released: '2000.00', reimbursed: '468.75', reimbursementOutstanding: '0.00' });
    expect(partiallyReimbursed.settlementStatus).toBe('Settled');
    expect(partiallyReimbursed.canClose).toBe(true);
  });

  describe('Employee Payable account', () => {
    const noPayableType = { ...advance, party: { employeePayableDisbursementType: null, partyTypes: ['EMPLOYEE'] } };

    it('uses the employee payable Disbursement Type account first', async () => {
      const { service, settings } = setup();
      await expect(service['employeePayableAccount']({} as never, advance as never)).resolves.toEqual({
        accountId: 13n,
        disbursementType: advance.party.employeePayableDisbursementType,
      });
      expect(settings.getCashAdvanceSettings).not.toHaveBeenCalled();
    });

    it('falls back to the company Cash Advance settings account when the employee has no payable type', async () => {
      const { service, settings } = setup();
      jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, employeePayableAccountId: '13' });
      await expect(service['employeePayableAccount']({} as never, noPayableType as never)).resolves.toEqual({ accountId: 13n, disbursementType: null });
      expect(settings.getCashAdvanceSettings).toHaveBeenCalledWith(7, null, {});
    });

    it('lists the reimbursement with the settings account and no Disbursement Type', async () => {
      const { service, tx, settings } = setup();
      jest.mocked(settings.getCashAdvanceSettings).mockResolvedValue({ ...DefaultCashAdvanceSettings, employeePayableAccountId: '13' });
      const accountant = { ...user, permissions: [...user.permissions, 'JV:view'] };
      const date = new Date('2026-11-11');
      tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }]);
      tx.cashAdvance.findFirst.mockResolvedValue({ ...noPayableType, amount: new Prisma.Decimal(2000), documentDate: date });
      tx.chartAccount.findFirst.mockResolvedValue({ accountCode: '2010', accountTitle: 'Employee Payable' });
      const releases = [
        {
          id: '1',
          type: 'DV',
          documentId: '31',
          number: 'DV000001',
          purpose: 'ADVANCE_RELEASE',
          effective: true,
          amount: new Prisma.Decimal(1000),
          status: 'POSTED',
        },
      ];
      jest.spyOn(service as never, 'documents').mockResolvedValue(releases as never);
      tx.journalVoucher.findMany.mockResolvedValue([
        {
          id: 71n,
          dvId: 31n,
          cvId: null,
          transactionNo: 'JV000001',
          documentDate: date,
          remarks: 'Internet expense',
          status: 'POSTED',
          details: detailRows([{ source: 'JV', grossAmount: 1200 }]),
        },
      ] as never);
      const line = (accountId: bigint, debit: number, credit: number) => ({
        accountId,
        debit: new Prisma.Decimal(debit),
        credit: new Prisma.Decimal(credit),
        partyCodeSnapshot: 'EMP9',
      });
      tx.journalEntryHeader.findFirst.mockResolvedValue({
        status: 'Posted',
        totalDebit: new Prisma.Decimal(1200),
        totalCredit: new Prisma.Decimal(1200),
        details: [line(20n, 1200, 0), line(12n, 0, 1000), line(13n, 0, 200)],
      });
      const [record] = (await service.findSettlementCandidates(accountant, { purpose: 'REIMBURSEMENT', documentType: 'DV' })).records;
      expect(record).toMatchObject({ availableAmount: 200, accountId: '13', accountCode: '2010', accountTitle: 'Employee Payable' });
      expect(record.disbursementTypeId).toBeUndefined();
      expect(record.blockedReason).toBeUndefined();
    });
  });

  it('offers and reserves a 200 reimbursement after liquidating 1200 from a 1000 partial release', async () => {
    const { service, tx } = setup();
    const accountant = { ...user, permissions: [...user.permissions, 'JV:view'] };
    const date = new Date('2026-11-11');
    tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }]);
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(2000), documentDate: date });
    const documents = jest.spyOn(service as never, 'documents').mockResolvedValue([
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        number: 'DV000001',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
    ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        dvId: 31n,
        cvId: null,
        transactionNo: 'JV000001',
        documentDate: date,
        remarks: 'Internet expense',
        status: 'POSTED',
        details: detailRows([{ source: 'JV', grossAmount: 1200 }]),
      },
    ] as never);
    const line = (accountId: bigint, debit: number, credit: number) => ({
      accountId,
      debit: new Prisma.Decimal(debit),
      credit: new Prisma.Decimal(credit),
      partyCodeSnapshot: 'EMP9',
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      status: 'Posted',
      totalDebit: new Prisma.Decimal(1200),
      totalCredit: new Prisma.Decimal(1200),
      details: [line(20n, 1200, 0), line(12n, 0, 1000), line(13n, 0, 200)],
    });
    const summary = await service.summary(accountant, '19');
    expect(summary.amounts).toMatchObject({ requested: '2000.00', released: '1000.00', liquidated: '1200.00', reimbursementOutstanding: '200.00' });
    expect(summary.outcome).toBe('For Reimbursement');
    expect(summary.reimbursementJournalId).toBe('71');
    expect(summary.canClose).toBe(false);
    expect((await service.findSettlementCandidates(accountant, { purpose: 'REIMBURSEMENT', documentType: 'DV' })).records).toMatchObject([
      { availableAmount: 200, journalVoucherNo: 'JV000001' },
    ]);
    const voucher = {
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      amount: new Prisma.Decimal(200),
      status: 'DRAFT',
      referenceModule: 'Cash Advance Reimbursement',
      voucherReferenceNoSnapshot: 'JV:JV000001',
      creditAccountId: 10n,
      paymentMethod: 'Check',
    };
    tx.disbursementVoucher.findFirst.mockResolvedValue(voucher);
    await service.reserveCopiedSettlement(tx as never, accountant, {
      advanceId: 19n,
      documentType: 'DV',
      documentId: 41n,
      purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
    });
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledTimes(1);
    voucher.status = 'POSTED';
    const payment = {
      status: 'Posted',
      totalDebit: new Prisma.Decimal(200),
      totalCredit: new Prisma.Decimal(200),
      details: [line(13n, 200, 0), line(10n, 0, 200)],
    };
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ cashAdvanceId: 19n, purpose: 'REIMBURSEMENT' });
    tx.journalEntryHeader.findFirst.mockImplementation(({ where }) =>
      Promise.resolve(
        where.referenceId === 71n
          ? {
              status: 'Posted',
              totalDebit: new Prisma.Decimal(1200),
              totalCredit: new Prisma.Decimal(1200),
              details: [line(20n, 1200, 0), line(12n, 0, 1000), line(13n, 0, 200)],
            }
          : payment,
      ),
    );
    documents.mockResolvedValue([
      { id: '1', type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(1000), status: 'POSTED' },
      { id: '2', type: 'DV', documentId: '41', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal(200), status: 'POSTED', journal: payment },
    ] as never);
    await service.validateLinkedSettlement(tx as never, accountant, 'DV', 41n);
    expect((await service.summary(accountant, '19')).amounts.reimbursementOutstanding).toBe('0.00');
    expect(tx.cashAdvance.updateMany).not.toHaveBeenCalled();

    documents.mockResolvedValue([
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        number: 'DV000001',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
      { id: '2', type: 'DV', documentId: '41', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal(200), status: 'POSTED', journal: payment },
      {
        id: '3',
        type: 'DV',
        documentId: '32',
        number: 'DV000002',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
    ] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 72n,
        dvId: 32n,
        cvId: null,
        transactionNo: 'JV000002',
        documentDate: date,
        remarks: 'Cash Advance for Purchasing 512 GB HDD',
        status: 'POSTED',
        details: detailRows([{ source: 'JV', grossAmount: 500 }]),
      },
      {
        id: 71n,
        dvId: 31n,
        cvId: null,
        transactionNo: 'JV000001',
        documentDate: date,
        remarks: 'Internet expense',
        status: 'POSTED',
        details: detailRows([{ source: 'JV', grossAmount: 1200 }]),
      },
    ] as never);
    tx.journalEntryHeader.findFirst.mockImplementation(({ where }) =>
      Promise.resolve(
        where.referenceId === 71n
          ? {
              status: 'Posted',
              totalDebit: new Prisma.Decimal(1200),
              totalCredit: new Prisma.Decimal(1200),
              details: [line(20n, 1200, 0), line(12n, 0, 1000), line(13n, 0, 200)],
            }
          : where.referenceId === 72n
            ? { status: 'Posted', totalDebit: new Prisma.Decimal(500), totalCredit: new Prisma.Decimal(500), details: [line(20n, 500, 0), line(12n, 0, 500)] }
            : payment,
      ),
    );
    const afterSecondRelease = await service.summary(accountant, '19');
    expect(afterSecondRelease.amounts).toMatchObject({
      released: '2000.00',
      liquidated: '1700.00',
      employeePayable: '200.00',
      reimbursed: '200.00',
      advanceOutstanding: '500.00',
      reimbursementOutstanding: '0.00',
    });
    expect(afterSecondRelease.outcome).toBe('For Refund');
    expect(afterSecondRelease.canClose).toBe(false);
    // The refund copies the latest liquidation JV's Remarks, not the reimbursement JV's.
    expect((await service.findSettlementCandidates(accountant, { purpose: 'REFUND', documentType: 'AR' })).records).toMatchObject([
      { availableAmount: 500, remarks: 'Cash Advance for Purchasing 512 GB HDD' },
    ]);
    documents.mockResolvedValue([
      {
        id: '1',
        type: 'DV',
        documentId: '31',
        number: 'DV000001',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
      { id: '2', type: 'DV', documentId: '41', purpose: 'REIMBURSEMENT', effective: true, amount: new Prisma.Decimal(200), status: 'POSTED', journal: payment },
      {
        id: '3',
        type: 'DV',
        documentId: '32',
        number: 'DV000002',
        purpose: 'ADVANCE_RELEASE',
        effective: true,
        amount: new Prisma.Decimal(1000),
        status: 'POSTED',
      },
      { id: '4', type: 'AR', documentId: '51', purpose: 'REFUND', effective: true, amount: new Prisma.Decimal(500), status: 'POSTED' },
    ] as never);
    const settled = await service.summary(accountant, '19');
    expect(settled.amounts).toMatchObject({ refunded: '500.00', advanceOutstanding: '0.00', reimbursementOutstanding: '0.00' });
    expect(settled.settlementStatus).toBe('Settled');
    expect(settled.canClose).toBe(true);
  });

  it.each(['CV', 'DV'] as const)('copies and posts one net 450.90 %s reimbursement supported by the liquidation payable', async (type) => {
    const { service, tx } = setup();
    const accountant = { ...user, permissions: [...user.permissions, 'JV:view'] };
    const date = new Date('2026-11-09');
    tx.cashAdvance.findMany.mockResolvedValue([{ id: advance.id }]);
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, amount: new Prisma.Decimal(5000), documentDate: date });
    const release = { id: '1', type, documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(5000), status: 'POSTED' };
    const documents = jest.spyOn(service as never, 'documents').mockResolvedValue([release] as never);
    tx.journalVoucher.findMany.mockResolvedValue([
      {
        id: 71n,
        dvId: type === 'DV' ? 31n : null,
        cvId: type === 'CV' ? 31n : null,
        transactionNo: 'JV000001',
        documentDate: date,
        remarks: 'Cash Advance for Buying a Brand New Monitor',
        status: 'POSTED',
        details: detailRows([{ source: 'JV', grossAmount: 5500 }]),
      },
    ]);
    const line = (accountId: bigint, debit: number, credit: number, atcCode?: string) => ({
      accountId,
      debit: new Prisma.Decimal(debit),
      credit: new Prisma.Decimal(credit),
      atcCode,
      partyCodeSnapshot: advance.partyCodeSnapshot,
    });
    const liquidation = {
      status: 'Posted',
      totalDebit: new Prisma.Decimal(5500),
      totalCredit: new Prisma.Decimal(5500),
      details: [line(20n, 5500, 0), line(12n, 0, 5000), line(13n, 0, 450.9), line(30n, 0, 49.1, 'WC158')],
    };
    const payment = {
      status: 'Posted',
      totalDebit: new Prisma.Decimal(450.9),
      totalCredit: new Prisma.Decimal(450.9),
      details: [line(13n, 450.9, 0), line(10n, 0, 450.9)],
    };
    const voucher = {
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      amount: new Prisma.Decimal(450.9),
      status: 'DRAFT',
      referenceModule: 'Cash Advance Reimbursement',
      voucherReferenceNoSnapshot: 'JV:JV000001',
      paymentMethod: 'Check',
      creditAccountId: 10n,
    };
    (type === 'CV' ? tx.cashVoucher : tx.disbursementVoucher).findFirst.mockResolvedValue(voucher);
    tx.journalEntryHeader.findFirst.mockImplementation(({ where }) => Promise.resolve(where.referenceId === 71n ? liquidation : payment));

    const query = { purpose: 'REIMBURSEMENT', documentType: type } as const;
    const reserve = () =>
      service.reserveCopiedSettlement(tx as never, accountant, {
        advanceId: 19n,
        documentType: type,
        documentId: 41n,
        purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
      });
    expect((await service.findSettlementCandidates(accountant, query)).records).toMatchObject([
      {
        journalVoucherNo: 'JV000001',
        remarks: 'Cash Advance for Buying a Brand New Monitor',
        availableAmount: 450.9,
        employeePayableAmount: 450.9,
        disbursementTypeId: '14',
        disbursementTypeName: 'Employee Reimbursement',
      },
    ]);
    const shortPayable = await service.summary(accountant, '19');
    expect(shortPayable.amounts).toMatchObject({
      liquidated: '5450.90',
      grossLiquidated: '5500.00',
      liquidationWithholding: '49.10',
      reimbursementOutstanding: '450.90',
    });
    expect(shortPayable.reimbursementWarning).toBeNull();
    expect(shortPayable.reimbursementJournalId).toBe('71');
    voucher.amount = new Prisma.Decimal(500);
    await expect(reserve()).rejects.toThrow('exceeds the remaining Cash Advance balance');
    voucher.amount = new Prisma.Decimal(450.9);
    await reserve();
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledTimes(1);
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ cashAdvanceId: 19n, purpose: 'REIMBURSEMENT' });
    const reimbursement = { id: '2', type, documentId: '41', purpose: 'REIMBURSEMENT', amount: voucher.amount, status: 'DRAFT', effective: false };
    documents.mockResolvedValue([release, reimbursement] as never);
    expect((await service.findSettlementCandidates(accountant, query)).records).toEqual([]);

    voucher.status = 'FOR_APPROVAL';
    await reserve();
    expect((await service.summary(accountant, '19')).reimbursementWarning).toBeNull();
    voucher.voucherReferenceNoSnapshot = 'JV:JV-OTHER';
    await expect(reserve()).rejects.toThrow('Copy the posted Cash Advance liquidation Journal Voucher');
    voucher.voucherReferenceNoSnapshot = 'JV:JV000001';
    payment.details = [line(13n, 440.9, 0), line(21n, 10, 0), line(10n, 0, 450.9)];
    await expect(reserve()).rejects.toThrow('Settlement journal must post the full amount');
    payment.details = [line(13n, 450.9, 0), line(10n, 0, 450.9)];
    await reserve();
    voucher.status = 'POSTED';
    payment.status = 'Draft';
    await expect(reserve()).rejects.toThrow('Post the reimbursement Check Voucher journal');
    payment.status = 'Posted';
    documents.mockResolvedValue([release, { ...reimbursement, status: 'POSTED', effective: true, journal: payment }] as never);
    await service.validateLinkedSettlement(tx as never, accountant, type, 41n);
    expect(tx.cashAdvance.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: CashAdvanceStatus.CLOSED } }));
    const paid = await service.summary(accountant, '19');
    expect(paid.amounts).toMatchObject({ released: '5000.00', liquidated: '5450.90', reimbursed: '450.90', reimbursementOutstanding: '0.00' });
    expect(paid.canClose).toBe(true);
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledTimes(1);
    // Older gross payments must remain visible as an overpayment, without creating another settlement.
    documents.mockResolvedValue([
      release,
      {
        ...reimbursement,
        amount: new Prisma.Decimal(500),
        status: 'POSTED',
        effective: true,
        journal: { ...payment, details: [line(13n, 500, 0), line(10n, 0, 500)] },
      },
    ] as never);
    const overpaid = await service.summary(accountant, '19');
    expect(overpaid.amounts.reimbursementOutstanding).toBe('-49.10');
    expect(overpaid.needsReconciliation).toBe(true);
    expect(overpaid.displayStatus).toBe('Reconciliation Required');
    expect(overpaid.outcome).toBeNull();
    expect(overpaid.canClose).toBe(false);
    expect((await service.findSettlementCandidates(accountant, query)).records).toEqual([]);
  });

  it.each([
    ['CV', '500.00', true],
    ['DV', '500.00', true],
    ['CV', '468.75', false],
    ['DV', '468.75', false],
  ] as const)('checks a copied %s reimbursement of 500.00 against the posted payable of %s', async (type, postedPayable, canReserve) => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(0),
      payableBalance: new Prisma.Decimal(500),
      postedPayableBalance: new Prisma.Decimal(postedPayable),
      documents: [],
    } as never);
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue(null);
    const voucher = type === 'CV' ? tx.cashVoucher : tx.disbursementVoucher;
    voucher.findFirst.mockResolvedValue({
      id: 41n,
      companyId: 7,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      amount: new Prisma.Decimal(500),
      creditAccountId: 10n,
      referenceModule: 'Cash Advance Reimbursement',
      voucherReferenceNoSnapshot: 'CA:CA-0019',
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(500),
      totalCredit: new Prisma.Decimal(500),
      details: [
        { accountId: 13n, debit: new Prisma.Decimal(500), credit: new Prisma.Decimal(0) },
        { accountId: 10n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(500) },
      ],
    });
    const reservation = service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: type,
      documentId: 41n,
      purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
    });
    if (!canReserve) {
      await expect(reservation).rejects.toThrow('Reconcile the employee payable before reimbursing.');
      expect(tx.cashAdvanceSettlementDocument.create).not.toHaveBeenCalled();
      return;
    }
    await reservation;
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cashAdvanceId: 19n, ...settlementFk(type, 41n), purpose: 'REIMBURSEMENT' }),
    });
  });

  it('reopens a closed CA whose effective balances no longer reconcile', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status: CashAdvanceStatus.CLOSED });
    await expect(service.reopenForReconciliation(user, '19')).resolves.toEqual({ status: 'POSTED' });
    expect(tx.cashAdvance.update).toHaveBeenCalledWith({ where: { id: 19n }, data: { status: CashAdvanceStatus.POSTED } });
  });
});
