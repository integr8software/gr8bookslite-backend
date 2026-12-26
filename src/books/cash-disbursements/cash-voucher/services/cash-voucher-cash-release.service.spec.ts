import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CashVoucherCashReleaseService } from './cash-voucher-cash-release.service';

jest.mock('../../../../common/utils/module-access.util', () => ({ getActiveCompanyId: jest.fn(() => 7) }));
jest.mock('../../../../common/utils/module-permissions.util', () => ({ canAccessModuleAction: jest.fn(() => true), ensureModuleAction: jest.fn() }));
jest.mock('../../../../common/utils/audit-trail.util', () => ({ writeModuleAuditEvent: jest.fn() }));

const user = { id: 5 } as never;

function setup(overrides: Record<string, unknown> = {}) {
  const voucher = {
    id: 31n,
    transactionNo: 'CV000031',
    status: 'POSTED',
    amount: '1500.00',
    partyNameSnapshot: 'Ana Custodian',
    postedAt: new Date('2026-12-01T01:00:00.000Z'),
    releasedAt: null as Date | null,
    releasedTo: null as string | null,
    releasedByUserId: null as number | null,
    releaseRemarks: null,
    releaseCorrectionReason: null,
    ...overrides,
  };
  const tx = {
    cashVoucher: {
      update: jest.fn().mockResolvedValueOnce({ status: voucher.status, releasedAt: voucher.releasedAt }).mockResolvedValue({}),
    },
  };
  const prisma = {
    cashVoucher: { findFirst: jest.fn().mockResolvedValue(voucher) },
    $transaction: jest.fn((callback) => callback(tx)),
  };
  const core = { assertCompanyAccess: jest.fn(), users: jest.fn().mockResolvedValue([{ id: 5, name: 'Cashier' }]) };
  const settlement = { assertDisbursementVoucherCheckRevertible: jest.fn(), onVoucherReleaseChanged: jest.fn() };
  const fund = { syncForVoucher: jest.fn() };
  const requestForPayment = { syncForVoucher: jest.fn() };
  return {
    tx,
    settlement,
    fund,
    requestForPayment,
    service: new CashVoucherCashReleaseService({ persistence: prisma } as never, core as never, settlement as never, fund as never, requestForPayment as never),
  };
}

describe('CashVoucherCashReleaseService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('records a cash release with CV UPDATE permission, an audit event and the downstream syncs, without any journal entry', async () => {
    const { tx, settlement, fund, requestForPayment, service } = setup();

    await service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-02T10:00:00+08:00', releasedTo: 'Ana Custodian', remarks: 'Picked up' });

    expect(ensureModuleAction).toHaveBeenCalledWith(user, 7, 'CV', 'update', expect.any(String));
    expect(tx.cashVoucher.update).toHaveBeenLastCalledWith({
      where: { id: 31n },
      data: expect.objectContaining({
        releasedAt: new Date('2026-12-02T02:00:00.000Z'),
        releasedTo: 'Ana Custodian',
        releasedByUserId: 5,
        releaseRemarks: 'Picked up',
      }),
    });
    expect(writeModuleAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      { module: 'Cash Voucher', entityType: 'CashVoucher' },
      expect.objectContaining({
        action: 'Cash Released',
        transNo: 'CV000031',
        details: expect.objectContaining({ status: 'RELEASED', previousStatus: 'UNRELEASED' }),
      }),
    );
    expect(settlement.onVoucherReleaseChanged).toHaveBeenCalledWith(tx, user, 'CV', 31n);
    expect(fund.syncForVoucher).toHaveBeenCalledWith(tx, user, 'CV', 31n);
    expect(requestForPayment.syncForVoucher).toHaveBeenCalledWith(tx, 'CV', 31n);
    expect(settlement.assertDisbursementVoucherCheckRevertible).not.toHaveBeenCalled();
    expect(Object.keys(tx)).toEqual(['cashVoucher']);
  });

  it('requires the release date and recipient, and refuses a date before posting', async () => {
    await expect(setup().service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-02' })).rejects.toThrow('who the cash was released to');
    await expect(setup().service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-11-30', releasedTo: 'Ana' })).rejects.toThrow(
      'cannot be before the Cash Voucher was posted',
    );
  });

  it('allows a release in the same minute the Cash Voucher was posted', async () => {
    const postedAt = new Date('2026-12-01T01:00:30.000Z');
    await expect(
      setup({ postedAt }).service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-01T09:00', releasedTo: 'Ana' }),
    ).resolves.toBeDefined();
    await expect(setup({ postedAt }).service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-01T08:59', releasedTo: 'Ana' })).rejects.toThrow(
      'cannot be before the Cash Voucher was posted',
    );
  });

  it('requires a correction reason to change or undo a release, and checks the Cash Advance before undoing', async () => {
    const released = { releasedAt: new Date('2026-12-02T02:00:00.000Z'), releasedTo: 'Ana', releasedByUserId: 5 };
    await expect(setup(released).service.setRelease(user, '31', { status: 'UNRELEASED' })).rejects.toThrow('correction reason');
    await expect(setup(released).service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-03', releasedTo: 'Ben' })).rejects.toThrow(
      'correction reason',
    );

    const undone = setup(released);
    await undone.service.setRelease(user, '31', { status: 'UNRELEASED', correctionReason: 'Released by mistake' });
    expect(undone.settlement.assertDisbursementVoucherCheckRevertible).toHaveBeenCalledWith(undone.tx, 7, 31n, 'CV');
    expect(undone.tx.cashVoucher.update).toHaveBeenLastCalledWith({
      where: { id: 31n },
      data: expect.objectContaining({ releasedAt: null, releasedTo: null, releasedByUserId: null, releaseCorrectionReason: 'Released by mistake' }),
    });
    expect(writeModuleAuditEvent).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'Cash Release Corrected' }));
  });

  it('refuses to release cash on a voucher that is not posted, or to release it twice', async () => {
    await expect(
      setup({ status: 'FOR_APPROVAL' }).service.setRelease(user, '31', { status: 'RELEASED', releasedAt: '2026-12-02', releasedTo: 'Ana' }),
    ).rejects.toThrow('Posted or Closed');
    await expect(setup().service.setRelease(user, '31', { status: 'UNRELEASED', correctionReason: 'x' })).rejects.toThrow('already unreleased');
  });

  it('offers the release only to a user who can release it', async () => {
    const result = await setup().service.get(user, '31');
    expect(result).toMatchObject({ cvNo: 'CV000031', canRelease: true, releaseStatus: 'UNRELEASED', allowedStatuses: ['RELEASED'], amount: 1500 });
  });
});
