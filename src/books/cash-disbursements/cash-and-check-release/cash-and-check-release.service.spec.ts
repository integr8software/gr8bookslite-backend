import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CashAndCheckReleaseService } from './cash-and-check-release.service';

jest.mock('../../../common/utils/module-access.util', () => ({ getActiveCompanyId: jest.fn(() => 7) }));
jest.mock('../../../common/utils/module-permissions.util', () => ({ ensureModuleAction: jest.fn() }));

const { ensureModuleAction } = jest.requireMock<{ ensureModuleAction: jest.Mock }>('../../../common/utils/module-permissions.util');

type ReleaseRow = { checkNo: string; status: string; releasedAt?: Date | null; releasedTo?: string | null };

/** A Disbursement Voucher with one header check (single-check payment details). */
const voucher = (
  id: number,
  transactionNo: string,
  checkNo: string,
  checkDate: string,
  options: { bankName?: string; payee?: string; amount?: number; releases?: ReleaseRow[] } = {},
) => ({
  id: BigInt(id),
  transactionNo,
  status: 'POSTED',
  branchUnitId: 3,
  documentDate: new Date(`${checkDate}T00:00:00.000Z`),
  partyNameSnapshot: options.payee ?? 'Supplier A',
  amount: options.amount ?? 100,
  creditAccountId: null,
  paymentDetails: { checkNo, checkDate, bankName: options.bankName ?? 'BDO' },
  details: [],
  cashAdvance: null,
  checkReleases: (options.releases ?? []).map((release) => ({
    releasedAt: null,
    releasedTo: null,
    clearedAt: null,
    cancelledAt: null,
    remarks: null,
    lastCorrectionReason: null,
    ...release,
  })),
});

/** A posted Cash Voucher; its cash is released when releasedAt is set. */
const cashVoucher = (
  id: number,
  transactionNo: string,
  documentDate: string,
  options: { releasedAt?: Date | null; releasedTo?: string | null; payee?: string } = {},
) => ({
  id: BigInt(id),
  transactionNo,
  status: 'POSTED',
  branchUnitId: 3,
  documentDate: new Date(`${documentDate}T00:00:00.000Z`),
  partyNameSnapshot: options.payee ?? 'Employee A',
  amount: 250,
  releasedAt: options.releasedAt ?? null,
  releasedTo: options.releasedTo ?? null,
  releaseRemarks: null,
  releaseCorrectionReason: null,
  details: [{ cashAdvance: { transactionNo: 'CA-9' } }],
  cashAdvance: null,
});

describe('CashAndCheckReleaseService', () => {
  const user = { id: 1, companyId: 7 } as never;
  let findMany: jest.Mock;
  let findFirstOrThrow: jest.Mock;
  let cashFindMany: jest.Mock;
  let cashFindFirstOrThrow: jest.Mock;
  let applyStatus: jest.Mock;
  let applyCashStatus: jest.Mock;
  let service: CashAndCheckReleaseService;

  beforeEach(() => {
    ensureModuleAction.mockReset();
    findMany = jest.fn();
    findFirstOrThrow = jest.fn();
    cashFindMany = jest.fn().mockResolvedValue([]);
    cashFindFirstOrThrow = jest.fn();
    applyStatus = jest.fn();
    applyCashStatus = jest.fn();
    service = new CashAndCheckReleaseService(
      {
        persistence: {
          disbursementVoucher: { findMany, findFirstOrThrow },
          cashVoucher: { findMany: cashFindMany, findFirstOrThrow: cashFindFirstOrThrow },
        },
      } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { applyStatus } as never,
      { applyStatus: applyCashStatus } as never,
    );
  });

  it('lists only cash and checks of releasable vouchers in the company and branch', async () => {
    findMany.mockResolvedValue([]);
    await service.findAll(user, { branchUnitId: 3 });
    const where = expect.objectContaining({
      where: expect.objectContaining({ companyId: 7, deletedAt: null, branchUnitId: 3, status: { in: expect.any(Array) } }),
    });
    expect(findMany).toHaveBeenCalledWith(where);
    expect(cashFindMany).toHaveBeenCalledWith(where);
  });

  it('counts every status before the status filter, then filters, sorts and pages', async () => {
    findMany.mockResolvedValue([
      voucher(1, 'DV-1', 'CHK-1', '2026-11-01'),
      voucher(2, 'DV-2', 'CHK-2', '2026-11-03', { releases: [{ checkNo: 'CHK-2', status: 'RELEASED', releasedTo: 'Juan' }] }),
      voucher(3, 'DV-3', 'CHK-3', '2026-11-02'),
    ]);

    const result = await service.findAll(user, { status: 'UNRELEASED', sortBy: 'checkDate', sortOrder: 'asc', page: 1, limit: 1 } as never);

    expect(result.statusCounts).toEqual({ UNRELEASED: 2, RELEASED: 1, CLEARED: 0, CANCELLED: 0 });
    expect(result.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(result.records.map((row) => row.checkNo)).toEqual(['CHK-1']);
    expect(result.records[0]).toMatchObject({ id: 'DV:1:CHK-1', voucherType: 'DV', voucherNo: 'DV-1', releaseStatus: 'UNRELEASED' });
  });

  it('lists the cash of a posted CV as one row that can only be released or unreleased', async () => {
    findMany.mockResolvedValue([voucher(1, 'DV-1', 'CHK-1', '2026-11-01')]);
    cashFindMany.mockResolvedValue([
      cashVoucher(5, 'CV-5', '2026-11-04'),
      cashVoucher(6, 'CV-6', '2026-11-02', { releasedAt: new Date('2026-11-02T02:00:00.000Z'), releasedTo: 'Ana' }),
    ]);

    const result = await service.findAll(user, { sortBy: 'checkDate', sortOrder: 'asc' } as never);

    expect(result.statusCounts).toEqual({ UNRELEASED: 2, RELEASED: 1, CLEARED: 0, CANCELLED: 0 });
    expect(result.records.map((row) => row.voucherNo)).toEqual(['DV-1', 'CV-6', 'CV-5']);
    expect(result.records[2]).toMatchObject({
      id: 'CV:5',
      voucherType: 'CV',
      checkNo: '',
      bankName: '',
      releaseStatus: 'UNRELEASED',
      allowedStatuses: ['RELEASED'],
      cashAdvanceNos: ['CA-9'],
    });
    expect(result.records[1]).toMatchObject({ releaseStatus: 'RELEASED', allowedStatuses: ['UNRELEASED'], releasedTo: 'Ana' });

    const cashOnly = await service.findAll(user, { voucherType: 'CV' });
    expect(cashOnly.records.every((row) => row.voucherType === 'CV')).toBe(true);
  });

  it('filters by date range, bank and search text', async () => {
    findMany.mockResolvedValue([
      voucher(1, 'DV-1', 'CHK-1', '2026-11-01', { bankName: 'BDO' }),
      voucher(2, 'DV-2', 'CHK-2', '2026-11-05', { bankName: 'BPI', payee: 'Acme Trading' }),
      voucher(3, 'DV-3', 'CHK-3', '2026-11-09', { bankName: 'BPI' }),
    ]);
    cashFindMany.mockResolvedValue([cashVoucher(5, 'CV-5', '2026-11-06', { payee: 'Acme Staff' })]);

    const byDate = await service.findAll(user, { startDate: '2026-11-02', endDate: '2026-11-08' });
    expect(byDate.records.map((row) => row.voucherNo).sort()).toEqual(['CV-5', 'DV-2']);

    const byBankAndSearch = await service.findAll(user, { bankName: 'bpi', search: 'acme' });
    expect(byBankAndSearch.records.map((row) => row.voucherNo)).toEqual(['DV-2']);
  });

  it('refuses to list without the view permission', async () => {
    ensureModuleAction.mockImplementation(() => {
      throw new ForbiddenException('You do not have permission to view Cash and Check Release.');
    });
    await expect(service.findAll(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('changes a check status through the Disbursement Voucher check release rules and returns that check', async () => {
    const dto = { voucherType: 'DV', voucherId: '2', checkNo: ' chk-2 ', status: 'RELEASED', releasedTo: 'Juan' };
    findFirstOrThrow.mockResolvedValue(voucher(2, 'DV-2', 'CHK-2', '2026-11-03', { releases: [{ checkNo: 'CHK-2', status: 'RELEASED', releasedTo: 'Juan' }] }));

    const record = await service.setStatus(user, dto as never);

    expect(applyStatus).toHaveBeenCalledWith(user, 7, 2n, expect.objectContaining({ checkNo: 'chk-2', status: 'RELEASED', releasedTo: 'Juan' }));
    expect(findFirstOrThrow).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 2n, companyId: 7 } }));
    expect(record).toMatchObject({ checkNo: 'CHK-2', releaseStatus: 'RELEASED', releasedTo: 'Juan' });
  });

  it('releases the cash of a CV through the Cash Voucher cash release rules', async () => {
    const dto = { voucherType: 'CV', voucherId: '5', status: 'RELEASED', releasedAt: '2026-11-06T10:00:00+08:00', releasedTo: 'Ana' };
    cashFindFirstOrThrow.mockResolvedValue(cashVoucher(5, 'CV-5', '2026-11-06', { releasedAt: new Date('2026-11-06T02:00:00.000Z'), releasedTo: 'Ana' }));

    const record = await service.setStatus(user, dto as never);

    expect(applyCashStatus).toHaveBeenCalledWith(user, 7, 5n, expect.objectContaining({ status: 'RELEASED', releasedTo: 'Ana' }));
    expect(applyStatus).not.toHaveBeenCalled();
    expect(record).toMatchObject({ id: 'CV:5', releaseStatus: 'RELEASED', releasedTo: 'Ana' });
  });

  it('refuses to clear or cancel cash, and a check change without its check number', async () => {
    await expect(service.setStatus(user, { voucherType: 'CV', voucherId: '5', status: 'CLEARED' } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setStatus(user, { voucherType: 'CV', voucherId: '5', status: 'CANCELLED' } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setStatus(user, { voucherType: 'DV', voucherId: '2', status: 'RELEASED' } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(applyCashStatus).not.toHaveBeenCalled();
    expect(applyStatus).not.toHaveBeenCalled();
  });

  it('refuses a status change without the update permission', async () => {
    ensureModuleAction.mockImplementation(() => {
      throw new ForbiddenException('You do not have permission to change release statuses.');
    });
    await expect(service.setStatus(user, { voucherType: 'DV', voucherId: '2', checkNo: 'CHK-2', status: 'RELEASED' } as never)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(applyStatus).not.toHaveBeenCalled();
  });
});
