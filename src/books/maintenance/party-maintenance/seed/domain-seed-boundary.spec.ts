import { ensureUserParty } from './user-party.seed';
import { syncCompanyParty } from './company-party.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../../warehouse-maintenance/seed/warehouse-maintenance.seed';
import * as numbering from './party-code.seed';
import * as accountingOptions from '../utils/party-accounting-account.util';

// These are native-client-shaped mocks, with no Core delegates or database access.
describe('Books seed inputs across the Core boundary', () => {
  afterEach(() => jest.restoreAllMocks());

  it('initializes an employee from the supplied Core profile without querying a Core User', async () => {
    const tx = { booksAuditOutbox: {}, party: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) } };
    jest.spyOn(numbering, 'resolveSeedPartyCode').mockResolvedValue('PTY-1');
    jest
      .spyOn(accountingOptions, 'findPartyAccountingAccountOptions')
      .mockResolvedValue({ defaultAccounts: { employeeAdvanceAccount: '901', employeePayableAccount: '82' } } as never);
    await ensureUserParty(tx as never, 11, 7, 22, { name: 'Jane Smith', email: 'jane@example.test', contactNumber: null });
    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 11,
        userId: 7,
        firstName: 'Jane',
        lastName: 'Smith',
        partyCodeNo: 'PTY-1',
        employeeAdvanceDisbursementTypeId: 901n,
        employeePayableDisbursementTypeId: 82n,
      }),
    });
  });

  it('does not consume another party number when the user party already exists', async () => {
    const tx = { party: { findFirst: jest.fn().mockResolvedValue({ id: 1n }), create: jest.fn() } };
    const next = jest.spyOn(numbering, 'resolveSeedPartyCode');
    await ensureUserParty(tx as never, 11, 7, 22);
    expect(next).not.toHaveBeenCalled();
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('does not create an Employee party when required defaults are unavailable', async () => {
    const tx = { party: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() } };
    jest
      .spyOn(accountingOptions, 'findPartyAccountingAccountOptions')
      .mockResolvedValue({ defaultAccounts: { employeeAdvanceAccount: '', employeePayableAccount: '' } } as never);

    await expect(ensureUserParty(tx as never, 11, 7, 22, { name: 'Jane Smith', email: 'jane@example.test', contactNumber: null })).rejects.toThrow(
      'Configure the default Employee advance disbursement type and payable account',
    );
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('requires a Core profile when an independent Books client cannot find an existing user party', async () => {
    const tx = { party: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(ensureUserParty(tx as never, 11, 7, 22)).rejects.toThrow('Core user profile');
  });

  it('requires verified company branch context rather than accessing a Books CompanyUnit', async () => {
    const tx = { party: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(syncCompanyParty(tx as never, { id: 11, name: 'Company', taxpayerType: null } as never)).rejects.toThrow('Core-verified head office');
  });

  it('reuses the existing default warehouse and the supplied Core head office', async () => {
    const tx = {
      warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 9n }), create: jest.fn() },
      warehouseBranch: { upsert: jest.fn().mockResolvedValue({}) },
    };
    await expect(seedCompanyWarehouseMaintenanceDefaults(tx as never, 11, 22)).resolves.toBe(0);
    expect(tx.warehouse.create).not.toHaveBeenCalled();
    expect(tx.warehouseBranch.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { warehouseId_unitId: { warehouseId: 9n, unitId: 22 } } }));
  });
});
