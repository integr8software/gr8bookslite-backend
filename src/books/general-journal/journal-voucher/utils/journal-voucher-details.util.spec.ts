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
    disbursementType: { findFirst: jest.fn().mockResolvedValue({ id: 12n, name: 'Expense', expenseCoaId: 4n }) },
    collectionType: { findFirst: jest.fn().mockResolvedValue({ id: 12n, name: 'Collection', revenueCoaId: 4n }) },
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
      disbursementTypeId: null,
      collectionTypeId: null,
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
    expect(stored).toMatchObject({ serviceId: null, disbursementTypeId: 12n, collectionTypeId: null, maintenanceTypeSnapshot: 'Expense' });
    expect(tx.serviceMaintenance.findFirst).not.toHaveBeenCalled();
    expect(tx.collectionType.findFirst).not.toHaveBeenCalled();
    expect(tx.disbursementType.findFirst).toHaveBeenCalledWith({ where: { id: 12n, companyId: 7, deletedAt: null } });
  });
  it('keeps disbursement and collection lines in one voucher, each linked to its own table', async () => {
    const tx = setup();
    const [disbursement, collection] = await buildJournalVoucherDetails(tx as never, 7, 4, [
      { ...row, id: 'row-d', maintenanceTypeSource: 'DISBURSEMENT' },
      { ...row, id: 'row-c', maintenanceTypeSource: 'COLLECTION' },
    ]);
    expect(disbursement).toMatchObject({ disbursementTypeId: 12n, collectionTypeId: null });
    expect(collection).toMatchObject({ disbursementTypeId: null, collectionTypeId: 12n, maintenanceTypeSnapshot: 'Collection' });
    expect(tx.collectionType.findFirst).toHaveBeenCalledWith({ where: { id: 12n, companyId: 7, deletedAt: null } });
    expect(journalVoucherSourceDetails({ details: [{ ...collection, id: 5n, lineNumber: 2 }] as never })[0]).toMatchObject({
      maintenanceTypeId: '12',
      maintenanceTypeSource: 'COLLECTION',
    });
  });
  it('rejects a collection line whose type is not in the collection table', async () => {
    const tx = setup();
    tx.collectionType.findFirst.mockResolvedValueOnce(null);
    await expect(buildJournalVoucherDetails(tx as never, 7, 4, [{ ...row, maintenanceTypeSource: 'COLLECTION' }])).rejects.toThrow('active company');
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
