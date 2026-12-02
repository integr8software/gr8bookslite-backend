import { BadRequestException } from '@nestjs/common';
import { CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { DefaultCashAdvanceSettings, type CashAdvanceSettings } from '../settings/cash-advance-settings.service';
import { CashAdvanceLimitErrorCodes, CashAdvanceLimitService, type CashAdvanceLimitRequest } from './cash-advance-limit.service';

type ActiveAdvance = {
  id: bigint;
  status: CashAdvanceStatus;
  cashAdvanceTypeId: bigint | null;
  amount: Prisma.Decimal;
  approvedAmount: Prisma.Decimal | null;
  exchangeRate: Prisma.Decimal;
  liquidationDueDate?: Date | null;
  liquidationDueAt?: Date | null;
};

const advance = (id: number, status: CashAdvanceStatus, amount: number, typeId = 4, exchangeRate = 1): ActiveAdvance => ({
  id: BigInt(id),
  status,
  cashAdvanceTypeId: BigInt(typeId),
  amount: new Prisma.Decimal(amount),
  approvedAmount: null,
  exchangeRate: new Prisma.Decimal(exchangeRate),
  liquidationDueDate: null,
  liquidationDueAt: null,
});

type HarnessOptions = {
  employeeLimit?: number | null;
  typeLimit?: number | null;
  active?: ActiveAdvance[];
  settings?: Partial<CashAdvanceSettings>;
  usage?: Map<bigint, number>;
  approvalRule?: { id: bigint } | null;
};

function createHarness({
  employeeLimit = 10000,
  typeLimit = 5000,
  active = [],
  settings = {},
  usage = new Map<bigint, number>(),
  approvalRule = null,
}: HarnessOptions = {}) {
  const calls: string[] = [];
  const tx = {
    $executeRaw: jest.fn(() => {
      calls.push('lock');
      return Promise.resolve(1);
    }),
    party: {
      findFirst: jest.fn().mockResolvedValue({
        id: 9n,
        partyCodeNo: 'EMP-1',
        partyName: 'Jane Doe',
        cashAdvanceLimit: employeeLimit === null ? null : new Prisma.Decimal(employeeLimit),
      }),
    },
    cashAdvanceType: { findFirst: jest.fn().mockResolvedValue({ id: 4n, name: 'Travel', limit: typeLimit === null ? null : new Prisma.Decimal(typeLimit) }) },
    cashAdvance: {
      findMany: jest.fn(() => {
        calls.push('read');
        return Promise.resolve(active);
      }),
    },
    approvalRule: {
      findMany: jest.fn().mockResolvedValue(
        approvalRule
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
  };
  const settlement = { getLimitUsage: jest.fn((_companyId: number, id: bigint) => Promise.resolve(new Prisma.Decimal(usage.get(id) ?? 0))) };
  const settingsService = { getCashAdvanceSettings: jest.fn().mockResolvedValue({ ...DefaultCashAdvanceSettings, ...settings }) };
  const service = new CashAdvanceLimitService(
    { persistence: tx } as unknown as BooksPrismaService,
    settingsService as never,
    settlement as never,
    { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') } as never,
  );
  return { service, tx: tx as unknown as Prisma.TransactionClient & typeof tx, settlement, calls };
}

const request = (overrides: Partial<CashAdvanceLimitRequest> & { approvalWorkflowActive?: boolean; overLimitAcknowledged?: boolean } = {}) => ({
  companyId: 1,
  branchUnitId: 2,
  partyCode: 'EMP-1',
  cashAdvanceTypeId: 4n,
  amount: '500',
  exchangeRate: '1',
  approvalWorkflowActive: true,
  userId: 7,
  ...overrides,
});

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as { code?: string; message: string; limitEvaluation?: { result: string } };
  }
  throw new Error('Expected the submission to be rejected.');
}

describe('CashAdvanceLimitService utilization', () => {
  it('counts every type for the employee limit but only the selected type for the type limit', async () => {
    const { service, tx } = createHarness({
      active: [advance(1, CashAdvanceStatus.FOR_APPROVAL, 3000, 4), advance(2, CashAdvanceStatus.FOR_APPROVAL, 3000, 5)],
    });
    const { evaluation } = await service.resolve(tx, request());
    expect(evaluation.employee.utilized).toBe('6000.00');
    expect(evaluation.type.utilized).toBe('3000.00');
  });

  it('uses settlement usage for posted advances and the approved amount for pending ones', async () => {
    const pending = { ...advance(1, CashAdvanceStatus.FOR_APPROVAL, 3000), approvedAmount: new Prisma.Decimal(2000) };
    const { service, tx, settlement } = createHarness({ active: [pending, advance(2, CashAdvanceStatus.POSTED, 4000)], usage: new Map([[2n, 1500]]) });
    const { evaluation } = await service.resolve(tx, request());
    expect(evaluation.employee.utilized).toBe('3500.00');
    expect(settlement.getLimitUsage).toHaveBeenCalledWith(1, 2n, tx);
  });

  it('stops counting a posted advance once it is fully liquidated or settled', async () => {
    const { service, tx } = createHarness({
      active: [advance(1, CashAdvanceStatus.POSTED, 4000), advance(2, CashAdvanceStatus.POSTED, 3000)],
      usage: new Map([
        [1n, 0],
        [2n, 1200],
      ]),
    });
    const { evaluation } = await service.resolve(tx, request());
    expect(evaluation.employee.utilized).toBe('1200.00');
  });

  it('excludes inactive statuses and the record being evaluated through the query', async () => {
    const { service, tx } = createHarness();
    await service.resolve(tx, request({ excludeId: 77n }));
    expect(tx.cashAdvance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 1,
          partyId: 9n,
          deletedAt: null,
          status: { in: [CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.POSTED] },
          id: { not: 77n },
        }),
      }),
    );
  });

  it('converts foreign-currency requests and utilization to base currency', async () => {
    const { service, tx } = createHarness({ active: [advance(1, CashAdvanceStatus.FOR_APPROVAL, 50, 4, 56)] });
    const { evaluation } = await service.resolve(tx, request({ amount: '10', exchangeRate: '56.5' }));
    expect(evaluation.employee.utilized).toBe('2800.00');
    expect(evaluation.requested).toBe('565.00');
  });

  it('falls back to the company default only for the employee limit', async () => {
    const { service, tx } = createHarness({ employeeLimit: null, typeLimit: null, settings: { defaultLimit: 3000 } });
    const { evaluation } = await service.resolve(tx, request());
    expect(evaluation.employee.limit).toBe('3000.00');
    expect(evaluation.type.limit).toBeNull();
  });

  it('rejects when the accountable employee is not in the company', async () => {
    const { service, tx } = createHarness();
    jest.mocked(tx.party.findFirst).mockResolvedValue(null);
    await expect(service.resolve(tx, request())).rejects.toThrow('does not belong to this company');
  });
});

describe('CashAdvanceLimitService.assertSubmission', () => {
  it('locks the employee before reading utilization', async () => {
    const { service, tx, calls } = createHarness();
    await service.assertSubmission(tx, request());
    expect(calls).toEqual(['lock', 'read']);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('returns a within-limit evaluation that is not flagged', async () => {
    const { service, tx } = createHarness();
    await expect(service.assertSubmission(tx, request())).resolves.toMatchObject({ result: 'WITHIN_LIMITS', flagged: false, acknowledgedByUserId: null });
  });

  it('allows a request exactly equal to the available balance', async () => {
    const { service, tx } = createHarness({ active: [advance(1, CashAdvanceStatus.FOR_APPROVAL, 4000)] });
    await expect(service.assertSubmission(tx, request({ amount: '1000' }))).resolves.toMatchObject({ result: 'WITHIN_LIMITS' });
  });

  it.each([
    ['employee', 9000, 100000, 'EXCEEDS_EMPLOYEE'],
    ['type', 9000, 5000, 'EXCEEDS_TYPE'],
    ['both', 6000, 5000, 'EXCEEDS_BOTH'],
  ] as const)('blocks %s limit violations under the BLOCK policy', async (_label, employeeLimit, typeLimit, result) => {
    const { service, tx } = createHarness({
      employeeLimit,
      typeLimit: typeLimit === 100000 ? null : typeLimit,
      active: [advance(1, CashAdvanceStatus.FOR_APPROVAL, 4000)],
    });
    const body = await rejection(service.assertSubmission(tx, request({ amount: _label === 'type' ? '2000' : '5500' })));
    expect(body.code).toBe(CashAdvanceLimitErrorCodes.exceeded);
    expect(body.message).toMatch(/^Submission blocked\./);
    expect(body.limitEvaluation?.result).toBe(result);
  });

  it('requires the submitter acknowledgement under ALLOW_WITH_WARNING', async () => {
    const { service, tx } = createHarness({ settings: { overLimitSubmission: 'ALLOW_WITH_WARNING' } });
    const body = await rejection(service.assertSubmission(tx, request({ amount: '6000' })));
    expect(body.code).toBe(CashAdvanceLimitErrorCodes.acknowledgementRequired);
    expect(body.message).toMatch(/^Warning: This request exceeds/);
  });

  it('submits an acknowledged over-limit request flagged for approval', async () => {
    const { service, tx } = createHarness({ settings: { overLimitSubmission: 'ALLOW_WITH_WARNING' } });
    await expect(service.assertSubmission(tx, request({ amount: '6000', overLimitAcknowledged: true }))).resolves.toMatchObject({
      result: 'EXCEEDS_TYPE',
      flagged: true,
      acknowledgedByUserId: 7,
      overLimitSubmission: 'ALLOW_WITH_WARNING',
      partyCode: 'EMP-1',
    });
  });

  it('blocks an allowed over-limit request when no approval workflow is active', async () => {
    const { service, tx } = createHarness({ settings: { overLimitSubmission: 'ALLOW_WITH_WARNING' } });
    const body = await rejection(service.assertSubmission(tx, request({ amount: '6000', overLimitAcknowledged: true, approvalWorkflowActive: false })));
    expect(body.code).toBe(CashAdvanceLimitErrorCodes.approvalWorkflowRequired);
  });

  it('still requires a configured limit before a concurrent request', async () => {
    const { service, tx } = createHarness({ employeeLimit: null, typeLimit: null, active: [advance(1, CashAdvanceStatus.FOR_APPROVAL, 100)] });
    await expect(service.assertSubmission(tx, request())).rejects.toThrow('Jane Doe needs a Cash Advance limit');
  });

  it('allows a first request when no limit is configured', async () => {
    const { service, tx } = createHarness({ employeeLimit: null, typeLimit: null });
    await expect(service.assertSubmission(tx, request({ amount: '999999' }))).resolves.toMatchObject({ result: 'NO_LIMIT', flagged: false });
  });

  it.each([
    ['BLOCK_ANY', 'outstanding Cash Advance'],
    ['BLOCK_OVERDUE', 'outstanding Cash Advance'],
    ['SPECIAL_APPROVAL', 'active Cash Advance approval rule'],
    ['WITHIN_LIMIT', null],
  ] as const)('keeps the %s request policy for an overdue unsettled advance', async (requestPolicy, expectedError) => {
    const overdue = { ...advance(8, CashAdvanceStatus.POSTED, 500), liquidationDueDate: new Date('2026-01-01') };
    const { service, tx } = createHarness({ typeLimit: null, active: [overdue], usage: new Map([[8n, 300]]), settings: { requestPolicy } });
    const result = service.assertSubmission(tx, request({ amount: '400' }));
    if (expectedError) await expect(result).rejects.toThrow(expectedError);
    else await expect(result).resolves.toMatchObject({ result: 'WITHIN_LIMITS' });
  });

  it('serialises two concurrent submissions so the second sees the first reservation', async () => {
    // Simulates the advisory lock: the second submission reads after the first commits its FOR_APPROVAL row.
    const committed: ActiveAdvance[] = [];
    const { service, tx } = createHarness({ employeeLimit: 5000, typeLimit: null, active: committed });
    const first = await service.assertSubmission(tx, request({ amount: '4000' }));
    committed.push(advance(100, CashAdvanceStatus.FOR_APPROVAL, 4000));
    const body = await rejection(service.assertSubmission(tx, request({ amount: '4000' })));
    expect(first.result).toBe('WITHIN_LIMITS');
    expect(body.code).toBe(CashAdvanceLimitErrorCodes.exceeded);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
  });
});
