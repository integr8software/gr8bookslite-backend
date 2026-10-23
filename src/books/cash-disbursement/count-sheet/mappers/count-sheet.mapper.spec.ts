import { CountSheetWithRelations } from '../prisma/count-sheet.include';
import { CountSheetMapper } from './count-sheet.mapper';

describe('CountSheetMapper', () => {
  it('serializes database ids and decimals and normalizes optional nested values', () => {
    const record = {
      id: 12n,
      companyId: 7,
      branchUnitId: 3,
      sheetNo: 'CS000012',
      temporarySheetNo: null,
      countDate: new Date('2026-10-09T00:00:00.000Z'),
      countTime: '09:30',
      fundType: 'PETTY_CASH',
      pettyCashFundId: 4n,
      pettyCashFundName: 'Office Fund',
      fundCode: 'PC-01',
      custodianName: 'A. Custodian',
      countedBy: 'B. Counter',
      location: 'Main Office',
      remarks: null,
      totalCashOnHand: '100.00',
      totalChecksOnHand: '25.50',
      totalCashAndChecks: '125.50',
      totalOutstandingPcvs: '10.00',
      actualPettyCashOnHand: '115.50',
      authorizedFundAmount: '150.00',
      overShortAmount: '-34.50',
      status: 'DRAFT',
      createdByUserId: 9,
      updatedByUserId: null,
      preparedByName: null,
      preparedByTitle: null,
      preparedAt: null,
      witnessedByName: null,
      witnessedByTitle: null,
      witnessedAt: null,
      approvedByName: null,
      approvedByTitle: null,
      approvedAt: null,
      denominations: [{ id: 21n, denomination: '100.00', quantity: 1, amount: '100.00', sortOrder: 0 }],
      checks: [{ id: 22n, bankPayee: 'Vendor', checkNo: 'CHK-1', checkDate: null, amount: '25.50', sortOrder: 0 }],
      vouchers: [{ id: 23n, pcvId: null, pcvNo: 'PCV-1', pcvDate: null, payeeParticulars: null, amount: '10.00', sortOrder: 0 }],
      createdAt: new Date('2026-10-09T01:00:00.000Z'),
      updatedAt: null,
    } as unknown as CountSheetWithRelations;

    expect(CountSheetMapper.toResponseDto(record)).toMatchObject({
      id: '12',
      pettyCashFundId: '4',
      countDate: '2026-10-09',
      remarks: '',
      totalCashAndChecks: 125.5,
      overShortAmount: -34.5,
      preparedByName: '',
      preparedAt: null,
      denominations: [{ id: '21', denomination: 100, amount: 100 }],
      checks: [{ id: '22', checkDate: null, amount: 25.5 }],
      vouchers: [{ id: '23', pcvId: null, pcvDate: null, payeeParticulars: '', amount: 10 }],
      updatedAt: null,
    });
  });
});
