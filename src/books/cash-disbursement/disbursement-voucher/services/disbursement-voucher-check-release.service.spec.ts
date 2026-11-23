import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { DisbursementVoucherCheckReleaseService } from './disbursement-voucher-check-release.service';

jest.mock('../../../../common/utils/module-access.util', () => ({ getActiveCompanyId: jest.fn(() => 7) }));
jest.mock('../../../../common/utils/module-permissions.util', () => ({ ensureModuleAction: jest.fn() }));
jest.mock('../../../../common/utils/audit-trail.util', () => ({ writeModuleAuditEvent: jest.fn() }));

const user = { id: 5 } as never;

function setup(overrides: Record<string, unknown> = {}, releases: Array<Record<string, unknown>> = []) {
  const voucher = {
    id: 41n,
    transactionNo: 'DV000041',
    status: 'POSTED',
    amount: '1500.00',
    documentDate: new Date('2026-11-20T00:00:00.000Z'),
    creditAccountId: 900n,
    partyNameSnapshot: 'Ana Custodian',
    paymentDetails: { checkNo: '000123', bankName: 'BDO' },
    details: [],
    checkReleases: releases,
    ...overrides,
  };
  const tx = { disbursementVoucherCheckRelease: { create: jest.fn(), update: jest.fn() } };
  const prisma = {
    disbursementVoucher: { findFirst: jest.fn().mockResolvedValue(voucher) },
    $transaction: jest.fn((callback) => callback(tx)),
  };
  const core = { assertCompanyAccess: jest.fn(), users: jest.fn().mockResolvedValue([{ id: 5, name: 'Cashier' }]) };
  return { tx, service: new DisbursementVoucherCheckReleaseService({ persistence: prisma } as never, core as never) };
}

describe('DisbursementVoucherCheckReleaseService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('records a release with DV UPDATE permission and an audit event, without any journal entry', async () => {
    const { tx, service } = setup();

    await service.setRelease(user, '41', {
      checkNo: '000123',
      status: 'RELEASED',
      releasedAt: '2026-11-22',
      releasedTo: 'Ana Custodian',
      remarks: 'Picked up',
    });

    expect(ensureModuleAction).toHaveBeenCalledWith(user, 7, 'DV', 'update', expect.any(String));
    expect(tx.disbursementVoucherCheckRelease.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: 7, dvId: 41n, checkNo: '000123', status: 'RELEASED', releasedTo: 'Ana Custodian', releasedByUserId: 5 }),
    });
    expect(writeModuleAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' },
      expect.objectContaining({ action: 'Check Released', transNo: 'DV000041', details: expect.objectContaining({ checkNo: '000123', status: 'RELEASED' }) }),
    );
    expect(Object.keys(tx)).toEqual(['disbursementVoucherCheckRelease']);
  });

  it('requires a correction reason to change or undo a released check', async () => {
    const released = [{ id: 1n, checkNo: '000123', status: 'RELEASED', releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
    const { service } = setup({}, released);
    await expect(service.setRelease(user, '41', { checkNo: '000123', status: 'UNRELEASED' })).rejects.toThrow('correction reason');

    const corrected = setup({}, released);
    await corrected.service.setRelease(user, '41', { checkNo: '000123', status: 'UNRELEASED', correctionReason: 'Released by mistake' });
    expect(corrected.tx.disbursementVoucherCheckRelease.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: expect.objectContaining({ status: 'UNRELEASED', releasedAt: null, lastCorrectionReason: 'Released by mistake', updatedByUserId: 5 }),
    });
    expect(writeModuleAuditEvent).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        action: 'Check Release Corrected',
        details: expect.objectContaining({ previousStatus: 'RELEASED', correctionReason: 'Released by mistake' }),
      }),
    );
  });

  it('rejects releases on unposted vouchers, unknown checks and incomplete release details', async () => {
    await expect(
      setup({ status: 'DRAFT' }).service.setRelease(user, '41', { checkNo: '000123', status: 'RELEASED', releasedAt: '2026-11-22', releasedTo: 'Ana' }),
    ).rejects.toThrow('Posted or Closed');
    await expect(setup().service.setRelease(user, '41', { checkNo: '999', status: 'RELEASED', releasedAt: '2026-11-22', releasedTo: 'Ana' })).rejects.toThrow(
      'not on this Disbursement Voucher',
    );
    await expect(setup().service.setRelease(user, '41', { checkNo: '000123', status: 'RELEASED' })).rejects.toThrow('release date');
    await expect(setup().service.setRelease(user, '41', { checkNo: '000123', status: 'UNRELEASED' })).rejects.toThrow('is not released');
  });

  it('lists checks with their release status', async () => {
    const released = [
      {
        id: 1n,
        checkNo: '000123',
        status: 'RELEASED',
        releasedAt: new Date('2026-11-21'),
        releasedTo: 'Ana',
        releasedByUserId: 5,
        remarks: null,
        lastCorrectionReason: null,
      },
    ];
    await expect(setup({}, released).service.list(user, '41')).resolves.toMatchObject({
      dvNo: 'DV000041',
      canRelease: true,
      checks: [{ checkNo: '000123', releaseStatus: 'RELEASED', releasedAt: '2026-11-21', releasedTo: 'Ana', releasedBy: 'Cashier', amount: 1500 }],
    });
  });
});
