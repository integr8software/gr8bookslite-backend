import { BadRequestException } from '@nestjs/common';
import { CashAdvanceStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CreateCashAdvanceDto } from './dto/cash-advance.dto';
import { CashAdvanceService, getBatchTransNo } from './cash-advance.service';
import { DefaultCashAdvanceSettings, ModuleSettingsService } from '../../system-administration/module-settings/module-settings.service';

type CashAdvanceServiceInternals = {
  isSubmittedStatus: (status: CashAdvanceStatus) => boolean;
  assertCashAdvanceDtoReady: (dto: CreateCashAdvanceDto) => void;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: CashAdvanceStatus) => Promise<CashAdvanceStatus>;
};

describe('CashAdvanceService', () => {
  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    numberingReferences: jest.fn().mockReturnValue({}),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    countAuditLog: jest.fn().mockResolvedValue(0),
  } as unknown as CoreLookupService;
  const getCashAdvanceSettings = jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings });
  const dummyModuleSettings = { getCashAdvanceSettings } as unknown as ModuleSettingsService;

  const service = new CashAdvanceService({ persistence: {} } as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as CashAdvanceServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(CashAdvanceStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(CashAdvanceStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(CashAdvanceStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(CashAdvanceStatus.CANCELLED)).toBe(false);
  });

  it('requires a default account and at least one complete non-zero row before submission', () => {
    expect(() =>
      service.assertCashAdvanceDtoReady({
        documentDate: '2026-09-01',
        accountCode: '1300',
        items: [{ partyCode: 'EMP-001', partyName: 'Employee', amount: '100.00' }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertCashAdvanceDtoReady({
        documentDate: '2026-09-01',
        accountCode: '1300',
        items: [{ partyCode: 'EMP-001', partyName: 'Employee', amount: '0.00' }],
      }),
    ).toThrow(BadRequestException);
  });

  it('resolves line transaction numbers to the parent CA transaction number', () => {
    expect(getBatchTransNo('CA-000001-L001')).toBe('CA-000001');
    expect(getBatchTransNo('CA-000001-L002')).toBe('CA-000001');
    expect(getBatchTransNo('CA-2026-000001-L002')).toBe('CA-2026-000001');
    expect(getBatchTransNo('ADV-2026-000001-L002')).toBe('ADV-2026-000001');
  });

  it('returns a stable row ID separately from the displayed CA number', async () => {
    const mappingService = new CashAdvanceService({ persistence: {} } as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as {
      mapGroups: (rows: unknown[]) => Promise<Array<{ id: string; transactionNo: string }>>;
    };
    const records = await mappingService.mapGroups([
      {
        id: 91n,
        transactionNo: 'CA-000001',
        details: [],
        amount: 100,
        documentDate: new Date('2026-09-30'),
        currencyCode: 'PHP',
        exchangeRate: 1,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1300',
        status: CashAdvanceStatus.DRAFT,
        createdByUserId: null,
        updatedByUserId: null,
        createdAt: new Date('2026-09-30'),
        updatedAt: new Date('2026-09-30'),
      },
    ]);

    expect(records[0]).toMatchObject({ id: '91', transactionNo: 'CA-000001' });
  });

  it('includes advances with a configured transaction number prefix in the list', async () => {
    const findMany = jest.fn().mockResolvedValue([{ transactionNo: 'ADV-TMP-000001' }]);
    const listService = new CashAdvanceService({ persistence: { cashAdvance: { findMany } } } as unknown as BooksPrismaService, dummyCore, dummyModuleSettings);
    jest
      .spyOn(listService as unknown as { mapGroups: (rows: unknown[]) => Promise<unknown[]> }, 'mapGroups')
      .mockResolvedValue([{ id: '91', transactionNo: 'ADV-TMP-000001', createdAt: '2026-10-07T00:00:00.000Z' }]);

    const result = await listService.findAll({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, {});

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 7, deletedAt: null } }));
    expect(result.data).toEqual([expect.objectContaining({ transactionNo: 'ADV-TMP-000001' })]);
  });

  it('resolves approval-aware submission status based on active workflow presence', async () => {
    const serviceWithWorkflow = new CashAdvanceService(
      { persistence: { approvalRule: { findFirst: jest.fn().mockResolvedValue({ id: 'rule-ca-1' }) } } } as unknown as BooksPrismaService,
      dummyCore,
      dummyModuleSettings,
    ) as unknown as CashAdvanceServiceInternals;
    const serviceWithoutWorkflow = new CashAdvanceService(
      { persistence: { approvalRule: { findFirst: jest.fn().mockResolvedValue(null) } } } as unknown as BooksPrismaService,
      dummyCore,
      dummyModuleSettings,
    ) as unknown as CashAdvanceServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, CashAdvanceStatus.FOR_APPROVAL)).resolves.toBe(CashAdvanceStatus.FOR_APPROVAL);
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, CashAdvanceStatus.FOR_APPROVAL)).resolves.toBe(CashAdvanceStatus.POSTED);
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, CashAdvanceStatus.DRAFT)).resolves.toBe(CashAdvanceStatus.DRAFT);
  });

  it('allows status changes after a copied voucher is cancelled, but blocks an active copy or liquidation', async () => {
    const findLiquidation = jest.fn().mockResolvedValue(null);
    const findCashCopy = jest.fn().mockResolvedValue(null);
    const findDisbursementCopy = jest.fn().mockResolvedValue(null);
    const guardedService = new CashAdvanceService(
      {
        persistence: {
          cashAdvanceLiquidationBatch: { findFirst: findLiquidation },
          cashVoucherDetail: { findFirst: findCashCopy },
          disbursementVoucherDetail: { findFirst: findDisbursementCopy },
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      dummyModuleSettings,
    ) as unknown as {
      assertStatusChangeAllowedWhenUsed: (companyId: number, rows: { id: bigint; transactionNo: string }[], status: CashAdvanceStatus) => Promise<void>;
    };
    const rows = [{ id: 91n, transactionNo: 'CA-000001' }];

    await expect(guardedService.assertStatusChangeAllowedWhenUsed(7, rows, CashAdvanceStatus.DRAFT)).resolves.toBeUndefined();
    expect(findCashCopy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ voucher: expect.objectContaining({ status: { in: expect.not.arrayContaining(['CANCELLED']) } }) }),
      }),
    );

    findCashCopy.mockResolvedValueOnce({ id: 12n, voucher: { transactionNo: 'CV-000001' } });
    await expect(guardedService.assertStatusChangeAllowedWhenUsed(7, rows, CashAdvanceStatus.DRAFT)).rejects.toThrow('already used in CV-000001');

    findLiquidation.mockResolvedValueOnce({ id: 44n });
    await expect(guardedService.assertStatusChangeAllowedWhenUsed(7, rows, CashAdvanceStatus.DRAFT)).rejects.toThrow('active liquidation');
  });

  it('writes one header and separate detail rows for a multi-item advance', async () => {
    const tx = {
      cashAdvance: { create: jest.fn().mockResolvedValue({ id: 91n }) },
      cashAdvanceDetail: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
    };
    const prisma = {
      party: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const persistenceService = new CashAdvanceService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as {
      createRows: (...args: unknown[]) => Promise<void>;
    };

    await persistenceService.createRows(
      { id: 7 },
      1,
      2,
      'CA-000001',
      {
        documentDate: '2026-09-01',
        status: CashAdvanceStatus.DRAFT,
        remarks: '  Field visit  ',
        items: [
          { partyCode: 'EMP-1', partyName: 'First', amount: '100.00' },
          { partyCode: 'EMP-2', partyName: 'Second', amount: '200.00', particulars: '  Client meeting  ' },
        ],
      },
      tx,
    );

    expect(tx.cashAdvance.create).toHaveBeenCalledTimes(1);
    expect(getCashAdvanceSettings).toHaveBeenCalledWith(1, 2);
    expect(tx.cashAdvance.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ transactionNo: 'CA-000001', amount: expect.objectContaining({}) }));
    expect(String(tx.cashAdvance.create.mock.calls[0][0].data.amount)).toBe('300');
    expect(tx.cashAdvanceDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ cashAdvanceId: 91n, lineNumber: 1, particulars: 'Field visit', remarks: 'Field visit' }),
        expect.objectContaining({ cashAdvanceId: 91n, lineNumber: 2, particulars: 'Client meeting', remarks: 'Client meeting' }),
      ],
    });
  });

  it('persists the selected employee disbursement type and optional bank transfer details', async () => {
    const disbursementType = { id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } };
    const tx = {
      defaultAccount: { findFirst: jest.fn().mockResolvedValue(disbursementType) },
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ id: 12n, accountNumber: '1234567890' }) },
      cashAdvance: { create: jest.fn().mockResolvedValue({ id: 91n }) },
      cashAdvanceDetail: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const persistenceService = new CashAdvanceService(
      { persistence: { party: { findFirst: jest.fn().mockResolvedValue(null) } } } as unknown as BooksPrismaService,
      dummyCore,
      dummyModuleSettings,
    ) as unknown as { createRows: (...args: unknown[]) => Promise<void> };

    await persistenceService.createRows(
      { id: 7 },
      1,
      2,
      'CA-000001',
      {
        documentDate: '2026-10-28',
        status: CashAdvanceStatus.DRAFT,
        fromBankId: '12',
        toBank: 'Receiving Bank',
        toAccountNo: '99887766',
        items: [{ partyCode: 'EMP-1', partyName: 'Employee', amount: '100.00', disbursementTypeId: '6' }],
      },
      tx,
    );

    expect(tx.bankAccount.findFirst).toHaveBeenCalledWith({ where: { id: 12n, companyId: 1, status: 'ACTIVE' } });
    expect(tx.cashAdvance.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        fromBankId: 12n,
        fromAccountNo: '1234567890',
        toBank: 'Receiving Bank',
        toAccountNo: '99887766',
        disbursementTypeId: 6n,
        accountCodeSnapshot: '1130',
      }),
    });
    expect(tx.cashAdvanceDetail.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          disbursementTypeId: 6n,
          disbursementTypeSnapshot: 'Employee Advances',
        }),
      ],
    });
  });

  it('loads approval history and audit trail for a cash advance', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const ca = {
      id: 91n,
      companyId: 7,
      transactionNo: 'CA-000001',
      status: CashAdvanceStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 9n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Awaiting approval',
          user: { name: 'CA Approver' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 5n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Employee' },
        metadata: { description: 'Cash advance created' },
      },
    ];
    const prisma = {
      cashAdvance: {
        findMany: jest.fn().mockResolvedValue([ca]),
        findFirst: jest.fn().mockResolvedValue(ca),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValue(approvalTransaction),
      },
    };
    const coreMock = {
      ...dummyCore,
      findManyAuditLogs: jest.fn().mockResolvedValue(auditLogs),
      countAuditLog: jest.fn().mockResolvedValue(1),
    } as unknown as CoreLookupService;
    const caService = new CashAdvanceService({ persistence: prisma } as unknown as BooksPrismaService, coreMock, dummyModuleSettings);

    const historyResult = await caService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, 'CA-000001');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('CA Approver');

    const auditResult = await caService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, 'CA-000001');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Employee');
  });
});
