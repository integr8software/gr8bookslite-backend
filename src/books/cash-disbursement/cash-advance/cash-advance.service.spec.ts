import { BadRequestException } from '@nestjs/common';
import { CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CreateCashAdvanceDto } from './dto/cash-advance.dto';
import { CashAdvanceService, getBatchTransNo, calculateCashAdvanceLiquidationDueDate } from './cash-advance.service';
import { DefaultCashAdvanceSettings, ModuleSettingsService } from '../../system-administration/module-settings/module-settings.service';

type CashAdvanceServiceInternals = {
  isSubmittedStatus: (status: CashAdvanceStatus) => boolean;
  assertCashAdvanceDtoReady: (dto: CreateCashAdvanceDto) => void;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: CashAdvanceStatus) => Promise<CashAdvanceStatus>;
};

describe('CashAdvanceService', () => {
  it.each([
    ['TYPE', 100, 1000, 500, 200, '100.00'],
    ['TYPE', null, 1000, 500, 600, '500.00'],
    ['TYPE', null, 50, 500, 400, null],
    ['TYPE', 0, 1000, 500, 1, '0.00'],
    ['EMPLOYEE', 100, 1000, 500, 200, null],
    ['EMPLOYEE', 1000, 100, 500, 200, '100.00'],
    ['EMPLOYEE', 50, null, 500, 400, null],
    ['EMPLOYEE', 1000, null, 500, 600, '500.00'],
    ['EMPLOYEE', 1000, 0, 500, 1, '0.00'],
    ['EMPLOYEE', 100, null, null, 200, null],
  ] as const)(
    'uses only %s and the company default (type %s, employee %s, default %s)',
    async (limitSource, typeLimit, employeeLimit, defaultLimit, request, rejectedLimit) => {
      const prisma = {
        defaultAccount: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
        },
        cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: typeLimit === null ? null : new Prisma.Decimal(typeLimit) }) },
        party: {
          findMany: jest
            .fn()
            .mockResolvedValue([
              { id: 9n, partyCodeNo: 'EMP-1', partyName: 'Employee', cashAdvanceLimit: employeeLimit === null ? null : new Prisma.Decimal(employeeLimit) },
            ]),
        },
        cashAdvance: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const policy = new CashAdvanceService(
        { persistence: prisma } as unknown as BooksPrismaService,
        {} as CoreLookupService,
        { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, limitSource, defaultLimit }) } as never,
      ) as unknown as {
        assertRequestPolicy: (
          companyId: number,
          branchId: number,
          items: { partyCode: string; amount: string }[],
          excludeId?: bigint,
          typeId?: string,
        ) => Promise<void>;
      };
      const result = policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: String(request) }], undefined, '4');
      if (rejectedLimit) await expect(result).rejects.toThrow(`Employee exceeds the Cash Advance limit of ${rejectedLimit}.`);
      else await expect(result).resolves.toBeUndefined();
    },
  );

  it.each(['TYPE', 'EMPLOYEE'] as const)('preserves the saved %s limit source when settings change', async (limitSource) => {
    const prisma = {
      cashAdvance: {
        findFirst: jest.fn().mockResolvedValue({ cashAdvanceTypeSnapshot: { limit: '100', limitSource } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: new Prisma.Decimal(5000) }) },
      party: { findMany: jest.fn().mockResolvedValue([{ id: 9n, partyCodeNo: 'EMP-1', partyName: 'Employee', cashAdvanceLimit: new Prisma.Decimal(1000) }]) },
    };
    const policy = new CashAdvanceService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {
        getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, limitSource: limitSource === 'TYPE' ? 'EMPLOYEE' : 'TYPE' }),
      } as never,
    ) as unknown as {
      assertRequestPolicy: (
        companyId: number,
        branchId: number,
        items: { partyCode: string; amount: string }[],
        excludeId?: bigint,
        typeId?: string,
      ) => Promise<void>;
    };
    const result = policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: '200' }], 7n, '4');
    if (limitSource === 'TYPE') await expect(result).rejects.toThrow('limit of 100.00');
    else await expect(result).resolves.toBeUndefined();
  });

  it.each([
    [new Prisma.Decimal(1000), 600, 'Jeshua Mark Bay exceeds the Cash Advance limit of 1000.00.'],
    [new Prisma.Decimal(1000), 400, null],
    [null, 600, null],
  ])('uses the CA Type limit first and released unsettled balance for a %s type limit', async (typeLimit, request, expectedError) => {
    const settings = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, defaultLimit: 1000 }) };
    const prisma = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: typeLimit }) },
      party: {
        findMany: jest.fn().mockResolvedValue([{ id: 9n, partyCodeNo: 'EMP-1', partyName: 'Jeshua Mark Bay', cashAdvanceLimit: new Prisma.Decimal(5000) }]),
      },
      cashAdvance: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 8n, status: CashAdvanceStatus.POSTED, liquidationDueDate: null, amount: new Prisma.Decimal(500), approvedAmount: null }]),
      },
    };
    const settlement = { getLimitUsage: jest.fn().mockResolvedValue(new Prisma.Decimal(500)) };
    const policy = new CashAdvanceService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      settings as unknown as ModuleSettingsService,
      settlement as never,
    ) as unknown as {
      assertRequestPolicy: (
        companyId: number,
        branchId: number,
        items: { partyCode: string; amount: string }[],
        excludeId?: bigint,
        typeId?: string,
      ) => Promise<void>;
    };
    const result = policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: String(request) }], undefined, '4');
    if (expectedError) await expect(result).rejects.toThrow(expectedError);
    else await expect(result).resolves.toBeUndefined();
    expect(settlement.getLimitUsage).toHaveBeenCalledWith(1, 8n);
  });

  it.each([
    ['BLOCK_ANY', 'outstanding Cash Advance'],
    ['BLOCK_OVERDUE', 'outstanding Cash Advance'],
    ['SPECIAL_APPROVAL', 'active Cash Advance approval rule'],
    ['WITHIN_LIMIT', null],
  ] as const)('applies %s when an employee has an overdue unsettled advance', async (requestPolicy, expectedError) => {
    const prisma = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: new Prisma.Decimal(5000) }) },
      party: { findMany: jest.fn().mockResolvedValue([{ id: 9n, partyCodeNo: 'EMP-1', partyName: 'Jeshua Mark Bay', cashAdvanceLimit: null }]) },
      approvalRule: { findFirst: jest.fn().mockResolvedValue(null) },
      cashAdvance: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 8n, status: CashAdvanceStatus.POSTED, liquidationDueDate: new Date('2026-01-01'), amount: new Prisma.Decimal(500), approvedAmount: null },
          ]),
      },
    };
    const settings = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, requestPolicy }) };
    const settlement = { getLimitUsage: jest.fn().mockResolvedValue(new Prisma.Decimal(300)) };
    const policy = new CashAdvanceService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      settings as unknown as ModuleSettingsService,
      settlement as never,
    ) as unknown as {
      assertRequestPolicy: (
        companyId: number,
        branchId: number,
        items: { partyCode: string; amount: string }[],
        excludeId?: bigint,
        typeId?: string,
      ) => Promise<void>;
    };
    const result = policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: '400' }], undefined, '4');
    if (expectedError) await expect(result).rejects.toThrow(expectedError);
    else await expect(result).resolves.toBeUndefined();
  });

  it('requires a limit before a concurrent request without a type, Party, or company limit', async () => {
    const prisma = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: null }) },
      party: { findMany: jest.fn().mockResolvedValue([{ id: 9n, partyCodeNo: 'EMP-1', partyName: 'Jeshua Mark Bay', cashAdvanceLimit: null }]) },
      cashAdvance: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 8n, status: CashAdvanceStatus.FOR_APPROVAL, liquidationDueDate: null, amount: new Prisma.Decimal(500), approvedAmount: null },
          ]),
      },
    };
    const policy = new CashAdvanceService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      { getCashAdvanceSettings: jest.fn().mockResolvedValue(DefaultCashAdvanceSettings) } as never,
    ) as unknown as {
      assertRequestPolicy: (
        companyId: number,
        branchId: number,
        items: { partyCode: string; amount: string }[],
        excludeId?: bigint,
        typeId?: string,
      ) => Promise<void>;
    };
    await expect(policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: '100' }], undefined, '4')).rejects.toThrow(
      'Jeshua Mark Bay needs a Cash Advance limit',
    );
  });
  it('keeps the saved type limit when the type is edited or deactivated before approval', async () => {
    const prisma = {
      cashAdvance: { findFirst: jest.fn().mockResolvedValue({ cashAdvanceTypeSnapshot: { limit: '1000' } }), findMany: jest.fn().mockResolvedValue([]) },
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, limit: new Prisma.Decimal(5000), status: 'INACTIVE' }) },
      party: { findMany: jest.fn().mockResolvedValue([{ id: 9n, partyCodeNo: 'EMP-1', partyName: 'Jeshua Mark Bay', cashAdvanceLimit: null }]) },
    };
    const policy = new CashAdvanceService(
      { persistence: prisma } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      { getCashAdvanceSettings: jest.fn().mockResolvedValue(DefaultCashAdvanceSettings) } as never,
    ) as unknown as {
      assertRequestPolicy: (
        companyId: number,
        branchId: number,
        items: { partyCode: string; amount: string }[],
        excludeId?: bigint,
        typeId?: string,
      ) => Promise<void>;
    };

    await expect(policy.assertRequestPolicy(1, 2, [{ partyCode: 'EMP-1', amount: '1200' }], 7n, '4')).rejects.toThrow(
      'Jeshua Mark Bay exceeds the Cash Advance limit of 1000.00.',
    );
    expect(prisma.cashAdvanceType.findFirst).toHaveBeenCalledWith({ where: { id: 4n, companyId: 1 } });
  });
  it.each([
    ['2026-11-03', 7, 'DAY', '2026-11-10'],
    ['2026-01-31', 1, 'MONTH', '2026-02-28'],
    ['2024-02-29', 1, 'YEAR', '2025-02-28'],
  ] as const)('calculates liquidation deadline from %s using %s %s', (start, period, unit, expected) => {
    expect(calculateCashAdvanceLiquidationDueDate(start, period, unit).toISOString().slice(0, 10)).toBe(expected);
  });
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

  describe('transaction number allocation', () => {
    function createNumberingFixture() {
      const sequence = {
        id: 3,
        branchUnitId: 2,
        moduleId: 4,
        prefix: 'CA',
        suffix: '',
        padding: 6,
        currentNumber: 2,
        temporaryCurrentNumber: 1,
        startingNumber: 1,
        inputMode: 'AUTO',
        status: 'ACTIVE',
      };
      const updateHeader = jest.fn().mockResolvedValue({ count: 1 });
      function client(state: typeof sequence) {
        return {
          $executeRaw: jest.fn().mockResolvedValue(0),
          transactionNumberSequence: {
            findFirst: jest.fn(async () => ({ ...state })),
            findMany: jest.fn(async () => [{ ...state }]),
            updateMany: jest.fn(async ({ data }: { data: Partial<typeof sequence> }) => {
              Object.assign(state, data);
              return { count: 1 };
            }),
          },
          cashAdvance: {
            findFirst: jest.fn().mockResolvedValue(null),
            count: jest.fn().mockResolvedValue(0),
            updateMany: updateHeader,
          },
        };
      }
      const prisma = {
        ...client(sequence),
        $transaction: jest.fn(async (callback: (tx: ReturnType<typeof client>) => Promise<unknown>) => {
          const pending = { ...sequence };
          const result = await callback(client(pending));
          Object.assign(sequence, pending);
          return result;
        }),
      };
      const core = {
        assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
        numberingReferences: () => ({
          branch: async () => ({ id: 2 }),
          units: async () => [{ id: 2 }],
          module: async () => ({ id: 4 }),
        }),
      };
      const caService = new CashAdvanceService(
        { persistence: prisma } as unknown as BooksPrismaService,
        core as unknown as CoreLookupService,
        dummyModuleSettings,
      );
      const internals = caService as unknown as CashAdvanceServiceInternals & {
        resolveBranchUnitId: () => Promise<number>;
        assertRequestPolicy: () => Promise<void>;
        createRows: () => Promise<{ id: bigint; status: CashAdvanceStatus }>;
        writeAuditEvent: () => Promise<void>;
        findBatchRows: () => Promise<unknown[]>;
        assertCashAdvanceRowsReady: () => void;
        assertStatusChangeAllowedWhenUsed: () => Promise<void>;
      };
      jest.spyOn(internals, 'resolveBranchUnitId').mockResolvedValue(2);
      jest.spyOn(internals, 'resolveApprovalAwareSubmissionStatus').mockImplementation(async (_companyId, status) => status);
      const validate = jest.spyOn(internals, 'assertCashAdvanceDtoReady').mockImplementation(() => undefined);
      const policy = jest.spyOn(internals, 'assertRequestPolicy').mockResolvedValue(undefined);
      const createRows = jest.spyOn(internals, 'createRows').mockResolvedValue({ id: 91n, status: CashAdvanceStatus.POSTED });
      jest.spyOn(internals, 'writeAuditEvent').mockResolvedValue(undefined);
      const findOne = jest.spyOn(caService, 'findOne').mockResolvedValue({ data: {} } as Awaited<ReturnType<CashAdvanceService['findOne']>>);
      const user = { id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
      return { caService, internals, sequence, prisma, validate, policy, createRows, updateHeader, findOne, user };
    }

    it.each(['validation', 'policy'])('does not consume a number when %s rejects the request', async (failure) => {
      const fixture = createNumberingFixture();
      if (failure === 'validation')
        fixture.validate.mockImplementation(() => {
          throw new BadRequestException('Invalid request');
        });
      else fixture.policy.mockRejectedValue(new BadRequestException('Employee limit exceeded'));

      await expect(fixture.caService.create(fixture.user, { documentDate: '2026-11-05', status: CashAdvanceStatus.POSTED })).rejects.toThrow(
        BadRequestException,
      );

      expect(fixture.sequence.currentNumber).toBe(2);
      expect(fixture.prisma.transactionNumberSequence.updateMany).not.toHaveBeenCalled();
      expect(fixture.prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([CashAdvanceStatus.POSTED, CashAdvanceStatus.DRAFT])('rolls back numbering when a %s save fails', async (status) => {
      const fixture = createNumberingFixture();
      fixture.createRows.mockRejectedValue(new Error('Save failed'));

      await expect(fixture.caService.create(fixture.user, { documentDate: '2026-11-05', status })).rejects.toThrow('Save failed');

      expect(fixture.sequence.currentNumber).toBe(2);
      expect(fixture.sequence.temporaryCurrentNumber).toBe(1);
      expect(fixture.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(fixture.prisma.transactionNumberSequence.updateMany).not.toHaveBeenCalled();
    });

    it('reuses the next number after a failed save and increments once per successful save', async () => {
      const fixture = createNumberingFixture();
      fixture.createRows.mockRejectedValueOnce(new Error('Save failed'));
      await expect(fixture.caService.create(fixture.user, { documentDate: '2026-11-05', status: CashAdvanceStatus.POSTED })).rejects.toThrow('Save failed');

      await fixture.caService.create(fixture.user, { documentDate: '2026-11-05', status: CashAdvanceStatus.POSTED });
      expect(fixture.findOne).toHaveBeenLastCalledWith(fixture.user, 'CA000002');
      expect(fixture.sequence.currentNumber).toBe(3);

      await fixture.caService.create(fixture.user, { documentDate: '2026-11-05', status: CashAdvanceStatus.POSTED });
      expect(fixture.findOne).toHaveBeenLastCalledWith(fixture.user, 'CA000003');
      expect(fixture.sequence.currentNumber).toBe(4);
    });

    it('rolls back the final number when submitting a draft fails', async () => {
      const fixture = createNumberingFixture();
      jest.spyOn(fixture.internals, 'findBatchRows').mockResolvedValue([
        {
          id: 91n,
          transactionNo: 'CATMP-000001',
          temporaryTransactionNo: 'CATMP-000001',
          branchUnitId: 2,
          status: CashAdvanceStatus.DRAFT,
          partyCodeSnapshot: 'EMP-1',
          amount: new Prisma.Decimal(100),
        },
      ]);
      jest.spyOn(fixture.internals, 'assertCashAdvanceRowsReady').mockImplementation(() => undefined);
      jest.spyOn(fixture.internals, 'assertStatusChangeAllowedWhenUsed').mockResolvedValue(undefined);
      fixture.updateHeader.mockRejectedValueOnce(new Error('Status save failed'));

      await expect(fixture.caService.updateStatus(fixture.user, '91', { status: CashAdvanceStatus.POSTED })).rejects.toThrow('Status save failed');
      expect(fixture.sequence.currentNumber).toBe(2);

      await fixture.caService.updateStatus(fixture.user, '91', { status: CashAdvanceStatus.POSTED });
      expect(fixture.findOne).toHaveBeenLastCalledWith(fixture.user, 'CA000002');
      expect(fixture.sequence.currentNumber).toBe(3);
    });
  });

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(CashAdvanceStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(CashAdvanceStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(CashAdvanceStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(CashAdvanceStatus.CANCELLED)).toBe(false);
  });

  it('requires an Advance Recipient and a non-zero amount before submission', () => {
    expect(() =>
      service.assertCashAdvanceDtoReady({ documentDate: '2026-09-01', partyCode: 'EMP-001', partyName: 'Employee', amount: '100.00' }),
    ).not.toThrow();
    expect(() => service.assertCashAdvanceDtoReady({ documentDate: '2026-09-01', partyCode: 'EMP-001', partyName: 'Employee', amount: '0.00' })).toThrow(
      BadRequestException,
    );
    expect(() => service.assertCashAdvanceDtoReady({ documentDate: '2026-09-01', amount: '100.00' })).toThrow(BadRequestException);
  });

  it('resolves line transaction numbers to the parent CA transaction number', () => {
    expect(getBatchTransNo('CA-000001-L001')).toBe('CA-000001');
    expect(getBatchTransNo('CA-000001-L002')).toBe('CA-000001');
    expect(getBatchTransNo('CA-2026-000001-L002')).toBe('CA-2026-000001');
    expect(getBatchTransNo('ADV-2026-000001-L002')).toBe('ADV-2026-000001');
  });

  it('returns a stable row ID and reports active voucher usage', async () => {
    const findCashUsage = jest.fn().mockResolvedValue([{ referenceId: 'CA-000001' }]);
    const findDisbursementUsage = jest.fn().mockResolvedValue([]);
    const mappingService = new CashAdvanceService(
      {
        persistence: {
          cashVoucherDetail: { findMany: findCashUsage },
          disbursementVoucherDetail: { findMany: findDisbursementUsage },
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      dummyModuleSettings,
    ) as unknown as {
      mapGroups: (rows: unknown[]) => Promise<Array<{ id: string; transactionNo: string; hasActiveVoucherUsage: boolean }>>;
    };
    const rows = [
      {
        id: 91n,
        companyId: 7,
        transactionNo: 'CA-000001',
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
    ];
    const records = await mappingService.mapGroups(rows);

    expect(records[0]).toMatchObject({ id: '91', transactionNo: 'CA-000001', hasActiveVoucherUsage: true });
    expect(findCashUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          voucher: expect.objectContaining({ status: { in: expect.not.arrayContaining(['CANCELLED']) } }),
        }),
      }),
    );
    findCashUsage.mockResolvedValueOnce([]);
    expect((await mappingService.mapGroups(rows))[0].hasActiveVoucherUsage).toBe(false);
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
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, CashAdvanceStatus.POSTED)).rejects.toThrow(
      'Approve this Cash Advance through the configured approval workflow.',
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, CashAdvanceStatus.POSTED)).resolves.toBe(CashAdvanceStatus.POSTED);
  });

  it('allows status changes after a copied voucher is cancelled, but blocks an active copy', async () => {
    const findCashCopy = jest.fn().mockResolvedValue(null);
    const findDisbursementCopy = jest.fn().mockResolvedValue(null);
    const guardedService = new CashAdvanceService(
      {
        persistence: {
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
  });

  it.each([
    [undefined, 'EMPLOYEE'],
    [{ limitSource: 'TYPE' }, 'TYPE'],
    [{ limit: '100' }, null],
  ] as const)('saves the limit source consistently when a draft has snapshot %s', async (snapshot, expectedSource) => {
    const tx = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 4n, advanceDisbursementTypeId: 6n, name: 'Travel', limit: new Prisma.Decimal(1000), liquidationTerm: null }),
      },
      cashAdvance: { update: jest.fn().mockResolvedValue({ id: 91n }) },
      party: { findFirst: jest.fn().mockResolvedValue({ id: 9n }) },
    };
    const persistenceService = new CashAdvanceService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, {
      getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, limitSource: 'EMPLOYEE' }),
    } as never) as unknown as { createRows: (...args: unknown[]) => Promise<void> };
    await persistenceService.createRows(
      { id: 7 },
      1,
      2,
      'CA-000001',
      {
        documentDate: '2026-09-01',
        status: CashAdvanceStatus.DRAFT,
        cashAdvanceTypeId: '4',
        partyCode: 'EMP-1',
        partyName: 'Employee',
        amount: '100.00',
      },
      tx,
      91n,
      null,
      snapshot,
    );
    expect(tx.cashAdvance.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cashAdvanceTypeSnapshot: expect.objectContaining({ limitSource: expectedSource }) }) }),
    );
  });

  it('writes a single Cash Advance with its recipient, requestor and account', async () => {
    const tx = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 4n, advanceDisbursementTypeId: 6n, name: 'Travel', limit: null, liquidationTerm: null, dueDateBasis: 'CASH_RELEASE' }),
      },
      party: {
        findFirst: jest
          .fn()
          .mockImplementation(({ where }: { where: { partyCodeNo: string } }) => Promise.resolve({ id: where.partyCodeNo === 'EMP-1' ? 9n : 10n })),
      },
      cashAdvance: { create: jest.fn().mockResolvedValue({ id: 91n }) },
    };
    const persistenceService = new CashAdvanceService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as {
      createRows: (...args: unknown[]) => Promise<void>;
    };

    await persistenceService.createRows(
      { id: 7 },
      1,
      2,
      'CA-000001',
      {
        documentDate: '2026-09-01',
        cashAdvanceTypeId: '4',
        status: CashAdvanceStatus.DRAFT,
        partyCode: 'EMP-1',
        partyName: 'Recipient',
        requestorCode: 'EMP-2',
        requestorName: 'Requestor',
        amount: '300.00',
        particulars: '  Client meeting  ',
        remarks: '  Field visit  ',
        // Client-supplied accounts are ignored: the Cash Advance Type decides the advance account.
        disbursementTypeId: '999',
        accountCode: 'WRONG',
      },
      tx,
    );

    expect(tx.cashAdvance.create).toHaveBeenCalledTimes(1);
    expect(getCashAdvanceSettings).toHaveBeenCalledWith(1, 2);
    expect(tx.cashAdvance.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        transactionNo: 'CA-000001',
        partyId: 9n,
        partyCodeSnapshot: 'EMP-1',
        partyNameSnapshot: 'Recipient',
        requestorPartyId: 10n,
        requestorCodeSnapshot: 'EMP-2',
        requestorNameSnapshot: 'Requestor',
        disbursementTypeId: 6n,
        disbursementTypeSnapshot: 'Employee Advances',
        disbursementAccountId: 8n,
        accountCodeSnapshot: '1130',
        particulars: 'Client meeting',
        remarks: 'Field visit',
        liquidationTermId: null,
        // Fund-release basis: the 48-hour clock starts when the release CV/DV posts, not at the CA Date.
        liquidationDueDate: null,
        liquidationDueAt: null,
        cashAdvanceTypeSnapshot: expect.objectContaining({ dueDateBasis: 'CASH_RELEASE', term: 48, termUnit: 'HOUR' }),
      }),
    );
    expect(String(tx.cashAdvance.create.mock.calls[0][0].data.amount)).toBe('300');
  });

  it('rejects an Advance Recipient from another company', async () => {
    const tx = {
      defaultAccount: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } }),
      },
      cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, advanceDisbursementTypeId: 6n, name: 'Travel', liquidationTerm: null }) },
      party: { findFirst: jest.fn().mockResolvedValue(null) },
      cashAdvance: { create: jest.fn() },
    };
    const persistenceService = new CashAdvanceService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as {
      createRows: (...args: unknown[]) => Promise<void>;
    };
    await expect(
      persistenceService.createRows(
        { id: 7 },
        1,
        2,
        'CA-000001',
        { documentDate: '2026-09-01', cashAdvanceTypeId: '4', status: CashAdvanceStatus.DRAFT, partyCode: 'EMP-X', partyName: 'X', amount: '1' },
        tx,
      ),
    ).rejects.toThrow('Advance Recipient EMP-X does not belong to this company.');
    expect(tx.cashAdvance.create).not.toHaveBeenCalled();
  });

  it('persists optional bank transfer details', async () => {
    const disbursementType = { id: 6n, name: 'Employee Advances', expenseCoa: { id: 8n, accountCode: '1130', accountTitle: 'Employee Advances' } };
    const tx = {
      defaultAccount: { findFirst: jest.fn().mockResolvedValue(disbursementType) },
      cashAdvanceType: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 4n, advanceDisbursementTypeId: 6n, name: 'Travel', limit: null, liquidationTerm: null, dueDateBasis: 'CASH_RELEASE' }),
      },
      party: { findFirst: jest.fn().mockResolvedValue({ id: 9n }) },
      bankAccount: { findFirst: jest.fn().mockResolvedValue({ id: 12n, accountNumber: '1234567890' }) },
      cashAdvance: { create: jest.fn().mockResolvedValue({ id: 91n }) },
    };
    const persistenceService = new CashAdvanceService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, dummyModuleSettings) as unknown as {
      createRows: (...args: unknown[]) => Promise<void>;
    };

    await persistenceService.createRows(
      { id: 7 },
      1,
      2,
      'CA-000001',
      {
        documentDate: '2026-10-28',
        cashAdvanceTypeId: '4',
        status: CashAdvanceStatus.DRAFT,
        fromBankId: '12',
        toBank: 'Receiving Bank',
        toAccountNo: '99887766',
        partyCode: 'EMP-1',
        partyName: 'Employee',
        amount: '100.00',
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
      }),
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

  describe('quick entry', () => {
    function createQuickEntryFixture() {
      const tx = { marker: 'tx' };
      const prisma = { $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) };
      const caService = new CashAdvanceService(
        { persistence: prisma } as unknown as BooksPrismaService,
        { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService,
        dummyModuleSettings,
      );
      const internals = caService as unknown as {
        resolveBranchUnitId: () => Promise<number>;
        createInTransaction: (...args: unknown[]) => Promise<string>;
      };
      jest.spyOn(internals, 'resolveBranchUnitId').mockResolvedValue(2);
      const createInTransaction = jest.spyOn(internals, 'createInTransaction');
      const user = { id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
      return { caService, tx, prisma, createInTransaction, user };
    }
    const entry = (partyCode: string): CreateCashAdvanceDto => ({
      documentDate: '2026-11-18',
      cashAdvanceTypeId: '4',
      requestorCode: 'EMP-0',
      requestorName: 'Requestor',
      partyCode,
      partyName: partyCode,
      amount: '1000.00',
    });

    it('creates one draft Cash Advance per entry in a single transaction', async () => {
      const fixture = createQuickEntryFixture();
      fixture.createInTransaction.mockResolvedValueOnce('CA-TMP-000001').mockResolvedValueOnce('CA-TMP-000002');

      await expect(fixture.caService.createQuickEntry(fixture.user, { entries: [entry('EMP-1'), entry('EMP-2')] })).resolves.toEqual({
        transactionNos: ['CA-TMP-000001', 'CA-TMP-000002'],
      });
      expect(fixture.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(fixture.createInTransaction).toHaveBeenCalledTimes(2);
      for (const call of fixture.createInTransaction.mock.calls) {
        expect(call[4]).toBe(CashAdvanceStatus.DRAFT);
        expect(call[5]).toBe(fixture.tx);
      }
      expect(fixture.createInTransaction.mock.calls[1][3]).toEqual(expect.objectContaining({ partyCode: 'EMP-2', branchUnitId: 2 }));
    });

    it('prefixes a failing entry with its row number so nothing is saved', async () => {
      const fixture = createQuickEntryFixture();
      fixture.createInTransaction.mockResolvedValueOnce('CA-TMP-000001').mockRejectedValueOnce(new BadRequestException('Select a Cash Advance Type.'));

      await expect(fixture.caService.createQuickEntry(fixture.user, { entries: [entry('EMP-1'), entry('EMP-2')] })).rejects.toThrow(
        'Row 2: Select a Cash Advance Type.',
      );
    });

    it('validates required columns before opening the transaction', async () => {
      const fixture = createQuickEntryFixture();

      await expect(fixture.caService.createQuickEntry(fixture.user, { entries: [entry('EMP-1'), { ...entry(''), partyCode: '' }] })).rejects.toThrow(
        'Row 2: Select an Advance Recipient.',
      );
      await expect(fixture.caService.createQuickEntry(fixture.user, { entries: [{ ...entry('EMP-1'), amount: '0' }] })).rejects.toThrow(
        'Row 1: Enter an amount greater than zero.',
      );
      expect(fixture.prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
