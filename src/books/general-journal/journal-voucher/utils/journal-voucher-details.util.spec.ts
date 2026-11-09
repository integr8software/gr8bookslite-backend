import { Prisma } from '#gr8neo/prisma/books';
import { buildJournalVoucherDetails, journalVoucherSourceDetails } from './journal-voucher-details.util';
import { JournalVoucherSourceDetailDto } from '../dto/create-journal-voucher.dto';

const row: JournalVoucherSourceDetailDto = {
  id: 'row-a',
  source: 'JV',
  voucherNo: '',
  maintenanceTypeSource: 'SERVICE',
  maintenanceTypeId: '12',
  maintenanceTypeName: 'Service',
  accountCode: '4001',
  accountTitle: 'Revenue',
  partyId: '9',
  partyName: 'Ana',
  grossAmount: 112,
  vatType: 'VAT12',
  vatPercent: 12,
  vatAmount: 12,
  netOfVat: 100,
  atc: 'EWT1',
  atcPercent: 1,
  atcTreatment: 'Inclusive',
  atcAmount: 1,
  netPayableAmount: 111,
  debit: 0,
  credit: 100,
};
function setup() {
  return {
    chartAccount: { findFirst: jest.fn().mockResolvedValue({ id: 4n, accountCode: '4001', accountTitle: 'Revenue' }) },
    party: { findFirst: jest.fn().mockResolvedValue({ id: 9n, partyCodeNo: 'EMP9', partyName: 'Ana' }) },
    serviceMaintenance: { findFirst: jest.fn().mockResolvedValue({ id: 12n, serviceName: 'Service', revenueCoaId: 4n }) },
    defaultAccount: { findFirst: jest.fn().mockResolvedValue({ id: 12n, name: 'Expense', expenseCoaId: 4n }) },
    tax: { findFirst: jest.fn().mockImplementation(({ where }) => Promise.resolve({ id: where.sourceKey === 'VAT12' ? 1 : 2 })) },
  };
}
describe('Journal Voucher relational details', () => {
  it('round trips typed money, tax, relationships and stable editor identity', async () => {
    const tx = setup();
    const [stored] = await buildJournalVoucherDetails(tx as never, 7, 4, [row]);
    expect(stored).toMatchObject({
      companyId: 7,
      branchUnitId: 4,
      serviceId: 12n,
      defaultAccountId: null,
      accountId: 4n,
      partyId: 9n,
      vatTypeId: 1,
      atcId: 2,
      netPayableAmount: 111,
    });
    expect(tx.serviceMaintenance.findFirst).toHaveBeenCalledWith({ where: { id: 12n, companyId: 7, deletedAt: null } });
    const details = [{ ...stored, id: 99n, grossAmount: new Prisma.Decimal(112) }];
    expect(journalVoucherSourceDetails({ details: details as never })[0]).toMatchObject({
      id: 'row-a',
      detailId: '99',
      vatType: '1',
      atc: '2',
      grossAmount: 112,
      netOfVat: 100,
      atcPercent: 1,
      maintenanceTypeId: '12',
      partyCode: 'EMP9',
    });
  });
  it('separates the service and disbursement maintenance namespaces', async () => {
    const tx = setup();
    const [stored] = await buildJournalVoucherDetails(tx as never, 7, 4, [{ ...row, maintenanceTypeSource: 'DISBURSEMENT' }]);
    expect(stored).toMatchObject({ serviceId: null, defaultAccountId: 12n });
    expect(tx.serviceMaintenance.findFirst).not.toHaveBeenCalled();
    expect(tx.defaultAccount.findFirst).toHaveBeenCalledWith({ where: { id: 12n, companyId: 7, deletedAt: null, type: { in: ['EXPENSE', 'FIXED_ASSET'] } } });
  });
  it('rejects foreign-company references and mismatched accounts', async () => {
    const tx = setup();
    tx.serviceMaintenance.findFirst.mockResolvedValueOnce(null);
    await expect(buildJournalVoucherDetails(tx as never, 7, 4, [row])).rejects.toThrow('active company');
    tx.chartAccount.findFirst.mockResolvedValueOnce({ id: 6n, accountCode: '6001', accountTitle: 'Other' });
    await expect(buildJournalVoucherDetails(tx as never, 7, 4, [row])).rejects.toThrow('match its maintenance');
  });
  it('returns empty relational details and rejects duplicate editor keys', async () => {
    expect(journalVoucherSourceDetails({ details: [] })).toEqual([]);
    await expect(buildJournalVoucherDetails(setup() as never, 7, 4, [row, row])).rejects.toThrow('unique');
  });
});
