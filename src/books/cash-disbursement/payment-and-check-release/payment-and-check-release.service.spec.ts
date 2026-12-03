import { ForbiddenException } from '@nestjs/common';
import { PaymentAndCheckReleaseService } from './payment-and-check-release.service';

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

describe('PaymentAndCheckReleaseService', () => {
  const user = { id: 1, companyId: 7 } as never;
  let findMany: jest.Mock;
  let findFirstOrThrow: jest.Mock;
  let applyStatus: jest.Mock;
  let service: PaymentAndCheckReleaseService;

  beforeEach(() => {
    ensureModuleAction.mockReset();
    findMany = jest.fn();
    findFirstOrThrow = jest.fn();
    applyStatus = jest.fn();
    service = new PaymentAndCheckReleaseService(
      { persistence: { disbursementVoucher: { findMany, findFirstOrThrow } } } as never,
      { assertCompanyAccess: jest.fn() } as never,
      { applyStatus } as never,
    );
  });

  it('lists only checks of releasable vouchers in the company and branch', async () => {
    findMany.mockResolvedValue([]);
    await service.findAll(user, { branchUnitId: 3 });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 7, deletedAt: null, branchUnitId: 3, status: { in: expect.any(Array) } }) }),
    );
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
    expect(result.records[0]).toMatchObject({ id: '1:CHK-1', dvNo: 'DV-1', releaseStatus: 'UNRELEASED' });
  });

  it('filters by check date range, bank and search text', async () => {
    findMany.mockResolvedValue([
      voucher(1, 'DV-1', 'CHK-1', '2026-11-01', { bankName: 'BDO' }),
      voucher(2, 'DV-2', 'CHK-2', '2026-11-05', { bankName: 'BPI', payee: 'Acme Trading' }),
      voucher(3, 'DV-3', 'CHK-3', '2026-11-09', { bankName: 'BPI' }),
    ]);

    const byDate = await service.findAll(user, { startDate: '2026-11-02', endDate: '2026-11-08' });
    expect(byDate.records.map((row) => row.dvNo)).toEqual(['DV-2']);

    const byBankAndSearch = await service.findAll(user, { bankName: 'bpi', search: 'acme' });
    expect(byBankAndSearch.records.map((row) => row.dvNo)).toEqual(['DV-2']);
  });

  it('refuses to list without the view permission', async () => {
    ensureModuleAction.mockImplementation(() => {
      throw new ForbiddenException('You do not have permission to view Payment / Check Release.');
    });
    await expect(service.findAll(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('changes a check status through the Disbursement Voucher check release rules and returns that check', async () => {
    const dto = { dvId: '2', checkNo: ' chk-2 ', status: 'RELEASED', releasedTo: 'Juan' };
    findFirstOrThrow.mockResolvedValue(voucher(2, 'DV-2', 'CHK-2', '2026-11-03', { releases: [{ checkNo: 'CHK-2', status: 'RELEASED', releasedTo: 'Juan' }] }));

    const record = await service.setStatus(user, dto as never);

    expect(applyStatus).toHaveBeenCalledWith(user, 7, 2n, dto);
    expect(findFirstOrThrow).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 2n, companyId: 7 } }));
    expect(record).toMatchObject({ checkNo: 'CHK-2', releaseStatus: 'RELEASED', releasedTo: 'Juan' });
  });

  it('refuses a status change without the update permission', async () => {
    ensureModuleAction.mockImplementation(() => {
      throw new ForbiddenException('You do not have permission to change check statuses.');
    });
    await expect(service.setStatus(user, { dvId: '2', checkNo: 'CHK-2', status: 'RELEASED' } as never)).rejects.toBeInstanceOf(ForbiddenException);
    expect(applyStatus).not.toHaveBeenCalled();
  });
});
