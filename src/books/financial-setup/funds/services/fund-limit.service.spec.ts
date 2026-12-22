import { FundLimitRequestStatus, FundStatus, Prisma } from '#gr8neo/prisma/books';
import { FundLimitService } from './fund-limit.service';

const user = { id: 5 } as never;
const fund = { id: 1n, companyId: 7, fundCode: 'PCF000001', status: FundStatus.PENDING, authorizedLimitAmount: null as Prisma.Decimal | null };

function setup(options: { approvers?: number[]; pending?: boolean; committed?: number } = {}) {
  const tx = {
    fund: { update: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue(fund) },
    fundLimitRequest: {
      findFirst: jest.fn().mockResolvedValue(options.pending ? { transactionNo: 'PCF000001-AFA1', requestedAmount: new Prisma.Decimal(5000) } : null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 9n, ...data })),
      findUniqueOrThrow: jest.fn(),
    },
    approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
    approverSetup: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          options.approvers ? { type: 'Level-based', approvers: options.approvers.map((userId, index) => ({ sequence: index + 1, userId })) } : null,
        ),
    },
    auditLog: { create: jest.fn() },
  };
  const core = { createAuditLog: jest.fn(), assertCompanyAccess: jest.fn() };
  const balance = { lockFund: jest.fn(), getBalance: jest.fn().mockResolvedValue({ authorizedAmount: options.committed ?? 0, pendingFundingAmount: 0 }) };
  const service = new FundLimitService({ persistence: tx } as never, core as never, balance as never);
  return { tx, service };
}

describe('FundLimitService.request', () => {
  it('approves at once when no approval rule applies', async () => {
    const { tx, service } = setup();
    const request = await service.request(tx as never, user, fund, 10000);
    expect(request).toMatchObject({ status: FundLimitRequestStatus.APPROVED, transactionNo: 'PCF000001-AFA1' });
    expect(tx.fund.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ authorizedLimitAmount: new Prisma.Decimal(10000) }) }),
    );
  });

  it('approves at once when the requesting user is an approver', async () => {
    const { tx, service } = setup({ approvers: [2, 5] });
    await expect(service.request(tx as never, user, fund, 10000)).resolves.toMatchObject({ status: FundLimitRequestStatus.APPROVED });
  });

  it('waits for approval when the user is not an approver, leaving the limit unchanged', async () => {
    const { tx, service } = setup({ approvers: [2] });
    await expect(service.request(tx as never, user, fund, 10000)).resolves.toMatchObject({ status: FundLimitRequestStatus.FOR_APPROVAL });
    expect(tx.fund.update).not.toHaveBeenCalled();
  });

  it('does nothing when the amount equals the approved limit', async () => {
    const { tx, service } = setup();
    await expect(service.request(tx as never, user, { ...fund, authorizedLimitAmount: new Prisma.Decimal(10000) }, 10000)).resolves.toBeNull();
    expect(tx.fundLimitRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    ['a second request while one awaits approval', { pending: true }, 'is awaiting approval'],
    ['a limit below cash already given', { committed: 12000 }, 'cannot be below 12,000.00'],
  ])('rejects %s', async (_label, options, message) => {
    const { tx, service } = setup(options);
    await expect(service.request(tx as never, user, fund, 10000)).rejects.toThrow(message);
  });
});

describe('FundLimitService.approve', () => {
  it('sets the fund limit from an approved request', async () => {
    const { tx, service } = setup();
    tx.fundLimitRequest.findUniqueOrThrow.mockResolvedValue({
      id: 9n,
      fundId: 1n,
      transactionNo: 'PCF000001-AFA1',
      status: FundLimitRequestStatus.APPROVED,
      requestedAmount: new Prisma.Decimal(8000),
    });
    await service.approve(tx as never, user, 9n);
    expect(tx.fund.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1n }, data: expect.objectContaining({ authorizedLimitAmount: new Prisma.Decimal(8000) }) }),
    );
  });
});
