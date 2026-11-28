import { PcfRfCountSheetSourcesService } from './pcf-rf-count-sheet-sources.service';

const dv = (overrides: Record<string, unknown>) => ({
  id: 41n,
  transactionNo: 'DV000041',
  amount: '1500.00',
  documentDate: new Date('2026-11-20T00:00:00.000Z'),
  creditAccountId: 900n,
  partyNameSnapshot: 'Ana Custodian',
  paymentDetails: { checkNo: '000123', checkDate: '2026-11-21', bankName: 'BDO', payee: 'Ana Custodian' },
  details: [],
  checkReleases: [],
  ...overrides,
});

describe('PcfRfCountSheetSourcesService', () => {
  it('lists unreleased checks of Posted/Closed DVs payable to the custodian and skips released ones', async () => {
    const released = dv({ id: 42n, transactionNo: 'DV000042', paymentDetails: { checkNo: '000124' } });
    released.checkReleases = [{ checkNo: '000124', status: 'RELEASED' }] as never;
    const undone = dv({ id: 43n, transactionNo: 'DV000043', paymentDetails: { checkNo: '000125' } });
    undone.checkReleases = [{ checkNo: '000125', status: 'UNRELEASED' }] as never;
    const findMany = jest.fn().mockResolvedValue([dv({}), released, undone]);
    const service = new PcfRfCountSheetSourcesService({ persistence: { disbursementVoucher: { findMany } } } as never);

    const result = await service.findUnreleasedChecks(7, 12n);

    expect(findMany.mock.calls[0][0].where).toEqual({ companyId: 7, deletedAt: null, partyId: 12n, status: { in: ['POSTED', 'CLOSED'] } });
    expect(result.records.map((check) => [check.dvNo, check.checkNo])).toEqual([
      ['DV000041', '000123'],
      ['DV000043', '000125'],
    ]);
    expect(result.records[0]).toEqual({
      dvId: '41',
      dvNo: 'DV000041',
      date: '2026-11-21',
      bankName: 'BDO',
      checkNo: '000123',
      payee: 'Ana Custodian',
      amount: 1500,
    });
    expect(result.total).toBe(3000);
  });

  it('treats cleared and cancelled checks as not outstanding', async () => {
    const cleared = dv({ id: 44n, transactionNo: 'DV000044', paymentDetails: { checkNo: '000126' } });
    cleared.checkReleases = [{ checkNo: '000126', status: 'CLEARED' }] as never;
    const cancelled = dv({ id: 45n, transactionNo: 'DV000045', paymentDetails: { checkNo: '000127' } });
    cancelled.checkReleases = [{ checkNo: '000127', status: 'CANCELLED' }] as never;
    const findMany = jest.fn().mockResolvedValue([dv({}), cleared, cancelled]);
    const service = new PcfRfCountSheetSourcesService({ persistence: { disbursementVoucher: { findMany } } } as never);

    const result = await service.findUnreleasedChecks(7, 12n);

    expect(result.records.map((check) => check.checkNo)).toEqual(['000123']);
  });

  it('keeps a PCV outstanding unless a For Approval, Saved or Closed replenishment holds it', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 9n,
        transactionNo: 'PCV000009',
        documentDate: new Date('2026-11-18T00:00:00.000Z'),
        partyNameSnapshot: 'Ana Custodian',
        remarks: null,
        amount: '350.00',
        details: [
          { partyNameSnapshot: 'Office Depot', particulars: 'Bond paper' },
          { partyNameSnapshot: 'Office Depot', particulars: 'Folders' },
        ],
      },
    ]);
    const service = new PcfRfCountSheetSourcesService({ persistence: { pettyCashVoucher: { findMany } } } as never);

    const result = await service.findOutstandingVouchers(7, 'PETTY_CASH', 12n);

    expect(findMany.mock.calls[0][0].where).toEqual({
      companyId: 7,
      deletedAt: null,
      partyId: 12n,
      status: { in: ['APPROVED', 'CLOSED'] },
      // Draft, Disapproved and Cancelled replenishments are not listed, so they never exclude the PCV.
      replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { in: ['FOR_APPROVAL', 'APPROVED', 'CLOSED'] } } } },
    });
    expect(result).toEqual({
      records: [
        { sourceModule: 'PCV', id: '9', voucherNo: 'PCV000009', date: '2026-11-18', payee: 'Office Depot', particulars: 'Bond paper; Folders', amount: 350 },
      ],
      total: 350,
    });
  });

  it('uses Revolving Funds and their replenishments for a revolving fund count', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new PcfRfCountSheetSourcesService({ persistence: { revolvingFund: { findMany } } } as never);

    await expect(service.findOutstandingVouchers(7, 'REVOLVING_FUND', 12n)).resolves.toEqual({ records: [], total: 0 });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      partyId: 12n,
      status: { in: ['APPROVED', 'CLOSED'] },
      replenishmentDetails: { none: { replenishment: { deletedAt: null, status: { in: ['FOR_APPROVAL', 'APPROVED', 'CLOSED'] } } } },
    });
  });
});
