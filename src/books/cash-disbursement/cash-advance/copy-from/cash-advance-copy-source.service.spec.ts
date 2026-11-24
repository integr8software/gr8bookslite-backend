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

// One Advance Recipient per Cash Advance: the Cash Advance itself is the Copy From source.
const advanceRow = {
  id: 10n,
  amount: '500000.00',
  approvedAmount: null as string | null,
  branchUnitId: 2,
  currencyCode: 'PHP',
  documentDate: new Date('2026-09-09T00:00:00.000Z'),
  exchangeRate: '1.000000',
  paymentMethod: 'Cash',
  transactionNo: 'CA-000001',
  partyCodeSnapshot: 'PM-000003',
  partyId: 100n,
  partyNameSnapshot: 'Jeshua Mark Sarmiento Bay',
  projectCodeSnapshot: null as string | null,
  projectNameSnapshot: null as string | null,
  particulars: null as string | null,
  remarks: null as string | null,
  responsibilityCenterSnapshot: null as string | null,
  accountCodeSnapshot: '',
  accountTitleSnapshot: null as string | null,
  disbursementAccount: { accountCode: '1130', accountTitle: 'Advances to Employees' },
  disbursementTypeId: 14n,
  disbursementTypeSnapshot: 'Advances To Employees',
  disbursementType: { name: 'Advances To Employees' },
  status: CashAdvanceStatus.POSTED,
};

function createPrismaMock(rows: unknown[] = [advanceRow]) {
  return {
    cashAdvance: {
      count: jest.fn().mockResolvedValue(rows.length),
      findMany: jest.fn().mockResolvedValue(rows),
    },
    cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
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
  const createService = (prisma: unknown) => new CashAdvanceCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock);

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('returns one source line per Cash Advance for %s copy', async (target) => {
    const result = await createService(createPrismaMock()).findCandidates(authUser, { target });

    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toEqual(
      expect.objectContaining({
        id: '10',
        paymentMethod: 'Cash',
        transactionNo: 'CA-000001',
        partyCode: 'PM-000003',
        details: [
          expect.objectContaining({
            id: '10',
            lineNumber: 1,
            referenceNo: 'CA:CA-000001',
            accountCode: '1130',
            accountTitle: 'Advances to Employees',
            disbursementTypeId: '14',
            disbursementType: 'Advances To Employees',
          }),
        ],
      }),
    );
  });

  it('prefers the account saved on the Cash Advance over the current chart account', async () => {
    const prisma = createPrismaMock([{ ...advanceRow, accountCodeSnapshot: '1131', accountTitleSnapshot: 'Saved Advances' }]);
    const result = await createService(prisma).findCandidates(authUser, { target: 'cash-voucher' });
    expect(result.records[0].details[0]).toMatchObject({ accountCode: '1131', accountTitle: 'Saved Advances' });
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('uses the reduced approved amount for %s availability', async (target) => {
    const prisma = createPrismaMock([{ ...advanceRow, amount: '5000.00', approvedAmount: '3000.00' }]);
    prisma.cashVoucherDetail.findMany.mockResolvedValue([
      { id: 40n, referenceId: 'CA:CA-000001', netPayableAmount: 1000, grossAmount: 1000, debit: 1000, credit: 0 },
    ]);
    const result = await createService(prisma).findCandidates(authUser, { target });
    expect(result.records[0]).toMatchObject({ amount: 3000, consumedAmount: 1000, availableAmount: 2000 });
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('does not offer a cancelled release remainder for %s', async (target) => {
    const prisma = createPrismaMock([{ ...advanceRow, amount: '10000.00', cancelledReleaseAmount: '4000.00' }]);
    prisma.cashVoucherDetail.findMany.mockResolvedValue([
      { id: 40n, referenceId: 'CA:CA-000001', netPayableAmount: 6000, grossAmount: 6000, debit: 6000, credit: 0 },
    ]);
    const result = await createService(prisma).findCandidates(authUser, { target });
    // 10000 approved - 4000 cancelled - 6000 released: nothing left to release.
    expect(result.records[0]?.availableAmount ?? 0).toBe(0);
  });

  it('counts allocated release amounts against the Cash Advance', async () => {
    const prisma = createPrismaMock();
    prisma.disbursementVoucherDetail.findMany.mockResolvedValue([
      { id: 41n, referenceId: 'CA:CA-000001', netPayableAmount: 100, grossAmount: 100, debit: 100, credit: 0, accountTitleSnapshot: 'Advances to Employees' },
    ]);
    prisma.disbursementVoucherSourceAllocation.findMany.mockResolvedValue([{ cashAdvanceId: 10n, disbursementVoucherDetailId: 41n, amountApplied: 100 }]);

    const result = await createService(prisma).findCandidates(authUser, { target: 'cash-voucher' });

    expect(result.records[0]).toMatchObject({ id: '10', availableAmount: 499900 });
    expect(prisma.disbursementVoucherSourceAllocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ cashAdvanceId: { in: [10n] } }) }),
    );
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('copies CA Remarks separately from Particulars for %s', async (target) => {
    const prisma = createPrismaMock([{ ...advanceRow, particulars: 'Medical consultation', remarks: 'Cash Advance for medical bills' }]);

    const result = await createService(prisma).findCandidates(authUser, { target, search: 'consultation' });

    expect(result.records[0]).toMatchObject({ remarks: 'Cash Advance for medical bills', details: [{ particulars: 'Medical consultation' }] });
    expect(result.records[0].details[0]).not.toHaveProperty('remarks');
    expect(prisma.cashAdvance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            { particulars: { contains: 'consultation', mode: 'insensitive' } },
            { remarks: { contains: 'consultation', mode: 'insensitive' } },
          ]),
        }),
      }),
    );
  });

  it.each([null, 'Operations'])('keeps the project separate from responsibility center %s', async (responsibilityCenter) => {
    const prisma = createPrismaMock([
      { ...advanceRow, responsibilityCenterSnapshot: responsibilityCenter, projectCodeSnapshot: 'PRJ-001', projectNameSnapshot: 'Medical Assistance' },
    ]);
    const result = await createService(prisma).findCandidates(authUser, { target: 'disbursement-voucher' });
    expect(result.records[0]).toMatchObject({ projectCode: 'PRJ-001', projectName: 'Medical Assistance', details: [{ responsibilityCenter }] });
  });

  it('uses the CA reference for a configured transaction number prefix', async () => {
    const prisma = createPrismaMock([{ ...advanceRow, transactionNo: 'ADV-000001' }]);
    const result = await createService(prisma).findCandidates(authUser, { target: 'cash-voucher' });
    expect(result.records[0]).toEqual(expect.objectContaining({ referencePrefix: 'CA', details: [expect.objectContaining({ referenceNo: 'CA:ADV-000001' })] }));
  });

  it('does not restrict candidates by party when Party Name is empty', async () => {
    const prisma = createPrismaMock();
    await createService(prisma).findCandidates(authUser, { branchUnitId: 2, target: 'cash-voucher' });
    expect(prisma.cashAdvance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({
          partyCodeSnapshot: expect.anything(),
          partyNameSnapshot: expect.anything(),
          partyId: expect.anything(),
        }),
      }),
    );
  });

  it('filters and paginates candidates by the Advance Recipient in the database', async () => {
    const prisma = createPrismaMock();
    const result = await createService(prisma).findCandidates(authUser, {
      branchUnitId: 2,
      limit: 1,
      page: 2,
      partyCode: 'PM-000003',
      target: 'disbursement-voucher',
    });
    expect(prisma.cashAdvance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchUnitId: 2, partyCodeSnapshot: { equals: 'PM-000003', mode: 'insensitive' } }),
        skip: 1,
        take: 1,
      }),
    );
    expect(result.pagination.total).toBe(1);
  });

  it.each(['cash-voucher', 'disbursement-voucher'] as const)('rejects %s releases above the approved balance', async (target) => {
    const tx = { $executeRaw: jest.fn(), ...createPrismaMock([{ ...advanceRow, amount: 5000, approvedAmount: 3000, partyCodeSnapshot: 'EMP1' }]) };
    const service = createService(tx);
    const input = {
      companyId: 1,
      branchUnitId: 2,
      currencyCode: 'PHP',
      partyCode: 'EMP1',
      referenceModule: 'Employee Advance',
      target,
      details: [{ referenceId: 'CA:CA-000001', cashAdvanceDetailId: '10', debit: 3000.01 }],
    };
    await expect(service.validateCopiedDetails(tx as never, input)).rejects.toThrow('3000.00');
    await expect(
      service.validateCopiedDetails(tx as never, { ...input, details: [{ referenceId: 'CA:CA-000001', cashAdvanceDetailId: '10', debit: 3000 }] }),
    ).resolves.toEqual([]);
  });

  it('rejects a copied source ID that does not match its Reference No', async () => {
    const tx = { $executeRaw: jest.fn(), ...createPrismaMock([advanceRow, { ...advanceRow, id: 11n, transactionNo: 'CA-000002' }]) };
    await expect(
      createService(tx).validateCopiedDetails(tx as never, {
        companyId: 1,
        branchUnitId: 2,
        currencyCode: 'PHP',
        partyCode: 'PM-000003',
        referenceModule: 'Employee Advance',
        target: 'cash-voucher',
        details: [{ referenceId: 'CA:CA-000001', cashAdvanceDetailId: '11', debit: 100 }],
      }),
    ).rejects.toThrow('does not match its Reference No');
  });

  it('rejects a Cash Advance of another Advance Recipient', async () => {
    const tx = { $executeRaw: jest.fn(), ...createPrismaMock() };
    await expect(
      createService(tx).validateCopiedDetails(tx as never, {
        companyId: 1,
        branchUnitId: 2,
        currencyCode: 'PHP',
        partyCode: 'PM-000999',
        referenceModule: 'Employee Advance',
        target: 'cash-voucher',
        details: [{ referenceId: 'CA:CA-000001', debit: 100 }],
      }),
    ).rejects.toThrow('belongs to a different party');
  });

  describe('duplicate fund release guard', () => {
    const row = { ...advanceRow, id: 7n, amount: 5000, partyCodeSnapshot: 'EMP1' };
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
          referenceId: 'CA:CA-000001',
          accountTitleSnapshot: 'Advances to Employees',
          debit: 2000,
          credit: 0,
          grossAmount: 2000,
          netPayableAmount: 2000,
          sourceAllocations: [{ cashAdvanceId: 7n, amountApplied: 2000 }],
        },
      ],
    };
    const createTx = (existing: unknown[] = [existingCv], confirmed: unknown[] = []) => {
      const tx = { $executeRaw: jest.fn(), ...createPrismaMock([row]) };
      tx.cashVoucherSourceAllocation.findMany.mockResolvedValue([{ cashAdvanceId: 7n, cashVoucherDetailId: 1n, amountApplied: 2000 }]);
      tx.cashVoucher.findMany.mockResolvedValue(existing);
      tx.cashAdvanceReleaseConfirmation.findMany.mockResolvedValue(confirmed);
      return tx;
    };
    const input = {
      companyId: 1,
      branchUnitId: 2,
      currencyCode: 'PHP',
      partyCode: 'EMP1',
      referenceModule: 'Employee Advance',
      target: 'cash-voucher' as const,
      details: [{ referenceId: 'CA:CA-000001', cashAdvanceDetailId: '7', debit: 2000 }],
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
