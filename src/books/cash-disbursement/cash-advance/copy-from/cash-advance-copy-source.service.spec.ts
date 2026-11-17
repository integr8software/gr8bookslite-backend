import { CashAdvanceStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { CashAdvanceCopySourceService } from './cash-advance-copy-source.service';

const authUser: AuthUser = {
  id: 1,
  companyId: 1,
  role: AppRole.SUPER_ADMIN,
  systemRole: null as never,
  membershipRole: null,
  membershipStatus: null,
  companyRoleId: null,
  companyRoleCode: null,
  companyRoleName: null,
  accessScope: null,
  enabledModules: [],
  permissions: [],
  userModules: { byBranch: [], items: [] },
};

function createPrismaMock() {
  return {
    cashAdvanceDetail: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([
        {
          amount: '500000.00',
          branchUnitId: 2,
          responsibilityCenterCodeSnapshot: null,
          responsibilityCenterSnapshot: null,
          disbursementAccount: { accountCode: '1130', accountTitle: 'Advances to Employees' },
          cashAdvance: {
            branchUnitId: 2,
            disbursementAccount: { accountCode: '1130', accountTitle: 'Advances to Employees' },
            currencyCode: 'PHP',
            documentDate: new Date('2026-09-09T00:00:00.000Z'),
            exchangeRate: '1.000000',
            paymentMethod: 'Cash',
            transactionNo: 'CA-000001',
          },
          id: 10n,
          lineNumber: 1,
          partyCodeSnapshot: 'PM-000003',
          partyId: 100n,
          partyNameSnapshot: 'Jeshua Mark Sarmiento Bay',
          projectCodeSnapshot: null,
          projectNameSnapshot: null,
          particulars: null,
          status: CashAdvanceStatus.POSTED,
        },
      ]),
    },
    cashVoucherDetail: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    disbursementVoucherDetail: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    cashVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
    cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    cashAdvanceReleaseConfirmation: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('CashAdvanceCopySourceService', () => {
  const coreMock = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  } as unknown as CoreLookupService;

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('returns each CA row disbursement type for %s copy', async (target) => {
    const prisma = createPrismaMock();
    const [first] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      { ...first, disbursementTypeId: 14n, disbursementType: { name: 'Advances To Employees' } },
      { ...first, id: 11n, lineNumber: 2, disbursementTypeId: 15n, disbursementType: { name: 'Travel Advance' } },
    ] as never);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target });

    expect(result.records.map((record) => record.details[0])).toMatchObject([
      { disbursementTypeId: '14', disbursementType: 'Advances To Employees' },
      { disbursementTypeId: '15', disbursementType: 'Travel Advance' },
    ]);
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('uses the CA type for a legacy second row without its own type in %s', async (target) => {
    const prisma = createPrismaMock();
    const [first] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      { ...first, disbursementTypeId: 14n, disbursementType: { name: 'Advances To Employees' } },
      {
        ...first,
        id: 11n,
        lineNumber: 2,
        disbursementAccount: null,
        accountCodeSnapshot: '',
        accountTitleSnapshot: null,
        disbursementTypeId: null,
        disbursementType: null,
        disbursementTypeSnapshot: null,
      },
    ] as never);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target });

    expect(result.records[1].details[0]).toMatchObject({
      accountCode: '1130',
      accountTitle: 'Advances to Employees',
      disbursementTypeId: '14',
      disbursementType: 'Advances To Employees',
    });
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('uses the reduced approved amount for %s availability', async (target) => {
    const prisma = createPrismaMock();
    const [row] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([{ ...row, amount: '5000.00', approvedAmount: '3000.00' }] as never);
    prisma.cashVoucherDetail.findMany.mockResolvedValue([
      { id: 40n, referenceId: 'CA-DETAIL:10', netPayableAmount: 1000, grossAmount: 1000, debit: 1000, credit: 0 },
    ]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);
    const result = await service.findCandidates(authUser, { target });
    expect(result.records[0]).toMatchObject({ amount: 3000, consumedAmount: 1000, availableAmount: 2000 });
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('rejects %s releases above the approved balance', async (target) => {
    const row = {
      id: 10n,
      amount: 5000,
      approvedAmount: 3000,
      branchUnitId: 2,
      partyCodeSnapshot: 'EMP1',
      partyId: 100n,
      cashAdvance: { status: CashAdvanceStatus.POSTED, currencyCode: 'PHP', transactionNo: 'CA-000001', partyId: 100n, partyCodeSnapshot: 'EMP1' },
    };
    const tx = {
      $executeRaw: jest.fn(),
      cashAdvanceDetail: { findMany: jest.fn().mockResolvedValue([row]) },
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvanceReleaseConfirmation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CashAdvanceCopySourceService({ persistence: tx } as unknown as BooksPrismaService, coreMock);
    const input = {
      companyId: 1,
      branchUnitId: 2,
      currencyCode: 'PHP',
      partyCode: 'EMP1',
      referenceModule: 'Employee Advance',
      target,
      details: [{ referenceId: 'CA-DETAIL:10', debit: 3000.01 }],
    };
    await expect(service.validateCopiedDetails(tx as never, input)).rejects.toThrow('3000.00');
    await expect(service.validateCopiedDetails(tx as never, { ...input, details: [{ referenceId: 'CA-DETAIL:10', debit: 3000 }] })).resolves.toEqual([]);
  });

  it('returns a line-level source from the separate detail table', async () => {
    const prisma = createPrismaMock();
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);
    const result = await service.findCandidates(authUser, { target: 'cash-voucher' });

    expect(result.records[0]).toEqual(
      expect.objectContaining({
        id: '10',
        paymentMethod: 'Cash',
        transactionNo: 'CA-000001',
        details: [expect.objectContaining({ id: '10', referenceNo: 'CA:CA-000001', accountCode: '1130', accountTitle: 'Advances to Employees' })],
      }),
    );
  });

  it('counts vouchers using tagged Cash Advance detail references as consumed', async () => {
    const prisma = createPrismaMock();
    prisma.cashVoucherDetail.findMany.mockResolvedValue([
      { id: 40n, referenceId: 'CA-DETAIL:10', netPayableAmount: 100, grossAmount: 100, debit: 100, credit: 0, accountTitleSnapshot: 'Advances to Employees' },
    ]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target: 'disbursement-voucher' });

    expect(result.records[0]).toEqual(expect.objectContaining({ availableAmount: 499900 }));
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('copies CA header Remarks separately from line Particulars for %s', async (target) => {
    const prisma = createPrismaMock();
    const [row] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      {
        ...row,
        particulars: 'Medical consultation',
        cashAdvance: { ...row.cashAdvance, remarks: 'Cash Advance for medical bills' },
      },
    ]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target });

    expect(result.records[0]).toMatchObject({
      remarks: 'Cash Advance for medical bills',
      details: [{ particulars: 'Medical consultation' }],
    });
    expect(result.records[0].details[0]).not.toHaveProperty('remarks');
    for (const search of ['consultation', 'medical bills']) {
      const matches = await service.findCandidates(authUser, { target, search });
      expect(matches.records).toHaveLength(1);
    }
  });

  it.each([null, 'Operations'])('keeps the project separate from responsibility center %s', async (responsibilityCenter) => {
    const prisma = createPrismaMock();
    const [row] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      {
        ...row,
        responsibilityCenterSnapshot: responsibilityCenter,
        cashAdvance: { ...row.cashAdvance, projectCodeSnapshot: 'PRJ-001', projectNameSnapshot: 'Medical Assistance' },
      },
    ]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);
    const result = await service.findCandidates(authUser, { target: 'disbursement-voucher' });
    expect(result.records[0]).toMatchObject({ projectCode: 'PRJ-001', projectName: 'Medical Assistance', details: [{ responsibilityCenter }] });
  });

  it('counts allocated amounts against the exact Cash Advance detail when one transaction has multiple employees', async () => {
    const prisma = createPrismaMock();
    const [first] = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      first,
      { ...first, id: 11n, lineNumber: 2, partyCodeSnapshot: 'PM-000004', partyNameSnapshot: 'Second Employee', amount: '250.00' },
    ]);
    prisma.disbursementVoucherDetail.findMany.mockResolvedValue([
      { id: 41n, referenceId: 'CA:CA-000001', netPayableAmount: 100, grossAmount: 100, debit: 100, credit: 0, accountTitleSnapshot: 'Advances to Employees' },
    ]);
    prisma.disbursementVoucherSourceAllocation.findMany.mockResolvedValue([{ cashAdvanceDetailId: 10n, disbursementVoucherDetailId: 41n, amountApplied: 100 }]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target: 'cash-voucher' });

    expect(result.records.map((record) => [record.id, record.availableAmount])).toEqual([
      ['10', 499900],
      ['11', 250],
    ]);
  });

  it('uses the CA reference for a configured transaction number prefix', async () => {
    const prisma = createPrismaMock();
    const rows = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([{ ...rows[0], cashAdvance: { ...rows[0].cashAdvance, transactionNo: 'ADV-000001' } }]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, { target: 'cash-voucher' });

    expect(result.records[0]).toEqual(
      expect.objectContaining({
        referencePrefix: 'CA',
        details: [expect.objectContaining({ referenceNo: 'CA:ADV-000001' })],
      }),
    );
  });

  it('does not restrict candidates by party when Party Name is empty', async () => {
    const prisma = createPrismaMock();
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    await service.findCandidates(authUser, {
      branchUnitId: 2,
      target: 'cash-voucher',
    });

    expect(prisma.cashAdvanceDetail.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({
          partyCodeSnapshot: expect.anything(),
          partyNameSnapshot: expect.anything(),
          partyId: expect.anything(),
        }),
      }),
    );
  });

  it('returns every entry of a transaction when one entry matches the party filter', async () => {
    const prisma = createPrismaMock();
    const rows = await prisma.cashAdvanceDetail.findMany();
    prisma.cashAdvanceDetail.findMany.mockResolvedValue([
      { ...rows[0], id: 11n, lineNumber: 2, partyCodeSnapshot: 'PM-000004', partyNameSnapshot: 'Second Employee', amount: '250.00' },
      rows[0],
    ]);
    const service = new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

    const result = await service.findCandidates(authUser, {
      branchUnitId: 2,
      limit: 1,
      partyCode: 'PM-000003',
      partyName: 'Display Name That May Differ',
      target: 'disbursement-voucher',
    });

    expect(result.records.map((record) => record.id)).toEqual(['10', '11']);
    expect(result.pagination.total).toBe(1);
    expect(prisma.cashAdvanceDetail.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({ partyCodeSnapshot: expect.anything() }),
      }),
    );
  });

  it('validates copied entries from different employees in the same Cash Advance', async () => {
    const sourceRows = [
      { id: 10n, amount: 100, branchUnitId: 2, partyCodeSnapshot: 'PM-000003', partyId: 100n },
      { id: 11n, amount: 250, branchUnitId: 2, partyCodeSnapshot: 'PM-000004', partyId: 101n },
    ].map((row) => ({
      ...row,
      cashAdvance: { status: CashAdvanceStatus.POSTED, currencyCode: 'PHP', transactionNo: 'CA-000001', partyId: 100n, partyCodeSnapshot: 'PM-000003' },
    }));
    const tx = {
      $executeRaw: jest.fn(),
      cashAdvanceDetail: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce(sourceRows.map(({ id }) => ({ id })))
          .mockResolvedValueOnce(sourceRows)
          .mockResolvedValueOnce(sourceRows),
      },
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvanceReleaseConfirmation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CashAdvanceCopySourceService({ persistence: {} } as BooksPrismaService, coreMock);

    await expect(
      service.validateCopiedDetails(tx as never, {
        branchUnitId: 2,
        companyId: 1,
        currencyCode: 'PHP',
        details: [
          { referenceId: 'CA-DETAIL:10', debit: 100 },
          { referenceId: '11', debit: 250 },
        ],
        partyCode: 'PM-000003',
        referenceModule: 'Employee Advance',
        target: 'cash-voucher',
      }),
    ).resolves.toEqual([]);
  });

  describe('duplicate fund release guard', () => {
    const row = {
      id: 10n,
      amount: 5000,
      approvedAmount: null,
      branchUnitId: 2,
      partyCodeSnapshot: 'EMP1',
      partyId: 100n,
      cashAdvance: { id: 7n, status: CashAdvanceStatus.POSTED, currencyCode: 'PHP', transactionNo: 'CA-000001', partyId: 100n, partyCodeSnapshot: 'EMP1' },
    };
    const existingCv = {
      id: 120n,
      transactionNo: 'CV-000120',
      status: 'DRAFT',
      documentDate: new Date('2026-11-17T00:00:00.000Z'),
      createdAt: new Date(),
      referenceModule: 'Employee Advance',
      details: [
        {
          id: 1n,
          referenceId: 'CA-DETAIL:10',
          accountTitleSnapshot: 'Advances to Employees',
          debit: 2000,
          credit: 0,
          grossAmount: 2000,
          netPayableAmount: 2000,
          sourceAllocations: [{ cashAdvanceDetailId: 10n, amountApplied: 2000 }],
        },
      ],
    };
    const createTx = (existing: unknown[] = [existingCv], confirmed: unknown[] = []) => ({
      $executeRaw: jest.fn(),
      cashAdvanceDetail: { findMany: jest.fn().mockResolvedValue([row]) },
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([{ cashAdvanceDetailId: 10n, cashVoucherDetailId: 1n, amountApplied: 2000 }]) },
      disbursementVoucherSourceAllocation: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue(existing) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashAdvanceReleaseConfirmation: { findMany: jest.fn().mockResolvedValue(confirmed) },
    });
    const input = {
      companyId: 1,
      branchUnitId: 2,
      currencyCode: 'PHP',
      partyCode: 'EMP1',
      referenceModule: 'Employee Advance',
      target: 'cash-voucher' as const,
      details: [{ referenceId: 'CA-DETAIL:10', debit: 2000 }],
    };
    const service = () => new CashAdvanceCopySourceService({ persistence: {} } as BooksPrismaService, coreMock);

    it('allows the first release without confirmation', async () => {
      await expect(service().validateCopiedDetails(createTx([]) as never, input)).resolves.toEqual([]);
    });

    it('blocks a second release and flags a same-amount unposted release as a likely duplicate', async () => {
      const error = await service()
        .validateCopiedDetails(createTx() as never, input)
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({ status: 409 });
      const body = (error as { getResponse: () => Record<string, unknown> }).getResponse();
      expect(body).toMatchObject({
        code: 'CA_DUPLICATE_RELEASE',
        cashAdvances: [
          {
            transactionNo: 'CA-000001',
            requestedAmount: 2000,
            likelyDuplicate: true,
            existing: [{ type: 'CV', key: 'CV:120', transactionNo: 'CV-000120', status: 'DRAFT', amount: 2000 }],
          },
        ],
      });
    });

    it('asks again when the acknowledged releases are stale or the reason is too short', async () => {
      await expect(
        service().validateCopiedDetails(createTx() as never, {
          ...input,
          releaseConfirmation: { reason: 'Second tranche for hotel', acknowledgedDocumentIds: ['CV:99'] },
        }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        service().validateCopiedDetails(createTx() as never, { ...input, releaseConfirmation: { reason: 'short', acknowledgedDocumentIds: ['CV:120'] } }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('accepts an intentional installment with a reason and returns it for recording', async () => {
      const result = await service().validateCopiedDetails(createTx() as never, {
        ...input,
        releaseConfirmation: { reason: 'Second tranche for hotel booking', acknowledgedDocumentIds: ['cv:120'] },
      });
      expect(result).toEqual([
        expect.objectContaining({
          cashAdvanceId: 7n,
          transactionNo: 'CA-000001',
          reason: 'Second tranche for hotel booking',
          existing: [expect.objectContaining({ key: 'CV:120' })],
        }),
      ]);
    });

    it('does not ask again when editing a voucher already confirmed as an installment', async () => {
      const tx = createTx([existingCv], [{ cashAdvance: { transactionNo: 'CA-000001' } }]);
      await expect(service().validateCopiedDetails(tx as never, { ...input, currentTargetId: 121n })).resolves.toEqual([]);
      expect(tx.cashVoucher.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: 121n } }) }));
    });

    it('records the confirmation and a Cash Advance audit event', async () => {
      const tx = {
        cashAdvanceReleaseConfirmation: { upsert: jest.fn() },
        createAuditLog: jest.fn(),
      };
      await service().recordReleaseConfirmations(
        tx as never,
        authUser,
        [{ companyId: 1, cashAdvanceId: 7n, transactionNo: 'CA-000001', reason: 'Second tranche for hotel', existing: [] }],
        'CV',
        121n,
        'CV-000121',
      );
      expect(tx.cashAdvanceReleaseConfirmation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { documentType_documentId_cashAdvanceId: { documentType: 'CV', documentId: 121n, cashAdvanceId: 7n } },
          create: expect.objectContaining({ reason: 'Second tranche for hotel', confirmedByUserId: 1 }),
        }),
      );
      expect(tx.createAuditLog).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: 'INSTALLMENT_RELEASE_CONFIRMED', entityType: 'CashAdvance', entityId: '7' }),
      });
    });
  });
});
