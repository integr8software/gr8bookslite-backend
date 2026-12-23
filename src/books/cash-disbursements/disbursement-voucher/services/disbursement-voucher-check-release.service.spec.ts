import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { DisbursementVoucherCheckReleaseService } from './disbursement-voucher-check-release.service';

jest.mock('../../../../common/utils/module-access.util', () => ({ getActiveCompanyId: jest.fn(() => 7) }));
jest.mock('../../../../common/utils/module-permissions.util', () => ({ canAccessModuleAction: jest.fn(() => true), ensureModuleAction: jest.fn() }));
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
  const settlement = { assertDisbursementVoucherCheckRevertible: jest.fn(), onVoucherReleaseChanged: jest.fn() };
  const requestForPayment = { syncForVoucher: jest.fn() };
  return {
    tx,
    prisma,
    settlement,
    requestForPayment,
    service: new DisbursementVoucherCheckReleaseService(
      { persistence: prisma } as never,
      core as never,
      settlement as never,
      { syncForVoucher: jest.fn() } as never,
      requestForPayment as never,
    ),
  };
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

  it('re-runs the Cash Advance release steps after every status change', async () => {
    const { service, settlement } = setup();
    await service.setRelease(user, '41', { checkNo: '000123', status: 'RELEASED', releasedAt: '2026-11-22', releasedTo: 'Ana' });
    expect(settlement.onVoucherReleaseChanged).toHaveBeenCalledWith(expect.anything(), user, 'DV', 41n);
    expect(settlement.assertDisbursementVoucherCheckRevertible).not.toHaveBeenCalled();
  });

  it('re-syncs the Request for Payment the DV pays after every status change', async () => {
    const { service, requestForPayment } = setup();
    await service.setRelease(user, '41', { checkNo: '000123', status: 'RELEASED', releasedAt: '2026-11-22', releasedTo: 'Ana' });
    expect(requestForPayment.syncForVoucher).toHaveBeenCalledWith(expect.anything(), 'DV', 41n);
  });

  it('clears only a released check, with a clearing date not before the release date', async () => {
    await expect(setup().service.setRelease(user, '41', { checkNo: '000123', status: 'CLEARED', clearedAt: '2026-11-25' })).rejects.toThrow('is not released');
    const released = [{ id: 1n, checkNo: '000123', status: 'RELEASED', releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
    await expect(setup({}, released).service.setRelease(user, '41', { checkNo: '000123', status: 'CLEARED' })).rejects.toThrow('date the check cleared');
    await expect(setup({}, released).service.setRelease(user, '41', { checkNo: '000123', status: 'CLEARED', clearedAt: '2026-11-20' })).rejects.toThrow(
      'before the release date',
    );

    const cleared = setup({}, released);
    await cleared.service.setRelease(user, '41', { checkNo: '000123', status: 'CLEARED', clearedAt: '2026-11-25' });
    expect(cleared.tx.disbursementVoucherCheckRelease.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: expect.objectContaining({ status: 'CLEARED', clearedAt: new Date('2026-11-25T00:00:00+08:00'), clearedByUserId: 5 }),
    });
  });

  it('uses the caller transaction when a bank reconciliation clears a check', async () => {
    const released = [{ id: 1n, checkNo: '000123', status: 'RELEASED', releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
    const { prisma, tx, service } = setup({}, released);
    const transactionFindFirst = jest.fn().mockResolvedValue({
      id: 41n,
      transactionNo: 'DV000041',
      status: 'POSTED',
      amount: '1500.00',
      documentDate: new Date('2026-11-20T00:00:00.000Z'),
      creditAccountId: 900n,
      partyNameSnapshot: 'Ana Custodian',
      paymentDetails: { checkNo: '000123', bankName: 'BDO' },
      details: [],
      checkReleases: released,
    });
    const transaction = Object.assign(tx, { disbursementVoucher: { findFirst: transactionFindFirst } });

    await service.applyStatus(user, 7, 41n, { checkNo: '000123', status: 'CLEARED', clearedAt: '2026-11-25' }, transaction as never);

    expect(transactionFindFirst).toHaveBeenCalled();
    expect(tx.disbursementVoucherCheckRelease.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: expect.objectContaining({ status: 'CLEARED' }),
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a release or clearing date in the future', async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(setup().service.setRelease(user, '41', { checkNo: '000123', status: 'RELEASED', releasedAt: future, releasedTo: 'Ana' })).rejects.toThrow(
      'release date cannot be in the future',
    );
    const released = [{ id: 1n, checkNo: '000123', status: 'RELEASED', releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
    const cleared = setup({}, released);
    await expect(cleared.service.setRelease(user, '41', { checkNo: '000123', status: 'CLEARED', clearedAt: future })).rejects.toThrow(
      'clearing date cannot be in the future',
    );
    expect(cleared.tx.disbursementVoucherCheckRelease.update).not.toHaveBeenCalled();
  });

  it('cancels a check only with a reason, guards a released check, and keeps cleared and cancelled checks final', async () => {
    await expect(setup().service.setRelease(user, '41', { checkNo: '000123', status: 'CANCELLED' })).rejects.toThrow('reason to cancel');

    const released = [{ id: 1n, checkNo: '000123', status: 'RELEASED', releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
    const cancelled = setup({}, released);
    await cancelled.service.setRelease(user, '41', { checkNo: '000123', status: 'CANCELLED', correctionReason: 'Spoiled check' });
    expect(cancelled.settlement.assertDisbursementVoucherCheckRevertible).toHaveBeenCalledWith(expect.anything(), 7, 41n);
    expect(cancelled.tx.disbursementVoucherCheckRelease.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: expect.objectContaining({ status: 'CANCELLED', cancelledByUserId: 5, lastCorrectionReason: 'Spoiled check' }),
    });

    for (const status of ['CLEARED', 'CANCELLED']) {
      const final = [{ id: 1n, checkNo: '000123', status, releasedAt: new Date('2026-11-21'), releasedTo: 'Ana', lastCorrectionReason: null }];
      await expect(setup({}, final).service.setRelease(user, '41', { checkNo: '000123', status: 'UNRELEASED', correctionReason: 'Undo' })).rejects.toThrow(
        'cannot be changed',
      );
    }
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
      checks: [
        { checkNo: '000123', releaseStatus: 'RELEASED', releasedAt: '2026-11-21T00:00:00.000Z', releasedTo: 'Ana', releasedBy: 'Cashier', amount: 1500 },
      ],
    });
  });

  it('does not offer releases to a user without Disbursement Voucher Update permission', async () => {
    jest.mocked(canAccessModuleAction).mockReturnValueOnce(false);
    await expect(setup().service.list(user, '41')).resolves.toMatchObject({ canRelease: false, checks: [{ checkNo: '000123', allowedStatuses: [] }] });
    expect(canAccessModuleAction).toHaveBeenCalledWith(user, 7, 'DV', 'update');
  });
});

