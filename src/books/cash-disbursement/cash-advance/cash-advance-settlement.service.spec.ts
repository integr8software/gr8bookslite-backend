import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CashAdvanceLiquidationStatus, CashAdvanceSettlementDocumentPurpose, CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { AccessScopeLevel, MembershipStatus } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';

const user = { id: 2, companyId: 7, role: AppRole.USER, permissions: ['CA:update', 'CA:view'] } as AuthUser;
const advance = {
  id: 19n,
  companyId: 7,
  branchUnitId: 4,
  partyId: 9n,
  partyCodeSnapshot: 'EMP9',
  currencyCode: 'PHP',
  exchangeRate: new Prisma.Decimal(1),
  amount: new Prisma.Decimal(10000),
  transactionNo: 'CA-0019',
  details: [{ partyId: 9n }],
  cancelledReleaseAmount: new Prisma.Decimal(0),
  status: CashAdvanceStatus.POSTED,
  deletedAt: null,
  party: { employeeAdvanceAccountId: 12n, employeePayableAccountId: 13n, partyTypes: ['EMPLOYEE'] },
};

function setup() {
  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  } as unknown as CoreLookupService;
  const tx = {
    cashAdvance: { findFirst: jest.fn().mockResolvedValue(advance), update: jest.fn() },
    cashAdvanceSettlementDocument: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    cashAdvanceLiquidationBatch: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), update: jest.fn() },
    cashAdvanceDetail: { findMany: jest.fn().mockResolvedValue([]) },
    cashVoucher: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucher: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    acknowledgementReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    collectionReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    officialReceipt: { findFirst: jest.fn().mockResolvedValue(null) },
    chartAccount: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn() },
    journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), create: jest.fn() },
    journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1n }) },
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  const prisma = {
    ...tx,
    membership: { findUnique: jest.fn().mockResolvedValue({ status: MembershipStatus.ACTIVE }) },
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  return { service: new CashAdvanceSettlementService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore), tx, prisma };
}

describe('CashAdvanceSettlementService guards', () => {
  it.each(['CR', 'OR'] as const)('counts a posted %s refund only after its journal is posted', async (documentType) => {
    const { service, tx } = setup();
    tx.cashAdvanceSettlementDocument.findMany.mockResolvedValue([
      { id: 51n, cashAdvanceId: 19n, companyId: 7, documentType, documentId: 41n, purpose: CashAdvanceSettlementDocumentPurpose.REFUND },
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
      data: expect.objectContaining({ documentType, documentId: 41n, cashAdvanceId: 19n }),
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
    tx.journalVoucher.findMany.mockResolvedValue([{ id: 71n, dvId: 31n, cvId: null }] as never);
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

  it.each([
    [false, '3000', 'Partially Liquidated', 'Open'],
    [true, '10000', 'Fully Liquidated', 'Liquidated'],
  ])('derives aggregate liquidation progress after a posted batch (final: %s)', async (isFinal, amount, progress, financialStatus) => {
    const { service, tx } = setup();
    jest
      .spyOn(service as never, 'documents')
      .mockResolvedValue([
        { id: '1', type: 'DV', documentId: '31', purpose: 'ADVANCE_RELEASE', effective: true, amount: new Prisma.Decimal(10000), status: 'POSTED' },
      ] as never);
    tx.cashAdvanceLiquidationBatch.findMany.mockResolvedValue([
      {
        id: 71n,
        status: CashAdvanceLiquidationStatus.POSTED,
        isFinal,
        remarks: null,
        createdByUserId: 3,
        lines: [{ id: 72n, accountId: 20n, amount: new Prisma.Decimal(amount), entrySide: 'DEBIT', particulars: null, evidenceRef: 'R-1' }],
      },
    ] as never);
    tx.journalEntryHeader.findMany.mockResolvedValue([{ referenceId: 71n, status: 'Posted' }] as never);
    const result = await service.summary(user, '19');
    expect(result.liquidationProgress).toBe(progress);
    expect(result.financialStatus).toBe(financialStatus);
    expect(result.settlementStatus).toBe(isFinal ? 'Settled' : 'Not Ready');
    expect(result.outcome).toBe(isFinal ? 'Exact' : null);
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
    tx.journalVoucher.findMany.mockResolvedValue([{ id: 71n, dvId: 31n, cvId: null }] as never);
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
    expect(result.displayStatus).toBe(status);
    expect(result.liquidationProgress).toBe(status === 'Settled' ? 'Fully Liquidated' : 'For Settlement');
    expect(result.financialStatus).toBe(status === 'Settled' ? 'Liquidated' : 'Open');
    expect(result.amounts.advanceOutstanding).toBe(refund);
    expect(result.amounts.reimbursementOutstanding).toBe(reimbursement);
    const expense = new Prisma.Decimal(cleared).plus(payable);
    expect(result.outcome).toBe(expense.eq(10000) ? 'Exact' : expense.gt(10000) ? 'For Reimbursement' : 'For Refund');
  });

  it.each(['CV', 'DV'] as const)('recognizes a posted Copy From %s release without manual linkage', async (type) => {
    const { service, tx } = setup();
    tx.cashAdvanceDetail.findMany.mockResolvedValue([{ id: 51n }] as never);
    const voucher = {
      id: 31n,
      transactionNo: `${type}-31`,
      status: 'POSTED',
      amount: new Prisma.Decimal(15000),
      details: [
        {
          debit: new Prisma.Decimal(10000),
          referenceId: 'CA:CA-0019',
          sourceAllocations: [{ cashAdvanceDetailId: 51n, amountApplied: new Prisma.Decimal(10000) }],
        },
        {
          debit: new Prisma.Decimal(5000),
          referenceId: 'CA:OTHER',
          sourceAllocations: [{ cashAdvanceDetailId: 52n, amountApplied: new Prisma.Decimal(5000) }],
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
        details: [{ debit: new Prisma.Decimal(10000), referenceId: 'CA:CA-0019', sourceAllocations: [] }],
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
    tx.cashAdvanceSettlementDocument.findMany.mockResolvedValue([
      { id: 1n, cashAdvanceId: 19n, companyId: 7, documentType: 'CV', documentId: 31n, purpose: 'ADVANCE_RELEASE' },
    ]);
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
      data: expect.objectContaining({ cashAdvanceId: 19n, documentType: 'AR', documentId: 31n, purpose: 'REFUND' }),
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

  it('reserves a copied reimbursement against the employee payable account', async () => {
    const { service, tx } = setup();
    jest.spyOn(service as never, 'state').mockResolvedValue({
      finalPosted: true,
      advanceBalance: new Prisma.Decimal(0),
      payableBalance: new Prisma.Decimal(2000),
      documents: [],
    } as never);
    tx.cashAdvanceSettlementDocument.findUnique.mockResolvedValue(null);
    tx.disbursementVoucher.findFirst.mockResolvedValue({
      id: 41n,
      companyId: 7,
      branchUnitId: 4,
      partyId: 9n,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      amount: new Prisma.Decimal(2000),
      creditAccountId: 10n,
      referenceModule: 'Cash Advance Reimbursement',
      voucherReferenceNoSnapshot: 'CA:CA-0019',
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({
      totalDebit: new Prisma.Decimal(2000),
      totalCredit: new Prisma.Decimal(2000),
      details: [
        { accountId: 13n, debit: new Prisma.Decimal(2000), credit: new Prisma.Decimal(0) },
        { accountId: 10n, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(2000) },
      ],
    });
    await service.reserveCopiedSettlement(tx as never, user, {
      advanceId: 19n,
      documentType: 'DV',
      documentId: 41n,
      purpose: CashAdvanceSettlementDocumentPurpose.REIMBURSEMENT,
    });
    expect(tx.cashAdvanceSettlementDocument.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ cashAdvanceId: 19n, documentType: 'DV', documentId: 41n, purpose: 'REIMBURSEMENT' }),
    });
  });

  it('reopens a closed CA when its posted liquidation is reversed', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status: CashAdvanceStatus.CLOSED });
    tx.cashAdvanceLiquidationBatch.findFirst.mockResolvedValue({
      id: 41n,
      cashAdvanceId: 19n,
      companyId: 7,
      status: CashAdvanceLiquidationStatus.POSTED,
      isFinal: true,
      payableAccountId: null,
      lines: [],
    });
    jest.spyOn(service as never, 'post').mockResolvedValue(undefined as never);
    await expect(service.transition(user, '19', '41', { status: CashAdvanceLiquidationStatus.REVERSED })).resolves.toEqual({ id: '41', status: 'REVERSED' });
    expect(tx.cashAdvance.update).toHaveBeenCalledWith({ where: { id: 19n }, data: { status: CashAdvanceStatus.POSTED } });
    expect(tx.cashAdvanceLiquidationBatch.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: CashAdvanceLiquidationStatus.REVERSED }) }),
    );
  });

  it('does not edit approved or posted liquidation lines', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceLiquidationBatch.findFirst.mockResolvedValue({ id: 41n, status: CashAdvanceLiquidationStatus.POSTED });
    await expect(service.updateBatch(user, '19', '41', { isFinal: true, lines: [] })).rejects.toThrow('Only draft');
  });

  it('does not let a preparer approve their own liquidation', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceLiquidationBatch.findFirst.mockResolvedValue({
      id: 41n,
      cashAdvanceId: 19n,
      companyId: 7,
      createdByUserId: user.id,
      status: CashAdvanceLiquidationStatus.FOR_APPROVAL,
      lines: [],
    });
    await expect(service.transition(user, '19', '41', { status: CashAdvanceLiquidationStatus.APPROVED })).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.cashAdvanceLiquidationBatch.update).not.toHaveBeenCalled();
  });

  it('does not post a liquidation journal twice', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceLiquidationBatch.findFirst.mockResolvedValue({
      id: 41n,
      cashAdvanceId: 19n,
      companyId: 7,
      status: CashAdvanceLiquidationStatus.APPROVED,
      isFinal: false,
      payableAccountId: null,
      lines: [{ accountId: 88n, amount: new Prisma.Decimal(100), entrySide: 'DEBIT', particulars: null }],
    });
    tx.journalEntryHeader.findFirst.mockResolvedValue({ id: 3n });
    await expect(service.transition(user, '19', '41', { status: CashAdvanceLiquidationStatus.POSTED })).rejects.toThrow('already exists');
    expect(tx.cashAdvanceLiquidationBatch.update).not.toHaveBeenCalled();
  });

  it('posts liquidation remarks and uses them for a line without particulars', async () => {
    const { service, tx } = setup();
    tx.cashAdvanceLiquidationBatch.findFirst.mockResolvedValue({
      id: 41n,
      cashAdvanceId: 19n,
      companyId: 7,
      status: CashAdvanceLiquidationStatus.APPROVED,
      isFinal: true,
      remarks: 'Travel expenses reconciled',
      payableAccountId: null,
      lines: [{ accountId: 88n, amount: new Prisma.Decimal(10000), entrySide: 'DEBIT', particulars: null }],
    });
    jest.spyOn(service as never, 'state').mockResolvedValue({
      commitmentComplete: true,
      released: new Prisma.Decimal(10000),
      liquidated: new Prisma.Decimal(0),
      refunded: new Prisma.Decimal(0),
    } as never);
    tx.journalEntryHeader.findFirst.mockResolvedValue(null);
    tx.chartAccount.findMany.mockResolvedValue([
      { id: 88n, accountCode: '5000', accountTitle: 'Travel expenses' },
      { id: 12n, accountCode: '1100', accountTitle: 'Employee advances' },
    ]);

    await service.transition(user, '19', '41', { status: CashAdvanceLiquidationStatus.POSTED });

    expect(tx.journalEntryHeader.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        remarks: 'Travel expenses reconciled',
        details: { create: expect.arrayContaining([expect.objectContaining({ particulars: 'Travel expenses reconciled' })]) },
      }),
    });
  });

  it('reopens a closed CA whose effective balances no longer reconcile', async () => {
    const { service, tx } = setup();
    tx.cashAdvance.findFirst.mockResolvedValue({ ...advance, status: CashAdvanceStatus.CLOSED });
    await expect(service.reopenForReconciliation(user, '19')).resolves.toEqual({ status: 'POSTED' });
    expect(tx.cashAdvance.update).toHaveBeenCalledWith({ where: { id: 19n }, data: { status: CashAdvanceStatus.POSTED } });
  });
});
