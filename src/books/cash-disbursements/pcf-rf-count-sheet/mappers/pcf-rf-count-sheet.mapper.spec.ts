import { PcfRfCountSheetWithRelations } from '../prisma/pcf-rf-count-sheet.include';
import { PcfRfCountSheetMapper } from './pcf-rf-count-sheet.mapper';

describe('PcfRfCountSheetMapper', () => {
  const base = {
    id: 12n,
    companyId: 7,
    branchUnitId: 3,
    sheetNo: 'PCCS000012',
    temporarySheetNo: null,
    countDate: new Date('2026-10-09T00:00:00.000Z'),
    countTime: '09:30',
    fundType: 'PETTY_CASH',
    custodianPartyId: 22n,
    custodianCodeSnapshot: 'EMP-0022',
    custodianNameSnapshot: 'A. Custodian',
    responsibilityCenterId: 3n,
    responsibilityCenterCodeSnapshot: 'RC-ADM',
    responsibilityCenterSnapshot: 'Administration',
    attachments: [{ id: 'att-1', name: 'count.pdf' }],
    remarks: null,
    totalCashOnHand: '100.00',
    totalUnreleasedChecks: '25.50',
    totalCashAndChecks: '125.50',
    totalOutstandingPcvs: '10.00',
    actualPettyCashOnHand: '115.50',
    authorizedFundAmount: '150.00',
    overShortAmount: '-34.50',
    status: 'APPROVED',
    createdByUserId: 9,
    updatedByUserId: null,
    approvedByUserId: 9,
    approvedAt: new Date('2026-10-09T03:00:00.000Z'),
    disapprovedByUserId: null,
    disapprovedAt: null,
    cancelledByUserId: null,
    cancelledAt: null,
    createdAt: new Date('2026-10-09T01:00:00.000Z'),
    updatedAt: new Date('2026-10-09T02:00:00.000Z'),
    deletedAt: null,
  };

  it('serializes ids, decimals, unreleased checks and outstanding vouchers', () => {
    const record = {
      ...base,
      denominations: [{ id: 1n, countSheetId: 12n, denomination: '20.00', kind: 'COIN', quantity: 5, amount: '100.00', sortOrder: 0 }],
      checks: [
        {
          id: 2n,
          countSheetId: 12n,
          dvId: 41n,
          dvNo: 'DV000041',
          bankName: 'BDO',
          payeeName: 'A. Custodian',
          bankPayee: '',
          checkNo: '000123',
          checkDate: new Date('2026-10-08T00:00:00.000Z'),
          amount: '25.50',
          sortOrder: 0,
        },
      ],
      vouchers: [
        {
          id: 3n,
          countSheetId: 12n,
          pettyCashVoucherId: 9n,
          revolvingFundId: null,
          pcvNo: 'PCV000009',
          pcvDate: new Date('2026-10-07T00:00:00.000Z'),
          payee: 'Office Depot',
          particulars: 'Bond paper',
          payeeParticulars: null,
          amount: '10.00',
          sortOrder: 0,
        },
      ],
    } as unknown as PcfRfCountSheetWithRelations;

    expect(PcfRfCountSheetMapper.toResponseDto(record)).toMatchObject({
      id: '12',
      responsibilityCenterId: '3',
      responsibilityCenterCode: 'RC-ADM',
      responsibilityCenterName: 'Administration',
      attachments: [{ id: 'att-1', name: 'count.pdf' }],
      status: 'APPROVED',
      approvedByUserId: 9,
      approvedAt: '2026-10-09T03:00:00.000Z',
      custodianPartyId: '22',
      custodianCodeSnapshot: 'EMP-0022',
      custodianNameSnapshot: 'A. Custodian',
      totalUnreleasedChecks: 25.5,
      overShortAmount: -34.5,
      remarks: '',
      denominations: [{ id: '1', denomination: 20, kind: 'COIN', quantity: 5, amount: 100 }],
      checks: [{ dvId: '41', dvNo: 'DV000041', checkDate: '2026-10-08', bankName: 'BDO', checkNo: '000123', payee: 'A. Custodian', amount: 25.5 }],
      vouchers: [
        { sourceModule: 'PCV', sourceId: '9', voucherNo: 'PCV000009', date: '2026-10-07', payee: 'Office Depot', particulars: 'Bond paper', amount: 10 },
      ],
    });
  });

  it('keeps legacy rows readable and does not return the removed fund name, location and counted-by fields', () => {
    const record = {
      ...base,
      custodianPartyId: null,
      responsibilityCenterId: null,
      responsibilityCenterCodeSnapshot: null,
      responsibilityCenterSnapshot: null,
      attachments: null,
      denominations: [{ id: 1n, countSheetId: 12n, denomination: '1000.00', kind: null, quantity: 1, amount: '1000.00', sortOrder: 0 }],
      checks: [
        {
          id: 2n,
          countSheetId: 12n,
          dvId: null,
          dvNo: null,
          bankName: null,
          payeeName: null,
          bankPayee: 'BDO - Makati',
          checkNo: '77',
          checkDate: null,
          amount: '5',
          sortOrder: 0,
        },
      ],
      vouchers: [
        {
          id: 3n,
          countSheetId: 12n,
          pettyCashVoucherId: null,
          revolvingFundId: null,
          pcvNo: 'PCV-1',
          pcvDate: null,
          payee: null,
          particulars: null,
          payeeParticulars: 'Supplies',
          amount: '5',
          sortOrder: 0,
        },
      ],
    } as unknown as PcfRfCountSheetWithRelations;

    const dto = PcfRfCountSheetMapper.toResponseDto(record);
    // The fund is linked again (decision 2026-11-28); the free-text fund name, location and counted-by stay removed.
    for (const removed of ['pettyCashFundName', 'location', 'countedBy']) expect(dto).not.toHaveProperty(removed);
    expect(dto.fundId).toBeNull();
    expect(dto).toMatchObject({
      custodianPartyId: null,
      responsibilityCenterId: null,
      attachments: [],
      denominations: [{ kind: null }],
      checks: [{ dvId: null, bankName: '', payee: '', bankPayee: 'BDO - Makati', checkDate: null }],
      vouchers: [{ sourceId: null, payee: 'Supplies', particulars: 'Supplies', date: null }],
    });
  });
});
